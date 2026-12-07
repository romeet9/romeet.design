import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { ICON, WALK_Z, WALK_END_X, AVENUE, STEPS_FRONT_X, BANK, STATION, CASE_X, BAY } from './layout'
import { WALL } from './cases'
import { STAIRS, STAIR_TOP_Z, STAIR_BOT_Z, LAND_Z, stairFloor } from './Stairwell'
import { HALL, hallToWorld } from './InteriorCinematicV2'
import { timeline } from './timeline'
import { HALL_EXPOSURE, STATION_EXPOSURE, VORTEX_EXPOSURE, ISLAND_EXPOSURE } from './cinema'

import { hold, updateHold, quake } from './holdLife'
import { BOX_PX, BOX_S, BOX_TOP, BOX_FLOOR, boxSwell } from './boxLife'
import { VORTEX, vortexPose, warpV, VORTEX_PX } from './vortexPath'
import { islandPose, ISLAND_PX, view as islandView } from './islandPath'

const DEG = Math.PI / 180
let ASPECT = 1.6 // viewport aspect, set every frame (the lens for the open book depends on it)

// ---------- beat boundaries (scroll progress 0..1) ----------
// The story now opens across the avenue from the Blade bank (no bench, no walk through the park). The outdoor
// beats occupy progress 0..K; everything from the steps onward keeps its tuned absolute boundaries.
const K = 350 / 600
export const BEAT = {
  HOLD_END: 0.05 * K, //   opening frame: standing at the kerb, the bank dead ahead, idle breathing
  DOWN_END: 0.14 * K, //   head dips from the facade to the crossing ahead (no zoom: the FOV stays 55)
  WALK_END: 1.0 * K, //    walk across the avenue to the foot of the steps (0.583)
  CLIMB_END: 0.68, //      climb the ten bank steps to the doors
  DOOR_OPEN_START: 0.645, // (overlaps) the bronze doors swing inward...
  DOOR_OPEN_END: 0.73, //  ...fully open
  GLOW_START: 0.655, //    warm-white light pours out of the gap onto the steps
  ENTER_END: 0.79, //      through the doorway; white-out ramps from FLASH_START to here (peak white)
  FLASH_START: 0.735,
  SWAP: 0.8, //            at peak white the park is swapped for the banking hall
  WHITE_END: 0.815, //     hold on white, then fade to reveal the hall by FLASH_OUT_END
  FLASH_OUT_END: 0.865,
  HALL_LOOK_END: 0.91, //  stand still at the entrance and look around the hall (windows, ceiling, tellers)
  HALL_END: 0.97, //       then walk (only as you scroll) and come to rest before the notebook
  BOOK_OPEN_START: 1.0, // you leave the book and walk round its plinth toward the subway door on the far wall
  // ---- the subway (a third world) ----
  SUB_DOOR_START: 1.045, // the subway doors swing open as you reach them: a tiled stairwell going down
  SUB_DOOR_END: 1.085,
  DOOR_ARRIVE: 1.09, //     standing in the doorway: now down the stairs
  SUB_FLASH_START: 1.17, // turning right at the foot of the stairs, the white-out ramps up
  SUB_SWAP: 1.205, //       at peak white the hall is swapped for the subway platform
  SUB_WHITE_END: 1.22,
  SUB_FADE_END: 1.27, //    the platform appears, the whole train standing along it
  ST_WALK_START: 1.3, //    six or seven steps along the platform...
  ST_WALK_END: 1.37, //     ...turning to face the train, in front of a door
  SPOT_END: 1.43, //        the first case-study board is lit and framed, the rest of the station dims
  SUB_END: 1.58, //         then the camera moves bay to bay along the wall, one full board at a time (read)
  VORTEX_END: 1.16, //      the whirlpool after the box (BOOK_OPEN_START .. here); the subway beats above are parked (USE_SUBWAY)
}
import { USE_SUBWAY, USE_ISLAND, STOP_AT_BOX } from './storyFlags'
export { USE_SUBWAY, USE_ISLAND, STOP_AT_BOX } // (re-exported: other files import them from here)
const WORLD_EXPOSURE = USE_ISLAND ? ISLAND_EXPOSURE : VORTEX_EXPOSURE
const END_P = STOP_AT_BOX ? BEAT.HALL_END : USE_SUBWAY ? BEAT.SUB_END : BEAT.VORTEX_END
const LOOK_START = BEAT.FLASH_OUT_END - 0.025 // the head starts turning around the hall here
// Minimum real time (s) each beat may take, however fast you scroll: caps the walk at a calm stroll.
const WALK_SPEED = 7 // m/s peak (fast scrolling glides; the gait fades out above a stroll, see gaitFade)
const RAMP = 0.12 // fraction of the walk spent accelerating / decelerating
const MIN_SECONDS = { SUB_WALK: 16, STAIRS: 9, SUB_WHITE: 1.0, SUB_FADE: 1.6, ST_LOOK: 3.5, ST_WALK: 6, SPOT: 3.5, SUB_READ: 0.5, HOLD: 0.3, DOWN: 0.9, CLIMB: 4.5, ENTER: 3.4, WHITE: 1.0, WHITE_FADE: 1.2, LOOK: 10, WALK_IN: 10, HALL: 6.0, REST: 15, VORTEX: 26 } // LOOK: the head turning around the hall
const SCROLL_SMOOTH = 0.5 // s, critically damped glide on the raw scroll position (outdoors, before the bank)
const SCROLL_SMOOTH_BANK = 0.9 // s, an even softer glide from the bank steps onward
const SCROLL_SMOOTH_READ = 0.12 // s, reading the case-study wall: the view tracks the scroll almost one to one, no glide of its own
const SCROLL_SMOOTH_HALL = 0.45 // s, inside the hall: smooth, but it stops soon after you stop scrolling

