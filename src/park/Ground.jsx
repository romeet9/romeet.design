import { useMemo } from 'react'
import * as THREE from 'three'
import { usePBR, antiTile } from './assets'

// Lawn: a big plane (600 m so no HDRI ground shows below the horizon) with leafy_grass at 2 m per tile,
// broken up with world-space anti-tiling and an olive/sage tint.
const SIZE = 600
export default function Ground() {
  const tex = usePBR('grass', [SIZE / 2, SIZE / 2])
  const mat = useMemo(
    () =>
      antiTile(
        new THREE.MeshStandardMaterial({ ...tex, color: '#c9c7a4', roughness: 1, normalScale: new THREE.Vector2(0.9, 0.9) }),
        { scale: 0.09, second: 0.23, mix: 0.5, dark: [0.72, 0.74, 0.62], light: [1.06, 1.02, 0.86] }
      ),
    [tex]
  )
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, -60]} receiveShadow material={mat}>
      <planeGeometry args={[SIZE, SIZE]} />
    </mesh>
  )
}
