import { useMemo } from 'react'
import * as THREE from 'three'
import { canvasTexture, speckle, usePBR } from './assets'
import { rng } from './rand'
import { BASE } from './assets'
import { POSTER_URLS } from './stairPosters'

// The stairwell behind the hall's subway door (hall-local frame, same as InteriorCinematicV2: x across, z decreasing
// = deeper, y up, the end wall at z = HALL.zEnd). A short top landing, a flight of ribbed steps going down, a landing
// where the stair turns RIGHT (+x) into a bright tiled corridor. Warm, tiled, a handrail, like a New York entrance.
export const STAIRS = {
  W: 1.25, //            half width of the shaft
  N: 16, //              steps
  R: 0.165, //           riser
  T: 0.29, //            tread
  TOP: 1.2, //           flat top landing before the first step
  CEIL: 3.7, //          floor-to-ceiling (= the doorway's height, so the soffit is continuous)
  LAND: 2.6, //          the landing is LAND deep and as wide as the corridor
  CORR: 5.2, //          corridor length (+x from the shaft centre line)
}
const S = STAIRS
// the Blade glyph (public/park/brand/blade-icon.svg), 24.64 units square
const GLYPH = 'M8.21387 3.15918H11.3721V8.21387H13.2676V3.15918H16.4268V0H24.6406V8.21387H21.4814V11.3721H16.4268V13.2676H21.4814V16.4268H24.6406V24.6406H16.4268V21.4814H13.2676V16.4268H11.3721V21.4814H8.21387V24.6406H0V16.4268H3.15918V13.2676H8.21387V11.3721H3.15918V8.21387H0V0H8.21387V3.15918Z'
function drawGlyph(c, cx, cy, size, color) {
  const k = size / 24.64
  c.save()
  c.translate(cx - size / 2, cy - size / 2)
  c.scale(k, k)
  c.fillStyle = color
  c.fill(new Path2D(GLYPH))
  c.restore()
}
const END_Z = -14 // = HALL.zEnd in InteriorCinematicV2 (not imported: that file imports this one)
export const STAIR_TOP_Z = END_Z - S.TOP // first riser
export const STAIR_BOT_Z = STAIR_TOP_Z - S.N * S.T // foot of the flight
export const LAND_Z = STAIR_BOT_Z - S.LAND / 2 // centre of the landing (where you turn right)
export const FLOOR_BOT = -S.N * S.R
// eye-level floor height for a hall-local z while walking the flight (a smooth step per tread)
export function stairFloor(lz) {
  const k = Math.min(S.N, Math.max(0, (STAIR_TOP_Z - lz) / S.T))
  const f = Math.floor(k)
  const fr = k - f
  const e = Math.min(1, Math.max(0, (fr - 0.45) / 0.55))
  return -S.R * (Math.min(S.N, f) + (k >= S.N ? 0 : e * e * (3 - 2 * e)))
}

// glazed running-bond tile: colour with per-tile variation and dirty grout, a normal map from the height of each bevelled
// tile, and a roughness map (grout rough, glaze smooth). One texture = 1.22 m (8 x 16 tiles).
// painted plaster: soft cream with faint mottling and a few hairline cracks, one texture per 2 m
let PLASTER = null
function plasterTexture() {
  if (PLASTER) return PLASTER
  PLASTER = canvasTexture(
    512,
    512,
    (c, w, h) => {
      const r = rng(21)
      c.fillStyle = '#d9d1bb'
      c.fillRect(0, 0, w, h)
      for (let i = 0; i < 420; i++) {
        const x = r() * w
        const y = r() * h
        const rad = 14 + r() * 60
        const g = c.createRadialGradient(x, y, 0, x, y, rad)
        const d = r() < 0.5
        g.addColorStop(0, d ? 'rgba(120,104,76,0.07)' : 'rgba(255,250,235,0.09)')
        g.addColorStop(1, 'rgba(0,0,0,0)')
        c.fillStyle = g
        c.fillRect(x - rad, y - rad, rad * 2, rad * 2)
      }
      c.strokeStyle = 'rgba(70,58,40,0.22)'
      c.lineWidth = 1
      for (let k = 0; k < 4; k++) {
        c.beginPath()
        let x = r() * w
        let y = r() * h
        c.moveTo(x, y)
        for (let j = 0; j < 14; j++) {
          x += (r() - 0.5) * 26
          y += 8 + r() * 14
          c.lineTo(x, y)
        }
        c.stroke()
      }
      speckle(c, w, h, 5000, 0.05, false)
    },
    { repeat: [1, 1] }
  )
  return PLASTER
}

let TILE = null
function tileSet() {
  if (TILE) return TILE
  const N = 1024
  const tw = 128
  const th = 64
  const r = rng(5)
  const H = new Float32Array(N * N)
  const K = new Float32Array(N * N)
  for (let row = 0; row < N / th; row++) {
    const off = row % 2 ? tw / 2 : 0
    for (let c = -1; c <= N / tw; c++) {
      const x0 = c * tw + off
      const y0 = row * th
      const k = 0.9 + r() * 0.1
      for (let y = 0; y < th; y++)
        for (let x = 0; x < tw; x++) {
          const px = (((x0 + x) % N) + N) % N
          const i = (y0 + y) * N + px
          if (y0 + y >= N) continue
          const e = Math.min(x, tw - 1 - x, y, th - 1 - y)
          const edge = Math.min(1, Math.max(0, (e - 1.5) / 5))
          H[i] = edge * edge * (3 - 2 * edge) + (r() - 0.5) * 0.01
          K[i] = k
        }
    }
  }
  const mk = (fn, srgb) => {
    const cv = document.createElement('canvas')
    cv.width = cv.height = N
    const ctx = cv.getContext('2d')
    const id = ctx.createImageData(N, N)
    fn(id.data)
    ctx.putImageData(id, 0, 0)
    const t = new THREE.CanvasTexture(cv)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    t.anisotropy = 8
    return t
  }
  const at = (x, y) => H[((((y % N) + N) % N) * N) + (((x % N) + N) % N)]
  const map = mk((d) => {
    for (let i = 0; i < N * N; i++) {
      const grout = H[i] <= 0.02
      const shade = grout ? 0.36 : K[i] * (0.94 + 0.06 * H[i])
      d[i * 4] = (grout ? 92 : 205) * shade
      d[i * 4 + 1] = (grout ? 88 : 200) * shade
      d[i * 4 + 2] = (grout ? 78 : 182) * shade
      d[i * 4 + 3] = 255
    }
  }, true)
  const normalMap = mk((d) => {
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const dx = (at(x - 1, y) - at(x + 1, y)) * 3.2
        const dy = (at(x, y - 1) - at(x, y + 1)) * 3.2
        const l = Math.hypot(dx, dy, 1)
        const i = (y * N + x) * 4
        d[i] = (dx / l) * 127 + 128
        d[i + 1] = (dy / l) * 127 + 128
        d[i + 2] = (1 / l) * 127 + 128
        d[i + 3] = 255
      }
  }, false)
  const roughnessMap = mk((d) => {
    for (let i = 0; i < N * N; i++) {
      const v = H[i] <= 0.02 ? 0.95 : 0.3
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v * 255
      d[i * 4 + 3] = 255
    }
  }, false)
  return (TILE = { map, normalMap, roughnessMap })
}