// ---------- gait ----------
const STEP = 0.72 // metres per step
const BOB = 0.022 // vertical bob (peak to trough), 2x step frequency
const SWAY = 0.01 // lateral sway, once per stride
const SWAY_ROLL = 0.35 // degrees
const HEEL_PITCH = 0.5 // degrees
const GAIT_RAMP = 1.6 // metres over which the bob fades in / out

// ---------- poses (metres, degrees; yaw + = left, so -90 faces +x toward the bank) ----------
// Opening pose: on the park side of the avenue, one metre back from the kerb, eyes on the Blade facade.
const EYE = 1.68
export const START = { x: AVENUE.x0 - 1, y: EYE, z: WALK_Z, yaw: -90, pitch: 12, roll: 0, fov: 55 }
const iconDist = (from) => Math.hypot(ICON.x - from.x, ICON.y - from.y, ICON.z - from.z)
const DOWN = { ...START, pitch: -20, fov: 55 }
const END = { x: WALK_END_X, y: EYE, z: WALK_Z, yaw: -90, pitch: 22, roll: 0, fov: 55 } // door + glyph framed above
const WALK_LEN = END.x - START.x

// ---------- the bank steps, the doorway and the hall ----------
const STEP_RISE = 0.2
const STEP_TREAD = 0.42
const NOSINGS = Array.from({ length: 10 }, (_, i) => STEPS_FRONT_X + STEP_TREAD * i)
const DOOR_X = BANK.x // door plane
const CLIMB_TO = DOOR_X - 1.4 // stand before the doors
const ENTER_TO = DOOR_X + 2.4 // well inside the glowing vestibule at peak white
const HALL_START_Z = 17 // hall-local z where you appear after the white-out
const HALL_REST_Z = HALL.bookZ + 1.15 // ~1.2 m from the book, looking down at it ~20°
// Tilt up a little from looking straight at the book, so at rest the book sits below the "Everything was Messedup" text
// (as in the Paper frame) instead of under it. More tilt = the book lower in the frame.
const REST_TILT = 6 // degrees
const restPitch = -Math.atan2(1.68 - HALL.bookY, HALL_REST_Z - HALL.bookZ) / DEG + REST_TILT

// the way out: round the plinth (the stanchion ring is closed at the back) and down the hall to the subway door
const DOOR_LZ = HALL.zEnd + 0.5 // standing in the doorway
const SIDE = 3.4 // metres to the side of the plinth the path swings
// ---------- the platform ----------
const ST0 = { x: STATION.x + CASE_X - 5.2, z: STATION.z + 4.4 } // arrival: at the tail of the train, looking down the platform
const ST1 = { x: STATION.x + CASE_X, z: STATION.z + 2.2 } //    in front of the first board, facing the tracks (-z); 2.2 keeps clear of the columns (z = 1, radius 0.55) when moving bay to bay

// ---------- maths ----------
const clamp01 = (v) => Math.min(1, Math.max(0, v))
const lerp = (a, b, t) => a + (b - a) * t
const sstep = (a, b, v) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const smoother = (t) => {
  t = clamp01(t)
  return t * t * t * (t * (t * 6 - 15) + 10)
}
// accelerate over RAMP, cruise at constant speed, decelerate over RAMP (velocity continuous, zero at ends)
function cruise(t) {
  t = clamp01(t)
  const a = RAMP
  const v = 1 / (1 - a) // cruise speed so that the total distance is 1
  if (t < a) return (v * t * t) / (2 * a)
  if (t > 1 - a) return 1 - (v * (1 - t) * (1 - t)) / (2 * a)
  return v * (t - a / 2)
}
const beatT = (p, a, b) => clamp01((p - a) / (b - a))
const mix = (A, B, t) => {
  const o = {}
  for (const k in A) o[k] = lerp(A[k], B[k], t)
  return o
}

// Ground under the walker along the path: kerb lip at the park edge, the avenue, then up onto the sidewalk
function groundAt(x) {
  const lip = 0.07 * Math.exp(-(((x - (AVENUE.x0 - 0.1)) / 0.3) ** 2))
  const road = -0.01 * sstep(AVENUE.x0 - 0.2, AVENUE.x0 + 0.2, x)
  const kerbUp = 0.09 * sstep(AVENUE.x1 - 0.1, AVENUE.x1 + 0.4, x)
  return lip + road + kerbUp
}

// Eye height above the sidewalk while climbing: each riser lifts the eye by STEP_RISE, eased over the tread
function stepsAt(x) {
  let h = 0.08
  NOSINGS.forEach((nx, i) => (h += (i === 0 ? STEP_RISE - 0.08 : STEP_RISE) * sstep(nx - 0.12, nx + 0.24, x)))
  return h
}
const stepPulse = (x) => NOSINGS.reduce((a, nx) => a + Math.exp(-(((x - nx - 0.05) / 0.16) ** 2)), 0)

