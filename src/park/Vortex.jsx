import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { timeline } from './timeline'
import { rng } from './rand'
import { VORTEX, funnelR, vortexCam, chitHold, CHIT_T, CHIT_V } from './vortexPath'
import { Bodies, stepFrame, windAt, randomQuat } from './paperPhysics'
import { WALL } from './cases'
import { BASE } from './assets'

// The whirlpool after the Box of Secrets, as a paper shredder: a printed A4 page hangs in the dark and is cut into thin
// strips that fall and let go one after another; below, hundreds of shredded strips swirl down a funnel round you, and a few
// whole chits (your four case-study boards) drift past on the way down. Everything is procedural except the boards:
// one instanced draw for the shreds, one mesh for the page, one per chit, one for the dust. The paper moves by real
// rigid-body physics (paperPhysics.js: gravity, drag in a swirling wind, aerodynamic flutter), stepped on the CPU each frame.
const GLSL_QROT = /* glsl */ `vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }`
const sstepJS = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const BG = '#06150f'
const GLSL_FUNNEL = /* glsl */ `
uniform float uTop; uniform float uBottom;
float funnelR(float y) {
  float u = clamp((y - uBottom) / (uTop - uBottom), 0.0, 1.0);
  return 1.5 + 6.0 * pow(u, 1.6);
}
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return 0.5 * vnoise(p) + 0.25 * vnoise(p * 2.03 + 7.1) + 0.125 * vnoise(p * 4.1 + 3.3) + 0.0625 * vnoise(p * 8.3 + 1.7); }
`

// ---------- textures ----------
function noiseFill(ctx, w, h, base, amt, seed) {
  const r = rng(seed)
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)
  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amt
    d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.9
  }
  ctx.putImageData(img, 0, 0)
  // paper fibres
  ctx.globalAlpha = 0.05
  for (let i = 0; i < w * h * 0.0016; i++) {
    ctx.strokeStyle = r() < 0.5 ? '#ffffff' : '#5c624e'
    ctx.beginPath()
    const x = r() * w, y = r() * h, a = r() * Math.PI, l = 3 + r() * 9
    ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke()
  }
  ctx.globalAlpha = 1
  // slow tonal mottling (uneven pulp) and slightly darker, handled edges, as seen on Zero's paper
  for (let i = 0; i < 46; i++) {
    const x = r() * w, y = r() * h, rad = (0.08 + r() * 0.22) * Math.max(w, h)
    const gr = ctx.createRadialGradient(x, y, 0, x, y, rad)
    const dark = r() < 0.5
    gr.addColorStop(0, dark ? 'rgba(70,68,50,0.05)' : 'rgba(255,252,238,0.05)')
    gr.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h)
  }
  const e = ctx.createLinearGradient(0, 0, w, 0)
  e.addColorStop(0, 'rgba(60,56,40,0.10)'); e.addColorStop(0.04, 'rgba(60,56,40,0)'); e.addColorStop(0.96, 'rgba(60,56,40,0)'); e.addColorStop(1, 'rgba(60,56,40,0.10)')
  ctx.fillStyle = e; ctx.fillRect(0, 0, w, h)
  const e2 = ctx.createLinearGradient(0, 0, 0, h)
  e2.addColorStop(0, 'rgba(60,56,40,0.10)'); e2.addColorStop(0.03, 'rgba(60,56,40,0)'); e2.addColorStop(0.97, 'rgba(60,56,40,0)'); e2.addColorStop(1, 'rgba(60,56,40,0.10)')
  ctx.fillStyle = e2; ctx.fillRect(0, 0, w, h)
}

// ---------- the printed A4 page that gets shredded (and the strips' print) ----------
function lines(g, x, y, w, rows, seed, rowH = 30, barH = 12) {
  const r = rng(seed)
  g.fillStyle = 'rgba(24,28,24,0.86)'
  for (let k = 0; k < rows; k++) {
    let cx = x
    const yy = y + k * rowH
    const last = k === rows - 1 ? 0.4 + r() * 0.4 : 1 // the last line of a paragraph runs short
    const end = x + w * last
    while (cx < end - 20) {
      const ww = 16 + r() * 62
      g.fillRect(cx, yy, Math.min(ww, end - cx), barH)
      cx += ww + 12
    }
  }
}
let _page
function pageTexture() {
  if (_page) return _page
  const W = 1240, H = 1754 // A4 at 150 dpi
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')
  noiseFill(g, W, H, '#ebe8db', 14, 21)
  const r = rng(9)
  g.fillStyle = 'rgba(22,26,22,0.92)'
  g.fillRect(120, 130, 600, 30)
  g.fillRect(120, 184, 340, 13)
  g.fillStyle = 'rgba(30,34,30,0.6)'
  g.fillRect(120, 232, W - 240, 2.5)
  let y = 290
  while (y < H - 240) {
    const q = r()
    if (q < 0.16) { // sub-heading
      g.fillStyle = 'rgba(18,22,18,0.92)'
      g.fillRect(120, y, 260 + r() * 260, 20)
      y += 56
    } else if (q < 0.26) { // a small ruled table
      const rows = 4 + Math.floor(r() * 3), rh = 42
      g.strokeStyle = 'rgba(30,34,30,0.55)'; g.lineWidth = 2
      for (let i = 0; i <= rows; i++) { g.beginPath(); g.moveTo(120, y + i * rh); g.lineTo(W - 120, y + i * rh); g.stroke() }
      for (let i = 0; i < rows; i++) lines(g, 136, y + i * rh + 14, W - 520, 1, Math.floor(r() * 1e6), 0, 11)
      y += rows * rh + 44
    } else {
      const rows = 3 + Math.floor(r() * 7)
      lines(g, 120, y, W - 240, rows, Math.floor(r() * 1e6))
      y += rows * 30 + 34
    }
  }
  g.fillStyle = 'rgba(28,32,28,0.7)'
  g.fillRect(W / 2 - 18, H - 130, 36, 12)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  _page = t
  return t
}

