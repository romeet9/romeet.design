import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { hold } from './holdLife'

// The hold on the box is magic, not machinery: tiny red dust drifts up around the casket the whole time you hold (more of it as the
// ring fills, and it keeps floating once the glass has gone), and every key that seats or turns throws a puff of fine red sparks out of
// its keyhole. One Points object, ~5200 particles simulated on the CPU (a ring buffer), additive, soft round sprites a few pixels wide.
// It lives next to the box inside the hall's `keep` group, so it survives the hall vanishing and sits in the red space.
// `dust` is the module-level handle: SecretBox calls dust.burst(...) at its key events and dust.centre follows the box.
const AMOUNT = 5.1 // how much dust there is (1 = the first version; +70% then +200% on request, i.e. 1.7 x 3): scales the ambient rate and every burst
const N = 5200

export const dust = {
  centre: new THREE.Vector3(0, 1.5, 0), // the casket, in the parent's space (written by SecretBox every frame)
  queue: [], //                           bursts waiting to be spawned: { p, d, n, speed, spread, up, size }
  // a puff of sparks from a point (parent space): `d` = the direction they favour, `spread` 0 (a jet) .. 1 (all round)
  burst(p, d, n, speed = 0.3, spread = 0.6, up = 0.05, size = 1) {
    dust.queue.push({ p: p.clone(), d: d.clone().normalize(), n, speed, spread, up, size })
  },
}

const VERT = /* glsl */ `
  attribute vec4 aData; // x age 0..1, y size (m), z seed, w peak brightness
  uniform float uK; uniform float uDpr; uniform float uTime;
  varying float vB; varying float vH;
  void main(){
    float a = aData.x;
    float fade = smoothstep(0.0, 0.08, a) * (1.0 - smoothstep(0.45, 1.0, a));
    float tw = 0.65 + 0.35 * sin(uTime * (3.0 + aData.z * 7.0) + aData.z * 40.0);
    vB = aData.w * fade * tw;
    vH = aData.z;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aData.y * uK * uDpr / max(-mv.z, 0.2), 1.0 * uDpr, 7.0 * uDpr);
    gl_Position = projectionMatrix * mv;
  }`
const FRAG = /* glsl */ `
  uniform float uI;
  varying float vB; varying float vH;
  void main(){
    float d = length(gl_PointCoord - 0.5);
    float s = smoothstep(0.5, 0.0, d);
    s *= s;
    if (vB * s < 0.003) discard;
    vec3 col = mix(vec3(1.0, 0.06, 0.02), vec3(1.0, 0.42, 0.16), vH * vH);
    gl_FragColor = vec4(col * vB * s * uI, 1.0);
  }`