// 1 at a stroll, fading to 0 (a smooth glide) as walking speed rises, so fast scrolling never looks like running
let gaitFade = 1

// Gait offsets for a distance walked d (of total L), facing yaw (deg)
function gait(d, L, yawDeg, scale = 1) {
  const ramp = sstep(0, GAIT_RAMP, d) * sstep(L, L - GAIT_RAMP, d) * scale
  const ph = (d / STEP) * Math.PI * 2 // one cycle per step
  const bob = BOB * ramp * (0.5 - (0.5 + 0.5 * Math.cos(ph))) // lowest at heel strike
  const sway = SWAY * ramp * Math.sin(ph / 2) // one cycle per stride
  const heel = Math.pow(Math.max(0, Math.cos(ph)), 6)
  const y = yawDeg * DEG
  return { dx: Math.cos(y) * sway, dz: -Math.sin(y) * sway, dy: bob, roll: SWAY_ROLL * ramp * Math.sin(ph / 2), pitch: -HEEL_PITCH * heel * ramp }
}

// The whole timeline: progress (0..1) -> camera pose + depth-of-field settings
export function poseAt(p) {
  let pose
  let focus = 30
  let bokeh = 0
  if (p < BEAT.HOLD_END) {
    pose = { ...START }
  } else if (p < BEAT.DOWN_END) {
    const t = beatT(p, BEAT.HOLD_END, BEAT.DOWN_END)
    pose = mix(START, DOWN, smoother(t)) // just the head dipping: no zoom, no rack focus
    focus = iconDist(START)
  } else if (p < BEAT.WALK_END) {
    const t = beatT(p, BEAT.DOWN_END, BEAT.WALK_END)
    const d = WALK_LEN * cruise(t)
    const x = START.x + d
    const g = gait(d, WALK_LEN, -90, gaitFade)
    pose = {
      x: x + g.dx,
      y: START.y + g.dy + groundAt(x),
      z: WALK_Z + g.dz,
      yaw: -90,
      // head lifts from the road to level, then up to the door and glyph as he arrives
      pitch: lerp(DOWN.pitch, 0, smoother(t / 0.3)) + lerp(0, END.pitch, smoother((t - 0.72) / 0.28)) + g.pitch,
      roll: g.roll,
      fov: 55,
    }
  } else if (p < BEAT.CLIMB_END) {
    // climb the steps: each riser lifts the eye, with a small forward pitch as the foot lands on it
    const t = beatT(p, BEAT.WALK_END, BEAT.CLIMB_END)
    const x = lerp(END.x, CLIMB_TO, cruise(t))
    const g = gait(x - END.x, CLIMB_TO - END.x, -90, gaitFade * 0.7)
    pose = {
      x,
      y: START.y + stepsAt(x) + g.dy,
      z: WALK_Z + g.dz,
      yaw: -90,
      pitch: lerp(END.pitch, 6, smoother(t / 0.6)) - 1.4 * stepPulse(x),
      roll: g.roll,
      fov: 55,
    }
  } else if (p < BEAT.SWAP) {
    // through the opening doors into the light
    const t = beatT(p, BEAT.CLIMB_END, BEAT.ENTER_END)
    const x = lerp(CLIMB_TO, ENTER_TO, smoother(t))
    const g = gait(x - CLIMB_TO, ENTER_TO - CLIMB_TO, -90, gaitFade * 0.6)
    pose = { x, y: START.y + 2.0 + g.dy, z: WALK_Z + g.dz, yaw: -90, pitch: lerp(6, 2, smoother(t)), roll: g.roll, fov: lerp(55, 60, smoother(t)) }
  } else {
    // inside the banking hall (hall-local z decreasing = world +x)
    if (p < BEAT.HALL_LOOK_END) {
      // stand at the entrance while the white fades, then a slow look around the whole hall
      const [hx, , hz] = hallToWorld(0, 0, HALL_START_Z)
      const lt = beatT(p, LOOK_START, BEAT.HALL_LOOK_END)
      const look = lookAround(lt)
      return {
        pose: { x: hx, y: 1.68, z: hz, yaw: -90 + look.yaw, pitch: look.pitch, roll: 0, fov: lerp(60, 58, lt) },
        focus,
        bokeh,
      }
    }
    if (!USE_SUBWAY && p >= BEAT.BOOK_OPEN_START) return { pose: USE_ISLAND ? islandPose(beatT(p, BEAT.BOOK_OPEN_START, BEAT.VORTEX_END)) : vortexPose(warpV(beatT(p, BEAT.BOOK_OPEN_START, BEAT.VORTEX_END))), focus, bokeh }
    if (!USE_SUBWAY && p >= BEAT.HALL_END) return { pose: boxPose(p), focus, bokeh }
    if (p >= BEAT.SUB_SWAP) return { pose: stationPose(p), focus, bokeh }
    if (p >= BEAT.DOOR_ARRIVE) return { pose: stairsPose(p), focus, bokeh }
    if (p >= BEAT.BOOK_OPEN_START) return { pose: exitPose(p), focus, bokeh }
    if (p >= BEAT.HALL_END) return { pose: readPose(p), focus, bokeh }
    // walk in, come to rest before the book
    const t = beatT(p, BEAT.HALL_LOOK_END, BEAT.HALL_END)
    const d = (HALL_START_Z - HALL_REST_Z) * cruise(t)
    const lz = HALL_START_Z - d
    const g = gait(d, HALL_START_Z - HALL_REST_Z, -90, gaitFade)
    const [wx, , wz] = hallToWorld(0, 0, lz)
    pose = {
      x: wx + g.dx,
      y: 1.68 + g.dy,
      z: wz + g.dz,
      yaw: -90,
      pitch: lerp(2, restPitch, smoother((t - 0.55) / 0.45)) + g.pitch,
      roll: g.roll,
      fov: lerp(58, 55, smoother(t / 0.3)),
    }
  }
  return { pose, focus, bokeh }
}

