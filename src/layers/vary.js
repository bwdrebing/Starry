// Varying values: a setting that is one value for everything, or changes from
// item to item. A plain number, string or null is constant. A varying one is
//
//   { vary: mode, from, to }      numbers: between from and to
//   { vary: mode, values: [...] } choices: one of the list
//
//   random   a seeded coin per item, keyed on where the item is, so resizing
//            the canvas or adding items never reshuffles the rest
//   class    by shape: congruent shapes get the same value
//   radius   by distance from the middle of the pattern
//   across   from the left edge of the pattern to the right
//
// Items need a position `p`, and `cls` (a small whole number) for 'class'.

import { hashString01 } from '../geom/index.js'

export const VARY_MODES = [['random', 'Random'], ['class', 'By shape'], ['radius', 'From centre'], ['across', 'Across']]

const STEPS = 4              // classes from `from` to `to` before they repeat
const SPAN = 8               // reference lengths over which radius and across run

export const isVarying = v => v !== null && typeof v === 'object' && typeof v.vary === 'string'

const clamp01 = t => Math.min(1, Math.max(0, t))

// Where an item is, on a grid coarse enough to ignore rounding noise.
export const place = (p, R) => `${Math.floor(p[0] / R * 16 + 0.371)},${Math.floor(p[1] / R * 16 + 0.371)}`

// The value of setting v for an item. key names the setting, so two settings
// of one item vary independently; refLen is the tiling's reference length.
export function varied(v, item, { key = '', seed = 1, refLen = 1 } = {}) {
  if (!isVarying(v)) return v
  const list = v.values
  if (v.vary === 'class') {
    const c = item.cls ?? 0
    if (list) return list[c % list.length]
    return v.from + (v.to - v.from) * (c % STEPS) / (STEPS - 1)
  }
  let t = 0
  if (v.vary === 'random') t = hashString01(`${seed}|${key}|${place(item.p, refLen)}`)
  else if (v.vary === 'radius') t = clamp01(Math.hypot(item.p[0], item.p[1]) / (SPAN * refLen))
  else if (v.vary === 'across') t = clamp01(0.5 + item.p[0] / (2 * SPAN * refLen))
  if (list) return list[Math.min(list.length - 1, Math.floor(t * list.length))]
  return v.from + (v.to - v.from) * t
}

// The values a setting can take, for things decided once for all items.
export function rangeOf(v) {
  if (!isVarying(v)) return [v]
  return v.values ?? [v.from, v.to]
}
