// Rigid-body physics for the paper in the whirlpool (CPU, a few hundred bodies per frame). Every strip or chit is a thin
// plate in moving air:
//  - gravity;
//  - aerodynamic drag on the plate: quadratic across its face (-kn |vn| vn along the normal), a little along it (kt), both
//    measured against the AIR's velocity (the vortex wind below), so a plate is carried round by the swirl and slowed by it;
//  - an aerodynamic torque that turns the plate broadside to the relative wind (ki * vn * n x v_rel): with inertia it
//    overshoots, so a falling strip flutters and tumbles the way real paper does, with a little turbulence on top;
//  - rotational damping;
//  - anchored bodies (the chits) hang on a soft spring (position + orientation), like paper on a thread in a gale.
// Not simulated: collisions between sheets (they pass through each other) and the camera's own wake.
import { VORTEX, funnelR } from './vortexPath'

export const G = 2.4 // effective gravity (m/s^2): the paper is giant (an A4 sheet 2.7 m wide), so it falls like slow motion

// the air: a swirl round the funnel axis, a downdraught, and a pull toward each body's preferred radius in the funnel
export function windAt(out, x, y, z, fac) {
  const r = Math.hypot(x, z) + 1e-4
  const yy = Math.min(y, VORTEX.top)
  const rt = funnelR(yy) * fac
  const om = 0.16 + 0.85 / (r + 1)
  const vt = om * r
  const vr = Math.max(-1.6, Math.min(1.6, 1.1 * (rt - r)))
  const u = Math.max(0, Math.min(1, (y - VORTEX.bottom) / (VORTEX.top - VORTEX.bottom)))
  const cx = x / r, sz = z / r
  out[0] = -sz * vt + cx * vr
  out[1] = -(0.9 + 0.9 * (1 - u))
  out[2] = cx * vt + sz * vr
}

export class Bodies {
  constructor(n) {
    this.n = n
    this.p = new Float64Array(n * 3)
    this.v = new Float64Array(n * 3)
    this.q = new Float64Array(n * 4)
    this.w = new Float64Array(n * 3)
    for (let i = 0; i < n; i++) this.q[i * 4 + 3] = 1
    this.kn = new Float64Array(n).fill(1.2)
    this.fac = new Float64Array(n).fill(0.7)
    this.free = null //       Uint8Array: 0 = held (not simulated)
    this.anchor = null //     Float64Array(n*3): hang point (with K), restQ: Float64Array(n*4) (with Kr)
    this.restQ = null
    this.kt = 0.3
    this.ki = 1.6
    this.kd = 0.7
    this.noise = 1.2
    this.grav = G
    this.K = 0
    this.D = 0
    this.Kr = 0
  }
}

const _w = [0, 0, 0]
export function stepBodies(B, dt) {
  const { n, p, v, q, w } = B
  for (let i = 0; i < n; i++) {
    if (B.free && !B.free[i]) continue
    const i3 = i * 3, i4 = i * 4
    const px = p[i3], py = p[i3 + 1], pz = p[i3 + 2]
    windAt(_w, px, py, pz, B.fac[i])
    const vx = v[i3], vy = v[i3 + 1], vz = v[i3 + 2]
    const qx = q[i4], qy = q[i4 + 1], qz = q[i4 + 2], qw = q[i4 + 3]
    const nx = 2 * (qx * qz + qw * qy), ny = 2 * (qy * qz - qw * qx), nz = 1 - 2 * (qx * qx + qy * qy)
    const rx = vx - _w[0], ry = vy - _w[1], rz = vz - _w[2]
    const vn = rx * nx + ry * ny + rz * nz
    const fn = -B.kn[i] * Math.abs(vn) * vn
    const kt = B.kt
    let ax = fn * nx - kt * (rx - vn * nx)
    let ay = fn * ny - kt * (ry - vn * ny) - B.grav
    let az = fn * nz - kt * (rz - vn * nz)
    if (B.K) {
      ax += -B.K * (px - B.anchor[i3]) - B.D * vx
      ay += -B.K * (py - B.anchor[i3 + 1]) - B.D * vy
      az += -B.K * (pz - B.anchor[i3 + 2]) - B.D * vz
    }
    // torque: turn broadside to the relative wind, damp, shake with turbulence
    let wx = w[i3], wy = w[i3 + 1], wz = w[i3 + 2]
    const ti = B.ki * vn
    let tx = ti * (ny * rz - nz * ry) - B.kd * wx + (Math.random() - 0.5) * B.noise
    let ty = ti * (nz * rx - nx * rz) - B.kd * wy + (Math.random() - 0.5) * B.noise
    let tz = ti * (nx * ry - ny * rx) - B.kd * wz + (Math.random() - 0.5) * B.noise
    if (B.Kr) { // soft orientation spring toward the rest pose: e = qr * conj(q)
      const a = B.restQ, bx = -qx, by = -qy, bz = -qz, bw = qw
      const ex = a[i4 + 3] * bx + a[i4] * bw + a[i4 + 1] * bz - a[i4 + 2] * by
      const ey = a[i4 + 3] * by - a[i4] * bz + a[i4 + 1] * bw + a[i4 + 2] * bx
      const ez = a[i4 + 3] * bz + a[i4] * by - a[i4 + 1] * bx + a[i4 + 2] * bw
      const ew = a[i4 + 3] * bw - a[i4] * bx - a[i4 + 1] * by - a[i4 + 2] * bz
      const s = ew < 0 ? -2 * B.Kr : 2 * B.Kr
      tx += s * ex; ty += s * ey; tz += s * ez
    }
    wx += tx * dt; wy += ty * dt; wz += tz * dt
    const wl = Math.hypot(wx, wy, wz)
    if (wl > 8) { const k = 8 / wl; wx *= k; wy *= k; wz *= k }
    w[i3] = wx; w[i3 + 1] = wy; w[i3 + 2] = wz
    v[i3] = vx + ax * dt; v[i3 + 1] = vy + ay * dt; v[i3 + 2] = vz + az * dt
    p[i3] = px + v[i3] * dt; p[i3 + 1] = py + v[i3 + 1] * dt; p[i3 + 2] = pz + v[i3 + 2] * dt
    // q += 0.5 dt (w, 0) * q
    const h = 0.5 * dt
    let nqx = qx + h * (wx * qw + wy * qz - wz * qy)
    let nqy = qy + h * (-wx * qz + wy * qw + wz * qx)
    let nqz = qz + h * (wx * qy - wy * qx + wz * qw)
    let nqw = qw + h * (-wx * qx - wy * qy - wz * qz)
    const ql = 1 / Math.hypot(nqx, nqy, nqz, nqw)
    q[i4] = nqx * ql; q[i4 + 1] = nqy * ql; q[i4 + 2] = nqz * ql; q[i4 + 3] = nqw * ql
  }
}

// fixed sub-steps for a frame of dt seconds
export function stepFrame(B, dt) {
  dt = Math.min(dt, 0.05)
  const steps = Math.max(1, Math.ceil(dt / 0.0085))
  const h = dt / steps
  for (let s = 0; s < steps; s++) stepBodies(B, h)
}

// a uniformly random orientation (written into q at offset i4)
export function randomQuat(q, i4, r = Math.random) {
  const u1 = r(), u2 = r() * 2 * Math.PI, u3 = r() * 2 * Math.PI
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1)
  q[i4] = a * Math.sin(u2); q[i4 + 1] = a * Math.cos(u2); q[i4 + 2] = b * Math.sin(u3); q[i4 + 3] = b * Math.cos(u3)
}