// The Box of Secrets: the head stays on the box while its lid opens, the camera drifts in and rises over it, then dives
// down through the opening (the lens widens, speed builds) into the light. Hall-local metres: the box is at x 0, z = bookZ.
const BOX_Y = HALL.bookY - 0.1 // base plate height (see InteriorCinematicV2 BookShrine)
const BOX_TOP_Y = BOX_Y + BOX_TOP * BOX_S
const BOX_FLOOR_Y = BOX_Y + BOX_FLOOR * BOX_S
function boxPose(p) {
  const c = beatT(p, BEAT.HALL_END, BEAT.BOOK_OPEN_START)
  const a = smoother(beatT(c, 0.05, 0.5)) //     drift in and rise over the box
  const d = beatT(c, 0.5, 0.93) //               the dive
  const dy = d * d * (3 - 2 * d) * 0.55 + d * d * d * 0.45 // eases in, then falls
  const lzApproach = lerp(HALL_REST_Z, HALL.bookZ + 0.36, a)
  const yApproach = lerp(1.68, BOX_TOP_Y + 0.62, a)
  const lz = lerp(lzApproach, HALL.bookZ, smoother(d / 0.6))
  const y = lerp(yApproach, BOX_FLOOR_Y + 0.12, dy)
  const [wx, , wz] = hallToWorld(0, 0, lz)
  const pitchA = lerp(restPitch, -Math.atan2(yApproach - (BOX_TOP_Y - 0.05), lzApproach - HALL.bookZ) / DEG, a)
  const pitch = lerp(pitchA, -89, smoother(d / 0.8))
  const fov = lerp(lerp(55, 44, a), 96, smoother(d))
  return { x: wx, y, z: wz, yaw: -90, pitch, roll: 0, fov, exactFov: true }
}

// Leaving the book: swing round the plinth, then straight down the hall to the subway door, the head turning to it
function exitPose(p) {
  const t = beatT(p, BEAT.BOOK_OPEN_START, BEAT.DOOR_ARRIVE)
  const u = cruise(t)
  const lz = lerp(HALL_REST_Z, DOOR_LZ, u)
  const lx = SIDE * smoother(u / 0.25) * (1 - smoother((u - 0.55) / 0.25))
  const d = (HALL_REST_Z - lz) * 1.2
  const g = gait(d, (HALL_REST_Z - DOOR_LZ) * 1.2, -90, gaitFade)
  const dlx = -lx
  const dlz = HALL.zEnd - 3.2 - lz // looking down the stairwell
  const k = smoother(u / 0.4)
  const [wx, , wz] = hallToWorld(lx, 0, lz)
  return {
    x: wx + g.dx,
    y: 1.68 + g.dy,
    z: wz + g.dz,
    yaw: lerp(-90, Math.atan2(dlz, -dlx) / DEG, k),
    pitch: lerp(restPitch, Math.atan2(1.0 - 1.68, Math.hypot(dlx, dlz)) / DEG, k) + g.pitch,
    roll: g.roll,
    fov: 55,
  }
}

// Through the door and down the stairs: 1.7 m flat, 16 steps, then the landing where the stair turns right
const DZ = DOOR_LZ - LAND_Z // straight-ahead distance from the doorway to the middle of the landing
const STAIR_LEN = DZ + 1.8 // ...and a little way along the corridor to the right
function stairsPose(p) {
  const t = beatT(p, BEAT.DOOR_ARRIVE, BEAT.SUB_SWAP)
  const s = STAIR_LEN * cruise(t)
  const d = s - DZ
  const k = 0.16
  const lz = DOOR_LZ - 0.5 * (s + DZ - Math.sqrt(d * d + k)) // smooth min(s, DZ): rounds the corner
  const lx = 0.5 * (d + Math.sqrt(d * d + k))
  const [wx, , wz] = hallToWorld(lx, 0, lz)
  return {
    x: wx,
    y: 1.68 + stairFloor(lz),
    z: wz,
    yaw: -90 - 90 * smoother((s - (DZ - 1.4)) / 2.2), // turn right at the foot of the flight
    pitch: -10.4 * (1 - smoother((s - (DZ - 3.4)) / 2.6)),
    roll: 0,
    fov: 55,
  }
}

