import { useMemo } from 'react'
import { useGLTF, Clone } from '@react-three/drei'
import * as THREE from 'three'
import { BASE } from './assets'
import { PATH, ROAD } from './Road'

// near-side lamps along the path (the far hedge leaves gaps for them)
export const NEAR_LAMPS_X = [-13.5, -3.2, 6.8, 16.2, 24.5]

const URL = BASE + 'models/street_lamp_01/street_lamp_01.gltf'

// Poly Haven street_lamp_01: a classic cast-iron lantern post (~3.9 m). Golden hour: lamps are off,
// no point lights, bulb emission zeroed so nothing blooms.
export default function Lamps() {
  const { scene } = useGLTF(URL)
  useMemo(() => {
    scene.traverse((o) => {
      if (!o.isMesh) return
      const m = o.material
      if (m.emissive) {
        m.emissive.set('#000000')
        m.emissiveIntensity = 0
      }
      if (/glass/i.test(m.name)) {
        m.transparent = true
        m.opacity = 0.35
        m.roughness = 0.08
        m.depthWrite = false
      } else {
        m.envMapIntensity = 0.9
      }
    })
  }, [scene])
  const near = PATH.far + 0.25
  const far = ROAD.far - 0.45
  const spots = [...NEAR_LAMPS_X.map((x) => [x, near]), ...[-9.5, -3.7, 2.2, 9.4, 16.8].map((x) => [x, far])]
  return spots.map(([x, z], i) => <Clone key={i} object={scene} position={[x, 0, z]} rotation={[0, i * 1.3, 0]} castShadow receiveShadow />)
}

useGLTF.preload(URL)
