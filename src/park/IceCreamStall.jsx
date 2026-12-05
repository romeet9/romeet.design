import { useMemo } from 'react'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { usePBR, canvasTexture, speckle } from './assets'

// Sun-faded palette
const ROSE = '#c8999a'
const CREAM = '#eee4cf'
const W = 1.7 // body width
const D = 0.85 // body depth
const BOTTOM = 0.3
const TOP = 1.0

// Awning canvas: pink-and-cream stripes, bleached towards the sunny top, with fabric grain and dirt
function stripes(ctx, w, h, n) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i % 2 ? CREAM : ROSE
    ctx.fillRect((i / n) * w, 0, w / n + 1, h)
  }
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, 'rgba(255,248,232,0.28)')
  g.addColorStop(1, 'rgba(90,70,60,0.12)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  for (let y = 0; y < h; y += 2) {
    ctx.fillStyle = `rgba(0,0,0,${0.02 + Math.random() * 0.025})`
    ctx.fillRect(0, y, w, 1)
  }
  speckle(ctx, w, h, 5000, 0.12, false)
  speckle(ctx, w, h, 3000, 0.12, true)
}

function useCanvases() {
  return useMemo(() => {
    const awning = canvasTexture(1024, 512, (c, w, h) => stripes(c, w, h, 10))
    // valance: same stripes, scalloped bottom edge cut out of the alpha
    const valance = canvasTexture(1024, 128, (c, w, h) => {
      stripes(c, w, h, 10)
      c.globalCompositeOperation = 'destination-in'
      c.beginPath()
      c.moveTo(0, 0)
      c.lineTo(w, 0)
      const n = 10
      for (let i = n; i > 0; i--) {
        const x0 = (i / n) * w
        const x1 = ((i - 1) / n) * w
        c.lineTo(x0, h * 0.45)
        c.quadraticCurveTo((x0 + x1) / 2, h * 1.25, x1, h * 0.45)
      }
      c.closePath()
      c.fill()
    })
    // front sign on the cart
    const sign = canvasTexture(1024, 384, (c, w, h) => {
      c.fillStyle = '#e9dfc8'
      c.fillRect(0, 0, w, h)
      c.strokeStyle = '#a5585a'
      c.lineWidth = 14
      c.strokeRect(26, 26, w - 52, h - 52)
      c.lineWidth = 3
      c.strokeRect(50, 50, w - 100, h - 100)
      c.fillStyle = '#a5585a'
      c.font = 'bold 150px Georgia, "Times New Roman", serif'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText('ICE CREAM', w / 2, h / 2 - 10)
      c.font = 'italic 44px Georgia, serif'
      c.fillStyle = '#6f6253'
      c.fillText('cones · cups · since 1962', w / 2, h - 80)
      speckle(c, w, h, 9000, 0.18, true)
      speckle(c, w, h, 3000, 0.1, false)
    })
    // chalk menu board
    const menu = canvasTexture(512, 768, (c, w, h) => {
      c.fillStyle = '#2b302d'
      c.fillRect(0, 0, w, h)
      for (let i = 0; i < 40; i++) {
        c.fillStyle = `rgba(230,230,220,${Math.random() * 0.05})`
        c.beginPath()
        c.ellipse(Math.random() * w, Math.random() * h, 40 + Math.random() * 90, 15 + Math.random() * 40, Math.random() * 3, 0, 7)
        c.fill()
      }
      c.fillStyle = 'rgba(244,240,228,0.9)'
      c.textAlign = 'center'
      c.font = '700 74px "Marker Felt", "Chalkboard SE", "Comic Sans MS", cursive'
      c.fillText('Ice Cream', w / 2, 110)
      c.font = '42px "Chalkboard SE", "Marker Felt", "Comic Sans MS", cursive'
      c.textAlign = 'left'
      const rows = [['Vanilla', '4'], ['Strawberry', '4'], ['Pistachio', '5'], ['Choc chip', '5'], ['Lemon ice', '4']]
      rows.forEach(([a, b], i) => {
        const y = 220 + i * 82
        c.fillText(a, 50, y)
        c.textAlign = 'right'
        c.fillText('$' + b, w - 50, y)
        c.textAlign = 'left'
      })
      c.font = '34px "Chalkboard SE", "Marker Felt", cursive'
      c.textAlign = 'center'
      c.fillStyle = 'rgba(232,190,190,0.85)'
      c.fillText('cone or cup ♥', w / 2, h - 70)
      speckle(c, w, h, 6000, 0.12, true)
    })
    // waffle cone
    const waffle = canvasTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#c89a62'
      c.fillRect(0, 0, w, h)
      c.strokeStyle = 'rgba(120,80,40,0.55)'
      c.lineWidth = 5
      for (let i = -w; i < w * 2; i += 32) {
        c.beginPath(); c.moveTo(i, 0); c.lineTo(i + h, h); c.stroke()
        c.beginPath(); c.moveTo(i, h); c.lineTo(i + h, 0); c.stroke()
      }
      speckle(c, w, h, 2000, 0.2, false)
    }, { repeat: [2, 1] })
    return { awning, valance, sign, menu, waffle }
  }, [])
}

