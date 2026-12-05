import { useMemo, useRef } from 'react'
import { useLoader, useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import * as THREE from 'three'
import { BASE, usePBR, ageStone, desaturate, meterBox, canvasTexture } from './assets'
import { BANK, ICON } from './layout'
import { useBladeGlyph } from './brand'
import { timeline } from './timeline'
import { volume } from './cinema'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'

RectAreaLightUniformsLib.init()

// "Blade AI": a Gilded-Age Beaux-Arts bank in soot-blackened granite. Local frame: origin on the ground
// at the centre of the facade plane, +z toward the park. Dimensions in metres.
const W = 34 // main block width
const H = 15.2 // main block wall height (cornice above)
const DEPTH = 20
const PORTICO = 10.7 // half-width of the portico / pediment
const STYLO = 2.0 // stylobate (podium) height = top of the steps
const COL_X = [-9.5, -6, -2.5, 2.5, 6, 9.5]
const COL_Z = 3.3
const DOOR = { half: 1.7, top: 8.4 }
const ICON_LOCAL_Y = ICON.y
// Cinzel SemiBold (OFL), converted to a three.js typeface so the letters can be real extruded gilt
const FONT = BASE + 'brand/cinzel-600.typeface.json'
const U = 0.35 // the frieze is 1.25 m tall (0.35 m taller than a plain frieze); everything above shifts up by U

// ---------- materials ----------
function useMaterials() {
  const granite = usePBR('granite', [1 / 1.8, 1 / 1.8]) // granite_tile_03: 1.8 m tile of 0.6 x 0.9 m blocks
  const rustic = usePBR('rustic', [1 / 1.9, 1 / 1.9]) // granite_wall: coursed rough blocks
  const marble = usePBR('marble', [2, 3]) // marble_01 on the column shafts (cylinder UVs 0..1)
  const smooth = usePBR('marble', [1 / 1.5, 1 / 1.5])
  const metal = usePBR('metal', [1 / 1.2, 1 / 1.2], { maps: ['normalMap', 'roughnessMap'] })
  return useMemo(() => {
    // Soot-black granite and black marble: the photographed stone is warm grey, so its hue is pulled
    // to neutral and the tint sets a physical albedo of ~3-5 % (polished black granite is ~4 %).
    const stone = (t, color, k = 1, rough = 1) =>
      ageStone(new THREE.MeshStandardMaterial({ ...t, color, roughness: rough, envMapIntensity: 0.75, normalScale: new THREE.Vector2(1.2, 1.2) }), { strength: k, desat: 0.85 })
    return {
      granite: stone(granite, '#383b40', 1, 0.85),
      trim: stone(smooth, '#2f3236', 0.8, 0.7),
      rustic: stone(rustic, '#323539', 1),
      steps: stone(granite, '#5b5b5b', 0.7, 0.8),
      shaft: desaturate(new THREE.MeshPhysicalMaterial({ ...marble, color: '#2a2b2e', roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2 }), 0.85),
      capital: stone(smooth, '#36383c', 0.6, 0.65),
      panel: new THREE.MeshPhysicalMaterial({ ...smooth, color: '#141415', roughness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.12 }),
      bronze: new THREE.MeshStandardMaterial({ ...metal, color: '#4a3826', metalness: 0.9, roughness: 0.45 }),
      brass: new THREE.MeshStandardMaterial({ color: '#c9a15a', metalness: 1, roughness: 0.22 }),
      glass: new THREE.MeshStandardMaterial({ color: '#0d0f11', metalness: 0.6, roughness: 0.08 }),
      glassWarm: new THREE.MeshStandardMaterial({ color: '#1d150d', emissive: '#ffae62', emissiveIntensity: 0.4, roughness: 0.1, metalness: 0.3 }),
      gilt: new THREE.MeshStandardMaterial({ color: '#d9ad55', metalness: 1, roughness: 0.25, envMapIntensity: 1.2 }),
      // the vestibule: the same black stone, honed, with a polished floor that carries the glow
      tunnelWall: stone(granite, '#2c2d2f', 0.9, 0.55),
      tunnelFloor: desaturate(new THREE.MeshPhysicalMaterial({ ...granite, color: '#3a3a3a', roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.32 }), 0.85),
      tunnelTrim: stone(smooth, '#4a4a4b', 0.45, 0.6),
    }
  }, [granite, rustic, marble, smooth, metal])
}

// Stone block with metre UVs
function B({ s, p, m, r }) {
  const g = useMemo(() => meterBox(...s), [s[0], s[1], s[2]])
  return <mesh geometry={g} position={p} rotation={r} material={m} castShadow receiveShadow />
}

// ---------- column parts (geometry built once, shared by all six) ----------
export function flutedShaft(r0, r1, h, flutes = 24) {
  const g = new THREE.CylinderGeometry(r1, r0, h, flutes * 8, 16, true)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const a = Math.atan2(z, x)
    const k = 1 - 0.05 * Math.abs(Math.sin((a * flutes) / 2))
    pos.setX(i, x * k)
    pos.setZ(i, z * k)
  }
  g.computeVertexNormals()
  return g
}

