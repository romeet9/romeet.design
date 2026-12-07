import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { usePBR } from './assets'
import { rng } from './rand'
import { SUN_E } from './cinema'
import { SUN_DIR } from './IslandSky'
import { R_ISLAND, DESK_Y } from './islandPath'
import FarIslands from './FarIslands'
import DeskSetup from './DeskSetup'
import IslandFoliage from './IslandFoliage'

// The island itself: a rock with a grassy top, an oak deck, a modern desk, one chair, and the small things on the desk.
// Everything is lit by one shadow-casting sun (a tight shadow frustum round the desk) and the park's sky environment.

const hash3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s) }
const noise3 = (x, y, z) => {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z)
  const fx = x - ix, fy = y - iy, fz = z - iz
  const u = (t) => t * t * (3 - 2 * t)
  const a = u(fx), b = u(fy), c = u(fz)
  const l = (p, q, t) => p + (q - p) * t
  const v = (i, j, k) => hash3(ix + i, iy + j, iz + k)
  return l(l(l(v(0, 0, 0), v(1, 0, 0), a), l(v(0, 1, 0), v(1, 1, 0), a), b), l(l(v(0, 0, 1), v(1, 0, 1), a), l(v(0, 1, 1), v(1, 1, 1), a), b), c)
}

// radial profile (r as a share of the island radius, y in metres): a flat top, a rounded lip, then the rock tapering to a point
const PROFILE = [[0, 0], [0.3, 0], [0.62, 0], [0.86, 0], [0.96, -0.03], [1.0, -0.12], [1.02, -0.3], [0.99, -0.6], [0.9, -1.05], [0.78, -1.7], [0.62, -2.5], [0.46, -3.4], [0.3, -4.3], [0.15, -5.1], [0.04, -5.7], [0, -5.9]]
const SUB = 5
const SMOOTH = (() => {
  const curve = new THREE.SplineCurve(PROFILE.map((p) => new THREE.Vector2(p[0], p[1])))
  const n = (PROFILE.length - 1) * SUB
  return Array.from({ length: n + 1 }, (_, i) => { const v = curve.getPoint(i / n); return [Math.max(0, v.x), v.y] })
})()
const LIP = 5 * SUB // ring index where the grass ends and the rock begins

function ringGeometry(a, b, seg, rock) {
  const pos = [], uv = [], col = [], idx = []
  const R = R_ISLAND
  for (let j = a; j <= b; j++) {
    const [rf, y0] = SMOOTH[j]
    for (let i = 0; i <= seg; i++) {
      const th = (i / seg) * Math.PI * 2
      const depth = Math.min(1, Math.max(0, -y0 / 5.5))
      const outline = 1 + 0.07 * Math.sin(th * 3 + 1.2) + 0.045 * Math.sin(th * 5 + 0.4) + 0.03 * Math.sin(th * 9 + 2.0)
      let r = R * rf * outline
      let y = y0
      if (rock || j > 3 * SUB) {
        const n = noise3(Math.cos(th) * 1.3 * (1 + rf), y0 * 0.9, Math.sin(th) * 1.3 * (1 + rf))
        const n2 = noise3(Math.cos(th) * 4.1, y0 * 2.6, Math.sin(th) * 4.1)
        const k = Math.min(1, depth * 2.2 + (j >= LIP ? 0.25 : 0))
        r += (n - 0.5) * 0.75 * k * Math.max(0.2, rf) + (n2 - 0.5) * 0.14 * k
        y += (n - 0.5) * 0.5 * k
      }
      const x = Math.cos(th) * r, z = Math.sin(th) * r
      pos.push(x, y, z)
      if (rock) uv.push((i / seg) * 9, -y * 0.55)
      else uv.push(x * 0.55, z * 0.55)
      // top: green to a mossy lip; rock: warm grey, darker with depth
      if (rock) {
        const d = 1 - depth * 0.45
        col.push(1.0 * d, 0.93 * d, 0.84 * d)
      } else col.push(1, 1, 1)
    }
  }
  const rows = b - a
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const p = j * (seg + 1) + i, q = p + 1, r2 = p + seg + 1, s = r2 + 1
    idx.push(p, q, r2, q, s, r2) // wound so the normals face up on the top and out on the rock
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  const nrm = g.attributes.normal
  for (let j = 0; j <= rows; j++) { // close the seam: both edge vertices share one normal
    const a = j * (seg + 1), b = a + seg
    const x = nrm.getX(a) + nrm.getX(b), y = nrm.getY(a) + nrm.getY(b), z = nrm.getZ(a) + nrm.getZ(b)
    const l = Math.hypot(x, y, z) || 1
    nrm.setXYZ(a, x / l, y / l, z / l); nrm.setXYZ(b, x / l, y / l, z / l)
  }
  return g
}

