import { useMemo } from 'react'
import * as THREE from 'three'
import { usePBR, ageStone, meterBox, canvasTexture, speckle } from './assets'
import { BANK, STREET_TREES, STREET_LAMPS } from './layout'
import { rng } from './rand'

// Antique Manhattan neighbours built flush against the Blade bank's sides, one continuous street wall with
// shared base and cornice lines. Each faces -x (back toward the park). Local frame: origin on the ground at the centre of the facade, +z out of the facade, +x = world +z.
const UNIT = new THREE.BoxGeometry(1, 1, 1)
const DEPTH = 18

// Many small boxes of one material as a single InstancedMesh. item = [x, y, z, sx, sy, sz, rz?]
function makeBoxes(items, material, { cast = true } = {}) {
  const mesh = new THREE.InstancedMesh(UNIT, material, Math.max(1, items.length))
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  items.forEach(([x, y, z, sx, sy, sz, rz = 0], i) => {
    q.setFromEuler(e.set(0, 0, rz))
    mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)))
  })
  mesh.count = items.length
  mesh.castShadow = cast
  mesh.receiveShadow = true
  mesh.computeBoundingSphere()
  return mesh
}

function awningTexture(color, stripe) {
  return canvasTexture(512, 256, (c, w, h) => {
    c.fillStyle = color
    c.fillRect(0, 0, w, h)
    if (stripe) {
      c.fillStyle = stripe
      for (let i = 0; i < 12; i += 2) c.fillRect((i / 12) * w, 0, w / 12, h)
    }
    const g = c.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, 'rgba(255,245,225,0.18)')
    g.addColorStop(1, 'rgba(0,0,0,0.15)')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    speckle(c, w, h, 4000, 0.1, false)
    speckle(c, w, h, 2500, 0.1, true)
  })
}

