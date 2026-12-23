// Lee rosettes (Motif → Type → Rosette).
//
// A rosette is a central star ringed by parallel-sided petals, the classic
// Islamic motif analysed by A. J. Lee ("Islamic Star Patterns", Muqarnas 4,
// 1987) and used as a figure in Kaplan's Taprats. Here it is built from the
// same edge rays as the Hankin motif, so straps leave every edge midpoint at
// the global angle θ and continue straight into the neighbouring tile's
// Hankin (or rosette) lines.
//
// Construction, per ray (left ray of edge i shown; right rays are mirrored):
//   1. The ray leaves its origin o on edge i at θ, leaning toward corner
//      V = vertex i+1.
//   2. It runs to the shoulder K, where it meets the bisector of the angle at
//      V between the edge (V → midpoint of edge i) and the radial (V → tile
//      centre). This is Lee's shoulder point.
//   3. At K it bends to run parallel to the inward radial through the edge
//      midpoint, giving the parallel-sided petal whose tip is the edge
//      midpoint. q blends the bend: q = 0 keeps the ray straight (a plain
//      {n/s} star), q = 1 is the full rosette.
//   4. It ends where it meets the right ray of edge i+s coming the other way,
//      so the inner lines close into the central star. s is the rosette's
//      reach: about n/3 for the classic look, plus the global Density.
//
// Rosettes are only drawn in regular polygons with at least 7 sides (octagons,
// dodecagons, girih decagons, …); every other tile keeps its Hankin motif.
// When the geometry degenerates for a tile (a shoulder outside the tile, a
// bent line that misses its partner) the tile falls back to Hankin too.
//
// Thick bands: each boundary line of a strap is the strap's centre polyline
// offset by the Hankin band half-width, with mitred joins, starting from the
// Hankin band ray origins so bands still join the neighbours exactly. The
// weave alternates over/under along each strap like Hankin, but crossings are
// counted per centre-line crossing, because a bent rosette strap can cross the
// same partner twice.

import { makeEdgeRays, bandCrossParam, mergeIntervals, pushWithGaps } from './hankin'
import { centroid, pointInPolygon, sub2D, add2D, scale2D, norm2D, cross2D } from './geom/index.js'

export const ROSETTE_MIN_SIDES = 7

// Number of crossings each inner line passes before it closes the central
// star: the classic Lee figure uses about n/3 (7, 8, 9 → 2; 10, 11, 12 → 3).
// Density adds to it, capped where lines would turn back on themselves.
export function rosetteReach(n, skip = 0) {
  const base = Math.max(1, Math.floor((n - 1) / 3))
  return Math.max(1, Math.min(Math.floor((n - 1) / 2), base + skip))
}

// True for a regular polygon: equal edges and equal circumradii within 1 %.
export function isRegularPolygon(vertices) {
  const n = vertices.length
  const c = centroid(vertices)
  let eMin = Infinity, eMax = 0, rMin = Infinity, rMax = 0
  for (let i = 0; i < n; i++) {
    const a = vertices[i], b = vertices[(i + 1) % n]
    const e = Math.hypot(b[0] - a[0], b[1] - a[1])
    const r = Math.hypot(a[0] - c[0], a[1] - c[1])
    eMin = Math.min(eMin, e); eMax = Math.max(eMax, e)
    rMin = Math.min(rMin, r); rMax = Math.max(rMax, r)
  }
  return eMin > 0 && (eMax - eMin) < 0.01 * eMax && (rMax - rMin) < 0.01 * rMax
}

export function wantsRosette(vertices) {
  return vertices.length >= ROSETTE_MIN_SIDES && isRegularPolygon(vertices)
}

// Line–line intersection: returns [t, u] with o1 + t·d1 = o2 + u·d2, or null.
function lineParams(o1, d1, o2, d2) {
  const den = cross2D(d1, d2)
  if (Math.abs(den) < 1e-10) return null
  const w = sub2D(o2, o1)
  return [cross2D(w, d2) / den, cross2D(w, d1) / den]
}

const perp = ([x, y]) => [-y, x] // cross(d, perp(d)) = 1 for unit d