export function capitalGeometry() {
  const parts = []
  const add = (g, m) => {
    g.applyMatrix4(m)
    parts.push(g.index ? g.toNonIndexed() : g)
  }
  const M = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz))
  add(new THREE.TorusGeometry(0.53, 0.05, 10, 40), M(0, 0.03, 0, Math.PI / 2))
  // bell
  const bell = [[0.5, 0], [0.52, 0.2], [0.57, 0.45], [0.66, 0.68], [0.76, 0.8]].map(([r, y]) => new THREE.Vector2(r, y))
  add(new THREE.LatheGeometry(bell, 32), M(0, 0, 0))
  // two rows of acanthus leaves curling outward
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + row * (Math.PI / 8)
      const rr = row ? 0.64 : 0.56
      const y = row ? 0.42 : 0.2
      add(new THREE.SphereGeometry(1, 10, 8), M(Math.cos(a) * rr, y, Math.sin(a) * rr, 0, -a, row ? 0.45 : 0.3, 0.07, 0.24, 0.13))
    }
  }
  // corner volutes
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2
    add(new THREE.TorusGeometry(0.1, 0.035, 8, 20), M(Math.cos(a) * 0.74, 0.72, Math.sin(a) * 0.74, 0, -a + Math.PI / 2, 0))
  }
  // abacus
  add(new THREE.BoxGeometry(1.7, 0.2, 1.7), M(0, 0.9, 0))
  const merged = mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g }))
  merged.computeVertexNormals()
  return merged
}

export function baseGeometry() {
  const parts = []
  const add = (g, y, rx = 0) => {
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(rx).setPosition(0, y, 0))
    const n = g.index ? g.toNonIndexed() : g
    n.deleteAttribute('uv')
    parts.push(n)
  }
  add(new THREE.BoxGeometry(1.6, 0.28, 1.6), 0.14)
  add(new THREE.TorusGeometry(0.62, 0.1, 10, 40), 0.36, Math.PI / 2)
  add(new THREE.CylinderGeometry(0.55, 0.58, 0.12, 40), 0.48)
  add(new THREE.TorusGeometry(0.56, 0.07, 10, 40), 0.56, Math.PI / 2)
  const g = mergeGeometries(parts)
  g.computeVertexNormals()
  return g
}

function Columns({ m }) {
  const g = useMemo(() => ({ shaft: flutedShaft(0.6, 0.52, 9.5), cap: capitalGeometry(), base: baseGeometry() }), [])
  return COL_X.map((x) => (
    <group key={x} position={[x, STYLO, COL_Z]}>
      <mesh geometry={g.base} material={m.capital} castShadow receiveShadow />
      <mesh geometry={g.shaft} position={[0, 0.6 + 4.75, 0]} material={m.shaft} castShadow receiveShadow />
      <mesh geometry={g.cap} position={[0, 10.1, 0]} material={m.capital} castShadow receiveShadow />
    </group>
  ))
}

