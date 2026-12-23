// Shared steps of every sub-grid (subgrid.js, subtile.js): index the guide
// tiling's vertices, merge overlapping 2n-gons, and trace what a set of convex
// obstacles leaves of a face.

import { signedArea } from './geom/index.js'

// ── small vector helpers ─────────────────────────────────────────────────
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0]

// Numbers points: id(p) is the same for points within q of each other.
// `points` lists the first point seen for each id.
export function pointIndex(q) {
  const cells = new Map()
  const points = []
  const id = p => {
    const cx = Math.round(p[0] / q), cy = Math.round(p[1] / q)
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (const k of cells.get(`${i},${j}`) ?? []) {
          if (Math.hypot(points[k][0] - p[0], points[k][1] - p[1]) < q) return k
        }
      }
    }
    const key = `${cx},${cy}`
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key).push(points.length)
    points.push(p)
    return points.length - 1
  }
  return { id, points }
}

// 2n-gon centred on c, circumradius R, vertices at angles phi + k·π/n.
export function rosettePolygon(c, R, n, phi = 0) {
  const verts = []
  for (let k = 0; k < 2 * n; k++) {
    const a = phi + k * Math.PI / n
    verts.push([c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)])
  }
  return verts
}

// ── boundary tracing ─────────────────────────────────────────────────────
// Given directed boundary pieces (region on the left), chain them into closed
// loops. At a pinch vertex (several outgoing pieces) take the one turning
// most sharply left so loops stay minimal.
export function chainLoops(pieces, q) {
  const { id } = pointIndex(q)
  const out = new Map()
  for (const pc of pieces) {
    const k = id(pc[0])
    if (!out.has(k)) out.set(k, [])
    out.get(k).push(pc)
  }
  const used = new Set()
  const loops = []
  for (const start of pieces) {
    if (used.has(start)) continue
    const loop = []
    let cur = start
    let guard = 0
    while (cur && !used.has(cur) && guard++ < 10000) {
      used.add(cur)
      loop.push(cur[0])
      const cands = (out.get(id(cur[1])) ?? []).filter(p => !used.has(p))
      if (cands.length === 0) { cur = null; break }
      if (cands.length === 1) { cur = cands[0]; continue }
      // Most clockwise from the reversed incoming direction.
      const back = sub(cur[0], cur[1])
      const a0 = Math.atan2(back[1], back[0])
      let best = null, bestA = Infinity
      for (const c of cands) {
        const d = sub(c[1], c[0])
        let a = a0 - Math.atan2(d[1], d[0])
        while (a <= 1e-9) a += 2 * Math.PI
        while (a > 2 * Math.PI) a -= 2 * Math.PI
        if (a < bestA) { bestA = a; best = c }
      }
      cur = best
    }
    if (loop.length >= 3) loops.push(simplify(loop))
  }
  return loops
}

// Drop repeated and collinear vertices.
function simplify(loop) {
  let pts = loop.slice()
  let changed = true
  while (changed && pts.length > 3) {
    changed = false
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length]
      const ab = sub(b, a), bc = sub(c, b)
      const lab = Math.hypot(ab[0], ab[1]), lbc = Math.hypot(bc[0], bc[1])
      if (lab < 1e-7 || Math.abs(cross(ab, bc)) < 1e-6 * lab * lbc && dot(ab, bc) > 0) {
        pts.splice(i, 1)
        changed = true
        break
      }
    }
  }
  return pts
}

// Split segment a→b at its crossings with every edge of `polys`. Returns the
// sorted list of parameters in (0, 1).
function splitParams(a, b, polys) {
  const ts = [0, 1]
  const d = sub(b, a)
  const dd = dot(d, d)
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length]
      const e = sub(q, p)
      const den = cross(d, e)
      const ap = sub(p, a)
      if (Math.abs(den) < 1e-12 * Math.sqrt(dd * dot(e, e))) {
        // Parallel: if collinear, split at the other edge's endpoints.
        if (Math.abs(cross(ap, d)) < 1e-6 * dd) {
          ts.push(dot(sub(p, a), d) / dd, dot(sub(q, a), d) / dd)
        }
        continue
      }
      const t = cross(ap, e) / den
      const u = cross(ap, d) / den
      if (u >= -1e-9 && u <= 1 + 1e-9) ts.push(t)
    }
  }
  return ts.filter(t => t >= 0 && t <= 1).sort((x, y) => x - y)
    .filter((t, i, arr) => i === 0 || t - arr[i - 1] > 1e-9)
}