// Height of the sloped awning above a given local z (pitched 0.26 rad, centre at TOP + 1.3, z = 0.12)
const awningY = (z) => TOP + 1.3 - (z - 0.12) * Math.tan(0.26)

// Gently billowing awning plane between the ribs
function awningGeometry(w, d) {
  const g = new THREE.PlaneGeometry(w, d, 40, 10)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const rib = Math.abs(Math.sin((x / w) * Math.PI * 5))
    pos.setZ(i, -rib * 0.025 - (1 - (y / d + 0.5) ** 2) * 0.02)
  }
  g.computeVertexNormals()
  return g
}

export default function IceCreamStall(props) {
  const cv = useCanvases()
  const body = usePBR('painted', [W / 1.6, (TOP - BOTTOM) / 1.6])
  const side = usePBR('painted', [D / 1.6, (TOP - BOTTOM) / 1.6], { offset: [0.4, 0.2] })
  const metal = usePBR('metal', [1, 1], { maps: ['normalMap', 'roughnessMap'] })
  const linen = usePBR('linen', [2.3 / 0.27, 1.5 / 0.27], { maps: ['normalMap'] })
  const linenV = usePBR('linen', [2.3 / 0.27, 0.22 / 0.27], { maps: ['normalMap'] })
  const wood = usePBR('planks', [1, 0.3], { offset: [0, 0.05] })

  const m = useMemo(() => {
    const paint = (t) => new THREE.MeshPhysicalMaterial({ ...t, color: '#f4ead6', roughness: 0.8, clearcoat: 0.2, clearcoatRoughness: 0.5 })
    return {
      body: paint(body),
      side: paint(side),
      trim: new THREE.MeshPhysicalMaterial({ ...metal, color: '#b98587', roughness: 0.55, metalness: 0.2, clearcoat: 0.3 }),
      steel: new THREE.MeshStandardMaterial({ ...metal, color: '#c9c6bf', roughness: 0.38, metalness: 0.85 }),
      pole: new THREE.MeshStandardMaterial({ ...metal, color: '#e6dfd0', roughness: 0.5, metalness: 0.4 }),
      rubber: new THREE.MeshStandardMaterial({ ...metal, color: '#2a2928', roughness: 0.85 }),
      counter: new THREE.MeshPhysicalMaterial({ ...wood, color: '#d9b48c', roughness: 0.7, clearcoat: 0.35, clearcoatRoughness: 0.3 }),
      awning: new THREE.MeshStandardMaterial({ map: cv.awning, ...linen, roughness: 0.92, side: THREE.DoubleSide, normalScale: new THREE.Vector2(0.8, 0.8) }),
      valance: new THREE.MeshStandardMaterial({ map: cv.valance, ...linenV, roughness: 0.92, side: THREE.DoubleSide, alphaTest: 0.5 }),
      sign: new THREE.MeshStandardMaterial({ map: cv.sign, roughness: 0.85 }),
      menu: new THREE.MeshStandardMaterial({ map: cv.menu, roughness: 0.95 }),
      menuFrame: new THREE.MeshStandardMaterial({ ...wood, color: '#8c6b4c', roughness: 0.85 }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#ffffff', transmission: 1, roughness: 0.04, thickness: 0.006, ior: 1.5, metalness: 0 }),
      waffle: new THREE.MeshStandardMaterial({ map: cv.waffle, roughness: 0.85 }),
      vanilla: new THREE.MeshPhysicalMaterial({ color: '#eadfc4', roughness: 0.55, sheen: 0.4, sheenColor: '#fff6e2' }),
      straw: new THREE.MeshPhysicalMaterial({ color: '#cf9b98', roughness: 0.55, sheen: 0.4, sheenColor: '#ffe8e4' }),
    }
  }, [body, side, metal, linen, linenV, wood, cv])

  const awn = useMemo(() => awningGeometry(2.3, 1.5), [])
  const H = TOP - BOTTOM
  return (
    <group {...props}>
      {/* painted body: front, back and sides as separate panels so each gets the right texture scale */}
      <mesh position={[0, BOTTOM + H / 2, 0]} material={[m.side, m.side, m.body, m.body, m.body, m.body]} castShadow receiveShadow>
        <boxGeometry args={[W, H, D]} />
      </mesh>
      {/* rose kick band and top trim */}
      <RoundedBox args={[W + 0.03, 0.09, D + 0.03]} radius={0.02} position={[0, BOTTOM + 0.04, 0]} material={m.trim} castShadow />
      <RoundedBox args={[W + 0.1, 0.06, D + 0.16]} radius={0.02} position={[0, TOP + 0.03, 0.04]} material={m.counter} castShadow receiveShadow />
      {/* front sign */}
      <mesh position={[0, BOTTOM + H * 0.55, D / 2 + 0.006]} material={m.sign} castShadow>
        <planeGeometry args={[1.25, 0.47]} />
      </mesh>
      {/* chassis + wheels */}
      <mesh position={[0, BOTTOM - 0.04, 0]} material={m.rubber} castShadow>
        <boxGeometry args={[W - 0.2, 0.05, D - 0.2]} />
      </mesh>
      {[-0.62, 0.62].map((x) =>
        [-0.3, 0.3].map((z) => (
          <group key={`${x}${z}`} position={[x, 0.15, z]} rotation={[0, 0, Math.PI / 2]}>
            <mesh material={m.rubber} castShadow>
              <torusGeometry args={[0.11, 0.04, 12, 28]} />
            </mesh>
            <mesh material={m.steel} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.07, 0.07, 0.05, 20]} />
            </mesh>
          </group>
        ))
      )}
      {/* freezer lids behind a glass sneeze-guard */}
      {[-0.42, 0.42].map((x) => (
        <RoundedBox key={x} args={[0.75, 0.06, 0.55]} radius={0.02} position={[x, TOP + 0.09, -0.05]} material={m.steel} castShadow receiveShadow />
      ))}
      <mesh position={[0, TOP + 0.3, 0.33]} rotation={[-0.22, 0, 0]} material={m.glass}>
        <boxGeometry args={[1.5, 0.36, 0.008]} />
      </mesh>
      {[-0.76, 0.76].map((x) => (
        <mesh key={x} position={[x, TOP + 0.24, 0.32]} material={m.steel} castShadow>
          <cylinderGeometry args={[0.012, 0.012, 0.42, 10]} />
        </mesh>
      ))}
      {/* awning poles */}
      {[-1.02, 1.02].map((x) =>
        [-0.42, 0.62].map((z) => {
          const len = awningY(z) - TOP
          return (
            <mesh key={`${x}${z}`} position={[x, TOP + len / 2, z]} material={m.pole} castShadow>
              <cylinderGeometry args={[0.018, 0.018, len, 10]} />
            </mesh>
          )
        })
      )}
      {/* striped canvas awning, sloping down to the front, with a scalloped valance */}
      <mesh geometry={awn} position={[0, TOP + 1.3, 0.12]} rotation={[-Math.PI / 2 + 0.26, 0, 0]} material={m.awning} castShadow receiveShadow />
      <mesh position={[0, TOP + 1.0, 0.86]} rotation={[-0.04, 0, 0]} material={m.valance} castShadow>
        <planeGeometry args={[2.3, 0.22]} />
      </mesh>
      {/* cone sign standing on the counter corner (kept below ~2.4 m so it stays in frame) */}
      <group position={[0.82, TOP + 0.14, 0.42]} scale={0.55}>
        <mesh position={[0, -0.12, 0]} material={m.pole}>
          <cylinderGeometry args={[0.015, 0.015, 0.3, 8]} />
        </mesh>
        <mesh position={[0, 0.3, 0]} rotation={[Math.PI, 0, 0]} material={m.waffle} castShadow>
          <coneGeometry args={[0.17, 0.5, 28, 1, true]} />
        </mesh>
        <mesh position={[0, 0.6, 0]} material={m.straw} castShadow>
          <icosahedronGeometry args={[0.2, 4]} />
        </mesh>
        <mesh position={[0.02, 0.83, 0]} material={m.vanilla} castShadow>
          <icosahedronGeometry args={[0.15, 4]} />
        </mesh>
      </group>
      {/* chalk A-frame menu board, out front to the left */}
      <group position={[-1.25, 0, 0.75]} rotation={[0, 0.5, 0]}>
        <group rotation={[-0.16, 0, 0]} position={[0, 0, 0.09]}>
          <RoundedBox args={[0.6, 0.9, 0.035]} radius={0.012} position={[0, 0.48, 0]} material={m.menuFrame} castShadow receiveShadow />
          <mesh position={[0, 0.48, 0.019]} material={m.menu}>
            <planeGeometry args={[0.52, 0.8]} />
          </mesh>
        </group>
        <group rotation={[0.16, 0, 0]} position={[0, 0, -0.09]}>
          <RoundedBox args={[0.6, 0.9, 0.035]} radius={0.012} position={[0, 0.48, 0]} material={m.menuFrame} castShadow receiveShadow />
        </group>
      </group>
    </group>
  )
}
