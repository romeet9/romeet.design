import { lazy, Suspense, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import { BASE, usePBR, meterBox, canvasTexture, speckle } from './assets'
import { flutedShaft, capitalGeometry, baseGeometry } from './BuildingCinematic'
import { boxGlow } from './boxLife'
const SecretBox = lazy(() => import('./SecretBox'))
import { rng } from './rand'
import { volume, SUN_E, GLASS_T, BOOK_E } from './cinema'
import { timeline } from './timeline'
import { hold } from './holdLife'
import Stairwell from './Stairwell'
import { USE_SUBWAY } from './storyFlags'

RectAreaLightUniformsLib.init()

// The Blade AI banking hall: a Gilded-Age Manhattan bank interior. It lives far from the park (INT) and is
// rotated so that walking "into" the hall (local -z) is world +x, the same heading as the walk outside.
// Local frame: x across the hall, entrance wall at z = +20, end wall (clock) at z = -14, floor y = 0.
export const INT = { x: 600, z: 0 }
export const HALL = { half: 11, zEnd: -14, zDoor: 20, height: 16, bookZ: 3, bookY: 1.28 }
// local hall point -> world
export const hallToWorld = (lx, ly, lz) => [INT.x - lz, ly, INT.z + lx]

const COL_X = 7
const COL_Z = [-10, -6, -2, 2, 6, 10, 14]
const WIN_Z = [-8, -4, 0, 4, 8, 12]
const WIN_Y = 6.8 // sill height of the arched windows (arch top at ~12.3, under the cornice)

// ---------------- materials ----------------
// Old frosted glazing painted per pane of the window grid (see windowUnit): u in [-1.1,1.1], v in [0,5.5] maps to the
// whole texture exactly (UVs are set in windowUnit), so nothing tiles or stripes. No lead lines: the bars are geometry.
const WIN_W = 2.2
const WIN_H = 4.4 // rectangle height; the semicircular head adds WIN_W / 2 on top
const WIN_TOP = WIN_H + WIN_W / 2
const FAN_R = 0.6 // radius of the curved bar in the fanlight
function paneId(u, v) {
  if (v <= WIN_H) return Math.min(3, Math.max(0, Math.floor((u + 1.1) / 0.55))) + 4 * Math.min(3, Math.floor(v / 1.1))
  const du = u
  const dv = v - WIN_H
  const ang = Math.atan2(dv, du)
  if (Math.hypot(du, dv) < FAN_R) return 16 + (ang < Math.PI / 2 ? 0 : 1)
  return 20 + Math.min(5, Math.max(0, Math.floor(ang / (Math.PI / 6))))
}
function frostedGlassTexture(seed = 41) {
  const random = rng(seed)
  const tint = Array.from({ length: 26 }, () => ({ k: 0.86 + random() * 0.14, w: random() - 0.5 }))
  const texture = canvasTexture(256, 640, (c, w, h) => {
    const img = c.createImageData(w, h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const u = (x / w) * WIN_W - 1.1
        const v = (1 - y / h) * WIN_TOP
        const t = tint[paneId(u, v)]
        const k = t.k * (0.94 + 0.06 * (v / WIN_TOP)) * (0.97 + random() * 0.03) // frost grain, brighter toward the head
        const i = (y * w + x) * 4
        img.data[i] = Math.min(255, 255 * k + t.w * 14)
        img.data[i + 1] = 232 * k
        img.data[i + 2] = Math.max(0, 188 * k - t.w * 22)
        img.data[i + 3] = 255
      }
    }
    c.putImageData(img, 0, 0)
  })
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  return texture
}

// the two heavy procedural textures are built once and shared (the subway platform asks for the hall's materials too)
let FLOOR_MAP = null
let GLASS_MAP = null
export function useHallMaterials() {
  const checker = usePBR('checker', [22 / 3, 34 / 3])
  const panels = usePBR('panels', [1 / 2.1, 1 / 2.1])
  const marble = usePBR('marble', [1.5, 3])
  const marbleFlat = usePBR('marble', [1 / 1.5, 1 / 1.5])
  const leather = usePBR('leather', [2.2, 2.2])
  const glass = useMemo(() => (GLASS_MAP ??= frostedGlassTexture()), [])
  // Re-colour the grey checker marble into black-green and cream, keeping its veining
  const floorMap = useMemo(() => {
    if (FLOOR_MAP) return FLOOR_MAP
    const img = checker.map.image
    return (FLOOR_MAP = canvasTexture(img.width, img.height, (c, w, h) => {
      c.drawImage(img, 0, 0, w, h)
      const d = c.getImageData(0, 0, w, h)
      let sum = 0
      for (let i = 0; i < d.data.length; i += 4) sum += d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11
      const mean = sum / (d.data.length / 4)
      const dark = [18, 24, 23]
      const cream = [158, 145, 119]
      for (let i = 0; i < d.data.length; i += 4) {
        const l = d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11
        let t = (l - mean + 12) / 24
        t = Math.min(1, Math.max(0, t))
        t = t * t * (3 - 2 * t)
        const base = t > 0.5 ? mean + 30 : mean - 30
        const detail = Math.min(1.35, Math.max(0.7, l / base))
        for (let k = 0; k < 3; k++) d.data[i + k] = Math.min(255, (dark[k] * (1 - t) + cream[k] * t) * detail)
      }
      c.putImageData(d, 0, 0)
    }, { repeat: [22 / 3, 34 / 3] }))
  }, [checker])
  return useMemo(() => {
    const gold = new THREE.MeshStandardMaterial({ color: '#d4a64e', metalness: 1, roughness: 0.28 })
    return {
      floor: { map: floorMap, normalMap: checker.normalMap, roughnessMap: checker.roughnessMap },
      wood: new THREE.MeshPhysicalMaterial({ ...panels, color: '#4b2c1d', roughness: 0.72, clearcoat: 0.22, clearcoatRoughness: 0.48 }),
      plaster: new THREE.MeshStandardMaterial({ ...marbleFlat, color: '#6f6251', roughness: 0.96 }),
      ivory: new THREE.MeshStandardMaterial({ ...marbleFlat, color: '#9f9178', roughness: 0.82 }),
      column: new THREE.MeshPhysicalMaterial({ ...marble, color: '#aa9d84', roughness: 0.38, clearcoat: 0.28, clearcoatRoughness: 0.35 }),
      green: new THREE.MeshPhysicalMaterial({ ...marbleFlat, color: '#1b2722', roughness: 0.32, clearcoat: 0.42, clearcoatRoughness: 0.25 }),
      gold,
      brass: new THREE.MeshStandardMaterial({ color: '#b8913f', metalness: 1, roughness: 0.35 }),
      darkWood: new THREE.MeshPhysicalMaterial({ ...panels, color: '#24130d', roughness: 0.7, clearcoat: 0.3 }),
      bulb: new THREE.MeshStandardMaterial({ color: '#17130f', emissive: '#000000', emissiveIntensity: 0, toneMapped: true }),
      // seen from inside, the glass is the light source: sky and sun behind it on the sunny side, sky only opposite
      // unlit (no spot-light shadow stripes on the pane): the glass is the light source, sun and sky behind it on the
      // sunny side (colour > 1 feeds the bloom), sky only on the opposite side
      windowSun: new THREE.MeshBasicMaterial({ map: glass, color: new THREE.Color('#fff2dc').multiplyScalar(1.7) }),
      windowShade: new THREE.MeshBasicMaterial({ map: glass, color: new THREE.Color('#cfd9e6').multiplyScalar(0.2) }),
      // carved stone surround: real stone shaded by the hall light (no self-glow, which read as a flat tan cut-out)
      winStone: new THREE.MeshStandardMaterial({ ...marbleFlat, color: '#6f6552', roughness: 0.8 }),
      bronze: new THREE.MeshStandardMaterial({ color: '#2b2118', metalness: 0.5, roughness: 0.45 }),
      // jambs and soffit of the window reveals, warmed by the light coming through the glass
      reveal: new THREE.MeshStandardMaterial({ ...marbleFlat, color: '#7a6c55', roughness: 0.9, emissive: '#7a5a34', emissiveIntensity: 0.07 }),
      velvet: new THREE.MeshPhysicalMaterial({ color: '#5a0f17', roughness: 0.8, sheen: 1, sheenColor: new THREE.Color('#c23a4a'), sheenRoughness: 0.5 }),
      // dark oxblood leather: grain in the roughness map, a little sheen at grazing angles, a thin worn clearcoat
      leather: new THREE.MeshPhysicalMaterial({ ...leather, color: '#2e140a', roughness: 0.6, sheen: 0.4, sheenColor: new THREE.Color('#9a6a4a'), sheenRoughness: 0.55, clearcoat: 0.1, clearcoatRoughness: 0.4 }),
      gilt: new THREE.MeshStandardMaterial({ color: '#e2b65e', metalness: 1, roughness: 0.25 }),
      // the plinth top is rough-honed black marble (a polished top threw a broad sheen at this grazing view), so the oculus pool reads as a soft glow that dies into darkness
      blackMarble: new THREE.MeshStandardMaterial({ map: marbleFlat.map, normalMap: marbleFlat.normalMap, color: '#1a1a1a', roughness: 0.9 }),
    }
  }, [floorMap, checker, panels, marble, marbleFlat, leather, glass])
}

