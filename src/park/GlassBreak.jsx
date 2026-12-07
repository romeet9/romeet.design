import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { hold } from './holdLife'
import { useQuality } from './quality'
import { sfx } from './sound'

// The gate, after 0.University's (read from its code and its glass-shard material): when the hold completes the screen is a pane of
// glass in front of you and the box breaks it open. It is real glass in the scene, not a picture of the old frame:
//
//   FRACTURE  a Voronoi fracture around the box. Seeds sit on a logarithmic polar grid (radial cracks + concentric rings, jittered), so the
//             pieces are splinters next to the impact and grow toward the corners, like plate glass struck at one point. A ring of ghost
//             seeds around the box leaves a ragged hole the box shows through. Every shard is a closed solid: front and back faces, a
//             bevelled rim and a side wall, 7 mm thick, with a 0.7 mm gap to its neighbours (the hairline cracks).
//   MATERIAL  MeshPhysicalMaterial with real transmission: the glass refracts what is behind it (index 1.52, the thickness shifts the
//             picture, dispersion splits the colours a little), a procedural frost normal map roughens it the way 0.University's
//             frosting map does, and it is tinted ruby (attenuation) so it reads as a dark glass at first and clears at its thin edges.
//             The rim lights come from a Fresnel term and a fixed key glint added in the shader (the hall's lights are gone by then).
//   PHYSICS   rigid bodies: the crack front runs out from the box (shards release by distance), each gets a velocity that falls off with
//             distance (outward + toward the viewer: the burst comes from behind), a spin that is higher for small shards and tumbles away from
//             the centre, gravity, a little air drag. Slowed to 0.7 so it feels weighty. Shards that pass the camera, or fall away, are hidden.
// The glass lives in camera space (a child of the camera), 0.9 m ahead. Built lazily during the hold, a few shards a frame; costs
// nothing outside the ~3.5 s of the break (the transmission pass only exists while the shards are visible).

const D = 0.9 //          pane distance in front of the camera (m)
const THICK = 0.007 //    glass thickness
const BEVEL = 0.0016 //   rim chamfer
const GAP = 0.0017 //     hairline between shards
const SECTORS = 28
const GROWTH = 1.17 //    ring radius ratio
const TIME_SCALE = 0.55 // slow motion
const GRAVITY = 9.8
const BURST = 1.5 //      m/s at the impact, falling off with distance
const LIFE = 5.5 //       seconds until everything is gone

const rand = (() => { let s = 987654321; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) })()

// ---- the fracture ----
function clip(poly, a, b, gap) {
  // keep the side of the bisector between seeds a and b that is nearest a, moved a little toward a (the gap)
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const d = Math.hypot(dx, dy)
  const nx = dx / d, ny = dy / d
  const m = d / 2 - gap / 2 // plane: (p - a) . n <= m
  const out = []
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length]
    const sp = (p[0] - a[0]) * nx + (p[1] - a[1]) * ny - m
    const sq = (q[0] - a[0]) * nx + (q[1] - a[1]) * ny - m
    if (sp <= 0) out.push(p)
    if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
      const t = sp / (sp - sq)
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
    }
  }
  return out
}

function fracture(W, H, cx, cy, rc) {
  const seeds = [] // { p, ghost }
  const Rmax = Math.hypot(Math.max(W + cx, W - cx), Math.max(H + cy, H - cy)) * 1.06
  // the ghost ring that carves the hole around the box
  for (let k = 0; k < SECTORS; k++) {
    const a = ((k + (rand() - 0.5) * 0.5) / SECTORS) * Math.PI * 2
    const r = rc * (1 + (rand() - 0.5) * 0.18)
    seeds.push({ p: [cx + Math.cos(a) * r, cy + Math.sin(a) * r], ghost: true })
  }
  let r = rc * GROWTH * 1.04
  let ring = 0
  while (r < Rmax * 1.1) {
    const off = rand()
    for (let k = 0; k < SECTORS; k++) {
      const a = ((k + off + (rand() - 0.5) * 0.7) / SECTORS) * Math.PI * 2
      const rr = r * (1 + (rand() - 0.5) * 0.3)
      const p = [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]
      if (Math.abs(p[0]) < W * 1.12 && Math.abs(p[1]) < H * 1.12) seeds.push({ p, ghost: false })
    }
    r *= GROWTH
    ring++
  }
  const polys = []
  for (let i = 0; i < seeds.length; i++) {
    if (seeds[i].ghost) continue
    const s = seeds[i].p
    let poly = [[-W, -H], [W, -H], [W, H], [-W, H]]
    const order = []
    for (let j = 0; j < seeds.length; j++) if (j !== i) order.push([(seeds[j].p[0] - s[0]) ** 2 + (seeds[j].p[1] - s[1]) ** 2, j])
    order.sort((a, b) => a[0] - b[0])
    for (const [d2, j] of order) {
      let far = 0
      for (const v of poly) far = Math.max(far, Math.hypot(v[0] - s[0], v[1] - s[1]))
      if (Math.sqrt(d2) / 2 > far + 1e-4) break
      poly = clip(poly, s, seeds[j].p, GAP)
      if (poly.length < 3) break
    }
    if (poly.length < 3) continue
    let A = 0, gx = 0, gy = 0
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length]
      const c = p[0] * q[1] - q[0] * p[1]
      A += c; gx += (p[0] + q[0]) * c; gy += (p[1] + q[1]) * c
    }
    A /= 2
    if (A < 4e-5) continue
    polys.push({ poly, A, c: [gx / (6 * A), gy / (6 * A)] })
  }
  return polys
}

