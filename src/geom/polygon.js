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

// Every vertex of a closed loop moved d to the left of travel ([-dy, dx]:
// inward for a loop wound with positive area, out from a hole wound the
// other way), mitred at corners. No edge is dropped, so the result lines up
// vertex for vertex with the loop; keep d small next to its edges.
export function offsetLoop(pts, d) {
  const n = pts.length
  const nrm = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
    return [-dy / l, dx / l]
  }
  return pts.map((p, i) => {
    const n0 = nrm(pts[(i + n - 1) % n], p), n1 = nrm(p, pts[(i + 1) % n])
    let mx = n0[0] + n1[0], my = n0[1] + n1[1]
    const l = Math.hypot(mx, my)
    if (l < 1e-9) return [p[0] + d * n1[0], p[1] + d * n1[1]]
    mx /= l; my /= l
    const k = d / Math.max(0.25, mx * n1[0] + my * n1[1])
    return [p[0] + k * mx, p[1] + k * my]
  })
}

// Clips polylines to the inside of any simple polygon (convex or not): each
// segment is split where it crosses the outline and the pieces whose middle
// is inside are kept. Returns segments [[a, b], …].
export function clipToPolygon(polylines, poly) {
  const n = poly.length
  const out = []
  for (const pl of polylines) {
    for (let i = 0; i + 1 < pl.length; i++) {
      const a = pl[i], b = pl[i + 1]
      const dx = b[0] - a[0], dy = b[1] - a[1]
      const ts = [0, 1]
      for (let j = 0; j < n; j++) {
        const p = poly[j], q = poly[(j + 1) % n]
        const ex = q[0] - p[0], ey = q[1] - p[1]
        const den = dx * ey - dy * ex
        if (Math.abs(den) < 1e-12) continue
        const t = ((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / den
        const u = ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / den
        if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t)
      }
      ts.sort((x, y) => x - y)
      for (let k = 0; k + 1 < ts.length; k++) {
        const t0 = ts[k], t1 = ts[k + 1]
        if (t1 - t0 < 1e-9) continue
        const tm = (t0 + t1) / 2
        if (pointInPolygon([a[0] + tm * dx, a[1] + tm * dy], poly)) {
          out.push([[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]])
        }
      }
    }
  }
  return out
}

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
