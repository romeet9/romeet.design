import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { rng } from './rand'
import { DESK_Y, SCREEN } from './islandPath'
import { useShowScreen } from './MonitorScreen'

// The desk set-up of the sky island, after the reference photo: a terracotta table on rectangular-tube loop legs, a
// black Chandigarh-style armchair with cane seat and back, two monitors (one on), a green keyboard with grey keycaps on
// a felt mat, a trackpad, a closed laptop, a phone, a mug, loose keycaps and switches, a sage side table with a pen cup,
// and a black floor lamp. Everything is procedural (lathes, rounded boxes, canvas textures): no assets to download.

const FLOOR = 0.07 // top of the oak deck
const U = 0.019 //   one keyboard unit

// ---- the desk's footprint (world x / z) ----
export const DESK = { x0: -1.45, x1: 0.3, d: 0.78, zc: -0.05 }

const rb = (w, h, d, r = 0.004, s = 3) =>
  new RoundedBoxGeometry(w, h, d, s, Math.max(0.0005, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)))

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 8
  return t
}

// ---- procedural surface detail: tileable value noise -> bump / roughness / colour maps ----
const sm = (t) => t * t * (3 - 2 * t)
function vn(w, h, cx, cy, seed) {
  const r = rng(seed), g = new Float32Array(cx * cy)
  for (let i = 0; i < g.length; i++) g[i] = r()
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const fy = (y / h) * cy, iy = Math.floor(fy), ty = sm(fy - iy), y0 = iy % cy, y1 = (iy + 1) % cy
    for (let x = 0; x < w; x++) {
      const fx = (x / w) * cx, ix = Math.floor(fx), tx = sm(fx - ix), x0 = ix % cx, x1 = (ix + 1) % cx
      const a = g[y0 * cx + x0], b = g[y0 * cx + x1], c = g[y1 * cx + x0], d = g[y1 * cx + x1]
      out[y * w + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty
    }
  }
  return out
}
function fbm(w, h, seed, oct) {
  const out = new Float32Array(w * h)
  let tot = 0
  oct.forEach(([cx, cy, a], i) => { const n = vn(w, h, cx, cy, seed + i * 17); for (let k = 0; k < out.length; k++) out[k] += n[k] * a; tot += a })
  for (let k = 0; k < out.length; k++) out[k] /= tot
  return out
}
function fieldTex(w, h, fn, srgb = false) {
  return canvasTex(w, h, (g) => {
    const im = g.createImageData(w, h)
    for (let k = 0; k < w * h; k++) { const c = fn(k); im.data[k * 4] = c[0]; im.data[k * 4 + 1] = c[1]; im.data[k * 4 + 2] = c[2]; im.data[k * 4 + 3] = 255 }
    g.putImageData(im, 0, 0)
  }, srgb)
}
const hexRGB = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]

// orange-peel of a sprayed / powder-coated surface (bump)
function peelTex(seed, k = 1) {
  const f = fbm(256, 256, seed, [[40 * k, 40 * k, 0.45], [96 * k, 96 * k, 0.35], [200, 200, 0.2]])
  return fieldTex(256, 256, (i) => { const v = Math.max(0, Math.min(255, 128 + (f[i] - 0.5) * 420)); return [v, v, v] })
}
// a surface's own colour with soft mottling and a few fine blemishes
function mottleTex(base, amp, seed, tint = [1, 1, 1]) {
  const [r, g, b] = hexRGB(base)
  const f = fbm(256, 256, seed, [[3, 3, 0.5], [8, 8, 0.35], [40, 40, 0.15]])
  return fieldTex(256, 256, (i) => { const m = 1 + (f[i] - 0.5) * amp; return [r * m * tint[0], g * m * tint[1], b * m * tint[2]] }, true)
}
// roughness varying between lo and hi (the map multiplies the material's roughness)
function roughTex(lo, hi, seed) {
  const f = fbm(256, 256, seed, [[4, 4, 0.5], [14, 14, 0.3], [70, 70, 0.2]])
  return fieldTex(256, 256, (i) => { const v = (lo + (hi - lo) * f[i]) * 255; return [v, v, v] })
}
// brushed metal: fine streaks along u (roughness and bump)
function brushedTex(seed, lo = 0.78, hi = 1.0) {
  const f = fbm(256, 256, seed, [[3, 150, 0.5], [6, 256, 0.5]])
  return fieldTex(256, 256, (i) => { const v = (lo + (hi - lo) * f[i]) * 255; return [v, v, v] })
}
// black ash: open pores and growth lines running along u
function ashTex(seed) {
  const f = fbm(256, 256, seed, [[5, 90, 0.45], [9, 200, 0.35], [24, 256, 0.2]])
  const bump = fieldTex(256, 256, (i) => { const v = 60 + f[i] * 150; return [v, v, v] })
  const colour = fieldTex(256, 256, (i) => { const m = 0.62 + f[i] * 0.95; return [31 * m, 28 * m, 25 * m] }, true)
  const rough = fieldTex(256, 256, (i) => { const v = (0.7 + 0.3 * f[i]) * 255; return [v, v, v] })
  return { bump, colour, rough }
}
// glazed ceramic: soft cloudy white with tiny iron specks
function glazeTex(base, seed) {
  const t = mottleTex(base, 0.07, seed)
  const g = t.image.getContext('2d'), r = rng(seed + 5)
  for (let i = 0; i < 260; i++) { g.fillStyle = r() < 0.7 ? 'rgba(92,70,52,0.5)' : 'rgba(255,255,255,0.35)'; g.fillRect(r() * 256, r() * 256, 1 + r() * 1.4, 1 + r() * 1.4) }
  t.needsUpdate = true
  return t
}
const rep = (t, x, y) => { t.repeat.set(x, y); return t }

