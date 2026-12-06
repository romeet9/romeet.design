// The whirlpool after the box: its geometry (a funnel round the Y axis) and the camera path through it.
// Pure functions of the chapter share v (0..1), used by CameraRig (the camera) and Vortex.jsx (where the clippings hang).
//   v 0.00 - 0.20  in front of the burning pages (the camera rolls a little as they tumble and burn away)
//   v 0.18 - 0.32  the roll unwinds (the flip) and a fresh A4 sheet appears and is shredded, front sweeping left to right
//   v 0.32 - 0.50  the camera dips over the falling strips and looks down into the funnel
//   v 0.50 - 1.00  a spiral descent down the throat of the whirlpool, torn paper and clippings swirling round you
import { WALL } from './cases'
export const VORTEX = { x: 2400, y: 0, z: 0, top: 2, bottom: -34, billY: 3.0, billW: 5.2, billH: 2.3 }

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t) }
const smoother = (t) => { t = clamp01(t); return t * t * t * (t * (t * 6 - 15) + 10) }
const DEG = Math.PI / 180
export const A_END = 0.32 //  facing the page: burn, flip, shred
export const C_START = 0.5 // the spiral descent begins

// the funnel: radius of the paper stream at height y (wide at the top, a narrow throat at the bottom)
export const funnelR = (y) => {
  const u = clamp01((y - VORTEX.bottom) / (VORTEX.top - VORTEX.bottom))
  return 1.5 + 6.0 * Math.pow(u, 1.6)
}
export const TURNS = 2.6 // revolutions of the camera down the throat
export const CAM_K = 0.3 // camera radius as a share of the funnel radius (inside the stream)
export const THETA0 = Math.PI / 2

// stage C (the descent) as a function of t in 0..1
export const descent = (t) => {
  const s = 0.5 * (t + smooth(t)) * (1 - 0 * t)
  const y = lerp(1.2, VORTEX.bottom + 3, s)
  const r = Math.max(1.0, funnelR(y) * CAM_K)
  const th = THETA0 - 2 * Math.PI * TURNS * s // anticlockwise seen from above
  return { s, y, r, th, x: r * Math.cos(th), z: r * Math.sin(th) }
}
const lerpAngle = (a, b, t) => {
  let d = ((b - a + 540) % 360) - 180
  return a + d * t
}
const yawOf = (dx, dz) => (Math.atan2(-dx, -dz) / DEG)

export function vortexCam(v) {
  v = clamp01(v)
  // stage A / B: facing the note, then over its remains
  const C0 = descent(0)
  // the fly-through (Zero: the camera gains on the sheets 25 % of its travel): slow while the pages burn, then it sweeps past the tilted sheets
  const A = { x: 0, y: VORTEX.billY, z: 8.0 - 1.0 * smooth(v / 0.17) - 3.8 * smoother((v - 0.16) / 0.2) }
  const Bt = smoother((v - A_END) / (C_START - A_END))
  const AB = { x: lerp(A.x, C0.x, Bt), y: lerp(VORTEX.billY, C0.y, Bt), z: lerp(A.z, C0.z, Bt) }
  const pitchAB = lerp(0, -38, Bt)
  const yawAB = lerp(0, yawOf(Math.sin(C0.th) * 1, -Math.cos(C0.th) * 1), 0) // facing the note
  // the roll: it builds while the pages burn and tumble, then unwinds fast (Zero's flip) as the fresh sheet appears
  const rollA = -34 * smooth(v / 0.16) * (1 - smoother((v - 0.17) / 0.09))
  const pitchBob = 5 * Math.sin(Math.PI * clamp01((v - 0.17) / 0.09)) // a small nod at the flip
  if (v < C_START) return { x: AB.x, y: AB.y, z: AB.z, yaw: yawAB + 6 * Math.sin(v * 5) * (1 - Bt), pitch: pitchAB + pitchBob, roll: rollA + 3 * Math.sin(v * 3) * (1 - Bt), fov: lerp(46, 58, Bt) }
  // stage C: the helix, looking along the way down with a lean toward the axis
  const t = (v - C_START) / (1 - C_START)
  const c = descent(t)
  const a = descent(Math.min(1, t + 0.012))
  let dx = a.x - c.x, dy = a.y - c.y, dz = a.z - c.z
  const len = Math.hypot(dx, dy, dz) || 1
  dx /= len; dy /= len; dz /= len
  // blend the travel direction with a look toward the axis (so the wall of paper stays in view)
  const ix = -c.x, iz = -c.z, il = Math.hypot(ix, iz) || 1
  const lx = dx * 0.78 + (ix / il) * 0.34
  const lz = dz * 0.78 + (iz / il) * 0.34
  const ly = dy * 0.9 - 0.12
  const m = Math.hypot(lx, ly, lz)
  const yawC = yawOf(lx / m, lz / m)
  const pitchC = Math.asin(ly / m) / DEG
  const k = smoother(t / 0.18) // the turn from facing the note into the spiral
  const yawFrom = yawAB
  return {
    x: c.x,
    y: c.y,
    z: c.z,
    yaw: lerpAngle(yawFrom, yawC, k),
    pitch: lerp(pitchAB, pitchC, k),
    roll: -9 * smooth(t / 0.15) * (1 - 0.8 * smooth((t - 0.85) / 0.15)),
    fov: lerp(58, 66, smooth(t / 0.3)) - 6 * smooth((t - 0.9) / 0.1),
  }
}

