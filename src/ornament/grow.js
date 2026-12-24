// Lines that grow inside a shape: a scroll that coils in from a corner, or
// branches that fork from the middle out to every corner.

import { cleanFace, pointInPolygon } from '../geom/index.js'
import { corners, heading, middleOf, polar, roomAt } from './path.js'

// How far the outline is from c by direction, smoothed so a scroll that
// follows it has no kinks.
function reachAround(pts, c, N = 72) {
  const far = Array.from({ length: N }, (_, k) => {
    const a = k * 2 * Math.PI / N, ux = Math.cos(a), uy = Math.sin(a)
    let m = Infinity
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], ex = q[0] - p[0], ey = q[1] - p[1]
      const den = ux * ey - uy * ex
      if (Math.abs(den) < 1e-9) continue
      const x = p[0] - c[0], y = p[1] - c[1], t = (x * ey - y * ex) / den, s = (x * uy - y * ux) / den
      if (t > 0 && s >= -1e-6 && s <= 1 + 1e-6) m = Math.min(m, t)
    }
    return m
  })
  const least = Math.min(...far)
  const even = far.map((_, i) => {
    let sum = 0
    for (let j = -7; j <= 7; j++) sum += Math.min(far[(i + j + N) % N], least * 1.35)
    return sum / 15
  })
  return a => {
    const x = ((a / (2 * Math.PI)) % 1 + 1) % 1 * N, i = Math.floor(x), f = x - i
    return even[i % N] * (1 - f) + even[(i + 1) % N] * f
  }
}

const bezier = (a, b, c, d, t) => {
  const u = 1 - t
  return [0, 1].map(k => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k])
}

// side: 1 or −1. Starts at the corner farthest out (the upper left one of
// several) and ends near the middle.
export function scroll(outline, { turns = 1.5, side = 1, eps = 1e-3 } = {}) {
  const pts = cleanFace(outline, eps) ?? outline, c = middleOf(pts)
  const K = corners(outline, eps), from = K.length ? K : pts
  const dist = q => Math.hypot(q[0] - c[0], q[1] - c[1]), far = Math.max(...from.map(dist))
  const lean = q => Math.cos(heading(c, q) + 2.2)
  const start = from.filter(q => dist(q) > far * 0.96).sort((a, b) => lean(b) - lean(a))[0]
  const reach = reachAround(pts, c), a0 = heading(c, start), n = Math.ceil(90 * Math.max(1, turns))
  const at = u => {
    const a = a0 + side * 2 * Math.PI * turns * u ** 0.92
    return polar(c, a, reach(a) * (0.57 * (1 - u) ** 0.8 + 0.1))
  }
  // The coil, and a smooth lead into it that leaves the corner down its middle.
  const joinAt = Math.min(0.4, 0.2 / turns), join = at(joinAt), d = Math.hypot(join[0] - start[0], join[1] - start[1]) * 0.4
  const c1 = polar(start, heading(start, c), d), c2 = polar(join, heading(join, at(joinAt - 0.01)), d)
  const out = Array.from({ length: 24 }, (_, i) => bezier(start, c1, c2, join, i / 24))
  for (let i = Math.ceil(joinAt * n); i <= n; i++) out.push(at(Math.max(joinAt, i / n)))
  return out
}

// [{ pts, depth }], every fork one deeper. spread is half the angle of a fork.
export function branches(outline, { depth = 4, spread = 26 * Math.PI / 180, eps = 1e-3 } = {}) {
  const c = middleOf(outline), room = roomAt(c, outline), out = []
  const go = (p, a, length, level) => {
    if (level > depth || !pointInPolygon(polar(p, a, length * 1.15), outline)) return
    const q = polar(p, a, length)
    const b = polar([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], a + Math.PI / 2, length * 0.12 * (level % 2 ? 1 : -1))
    out.push({
      depth: level,
      pts: Array.from({ length: 13 }, (_, i) => {
        const t = i / 12, u = 1 - t
        return [0, 1].map(k => u * u * p[k] + 2 * u * t * b[k] + t * t * q[k])
      }),
    })
    for (const s of [1, -1]) go(q, a + s * spread, length * 0.8, level + 1)
  }
  for (const k of corners(outline, eps)) {
    const a = heading(c, k)
    go(polar(c, a, room * 0.12), a, Math.hypot(k[0] - c[0], k[1] - c[1]) * 0.24, 0)
  }
  return out
}