function MB({ s, p, m, r, cs = true }) {
  const g = useMemo(() => meterBox(...s), [s[0], s[1], s[2]])
  return <mesh geometry={g} position={p} rotation={r} material={m} castShadow={cs} receiveShadow />
}

// many unit boxes of one material in one draw call. item = [x, y, z, sx, sy, sz]
function useBoxes(items, material) {
  return useMemo(() => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, items.length)
    const m = new THREE.Matrix4()
    items.forEach(([x, y, z, sx, sy, sz], i) => mesh.setMatrixAt(i, m.makeScale(sx, sy, sz).setPosition(x, y, z)))
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    return mesh
  }, [items, material])
}

// ---------------- architecture ----------------
function Floor({ m }) {
  const L = HALL.zDoor - HALL.zEnd
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, (HALL.zDoor + HALL.zEnd) / 2]} receiveShadow>
      <planeGeometry args={[HALL.half * 2, L]} />
      {/* polished marble: a glossy clearcoat picks up the hall's lights and environment (no extra scene render) */}
      <meshPhysicalMaterial {...m.floor} roughness={0.64} metalness={0.02} clearcoat={0.62} clearcoatRoughness={0.22} envMapIntensity={0} color="#5f594d" />
    </mesh>
  )
}

function archShape(w, h) {
  // rectangle with a semicircular head, centred at the bottom middle
  const s = new THREE.Shape()
  s.moveTo(-w / 2, 0)
  s.lineTo(w / 2, 0)
  s.lineTo(w / 2, h)
  s.absarc(0, h, w / 2, 0, Math.PI, false)
  s.lineTo(-w / 2, 0)
  return s
}

// Window unit, local frame: u across, v up from the opening's bottom, w toward the hall from the wall face (w < 0 is
// inside the wall). The opening is recessed REVEAL deep; glass and glazing bars sit in the recess.
const REVEAL = 0.5
const GLASS_W = -0.44
const ND = (g) => (g.index ? g.toNonIndexed() : g)

// U-shaped band following the arch outline between half-widths r0..r1 (open at the bottom), extruded from w0 to w1
function archBand(r0, r1, w0, w1, bottom = 0) {
  const s = new THREE.Shape()
  s.moveTo(-r1, bottom)
  s.lineTo(-r1, WIN_H)
  s.absarc(0, WIN_H, r1, Math.PI, 0, true)
  s.lineTo(r1, bottom)
  s.lineTo(r0, bottom)
  s.lineTo(r0, WIN_H)
  s.absarc(0, WIN_H, r0, 0, Math.PI, false)
  s.lineTo(-r0, bottom)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: w1 - w0, bevelEnabled: false, curveSegments: 32 })
  g.translate(0, 0, w0)
  return g
}

function slab(u0, u1, v0, v1, w0, w1) {
  const g = new THREE.BoxGeometry(u1 - u0, v1 - v0, w1 - w0)
  g.translate((u0 + u1) / 2, (v0 + v1) / 2, (w0 + w1) / 2)
  return ND(g)
}

// bar from (u0,v0) to (u1,v1), th wide, in the glazing plane just in front of the glass
function bar(u0, v0, u1, v1, th = 0.035) {
  const len = Math.hypot(u1 - u0, v1 - v0)
  const g = new THREE.BoxGeometry(len, th, 0.04)
  g.rotateZ(Math.atan2(v1 - v0, u1 - u0))
  g.translate((u0 + u1) / 2, (v0 + v1) / 2, GLASS_W + 0.03)
  return ND(g)
}

function buildWindowUnit() {
  const half = WIN_W / 2
  // outer stone architrave (two mouldings stepping out of the wall) and the keystone
  const stone = [
    archBand(half, half + 0.3, -0.01, 0.1),
    archBand(half, half + 0.1, -0.01, 0.17),
    // impost blocks at the springing of the arch
    slab(-half - 0.38, -half - 0.02, WIN_H - 0.08, WIN_H + 0.08, -0.01, 0.2),
    slab(half + 0.02, half + 0.38, WIN_H - 0.08, WIN_H + 0.08, -0.01, 0.2),
  ]
  const ks = new THREE.Shape()
  const kr0 = half - 0.02
  const kr1 = half + 0.42
  ks.moveTo(-0.15, WIN_H + kr0)
  ks.lineTo(0.15, WIN_H + kr0)
  ks.lineTo(0.2, WIN_H + kr1)
  ks.lineTo(-0.2, WIN_H + kr1)
  ks.closePath()
  const key = new THREE.ExtrudeGeometry(ks, { depth: 0.25, bevelEnabled: false })
  key.translate(0, 0, -0.01)
  stone.push(key)
  // solid sill: slab projecting 0.22 from the wall, running into the reveal, on a small corbel course
  stone.push(slab(-half - 0.22, half + 0.22, -0.16, 0.02, -REVEAL, 0.22), slab(-half - 0.06, half + 0.06, -0.3, -0.16, -0.05, 0.12))

  // bronze frame following the outline, plus the glazing bars clipped to its inner edge
  const fi = half - 0.1 // inner half-width of the frame
  const fs = archShape(WIN_W + 0.01, WIN_H)
  const hole = new THREE.Path()
  hole.moveTo(-fi, 0.1)
  hole.lineTo(-fi, WIN_H)
  hole.absarc(0, WIN_H, fi, Math.PI, 0, true)
  hole.lineTo(fi, 0.1)
  hole.closePath()
  fs.holes.push(hole)
  const frame = new THREE.ExtrudeGeometry(fs, { depth: 0.09, bevelEnabled: false, curveSegments: 32 })
  frame.translate(0, 0, -0.47)
  const e = 0.012 // bar ends bury themselves in the frame, never past it
  const bars = [
    bar(0, 0.1 - e, 0, WIN_H + fi + e, 0.05), // centre mullion up to the crown
    bar(-0.55, 0.1 - e, -0.55, WIN_H, 0.035),
    bar(0.55, 0.1 - e, 0.55, WIN_H, 0.035),
  ]
  for (const v of [1.1, 2.2, 3.3]) bars.push(bar(-fi - e, v, fi + e, v, 0.035))
  bars.push(bar(-fi - e, WIN_H, fi + e, WIN_H, 0.05)) // transom at the springing line
  // fanlight: a curved bar and radiating bars
  const ring = new THREE.Shape()
  ring.absarc(0, WIN_H, FAN_R + 0.0175, 0, Math.PI, false)
  ring.absarc(0, WIN_H, FAN_R - 0.0175, Math.PI, 0, true)
  const ringG = new THREE.ExtrudeGeometry(ring, { depth: 0.04, bevelEnabled: false, curveSegments: 32 })
  ringG.translate(0, 0, GLASS_W + 0.01)
  bars.push(ringG)
  for (const deg of [30, 60, 120, 150]) {
    const a = (deg * Math.PI) / 180
    const c = Math.cos(a)
    const sn = Math.sin(a)
    bars.push(bar(c * FAN_R, WIN_H + sn * FAN_R, c * (fi + e), WIN_H + sn * (fi + e), 0.03))
  }
  const bronze = mergeGeometries([ND(frame), ...bars.map(ND)])

  // glass: the opening's outline, UVs spanning the whole texture
  const glass = new THREE.ShapeGeometry(archShape(WIN_W, WIN_H), 32)
  const pos = glass.attributes.position
  const uv = glass.attributes.uv
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + half) / WIN_W, pos.getY(i) / WIN_TOP)
  glass.translate(0, 0, GLASS_W)
  return { stone: mergeGeometries(stone.map(ND)), bronze, glass }
}

// the reveal-lined wall: wall slab with arched openings cut through REVEAL deep (jambs and soffit are the cut's sides)
function wallWithOpenings(sd, L, zc) {
  const s = new THREE.Shape()
  const k = sd < 0 ? 1 : -1 // shape x runs along the hall z (sd < 0) or against it (sd > 0)
  const z0 = HALL.zEnd
  const z1 = HALL.zDoor
  s.moveTo(k * z0, 0)
  s.lineTo(k * z1, 0)
  s.lineTo(k * z1, HALL.height)
  s.lineTo(k * z0, HALL.height)
  s.closePath()
  for (const z of WIN_Z) {
    const h = new THREE.Path()
    const c = k * z
    h.moveTo(c - 1.1, WIN_Y)
    h.lineTo(c + 1.1, WIN_Y)
    h.lineTo(c + 1.1, WIN_Y + WIN_H)
    h.absarc(c, WIN_Y + WIN_H, 1.1, 0, Math.PI, false)
    h.closePath()
    s.holes.push(h)
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: REVEAL, bevelEnabled: false, curveSegments: 32 })
  g.rotateY(sd < 0 ? -Math.PI / 2 : Math.PI / 2) // shape x -> hall z, extrusion -> +/- x
  g.translate(sd * HALL.half, 0, 0)
  return g
}