// ---- one shard as a closed, bevelled solid, centred on its centroid ----
function shardGeometry(poly, c) {
  const P = poly.map((v) => [v[0] - c[0], v[1] - c[1]])
  const n = P.length
  const Q = P.map((v) => { const l = Math.hypot(v[0], v[1]) || 1; const k = Math.max(0.35, 1 - BEVEL * 1.4 / l); return [v[0] * k, v[1] * k] })
  const h = THICK / 2
  const pos = [], nor = [], uv = []
  const push = (a, b, cc, nrm) => {
    // wind to match the stated normal
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
    const vx = cc[0] - a[0], vy = cc[1] - a[1], vz = cc[2] - a[2]
    const cr = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const flip = cr[0] * nrm[0] + cr[1] * nrm[1] + cr[2] * nrm[2] < 0
    const tri = flip ? [a, cc, b] : [a, b, cc]
    for (const v of tri) { pos.push(v[0], v[1], v[2]); nor.push(nrm[0], nrm[1], nrm[2]); uv.push((v[0] + c[0]) * 16, (v[1] + c[1]) * 16) }
  }
  for (let k = 1; k < n - 1; k++) {
    push([Q[0][0], Q[0][1], h], [Q[k][0], Q[k][1], h], [Q[k + 1][0], Q[k + 1][1], h], [0, 0, 1])
    push([Q[0][0], Q[0][1], -h], [Q[k][0], Q[k][1], -h], [Q[k + 1][0], Q[k + 1][1], -h], [0, 0, -1])
  }
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n
    const ex = P[k2][0] - P[k][0], ey = P[k2][1] - P[k][1]
    const el = Math.hypot(ex, ey) || 1
    const ox = ey / el, oy = -ex / el // outward (polygon is counter-clockwise)
    const s = Math.SQRT1_2
    for (const sgn of [1, -1]) {
      // bevel strip between the inset face edge and the outer wall
      push([Q[k][0], Q[k][1], sgn * h], [Q[k2][0], Q[k2][1], sgn * h], [P[k2][0], P[k2][1], sgn * (h - BEVEL)], [ox * s, oy * s, sgn * s])
      push([Q[k][0], Q[k][1], sgn * h], [P[k2][0], P[k2][1], sgn * (h - BEVEL)], [P[k][0], P[k][1], sgn * (h - BEVEL)], [ox * s, oy * s, sgn * s])
    }
    // side wall
    push([P[k][0], P[k][1], h - BEVEL], [P[k2][0], P[k2][1], h - BEVEL], [P[k2][0], P[k2][1], -(h - BEVEL)], [ox, oy, 0])
    push([P[k][0], P[k][1], h - BEVEL], [P[k2][0], P[k2][1], -(h - BEVEL)], [P[k][0], P[k][1], -(h - BEVEL)], [ox, oy, 0])
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return g
}

