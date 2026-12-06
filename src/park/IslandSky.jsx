import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { rng } from './rand'
import { ISLAND } from './islandPath'

// The sky round the island: a gradient dome with a sun, a sea of cloud far below, drifting cloud banks at every height, and
// birds (gulls) gliding in loose flocks. All procedural; the clouds are one instanced draw of soft canvas sprites, the
// birds one instanced draw whose flight and flapping are computed in the vertex shader.

export const SUN_DIR = new THREE.Vector3(-0.72, 0.52, -0.46).normalize() // toward the sun

const GL_NOISE = /* glsl */ `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
`

function SkyDome() {
  const ref = useRef()
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        toneMapped: false,
        uniforms: { uSun: { value: SUN_DIR } },
        vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w * 0.99999; }`,
        fragmentShader: /* glsl */ `
          varying vec3 vDir; uniform vec3 uSun;
          void main(){
            vec3 d = normalize(vDir);
            float h = d.y;
            vec3 zen = vec3(0.016, 0.085, 0.36);
            vec3 mid = vec3(0.07, 0.22, 0.62);
            vec3 hor = vec3(0.40, 0.60, 0.90);
            vec3 col = mix(hor, mid, smoothstep(0.0, 0.22, h));
            col = mix(col, zen, smoothstep(0.18, 0.85, h));
            vec3 below = mix(hor, vec3(0.78, 0.85, 0.94), smoothstep(0.0, -0.6, h));
            col = mix(col, below, smoothstep(0.02, -0.04, h));
            float s = max(dot(d, uSun), 0.0);
            col += vec3(1.0, 0.82, 0.58) * (pow(s, 900.0) * 30.0 + pow(s, 24.0) * 0.55 + pow(s, 4.0) * 0.12);
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    []
  )
  const camera = useThree((s) => s.camera)
  useFrame(() => {
    if (ref.current) ref.current.position.set(camera.position.x - ISLAND.x, camera.position.y, camera.position.z)
  })
  return (
    <mesh ref={ref} material={mat} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[700, 32, 20]} />
    </mesh>
  )
}

// the sea of cloud far below: an fbm layer on a big plane that follows the camera horizontally
function CloudSea() {
  const ref = useRef()
  const camera = useThree((s) => s.camera)
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        toneMapped: true,
        uniforms: { uTime: { value: 0 }, uSun: { value: SUN_DIR }, uCam: { value: new THREE.Vector3() } },
        vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `
          varying vec3 vW; uniform float uTime; uniform vec3 uSun; uniform vec3 uCam;
          ${GL_NOISE}
          void main(){
            vec2 p = vW.xz * 0.011 + vec2(uTime * 0.004, uTime * 0.0015);
            vec2 q = p + vec2(fbm(p * 1.7 + 5.0), fbm(p * 1.7 + 11.0)) * 0.35; // a gentle warp so the masses are not even
            float h = fbm(q) * 0.6 + fbm(q * 4.1 + 7.0) * 0.28 + fbm(q * 11.0 + 2.0) * 0.12;
            float dens = smoothstep(0.3, 0.5, h);
            // light: the same height field one step toward the sun; where the surface rises into the sun it is bright
            vec2 sd = normalize(uSun.xz) * 0.03;
            vec2 qs = q + sd;
            float hs = fbm(qs) * 0.6 + fbm(qs * 4.1 + 7.0) * 0.28 + fbm(qs * 11.0 + 2.0) * 0.12;
            float lit = clamp(0.64 + (h - hs) * 13.0, 0.0, 1.0);
            vec3 col = mix(vec3(0.46, 0.56, 0.76), vec3(1.0, 0.97, 0.92), lit);
            col *= 0.8 + 0.4 * smoothstep(0.4, 0.75, h); // the thick tops are brighter, the thin edges bluer
            float dist = length(vW.xz - uCam.xz);
            float fade = 1.0 - smoothstep(180.0, 520.0, dist);
            // far away the sea turns into the horizon haze
            col = mix(col, vec3(0.7, 0.82, 0.94), smoothstep(110.0, 440.0, dist));
            gl_FragColor = vec4(col, dens * fade * 0.97);
          }`,
      }),
    []
  )
  useFrame((s) => {
    mat.uniforms.uTime.value = s.clock.elapsedTime
    mat.uniforms.uCam.value.copy(camera.position)
    if (ref.current) ref.current.position.set(camera.position.x - ISLAND.x, -46, camera.position.z)
  })
  return (
    <mesh ref={ref} material={mat} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-5} frustumCulled={false}>
      <planeGeometry args={[1400, 1400, 1, 1]} />
    </mesh>
  )
}

