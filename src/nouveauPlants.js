// Flowers and leaves drawn to fit a tile, after the "adaptation of leaf and
// flower forms to various spaces" plates in turn-of-the-century design
// manuals: the tile gives the limits, the plant fills them.
//
//   • Flower — seen from above: one petal per corner (per two corners from
//     eight sides up), split at the edges, with a turned rim and stamens.
//   • Tulip — seen from the side: three petals fanning from a cup on the axis,
//     two leaves below, all reaching to the tile's outline.
//   • Leaf — a lobe into every corner, sinuses in from the edges, veins from
//     one node, and a stem.
//
// Shapes keep a gap to each other and to the tile's outline, so they can be
// cut out of paper. Everything is built from the tile's own outline: no
// templates, so any star-shaped tile works.

import { sub, add, scale, norm, len, dist, lerp, cross, dot, centroid, signedArea, insetPolygon } from './geom/index.js'

const TAU = Math.PI * 2

function cubic(a, b, c, d, n = 10) {
  const out = []
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t
    const p = u * u * u, q = 3 * u * u * t, r = 3 * u * t * t, s = t * t * t
    out.push([p * a[0] + q * b[0] + r * c[0] + s * d[0], p * a[1] + q * b[1] + r * c[1] + s * d[1]])
  }
  return out
}

// Polygon with every corner replaced by a curve reaching at most r along its
// two sides.
function rounded(pts, rad, n = 6) {
  const m = pts.length, out = []
  pts.forEach((p, i) => {
    const r = typeof rad === 'function' ? rad(p) : rad
    const a = pts[(i + m - 1) % m], b = pts[(i + 1) % m]
    const ra = Math.min(r, dist(a, p) * 0.48), rb = Math.min(r, dist(b, p) * 0.48)
    const A = add(p, scale(norm(sub(a, p)), ra)), B = add(p, scale(norm(sub(b, p)), rb))
    for (let k = 0; k <= n; k++) {
      const t = k / n, u = 1 - t
      out.push([u * u * A[0] + 2 * u * t * p[0] + t * t * B[0], u * u * A[1] + 2 * u * t * p[1] + t * t * B[1]])
    }
  })
  return out
}

// A line that swells to half-width w in the middle (or at its start) and
// tapers to a point, as a closed shape.
function taper(line, w, fromStart = false) {
  const n = line.length, L = [], R = []
  line.forEach((p, i) => {
    const d = norm(sub(line[Math.min(i + 1, n - 1)], line[Math.max(i - 1, 0)]))
    const t = i / (n - 1)
    const h = w * (fromStart ? 1 - 0.85 * t : Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.7)
    L.push([p[0] - d[1] * h, p[1] + d[0] * h])
    R.push([p[0] + d[1] * h, p[1] - d[0] * h])
  })
  return [...L, ...R.reverse()]
}

const disc = (c, r, n = 12) => Array.from({ length: n }, (_, i) => [c[0] + r * Math.cos(i * TAU / n), c[1] + r * Math.sin(i * TAU / n)])

// The outline as a loop starting at `from` (a point on edge / corner `base`):
// at(t) for t in 0…1, and slice(t0, t1), the stretch between with its corners.
function outlineFrom(v, from, base, corner) {
  const pts = [from]
  for (let i = 1; i <= v.length - (corner ? 1 : 0); i++) pts.push(v[(base + i) % v.length])
  pts.push(from)
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i], pts[i - 1]))
  const total = cum[cum.length - 1]
  const at = t => {
    const x = t * total
    let k = 0
    while (k < pts.length - 2 && cum[k + 1] < x) k++
    return lerp(pts[k], pts[k + 1], Math.min(1, (x - cum[k]) / (cum[k + 1] - cum[k] || 1)))
  }
  const slice = (a, b) => [at(a), ...pts.filter((_, i) => cum[i] > a * total + 1e-6 && cum[i] < b * total - 1e-6), at(b)]
  return { at, slice, total }
}

// Every edge midpoint and corner a plant could stand on: { index, corner,
// cls, up }. cls grades how well the axis mirrors the tile (lower is better).
export function plantBases(v) {
  const n = v.length, C = centroid(v)
  const E = v.reduce((a, p, i) => a + dist(p, v[(i + 1) % n]), 0) / n
  const out = []
  for (const corner of [false, true]) {
    for (let i = 0; i < n; i++) {
      const B = corner ? v[i] : lerp(v[i], v[(i + 1) % n], 0.5)
      const a = norm(sub(C, B))
      let err = 0
      for (let k = 0; k < n; k++) {
        const p = sub(v[(corner ? i + k : i + 1 + k) % n], B), q = sub(v[(i - k + 2 * n) % n], B)
        err = Math.max(err, Math.abs(dot(p, a) - dot(q, a)) + Math.abs(cross(a, p) + cross(a, q)))
      }
      // Whole classes: exact mirror on an edge, on a corner, then the rest.
      // Of two corner axes the longer one wins.
      // From six corners up either kind will do, whichever stands upright.
      const cls = Math.round(err / E * 20) * 10 + (corner && n < 6 ? 5 - Math.min(4, Math.round(dist(B, C) / E * 2)) : 0)
      out.push({ index: i, corner, cls, up: -a[1] + 1e-3 * a[0] })
    }
  }
  return out
}