// uvs in metres on the object's own axes (so grain keeps its scale on any bar or board); the grain runs along z
function metricUV(geo, k = 2, grainZ = false) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i))
    let u, v
    if (az >= ax && az >= ay) { u = p.getX(i); v = p.getY(i) }
    else if (ax >= ay) { u = p.getZ(i); v = p.getY(i) }
    else if (grainZ) { u = p.getZ(i); v = p.getX(i) }
    else { u = p.getX(i); v = p.getZ(i) }
    uv.setXY(i, u * k, v * k)
  }
  uv.needsUpdate = true
  return geo
}

// Viennese cane: an octagon open weave, honey strands over deep brown holes. 16 cells across.
const CANE_CELL = 0.0115
function caneTex() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#24160a'; g.fillRect(0, 0, w, h)
    g.lineCap = 'round'
    const st = 32
    const line = (x0, y0, x1, y1, wd, col) => { g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke() }
    const rr = rng(31)
    for (let i = -1; i <= w / st + 1; i++) { const p = i * st + st / 2; line(p, -8, p, h + 8, 7.5, '#a87a36'); line(-8, p, w + 8, p, 7.5, '#bd8d42') }
    for (let i = -h / st - 1; i <= w / st + 1; i++) {
      const o = i * st
      line(o, 0, o + h, h, 5.5, '#dcaa5d'); line(o, h, o + h, 0, 5.5, '#d3a057')
      line(o + 1, -1, o + h + 1, h - 1, 1.6, '#f1cf8e'); line(o + 1, h + 1, o + h + 1, 1, 1.6, '#eac586')
    }
    for (let i = 0; i < 90; i++) { const x = rr() * w, y = rr() * h, rad = 20 + rr() * 60; const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, rr() < 0.5 ? 'rgba(70,36,8,0.08)' : 'rgba(255,225,160,0.06)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2) }
  })
}

// a plane whose uv counts cane cells
function caneGeo(w, h) {
  const g = new THREE.PlaneGeometry(w, h)
  const uv = g.attributes.uv, k = 1 / (16 * CANE_CELL)
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * k, uv.getY(i) * h * k)
  return g
}

// the lit monitor: pale grey desktop with a thin orbit diagram and a yellow mode button
function screenTex() {
  return canvasTex(1280, 720, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h)
    gr.addColorStop(0, '#d2d6d8'); gr.addColorStop(1, '#bfc4c7')
    g.fillStyle = gr; g.fillRect(0, 0, w, h)
    g.strokeStyle = '#33363a'; g.fillStyle = '#33363a'
    g.lineWidth = 2
    g.beginPath(); g.moveTo(w * 0.2, h * 0.52); g.lineTo(w * 0.97, h * 0.52); g.stroke()
    g.lineWidth = 1.5
    for (const k of [1, 1.6, 2.3]) { g.beginPath(); g.ellipse(w * 0.3, h * 0.47, 36 * k, 30 * k, -0.3, 0, 7); g.stroke() }
    g.beginPath(); g.arc(w * 0.3, h * 0.47, 22, 0, 7); g.fillStyle = '#26282b'; g.fill()
    g.fillStyle = '#f2b81e'; g.beginPath(); g.arc(w * 0.455, h * 0.385, 38, 0, 7); g.fill()
    g.fillStyle = '#7a5a10'; g.font = '600 17px sans-serif'; g.textAlign = 'center'; g.fillText('MODE', w * 0.455, h * 0.385 + 6)
    g.fillStyle = '#4a4d51'; g.font = '400 13px sans-serif'; g.fillText('orbit 24 / 7', w * 0.455, h * 0.385 + 64)
    g.fillStyle = '#33363a'
    for (const [x, y, r] of [[0.31, 0.2, 3], [0.74, 0.26, 3], [0.33, 0.8, 3.5], [0.62, 0.86, 3], [0.8, 0.7, 3], [0.15, 0.62, 2.5], [0.88, 0.4, 2.5]]) { g.beginPath(); g.arc(w * x, h * y, r, 0, 7); g.fill() }
  })
}