// ---------- entablature, frieze inscription, cornice, pediment ----------
function useLetters(text = 'BLADE AI', size = 1.08, tracking = 0.5) {
  const font = useLoader(FontLoader, FONT)
  return useMemo(() => {
    const parts = []
    let x = 0
    const res = font.data.resolution
    for (const ch of text) {
      const glyph = font.data.glyphs[ch]
      const adv = ((glyph ? glyph.ha : 500) * size) / res
      if (ch !== ' ') {
        const g = new THREE.ExtrudeGeometry(font.generateShapes(ch, size), {
          depth: 0.07, // enough relief to catch the low sun and the HDRI
          bevelEnabled: true,
          bevelThickness: 0.014,
          bevelSize: 0.009,
          bevelSegments: 2,
          curveSegments: 6,
        })
        g.translate(x, 0, 0)
        parts.push(g)
      }
      x += adv + tracking
    }
    const g = mergeGeometries(parts)
    g.computeBoundingBox()
    g.translate(-(g.boundingBox.min.x + g.boundingBox.max.x) / 2, 0, 0.014)
    return g
  }, [font, text, size, tracking])
}

function Entablature({ m }) {
  const letters = useLetters()
  const dentils = useMemo(() => {
    const geo = new THREE.BoxGeometry(0.14, 0.2, 0.18)
    const n = Math.floor((PORTICO * 2 + 0.6) / 0.28)
    const mesh = new THREE.InstancedMesh(geo, m.trim, n)
    const mat = new THREE.Matrix4()
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, mat.makeTranslation(-PORTICO - 0.3 + 0.14 + i * 0.28, 15.0 + U, 4.62))
    mesh.castShadow = true
    mesh.receiveShadow = true
    return mesh
  }, [m])
  const pediment = useMemo(() => {
    const sh = new THREE.Shape()
    sh.moveTo(-PORTICO, 0)
    sh.lineTo(PORTICO, 0)
    sh.lineTo(0, 3.4)
    sh.closePath()
    return new THREE.ExtrudeGeometry(sh, { depth: 4.2, bevelEnabled: false })
  }, [])
  const rake = Math.atan2(3.4, PORTICO)
  const rakeLen = Math.hypot(PORTICO, 3.4) + 0.9
  return (
    <group>
      {/* architrave in two fasciae */}
      <B s={[PORTICO * 2, 0.45, 4.4]} p={[0, 13.225, 2.2]} m={m.trim} />
      <B s={[PORTICO * 2 + 0.1, 0.45, 4.48]} p={[0, 13.675, 2.24]} m={m.trim} />
      {/* frieze */}
      <B s={[PORTICO * 2, 0.9 + U, 4.35]} p={[0, 14.35 + U / 2, 2.175]} m={m.granite} />
      {/* raised gold-leaf inscription, widely spaced Roman capitals */}
      <mesh geometry={letters} position={[0, 14.525 - 0.38, 4.35]} material={m.gilt} castShadow />
      {/* cornice: bed moulding, dentils, corona, cyma */}
      <B s={[PORTICO * 2 + 0.4, 0.2, 4.55]} p={[0, 14.9 + U, 2.275]} m={m.trim} />
      <primitive object={dentils} />
      <B s={[PORTICO * 2 + 1.2, 0.35, 4.95]} p={[0, 15.275 + U, 2.475]} m={m.trim} />
      <B s={[PORTICO * 2 + 1.4, 0.15, 5.05]} p={[0, 15.525 + U, 2.525]} m={m.trim} />
      {/* pediment: recessed tympanum with raking cornices */}
      <mesh geometry={pediment} position={[0, 15.6 + U, 0.1]} material={m.granite} castShadow receiveShadow />
      {[-1, 1].map((s) => (
        <B key={s} s={[rakeLen, 0.5, 0.95]} p={[(s * PORTICO) / 2, 15.6 + U + 1.7 + 0.2, 4.55]} r={[0, 0, -s * rake]} m={m.trim} />
      ))}
      {/* acroteria plinths */}
      <B s={[0.8, 0.6, 0.8]} p={[0, 19.25 + U, 4.3]} m={m.trim} />
      {[-1, 1].map((s) => (
        <B key={s} s={[0.7, 0.5, 0.7]} p={[s * (PORTICO + 0.2), 15.85 + U, 4.4]} m={m.trim} />
      ))}
    </group>
  )
}