// Pieces of `poly`'s boundary (as directed segments), optionally reversed,
// whose midpoints satisfy `keep`.
export function boundaryPieces(poly, others, keep, reverse) {
  const pieces = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const ts = splitParams(a, b, others)
    for (let j = 0; j + 1 < ts.length; j++) {
      const p0 = [a[0] + (b[0] - a[0]) * ts[j], a[1] + (b[1] - a[1]) * ts[j]]
      const p1 = [a[0] + (b[0] - a[0]) * ts[j + 1], a[1] + (b[1] - a[1]) * ts[j + 1]]
      const m = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2]
      if (!keep(m)) continue
      pieces.push(reverse ? [p1, p0] : [p0, p1])
    }
  }
  return pieces
}

// ── convex polygon tests ────────────────────────────────────────────────
// Positively oriented convex polygons. eps > 0 → strictly inside by eps;
// eps < 0 → inside or within |eps| of the boundary.
export function pointInConvex(p, poly, eps) {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const e = sub(b, a)
    const l = Math.hypot(e[0], e[1])
    if (cross(e, sub(p, a)) / l < eps) return false
  }
  return true
}

// Do two convex polygons overlap by more than tol (touching doesn't count)?
export function convexOverlap(A, B, tol) {
  for (const P of [A, B]) {
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length]
      const e = sub(b, a)
      const l = Math.hypot(e[0], e[1])
      const nrm = [-e[1] / l, e[0] / l]
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity
      for (const x of A) { const t = dot(x, nrm); minA = Math.min(minA, t); maxA = Math.max(maxA, t) }
      for (const x of B) { const t = dot(x, nrm); minB = Math.min(minB, t); maxB = Math.max(maxB, t) }
      if (maxA <= minB + tol || maxB <= minA + tol) return false
    }
  }
  return true
}

// ── guide vertices and merged 2n-gons ─────────────────────────────────
// Unique vertices and positively oriented faces; `ids` index into `verts`.
export function indexFaces(faces, q) {
  const { id, points: verts } = pointIndex(q)
  const out = []
  for (const [pts] of faces) {
    const poly = pts.slice()
    if (signedArea(poly) < 0) poly.reverse()
    out.push({ poly, ids: poly.map(id) })
  }
  return { verts, faces: out }
}

// Spatial hash of the vertices: near(p, rad) lists the indices within rad of p.
export function vertexLookup(verts, cell) {
  const grid = new Map()
  verts.forEach((p, i) => {
    const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k).push(i)
  })
  return function near(p, rad) {
    const res = []
    for (let i = Math.floor((p[0] - rad) / cell); i <= Math.floor((p[0] + rad) / cell); i++)
      for (let j = Math.floor((p[1] - rad) / cell); j <= Math.floor((p[1] + rad) / cell); j++)
        for (const idx of grid.get(`${i},${j}`) ?? []) {
          const d = sub(verts[idx], p)
          if (d[0] * d[0] + d[1] * d[1] <= rad * rad) res.push(idx)
        }
    return res
  }
}

// One tile per cluster of overlapping 2n-gons: lone 2n-gons stay as they are,
// overlapping ones merge into their outline.
export function mergeRosettes(verts, rosettes, R, near, tol, q) {
  const parent = verts.map((_, i) => i)
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  verts.forEach((p, i) => {
    for (const j of near(p, 2 * R)) {
      if (j > i && convexOverlap(rosettes[i], rosettes[j], 10 * tol)) parent[find(i)] = find(j)
    }
  })
  const clusters = new Map()
  verts.forEach((_, i) => {
    const root = find(i)
    if (!clusters.has(root)) clusters.set(root, [])
    clusters.get(root).push(i)
  })

  const shapes = []
  for (const members of clusters.values()) {
    if (members.length === 1) {
      shapes.push([rosettes[members[0]], { subgrid: true, kind: 'rosette' }])
      continue
    }
    const polys = members.map(i => rosettes[i])
    const pieces = []
    polys.forEach((poly, mi) => {
      const others = polys.filter((_, k) => k !== mi)
      pieces.push(...boundaryPieces(poly, others,
        m => others.every(o => !pointInConvex(m, o, -tol)), false))
    })
    const loops = chainLoops(pieces, q)
    if (loops.length === 0) continue
    loops.sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))
    shapes.push([loops[0], { subgrid: true, kind: 'union', count: members.length }])
  }
  return shapes
}