// the felt desk mat: warm grey, a darker green-grey band, a printed orbit at the left
function matTex() {
  return canvasTex(2048, 1024, (g, w, h) => {
    const r = rng(77)
    g.fillStyle = '#b4b1a3'; g.fillRect(0, 0, w, h)
    const band = g.createLinearGradient(0, h * 0.78, 0, h)
    band.addColorStop(0, 'rgba(96,104,96,0)'); band.addColorStop(0.35, 'rgba(96,104,96,0.8)'); band.addColorStop(1, 'rgba(96,104,96,0.9)')
    g.fillStyle = band; g.fillRect(0, h * 0.78, w, h * 0.22)
    g.fillStyle = 'rgba(96,104,96,0.55)'; g.fillRect(w * 0.82, 0, w * 0.18, h)
    g.strokeStyle = 'rgba(244,242,232,0.8)'; g.lineWidth = 3
    g.beginPath(); g.arc(w * 0.085, h * 0.46, h * 0.26, 0, 7); g.stroke()
    g.beginPath(); g.arc(w * 0.085, h * 0.46, h * 0.34, 0, 7); g.stroke()
    g.beginPath(); g.arc(w * 0.085, h * 0.46, h * 0.05, 0, 7); g.fillStyle = 'rgba(244,242,232,0.9)'; g.fill()
    g.strokeStyle = 'rgba(244,242,232,0.55)'; g.lineWidth = 2
    g.strokeRect(w * 0.02, h * 0.04, w * 0.96, h * 0.92)
    for (let i = 0; i < 22000; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'; g.fillRect(r() * w, r() * h, 2, 2) }
  })
}

function lathe(pts, seg = 56) { return new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg) }

// a faint window reflection across dark glass: two soft diagonal bands
function sheenTex() {
  return canvasTex(512, 288, (g, w, h) => {
    g.clearRect(0, 0, w, h)
    const band = (x0, wd, a) => {
      const gr = g.createLinearGradient(x0 - wd, 0, x0 + wd, h)
      gr.addColorStop(0, 'rgba(210,225,245,0)'); gr.addColorStop(0.5, `rgba(210,225,245,${a})`); gr.addColorStop(1, 'rgba(210,225,245,0)')
      g.fillStyle = gr; g.fillRect(0, 0, w, h)
    }
    band(w * 0.35, w * 0.22, 0.07); band(w * 0.75, w * 0.1, 0.045)
    const v = g.createLinearGradient(0, 0, 0, h); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.5)')
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = v; g.fillRect(0, 0, w, h)
  })
}

function useMats() {
  return useMemo(() => {
    const ash = ashTex(41)
    const cane = caneTex()
    const mat = matTex()
    const screen = screenTex()
    const felt = fieldTex(256, 256, (i) => { const v = 128 + (Math.random() - 0.5) * 120; return [v, v, v] })
    const brushed = brushedTex(55)
    const peelFine = peelTex(7)
    const peelPaint = peelTex(9, 0.6)
    ash.bump.repeat.set(1, 1)
    return {
      terra: new THREE.MeshPhysicalMaterial({ map: mottleTex('#983a24', 0.12, 3), bumpMap: rep(peelPaint.clone(), 9, 9), bumpScale: 0.35, roughnessMap: rep(roughTex(0.7, 1, 6), 0.8, 0.8), roughness: 0.6, clearcoat: 0.1, clearcoatRoughness: 0.5 }),
      black: new THREE.MeshStandardMaterial({ map: ash.colour, bumpMap: ash.bump, bumpScale: 1.1, roughnessMap: ash.rough, roughness: 0.62 }),
      cane: new THREE.MeshStandardMaterial({ map: cane, bumpMap: cane, bumpScale: 2.0, roughness: 0.64, side: THREE.DoubleSide }),
      sage: new THREE.MeshPhysicalMaterial({ map: mottleTex('#cbd09c', 0.08, 12), bumpMap: rep(peelFine.clone(), 6, 6), bumpScale: 0.18, roughnessMap: roughTex(0.7, 1, 14), roughness: 0.58, clearcoat: 0.06, clearcoatRoughness: 0.5 }),
      lampBlack: new THREE.MeshPhysicalMaterial({ color: '#141415', bumpMap: rep(peelFine.clone(), 7, 7), bumpScale: 0.12, roughnessMap: roughTex(0.72, 1, 16), roughness: 0.5, clearcoat: 0.12, clearcoatRoughness: 0.5, side: THREE.DoubleSide }),
      lampInner: new THREE.MeshStandardMaterial({ color: '#efe6d3', roughness: 0.55, emissive: '#ffe2b0', emissiveIntensity: 0.12, side: THREE.DoubleSide }),
      sheen: new THREE.MeshBasicMaterial({ map: sheenTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      lampPole: new THREE.MeshPhysicalMaterial({ color: '#141415', roughness: 0.34, clearcoat: 0.35, clearcoatRoughness: 0.3 }),
      alu: new THREE.MeshStandardMaterial({ color: '#dddad5', roughnessMap: brushed, bumpMap: brushed, bumpScale: 0.35, roughness: 0.5, metalness: 0.62, envMapIntensity: 0.7 }),
      glassBlack: new THREE.MeshPhysicalMaterial({ color: '#0b0c0e', roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03 }),
      bezel: new THREE.MeshStandardMaterial({ color: '#070708', roughness: 0.3 }),
      screenOn: new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: screen, emissiveIntensity: 0.78, roughness: 0.18 }),
      kbCase: new THREE.MeshPhysicalMaterial({ color: '#76836c', bumpMap: rep(peelFine.clone(), 2, 2), bumpScale: 0.3, roughness: 0.46, metalness: 0.25, clearcoat: 0.25, clearcoatRoughness: 0.45 }),
      key: new THREE.MeshStandardMaterial({ color: '#ffffff', bumpMap: rep(peelFine.clone(), 1, 1), bumpScale: 0.6, roughnessMap: roughTex(0.8, 1, 18), roughness: 0.52 }),
      matTop: new THREE.MeshStandardMaterial({ map: mat, bumpMap: rep(felt, 70, 35), bumpScale: 1.4, roughness: 0.97 }),
      matSide: new THREE.MeshStandardMaterial({ color: '#6a706a', roughness: 0.95 }),
      keyBoard: new THREE.MeshPhysicalMaterial({ color: '#ffffff', bumpMap: rep(peelFine.clone(), 5, 5), bumpScale: 0.09, roughnessMap: roughTex(0.62, 0.86, 18), roughness: 0.5, clearcoat: 0.08, clearcoatRoughness: 0.55 }),
      ceramic: new THREE.MeshPhysicalMaterial({ map: glazeTex('#e9e4d8', 21), bumpMap: rep(peelFine.clone(), 3, 3), bumpScale: 0.25, roughness: 0.38, clearcoat: 0.45, clearcoatRoughness: 0.22 }),
      graphite: new THREE.MeshStandardMaterial({ color: '#2b2c2f', roughness: 0.38, metalness: 0.8 }),
      trackpad: new THREE.MeshPhysicalMaterial({ color: '#e0e2e3', roughnessMap: brushed, roughness: 0.4, metalness: 0.5, clearcoat: 0.4 }),
      rubber: new THREE.MeshStandardMaterial({ color: '#0d0d0e', roughness: 0.7 }),
      brass: new THREE.MeshStandardMaterial({ color: '#b08a45', roughnessMap: brushed, roughness: 0.4, metalness: 0.9 }),
    }
  }, [])
}

