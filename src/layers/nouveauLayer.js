// Art nouveau fill as an engine layer (see ../nouveau.js for the motif).
//
// Output is Strands, so a Nouveau node has the same ports as the other motifs:
//   Strands  the whiplash curves and plant outlines (cut paper cuts them out
//            of the ground, which stays one sheet)
//   Gaps / Centres  the channels between neighbouring strands, the open
//            middle of every tile, the water round tiling vertices, and the
//            petals and leaves. The patch outline is left out, as for
//            Knotwork: with it, what lies outside the strands would come out
//            as a face covering the whole patch
//   Bands    every whiplash with its own swelling width, and the petals and
//            leaves as plain faces
// Paint is nouveauPaint, the same ops the legacy path draws.

import { makeStrands } from './types.js'
import { signedArea, insetRegions, simplifyPolyline } from '../geom/index.js'
import { getNouveauGeometry, getNouveauCutContours, nouveauPaint } from '../nouveau.js'

export function nouveauStrands(tiles, p) {
  const shapes = tiles.shapes
  const g = getNouveauGeometry(shapes, p)
  const widths = g.whips.map(w => w.halfWidth).sort((a, b) => a - b)
  const plants = g.plants.flatMap(q => q.shapes.map(s => s.pts))
  // Plants alone have no strands to take a width from: a thin line's worth.
  const halfWidth = widths[widths.length >> 1] ?? g.ref * 0.01
  const lines = [...g.lines, ...plants.map(l => [...l, l[0]])]
  const strands = makeStrands({
    polylines: g.whips.map(w => w.spine), halfWidth, source: 'nouveau', refLen: tiles.refLen,
    centreline: () => lines,
    bands: () => ({
      spines: g.whips.map(w => w.spine), stopAt: halfWidth,
      faces: [
        ...g.whips.map((w, i) => face(g.ribbons[i], { spine: w.spine, halfWidth: w.halfWidth, left: w.left, right: w.right })),
        ...plants.map(l => face(l)),
        ...g.buds.map(l => face(l)),
      ],
    }),
  })
  // Coils pinch their channels to nothing, which a plain face inset can't
  // follow. Outlines are thinned first: Gaps feed other motifs.
  const tol = g.ref * 0.008
  strands.gapContours = (faces, d) => faces.flatMap(f => insetRegions(simplifyPolyline(f.pts, tol, true), d, g.ref * 1e-4))
  strands.cutRegion = () => getNouveauCutContours(shapes, p)
  strands.selfContained = true
  return strands
}

function face(pts, extra) {
  const a = signedArea(pts)
  return { pts: a < 0 ? pts.slice().reverse() : pts, area: Math.abs(a), ...extra }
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