// Rotates unit vector `from` toward unit vector `to` by fraction q of the
// (shorter) angle between them.
function blendDir(from, to, q) {
  const a0 = Math.atan2(from[1], from[0])
  let da = Math.atan2(to[1], to[0]) - a0
  while (da > Math.PI) da -= 2 * Math.PI
  while (da < -Math.PI) da += 2 * Math.PI
  const a = a0 + q * da
  return [Math.cos(a), Math.sin(a)]
}

// Offsets a polyline by signed distance h (positive = perp side of each
// segment's direction), with mitred joins. The first point is replaced by
// `start`, which must lie on the first offset line.
function offsetPolyline(pts, h, start) {
  const segs = []
  for (let k = 0; k < pts.length - 1; k++) {
    const d = norm2D(sub2D(pts[k + 1], pts[k]))
    segs.push({ p: add2D(pts[k], scale2D(perp(d), h)), d })
  }
  const out = [start]
  for (let k = 0; k < segs.length - 1; k++) {
    const r = lineParams(segs[k].p, segs[k].d, segs[k + 1].p, segs[k + 1].d)
    out.push(r ? add2D(segs[k].p, scale2D(segs[k].d, r[0])) : add2D(pts[k + 1], scale2D(perp(segs[k].d), h)))
  }
  return { pts: out, last: segs[segs.length - 1] }
}

// Builds the rosette for one clockwise regular tile. Pushes segments into
// outUnder / outOver like computeTileSegments and returns true, or returns
// false (pushing nothing) when the geometry degenerates.
export function computeRosetteSegments(vertices, thetaAt, delta, thick, overlap, overlapGap, bandWidth, skip, q, outUnder, outOver, refLen = null, outCenter = null) {
  const n = vertices.length
  const c = centroid(vertices)
  const s = rosetteReach(n, skip)
  const [rays] = makeEdgeRays(vertices, thetaAt, delta, false, bandWidth, refLen)

  // Shoulder and bent inner line for every ray. side 'L' = left ray of edge i
  // (leans to vertex i+1), side 'R' = right ray of edge i (leans to vertex i).
  const arm = (i, side) => {
    const ray = side === 'L' ? rays[i].left : rays[i].right
    const V = vertices[side === 'L' ? (i + 1) % n : i]
    const a = vertices[i], b = vertices[(i + 1) % n]
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const bis = norm2D(add2D(norm2D(sub2D(mid, V)), norm2D(sub2D(c, V))))
    const r = lineParams(ray.origin, ray.dir, V, bis)
    if (!r || r[0] <= 1e-6) return null
    const K = add2D(ray.origin, scale2D(ray.dir, r[0]))
    if (!pointInPolygon(K, vertices)) return null
    const axis = norm2D(sub2D(c, mid))
    return { origin: ray.origin, dir: ray.dir, K, u: blendDir(ray.dir, axis, q) }
  }
  const L = Array.from({ length: n }, (_, i) => arm(i, 'L'))
  const R = Array.from({ length: n }, (_, i) => arm(i, 'R'))
  if (L.includes(null) || R.includes(null)) return false

  // One strap pair per i: left ray of edge i meets right ray of edge i+s.
  const pairs = []
  for (let i = 0; i < n; i++) {
    const j = (i + s) % n
    const A = L[i], B = R[j]
    const r = lineParams(A.K, A.u, B.K, B.u)
    if (!r || r[0] <= 1e-6 || r[1] <= 1e-6) return false
    const E = add2D(A.K, scale2D(A.u, r[0]))
    if (!pointInPolygon(E, vertices)) return false
    pairs.push({ i, j, A: [A.origin, A.K, E], B: [B.origin, B.K, E] })
  }

  if (!thick) {
    for (const { A, B } of pairs) {
      for (const P of [A, B]) for (let k = 0; k < P.length - 1; k++) outOver.push([P[k], P[k + 1]])
    }
    return true
  }

  // Thick: offset each centre polyline by the Hankin band offsets. Variant v
  // of a ray starts at the matching Hankin band ray origin; its signed
  // perpendicular offset follows from that origin.
  const variants = makeEdgeRays(vertices, thetaAt, delta, true, bandWidth, refLen)
  const bandLines = (P, i, side) => variants.map(edges => {
    const vo = (side === 'L' ? edges[i].left : edges[i].right).origin
    const d0 = norm2D(sub2D(P[1], P[0]))
    const h = cross2D(d0, sub2D(vo, P[0]))
    return offsetPolyline(P, h, vo)
  })

  const bands = []
  for (let p = 0; p < pairs.length; p++) {
    const { i, j, A, B } = pairs[p]
    const la = bandLines(A, i, 'L'), lb = bandLines(B, j, 'R')
    // Close each variant pair at the intersection of their last offset lines
    const lineA = [], lineB = []
    for (let v = 0; v < variants.length; v++) {
      const r = lineParams(la[v].last.p, la[v].last.d, lb[v].last.p, lb[v].last.d)
      const end = r ? add2D(la[v].last.p, scale2D(la[v].last.d, r[0])) : A[A.length - 1]
      lineA.push([...la[v].pts, end])
      lineB.push([...lb[v].pts, end])
    }
    bands.push({ lines: lineA, center: A, plus: true, strand: p })
    bands.push({ lines: lineB, center: B, plus: false, strand: p })
  }

  if (!overlap) {
    for (const band of bands) for (const P of band.lines)
      for (let k = 0; k < P.length - 1; k++) outOver.push([P[k], P[k + 1]])
    if (outCenter) for (const band of bands)
      for (let k = 0; k < band.center.length - 1; k++) outCenter.push([band.center[k], band.center[k + 1]])
    return true
  }

  weavePolylineBands(bands, overlapGap, refLen ?? edgeLength(vertices), outUnder, outOver, outCenter)
  return true
}

