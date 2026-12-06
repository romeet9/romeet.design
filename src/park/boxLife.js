// The Box of Secrets chapter. It replaces the old notebook: in the hall the levitating box opens its lid and the
// camera is sucked down into it; the white-out hands over to the whirlpool (Vortex.jsx).
//   chapter share c (0..1) = scroll progress between BEAT.HALL_END and BEAT.BOOK_OPEN_START (timeline.bookC)
//     c 0.00 - 0.06  rest: the box floats in the oculus light, keyhole breathing
//     c 0.06 - 0.50  the camera drifts closer and rises over the box
//     c 0.10 - 0.42  only the lid opens (hinged at the back edge), warm light climbs out of the box
//     c 0.50 - 0.92  the dive: down through the opening into the box (the lens widens, speed builds)
//     c 0.74 - 1.00  the light swells to white; the world swaps at c = 1
export const BOX_PX = 3000 // px of scroll for the whole chapter
export const BOX_S = 6.5 //   the model is ~5.6 cm wide in its own units: scaled up to ~36 cm
export const BOX_SIDE = 0.056 // model-space half-extent x 2 (m) of the casket
export const BOX_TOP = 0.0615 // model-space height of the lid plate
export const BOX_FLOOR = 0.006 // model-space height of the inner floor
export const BOX_HINGE_Z = -0.0305 // model-space z of the lid's back edge
export const LID_MAX = (108 * Math.PI) / 180 // the lid opens a little past upright

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const smooth = (t) => {
  t = clamp01(t)
  return t * t * (3 - 2 * t)
}
// the lid: eases out with a slight settle at the end (a real hinge overshoots a hair and returns)
export const lidOpen = (c) => {
  const t = clamp01((c - 0.1) / 0.32)
  const e = smooth(t)
  const settle = Math.sin(Math.PI * clamp01((t - 0.6) / 0.4)) * 0.035 * (1 - t * 0.2)
  return clamp01(e + settle * (t < 1 ? 1 : 0))
}
// light climbing out of the box: 0 closed .. 1 full, and the final swell to white
export const boxGlow = (c) => smooth((c - 0.12) / 0.4)
export const boxSwell = (c) => smooth((c - 0.8) / 0.2)