// The one that mirrors the tile best, then the one pointing most nearly up.
export function plantBase(v) {
  return plantBases(v).reduce((best, b) => b.cls < best.cls || (b.cls === best.cls && b.up > best.up + 1e-6) ? b : best)
}

// ── Flower ──────────────────────────────────────────────────────────────────

function flower(v, E, gap) {
  const n = v.length, C = centroid(v)
  const step = n >= 8 && n % 2 === 0 ? 2 : 1
  const inner = Math.min(...v.map((p, i) => Math.abs(cross(norm(sub(v[(i + 1) % n], p)), sub(C, p)))))
  const shapes = [], detail = []
  for (let i = 0; i < n; i += step) {
    // Sector from the middle of the edge before to the middle of an edge after.
    const D0 = lerp(v[(i + n - 1) % n], v[i], 0.5)
    const D1 = lerp(v[(i + step - 1) % n], v[(i + step) % n], 0.5)
    const outer = [D0, ...Array.from({ length: step }, (_, k) => v[(i + k) % n]), D1]
    const sector = insetPolygon([C, ...outer], gap / 2)?.pts
    if (!sector) continue
    const petal = rounded(sector, p => dist(p, C) < inner * 0.4 ? E * 0.03 : E * 0.2)
    shapes.push({ pts: petal, part: 'petal' })
    // Turned rim: a crescent following the petal's outer edge.
    const mid = step === 2 ? lerp(v[i], v[(i + 1) % n], 0.5) : v[i]
    const pull = (p, t) => lerp(p, C, t)
    const a = pull(lerp(D0, outer[1], 0.35), 0.13), b = pull(lerp(D1, outer[outer.length - 2], 0.35), 0.13)
    const top = pull(mid, step === 2 ? 0.2 : 0.34)
    const rim = [a, ...cubic(a, lerp(a, pull(outer[1], 0.14), 0.75), lerp(b, pull(outer[outer.length - 2], 0.14), 0.75), b, 14)]
    detail.push(taper(rim.map((p, k) => lerp(p, top, 0.25 * Math.sin(Math.PI * k / 14) ** 6)), E * 0.013))
  }
  // Stamens: filaments with anthers, long and short in turn.
  const petals = shapes.length
  const m = petals * (petals > 6 ? 2 : 4)
  const a0 = Math.atan2(v[0][1] - C[1], v[0][0] - C[0])
  detail.push(disc(C, inner * 0.09, 16))
  for (let k = 0; k < m; k++) {
    const a = a0 + (k + 0.5) * TAU / m, u = [Math.cos(a), Math.sin(a)]
    const r = inner * (k % 2 ? 0.36 : 0.48)
    detail.push(taper([0.13, 0.5, 1].map(t => add(C, scale(u, r * Math.max(t, 0.13 * inner / r)))), inner * 0.014, true))
    detail.push(disc(add(C, scale(u, r)), inner * 0.032, 10))
  }
  return { shapes, detail }
}

// ── Tulip ───────────────────────────────────────────────────────────────────

// Smooth curve through points (centripetal enough for these even spacings).
function through(pts, n = 7) {
  const out = [pts[0]]
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1]
    const p = pts[i - 1] ?? a, q = pts[i + 2] ?? b
    out.push(...cubic(a, add(a, scale(sub(b, p), 1 / 6)), sub(b, scale(sub(q, a), 1 / 6)), b, n))
  }
  return out
}

// Half of the tulip in tile coordinates: x is a share of the tile's own
// half-width at that height, y a share of its height, so the same drawing
// stretches to whatever tile it stands in.
const CUP = [[0.05, 0.25], [0.36, 0.275], [0.63, 0.37], [0.75, 0.52], [0.8, 0.7], [0.97, 0.93]]
const CUP_IN = [[0.97, 0.93], [0.68, 0.87], [0.52, 0.76], [0.47, 0.58], [0.34, 0.4], [0.05, 0.27]]
const HEART = [[0, 0.3], [0.24, 0.41], [0.38, 0.58], [0.43, 0.76], [0.33, 0.89], [0.12, 0.93], [0, 0.985]]
const LEAF_OUT = [[0.07, 0.03], [0.45, 0.03], [0.82, 0.08], [0.97, 0.24], [0.97, 0.5]]
const LEAF_IN = [[0.97, 0.5], [0.85, 0.32], [0.58, 0.19], [0.28, 0.14], [0.07, 0.13]]