// CameraRig pose (world coordinates)
export const vortexPose = (v) => {
  const c = vortexCam(v)
  return { x: VORTEX.x + c.x, y: VORTEX.y + c.y, z: VORTEX.z + c.z, yaw: c.yaw, pitch: c.pitch, roll: c.roll, fov: c.fov }
}

// ---------- the chits (case-study boards) and their holds ----------
// Each board hangs on the camera's path. When it reaches the viewfinder it locks to the centre of the screen and the camera
// stands still for HOLD_PX of scroll (two mouse-wheel notches), then it lets go and the descent goes on. The scroll share u of
// the whirlpool is therefore longer than the path alone: warpV(u) maps it to the path parameter v (flat while a board is held).
export const VB_PX = 6200 //   px of scroll along the path itself (burn + flip + shred, then the descent)
export const HOLD_PX = 360 //  the hold: a board fully re-formed and readable (about 3-4 wheel notches)
export const HOLD_RAMP = 240 // px for the strips to fly together into the board, and to tear away again
export const CHIT_T = (i) => 0.2 + (0.66 * i) / Math.max(1, WALL.length - 1)
export const CHIT_V = (i) => C_START + (1 - C_START) * CHIT_T(i) // where the camera meets board i
const HOLD_V = (i) => CHIT_V(i) - 0.012
export const VORTEX_PX = VB_PX + WALL.length * HOLD_PX
const holdStart = (i) => HOLD_V(i) * VB_PX + i * HOLD_PX // scroll px (from the start of the whirlpool) where hold i begins
export function warpV(u) {
  const x = clamp01(u) * VORTEX_PX
  for (let i = 0; i < WALL.length; i++) {
    const s = holdStart(i)
    if (x < s) return (x - i * HOLD_PX) / VB_PX
    if (x < s + HOLD_PX) return HOLD_V(i)
  }
  return clamp01((x - WALL.length * HOLD_PX) / VB_PX)
}
// how firmly board i is held on the centre of the screen (0 free .. 1 locked), for scroll share u
export function chitHold(i, u) {
  const x = clamp01(u) * VORTEX_PX
  const s = holdStart(i)
  if (x <= s - HOLD_RAMP || x >= s + HOLD_PX + HOLD_RAMP) return 0
  if (x < s) return smooth((x - (s - HOLD_RAMP)) / HOLD_RAMP)
  if (x <= s + HOLD_PX) return 1
  return 1 - smooth((x - s - HOLD_PX) / HOLD_RAMP)
}
