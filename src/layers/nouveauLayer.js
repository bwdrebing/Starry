// Art nouveau fill as an engine layer (see ../nouveau.js for the motif).
//
// Output is Strands, so a Nouveau node has the same ports as the other motifs:
//   Strands  the lines (cut paper cuts their centrelines at its own width)
//   Gaps / Centres  the spaces between the lines. Stems run through every
//            edge midpoint to the centre rings, so the faces are the cells
//            round interior tiling vertices and the insides of blooms and
//            rings, never a whole tile. The patch outline is left out (as for
//            Knotwork): the cells along it would be cut off by it, and a
//            closed outline nothing touches can come out as a face covering
//            the whole patch
//   Bands    every line as a band face
// Paint is nouveauPaint, the same ops the legacy path draws.

import { makeStrands } from './types.js'
import { getNouveauCentrelines, nouveauPaint, nouveauRibbonWidth } from '../nouveau.js'

export function nouveauStrands(tiles, p) {
  const shapes = tiles.shapes
  const lines = getNouveauCentrelines(shapes, p)
  const w = nouveauRibbonWidth(shapes, p)
  const strands = makeStrands({
    polylines: lines, halfWidth: w / 2, source: 'nouveau', refLen: tiles.refLen,
    centreline: () => lines,
    bands: () => ({ spines: lines, stopAt: w / 2 }),
  })
  strands.selfContained = true
  return strands
}

export const nouveauLayer = {
  id: 'nouveau', input: 'tiles', output: 'strands',
  run(tiles, p) {
    const s = nouveauStrands(tiles, p)
    s.tiles = tiles
    return s
  },
  paint: (s, p) => nouveauPaint(s.tiles.shapes, p),
}