// a box between two points; w is the cross-section across the "up" side, t along it
function Bar({ a, b, w, t, mat, up = [0, 1, 0], r = 0.006 }) {
  const k = `${a}|${b}|${w}|${t}|${up}|${r}`
  const o = useMemo(() => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b)
    const m = new THREE.Matrix4().lookAt(A, B, new THREE.Vector3(...up))
    return { geo: metricUV(rb(w, t, A.distanceTo(B), r, 2), 2.5, true), pos: A.clone().add(B).multiplyScalar(0.5).toArray(), quat: new THREE.Quaternion().setFromRotationMatrix(m) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k])
  return <mesh geometry={o.geo} material={mat} position={o.pos} quaternion={o.quat} castShadow receiveShadow />
}

function Instances({ geo, mat, items }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color()
    items.forEach((it, i) => {
      e.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ'); q.setFromEuler(e)
      m.compose(p.set(...it.p), q, s.set(...it.s))
      ref.current.setMatrixAt(i, m)
      ref.current.setColorAt(i, c.set(it.c))
    })
    ref.current.instanceMatrix.needsUpdate = true
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true
  }, [items])
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} castShadow receiveShadow frustumCulled={false} />
}

// a keycap: a rounded, tapered block of unit size (scaled per key)
const keycapGeo = (() => {
  let g = null
  return () => {
    if (g) return g
    g = new RoundedBoxGeometry(1, 1, 1, 3, 0.14)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) { const k = THREE.MathUtils.lerp(1, 0.7, p.getY(i) + 0.5); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k) }
    g.computeVertexNormals()
    return g
  }
})()

// the keyboard's caps: a sharper bevel than the loose ones, so every edge catches a thin highlight
const boardCapGeo = (() => {
  let g = null
  return () => {
    if (g) return g
    g = new RoundedBoxGeometry(1, 1, 1, 4, 0.075)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) { const k = THREE.MathUtils.lerp(1, 0.76, p.getY(i) + 0.5); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k) }
    g.computeVertexNormals()
    return g
  }
})()

// ---------------------------------------------------------------- the table
function Desk({ M }) {
  const { x0, x1, d, zc } = DESK
  const W = x1 - x0, cx = (x0 + x1) / 2
  const top = useMemo(() => metricUV(rb(W, 0.028, d, 0.013, 4), 2), [W, d])
  const th = 0.028, q = 0.024
  const zf = zc + d / 2 - 0.07, zb = zc - d / 2 + 0.07
  const yTop = DESK_Y - th
  return (
    <group>
      <mesh geometry={top} material={M.terra} position={[cx, DESK_Y - th / 2, zc]} castShadow receiveShadow />
      {[x0 + 0.16, x1 - 0.16].map((x) => (
        <group key={x}>
          {/* two posts, a rail along the floor and a rail under the top: one rectangular loop per end */}
          {[zb, zf].map((z) => <Bar key={z} a={[x, FLOOR, z]} b={[x, yTop, z]} w={q} t={q} mat={M.terra} up={[0, 0, 1]} r={0.007} />)}
          <Bar a={[x, FLOOR + q / 2, zb - q / 2]} b={[x, FLOOR + q / 2, zf + q / 2 + 0.05]} w={q} t={q} mat={M.terra} r={0.007} />
          <Bar a={[x, yTop - q / 2, zb - q / 2]} b={[x, yTop - q / 2, zf + q / 2]} w={q} t={q} mat={M.terra} r={0.007} />
        </group>
      ))}
    </group>
  )
}

