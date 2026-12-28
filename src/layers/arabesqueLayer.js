// Arabesque fill as an engine layer (see ../arabesque.js for the motif itself).
//
// Output is Strands, so an Arabesque node has the same ports as the other
// motifs:
//   Strands  the stems (cut paper cuts the ink as paper: the tile is the
//            sheet and the ground between stems and leaves is cut away)
//   Gaps / Centres  the spaces the stems close off where they cross. The tile
//            outlines are left out: the stems are trees, so with the outline
//            the space round them would be one face covering the whole tile
//   Bands    the visible stem runs as band faces
// Paint is arabesquePaint, the same ops the legacy path draws.

import { makeStrands } from './types.js'
import {
  getArabesqueGeometry, getArabesqueCentrelines, getArabesqueBandSpines, getArabesqueCutContours,
  arabesquePaint, arabesqueWidth, ARABESQUE_DEFAULTS,
} from '../arabesque.js'

// params: ARABESQUE_DEFAULTS keys
export function arabesqueStrands(tiles, p) {
  const shapes = tiles.shapes
  const geom = getArabesqueGeometry(shapes, p)
  const W = arabesqueWidth(shapes, p)
  const hw = W * (p.stem ?? ARABESQUE_DEFAULTS.stem) / 2
  const strands = makeStrands({
    polylines: geom.flatMap(g => g.spines),
    halfWidth: hw, source: 'arabesque', refLen: tiles.refLen,
    centreline: () => getArabesqueCentrelines(shapes, p),
    bands: () => ({ spines: getArabesqueBandSpines(shapes, p), stopAt: hw * 2 }),
  })
  strands.cutRegion = () => getArabesqueCutContours(shapes, p)
  strands.selfContained = true
  return strands
}

export const arabesqueLayer = {
  id: 'arabesque', input: 'tiles', output: 'strands',
  run(tiles, p) {
    const s = arabesqueStrands(tiles, p)
    s.tiles = tiles
    return s
  },
  paint: (s, p) => arabesquePaint(s.tiles.shapes, p),
}
