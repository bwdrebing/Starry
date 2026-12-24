// Relief ops as flat fills and strokes, for SVG and for browsers that can't
// light them: each shape in its material's colour, with its trim.

import { MATERIALS } from './materials.js'

export function flatRelief(op) {
  const { relief: r, refLen, paths, kind, ...rest } = op   // eslint-disable-line no-unused-vars
  const out = []
  const line = (list, color, width) => out.push({
    ...rest, kind: 'stroke', paths: list,
    style: { color, exportColor: color, width, cap: 'round', join: 'round' },
  })
  const fill = (list, color) => out.push({ ...rest, kind: 'fill', separate: true, paths: list, style: { color, exportColor: color } })
  const color = m => (r.materials ? MATERIALS[r.materials[m]].color : r.glow ? r.glow.color : 'rgba(0,0,0,0.35)')
  for (const m of new Set(paths.map(p => p.m ?? 0))) {
    const mine = paths.filter(p => (p.m ?? 0) === m)
    const shapes = mine.filter(p => p.closed), lines = mine.filter(p => !p.closed)
    if (shapes.length) fill(shapes, color(m))
    if (lines.length && r.lineWidth > 0) line(lines, color(m), r.lineWidth)
    if (shapes.length && r.trim) line(shapes, MATERIALS[r.trim.material].color, r.trim.width)
  }
  return out
}

// The picture's ground colour, or null for none.
export const groundColor = scene => MATERIALS[scene.ground]?.color ?? null
