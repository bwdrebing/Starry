// Grow: Tiles or Shapes → Strands. Fills every shape with a line of its own.

import { hashString01 } from '../geom/index.js'
import { branches, scroll } from '../ornament/grow.js'
import { middleOf, roomAt } from '../ornament/path.js'
import { itemsOf } from './items.js'
import { makeStrands } from './types.js'
import { place } from './vary.js'
import { PREVIEW_Z } from './points.js'
import { polyline, strokeOp } from './paint.js'

export const GROW_RULES = [['scroll', 'Scroll'], ['branch', 'Branch']]
const DEG = Math.PI / 180

// params: { rule, turns, side: 1 | -1 | 0 (mixed), depth, spread (degrees),
// room, seed }. Shapes with less room than that (reference lengths) stay bare.
export const growLayer = {
  id: 'grow', input: ['tiles', 'faces'], output: 'strands',
  run(v, p) {
    const R = v.refLen, eps = R * 1e-3, polylines = [], depths = [], insides = []
    for (const it of itemsOf(v)) {
      if (it.hole || roomAt(middleOf(it.pts), it.pts) < p.room * R) continue
      if (p.rule === 'branch') {
        for (const b of branches(it.pts, { depth: p.depth, spread: p.spread * DEG, eps })) {
          polylines.push(b.pts); depths.push(b.depth); insides.push(it.pts)
        }
      } else {
        const side = p.side || (hashString01(`${p.seed}|side|${place(it.p, R)}`) < 0.5 ? -1 : 1)
        polylines.push(scroll(it.pts, { turns: p.turns, side, eps })); insides.push(it.pts)
      }
    }
    return makeStrands({ polylines, refLen: R, source: 'grow', depths: p.rule === 'branch' ? depths : null, insides })
  },
  paint: (s, p) => (p.preview
    ? [strokeOp(s.polylines.slice(0, 5000).map(polyline), { color: 'rgba(240,200,90,0.85)', screenWidth: 1.4 }, { screenOnly: true, z: PREVIEW_Z })] : []),
}