// On the platform: arrive looking down its length, walk six or seven steps, turn to face the case-study wall across
// the tracks, then step up toward the edge as the wall is lit.
// Reading the wall: after the first board is framed, each scroll stretch dwells on a board (55%) then glides one
// bay along to the next. Returns the fractional board index (0 .. boards - 1).
const DWELL = 0.55
export function boardFocus(p) {
  const n = WALL.length
  const r = beatT(p, BEAT.SPOT_END, BEAT.SUB_END)
  const u = Math.min(r * (n - 1), n - 1 - 1e-6)
  const i = Math.floor(u)
  const f = smoother((u - i - DWELL) / (1 - DWELL))
  return r >= 1 ? n - 1 : i + f
}
function stationPose(p) {
  const t = beatT(p, BEAT.ST_WALK_START, BEAT.ST_WALK_END)
  const k = smoother(beatT(p, BEAT.ST_WALK_END, BEAT.SPOT_END))
  const dist = (ST1.x - ST0.x) * cruise(t) + BAY * boardFocus(p)
  const bob = 0.022 * Math.sin((2 * Math.PI * dist) / 0.72) * sstep(0, 0.12, t) * (1 - sstep(0.85, 1, t))
  return {
    x: ST0.x + dist,
    y: 1.68 + bob,
    z: lerp(ST0.z, ST1.z, smoother((t - 0.25) / 0.75)),
    yaw: lerp(-66, 0, smoother((t - 0.4) / 0.6)),
    pitch: lerp(-2, 0, smoother(t)) + 4.2 * k, // up toward the middle of the boards (2.25 m)
    roll: 0,
    fov: lerp(55, 29, k), // zoomed so one 4 m board fills the screen with a margin for the case-study pill
  }
}

// Look-around inside the hall: [t, yaw offset (deg, + = left), pitch (deg)], eased segment to segment
const LOOK_KEYS = [
  [0.0, 0, 4],
  [0.28, 52, 7], //   left: the tall windows and their light
  [0.52, 8, 30], //   up: the coffered ceiling and the oculus over the book
  [0.78, -52, 6], //  right: the teller cages and the clock wall
  [1.0, 0, 2], //     back to the book ahead
]
function lookAround(t) {
  t = clamp01(t)
  for (let i = 1; i < LOOK_KEYS.length; i++) {
    const [t1, y1, p1] = LOOK_KEYS[i]
    const [t0, y0, p0] = LOOK_KEYS[i - 1]
    if (t <= t1) {
      const k = smoother((t - t0) / (t1 - t0))
      return { yaw: lerp(y0, y1, k), pitch: lerp(p0, p1, k) }
    }
  }
  return { yaw: 0, pitch: 2 }
}

// Speed limit per beat, in progress units per second
const SPANS = [
  [BEAT.HOLD_END, BEAT.HOLD_END / MIN_SECONDS.HOLD],
  [BEAT.DOWN_END, (BEAT.DOWN_END - BEAT.HOLD_END) / MIN_SECONDS.DOWN],
  // peak walking speed = WALK_LEN / (1 - RAMP) / duration  ->  duration = WALK_LEN / (1 - RAMP) / WALK_SPEED
  [BEAT.WALK_END, (BEAT.WALK_END - BEAT.DOWN_END) / (WALK_LEN / (1 - RAMP) / WALK_SPEED)],
  [BEAT.CLIMB_END, (BEAT.CLIMB_END - BEAT.WALK_END) / MIN_SECONDS.CLIMB],
  [BEAT.ENTER_END, (BEAT.ENTER_END - BEAT.CLIMB_END) / MIN_SECONDS.ENTER], // white-out ramp >= ~1.6 s
  [BEAT.WHITE_END, (BEAT.WHITE_END - BEAT.ENTER_END) / MIN_SECONDS.WHITE],
  // the white fades out, then the slow look around the hall (windows, ceiling, tellers): never faster than LOOK_SECONDS,
  // however fast you scroll
  [LOOK_START, (LOOK_START - BEAT.WHITE_END) / MIN_SECONDS.WHITE_FADE],
  [BEAT.HALL_LOOK_END, (BEAT.HALL_LOOK_END - LOOK_START) / MIN_SECONDS.LOOK],
  [BEAT.HALL_END, (BEAT.HALL_END - BEAT.HALL_LOOK_END) / MIN_SECONDS.WALK_IN], //  the slow walk in to the book (~13 m)
  [BEAT.BOOK_OPEN_START, (1 - BEAT.HALL_END) / MIN_SECONDS.REST],
  ...(USE_SUBWAY
    ? [
    [BEAT.DOOR_ARRIVE, (BEAT.DOOR_ARRIVE - BEAT.BOOK_OPEN_START) / MIN_SECONDS.SUB_WALK], //  round the plinth to the subway door
    [BEAT.SUB_SWAP, (BEAT.SUB_SWAP - BEAT.DOOR_ARRIVE) / MIN_SECONDS.STAIRS], //                  down the stairs
    [BEAT.SUB_WHITE_END, (BEAT.SUB_WHITE_END - BEAT.SUB_SWAP) / MIN_SECONDS.SUB_WHITE],
    [BEAT.SUB_FADE_END, (BEAT.SUB_FADE_END - BEAT.SUB_WHITE_END) / MIN_SECONDS.SUB_FADE],
    [BEAT.ST_WALK_START, (BEAT.ST_WALK_START - BEAT.SUB_FADE_END) / MIN_SECONDS.ST_LOOK],
    [BEAT.ST_WALK_END, (BEAT.ST_WALK_END - BEAT.ST_WALK_START) / MIN_SECONDS.ST_WALK],
    [BEAT.SPOT_END, (BEAT.SPOT_END - BEAT.ST_WALK_END) / MIN_SECONDS.SPOT],
    [BEAT.SUB_END, (BEAT.SUB_END - BEAT.SPOT_END) / MIN_SECONDS.SUB_READ],
      ]
    : [[BEAT.VORTEX_END, (BEAT.VORTEX_END - BEAT.BOOK_OPEN_START) / MIN_SECONDS.VORTEX]]),
  [9, 1],
]