// Other page designs for the satellite sheets (own artwork, half resolution): a ledger, a chart page, a cover. Same paper.
const _variants = {}
function pageVariant(i) {
  if (i === 0) return pageTexture()
  const key = ((i - 1) % 3) + 1
  if (_variants[key]) return _variants[key]
  const W = 620, H = 877
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')
  noiseFill(g, W, H, ['#e8e5d6', '#ece7d8', '#e4e2d2'][key - 1], 14, 30 + key)
  const r = rng(50 + key)
  g.fillStyle = 'rgba(22,26,22,0.9)'
  if (key === 1) { // a ledger: ruled rows with short figures
    g.fillRect(60, 70, 300, 16); g.fillRect(60, 100, 170, 8)
    g.strokeStyle = 'rgba(30,34,30,0.5)'; g.lineWidth = 1.2
    for (let y = 150; y < H - 90; y += 26) {
      g.beginPath(); g.moveTo(60, y); g.lineTo(W - 60, y); g.stroke()
      g.fillStyle = 'rgba(24,28,24,0.8)'
      g.fillRect(70, y - 17, 40 + r() * 110, 8)
      g.fillRect(W - 150, y - 17, 40 + r() * 36, 8)
    }
  } else if (key === 2) { // a chart page
    g.fillRect(60, 70, 260, 16); g.fillRect(60, 100, 140, 8)
    g.strokeStyle = 'rgba(30,34,30,0.55)'; g.lineWidth = 1.5
    g.beginPath(); g.moveTo(70, 160); g.lineTo(70, 470); g.lineTo(W - 70, 470); g.stroke()
    for (let i = 0; i < 9; i++) { const hgt = 40 + r() * 230; g.fillStyle = 'rgba(30,34,30,0.72)'; g.fillRect(92 + i * 57, 470 - hgt, 34, hgt) }
    for (let k = 0; k < 8; k++) lines(g, 70, 510 + k * 26, W - 140, 1, Math.floor(r() * 1e6), 0, 8)
  } else { // a cover: a big title block and a rule
    g.fillRect(60, 250, 360, 40); g.fillRect(60, 310, 250, 22)
    g.fillStyle = 'rgba(30,34,30,0.55)'; g.fillRect(60, 360, W - 120, 2)
    g.fillStyle = 'rgba(24,28,24,0.8)'; g.fillRect(60, H - 150, 150, 9); g.fillRect(60, H - 128, 100, 9)
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  _variants[key] = t
  return t
}

// The matcap, painted from the numbers read off Zero's: lit from above (brightest straight up, about 1.2x the middle), the
// middle about 0.56 of white, falling to about 0.75 of that near the rim with a thin rim light, and a faint green cast
// (here half strength so the paper still reads as paper). Ours is drawn in code, not copied.
let _mc
function matcapTexture() {
  if (_mc) return _mc
  const S = 128
  const c = document.createElement('canvas')
  c.width = S; c.height = S
  const g = c.getContext('2d')
  const img = g.createImageData(S, S)
  const prof = [1, 1, 0.99, 0.97, 0.94, 0.89, 0.83, 0.77, 0.74, 0.8, 0.85] // relative brightness by radius 0..1
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x + 0.5) / S * 2 - 1, dy = (y + 0.5) / S * 2 - 1, r = Math.min(1, Math.hypot(dx, dy))
    const f = r * 10, i0 = Math.floor(f), pr = prof[i0] + (prof[Math.min(10, i0 + 1)] - prof[i0]) * (f - i0)
    const hi = Math.exp(-((dx) ** 2 + (dy + 0.43) ** 2) / (2 * 0.22 * 0.22)) * 0.26 // the lamp is above (canvas top = normal up)
    const rel = (pr + hi) * 0.78
    const o = (y * S + x) * 4
    img.data[o] = Math.min(255, rel * 0.95 * 255); img.data[o + 1] = Math.min(255, rel * 1.015 * 255); img.data[o + 2] = Math.min(255, rel * 0.935 * 255); img.data[o + 3] = 255
  }
  g.putImageData(img, 0, 0)
  _mc = new THREE.CanvasTexture(c)
  _mc.colorSpace = THREE.NoColorSpace
  return _mc
}

// ---------- the page, shredded Zero-style ----------
const SW = 2.7, SH = 3.82, KS = 28, RS = 16 // sheet width / height (A4), strips, rows per strip
const hh = (n) => { const x = Math.sin(n * 91.7 + 3.1) * 43758.5453; return x - Math.floor(x) }
// ---------- the sheets: Zero University's shred, re-built with our own paper ----------
// Read from why.zero.university stage 3 (see the doc "How Zero University shreds its certificates"). Every sheet is ONE mesh of
// N_STRIP horizontal strips with their own vertices, and ALL sheets share one shred progress. A soft front sweeps along each
// sheet's width: pa = clamp((progress - uv.x) / 0.4). Left of the front a strip is shredded, right of it still flat, so the strips
// are attached at one end and free at the other. No physics: each vertex is placed by a formula (fall, flutter, roll about the
// strip's own centre line, curl about the sheet's vertical axis), so it scrubs both ways. The torn edges are made in the
// fragment shader. Shading is a matcap-style lookup from a normal that only knows the idle ripple; the backs are flat grey-olive.
// The camera flies past the satellite sheets (tilted, blank backs first) on its way to the hero page; a few loose scraps drift by.
const N_STRIP = 10, N_SEG = 32
const SAT = [ // x, y (above the page), z, rotation x / y / z (Zero's range 134-220 deg on x), scale
  [-1.9, 0.35, 6.2, 3.44, -0.2, 0.1, 0.62],
  [1.85, -0.5, 5.7, 2.64, 0.4, -0.3, 0.55],
  [-2.3, -0.9, 5.2, 3.74, -0.7, 0.5, 0.6],
  [2.4, 0.6, 4.8, 2.84, 0.8, -0.6, 0.5],
  [-1.5, 1.0, 4.4, 3.84, -0.5, 0.4, 0.45],
  [1.3, -1.2, 4.1, 2.34, 0.3, -0.2, 0.58],
  [-2.8, 0.0, 3.9, 3.54, 0.6, -0.5, 0.52],
]
const SCRAP = [ // loose tall scraps (only the idle ripple, no shred): x, y, z, rotation, width / height scale
  [0.9, 1.0, 5.9, 3.3, 0.1, 3.19, 0.14, 0.34],
  [-1.0, -1.2, 5.4, 3.0, -0.3, 3.34, 0.12, 0.3],
  [2.0, -0.2, 4.6, 3.5, 0.4, 2.99, 0.13, 0.28],
  [-2.2, 0.8, 4.2, 2.9, -0.2, 3.44, 0.14, 0.33],
  [0.3, -1.6, 4.0, 3.4, 0.3, 3.04, 0.12, 0.3],
  [-0.4, 1.6, 3.8, 3.1, -0.5, 3.39, 0.13, 0.29],
]
const SHEET_VERT = /* glsl */ `
  attribute float aStrip; attribute float aSV;
  uniform float uShred, uTime, uSeed, uWav, uMul;
  varying vec2 vUv; varying vec2 vMc; varying float vSV; varying float vPa; varying float vStrip; varying vec3 vW;
  float hs(float n) { return fract(sin(n * 91.7 + 3.1) * 43758.5453); }
  void main() {
    vUv = uv; vSV = aSV; vStrip = aStrip;
    float k = aStrip, sd = uSeed * 17.0;
    float h1 = hs(k * 1.31 + sd), h2 = hs(k * 2.17 + sd + 3.0), h3 = hs(k * 3.07 + sd + 7.0);
    float h4 = hs(k * 4.11 + sd + 11.0), h5 = hs(k * 5.23 + sd + 13.0), h6 = hs(k * 6.37 + sd + 17.0);
    float pa = clamp((uShred * uMul - uv.x) / 0.4, 0.0, 1.0); vPa = pa;
    float pa2 = pa * pa;
    float yc = (0.5 - (k + 0.5) / ${N_STRIP}.0) * ${SH.toFixed(3)};
    float dist = (0.5 - (k + 0.5) / ${N_STRIP}.0) * 2.0; // +1 top strip .. -1 bottom strip
    vec3 p = position;
    // the idle ripple: three sines in z on the whole page (real time), also gives the matcap its normal
    float s = uSeed * 6.283;
    float p1 = uTime * 1.2 + uv.x * 5.0 + uv.y * 3.0 + s;
    float p2 = uTime * 1.8 + uv.x * 3.0 - uv.y * 4.0 + s * 1.7;
    float p3 = uTime * 0.7 + uv.y * 6.0 + s * 2.3;
    float K = ${SH.toFixed(3)};
    p.z += uWav * (sin(p1) * 3.0 + sin(p2) * 2.0 + sin(p3) * 1.5) * K;
    float dzdx = uWav * (cos(p1) * 15.0 + cos(p2) * 6.0);
    float dzdy = uWav * (cos(p1) * 9.0 - cos(p2) * 8.0 + cos(p3) * 9.0);
    vec3 nl = normalize(vec3(-dzdx, -dzdy, 1.0));
    // fall: top strips drop less (or rise), bottom strips drop most, so the stack fans out
    p.y -= pa2 * (0.25 + h1 * 0.25 - dist * 0.3) * K;
    // flutter: three sines in z, own speed / frequency / amplitude per strip
    p.z += pa * (0.5 * sin(uTime * (1.5 + h2 * 2.0) + uv.x * (4.0 + h3 * 6.0) + h4 * 6.283)
               + 0.3 * sin(uTime * (2.5 + h3 * 2.0) + uv.x * (7.0 + h5 * 5.0) + h1 * 6.283)
               + 0.2 * sin(uTime * (0.9 + h6) + uv.x * 3.0 + h2 * 6.283)) * 0.2 * K;
    // roll about the strip's rest centre line, applied after the fall so it swings in an arc; pa varies along the strip, so it twists
    float ang = pa2 * (h4 * 2.0 - 1.0) * 3.0;
    float dy = p.y - yc, c = cos(ang), sn = sin(ang);
    p.y = yc + dy * c - p.z * sn; p.z = dy * sn + p.z * c;
    // curl about the sheet's vertical axis: the free end swings out of plane
    float a2 = pa2 * (h5 * 2.0 - 1.0) * 2.0;
    float c2 = cos(a2), s2 = sin(a2);
    float nx = p.x * c2 - p.z * s2; p.z = p.x * s2 + p.z * c2; p.x = nx;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vW = wp.xyz;
    vec3 vn = normalize(normalMatrix * nl);
    vMc = vn.xy * 0.5 + 0.5;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`