// ---------------------------------------------------------------- the chair (faces -z, local origin on the deck)
function Chair({ M, position }) {
  const seat = useMemo(() => caneGeo(0.4, 0.38), [])
  const back = useMemo(() => caneGeo(0.43, 0.27), [])
  const arm = (s) => (
    <group key={s}>
      {/* V legs */}
      <Bar a={[s * 0.27, 0.58, -0.02]} b={[s * 0.29, 0, -0.3]} w={0.036} t={0.05} mat={M.black} />
      <Bar a={[s * 0.27, 0.58, -0.02]} b={[s * 0.29, 0, 0.3]} w={0.036} t={0.05} mat={M.black} />
      {/* the arm, long and flat, running back into the back stile */}
      <Bar a={[s * 0.27, 0.61, -0.31]} b={[s * 0.27, 0.62, 0.22]} w={0.058} t={0.024} mat={M.black} />
      {/* seat side rail */}
      <Bar a={[s * 0.25, 0.43, -0.24]} b={[s * 0.25, 0.43, 0.24]} w={0.04} t={0.05} mat={M.black} />
      {/* back stile */}
      <Bar a={[s * 0.235, 0.43, 0.2]} b={[s * 0.235, 0.9, 0.285]} w={0.034} t={0.032} mat={M.black} up={[0, 0, 1]} />
    </group>
  )
  return (
    <group position={position}>
      {arm(-1)}{arm(1)}
      {/* seat: front and rear rails round a cane panel */}
      <Bar a={[-0.25, 0.43, -0.235]} b={[0.25, 0.43, -0.235]} w={0.045} t={0.05} mat={M.black} />
      <Bar a={[-0.25, 0.43, 0.235]} b={[0.25, 0.43, 0.235]} w={0.045} t={0.05} mat={M.black} />
      <mesh geometry={seat} material={M.cane} position={[0, 0.428, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow />
      {/* stretcher between the leg frames */}
      <Bar a={[-0.28, 0.3, -0.02]} b={[0.28, 0.3, -0.02]} w={0.03} t={0.03} mat={M.black} />
      {/* back: cane panel in a frame, a deep top rail, a low rail */}
      <Bar a={[-0.29, 0.875, 0.282]} b={[0.29, 0.875, 0.282]} w={0.036} t={0.085} mat={M.black} />
      <Bar a={[-0.235, 0.53, 0.222]} b={[0.235, 0.53, 0.222]} w={0.03} t={0.045} mat={M.black} />
      <mesh geometry={back} material={M.cane} position={[0, 0.69, 0.252]} rotation={[0.17, 0, 0]} receiveShadow />
    </group>
  )
}

// ---------------------------------------------------------------- the side table and the pen cup
function SideTable({ M, position }) {
  const o = useMemo(() => ({
    top: lathe([[0, 0.5], [0.246, 0.5], [0.258, 0.503], [0.262, 0.511], [0.258, 0.519], [0.246, 0.522], [0, 0.522]], 64),
    stem: lathe([[0.02, 0.03], [0.02, 0.15], [0.017, 0.3], [0.017, 0.5]], 24),
    base: lathe([[0, 0], [0.17, 0], [0.19, 0.004], [0.194, 0.012], [0.186, 0.02], [0.14, 0.024], [0.07, 0.034], [0.034, 0.05], [0.02, 0.07], [0, 0.07]], 64),
    cup: lathe([[0, 0], [0.036, 0], [0.04, 0.004], [0.04, 0.1], [0.0415, 0.103], [0.039, 0.105], [0.0365, 0.1], [0.0365, 0.008], [0, 0.007]], 40),
    tray: lathe([[0, 0], [0.04, 0], [0.043, 0.002], [0.043, 0.006], [0.04, 0.008], [0, 0.008]], 32),
  }), [])
  const pen = (a, b, r, col, key) => <Bar key={key} a={a} b={b} w={r} t={r} mat={col} r={r / 2.2} />
  return (
    <group position={position}>
      <mesh geometry={o.base} material={M.sage} castShadow receiveShadow />
      <mesh geometry={o.stem} material={M.sage} castShadow receiveShadow />
      <mesh geometry={o.top} material={M.sage} castShadow receiveShadow />
      {/* the pen cup, with pens and a brush */}
      <group position={[0.02, 0.522, 0.03]}>
        <mesh geometry={o.cup} material={M.sage} castShadow receiveShadow />
        {pen([0, 0.02, 0], [-0.016, 0.17, 0.01], 0.008, M.rubber, 'p1')}
        {pen([0.01, 0.02, 0], [0.034, 0.15, -0.012], 0.008, M.graphite, 'p2')}
        {pen([0.005, 0.02, 0.012], [0.02, 0.16, 0.034], 0.007, M.rubber, 'p3')}
        {pen([-0.008, 0.02, -0.01], [-0.034, 0.145, -0.02], 0.007, M.brass, 'p4')}
      </group>
      {/* a small round tray on a thin stalk behind the cup */}
      <Bar a={[-0.06, 0.522, -0.1]} b={[-0.06, 0.66, -0.1]} w={0.007} t={0.007} mat={M.sage} up={[0, 0, 1]} r={0.003} />
      <mesh geometry={o.tray} material={M.sage} position={[-0.06, 0.66, -0.1]} castShadow />
    </group>
  )
}

// ---------------------------------------------------------------- the floor lamp (arm reaches toward -x)
function FloorLamp({ M, position }) {
  const o = useMemo(() => {
    const R = 0.14, y0 = 1.34, pts = [new THREE.Vector3(0, 0.02, 0), new THREE.Vector3(0, 0.7, 0), new THREE.Vector3(0, y0, 0)]
    for (let i = 1; i <= 14; i++) { const f = (i / 14) * (105 * Math.PI) / 180; pts.push(new THREE.Vector3(-R + R * Math.cos(f), y0 + R * Math.sin(f), 0)) }
    const last = pts[pts.length - 1]
    pts.push(new THREE.Vector3(last.x - 0.1, last.y - 0.027, 0))
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
    const end = pts[pts.length - 1]
    return {
      pole: new THREE.TubeGeometry(curve, 120, 0.0085, 10),
      end,
      base: lathe([[0, 0], [0.19, 0], [0.202, 0.004], [0.205, 0.011], [0.198, 0.017], [0.04, 0.02], [0.012, 0.03], [0, 0.03]], 64),
      hood: lathe([[0, 0], [0.024, 0], [0.026, -0.028], [0.046, -0.032], [0.049, -0.062], [0.056, -0.068], [0.118, -0.168], [0.12, -0.18], [0.115, -0.182]], 56),
      liner: lathe([[0, -0.001], [0.021, -0.001], [0.023, -0.029], [0.042, -0.033], [0.045, -0.062], [0.052, -0.069], [0.114, -0.167], [0.116, -0.178]], 56),
      bead: new THREE.TorusGeometry(0.1185, 0.0028, 8, 56),
      ring: new THREE.TorusGeometry(0.026, 0.0022, 8, 28),
      cable: new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.19, 0.005, -0.02), new THREE.Vector3(0.3, 0.004, -0.16), new THREE.Vector3(0.22, 0.004, -0.38), new THREE.Vector3(0.05, 0.004, -0.62)]), 40, 0.0035, 6),
    }
  }, [])
  return (
    <group position={position}>
      <mesh geometry={o.base} material={M.lampBlack} castShadow receiveShadow />
      <mesh geometry={o.pole} material={M.lampPole} castShadow />
      <group position={o.end.toArray()} rotation={[0, 0, -0.78]}>
        <mesh geometry={o.hood} material={M.lampBlack} castShadow receiveShadow />
        <mesh geometry={o.liner} material={M.lampInner} />
        <mesh geometry={o.bead} material={M.lampBlack} position={[0, -0.181, 0]} rotation={[Math.PI / 2, 0, 0]} />
        <mesh position={[0, -0.14, 0]}><sphereGeometry args={[0.032, 20, 14]} /><meshStandardMaterial color="#efe8d6" roughness={0.5} emissive="#ffe9bf" emissiveIntensity={0.25} /></mesh>
      </group>
      <mesh geometry={o.ring} material={M.lampBlack} position={[o.end.x + 0.085, o.end.y + 0.05, 0]} rotation={[0, Math.PI / 2, 0.5]} />
      <mesh geometry={o.cable} material={M.rubber} />
    </group>
  )
}