// door swing, heaven glow, white-out and the world swap, all from progress (fully reversible)
const FK = USE_ISLAND ? 0.4 : 1 // the island chapter is long: its white fades over the first ~200 px of scroll, not 10 % of the chapter
function fxAt(p) {
  timeline.p = p
  timeline.door = clamp01((p - BEAT.DOOR_OPEN_START) / (BEAT.DOOR_OPEN_END - BEAT.DOOR_OPEN_START))
  timeline.glow = p < BEAT.SWAP ? sstep(BEAT.GLOW_START, BEAT.FLASH_START + 0.015, p) : 0
  const flash1 = p < BEAT.ENTER_END ? sstep(BEAT.FLASH_START, BEAT.ENTER_END, p) : 1 - sstep(BEAT.WHITE_END, BEAT.FLASH_OUT_END, p)
  const boxPhase = !USE_SUBWAY && p >= BEAT.HALL_END // the Box of Secrets, then the whirlpool
  const bc = beatT(p, BEAT.HALL_END, BEAT.BOOK_OPEN_START) // box chapter share
  const vv = beatT(p, BEAT.BOOK_OPEN_START, BEAT.VORTEX_END) // whirlpool share
  timeline.vortex = !USE_SUBWAY && p >= BEAT.BOOK_OPEN_START
  timeline.vortexU = vv
  timeline.vortexV = warpV(vv)
  timeline.flash = boxPhase ? (bc < 1 && vv === 0 ? sstep(0.8, 0.99, bc) : 1 - sstep(0, 0.09 * FK, vv)) : p < BEAT.SUB_FLASH_START ? flash1 : p < BEAT.SUB_SWAP ? sstep(BEAT.SUB_FLASH_START, BEAT.SUB_SWAP, p) : 1 - sstep(BEAT.SUB_WHITE_END, BEAT.SUB_FADE_END, p)
  timeline.interior = p >= BEAT.SWAP // indoors: the hall, then the subway
  timeline.station = USE_SUBWAY && p >= BEAT.SUB_SWAP
  timeline.subDoor = clamp01((p - BEAT.SUB_DOOR_START) / (BEAT.SUB_DOOR_END - BEAT.SUB_DOOR_START))
  timeline.spot = sstep(BEAT.ST_WALK_END + 0.004, BEAT.SPOT_END, p)
  timeline.bookC = beatT(p, BEAT.HALL_END, BEAT.BOOK_OPEN_START) // the book chapter 0..1 (OpenBook.jsx)
  // Eye adaptation, a pure function of progress (so scrubbing back and forth is exact). Daylight is 1.
  // The pupil closes a little as the blazing doorway fills the view, then the light swamps it (white-out,
  // with bloom swelling); in the hall the dark-adapted eye opens up slowly over the first part of the walk.
  if (boxPhase) {
    if (vv === 0) {
      // sucked into the box: the light swells to white (the same swell as at the bank doors)
      timeline.exposure = HALL_EXPOSURE * Math.exp(Math.log(5) * sstep(0.78, 1, bc) ** 1.6)
      timeline.veil = sstep(0.93, 1, bc)
    } else {
      // out of the white into the whirlpool
      const adapt = sstep(0, 0.1 * FK, vv)
      timeline.exposure = WORLD_EXPOSURE * Math.exp(Math.log(7) * (1 - adapt) ** 1.4)
      timeline.veil = 1 - sstep(0, 0.07 * FK, vv)
    }
  } else if (p < BEAT.SWAP) {
    const squint = 1 - 0.25 * sstep(BEAT.GLOW_START, BEAT.FLASH_START, p)
    timeline.exposure = squint * Math.exp(Math.log(9) * sstep(BEAT.FLASH_START + 0.01, BEAT.ENTER_END, p) ** 1.6)
    timeline.veil = sstep(BEAT.ENTER_END - 0.03, BEAT.ENTER_END, p)
  } else if (p < BEAT.SUB_FLASH_START) {
    const adapt = sstep(BEAT.WHITE_END, BEAT.HALL_LOOK_END - 0.01, p)
    timeline.exposure = HALL_EXPOSURE * Math.exp(Math.log(0.1) * (1 - adapt) ** 1.4)
    timeline.veil = 1 - sstep(BEAT.WHITE_END, BEAT.FLASH_OUT_END - 0.015, p)
  } else if (p < BEAT.SUB_SWAP) {
    // stepping into the stairwell light: the same swell to white as at the bank doors
    timeline.exposure = HALL_EXPOSURE * Math.exp(Math.log(5) * sstep(BEAT.SUB_FLASH_START, BEAT.SUB_SWAP, p) ** 1.6)
    timeline.veil = sstep(BEAT.SUB_SWAP - 0.03, BEAT.SUB_SWAP, p)
  } else {
    const adapt = sstep(BEAT.SUB_WHITE_END, BEAT.SUB_FADE_END, p)
    timeline.exposure = STATION_EXPOSURE * Math.exp(Math.log(0.12) * (1 - adapt) ** 1.4)
    timeline.veil = 1 - sstep(BEAT.SUB_WHITE_END, BEAT.SUB_FADE_END - 0.015, p)
  }
}
const maxRate = (p) => SPANS.find(([end]) => p < end)[1]