// ---------- windows ----------
function Window({ x, y0, y1, w, m, warm }) {
  const h = y1 - y0
  const cy = (y0 + y1) / 2
  return (
    <group position={[x, 0, 0]}>
      <mesh position={[0, cy, 0.02]} material={warm ? m.glassWarm : m.glass}>
        <planeGeometry args={[w, h]} />
      </mesh>
      {/* stone architrave surround, sill and keystone */}
      <B s={[0.28, h + 0.28, 0.18]} p={[-w / 2 - 0.14, cy, 0.09]} m={m.trim} />
      <B s={[0.28, h + 0.28, 0.18]} p={[w / 2 + 0.14, cy, 0.09]} m={m.trim} />
      <B s={[w + 0.56, 0.28, 0.18]} p={[0, y1 + 0.14, 0.09]} m={m.trim} />
      <B s={[w + 0.7, 0.16, 0.36]} p={[0, y0 - 0.08, 0.18]} m={m.trim} />
      <B s={[0.42, 0.62, 0.3]} p={[0, y1 + 0.2, 0.15]} m={m.capital} />
      {/* dark bronze frame and glazing bars */}
      <B s={[w, 0.07, 0.06]} p={[0, y0 + 0.035, 0.05]} m={m.bronze} />
      <B s={[w, 0.07, 0.06]} p={[0, y1 - 0.035, 0.05]} m={m.bronze} />
      <B s={[0.07, h, 0.06]} p={[-w / 2 + 0.035, cy, 0.05]} m={m.bronze} />
      <B s={[0.07, h, 0.06]} p={[w / 2 - 0.035, cy, 0.05]} m={m.bronze} />
      <B s={[0.05, h, 0.05]} p={[0, cy, 0.05]} m={m.bronze} />
      {[0.25, 0.5, 0.75].map((f) => (
        <B key={f} s={[w, 0.05, 0.05]} p={[0, y0 + h * f, 0.05]} m={m.bronze} />
      ))}
    </group>
  )
}

// ---------- entrance: bronze double door in a deep surround, Blade glyph above ----------
// One bronze door leaf with raised panels and a brass handle, built around its hinge (side = -1 left, +1 right).
// The hinge sits at the outer edge of the opening; the leaf swings INWARD (into the vestibule).
// Long enough that the camera crosses the threshold without ever resolving a back wall.
const VEST = DEPTH
const VEST_LEN = 19.6
function Leaf({ side, m, leafRef }) {
  const w = DOOR.half - 0.02
  return (
    <group ref={leafRef} position={[side * DOOR.half, 0, 0.06]}>
      <group position={[-side * (w / 2), 0, 0]}>
        <B s={[w - 0.01, DOOR.top - STYLO, 0.12]} p={[0, (DOOR.top + STYLO) / 2, 0]} m={m.bronze} />
        {[[2.95, 1.4], [5.0, 2.2], [7.3, 1.6]].map(([y, h]) => (
          <group key={y}>
            <B s={[1.2, h, 0.05]} p={[0, y, 0.085]} m={m.bronze} />
            <B s={[1.05, h - 0.15, 0.03]} p={[0, y, 0.12]} m={m.bronze} />
          </group>
        ))}
        <B s={[1.5, 0.32, 0.02]} p={[0, STYLO + 0.26, 0.07]} m={m.brass} />
        <mesh position={[-side * (w / 2 - 0.14), STYLO + 1.35, 0.19]} material={m.brass} castShadow>
          <cylinderGeometry args={[0.028, 0.028, 0.75, 16]} />
        </mesh>
      </group>
    </group>
  )
}