function ribbed() {
  return canvasTexture(
    256,
    128,
    (c, w, h) => {
      c.fillStyle = '#5a5851'
      c.fillRect(0, 0, w, h)
      for (let x = 0; x < w; x += 8) {
        c.fillStyle = 'rgba(0,0,0,0.42)'
        c.fillRect(x, 0, 3, h)
        c.fillStyle = 'rgba(255,255,255,0.12)'
        c.fillRect(x + 4, 0, 2, h)
      }
      speckle(c, w, h, 900, 0.18, true)
    },
    { repeat: [3, 1] }
  )
}

// a quad from four points, UVs in metres (u along `a -> b`, v along `a -> d`) so tiles keep their size on any slope
function quad(a, b, c, d, size = 1.22, shade) {
  const g = new THREE.BufferGeometry()
  const A = new THREE.Vector3(...a)
  const B = new THREE.Vector3(...b)
  const D = new THREE.Vector3(...d)
  const u = B.clone().sub(A).length() / size
  const v = D.clone().sub(A).length() / size
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, u, 0, u, v, 0, 0, u, v, 0, v], 2))
  if (shade) {
    const [lo, hi] = shade
    const cs = []
    for (const k of [lo, lo, hi, lo, hi, hi]) cs.push(k, k * 0.98, k * 0.94)
    g.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3))
  }
  g.computeVertexNormals()
  return g
}

export function plaqueTexture() {
  return canvasTexture(768, 256, (c, w, h) => {
    c.fillStyle = '#0d241c'
    c.fillRect(0, 0, w, h)
    c.strokeStyle = '#e9e2cc'
    c.lineWidth = 4
    c.strokeRect(10, 10, w - 20, h - 20)
    // line roundels, as on a street-level entrance sign
    ;[['D', '#e8a21c'], ['S', '#e8a21c']].forEach(([t, col], i) => {
      c.fillStyle = col
      c.beginPath()
      c.arc(88 + i * 104, 128, 44, 0, 7)
      c.fill()
      c.fillStyle = '#16120a'
      c.font = '700 54px "Helvetica Neue", Arial, sans-serif'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(t, 88 + i * 104, 132)
    })
    c.textAlign = 'left'
    drawGlyph(c, 360, 100, 76, '#f3eedd')
    c.fillStyle = '#f3eedd'
    c.font = '700 64px "Helvetica Neue", Arial, sans-serif'
    c.fillText('Station', 420, 100)
    c.font = '500 36px "Helvetica Neue", Arial, sans-serif'
    c.fillStyle = '#cfc8b0'
    c.fillText('Design System', 318, 166)
  })
}

