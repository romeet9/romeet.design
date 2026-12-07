// Hold on the box. When you have arrived in front of it (the scroll has ended), pressing and holding on the box fills a ring in
// HOLD_SECONDS; while you hold, the hall shakes and every warm light turns red, both growing with the hold ("an earthquake where
// nothing breaks"). Let go early and it all settles back; finish the ring and the state latches (quake + red stay) and the page
// fires `park:cards` (the three cards will hang off that event).
//
//   hold.v     0..1  the ring (what the finger has held so far)
//   hold.q     0..1  quake / red intensity: follows the hold (gradually), 1 once latched
//   hold.done  true  once the ring has filled
// The screen position of the box (sx, sy, sr in CSS px) is written by SecretBox each frame so the ring and the hit area follow it.
// The keys set the length: none at rest; once you hold, each key flies in and seats in KEY_SECONDS, then a KEY_GAP pause before
// the next one sets off; the ring fills a beat after the fourth key seats.
export const KEY_SECONDS = 0.35
export const KEY_GAP = 2.0
const FINALE_END = 10.6 // s after the hold by which the finale (lid, cards, burn) has fully played (SecretBox: BURN_AT + BURN_SECS)
const REWIND_DONE = 1.8 // the lid has shut by here (SecretBox: LID_AT 1.9)
const REWIND_RATE = 3.2 // scrolling back plays it backwards this many times faster (~3.3 s from the end)
const QUAKE_ON_PRESS = 0.65 // quake strength the instant the box is pressed (0..1)
export const HOLD_SECONDS = 4 * KEY_SECONDS + 3 * KEY_GAP + 0.35
export const hold = { rewinding: false, r: 0, kick: 0, armed: false, down: false, v: 0, q: 0, c: 0, shake: 0, td: 0, ts: 0, void: 0, hallOut: 0, bd: 0, sy2: 0, sr2: 0, done: false, sx: 0, sy: 0, sr: 0, ok: false, t: 0 }

const clamp01 = (v) => Math.min(1, Math.max(0, v))

