// Leaves fill as an engine layer (see ../leaves.js for the motif).
//
// Output is Strands, so a Leaves node has the same ports as the other motifs:
//   Strands  leaf outlines and stems (cut paper cuts them out of the ground)
//   Gaps / Centres  the leaves themselves. The ground is left out: it runs
//            round the leaves and would be a face covering the whole tile
//   Bands    every leaf with its midrib as spine, so a bevel folds it along
//            the midrib, and the stems as plain faces
// Paint is leavesPaint, the same ops the legacy path draws.

import { makeStrands } from './types.js'
import { signedArea, insetRegions } from '../geom/index.js'
import { getLeavesGeometry, getLeavesCutContours, leafOutline, leavesPaint } from '../leaves.js'

const face = (pts, extra) => {
  const a = signedArea(pts)
  return { pts: a < 0 ? pts.slice().reverse() : pts, area: Math.abs(a), ...extra }
}

export function leavesStrands(tiles, p) {
  const g = getLeavesGeometry(tiles.shapes, p)
  const widths = g.leaves.map(l => l.widest).sort((a, b) => a - b)
  const outlines = g.leaves.map(leafOutline)
  const strands = makeStrands({
    polylines: outlines.map(l => [...l, l[0]]), halfWidth: g.ref * 0.01, source: 'leaves', refLen: tiles.refLen,
    centreline: () => outlines.map(l => [...l, l[0]]),
    bands: () => ({
      spines: g.leaves.map(l => l.rib), stopAt: widths[widths.length >> 1] ?? g.ref * 0.1,
      faces: [
        ...g.leaves.map((l, i) => face(outlines[i], { spine: l.rib, halfWidth: l.widest, left: l.left, right: l.right, halves: l.blade })),
        ...g.stems.map(s => face(s)),
      ],
    }),
  })
  strands.gapContours = (faces, d) => faces.flatMap(f => insetRegions(f.pts, d, g.ref * 1e-4))
  strands.cutRegion = () => getLeavesCutContours(tiles.shapes, p)
  strands.selfContained = true
  return strands
}

export const leavesLayer = {
  id: 'leaves', input: 'tiles', output: 'strands',
  run(tiles, p) {
    const s = leavesStrands(tiles, p)
    s.tiles = tiles
    return s
  },
  paint: (s, p) => leavesPaint(s.tiles.shapes, p),
}