const SHEET_FRAG = /* glsl */ `
  uniform sampler2D uMap, uMc; uniform vec3 uBg, uTint; uniform float uVis, uSeed, uPlain;
  varying vec2 vUv; varying vec2 vMc; varying float vSV; varying float vPa; varying float vStrip; varying vec3 vW;
  float th(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
  float tn(float p) { float i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(th(i), th(i + 1.0), f); }
  float tfbm(float p) { return tn(p) * 0.5 + tn(p * 2.0 + 5.7) * 0.3 + tn(p * 4.0 + 11.3) * 0.2; }
  vec3 matcap(vec2 m) { return texture2D(uMc, m).rgb; }
  void main() {
    // torn top and bottom of each strip: fbm along the width, grows with the front, own seed per strip
    float depth = 0.3 * smoothstep(0.0, 0.3, vPa);
    float sd = uSeed * 13.7 + vStrip * 7.9;
    if (vSV < tfbm(vUv.x * 35.0 + sd) * depth || vSV > 1.0 - tfbm(vUv.x * 35.0 + sd + 100.0) * depth) discard;
    vec2 mc = gl_FrontFacing ? vMc : vec2(1.0 - vMc.x, 1.0 - vMc.y);
    vec3 light = matcap(mc);
    light = mix(light, vec3(0.97), (1.0 - smoothstep(0.0, 0.12, vPa)) * uPlain); // a case-study board that has re-formed is lit flat, so it reads
    vec3 col;
    if (gl_FrontFacing) col = texture2D(uMap, vUv).rgb * uTint * light;
    else col = vec3(0.341, 0.333, 0.286) * light * (1.0 - 0.4 * uPlain); // Zero's flat grey-olive back (darker on the case boards so the torn-off strips do not flood the frame)
    float d = length(vW - cameraPosition);
    col = mix(col, uBg, (1.0 - exp(-d * 0.03)) * (1.0 - uPlain));
    gl_FragColor = vec4(col, uVis);
  }`
function sheetGeometry() {
  const pos = [], uvs = [], aS = [], aV = [], idx = []
  let base = 0
  for (let k = 0; k < N_STRIP; k++) {
    for (let i = 0; i <= N_SEG; i++) for (let j = 0; j < 2; j++) { // j 0 = bottom edge of the strip, 1 = top
      const u = i / N_SEG, y = 0.5 - (k + 1 - j) / N_STRIP
      pos.push((u - 0.5) * SW, y * SH, 0)
      uvs.push(u, y + 0.5)
      aS.push(k); aV.push(j)
    }
    for (let i = 0; i < N_SEG; i++) {
      const a = base + i * 2 // counter-clockwise seen from +z, so the printed side faces +z
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
    base += (N_SEG + 1) * 2
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setAttribute('aStrip', new THREE.Float32BufferAttribute(aS, 1))
  g.setAttribute('aSV', new THREE.Float32BufferAttribute(aV, 1))
  g.setIndex(idx)
  return g
}
function Sheet({ cfg }) {
  const { geo, items, shared } = useMemo(() => {
    const g = sheetGeometry()
    const nSat = cfg.shreds >= 600 ? SAT.length : cfg.shreds >= 400 ? 5 : 3
    const nScrap = cfg.shreds >= 600 ? SCRAP.length : cfg.shreds >= 400 ? 4 : 2
    const map = pageTexture()
    const shared = { uShred: { value: 0 }, uTime: { value: 0 } }
    const make = (seed, wav, mul, tint, tex) => new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: true,
      uniforms: { uMap: { value: tex || map }, uMc: { value: matcapTexture() }, uBg: { value: new THREE.Color(BG) }, uTint: { value: new THREE.Color(...tint) }, uVis: { value: 0 }, uSeed: { value: seed }, uWav: { value: wav }, uMul: { value: mul }, uPlain: { value: 0 }, uShred: shared.uShred, uTime: shared.uTime },
      vertexShader: SHEET_VERT, fragmentShader: SHEET_FRAG,
    })
    const rr = rng(77)
    const list = [{ kind: 'hero', mat: make(0.37, 0.004, 1, [1, 1, 1]), seed: 0.37 }]
    for (let i = 0; i < nSat; i++) { const s = rr(); list.push({ kind: 'sat', spec: SAT[i], seed: s, mat: make(s, 0.015 + rr() * 0.01, 1, [0.9 + rr() * 0.1, 0.9 + rr() * 0.08, 0.84 + rr() * 0.1], pageVariant(i + 1)) }) }
    for (let i = 0; i < nScrap; i++) { const s = rr(); list.push({ kind: 'scrap', spec: SCRAP[i], seed: s, mat: make(s, 0.012 + rr() * 0.008, 0, [0.9, 0.9, 0.84]) }) }
    const items = list.map((it) => { const mesh = new THREE.Mesh(g, it.mat); mesh.frustumCulled = false; mesh.visible = false; return { ...it, mesh } })
    return { geo: g, items, shared }
  }, [cfg.shreds])
  useFrame((_, delta) => {
    const v = timeline.vortexV
    const time = (shared.uTime.value += Math.min(delta, 0.05))
    shared.uShred.value = Math.min(1, Math.max(0, (v - 0.2) / 0.28)) * 2.5 // ONE shared progress, fully shredded at 1.4
    const vis = sstepJS(0.17, 0.24, v) * (1 - sstepJS(0.36, 0.5, v)) // a fresh sheet fades in after the burn; the funnel takes over as the camera dips
    const cv = sstepJS(0, 1, (v - 0.17) / 0.2), cc = cv < 0.5 ? 4 * cv * cv * cv : 1 - Math.pow(-2 * cv + 2, 3) / 2 // cubic in-out, as Zero's converge
    for (const it of items) {
      const m = it.mesh
      it.mat.uniforms.uVis.value = vis
      m.visible = vis > 0.003
      if (!m.visible) continue
      if (it.kind === 'hero') { m.position.set(0, VORTEX.billY, 0); m.rotation.set(0.03 * Math.sin(time * 0.4), 0.04 * Math.sin(time * 0.3), 0); m.scale.set(1, 1, 1); continue }
      const sp = it.spec, sd = it.seed, k = 1 - 0.1 * cc // x and y pull in about 10 % toward the axis, z does not change
      m.position.set(sp[0] * k, VORTEX.billY + sp[1] * k, sp[2])
      const s2 = cc * 2
      const d0 = Math.sin(sd * 6.283 + cc * 4) * s2, d1 = Math.cos(sd * 4.1 + cc * 3.5) * s2, d2 = Math.sin(sd * 3.7 + cc * 5) * s2 * 0.6
      m.rotation.set(
        sp[3] + time * (sd * 2 - 1) * 0.15 + Math.sin(time * 0.4 + sd * 6.283) * 0.08 + d0,
        sp[4] + time * ((sd * 3.7 % 1) * 2 - 1) * 0.15 + Math.sin(time * 0.3 + sd * 4.1) * 0.1 + d1,
        sp[5] + time * ((sd * 7.3 % 1) * 2 - 1) * 0.1 + Math.sin(time * 0.25 + sd * 3.7) * 0.05 + d2,
      )
      if (it.kind === 'sat') m.scale.setScalar(sp[6]); else m.scale.set(sp[6], sp[7], 1)
    }
  })
  useEffect(() => () => { geo.dispose(); items.forEach((it) => it.mat.dispose()) }, [geo, items])
  return <group>{items.map((it, i) => <primitive key={i} object={it.mesh} />)}</group>
}

