// Polygonal sub-grid for quasi-periodic rhombus tilings.
//
// After Bonner & Pelletier, "A 7-Fold System for Creating Islamic Geometric
// Patterns" (Bridges 2012): the rhombus tiling from the multigrid is used only
// as a guide ("super tiles") for a finer sub-grid on which the motif is drawn.
//
// For n-fold symmetry (n odd), with rhombus edge S:
//
//  1. Rosettes — a regular 2n-gon of circumradius R is centred on every
//     rhombus vertex, with a vertex pointing along every rhombus edge
//     direction. A corner of angle k·π/n therefore holds exactly k of its
//     edges.
//  2. Shields — the "1,2,4,5,7" tile: a regular n-gon with the same edge
//     length a as the 2n-gon, minus the two corner triangles beside one edge
//     (for n = 7: heptagon vertices 1,2,4,5,7; for n = 5 a golden triangle).
//     Its base (4–5) sits on a 2n-gon edge and its walls (2–4, 5–7, short
//     diagonals of length d = 2a·cos(π/n)) leave the 2n-gon along the radial
//     lines through the base's ends, so shields on neighbouring 2n-gon edges
//     share walls.
//     In the narrowest rhombus (angle π/n) the acute corner holds one 2n-gon
//     edge; its shield's walls lie along the two rhombus edges and end at the
//     vertices of the 2n-gons on the obtuse corners, so
//         S = 2R + d,   a = 2R·sin(π/2n)   ⇒   R = S / (2 + 4·sin(π/2n)·cos(π/n)).
//  3. Unions — 2n-gons that overlap (across the narrow rhombus's short
//     diagonal) merge into one union tile; the shields nestle into its crooks.
//  4. Interstices — whatever is left of each rhombus. In 7-fold the 12-gon
//     leftover is further split into two bow ties and a middle 8-gon (see
//     `splitInterstice`).
//
// Output uses the same `[vertices, meta]` format as the other tilings; meta
// is `{ subgrid: true, kind }` with kind 'rosette' | 'union' | 'shield' |
// 'bowtie' | 'interstice'.
//
// The 5-fold and 8-fold sub-grids (`generateSubgrid5`, `generateSubgrid8`)
// follow the same recipe with a gap of one tile edge between the 2n-gons
// instead of a shield. Every tile then has the same edge length and each
// rhombus fills in one fixed way, so they are built directly. Their extra
// kinds are 'pentagon' | 'hexagon' and 'square' | 'rhombus' | 'octagon'.

import { generateMultigrid } from './penrose.js'
import { signedArea, centroid } from './geom/index.js'

export { signedArea }

// ── small vector helpers ─────────────────────────────────────────────────
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const cross = (a, b) => a[0] * b[1] - a[1] * b[0]

const ptKey = (p, q) => `${Math.round(p[0] / q)},${Math.round(p[1] / q)}`

// Circumradius of the 2n-gon for rhombus edge S (see header).
export function rosetteRadius(S, n) {
  return S / (2 + 4 * Math.sin(Math.PI / (2 * n)) * Math.cos(Math.PI / n))
}

// 2n-gon centred on c, circumradius R, vertices at angles k·π/n.
function rosettePolygon(c, R, n) {
  const verts = []
  for (let k = 0; k < 2 * n; k++) {
    const a = k * Math.PI / n
    verts.push([c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)])
  }
  return verts
}

// Shield standing outward on edge p→q of a positively oriented polygon.
// Turtle-walk the regular n-gon v0 = q, v1 = p, … (left turns of 2π/n, so it
// lies outside the edge) and keep v0, v1, v3 … v(n−2).
export function shieldOnEdge(p, q, n) {
  const v = [q, p]
  let h = Math.atan2(p[1] - q[1], p[0] - q[0])
  const a = Math.hypot(p[0] - q[0], p[1] - q[1])
  for (let k = 2; k < n; k++) {
    h += 2 * Math.PI / n
    const last = v[v.length - 1]
    v.push([last[0] + a * Math.cos(h), last[1] + a * Math.sin(h)])
  }
  const out = [v[0], v[1]]
  for (let k = 3; k <= n - 2; k++) out.push(v[k])
  return out
}

