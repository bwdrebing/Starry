// Flowers fill as an engine layer (see ../flowers.js for the motif).
//
// Output is Strands, so a Flowers node has the same ports as the other motifs:
//   Strands  the outline of every piece (cut paper keeps the leading between)
//   Gaps / Centres  the pieces themselves. The leading is left out: it runs
//            round them and would be a face covering the whole tile
//   Bands    the petals and eyes without the ground, as plain faces, so a
//            pillow bevel swells each petal
// Paint is flowersPaint, the same ops the legacy path draws.

import { makeStrands } from './types.js'
import { signedArea, insetRegions } from '../geom/index.js'
import { getFlowersGeometry, getFlowersCutContours, flowersPaint } from '../flowers.js'

const face = pts => {
  const a = signedArea(pts)
  return { pts: a < 0 ? pts.slice().reverse() : pts, area: Math.abs(a) }
}

export function flowersStrands(tiles, p) {
  const g = getFlowersGeometry(tiles.shapes, p)
  const outlines = g.parts.map(q => [...q.pts, q.pts[0]])
  const strands = makeStrands({
    polylines: outlines, halfWidth: g.ref * 0.01, source: 'flowers', refLen: tiles.refLen,
    centreline: () => outlines,
    bands: () => ({ spines: [], stopAt: g.ref * 0.1, faces: g.parts.filter(q => q.kind !== 'ground').map(q => face(q.pts)) }),
  })
  strands.gapContours = (faces, d) => faces.flatMap(f => insetRegions(f.pts, d, g.ref * 1e-4))
  strands.cutRegion = () => getFlowersCutContours(tiles.shapes, p)
  strands.selfContained = true
  return strands
}

export const flowersLayer = {
  id: 'flowers', input: 'tiles', output: 'strands',
  run(tiles, p) {
    const s = flowersStrands(tiles, p)
    s.tiles = tiles
    return s
  },
  paint: (s, p) => flowersPaint(s.tiles.shapes, p),
}
