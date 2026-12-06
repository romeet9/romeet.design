import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { usePBR } from './assets'
import { rng } from './rand'
import { useLeafMaterial, gust } from './Trees'
import { tuftGeometry, grassMaterial } from './Grass'
import { bakeTree, bakeShrub } from './FarIslands'
import { SUN_DIR } from './IslandSky'
import { R_ISLAND, DESK_Y } from './islandPath'
import { DESK } from './DeskSetup'

// The desk island's greenery, built the way the park's is: the park's lawn tufts (curved blades, wind), leaf-card shrubs round the rim, and
// one tree whose crown stands on the line from the desk to the sun, so the sun reaches the desk through its leaves: the leaf cards are
// alpha-cut and cast leaf-shaped shadows (the same trick as the park's canopies), and they sway a little so the dapple moves.

const SPEC = { seed: 301, h: 1.5, tr: 0.055, cy: 1.95, rx: 1.15, ry: 0.5, cards: 850, blobs: 7, size: 0.17 }
const onDeck = (x, z) => x > -2.0 && x < 1.95 && z > -0.95 && z < 1.8

// ---- the sun coming through the leaves ----
// Soft shafts (additive, camera-facing about their own axis) that run from the crown down the sun's direction and land on the desk
// and the deck, each with a slow shimmer along its length, plus a few dust motes drifting in the light. One draw each; no extra
// lights, no render passes.
const SUNLINE = SUN_DIR.clone().negate() // the way the light travels
function SunShafts({ low }) {
  const mat = useMemo(() => {
    const r = rng(77), N = low ? 12 : 22
    const pos = [], uv = [], st = [], idx = []
    const dc = new THREE.Vector3((DESK.x0 + DESK.x1) / 2, DESK_Y, DESK.zc)
    for (let i = 0; i < N; i++) {
      // land on the desk or just beyond it, start at crown height up the sun line
      const lx = dc.x + (r() - 0.5) * 2.0, lz = dc.z + (r() - 0.5) * 1.5
      const top = SPEC.cy + 0.2 + r() * 0.25
      const land = new THREE.Vector3(lx, DESK_Y + (r() < 0.4 ? 0 : -0.62), lz) // some end on the desk, some carry on to the deck
      const len = (top - land.y) / SUN_DIR.y
      const start = land.clone().addScaledVector(SUN_DIR, len)
      const w = 0.09 + r() * 0.2, seed = r()
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        pos.push(start.x, start.y, start.z); uv.push(u, v); st.push(len, w, seed, 0.6 + r() * 0.4)
      }
      const o = i * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('aS', new THREE.Float32BufferAttribute(st, 4))
    g.setIndex(idx)
    g.boundingSphere = new THREE.Sphere(dc, 6)
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false,
      uniforms: { uTime: { value: 0 }, uDir: { value: SUNLINE }, uI: { value: 0.5 }, uCol: { value: new THREE.Color('#ffe9c2') } },
      vertexShader: /* glsl */ `
        attribute vec4 aS; uniform vec3 uDir; varying vec2 vUv; varying vec4 vS; varying vec3 vW;
        void main(){
          vUv = uv; vS = aS;
          vec3 start = (modelMatrix * vec4(position, 1.0)).xyz;
          vec3 c = start + uDir * aS.x * uv.y;
          vec3 side = normalize(cross(uDir, cameraPosition - c));
          vec3 w = c + side * (uv.x - 0.5) * aS.y * (0.7 + 0.8 * uv.y); // the shaft widens as it falls
          vW = w;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uI; uniform vec3 uCol; varying vec2 vUv; varying vec4 vS; varying vec3 vW;
        void main(){
          float a = 1.0 - abs(2.0 * vUv.x - 1.0);
          a = pow(smoothstep(0.0, 1.0, a), 1.7);
          float v = vUv.y;
          float along = smoothstep(0.0, 0.16, v) * (1.0 - smoothstep(0.62, 1.0, v));
          float sh = 0.62 + 0.38 * sin(v * 7.0 - uTime * 0.35 + vS.z * 40.0) * sin(v * 3.1 + uTime * 0.21 + vS.z * 17.0);
          float flick = 0.8 + 0.2 * sin(uTime * 0.5 + vS.z * 30.0);
          float near = smoothstep(0.3, 1.4, distance(cameraPosition, vW));
          float al = a * along * sh * flick * vS.w * near * uI;
          gl_FragColor = vec4(uCol * al, al);
        }`,
    })
    m.userData.geo = g
    return m
  }, [low])
  const motes = useMemo(() => {
    const r = rng(91), n = low ? 40 : 90, pos = new Float32Array(n * 3), ph = new Float32Array(n)
    for (let i = 0; i < n; i++) { pos[i * 3] = -2 + r() * 3.2; pos[i * 3 + 1] = 0.3 + r() * 1.8; pos[i * 3 + 2] = -1.4 + r() * 2.8; ph[i] = r() * 6.283 }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(-0.5, 1.2, 0), 5)
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
      uniforms: { uTime: { value: 0 }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float aPh; uniform float uTime, uPx; varying float vA;
        void main(){
          vec3 p = position + vec3(sin(uTime * 0.13 + aPh * 3.0) * 0.18, sin(uTime * 0.17 + aPh) * 0.12 + uTime * 0.0, cos(uTime * 0.11 + aPh * 2.0) * 0.18);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = uPx * (2.2 + 1.6 * fract(aPh * 7.0)) * 2.0 / max(0.4, -mv.z);
          vA = (0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 0.6 + aPh * 5.0))) * smoothstep(0.3, 0.9, -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main(){ vec2 d = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(d)); a *= a; gl_FragColor = vec4(vec3(1.0, 0.93, 0.78) * a * vA * 0.7, a * vA * 0.7); }`,
    })
    return { g, m }
  }, [low])
  useFrame(({ clock, gl }) => {
    const t = clock.elapsedTime
    mat.uniforms.uTime.value = t
    motes.m.uniforms.uTime.value = t
    motes.m.uniforms.uPx.value = gl.getPixelRatio() * gl.domElement.height / 900
  })
  return (
    <>
      <mesh geometry={mat.userData.geo} material={mat} frustumCulled={false} renderOrder={5} />
      <points geometry={motes.g} material={motes.m} frustumCulled={false} renderOrder={6} />
    </>
  )
}

export default function IslandFoliage({ cfg }) {
  const leafBase = useLeafMaterial()
  const barkTex = usePBR('bark', [1.5, 2])
  const low = cfg.dust < 50
  const sway = useRef()
  const kit = useMemo(() => {
    const leaf = leafBase.clone()
    leaf.vertexColors = true
    leaf.emissive = new THREE.Color('#2e4a1a'); leaf.emissiveIntensity = 0.08
    const bark = new THREE.MeshStandardMaterial({ ...barkTex, color: '#d6cfc0', roughness: 1, normalScale: new THREE.Vector2(1.3, 1.3) })
    const tree = bakeTree(SPEC)
    // the crown sits on the ray from the middle of the desk toward the sun, at crown height; the trunk leans out from the island's rim to reach it
    const dc = new THREE.Vector3((DESK.x0 + DESK.x1) / 2, DESK_Y, DESK.zc)
    const crown = dc.clone().addScaledVector(SUN_DIR, (SPEC.cy - DESK_Y) / SUN_DIR.y)
    const dir = new THREE.Vector2(crown.x, crown.z).normalize()
    const base = new THREE.Vector3(dir.x * R_ISLAND * 0.83, 0, dir.y * R_ISLAND * 0.83)
    const lean = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), crown.clone().sub(base).normalize())
    // shrubs round the rim, off the deck
    const r = rng(17), shrubs = []
    while (shrubs.length < (low ? 8 : 13)) {
      const a = r() * Math.PI * 2, rr = R_ISLAND * (0.78 + r() * 0.16), x = Math.cos(a) * rr, z = Math.sin(a) * rr
      if (onDeck(x, z)) continue
      shrubs.push({ p: [x, -0.01, z], s: 0.8 + r() * 0.7, ry: r() * 6.283 })
    }
    // lawn: the park's tufts, the same tints, round the deck
    const geos = [tuftGeometry(r), tuftGeometry(r), tuftGeometry(r)]
    const uni = { uTime: { value: 0 }, uGust: { value: 0.5 } }
    const grass = grassMaterial(uni)
    const tints = ['#ffffff', '#ebe5c4', '#d6dcb6', '#f1e3b4', '#c9d1a6']
    const n = low ? 900 : 1900, per = [[], [], []]
    for (let k = 0; k < n * 3 && per[0].length + per[1].length + per[2].length < n; k++) {
      const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * R_ISLAND * 0.94, x = Math.cos(a) * rr, z = Math.sin(a) * rr
      if (onDeck(x, z)) continue
      per[k % 3].push([x, z])
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color()
    const meshes = per.map((pts, gi) => {
      const mesh = new THREE.InstancedMesh(geos[gi], grass, pts.length)
      pts.forEach(([x, z], i) => {
        const s = 1.0 + r() * 0.55
        m4.compose(new THREE.Vector3(x, -0.02, z), q.setFromAxisAngle(Y, r() * Math.PI * 2), new THREE.Vector3(s, s * (0.85 + r() * 0.4), s))
        mesh.setMatrixAt(i, m4)
        mesh.setColorAt(i, c.set(tints[Math.floor(r() * tints.length)]).multiplyScalar(0.85 + r() * 0.25))
      })
      mesh.receiveShadow = true
      mesh.computeBoundingSphere()
      return mesh
    })
    return { leaf, bark, tree, base, lean, shrubs, shrubGeo: bakeShrub(5), meshes, uni, grass }
  }, [leafBase, barkTex, low])
  const shrubRef = useRef()
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion()
    kit.shrubs.forEach((s, i) => {
      m.compose(new THREE.Vector3(...s.p), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.ry), new THREE.Vector3(s.s, s.s * 0.9, s.s))
      shrubRef.current.setMatrixAt(i, m)
    })
    shrubRef.current.instanceMatrix.needsUpdate = true
  }, [kit])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime, g = gust(t)
    kit.uni.uTime.value = t; kit.uni.uGust.value = g
    if (sway.current) {
      const amp = 0.03
      sway.current.rotation.x = amp * g * Math.sin(t * 0.9) + amp * 0.15 * Math.sin(t * 4.1)
      sway.current.rotation.z = amp * g * Math.cos(t * 0.7) + amp * 0.6 * g
    }
  })
  const pivot = SPEC.h * 0.9
  return (
    <group>
      <group position={kit.base.toArray()} quaternion={kit.lean}>
        <mesh geometry={kit.tree.bark} material={kit.bark} castShadow receiveShadow />
        <group ref={sway} position={[0, pivot, 0]}>
          <mesh geometry={kit.tree.leaf} material={kit.leaf} position={[0, -pivot, 0]} castShadow receiveShadow />
        </group>
      </group>
      <instancedMesh ref={shrubRef} args={[kit.shrubGeo, kit.leaf, kit.shrubs.length]} castShadow receiveShadow frustumCulled={false} />
      {kit.meshes.map((m, i) => <primitive key={i} object={m} />)}
      <SunShafts low={low} />
    </group>
  )
}