// ---------- the shreds: thin paper strips tumbling down the funnel (one instanced draw, simulated on the CPU) ----------
function Shreds({ cfg }) {
  const { geo, mat, sim } = useMemo(() => {
    const N = cfg.shreds
    const r = rng(2026)
    const base = new THREE.PlaneGeometry(1, 1, 10, 1)
    const g = new THREE.InstancedBufferGeometry()
    g.index = base.index
    g.setAttribute('position', base.getAttribute('position'))
    g.setAttribute('uv', base.getAttribute('uv'))
    g.instanceCount = N
    const aP = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); aP.setUsage(THREE.DynamicDrawUsage)
    const aQ = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); aQ.setUsage(THREE.DynamicDrawUsage)
    const aB = new Float32Array(N * 4), aS = new Float32Array(N)
    const B = new Bodies(N)
    const age = new Float32Array(N)
    B.noise = 1.6
    for (let i = 0; i < N; i++) {
      aB[i * 4] = 0.9 + r() * 1.5          // length
      aB[i * 4 + 1] = 0.07 + r() * 0.035   // width: ~1/30 of an A4 sheet
      aB[i * 4 + 3] = (r() - 0.5) * 2.2    // curl
      aS[i] = r()
      B.kn[i] = 0.85 + r() * 0.7
      B.fac[i] = 0.3 + r() * 0.85
    }
    g.setAttribute('aP', aP); g.setAttribute('aQ', aQ)
    g.setAttribute('aB', new THREE.InstancedBufferAttribute(aB, 4))
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aS, 1))
    const w = [0, 0, 0]
    const spawn = (i, anywhere) => {
      const y = anywhere ? VORTEX.bottom + 1 + Math.random() * (VORTEX.top + 6 - VORTEX.bottom - 1) : VORTEX.top + 3 + Math.random() * 3
      const rad = funnelR(Math.min(y, VORTEX.top)) * B.fac[i] * (0.85 + Math.random() * 0.3)
      const th = Math.random() * Math.PI * 2
      B.p[i * 3] = Math.cos(th) * rad; B.p[i * 3 + 1] = y; B.p[i * 3 + 2] = Math.sin(th) * rad
      windAt(w, B.p[i * 3], y, B.p[i * 3 + 2], B.fac[i])
      B.v[i * 3] = w[0]; B.v[i * 3 + 1] = w[1]; B.v[i * 3 + 2] = w[2]
      randomQuat(B.q, i * 4)
      B.w[i * 3] = (Math.random() - 0.5) * 2; B.w[i * 3 + 1] = (Math.random() - 0.5) * 2; B.w[i * 3 + 2] = (Math.random() - 0.5) * 2
      age[i] = anywhere ? 3 : 0
    }
    for (let i = 0; i < N; i++) spawn(i, true)
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uMap: { value: pageTexture() }, uMc: { value: matcapTexture() }, uTop: { value: VORTEX.top }, uBottom: { value: VORTEX.bottom }, uBg: { value: new THREE.Color(BG) } },
      vertexShader: /* glsl */ `
        attribute vec4 aP; attribute vec4 aQ; attribute vec4 aB; attribute float aSeed;
        ${GLSL_FUNNEL}
        ${GLSL_QROT}
        varying vec2 vUv; varying vec3 vW; varying float vSeed; varying vec3 vN;
        void main() {
          vUv = uv; vSeed = aSeed;
          float nar = mix(0.55, 1.0, smoothstep(1.5, 5.0, funnelR(aP.y))); // smaller shreds down the throat, so none looms at the lens
          float L = aB.x * aP.w * nar, Wd = aB.y * aP.w * nar;
          float s = uv.x - 0.5;
          vec3 loc = vec3(s * L, (uv.y - 0.5) * Wd, aB.w * 0.18 * L * (1.0 - 4.0 * s * s)); // the strip's own natural curl
          vec3 nl = normalize(vec3(1.44 * aB.w * s, 0.0, 1.0));
          vec3 pos = aP.xyz + qrot(aQ, loc);
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          vW = wp.xyz; vN = normalize(mat3(modelMatrix) * qrot(aQ, nl));
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap, uMc; uniform vec3 uBg;
        ${GLSL_FUNNEL}
        varying vec2 vUv; varying vec3 vW; varying float vSeed; varying vec3 vN;
        void main() {
          float sx = 0.14 + 0.72 * fract(vSeed * 13.7);
          float sy = fract(vSeed * 7.1) + vUv.x * 0.2;
          vec3 paper = texture2D(uMap, vec2(sx + (vUv.y - 0.5) * 0.01, sy)).rgb; // a slice of the printed page: dashes of text
          paper *= 0.9 + 0.12 * fract(vSeed * 5.0);
          if (!gl_FrontFacing) paper = vec3(0.86, 0.84, 0.76) * (0.9 + 0.12 * fract(vSeed * 5.0)); // blank back
          float edge = smoothstep(0.0, 0.18, min(vUv.y, 1.0 - vUv.y));
          paper *= mix(0.8, 1.0, edge);
          vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
          vec3 L = normalize(vec3(0.3, 0.8, 0.5));
          float key = max(dot(n, L), 0.0);
          float trans = max(dot(-n, L), 0.0) * 0.28; // light through the thin paper
          float warmBelow = exp(-(vW.y - uBottom) * 0.075);
          float warmAbove = exp(-(uTop - vW.y) * 0.22) * 0.6;
          vec3 light = vec3(0.07, 0.085, 0.075) + vec3(1.0, 0.97, 0.88) * (pow(key, 1.2) * 0.85 + trans)
            + vec3(1.0, 0.5, 0.18) * 0.5 * (warmBelow * (0.4 + 0.6 * max(0.0, -n.y)) + warmAbove * (0.4 + 0.6 * max(0.0, n.y)));
          paper *= 0.9 + 0.2 * vnoise(vec2(vUv.x * 46.0, vUv.y * 7.0) + vSeed * 31.0); // fibre and uneven pulp along the strip (one octave: many strips overlap)
          vec3 mcl = texture2D(uMc, (mat3(viewMatrix) * n).xy * 0.5 + 0.5).rgb / 0.78; // the same soft matcap as the sheets: a highlight where it curls
          light *= 0.62 + 0.5 * mcl;
          vec3 col = paper * light;
          float d = length(vW - cameraPosition);
          col = mix(col, uBg, 1.0 - exp(-d * 0.045));
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
    return { geo: g, mat: m, sim: { B, age, aP, aQ, spawn, N } }
  }, [cfg.shreds])
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const { B, age, aP, aQ, spawn, N } = sim
    stepFrame(B, dt)
    let held = 0
    for (let i = 0; i < WALL.length; i++) held = Math.max(held, chitHold(i, timeline.vortexU))
    const vis = sstepJS(0.24, 0.42, timeline.vortexV) * (1 - 0.97 * held * held * (3 - 2 * held)) // no loose strips while the pages burn, and none across a case study you are reading
    const pa = aP.array, qa = aQ.array
    for (let i = 0; i < N; i++) {
      age[i] += dt
      const y = B.p[i * 3 + 1]
      if (y < VORTEX.bottom + 0.3 || Math.abs(B.p[i * 3]) > 40 || Math.abs(B.p[i * 3 + 2]) > 40) spawn(i, false)
      const sc = sstepJS(0, 1.5, age[i]) * sstepJS(VORTEX.bottom + 0.3, VORTEX.bottom + 3, B.p[i * 3 + 1]) * vis
      pa[i * 4] = B.p[i * 3]; pa[i * 4 + 1] = B.p[i * 3 + 1]; pa[i * 4 + 2] = B.p[i * 3 + 2]; pa[i * 4 + 3] = sc
      qa[i * 4] = B.q[i * 4]; qa[i * 4 + 1] = B.q[i * 4 + 1]; qa[i * 4 + 2] = B.q[i * 4 + 2]; qa[i * 4 + 3] = B.q[i * 4 + 3]
    }
    aP.needsUpdate = true; aQ.needsUpdate = true
  })
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  return <mesh geometry={geo} material={mat} frustumCulled={false} />
}

// ---------- the chits: your four case-study boards ----------
// Each board hangs in the whirlpool like paper on a thread in a gale (a rigid body on a soft spring, pushed by the wind and
// fluttering). When the camera reaches it, it is taken onto the exact centre of the screen, facing you, for the scroll's hold
// (vortexPath.js: chitHold), then let go back to its place. Placed in onBeforeRender with the very camera being drawn, so it
// does not lag the view by a frame.
const CW = 1.9, CH = (1.9 * 1447) / 2048
const HOLD_DIST = 1.8 // how far in front of the lens a held board sits (the board fills ~60 % of the frame)
function Cards() {
  const group = useRef()
  const items = useMemo(() => {
    const N = WALL.length
    const loader = new THREE.TextureLoader()
    const B = new Bodies(N)
    B.anchor = new Float64Array(N * 3); B.restQ = new Float64Array(N * 4)
    B.grav = 0; B.K = 1.3; B.D = 0.9; B.Kr = 2.4; B.kt = 0.05; B.ki = 0.45; B.kd = 0.9; B.noise = 0.7
    const list = WALL.map((w, i) => {
      // hung on the camera's own view axis a little before it arrives
      const cam = vortexCam(CHIT_V(i))
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((cam.pitch * Math.PI) / 180, (cam.yaw * Math.PI) / 180, (cam.roll * Math.PI) / 180, 'YXZ'))
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q)
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q)
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q)
      const side = i % 2 ? 0.95 : -0.95
      const pos = new THREE.Vector3(cam.x, cam.y, cam.z).addScaledVector(fwd, 3.6).addScaledVector(right, side).addScaledVector(up, 0.04)
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (i % 2 ? 1 : -1) * (0.05 + 0.03 * (i % 3))))
      B.anchor.set(pos.toArray(), i * 3); B.p.set(pos.toArray(), i * 3)
      B.restQ.set([q.x, q.y, q.z, q.w], i * 4); B.q.set([q.x, q.y, q.z, q.w], i * 4)
      B.kn[i] = 0.16; B.fac[i] = 0.7
      const tex = loader.load(BASE + w.file)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 8
      const mat = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { uMap: { value: tex }, uTime: { value: 0 }, uHold: { value: 0 }, uB: { value: 0.45 + 0.7 * w.gain }, uTop: { value: VORTEX.top }, uBottom: { value: VORTEX.bottom }, uBg: { value: new THREE.Color(BG) } },
        vertexShader: /* glsl */ `
          uniform float uTime; varying vec2 vUv; varying vec3 vW; varying vec3 vN;
          void main() {
            vUv = uv;
            vec3 p = position;
            p.z += sin(uv.y * 3.1 + uTime * 0.8 + ${(0.7 + i * 1.3).toFixed(2)}) * 0.03 + (1.0 - uv.y) * (1.0 - uv.x) * 0.05;
            vec4 w = modelMatrix * vec4(p, 1.0);
            vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap; uniform float uB, uHold; uniform vec3 uBg;
          ${GLSL_FUNNEL}
          varying vec2 vUv; varying vec3 vW; varying vec3 vN;
          void main() {
            float eAcross = min(vUv.x, 1.0 - vUv.x) * ${CW.toFixed(2)}, eAlong = min(vUv.y, 1.0 - vUv.y) * ${CH.toFixed(3)};
            float tn = fbm(vUv * vec2(14.0, 10.0) + ${(i * 3.7).toFixed(1)});
            float cut = min(eAcross, eAlong) - 0.004 - 0.028 * tn;
            if (cut < 0.0) discard;
            vec3 paper = texture2D(uMap, vUv).rgb;
            paper *= 0.955 + 0.09 * fbm(vUv * vec2(210.0, 150.0) + ${(i * 1.9).toFixed(1)}); // paper fibre
            paper = mix(paper, vec3(0.93, 0.91, 0.84), 1.0 - smoothstep(0.0, 0.012, cut)); // torn paper rim
            float warmBelow = exp(-(vW.y - uBottom) * 0.075);
            float warmAbove = exp(-(uTop - vW.y) * 0.22);
            vec3 light = vec3(0.56, 0.58, 0.54) + vec3(1.0, 0.55, 0.2) * (0.3 * warmBelow + 0.28 * warmAbove) + 0.06;
            vec3 col = paper * light * uB;
            col = mix(col, paper * vec3(0.97, 0.95, 0.9) * 0.9, uHold * 0.85); // held at the viewfinder: the case study shows in its true colours
            col *= 0.9 + 0.1 * smoothstep(0.0, 0.03, cut); // the edge dips a little, so the sheet has thickness
            float d = length(vW - cameraPosition);
            col = mix(col, uBg, (1.0 - exp(-d * 0.035)) * (1.0 - uHold));
            gl_FragColor = vec4(col, 1.0);
          }`,
      })
      return { i, mat, tex }
    })
    return { list, B }
  }, [])
  useEffect(() => {
    const g = group.current
    if (!g) return
    const cp = new THREE.Vector3(), cq = new THREE.Quaternion(), fw = new THREE.Vector3(), sq = new THREE.Quaternion(), sp = new THREE.Vector3()
    g.children.forEach((m, k) => {
      m.onBeforeRender = (renderer, scene, camera) => {
        const B = items.B
        sp.set(B.p[k * 3], B.p[k * 3 + 1], B.p[k * 3 + 2])
        sq.set(B.q[k * 4], B.q[k * 4 + 1], B.q[k * 4 + 2], B.q[k * 4 + 3])
        let w = chitHold(k, timeline.vortexU)
        w = w * w * (3 - 2 * w)
        items.list[k].mat.uniforms.uHold.value = w
        m.position.copy(sp); m.quaternion.copy(sq)
        m.updateMatrixWorld(true)
      }
    })
    return () => g.children.forEach((m) => { m.onBeforeRender = () => {} })
  }, [items])
  useFrame(({ clock }, delta) => {
    stepFrame(items.B, Math.min(delta, 0.05))
    items.list.forEach((it) => { it.mat.uniforms.uTime.value = clock.elapsedTime })
    if (group.current) group.current.children.forEach((m, k) => { m.visible = chitHold(k, timeline.vortexU) < 0.02 }) // a chit gives way to the full board
  })
  useEffect(() => () => items.list.forEach((it) => { it.tex.dispose(); it.mat.dispose() }), [items])
  return (
    <group ref={group}>
      {items.list.map((it) => (
        <mesh key={it.i} material={it.mat} frustumCulled={false}>
          <planeGeometry args={[CW, CH, 14, 10]} />
        </mesh>
      ))}
    </group>
  )
}

// ---------- the throat of the whirlpool: a faint dark wall with slow paper-grey streaks and a warm glow rising from below ----------
function FunnelWall() {
  const { geo, mat } = useMemo(() => {
    const pts = []
    const r0 = funnelR(VORTEX.bottom - 4) * 1.7 + 3.5
    pts.push(new THREE.Vector2(0.01, VORTEX.bottom - 26), new THREE.Vector2(r0 * 0.55, VORTEX.bottom - 14)) // closes below, far out of view, so there is no visible rim
    for (let i = 0; i <= 40; i++) {
      const y = VORTEX.bottom - 4 + ((VORTEX.top + 8) - (VORTEX.bottom - 4)) * (i / 40)
      pts.push(new THREE.Vector2(funnelR(y) * 1.7 + 3.5, y))
    }
    const g = new THREE.LatheGeometry(pts, 72)
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uVis: { value: 0 }, uTop: { value: VORTEX.top }, uBottom: { value: VORTEX.bottom } },
      vertexShader: /* glsl */ `varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uVis; varying vec3 vP;
        ${GLSL_FUNNEL}
        void main() {
          float th = atan(vP.x, vP.z);
          float sw = fbm(vec2(th * 2.6 + vP.y * 0.22 - uTime * 0.09, vP.y * 0.16 + th * 0.4)); // slow swirling bands
          float band = smoothstep(0.42, 0.78, sw);
          float below = exp(-abs(vP.y - uBottom - 2.0) * 0.085);
          vec3 col = vec3(0.006, 0.02, 0.015) + vec3(0.42, 0.5, 0.44) * 0.05 * band * (0.4 + 0.6 * (1.0 - below));
          col += vec3(1.0, 0.56, 0.22) * 0.05 * below * (0.5 + 0.5 * band); // the glow at the bottom lights the wall from below
          gl_FragColor = vec4(col * 0.38, uVis);
        }`,
    })
    return { geo: g, mat: m }
  }, [])
  const mesh = useRef()
  useFrame(({ clock }) => {
    const vis = sstepJS(0.38, 0.54, timeline.vortexV)
    mat.uniforms.uVis.value = vis
    mat.uniforms.uTime.value = clock.elapsedTime
    if (mesh.current) mesh.current.visible = vis > 0.003
  })
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  return <mesh ref={mesh} geometry={geo} material={mat} frustumCulled={false} renderOrder={-2} visible={false} />
}

// ---------- embers and chalk dust ----------
function Sparks({ count, ember }) {
  const { geo, mat } = useMemo(() => {
    const r = rng(ember ? 77 : 78)
    const g = new THREE.BufferGeometry()
    const a = new Float32Array(count * 4)
    const b = new Float32Array(count * 2)
    for (let i = 0; i < count; i++) {
      a[i * 4] = VORTEX.bottom + r() * (VORTEX.top + 4 - VORTEX.bottom) // start height
      a[i * 4 + 1] = (ember ? 0.2 : 0.3) + r() * 1.0 // radius factor
      a[i * 4 + 2] = r() * Math.PI * 2
      a[i * 4 + 3] = (ember ? 0.5 : 0.12) + r() * (ember ? 1.4 : 0.35) // rise speed
      b[i * 2] = r()
      b[i * 2 + 1] = 0.5 + r()
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
    g.setAttribute('aA', new THREE.BufferAttribute(a, 4))
    g.setAttribute('aB', new THREE.BufferAttribute(b, 2))
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uTop: { value: VORTEX.top }, uBottom: { value: VORTEX.bottom }, uEmber: { value: ember ? 1 : 0 }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 aA; attribute vec2 aB;
        uniform float uTime; uniform float uEmber; uniform float uPx; ${GLSL_FUNNEL}
        varying float vA; varying float vH;
        void main() {
          float H = (uTop + 4.0) - uBottom;
          float y = mod(aA.x - uBottom + uTime * aA.w, H) + uBottom;
          float r = funnelR(y) * aA.y;
          float th = aA.z + uTime * (0.3 + 1.6 / (r + 0.8)) * (uEmber > 0.5 ? 1.0 : 0.5);
          vec3 p = vec3(cos(th) * r, y, sin(th) * r);
          p.x += sin(uTime * 1.3 + aB.x * 30.0) * 0.12; p.z += cos(uTime * 1.1 + aB.x * 20.0) * 0.12;
          vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float flick = 0.6 + 0.4 * sin(uTime * (3.0 + aB.x * 6.0) + aB.x * 40.0);
          vA = (uEmber > 0.5 ? flick : 0.35) * smoothstep(0.0, 1.5, y - uBottom) * (1.0 - smoothstep(H - 3.0, H, y - uBottom));
          vH = aB.x;
          gl_PointSize = clamp((uEmber > 0.5 ? 12.0 : 9.0) * aB.y * uPx / max(0.5, -mv.z), 1.0, 16.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uEmber; varying float vA; varying float vH;
        void main() {
          vec2 c = gl_PointCoord - 0.5; float d = length(c) * 2.0;
          float a = pow(max(0.0, 1.0 - d), 2.2) * vA;
          vec3 col = uEmber > 0.5 ? mix(vec3(1.0, 0.3, 0.05), vec3(1.0, 0.75, 0.3), vH) * 1.8 : vec3(0.8, 0.95, 0.85) * 0.6;
          gl_FragColor = vec4(col * a, a);
        }`,
    })
    return { geo: g, mat: m }
  }, [count, ember])
  useFrame(({ clock, size, gl }) => {
    mat.uniforms.uTime.value = clock.elapsedTime
    mat.uniforms.uPx.value = size.height * gl.getPixelRatio() * 0.9
  })
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  return <points geometry={geo} material={mat} frustumCulled={false} />
}