// wood: long grain, plank seams, a few knots; used for the deck and the desk top
function woodTexture(base, dark, planks, seed, w = 1024, h = 1024) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')
  const r = rng(seed)
  g.fillStyle = base
  g.fillRect(0, 0, w, h)
  const ph = h / planks
  for (let p = 0; p < planks; p++) {
    const y0 = p * ph
    g.fillStyle = `rgba(${r() < 0.5 ? '255,235,200' : '60,35,15'},${0.03 + r() * 0.05})`
    g.fillRect(0, y0, w, ph)
    for (let i = 0; i < 90; i++) {
      const y = y0 + r() * ph
      g.strokeStyle = `rgba(${dark},${0.04 + r() * 0.09})`
      g.lineWidth = 0.6 + r() * 1.6
      g.beginPath()
      g.moveTo(0, y)
      const amp = 1 + r() * 3, f = 0.004 + r() * 0.01, ph0 = r() * 6
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * f + ph0) * amp)
      g.stroke()
    }
    if (r() < 0.6) { // a knot
      const kx = r() * w, ky = y0 + ph * (0.3 + r() * 0.4)
      for (let k = 5; k > 0; k--) { g.strokeStyle = `rgba(${dark},0.18)`; g.lineWidth = 1.2; g.beginPath(); g.ellipse(kx, ky, k * 9, k * 3.2, 0, 0, 7); g.stroke() }
    }
    g.fillStyle = 'rgba(40,24,10,0.32)'
    g.fillRect(0, y0, w, 2)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

function Rock({ cfg }) {
  const grass = usePBR('grass', [1, 1])
  const granite = usePBR('wall', [1, 1])
  const top = useMemo(() => ringGeometry(0, LIP, 128, false), [])
  const rock = useMemo(() => ringGeometry(LIP, SMOOTH.length - 1, 128, true), [])
  const rootsGeo = useMemo(() => {
    // roots and trailing vines hanging from the underside
    const r = rng(12)
    const parts = []
    for (let i = 0; i < 26; i++) {
      const th = r() * Math.PI * 2, rf = 0.55 + r() * 0.4
      const x = Math.cos(th) * R_ISLAND * rf, z = Math.sin(th) * R_ISLAND * rf
      const len = 0.5 + r() * 1.7
      const pts = []
      for (let k = 0; k <= 6; k++) pts.push(new THREE.Vector3(x + Math.sin(k * 0.9 + i) * 0.06 * k, -0.3 - (1 - rf) * 1.8 - (k / 6) * len, z + Math.cos(k * 0.7 + i) * 0.06 * k))
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.02 + r() * 0.035, 6, false)
      parts.push(g)
    }
    const merged = new THREE.BufferGeometry()
    let nv = 0, ni = 0
    parts.forEach((p) => { nv += p.attributes.position.count; ni += p.index.count })
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), I = new Uint32Array(ni)
    let vo = 0, io = 0
    parts.forEach((p) => {
      P.set(p.attributes.position.array, vo * 3); N.set(p.attributes.normal.array, vo * 3)
      for (let k = 0; k < p.index.count; k++) I[io + k] = p.index.array[k] + vo
      vo += p.attributes.position.count; io += p.index.count
    })
    merged.setAttribute('position', new THREE.BufferAttribute(P, 3))
    merged.setAttribute('normal', new THREE.BufferAttribute(N, 3))
    merged.setIndex(new THREE.BufferAttribute(I, 1))
    return merged
  }, [])
  return (
    <group>
      <mesh geometry={top} receiveShadow>
        <meshStandardMaterial {...grass} color="#86c552" roughness={1} />
      </mesh>
      <mesh geometry={rock} receiveShadow castShadow>
        <meshStandardMaterial map={granite.map} normalMap={granite.normalMap} roughnessMap={granite.roughnessMap} vertexColors color="#cdbfae" roughness={1} envMapIntensity={1.4} />
      </mesh>
      <mesh geometry={rootsGeo} castShadow>
        <meshStandardMaterial color="#6b5439" roughness={0.9} />
      </mesh>
    </group>
  )
}