// ---------------------------------------------------------------- monitors
function Monitor({ M, position, yaw, on }) {
  const o = useMemo(() => ({
    body: rb(0.625, 0.38, 0.026, 0.01, 3),
    foot: rb(0.2, 0.012, 0.17, 0.01, 3),
    frame: new THREE.PlaneGeometry(0.617, 0.372),
    screen: new THREE.PlaneGeometry(0.598, 0.336),
  }), [])
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <mesh geometry={o.foot} material={M.alu} position={[0, 0.006, 0.03]} castShadow receiveShadow />
      <Bar a={[0, 0.012, -0.03]} b={[0, 0.27, -0.07]} w={0.1} t={0.013} mat={M.alu} up={[0, 0, 1]} r={0.005} />
      <group position={[0, 0.3, -0.06]} rotation={[-0.1, 0, 0]}>
        <mesh geometry={o.body} material={M.alu} castShadow receiveShadow />
        <mesh geometry={o.frame} material={M.bezel} position={[0, 0, 0.01305]} />
        <mesh geometry={o.screen} material={on ? M.screenOn : M.glassBlack} position={[0, 0, 0.0134]} />
        <mesh geometry={o.screen} material={M.sheen} position={[0, 0, 0.0137]} />
      </group>
    </group>
  )
}

