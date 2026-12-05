// Shared layout. x = right, -z = away from the bench (bench at the origin, facing -z, toward the road).
// The near-side path runs along x. To the seated person's RIGHT it ends at an avenue lined with old
// Manhattan buildings; the Blade bank closes the vista at the end of the path, facing back (-x) toward the bench.
// The subway station world: far from the park and the hall. Local axes: x along the tracks (trains run +x), z across
// (platform edge at z = 0, the platform is z > 0, the track and the far wall are z < 0), y up, platform floor y = 0.
export const STATION = { x: 1200, z: 0 }
export const WALK_Z = -1.85 // walking line along the path (path spans z 0.8 .. -4.5)
export const BANK = { x: 46, z: WALK_Z } // bank facade plane (door) and centre line
export const ICON = { x: BANK.x - 0.96, y: 9.95, z: BANK.z } // centre of the Blade glyph above the door
export const STEPS_FRONT_X = BANK.x - 8.6 // bottom step nosing (37.4)
export const WALK_END_X = STEPS_FRONT_X - 1.6 // stand here, 1.6 m short of the steps
export const AVENUE = { x0: 27, x1: 35 } // avenue carriageway between the park and the buildings
export const SIDEWALK_X = 39 // building line of the neighbours (sidewalk x 35..39)
export const PARK_END_X = 26 // park wall, trees and shrubs stop short of the avenue
// Street-tree row on the sidewalk, four per side of the bank, evenly spaced and clear of the portico
export const TREE_X = 39.5
export const STREET_TREES = [-1, 1].flatMap((side) => [15.5, 21, 26.5, 32].map((d) => ({ x: TREE_X, z: BANK.z + side * d })))
// Bronze lamps between the trees (and one pair nearer the bank), on the kerb side of the sidewalk
export const LAMP_X = 36.4
export const STREET_LAMPS = [-1, 1].flatMap((side) => [13, 18.25, 23.75, 29.25].map((d) => ({ x: LAMP_X, z: BANK.z + side * d })))

// Station-local x of the centre of the case-study wall (the hero banner) (Station.jsx, CameraRig.jsx)
export const CASE_X = -27.5 // centre of the first column bay on the platform: the first case-study board
export const BAY = 5 //        column spacing = board spacing along the wall