function Walls({ m }) {
  const L = HALL.zDoor - HALL.zEnd
  const zc = (HALL.zDoor + HALL.zEnd) / 2
  const unit = useMemo(buildWindowUnit, [])
  const wallGeo = useMemo(() => ({ '-1': wallWithOpenings(-1), '1': wallWithOpenings(1) }), [])
  const winMats = useMemo(() => [m.plaster, m.reveal], [m])
  const dentils = useMemo(() => {
    const items = []
    for (const sd of [-1, 1]) for (let z = HALL.zEnd + 0.2; z < HALL.zDoor; z += 0.32) items.push([sd * (HALL.half - 0.55), 12.55, z, 0.22, 0.22, 0.14])
    for (const z of [HALL.zEnd + 0.55, HALL.zDoor - 0.55]) for (let x = -HALL.half + 0.2; x < HALL.half; x += 0.32) items.push([x, 12.55, z, 0.14, 0.22, 0.22])
    return items
  }, [])
  const dentilMesh = useBoxes(dentils, m.ivory)
  // one set of window parts, instanced for the six windows of each side
  const windowMeshes = useMemo(() => {
    const out = []
    const d = new THREE.Object3D()
    for (const sd of [-1, 1]) {
      const mk = (geo, mat, cast) => {
        const mesh = new THREE.InstancedMesh(geo, mat, WIN_Z.length)
        WIN_Z.forEach((z, i) => {
          d.position.set(sd * HALL.half, WIN_Y, z)
          d.rotation.set(0, -sd * Math.PI / 2, 0)
          d.updateMatrix()
          mesh.setMatrixAt(i, d.matrix)
        })
        mesh.castShadow = cast
        mesh.frustumCulled = false
        return mesh
      }
      out.push(mk(unit.stone, m.winStone, false), mk(unit.bronze, m.bronze, true), mk(unit.glass, sd < 0 ? m.windowSun : m.windowShade, false))
    }
    return out
  }, [unit, m])
  return (
    <group>
      {[-1, 1].map((sd) => (
        <group key={sd}>
          {/* plaster wall, dark wood wainscot with a moulded cap, cornice with a gold fillet */}
          {/* the sun-side wall lets its windows through: the sun's cookie stands in for the openings */}
          <mesh geometry={wallGeo[sd]} material={winMats} castShadow={sd > 0} receiveShadow />
          <MB s={[0.1, HALL.height, L]} p={[sd * (HALL.half + REVEAL + 0.05), HALL.height / 2, zc]} m={m.plaster} cs={sd > 0} />
          <MB s={[0.16, 3.2, L]} p={[sd * (HALL.half - 0.08), 1.6, zc]} m={m.wood} />
          <MB s={[0.26, 0.14, L]} p={[sd * (HALL.half - 0.13), 3.25, zc]} m={m.darkWood} />
          <MB s={[0.3, 0.25, L]} p={[sd * (HALL.half - 0.15), 0.12, zc]} m={m.darkWood} />
          <MB s={[0.7, 0.5, L]} p={[sd * (HALL.half - 0.35), 12.95, zc]} m={m.ivory} />
          <MB s={[1.0, 0.3, L]} p={[sd * (HALL.half - 0.5), 13.35, zc]} m={m.ivory} />
          <MB s={[0.72, 0.05, L]} p={[sd * (HALL.half - 0.36), 12.68, zc]} m={m.gold} />
        </group>
      ))}
      {/* end and entrance walls */}
      {[HALL.zEnd - 0.3, HALL.zDoor + 0.3].map((z) => (
        <group key={z}>
          {z < 0 ? (
            // the end wall has the subway doorway cut through it (2.5 m wide, 3.7 m high)
            <>
              {[-1, 1].map((sd) => {
                const w = HALL.half + 0.6 - 1.25
                return (
                  <group key={sd}>
                    <MB s={[w, HALL.height, 0.6]} p={[sd * (1.25 + w / 2), HALL.height / 2, z]} m={m.plaster} />
                    <MB s={[HALL.half - 1.25, 3.2, 0.16]} p={[sd * (1.25 + (HALL.half - 1.25) / 2), 1.6, z + 0.38]} m={m.wood} />
                  </group>
                )
              })}
              <MB s={[2.5, HALL.height - 3.7, 0.6]} p={[0, 3.7 + (HALL.height - 3.7) / 2, z]} m={m.plaster} />
            </>
          ) : (
            <>
              <MB s={[HALL.half * 2 + 1.2, HALL.height, 0.6]} p={[0, HALL.height / 2, z]} m={m.plaster} />
              <MB s={[HALL.half * 2, 3.2, 0.16]} p={[0, 1.6, z - 0.38]} m={m.wood} />
            </>
          )}
          <MB s={[HALL.half * 2, 0.8, 0.9]} p={[0, 13.15, z + (z < 0 ? 0.6 : -0.6)]} m={m.ivory} />
        </group>
      ))}
      {/* pilasters on the end wall framing the clock */}
      {[-6, -2.5, 2.5, 6].map((x) => (
        <MB key={x} s={[0.9, 12.4, 0.3]} p={[x, 6.2, HALL.zEnd + 0.15]} m={m.ivory} />
      ))}
      <primitive object={dentilMesh} />
      {windowMeshes.map((mesh, i) => <primitive key={i} object={mesh} />)}
    </group>
  )
}

function Colonnades({ m }) {
  const g = useMemo(() => ({ shaft: flutedShaft(0.55, 0.48, 9.5), cap: capitalGeometry(), base: baseGeometry() }), [])
  return (
    <group>
      {[-1, 1].map((sd) => (
        <group key={sd}>
          {COL_Z.map((z) => (
            <group key={z} position={[sd * COL_X, 0, z]}>
              <mesh geometry={g.base} material={m.green} castShadow receiveShadow />
              <mesh geometry={g.shaft} position={[0, 0.6 + 4.75, 0]} material={m.column} castShadow receiveShadow />
              <mesh geometry={g.cap} position={[0, 10.1, 0]} material={m.gold} castShadow receiveShadow />
            </group>
          ))}
          {/* architrave beam carried by the colonnade, with a gold fillet */}
          <MB s={[1.5, 0.9, 27]} p={[sd * COL_X, 11.55, 2]} m={m.ivory} />
          <MB s={[1.56, 0.06, 27.1]} p={[sd * COL_X, 11.12, 2]} m={m.gold} />
          <MB s={[1.8, 0.3, 27.4]} p={[sd * COL_X, 12.15, 2]} m={m.ivory} />
        </group>
      ))}
    </group>
  )
}

// Coffered ceiling with gilded rosettes and an oculus over the notebook
function Ceiling({ m }) {
  const STEP = 2.4
  const ribs = useMemo(() => {
    const items = []
    for (let x = -HALL.half; x <= HALL.half + 0.01; x += STEP) items.push([x, HALL.height - 0.3, 3, 0.35, 0.6, HALL.zDoor - HALL.zEnd])
    for (let z = HALL.zEnd; z <= HALL.zDoor + 0.01; z += STEP) items.push([0, HALL.height - 0.3, z, HALL.half * 2, 0.6, 0.35])
    // inner stepped frame of each coffer
    for (let x = -HALL.half + STEP / 2; x < HALL.half; x += STEP) {
      for (let z = HALL.zEnd + STEP / 2; z < HALL.zDoor; z += STEP) {
        if (Math.hypot(x, z - HALL.bookZ) < 1.9) continue
        items.push([x, HALL.height - 0.12, z - STEP / 2 + 0.3, STEP - 0.6, 0.18, 0.1], [x, HALL.height - 0.12, z + STEP / 2 - 0.3, STEP - 0.6, 0.18, 0.1])
        items.push([x - STEP / 2 + 0.3, HALL.height - 0.12, z, 0.1, 0.18, STEP - 0.6], [x + STEP / 2 - 0.3, HALL.height - 0.12, z, 0.1, 0.18, STEP - 0.6])
      }
    }
    return items
  }, [])
  const ribMesh = useBoxes(ribs, m.ivory)
  const rosettes = useMemo(() => {
    const geo = new THREE.IcosahedronGeometry(1, 2)
    const pts = []
    for (let x = -HALL.half + STEP / 2; x < HALL.half; x += STEP) for (let z = HALL.zEnd + STEP / 2; z < HALL.zDoor; z += STEP) if (Math.hypot(x, z - HALL.bookZ) >= 1.9) pts.push([x, z])
    const mesh = new THREE.InstancedMesh(geo, m.gold, pts.length)
    const mat = new THREE.Matrix4()
    pts.forEach(([x, z], i) => mesh.setMatrixAt(i, mat.makeScale(0.32, 0.1, 0.32).setPosition(x, HALL.height - 0.08, z)))
    mesh.computeBoundingSphere()
    return mesh
  }, [m])
  // the oculus glazing: bright sky (and the sun that makes the book's beam) seen from below
  const ocMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#fff1da', emissiveIntensity: 4 }), [])
  return (
    <group>
      <MB s={[HALL.half * 2 + 1, 0.4, HALL.zDoor - HALL.zEnd + 1]} p={[0, HALL.height + 0.2, 3]} m={m.plaster} />
      <primitive object={ribMesh} />
      <primitive object={rosettes} />
      {/* oculus skylight directly above the book: the spotlight seems to come from it */}
      <mesh position={[0, HALL.height - 0.02, HALL.bookZ]} rotation={[Math.PI / 2, 0, 0]} material={ocMat}>
        <circleGeometry args={[1.5, 48]} />
      </mesh>
      <mesh position={[0, HALL.height - 0.1, HALL.bookZ]} rotation={[Math.PI / 2, 0, 0]} material={m.gold}>
        <torusGeometry args={[1.55, 0.09, 12, 64]} />
      </mesh>
    </group>
  )
}