function edgeLength(vertices) {
  const a = vertices[0], b = vertices[1]
  return Math.hypot(b[0] - a[0], b[1] - a[1])
}

// Positions on a polyline are k + t (segment index + fraction along it).
function polyCrossings(P, Q) {
  const out = []
  for (let k = 0; k < P.length - 1; k++) {
    for (let l = 0; l < Q.length - 1; l++) {
      const d1 = sub2D(P[k + 1], P[k]), d2 = sub2D(Q[l + 1], Q[l])
      const r = lineParams(P[k], d1, Q[l], d2)
      if (!r) continue
      const [t, u] = r
      if (t < -1e-6 || t >= 1 - 1e-6 || u < -1e-6 || u >= 1 - 1e-6) continue
      out.push([k + Math.max(0, t), l + Math.max(0, u)])
    }
  }
  return out
}

// Weave for straps made of polylines. Each band = { lines: [polyline per
// boundary], center: polyline, plus, strand }. Crossings between bands of
// different strands are found on the boundary lines and grouped by the
// centre-line crossing they belong to (nearest position along the strap), so
// two straps that cross twice give two crossings. Over/under then alternates
// along each band exactly as in the Hankin weave: a + band is over at its
// even crossings, a − band at its odd ones, + wins ties.
// With outCenter (lacería), each band's centre polyline is also emitted,
// gapped where its band passes under another.
function weavePolylineBands(bands, overlapGap, refLen, outUnder, outOver, outCenter = null) {
  // Boundary hits of band x by band y: per line of x, list of positions.
  const hits = (x, y, lines = bands[x].lines) => lines.map(P => {
    const pos = []
    for (let k = 0; k < P.length - 1; k++) {
      for (const Q of bands[y].lines) {
        for (let l = 0; l < Q.length - 1; l++) {
          for (const t of bandCrossParam(P[k], P[k + 1], Q[l], Q[l + 1])) {
            if (t > -1e-4 && t < 1 - 1e-6) pos.push(k + Math.max(0, Math.min(1, t)))
          }
        }
      }
    }
    return pos
  })

  const crossings = []
  for (let x = 0; x < bands.length; x++) {
    for (let y = x + 1; y < bands.length; y++) {
      if (bands[x].strand === bands[y].strand) continue
      const hx = hits(x, y), hy = hits(y, x)
      if (hx.every(h => h.length === 0) || hy.every(h => h.length === 0)) continue
      let centres = polyCrossings(bands[x].center, bands[y].center)
      if (centres.length === 0) {
        // Ribbons touch without their centre lines crossing (e.g. at a shared
        // edge midpoint): one crossing at the mean hit position.
        const mean = h => { const f = h.flat(); return f.reduce((a, b) => a + b, 0) / f.length }
        centres = [[mean(hx), mean(hy)]]
      }
      const assign = (h, which) => h.map(pos => centres.map((_, ci) =>
        pos.filter(p => nearestCentre(centres, which, p) === ci)))
      const ax = assign(hx, 0), ay = assign(hy, 1)
      centres.forEach((cp, ci) => {
        const onX = ax.map(l => l[ci]), onY = ay.map(l => l[ci])
        if (onX.every(l => l.length === 0) || onY.every(l => l.length === 0)) return
        crossings.push({ a: x, b: y, posA: onX, posB: onY, repA: cp[0], repB: cp[1], centres, ci })
      })
    }
  }

  for (let bi = 0; bi < bands.length; bi++) {
    const mine = []
    for (const c of crossings) {
      if (c.a === bi) mine.push({ c, rep: c.repA, side: 'a' })
      else if (c.b === bi) mine.push({ c, rep: c.repB, side: 'b' })
    }
    mine.sort((p, q) => p.rep - q.rep)
    mine.forEach((m, k) => {
      const over = bands[bi].plus ? k % 2 === 0 : k % 2 === 1
      if (m.side === 'a') m.c.aOver = over
      else m.c.bOver = over
    })
  }

  // gaps[band][line][segment] = list of [t0, t1]; the centre polyline is
  // stored as one extra line after the boundary lines.
  const gaps = bands.map(b => [...b.lines, b.center].map(P => P.slice(1).map(() => [])))
  const cutGap = (ui, li, P, ps) => {
    const lo = Math.min(...ps), hi = Math.max(...ps)
    // Gap margin in position units, measured on the segments at each end
    const segLen = k => {
      const kk = Math.max(0, Math.min(P.length - 2, k))
      return Math.hypot(P[kk + 1][0] - P[kk][0], P[kk + 1][1] - P[kk][1])
    }
    const g0 = lo - overlapGap * refLen / Math.max(1e-8, segLen(Math.floor(lo)))
    const g1 = hi + overlapGap * refLen / Math.max(1e-8, segLen(Math.floor(hi)))
    for (let k = 0; k < P.length - 1; k++) {
      const t0 = g0 - k, t1 = g1 - k
      if (t1 <= 0 || t0 >= 1) continue
      gaps[ui][li][k].push([t0, t1])
    }
  }
  for (const c of crossings) {
    let aOver
    if (c.aOver !== c.bOver) aOver = c.aOver
    else if (bands[c.a].plus !== bands[c.b].plus) aOver = bands[c.a].plus
    else aOver = true
    const ui = aOver ? c.b : c.a
    const posUnder = aOver ? c.posB : c.posA
    bands[ui].lines.forEach((P, li) => {
      if (posUnder[li].length) cutGap(ui, li, P, posUnder[li])
    })
    if (outCenter) {
      // Centreline hits on the over band's boundaries belonging to this crossing
      const oi = aOver ? c.a : c.b
      const which = aOver ? 1 : 0
      const ps = hits(ui, oi, [bands[ui].center])[0]
        .filter(p => nearestCentre(c.centres, which, p) === c.ci)
      if (ps.length) cutGap(ui, bands[ui].lines.length, bands[ui].center, ps)
    }
  }

  bands.forEach((band, bi) => band.lines.forEach((P, li) => {
    for (let k = 0; k < P.length - 1; k++) {
      const iv = gaps[bi][li][k]
      if (iv.length === 0) outOver.push([P[k], P[k + 1]])
      else pushWithGaps(outUnder, P[k], P[k + 1], mergeIntervals(iv))
    }
  }))
  if (outCenter) bands.forEach((band, bi) => {
    const P = band.center, li = band.lines.length
    for (let k = 0; k < P.length - 1; k++) pushWithGaps(outCenter, P[k], P[k + 1], mergeIntervals(gaps[bi][li][k]))
  })
}

// Index of the centre crossing whose position (coordinate `which`) is nearest p.
function nearestCentre(centres, which, p) {
  let best = 0
  for (let cj = 1; cj < centres.length; cj++)
    if (Math.abs(p - centres[cj][which]) < Math.abs(p - centres[best][which])) best = cj
  return best
}

// Contact angle θ (from the edge normal) at which Lee's classic rosette for an
// n-gon is drawn: each strap leaves the midpoint aimed at the next midpoint.
export function leeClassicTheta(n) {
  return Math.PI / 2 - Math.PI / n
}