export default function Stairwell({ m: hm }) {
  const granite = usePBR('granite', [1, 1])
  const g = useMemo(() => {
    const W = S.W
    const zT = END_Z // wall plane
    const zA = STAIR_TOP_Z
    const zB = STAIR_BOT_Z
    const zL = zB - S.LAND // far wall of the landing
    const yB = FLOOR_BOT
    const xE = S.CORR
    const cl = S.CEIL
    const mat = (o) => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...o })
    const ts = tileSet()
    const tileM = mat({ color: '#9d9279', map: ts.map, normalMap: ts.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughnessMap: ts.roughnessMap, roughness: 1, metalness: 0, vertexColors: true })
    const band = mat({ color: '#12382a', roughness: 0.22, metalness: 0.05 })
    const skirt = mat({ color: '#1b2722', roughness: 0.3, metalness: 0.05 })
    const floorM = mat({ map: granite.map, normalMap: granite.normalMap, roughnessMap: granite.roughnessMap, color: '#8a857a', roughness: 1, normalScale: new THREE.Vector2(0.6, 0.6) })
    const treadM = mat({ map: granite.map, normalMap: granite.normalMap, roughnessMap: granite.roughnessMap, color: '#77726a', roughness: 1, normalScale: new THREE.Vector2(0.7, 0.7) })
    const stepM = mat({ map: ribbed(), roughness: 0.55 })
    const nose = mat({ color: '#c9a44a', metalness: 1, roughness: 0.3 })
    const ceilM = mat({ map: plasterTexture(), color: '#c9c0a8', roughness: 0.92 })
    const rail = mat({ color: '#c9a04c', metalness: 1, roughness: 0.26, envMapIntensity: 1.6 })
    const iron = mat({ color: '#1d1b18', metalness: 0.7, roughness: 0.5 })
    const ribM = mat({ color: '#16352a', metalness: 0.55, roughness: 0.42 })
    const rivetM = mat({ color: '#2e5a47', metalness: 0.7, roughness: 0.35 })
    const white = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.8, 3.3), side: THREE.DoubleSide })

    const items = []
    const add = (geo, m) => items.push([geo, m])
    // walls (tile), UVs in metres
    for (const sd of [-1, 1]) {
      const x = sd * W
      add(quad([x, 0, zT], [x, 0, zA], [x, cl, zA], [x, cl, zT], 1.22, [0.42, 1]), tileM) //                          top landing
      add(quad([x, yB, zA], [x, yB, zB], [x, yB + cl, zB], [x, cl, zA], 1.22, [0.42, 1]), tileM) // beside the flight
    }
    add(quad([-W, yB, zB], [-W, yB, zL], [-W, yB + cl, zL], [-W, yB + cl, zB], 1.22, [0.42, 1]), tileM) //         landing, left wall
    add(quad([-W, yB, zL], [xE, yB, zL], [xE, yB + cl, zL], [-W, yB + cl, zL], 1.22, [0.42, 1]), tileM) //          landing + corridor, far wall
    add(quad([W, yB, zB], [xE, yB, zB], [xE, yB + cl, zB], [W, yB + cl, zB], 1.22, [0.42, 1]), tileM) //            corridor, near wall
    // the hall's own finish on the walls: green marble plinth, cream marble wainscot, a polished moulded cap with a gilt
    // fillet; glazed tile above, as on a real station. Each piece runs between two plan points with a floor height at
    // each end (the flight's follow the stairs).
    const ivoryD = hm.column.clone() // the polished cream marble of the hall's columns
    ivoryD.side = THREE.DoubleSide
    const pilM = hm.column
    const greenD = hm.green.clone()
    greenD.side = THREE.DoubleSide
    const MARBLE = 1.0 // uv metres per texture repeat (the hall's marble repeats every 1.5 m)
    const panel = (p0, p1, f0, f1, h0, h1, off, mt) => {
      const [x0, z0] = p0
      const [x1, z1] = p1
      return quad([x0 + off[0], f0 + h0, z0 + off[1]], [x1 + off[0], f1 + h0, z1 + off[1]], [x1 + off[0], f1 + h1, z1 + off[1]], [x0 + off[0], f0 + h1, z0 + off[1]], MARBLE)
    }
    // moulding box between two points of a wall, projecting by d towards the room (inward normal n = [nx, nz])
    const mould = (a, b, n, d, hgt, mt, list) => {
      const A = new THREE.Vector3(...a)
      const B = new THREE.Vector3(...b)
      const xAxis = B.clone().sub(A)
      const len = xAxis.length()
      xAxis.normalize()
      const zAxis = new THREE.Vector3(n[0], 0, n[1]).normalize()
      const yAxis = zAxis.clone().cross(xAxis).normalize()
      const g = new THREE.BoxGeometry(len, hgt, d)
      const m4 = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis)
      g.applyMatrix4(m4)
      const mid = A.clone().add(B).multiplyScalar(0.5).add(zAxis.clone().multiplyScalar(d / 2))
      g.translate(mid.x, mid.y, mid.z)
      list.push([g, mt])
    }
    const pieces = []
    for (const sd of [-1, 1]) {
      const x = sd * W
      pieces.push({ p0: [x, zT], p1: [x, zA], f0: 0, f1: 0, n: [-sd, 0] }) //                         top landing
      pieces.push({ p0: [x, zA], p1: [x, zB], f0: 0, f1: yB, n: [-sd, 0] }) //                        the flight
    }
    pieces.push({ p0: [-W, zB], p1: [-W, zL], f0: yB, f1: yB, n: [1, 0] }) //                        landing, left wall
    pieces.push({ p0: [-W, zL], p1: [xE, zL], f0: yB, f1: yB, n: [0, 1] }) //                        far wall
    pieces.push({ p0: [W, zB], p1: [xE, zB], f0: yB, f1: yB, n: [0, -1] }) //                        corridor, near wall
    const mouldings = []
    for (const pc of pieces) {
      const off = (d) => [pc.n[0] * d, pc.n[1] * d]
      add(panel(pc.p0, pc.p1, pc.f0, pc.f1, 0.16, 1.26, off(0.012), hm.ivory), ivoryD) //          cream marble wainscot
      add(panel(pc.p0, pc.p1, pc.f0, pc.f1, 0, 0.16, off(0.03), hm.green), greenD) //               green marble plinth face
      const a = (h) => [pc.p0[0], pc.f0 + h, pc.p0[1]]
      const b = (h) => [pc.p1[0], pc.f1 + h, pc.p1[1]]
      mould(a(0.08), b(0.08), pc.n, 0.04, 0.16, hm.green, mouldings) //                                  plinth block
      mould(a(1.295), b(1.295), pc.n, 0.05, 0.07, hm.column, mouldings) //                               polished cap
      mould(a(1.34), b(1.34), pc.n, 0.058, 0.022, hm.gilt, mouldings) //                                 gilt fillet
      mould(a(1.0), b(1.0), pc.n, 0.016, 0.03, hm.gilt, mouldings) //                                    and a fine gilt line at the panel's mid
    }
    for (const [g, mt] of mouldings) add(g, mt)
    // marble pilasters with gilt capitals between the bays of the corridor's far wall (the poster wall)
    {
      const pil = []
      const capG = []
      const absG = []
      const baseG = []
      for (let j = 0; j < 5; j++) {
        const x = 1.29 + 0.98 * j
        const z = zL + 0.05 + 0.012
        const sh = new THREE.BoxGeometry(0.2, 3.04, 0.1)
        sh.translate(x, yB + 0.16 + 1.52, z)
        pil.push(sh)
        const bs = new THREE.BoxGeometry(0.27, 0.22, 0.15)
        bs.translate(x, yB + 0.16 + 0.11, zL + 0.075 + 0.012)
        baseG.push(bs)
        const cp = new THREE.BoxGeometry(0.25, 0.14, 0.14)
        cp.translate(x, yB + 0.16 + 3.04 + 0.07, zL + 0.07 + 0.012)
        capG.push(cp)
        const ab = new THREE.BoxGeometry(0.3, 0.05, 0.17)
        ab.translate(x, yB + 0.16 + 3.04 + 0.165, zL + 0.085 + 0.012)
        absG.push(ab)
      }
      add(mergeAll(pil), pilM)
      add(mergeAll(baseG), hm.green)
      add(mergeAll(capG), hm.gilt)
      add(mergeAll(absG), hm.ivory)
    }
    // floors and ceilings
    add(quad([-W, 0, zT], [W, 0, zT], [W, 0, zA], [-W, 0, zA]), floorM)
    add(quad([-W, yB, zB], [xE, yB, zB], [xE, yB, zL], [-W, yB, zL]), floorM)
    add(quad([-W, cl, zT], [W, cl, zT], [W, cl, zA], [-W, cl, zA]), ceilM)
    add(quad([-W, cl, zA], [W, cl, zA], [W, yB + cl, zB], [-W, yB + cl, zB]), ceilM)
    add(quad([-W, yB + cl, zB], [xE, yB + cl, zB], [xE, yB + cl, zL], [-W, yB + cl, zL]), ceilM)
    // the bright end of the corridor (the white flash comes out of here)
    const wend = new THREE.PlaneGeometry(S.LAND, cl)
    wend.rotateY(-Math.PI / 2)
    wend.translate(xE, yB + cl / 2, (zB + zL) / 2)
    add(wend, white)

    // steps: a dark body, a worn granite tread, a glazed-tile riser and a brass nosing with a non-slip groove on each
    const stepGeo = []
    const noseGeo = []
    for (let i = 0; i < S.N; i++) {
      const top = -(i + 1) * S.R
      const zb = zA - i * S.T // back of the tread
      const zf = zb - S.T //     its front edge
      const b = new THREE.BoxGeometry(2 * W - 0.02, 0.6, S.T)
      b.translate(0, top - 0.3, zb - S.T / 2)
      stepGeo.push(b)
      add(quad([-W + 0.01, top + 0.002, zb], [W - 0.01, top + 0.002, zb], [W - 0.01, top + 0.002, zf], [-W + 0.01, top + 0.002, zf], 1.0), treadM)
      add(quad([-W + 0.01, top + 0.002, zf + 0.004], [W - 0.01, top + 0.002, zf + 0.004], [W - 0.01, top - S.R + 0.002, zf + 0.004], [-W + 0.01, top - S.R + 0.002, zf + 0.004], 1.22, [0.78, 1]), tileM) // riser (tile, unlit by the lamps overhead)
      const n = new THREE.BoxGeometry(2 * W - 0.02, 0.022, 0.055)
      n.translate(0, top + 0.012, zf + 0.0275)
      noseGeo.push(n)
      for (const k of [-1, 0, 1]) {
        const grv = new THREE.BoxGeometry(2 * W - 0.04, 0.004, 0.006)
        grv.translate(0, top + 0.0235, zf + 0.0275 + k * 0.014)
        noseGeo.push(grv)
      }
    }
    const top = new THREE.BoxGeometry(2 * W - 0.02, 0.6, 0.04)
    top.translate(0, -0.3, zA + 0.02)
    stepGeo.push(top)
    add(mergeAll(stepGeo), stepM)
    add(mergeAll(noseGeo), nose)

    // wall handrails on brass brackets: down the flight and along the landings
    const railGeo = []
    const brk = []
    const slope = Math.atan2(S.N * S.R, S.N * S.T)
    const len = Math.hypot(S.N * S.R, S.N * S.T)
    const cyl = (x0, y0, z0, x1, y1, z1, r, into) => {
      const a = new THREE.Vector3(x0, y0, z0)
      const b = new THREE.Vector3(x1, y1, z1)
      const d = b.clone().sub(a)
      const g = new THREE.CylinderGeometry(r, r, d.length(), 12)
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()))
      const m = a.clone().add(b).multiplyScalar(0.5)
      g.translate(m.x, m.y, m.z)
      into.push(g)
    }
    const ball = (x, y, z, r) => {
      const g = new THREE.SphereGeometry(r, 12, 8)
      g.translate(x, y, z)
      railGeo.push(g)
    }
    for (const sd of [-1, 1]) {
      const x = sd * (W - 0.07)
      const wx = sd * W
      const hy = 0.92
      // top landing and flight (one run, with the bend at the first step)
      cyl(x, hy, zT - 0.08, x, hy, zA, 0.024, railGeo)
      cyl(x, hy, zA, x, yB + hy, zB, 0.024, railGeo)
      ball(x, hy, zT - 0.08, 0.03)
      ball(x, yB + hy, zB, 0.03)
      ball(x, hy, zA, 0.026)
      // brackets: three along the landing/top, every ~1.1 m down the flight
      const marks = [[zT - 0.4, hy]]
      for (let k = 0; k < 4; k++) {
        const z = zA - 0.4 - k * 1.16
        marks.push([z, -((zA - z) / S.T) * S.R + hy])
      }
      for (const [z, y] of marks) {
        cyl(wx - sd * 0.006, y, z, x, y, z, 0.011, brk)
        const rs = new THREE.CylinderGeometry(0.034, 0.034, 0.012, 14)
        rs.rotateZ(Math.PI / 2)
        rs.translate(wx - sd * 0.008, y, z)
        brk.push(rs)
      }
    }
    // landing: left wall and the far wall
    cyl(-W + 0.07, yB + 0.92, zB, -W + 0.07, yB + 0.92, zL + 0.07, 0.024, railGeo)
    cyl(-W + 0.07, yB + 0.92, zL + 0.07, xE, yB + 0.92, zL + 0.07, 0.024, railGeo)
    ball(-W + 0.07, yB + 0.92, zL + 0.07, 0.03)
    ball(xE, yB + 0.92, zL + 0.07, 0.03)
    for (const z of [zB - 0.7, zB - 1.9]) {
      cyl(-W, yB + 0.92, z, -W + 0.07, yB + 0.92, z, 0.011, brk)
    }
    for (const x of [-0.4, 0.8, 2.0, 3.2, 4.4]) cyl(x, yB + 0.92, zL, x, yB + 0.92, zL + 0.07, 0.011, brk)
    add(mergeAll(railGeo), rail)
    add(mergeAll(brk), rail)
    // ceiling: tile cove, cast-iron ribs with rivets, opal pendant lamps hung from them
    const yc = (z) => cl - (z >= zA ? 0 : z <= zB ? S.N * S.R : ((zA - z) / S.T) * S.R) // ceiling height along the stair axis
    const cv = 0.24
    const ribs = []
    const rivets = []
    for (const sd of [-1, 1]) {
      const x = sd * W
      const xi = sd * (W - cv)
      add(quad([x, yc(zT) - cv, zT], [x, yc(zA) - cv, zA], [xi, yc(zA), zA], [xi, yc(zT), zT], 1.22, [0.8, 1]), tileM)
      add(quad([x, yc(zA) - cv, zA], [x, yc(zB) - cv, zB], [xi, yc(zB), zB], [xi, yc(zA), zA], 1.22, [0.8, 1]), tileM)
    }
    add(quad([-W, yB + cl - cv, zB], [-W, yB + cl - cv, zL], [-W + cv, yB + cl, zL + cv], [-W + cv, yB + cl, zB], 1.22, [0.8, 1]), tileM)
    add(quad([-W, yB + cl - cv, zL], [xE, yB + cl - cv, zL], [xE, yB + cl, zL + cv], [-W + cv, yB + cl, zL + cv], 1.22, [0.8, 1]), tileM)
    add(quad([W, yB + cl - cv, zB], [xE, yB + cl - cv, zB], [xE, yB + cl, zB - cv], [W, yB + cl, zB - cv], 1.22, [0.8, 1]), tileM)
    // a painted moulding where the cove meets the wall
    for (const sd of [-1, 1]) {
      const xm = sd * (W - 0.012)
      add(quad([xm, yc(zT) - cv - 0.03, zT], [xm, yc(zA) - cv - 0.03, zA], [xm, yc(zA) - cv + 0.03, zA], [xm, yc(zT) - cv + 0.03, zT]), band)
      add(quad([xm, yc(zA) - cv - 0.03, zA], [xm, yc(zB) - cv - 0.03, zB], [xm, yc(zB) - cv + 0.03, zB], [xm, yc(zA) - cv + 0.03, zA]), band)
    }
    // I-beams: a thin web between two flanges, riveted along the lower one
    const beam = (cx, cy, cz, len, alongX) => {
      const part = (w, h, d, dy) => {
        const g = new THREE.BoxGeometry(alongX ? len : w, h, alongX ? w : len)
        g.translate(cx, cy + dy, cz)
        ribs.push(g)
      }
      part(0.19, 0.024, 0.19, 0.088) // top flange (against the ceiling)
      part(0.19, 0.024, 0.19, -0.088) // bottom flange
      part(0.024, 0.152, 0.024, 0)
      const n = Math.floor(len / 0.13)
      for (let k = 0; k < n; k++) {
        const t = -len / 2 + (k + 0.5) * (len / n)
        for (const side of [-0.07, 0.07]) {
          const r = new THREE.SphereGeometry(0.0125, 6, 4)
          r.translate(alongX ? cx + t : cx + side, cy - 0.101, alongX ? cz + side : cz + t)
          rivets.push(r)
        }
      }
    }
    for (const z of [zA - 0.7, zA - 2.2, zA - 3.7]) beam(0, yc(z) - 0.1, z, 2 * W - 0.04, true)
    beam(0, yB + cl - 0.1, zB - 0.7, 2 * W - 0.04, true)
    beam(0, yB + cl - 0.1, zB - 1.9, 2 * W - 0.04, true)
    for (const x of [2.2, 3.5, 4.8]) beam(x, yB + cl - 0.1, (zB + zL) / 2, S.LAND - 2 * cv, false)
    beam(0, cl - 0.1, zT - 0.55, 2 * W - 0.04, true)
    add(mergeAll(ribs), ribM)
    add(mergeAll(rivets), rivetM)
    return items
  }, [hm])
  const lampSpots = useMemo(() => {
    const zA = STAIR_TOP_Z
    const zB = STAIR_BOT_Z
    const zL = zB - S.LAND
    const yB = FLOOR_BOT
    const cl = S.CEIL
    const drop = 0.34
    return [
      [0, cl - drop, END_Z - 0.55],
      [0, cl - ((zA - (zA - 1.45)) / S.T) * S.R - drop, zA - 1.45],
      [0, cl - ((zA - (zA - 2.95)) / S.T) * S.R - drop, zA - 2.95],
      [0, yB + cl - drop, zB - 1.3],
      [1.6, yB + cl - drop, (zB + zL) / 2],
      [3.3, yB + cl - drop, (zB + zL) / 2],
    ]
  }, [])
  const sign = useMemo(() => new THREE.MeshBasicMaterial({ map: plaqueTexture(), color: '#d0d0d0' }), [])
  return (
    <group>
      {g.map(([geo, m], i) => (
        <mesh key={i} geometry={geo} material={m} />
      ))}
      {/* the entrance sign over the first steps, with its light box */}
      <mesh position={[0, 2.62, STAIR_TOP_Z + 0.55]} rotation={[0, Math.PI, 0]} material={sign}>
        <planeGeometry args={[1.8, 0.6]} />
      </mesh>
      <PosterWall />
      <Signs />
      {lampSpots.map((p, i) => (
        <Pendant key={i} p={p} />
      ))}
      {/* warm light along the way: the top, mid flight, the landing and the corridor */}
      <pointLight position={[0, 2.5, END_Z - 0.8]} color="#ffdcaa" intensity={1.1} distance={6} decay={2} />
      <pointLight position={[0, 1.2, (STAIR_TOP_Z + STAIR_BOT_Z) / 2]} color="#ffdcaa" intensity={1.0} distance={6} decay={2} />
      <pointLight position={[0, FLOOR_BOT + 2.3, LAND_Z]} color="#ffdcaa" intensity={1.1} distance={7} decay={2} />
      <pointLight position={[2.6, FLOOR_BOT + 2.3, LAND_Z]} color="#ffe2b0" intensity={1.3} distance={7} decay={2} />
    </group>
  )
}