// called once a frame from CameraRig (which runs first) with the real frame time and whether the story has reached the box
export function updateHold(dt, arrived) {
  hold.armed = arrived
  hold.t += dt
  hold.kick *= Math.exp(-dt / 0.16) // a one-off jolt (a key seating): SecretBox sets it, it dies away at once
  if (!arrived && hold.done && hold.ts > 0) {
    // scrolled back out after the finale: play it backwards first (the box un-burns, the cards fly back into it, the lid shuts),
    // still in the red space, then the hall comes back. SecretBox reads hold.rewinding.
    hold.down = false
    hold.rewinding = true
    hold.ts = Math.max(0, Math.min(hold.ts, FINALE_END) - dt * REWIND_RATE)
    const b = clamp01((hold.ts - 0.12) / 1.5)
    hold.bd = b * b * (3 - 2 * b)
    hold.shake = hold.kick * 0.35
    if (hold.ts > REWIND_DONE) return // (below this the lid is shut and nothing else moves: hand straight back to the hall)
    hold.ts = 0
  }
  hold.rewinding = false
  if (!arrived) {
    // scrolled back out of the box scene: everything resets
    hold.down = false
    hold.done = false
    hold.v = Math.max(0, hold.v - dt / 0.5)
    hold.q += (0 - hold.q) * (1 - Math.exp(-dt / 0.25))
    hold.r += (0 - hold.r) * (1 - Math.exp(-dt / 0.25))
    hold.c = 0
    hold.td = 0
    hold.ts = 0
    hold.hallOut = 0
    hold.bd = 0
    hold.void = Math.max(0, hold.void - dt / 0.5)
    hold.shake = hold.q
    return
  }
  if (hold.down && !hold.done) {
    hold.v = Math.min(1, hold.v + dt / HOLD_SECONDS)
    if (hold.v >= 1) {
      hold.done = true
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('park:cards'))
    }
  } else if (!hold.done) {
    hold.v = Math.max(0, hold.v - dt / 0.9) // the ring rewinds a little faster than it fills
  }
  // the quake / red build gradually behind the ring: slow to start, then growing; latched at full
  // the quake starts the moment the box is pressed (click or Space): a strong shake at once, growing to full as the ring fills
  const target = hold.done ? 1 : hold.down ? QUAKE_ON_PRESS + (1 - QUAKE_ON_PRESS) * hold.v : Math.pow(hold.v, 1.25)
  const k = target > hold.q ? (hold.down ? 0.08 : hold.done ? 0.9 : 0.35) : 0.9 // seconds: instant on press, slow to settle
  hold.q += (target - hold.q) * (1 - Math.exp(-dt / k))
  if (hold.q < 1e-4) hold.q = 0
  // the red keeps its own gradual build (it follows the ring, not the press)
  const rt = hold.done ? 1 : Math.pow(hold.v, 1.25)
  hold.r += (rt - hold.r) * (1 - Math.exp(-dt / (rt > hold.r ? (hold.done ? 0.9 : 0.35) : 0.9)))
  if (hold.r < 1e-4) hold.r = 0
  // hold.c: seconds-since-done ramp (0..1) that calms the shaking once the ring is full
  // hold.void: how dark the hall is: follows the ring while you hold (0.University-style: it goes to a faint red silhouette), 1 once full
  if (hold.done) {
    hold.td += dt
    hold.c = Math.min(1, hold.td / 3)
    hold.void = 1
    // 0.University's gate: the moment the hold completes the screen is a pane of glass and the box breaks it open (GlassBreak.jsx),
    // with the next scene already behind it, rising from dark. The hall is hidden at once (hallOut = 1: the pane is dark glass over a
    // dark silhouette, so nothing visibly changes), and the red space comes in over ~1.4 s (bd) after a beat. ts = seconds since done.
    hold.ts += dt
    hold.hallOut = 1
    const b = clamp01((hold.ts - 0.12) / 1.5)
    hold.bd = b * b * (3 - 2 * b)
  } else {
    hold.hallOut = 0
    hold.bd = 0
    const u = clamp01(hold.v)
    hold.void = u * u * (3 - 2 * u)
  }
  const calm = clamp01((hold.c - 0.82) / 0.18)
  hold.shake = hold.q * (1 - calm * calm * (3 - 2 * calm)) + hold.kick * 0.35
}

export const quake = (t, q, out) => {
  // an earthquake in a stone hall: a heavy low rumble in every axis, a quicker tremor on top, uneven in strength with the odd jolt.
  // Sums of incommensurate sines (cheap, no allocation); a is the strength.
  const a = q * q * (0.55 + 0.45 * q)
  const swell = 0.8 + 0.2 * Math.sin(t * 1.7) + 0.55 * Math.pow(Math.max(0, Math.sin(t * 0.83 + 1.3)), 6)
  const e = a * swell
  out.x = e * (0.020 * Math.sin(t * 17.3 + 1.0) + 0.012 * Math.sin(t * 29.1 + 4.0) + 0.006 * Math.sin(t * 47.7))
  out.y = e * (0.030 * Math.sin(t * 13.7 + 2.0) + 0.014 * Math.sin(t * 37.9 + 5.0) + 0.006 * Math.sin(t * 61.3))
  out.z = e * (0.016 * Math.sin(t * 21.1 + 3.0) + 0.008 * Math.sin(t * 33.7))
  out.yaw = e * (0.40 * Math.sin(t * 9.1) + 0.16 * Math.sin(t * 31.3 + 2.0))
  out.pitch = e * (0.45 * Math.sin(t * 11.3 + 1.0) + 0.18 * Math.sin(t * 41.9))
  out.roll = e * (1.5 * Math.sin(t * 7.7 + 0.5) + 0.55 * Math.sin(t * 23.1))
  return out
}
