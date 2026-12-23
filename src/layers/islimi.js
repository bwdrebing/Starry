// Islimi: arabesque growth inside faces (Faces → Paint). Plug a motif's Gaps
// into it to grow vines between the straps; Centres or Bands work too. The
// growth itself lives in ../islimi.js.
//
// params: { style: 'vine' | 'bamboo' | 'vase' | 'blossom', filigree, turns,
// detail, leaves, organic (0 = perfect curves, 1 = hand-drawn wobble), seed, margin (clearance from the face outline, fraction of
// refLen), ground (fill faces with the style's ground colour), lineWidth }.
// Paints under the strands (z −0.5), over face fills (−1).

import { growIslimi, islimiPaint } from '../islimi.js'

export const islimiLayer = {
  id: 'islimi', input: 'faces', output: 'paint', z: -0.5,
  run: (f, p) => growIslimi(f, {
    style: p.style, filigree: p.filigree, turns: p.turns, detail: p.detail,
    leaves: p.leaves, seed: p.seed, margin: p.margin, organic: p.organic,
  }),
  paint: (r, p) => islimiPaint(r, { ground: p.ground !== false, lineWidth: p.lineWidth ?? 1 }),
}