// the glow at the bottom of the funnel
const coreTex = (() => {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  gr.addColorStop(0, 'rgba(255,240,200,1)')
  gr.addColorStop(0.2, 'rgba(255,190,100,0.7)')
  gr.addColorStop(0.55, 'rgba(255,120,40,0.18)')
  gr.addColorStop(1, 'rgba(255,90,20,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, 256, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
})()


// ---------- the burning pages (the opening of Zero's stage: big pages tumble and burn with a noisy fire front) ----------
// Each page is one mesh with the burn shader. The burn is a radial distance field from the page centre plus fbm noise: a front
// moves from the edges toward the middle (the part behind it is discarded), a char band (near black) sits behind the front
// and a thin HDR ember band (orange to yellow, flickering) rides on it. Pages drift toward the lens and tumble as the burn
// goes on; all of it is a pure function of the whirlpool's path share v, so it scrubs both ways.
const NB = 9
const BURN_R = 0.17 // v at which the burning is over
const clamp01 = (x) => Math.min(1, Math.max(0, x))
function Burn() {
  const group = useRef()
  const items = useMemo(() => {
    const r = rng(404)
    const tex = pageTexture()
    const geo = new THREE.PlaneGeometry(SW, SH, 24, 34)
    const list = []
    for (let i = 0; i < NB; i++) {
      const big = i === 0
      const sc = big ? 1.75 : 0.62 + r() * 0.5
      const side = r() < 0.5 ? -1 : 1
      const base = big
        ? new THREE.Vector3(0, VORTEX.billY, 0.4)
        : new THREE.Vector3(side * (2.6 + r() * 3.4), VORTEX.billY + (r() - 0.5) * 6.0, -3.0 + r() * 5.2)
      const bs = big ? 0.28 : r() * 0.5
      const be = big ? 0.97 : Math.min(1, bs + 0.34 + r() * 0.3)
      const mat = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        transparent: true,
        uniforms: { uMap: { value: tex }, uMc: { value: matcapTexture() }, uProg: { value: 0 }, uSeed: { value: r() }, uTime: { value: 0 }, uBg: { value: new THREE.Color(BG) }, uTop: { value: VORTEX.top }, uBottom: { value: VORTEX.bottom } },
        vertexShader: /* glsl */ `
          uniform float uProg; uniform float uSeed;
          varying vec2 vUv; varying vec3 vW; varying vec3 vN;
          void main() {
            vUv = uv;
            vec3 p = position;
            float dzu = uProg * 0.5 * (1.0 - uv.y) * cos(uv.x * 3.1 + uSeed * 9.0) * 3.1;
            float dzv = 0.3 * cos(uv.y * 6.0 + uSeed * 20.0) * (0.4 + uProg) - uProg * 0.5 * sin(uv.x * 3.1 + uSeed * 9.0);
            vN = normalize(mat3(modelMatrix) * normalize(vec3(-dzu / ${SW.toFixed(2)}, -dzv / ${SH.toFixed(2)}, 1.0)));
            // a faint wave while it hangs; burnt paper curls up toward the front as it goes
            p.z += 0.05 * sin(uv.y * 6.0 + uSeed * 20.0) * (0.4 + uProg) + uProg * 0.5 * (1.0 - uv.y) * sin(uv.x * 3.1 + uSeed * 9.0);
            vec4 wp = modelMatrix * vec4(p, 1.0);
            vW = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap, uMc; uniform float uProg; uniform float uSeed; uniform float uTime; uniform vec3 uBg;
          ${GLSL_FUNNEL}
          varying vec2 vUv; varying vec3 vW; varying vec3 vN;
          void main() {
            vec2 c = (vUv - 0.5) * vec2(${(SW / SH).toFixed(3)}, 1.0);
            float d = length(c) / 0.61; // 0 at the centre .. ~1 at the corners
            float n = fbm(vUv * vec2(4.0, 5.6) + uSeed * 17.0);
            float m = d * 0.72 + n * 0.5; // burn order: the edges go first, ragged by the noise
            float k = mix(1.3, -0.1, uProg) - m; // distance behind (negative) / ahead of the fire front
            if (k < 0.0) discard;
            vec3 paper = texture2D(uMap, vUv).rgb;
            if (!gl_FrontFacing) paper = vec3(0.86, 0.84, 0.76) * 0.9;
            vec3 nn = normalize(vN); if (!gl_FrontFacing) nn = -nn;
            vec3 mcl = texture2D(uMc, (mat3(viewMatrix) * nn).xy * 0.5 + 0.5).rgb / 0.78; // soft matcap: the paper catches light where it bows
            vec3 col = paper * 0.5 * (0.62 + 0.5 * mcl);
            col += vec3(1.0, 0.4, 0.08) * 0.22 * exp(-k * 14.0) * step(0.001, uProg); // the heat ahead of the front
            float ch = 1.0 - smoothstep(0.045, 0.2, k + 0.05 * n); // char band behind the ember: a dark crust
            col = mix(col, vec3(0.015, 0.009, 0.008), ch * 0.99);
            float distv = length(vW - cameraPosition);
            col = mix(col, uBg, (1.0 - exp(-distv * 0.03)) * 0.7);
            float em = (1.0 - smoothstep(0.0, 0.03, k)) * step(0.001, uProg);
            float fl = 0.7 + 0.8 * vnoise(vUv * 38.0 + uTime * 3.0 + uSeed * 9.0);
            vec3 ember = mix(vec3(3.6, 0.7, 0.05), vec3(5.2, 1.3, 0.2), vnoise(vUv * 24.0 + uTime * 2.0)) * fl;
            col = mix(col, ember, em);
            gl_FragColor = vec4(col, 1.0);
          }`,
      })
      list.push({ i, big, sc, base, bs, be, mat, seed: mat.uniforms.uSeed.value, rot0: new THREE.Euler((r() - 0.5) * 0.5, (r() - 0.5) * 0.7, (r() - 0.5) * 1.6) })
    }
    return { list, geo }
  }, [])
  useFrame(({ clock }) => {
    const v = timeline.vortexV
    const rr = clamp01(v / BURN_R)
    const g = group.current
    if (!g) return
    g.visible = v < BURN_R + 0.06
    items.list.forEach((it, k) => {
      const m = g.children[k]
      const prog = sstepJS(it.bs, it.be, rr)
      it.mat.uniforms.uProg.value = prog
      it.mat.uniforms.uTime.value = clock.elapsedTime
      m.visible = prog < 0.995
      const amp = it.big ? 0.45 : 1.5
      m.position.set(it.base.x + Math.sin(it.seed * 9 + rr * 2.2) * rr * 0.5, it.base.y + Math.cos(it.seed * 6 + rr * 1.8) * rr * 0.4, it.base.z + rr * (0.3 + it.seed * 0.7))
      m.rotation.set(it.rot0.x * (it.big ? 0.2 : 1) + Math.sin(it.seed * 7 + rr * 3.0) * rr * amp, it.rot0.y * (it.big ? 0.2 : 1) + Math.cos(it.seed * 5 + rr * 2.5) * rr * amp, it.rot0.z * (it.big ? 0 : 1) + Math.sin(it.seed * 3 + rr * 2.0) * rr * amp * 0.7)
      m.scale.setScalar(it.sc)
    })
  })
  useEffect(() => () => { items.geo.dispose(); items.list.forEach((it) => it.mat.dispose()) }, [items])
  return (
    <group ref={group}>
      {items.list.map((it) => <mesh key={it.i} geometry={items.geo} material={it.mat} frustumCulled={false} />)}
    </group>
  )
}

