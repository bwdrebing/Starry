// Potential flow inside a polygon: the velocity field of an ideal fluid that
// pours in through every side of a tile and drains into swirling sinks.
//
// Why a fluid: its streamlines never cross, run side by side in bundles,
// bend slowly and then coil up, which is what whiplash ornament does
// (nouveau.js). Tile sides are walls except round their midpoints, so nothing
// leaves the tile, and the inflow is a fixed function of the position along
// the side, so the tile next door sees the same flow there.
//
// Method of fundamental solutions: the field is a sum of the given sinks and
// of point sources sitting just outside the polygon, whose strengths are a
// least-squares fit to the wanted normal velocity along the boundary.

import { sub, len } from './geom/index.js'

const COLLOCATION = 14        // boundary points per side, for up to 6 sides
const COLLOCATION_MAX = 110   // … and at most this many in all
const SOURCE_OFFSET = 2.2     // how far out the sources sit, in point spacings
// How firmly the inflow is asked to be square to the side. Only a nudge: the
// normal velocity alone fixes the flow, so more of this makes the walls leak.
const TANGENT_WEIGHT = 0.35

// A side: an open polyline with arc-length lookup. `at(s)` (s in 0…1) gives
// the point, the unit direction and the inward normal; the polygon has
// positive signed area.
export function makeSide(pts) {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + len(sub(pts[i], pts[i - 1])))
  const L = cum[cum.length - 1]
  const at = s => {
    const x = Math.min(1, Math.max(0, s)) * L
    let k = 0
    while (k < pts.length - 2 && cum[k + 1] < x) k++
    const l = cum[k + 1] - cum[k] || 1
    const t = [(pts[k + 1][0] - pts[k][0]) / l, (pts[k + 1][1] - pts[k][1]) / l]
    const d = x - cum[k]
    return { p: [pts[k][0] + t[0] * d, pts[k][1] + t[1] * d], t, normal: [-t[1], t[0]] }
  }
  return { pts, L, at }
}

// Inflow speed at s along a side: a raised cosine of half-width `inlet` round
// the midpoint, carrying a total flux equal to the side's length.
export function inflow(s, inlet) {
  const x = (s - 0.5) / inlet
  return Math.abs(x) < 1 ? (1 + Math.cos(Math.PI * x)) / (2 * inlet) : 0
}

// Position s below which a share f (0…1) of the side's flux enters.
export function inflowPosition(f, inlet) {
  let lo = -1, hi = 1
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2
    if (0.5 + m / 2 + Math.sin(Math.PI * m) / (2 * Math.PI) < f) lo = m
    else hi = m
  }
  return 0.5 + inlet * lo
}

// Least squares through the normal equations, with a touch of ridge.
function leastSquares(rows, rhs, n) {
  const A = Array.from({ length: n }, () => new Float64Array(n + 1))
  rows.forEach((r, k) => {
    for (let i = 0; i < n; i++) {
      const ri = r[i], Ai = A[i]
      for (let j = i; j < n; j++) Ai[j] += ri * r[j]
      Ai[n] += ri * rhs[k]
    }
  })
  let trace = 0
  for (let i = 0; i < n; i++) { trace += A[i][i]; for (let j = 0; j < i; j++) A[i][j] = A[j][i] }
  for (let i = 0; i < n; i++) A[i][i] += 1e-9 * trace / n
  for (let i = 0; i < n; i++) {
    let p = i
    for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k
    if (p !== i) [A[i], A[p]] = [A[p], A[i]]
    for (let k = i + 1; k < n; k++) {
      const f = A[k][i] / A[i][i]
      if (f) for (let j = i; j <= n; j++) A[k][j] -= f * A[i][j]
    }
  }
  const x = new Float64Array(n)
  for (let i = n - 1; i >= 0; i--) {
    let s = A[i][n]
    for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j]
    x[i] = s / A[i][i]
  }
  return x
}

// sides: makeSide() list around the polygon. sinks: [{ p, flux, swirl }],
// fluxes adding up to the total length of the sides that let fluid in (a side
// marked `wall` lets none); swirl is the circulation.
// Returns ([x, y]) => velocity.
export function potentialFlow(sides, sinks, { inlet = 0.42 } = {}) {
  const per = Math.max(4, Math.min(COLLOCATION, Math.floor(COLLOCATION_MAX / sides.length)))
  const src = [], col = []
  for (const side of sides) {
    const gap = side.L / per
    for (let k = 0; k < per; k++) {
      const s = (k + 0.5) / per
      const { p, t, normal } = side.at(s)
      const g = side.wall ? 0 : inflow(s, inlet)
      col.push({ p, t, normal, g })
      if (k % 2 === 0 || per < 10) {
        // Between two boundary points, so the fit stays symmetric.
        const q = per % 2 || per < 10 ? side.at(s) : side.at((k + 1) / per)
        src.push([q.p[0] - q.normal[0] * gap * SOURCE_OFFSET, q.p[1] - q.normal[1] * gap * SOURCE_OFFSET])
      }
    }
  }
  const K = sinks.map(k => ({ x: k.p[0], y: k.p[1], q: -k.flux / (2 * Math.PI), g: k.swirl / (2 * Math.PI) }))
  const swirlAt = (x, y) => {
    let u = 0, v = 0
    for (const k of K) {
      const dx = x - k.x, dy = y - k.y, r2 = dx * dx + dy * dy + 1e-12
      u += (k.q * dx - k.g * dy) / r2
      v += (k.q * dy + k.g * dx) / r2
    }
    return [u, v]
  }
  const rows = [], rhs = []
  for (const c of col) {
    const r = src.map(s => {
      const dx = c.p[0] - s[0], dy = c.p[1] - s[1], r2 = dx * dx + dy * dy
      return [dx / r2, dy / r2]
    })
    const [u, v] = swirlAt(c.p[0], c.p[1])
    rows.push(r.map(a => a[0] * c.normal[0] + a[1] * c.normal[1]))
    rhs.push(c.g - (u * c.normal[0] + v * c.normal[1]))
    if (c.g > 0) {
      rows.push(r.map(a => TANGENT_WEIGHT * (a[0] * c.t[0] + a[1] * c.t[1])))
      rhs.push(-TANGENT_WEIGHT * (u * c.t[0] + v * c.t[1]))
    }
  }
  const q = leastSquares(rows, rhs, src.length)
  return ([x, y]) => {
    let [u, v] = swirlAt(x, y)
    for (let j = 0; j < src.length; j++) {
      const dx = x - src[j][0], dy = y - src[j][1], r = q[j] / (dx * dx + dy * dy)
      u += dx * r
      v += dy * r
    }
    return [u, v]
  }
}

// Streamline from p0 (midpoint rule in arc length). step(p) is the step
// length, stop(p) ends the walk. Returns points with the speed at each.
export function streamline(vel, p0, step, stop, max = 1500) {
  const pts = [p0], speed = [len(vel(p0))]
  const dir = p => { const v = vel(p), l = len(v) || 1; return [v[0] / l, v[1] / l] }
  let p = p0
  for (let i = 0; i < max; i++) {
    const h = step(p)
    const a = dir(p)
    const b = dir([p[0] + a[0] * h / 2, p[1] + a[1] * h / 2])
    p = [p[0] + b[0] * h, p[1] + b[1] * h]
    if (stop(p)) break
    pts.push(p)
    speed.push(len(vel(p)))
  }
  return { pts, speed }
}
