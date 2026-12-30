// Polygon helpers. A polygon is an array of [x, y] vertices, not closed (the
// last vertex is not repeated).
//
// Canvas coordinates have y pointing down, so a polygon with positive signed
// area here looks clockwise on screen.

import { add2D, sub2D, scale2D, dot2D, cross2D, norm2D, lineIntersect, distToSegment } from './vec.js'

// Shoelace area, summed edge i → i+1 starting at vertex 0.
export function signedArea(v) {
  let a = 0
  for (let i = 0, n = v.length; i < n; i++) {
    const [ax, ay] = v[i], [bx, by] = v[(i + 1) % n]
    a += ax * by - bx * ay
  }
  return a / 2
}

// Vertex average (not the area centroid).
export function centroid(vertices) {
  const n = vertices.length
  return [
    vertices.reduce((s, v) => s + v[0], 0) / n,
    vertices.reduce((s, v) => s + v[1], 0) / n,
  ]
}

// Even-odd ray-crossing test.
export function pointInPolygon([px, py], vertices) {
  const n = vertices.length
  let inside = false
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = vertices[i], [xj, yj] = vertices[j]
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi)
      inside = !inside
  }
  return inside
}

// Distance from p to the nearest edge of the polygon.
export function distToBoundary(p, pts) {
  let d = Infinity
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) d = Math.min(d, distToSegment(p, pts[j], pts[i]))
  return d
}

// Returns the polygon wound with non-positive signed area (reversed copy if
// needed). Every motif builds its rays on this winding.
export function ensureClockwise(vertices) {
  return signedArea(vertices) > 0 ? [...vertices].reverse() : vertices
}

export function bounds(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of pts) {
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  return { x0, y0, x1, y1 }
}

// ── Insets ──────────────────────────────────────────────────────────────────

// Shrinks a convex polygon with positive signed area by d (each edge moved
// inward, mitred). No collapse handling: d must be small next to the polygon.
export function insetConvex(poly, d) {
  const n = poly.length
  const out = []
  for (let i = 0; i < n; i++) {
    const p = poly[i], a = poly[(i - 1 + n) % n], b = poly[(i + 1) % n]
    const ux = p[0] - a[0], uy = p[1] - a[1], lu = Math.hypot(ux, uy)
    const vx = b[0] - p[0], vy = b[1] - p[1], lv = Math.hypot(vx, vy)
    const nax = -uy / lu, nay = ux / lu, nbx = -vy / lv, nby = vx / lv
    const k = 1 + nax * nbx + nay * nby
    out.push([p[0] + (nax + nbx) * d / k, p[1] + (nay + nby) * d / k])
  }
  return out
}

// Insets a simple polygon with positive signed area by d, mitred. Works for
// concave polygons: edges that shrink to nothing are removed and the corners
// recomputed. Returns { pts, src } where src[i] is the input edge that output
// edge i came from, or null once the polygon has collapsed or the offset
// would be invalid (a corner closer than d to the original outline).
export function insetPolygon(pts, d) {
  let edges = pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length]
    const dir = norm2D(sub2D(b, a))
    const n = [-dir[1], dir[0]]            // inward for positive area
    return { p: add2D(a, scale2D(n, d)), dir, src: i }
  })
  for (let iter = 0; iter < pts.length + 2 && edges.length >= 3; iter++) {
    const corners = []
    for (let i = 0; i < edges.length; i++) {
      const e0 = edges[(i - 1 + edges.length) % edges.length], e1 = edges[i]
      const x = lineIntersect(e0.p, e0.dir, e1.p, e1.dir)
      if (!x) return null
      corners.push(x)
    }
    // An edge runs backwards once its two corners have crossed: drop it.
    const keep = []
    for (let i = 0; i < edges.length; i++) {
      const a = corners[i], b = corners[(i + 1) % edges.length]
      if (dot2D(sub2D(b, a), edges[i].dir) > 1e-9) keep.push(i)
    }
    if (keep.length === edges.length) {
      for (const c of corners) {
        if (!pointInPolygon(c, pts) || distToBoundary(c, pts) < d * 0.98) return null
      }
      if (signedArea(corners) <= 0) return null
      return { pts: corners, src: edges.map(e => e.src) }
    }
    if (keep.length < 3) return null
    edges = keep.map(i => edges[i])
  }
  return null
}

// ── Cleanup ─────────────────────────────────────────────────────────────────

