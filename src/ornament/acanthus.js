// Acanthus: a stem with a row of overlapping lobes down each side, bigger on
// the outside of the curl, and flutes (grooves) running back to the stem.

import { distToBoundary, pointInPolygon } from '../geom/index.js'
import { resample, turnBy, heading, along } from './path.js'

// Places by fraction t along a line and offset o to its left.
function follow(line, step) {
  const q = resample(line, step), n = q.length
  const dir = q.map((_, i) => heading(q[Math.max(0, i - 2)], q[Math.min(n - 1, i + 2)]))
  return {
    q, n,
    at(t, o) {
      const x = Math.max(0, Math.min(1, t)) * (n - 1), i = Math.min(n - 2, Math.floor(x)), u = x - i
      const a = dir[i] + turnBy(dir[i], dir[i + 1]) * u, s = Math.sin(a), c = Math.cos(a)
      return [q[i][0] * (1 - u) + q[i + 1][0] * u - s * o, q[i][1] * (1 - u) + q[i + 1][1] * u + c * o]
    },
  }
}

// Room to the side at t, up to want: clear of the shape's outline, of the
// line's other turns and of its own centre of curvature.
function clearance(F, length, inside) {
  return (t, side, want) => {
    const e = 3 / F.n, a = F.at(t - e, 0), b = F.at(t, 0), c = F.at(t + e, 0)
    const bend = turnBy(heading(a, b), heading(b, c)) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1)
    if (bend * side > 1e-6) want = Math.min(want, 0.72 / (bend * side))
    const gap = want * 0.12
    for (let k = 1; k <= 12; k++) {
      const p = F.at(t, side * want * k / 12)
      let hit = inside && (!pointInPolygon(p, inside) || distToBoundary(p, inside) < gap)
      for (let i = 0; i < F.n && !hit; i += 2) {
        if (Math.abs(i / (F.n - 1) - t) * length < want * 1.8) continue
        hit = Math.hypot(p[0] - F.q[i][0], p[1] - F.q[i][1]) < want * 0.3
      }
      if (hit) return want * (k - 1) / 12
    }
    return want
  }
}

const RAKE = 1.45, NOTCH = 0.5   // how far lobes lean on, how deep they part

function leafSide(F, side, { ta, tb, width, lobes, clear }) {
  const step = (tb - ta) / lobes, W = Array.from({ length: lobes + 2 }, (_, k) => Math.min(
    width * Math.sin(Math.PI * Math.min(1, 0.16 + Math.min(1, k / lobes) * 0.8)) ** 0.8, clear(Math.min(1, ta + k * step), side, width)))
  // One tight spot also narrows its neighbours.
  const w = i => Math.min(W[i], 1.5 * (W[i - 1] ?? W[i]) + width * 0.08, 1.5 * (W[i + 1] ?? W[i]) + width * 0.08)
  const edge = [F.at(ta, 0)], flutes = []
  for (let k = 0; k < lobes; k++) {
    const a = ta + k * step, tip = a + step * RAKE, e = a + step
    const wide = Math.max(width * 0.05, w(k + 1)), n0 = k ? NOTCH * w(k) : 0, n1 = k === lobes - 1 ? 0 : NOTCH * w(k + 1)
    for (let i = 1; i <= 14; i++) {
      const u = i / 14
      edge.push(F.at(a + (tip - a) * u ** 1.25, side * (n0 + (wide - n0) * Math.sin(u * Math.PI / 2) ** 0.8)))
    }
    for (let i = 1; i <= 6; i++) {
      const u = i / 6
      edge.push(F.at(tip + (e - tip) * (1 - (1 - u) ** 1.5), side * (wide + (n1 - wide) * u)))
    }
    if (wide < width * 0.15) continue
    const back = Math.max(ta, a - step * 0.9), t0 = tip - step * 0.18
    flutes.push(Array.from({ length: 11 }, (_, i) => F.at(t0 + (back - t0) * i / 10, side * wide * 0.86 * (1 - i / 10) ** 1.25)))
  }
  for (let i = 0; i <= 20; i++) edge.push(F.at(tb + (ta - tb) * i / 20, 0))
  return { edge, flutes }
}

// { shapes, lines } for one line. width: of the widest leaf; inside: a shape
// to stay in, or null.
export function acanthus(line, width, inside = null) {
  const { length } = along(line)
  const W = Math.min(width, length * 0.2), F = follow(line, Math.max(length / 240, W / 14))
  const clear = clearance(F, length, inside)
  const lobes = Math.max(3, Math.min(12, Math.round(length * 0.76 / (W * 0.85))))
  // The big side faces away from where the line ends up.
  const end = line[line.length - 1], l = F.at(0.5, 1), r = F.at(0.5, -1)
  const out = Math.hypot(l[0] - end[0], l[1] - end[1]) > Math.hypot(r[0] - end[0], r[1] - end[1]) ? 1 : -1
  const small = leafSide(F, -out, { ta: 0.06, tb: 0.72, width: W * 0.45, lobes: Math.max(2, lobes - 1), clear })
  const big = leafSide(F, out, { ta: 0.02, tb: 0.78, width: W, lobes, clear })
  return { shapes: [small.edge, big.edge], lines: [...small.flutes, ...big.flutes], stem: W * 0.16 }
}
