import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF, useTexture } from '@react-three/drei'
import * as THREE from 'three'
import { useLeafMaterial, gust } from './Trees'
import { BASE, usePBR, meterBox } from './assets'
import { NEAR_LAMPS_X } from './Lamps'
import { BANK, PARK_END_X } from './layout'
import { rng } from './rand'

// Hedges, rounded shrubs and flower beds along the walk to the bank, built from real photoscanned Poly Haven
// plants (CC0): shrub_02 (lanceolate-leaf shrubs) forms the hedges and shrubs, shrub_04 (privet-like sprigs)
// breaks up their bases, shrub_03 (low leafy plants) fills the flower beds. Everything is instanced; a few
// very dark leaf cards deep inside the hedges stop you seeing through to the ground.
const MODELS = ['shrub_02', 'shrub_03', 'shrub_04']
const url = (id) => `${BASE}models/${id}/${id}.gltf`
const alphaUrl = (id) => `${BASE}models/${id}/textures/${id}_alpha_1k.jpg`

// hedge segments: [x0, x1, zCentre, depth, height]
function hedgeSegments() {
  const north = [[3.0, 10.6], [11.4, 18.6], [19.4, PARK_END_X - 0.4]].map(([a, b]) => [a, b, 1.5, 0.7, 0.85])
  // kerb side: starts past the ice cream stall, with gaps for the lamp posts
  const south = []
  let x = 4.6
  for (const lx of [...NEAR_LAMPS_X.filter((v) => v > x), PARK_END_X + 1]) {
    const end = Math.min(lx - 0.8, PARK_END_X - 0.4)
    if (end - x > 0.8) south.push([x, end, -3.95, 0.55, 0.75])
    x = lx + 0.8
  }
  return [...north, ...south]
}

const SHRUBS = [
  [2.3, 1.6, 0.55], [11.0, 1.5, 0.5], [19.0, 1.5, 0.55],
  [4.6, 2.5, 0.7], [8.2, 2.4, 0.6], [13.0, 2.6, 0.8], [17.2, 2.4, 0.65], [21.3, 2.7, 0.75], [25.0, 2.4, 0.6],
  [44.6, BANK.z + 11.0, 0.6], [44.6, BANK.z - 11.0, 0.6], [39.9, BANK.z + 16.8, 0.6], [39.9, BANK.z - 16.8, 0.6],
]
const BEDS = [BANK.z + 13.5, BANK.z - 13.5].map((z) => ({ x: 42.5, z, w: 4, d: 3.2 }))
const SOIL_Y = 0.33

const sstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// Bake each plant variant of a glTF into its own geometry: node transform applied (on a clone, the cached
// scene is shared with Shrubs.jsx), base at y=0, centred in x/z, plus aH = normalised height for shading/sway.
function bakeVariants(scene) {
  scene.updateMatrixWorld(true)
  const out = []
  scene.traverse((o) => {
    if (!o.isMesh) return
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld)
    g.computeBoundingBox()
    const b = g.boundingBox
    g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2)
    const H = b.max.y - b.min.y
    const P = g.attributes.position
    const aH = new Float32Array(P.count)
    for (let i = 0; i < P.count; i++) aH[i] = Math.max(0, P.getY(i) / H)
    g.setAttribute('aH', new THREE.BufferAttribute(aH, 1))
    g.computeBoundingSphere()
    out.push({ name: o.name, geo: g, H, W: b.max.x - b.min.x, D: b.max.z - b.min.z, src: o.material })
  })
  out.sort((a, b) => (a.name < b.name ? -1 : 1))
  return out
}

const VERT_DECL = 'attribute float aH;\nvarying float vH;\nuniform float uTime;\nuniform float uGust;\n'
const VERT_SWAY = `#include <begin_vertex>
vH = aH;
float swk = aH * aH * uGust * 0.035;
vec2 ip = vec2(0.0);
#ifdef USE_INSTANCING
ip = instanceMatrix[3].xz;
#endif
transformed.x += sin(uTime * 1.7 + ip.x * 1.3 + ip.y * 0.7 + transformed.y * 3.0) * swk;
transformed.z += cos(uTime * 1.3 + ip.x * 0.9 + transformed.x * 2.0) * swk * 0.7;`

function swayShader(sh, wind) {
  sh.uniforms.uTime = wind.uTime
  sh.uniforms.uGust = wind.uGust
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_DECL).replace('#include <begin_vertex>', VERT_SWAY)
}