function tulip(v, E, gap, base) {
  const n = v.length
  const B = base.corner ? v[base.index] : lerp(v[base.index], v[(base.index + 1) % n], 0.5)
  const axis = norm(sub(centroid(v), B)), side = [-axis[1], axis[0]]
  // Height, and half-width to each side at a height.
  const reach = (p, d) => {
    let best = 0
    for (let i = 0; i < n; i++) {
      const a = v[i], e = sub(v[(i + 1) % n], a), den = cross(d, e)
      if (Math.abs(den) < 1e-9) continue
      const w = sub(a, p), u = cross(w, d) / den
      if (u > -1e-6 && u < 1 + 1e-6) best = Math.max(best, cross(w, e) / den)
    }
    return best
  }
  const H = reach(B, axis)
  const M = 40
  const table = [1, -1].map(s => {
    const raw = Array.from({ length: M + 1 }, (_, i) => Math.max(0, reach(add(B, scale(axis, H * Math.min(0.999, Math.max(0.001, i / M)))), scale(side, s)) - gap * 0.7))
    // Take the corners off the width, without ever leaving the tile.
    return raw.map((w, i) => {
      let sum = 0, c = 0
      for (let j = Math.max(0, i - 5); j <= Math.min(M, i + 5); j++) { sum += raw[j]; c++ }
      return Math.min(w, sum / c)
    })
  })
  // Tiles that close to a point at the top or bottom: side petals stop, and
  // leaves start, where there is still width to draw in.
  const wide = Math.max(...table[0]), ok = i => Math.min(table[0][i], table[1][i]) > wide * 0.36
  let hi = M, lo = 0
  while (hi > M / 2 && !ok(hi)) hi--
  while (lo < M / 4 && !ok(lo)) lo++
  const petalTop = Math.min(0.93, hi / M)
  const cupY = ([x, y]) => [x, 0.25 + (y - 0.25) * (petalTop - 0.25) / 0.68]
  const leafY = ([x, y]) => [x, y + lo / M * (1 - y / 0.5)]
  const at = s => ([x, y]) => {
    const T = table[s > 0 ? 0 : 1], q = Math.min(1, Math.max(0, y)) * M, k = Math.min(M - 1, Math.floor(q))
    const w = T[k] + (T[k + 1] - T[k]) * (q - k)
    return add(add(B, scale(axis, H * y)), scale(side, s * x * w))
  }
  const shapes = [], detail = []
  // The gap between parts is an inset, so it stays even however far the
  // drawing is stretched.
  const put = (pts, part) => {
    const ring = (signedArea(pts) < 0 ? pts.slice().reverse() : pts).filter((p, i, l) => dist(p, l[(i + 1) % l.length]) > 1e-3 * E)
    const m = ring.length
    if (m < 4) return
    // Where the full inset gives up (tips drawn out into a corner), nudge
    // every point along its own normal instead.
    const q = insetPolygon(ring, gap * 0.35)?.pts ?? ring.map((p, i) => {
      const d = norm(sub(ring[(i + 1) % m], ring[(i + m - 1) % m]))
      let room = Infinity
      for (let j = 3; j < m - 2; j++) room = Math.min(room, dist(p, ring[(i + j) % m]))
      const g = Math.min(gap * 0.35, room * 0.3)
      return [p[0] - d[1] * g, p[1] + d[0] * g]
    })
    shapes.push({ pts: q, part })
  }
  const heart = through(HEART)
  put([...heart.map(at(1)), ...heart.slice(1, -1).reverse().map(at(-1))], 'petal')
  for (const s of [1, -1]) {
    put([...through(CUP), ...through(CUP_IN).slice(1)].map(cupY).map(at(s)), 'petal')
    put([...through(LEAF_OUT), ...through(LEAF_IN).slice(1)].map(leafY).map(at(s)), 'leaf')
    detail.push(taper(through([[0.3, 0.085], [0.62, 0.13], [0.84, 0.25], [0.91, 0.37]]).map(leafY).map(at(s)), E * 0.01))
    detail.push(taper(through([[0.62, 0.48], [0.64, 0.6], [0.69, 0.75], [0.8, 0.86]]).map(cupY).map(at(s)), E * 0.01))
    detail.push(taper(through([[0.12, 0.44], [0.2, 0.58], [0.21, 0.72], [0.13, 0.83]]).map(at(s)), E * 0.01))
  }
  const stem = [0, 0.08, 0.16, 0.225].map(y => add(B, scale(axis, H * y)))
  shapes.push({ pts: taper(stem, Math.min(E * 0.022, gap * 0.45), true), part: 'leaf' })
  return { shapes, detail }
}