// An antique opal-glass pendant: iron ceiling rose, rod, brass gallery, frosted globe round a bright filament
function Pendant({ p }) {
  const [x, y, z] = p
  const m = useMemo(
    () => ({
      iron: new THREE.MeshStandardMaterial({ color: '#1d1b18', metalness: 0.7, roughness: 0.5 }),
      brass: new THREE.MeshStandardMaterial({ color: '#c9a04c', metalness: 1, roughness: 0.28 }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#ffe8c0', emissive: '#ffcf86', emissiveIntensity: 0.5, roughness: 0.3, transparent: true, opacity: 0.86, clearcoat: 1, clearcoatRoughness: 0.1 }),
      core: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 2.6, 1.8) }),
    }),
    []
  )
  const r = 0.17
  return (
    <group position={[x, y, z]}>
      <mesh position={[0, 0.3, 0]} material={m.iron}>
        <cylinderGeometry args={[0.07, 0.09, 0.04, 20]} />
      </mesh>
      <mesh position={[0, 0.15, 0]} material={m.iron}>
        <cylinderGeometry args={[0.009, 0.009, 0.3, 8]} />
      </mesh>
      <mesh position={[0, r + 0.02, 0]} material={m.brass}>
        <cylinderGeometry args={[0.05, 0.065, 0.06, 20]} />
      </mesh>
      <mesh position={[0, 0, 0]} material={m.glass}>
        <sphereGeometry args={[r, 32, 20]} />
      </mesh>
      <mesh material={m.core}>
        <sphereGeometry args={[0.05, 14, 10]} />
      </mesh>
      <mesh position={[0, -r + 0.01, 0]} material={m.brass}>
        <cylinderGeometry args={[0.03, 0.02, 0.03, 14]} />
      </mesh>
    </group>
  )
}


