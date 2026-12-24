// Small helpers for placing things on lines and in shapes.

import { cleanFace, dist, distToSegment, signedArea } from '../geom/index.js'

export const polar = (p, a, r) => [p[0] + r * Math.cos(a), p[1] + r * Math.sin(a)]
export const heading = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0])
// Angle difference in (−π, π].
export const turnBy = (a, b) => { const d = b - a; return Math.atan2(Math.sin(d), Math.cos(d)) }

// Centre of mass of a polygon.
export function middleOf(pts) {
  const A = signedArea(pts)
  const [ox, oy] = pts[0]
  if (Math.abs(A) < 1e-9) return [...pts[0]]
  let x = 0, y = 0
  for (let i = 0; i < pts.length; i++) {
    const px = pts[i][0] - ox, py = pts[i][1] - oy
    const q = pts[(i + 1) % pts.length], qx = q[0] - ox, qy = q[1] - oy
    const c = px * qy - qx * py
    x += (px + qx) * c
    y += (py + qy) * c
  }
  return [ox + x / (6 * A), oy + y / (6 * A)]
}

// The corners a person would count: turns under ~17° belong to a curve.
export function corners(pts, eps = 1e-3) {
  const q = cleanFace(pts, eps) ?? pts
  const n = q.length
  return q.filter((p, i) => Math.abs(turnBy(heading(q[(i + n - 1) % n], p), heading(p, q[(i + 1) % n]))) > 0.3)
}

// Distance from an inside point to the outline.
export function roomAt(p, pts) {
  let m = Infinity
  for (let i = 0; i < pts.length; i++) m = Math.min(m, distToSegment(p, pts[i], pts[(i + 1) % pts.length]))
  return m
}

// A line by distance travelled: { length, at(s) → { p, a } }.
export function along(pts, closed = false) {
  const q = closed ? [...pts, pts[0]] : pts
  const cum = [0]
  for (let i = 1; i < q.length; i++) cum.push(cum[i - 1] + dist(q[i - 1], q[i]))
  const length = cum[cum.length - 1]
  const at = s => {
    let lo = 0, hi = q.length - 2
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1
      if (cum[m] <= s) lo = m; else hi = m - 1
    }
    const d = cum[lo + 1] - cum[lo] || 1, t = (s - cum[lo]) / d
    const a = q[lo], b = q[lo + 1]
    return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], a: heading(a, b) }
  }
  return { length, at }
}

// Evenly spaced copy of a line, about `step` apart.
export function resample(pts, step) {
  const { length, at } = along(pts)
  const n = Math.max(2, Math.round(length / step))
  return Array.from({ length: n + 1 }, (_, i) => at(length * i / n).p)
}
