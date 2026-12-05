import { useMemo } from 'react'
import * as THREE from 'three'
import { usePBR, antiTile, canvasTexture, meterBox } from './assets'
import { AVENUE, SIDEWALK_X, PARK_END_X, WALK_Z } from './layout'

// Scene axes: x = left/right, -z = away from the viewer. Bench at the origin facing -z.
// Layout (z): hex-paver path 0.8 → -4.5, kerb, two-lane drive -4.7 → -9.9, kerb, verge, stone wall at -10.9.
// Path and drive run from the far left to the avenue at x = 27 (to the seated person's right).
export const PATH = { near: 0.8, far: -4.5 }
export const ROAD = { near: -4.7, far: -9.9 }
export const WALL_Z = -10.9
const LEN = 260
const AV_LEN = 240
const ROAD_END = AVENUE.x0 // the park drive and path run from far left to the avenue

// Worn thermoplastic paint: speckled alpha so the asphalt shows through
function useLinePaint() {
  return useMemo(
    () =>
      canvasTexture(256, 32, (ctx, w, h) => {
        ctx.fillStyle = '#e8e2d0'
        ctx.fillRect(0, 0, w, h)
        const img = ctx.getImageData(0, 0, w, h)
        for (let i = 0; i < img.data.length; i += 4) {
          const x = (i / 4) % w
          const edge = Math.min((i / 4 / w) | 0, h - 1 - ((i / 4 / w) | 0)) / 4
          img.data[i + 3] = Math.random() < 0.18 + (edge < 1 ? 0.3 : 0) + Math.sin(x * 0.05) * 0.05 ? 0 : 255
        }
        ctx.putImageData(img, 0, 0)
      }, { repeat: [1, 1] }),
    []
  )
}

// Worn zebra-crossing paint, one texture per 2 m of stripe: soft blotches where tyres have rubbed it away, fine
// grain and ragged edges, as continuous alpha (the old per-pixel random mask turned into big square blocks up close)
function useZebraPaint(tileM) {
  return useMemo(() => {
    const W = 1024
    const H = 256
    const t = canvasTexture(W, H, (ctx, w, h) => {
      const n = []
      for (let i = 0; i < 33 * 33; i++) n.push(Math.random())
      const vn = (x, y, f) => {
        const fx = (x / w) * f
        const fy = (y / h) * f
        const xi = Math.floor(fx)
        const yi = Math.floor(fy)
        const tx = fx - xi
        const ty = fy - yi
        const sx = tx * tx * (3 - 2 * tx)
        const sy = ty * ty * (3 - 2 * ty)
        const g = (i, j) => n[((j % f) + f) % f * 33 + (((i % f) + f) % f)] // periodic in f, so the tile has no seam
        return (g(xi, yi) * (1 - sx) + g(xi + 1, yi) * sx) * (1 - sy) + (g(xi, yi + 1) * (1 - sx) + g(xi + 1, yi + 1) * sx) * sy
      }
      const img = ctx.createImageData(w, h)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4
          const wear = vn(x, y, 4) * 0.5 + vn(x, y, 8) * 0.3 + vn(x, y, 16) * 0.2
          const grain = Math.random()
          const ey = Math.min(y, h - 1 - y) / 6
          let a = 1 - Math.max(0, wear - 0.56) * 3.2 - (grain < 0.035 ? 0.55 : 0) - Math.max(0, 1 - ey) * 0.45 * grain
          a = Math.min(1, Math.max(0, a))
          const v = 224 + wear * 24 + (grain - 0.5) * 14
          img.data[i] = v
          img.data[i + 1] = v - 4
          img.data[i + 2] = v - 14
          img.data[i + 3] = a * 255
        }
      }
      ctx.putImageData(img, 0, 0)
    })
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(tileM, 1)
    return t
  }, [tileM])
}

// Block with metre UVs (pillars: texture scale independent of size)
function Block({ position, size, material }) {
  const g = useMemo(() => meterBox(...size), [size[0], size[1], size[2]])
  return <mesh geometry={g} position={position} material={material} receiveShadow castShadow />
}

function Slab({ position, size, material }) {
  return (
    <mesh position={position} material={material} receiveShadow castShadow>
      <boxGeometry args={size} />
    </mesh>
  )
}