// Critically damped smoothing (SmoothDamp)
function smoothDamp(cur, target, vel, smoothTime, dt) {
  const omega = 2 / smoothTime
  const x = omega * dt
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  const change = cur - target
  const temp = (vel.v + omega * change) * dt
  vel.v = (vel.v - omega * temp) * exp
  return target + (change + temp) * exp
}

const AT_PARAM = import.meta.env.DEV && new URLSearchParams(location.search).has('at') ? Number(new URLSearchParams(location.search).get('at')) : null

// ---------- scroll -> progress ----------
// The outdoor part (kerb across the avenue -> foot of the bank steps) takes 1.6 screen heights of scrolling.
// From the bank onward the scroll is measured in metres instead: one mouse-wheel notch (~100 px) = two steps
// (2 x 0.72 m), so the climb, the doors and the hall walk are slow and deliberate. Walking segments are
// scaled by 1/(1 - RAMP) because the walk cruises a little faster than its average while it ramps in and out.
const OUTDOOR_SCREENS = 1.6
const PX_PER_M = 100 / (2 * STEP)
const WALK_K = 1 / (1 - RAMP)
const POST_ALL = [
  // [beat end, scroll px for the stretch that ends there]
  [BEAT.CLIMB_END, Math.round((CLIMB_TO - END.x) * PX_PER_M * WALK_K)], //       up the steps (~8.8 m)
  [BEAT.ENTER_END, Math.round(Math.max(400, (ENTER_TO - CLIMB_TO) * PX_PER_M))], // doors open, into the light
  [BEAT.WHITE_END, 150], //                                                         hold on white
  [BEAT.HALL_LOOK_END, 800], //                                                     fade in + look around the hall
  [BEAT.HALL_END, Math.round((HALL_START_Z - HALL_REST_Z) * PX_PER_M * WALK_K)], // walk to the book (~12.9 m)
  [1, BOX_PX], //                                                                        the box opens and you are sucked in (boxLife.js)
  ...(USE_SUBWAY
    ? [
    [BEAT.DOOR_ARRIVE, Math.round((HALL_REST_Z - DOOR_LZ) * PX_PER_M * WALK_K * 0.5)], //  round the plinth, down the hall to the door: few scrolls, slow stroll (SUB_WALK s minimum)
    [BEAT.SUB_SWAP, Math.round(STAIR_LEN * PX_PER_M * WALK_K)], //                         down the stairs, turn right
    [BEAT.SUB_WHITE_END, 150], //                                                          hold on white
    [BEAT.SUB_FADE_END, 400], //                                                           the platform appears
    [BEAT.ST_WALK_START, 350], //                                                          take in the standing train
    [BEAT.ST_WALK_END, Math.round(5.5 * PX_PER_M * WALK_K)], //                            six or seven steps, turn to the door
    [BEAT.SPOT_END, 450], //                                                               the case-study wall lights up, the rest dims
    [BEAT.SUB_END, 700 * (WALL.length - 1)], //                                            read: 700 px per board, bay to bay along the wall
      ]
    : [[BEAT.VORTEX_END, USE_ISLAND ? ISLAND_PX : VORTEX_PX]]), //                                                        the burning note and the whirlpool
]
const POST = POST_ALL.filter(([p1]) => !STOP_AT_BOX || p1 <= BEAT.HALL_END + 1e-9) // the page ends where the box begins
export const POST_PX = POST.reduce((a, [, px]) => a + px, 0)
// page height for the spacer: the viewport + the outdoor screens + the metre-based stretch
export const SCROLL_HEIGHT = `calc(${(OUTDOOR_SCREENS + 1) * 100}vh + ${POST_PX}px)`

// Pure map from a scroll position (px) and viewport height (px) to timeline progress. The pre-render script
// (scripts/prerender.mjs) calls it through window.__parkMap to capture one frame per equal step of scroll.
function progressForScroll(scrollY, vh) {
  const y = Math.max(0, scrollY)
  const outPx = OUTDOOR_SCREENS * vh
  if (y <= outPx) return BEAT.WALK_END * (y / outPx)
  let rest = y - outPx
  let p0 = BEAT.WALK_END
  for (const [p1, px] of POST) {
    if (rest <= px) return p0 + (p1 - p0) * (rest / px)
    rest -= px
    p0 = p1
  }
  return END_P
}
// total scrollable distance (px) for a viewport height: the page is this + one viewport tall
const scrollLengthPx = (vh) => OUTDOOR_SCREENS * vh + POST_PX
if (typeof window !== 'undefined') window.__parkMap = { progressForScroll, scrollLengthPx }
const scrollProgress = () => progressForScroll(window.scrollY, window.innerHeight)