// ---------------------------------------------------------------- keyboard (tenkeyless, 87 keys), keycaps instanced
function keyLayout() {
  const keys = []
  const add = (row, x, w, c = 'a', l = '') => keys.push({ row, x, w, c, l })
  add(0, 0, 1, 'k', 'esc')
  ;[2, 6.5, 11].forEach((x0, g) => { for (let i = 0; i < 4; i++) add(0, x0 + i, 1, 'm', 'F' + (g * 4 + i + 1)) })
  '1234567890-='.split('').forEach((ch, i) => add(1, i, 1, 'a', ch)); add(1, 13, 2, 'm', 'bksp')
  add(2, 0, 1.5, 'm', 'tab'); 'QWERTYUIOP[]'.split('').forEach((ch, i) => add(2, 1.5 + i, 1, 'a', ch)); add(2, 13.5, 1.5, 'a', '\\')
  add(3, 0, 1.75, 'm', 'caps'); "ASDFGHJKL;'".split('').forEach((ch, i) => add(3, 1.75 + i, 1, 'a', ch)); add(3, 12.75, 2.25, 'k', 'return')
  add(4, 0, 2.25, 'm', 'shift'); 'ZXCVBNM,./'.split('').forEach((ch, i) => add(4, 2.25 + i, 1, 'a', ch)); add(4, 12.25, 2.75, 'm', 'shift')
  add(5, 0, 1.25, 'm', 'ctrl'); add(5, 1.25, 1.25, 'm', 'opt'); add(5, 2.5, 1.25, 'm', 'cmd'); add(5, 3.75, 6.25, 'a', '')
  add(5, 10, 1.25, 'm', 'cmd'); add(5, 11.25, 1.25, 'm', 'opt'); add(5, 12.5, 1.25, 'm', 'fn'); add(5, 13.75, 1.25, 'm', 'ctrl')
  ;['prt', 'scr', 'pau'].forEach((l, i) => add(0, 15.25 + i, 1, 'm', l))
  ;['ins', 'home', 'pgup'].forEach((l, i) => add(1, 15.25 + i, 1, 'm', l))
  ;['del', 'end', 'pgdn'].forEach((l, i) => add(2, 15.25 + i, 1, 'm', l))
  add(4, 16.25, 1, 'm', '^'); ;['<', 'v', '>'].forEach((l, i) => add(5, 15.25 + i, 1, 'm', l))
  return keys
}
const zOf = (row) => (row === 0 ? 0 : row + 0.5) + 0.5
const KB_W = 18.25 * U, KB_D = 6.5 * U, KB_H = 0.018, CAP_H = 0.0085

// printed legends: one transparent plane over the key tops
function legendTex(hi = true) {
  const W = hi ? 4096 : 2048, H = Math.round((W * KB_D) / KB_W)
  return canvasTex(W, H, (g, w, h) => {
    g.clearRect(0, 0, w, h)
    g.textAlign = 'center'; g.textBaseline = 'middle'
    const ppm = w / KB_W
    keyLayout().forEach((k) => {
      if (!k.l) return
      const cx = ((k.x + k.w / 2) * U) * ppm, cz = (zOf(k.row) * U) * ppm
      const small = k.l.length > 1
      g.font = `600 ${Math.round((small ? 0.165 : 0.3) * (w / 18.25))}px "Helvetica Neue", Arial, sans-serif`
      g.fillStyle = k.c === 'k' ? 'rgba(240,240,235,0.95)' : 'rgba(44,48,50,0.92)'
      g.fillText(k.l, cx, cz + 1.5)
    })
  })
}

function Keyboard({ M, position, yaw, hi = true }) {
  const legend = useMemo(() => new THREE.MeshBasicMaterial({ map: (() => { const t = legendTex(hi); t.anisotropy = 16; return t })(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), [hi])
  const caseGeo = useMemo(() => rb(KB_W + 0.016, KB_H, KB_D + 0.016, 0.006, 3), [])
  const items = useMemo(() => keyLayout().map((k) => {
    const z = zOf(k.row)
    return { p: [(k.x + k.w / 2) * U - KB_W / 2, KB_H + CAP_H / 2 - 0.0008, z * U - KB_D / 2], s: [k.w * U - 0.0016, CAP_H, U - 0.0016], c: k.c === 'a' ? '#dfddd6' : k.c === 'm' ? '#b4b6b1' : '#3b3f3d', ry: 0 }
  }), [])
  return (
    <group position={position} rotation={[0.06, yaw, 0]}>
      <mesh geometry={caseGeo} material={M.kbCase} position={[0, KB_H / 2, 0]} castShadow receiveShadow />
      <Instances geo={boardCapGeo()} mat={M.keyBoard} items={items} />
      <mesh material={legend} position={[0, KB_H + CAP_H - 0.0004, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[KB_W, KB_D]} /></mesh>
    </group>
  )
}

// ---------------------------------------------------------------- mat, trackpad, laptop, phone, mug
function Mat({ M, position, w, d }) {
  const geo = useMemo(() => {
    const r = 0.03, s = new THREE.Shape()
    s.moveTo(-w / 2 + r, -d / 2); s.lineTo(w / 2 - r, -d / 2); s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r)
    s.lineTo(w / 2, d / 2 - r); s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2)
    s.lineTo(-w / 2 + r, d / 2); s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r)
    s.lineTo(-w / 2, -d / 2 + r); s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2)
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.003, bevelEnabled: false, curveSegments: 8 })
    g.rotateX(-Math.PI / 2)
    // cap uvs run over the mat's own size
    const uv = g.attributes.uv, p = g.attributes.position
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, 0.5 - p.getZ(i) / d)
    return g
  }, [w, d])
  return <mesh geometry={geo} material={[M.matTop, M.matSide]} position={position} receiveShadow castShadow />
}

function Laptop({ M, position, yaw }) {
  const body = useMemo(() => rb(0.31, 0.0155, 0.215, 0.007, 3), [])
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <mesh geometry={body} material={M.alu} position={[0, 0.00775, 0]} castShadow receiveShadow />
      <mesh position={[0, 0.0075, 0.1078]}><boxGeometry args={[0.2, 0.0006, 0.0008]} /><meshStandardMaterial color="#2a2b2d" /></mesh>
    </group>
  )
}

