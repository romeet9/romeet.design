import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { rng } from './rand'
import { DESK_Y } from './islandPath'

// The things on the desk: a glazed mug of coffee, a fountain pen, an articulated desk lamp and a small succulent.
// Everything is built from lathes, tubes and swept leaves, with canvas-drawn glaze / terracotta / crema, so no
// flat primitives and no extra textures to download.

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 8
  return t
}

// a glaze / clay surface: a base colour with soft cloudy variation and fine speckles
function speckle(base, dark, light, seed, dens = 900, cloud = 0.22) {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rng(seed)
    g.fillStyle = base; g.fillRect(0, 0, w, h)
    for (let i = 0; i < 60; i++) {
      const x = r() * w, y = r() * h, rad = 30 + r() * 90
      const gr = g.createRadialGradient(x, y, 0, x, y, rad)
      const c = r() < 0.5 ? dark : light
      gr.addColorStop(0, c + Math.round(cloud * 255).toString(16).padStart(2, '0')); gr.addColorStop(1, c + '00')
      g.fillStyle = gr
      for (const ox of [-w, 0, w]) { g.save(); g.translate(ox, 0); g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.restore() }
    }
    for (let i = 0; i < dens; i++) {
      g.fillStyle = r() < 0.6 ? dark + '55' : light + '44'
      g.fillRect(r() * w, r() * h, 1 + r() * 1.6, 1 + r() * 1.6)
    }
  })
}

// the coffee: a dark middle with a lighter crema ring and a few bubbles at the rim
function coffeeTex() {
  return canvasTex(256, 256, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
    gr.addColorStop(0, '#2b1509'); gr.addColorStop(0.55, '#3a1d0d'); gr.addColorStop(0.86, '#6d4223'); gr.addColorStop(1, '#8a5a32')
    g.fillStyle = gr; g.fillRect(0, 0, w, h)
    const r = rng(8)
    for (let i = 0; i < 26; i++) {
      const a = r() * 6.28, d = (0.78 + r() * 0.2) * (w / 2), rad = 1.5 + r() * 3.5
      g.fillStyle = 'rgba(214,170,120,0.5)'; g.beginPath(); g.arc(w / 2 + Math.cos(a) * d, h / 2 + Math.sin(a) * d, rad, 0, 7); g.fill()
    }
  })
}

function lathe(pts, seg = 48) {
  return new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg)
}

// a cylinder between two points
function tubeBetween(a, b, r, seg = 12) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b)
  const g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), seg)
  g.rotateX(Math.PI / 2)
  const m = new THREE.Matrix4().lookAt(A, B, new THREE.Vector3(0, 1, 0))
  g.applyMatrix4(m)
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2)
  return g
}

// ---- the succulent rosette: curved, cupped, spoon-shaped leaves in rings, one merged mesh ----
function rosetteGeometry() {
  const r = rng(12)
  const RINGS = [
    { n: 6, th0: 1.25, bend: 0.4, L: 0.02, W: 0.0072, y: 0.0 },
    { n: 8, th0: 1.08, bend: 0.45, L: 0.027, W: 0.0088, y: 0.0 },
    { n: 10, th0: 0.9, bend: 0.5, L: 0.031, W: 0.0098, y: -0.001 },
    { n: 12, th0: 0.7, bend: 0.5, L: 0.034, W: 0.0105, y: -0.002 },
    { n: 12, th0: 0.62, bend: 0.5, L: 0.034, W: 0.011, y: -0.003 },
  ]
  const NS = 12, NW = 6
  const P = [], C = [], I = []
  let az = 0
  for (const ring of RINGS) {
    for (let k = 0; k < ring.n; k++) {
      az += 2.399 // the golden angle
      const L = ring.L * (0.9 + r() * 0.2), W = ring.W * (0.9 + r() * 0.2)
      const th0 = ring.th0 + (r() - 0.5) * 0.14
      const base = P.length / 3
      // spine of the leaf in its own (radial, up) plane
      let rad = 0.004, up = ring.y
      const spine = []
      for (let s = 0; s <= NS; s++) {
        const t = s / NS
        spine.push([rad, up, t])
        const th = th0 - ring.bend * t * t // the tip curls outward and down
        rad += Math.cos(th) * (L / NS)
        up += Math.sin(th) * (L / NS)
      }
      const ca = Math.cos(az), sa = Math.sin(az)
      for (let s = 0; s <= NS; s++) {
        const [rr, uu, t] = spine[s]
        const w = W * Math.sin(Math.PI * Math.pow(t, 0.62)) * (1 - 0.25 * t) + 0.0008
        const dr = [spine[Math.min(NS, s + 1)][0] - spine[Math.max(0, s - 1)][0], spine[Math.min(NS, s + 1)][1] - spine[Math.max(0, s - 1)][1]]
        const dl = Math.hypot(dr[0], dr[1]) || 1
        const nR = -dr[1] / dl, nU = dr[0] / dl // the leaf's normal in the radial-up plane
        for (let q = 0; q <= NW; q++) {
          const u = (q / NW) * 2 - 1
          const cup = 0.32 * w * u * u // the leaf is cupped, thick in the middle
          const rrr = rr + nR * cup, uuu = uu + nU * cup, tang = u * w
          P.push(rrr * ca - tang * sa, uuu, rrr * sa + tang * ca)
          // pale at the base, green through the body, a blush on the tips and a lighter midrib
          const blush = Math.max(0, (t - 0.8) / 0.2)
          const mid = 1 - Math.abs(u)
          const g = [0.24 + 0.06 * mid, 0.5 + 0.08 * mid, 0.26]
          const baseMix = Math.max(0, 1 - t * 3)
          // vertex colours are linear, so the sRGB-ish greens are squared
          const cr = g[0] + (0.7 - g[0]) * baseMix * 0.5 + blush * 0.28
          const cg = g[1] + (0.72 - g[1]) * baseMix * 0.5 - blush * 0.12
          const cb = g[2] + (0.45 - g[2]) * baseMix * 0.5 + blush * 0.06
          C.push(Math.pow(cr, 2.2), Math.pow(cg, 2.2), Math.pow(cb, 2.2))
        }
      }
      for (let s = 0; s < NS; s++)
        for (let q = 0; q < NW; q++) {
          const a = base + s * (NW + 1) + q, b = a + 1, c = a + NW + 1, d = c + 1
          I.push(a, c, b, b, c, d)
        }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3))
  g.setIndex(I)
  g.computeVertexNormals()
  return g
}