// Photographic material from the model with its alpha cut-out, a sage tint, interior darkening toward the base
// (self-shadowing a whole-plant instance can't get from per-instance colour), and a matching swaying depth material
// so the shadows stay leaf-shaped.
function plantMaterials(src, alpha, tint, low, wind, key) {
  const m = src.clone()
  m.alphaMap = alpha
  m.alphaTest = 0.5
  m.transparent = false
  m.side = THREE.DoubleSide
  m.color = new THREE.Color(tint)
  m.vertexColors = false
  m.envMapIntensity = 1.3
  m.onBeforeCompile = (sh) => {
    swayShader(sh, wind)
    sh.uniforms.uLow = { value: low }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vH;\nuniform float uLow;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(uLow, 1.0, smoothstep(0.0, 0.85, vH));')
  }
  m.customProgramCacheKey = () => 'garden-plant-' + key
  m.needsUpdate = true
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: alpha, alphaTest: 0.5, side: THREE.DoubleSide })
  depth.onBeforeCompile = (sh) => swayShader(sh, wind)
  depth.customProgramCacheKey = () => 'garden-plant-depth'
  return { m, depth }
}

// Soft blurred stadium / ellipse used as a ground decal (contact shadow, soil) so plants meet the ground with no hard edge.
function softDecalTexture(w, d, inset, blur) {
  const PX = 40
  const cw = Math.max(32, Math.round(w * PX)), ch = Math.max(32, Math.round(d * PX))
  const c = document.createElement('canvas')
  c.width = cw
  c.height = ch
  const g = c.getContext('2d')
  g.fillStyle = '#000'
  g.fillRect(0, 0, cw, ch)
  g.filter = `blur(${Math.round(blur * PX)}px)`
  g.fillStyle = '#fff'
  const ix = inset * PX, iy = inset * PX
  const rw = cw - ix * 2, rh = ch - iy * 2
  g.beginPath()
  g.roundRect(ix, iy, rw, rh, Math.min(rw, rh) / 2)
  g.fill()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.NoColorSpace
  return t
}