function Phone({ M, position, yaw }) {
  const o = useMemo(() => ({ body: rb(0.0715, 0.0078, 0.1467, 0.011, 4), glass: new THREE.PlaneGeometry(0.0675, 0.1427) }), [])
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <mesh geometry={o.body} material={M.graphite} position={[0, 0.0039, 0]} castShadow receiveShadow />
      <mesh geometry={o.glass} material={M.glassBlack} position={[0, 0.0079, 0]} rotation={[-Math.PI / 2, 0, 0]} />
    </group>
  )
}

function Mug({ M, position, yaw }) {
  const o = useMemo(() => ({
    body: lathe([[0, 0], [0.034, 0], [0.039, 0.006], [0.042, 0.03], [0.042, 0.084], [0.0425, 0.0875], [0.04, 0.09], [0.0375, 0.0875], [0.0375, 0.012], [0, 0.01]], 48),
    handle: new THREE.TorusGeometry(0.028, 0.0052, 10, 24, Math.PI),
  }), [])
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <mesh geometry={o.body} material={M.ceramic} castShadow receiveShadow />
      <mesh geometry={o.handle} material={M.ceramic} position={[0.043, 0.05, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow />
    </group>
  )
}

// ---------------------------------------------------------------- loose keycaps and switches
function scatter(seed, n, cx, cz, rx, rz, y, color, minD = 0.02) {
  const r = rng(seed), out = []
  let tries = 0
  while (out.length < n && tries++ < n * 60) {
    const a = r() * 6.283, d = Math.sqrt(r())
    const x = cx + Math.cos(a) * d * rx, z = cz + Math.sin(a) * d * rz
    if (x > 0.27 || x < -1.4 || z > 0.3 || z < -0.4) continue
    if (out.some((o) => Math.hypot(o.p[0] - x, o.p[2] - z) < minD)) continue
    const wide = r() < 0.16 ? [1.25, 1.5, 2][Math.floor(r() * 3)] : 1
    const flip = r() < 0.18
    out.push({ p: [x, y + CAP_H * 0.5, z], s: [wide * 0.0178, CAP_H, 0.0178], ry: r() * 6.283, rx: flip ? Math.PI : 0, c: typeof color === 'function' ? color(r) : color })
  }
  return out
}

function Loose({ M }) {
  const caps = useMemo(() => [
    ...scatter(11, 38, 0.11, 0.15, 0.15, 0.13, DESK_Y, '#1a1b1c'),
    ...scatter(12, 13, 0.0, 0.3, 0.1, 0.07, DESK_Y, '#e6e4dd', 0.024),
    ...scatter(13, 6, -0.56, 0.22, 0.08, 0.05, DESK_Y + 0.0028, '#e6e4dd', 0.024),
    ...scatter(14, 5, -0.55, 0.03, 0.06, 0.03, DESK_Y + 0.0028, '#1a1b1c', 0.024),
  ], [])
  const sw = useMemo(() => {
    const r = rng(21)
    const pts = [[0.21, 0.31], [0.25, 0.26], [0.17, 0.36], [0.27, 0.34], [-0.47, 0.25], [-0.5, 0.01], [-0.09, 0.1], [-0.05, 0.18]]
    return pts.map(([x, z], i) => ({ p: [x, DESK_Y + (x < 0 ? 0.0028 : 0) + 0.006, z], s: [0.0148, 0.012, 0.0148], ry: r() * 6, c: i % 3 === 0 ? '#ece8dc' : '#26272a' }))
  }, [])
  const swGeo = useMemo(() => new RoundedBoxGeometry(1, 1, 1, 2, 0.08), [])
  return (
    <>
      <Instances geo={keycapGeo()} mat={M.key} items={caps} />
      <Instances geo={swGeo} mat={M.key} items={sw} />
    </>
  )
}

// ---------------------------------------------------------------- the whole set-up
export default function DeskSetup({ cfg }) {
  const M = useMats()
  M.screenOn = useShowScreen(cfg)
  const { x0, x1, d, zc } = DESK
  return (
    <group>
      <Desk M={M} />
      <Chair M={M} position={[SCREEN.x, FLOOR, 1.02]} />
      <SideTable M={M} position={[0.62, FLOOR, 0.44]} />
      <FloorLamp M={M} position={[0.94, FLOOR, -0.2]} />
      <Monitor M={M} position={[SCREEN.x, DESK_Y, SCREEN.z]} yaw={0} on />
      <Monitor M={M} position={[-0.44, DESK_Y, -0.3]} yaw={0.02} />
      <Mat M={M} position={[-0.8, DESK_Y, 0.12]} w={0.68} d={0.34} />
      <Keyboard M={M} position={[-0.935, DESK_Y + 0.0045, 0.1]} yaw={-0.04} hi={!(cfg && cfg.dust < 50)} />
      <mesh position={[-0.585, DESK_Y + 0.0028 + 0.0026, 0.14]} castShadow receiveShadow material={M.trackpad}>
        <primitive object={useMemo(() => rb(0.155, 0.0052, 0.11, 0.007, 3), [])} attach="geometry" />
      </mesh>
      <Laptop M={M} position={[-0.78, DESK_Y, -0.165]} yaw={0.32} />
      <Phone M={M} position={[-1.31, DESK_Y, 0.1]} yaw={0.5} />
      <Mug M={M} position={[-1.3, DESK_Y, -0.16]} yaw={0.4} />
      <Loose M={M} />
    </group>
  )
}