// Builds every facade element for one building as a handful of instanced meshes.
// opts.side: a side elevation (windows from opts.startFloor up, no shopfronts) for walls seen above a lower neighbour.
function buildFacade(b, mats, opts = {}) {
  const r = rng(b.seed + (opts.side ? 50 : 0))
  const side = !!opts.side
  const W = side ? DEPTH : b.width
  const cols = side ? 6 : b.cols
  const H = b.ground + (b.floors - 1) * b.fh
  const glass = []
  const warm = []
  const frame = []
  const trim = []
  const dark = []
  const iron = []
  const winW = Math.min(1.35, (W / cols) * 0.55)
  const winH = b.fh * 0.58
  const colX = (c) => -W / 2 + ((c + 0.5) * W) / cols

  // upper floors: window grid with frames, glazing bars, lintels and sills
  for (let f = side ? opts.startFloor : 1; f < b.floors; f++) {
    const y0 = b.ground + (f - 1) * b.fh + b.fh * 0.24
    const cy = y0 + winH / 2
    for (let c = 0; c < cols; c++) {
      const x = colX(c)
      ;(r() < 0.07 ? warm : glass).push([x, cy, 0.01, winW, winH, 0.04])
      frame.push([x - winW / 2, cy, 0.05, 0.07, winH, 0.08], [x + winW / 2, cy, 0.05, 0.07, winH, 0.08])
      frame.push([x, y0, 0.05, winW + 0.07, 0.07, 0.08], [x, y0 + winH, 0.05, winW + 0.07, 0.07, 0.08])
      frame.push([x, y0 + winH * 0.55, 0.05, winW, 0.06, 0.07], [x, cy, 0.04, 0.045, winH, 0.05])
      trim.push([x, y0 + winH + 0.17, 0.08, winW + 0.38, 0.3, 0.16]) // lintel
      if (b.hoods) trim.push([x, y0 + winH + 0.36, 0.12, winW + 0.55, 0.08, 0.25])
      trim.push([x, y0 - 0.06, 0.11, winW + 0.3, 0.1, 0.22]) // sill
    }
  }
  // strong string course on the bank's cornice line (tall neighbours), then the cornice
  if (b.course) trim.push([0, b.ground + 3 * b.fh, 0.22, W + 0.3, 0.4, 0.5], [0, b.ground + 3 * b.fh + 0.26, 0.3, W + 0.4, 0.12, 0.66])
  trim.push([0, H + 0.4, 0.06, W, 0.8, 0.12]) // frieze band
  const corniceMat = b.metalCornice ? dark : trim
  corniceMat.push([0, H + 1.0, 0.55, W + 1.2, 0.35, 1.1], [0, H + 1.25, 0.6, W + 1.4, 0.16, 1.2])
  for (let x = -W / 2 + 0.4; x <= W / 2 - 0.3; x += 0.9) corniceMat.push([x, H + 0.6, 0.35, 0.22, 0.55, 0.55])

  const awnings = []
  let bayW = 0
  if (!side) {
    // quoins up the corners
    for (const sx of [-1, 1]) for (let y = b.ground + 0.4; y < H; y += 1.1) trim.push([sx * (W / 2 - 0.3 + (y / 1.1 % 2 < 1 ? 0 : 0.2)), y + 0.45, 0.07, 0.6 - (y / 1.1 % 2 < 1 ? 0 : 0.2), 0.5, 0.12])
    // rusticated base (outset 0.08), base course = the bank's stylobate line, then storefronts and one doorway
    const gz = 0.1
    const bays = Math.max(2, Math.round(cols / 2))
    bayW = W / bays
    const door = Math.floor(bays / 2)
    trim.push([0, 0.25, 0.1, W + 0.2, 0.5, 0.2]) // plinth
    trim.push([0, b.ground - 0.15, 0.12, W + 0.2, 0.3, 0.25]) // string course = bank's base cornice (4.2..4.5)
    dark.push([0, b.ground - 0.9, gz + 0.04, W - 0.3, 0.6, 0.1]) // sign band
    for (let i = 0; i < bays; i++) {
      const x = -W / 2 + (i + 0.5) * bayW
      if (i === door) {
        dark.push([x, 1.5, gz + 0.04, 1.8, 3.0, 0.1])
        glass.push([x, 3.3, gz + 0.02, 1.8, 0.45, 0.06])
        trim.push([x - 1.1, 1.6, gz + 0.04, 0.22, 3.2, 0.22], [x + 1.1, 1.6, gz + 0.04, 0.22, 3.2, 0.22], [x, 3.4, gz + 0.06, 2.6, 0.3, 0.3], [x, 3.62, gz + 0.1, 2.9, 0.1, 0.42])
        trim.push([x, 0.08, gz + 0.5, 2.8, 0.16, 0.7])
        if (b.flag) b.flagX = x
      } else {
        const w = bayW - 1.4
        glass.push([x, 2.0, gz + 0.02, w, 2.2, 0.04])
        frame.push([x - w / 2, 2.0, gz + 0.05, 0.1, 2.2, 0.1], [x + w / 2, 2.0, gz + 0.05, 0.1, 2.2, 0.1], [x, 2.0, gz + 0.05, 0.06, 2.2, 0.08])
        frame.push([x, 2.95, gz + 0.05, w, 0.07, 0.08])
        trim.push([x, 0.85, gz + 0.1, w + 0.45, 0.16, 0.26], [x, 3.2, gz + 0.06, w + 0.45, 0.28, 0.2], [x - w / 2 - 0.12, 2.0, gz + 0.05, 0.2, 2.3, 0.14], [x + w / 2 + 0.12, 2.0, gz + 0.05, 0.2, 2.3, 0.14])
        awnings.push(x)
      }
    }
    // fire escape: platforms, railings, posts and stair-ladders over the two central columns
    if (b.fireEscape) {
      const c0 = Math.floor(cols / 2) - 1
      const x0 = colX(c0) - winW / 2 - 0.3
      const x1 = colX(c0 + 1) + winW / 2 + 0.3
      const span = x1 - x0
      const cx = (x0 + x1) / 2
      for (let f = 1; f < b.floors; f++) {
        const y = b.ground + (f - 1) * b.fh + b.fh * 0.24 - 0.15
        iron.push([cx, y, 0.55, span, 0.05, 1.0])
        iron.push([cx, y + 1.0, 1.05, span, 0.04, 0.04], [cx, y + 0.5, 1.05, span, 0.03, 0.03])
        iron.push([x0, y + 1.0, 0.55, 0.03, 0.03, 1.0], [x1, y + 1.0, 0.55, 0.03, 0.03, 1.0])
        for (let x = x0; x <= x1 + 0.01; x += span / 6) iron.push([x, y + 0.5, 1.05, 0.03, 1.0, 0.03])
        if (f > 1) {
          const run = span * 0.55
          const rise = b.fh
          const len = Math.hypot(run, rise)
          iron.push([cx - span * 0.1, y - rise / 2, 0.75, 0.05, len, 0.5, Math.atan2(run, rise)])
        }
      }
    }
  }
  return {
    H,
    meshes: [
      makeBoxes(glass, mats.glass, { cast: false }),
      makeBoxes(warm, mats.warm, { cast: false }),
      makeBoxes(frame, mats.frame),
      makeBoxes(trim, mats.trim),
      makeBoxes(dark, mats.dark),
      makeBoxes(iron, mats.iron),
    ],
    awnings,
    bayW,
  }
}

