// Kufic labyrinth as an engine layer (see ../kufic.js for the motif itself).
//
// Output is Strands, so a Kufic node has the same ports as the other motifs:
//   Strands  the corridors (cut paper cuts the ink as paper, as in the legacy
//            render: tile outlines with the corridors as holes)
//   Bands    the corridors as band faces (square ends), e.g. for a bevel that
//            sinks them into the ink
//   Gaps / Centres  the tiles themselves (inset by half a corridor for Gaps):
//            a maze has no closed loops, so there are no smaller faces
// Paint is kuficPaint, the same ops the legacy path draws.

import { makeStrands } from './types.js'
import { getKuficGeometry, getKuficCutInput, getKuficCutContours, kuficPaint, kuficInkFor } from '../kufic.js'

// params: { k, frame, symmetric, straight, seed, vary, global, ink, outline, outlineWidth }
export function kuficStrands(tiles, p) {
  const shapes = tiles.shapes
  const geom = getKuficGeometry(shapes, p)
  const s = geom.length ? geom[0].s : tiles.refLen / Math.max(1, p.k ?? 5)
  const strands = makeStrands({
    polylines: geom.flatMap(g => g.lines.filter(l => l.pts.length > 1).map(l => l.pts)),
    halfWidth: s / 4, source: 'kufic', refLen: tiles.refLen,
    // Faces come from the tile outlines only (corridors are trees).
    centreline: () => geom.map(g => [...g.verts, g.verts[0]]),
    bands: () => ({ spines: getKuficCutInput(shapes, p).corridors, stopAt: 0 }),
  })
  strands.cutRegion = () => getKuficCutContours(shapes, p)
  return strands
}

export const kuficLayer = {
  id: 'kufic', input: 'tiles', output: 'strands',
  run(tiles, p) {
    const s = kuficStrands(tiles, p)
    s.tiles = tiles
    return s
  },
  paint: (s, p) => kuficPaint(s.tiles.shapes, p, kuficInkFor(p)),
}
