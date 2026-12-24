// Stamp: puts a symbol on every point. Points → Shapes (the outlines), with
// the symbols' lines (ribs, veins, glyph strokes) as a second output.

import { hashString01, pointInPolygon, signedArea } from '../geom/index.js'
import { polar } from '../ornament/path.js'
import { SYMBOLS } from '../ornament/symbols.js'
import { makeFaces, makeStrands } from './types.js'
import { place, varied } from './vary.js'
import { PREVIEW_Z } from './points.js'
import { loop, polyline, strokeOp } from './paint.js'

export const SYMBOL_LIST = [
  ['star', 'Star'], ['polygon', 'Polygon'], ['dot', 'Dot'], ['lozenge', 'Lozenge'], ['bar', 'Bar'],
  ['leaf', 'Leaf'], ['petal', 'Petal'], ['moon', 'Moon'], ['glyph', 'Rune-like glyph'],
]

const rad = Math.PI / 180
const autoRatio = copies => (copies < 3 ? 0.5 : Math.min(1.4, 1.6 * Math.tan(Math.PI / copies)))

// params: { symbol, sizeBy: 'fixed' | 'room' | 'reach', size, fit, n, ratio,
// turn (degrees), bend, wane, veins, copies, phase, offset, mirror, inside, seed }
// n and copies: 0 takes the point's own n. ratio: 0 is as wide as fits round
// the ring.
export function stamp(points, p) {
  const R = points.refLen, faces = [], lines = []
  const at = { refLen: R, seed: p.seed }
  const draw = SYMBOLS[p.symbol] ?? SYMBOLS.star
  for (const q of points.items) {
    const size = p.sizeBy === 'fixed'
      ? varied(p.size, q, { ...at, key: 'size' }) * R
      : varied(p.fit, q, { ...at, key: 'fit' }) * (p.sizeBy === 'reach' ? q.reach : q.room)
    if (!(size > R * 1e-4)) continue
    const copies = p.copies || q.n
    const ratio = varied(p.ratio, q, { ...at, key: 'ratio' })
    const o = {
      n: Math.max(2, p.n || q.n), ratio: ratio || autoRatio(copies), bend: p.bend, veins: p.veins,
      wane: varied(p.wane, q, { ...at, key: 'wane' }), pick: hashString01(`${p.seed}|glyph|${place(q.p, R / 8)}`),
    }
    for (let k = 0; k < copies; k++) {
      for (const side of p.mirror ? [1, -1] : [1]) {
        const a = q.a + p.turn * rad * side + (k + p.phase) * 2 * Math.PI / copies
        let s = size, made
        // Kept inside: shrink a little at a time, then give up.
        for (let i = 0; ; i++, s *= 0.85) {
          made = draw(polar(q.p, a, p.offset * s), a, s, { ...o, bend: o.bend * side })
          if (!p.inside || !q.parent || (made.shape ?? made.lines.flat()).every(x => pointInPolygon(x, q.parent))) break
          if (i === 5) { made = null; break }
        }
        if (!made) continue
        if (made.shape) {
          const area = signedArea(made.shape)
          faces.push({ pts: area < 0 ? made.shape.reverse() : made.shape, area: Math.abs(area), p: q.p })
        }
        lines.push(...made.lines)
      }
    }
  }
  return { faces, lines }
}

export const stampLayer = {
  id: 'stamp', input: 'points', output: 'faces',
  run(v, p) {
    const { faces, lines } = stamp(v, p)
    return Object.assign(makeFaces(faces, { refLen: v.refLen, kind: 'stamp' }), {
      ports: { lines: () => makeStrands({ polylines: lines, refLen: v.refLen }) },
    })
  },
  paint(v, p) {
    if (!p.preview) return []
    const st = { color: 'rgba(63,209,160,0.8)', screenWidth: 1.2 }
    return [
      strokeOp(v.faces.slice(0, 5000).map(f => loop(f.pts)), st, { screenOnly: true, z: PREVIEW_Z }),
      strokeOp(v.ports.lines().polylines.slice(0, 5000).map(polyline), st, { screenOnly: true, z: PREVIEW_Z }),
    ]
  },
}
