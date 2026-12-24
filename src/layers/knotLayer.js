// Knotwork fill as an engine layer (see ../knotFill.js for the motif itself).
//
// Output is Strands, so a Knotwork node has the same ports as the other motifs:
//   Strands  the knots (cut paper cuts both ribbon boundary lines plus the
//            tile outlines, as in the legacy render)
//   Gaps / Centres  the spaces the knots enclose. The tile outlines are left
//            out: the space round a knot is a ring, and faces have no holes, so
//            it would come out as the whole tile lying over the knot
//   Bands    the ribbons as band faces
// Paint is knotPaint, the same ops the legacy path draws.

import { makeStrands } from './types.js'
import { getKnotGeometry, getKnotCutLines, getKnotCentrelines, getKnotBandSpines, knotPaint, KNOT_STOP, KNOT_DEFAULTS } from '../knotFill.js'

// params: { k, width, breaks, frame, symmetric, vary, border, seed, ground }
export function knotStrands(tiles, p) {
  const shapes = tiles.shapes
  const geom = getKnotGeometry(shapes, p)
  const s = geom.length ? geom[0].s : tiles.refLen / Math.max(1, p.k ?? KNOT_DEFAULTS.k)
  const width = p.width ?? KNOT_DEFAULTS.width
  const strands = makeStrands({
    polylines: geom.flatMap(g => g.runs),
    halfWidth: width * s / 2, source: 'knot', refLen: tiles.refLen,
    centreline: () => getKnotCentrelines(shapes, p),
    cutLines: () => getKnotCutLines(shapes, p),
    bands: () => ({ spines: getKnotBandSpines(shapes, p), stopAt: (width / 2 + KNOT_STOP) * s }),
  })
  // Cut-paper strand width is measured in cells, not tile edges: the
  // ribbons are a cell's fraction wide.
  strands.cutUnit = s
  strands.selfContained = true
  return strands
}

export const knotLayer = {
  id: 'knot', input: 'tiles', output: 'strands',
  run(tiles, p) {
    const s = knotStrands(tiles, p)
    s.tiles = tiles
    return s
  },
  paint: (s, p) => knotPaint(s.tiles.shapes, p),
}
