import { ISLAND } from './islandPath'
import IslandSky from './IslandSky'
import IslandWorld from './IslandWorld'

// The sky island after the Box of Secrets (see islandPath.js for the story and its scroll budget).
export default function Island({ cfg }) {
  return (
    <group position={[ISLAND.x, ISLAND.y, ISLAND.z]}>
      <IslandSky cfg={cfg} />
      <IslandWorld cfg={cfg} />
    </group>
  )
}