// Warm "heaven" light deep in the vestibule (18 m back, just short of its far wall). Everything is a light, not a card:
//  - an area light at the far end lights the black stone walls, bright deep and falling off toward the door,
//  - a soft shadowed spot from the same place pours out through the opening, so the leaves and the door
//    frame shape a widening wedge of light down the portico and the steps, and the columns throw shadows,
//  - the haze between is single-scattered in the post chain (cinema.js VolumeEffect), with the same source,
//  - the source itself is a small radial glow that exposure and bloom turn into the blaze.
const HEAVEN = new THREE.Vector3(0, 5.0, -18.2)
const SPOT_I = 4200 // cd: ~5 units (75 % of the sun) where the beam lands on the steps, ~29 m out
const LAMP_L = 9 // nits of the far end: ~20 units on the stone beside it, ~0.3 at the door
// HDR radial glow (half-float, so the faint skirt never quantises into a visible edge): a hot core with a
// wide inverse-square-like skirt, windowed to exactly zero at the sprite's border.
function glowTexture() {
  const N = 128
  const data = new Uint16Array(N * N * 4)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const r = Math.hypot((x + 0.5) / N - 0.5, (y + 0.5) / N - 0.5) * 2
      const win = Math.max(0, 1 - r * r) ** 2
      const v = (Math.exp(-((r / 0.16) ** 2)) + 0.12 / (1 + (r / 0.18) ** 2)) * win
      const h = THREE.DataUtils.toHalfFloat(v)
      const i = (y * N + x) * 4
      data[i] = data[i + 1] = data[i + 2] = h
      data[i + 3] = THREE.DataUtils.toHalfFloat(Math.min(1, v))
    }
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType)
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

// The far end's own luminance: blazing at its heart, fading smoothly to the brightness of the stone around it,
// so the passage ends in light rather than in a lit rectangle
function endTexture() {
  const W = 64
  const H = 128
  const data = new Uint16Array(W * H * 4)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = ((x + 0.5) / W - 0.5) * 2
      const v = ((y + 0.5) / H - 0.55) * 2
      const r2 = u * u * 1.4 + v * v
      const edge = Math.min(1, (1 - Math.abs(u)) * 6) * Math.min(1, (1 - Math.abs((y + 0.5) / H - 0.5) * 2) * 8)
      const val = (0.04 + Math.exp(-r2 / 0.18) + 0.25 * Math.exp(-r2 / 0.7)) * (0.35 + 0.65 * edge)
      const h = THREE.DataUtils.toHalfFloat(val)
      const i = (y * W + x) * 4
      data[i] = data[i + 1] = data[i + 2] = h
      data[i + 3] = THREE.DataUtils.toHalfFloat(1)
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType)
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