// Brass teller cages on wood-panelled counters with green marble tops, along both aisles
function Tellers({ m }) {
  const z0 = -11
  const z1 = 15
  const bars = useMemo(() => {
    const items = []
    for (const sd of [-1, 1]) {
      const x = sd * 9.0
      for (let z = z0; z <= z1; z += 0.13) {
        const inWindow = ((z - z0) % 3.25) > 1.2 && ((z - z0) % 3.25) < 2.05 // teller openings
        items.push(inWindow ? [x, 2.25, z, 0.025, 0.7, 0.025] : [x, 1.85, z, 0.025, 1.5, 0.025])
      }
      items.push([x, 2.62, (z0 + z1) / 2, 0.06, 0.06, z1 - z0], [x, 1.9, (z0 + z1) / 2, 0.04, 0.04, z1 - z0])
      for (let z = z0; z <= z1; z += 3.25) items.push([x, 1.85, z, 0.07, 1.6, 0.07])
    }
    return items
  }, [])
  const barMesh = useBoxes(bars, m.brass)
  return (
    <group>
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <MB s={[0.9, 1.05, z1 - z0]} p={[sd * 9.2, 0.525, (z0 + z1) / 2]} m={m.wood} />
          <MB s={[1.1, 0.06, z1 - z0 + 0.2]} p={[sd * 9.15, 1.08, (z0 + z1) / 2]} m={m.green} />
        </group>
      ))}
      <primitive object={barMesh} />
    </group>
  )
}

// Antique wall clock showing the visitor's own time
function Clock({ m }) {
  const face = useMemo(
    () =>
      canvasTexture(1024, 1024, (c, w, h) => {
        c.fillStyle = '#efe5cd'
        c.beginPath()
        c.arc(w / 2, h / 2, w / 2, 0, 7)
        c.fill()
        c.strokeStyle = '#2a2018'
        c.lineWidth = 6
        c.beginPath()
        c.arc(w / 2, h / 2, w * 0.42, 0, 7)
        c.stroke()
        c.fillStyle = '#2a2018'
        c.font = '600 86px Georgia, "Times New Roman", serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        const nums = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']
        nums.forEach((n, i) => {
          const a = (i / 12) * Math.PI * 2 - Math.PI / 2
          c.save()
          c.translate(w / 2 + Math.cos(a) * w * 0.34, h / 2 + Math.sin(a) * h * 0.34)
          c.rotate(a + Math.PI / 2)
          c.fillText(n, 0, 0)
          c.restore()
        })
        for (let i = 0; i < 60; i++) {
          const a = (i / 60) * Math.PI * 2
          const r0 = i % 5 ? 0.445 : 0.43
          c.lineWidth = i % 5 ? 3 : 7
          c.beginPath()
          c.moveTo(w / 2 + Math.cos(a) * w * r0, h / 2 + Math.sin(a) * h * r0)
          c.lineTo(w / 2 + Math.cos(a) * w * 0.47, h / 2 + Math.sin(a) * h * 0.47)
          c.stroke()
        }
        c.font = 'italic 44px Georgia, serif'
        c.fillText('Blade AI · New York', w / 2, h * 0.66)
        speckle(c, w, h, 5000, 0.08, false)
      }),
    []
  )
  const faceMat = useMemo(() => new THREE.MeshStandardMaterial({ map: face, roughness: 0.6 }), [face])
  const handMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1a1410', metalness: 0.6, roughness: 0.4 }), [])
  const hour = useRef()
  const minute = useRef()
  useFrame(() => {
    const d = new Date()
    const mins = d.getMinutes() + d.getSeconds() / 60
    if (minute.current) minute.current.rotation.z = -(mins / 60) * Math.PI * 2
    if (hour.current) hour.current.rotation.z = -(((d.getHours() % 12) + mins / 60) / 12) * Math.PI * 2
  })
  return (
    <group position={[0, 8.6, HALL.zEnd + 0.35]}>
      <mesh rotation={[Math.PI / 2, 0, 0]} material={m.darkWood} castShadow>
        <cylinderGeometry args={[1.75, 1.75, 0.3, 64]} />
      </mesh>
      <mesh position={[0, 0, 0.16]} material={faceMat}>
        <circleGeometry args={[1.35, 64]} />
      </mesh>
      <mesh position={[0, 0, 0.17]} material={m.gold}>
        <torusGeometry args={[1.4, 0.08, 16, 72]} />
      </mesh>
      <group ref={hour} position={[0, 0, 0.2]}>
        <mesh position={[0, 0.33, 0]} material={handMat}>
          <boxGeometry args={[0.07, 0.72, 0.02]} />
        </mesh>
      </group>
      <group ref={minute} position={[0, 0, 0.22]}>
        <mesh position={[0, 0.5, 0]} material={handMat}>
          <boxGeometry args={[0.045, 1.05, 0.02]} />
        </mesh>
      </group>
      <mesh position={[0, 0, 0.24]} material={m.gold}>
        <sphereGeometry args={[0.07, 16, 12]} />
      </mesh>
    </group>
  )
}

// Brass chandelier: chain, central stem, two tiers of arms with warm emissive bulbs (no heavy lights)
function Chandelier({ z, m }) {
  const bulbs = useMemo(() => {
    const pts = []
    for (const [n, r, y] of [[10, 1.5, 0], [7, 0.95, 0.75], [5, 0.5, 1.35]]) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2
        pts.push([Math.cos(a) * r, y + 0.18, Math.sin(a) * r])
      }
    }
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 12, 8), m.bulb, pts.length)
    const mat = new THREE.Matrix4()
    pts.forEach((p, i) => mesh.setMatrixAt(i, mat.makeScale(1, 1.4, 1).setPosition(...p)))
    mesh.computeBoundingSphere()
    return mesh
  }, [m])
  const stem = useMemo(() => new THREE.LatheGeometry([[0.02, -0.6], [0.16, -0.45], [0.1, -0.1], [0.22, 0.2], [0.08, 0.7], [0.14, 1.2], [0.05, 1.8], [0.04, 2.1]].map(([r, y]) => new THREE.Vector2(r, y)), 24), [])
  return (
    <group position={[0, 8.4, z]}>
      <mesh position={[0, (HALL.height - 8.4) / 2 + 1, 0]} material={m.brass}>
        <cylinderGeometry args={[0.03, 0.03, HALL.height - 8.4 - 2, 8]} />
      </mesh>
      <mesh geometry={stem} material={m.brass} castShadow />
      {[[1.5, 0], [0.95, 0.75], [0.5, 1.35]].map(([r, y]) => (
        <mesh key={r} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.brass}>
          <torusGeometry args={[r, 0.035, 8, 48]} />
        </mesh>
      ))}
      <primitive object={bulbs} />
    </group>
  )
}

// Velvet rope stanchions in an open ring round the plinth (the gap faces the entrance)
function Stanchions({ m }) {
  const R = 1.9
  const angles = [40, 90, 140, 220, 270, 320].map((d) => (d * Math.PI) / 180)
  const posts = angles.map((a) => [Math.sin(a) * R, Math.cos(a) * R + HALL.bookZ])
  const ropes = useMemo(
    () =>
      posts.slice(0, -1).map(([x0, z0], i) => {
        const [x1, z1] = posts[i + 1]
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x0, 0.9, z0), new THREE.Vector3((x0 + x1) / 2, 0.55, (z0 + z1) / 2), new THREE.Vector3(x1, 0.9, z1))
        return new THREE.TubeGeometry(curve, 24, 0.022, 8, false)
      }),
    []
  )
  return (
    <group>
      {posts.map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.02, 0]} material={m.brass} castShadow>
            <cylinderGeometry args={[0.16, 0.18, 0.04, 24]} />
          </mesh>
          <mesh position={[0, 0.47, 0]} material={m.brass} castShadow>
            <cylinderGeometry args={[0.025, 0.03, 0.9, 12]} />
          </mesh>
          <mesh position={[0, 0.95, 0]} material={m.brass} castShadow>
            <sphereGeometry args={[0.055, 16, 12]} />
          </mesh>
        </group>
      ))}
      {ropes.map((g, i) => (
        <mesh key={i} geometry={g} material={m.velvet} castShadow />
      ))}
    </group>
  )
}

