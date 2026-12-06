import { rng } from './rand'

// Cloud sprites baked off the main thread (see cloudBake.worker.js)
// ---- cumulus, baked once from a real 3D density field ----
// Each cloud shape is a cluster of metaballs eroded by fractal noise (the cauliflower edge), then ray-marched
// front to back with a short march toward the sun for self-shadowing. Two lightings are baked per shape (sun
// behind the viewer / sun behind the cloud, with a silver lining); the vertex shader blends them by view angle.
const CLOUD_SHAPES = 3
function hash3(x, y, z, sd) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1442695041) + Math.imul(sd, 2246822519)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
function vnoise(x, y, z, sd) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  let fx = x - xi, fy = y - yi, fz = z - zi
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz)
  const h = (a, b, c) => hash3(xi + a, yi + b, zi + c, sd)
  const x00 = h(0, 0, 0) + (h(1, 0, 0) - h(0, 0, 0)) * fx, x10 = h(0, 1, 0) + (h(1, 1, 0) - h(0, 1, 0)) * fx
  const x01 = h(0, 0, 1) + (h(1, 0, 1) - h(0, 0, 1)) * fx, x11 = h(0, 1, 1) + (h(1, 1, 1) - h(0, 1, 1)) * fx
  const y0 = x00 + (x10 - x00) * fy, y1 = x01 + (x11 - x01) * fy
  return y0 + (y1 - y0) * fz
}
// each octave is rotated, so the lattice of the value noise never lines up between octaves
function fbm3(x, y, z, sd, oct) {
  let a = 0.5, t = 0
  for (let i = 0; i < oct; i++) {
    t += a * vnoise(x, y, z, sd + i)
    const nx = 0.0 * x + 1.6 * y + 1.2 * z, ny = -1.6 * x + 0.72 * y - 0.96 * z, nz = -1.2 * x - 0.96 * y + 1.28 * z
    x = nx; y = ny; z = nz; a *= 0.5
  }
  return t
}
function billow3(x, y, z, sd, oct) {
  let a = 0.5, t = 0
  for (let i = 0; i < oct; i++) {
    const u = 2 * vnoise(x, y, z, sd + i) - 1
    t += a * (1 - Math.sqrt(u * u + 0.04) / 1.0198) // a soft crease, not a sharp one
    const nx = 0.0 * x + 1.7 * y + 1.28 * z, ny = -1.7 * x + 0.77 * y - 1.02 * z, nz = -1.28 * x - 1.02 * y + 1.36 * z
    x = nx; y = ny; z = nz; a *= 0.5
  }
  return t
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

function cloudDensity(seed, GX, GY, GZ) {
  const r = rng(seed)
  const balls = []
  for (let i = 0; i < 28; i++) {
    const cx = (r() * 2 - 1) * 0.76
    const body = Math.max(0, 1 - Math.abs(cx) / 0.95)
    const rad = 0.05 + r() * 0.15 * (0.35 + body) + (i < 5 ? 0.07 : 0)
    const cy = rad * 0.62 + 0.05 + r() * 0.34 * body * body * (i % 3 === 0 ? 1.5 : 1)
    balls.push([cx, cy, (r() - 0.5) * 0.36, rad])
  }
  const g = new Float32Array(GX * GY * GZ)
  for (let iz = 0; iz < GZ; iz++) {
    const z = -0.5 + (iz + 0.5) / GZ
    for (let iy = 0; iy < GY; iy++) {
      const y = (iy + 0.5) / GY
      for (let ix = 0; ix < GX; ix++) {
        const x = -1 + (2 * (ix + 0.5)) / GX
        let f = 0
        for (const b of balls) {
          const dx = x - b[0], dy = y - b[1], dz = (z - b[2]) * 1.25
          const d2 = dx * dx + dy * dy + dz * dz, r2 = b[3] * b[3]
          if (d2 < r2) { const t = 1 - d2 / r2; f += t * t * 1.5 }
        }
        const n1 = fbm3(x * 2.4 + seed, y * 2.4, z * 2.4, seed, 3)
        const n2 = billow3(x * 6.5, y * 6.5 + seed, z * 6.5, seed + 9, 5)
        f += (n1 - 0.5) * 0.75 + (n2 - 0.5) * 0.95 * (1.35 - Math.min(f, 1))
        let d = sstep(0.14, 0.9, f)
        d *= sstep(0.0, 0.065, y) * sstep(1.0, 0.86, y) * sstep(1.0, 0.82, Math.abs(x)) * sstep(0.5, 0.36, Math.abs(z))
        g[(iz * GY + iy) * GX + ix] = d
      }
    }
  }
  return g
}

function bakeCloud(grid, GX, GY, GZ, W, H, light, back, out, ox, oy, stride) {
  const NZ = 30, dz = 1 / NZ, LS = 0.06
  const L = light
  const at = (ix, iy, iz) => (ix < 0 || iy < 0 || iz < 0 || ix >= GX || iy >= GY || iz >= GZ ? 0 : grid[(iz * GY + iy) * GX + ix])
  const lookup = (x, y, z) => {
    if (y < 0 || y >= 1 || Math.abs(x) >= 1 || Math.abs(z) >= 0.5) return 0
    const gx = (x + 1) * 0.5 * GX - 0.5, gy = y * GY - 0.5, gz = (z + 0.5) * GZ - 0.5
    const x0 = Math.floor(gx), y0 = Math.floor(gy), z0 = Math.floor(gz)
    const fx = gx - x0, fy = gy - y0, fz = gz - z0
    const l = (a, b, t) => a + (b - a) * t
    return l(
      l(l(at(x0, y0, z0), at(x0 + 1, y0, z0), fx), l(at(x0, y0 + 1, z0), at(x0 + 1, y0 + 1, z0), fx), fy),
      l(l(at(x0, y0, z0 + 1), at(x0 + 1, y0, z0 + 1), fx), l(at(x0, y0 + 1, z0 + 1), at(x0 + 1, y0 + 1, z0 + 1), fx), fy),
      fz
    )
  }
  for (let ty = 0; ty < H; ty++) {
    const y = (ty + 0.5) / H
    const amb0 = sstep(0.0, 0.9, y)
    for (let tx = 0; tx < W; tx++) {
      const x = -1 + (2 * (tx + 0.5)) / W
      let T = 1, ar = 0, ag = 0, ab = 0
      for (let k = 0; k < NZ; k++) {
        const z = 0.5 - (k + 0.5) * dz
        const d = lookup(x, y, z)
        if (d < 0.004) continue
        let tl = 0
        for (let s = 1; s <= 5; s++) tl += lookup(x + L[0] * LS * s * 1.2, y + L[1] * LS * s * 1.2, z + L[2] * LS * s * 1.2)
        const lt = Math.exp(-tl * LS * 1.2 * 5.2)
        const ao = 0.66 + 0.34 * sstep(0.0, 0.5, y)
        let sun = lt * 1.0
        if (back) sun += Math.pow(lt, 0.55) * (1 - Math.min(1, d * 1.3)) * 0.7 // silver lining on the thin edges
        const sr = 1.0, sg = 0.94, sb = 0.84
        const cr = (0.46 + 0.34 * amb0) * 0.98 * ao + sr * sun
        const cg = (0.56 + 0.32 * amb0) * 0.98 * ao + sg * sun
        const cb = (0.76 + 0.23 * amb0) * 0.98 * ao + sb * sun
        const a = 1 - Math.exp(-d * 12 * dz)
        const w = T * a
        ar += cr * w; ag += cg * w; ab += cb * w
        T *= 1 - a
        if (T < 0.015) break
      }
      const al = 1 - T
      const o = ((oy + ty) * stride + ox + tx) * 4
      const q = (v) => Math.max(0, Math.min(255, (v * 255) | 0))
      if (al > 0.003) { out[o] = q(ar / al); out[o + 1] = q(ag / al); out[o + 2] = q(ab / al) }
      else { out[o] = q(0.7 + 0.1 * amb0); out[o + 1] = q(0.78 + 0.1 * amb0); out[o + 2] = q(0.92) }
      out[o + 3] = q(al)
    }
  }
}

export function bakeAtlas(low) {
  const W = low ? 320 : 512, H = W / 2
  const GX = low ? 128 : 208, GY = low ? 64 : 104, GZ = low ? 32 : 52
  const stride = W * CLOUD_SHAPES
  const out = new Uint8Array(stride * H * 2 * 4)
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l) }
  const front = norm([-0.5, 0.78, 0.5]) // sun behind the viewer, high and to the left
  const behind = norm([-0.42, 0.62, -0.66]) // sun behind the cloud
  for (let sh = 0; sh < CLOUD_SHAPES; sh++) {
    const grid = cloudDensity(101 + sh * 37, GX, GY, GZ)
    bakeCloud(grid, GX, GY, GZ, W, H, front, false, out, sh * W, 0, stride)
    bakeCloud(grid, GX, GY, GZ, W, H, behind, true, out, sh * W, H, stride)
  }
  return { out, stride, h: H * 2 }
}
