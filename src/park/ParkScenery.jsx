// The park behind the viewer: bench, ice cream stall, lamps, shrubs, trees, hedged garden and grass.
// Nothing here is in view from the opening frame (the camera looks across the avenue at the bank), so it is
// split into its own chunk and only fetched when PARK_SCENERY is switched on in ParkCinematic.jsx. Keep these
// imports in this file: Lamps, Shrubs and Garden call useGLTF.preload at module level, so importing them
// from the main bundle would download their models even when they are never rendered.
import Bench from './Bench'
import IceCreamStall from './IceCreamStall'
import Lamps from './Lamps'
import Shrubs from './Shrubs'
import Trees from './Trees'
import Garden from './Garden'
import Grass from './Grass'

export default function ParkScenery() {
  return (
    <>
      <Bench />
      <IceCreamStall position={[2.3, 0, -3.7]} rotation={[0, -0.55, 0]} />
      <Lamps />
      <Shrubs />
      <Trees />
      <Garden />
      <Grass />
    </>
  )
}