// ---------------- daylight ----------------
// One afternoon sun for the whole hall, entering through the arched windows on the left (x = -11) only.
// It is a spot 120 m away (near-parallel rays, no falloff: sunlight), whose cookie is the exact silhouette
// of the window openings as seen from the sun, so the floor and the far colonnade get window-shaped patches,
// broken by the mullions and the left colonnade's shadows. The haze beams use the same sun (cinema.js).
const SUN_EL = 48 * (Math.PI / 180)
const SUN_AZ = 13 * (Math.PI / 180)
const SUN_DIR = new THREE.Vector3(-Math.cos(SUN_EL) * Math.cos(SUN_AZ), Math.sin(SUN_EL), Math.cos(SUN_EL) * Math.sin(SUN_AZ)) // toward the sun
const SUN_AIM = new THREE.Vector3(-4, 6, 2)
const SUN_POS = SUN_AIM.clone().addScaledVector(SUN_DIR, 120)
const HALL_SUN_E = SUN_E * GLASS_T

function windowOutline(z) {
  const pts = []
  const x = -HALL.half
  pts.push([x, WIN_Y, z - 1.1], [x, WIN_Y, z + 1.1])
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * Math.PI
    pts.push([x, WIN_Y + 4.4 + Math.sin(a) * 1.1, z + Math.cos(a) * 1.1])
  }
  return pts.map((p) => new THREE.Vector3(...p))
}

function useSunRig() {
  return useMemo(() => {
    const outlines = WIN_Z.map(windowOutline)
    const fwd = SUN_AIM.clone().sub(SUN_POS).normalize()
    let angle = 0
    for (const o of outlines) for (const p of o) angle = Math.max(angle, fwd.angleTo(p.clone().sub(SUN_POS)))
    angle *= 1.08
    // the light's own projection (SpotLightShadow: fov = 2 * angle, aspect 1), used to draw the cookie
    const cam = new THREE.PerspectiveCamera((2 * angle * 180) / Math.PI, 1, 100, 145)
    cam.position.copy(SUN_POS)
    cam.lookAt(SUN_AIM)
    cam.updateMatrixWorld()
    const N = 1024
    const cookie = canvasTexture(N, N, (c) => {
      c.fillStyle = '#000'
      c.fillRect(0, 0, N, N)
      c.filter = 'blur(1.5px)'
      c.fillStyle = '#fff3dc' // aged amber glass
      for (const o of outlines) {
        c.beginPath()
        o.forEach((p, i) => {
          const q = p.clone().project(cam)
          const x = (q.x * 0.5 + 0.5) * N
          const y = (1 - (q.y * 0.5 + 0.5)) * N
          i ? c.lineTo(x, y) : c.moveTo(x, y)
        })
        c.closePath()
        c.fill()
      }
    })
    const target = new THREE.Object3D()
    target.position.copy(SUN_AIM)
    return { angle, cookie, target }
  }, [])
}

function Daylight() {
  const sun = useSunRig()
  return (
    <group>
      <primitive object={sun.target} />
      <spotLight
        position={SUN_POS}
        target={sun.target}
        map={sun.cookie}
        color="#ffe3bd"
        intensity={HALL_SUN_E}
        angle={sun.angle}
        penumbra={0}
        decay={0}
        distance={0}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={100}
        shadow-camera-far={145}
        shadow-bias={-0.0003}
        shadow-normalBias={0.03}
        shadow-radius={4}
      />
      {/* one-bounce fill: the sunlit patches re-emit upward as a dim warm area light (radiance = albedo * E * coverage / pi),
          faintly lifting the ceiling coffers, the capitals and the near sides of the columns. It sits just under the
          floor so the two-sided emitter lights only what is above. */}
      <rectAreaLight position={[-3, -0.02, -0.5]} rotation={[-Math.PI / 2, 0, 0]} width={5} height={22} color="#e8cfa4" intensity={(0.2 * HALL_SUN_E * Math.sin(SUN_EL) * 0.4) / Math.PI} />
    </group>
  )
}

// The oculus: a tight shaft of sun straight down onto the book (warmer and brighter than the windows),
// pooling on the plinth and dying out within a metre on the floor. The book shadows the plinth softly.
const OCULUS_Y = HALL.height - 0.1
const OCULUS_CONE = 0.046 // rad: ~65 cm radius at the box, so the whole casket (and its slab) stands in the ray; the pedestal catches a ring round its shadow
const BOOK_SPOT_I = BOOK_E * (OCULUS_Y - HALL.bookY) ** 2
function Oculus() {
  const target = useMemo(() => {
    const t = new THREE.Object3D()
    t.position.set(0, 0, HALL.bookZ)
    return t
  }, [])
  const spot = useRef()
  // while the book is lifted to be read the shaft fades (the pages carry their own light; the shaft would burn out the half under it)
  useFrame(() => {
    // the shaft yields to the light coming out of the opened box
    if (spot.current) spot.current.intensity = BOOK_SPOT_I * (1 - 0.7 * boxGlow(window.__boxC ?? timeline.bookC)) * (1 + 0.8 * timeline.void)
  })
  return (
    <group userData={{ keep: true }}>
      <primitive object={target} />
      <spotLight
        ref={spot}
        position={[0, OCULUS_Y, HALL.bookZ]}
        target={target}
        color="#ffd9a0"
        intensity={BOOK_SPOT_I}
        angle={OCULUS_CONE}
        penumbra={0.7}
        decay={2}
        distance={0}
        castShadow
        shadow-mapSize={[128, 128]}
        shadow-camera-near={OCULUS_Y - 2.2}
        shadow-camera-far={OCULUS_Y + 0.5}
        shadow-bias={-0.0015}
        shadow-normalBias={0.035}
        shadow-radius={7}
      />
      {/* bounce from the lit plinth top lifts the underside of the book (three's area lights are two-sided,
          so the emitter sits just inside the top face and only lights what is above it) */}
      <rectAreaLight position={[0, 0.155, HALL.bookZ]} rotation={[-Math.PI / 2, 0, 0]} width={0.9} height={0.9} color="#e9dcc0" intensity={(0.05 * BOOK_E * 0.85) / Math.PI} />
    </group>
  )
}