// ---- period signage: enamel plates and a mosaic name tablet ----------------------------------------------------------
function enamelTexture(text, arrow, w = 1024, h = 256) {
  return canvasTexture(w, h, (c) => {
    c.fillStyle = '#0d2a52'
    c.fillRect(0, 0, w, h)
    const g = c.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, 'rgba(255,255,255,0.10)')
    g.addColorStop(0.5, 'rgba(255,255,255,0)')
    g.addColorStop(1, 'rgba(0,0,0,0.18)')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    c.strokeStyle = '#f3efe4'
    c.lineWidth = 10
    c.strokeRect(16, 16, w - 32, h - 32)
    c.lineWidth = 3
    c.strokeRect(34, 34, w - 68, h - 68)
    c.fillStyle = '#f3efe4'
    c.font = '700 104px "Helvetica Neue", Arial, sans-serif'
    c.textBaseline = 'middle'
    c.textAlign = arrow ? 'left' : 'center'
    c.fillText(text, arrow ? 80 : w / 2, h / 2 + 6)
    if (arrow) {
      c.beginPath()
      const ax = w - 140
      c.moveTo(ax - 80, h / 2 - 16)
      c.lineTo(ax + 10, h / 2 - 16)
      c.lineTo(ax + 10, h / 2 - 54)
      c.lineTo(ax + 100, h / 2)
      c.lineTo(ax + 10, h / 2 + 54)
      c.lineTo(ax + 10, h / 2 + 16)
      c.lineTo(ax - 80, h / 2 + 16)
      c.closePath()
      c.fill()
    }
    // chipped corners and edge wear, where the enamel has flaked down to the iron
    const r = rng(77)
    c.fillStyle = '#3b3733'
    for (let i = 0; i < 26; i++) {
      const e = r()
      const x = e < 0.5 ? r() * w : r() < 0.5 ? r() * 14 : w - r() * 14
      const y = e < 0.5 ? (r() < 0.5 ? r() * 10 : h - r() * 10) : r() * h
      c.fillRect(x, y, 2 + r() * 6, 2 + r() * 5)
    }
    speckle(c, w, h, 2600, 0.07, true)
  })
}