function HeavenLight({ group }) {
  const lamp = useRef()
  const spot = useRef()
  const parts = useMemo(() => {
    const target = new THREE.Object3D()
    target.position.set(0, 0, 14)
    const glow = new THREE.SpriteMaterial({ map: glowTexture(), color: '#000000', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    const end = new THREE.MeshBasicMaterial({ map: endTexture(), color: '#000000' })
    return { target, glow, end }
  }, [])
  useFrame(() => {
    const g = timeline.glow
    const a = (1 - Math.pow(1 - timeline.door, 3)) * 82 * (Math.PI / 180)
    const half = Math.max(0, DOOR.half - (DOOR.half - 0.02) * Math.cos(a))
    const open = Math.min(1, half / 0.6) // light reaching out through the gap
    if (lamp.current) lamp.current.intensity = LAMP_L * g
    if (spot.current) {
      spot.current.intensity = SPOT_I * g * open
      // the shadow map is only redrawn while this light is on (plus once at load, so its depth shaders are built early)
      spot.current.shadow.autoUpdate = g > 0
      if (!spot.current.userData.primed) {
        spot.current.shadow.needsUpdate = true
        spot.current.userData.primed = true
      }
    }
    parts.glow.color.setScalar(40 * g)
    parts.end.color.setRGB(1, 0.93, 0.8).multiplyScalar(LAMP_L * 1.4 * g)
    if (group.current) {
      volume.door.origin[0] = BANK.x
      volume.door.origin[1] = BANK.z
      volume.door.light.copy(HEAVEN)
      volume.door.power = 480 * g
      volume.door.half = half
    }
  })
  return (
    <group>
      <primitive object={parts.target} />
      {/* the far end of the passage is the emitter: an area light, so the stone takes a smooth gradient, not hot spots */}
      <rectAreaLight ref={lamp} position={[0, 5.2, -19.15]} rotation={[0, Math.PI, 0]} width={3.3} height={6.2} color="#ffe6c4" intensity={0} />
      <spotLight
        ref={spot}
        position={[0, 6.2, -17.8]}
        target={parts.target}
        color="#ffe9cc"
        intensity={0}
        angle={0.1}
        penumbra={1}
        decay={2}
        distance={0}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={1}
        shadow-camera-far={40}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-radius={4}
      />
      <mesh position={[0, (DOOR.top + STYLO) / 2, -VEST_LEN + 0.02]} material={parts.end}>
        <planeGeometry args={[DOOR.half * 2 - 0.04, DOOR.top - STYLO - 0.04]} />
      </mesh>
      <sprite position={HEAVEN} scale={[4, 4.6, 1]} material={parts.glow} renderOrder={2} />
    </group>
  )
}

function Entrance({ m, group }) {
  const glyph = useBladeGlyph()
  const left = useRef()
  const right = useRef()
  useFrame(() => {
    // eased inward swing (slows at the end), up to 82°
    const a = (1 - Math.pow(1 - timeline.door, 3)) * 82 * (Math.PI / 180)
    if (left.current) left.current.rotation.y = a
    if (right.current) right.current.rotation.y = -a
  })
  return (
    <group>
      {/* deep stone surround */}
      {[-1, 1].map((s) => (
        <B key={s} s={[0.9, DOOR.top - STYLO + 0.6, 0.9]} p={[s * (DOOR.half + 0.45), (DOOR.top + 0.6 + STYLO) / 2, 0.45]} m={m.trim} />
      ))}
      <B s={[DOOR.half * 2 + 1.8, 0.6, 0.9]} p={[0, DOOR.top + 0.3, 0.45]} m={m.trim} />
      <Leaf side={-1} m={m} leafRef={left} />
      <Leaf side={1} m={m} leafRef={right} />
      <HeavenLight group={group} />
      <B s={[DOOR.half * 2 + 0.2, 0.06, 0.4]} p={[0, STYLO + 0.03, 0.2]} m={m.brass} />
      {/* black marble panel with the raised brass Blade glyph */}
      <B s={[2.3, 1.85, 0.3]} p={[0, ICON_LOCAL_Y, 0.78]} m={m.panel} />
      <B s={[2.5, 0.12, 0.38]} p={[0, ICON_LOCAL_Y - 0.98, 0.8]} m={m.trim} />
      <mesh geometry={glyph} position={[0, ICON_LOCAL_Y, 0.93]} material={m.brass} castShadow />
      {/* hood cornice over the surround */}
      <B s={[5.9, 0.35, 1.15]} p={[0, 11.1, 0.58]} m={m.trim} />
      <B s={[6.1, 0.15, 1.25]} p={[0, 11.35, 0.62]} m={m.trim} />
      {[-1, 1].map((s) => (
        <B key={s} s={[0.32, 0.9, 0.5]} p={[s * 2.6, 10.45, 0.9]} m={m.capital} />
      ))}
      {/* bronze lanterns on brackets either side of the door (unlit) */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 3.4, 5.6, 0]}>
          <B s={[0.08, 0.08, 0.6]} p={[0, 0, 0.3]} m={m.bronze} />
          <B s={[0.36, 0.06, 0.36]} p={[0, -0.05, 0.6]} m={m.bronze} />
          <mesh position={[0, 0.27, 0.6]} material={m.glass}>
            <boxGeometry args={[0.3, 0.6, 0.3]} />
          </mesh>
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => (
            <B key={`${a}${b}`} s={[0.035, 0.62, 0.035]} p={[a * 0.16, 0.27, 0.6 + b * 0.16]} m={m.bronze} />
          ))}
          <mesh position={[0, 0.72, 0.6]} rotation={[0, Math.PI / 4, 0]} material={m.bronze} castShadow>
            <coneGeometry args={[0.28, 0.3, 4]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

// ---------- balustrade ----------
function Balustrade({ m, y, width, z }) {
  const balusters = useMemo(() => {
    const prof = [[0.07, 0], [0.07, 0.06], [0.05, 0.1], [0.1, 0.25], [0.06, 0.42], [0.045, 0.5], [0.07, 0.56], [0.07, 0.6]].map(([r, h]) => new THREE.Vector2(r, h))
    const geo = new THREE.LatheGeometry(prof, 12)
    const n = Math.floor(width / 0.33)
    const mesh = new THREE.InstancedMesh(geo, m.trim, n)
    const mat = new THREE.Matrix4()
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, mat.makeTranslation(-width / 2 + 0.165 + i * 0.33, y + 0.2, z))
    mesh.castShadow = true
    mesh.receiveShadow = true
    return mesh
  }, [m, y, width, z])
  return (
    <group>
      <B s={[width, 0.2, 0.45]} p={[0, y + 0.1, z]} m={m.trim} />
      <primitive object={balusters} />
      <B s={[width, 0.16, 0.45]} p={[0, y + 0.88, z]} m={m.trim} />
      {Array.from({ length: 8 }, (_, i) => (
        <B key={i} s={[0.5, 1.0, 0.55]} p={[-width / 2 + 0.25 + (i * (width - 0.5)) / 7, y + 0.5, z]} m={m.trim} />
      ))}
    </group>
  )
}

// ---------- steps ----------
function Steps({ m }) {
  const n = 10
  return (
    <group>
      {Array.from({ length: n }, (_, i) => {
        const top = 0.2 * (i + 1)
        const front = 4.4 + 0.42 * (n - i)
        const d = front - 4.4
        return (
          <RoundedBox
            key={i}
            args={[19, top, d]}
            radius={0.035}
            smoothness={2}
            position={[0, top / 2, 4.4 + d / 2]}
            material={m.steps}
            castShadow
            receiveShadow
          />
        )
      })}
      {/* cheek walls and plinths either side of the flight */}
      {[-1, 1].map((s) => (
        <group key={s}>
          <B s={[1.4, 2.25, 4.4]} p={[s * 10.2, 1.125, 6.6]} m={m.rustic} />
          <B s={[1.6, 2.7, 1.6]} p={[s * 10.2, 1.35, 8.4]} m={m.rustic} />
          <B s={[1.8, 0.25, 1.8]} p={[s * 10.2, 2.82, 8.4]} m={m.trim} />
          <B s={[1.55, 0.15, 4.5]} p={[s * 10.2, 2.32, 6.4]} m={m.trim} />
        </group>
      ))}
    </group>
  )
}

export default function Building() {
  const m = useMaterials()
  const group = useRef()
  const sideWin = [12.4, 15.3]
  const pilasters = [10.95, 13.85, 16.75]
  return (
    // local +z (the portico) faces -x: back along the path toward the bench
    <group ref={group} position={[BANK.x, 0, BANK.z]} rotation={[0, -Math.PI / 2, 0]}>
      {/* main block, rusticated base course and string course */}
      {/* main block built around a real doorway: the doors open into a stone vestibule VEST deep */}
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <B s={[W / 2 - DOOR.half, H, DEPTH]} p={[sd * (W / 2 + DOOR.half) / 2, H / 2, -DEPTH / 2]} m={m.granite} />
          <B s={[W / 2 + 0.15 - DOOR.half, 4.2, DEPTH + 0.3]} p={[sd * (W / 2 + 0.15 + DOOR.half) / 2, 2.1, -DEPTH / 2]} m={m.rustic} />
          <B s={[W / 2 + 0.3 - DOOR.half, 0.3, DEPTH + 0.6]} p={[sd * (W / 2 + 0.3 + DOOR.half) / 2, 4.35, -DEPTH / 2]} m={m.trim} />
        </group>
      ))}
      <B s={[DOOR.half * 2, H - DOOR.top, DEPTH]} p={[0, (H + DOOR.top) / 2, -DEPTH / 2]} m={m.granite} />
      {/* the vestibule: a 14 m stone passage with a polished floor, framed twice, closed by a back wall
          that the heaven light washes (no long tunnel, no flat white walls) */}
      <B s={[DOOR.half * 2, STYLO, VEST]} p={[0, STYLO / 2, -VEST / 2]} m={m.tunnelFloor} />
      {[-1, 1].map((sd) => (
        <B key={`vest-${sd}`} s={[0.2, DOOR.top - STYLO, VEST_LEN]} p={[sd * (DOOR.half + 0.08), (DOOR.top + STYLO) / 2, -VEST_LEN / 2]} m={m.tunnelWall} />
      ))}
      <B s={[DOOR.half * 2 + 0.4, 0.3, VEST_LEN]} p={[0, DOOR.top + 0.13, -VEST_LEN / 2]} m={m.tunnelWall} />
      <B s={[DOOR.half * 2 + 0.4, DOOR.top - STYLO + 0.4, 0.4]} p={[0, (DOOR.top + STYLO) / 2, -VEST_LEN - 0.2]} m={m.tunnelWall} />
      {[-4.5].map((z) => (
        <group key={`vest-frame-${z}`}>
          <B s={[0.22, DOOR.top - STYLO, 0.36]} p={[-DOOR.half + 0.09, (DOOR.top + STYLO) / 2, z]} m={m.tunnelTrim} />
          <B s={[0.22, DOOR.top - STYLO, 0.36]} p={[DOOR.half - 0.09, (DOOR.top + STYLO) / 2, z]} m={m.tunnelTrim} />
          <B s={[DOOR.half * 2, 0.3, 0.36]} p={[0, DOOR.top - 0.15, z]} m={m.tunnelTrim} />
        </group>
      ))}
      {/* main cornice and roofline balustrade */}
      <B s={[W + 0.8, 0.5, DEPTH + 0.8]} p={[0, H + 0.25 + U, -DEPTH / 2]} m={m.trim} />
      <B s={[W + 1.2, 0.3, DEPTH + 1.2]} p={[0, H + 0.65 + U, -DEPTH / 2]} m={m.trim} />
      <B s={[W, U, DEPTH]} p={[0, H + U / 2, -DEPTH / 2]} m={m.granite} />
      <Balustrade m={m} y={H + 0.8 + U} width={W} z={0.1} />
      {/* side bays: pilasters and tall windows with keystones; attic windows above */}
      {[-1, 1].map((s) => (
        <group key={s}>
          {pilasters.map((x) => (
            <group key={x}>
              <B s={[0.75, H - 4.5, 0.32]} p={[s * x, 4.5 + (H - 4.5) / 2, 0.16]} m={m.trim} />
              <B s={[0.95, 0.45, 0.45]} p={[s * x, H - 0.4, 0.22]} m={m.capital} />
            </group>
          ))}
          {sideWin.map((x) => (
            <group key={x}>
              <Window x={s * x} y0={5.6} y1={10.8} w={1.85} m={m} />
              <Window x={s * x} y0={12.1} y1={13.7} w={1.5} m={m} />
            </group>
          ))}
          {/* windows behind the portico, between the outer columns; two glow faintly from inside */}
          <Window x={s * 7.75} y0={3.6} y1={9.2} w={1.7} m={m} warm />
          <Window x={s * 7.75} y0={10.4} y1={12.2} w={1.4} m={m} />
        </group>
      ))}
      {/* portico */}
      <B s={[PORTICO * 2, STYLO, 4.4]} p={[0, STYLO / 2, 2.2]} m={m.rustic} />
      <B s={[PORTICO * 2 + 0.2, 0.18, 4.6]} p={[0, STYLO - 0.09, 2.3]} m={m.trim} />
      <B s={[PORTICO * 2, 0.15, 4.2]} p={[0, 12.95, 2.1]} m={m.trim} />
      <Columns m={m} />
      <Entablature m={m} />
      <Entrance m={m} group={group} />
      <Steps m={m} />
    </group>
  )
}
