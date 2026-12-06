// The sky island after the Box of Secrets: a tiny floating island with one desk, one chair and a notebook. You land in the
// chair and read; every scroll turns one page of the notebook, by a hand (yours) you see in front of you.
// Pure functions of the chapter's scroll share u (0..1): the camera (CameraRig) and the page / hand state (Island.jsx).
//
//   arrival  ARRIVE_PX   out of the white you are already in the chair; a slow look round the place (desk, tree and its sun, far
//                        islands, sky) as you scroll, then back to the monitor
//   lean     LEAN_PX     leaning in over the title page
//   then, for each of the L leaves: a turn (TURN_PX: the hand reaches the corner, lifts, flips, lets go) and a dwell
//   (DWELL_PX) where the new right-hand page (a case-study board) fills the frame to read.
import { WALL } from './cases'

export const ISLAND = { x: 2400, y: 0, z: 0 }
export const R_ISLAND = 2.4 // radius of the island's top
export const DESK_Y = 0.74 //  desk top
export const PAGE_W = 0.297 // a page, A4 landscape (m); the board's own proportion is 2526 x 1785
export const PAGE_H = PAGE_W * (1785 / 2526)
export const NB_Z = 0.04 //    notebook centre, depth on the desk (the viewer sits at +z, the top of the page points to -z)
export const COVER_T = 0.006 // cover board thickness
export const BLOCK_T = 0.010 // the page block under the loose leaves, each side
export const LEAF_T = 0.0016 // visible spacing between leaves
export const L = WALL.length // leaves that turn: the title page, then every board but the last (which is the block's top page)
export const Y0 = DESK_Y + COVER_T + BLOCK_T // top of the page block

export const ARRIVE_PX = 1300 // the seated look-around of the whole place (was the fly-in over the rim)
export const LEAN_PX = 260
export const TURN_PX = 420
export const DWELL_PX = 560
export const ISLAND_PX = ARRIVE_PX + LEAN_PX + L * (TURN_PX + DWELL_PX)

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t) }
const smoother = (t) => { t = clamp01(t); return t * t * t * (t * (t * 6 - 15) + 10) }
const DEG = Math.PI / 180

// Where the chapter is: a = arrival 0..1, lean = 0..1 (leaning in), page = k + f (k whole pages already turned, f the turn in
// progress 0..1, linear in scroll; Island.jsx shapes it).
export function chapter(u) {
  const x = clamp01(u) * ISLAND_PX
  if (x < ARRIVE_PX) return { a: x / ARRIVE_PX, lean: 0, page: 0, f: 0 }
  let y = x - ARRIVE_PX
  const lean = smoother(y / LEAN_PX)
  y -= LEAN_PX
  if (y < 0) return { a: 1, lean, page: 0, f: 0 }
  for (let k = 0; k < L; k++) {
    if (y < TURN_PX) return { a: 1, lean: 1, page: k + y / TURN_PX, f: y / TURN_PX }
    y -= TURN_PX
    if (y < DWELL_PX) return { a: 1, lean: 1, page: k + 1, f: 0 }
    y -= DWELL_PX
  }
  return { a: 1, lean: 1, page: L, f: 0 }
}

// the turn's own shape: the hand reaches the corner, pinches, carries the leaf over, lets go and goes home
export const T_REACH = 0.04 //  the leaf starts to lift (was the hand's reach, now unused: no hand)
export const T_FLIP = 0.96 //   the leaf has landed
export const flipOf = (f) => smoother((f - T_REACH) / (T_FLIP - T_REACH)) // 0..1, the leaf's own flip

// ---- the leaf's bend (shared by the vertex shader and the hand, which follows the free corner) ----
// A leaf of length W is a curve whose tangent angle is th0 + k s (s from the spine): th0 turns 0 -> PI, k is a curl that
// peaks while the corner is lifted (the corner leads) and is gone again when the leaf lies down.
export const KC = 1.5 // curl (radians over the whole page) at its peak
export function leafBend(ff) {
  const th0 = Math.PI * ff
  const kw = KC * Math.sin(Math.PI * ff) * (1 - ff) * 2
  return { th0, k: kw / PAGE_W }
}
// point on the bent leaf at arc length s: [x, y] relative to the spine (y above the leaf's flat level)
export function leafPoint(th0, k, s) {
  if (Math.abs(k) < 1e-5) return [s * Math.cos(th0), s * Math.sin(th0)]
  return [(Math.sin(th0 + k * s) - Math.sin(th0)) / k, -(Math.cos(th0 + k * s) - Math.cos(th0)) / k]
}
// rest height of leaf i, on the right (before it turns) and on the left (after)
export const leafY = (i, ff) => lerp(Y0 + (L - i) * LEAF_T, Y0 + (i + 1) * LEAF_T, smooth(ff))