export default function Garden() {
  const gltfs = useGLTF(MODELS.map(url))
  const alphas = useTexture(MODELS.map(alphaUrl))
  const baseLeaf = useLeafMaterial()
  const curbTex = usePBR('granite', [1 / 1.8, 1 / 1.8])
  const wind = useMemo(() => ({ uTime: { value: 0 }, uGust: { value: 0.5 } }), [])
  useFrame((s) => {
    wind.uTime.value = s.clock.elapsedTime
    wind.uGust.value = gust(s.clock.elapsedTime + 0.6)
  })

  const data = useMemo(() => {
    const r = rng(77)
    for (const a of alphas) {
      a.flipY = false // glTF UV convention
      a.colorSpace = THREE.NoColorSpace
      a.needsUpdate = true
    }
    const [bush, bed, sprig] = gltfs.map((g) => bakeVariants(g.scene))
    const mats = {
      bush: plantMaterials(bush[0].src, alphas[0], '#eef6c6', 0.8, wind, 'bush'),
      bed: plantMaterials(bed[0].src, alphas[1], '#a9b08c', 0.65, wind, 'bed'),
      sprig: plantMaterials(sprig[0].src, alphas[2], '#ece8c4', 0.72, wind, 'sprig'),
    }
    // per-variant instance lists: { v, mat, items: [{ p, yaw, s:[x,y,z], c }] }
    const lists = new Map()
    const add = (kind, v, p, yaw, s, c) => {
      const k = kind + v.name
      if (!lists.has(k)) lists.set(k, { v, kind, items: [] })
      lists.get(k).items.push({ p, yaw, s, c })
    }
    const fill = [] // dark interior leaf cards: { p, s, c }
    const decals = [] // { x, z, w, d, rot, kind }

    // shrub_02 variant weights (lighter b/d favoured); scale so the plant reaches the target height,
    // with the long axis along `along` (yaw) and the cross axis fitted to the depth (kept within 0.8..1.25 of uniform)
    const pickBush = () => {
      const t = r()
      return bush[t < 0.18 ? 0 : t < 0.48 ? 1 : t < 0.7 ? 2 : 3]
    }
    const tint = (k) => {
      const c = new THREE.Color().setHSL(0.2 + (r() - 0.5) * 0.04, 0.9, 0.5)
      return new THREE.Color(1, 1, 1).lerp(c, 0.12 + r() * 0.1).multiplyScalar(k)
    }
    const placeBush = (x, z, th, cross, alongYaw, yawJit, k) => {
      const v = pickBush()
      const s = th / v.H
      const longX = v.W >= v.D
      const yaw = alongYaw + (longX ? 0 : Math.PI / 2) + (r() < 0.5 ? Math.PI : 0) + (r() - 0.5) * yawJit
      const crossLen = (longX ? v.D : v.W) * s
      const kc = Math.min(1.25, Math.max(0.8, cross / crossLen))
      const ka = 0.92 + r() * 0.2
      const sx = longX ? s * ka : s * kc
      const sz = longX ? s * kc : s * ka
      add('bush', v, [x, 0, z], yaw, [sx, s, sz], tint(k))
    }

    for (const [x0, x1, zc, d, h0] of hedgeSegments()) {
      const h = h0 * (0.96 + r() * 0.08)
      for (let x = x0 + 0.12; x < x1 - 0.1; x += 0.2 + r() * 0.08) {
        const e = 0.78 + 0.22 * sstep(0, 0.5, Math.min(x - x0, x1 - x))
        const th = h * 1.38 * e * (0.93 + r() * 0.14)
        placeBush(x, zc + (r() - 0.5) * d * 0.3, th, d * 1.1 * (0.85 + 0.15 * e), 0, 0.7, 0.86 + r() * 0.2)
      }
      // dark interior fill, well inside the foliage, so the hedge never reads as see-through
      const L = x1 - x0
      for (let i = 0, n = Math.round(L * 60); i < n; i++) {
        fill.push({ p: [x0 + 0.3 + r() * (L - 0.6), 0.1 + r() * h * 0.62, zc + (r() - 0.5) * d * 0.45], s: 0.3 + r() * 0.2, c: 0.16 + r() * 0.12 })
      }
      // privet sprigs breaking the base line on both faces
      for (let x = x0 + 0.6 + r(); x < x1 - 0.4; x += 2.2 + r() * 1.6) {
        const side = r() < 0.5 ? 1 : -1
        const v = sprig[0]
        const s = 1.3 + r() * 0.5
        add('sprig', v, [x, 0, zc + side * d * (0.48 + r() * 0.1)], r() * Math.PI * 2, [s, s, s], tint(0.8 + r() * 0.2))
      }
      decals.push({ x: (x0 + x1) / 2, z: zc, w: L + 0.9, d: d + 0.9 })
    }

    for (const [x, z, rad] of SHRUBS) {
      const n = rad > 0.62 ? 3 : 2
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2
        const off = i === 0 ? 0 : rad * (0.3 + r() * 0.2)
        const th = rad * (i === 0 ? 1.65 : 1.15 + r() * 0.3)
        placeBush(x + Math.cos(a) * off, z + Math.sin(a) * off, th, rad * (i === 0 ? 1.7 : 1.3), r() * Math.PI * 2, 0, 0.84 + r() * 0.22)
      }
      for (let i = 0, nf = Math.round(rad * 60); i < nf; i++) {
        const u = r() * 2 - 1, t = r() * Math.PI * 2, rr = rad * 0.42 * Math.cbrt(r())
        const k = Math.sqrt(1 - u * u)
        fill.push({ p: [x + k * Math.cos(t) * rr, rad * 0.62 + u * rr * 0.8, z + k * Math.sin(t) * rr], s: 0.28 + r() * 0.16, c: 0.16 + r() * 0.12 })
      }
      const a = r() * Math.PI * 2
      const s = 1.2 + r() * 0.5
      add('sprig', sprig[0], [x + Math.cos(a) * rad * 0.85, 0, z + Math.sin(a) * rad * 0.85], r() * Math.PI * 2, [s, s, s], tint(0.8 + r() * 0.2))
      decals.push({ x, z, w: rad * 3.0, d: rad * 3.0 })
    }

    // flower beds: low leafy plants (shrub_03) bedded in the soil, between the flower heads
    for (const b of BEDS) {
      for (let gx = 0; gx < 6; gx++) {
        for (let gz = 0; gz < 5; gz++) {
          const v = bed[Math.floor(r() * bed.length)]
          const s = 1.0 + r() * 0.45
          const x = b.x - (b.w - 0.7) / 2 + ((gx + 0.2 + r() * 0.6) / 6) * (b.w - 0.7)
          const z = b.z - (b.d - 0.7) / 2 + ((gz + 0.2 + r() * 0.6) / 5) * (b.d - 0.7)
          add('bed', v, [x, SOIL_Y - 0.01, z], r() * Math.PI * 2, [s, s, s], tint(0.85 + r() * 0.2))
        }
      }
    }

    // ---- build instanced meshes ----
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0)
    const meshes = []
    for (const { v, kind, items } of lists.values()) {
      const mesh = new THREE.InstancedMesh(v.geo, mats[kind].m, items.length)
      mesh.customDepthMaterial = mats[kind].depth
      items.forEach((it, i) => {
        q.setFromAxisAngle(Y, it.yaw)
        mesh.setMatrixAt(i, m4.compose(pv.set(...it.p), q, sv.set(...it.s)))
        mesh.setColorAt(i, it.c)
      })
      mesh.castShadow = kind !== 'sprig'
      mesh.receiveShadow = true
      mesh.computeBoundingBox()
      mesh.computeBoundingSphere()
      meshes.push(mesh)
    }

    const leaf = baseLeaf.clone()
    leaf.color = new THREE.Color('#6f7a52')
    const fillMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), leaf, fill.length)
    const col = new THREE.Color()
    fill.forEach((f, i) => {
      q.setFromEuler(new THREE.Euler(r() * Math.PI, r() * Math.PI, r() * Math.PI))
      fillMesh.setMatrixAt(i, m4.compose(pv.set(...f.p), q, sv.set(f.s, f.s, f.s)))
      fillMesh.setColorAt(i, col.setRGB(f.c, f.c * 1.05, f.c * 0.85))
    })
    fillMesh.castShadow = false
    fillMesh.receiveShadow = true
    fillMesh.computeBoundingSphere()

    // ground: soft contact shadow + a darker soil/mulch patch under each plant, no hard edges
    const ground = []
    for (const g of decals) {
      const shadowTex = softDecalTexture(g.w, g.d, 0.3, 0.16)
      const soilTex = softDecalTexture(g.w, g.d, 0.38, 0.1)
      const geo = new THREE.PlaneGeometry(g.w, g.d).rotateX(-Math.PI / 2)
      const soil = new THREE.MeshStandardMaterial({ color: '#3a2d21', roughness: 1, alphaMap: soilTex, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
      const shade = new THREE.MeshBasicMaterial({ color: '#000000', alphaMap: shadowTex, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
      ground.push({ geo, mat: soil, pos: [g.x, 0.006, g.z], order: 1 }, { geo, mat: shade, pos: [g.x, 0.008, g.z], order: 2 })
    }

    // flower heads: muted dusty rose, cream, lavender, marigold
    const flowerCols = ['#c98b8f', '#efe6d0', '#9b8fb8', '#d8a24a', '#b95f5f']
    const heads = []
    for (const b of BEDS) {
      for (let i = 0; i < 340; i++) heads.push([b.x + (r() - 0.5) * (b.w - 0.45), 0.42 + r() * 0.2, b.z + (r() - 0.5) * (b.d - 0.45), 0.035 + r() * 0.03, flowerCols[Math.floor(r() * flowerCols.length)]])
    }
    const flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.65 }), heads.length)
    heads.forEach(([x, y, z, s, c], i) => {
      flowers.setMatrixAt(i, m4.compose(pv.set(x, y, z), q.identity(), sv.set(s, s * 0.7, s)))
      flowers.setColorAt(i, col.set(c))
    })
    flowers.castShadow = true
    flowers.receiveShadow = true
    flowers.computeBoundingSphere()
    return { meshes, fillMesh, ground, flowers }
  }, [gltfs, alphas, baseLeaf, wind])

  const curb = useMemo(() => new THREE.MeshStandardMaterial({ ...curbTex, color: '#8f8a81', roughness: 1 }), [curbTex])
  const soil = useMemo(() => new THREE.MeshStandardMaterial({ color: '#3a2c20', roughness: 1 }), [])
  const geos = useMemo(
    () =>
      BEDS.map((b) => ({
        long: meterBox(b.w, 0.38, 0.22),
        short: meterBox(0.22, 0.38, b.d - 0.44),
      })),
    []
  )
  return (
    <group>
      {data.meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
      <primitive object={data.fillMesh} />
      {data.ground.map((g, i) => (
        <mesh key={i} geometry={g.geo} material={g.mat} position={g.pos} renderOrder={g.order} receiveShadow />
      ))}
      {BEDS.map((b, i) => (
        <group key={i} position={[b.x, 0, b.z]}>
          <mesh geometry={geos[i].long} position={[0, 0.19, b.d / 2 - 0.11]} material={curb} castShadow receiveShadow />
          <mesh geometry={geos[i].long} position={[0, 0.19, -b.d / 2 + 0.11]} material={curb} castShadow receiveShadow />
          <mesh geometry={geos[i].short} position={[b.w / 2 - 0.11, 0.19, 0]} material={curb} castShadow receiveShadow />
          <mesh geometry={geos[i].short} position={[-b.w / 2 + 0.11, 0.19, 0]} material={curb} castShadow receiveShadow />
          <mesh position={[0, 0.3, 0]} material={soil} receiveShadow>
            <boxGeometry args={[b.w - 0.44, 0.06, b.d - 0.44]} />
          </mesh>
        </group>
      ))}
      <primitive object={data.flowers} />
    </group>
  )
}

MODELS.forEach((id) => useGLTF.preload(url(id)))