function Neighbour({ b, tex }) {
  const mats = useMemo(() => {
    const wall = ageStone(new THREE.MeshStandardMaterial({ ...tex[b.wall], color: b.wallColor, roughness: 1 }), { strength: 0.7 })
    const trimMat = ageStone(new THREE.MeshStandardMaterial({ ...tex.trim, color: b.trimColor, roughness: 0.9 }), { strength: 0.5 })
    return {
      wall,
      rustic: ageStone(new THREE.MeshStandardMaterial({ ...tex.rustic, color: b.baseColor || b.trimColor, roughness: 1 }), { strength: 0.6 }),
      trim: trimMat,
      frame: new THREE.MeshStandardMaterial({ color: b.frameColor, roughness: 0.55, metalness: b.frameMetal ?? 0.2 }),
      glass: new THREE.MeshStandardMaterial({ color: '#15181a', roughness: 0.08, metalness: 0.55 }),
      warm: new THREE.MeshStandardMaterial({ color: '#2a1d10', emissive: '#ffb066', emissiveIntensity: 0.35, roughness: 0.15 }),
      dark: new THREE.MeshStandardMaterial({ ...tex.metal, color: b.darkColor, roughness: 0.6, metalness: 0.4 }),
      iron: new THREE.MeshStandardMaterial({ ...tex.metal, color: '#1c1c1d', roughness: 0.6, metalness: 0.6 }),
      awning: new THREE.MeshStandardMaterial({ map: awningTexture(b.awning, b.awningStripe), ...tex.linen, roughness: 0.92, side: THREE.DoubleSide }),
      flag: new THREE.MeshStandardMaterial({ color: '#7d2a2a', roughness: 0.9, side: THREE.DoubleSide }),
      pole: new THREE.MeshStandardMaterial({ color: '#3a2f22', roughness: 0.4, metalness: 0.8 }),
    }
  }, [b, tex])
  const f = useMemo(() => buildFacade(b, mats), [b, mats])
  const sideF = useMemo(() => (b.innerFloors && b.floors > b.innerFloors ? buildFacade(b, mats, { side: true, startFloor: b.innerFloors }) : null), [b, mats])
  const fill = b.fill || 0
  const baseH = b.ground - 0.15
  const body = useMemo(() => meterBox(b.width + fill, f.H + 0.9, DEPTH), [b.width, fill, f.H])
  const rusticGeo = useMemo(() => meterBox(b.width + 0.16 + fill, baseH, DEPTH + 0.16), [b, fill, baseH])
  const flagX = b.flagX ?? 0
  const FA = 0.55 // flag pole pitch
  return (
    <group position={[BANK.x + (b.setback || 0), 0, (b.z0 + b.z1) / 2]} rotation={[0, -Math.PI / 2, 0]}>
      <mesh geometry={body} position={[b.inner * fill / 2, (f.H + 0.9) / 2, -DEPTH / 2]} material={mats.wall} castShadow receiveShadow />
      <mesh geometry={rusticGeo} position={[b.inner * fill / 2, baseH / 2, -DEPTH / 2]} material={mats.rustic} castShadow receiveShadow />
      {f.meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
      {sideF && (
        <group position={[b.inner * b.width / 2, 0, -DEPTH / 2]} rotation={[0, b.inner < 0 ? -Math.PI / 2 : Math.PI / 2, 0]}>
          {sideF.meshes.map((m, i) => (
            <primitive key={i} object={m} />
          ))}
        </group>
      )}
      {f.awnings.map((x) => (
        <group key={x} position={[x, b.ground - 1.0, 0.1]}>
          <mesh position={[0, -0.32, 0.62]} rotation={[-Math.PI / 2 + 0.5, 0, 0]} material={mats.awning} castShadow receiveShadow>
            <planeGeometry args={[f.bayW - 0.5, 1.45]} />
          </mesh>
          <mesh position={[0, -0.78, 1.27]} material={mats.awning} castShadow>
            <planeGeometry args={[f.bayW - 0.5, 0.26]} />
          </mesh>
        </group>
      ))}
      {b.flag && (
        <group position={[flagX, 6.6, 0.25]}>
          <mesh position={[0, Math.sin(FA) * 1.6, Math.cos(FA) * 1.6]} rotation={[Math.PI / 2 - FA, 0, 0]} material={mats.pole} castShadow>
            <cylinderGeometry args={[0.035, 0.045, 3.2, 8]} />
          </mesh>
          <mesh position={[0, Math.sin(FA) * 2.9 - 0.62, Math.cos(FA) * 2.9 - 0.9]} rotation={[0, Math.PI / 2, 0]} material={mats.flag} castShadow>
            <planeGeometry args={[1.9, 1.2]} />
          </mesh>
        </group>
      )}
    </group>
  )
}

// Neighbours abut the bank (facade plane x = 46). z0..z1 in world space; the bank spans z -18.85 .. 15.15.
// Low wings carry the bank's cornice line (15.8); taller blocks step up, set back 0.5 m, with a string course on
// that same line. All share one rusticated base (the bank's 4.2 m base course) and one floor rhythm.
const WING_FH = (15.8 - 1 - 4.35) / 3
const TALL_FH = (15.8 - 4.35) / 3
const BUILDINGS = [
  // right of the bank: buff limestone wing, brownstone with green awnings, tall Beaux-Arts limestone block
  { seed: 11, z0: 15.75, z1: 26, fill: 0.6, inner: -1, floors: 4, fh: WING_FH, ground: 4.35, cols: 4, wall: 'granite', wallColor: '#cdbf9f', trimColor: '#d8cdb4', frameColor: '#3a3127', frameMetal: 0.7, darkColor: '#3b3a37', awning: '#6e3434', flag: true },
  { seed: 12, z0: 26, z1: 39, setback: 0.5, inner: -1, innerFloors: 4, floors: 6, fh: TALL_FH, ground: 4.35, cols: 5, wall: 'brownstone', wallColor: '#a88674', trimColor: '#8f7262', baseColor: '#9d8472', frameColor: '#2e3a33', darkColor: '#3a2f28', hoods: true, course: true, awning: '#3e5443' },
  { seed: 13, z0: 39, z1: 59, setback: 0.5, inner: -1, innerFloors: 6, floors: 11, fh: TALL_FH, ground: 4.35, cols: 7, wall: 'granite', wallColor: '#d4cbb9', trimColor: '#dcd4c3', frameColor: '#3a3127', frameMetal: 0.7, darkColor: '#3b3a37', course: true, awning: '#efe4cc', awningStripe: '#55603f' },
  // left of the bank: warm grey granite wing, red brick with stone trim and a fire escape, pale limestone block
  { seed: 21, z0: -29.5, z1: -19.45, fill: 0.6, inner: 1, floors: 4, fh: WING_FH, ground: 4.35, cols: 4, wall: 'granite', wallColor: '#bdb5a6', trimColor: '#cfc7b6', frameColor: '#2b2620', frameMetal: 0.5, darkColor: '#3a3833', awning: '#2f3b4f' },
  { seed: 22, z0: -44, z1: -29.5, setback: 0.5, inner: 1, innerFloors: 4, floors: 7, fh: TALL_FH, ground: 4.35, cols: 5, wall: 'brick', wallColor: '#a56f5b', trimColor: '#d0c6b2', baseColor: '#c9bfab', frameColor: '#1d1d1d', darkColor: '#2b2b2b', course: true, fireEscape: true, awning: '#3e5443' },
  { seed: 23, z0: -64, z1: -44, setback: 0.5, inner: 1, innerFloors: 7, floors: 9, fh: TALL_FH, ground: 4.35, cols: 7, wall: 'granite', wallColor: '#c9bfae', trimColor: '#d6cdba', frameColor: '#2b2620', frameMetal: 0.5, darkColor: '#3a3833', course: true, awning: '#efe4cc', awningStripe: '#55603f' },
].map((b) => ({ ...b, width: b.z1 - b.z0 }))

// Square tree pits (granite kerb, iron grate) and bronze lamps along the sidewalk
function StreetFurniture({ tex }) {
  const objs = useMemo(() => {
    const frameMat = ageStone(new THREE.MeshStandardMaterial({ ...tex.granite, color: '#9b968b', roughness: 0.95 }), { strength: 0.5 })
    const ironMat = new THREE.MeshStandardMaterial({ ...tex.metal, color: '#1b1b1c', roughness: 0.55, metalness: 0.6 })
    const bronze = new THREE.MeshStandardMaterial({ ...tex.metal, color: '#3b2d1e', roughness: 0.45, metalness: 0.85 })
    const lampGlass = new THREE.MeshStandardMaterial({ color: '#2a1d10', emissive: '#ffb066', emissiveIntensity: 0.6, roughness: 0.2 })
    const kerb = [], grate = [], bronzeB = [], glassB = []
    const Y = 0.08 // sidewalk top
    for (const t of STREET_TREES) {
      const S = 1.5
      kerb.push([t.x, Y + 0.03, t.z - S / 2, S + 0.2, 0.08, 0.14], [t.x, Y + 0.03, t.z + S / 2, S + 0.2, 0.08, 0.14], [t.x - S / 2, Y + 0.03, t.z, 0.14, 0.08, S - 0.1], [t.x + S / 2, Y + 0.03, t.z, 0.14, 0.08, S - 0.1])
      grate.push([t.x, Y + 0.01, t.z, S - 0.15, 0.025, S - 0.15])
      for (let i = -3; i <= 3; i++) grate.push([t.x + i * 0.18, Y + 0.035, t.z, 0.04, 0.03, S - 0.2])
      grate.push([t.x, Y + 0.035, t.z, 0.3, 0.03, 0.3])
    }
    for (const l of STREET_LAMPS) {
      bronzeB.push([l.x, 0.45, l.z, 0.34, 0.74, 0.34], [l.x, 0.9, l.z, 0.42, 0.1, 0.42], [l.x, 2.3, l.z, 0.1, 2.8, 0.1], [l.x, 3.78, l.z, 0.44, 0.08, 0.44], [l.x, 3.95, l.z, 0.22, 0.2, 0.22])
      glassB.push([l.x, 3.5, l.z, 0.32, 0.5, 0.32])
    }
    return [
      makeBoxes(kerb, frameMat),
      makeBoxes(grate, ironMat),
      makeBoxes(bronzeB, bronze),
      makeBoxes(glassB, lampGlass, { cast: false }),
    ]
  }, [tex])
  return objs.map((m, i) => <primitive key={i} object={m} />)
}

export default function Street() {
  const granite = usePBR('granite', [1 / 1.8, 1 / 1.8])
  const brick = usePBR('brick', [1 / 1.9, 1 / 1.9])
  const brownstone = usePBR('brownstone', [1 / 2, 1 / 2])
  const rustic = usePBR('rustic', [1 / 1.9, 1 / 1.9])
  const trim = usePBR('marble', [0.3, 0.3])
  const metal = usePBR('metal', [0.5, 0.5], { maps: ['normalMap', 'roughnessMap'] })
  const linen = usePBR('linen', [6, 5], { maps: ['normalMap'] })
  const tex = useMemo(() => ({ granite, brick, brownstone, rustic, trim, metal, linen }), [granite, brick, brownstone, rustic, trim, metal, linen])
  return (
    <>
      {BUILDINGS.map((b) => (
        <Neighbour key={b.seed} b={b} tex={tex} />
      ))}
      <StreetFurniture tex={tex} />
    </>
  )
}