// ---- frosted-glass micro texture: a periodic fbm height field turned into a tangent-space normal map ----
function frostNormal() {
  const N = 256
  const hgt = new Float32Array(N * N)
  const lattice = (f, seed) => {
    const g = new Float32Array(f * f)
    for (let i = 0; i < g.length; i++) g[i] = (Math.sin(i * 127.1 + seed * 311.7) * 43758.5453) % 1
    return (x, y) => {
      const xi = Math.floor(x * f), yi = Math.floor(y * f)
      const xf = x * f - xi, yf = y * f - yi
      const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf)
      const v = (a, b) => Math.abs(g[((b % f) + f) % f * f + ((a % f) + f) % f])
      return (v(xi, yi) * (1 - sx) + v(xi + 1, yi) * sx) * (1 - sy) + (v(xi, yi + 1) * (1 - sx) + v(xi + 1, yi + 1) * sx) * sy
    }
  }
  const oct = [[8, 0.5, 1], [16, 0.3, 2], [32, 0.22, 3], [64, 0.16, 4], [128, 0.1, 5]].map(([f, a, s]) => [lattice(f, s), a])
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0
    for (const [fn, a] of oct) v += fn(x / N, y / N) * a
    hgt[y * N + x] = v
  }
  const d = new Uint8Array(N * N * 4)
  const H = (x, y) => hgt[((y + N) % N) * N + ((x + N) % N)]
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * 9
    const dy = (H(x, y + 1) - H(x, y - 1)) * 9
    const l = Math.hypot(dx, dy, 1)
    const i = (y * N + x) * 4
    d[i] = (-dx / l * 0.5 + 0.5) * 255
    d[i + 1] = (-dy / l * 0.5 + 0.5) * 255
    d[i + 2] = (1 / l * 0.5 + 0.5) * 255
    d[i + 3] = 255
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

function makeMaterial(lite) {
  const m = new THREE.MeshPhysicalMaterial({
    color: lite ? '#1c0706' : '#ffffff', //  the cheap tier has no refraction: plain smoked glass
    metalness: 0,
    roughness: lite ? 0.18 : 0.05,
    transmission: lite ? 0 : 1,
    transparent: lite,
    opacity: lite ? 0.86 : 1,
    thickness: 0.045, //            how far the picture is shifted through the glass (m)
    ior: 1.52,
    dispersion: 0.55, //            colour fringes at the refracting edges
    attenuationColor: new THREE.Color('#40100c'), // smoked ruby: the flat of a shard is near black, its thin bevels glow red
    attenuationDistance: 0.03,
    normalMap: frostNormal(),
    normalScale: new THREE.Vector2(0.06, 0.06),
    envMapIntensity: 0,
    specularIntensity: 1,
  })
  m.userData.glint = { value: 1 }
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGlint = m.userData.glint
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform float uGlint;\nvoid main() {')
      .replace('#include <opaque_fragment>', /* glsl */ `
        // the hall's lights are gone by now, so the glass carries its own: a Fresnel rim (bright where a face turns edge-on, which is
        // every bevel and every tumbling shard) and a fixed key glint, both added after the refraction
        {
          vec3 gV = normalize(vViewPosition);
          float gf = pow(1.0 - clamp(abs(dot(normal, gV)), 0.0, 1.0), 3.0);
          vec3 gL = normalize(vec3(-0.45, 0.6, 0.65));
          float gs = pow(clamp(dot(reflect(-gL, normal), gV), 0.0, 1.0), 160.0);
          outgoingLight += vec3(1.0, 0.72, 0.62) * (gf * 0.5 + gs * 0.9) * uGlint;
        }
        #include <opaque_fragment>`)
  }
  return m
}

const _q = new THREE.Quaternion()
const _ax = new THREE.Vector3()

