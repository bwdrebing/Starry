// The shapes the Stamp node places. Each takes a point p, a heading a
// (radians), a size s and options, and returns { shape, lines }: an outline
// (or null) and the lines that go with it (a leaf's rib, a glyph's strokes).
//
//   n      points or sides      ratio  proportion (inner radius of a star,
//   bend   curl of a leaf              width of a leaf, petal, bar or lozenge)
//   wane   −1…1 for the moon: thin crescent to full
//   veins  leaf veins too       pick   0–1, chooses the glyph

import { polar } from './path.js'

const ring = (p, r, n, a = 0) => Array.from({ length: n }, (_, i) => polar(p, a + i * 2 * Math.PI / n, r))
const starOutline = (p, r, n, ratio, a) => Array.from({ length: 2 * n }, (_, i) => polar(p, a + i * Math.PI / n, i % 2 ? r * ratio : r))
// Local frame: x along the heading, y to its side.
const frame = (p, a) => (x, y) => [p[0] + x * Math.cos(a) - y * Math.sin(a), p[1] + x * Math.sin(a) + y * Math.cos(a)]

function leaf(p, a, s, { ratio, bend, veins }) {
  const n = 22, mid = [], l = [], r = []
  let x = p, t = a - bend / 2
  for (let i = 0; i <= n; i++) {
    const u = i / n, w = s * ratio / 2 * Math.sin(Math.PI * u ** 0.8) ** 0.9 * (1 - 0.25 * u)
    mid.push(x)
    l.push(polar(x, t + Math.PI / 2, w || 0))
    r.push(polar(x, t - Math.PI / 2, w || 0))
    x = polar(x, t, s / n)
    t += bend / n
  }
  const lines = [mid.slice(0, -2)]
  if (veins) {
    for (let i = 4; i < n - 3; i += 3) {
      for (const side of [l, r]) {
        const q = side[i + 3], m = mid[i]
        lines.push([m, [m[0] + (q[0] - m[0]) * 0.8, m[1] + (q[1] - m[1]) * 0.8]])
      }
    }
  }
  return { shape: [...l, ...r.slice(1, -1).reverse()], lines }
}

const bezier = (a, b, c, d, n) => Array.from({ length: n }, (_, i) => {
  const t = i / n, u = 1 - t
  return [0, 1].map(k => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k])
})

// A flame-shaped petal: round shoulders drawn in to a point.
function petal(p, a, s, { ratio }) {
  const at = frame(p, a), w = s * ratio / 2
  const half = k => [
    ...bezier([0, 0], [0.3 * s, k * w * 0.6], [0.52 * s, k * w * 1.45], [0.78 * s, k * w * 0.45], 14),
    ...bezier([0.78 * s, k * w * 0.45], [0.87 * s, k * w * 0.12], [0.93 * s, 0], [s, 0], 8),
  ]
  const back = half(-1)
  return { shape: [...half(1), [s, 0], ...back.slice(1).reverse()].map(q => at(...q)), lines: [[at(0.05 * s, 0), at(0.75 * s, 0)]] }
}

function moon(p, a, s, { wane }) {
  if (wane >= 1) return { shape: ring(p, s, 40), lines: [] }
  const at = frame(p, a), out = []
  for (let i = 0; i <= 28; i++) { const t = -Math.PI / 2 + i / 28 * Math.PI; out.push([Math.cos(t) * s, Math.sin(t) * s]) }
  for (let i = 1; i < 28; i++) { const t = Math.PI / 2 - i / 28 * Math.PI; out.push([-Math.cos(t) * s * wane, Math.sin(t) * s]) }
  return { shape: wane <= -0.98 ? null : out.map(q => at(...q)), lines: [] }
}

// Made-up angular marks on a 2 × 4 stick lattice; not letters of any script.
const GLYPHS = [
  [[[0, 0], [0, 4]], [[2, 0], [2, 4]], [[0, 0.7], [2, 1.9]], [[0, 2.1], [2, 3.3]]],
  [[[0, 0], [0, 4]], [[0, 0], [2, 1.3]], [[0, 1.6], [2, 2.9]]],
  [[[0, 0], [0, 4]], [[0, 0], [1.7, 1.1], [0, 2.2]]],
  [[[0, 4], [0, 0], [1, 1.4], [2, 0], [2, 4]]],
  [[[1, 2.2], [0, 1.1], [1, 0], [2, 1.1], [1, 2.2], [1, 4]]],
  [[[0, 0], [0, 4]], [[0, 1.5], [2, 2.6], [2, 4]]],
  [[[0, 0], [2, 0], [2, 4]], [[2, 1.6], [0, 3]]],
  [[[2, 0], [2, 4]], [[2, 0.2], [0, 1.5], [2, 2.8]]],
  [[[0, 4], [0, 1.2], [1, 0], [2, 1.2], [2, 4]], [[0, 2.4], [2, 2.4]]],
  [[[0, 0], [2, 1.4], [0, 2.8]], [[2, 1.4], [2, 4]]],
  [[[0, 0], [0, 4], [2, 2.7]], [[0, 1.2], [2, 0]]],
  [[[0, 0], [1, 1.3], [2, 0]], [[0, 4], [1, 2.7], [2, 4]], [[1, 1.3], [1, 2.7]]],
]
function glyph(p, a, s, { pick }) {
  const at = frame(p, a), k = s / 4
  return { shape: null, lines: GLYPHS[Math.min(GLYPHS.length - 1, Math.floor(pick * GLYPHS.length))].map(l => l.map(([x, y]) => at((x - 1) * k, (y - 2) * k))) }
}

const only = shape => ({ shape, lines: [] })
export const SYMBOLS = {
  star: (p, a, s, o) => only(starOutline(p, s, o.n, o.ratio, a)),
  polygon: (p, a, s, o) => only(ring(p, s, o.n, a)),
  dot: (p, a, s) => only(ring(p, s, 20)),
  lozenge: (p, a, s, o) => only(starOutline(p, s, 2, o.ratio, a)),
  bar: (p, a, s, o) => { const at = frame(p, a), w = s * o.ratio; return only([at(-s, -w), at(s, -w), at(s, w), at(-s, w)]) },
  leaf, petal, moon, glyph,
}