function mosaicTexture() {
  const w = 1536
  const h = 288
  return canvasTexture(w, h, (c) => {
    const r = rng(9)
    const tile = 6
    // a tablet painted on a hidden canvas, then redrawn as small square tesserae
    const src = document.createElement('canvas')
    src.width = w / tile
    src.height = h / tile
    const sc = src.getContext('2d')
    sc.fillStyle = '#10382c'
    sc.fillRect(0, 0, src.width, src.height)
    sc.strokeStyle = '#d9c58a'
    sc.lineWidth = 3
    sc.strokeRect(5, 5, src.width - 10, src.height - 10)
    sc.lineWidth = 1
    sc.strokeRect(11, 11, src.width - 22, src.height - 22)
    drawGlyph(sc, src.width / 2, src.height / 2, 36, '#efe6cc')
    sc.fillStyle = '#d9c58a'
    for (const sx of [-1, 1]) {
      sc.fillRect(src.width / 2 + sx * 36 - (sx < 0 ? 62 : 0), src.height / 2 - 1, 62, 2)
      sc.fillRect(src.width / 2 + sx * 36 - (sx < 0 ? 62 : 0), src.height / 2 - 7, 62, 1)
      sc.fillRect(src.width / 2 + sx * 36 - (sx < 0 ? 62 : 0), src.height / 2 + 6, 62, 1)
    }
    const d = sc.getImageData(0, 0, src.width, src.height).data
    c.fillStyle = '#6c6a5c'
    c.fillRect(0, 0, w, h)
    for (let y = 0; y < src.height; y++)
      for (let x = 0; x < src.width; x++) {
        const i = (y * src.width + x) * 4
        const k = 0.86 + r() * 0.24
        c.fillStyle = `rgb(${Math.min(255, d[i] * k)},${Math.min(255, d[i + 1] * k)},${Math.min(255, d[i + 2] * k)})`
        c.fillRect(x * tile + 0.8, y * tile + 0.8, tile - 1.6, tile - 1.6)
      }
    speckle(c, w, h, 3000, 0.06, false)
  })
}

