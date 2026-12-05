import { useMemo } from 'react'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { usePBR } from './assets'

// Central Park-style settee: green painted slats on dark-green cast-iron ends.
// Origin on the ground at the centre of the seat; the seat faces -z (the road), backrest at +z.
const HALF = 0.95
const SLAT_Z = [-0.27, -0.175, -0.08, 0.015, 0.11]
const BACK_Y = [0.62, 0.75, 0.88]
const BACK_TILT = 0.22

function useMaterials() {
  // RoundedBox (extrude) UVs are in metres, so repeat = 1 / tile size.
  // green_rough_planks: 1.5 m tile with 6 planks across, grain along u (= bench length)
  const slat = usePBR('planks', [1 / 1.5, 1 / 1.5], { offset: [0, 0.06] })
  const iron = usePBR('metal', [1 / 1.1, 1 / 1.1], { maps: ['normalMap', 'roughnessMap'] })
  return useMemo(() => {
    const wood = new THREE.MeshPhysicalMaterial({ ...slat, color: '#eef0e4', roughness: 0.85, clearcoat: 0.15, clearcoatRoughness: 0.6 })
    const metal = new THREE.MeshPhysicalMaterial({
      ...iron,
      color: '#253029',
      roughness: 0.6,
      metalness: 0.35,
      clearcoat: 0.45,
      clearcoatRoughness: 0.35,
      normalScale: new THREE.Vector2(0.6, 0.6),
    })
    return { wood, metal }
  }, [slat, iron])
}

function Iron({ position, size, rotation, m }) {
  return (
    <RoundedBox args={size} radius={Math.min(...size) * 0.35} smoothness={3} position={position} rotation={rotation} material={m} castShadow receiveShadow />
  )
}

function EndFrame({ x, arm, m }) {
  return (
    <group position={[x, 0, 0]}>
      {/* front S-leg rising to carry the armrest */}
      <Iron m={m} size={[0.05, arm ? 0.68 : 0.44, 0.05]} position={[0, arm ? 0.34 : 0.22, arm ? -0.42 : -0.26]} />
      <Iron m={m} size={[0.09, 0.03, 0.12]} position={[0, 0.015, arm ? -0.42 : -0.26]} />
      {/* back leg and raked back support */}
      <Iron m={m} size={[0.05, 0.46, 0.05]} position={[0, 0.23, 0.2]} />
      <Iron m={m} size={[0.09, 0.03, 0.12]} position={[0, 0.015, 0.2]} />
      <Iron m={m} size={[0.05, 0.55, 0.045]} position={[0, 0.72, 0.24]} rotation={[BACK_TILT, 0, 0]} />
      {/* seat rail */}
      <Iron m={m} size={[0.05, 0.05, 0.62]} position={[0, 0.41, -0.07]} />
      {arm && (
        <group>
          {/* armrest bar with a forward scroll: its tip is what peeks into the lower-left of the view */}
          <Iron m={m} size={[0.06, 0.04, 0.84]} position={[0, 0.69, -0.18]} />
          <mesh position={[0, 0.655, -0.6]} rotation={[0, Math.PI / 2, 0]} material={m} castShadow>
            <torusGeometry args={[0.045, 0.019, 12, 28, Math.PI * 1.45]} />
          </mesh>
          <mesh position={[0, 0.69, 0.24]} rotation={[0, 0, Math.PI / 2]} material={m} castShadow>
            <cylinderGeometry args={[0.03, 0.03, 0.065, 16]} />
          </mesh>
        </group>
      )}
    </group>
  )
}

export default function Bench(props) {
  const m = useMaterials()
  return (
    <group {...props}>
      <EndFrame x={-HALF + 0.03} arm m={m.metal} />
      <EndFrame x={HALF - 0.03} arm m={m.metal} />
      <EndFrame x={0} m={m.metal} />
      {SLAT_Z.map((z) => (
        <RoundedBox key={z} args={[HALF * 2, 0.034, 0.085]} radius={0.01} smoothness={2} position={[0, 0.45, z]} material={m.wood} castShadow receiveShadow />
      ))}
      {BACK_Y.map((y) => (
        <RoundedBox
          key={y}
          args={[HALF * 2, 0.09, 0.03]}
          radius={0.01}
          smoothness={2}
          position={[0, y, 0.2 + (y - 0.45) * Math.tan(BACK_TILT)]}
          rotation={[BACK_TILT, 0, 0]}
          material={m.wood}
          castShadow
          receiveShadow
        />
      ))}
    </group>
  )
}