export default function MagicDust() {
  const ref = useRef()
  const { gl } = useThree()
  const st = useMemo(() => ({
    pos: new Float32Array(N * 3),
    vel: new Float32Array(N * 3),
    data: new Float32Array(N * 4),
    life: new Float32Array(N), // seconds, 0 = free
    age: new Float32Array(N),
    next: 0,
    acc: 0,
  }), [])
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(st.pos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aData', new THREE.BufferAttribute(st.data, 4).setUsage(THREE.DynamicDrawUsage))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4)
    return g
  }, [st])
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    fog: false,
    uniforms: { uK: { value: 600 }, uDpr: { value: 1 }, uTime: { value: 0 }, uI: { value: 4.5 } },
  }), [])
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])

  const spawn = (px, py, pz, vx, vy, vz, life, size, bright) => {
    const i = st.next
    st.next = (st.next + 1) % N
    st.pos[i * 3] = px; st.pos[i * 3 + 1] = py; st.pos[i * 3 + 2] = pz
    st.vel[i * 3] = vx; st.vel[i * 3 + 1] = vy; st.vel[i * 3 + 2] = vz
    st.life[i] = life
    st.age[i] = 0
    st.data[i * 4 + 1] = size
    st.data[i * 4 + 2] = Math.random()
    st.data[i * 4 + 3] = bright
  }

  useFrame(({ clock, camera, size }, delta) => {
    const dt = Math.min(delta, 0.05)
    const t = clock.elapsedTime
    const pts = ref.current
    if (!pts) return
    mat.uniforms.uTime.value = t
    mat.uniforms.uDpr.value = gl.getPixelRatio()
    mat.uniforms.uK.value = (size.height * 0.5) / Math.tan((camera.fov * Math.PI) / 360)
    if (import.meta.env.DEV && window.__dustI != null) mat.uniforms.uI.value = window.__dustI
    const c = dust.centre
    // ---- the bursts queued by the keys ----
    while (dust.queue.length) {
      const b = dust.queue.shift()
      for (let k = 0, nn = Math.round(b.n * AMOUNT); k < nn; k++) {
        // a direction: the favoured one (a jet) mixed with a random one on the sphere (all round)
        const u = Math.random() * 2 - 1
        const a = Math.random() * Math.PI * 2
        const rs = Math.sqrt(1 - u * u)
        const rx = rs * Math.cos(a), ry = u, rz = rs * Math.sin(a)
        const dx = b.d.x * (1 - b.spread) + rx * b.spread + (Math.random() - 0.5) * 0.25
        const dy = b.d.y * (1 - b.spread) + ry * b.spread + (Math.random() - 0.5) * 0.25
        const dz = b.d.z * (1 - b.spread) + rz * b.spread + (Math.random() - 0.5) * 0.25
        const l = Math.hypot(dx, dy, dz) || 1
        const sp = b.speed * (0.25 + Math.pow(Math.random(), 1.6) * 1.1)
        const bright = Math.random() < 0.12 ? 2.4 : 0.8 + Math.random() * 0.8 // a few hot sparks among the dust
        spawn(b.p.x + (Math.random() - 0.5) * 0.01, b.p.y + (Math.random() - 0.5) * 0.01, b.p.z + (Math.random() - 0.5) * 0.01,
          (dx / l) * sp, (dy / l) * sp + b.up, (dz / l) * sp, 1.6 + Math.random() * 2.2, (0.0028 + Math.random() * 0.0042) * b.size, bright)
      }
    }
    // ---- the dust that hangs around the casket while you hold, and after the glass is gone ----
    const rate = hold.done ? 75 : hold.v > 0.01 ? 16 + 120 * hold.v * hold.v + 40 * hold.v : 0
    st.acc += rate * AMOUNT * dt
    while (st.acc >= 1) {
      st.acc -= 1
      const u = Math.random() * 2 - 1
      const a = Math.random() * Math.PI * 2
      const rs = Math.sqrt(1 - u * u)
      const r = 0.16 + Math.pow(Math.random(), 0.8) * 0.75
      spawn(c.x + rs * Math.cos(a) * r, c.y + u * r * 0.9, c.z + rs * Math.sin(a) * r,
        (Math.random() - 0.5) * 0.03, 0.03 + Math.random() * 0.07, (Math.random() - 0.5) * 0.03,
        3 + Math.random() * 3.5, 0.0022 + Math.random() * 0.0034, 0.5 + Math.random() * 0.9)
    }
    // ---- integrate ----
    let alive = 0
    const drag = Math.exp(-1.5 * dt)
    for (let i = 0; i < N; i++) {
      if (st.life[i] <= 0) { st.data[i * 4] = 1; st.data[i * 4 + 3] = 0; continue }
      st.age[i] += dt
      if (st.age[i] >= st.life[i]) { st.life[i] = 0; st.data[i * 4] = 1; st.data[i * 4 + 3] = 0; continue }
      alive++
      const j = i * 3
      const sd = st.data[i * 4 + 2]
      // slow drift: a lazy curl so the dust swirls rather than flies straight, and a little lift
      const ax = Math.sin(t * 0.9 + sd * 31.0 + st.pos[j + 1] * 5.0) * 0.06
      const az = Math.cos(t * 0.8 + sd * 17.0 + st.pos[j + 1] * 4.0) * 0.06
      st.vel[j] = (st.vel[j] + ax * dt) * drag
      st.vel[j + 1] = (st.vel[j + 1] + 0.035 * dt) * drag
      st.vel[j + 2] = (st.vel[j + 2] + az * dt) * drag
      st.pos[j] += st.vel[j] * dt
      st.pos[j + 1] += st.vel[j + 1] * dt
      st.pos[j + 2] += st.vel[j + 2] * dt
      st.data[i * 4] = st.age[i] / st.life[i]
    }
    if (import.meta.env.DEV) window.__dustAlive = alive
    pts.visible = alive > 0
    geo.attributes.position.needsUpdate = true
    geo.attributes.aData.needsUpdate = true
  })

  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={6} visible={false} />
}