export default function GlassBreak() {
  const { camera, scene, gl } = useThree()
  const q = useQuality()
  const lite = q.name === 'low'
  const S = useRef({ group: new THREE.Group(), meshes: [], mat: null, builtFor: '', queue: [], warmed: false, started: false, t: 0, over: false })

  if (import.meta.env.DEV) window.__glass = S.current // dev: inspect the break
  useEffect(() => {
    const s = S.current
    s.group.visible = false
    s.group.position.set(0, 0, 0)
    scene.add(camera) // the glass is a child of the camera, so the camera must be in the scene
    camera.add(s.group)
    return () => {
      camera.remove(s.group)
      for (const m of s.meshes) m.geometry.dispose()
      s.mat && s.mat.dispose()
      s.meshes = []
      s.mat = null
      s.builtFor = ''
    }
  }, [camera, scene])

  useFrame(({ size }, delta) => {
    const s = S.current
    const g = s.group
    // ---------- build (lazily, during the hold) ----------
    if (hold.armed && hold.v > 0.02 && !hold.done && !s.queue.length && !s.builtFor) {
      const tn = Math.tan((camera.fov * Math.PI) / 360) * D
      const hh = tn, ww = tn * camera.aspect
      const cx = (hold.sx / size.width * 2 - 1) * ww
      const cy = -(hold.sy / size.height * 2 - 1) * hh
      const rc = Math.max(0.06, ((hold.sr * 1.12) / (size.height / 2)) * hh)
      s.mat = makeMaterial(lite)
      const polys = fracture(ww * 1.08, hh * 1.08, cx, cy, rc)
      s.queue = polys.map((p) => ({ ...p, r: Math.hypot(p.c[0] - cx, p.c[1] - cy) }))
      s.impact = [cx, cy]
      s.rc = rc
      s.builtFor = `${size.width}x${size.height}`
    }
    if (s.queue.length) {
      for (let k = 0; k < 28 && s.queue.length; k++) {
        const p = s.queue.pop()
        const mesh = new THREE.Mesh(shardGeometry(p.poly, p.c), s.mat)
        mesh.position.set(p.c[0], p.c[1], -D)
        const r = p.r
        const dirx = (p.c[0] - s.impact[0]) / (r || 1), diry = (p.c[1] - s.impact[1]) / (r || 1)
        const rel = Math.max(0, r - s.rc)
        const mass = Math.max(0.3, Math.sqrt(p.A) / 0.05) // 1 ~ a 5 cm shard
        const fall = 1 / (0.5 + rel / 0.16)
        const jit = 0.75 + rand() * 0.5
        const spin = (7 / (1 + Math.sqrt(p.A) / 0.06)) * (0.6 + rand() * 0.8)
        // tumble axis: mostly tangential (the shard flips away from the centre like a petal), partly random
        _ax.set(-diry, dirx, 0).multiplyScalar(0.65).add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.9)).normalize()
        mesh.userData = {
          p0: new THREE.Vector3(p.c[0], p.c[1], -D),
          tr: 0.03 + rel / 2.6 + rand() * 0.05, //            the crack front crosses the pane in about a third of a second
          v0: new THREE.Vector3(dirx * BURST * fall * jit / Math.pow(mass, 0.35), diry * BURST * fall * jit / Math.pow(mass, 0.35), (0.12 + rand() * 0.5) * (0.3 + fall)),
          w0: _ax.clone().multiplyScalar(spin),
          vel: new THREE.Vector3(), w: new THREE.Vector3(), out: false, dead: false,
        }
        mesh.visible = true
        s.meshes.push(mesh)
        g.add(mesh)
      }
    }
    // compile the glass program ahead of the break (a throwaway compile with the shards visible)
    if (!s.queue.length && s.meshes.length && !s.warmed) {
      s.warmed = true
      g.visible = true
      try { gl.compile(scene, camera) } catch (e) { /* ignore */ }
      g.visible = false
    }
    // ---------- scrolled back out of the box scene: reset ----------
    if (!hold.done) {
      if (s.started) {
        s.started = false
        s.over = false
        s.t = 0
        g.visible = false
        for (const m of s.meshes) {
          const u = m.userData
          m.position.copy(u.p0); m.quaternion.identity(); u.vel.set(0, 0, 0); u.w.set(0, 0, 0); u.out = false; u.dead = false; m.visible = true
        }
      }
      return
    }
    if (!s.meshes.length || s.over) return
    // ---------- the break ----------
    if (!s.started) { s.started = true; s.t = 0; g.visible = true; sfx.glass() }
    const dt = Math.min(delta, 0.04) * TIME_SCALE * ((import.meta.env.DEV && window.__glassK) || 1) // dev: window.__glassK = 0.15 plays it in slow motion
    s.t += dt
    let alive = 0
    for (const m of s.meshes) {
      const u = m.userData
      if (u.dead) continue
      alive++
      if (!u.out) {
        if (s.t >= u.tr) { u.out = true; u.vel.copy(u.v0); u.w.copy(u.w0); m.position.copy(u.p0); m.quaternion.identity() }
        else {
          // the creak just before a shard lets go: a hairline shiver
          const k = Math.max(0, 1 - (u.tr - s.t) / 0.09)
          if (k > 0) { const a = Math.sin(s.t * 190 + u.tr * 400) * k * 0.0005; m.position.set(u.p0.x + a, u.p0.y - a * 0.7, u.p0.z + a * 0.5); _q.setFromAxisAngle(_ax.set(0, 0, 1), a * 6); m.quaternion.copy(_q) }
          continue
        }
      }
      u.vel.multiplyScalar(Math.exp(-0.32 * dt))
      u.vel.y -= GRAVITY * dt
      m.position.addScaledVector(u.vel, dt)
      const wl = u.w.length()
      if (wl > 1e-4) { _q.setFromAxisAngle(_ax.copy(u.w).multiplyScalar(1 / wl), wl * dt); m.quaternion.premultiply(_q) }
      u.w.multiplyScalar(Math.exp(-0.18 * dt))
      if (m.position.z > -0.05 || m.position.y < -2.2 || Math.abs(m.position.x) > 3.2) { u.dead = true; m.visible = false }
    }
    if (alive === 0 || s.t > LIFE) { s.over = true; g.visible = false }
  })
  return null
}
