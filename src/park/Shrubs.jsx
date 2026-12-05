import { useMemo } from 'react'
import { useGLTF, useTexture, Clone } from '@react-three/drei'
import * as THREE from 'three'
import { BASE } from './assets'
import { WALL_Z } from './Road'
import { rng } from './rand'
import { PARK_END_X } from './layout'

const URL = BASE + 'models/shrub_02/shrub_02.gltf'

// Poly Haven shrub_02 (4 variants side by side, ~4.8 m strip). Its gltf diffuse is a JPG, so the
// MASK material has no alpha: we attach the separately downloaded alpha map.
export default function Shrubs() {
  const { scene } = useGLTF(URL)
  const alpha = useTexture(BASE + 'models/shrub_02/textures/shrub_02_alpha_1k.jpg')
  useMemo(() => {
    alpha.flipY = false // glTF UV convention
    alpha.colorSpace = THREE.NoColorSpace
    alpha.needsUpdate = true
    scene.traverse((o) => {
      if (!o.isMesh) return
      o.material.alphaMap = alpha
      o.material.alphaTest = 0.5
      o.material.transparent = false
      o.material.side = THREE.DoubleSide
      o.material.color.set('#bfc29a')
      o.material.needsUpdate = true
    })
  }, [scene, alpha])
  const spots = useMemo(() => {
    const r = rng(9)
    const out = []
    for (let x = -40; x < 40; x += 5.2 + r() * 2) {
      const flip = r() < 0.5
      const s = { p: [x, 0, WALL_Z - 0.9 - r() * 0.6], ry: (flip ? Math.PI : 0) + (r() - 0.5) * 0.3, s: 1.0 + r() * 0.35 }
      // the 4-shrub strip spans roughly [-2.5, 4.2] m from its origin (mirrored when flipped)
      const lo = x + (flip ? -4.2 : -2.5) * s.s
      const hi = x + (flip ? 2.5 : 4.2) * s.s
      if (hi > PARK_END_X - 1 || lo < -60) continue
      out.push(s)
    }
    // a few loose clumps on the lawn beside the walk, behind the clipped hedge (strips parallel to the path)
    for (const [x, z, sc] of [[5.5, 3.4, 0.9], [14.5, 2.9, 1.0], [22.0, 3.6, 0.85]]) out.push({ p: [x, 0, z], ry: r() < 0.5 ? 0 : Math.PI, s: sc })
    return out
  }, [])
  return spots.map((s, i) => <Clone key={i} object={scene} position={s.p} rotation={[0, s.ry, 0]} scale={s.s} castShadow receiveShadow />)
}

useGLTF.preload(URL)