// Dust motes drifting in the book's beam: lit only inside the cone, so they sparkle in the light and vanish outside it
function Motes() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        uniforms: { uTime: { value: 0 }, uTop: { value: OCULUS_Y }, uI: { value: 2.2 } },
        vertexShader: `uniform float uTime; uniform float uTop; uniform float uI; attribute vec4 seed; varying float vB;
          void main(){
            vec3 p = position;
            p.x += 0.12 * sin(uTime * 0.11 * seed.x + seed.y * 6.28);
            p.z += 0.12 * cos(uTime * 0.09 * seed.z + seed.w * 6.28);
            p.y = 0.3 + mod(p.y - uTime * 0.025 * seed.x, 8.0);
            float R = max(0.022 * (uTop - p.y), 0.04);
            float r = length(p.xz);
            vB = uI * (1.0 - smoothstep(R * 0.35, R, r)) * smoothstep(0.3, 1.0, p.y) * (1.0 - smoothstep(5.0, 8.3, p.y)) * (0.4 + 0.6 * seed.w);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = clamp((1.0 + 1.4 * seed.z) * 3.0 / max(-mv.z, 0.3), 1.0, 4.0);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `varying float vB; void main(){ vec2 d = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(d));
            if (vB * a < 0.002) discard; gl_FragColor = vec4(vec3(1.0, 0.86, 0.64) * vB * a, 1.0); }`,
      }),
    []
  )
  const geo = useMemo(() => {
    const r = rng(9)
    const n = 420
    const pos = new Float32Array(n * 3)
    const seed = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2
      const d = Math.sqrt(r()) * 0.4
      pos.set([Math.cos(a) * d, r() * 8, Math.sin(a) * d], i * 3)
      seed.set([0.5 + r(), r(), 0.5 + r(), r()], i * 4)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 4))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 4, 0), 6)
    return g
  }, [])
  useFrame(({ clock }) => (mat.uniforms.uTime.value = clock.elapsedTime))
  return <points geometry={geo} material={mat} position={[0, 0, HALL.bookZ]} frustumCulled={false} />
}

// Hand the hall's light rig to the haze pass
function HallVolume() {
  useFrame(() => {
    const h = volume.hall
    h.origin[0] = INT.x
    h.origin[1] = INT.z
    h.sun.copy(SUN_POS)
    h.sunE = HALL_SUN_E * (1 - HALL_DIM * timeline.void) * (1 - timeline.hallOut)
    h.haze = 0.013
    h.bookTop.set(0, OCULUS_Y, HALL.bookZ)
    h.bookE = BOOK_E * (1 + 0.9 * timeline.void)
    h.bookY = HALL.bookY
  })
  return null
}

// ---------------- the levitating Box of Secrets (SecretBox.jsx: its lid opens on scroll and the camera is sucked in; boxLife.js) ----------------
function BookShrine({ m }) {
  return (
    <group userData={{ keep: true }}>
      <PedestalGlow />
      <RedBackdrop />
      {/* low two-tier marble pedestal with a gilt ring, under the floating box */}
      <mesh position={[0, 0.04, HALL.bookZ]} material={m.green} castShadow receiveShadow>
        <cylinderGeometry args={[0.72, 0.76, 0.08, 64]} />
      </mesh>
      <mesh position={[0, 0.085, HALL.bookZ]} rotation={[Math.PI / 2, 0, 0]} material={m.gold}>
        <torusGeometry args={[0.56, 0.012, 8, 64]} />
      </mesh>
      <mesh position={[0, 0.12, HALL.bookZ]} material={m.blackMarble} castShadow receiveShadow>
        <cylinderGeometry args={[0.52, 0.55, 0.08, 64]} />
      </mesh>
      <Suspense fallback={null}>
        <SecretBox y0={HALL.bookY - 0.1} z0={HALL.bookZ} />
      </Suspense>
    </group>
  )
}

// Cast bronze for the subway door: a hammered, cast-and-patinated surface. Height field -> normal map, a roughness map
// (worn high spots are smoother, crevices rougher) and a colour map that darkens and greens in the hollows.
let DOOR_MAPS = null
function bronzeMaps() {
  if (DOOR_MAPS) return DOOR_MAPS
  const N = 512
  const r = rng(11)
  const g = []
  for (let i = 0; i < 17 * 17; i++) g.push(r())
  const vn = (x, y, f) => {
    const fx = (x / N) * f
    const fy = (y / N) * f
    const xi = Math.floor(fx)
    const yi = Math.floor(fy)
    const tx = fx - xi
    const ty = fy - yi
    const sx = tx * tx * (3 - 2 * tx)
    const sy = ty * ty * (3 - 2 * ty)
    const a = (i, j) => g[(((j % 16) + 16) % 16) * 17 + (((i % 16) + 16) % 16)]
    return (a(xi, yi) * (1 - sx) + a(xi + 1, yi) * sx) * (1 - sy) + (a(xi, yi + 1) * (1 - sx) + a(xi + 1, yi + 1) * sx) * sy
  }
  const H = new Float32Array(N * N)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const brush = vn(x * 0.05, y, 16) // fine vertical grain of a hand-finished casting
      H[y * N + x] = vn(x, y, 4) * 0.5 + vn(x, y, 8) * 0.28 + vn(x, y, 16) * 0.12 + brush * 0.1 + (r() - 0.5) * 0.04
    }
  }
  const mk = (fn, srgb) => {
    const c = document.createElement('canvas')
    c.width = c.height = N
    const ctx = c.getContext('2d')
    const id = ctx.createImageData(N, N)
    fn(id.data)
    ctx.putImageData(id, 0, 0)
    const t = new THREE.CanvasTexture(c)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    t.anisotropy = 8
    t.repeat.set(1, 2)
    return t
  }
  const at = (x, y) => H[((((y % N) + N) % N) * N) + (((x % N) + N) % N)]
  const normalMap = mk((d) => {
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const dx = (at(x - 1, y) - at(x + 1, y)) * 5.5
        const dy = (at(x, y - 1) - at(x, y + 1)) * 5.5
        const l = Math.hypot(dx, dy, 1)
        const i = (y * N + x) * 4
        d[i] = (dx / l) * 127 + 128
        d[i + 1] = (dy / l) * 127 + 128
        d[i + 2] = (1 / l) * 127 + 128
        d[i + 3] = 255
      }
  }, false)
  const roughnessMap = mk((d) => {
    for (let i = 0; i < N * N; i++) {
      const v = 0.34 + (1 - H[i]) * 0.42
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.min(255, v * 255)
      d[i * 4 + 3] = 255
    }
  }, false)
  const map = mk((d) => {
    for (let i = 0; i < N * N; i++) {
      const h = H[i]
      const k = 0.62 + h * 0.62 // worn high spots catch the light, hollows go dark
      const g = Math.max(0, 0.36 - h) * 1.4 // a little verdigris in the deepest hollows
      d[i * 4] = Math.min(255, 122 * k * (1 - g * 0.5))
      d[i * 4 + 1] = Math.min(255, 94 * k * (1 + g * 0.25))
      d[i * 4 + 2] = Math.min(255, 60 * k * (1 + g * 0.1))
      d[i * 4 + 3] = 255
    }
  }, true)
  return (DOOR_MAPS = { map, normalMap, roughnessMap })
}

function useDoorMaterials() {
  return useMemo(() => {
    const t = bronzeMaps()
    const cast = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughnessMap: t.roughnessMap, roughness: 1, metalness: 0.88, envMapIntensity: 1.6 })
    const panel = cast.clone()
    panel.color = new THREE.Color('#bba98c')
    panel.metalness = 0.82
    // polished rails, stiles and mouldings: warm, bright and smooth, so they catch the room's light along their edges
    const trim = new THREE.MeshStandardMaterial({ color: '#b98d4a', metalness: 1, roughness: 0.3, envMapIntensity: 1.8 })
    const brass = new THREE.MeshStandardMaterial({ color: '#d8b25c', metalness: 1, roughness: 0.2, envMapIntensity: 1.8 })
    // two layers of glass: a pale green frosted shell round a bright filament core
    const shell = new THREE.MeshPhysicalMaterial({ color: '#8fe3b0', emissive: '#37b56f', emissiveIntensity: 0.32, roughness: 0.22, transparent: true, opacity: 0.62, clearcoat: 1, clearcoatRoughness: 0.1 })
    const core = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.6, 2.8) })
    return { cast, panel, trim, brass, shell, core }
  }, [])
}

// One leaf of the door, in its own frame: x across (hinge edge at +sd * 0.59), y up (0..3.6), z toward the hall.
// Framed cast bronze: stiles and rails proud of the slab, two raised and moulded panels, a ring rosette, pull bars,
// a kick plate, hinge knuckles. Both faces carry the same work.
function DoorLeaf({ sd, d }) {
  const B = (s, p, m, key, rot) => (
    <mesh key={key} position={p} rotation={rot} material={m} castShadow receiveShadow>
      <boxGeometry args={s} />
    </mesh>
  )
  const out = [B([1.18, 3.6, 0.07], [0, 1.8, 0], d.cast, 'core')]
  for (const f of [1, -1]) {
    const k = (n) => n + f
    // stiles, rails
    for (const x of [-0.505, 0.505]) out.push(B([0.17, 3.6, 0.034], [x, 1.8, f * 0.05], d.trim, k('st' + x)))
    out.push(B([1.18, 0.2, 0.034], [0, 3.5, f * 0.05], d.trim, k('rt')))
    out.push(B([1.18, 0.16, 0.034], [0, 1.55, f * 0.05], d.trim, k('rm')))
    out.push(B([1.18, 0.46, 0.04], [0, 0.23, f * 0.052], d.brass, k('kick')))
    // raised panels with a moulding round each
    const panels = [
      [0.955, 0.9],
      [2.515, 1.62],
    ]
    panels.forEach(([cy, h], i) => {
      out.push(B([0.72, h, 0.026], [0, cy, f * 0.057], d.panel, k('pn' + i)))
      const m = 0.028
      out.push(B([0.78, m, 0.036], [0, cy + h / 2 + m / 2, f * 0.054], d.trim, k('mt' + i)))
      out.push(B([0.78, m, 0.036], [0, cy - h / 2 - m / 2, f * 0.054], d.trim, k('mb' + i)))
      out.push(B([m, h, 0.036], [0.375, cy, f * 0.054], d.trim, k('ml' + i)))
      out.push(B([m, h, 0.036], [-0.375, cy, f * 0.054], d.trim, k('mr' + i)))
    })
    // rosette: ring and boss in the tall panel
    out.push(
      <mesh key={k('ring')} position={[0, 2.62, f * 0.078]} material={d.brass} castShadow>
        <torusGeometry args={[0.21, 0.014, 10, 56]} />
      </mesh>,
      <mesh key={k('ring2')} position={[0, 2.62, f * 0.074]} material={d.trim} castShadow>
        <torusGeometry args={[0.3, 0.01, 10, 56]} />
      </mesh>,
      <mesh key={k('boss')} position={[0, 2.62, f * 0.076]} rotation={[f * Math.PI / 2, 0, 0]} material={d.brass} castShadow>
        <cylinderGeometry args={[0.07, 0.085, 0.03, 28]} />
      </mesh>
    )
    // pull bar near the meeting stile, on standoffs
    const px = -sd * 0.42
    out.push(
      <mesh key={k('pull')} position={[px, 1.05, f * 0.14]} material={d.brass} castShadow>
        <cylinderGeometry args={[0.019, 0.019, 0.6, 16]} />
      </mesh>
    )
    for (const y of [0.8, 1.3])
      out.push(
        <mesh key={k('so' + y)} position={[px, y, f * 0.1]} rotation={[Math.PI / 2, 0, 0]} material={d.brass} castShadow>
          <cylinderGeometry args={[0.014, 0.014, 0.08, 10]} />
        </mesh>
      )
  }
  // hinge knuckles
  for (const y of [0.45, 1.8, 3.15])
    out.push(
      <mesh key={'h' + y} position={[sd * 0.6, y, 0]} material={d.brass} castShadow>
        <cylinderGeometry args={[0.024, 0.024, 0.2, 14]} />
      </mesh>
    )
  return <group>{out}</group>
}

// The way to the subway: a tall bronze double door in the end wall, opposite the entrance, under the clock. Its leaves
// swing open into the hall (timeline.subDoor) onto a bright stairwell going down; green globe lamps flank it.
function SubwayDoor({ m }) {
  const zw = HALL.zEnd
  const left = useRef()
  const right = useRef()
  const spill = useRef()
  const d = useDoorMaterials()
  const aim = useMemo(() => new THREE.Object3D(), [])
  const sign = useMemo(
    () =>
      canvasTexture(1024, 256, (c, w, h) => {
        const gr = c.createLinearGradient(0, 0, 0, h)
        gr.addColorStop(0, '#2a1c10')
        gr.addColorStop(1, '#150d07')
        c.fillStyle = gr
        c.fillRect(0, 0, w, h)
        speckle(c, w, h, 2600, 0.1, true)
        c.strokeStyle = '#d4a64e'
        c.lineWidth = 7
        c.strokeRect(14, 14, w - 28, h - 28)
        c.lineWidth = 2
        c.strokeRect(30, 30, w - 60, h - 60)
        c.fillStyle = '#e8c06a'
        c.font = '600 112px Georgia, "Times New Roman", serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText('S U B W A Y', w / 2, h / 2 + 6)
      }),
    []
  )
  const signMat = useMemo(() => new THREE.MeshStandardMaterial({ map: sign, emissiveMap: sign, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.38, roughness: 0.45, metalness: 0.35 }), [sign])
  useFrame(() => {
    const o = timeline.subDoor
    if (left.current) left.current.rotation.y = -o * 1.85
    if (right.current) right.current.rotation.y = o * 1.85
    if (spill.current) spill.current.intensity = 8 * o
  })
  const leaf = (sd) => (
    <group ref={sd < 0 ? left : right} position={[sd * 1.2, 0, zw + 0.3]}>
      <group position={[-sd * 0.6, 0, 0]}>
        <DoorLeaf sd={sd} d={d} />
      </group>
    </group>
  )
  return (
    <group>
      {[-1, 1].map((sd) => (
        <group key={sd}>
          {/* marble pilaster jamb on a green marble plinth, gilt capital, moulded impost */}
          <MB s={[0.36, 3.1, 0.3]} p={[sd * 1.42, 0.5 + 1.55, zw + 0.15]} m={m.column} />
          <MB s={[0.52, 0.5, 0.38]} p={[sd * 1.42, 0.25, zw + 0.19]} m={m.green} />
          <MB s={[0.58, 0.07, 0.42]} p={[sd * 1.42, 0.535, zw + 0.21]} m={m.gold} cs={false} />
          <MB s={[0.5, 0.12, 0.36]} p={[sd * 1.42, 3.66, zw + 0.18]} m={m.gold} />
          <MB s={[0.58, 0.14, 0.42]} p={[sd * 1.42, 3.79, zw + 0.21]} m={m.ivory} />
          {/* wall lamp: brass plate, arm, cup, frosted green globe round a bright core, and the light it gives */}
          <mesh position={[sd * 1.9, 3.4, zw + 0.012]} rotation={[Math.PI / 2, 0, 0]} material={d.brass}>
            <cylinderGeometry args={[0.1, 0.1, 0.024, 28]} />
          </mesh>
          <mesh position={[sd * 1.9, 3.4, zw + 0.24]} rotation={[Math.PI / 2, 0, 0]} material={d.brass} castShadow>
            <cylinderGeometry args={[0.02, 0.02, 0.46, 12]} />
          </mesh>
          <mesh position={[sd * 1.9, 3.255, zw + 0.5]} material={d.brass} castShadow>
            <cylinderGeometry args={[0.075, 0.045, 0.09, 24]} />
          </mesh>
          <mesh position={[sd * 1.9, 3.45, zw + 0.5]} material={d.shell}>
            <sphereGeometry args={[0.17, 32, 20]} />
          </mesh>
          <mesh position={[sd * 1.9, 3.45, zw + 0.5]} material={d.core}>
            <sphereGeometry args={[0.045, 16, 12]} />
          </mesh>
          <mesh position={[sd * 1.9, 3.64, zw + 0.5]} material={d.brass} castShadow>
            <cylinderGeometry args={[0.04, 0.06, 0.06, 20]} />
          </mesh>
          <pointLight position={[sd * 1.9, 3.45, zw + 0.55]} color="#c4f3d4" intensity={1.5} distance={5} decay={2} />
        </group>
      ))}
      {/* lintel: ivory beam, gilt fillet, cornice, keystone, and the carved sign panel */}
      <MB s={[3.3, 0.5, 0.34]} p={[0, 4.04, zw + 0.17]} m={m.ivory} />
      <MB s={[3.0, 0.04, 0.37]} p={[0, 3.8, zw + 0.19]} m={m.gold} cs={false} />
      <MB s={[3.6, 0.14, 0.46]} p={[0, 4.36, zw + 0.23]} m={m.ivory} />
      <MB s={[3.64, 0.03, 0.5]} p={[0, 4.44, zw + 0.25]} m={m.gold} cs={false} />
      <MB s={[0.3, 0.54, 0.4]} p={[0, 4.03, zw + 0.2]} m={m.column} />
      <MB s={[2.5, 0.72, 0.09]} p={[0, 4.84, zw + 0.045 + 0.2]} m={m.darkWood} />
      <mesh position={[0, 4.84, zw + 0.2 + 0.095]} material={signMat}>
        <planeGeometry args={[2.34, 0.585]} />
      </mesh>
      {/* sill: green marble in the opening, a brass threshold under the leaves */}
      <MB s={[2.5, 0.03, 0.6]} p={[0, 0.015, zw - 0.0]} m={m.green} cs={false} />
      <MB s={[2.5, 0.025, 0.12]} p={[0, 0.0405, zw + 0.3]} m={m.gold} cs={false} />
      {leaf(-1)}
      {leaf(1)}
      {USE_SUBWAY && <pointLight ref={spill} position={[0, 1.8, zw + 1.4]} color="#e8fff0" intensity={0} distance={11} decay={2} />}
      {/* the hall lights the door like anything else in it: a chandelier-high, warm accent from the room */}
      <spotLight position={[0, 6.2, zw + 3.6]} target={aim} angle={0.42} penumbra={1} color="#ffd9a6" intensity={70} distance={14} decay={2} />
      <primitive object={aim} position={[0, 1.9, zw + 0.3]} />
    </group>
  )
}

// Hold on the box (holdLife.js): every warm light in the hall (window sun, oculus, area lights, lamps) turns red together, with a slow
// pulse. The lights are found by walking the hall group, so nothing has to register itself; green and cool lights are left alone.
const RED = new THREE.Color('#ff2e14')
const isKept = (o) => { for (let n = o; n; n = n.parent) if (n.userData && n.userData.keep) return true; return false }

// The hall goes dark as you hold (hold.void follows the ring, 1 once it is full), like 0.University's hold: every light that is not the
// box's own (the oculus ray, the pedestal glow) is scaled down to a few percent, so the hall is left as a faint red silhouette and
// the box stands in its ray. Lights are scaled, never removed (that would recompile every material); restored when the hold lets go.
const HALL_DIM = 0.93
function HallDim({ root }) {
  const st = useRef({ list: [], frame: 0, on: false })
  useFrame(() => {
    const d = timeline.void
    const s = st.current
    if (!root.current) return
    if (d <= 0.0005 && !s.on) return
    if (d > 0.0005 && (s.frame++ % 90 === 0 || !s.list.length)) {
      s.list = []
      root.current.traverse((o) => {
        if (!o.isLight || isKept(o)) return
        if (o.userData.dimI0 === undefined) o.userData.dimI0 = o.intensity
        s.list.push(o)
      })
    }
    s.on = d > 0.0005
    const k = (1 - HALL_DIM * d) * (1 - timeline.hallOut)
    for (const o of s.list) o.intensity = o.userData.dimI0 * k
    if (!s.on) { for (const o of s.list) { o.intensity = o.userData.dimI0; o.userData.dimI0 = undefined } s.list = [] }
  })
  return null
}

// Once the silhouette has gone out to black (hallOut 1) the hall's meshes are hidden so the red space behind the box can show.
// Restored when the visitor scrolls back out of the box scene.
function HallVanish({ root }) {
  const st = useRef({ gone: false, hid: [], f: 0 })
  useFrame(() => {
    const s = st.current
    if (!root.current) return
    if (timeline.hallOut >= 1) {
      // hide everything and keep it hidden every frame (some parts toggle their own visibility), re-sweeping every 15 frames because
      // parts of the hall that load lazily can mount after the first pass
      if (!s.gone || s.f++ % 15 === 0) {
        s.gone = true
        const seen = new Set(s.hid)
        root.current.traverse((o) => {
          if (isKept(o)) return
          if ((o.isMesh || o.isPoints || o.isLine) && !seen.has(o)) s.hid.push(o)
        })
      }
      for (const o of s.hid) o.layers.set(1) // off the camera's layer: some parts toggle their own `visible` every frame, a layer they never touch
    } else if (timeline.hallOut <= 0 && s.gone) {
      s.gone = false
      for (const o of s.hid) o.layers.set(0)
      s.hid = []
    }
  })
  return null
}

// 0.University's second scene: a deep red space lit by RAYS that stream upward: long soft columns of light rising from below the frame,
// each with its own width, speed and phase, in three layers (near and wide, mid, far and fine) so they slide past each other, with a
// red glow behind the subject and a dark vignette. A full-screen quad at the far plane (screen space, so it always sits behind the box),
// shown only once the hall is gone.
const BD_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`
const BD_FRAG = /* glsl */ `
  varying vec2 vUv; uniform float uA; uniform float uT; uniform float uAsp; uniform float uZoom;
  float h(float n){ return fract(sin(n * 127.1 + 31.7) * 43758.5453); }
  // one layer of rays: cells across x (n of them per screen width), each ray has its own width, strength and a pulse train that travels up
  float rays(vec2 q, float n, float speed, float len, float seed){
    float x = q.x * n;
    float id = floor(x);
    float fx = fract(x) - 0.5;
    float on = step(0.38, h(id + seed));                       // not every cell has a ray
    float w = 0.12 + 0.3 * h(id * 1.7 + seed + 3.0);           // ray half-width inside its cell
    float prof = smoothstep(w, 0.0, abs(fx + (h(id + seed + 9.0) - 0.5) * 0.3));
    prof *= prof;
    float ph = h(id + seed + 5.0) * 6.2831;
    float sp = speed * (0.7 + 0.6 * h(id + seed + 7.0));
    // light pulses climb the ray: a long soft wave in y that moves up with time (the ray is dim between pulses, never fully dark)
    float wave = 0.5 + 0.5 * sin(6.2831 * (q.y / len - uT * sp) + ph);
    wave = 0.25 + 0.75 * pow(wave, 2.2);
    return on * prof * wave * (0.55 + 0.45 * h(id + seed + 11.0));
  }
  void main(){
    vec2 uz = (vUv - 0.5) / uZoom + 0.5;
    vec2 p = (uz - vec2(0.5, 0.45)) * vec2(uAsp, 1.0);
    float r = length(p);
    float glow = exp(-pow(r / 0.5, 2.0));
    float wide = exp(-pow(r / 1.1, 2.0));
    vec2 q = vec2(uz.x * uAsp, uz.y);
    float s = 0.0;
    s += rays(q, 5.0, 0.055, 1.4, 1.0) * 1.0;                  // near, wide, slow
    s += rays(q + vec2(0.17, 0.0), 11.0, 0.085, 1.1, 7.0) * 0.8;
    s += rays(q + vec2(0.41, 0.0), 24.0, 0.13, 0.8, 19.0) * 0.55; // far, fine, quicker
    // the rays are brightest low down (their source is below the frame) and thin out towards the top
    float up = mix(1.25, 0.25, smoothstep(0.0, 1.0, uz.y));
    vec3 col = vec3(0.09, 0.0, 0.0) * (0.3 + 0.7 * wide);
    col += vec3(0.95, 0.0, 0.004) * glow * 0.55;
    col += vec3(1.0, 0.03, 0.02) * s * up * (0.25 + 0.75 * wide) * 1.25;
    col *= 1.0 - 0.96 * smoothstep(0.25, 1.05, r); // dark to the edges: the light lives around the box
    gl_FragColor = vec4(col * uA * 0.042, 1.0);
  }`