function Signs() {
  const m = useMemo(() => {
    const mk = (tex) => new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.25, emissive: new THREE.Color('#ffffff'), emissiveMap: tex, emissiveIntensity: 0.05 })
    return {
      platform: mk(enamelTexture('PLATFORM', true)),
      steps: mk(enamelTexture('MIND THE STEPS', false)),
      out: mk(enamelTexture('WAY OUT', true)),
      mosaic: new THREE.MeshStandardMaterial({ map: mosaicTexture(), roughness: 0.3, metalness: 0.02 }),
      rim: new THREE.MeshStandardMaterial({ color: '#1d1b18', metalness: 0.7, roughness: 0.5 }),
      rivet: new THREE.MeshStandardMaterial({ color: '#c9a04c', metalness: 1, roughness: 0.3 }),
    }
  }, [])
  const zB = STAIR_BOT_Z
  const zL = zB - S.LAND
  const yB = FLOOR_BOT
  const plate = (mat, w, h, x, y, z, ry) => (
    <group position={[x, y, z]} rotation={[0, ry, 0]}>
      <mesh position={[0, 0, 0.011]} material={m.rim}>
        <boxGeometry args={[w + 0.02, h + 0.02, 0.022]} />
      </mesh>
      <mesh position={[0, 0, 0.0225]} material={mat}>
        <planeGeometry args={[w, h]} />
      </mesh>
      {[-1, 1].map((a) => [-1, 1].map((b) => (
        <mesh key={a + '' + b} position={[a * (w / 2 - 0.02), b * (h / 2 - 0.02), 0.025]} material={m.rivet}>
          <sphereGeometry args={[0.007, 8, 6]} />
        </mesh>
      )))}
    </group>
  )
  return (
    <group>
      {/* the tablet on the wall you meet at the foot of the stairs */}
      <group position={[0, yB + 3.07, zL + 0.004]}>
        <mesh position={[0, 0, 0.007]} material={m.rim}>
          <boxGeometry args={[2.1, 0.4, 0.014]} />
        </mesh>
        <mesh position={[0, 0, 0.0145]} material={m.mosaic}>
          <planeGeometry args={[2.06, 0.386]} />
        </mesh>
      </group>
      {plate(m.platform, 0.9, 0.225, 3.1, yB + 2.86, zL + 0.004, 0)}
      {plate(m.steps, 0.7, 0.175, -S.W + 0.004, yB + 2.72, zB - S.LAND / 2, Math.PI / 2)}
      {plate(m.out, 0.9, 0.225, 1.95, STAIRS.CEIL - 0.9, STAIR_TOP_Z + 0.02, Math.PI)}
    </group>
  )
}

// ---- A4 poster frames -------------------------------------------------------------------------------------------
// Real A4 (210 x 297 mm) posters under glass, in slim aged-brass frames with a cream mat: 0.26 x 0.347 m opening,
// 0.304 x 0.391 m outside. All instanced: one frame mesh, one mat, one glass, one poster mesh per picture.
// A4 proportion (1 : 1.414), scaled up 2.67x so the posters read from the stairs: 0.56 x 0.792 m, in a 0.73 x 0.962 m frame
const A4 = { w: 0.56, h: 0.792 }
const FR = { ow: 0.73, oh: 0.962, bar: 0.034, d: 0.04 }

function placeholderPoster(i) {
  const pal = [
    ['#0f1a2b', '#e8b04a'],
    ['#1b1424', '#d86a5a'],
    ['#10231f', '#7fd1a8'],
    ['#231a10', '#e2a05a'],
    ['#121a30', '#79a8ff'],
    ['#241218', '#f0c4a0'],
    ['#14201a', '#c8d96a'],
    ['#1a1a1c', '#e6e0d0'],
  ][i % 8]
  return canvasTexture(630, 891, (c, w, h) => {
    const r = rng(40 + i)
    const g = c.createLinearGradient(0, 0, w, h)
    g.addColorStop(0, pal[0])
    g.addColorStop(1, '#07090d')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    c.fillStyle = pal[1]
    c.fillRect(48, 52, 90, 8)
    c.font = '600 22px Georgia, serif'
    c.fillText(`CASE STUDY  0${(i % 8) + 1}`, 48, 98)
    c.fillStyle = '#f2eee4'
    c.font = '700 86px Georgia, serif'
    const t = ['', 'Design\nSystem', 'Onboarding', 'Dashboard', 'Research', 'Handoff', 'Search', 'Mobile'][i % 8].split('\n')
    if (i % 8 === 0) drawGlyph(c, 44 + 80, 270, 160, '#f2eee4')
    else t.forEach((l, k) => c.fillText(l, 44, 220 + k * 92))
    // a mock interface block
    c.fillStyle = 'rgba(255,255,255,0.06)'
    c.fillRect(48, 400, w - 96, 300)
    for (let k = 0; k < 5; k++) {
      c.fillStyle = k === 1 ? pal[1] : 'rgba(255,255,255,0.14)'
      c.fillRect(70, 430 + k * 52, (w - 140) * (0.4 + r() * 0.55), 22)
    }
    c.fillStyle = 'rgba(255,255,255,0.55)'
    c.font = '500 20px Helvetica, Arial, sans-serif'
    c.fillText('Romeet Chatterjee · UI / UX', 48, h - 64)
    speckle(c, w, h, 3000, 0.05, true)
  })
}

function usePosterTextures(n) {
  return useMemo(() => {
    const list = []
    const count = Math.max(n, POSTER_URLS.length)
    for (let i = 0; i < count; i++) list.push(placeholderPoster(i))
    // real posters replace the placeholders as they load
    POSTER_URLS.forEach((u, i) => {
      new THREE.TextureLoader().load(BASE + u, (t) => {
        t.colorSpace = THREE.SRGBColorSpace
        t.anisotropy = 8
        list[i].image = t.image
        list[i].needsUpdate = true
      })
    })
    return list
  }, [n])
}

function frameMatrix(fr, dz) {
  return new THREE.Matrix4()
    .makeTranslation(fr.x, fr.y, fr.z)
    .multiply(new THREE.Matrix4().makeRotationY(fr.ry))
    .multiply(new THREE.Matrix4().makeRotationZ(fr.tilt || 0))
    .multiply(new THREE.Matrix4().makeTranslation(0, 0, dz))
}