// Faces traced from a planar graph can carry zero-width spikes (a dangling
// strand walked on both sides) and flat corners; both break mitred offsets and
// corner-based motifs. Drops them until every corner turns by a visible
// angle. Returns the loop wound with positive signed area, or null if nothing
// is left.
export function cleanFace(pts, eps) {
  let p = pts.filter((v, i) => {
    const w = pts[(i + 1) % pts.length]
    return Math.hypot(w[0] - v[0], w[1] - v[1]) > eps
  })
  let changed = true
  while (changed && p.length >= 3) {
    changed = false
    for (let i = 0; i < p.length; i++) {
      const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length]
      const u = sub2D(b, a), v = sub2D(c, b)
      const lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1])
      if (lu < eps || lv < eps || Math.abs(cross2D(u, v)) / (lu * lv) < 1e-3) {
        p.splice(i, 1)
        changed = true
        break
      }
    }
  }
  if (p.length < 3) return null
  const A = signedArea(p)
  if (Math.abs(A) < eps * eps) return null
  return A > 0 ? p : p.reverse()
}

// ── Clipping ────────────────────────────────────────────────────────────────

// Clips polylines to the inside of a convex polygon with positive signed area
// (Cyrus–Beck per segment). Returns segments [[a, b], …].
export function clipToConvex(polylines, poly) {
  const n = poly.length
  const edges = poly.map((p, i) => {
    const q = poly[(i + 1) % n]
    return { p, nx: -(q[1] - p[1]), ny: q[0] - p[0] }   // inward normal
  })
  const out = []
  for (const pl of polylines) {
    for (let i = 0; i + 1 < pl.length; i++) {
      const a = pl[i], b = pl[i + 1]
      const dx = b[0] - a[0], dy = b[1] - a[1]
      let t0 = 0, t1 = 1
      for (const { p, nx, ny } of edges) {
        const num = (a[0] - p[0]) * nx + (a[1] - p[1]) * ny
        const den = dx * nx + dy * ny
        if (Math.abs(den) < 1e-12) { if (num < 0) { t1 = -1; break } continue }
        const t = -num / den
        if (den > 0) t0 = Math.max(t0, t)
        else t1 = Math.min(t1, t)
        if (t0 > t1) break
      }
      if (t0 < t1) out.push([[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]])
    }
  }
  return out
}

// Douglas–Peucker: drops points within `tol` of the simplified line. Closed
// loops are split at their first point and the point farthest from it, so
// both halves keep their ends.
export function simplifyPolyline(pts, tol, closed = false) {
  const n = pts.length
  if (n < 3) return pts.slice()
  const keep = new Uint8Array(n)
  const run = (i, j) => {
    const stack = [[i, j]]
    while (stack.length) {
      const [a, b] = stack.pop()
      let best = -1, bd = tol
      for (let k = a + 1; k < b; k++) {
        const d = distToSegment(pts[k], pts[a], pts[b])
        if (d > bd) { bd = d; best = k }
      }
      if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]) }
    }
  }
  if (closed) {
    let far = 0, fd = -1
    for (let k = 1; k < n; k++) {
      const d = Math.hypot(pts[k][0] - pts[0][0], pts[k][1] - pts[0][1])
      if (d > fd) { fd = d; far = k }
    }
    keep[0] = keep[far] = 1
    run(0, far)
    // Second half: far … n−1, back to 0.
    const tail = pts.slice(far).concat([pts[0]])
    const sub = simplifyPolyline(tail, tol, false)
    const head = []
    for (let k = 0; k <= far; k++) if (keep[k]) head.push(pts[k])
    return head.concat(sub.slice(1, -1))
  }
  keep[0] = keep[n - 1] = 1
  run(0, n - 1)
  const out = []
  for (let k = 0; k < n; k++) if (keep[k]) out.push(pts[k])
  return out
}

// Indices that polylines with matching points (the sides of a band, say)
// can't do without: every line stays within tol. Indices in must are kept.
export function thinTogether(lines, tol, must = []) {
  const n = lines[0].length
  const keep = new Uint8Array(n)
  keep[0] = keep[n - 1] = 1
  for (const i of must) keep[i] = 1
  const off = (l, i, j, k) => {
    const dx = l[j][0] - l[i][0], dy = l[j][1] - l[i][1], x = l[k][0] - l[i][0], y = l[k][1] - l[i][1]
    const t = Math.min(1, Math.max(0, (x * dx + y * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(x - dx * t, y - dy * t)
  }
  const stack = []
  for (let i = 0, j = 1; j < n; j++) if (keep[j]) { stack.push([i, j]); i = j }
  while (stack.length) {
    const [i, j] = stack.pop()
    let worst = tol, at = -1
    for (let k = i + 1; k < j; k++) for (const l of lines) { const e = off(l, i, j, k); if (e > worst) { worst = e; at = k } }
    if (at > 0) { keep[at] = 1; stack.push([i, at], [at, j]) }
  }
  return lines[0].map((_, i) => i).filter(i => keep[i])
}
