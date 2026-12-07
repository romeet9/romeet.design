// Which chapters the story runs through. A module of its own so the hall (InteriorCinematicV2) can read them without importing
// CameraRig, which imports the hall (that cycle broke hot reload: 'Cannot access HALL before initialization').
// The story now ends in the whirlpool after the Box of Secrets. The subway chapter is intact but not reachable.
export const USE_SUBWAY = false
// After the box: the sky island (a desk and a notebook whose pages a hand turns) instead of the whirlpool (Vortex.jsx, kept).
export const USE_ISLAND = true
// The story now ends in the hall, in front of the floating box: hold on it and the hall shakes and turns red (holdLife.js). The box's
// lid / dive / whirlpool / sky island chapters stay in the repo but are cut from the scroll while this is true.
export const STOP_AT_BOX = true