export default function DeskObjects() {
  const m = useMemo(() => {
    const glazeMap = speckle('#b5523a', '#6e2a1c', '#d9856a', 3, 1400, 0.3)
    glazeMap.repeat.set(2, 1)
    const clayMap = speckle('#b8683f', '#7a3f22', '#e0b79a', 5, 1800, 0.35)
    return {
      glaze: new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: glazeMap, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.1 }),
      inside: new THREE.MeshPhysicalMaterial({ color: '#ece6da', roughness: 0.25, clearcoat: 0.8, side: THREE.DoubleSide }),
      coffee: new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: coffeeTex(), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }),
      clay: new THREE.MeshStandardMaterial({ color: '#ffffff', map: clayMap, roughness: 0.92 }),
      soil: new THREE.MeshStandardMaterial({ color: '#2d2118', roughness: 1 }),
      grit: new THREE.MeshStandardMaterial({ color: '#cfc7b8', roughness: 0.95 }),
      leaf: new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.55, sheen: 0.35, sheenColor: new THREE.Color('#bcd9a0'), side: THREE.DoubleSide }),
      black: new THREE.MeshPhysicalMaterial({ color: '#17181b', roughness: 0.5, metalness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.4 }),
      brass: new THREE.MeshStandardMaterial({ color: '#c9a35a', roughness: 0.3, metalness: 1 }),
      brassIn: new THREE.MeshStandardMaterial({ color: '#d9b76f', roughness: 0.35, metalness: 0.9, side: THREE.BackSide }),
      lacquer: new THREE.MeshPhysicalMaterial({ color: '#0f1013', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06 }),
      bulb: new THREE.MeshPhysicalMaterial({ color: '#f4efe3', roughness: 0.35, clearcoat: 0.4 }),
    }
  }, [])
  const g = useMemo(() => {
    const mugBody = lathe([[0, 0], [0.03, 0], [0.0335, 0.0015], [0.038, 0.006], [0.0402, 0.02], [0.0408, 0.07], [0.0402, 0.085], [0.0392, 0.0905], [0.0376, 0.0925], [0.0358, 0.0905], [0.0348, 0.0855], [0.0346, 0.012], [0.032, 0.0075], [0, 0.0072]], 56)
    const handle = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([new THREE.Vector3(0.0396, 0.078, 0), new THREE.Vector3(0.056, 0.0785, 0), new THREE.Vector3(0.066, 0.058, 0), new THREE.Vector3(0.063, 0.03, 0), new THREE.Vector3(0.0395, 0.0215, 0)]),
      28, 0.0058, 10, false
    )
    // the pot: a foot, a belly and a thick rolled rim
    const pot = lathe([[0, 0], [0.026, 0], [0.0285, 0.003], [0.031, 0.02], [0.037, 0.055], [0.0418, 0.06], [0.0432, 0.067], [0.0418, 0.0735], [0.0385, 0.0725], [0.0372, 0.066], [0.0345, 0.058], [0, 0.058]], 48)
    const barrel = lathe([[0, 0], [0.0007, 0.0], [0.0022, 0.011], [0.0031, 0.02], [0.0036, 0.026], [0.0041, 0.034], [0.0048, 0.045], [0.0052, 0.058], [0.0052, 0.112], [0.0051, 0.12], [0.0045, 0.1265], [0.0, 0.128]], 24)
    const hood = lathe([[0.0555, 0], [0.0545, 0.004], [0.0505, 0.02], [0.042, 0.037], [0.028, 0.049], [0.012, 0.0555], [0, 0.057]], 40)
    const hoodIn = lathe([[0.0535, 0.0005], [0.0485, 0.019], [0.0405, 0.0355], [0.027, 0.0475], [0.011, 0.0535], [0, 0.0553]], 40)
    const base = lathe([[0, 0], [0.058, 0], [0.0625, 0.0025], [0.0645, 0.009], [0.0625, 0.0165], [0.0575, 0.0205], [0.035, 0.0225], [0, 0.0225]], 56)
    const rosette = rosetteGeometry()
    const pebbles = (() => {
      const r = rng(20), out = []
      for (let i = 0; i < 26; i++) {
        const a = r() * 6.28, d = 0.012 + r() * 0.021, s = 0.0016 + r() * 0.0022
        const p = new THREE.IcosahedronGeometry(s, 1)
        p.scale(1, 0.7, 1)
        p.translate(Math.cos(a) * d, 0.0592, Math.sin(a) * d)
        out.push(p)
      }
      return out
    })()
    return { mugBody, handle, pot, barrel, hood, hoodIn, base, rosette, pebbles, bulb: new THREE.SphereGeometry(0.02, 20, 14), knuckle: new THREE.SphereGeometry(0.0085, 16, 12) }
  }, [])
  useEffect(() => () => { Object.values(m).forEach((x) => x.dispose && x.dispose()) }, [m])
  const y = DESK_Y
  const lowArm = tubeBetween([0, 0.021, 0], [-0.03, 0.3, 0], 0.0048)
  const upArm = tubeBetween([-0.03, 0.3, 0], [-0.19, 0.39, 0], 0.0042)
  return (
    <group>
      {/* mug of coffee */}
      <group position={[-0.56, y, -0.24]} rotation={[0, 0.5, 0]}>
        <mesh geometry={g.mugBody} material={m.glaze} castShadow receiveShadow />
        <mesh position={[0, 0.0725, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.coffee}>
          <circleGeometry args={[0.0349, 40]} />
        </mesh>
        <mesh geometry={g.handle} material={m.glaze} castShadow />
      </group>
      {/* a fountain pen */}
      <group position={[-0.34, y + 0.0053, 0.2]} rotation={[0, 0.42, 0]}>
        <group rotation={[0, 0, Math.PI / 2]} position={[0.062, 0, 0]}>
          <mesh geometry={g.barrel} material={m.lacquer} castShadow />
          {/* the nib section and the gilt bands */}
          <mesh position={[0, 0.0, 0]} material={m.brass} castShadow>
            <cylinderGeometry args={[0.0023, 0.0007, 0.013, 14]} />
          </mesh>
          <mesh position={[0, 0.0585, 0]} material={m.brass}>
            <cylinderGeometry args={[0.00545, 0.00545, 0.0016, 24]} />
          </mesh>
          <mesh position={[0, 0.1155, 0]} material={m.brass}>
            <cylinderGeometry args={[0.00545, 0.00545, 0.0016, 24]} />
          </mesh>
          {/* the clip */}
          <mesh position={[0.0056, 0.092, 0]} material={m.brass} castShadow>
            <boxGeometry args={[0.0011, 0.05, 0.0028]} />
          </mesh>
        </group>
      </group>
      {/* articulated desk lamp, switched off */}
      <group position={[0.62, y, -0.26]}>
        <mesh geometry={g.base} material={m.black} castShadow receiveShadow />
        <mesh geometry={lowArm} material={m.black} castShadow />
        <mesh geometry={upArm} material={m.black} castShadow />
        <mesh geometry={g.knuckle} material={m.brass} position={[0, 0.024, 0]} castShadow />
        <mesh geometry={g.knuckle} material={m.brass} position={[-0.03, 0.3, 0]} castShadow />
        <mesh geometry={g.knuckle} material={m.brass} position={[-0.19, 0.39, 0]} castShadow />
        <group position={[-0.19, 0.39, 0]} rotation={[0, 0, -0.85]}>
          <group position={[0, -0.002, 0]}>
            <mesh geometry={g.hood} material={m.black} castShadow />
            <mesh geometry={g.hoodIn} material={m.brassIn} />
            <mesh geometry={g.bulb} material={m.bulb} position={[0, 0.022, 0]} />
          </group>
        </group>
      </group>
      {/* succulent in a clay pot, on a dressing of grit */}
      <group position={[0.5, y, 0.22]}>
        <mesh geometry={g.pot} material={m.clay} castShadow receiveShadow />
        <mesh position={[0, 0.0585, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.soil}>
          <circleGeometry args={[0.0352, 32]} />
        </mesh>
        {g.pebbles.map((p, i) => <mesh key={i} geometry={p} material={m.grit} />)}
        <mesh geometry={g.rosette} material={m.leaf} position={[0, 0.069, 0]} scale={1.1} castShadow />
      </group>
    </group>
  )
}