function scrollYFor(p) {
  const outPx = OUTDOOR_SCREENS * window.innerHeight
  if (p <= BEAT.WALK_END) return (p / BEAT.WALK_END) * outPx
  let y = outPx
  let p0 = BEAT.WALK_END
  for (const [p1, px] of POST) {
    if (p <= p1) return y + ((p - p0) / (p1 - p0)) * px
    y += px
    p0 = p1
  }
  return y
}

const QK = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }
export default function CameraRig({ dof }) {
  const { camera, size } = useThree()
  const st = useRef(null)
  if (!st.current) {
    const p0 = scrollProgress()
    st.current = { target: p0, tvel: { v: 0 }, p: p0, v: 0 }
  }
  useEffect(() => {
    camera.rotation.order = 'YXZ'
  }, [camera])
  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 1 / 20)
    const s = st.current
    // 1) glide on the raw scroll position; 2) follow it with a per-beat speed limit and smooth acceleration
    // Momentum guard: one long scroll through the white-out must not carry you into the hall walk.
    // The first time you arrive inside, any scroll beyond the hall entrance is pulled back to it.
    const raw = scrollProgress()
    if (s.p >= BEAT.SWAP && !s.arrived) {
      s.arrived = true
      if (raw > BEAT.FLASH_OUT_END && window.__parkAt == null && AT_PARAM == null) {
        window.scrollTo({ top: scrollYFor(BEAT.FLASH_OUT_END), behavior: 'instant' })
        s.target = Math.min(s.target, BEAT.FLASH_OUT_END)
        s.tvel.v = 0
      }
    }
    if (s.p < BEAT.SWAP - 0.02) s.arrived = false
    const reading = s.p >= BEAT.SPOT_END
    const smooth = reading ? SCROLL_SMOOTH_READ : s.p >= BEAT.SWAP ? SCROLL_SMOOTH_HALL : s.p >= BEAT.WALK_END ? SCROLL_SMOOTH_BANK : SCROLL_SMOOTH
    s.target = smoothDamp(s.target, scrollProgress(), s.tvel, smooth, dt)
    const vmax = maxRate(s.p)
    const want = Math.max(-vmax, Math.min(vmax, (s.target - s.p) * (reading ? 14 : 3)))
    s.v += (want - s.v) * (1 - Math.exp(-dt * (reading ? 30 : 3.5)))
    s.p = Math.min(END_P, Math.max(0, s.p + s.v * dt))
    // dev-only frame capture: ?at=0.82 pins the timeline at that progress (or window.__parkAt set by a script)
    const pinned = window.__parkAt ?? AT_PARAM
    if (pinned != null) { s.p = pinned; s.v = 0 }
    const walkMps = (Math.abs(s.v) / (BEAT.WALK_END - BEAT.DOWN_END)) * WALK_LEN
    const fadeTo = 1 - sstep(1.6, 4, walkMps)
    gaitFade += (fadeTo - gaitFade) * (1 - Math.exp(-dt * 3))
    const { pose, focus, bokeh } = poseAt(s.p)
    fxAt(s.p)

    // portrait: wider lens
    ASPECT = size.width / size.height
    islandView.aspect = ASPECT
    const portrait = ASPECT < 0.9
    const fov = portrait && !pose.exactFov ? pose.fov * 1.35 : pose.fov

    // idle breathing, faded out while walking (the gait takes over)
    const t = clock.elapsedTime
    const moving = sstep(BEAT.DOWN_END, BEAT.DOWN_END + 0.02, s.p) * (1 - sstep(BEAT.HALL_END - 0.01, BEAT.HALL_END + 0.01, s.p))
    const breath = pinned != null ? 0 : Math.sin(t * 1.3) * (1 - moving) * (s.p < BEAT.HOLD_END ? 1 : 0.6) // no idle sway in pinned (pre-render) frames

    // hold on the box: the hall shakes (holdLife.js)
    updateHold(Math.min(dt, 0.1), STOP_AT_BOX && s.p >= BEAT.HALL_END - 0.004)
    timeline.red = hold.r
    timeline.void = hold.void
    timeline.hallOut = hold.hallOut
    timeline.bd = hold.bd
    const qk = hold.shake > 0.0005 ? quake(clock.elapsedTime, hold.shake * 0.55, QK) : null
    camera.position.set(pose.x + (qk ? qk.x : 0), pose.y + breath * 0.004 + (qk ? qk.y : 0), pose.z + (qk ? qk.z : 0))
    // the view is fixed to the story: the cursor does not move the camera (so live matches the pre-rendered film)
    camera.rotation.y = (pose.yaw + (qk ? qk.yaw : 0)) * DEG
    camera.rotation.x = (pose.pitch + (qk ? qk.pitch : 0)) * DEG + breath * 0.0012
    camera.rotation.z = (pose.roll + (qk ? qk.roll : 0)) * DEG
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }

    // depth of field exists only inside the focus beat: fully bypassed (opacity 0) everywhere else
    const e = dof.current
    if (e) {
      const on = bokeh > 0.01
      e.blendMode.opacity.value = on ? 1 : 0
      e.bokehScale = on ? bokeh : 0
      e.cocMaterial.focusDistance = focus
      e.cocMaterial.focusRange = Math.max(1.5, focus * 0.18)
    }
  })
  return null
}