// ---------- the dark green backdrop behind the burn (a radial gradient with faint chalk workings; fades once the funnel takes over) ----------
let _chalk
function chalkTexture() {
  if (_chalk) return _chalk
  const W = 1024, H = 640
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H)
  const r = rng(515)
  g.strokeStyle = 'rgba(255,255,255,0.8)'; g.fillStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 2
  const glyphs = ['∫ x² dx', 'Σ n⁻²', 'a² + b² = c²', '√(x²+y²)', 'eⁱπ + 1 = 0', 'f′(x)', 'Δy / Δx', 'sin²θ + cos²θ', 'lim n→∞', 'πr²']
  for (let i = 0; i < 34; i++) {
    const x = r() * W, y = r() * H, a = (r() - 0.5) * 0.5
    g.save(); g.translate(x, y); g.rotate(a)
    const q = r()
    if (q < 0.5) { g.font = `italic ${28 + r() * 40}px serif`; g.fillText(glyphs[Math.floor(r() * glyphs.length)], 0, 0) }
    else if (q < 0.7) { g.beginPath(); g.arc(0, 0, 24 + r() * 60, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(0, 0); g.lineTo(30 + r() * 40, 0); g.stroke() }
    else if (q < 0.85) { const w = 50 + r() * 80, h = 30 + r() * 50; g.strokeRect(0, 0, w, h); g.strokeRect(14, -12, w, h); g.beginPath(); g.moveTo(0, 0); g.lineTo(14, -12); g.moveTo(w, 0); g.lineTo(w + 14, -12); g.moveTo(w, h); g.lineTo(w + 14, h - 12); g.stroke() }
    else { g.beginPath(); g.moveTo(0, 0); g.lineTo(80 + r() * 60, 0); g.lineTo(0, -60 - r() * 40); g.closePath(); g.stroke() }
    g.restore()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  _chalk = t
  return t
}
function Backdrop() {
  const mesh = useRef()
  const mat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uChalk: { value: chalkTexture() }, uBg: { value: new THREE.Color(BG) }, uVis: { value: 1 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uChalk; uniform vec3 uBg; uniform float uVis; varying vec2 vUv;
      void main() {
        float rr = length((vUv - vec2(0.5, 0.52)) * vec2(1.0, 1.5));
        vec3 g = mix(vec3(0.018, 0.04, 0.03), vec3(0.008, 0.02, 0.015), smoothstep(0.0, 0.55, rr));
        g = mix(g, uBg, smoothstep(0.45, 0.85, rr));
        g += vec3(0.7, 0.9, 0.78) * texture2D(uChalk, vUv * vec2(2.0, 1.5)).r * 0.05 * (1.0 - smoothstep(0.3, 0.8, rr));
        gl_FragColor = vec4(mix(uBg, g, uVis), 1.0);
      }`,
  }), [])
  useFrame(() => {
    const vis = 1 - sstepJS(0.34, 0.5, timeline.vortexV) // Zero fades the backdrop out while the tunnel (here: the funnel) comes in
    mat.uniforms.uVis.value = vis
    if (mesh.current) mesh.current.visible = vis > 0.002
  })
  useEffect(() => () => mat.dispose(), [mat])
  return (
    <mesh ref={mesh} material={mat} position={[0, VORTEX.billY, -9]} frustumCulled={false}>
      <planeGeometry args={[90, 56]} />
    </mesh>
  )
}

// ---------- embers lifted off the burning pages ----------
function Embers({ count }) {
  const { geo, mat } = useMemo(() => {
    const r = rng(616)
    const g = new THREE.BufferGeometry()
    const a = new Float32Array(count * 4), b = new Float32Array(count * 2)
    for (let i = 0; i < count; i++) {
      a[i * 4] = (r() - 0.5) * 12; a[i * 4 + 1] = r() * 9; a[i * 4 + 2] = -3 + r() * 7; a[i * 4 + 3] = 0.25 + r() * 0.7
      b[i * 2] = r(); b[i * 2 + 1] = 0.5 + r()
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
    g.setAttribute('aA', new THREE.BufferAttribute(a, 4))
    g.setAttribute('aB', new THREE.BufferAttribute(b, 2))
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uVis: { value: 0 }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 aA; attribute vec2 aB; uniform float uTime; uniform float uVis; uniform float uPx;
        varying float vA; varying float vH;
        void main() {
          float y = mod(aA.y + uTime * aA.w, 9.0);
          vec3 p = vec3(aA.x + sin(uTime * 0.9 + aB.x * 40.0) * 0.4, y - 0.5, aA.z + cos(uTime * 0.7 + aB.x * 25.0) * 0.4);
          vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float flick = 0.55 + 0.45 * sin(uTime * (3.0 + aB.x * 6.0) + aB.x * 40.0);
          vA = uVis * flick * smoothstep(0.0, 1.2, y) * (1.0 - smoothstep(6.5, 9.0, y));
          vH = aB.x;
          gl_PointSize = clamp(14.0 * aB.y * uPx / max(0.5, -mv.z), 1.0, 16.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vA; varying float vH;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = pow(max(0.0, 1.0 - d), 2.2) * vA;
          gl_FragColor = vec4(mix(vec3(1.0, 0.3, 0.05), vec3(1.0, 0.75, 0.3), vH) * 1.8 * a, a);
        }`,
    })
    return { geo: g, mat: m }
  }, [count])
  useFrame(({ clock, size, gl }) => {
    const v = timeline.vortexV
    mat.uniforms.uTime.value = clock.elapsedTime
    mat.uniforms.uPx.value = size.height * gl.getPixelRatio() * 0.9
    mat.uniforms.uVis.value = sstepJS(0.0, 0.05, v) * (1 - sstepJS(0.2, 0.3, v))
  })
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  return <points geometry={geo} material={mat} frustumCulled={false} />
}

