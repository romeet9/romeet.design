import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useTexture } from '@react-three/drei'
import * as THREE from 'three'
import { BASE, usePBR } from './assets'
import { rng } from './rand'
import { PARK_END_X, STREET_TREES } from './layout'

// Shared wind: a slow gust envelope (0.1..1) that drives every canopy, so the dappled shadows breathe together.
export const gust = (t) => 0.55 + 0.3 * Math.sin(t * 0.31) + 0.15 * Math.sin(t * 0.83 + 1.3)

// Leaf colour variation multiplied over the (sage-tinted) leaf atlas: olive, sage, a few sun-yellowed
const LEAF_TINTS = ['#ffffff', '#e4e8c8', '#cfd6b0', '#f1e2b0', '#b9c49e', '#dcd2a2']
const CARD = new THREE.PlaneGeometry(1, 1)

export function useLeafMaterial() {
  const t = useTexture({
    map: BASE + 'tex/leaves/diff.jpg',
    alphaMap: BASE + 'tex/leaves/alpha.jpg',
    normalMap: BASE + 'tex/leaves/nor.jpg',
  })
  return useMemo(() => {
    t.map.colorSpace = THREE.SRGBColorSpace
    t.alphaMap.colorSpace = THREE.NoColorSpace
    t.normalMap.colorSpace = THREE.NoColorSpace
    for (const k in t) t[k].anisotropy = 8
    // alphaMap + alphaTest is copied into the shadow depth pass, so the cards cast leaf-shaped, broken-up shadows
    return new THREE.MeshStandardMaterial({
      ...t,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      color: '#b3b98c',
      roughness: 0.7,
      normalScale: new THREE.Vector2(0.7, 0.7),
      envMapIntensity: 0.8,
    })
  }, [t])
}

function buildTree(spec, leafMat) {
  const r = rng(spec.seed)
  const { h, tr, cy, rx, ry, cards, size, blobs } = spec
  // Trunk: lathe with a root flare (UVs run around / along, good for bark)
  const prof = [[1.55, 0], [1.2, 0.1], [1.02, 0.32], [0.93, 0.8], [0.86, h * 0.55], [0.74, h * 0.95], [0.6, h]]
  const trunk = new THREE.LatheGeometry(prof.map(([k, y]) => new THREE.Vector2(k * tr, y)), 18)
  const pivot = new THREE.Vector3(0, h * 0.9, 0)

  // Canopy = several blobs around the crown, each its own swaying group of leaf cards
  const blobList = []
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + r() * 0.7
    const d = i === 0 ? 0 : rx * (0.38 + r() * 0.32)
    const c = new THREE.Vector3(Math.cos(a) * d, cy + (i === 0 ? ry * 0.35 : (r() - 0.45) * ry * 0.7), Math.sin(a) * d)
    blobList.push({ c, br: rx * (i === 0 ? 0.62 : 0.42 + r() * 0.18), phase: r() * 6.28 })
  }
  const per = Math.floor(cards / blobs)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const q2 = new THREE.Quaternion()
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  const s = new THREE.Vector3()
  const Z = new THREE.Vector3(0, 0, 1)
  const col = new THREE.Color()
  const groups = blobList.map((b) => {
    const mesh = new THREE.InstancedMesh(CARD, leafMat, per)
    for (let k = 0; k < per; k++) {
      const u = r() * 2 - 1
      const th = r() * Math.PI * 2
      const dir = new THREE.Vector3(Math.sqrt(1 - u * u) * Math.cos(th), u, Math.sqrt(1 - u * u) * Math.sin(th))
      const rad = b.br * (0.45 + 0.55 * Math.cbrt(r()))
      p.copy(b.c).addScaledVector(dir, rad).sub(pivot)
      p.y = Math.max(p.y * 0.8, -h * 0.1) // flatten blobs a little
      n.copy(dir).add(new THREE.Vector3((r() - 0.5) * 1.2, 0.7 + r() * 0.4, (r() - 0.5) * 1.2)).normalize()
      q.setFromUnitVectors(Z, n)
      q2.setFromAxisAngle(n, r() * Math.PI * 2)
      q.premultiply(q2)
      const sc = size * (0.75 + r() * 0.5)
      s.set(sc, sc, sc)
      m.compose(p, q, s)
      mesh.setMatrixAt(k, m)
      col.set(LEAF_TINTS[Math.floor(r() * LEAF_TINTS.length)]).multiplyScalar(0.82 + r() * 0.22 + (dir.y > 0.3 ? 0.08 : -0.06))
      mesh.setColorAt(k, col)
    }
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
    return { mesh, phase: b.phase }
  })

  // Main limbs from the crown towards each blob
  const branches = blobList.slice(1).map((b) => {
    const from = new THREE.Vector3(0, h * 0.82, 0)
    const to = new THREE.Vector3(b.c.x * 0.75, b.c.y - b.br * 0.3, b.c.z * 0.75)
    const len = from.distanceTo(to)
    const dir = to.clone().sub(from).normalize()
    return {
      geo: new THREE.CylinderGeometry(tr * 0.18, tr * 0.42, len, 8, 1),
      pos: from.clone().add(to).multiplyScalar(0.5),
      quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir),
    }
  })
  return { trunk, pivot, groups, branches }
}

