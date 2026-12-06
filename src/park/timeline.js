// Shared, mutable per-frame state written by CameraRig (which runs first each frame) and read by
// the scene: door swing, heaven glow / white-out, which world is shown, and the reserved book hook.
export const timeline = {
  p: 0, // damped scroll progress 0..1
  door: 0, // bank doors: 0 closed .. 1 fully open (inward)
  glow: 0, // warm-white light pouring out of the doorway onto the steps
  flash: 0, // full-screen white-out 0..1
  interior: false, // true once past peak white: the banking hall replaces the park
  exposure: 1, // eye adaptation (scene-referred multiplier before tone mapping)
  veil: 0, // white veil over the frame at peak white (display-referred)
  station: false, // true once past the second white-out: the subway platform replaces the hall (interior stays true)
  spot: 0, //       0 .. 1: the case-study wall is lit and the rest of the station dims
  subDoor: 0, // the subway door at the far end of the hall: 0 closed .. 1 open
  vortex: false, // true once the Box of Secrets has swallowed you: the whirlpool replaces the hall (interior stays true)
  vortexV: 0, //   0..1 along the whirlpool's path (page shredding, then the spiral descent; flat while a chit is held)
  vortexU: 0, //   0..1 of the whirlpool's scroll (includes the holds); chitHold(i, u) in vortexPath.js
  bookC: 0, //    the book chapter, 0..1 (progress between BEAT.HALL_END and BEAT.BOOK_OPEN_START): the notebook opens and the case study is written (bookLife.js)
}
