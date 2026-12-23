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
// This is the 14-gon vocabulary of the Subtiling node; the others, and the
// menu entry points, are in subtile.js.

import { signedArea, centroid } from './geom/index.js'
import {
  sub, dot, cross, rosettePolygon, chainLoops, boundaryPieces, pointInConvex, convexOverlap,
  indexFaces, vertexLookup, mergeRosettes,
} from './subgridGeom.js'

// Circumradius of the 2n-gon for rhombus edge S (see header).
export function rosetteRadius(S, n) {
  return S / (2 + 4 * Math.sin(Math.PI / (2 * n)) * Math.cos(Math.PI / n))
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

// ── main ─────────────────────────────────────────────────────────────────
// Sub-grid of a patch of rhombi from the n-fold multigrid (n odd).
export function shieldSubgrid(rhombi, n = 7) {
  if (rhombi.length === 0) return []

  const r0 = rhombi[0][0]
  const S = Math.hypot(r0[1][0] - r0[0][0], r0[1][1] - r0[0][1])
  const R = rosetteRadius(S, n)
  const tol = 1e-6 * S
  const q = 1e-4 * S
  const withShields = n % 2 === 1

  const { verts, faces: rhombs } = indexFaces(rhombi, q)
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