// tufts of grass round the deck, swaying in a light wind
function GrassBlades({ count }) {
  const { geo, mat } = useMemo(() => {
    const r = rng(9)
    const blade = new THREE.BufferGeometry()
    blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.007, 0, 0, 0.007, 0, 0, -0.005, 0.5, 0, 0.005, 0.5, 0, 0, 1, 0], 3))
    blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4])
    const g = new THREE.InstancedBufferGeometry()
    g.index = blade.index
    g.setAttribute('position', blade.attributes.position)
    const off = [], sc = []
    while (off.length < count * 3) {
      const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * R_ISLAND * 0.93
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr
      if (x > -2.0 && x < 1.95 && z > -0.95 && z < 1.8) continue // the deck, with a margin
      off.push(x, 0.0, z)
      sc.push(0.045 + r() * 0.1, r() * 6.28, r())
    }
    g.setAttribute('iOff', new THREE.InstancedBufferAttribute(new Float32Array(off), 3))
    g.setAttribute('iSc', new THREE.InstancedBufferAttribute(new Float32Array(sc), 3))
    g.instanceCount = count
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      fog: false,
      uniforms: { uTime: { value: 0 }, uSun: { value: SUN_DIR } },
      vertexShader: /* glsl */ `
        attribute vec3 iOff; attribute vec3 iSc; uniform float uTime; varying float vH; varying float vR;
        void main(){
          float h = position.y;
          float sway = sin(uTime * 1.3 + iOff.x * 1.7 + iOff.z * 1.1) * 0.05 + sin(uTime * 2.7 + iSc.y) * 0.015;
          vec3 p = vec3(position.x * cos(iSc.y) , position.y * iSc.x, position.x * sin(iSc.y));
          p.x += sway * h * h * iSc.x * 3.0; p.z += sway * 0.6 * h * h * iSc.x * 3.0;
          p.x += h * h * iSc.x * 0.5 * cos(iSc.y * 2.0);
          vH = h; vR = iSc.z;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p + iOff, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vH; varying float vR; uniform vec3 uSun;
        void main(){
          vec3 root = vec3(0.05, 0.12, 0.03), tip = mix(vec3(0.3, 0.47, 0.1), vec3(0.52, 0.64, 0.18), vR);
          vec3 c = mix(root, tip, vH) * (0.8 + 0.5 * uSun.y);
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
    return { geo: g, mat: m }
  }, [count])
  useFrame((s) => { mat.uniforms.uTime.value = s.clock.elapsedTime })
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  return <mesh geometry={geo} material={mat} frustumCulled={false} />
}

function Furniture({ cfg }) {
  const deckTex = useMemo(() => { const t = woodTexture('#dcc59f', '130,92,52', 11, 4); t.repeat.set(1, 1); return t }, [])
  const deckBump = useMemo(() => deckTex, [deckTex])
  const deskTex = useMemo(() => { const t = woodTexture('#c49a63', '90,58,24', 5, 21, 2048, 512); return t }, [])
  const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#17181b', roughness: 0.42, metalness: 0.7 }), [])
  const walnut = useMemo(() => new THREE.MeshStandardMaterial({ color: '#6a4528', roughness: 0.55 }), [])
  const shell = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#33373c', roughness: 0.55, clearcoat: 0.12, clearcoatRoughness: 0.5 }), [])
  const top = useMemo(() => new RoundedBoxGeometry(1.5, 0.03, 0.75, 3, 0.009), [])
  const deckGeo = useMemo(() => new RoundedBoxGeometry(3.7, 0.07, 2.3, 3, 0.03), [])
  const backGeo = useMemo(() => {
    // a moulded shell: a shallow arc, wrapping round the sitter
    const R = 0.7, a = 0.33, t = 0.028, pts = []
    for (let i = 0; i <= 12; i++) { const p = -a + (2 * a * i) / 12; pts.push(new THREE.Vector2(R * Math.sin(p), -R * Math.cos(p))) }
    for (let i = 12; i >= 0; i--) { const p = -a + (2 * a * i) / 12; pts.push(new THREE.Vector2((R - t) * Math.sin(p), -(R - t) * Math.cos(p))) }
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.3, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 3, curveSegments: 1 })
    g.rotateX(-Math.PI / 2)
    g.translate(0, 0, -R)
    return g
  }, [])
  const seat = useMemo(() => new RoundedBoxGeometry(0.46, 0.05, 0.44, 4, 0.02), [])
  const back = useMemo(() => new RoundedBoxGeometry(0.44, 0.3, 0.036, 4, 0.016), [])
  const leg = (x, z, rx, rz, h, r0, r1, mat) => {
    const g = new THREE.CylinderGeometry(r1, r0, h, 12)
    return <mesh key={`${x}${z}`} geometry={g} material={mat} position={[x, h / 2, z]} rotation={[rx, 0, rz]} castShadow receiveShadow />
  }
  return (
    <group>
      {/* the oak deck */}
      <mesh position={[-0.05, 0.035, 0.3]} castShadow receiveShadow>
        <primitive object={deckGeo} attach="geometry" />
        <meshStandardMaterial map={deckTex} bumpMap={deckBump} bumpScale={0.8} roughness={0.78} />
      </mesh>
      <DeskSetup cfg={cfg} />
    </group>
  )
}

function DeskProps() {
  const ceramic = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#b9553a', roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.15 }), [])
  const coffee = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a170d', roughness: 0.18 }), [])
  const mugGeo = useMemo(() => {
    const pts = [[0, 0], [0.036, 0], [0.04, 0.004], [0.041, 0.09], [0.0385, 0.091], [0.0365, 0.085], [0.034, 0.008], [0, 0.006]].map((p) => new THREE.Vector2(p[0], p[1]))
    return new THREE.LatheGeometry(pts, 32)
  }, [])
  const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.38, metalness: 0.75 }), [])
  const pot = useMemo(() => new THREE.MeshStandardMaterial({ color: '#b86a48', roughness: 0.85 }), [])
  const leaf = useMemo(() => new THREE.MeshStandardMaterial({ color: '#52703a', roughness: 0.55, side: THREE.DoubleSide }), [])
  const leaves = useMemo(() => {
    const r = rng(2)
    return Array.from({ length: 14 }, (_, i) => ({ a: (i / 14) * Math.PI * 2 + r() * 0.3, t: 0.5 + r() * 0.7, s: 0.8 + r() * 0.5 }))
  }, [])
  const y = DESK_Y
  return (
    <group>
      {/* mug */}
      <group position={[-0.56, y, -0.24]}>
        <mesh geometry={mugGeo} material={ceramic} castShadow receiveShadow />
        <mesh position={[0, 0.082, 0]} rotation={[-Math.PI / 2, 0, 0]} material={coffee}>
          <circleGeometry args={[0.034, 24]} />
        </mesh>
        <mesh position={[0.043, 0.048, 0]} material={ceramic} castShadow>
          <torusGeometry args={[0.022, 0.0055, 10, 20, Math.PI * 1.25]} />
        </mesh>
      </group>
      {/* a pen */}
      <group position={[-0.34, y + 0.0045, 0.2]} rotation={[0, 0.42, 0]}>
        <mesh rotation={[0, 0, Math.PI / 2]} material={steel} castShadow>
          <cylinderGeometry args={[0.0046, 0.0046, 0.12, 14]} />
        </mesh>
        <mesh position={[0.073, 0, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow>
          <coneGeometry args={[0.0042, 0.016, 12]} />
          <meshStandardMaterial color="#c9a96a" roughness={0.3} metalness={0.9} />
        </mesh>
      </group>
      {/* desk lamp: a weighted base, a thin arm and a hooded head, switched off */}
      <group position={[0.62, y, -0.26]}>
        <mesh position={[0, 0.008, 0]} material={steel} castShadow receiveShadow>
          <cylinderGeometry args={[0.06, 0.065, 0.016, 28]} />
        </mesh>
        <mesh position={[0, 0.17, 0]} rotation={[0, 0, 0.08]} material={steel} castShadow>
          <cylinderGeometry args={[0.005, 0.005, 0.32, 8]} />
        </mesh>
        <mesh position={[-0.07, 0.35, 0]} rotation={[0, 0, 1.15]} material={steel} castShadow>
          <cylinderGeometry args={[0.005, 0.005, 0.22, 8]} />
        </mesh>
        <mesh position={[-0.165, 0.39, 0]} rotation={[0, 0, 1.9]} material={steel} castShadow>
          <coneGeometry args={[0.05, 0.09, 24, 1, true]} />
        </mesh>
      </group>
      {/* a small plant */}
      <group position={[0.5, y, 0.22]}>
        <mesh position={[0, 0.032, 0]} material={pot} castShadow receiveShadow>
          <cylinderGeometry args={[0.038, 0.028, 0.064, 24]} />
        </mesh>
        {leaves.map((l, i) => (
          <mesh key={i} position={[Math.cos(l.a) * 0.012, 0.07 + l.t * 0.02, Math.sin(l.a) * 0.012]} rotation={[0, -l.a, -0.55 - l.t * 0.55]} scale={[l.s, 1, 1]} material={leaf} castShadow>
            <coneGeometry args={[0.011, 0.07 + l.t * 0.03, 6]} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

// a few small rocks drifting round the island, turning slowly
function Drift() {
  const refs = useRef([])
  const rocks = useMemo(() => {
    const r = rng(31)
    return Array.from({ length: 6 }, (_, i) => {
      const g = new THREE.IcosahedronGeometry(0.2 + r() * 0.45, 2)
      const p = g.attributes.position
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k), y = p.getY(k), z = p.getZ(k)
        const f = 0.78 + 0.5 * noise3(x * 5 + i, y * 5, z * 5)
        p.setXYZ(k, x * f, y * f * 0.8, z * f)
      }
      g.computeVertexNormals()
      const a = (i / 6) * Math.PI * 2 + r()
      return { g, a, rad: 5.5 + r() * 4, y: -2.2 + r() * 4.5, sp: 0.02 + r() * 0.03 }
    })
  }, [])
  useFrame((s) => {
    const t = s.clock.elapsedTime
    rocks.forEach((k, i) => {
      const m = refs.current[i]
      if (!m) return
      const a = k.a + t * k.sp
      m.position.set(Math.cos(a) * k.rad, k.y + Math.sin(t * 0.4 + i) * 0.15, Math.sin(a) * k.rad)
      m.rotation.set(t * 0.1 + i, t * 0.07, 0)
    })
  })
  return (
    <>
      {rocks.map((k, i) => (
        <mesh key={i} ref={(el) => (refs.current[i] = el)} geometry={k.g} castShadow>
          <meshStandardMaterial color="#7d7468" roughness={0.95} />
        </mesh>
      ))}
    </>
  )
}

export default function IslandWorld({ cfg }) {
  const target = useMemo(() => new THREE.Object3D(), [])
  const light = useRef()
  const size = cfg.shadow >= 2048 ? 2048 : 1024
  useEffect(() => {
    const sh = light.current && light.current.shadow
    if (sh && sh.map) { sh.map.dispose(); sh.map = null }
  }, [size])
  useEffect(() => { target.position.set(-0.1, DESK_Y, 0.3) }, [target])
  const pos = useMemo(() => SUN_DIR.clone().multiplyScalar(14).add(new THREE.Vector3(-0.1, DESK_Y, 0.3)), [])
  return (
    <>
      <primitive object={target} />
      <directionalLight
        ref={light}
        position={pos}
        target={target}
        color="#ffdfb0"
        intensity={SUN_E * 0.95}
        castShadow
        shadow-mapSize={[size, size]}
        shadow-camera-left={-2.6}
        shadow-camera-right={2.6}
        shadow-camera-top={1.9}
        shadow-camera-bottom={-1.9}
        shadow-camera-near={4}
        shadow-camera-far={30}
        shadow-bias={-0.0002}
        shadow-normalBias={0.002}
        shadow-radius={2.2}
      />
      <hemisphereLight args={['#d9cdb6', '#b09a78', 1.7]} />
      <Rock cfg={cfg} />
      <IslandFoliage cfg={cfg} />
      <Furniture cfg={cfg} />
      <FarIslands cfg={cfg} />
    </>
  )
}
