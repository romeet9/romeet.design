import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { gust } from './Trees'
import { rng } from './rand'
import { WALK_Z, PARK_END_X } from './layout'

// Real 3D grass: instanced tufts of tapered, curved blades with a wind sway in the vertex shader.
// Densest along the walking route and in the seated foreground, thinning (with bigger tufts) with distance;
// split into 5 m cells so off-screen cells are frustum-culled.

// lawn areas (x0, x1, z0, z1): north of the path, the verge across the road, and the lawn beyond the wall
const AREAS = [
  [-14, PARK_END_X + 0.6, 1.0, 18],
  [-30, PARK_END_X, -10.65, -10.15],
  [-30, PARK_END_X - 0.5, -34, -11.2],
]
const ROUTE = [[-0.55, 0.2], [0.3, WALK_Z], [36, WALK_Z]]
const CELL = 5

function distToRoute(x, z) {
  let best = Infinity
  for (let i = 0; i < ROUTE.length - 1; i++) {
    const [ax, az] = ROUTE[i]
    const [bx, bz] = ROUTE[i + 1]
    const dx = bx - ax
    const dz = bz - az
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)))
  }
  return best
}
// tufts per m² by distance (LOD)
const density = (d) => (d > 34 ? 0 : d < 5 ? 30 : 30 * Math.pow(5 / d, 1.15))

export function tuftGeometry(r) {
  const pos = []
  const nor = []
  const col = []
  const hgt = []
  const base = new THREE.Color('#3b4724')
  const tip = new THREE.Color()
  const SEG = 3
  for (let b = 0; b < 5; b++) {
    const a = r() * Math.PI * 2
    const ox = Math.cos(a) * r() * 0.09
    const oz = Math.sin(a) * r() * 0.09
    const h = 0.16 + r() * 0.2
    const w = 0.016 + r() * 0.014
    const lean = 0.25 + r() * 0.45
    const la = r() * Math.PI * 2
    const fx = Math.cos(la)
    const fz = Math.sin(la)
    const sx = -fz // blade width direction
    const sz = fx
    tip.set(['#a3a86a', '#b3ae73', '#8f9a5c', '#c0b47c'][Math.floor(r() * 4)])
    const ring = []
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG
      const bend = lean * t * t * h
      const cx = ox + fx * bend
      const cz = oz + fz * bend
      const y = h * t * (1 - 0.15 * lean * t)
      const hw = w * (1 - t * 0.92)
      ring.push([[cx - sx * hw, y, cz - sz * hw], [cx + sx * hw, y, cz + sz * hw], t])
    }
    for (let s = 0; s < SEG; s++) {
      const [a0, a1, t0] = ring[s]
      const [b0, b1, t1] = ring[s + 1]
      for (const [p, t] of [[a0, t0], [a1, t0], [b1, t1], [a0, t0], [b1, t1], [b0, t1]]) {
        pos.push(...p)
        nor.push(0, 1, 0) // up-facing normals: soft, even grass shading
        const c = base.clone().lerp(tip, Math.pow(t, 0.8))
        col.push(c.r, c.g, c.b)
        hgt.push(t)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hgt, 1))
  return g
}

export function grassMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.88, envMapIntensity: 0.7 })
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uniforms.uTime
    s.uniforms.uGust = uniforms.uGust
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uGust;\nattribute float aH;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 gIp = instanceMatrix[3].xyz;
  float gW = sin(uTime * 1.5 + gIp.x * 0.32 + gIp.z * 0.21) * 0.55 + sin(uTime * 2.7 + gIp.x * 1.1 - gIp.z * 0.8) * 0.25;
  gW = gW * (0.5 + uGust) + 0.35 * uGust;
  float gB = aH * aH;
  vec3 gO = vec3(gW * 0.075, -abs(gW) * 0.018, gW * 0.03) * gB;
  transformed += inverse(mat3(instanceMatrix)) * gO; // wind blows in world space, whatever the tuft's rotation
#endif`
      )
  }
  m.customProgramCacheKey = () => 'grass-wind'
  return m
}

export default function Grass() {
  const data = useMemo(() => {
    const r = rng(311)
    const uniforms = { uTime: { value: 0 }, uGust: { value: 0.5 } }
    const mat = grassMaterial(uniforms)
    const geos = [tuftGeometry(r), tuftGeometry(r), tuftGeometry(r)]
    const tints = ['#ffffff', '#ebe5c4', '#d6dcb6', '#f1e3b4', '#c9d1a6']
    const meshes = []
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const Y = new THREE.Vector3(0, 1, 0)
    const c = new THREE.Color()
    let gi = 0
    for (const [x0, x1, z0, z1] of AREAS) {
      for (let cx = x0; cx < x1; cx += CELL) {
        for (let cz = z0; cz < z1; cz += CELL) {
          const w = Math.min(CELL, x1 - cx)
          const d = Math.min(CELL, z1 - cz)
          const dist = distToRoute(cx + w / 2, cz + d / 2)
          const n = Math.round(w * d * density(dist))
          if (n < 1) continue
          const mesh = new THREE.InstancedMesh(geos[gi++ % 3], mat, n)
          for (let i = 0; i < n; i++) {
            const x = cx + r() * w
            const z = cz + r() * d
            const s = (0.8 + r() * 0.55) * (1 + Math.min(dist, 30) / 28)
            m.compose(new THREE.Vector3(x, -0.02, z), q.setFromAxisAngle(Y, r() * Math.PI * 2), new THREE.Vector3(s, s * (0.85 + r() * 0.4), s))
            mesh.setMatrixAt(i, m)
            mesh.setColorAt(i, c.set(tints[Math.floor(r() * tints.length)]).multiplyScalar(0.85 + r() * 0.25))
          }
          mesh.receiveShadow = true
          mesh.computeBoundingSphere()
          meshes.push(mesh)
        }
      }
    }
    return { meshes, uniforms }
  }, [])
  useFrame(({ clock }) => {
    data.uniforms.uTime.value = clock.elapsedTime
    data.uniforms.uGust.value = gust(clock.elapsedTime)
  })
  return data.meshes.map((mesh, i) => <primitive key={i} object={mesh} />)
}