function Tree({ spec, leafMat, bark, limb }) {
  const t = useMemo(() => buildTree(spec, leafMat), [spec, leafMat])
  const refs = useRef([])
  useFrame(({ clock }) => {
    const time = clock.elapsedTime
    const g = gust(time + spec.x * 0.05) // gusts roll across the park from the left
    for (let i = 0; i < t.groups.length; i++) {
      const o = refs.current[i]
      if (!o) continue
      const ph = t.groups[i].phase
      o.rotation.x = spec.amp * g * Math.sin(time * 0.9 + ph) + spec.amp * 0.15 * Math.sin(time * 4.1 + ph * 3)
      o.rotation.z = spec.amp * g * Math.cos(time * 0.7 + ph * 1.3) + spec.amp * 0.6 * g
    }
  })
  return (
    <group position={[spec.x, 0, spec.z]} rotation={[0, spec.seed, 0]}>
      <mesh geometry={t.trunk} material={bark} castShadow receiveShadow />
      {t.branches.map((b, i) => (
        <mesh key={i} geometry={b.geo} position={b.pos} quaternion={b.quat} material={limb} castShadow receiveShadow />
      ))}
      <group position={t.pivot}>
        {t.groups.map((g, i) => (
          <group key={i} ref={(o) => (refs.current[i] = o)}>
            <primitive object={g.mesh} />
          </group>
        ))}
      </group>
    </group>
  )
}

// x right, -z away. The bench is at the origin; the sun is low behind-left (elevation ~32°),
// so canopies ~11 m up-sun (behind-left, off screen) throw their dapple across the bench, path and stall.
function useSpecs() {
  return useMemo(() => {
    const r = rng(42)
    const near = { amp: 0.014, size: 0.55 }
    const list = [
      // dapple-casters behind the viewer
      { ...near, x: -6.0, z: 5.4, h: 4.4, tr: 0.42, cy: 7.0, rx: 5.2, ry: 2.6, cards: 2200, blobs: 8 },
      { ...near, x: -1.5, z: 9.5, h: 4.2, tr: 0.38, cy: 7.0, rx: 4.4, ry: 2.4, cards: 1500, blobs: 7 },
      { ...near, x: -10.5, z: 1.5, h: 4.0, tr: 0.4, cy: 6.6, rx: 4.2, ry: 2.4, cards: 1300, blobs: 7 },
      // along the lawn beside the walk to the bank (north of the path, behind the hedge)
      { ...near, x: 11.5, z: 5.0, h: 3.8, tr: 0.37, cy: 6.4, rx: 4.0, ry: 2.3, cards: 1300, blobs: 7 },
      { ...near, x: 19.5, z: 6.5, h: 4.0, tr: 0.38, cy: 6.8, rx: 4.2, ry: 2.4, cards: 1300, blobs: 7 },
    ]
    // trees on the far verge, in front of the wall: trunks visible across the road, canopy at the top of frame
    for (const x of [-12.5, -6.5, -0.8, 5.2, 13.5, 20]) {
      list.push({ amp: 0.012, size: 0.62, x: x + (r() - 0.5) * 1.5, z: -10.35, h: 2.8 + r() * 0.5, tr: 0.3, cy: 5.2 + r() * 0.5, rx: 3.1 + r() * 0.6, ry: 2.1, cards: 900, blobs: 6 })
    }
    // a loose row beyond the wall (stops short of the avenue)
    for (let i = 0; i < 12; i++) {
      const x = -32 + i * 5.6 + r() * 2
      const t = { amp: 0.01, size: 0.8, x, z: -14 - r() * 4, h: 3.4 + r() * 1.2, tr: 0.32, cy: 6.4 + r() * 1.2, rx: 3.4 + r() * 0.9, ry: 2.4, cards: 650, blobs: 6 }
      if (x + t.rx < PARK_END_X) list.push(t)
    }
    // back wall of trees
    for (let i = 0; i < 10; i++) {
      const x = -40 + i * 8.5 + r() * 3
      const t = { amp: 0.008, size: 1.1, x, z: -24 - r() * 9, h: 4 + r() * 1.5, tr: 0.36, cy: 7.5 + r() * 1.5, rx: 4.2 + r(), ry: 2.8, cards: 380, blobs: 5 }
      if (x + t.rx < PARK_END_X) list.push(t)
    }
    // the street-tree row along the sidewalk: matching trees, framing the bank symmetrically
    for (const t of STREET_TREES) {
      list.push({ amp: 0.01, size: 0.7, x: t.x, z: t.z, h: 3.7, tr: 0.3, cy: 7.4, rx: 2.3, ry: 2.7, cards: 650, blobs: 6 })
    }
    for (let z = -70; z <= 70; z += 9) {
      list.push({ amp: 0.008, size: 1.15, x: 66 + r() * 12, z: z + r() * 4, h: 7 + r() * 2, tr: 0.45, cy: 15 + r() * 4, rx: 5 + r() * 1.5, ry: 3.5, cards: 520, blobs: 6 })
    }
    // the park continues to the right, north of the path, toward the avenue
    for (const [x, z] of [[24, 14], [8, 16], [16, 20]]) {
      list.push({ amp: 0.01, size: 0.8, x, z, h: 4 + r(), tr: 0.36, cy: 7 + r(), rx: 4 + r(), ry: 2.6, cards: 650, blobs: 6 })
    }
    return list.map((t, i) => ({ ...t, seed: 100 + i }))
  }, [])
}

export default function Trees() {
  const leafMat = useLeafMaterial()
  const barkTex = usePBR('bark', [2, 3]) // bark_platanus: London plane, the classic NYC park tree
  const limbTex = usePBR('bark', [1, 1.5])
  const bark = useMemo(() => new THREE.MeshStandardMaterial({ ...barkTex, color: '#d6cfc0', roughness: 1, normalScale: new THREE.Vector2(1.3, 1.3) }), [barkTex])
  const limb = useMemo(() => new THREE.MeshStandardMaterial({ ...limbTex, color: '#cfc7b6', roughness: 1 }), [limbTex])
  const specs = useSpecs()
  return specs.map((s) => <Tree key={s.seed} spec={s} leafMat={leafMat} bark={bark} limb={limb} />)
}