function RedBackdrop() {
  const mesh = useRef()
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: BD_VERT, fragmentShader: BD_FRAG, depthWrite: false, depthTest: true, toneMapped: false,
    uniforms: { uA: { value: 0 }, uT: { value: 0 }, uAsp: { value: 1.6 }, uZoom: { value: 1 } },
  }), [])
  useFrame(({ clock, size }) => {
    const on = timeline.bd > 0.001
    if (mesh.current) mesh.current.visible = on
    if (!on) return
    mat.uniforms.uA.value = timeline.bd
    mat.uniforms.uT.value = clock.elapsedTime
    mat.uniforms.uAsp.value = size.width / size.height
    const zz = Math.min(1, hold.ts / 1.6)
    mat.uniforms.uZoom.value = 1 + 0.08 * (1 - zz * (2 - zz)) // 0.University: the new scene settles from a slight zoom as it comes up
  })
  return (
    <mesh ref={mesh} material={mat} frustumCulled={false} renderOrder={-100} visible={false}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  )
}

// A faint under-light that keeps the pedestal visible (the box shades it from the ray above): warm at rest, red with the hold, and
// stronger as the hall is drawn away.
const _pgW = new THREE.Color('#ffd6a0')
const _pgR = new THREE.Color('#ff3a1c')
function PedestalGlow() {
  const l = useRef()
  useFrame(() => {
    if (!l.current) return
    l.current.intensity = BOOK_E * 0.22 * 1.3 * (0.55 + 0.9 * timeline.void)
    l.current.color.copy(_pgW).lerp(_pgR, Math.min(1, timeline.red * 1.15))
  })
  return <pointLight ref={l} position={[0.2, 0.42, HALL.bookZ + 1.0]} color="#ffd6a0" intensity={0} distance={3} decay={2} />
}

