// What a node that works "shape by shape" sees, whichever type is plugged in:
// a list of { pts, closed, p, cls }. p is where the item is and cls its shape
// class, which is what varying values (vary.js) go by.

import { centroid, signedArea } from '../geom/index.js'
import { sampleBezier } from './types.js'
import { arrange } from './adapters.js'

// Numbers shapes by class, largest first: same corner count and area.
export function classes(polys, refLen) {
  const q = refLen * refLen * 1e-3
  const keys = polys.map(pts => { const a = Math.abs(signedArea(pts)); return [`${pts.length}:${Math.round(a / q)}`, a] })
  const seen = new Map(keys)
  const rank = new Map([...seen].sort((a, b) => b[1] - a[1]).map(([k], i) => [k, i]))
  return keys.map(([k]) => rank.get(k))
}

const middle = pts => {
  const i = pts.length >> 1
  return pts.length % 2 ? pts[i] : [(pts[i - 1][0] + pts[i][0]) / 2, (pts[i - 1][1] + pts[i][1]) / 2]
}

const circle = ([x, y, r]) => Array.from({ length: 20 }, (_, i) => [x + r * Math.cos(i * Math.PI / 10), y + r * Math.sin(i * Math.PI / 10)])

const closed = (list, refLen) => {
  const cls = classes(list.map(s => s.pts), refLen)
  return list.map((s, i) => ({ ...s, closed: true, p: centroid(s.pts), cls: cls[i] }))
}

// Banded strands arrive as their bands, thin ones as lines.
export function itemsOf(value) {
  if (value.type === 'faces') return value.faces.map(f => ({ ...f, closed: true, p: f.p ?? centroid(f.pts) }))
  if (value.type === 'tiles') {
    return closed(value.shapes.filter(s => s[0]?.length >= 3).map(([pts, meta]) => ({ pts, meta })), value.refLen)
  }
  if (value.halfWidth > 0) return itemsOf(arrange(value, { mode: 'band' }))
  const lines = [...value.under, ...value.over, ...value.polylines, ...value.beziers.map(b => sampleBezier(b))]
    .filter(l => l.length >= 2)
  return [
    ...lines.map(pts => ({ pts, closed: false, p: middle(pts), cls: 0 })),
    ...value.dots.map(d => ({ pts: circle(d), closed: true, p: [d[0], d[1]], cls: 0 })),
  ]
}