function PosterWall() {
  const { frames, N } = useMemo(() => {
    const W = S.W
    const zA = STAIR_TOP_Z
    const zB = STAIR_BOT_Z
    const zL = zB - S.LAND
    const yB = FLOOR_BOT
    const line = (z) => (z >= zA ? 0 : z <= zB ? yB : -((zA - z) / S.T) * S.R)
    const out = []
    const on = (x, y, z, ry, tilt = 0) => out.push({ x, y, z, ry, tilt })
    for (const sd of [-1, 1]) {
      const x = sd * (W - 0.006)
      const ry = sd > 0 ? -Math.PI / 2 : Math.PI / 2
      for (let k = 0; k < 4; k++) {
        const z = zA - 0.75 - k * 1.0
        on(x, line(z) + 2.1, z, ry, 0) // four down each side of the flight: each hangs plumb from its own hook, stepped up the slope
      }
    }
    for (let j = 0; j < 4; j++) on(1.29 + 0.98 * (j + 0.5), yB + 1.95, zL + 0.006, 0) // four between the pilasters of the corridor wall
    return { frames: out, N: out.length }
  }, [])
  const tex = usePosterTextures(8)
  const parts = useMemo(() => {
    const bars = []
    const bx = (w, h, x, y) => {
      const b = new THREE.BoxGeometry(w, h, FR.d)
      b.translate(x, y, FR.d / 2)
      bars.push(b)
    }
    const { ow, oh, bar } = FR
    bx(ow, bar, 0, oh / 2 - bar / 2)
    bx(ow, bar, 0, -oh / 2 + bar / 2)
    bx(bar, oh - 2 * bar, ow / 2 - bar / 2, 0)
    bx(bar, oh - 2 * bar, -ow / 2 + bar / 2, 0)
    // a thin inner lip
    bx(ow - 2 * bar + 0.008, 0.005, 0, (oh - 2 * bar) / 2)
    bx(ow - 2 * bar + 0.008, 0.005, 0, -(oh - 2 * bar) / 2)
    // a brass picture hook above the frame and the two lengths of chain that carry it
    const hookY = oh / 2 + 0.2
    const chain = (x0, y0) => {
      const a = new THREE.Vector3(x0, y0, 0.012)
      const b = new THREE.Vector3(0, hookY, 0.012)
      const d = b.clone().sub(a)
      const g = new THREE.CylinderGeometry(0.0022, 0.0022, d.length(), 6)
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()))
      const m = a.clone().add(b).multiplyScalar(0.5)
      g.translate(m.x, m.y, m.z)
      bars.push(g)
    }
    chain(-ow / 2 + 0.08, oh / 2 - 0.03)
    chain(ow / 2 - 0.08, oh / 2 - 0.03)
    const hook = new THREE.SphereGeometry(0.014, 10, 8)
    hook.translate(0, hookY, 0.012)
    bars.push(hook)
    const hookStem = new THREE.CylinderGeometry(0.005, 0.005, 0.03, 8)
    hookStem.rotateX(Math.PI / 2)
    hookStem.translate(0, hookY, 0.006)
    bars.push(hookStem)
    const frame = mergeAll(bars)
    // the contact shadow the frame throws on the wall (light from the room, above)
    const shadowTex = canvasTexture(256, 320, (c, w, h) => {
      c.shadowColor = 'rgba(0,0,0,0.95)'
      c.shadowBlur = 26
      c.shadowOffsetX = 1000
      c.fillStyle = '#000'
      c.fillRect(48 - 1000, 60 - 1000 * 0, w - 96, h - 120)
    })
    const shadow = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.6, depthWrite: false, color: '#000000' })
    const iw = ow - 2 * bar
    const ih = oh - 2 * bar
    const mat = new THREE.MeshStandardMaterial({ color: '#d8cfba', roughness: 0.92 })
    const back = new THREE.MeshStandardMaterial({ color: '#15110d', roughness: 0.9 })
    const brass = new THREE.MeshStandardMaterial({ color: '#8f6c32', metalness: 0.92, roughness: 0.38, envMapIntensity: 1.5 })
    const glass = new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.06, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.9, depthWrite: false })
    return { frame, iw, ih, mat, back, brass, glass, shadow }
  }, [])
  const meshes = useMemo(() => {
    const place = (im, f, dz) => {
      frames.forEach((fr, i) => {
        im.setMatrixAt(i, frameMatrix(fr, dz))
      })
      im.instanceMatrix.needsUpdate = true
      return im
    }
    const plane = (w, h) => new THREE.PlaneGeometry(w, h)
    const mk = (geo, mt, dz) => place(new THREE.InstancedMesh(geo, mt, N), null, dz)
    const list = [
      mk(new THREE.PlaneGeometry(FR.ow + 0.22, FR.oh + 0.26).translate(0, -0.05, 0), parts.shadow, 0.0012),
      mk(parts.frame, parts.brass, 0),
      mk(plane(parts.iw, parts.ih), parts.back, 0.003),
      mk(plane(parts.iw, parts.ih), parts.mat, 0.006),
      mk(plane(parts.iw, parts.ih), parts.glass, FR.d - 0.004),
    ]
    list[4].renderOrder = 5
    // one instanced plane per picture so each frame can hold its own poster
    tex.forEach((t, k) => {
      const idx = frames.map((_, i) => i).filter((i) => i % tex.length === k)
      if (!idx.length) return
      const im = new THREE.InstancedMesh(plane(A4.w, A4.h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }), idx.length)
      idx.forEach((fi, j) => {
        const fr = frames[fi]
        im.setMatrixAt(j, frameMatrix(fr, 0.009))
      })
      im.instanceMatrix.needsUpdate = true
      list.push(im)
    })
    list.forEach((m) => (m.frustumCulled = false))
    return list
  }, [frames, parts, tex, N])
  return (
    <group>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </group>
  )
}

function mergeAll(list) {
  // plain concat of non-indexed copies (keeps imports small): positions / normals / uvs
  const geos = list.map((g) => (g.index ? g.toNonIndexed() : g))
  const n = geos.reduce((a, g) => a + g.attributes.position.count, 0)
  const pos = new Float32Array(n * 3)
  const nor = new Float32Array(n * 3)
  const uv = new Float32Array(n * 2)
  let o = 0
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3)
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3)
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2)
    o += g.attributes.position.count
  }
  const m = new THREE.BufferGeometry()
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  m.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  m.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return m
}