function RedLights({ root }) {
  const st = useRef({ list: [], frame: 0, on: false })
  useFrame(() => {
    const r = timeline.red
    const s = st.current
    if (r <= 0 && !s.on) return
    if (!root.current) return
    if (r > 0 && s.frame++ % 90 === 0) {
      s.list = []
      root.current.traverse((o) => {
        if (!o.isLight) return
        if (!o.userData.c0) o.userData.c0 = o.color.clone()
        const c = o.userData.c0
        if (c.r >= c.g && c.g >= c.b * 0.95 && c.r > 0.4 && !isKept(o)) s.list.push(o)
      })
    }
    const cc = 0
    const dim = 0.06 + 0.94 * (1 - Math.min(1, Math.max(0, (cc - 0.05) / 0.5)))
    for (const o of s.list) {
      if (o.userData.keep) continue
      o.color.copy(o.userData.c0).lerp(RED, Math.min(1, r * 1.15)) // the slow pulse lives in the grade (uRed)
      if (cc > 0) {
        if (o.userData.i0 === undefined) o.userData.i0 = o.intensity
        o.intensity = o.userData.i0 * dim // the lamps, windows and chandeliers go out with the walls that held them
      }
    }
    s.on = r > 0
    if (r <= 0) { for (const o of s.list) { o.color.copy(o.userData.c0); if (o.userData.i0 !== undefined) o.intensity = o.userData.i0 }; s.list = [] }
  })
  return null
}

export default function Interior() {
  const m = useHallMaterials()
  const root = useRef()
  return (
    <group ref={root} position={[INT.x, 0, INT.z]} rotation={[0, -Math.PI / 2, 0]}>
      <RedLights root={root} />
      <HallDim root={root} />
      <HallVanish root={root} />
      <Floor m={m} />
      <Walls m={m} />
      <Colonnades m={m} />
      <Ceiling m={m} />
      <Tellers m={m} />
      <Clock m={m} />
      <Chandelier z={-7.5} m={m} />
      <Chandelier z={12.5} m={m} />
      <Stanchions m={m} />
      <Daylight />
      <Oculus />
      <Motes />
      <HallVolume />
      <BookShrine m={m} />
      <SubwayDoor m={m} />
      {/* the stairwell behind the subway doors is only reached on the subway route; its four lamps cost every pixel of the hall */}
      {USE_SUBWAY && <Stairwell m={m} />}
    </group>
  )
}

// The interior HDRI (dim, warm Victorian music hall) used as the environment while inside
export const INTERIOR_HDRI = BASE + 'hdri/music_hall_01_1k.hdr'