// ── boundary tracing ─────────────────────────────────────────────────────
// Given directed boundary pieces (region on the left), chain them into closed
// loops. At a pinch vertex (several outgoing pieces) take the one turning
// most sharply left so loops stay minimal.
function chainLoops(pieces, q) {
  const out = new Map()
  for (const pc of pieces) {
    const k = ptKey(pc[0], q)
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
      const cands = (out.get(ptKey(cur[1], q)) ?? []).filter(p => !used.has(p))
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
function boundaryPieces(poly, others, keep, reverse) {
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
function pointInConvex(p, poly, eps) {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const e = sub(b, a)
    const l = Math.hypot(e[0], e[1])
    if (cross(e, sub(p, a)) / l < eps) return false
  }
  return true
}

// Do two convex polygons overlap by more than tol (touching doesn't count)?
function convexOverlap(A, B, tol) {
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

// ── interstice refinement ───────────────────────────────────────────────
// Interior angle of each vertex in units of π/n (rounded).
function angleSignature(loop, n) {
  const m = loop.length
  return loop.map((b, i) => {
    const a = loop[(i - 1 + m) % m], c = loop[(i + 1) % m]
    let t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])
    t = ((t + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
    return Math.round((Math.PI - t) / (Math.PI / n))
  })
}

// Index k such that the signature read from k matches `pattern`, or -1.
function matchSignature(sig, pattern) {
  if (sig.length !== pattern.length) return -1
  for (let k = 0; k < sig.length; k++) {
    if (pattern.every((v, i) => sig[(k + i) % sig.length] === v)) return k
  }
  return -1
}

const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
function reflectAcross(p, a, b) {
  const d = sub(b, a)
  const t = dot(sub(p, a), d) / dot(d, d)
  const f = [a[0] + d[0] * t, a[1] + d[1] * t]
  return [2 * f[0] - p[0], 2 * f[1] - p[1]]
}

// 7-fold bow-tie 12-gon (angles 3,6,9,6,3,8,3,6,9,6,3,8 in π/7, labelled
// v0…v11 in that order): each end (v3…v7 and v9…v1) is closed off into a
// bow tie whose second waist is the end's notch vertex (v5 / v11) reflected
// across the line joining the midpoints of the end's two short edges
// (v3v4 & v6v7 / v9v10 & v0v1). The middle 8-gon is left.
const BOWTIE12 = [3, 6, 9, 6, 3, 8, 3, 6, 9, 6, 3, 8]

function splitInterstice(loop, n) {
  if (n === 7) {
    const k = matchSignature(angleSignature(loop, n), BOWTIE12)
    if (k >= 0) {
      const v = i => loop[(k + i) % 12]
      const P = reflectAcross(v(5), mid(v(3), v(4)), mid(v(6), v(7)))
      const Q = reflectAcross(v(11), mid(v(9), v(10)), mid(v(0), v(1)))
      return [
        [[v(3), v(4), v(5), v(6), v(7), P], { subgrid: true, kind: 'bowtie' }],
        [[v(9), v(10), v(11), v(0), v(1), Q], { subgrid: true, kind: 'bowtie' }],
        [[v(1), v(2), v(3), P, v(7), v(8), v(9), Q], { subgrid: true, kind: 'interstice' }],
      ]
    }
  }
  return [[loop, { subgrid: true, kind: 'interstice' }]]
}

// ── rhombus vertices and merged 2n-gons ─────────────────────────────────
// Unique vertices and positively oriented rhombi; `ids` index into `verts`.
function indexRhombi(rhombi, q) {
  const vIndex = new Map()
  const verts = []
  const rhombs = []
  for (const [pts] of rhombi) {
    const poly = pts.slice()
    if (signedArea(poly) < 0) poly.reverse()
    const ids = poly.map(p => {
      const k = ptKey(p, q)
      if (!vIndex.has(k)) { vIndex.set(k, verts.length); verts.push(p) }
      return vIndex.get(k)
    })
    rhombs.push({ poly, ids })
  }
  return { verts, rhombs }
}

// Spatial hash of the vertices: near(p, rad) lists the indices within rad of p.
function vertexLookup(verts, cell) {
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
function mergeRosettes(verts, rosettes, R, near, tol, q) {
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

// ── 5-fold: decagons, pentagons, hexagons ───────────────────────────────
const tile = (pts, kind) => [pts, { subgrid: true, kind }]
const polar = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]
const heading = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0])

// Regular m-gon with p→q as its first side, on the positive side of p→q.
function regularOnEdge(p, q, m) {
  const a = Math.hypot(q[0] - p[0], q[1] - p[1])
  const out = [p, q]
  let h = heading(p, q)
  while (out.length < m) out.push(polar(out[out.length - 1], a, h += 2 * Math.PI / m))
  return out
}

// Interior angle of a positively oriented polygon at vertex i, as a whole
// number of `step`s.
function cornerSteps(poly, i, step) {
  const m = poly.length
  const v = poly[i]
  const a = heading(v, poly[(i + m - 1) % m]) - heading(v, poly[(i + 1) % m])
  return Math.round(((a + 2 * Math.PI) % (2 * Math.PI)) / step)
}

// Penrose rhombi with a regular decagon on every vertex, corners on the
// rhombus edges, neighbours one tile edge apart: S = 2R + a. A regular
// pentagon stands on that gap on each side of every rhombus edge. In the
// narrow rhombus the pentagons of the two edges at an acute corner coincide,
// and with the merged decagons they fill it. In the wide one the four
// pentagons leave a hexagon in the middle.
export function generateSubgrid5(width, height) {
  const rhombi = generateMultigrid(width, height, 5)
  if (rhombi.length === 0) return []
  const n = 5, step = Math.PI / n
  const S = Math.hypot(...sub(rhombi[0][0][1], rhombi[0][0][0]))
  const R = S / (2 + 2 * Math.sin(Math.PI / (2 * n)))
  const q = 1e-4 * S
  const { verts, rhombs } = indexRhombi(rhombi, q)

  // One decagon orientation serves the whole tiling: every rhombus edge
  // points along a multiple of π/5 (family 0 of the multigrid is the x axis).
  const rosettes = verts.map(c => rosettePolygon(c, R, n))
  const shapes = mergeRosettes(verts, rosettes, R, vertexLookup(verts, 2 * R), 1e-6 * S, q)

  for (const { poly } of rhombs) {
    // Start at the smaller angle: 1 step in the narrow rhombus, 2 in the wide.
    const s = cornerSteps(poly, 0, step) <= 2 ? 0 : 1
    const v = [0, 1, 2, 3].map(i => poly[(s + i) % 4])
    const pentagons = v.map((p, i) => {
      const h = heading(p, v[(i + 1) % 4])
      return regularOnEdge(polar(p, R, h), polar(p, S - R, h), 5)
    })
    if (cornerSteps(v, 0, step) === 1) {
      shapes.push(tile(pentagons[0], 'pentagon'), tile(pentagons[2], 'pentagon'))
      continue
    }
    for (const p of pentagons) shapes.push(tile(p, 'pentagon'))
    // Middle hexagon: the point where the two pentagons beside each 72° corner
    // meet, and the middle decagon side at each 108° corner.
    const side = i => {
      const h = heading(v[i], v[(i + 1) % 4])
      return [polar(v[i], R, h + 2 * step), polar(v[i], R, h + step)]
    }
    shapes.push(tile([pentagons[0][3], ...side(1), pentagons[2][3], ...side(3)], 'hexagon'))
  }
  return shapes
}

// ── 8-fold: octagons, squares, rhombi ───────────────────────────────────
// 8-fold multigrid rhombi with a regular octagon on every vertex, sides facing
// the rhombus edges (with an even number of directions that is what keeps the
// octagon's own sides in the direction set), neighbours one tile edge apart.
// A square bridges each gap. A square of the guide leaves a regular octagon;
// in a 45° rhombus the two octagons at the obtuse corners touch at a point and
// leave a 45° rhombus on either side of it. Nothing overlaps.
export function generateSubgrid8(width, height) {
  const rhombi = generateMultigrid(width, height, 8)
  if (rhombi.length === 0) return []
  const step = Math.PI / 4
  const S = Math.hypot(...sub(rhombi[0][0][1], rhombi[0][0][0]))
  const a = S / (1 + 1 / Math.tan(step / 2))
  const R = a / (2 * Math.sin(step / 2))
  const q = 1e-4 * S
  const { verts, rhombs } = indexRhombi(rhombi, q)

  const shapes = verts.map(c =>
    tile(Array.from({ length: 8 }, (_, k) => polar(c, R, (k + 0.5) * step)), 'rosette'))

  const bridged = new Set()
  for (const { poly, ids } of rhombs) {
    for (let i = 0; i < 4; i++) {
      const p = poly[i], r = poly[(i + 1) % 4]
      const key = [ids[i], ids[(i + 1) % 4]].sort((x, y) => x - y).join()
      if (bridged.has(key)) continue
      bridged.add(key)
      const h = heading(p, r)
      shapes.push(tile([
        polar(p, R, h - step / 2), polar(r, R, h + Math.PI + step / 2),
        polar(r, R, h + Math.PI - step / 2), polar(p, R, h + step / 2),
      ], 'square'))
    }

    // Octagon corners facing into the rhombus, in boundary order.
    const s = cornerSteps(poly, 0, step) <= 2 ? 0 : 1
    const inner = [0, 1, 2, 3].map(j => {
      const i = (s + j) % 4
      const h = heading(poly[i], poly[(i + 1) % 4])
      const k = cornerSteps(poly, i, step)
      return Array.from({ length: k }, (_, m) => polar(poly[i], R, h + (k - m - 0.5) * step))
    })
    if (inner[0].length === 2) {
      shapes.push(tile(inner.flat(), 'octagon'))
    } else {
      const [A, B, C, D] = inner   // B[1] and D[1] are the touching point
      shapes.push(tile([A[0], B[0], B[1], D[2]], 'rhombus'))
      shapes.push(tile([C[0], D[0], D[1], B[2]], 'rhombus'))
    }
  }
  return shapes
}

// ── main ─────────────────────────────────────────────────────────────────
export function generateSubgrid(width, height, symmetry = 7) {
  if (symmetry === 5) return generateSubgrid5(width, height)
  if (symmetry === 8) return generateSubgrid8(width, height)
  const n = symmetry
  const rhombi = generateMultigrid(width, height, n)
  if (rhombi.length === 0) return []

  const r0 = rhombi[0][0]
  const S = Math.hypot(r0[1][0] - r0[0][0], r0[1][1] - r0[0][1])
  const R = rosetteRadius(S, n)
  const tol = 1e-6 * S
  const q = 1e-4 * S
  const withShields = n % 2 === 1

  const { verts, rhombs } = indexRhombi(rhombi, q)
  const rosettes = verts.map(c => rosettePolygon(c, R, n))
  const near = vertexLookup(verts, 2 * R)

  const shapes = mergeRosettes(verts, rosettes, R, near, tol, q)

  // ── shields, corner by corner, narrowest corners first ──
  const shieldsIn = rhombs.map(() => [])
  if (withShields) {
    const corners = []
    rhombs.forEach(({ poly, ids }, ri) => {
      for (let k = 0; k < 4; k++) {
        const prev = poly[(k + 3) % 4], v = poly[k], next = poly[(k + 1) % 4]
        const a1 = sub(next, v), a2 = sub(prev, v)
        const ang = Math.acos(Math.max(-1, Math.min(1, dot(a1, a2) / Math.hypot(...a1) / Math.hypot(...a2))))
        corners.push({ ri, k, vid: ids[k], ang })
      }
    })
    corners.sort((x, y) => x.ang - y.ang)
    for (const { ri, vid } of corners) {
      const { poly } = rhombs[ri]
      const ros = rosettes[vid]
      const nearIds = near(verts[vid], 2 * R + S)
      for (let e = 0; e < ros.length; e++) {
        const p = ros[e], qq = ros[(e + 1) % ros.length]
        const mid = [(p[0] + qq[0]) / 2, (p[1] + qq[1]) / 2]
        if (!pointInConvex(mid, poly, tol)) continue          // edge not in this corner
        const sh = shieldOnEdge(p, qq, n)
        if (!sh.every(x => pointInConvex(x, poly, -10 * tol))) continue
        if (shieldsIn[ri].some(o => convexOverlap(o, sh, 10 * tol))) continue
        if (nearIds.some(j => convexOverlap(rosettes[j], sh, 10 * tol))) continue
        shieldsIn[ri].push(sh)
      }
    }
    for (const list of shieldsIn) for (const sh of list) shapes.push([sh, { subgrid: true, kind: 'shield' }])
  }

  // ── interstices: rhombus minus 2n-gons and shields ──
  rhombs.forEach(({ poly }, ri) => {
    const c = centroid(poly)
    const rad = Math.max(...poly.map(p => Math.hypot(p[0] - c[0], p[1] - c[1]))) + R
    const obstacles = [...near(c, rad).map(i => rosettes[i]), ...shieldsIn[ri]]
    const outsideAll = m => obstacles.every(o => !pointInConvex(m, o, -tol))
    const pieces = []
    pieces.push(...boundaryPieces(poly, obstacles, outsideAll, false))
    obstacles.forEach((ob, k) => {
      const others = [poly, ...obstacles.filter((_, kk) => kk !== k)]
      pieces.push(...boundaryPieces(ob, others, m =>
        pointInConvex(m, poly, tol) &&
        obstacles.every((o, kk) => kk === k || !pointInConvex(m, o, -tol)), true))
    })
    for (const loop of chainLoops(pieces, q)) {
      if (signedArea(loop) < 1e-4 * S * S) continue
      shapes.push(...splitInterstice(loop, n))
    }
  })

  return shapes
}

// The multigrid's tiles scale linearly with min(width, height) and nothing
// else, so generate once per symmetry at a reference size and rescale.
const REF = 1000
const cache = new Map()
export function getSubgrid(width, height, symmetry = 7) {
  if (!cache.has(symmetry)) cache.set(symmetry, generateSubgrid(REF, REF, symmetry))
  const k = Math.min(width, height) / REF
  return cache.get(symmetry).map(([pts, meta]) => [pts.map(([x, y]) => [x * k, y * k]), meta])
}