// ── Leaf ────────────────────────────────────────────────────────────────────

function leaf(vRaw, E, gap, base) {
  let v = insetPolygon(vRaw, gap * 0.8)?.pts ?? vRaw
  const n = vRaw.length
  // The inset may start at another corner: line the two up again.
  let shift = 0
  v.forEach((p, i) => { if (dist(p, vRaw[0]) < dist(v[shift], vRaw[0])) shift = i })
  v = [...v.slice(shift), ...v.slice(0, shift)]
  if (v.length !== n) return tulip(vRaw, E, gap, base)
  const i0 = base.index
  const rootOuter = base.corner ? vRaw[i0] : lerp(vRaw[i0], vRaw[(i0 + 1) % n], 0.5)
  const root = base.corner ? v[i0] : lerp(v[i0], v[(i0 + 1) % n], 0.5)
  const loop = outlineFrom(v, root, i0, base.corner)
  const top = loop.at(0.5)
  const H = dist(top, root), axis = norm(sub(top, root)), side = [-axis[1], axis[0]]
  const N = add(root, scale(axis, H * 0.3))
  // Lobe tips: every corner but the root, plus the top of the axis when it
  // ends on an edge.
  let tips = Array.from({ length: base.corner ? n - 1 : n }, (_, k) => v[(i0 + 1 + k) % n])
  if (!tips.some(p => dist(p, top) < 0.05 * E)) tips.splice(tips.length / 2 | 0, 0, top)
  const out = []
  const w = gap * 0.9
  // Which side of the axis the first tip lies on.
  const s0 = Math.sign(cross(axis, sub(tips[0], root))) || 1
  const hook = (T, sgn) => {
    // From the stem's side out round the base lobe and along to its tip.
    const near = lerp(root, T, 0.34)
    const start = add(N, scale(side, s0 * sgn * w))
    return [start, ...cubic(start, add(start, scale(axis, -H * 0.16)), lerp(near, root, 0.7), near, 8), ...cubic(near, lerp(near, T, 0.35), lerp(T, lerp(near, N, 0.12), 0.4), T, 8)]
  }
  out.push(...hook(tips[0], 1))
  for (let k = 0; k + 1 < tips.length; k++) {
    const T = tips[k], U = tips[k + 1]
    const Q = lerp(T, U, 0.5)
    const S = lerp(Q, N, 0.46)
    const e = scale(norm(sub(U, T)), Math.min(gap * 0.5, dist(T, U) * 0.05))
    const Sa = sub(S, e), Sb = add(S, e)
    out.push(...cubic(T, lerp(T, Q, 0.62), lerp(lerp(S, Q, 0.8), T, 0.12), Sa, 10))
    out.push(add(S, scale(norm(sub(N, S)), len(e))), Sb)
    out.push(...cubic(Sb, lerp(lerp(S, Q, 0.8), U, 0.12), lerp(U, Q, 0.62), U, 10))
  }
  out.push(...hook(tips[tips.length - 1], -1).reverse().slice(1))
  const shapes = [{ pts: out, part: 'leaf' }]
  const stemTop = add(root, scale(axis, H * 0.3 - gap * 1.4))
  shapes.push({ pts: taper([rootOuter, lerp(rootOuter, stemTop, 0.5), stemTop], Math.min(E * 0.022, w * 0.6), true), part: 'leaf' })
  // Veins, bowed a little towards the tip of the leaf.
  const detail = tips.map(T => {
    const M = add(lerp(N, T, 0.5), scale(axis, -0.05 * dist(N, T) * (dist(T, top) < 0.05 * E ? 0 : 1)))
    const line = [0, 0.15, 0.3, 0.45, 0.6, 0.72, 0.82].map(t => { const u = 1 - t; return add(add(scale(N, u * u), scale(M, 2 * u * t)), scale(T, t * t)) })
    return taper(line, E * 0.016, true)
  })
  return { shapes, detail }
}

// The plant for a tile: { shapes: [{ pts, part: 'petal' | 'leaf' }],
// detail: [pts] (veins, rims and stamens, drawn on top in the ground colour) }.
// kind 'mixed' picks by the number of corners.
export function buildPlant(v, kind, base) {
  const n = v.length
  const E = v.reduce((a, p, i) => a + dist(p, v[(i + 1) % n]), 0) / n
  const size = Math.sqrt(Math.abs(signedArea(v)))
  const gap = Math.min(E, size) * 0.05
  const k = kind === 'mixed' ? (n >= 6 ? 'flower' : n === 4 ? 'tulip' : 'leaf') : kind
  const unit = Math.min(E, size) * (n >= 8 ? 1.3 : 1)
  if (k === 'tulip') return tulip(v, unit, gap, base)
  if (k === 'leaf') return leaf(v, unit, gap, base)
  return flower(v, unit, gap)
}
