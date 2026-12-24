// Select: passes on some of the tiles, shapes or points it reads (Matches)
// and the others (Rest), as the same type.

import { hashString01 } from '../geom/index.js'
import { corners } from '../ornament/path.js'
import { itemsOf } from './items.js'
import { makeTiles } from './types.js'
import { place } from './vary.js'
import { previewPoints, PREVIEW_Z } from './points.js'
import { loop, strokeOp } from './paint.js'

export const SELECT_BY = [
  ['sides', 'Sides'], ['class', 'Size rank'], ['near', 'Distance from centre'], ['every', 'Every nth'], ['random', 'Random share'],
]

// params: { by, sides, rank, distance, every, start, share, seed }
export function chosen(value, p) {
  const R = value.refLen
  const items = value.type === 'points' ? value.items : itemsOf(value)
  return items.map((it, i) => {
    if (p.by === 'class') return it.cls === p.rank - 1
    if (p.by === 'near') return Math.hypot(it.p[0], it.p[1]) <= p.distance * R
    if (p.by === 'every') return (i + p.every - p.start + 1) % p.every === 0
    if (p.by === 'random') return hashString01(`${p.seed}|select|${place(it.p, R)}`) < p.share
    return (value.type === 'points' ? it.n : corners(it.pts, R * 1e-3).length) === p.sides
  })
}

function keep(value, flags, want) {
  const pick = list => list.filter((_, i) => flags[i] === want)
  if (value.type === 'points') return { ...value, items: pick(value.items) }
  if (value.type === 'faces') return { ...value, faces: pick(value.faces), ports: undefined }
  return makeTiles(pick(value.shapes.filter(s => s[0]?.length >= 3)), { refLen: value.refLen, depth: value.depth })
}

export const selectLayer = {
  id: 'select', input: ['tiles', 'faces', 'points'], output: 'same',
  run(v, p) {
    const flags = chosen(v, p)
    // Set on the value itself: spreading Tiles would run its lazy getters.
    return Object.assign(keep(v, flags, true), { ports: { rest: () => keep(v, flags, false) } })
  },
  paint(v, p) {
    if (!p.preview) return []
    if (v.type === 'points') return previewPoints(v)
    return [strokeOp(itemsOf(v).slice(0, 5000).map(i => loop(i.pts, i.hole)), { color: 'rgba(90,162,245,0.9)', screenWidth: 1.5 }, { screenOnly: true, z: PREVIEW_Z })]
  },
}
