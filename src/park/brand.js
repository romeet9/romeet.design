import { useMemo } from 'react'
import { useLoader } from '@react-three/fiber'
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js'
import * as THREE from 'three'
import { BASE } from './assets'

// The getblade.ai glyph (white path of public/park/brand/blade-icon.svg), extruded with a bevel,
// centred, `height` metres tall, front face toward +z.
export function useBladeGlyph(height = 1.05) {
  const svg = useLoader(SVGLoader, BASE + 'brand/blade-icon.svg')
  return useMemo(() => {
    // only the white path (the black square is the icon background)
    const path = svg.paths.find((p) => p.color.getHexString() === 'ffffff') ?? svg.paths[svg.paths.length - 1]
    const shapes = SVGLoader.createShapes(path)
    const g = new THREE.ExtrudeGeometry(shapes, { depth: 1.6, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.22, bevelSegments: 3, curveSegments: 4 })
    g.computeBoundingBox()
    const b = g.boundingBox
    const size = b.max.y - b.min.y
    const s = height / size
    g.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -b.min.z)
    // SVG is y-down: flip y, then restore the triangle winding the mirror reversed
    g.scale(s, -s, s)
    const idx = g.index
    if (idx) {
      for (let i = 0; i < idx.count; i += 3) {
        const t = idx.getX(i + 1)
        idx.setX(i + 1, idx.getX(i + 2))
        idx.setX(i + 2, t)
      }
    } else {
      for (const name of ['position', 'normal', 'uv']) {
        const a = g.attributes[name]
        if (!a) continue
        const n = a.itemSize
        for (let i = 0; i < a.count; i += 3) {
          for (let k = 0; k < n; k++) {
            const t = a.array[(i + 1) * n + k]
            a.array[(i + 1) * n + k] = a.array[(i + 2) * n + k]
            a.array[(i + 2) * n + k] = t
          }
        }
      }
    }
    g.computeVertexNormals()
    return g
  }, [svg, height])
}

