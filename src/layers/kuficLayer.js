// Kufic labyrinth as an engine layer (see ../kufic.js for the motif itself).
//
// Output is Strands, so a Kufic node has the same ports as the other motifs:
//   Strands  the corridors, or the script's strokes (cut paper cuts the ink
//            as paper, as in the legacy render)
//   Bands    the corridors (maze) or the ink strokes (script) as band faces,
//            e.g. for a bevel that sinks / raises them
//   Gaps / Centres  maze: the tiles themselves (inset by half a corridor for
//            Gaps), as a maze has no closed loops; script: the letters'
//            counters (mim / waw / ha eyes), never a whole tile
// Paint is kuficPaint, the same ops the legacy path draws.

import { makeStrands } from './types.js'
import { getKuficGeometry, getKuficCutInput, getKuficCutContours, kuficPaint, kuficInkFor } from '../kufic.js'

// params: { style, k, frame, symmetric, straight, seed, vary, global, ink, outline, outlineWidth, dots, big, join }
export function kuficStrands(tiles, p) {
  const shapes = tiles.shapes
  const geom = getKuficGeometry(shapes, p)
  const s = geom.length ? geom[0].s : tiles.refLen / Math.max(1, p.k ?? 5)
  const strands = makeStrands({
    polylines: geom.flatMap(g => g.lines.filter(l => l.pts.length > 1).map(l => l.pts)),
    halfWidth: s / 4, source: 'kufic', refLen: tiles.refLen,
    // Maze: faces come from the tile outlines only (corridors are trees).
    // Script: the letters' counters, so face fills colour the eyes.
    centreline: () => p.style === 'script'
      ? geom.flatMap(g => g.counters())
      : geom.map(g => [...g.verts, g.verts[0]]),
    // Bands: the maze's corridors, or the script's ink strokes.
    bands: () => ({
      spines: p.style === 'script'
        ? geom.flatMap(g => [...g.lines.filter(l => l.pts.length > 1).map(l => l.pts), ...g.ties])
        : getKuficCutInput(shapes, p).corridors,
      stopAt: 0,
    }),
  })
  strands.cutRegion = () => getKuficCutContours(shapes, p)
  // Script counters close on themselves: no tile outlines in the faces.
  if (p.style === 'script') strands.selfContained = true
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