export default function Road() {
  const pathDepth = PATH.near - PATH.far
  const roadDepth = ROAD.near - ROAD.far
  // hexagonal_concrete_paving is 1.6 m per tile, asphalt_02 3 m, old_stone_wall 2 m
  const pathTex = usePBR('path', [LEN / 1.6, pathDepth / 1.6])
  const roadTex = usePBR('road', [LEN / 3, roadDepth / 3])
  const kerbTex = usePBR('path', [LEN / 1.6, 0.3 / 1.6], { offset: [0, 0.4] })
  const wallTex = usePBR('wall', [LEN / 2, 0.75 / 2])
  const capTex = usePBR('wall', [LEN / 2.6, 0.55 / 2.6], { offset: [0.3, 0.5] })
  const paint = useLinePaint()
  const zebraMap = useZebraPaint((AVENUE.x1 - AVENUE.x0 - 1.2) / 2)
  const pillarTex = usePBR('wall', [1 / 2, 1 / 2])
  const walkTex = usePBR('path', [1 / 1.6, 1 / 1.6])
  const avTex = usePBR('road', [1 / 3, 1 / 3])
  const kerbZTex = usePBR('path', [0.3 / 1.6, AV_LEN / 1.6], { offset: [0.4, 0] })

  const m = useMemo(() => {
    const path = antiTile(new THREE.MeshStandardMaterial({ ...pathTex, color: '#d8cfc0', roughness: 1 }), { scale: 0.2, second: 0.37, mix: 0.4 })
    const road = antiTile(new THREE.MeshStandardMaterial({ ...roadTex, color: '#a8a39c', roughness: 1 }), { scale: 0.12, second: 0.31, mix: 0.5, dark: [0.82, 0.82, 0.8], light: [1.08, 1.06, 1.02] })
    const kerb = new THREE.MeshStandardMaterial({ ...kerbTex, color: '#b9b4ab', roughness: 0.95 })
    const wall = new THREE.MeshStandardMaterial({ ...wallTex, color: '#b5ad9e', roughness: 1, normalScale: new THREE.Vector2(1.4, 1.4) })
    const cap = new THREE.MeshStandardMaterial({ ...capTex, color: '#c9c1b2', roughness: 0.95 })
    const line = new THREE.MeshStandardMaterial({ map: paint, alphaTest: 0.5, roughness: 0.75, color: '#f1ebdc', polygonOffset: true, polygonOffsetFactor: -2 })
    const longMap = paint.clone()
    longMap.repeat.set(LEN / 1.5, 1)
    longMap.needsUpdate = true
    const lineLong = line.clone()
    lineLong.map = longMap
    const pillar = new THREE.MeshStandardMaterial({ ...pillarTex, color: '#b8b0a2', roughness: 1, normalScale: new THREE.Vector2(1.4, 1.4) })
    const avenue = antiTile(new THREE.MeshStandardMaterial({ ...avTex, color: '#a29d96', roughness: 1 }), { scale: 0.12, second: 0.31, mix: 0.5, dark: [0.82, 0.82, 0.8], light: [1.08, 1.06, 1.02] })
    const kerbZ = new THREE.MeshStandardMaterial({ ...kerbZTex, color: '#b9b4ab', roughness: 0.95 })
    const sidewalk = antiTile(new THREE.MeshStandardMaterial({ ...walkTex, color: '#cfc9bf', roughness: 1 }), { scale: 0.2, second: 0.41, mix: 0.35 })
    const yellow = line.clone()
    yellow.map = paint.clone()
    yellow.map.repeat.set(AV_LEN / 1.5, 1)
    yellow.map.needsUpdate = true
    yellow.color = new THREE.Color('#d9b24a')
    const zebra = new THREE.MeshStandardMaterial({ map: zebraMap, transparent: true, alphaTest: 0.02, depthWrite: false, roughness: 0.78, color: '#f1ebdc', polygonOffset: true, polygonOffsetFactor: -2 })
    return { path, road, kerb, wall, cap, line, lineLong, pillar, avenue, kerbZ, sidewalk, yellow, zebra }
  }, [pathTex, roadTex, kerbTex, wallTex, capTex, paint, pillarTex, walkTex, avTex, kerbZTex, zebraMap])

  const centre = (ROAD.near + ROAD.far) / 2
  const SPAN = ROAD_END + LEN / 2
  const X0 = (ROAD_END - LEN / 2) / 2
  return (
    <group>
      <Slab position={[X0, -0.03, (PATH.near + PATH.far) / 2]} size={[SPAN, 0.06, pathDepth]} material={m.path} />
      <Slab position={[X0, 0.02, PATH.far - 0.1]} size={[SPAN, 0.16, 0.2]} material={m.kerb} />
      <Slab position={[X0, -0.04, centre]} size={[SPAN, 0.06, roadDepth]} material={m.road} />
      <Slab position={[X0, 0.02, ROAD.far - 0.1]} size={[SPAN, 0.16, 0.2]} material={m.kerb} />
      {/* dashed white centre line and solid edge lines, worn */}
      {Array.from({ length: 44 }, (_, i) => (
        <mesh key={i} position={[-105 + i * 3, -0.008, centre]} rotation={[-Math.PI / 2, 0, 0]} material={m.line} receiveShadow>
          <planeGeometry args={[1.5, 0.11]} />
        </mesh>
      ))}
      {[ROAD.near - 0.3, ROAD.far + 0.3].map((z) => (
        <mesh key={z} position={[X0, -0.008, z]} rotation={[-Math.PI / 2, 0, 0]} material={m.lineLong} receiveShadow>
          <planeGeometry args={[SPAN, 0.1]} />
        </mesh>
      ))}
      {/* low Manhattan-schist wall with a capstone course, ending in a pillar short of the avenue */}
      <Slab position={[(PARK_END_X - LEN / 2) / 2, 0.36, WALL_Z]} size={[PARK_END_X + LEN / 2, 0.75, 0.45]} material={m.wall} />
      <Slab position={[(PARK_END_X - LEN / 2) / 2, 0.78, WALL_Z]} size={[PARK_END_X + LEN / 2, 0.1, 0.55]} material={m.cap} />
      <group position={[PARK_END_X, 0, WALL_Z]}>
        <Block size={[0.7, 1.3, 0.7]} position={[0, 0.65, 0]} material={m.pillar} />
        <Block size={[0.86, 0.14, 0.86]} position={[0, 1.37, 0]} material={m.pillar} />
      </group>
      {/* the avenue: carriageway along z, kerbs, a worn zebra crossing on the walking line, and the sidewalk */}
      <Block position={[(AVENUE.x0 + AVENUE.x1) / 2, -0.04, 0]} size={[AVENUE.x1 - AVENUE.x0, 0.06, AV_LEN]} material={m.avenue} />
      <Slab position={[AVENUE.x0 - 0.1, 0.02, (PATH.far - 0.1 + AV_LEN / 2) / 2]} size={[0.2, 0.16, AV_LEN / 2 - PATH.far + 0.1]} material={m.kerbZ} />
      <Slab position={[AVENUE.x0 - 0.1, 0.02, (ROAD.far - 0.1 - AV_LEN / 2) / 2]} size={[0.2, 0.16, AV_LEN / 2 + ROAD.far - 0.1]} material={m.kerbZ} />
      <Slab position={[AVENUE.x1 + 0.1, 0.02, 0]} size={[0.2, 0.18, AV_LEN]} material={m.kerbZ} />
      <Block position={[(AVENUE.x1 + 0.2 + SIDEWALK_X + 8) / 2, 0.02, 0]} size={[SIDEWALK_X + 8 - AVENUE.x1 - 0.2, 0.12, AV_LEN]} material={m.sidewalk} />
      {Array.from({ length: 7 }, (_, i) => (
        <mesh key={i} position={[(AVENUE.x0 + AVENUE.x1) / 2, -0.008, WALK_Z - 2.4 + i * 0.8]} rotation={[-Math.PI / 2, 0, 0]} material={m.zebra} receiveShadow>
          <planeGeometry args={[AVENUE.x1 - AVENUE.x0 - 1.2, 0.45]} />
        </mesh>
      ))}
      {[-0.12, 0.12].map((dx) => (
        <mesh key={dx} position={[(AVENUE.x0 + AVENUE.x1) / 2 + dx, -0.009, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 2]} material={m.yellow} receiveShadow>
          <planeGeometry args={[AV_LEN, 0.1]} />
        </mesh>
      ))}
    </group>
  )
}