const CLOUD_SHAPES = 3
const atlasCache = {}
// the sprites are baked in a worker; until they arrive the clouds are simply not drawn yet
function loadCloudAtlas(low, onReady) {
  const key = low ? 'low' : 'high'
  if (atlasCache[key]) { atlasCache[key].then(onReady); return }
  atlasCache[key] = new Promise((resolve) => {
    const w = new Worker(new URL('./cloudBake.worker.js', import.meta.url), { type: 'module' })
    w.onmessage = (e) => {
      const { out, stride, h } = e.data
      const t = new THREE.DataTexture(out, stride, h, THREE.RGBAFormat, THREE.UnsignedByteType)
      t.colorSpace = THREE.SRGBColorSpace
      t.generateMipmaps = true
      t.minFilter = THREE.LinearMipmapLinearFilter
      t.magFilter = THREE.LinearFilter
      t.anisotropy = 4
      t.needsUpdate = true
      w.terminate()
      resolve(t)
    }
    w.postMessage({ low })
  })
  atlasCache[key].then(onReady)
}

function Clouds({ count }) {
  const mesh = useRef()
  const { geo, mat } = useMemo(() => {
    const r = rng(77)
    const g = new THREE.InstancedBufferGeometry()
    const base = new THREE.PlaneGeometry(1, 1)
    base.translate(0, 0.5, 0)
    g.index = base.index
    g.setAttribute('position', base.attributes.position)
    g.setAttribute('uv', base.attributes.uv)
    const pos = new Float32Array(count * 3), sc = new Float32Array(count * 3), cell = new Float32Array(count), alpha = new Float32Array(count)
    const items = []
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2
      const bank = r() < 0.65 // most of the clouds sit in a band round the horizon
      const dist = bank ? 260 + r() * 300 : 150 + Math.pow(r(), 0.7) * 400
      const y = bank ? 6 + r() * 70 : -30 + r() * 120
      const w = bank ? 170 + r() * 260 : 60 + r() * 110 + dist * 0.2
      items.push({ x: Math.cos(a) * dist, y, z: Math.sin(a) * dist, w, h: w * (0.34 + r() * 0.16), cell: Math.floor(r() * CLOUD_SHAPES), spd: 0.4 + r() * 0.9, d: dist })
    }
    items.sort((a, b) => b.d - a.d) // far to near
    items.forEach((it, i) => {
      pos.set([it.x, it.y, it.z], i * 3)
      sc.set([it.w, it.h, it.spd], i * 3)
      cell[i] = it.cell
      alpha[i] = 0.85 + r() * 0.15
    })
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3))
    g.setAttribute('iSc', new THREE.InstancedBufferAttribute(sc, 3))
    g.setAttribute('iCell', new THREE.InstancedBufferAttribute(cell, 1))
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(alpha, 1))
    g.instanceCount = count
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: true,
      uniforms: { uMap: { value: new THREE.DataTexture(new Uint8Array([200, 210, 230, 0]), 1, 1) }, uTime: { value: 0 }, uSun: { value: SUN_DIR }, uShow: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 iPos; attribute vec3 iSc; attribute float iCell; attribute float iA;
        uniform float uTime; uniform vec3 uSun; varying vec2 vUv; varying float vA; varying float vD; varying float vB;
        void main(){
          vec3 c = iPos; c.x = mod(c.x + uTime * iSc.z + 700.0, 1400.0) - 700.0;
          vec3 wc = (modelMatrix * vec4(c, 1.0)).xyz;
          vec3 toCam = cameraPosition - wc; toCam.y = 0.0;
          vec3 r = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-4));
          vec3 p = wc + r * position.x * iSc.x + vec3(0.0, 1.0, 0.0) * position.y * iSc.y;
          vUv = (uv + vec2(iCell, 0.0)) * vec2(1.0 / 3.0, 0.5);
          vec2 vd = normalize(-toCam.xz + vec2(1e-4)); vec2 sd = normalize(uSun.xz);
          vB = smoothstep(-0.45, 0.45, dot(vd, sd));
          vD = length(cameraPosition - wc);
          vA = iA;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform float uShow; varying vec2 vUv; varying float vA; varying float vD; varying float vB;
        void main(){
          vec4 t = mix(texture2D(uMap, vUv), texture2D(uMap, vUv + vec2(0.0, 0.5)), vB);
          float fade = smoothstep(900.0, 650.0, vD) * smoothstep(8.0, 40.0, vD);
          vec3 col = mix(t.rgb, vec3(0.72, 0.83, 0.95), smoothstep(250.0, 800.0, vD) * 0.5);
          gl_FragColor = vec4(col, t.a * vA * fade * uShow);
          if (gl_FragColor.a < 0.003) discard;
        }`,
    })
    return { geo: g, mat: m }
  }, [count])
  useEffect(() => {
    let dead = false
    loadCloudAtlas(count < 30, (tex) => { if (!dead) { mat.uniforms.uMap.value = tex; mat.userData.ready = performance.now() } })
    return () => { dead = true }
  }, [mat, count])
  useFrame((s) => {
    mat.uniforms.uTime.value = s.clock.elapsedTime
    const rd = mat.userData.ready
    mat.uniforms.uShow.value = rd ? Math.min(1, (performance.now() - rd) / 2500) : 0 // fade in once baked
  })
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  return <mesh ref={mesh} geometry={geo} material={mat} renderOrder={-4} frustumCulled={false} />
}

// ---- birds ----
// A gull built from a lathed body and head, a hooked beak, a fanned tail and two cambered wings (10 x 4 quads each), with
// a feathered trailing edge and dark primaries cut in the shader. Wings flap in bursts and glide between; the sun shines
// through the thin wings from behind.
function birdGeometry() {
  const P = [], N = [], UV = [], PT = []
  const push = (p, n, uv, part) => { P.push(...p); N.push(...n); UV.push(...uv); PT.push(part) }
  const norm = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l] }
  // body + head: rings along z, (z, rx, ry)
  const prof = [[-0.215, 0, 0], [-0.205, 0.026, 0.026], [-0.18, 0.04, 0.04], [-0.15, 0.043, 0.042], [-0.11, 0.039, 0.039], [-0.07, 0.058, 0.06], [0.0, 0.078, 0.075], [0.08, 0.07, 0.065], [0.18, 0.045, 0.04], [0.26, 0.022, 0.018], [0.3, 0, 0]]
  const SEG = 14
  const ring = (i, a) => {
    const [z, rx, ry] = prof[i], zp = prof[Math.max(0, i - 1)], zn = prof[Math.min(prof.length - 1, i + 1)]
    const dr = ((zn[1] + zn[2]) - (zp[1] + zp[2])) / 2 / ((zn[0] - zp[0]) || 1)
    const c = Math.cos(a), s = Math.sin(a)
    return { p: [c * rx, s * ry - 0.004, z], n: norm([c, s, -dr * 1.2]) }
  }
  for (let i = 0; i < prof.length - 1; i++) {
    for (let k = 0; k < SEG; k++) {
      const a0 = (k / SEG) * 6.2832, a1 = ((k + 1) / SEG) * 6.2832
      const A = ring(i, a0), B = ring(i, a1), C = ring(i + 1, a0), D = ring(i + 1, a1)
      for (const t of [[A, B, C], [B, D, C]]) t.forEach((v) => push(v.p, v.n, [0, 0], 0))
    }
  }
  // beak: a short cone
  const bz0 = -0.205, bz1 = -0.272
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * 6.2832, a1 = ((k + 1) / 8) * 6.2832
    const v = (a, z, r) => [Math.cos(a) * r, Math.sin(a) * r * 0.8 - 0.006 - (z === bz1 ? 0.004 : 0), z]
    const n0 = [Math.cos(a0), Math.sin(a0), -0.4], n1 = [Math.cos(a1), Math.sin(a1), -0.4]
    push(v(a0, bz0, 0.017), n0, [0, 0], 2); push(v(a1, bz0, 0.017), n1, [0, 0], 2); push(v(a0, bz1, 0.0), n0, [0, 0], 2)
  }
  // tail: a fan of five feathers
  for (let f = 0; f < 5; f++) {
    const x0 = (f - 2.5) * 0.026, x1 = (f - 1.5) * 0.026, xt0 = x0 * 1.3, xt1 = x1 * 1.3
    const n = [0, 1, 0]
    push([x0 * 0.4, 0.0, 0.22], n, [f / 5, 0], 3); push([x1 * 0.4, 0.0, 0.22], n, [(f + 1) / 5, 0], 3); push([xt0, 0.0, 0.4], n, [f / 5, 1], 3)
    push([x1 * 0.4, 0.0, 0.22], n, [(f + 1) / 5, 0], 3); push([xt1, 0.0, 0.4], n, [(f + 1) / 5, 1], 3); push([xt0, 0.0, 0.4], n, [f / 5, 1], 3)
  }
  // wings: leading / trailing edge stations (x is the span, z the chord line)
  const lead = [[0.03, -0.09], [0.3, -0.15], [0.62, -0.1], [0.9, 0.0], [1.0, 0.13]]
  const trail = [[0.03, 0.17], [0.3, 0.18], [0.62, 0.17], [0.9, 0.18], [1.0, 0.2]]
  const at = (arr, t) => { const f = t * (arr.length - 1), i = Math.min(arr.length - 2, Math.floor(f)), u = f - i, w = u * u * (3 - 2 * u); return [arr[i][0] + (arr[i + 1][0] - arr[i][0]) * w, arr[i][1] + (arr[i + 1][1] - arr[i][1]) * w] }
  const NS = 10, NC = 4
  const wv = (t, c, s) => {
    const l = at(lead, t), r = at(trail, t)
    const z = l[1] + (r[1] - l[1]) * c
    const y = 0.012 + 0.05 * t * t + 0.03 * Math.sin(Math.PI * c) * (1 - 0.6 * t) - 0.012 * c
    return { p: [l[0] * s, y, z], uv: [t, c] }
  }
  for (const s of [1, -1]) {
    for (let i = 0; i < NS; i++) {
      for (let j = 0; j < NC; j++) {
        const A = wv(i / NS, j / NC, s), B = wv((i + 1) / NS, j / NC, s), C = wv(i / NS, (j + 1) / NC, s), D = wv((i + 1) / NS, (j + 1) / NC, s)
        for (const t of [[A, B, C], [B, D, C]]) t.forEach((v) => push(v.p, [0, 1, 0], v.uv, 1))
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2))
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(PT, 1))
  return g
}

function Birds({ flocks }) {
  const { mesh, mat, count } = useMemo(() => {
    const r = rng(5)
    const base = birdGeometry()
    let count = 0
    flocks.forEach((f) => (count += f.n))
    const g = new THREE.InstancedBufferGeometry()
    for (const k of ['position', 'normal', 'uv', 'aPart']) g.setAttribute(k, base.attributes[k])
    const c = new Float32Array(count * 3), p = new Float32Array(count * 4), s = new Float32Array(count * 2)
    let k = 0
    for (const f of flocks) {
      const phase0 = r() * 6.28
      for (let i = 0; i < f.n; i++, k++) {
        c.set([f.c[0] + (r() - 0.5) * 2, f.c[1] + (r() - 0.5) * f.spread, f.c[2] + (r() - 0.5) * 2], k * 3)
        // radius, angular speed, phase, bob
        p.set([f.r * (1 + (r() - 0.5) * 0.12), f.w * (1 + (r() - 0.5) * 0.06), phase0 + (i - f.n / 2) * 0.05 + r() * 0.04, 0.8 + r() * 1.6], k * 4)
        s.set([f.size * (0.85 + r() * 0.3), 6 + r() * 3], k * 2)
      }
    }
    g.setAttribute('iC', new THREE.InstancedBufferAttribute(c, 3))
    g.setAttribute('iP', new THREE.InstancedBufferAttribute(p, 4))
    g.setAttribute('iS', new THREE.InstancedBufferAttribute(s, 2))
    g.instanceCount = count
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: true,
      uniforms: { uTime: { value: 0 }, uSun: { value: SUN_DIR } },
      vertexShader: /* glsl */ `
        attribute vec3 iC; attribute vec4 iP; attribute vec2 iS; attribute float aPart;
        uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vNl; varying vec3 vLocal; varying float vPart;
        void main(){
          float a = iP.z + uTime * iP.y;
          vec3 pos = iC + vec3(cos(a) * iP.x, sin(uTime * 0.31 + iP.z * 3.0) * iP.w, sin(a) * iP.x);
          float dirn = sign(iP.y);
          vec3 fwd = normalize(vec3(-sin(a) * dirn, sin(uTime * 0.31 + iP.z * 3.0) * 0.03, cos(a) * dirn));
          vec3 up0 = vec3(0.0, 1.0, 0.0);
          vec3 right = normalize(cross(fwd, up0));
          vec3 up = cross(right, fwd);
          float bank = -0.35 * dirn;
          vec3 r2 = right * cos(bank) + up * sin(bank);
          vec3 u2 = up * cos(bank) - right * sin(bank);
          float flapT = uTime * iS.y + iP.z * 7.0;
          // gulls glide most of the time and flap in bursts
          float burst = smoothstep(-0.2, 0.6, sin(uTime * 0.23 + iP.z * 5.0));
          float amp = mix(0.05, 0.42, burst);
          vec3 local = position; vec3 nl = normal;
          if (aPart > 0.5 && aPart < 1.5) {
            float x = position.x, ax = abs(x);
            float flap = sin(flapT) * amp * pow(ax, 1.3) + cos(flapT) * 0.06 * amp * x * x;
            float slope = sin(flapT) * amp * 1.3 * pow(max(ax, 0.001), 0.3) * sign(x);
            local = vec3(x * (1.0 - 0.1 * abs(sin(flapT)) * burst), position.y + flap, position.z);
            nl = normalize(vec3(-slope, 1.0, 0.0));
          }
          vec3 world = pos + (r2 * local.x + u2 * local.y - fwd * local.z) * iS.x;
          vN = r2 * nl.x + u2 * nl.y - fwd * nl.z;
          vNl = nl; vLocal = position; vUv = uv; vPart = aPart;
          gl_Position = projectionMatrix * viewMatrix * (modelMatrix * vec4(world, 1.0));
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun; varying vec2 vUv; varying vec3 vN; varying vec3 vNl; varying vec3 vLocal; varying float vPart;
        void main(){
          bool wing = vPart > 0.5 && vPart < 1.5;
          if (wing) {
            // the primaries: a feathered trailing edge near the tip
            float fing = 1.0 - 0.3 * smoothstep(0.55, 0.98, vUv.x) * (0.3 + 0.7 * abs(sin(vUv.x * 36.0)));
            if (vUv.y > fing) discard;
          }
          vec3 n = normalize(vN);
          bool back = !gl_FrontFacing;
          if (back) n = -n;
          float ndl = dot(n, uSun);
          vec3 white = vec3(0.93, 0.93, 0.91), mantle = vec3(0.56, 0.6, 0.66);
          vec3 base = white;
          float up = (back ? -vNl.y : vNl.y); // >0 on the top surface
          if (wing) {
            float tip = smoothstep(0.78, 0.86, vUv.x);
            float edge = smoothstep(0.84, 0.97, vUv.y);
            vec3 topc = mix(mantle, white, edge * 0.85);
            base = up > 0.0 ? topc : mix(vec3(0.86, 0.87, 0.88), white, edge);
            base = mix(base, vec3(0.05, 0.055, 0.065), tip * (1.0 - smoothstep(0.1, 0.45, vUv.y) * 0.0) * (up > 0.0 ? 0.92 : 0.8));
            base *= 0.93 + 0.07 * sin(vUv.x * 80.0 + vUv.y * 5.0);
            base = mix(base, white, (1.0 - smoothstep(0.0, 0.14, abs(vUv.x - 0.9))) * 0.0);
          } else if (vPart > 1.5 && vPart < 2.5) {
            base = vec3(0.95, 0.68, 0.16);
          } else if (vPart > 2.5) {
            base = mix(white, vec3(0.7, 0.72, 0.76), 0.15);
          } else {
            base = mix(white, mantle, smoothstep(0.15, 0.7, vNl.y) * smoothstep(-0.12, -0.02, vLocal.z));
            vec3 e = abs(vec3(abs(vLocal.x) - 0.031, vLocal.y - 0.012, vLocal.z + 0.172));
            if (length(e) < 0.0085 && vLocal.z < -0.14) base = vec3(0.04);
          }
          vec3 amb = mix(vec3(0.46, 0.53, 0.68), vec3(0.78, 0.83, 0.92), n.y * 0.5 + 0.5);
          float lit = clamp(ndl * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = base * (amb * 0.5 + vec3(1.0, 0.95, 0.86) * 0.62 * lit * lit);
          // thin feathers glow when the sun is behind them
          if (wing) col += base * vec3(1.0, 0.9, 0.7) * 0.4 * max(0.0, -ndl);
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
    const mesh = new THREE.Mesh(g, m)
    mesh.frustumCulled = false
    return { mesh, mat: m, count }
  }, [flocks])
  useFrame((s) => { mat.uniforms.uTime.value = s.clock.elapsedTime })
  useEffect(() => () => { mesh.geometry.dispose(); mat.dispose() }, [mesh, mat])
  return <primitive object={mesh} />
}

const FLOCKS = [
  { n: 6, c: [-12, 10, -42], r: 16, w: 0.06, spread: 5, size: 1.8 }, //   a loose flock wheeling ahead and to the left
  { n: 5, c: [16, 16, -60], r: 22, w: -0.045, spread: 7, size: 2.3 }, //   another, higher, to the right
  { n: 3, c: [2, 3, -14], r: 9, w: -0.1, spread: 2.5, size: 1.4 }, //      three gulls close in, circling the other way
  { n: 2, c: [0, -3, 2], r: 10, w: 0.12, spread: 2, size: 1.3 }, //       a pair that wheels round under the island
  { n: 7, c: [-60, 24, -120], r: 30, w: 0.03, spread: 9, size: 3.2 }, //  a distant flock, small against the clouds
  { n: 9, c: [70, 30, -150], r: 36, w: -0.025, spread: 10, size: 3.6 }, // and another
]

export default function IslandSky({ cfg }) {
  const low = cfg.dust < 50
  return (
    <>
      <SkyDome />
      <CloudSea />
      <Clouds count={low ? 20 : 36} />
      <Birds flocks={FLOCKS} />
    </>
  )
}