// ---------- the case studies: the shredding in reverse ----------
// Each case-study board is a sheet of the same shred shader (see Sheet above) fixed in front of the lens. When its hold comes
// (chitHold) the shred progress runs BACK from fully shredded to 0, so the ribbons swirling in the funnel fly together and the
// board re-forms left to right, full screen and flat-lit at its native resolution; it stays readable for the hold, then the
// same progress runs forward and it tears away again. The small drifting chits (Cards) just give way to it.
function CaseSheets({ cfg }) {
  const { camera, gl } = useThree()
  const { geo, items, time } = useMemo(() => {
    const g = sheetGeometry()
    const loader = new THREE.TextureLoader()
    const time = { value: 0 }
    const mc = matcapTexture()
    const small = cfg.shreds < 400
    const items = WALL.map((w, i) => {
      const tex = loader.load(BASE + (small ? w.file : w.full || w.file))
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = gl.capabilities.getMaxAnisotropy()
      const mat = new THREE.ShaderMaterial({
        side: THREE.DoubleSide, transparent: true,
        uniforms: { uMap: { value: tex }, uMc: { value: mc }, uBg: { value: new THREE.Color(BG) }, uTint: { value: new THREE.Color(1, 1, 1) }, uVis: { value: 0 }, uSeed: { value: 0.13 + i * 0.21 }, uWav: { value: 0.0015 }, uMul: { value: 1 }, uPlain: { value: 1 }, uShred: { value: 1.4 }, uTime: time },
        vertexShader: SHEET_VERT, fragmentShader: SHEET_FRAG,
      })
      const mesh = new THREE.Mesh(g, mat)
      mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 6
      return { i, mat, mesh, tex }
    })
    return { geo: g, items, time }
  }, [cfg.shreds])
  useEffect(() => {
    const fw = new THREE.Vector3(), cp = new THREE.Vector3(), cq = new THREE.Quaternion()
    const ASPECT = 2526 / 1785
    items.forEach((it) => {
      it.mesh.onBeforeRender = (renderer, scene, cam) => {
        cam.getWorldPosition(cp); cam.getWorldQuaternion(cq)
        fw.set(0, 0, -1).applyQuaternion(cq)
        const dist = 2.2
        const visH = 2 * dist * Math.tan((cam.fov * Math.PI) / 360), visW = visH * cam.aspect
        const bh = Math.min(visH * 0.9, (visW * 0.94) / ASPECT) // as large as the frame allows, with a small margin
        cp.addScaledVector(fw, dist)
        it.mesh.parent.worldToLocal(cp) // the whirlpool group sits far to the side of the street
        it.mesh.position.copy(cp)
        it.mesh.quaternion.copy(cq)
        it.mesh.scale.set((bh * ASPECT) / SW, bh / SH, 1)
        it.mesh.updateMatrixWorld(true)
      }
    })
    return () => items.forEach((it) => { it.mesh.onBeforeRender = () => {} })
  }, [items])
  useFrame((_, delta) => {
    time.value += Math.min(delta, 0.05)
    if (import.meta.env.DEV) window.__vortexDbg = { u: timeline.vortexU, v: timeline.vortexV, holds: items.map((it) => chitHold(it.i, timeline.vortexU)) }
    for (const it of items) {
      const w = chitHold(it.i, timeline.vortexU)
      const e = w * w * (3 - 2 * w)
      it.mat.uniforms.uShred.value = 1.4 * (1 - e) // 1.4 = fully shredded, 0 = the board, whole
      it.mat.uniforms.uVis.value = sstepJS(0, 0.22, w)
      it.mesh.visible = w > 0.003
    }
  })
  useEffect(() => () => { items.forEach((it) => { it.tex.dispose(); it.mat.dispose() }) }, [items])
  return <group>{items.map((it) => <primitive key={it.i} object={it.mesh} />)}</group>
}

// the glow at the bottom of the whirlpool: fades as the camera comes down onto it, so the last frames are not one brown wash
function CoreGlow() {
  const mat = useRef()
  useFrame(() => { if (mat.current) mat.current.opacity = 0.3 * (1 - 0.82 * sstepJS(0.74, 0.97, timeline.vortexV)) })
  return (
    <sprite position={[0, VORTEX.bottom + 0.5, 0]} scale={[15, 15, 1]}>
      <spriteMaterial ref={mat} map={coreTex} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0.3} />
    </sprite>
  )
}

export default function Vortex({ cfg }) {
  return (
    <group position={[VORTEX.x, VORTEX.y, VORTEX.z]}>
      <Backdrop />
      <FunnelWall />
      <Burn />
      <Embers count={Math.round(cfg.dust * 1.6)} />
      <Sheet cfg={cfg} />
      <Shreds cfg={cfg} />
      <Cards />
      <Sparks count={cfg.dust} ember={false} />
      <CaseSheets cfg={cfg} />
      <CoreGlow />
    </group>
  )
}