// ---- the camera ----
export const view = { aspect: 16 / 9 } // set by CameraRig each frame
// the monitor you read on stands in front of the chair; the case studies are shown on its screen
export const SCREEN = { x: -1.08, z: -0.3, tilt: -0.1 } // panel foot x / z on the desk, and its back-tilt (rad)
const SEAT = [SCREEN.x, 1.27, 0.98]
const SEAT_AIM = [SCREEN.x, 0.98, SCREEN.z - 0.05]
const P0 = [2.9, -2.9, 5.4] //  start: below and in front of the island, looking up at the rock
const P0_AIM = [0, -0.7, 0]
const P1 = [2.5, 0.9, 3.6] //   control: over the rim
const bez = (a, b, c, t) => { const s = 1 - t; return s * s * a + 2 * s * t * b + t * t * c }

function reading() {
  // a camera in front of the screen, along its normal, framing it to fill the view
  const SW = 0.598, SH = 0.336
  const visH = Math.max(SH / 0.94, SW / (0.94 * view.aspect))
  const fov = 30
  const d = visH / (2 * Math.tan((fov / 2) * DEG))
  const tl = SCREEN.tilt
  const n = [0, -Math.sin(tl), Math.cos(tl)] // the screen's normal (it leans back)
  const aim = [SCREEN.x, DESK_Y + 0.3 + 0.0013, SCREEN.z - 0.06 + 0.0134]
  return { p: [aim[0], aim[1] + n[1] * d, aim[2] + n[2] * d], aim, fov }
}

const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]

// The look round from the chair: [t, yaw offset (deg, + = left), pitch (deg)], eased key to key (like the hall's LOOK_KEYS)
const LOOK_KEYS = [
  [0.0, 0, -12], //   the desk and both monitors, while the white fades
  [0.1, 0, -12],
  [0.28, 24, 5], //  left, a little up: the tree, the sun coming through its leaves onto the desk
  [0.44, 58, 3], //   far left: toward the sun over the sea of cloud, the floating islands
  [0.6, -38, 5], //   across to the right: the lamp, the side table, the far islands and falls
  [0.78, 14, 27], //  up: sky, clouds, the gulls
  [1.0, 0, -12], //   back to the monitor
]
function lookFrom(t) {
  t = clamp01(t)
  for (let i = 1; i < LOOK_KEYS.length; i++) {
    const [t1, y1, p1] = LOOK_KEYS[i]
    const [t0, y0, p0] = LOOK_KEYS[i - 1]
    if (t <= t1) {
      const k = smoother((t - t0) / (t1 - t0))
      return { yaw: lerp(y0, y1, k), pitch: lerp(p0, p1, k) }
    }
  }
  return { yaw: 0, pitch: -12 }
}

export function islandPose(u) {
  const c = chapter(u)
  let p, aim, fov
  if (c.a < 1) {
    const l = lookFrom(c.a)
    const yw = l.yaw * DEG, pt = l.pitch * DEG
    p = SEAT
    aim = [p[0] - Math.sin(yw) * Math.cos(pt) * 5, p[1] + Math.sin(pt) * 5, p[2] - Math.cos(yw) * Math.cos(pt) * 5]
    fov = lerp(50, 60, smooth(c.a / 0.1)) - 10 * smooth((c.a - 0.88) / 0.12) // a little wider for the look round, back to 50 as it ends
  } else {
    const r = reading()
    const e = c.lean
    p = lerp3(SEAT, r.p, e)
    aim = lerp3(SEAT_AIM, r.aim, e)
    fov = lerp(50, r.fov, e)
  }
  // dev only: window.__islandCam = { p: [x,y,z], aim: [x,y,z], fov } looks at anything from anywhere (hand, rock, birds)
  if (import.meta.env.DEV && typeof window !== 'undefined' && window.__islandCam) { p = window.__islandCam.p; aim = window.__islandCam.aim; fov = window.__islandCam.fov || 40 }
  // the head is never quite still
  const t = typeof performance !== 'undefined' ? performance.now() / 1000 : 0
  const calm = 1
  p = [p[0] + 0.0012 * Math.sin(t * 0.9) * calm, p[1] + 0.0016 * Math.sin(t * 0.7 + 1.3) * calm, p[2]]
  const dx = aim[0] - p[0], dy = aim[1] - p[1], dz = aim[2] - p[2]
  const len = Math.hypot(dx, dy, dz) || 1
  return {
    x: ISLAND.x + p[0],
    y: ISLAND.y + p[1],
    z: ISLAND.z + p[2],
    yaw: Math.atan2(-dx, -dz) / DEG,
    pitch: Math.asin(dy / len) / DEG,
    roll: 0,
    fov,
  }
}

// how far leaf i has turned (0 on the right .. 1 lying on the left), from the chapter state
export function leafFlip(i, c) {
  if (c.page <= i) return 0
  if (c.page >= i + 1) return 1
  return flipOf(c.page - i)
}
