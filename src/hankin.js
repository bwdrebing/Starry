import { computeRosetteSegments, wantsRosette } from './rosette'

// Hankin "Polygons in Contact" algorithm.
// Each edge emits two rays at ±θ from its inward normal; the left ray of edge i
// pairs with the right ray of edge (i+1+skip)%n, converging at a star point.
//
// Thick mode: each ray becomes two offset band-edge lines (bplus outer, bminus inner).
// Overlap mode: each edge radiates a + band (left ray) and a − band (right ray);
//   each band is a ribbon bounded by its bplus/bminus lines. Bands weave by
//   alternating over/under at successive ribbon crossings along their travel:
//   a + band goes OVER its first crossing (the − band of its own edge) then
//   alternates under/over/…; a − band goes UNDER its first crossing then
//   alternates. When the two bands at a crossing disagree (both claim over or
//   both claim under), the + band wins over the − band as a tie-break.
//   The band that is under at a crossing gets a gap cut over the span where it
//   passes behind the other band's ribbon (plus an overlapGap margin).

export function rotate2D([x, y], a) {
  const c = Math.cos(a), s = Math.sin(a)
  return [x * c - y * s, x * s + y * c]
}
export function sub2D([ax, ay], [bx, by]) { return [ax - bx, ay - by] }
export function add2D([ax, ay], [bx, by]) { return [ax + bx, ay + by] }
export function scale2D([x, y], s) { return [x * s, y * s] }
export function norm2D([x, y]) { const l = Math.sqrt(x * x + y * y); return l ? [x / l, y / l] : [0, 0] }
export function dot2D([ax, ay], [bx, by]) { return ax * bx + ay * by }
export function cross2D([ax, ay], [bx, by]) { return ax * by - ay * bx }

export function centroid(vertices) {
  const n = vertices.length
  return [
    vertices.reduce((s, v) => s + v[0], 0) / n,
    vertices.reduce((s, v) => s + v[1], 0) / n,
  ]
}

// Returns [t, s, point] for the intersection of ray (o1+t*d1) and (o2+s*d2), or null.
export function rayIntersect(o1, d1, o2, d2) {
  const denom = cross2D(d1, d2)
  if (Math.abs(denom) < 1e-10) return null
  const diff = sub2D(o2, o1)
  const t = cross2D(diff, d2) / denom
  const s = cross2D(diff, d1) / denom
  if (t < 1e-6 || s < 1e-6) return null
  return [t, s, add2D(o1, scale2D(d1, t))]
}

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

function rayExitPolygon(origin, dir, vertices) {
  const n = vertices.length
  let minT = Infinity
  for (let i = 0; i < n; i++) {
    const a = vertices[i], b = vertices[(i + 1) % n]
    const ex = b[0] - a[0], ey = b[1] - a[1]
    const denom = dir[0] * ey - dir[1] * ex
    if (Math.abs(denom) < 1e-10) continue
    const dx = a[0] - origin[0], dy = a[1] - origin[1]
    const t = (dx * ey - dy * ex) / denom
    const u = (dx * dir[1] - dy * dir[0]) / denom
    if (t > 1e-4 && u >= -1e-6 && u <= 1 + 1e-6) minT = Math.min(minT, t)
  }
  return minT < Infinity ? [origin[0] + dir[0] * minT, origin[1] + dir[1] * minT] : null
}

// Mean edge length of a tiling: the length unit for band widths and weave
// gaps. Using one length for the whole tiling keeps a ribbon the same width
// all along its length even where edge lengths differ (dual tilings); on
// tilings with a single edge length it equals that length, so output there is
// unchanged. Memoised per shapes array.
const refLenCache = new WeakMap()
export function referenceEdgeLength(shapes) {
  let r = refLenCache.get(shapes)
  if (r !== undefined) return r
  let sum = 0, count = 0
  for (const shape of shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length]
      sum += Math.hypot(b[0] - a[0], b[1] - a[1])
      count++
    }
  }
  r = count ? sum / count : 1
  refLenCache.set(shapes, r)
  return r
}

// Returns per-edge ray objects for each band variant.
// thick=false → one variant; thick=true → [bplus (outer), bminus (inner)].
// Ray origins sit at delta·edgeLen/2 from the edge midpoint; thick bands are
// offset from there by a width measured in `refLen` (the tiling's reference
// edge length), not the edge's own length, so band width is constant.
export function makeEdgeRays(vertices, thetaAt, delta, thick = false, bandWidth = 0.2, refLen = null) {
  const n = vertices.length
  // Inward normal from the winding (left of each edge for positive signed
  // area). Unlike a centroid test this is right for non-convex tiles too.
  let area2 = 0
  for (let i = 0; i < n; i++) {
    const [ax, ay] = vertices[i], [bx, by] = vertices[(i + 1) % n]
    area2 += ax * by - bx * ay
  }
  const inSign = area2 >= 0 ? 1 : -1

  const buildVariant = (deltaForEdge) => {
    const edges = []
    for (let i = 0; i < n; i++) {
      const a = vertices[i], b = vertices[(i + 1) % n]
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const edgeDir = norm2D(sub2D(b, a))
      const edgeLen = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)
      const normal = scale2D(rotate2D(edgeDir, Math.PI / 2), inSign)

      const edgeTheta = thetaAt(mid[0], mid[1])
      const offset = deltaForEdge(edgeTheta, edgeLen)
      const oLeft  = sub2D(mid, scale2D(edgeDir, offset))
      const oRight = add2D(mid, scale2D(edgeDir, offset))

      edges.push({
        left:  { origin: oLeft,  dir: rotate2D(normal, +edgeTheta) },
        right: { origin: oRight, dir: rotate2D(normal, -edgeTheta) },
      })
    }
    return edges
  }

  if (!thick) return [buildVariant((et, L) => delta * L * 0.5)]
  const band = (et, L) => Math.min(L, bandWidth * (refLen ?? L) / (2 * Math.cos(et)))
  return [
    buildVariant((et, L) => delta * L * 0.5 - band(et, L)),
    buildVariant((et, L) => delta * L * 0.5 + band(et, L)),
  ]
}

export function ensureClockwise(vertices) {
  let area = 0
  const n = vertices.length
  for (let i = 0; i < n; i++) {
    const [ax, ay] = vertices[i]
    const [bx, by] = vertices[(i + 1) % n]
    area += ax * by - bx * ay
  }
  return area > 0 ? [...vertices].reverse() : vertices
}

// Maps each edge i to the partner edge whose right ray pairs with edge i's
// left ray.
//  • Convex tiles pair around a single cycle: i → (i+1+skip) % n. `skip` only
//    activates for cycles with strictly more than 6 edges; smaller polygons
//    keep their adjacent-edge motif.
//  • Non-convex tiles with exactly two reflex vertices splitting them into
//    two short chains (≤ 6 edges each — girih and 7-fold bow ties) are split
//    at the reflex vertices, and each chain pairs as its own closed cycle —
//    the chain-closing pair meets across the waist — so the motif stays
//    inside each lobe instead of straddling the pinch.
//  • Any other non-convex tile (2n-gon unions, irregular interstices) infers
//    its pairing from the rays themselves (after Kaplan & Salesin): every
//    left ray / right ray pair that meets inside the tile, with both legs
//    inside the tile, is a candidate; candidates are taken greedily, shortest
//    combined length first, never pairing the two edges either side of a
//    reflex corner. Long convex runs (union lobes) are first pre-paired with
//    the usual i → i+1+skip rule so Density applies to them. Rays left over
//    pair with the next free ray as a fallback.
// Flat (180°) corners (subdivision tilings) are neither reflex nor real
// corners; Density counts real corners only.
export function buildPairMap(vertices, skip, thetaAt, delta) {
  const n = vertices.length
  let area = 0
  for (let i = 0; i < n; i++) {
    const [ax, ay] = vertices[i]
    const [bx, by] = vertices[(i + 1) % n]
    area += ax * by - bx * ay
  }
  const wind = area >= 0 ? 1 : -1

  // Flat (180°) corners come from subdivision tilings, where a finer
  // neighbour's vertex is inserted into a coarse tile's edge. They are neither
  // reflex nor real corners, so the test is relative to the edge lengths and
  // Density counts real corners only.
  const reflex = []
  let corners = 0
  for (let i = 0; i < n; i++) {
    const p = vertices[(i - 1 + n) % n], v = vertices[i], q = vertices[(i + 1) % n]
    const ux = v[0] - p[0], uy = v[1] - p[1], wx = q[0] - v[0], wy = q[1] - v[1]
    const cr = ux * wy - uy * wx
    const tol = 1e-7 * Math.hypot(ux, uy) * Math.hypot(wx, wy) + 1e-12
    if (cr * wind < -tol) reflex.push(i)
    if (Math.abs(cr) > tol || ux * wx + uy * wy < 0) corners++
  }

  const pairWith = new Array(n)
  const shortChains = reflex.length === 2 &&
    (reflex[1] - reflex[0]) <= 6 && (n - (reflex[1] - reflex[0])) <= 6
  if (reflex.length > 0 && !shortChains && thetaAt) {
    return inferPairMap(vertices, thetaAt, delta, reflex, skip)
  }
  if (reflex.length === 2) {
    // edge k runs v[k] → v[k+1]; the chain starting at reflex vertex r owns
    // edges r, r+1, … up to (but not including) the other reflex vertex
    const chains = [[], []]
    for (let k = reflex[0]; k !== reflex[1]; k = (k + 1) % n) chains[0].push(k)
    for (let k = reflex[1]; k !== reflex[0]; k = (k + 1) % n) chains[1].push(k)
    for (const chain of chains) {
      const cs = chain.length > 6 ? skip : 0
      chain.forEach((e, idx) => { pairWith[e] = chain[(idx + 1 + cs) % chain.length] })
    }
  } else {
    const s = corners > 6 ? skip : 0
    for (let i = 0; i < n; i++) pairWith[i] = (i + 1 + s) % n
  }
  return pairWith
}

// Is segment a→b inside the polygon (endpoints may lie on the boundary)?
function segmentInside(a, b, vertices) {
  const n = vertices.length
  const d = sub2D(b, a)
  const len = Math.hypot(d[0], d[1])
  if (len < 1e-9) return true
  for (let i = 0; i < n; i++) {
    const p = vertices[i], q = vertices[(i + 1) % n]
    const e = sub2D(q, p)
    const den = cross2D(d, e)
    if (Math.abs(den) < 1e-12) continue
    const ap = sub2D(p, a)
    const t = cross2D(ap, e) / den
    const u = cross2D(ap, d) / den
    const tol = 1e-6
    if (t > tol && t < 1 - tol && u > tol && u < 1 - tol) return false
  }
  return pointInPolygon([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], vertices)
}

function inferPairMap(vertices, thetaAt, delta, reflex, skip = 0) {
  const n = vertices.length
  const [edges] = makeEdgeRays(vertices, thetaAt, delta, false)
  const isReflex = new Array(n).fill(false)
  for (const r of reflex) isReflex[r] = true
  const pairWith = new Array(n).fill(-1)
  const rightUsed = new Array(n).fill(false)

  // Long convex runs (e.g. each lobe of a 2n-gon union: consecutive edges of
  // one regular polygon) pair like a convex tile, i → i+1+skip, so the
  // Density setting carries over. Runs are cut at reflex corners and at
  // partial edges (ones shorter than the run's full edge length, where two
  // polygons were clipped against each other); only runs of > 6 full edges
  // count. Their unpaired end rays fall through to inference below.
  const edgeLen = i => {
    const a = vertices[i], b = vertices[(i + 1) % n]
    return Math.hypot(b[0] - a[0], b[1] - a[1])
  }
  for (let ri = 0; ri < reflex.length; ri++) {
    const start = reflex[ri], end = reflex[(ri + 1) % reflex.length]
    const chain = []
    for (let k = start; ; k = (k + 1) % n) { chain.push(k); if ((k + 1) % n === end) break }
    const full = Math.max(...chain.map(edgeLen))
    const runs = [[]]
    for (const e of chain) {
      if (Math.abs(edgeLen(e) - full) <= 1e-3 * full) runs[runs.length - 1].push(e)
      else runs.push([])
    }
    for (const run of runs) {
      if (run.length <= 6) continue
      for (let p = 0; p + 1 + skip < run.length; p++) {
        const i = run[p], j = run[p + 1 + skip]
        pairWith[i] = j
        rightUsed[j] = true
      }
    }
  }

  const cands = []
  for (let i = 0; i < n; i++) {
    if (pairWith[i] >= 0) continue
    for (let j = 0; j < n; j++) {
      if (i === j || rightUsed[j]) continue
      // Edges either side of a reflex corner: their rays diverge and would
      // only meet in a deep spike — let them run on across the tile instead.
      if ((j === (i + 1) % n && isReflex[j]) || (i === (j + 1) % n && isReflex[i])) continue
      const A = edges[i].left, B = edges[j].right
      const hit = rayIntersect(A.origin, A.dir, B.origin, B.dir)
      if (!hit) continue
      const [t, u, P] = hit
      if (!segmentInside(A.origin, P, vertices) || !segmentInside(B.origin, P, vertices)) continue
      cands.push({ i, j, cost: t + u })
    }
  }
  cands.sort((x, y) => x.cost - y.cost)
  for (const { i, j } of cands) {
    if (pairWith[i] >= 0 || rightUsed[j]) continue
    pairWith[i] = j
    rightUsed[j] = true
  }
  // Fallback for anything unmatched: nearest free right ray going round.
  for (let i = 0; i < n; i++) {
    if (pairWith[i] >= 0) continue
    for (let k = 1; k <= n; k++) {
      const j = (i + k) % n
      if (!rightUsed[j]) { pairWith[i] = j; rightUsed[j] = true; break }
    }
  }
  return pairWith
}

// Returns t-values on segment a→b where it is crossed by segment c→d.
// Normal case: one t (crossing within c→d's extent).
// Collinear case: two t values bracketing the overlap.
// t is NOT clamped — caller clamps to [0,1].
export function bandCrossParam(a, b, c, d) {
  const dab = [b[0] - a[0], b[1] - a[1]]
  const dcd = [d[0] - c[0], d[1] - c[1]]
  const denom = cross2D(dab, dcd)
  if (Math.abs(denom) < 1e-10) {
    const lenAB2 = dab[0] ** 2 + dab[1] ** 2
    if (lenAB2 < 1e-10) return []
    const perp = Math.abs(cross2D(sub2D(c, a), dab)) / Math.sqrt(lenAB2)
    if (perp > 1e-4) return []
    const tc = dot2D(sub2D(c, a), dab) / lenAB2
    const td = dot2D(sub2D(d, a), dab) / lenAB2
    const t0 = Math.min(tc, td), t1 = Math.max(tc, td)
    if (t1 - t0 < 1e-6) return []
    return [t0, t1]
  }
  const diff = sub2D(c, a)
  const t = cross2D(diff, dcd) / denom
  const s = cross2D(diff, dab) / denom
  if (s < -1e-4 || s > 1 + 1e-4) return []
  return [t]
}

// Merges overlapping [a, b] intervals. Input need not be sorted.
export function mergeIntervals(intervals) {
  if (intervals.length === 0) return []
  intervals.sort((a, b) => a[0] - b[0])
  const out = [[intervals[0][0], intervals[0][1]]]
  for (let k = 1; k < intervals.length; k++) {
    const last = out[out.length - 1]
    if (intervals[k][0] <= last[1] + 1e-9) last[1] = Math.max(last[1], intervals[k][1])
    else out.push([intervals[k][0], intervals[k][1]])
  }
  return out
}

// Pushes all visible sub-segments of origin→end after removing the (pre-merged) gap intervals.
export function pushWithGaps(list, origin, end, gapIntervals) {
  const dx = end[0] - origin[0], dy = end[1] - origin[1]
  if (dx * dx + dy * dy < 1e-12) return
  const lerp = t => [origin[0] + t * dx, origin[1] + t * dy]
  let prev = 0
  for (const [a, b] of gapIntervals) {
    const ac = Math.max(0, a), bc = Math.min(1, b)
    if (ac > prev + 1e-6) list.push([lerp(prev), lerp(ac)])
    if (bc > prev) prev = bc
  }
  if (prev < 1 - 1e-6) list.push([lerp(prev), lerp(1)])
}

export function buildThetaAt(shapes, parquetDirection, parquetFunction, theta, thetaMin, thetaMax, time, speed,
                      linearAngle = 0, centerX = 0, centerY = 0, ellipseAngle = 0, ellipseMajorScale = 1, ellipseMinorScale = 1) {
  if (parquetDirection === 'none') return () => theta

  const lerp = w => thetaMin + Math.max(0, Math.min(1, w)) * (thetaMax - thetaMin)

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, maxR = 0
  for (const shape of shapes) {
    const raw = shape[0]
    if (!raw) continue
    for (const [x, y] of raw) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      const r = Math.sqrt(x * x + y * y)
      if (r > maxR) maxR = r
    }
  }
  const rangeX = maxX - minX || 1e-8
  const rangeY = maxY - minY || 1e-8
  maxR = maxR || 1e-8

  if (parquetDirection === 'ltr') {
    const ca = Math.cos(linearAngle), sa = Math.sin(linearAngle)
    let minP = Infinity, maxP = -Infinity
    for (const shape of shapes) {
      const raw = shape[0]; if (!raw) continue
      for (const [vx, vy] of raw) {
        const p = vx * ca + vy * sa
        if (p < minP) minP = p
        if (p > maxP) maxP = p
      }
    }
    const rangeP = maxP - minP || 1e-8
    return (x, y) => lerp((x * ca + y * sa - minP) / rangeP)
  }
  if (parquetDirection === 'btt') {
    return (_x, y) => lerp((maxY - y) / rangeY)
  }
  if (parquetDirection === 'centered') {
    const cosA = Math.cos(ellipseAngle), sinA = Math.sin(ellipseAngle)
    const maj = (ellipseMajorScale || 1) * maxR
    const min = (ellipseMinorScale || 1) * maxR
    return (x, y) => {
      const dx = x - centerX, dy = y - centerY
      const lx = (dx * cosA + dy * sinA) / maj
      const ly = (-dx * sinA + dy * cosA) / min
      return lerp(Math.sqrt(lx * lx + ly * ly))
    }
  }
  if (parquetDirection === 'fn') {
    const t = time * speed
    if (parquetFunction === 'wave-ltr') {
      return (x, _y) => lerp((Math.sin(((x - minX) / rangeX) * Math.PI * 5 - t * 1.5) + 1) / 2)
    }
    if (parquetFunction === 'wave-btt') {
      return (_x, y) => lerp((Math.sin(((maxY - y) / rangeY) * Math.PI * 5 - t * 1.5) + 1) / 2)
    }
    if (parquetFunction === 'ripple') {
      return (x, y) => lerp((Math.sin((Math.sqrt(x * x + y * y) / maxR) * Math.PI * 6 - t * 2) + 1) / 2)
    }
    if (parquetFunction === 'pulse') {
      const w = (Math.sin(t * 2) + 1) / 2
      return () => lerp(w)
    }
  }
  return () => theta
}

// Computes the motif segments for one tile. `vertices` must be in clockwise
// winding. Plain segments are pushed into outOver; segments that had weave
// gaps cut into them are pushed into outUnder (drawn first).
// With `outCenter` (lacería mode, thick only) each band's centreline is also
// pushed there, with the same weave gaps cut where the band passes under.
function computeTileSegments(vertices, thetaAt, delta, thick, overlap, overlapGap, bandWidth, skip, outUnder, outOver, refLen = null, outCenter = null) {
  const n = vertices.length

  const pairWith = buildPairMap(vertices, skip, thetaAt, delta)

  const allEdgeRays = makeEdgeRays(vertices, thetaAt, delta, thick, bandWidth, refLen)

  // Star point for each pair i (shared by all band variants of that pair)
  const starPts = allEdgeRays.map(edges =>
    Array.from({ length: n }, (_, i) => {
      const j = pairWith[i]
      const rayA = edges[i].left, rayB = edges[j].right
      const pt = rayIntersect(rayA.origin, rayA.dir, rayB.origin, rayB.dir)?.[2]
      const ptInside = pt && pointInPolygon(pt, vertices)
      return ptInside
        ? pt
        : [(rayA.origin[0] + rayB.origin[0]) / 2, (rayA.origin[1] + rayB.origin[1]) / 2]
    })
  )

  // One strand per pair i. Each strand owns 2 segs (non-thick) or 4 segs (thick):
  // the A-side (left ray of edge i) and B-side (right ray of edge jPair) for each band.
  const strands = Array.from({ length: n }, (_, i) => {
    const jPair = pairWith[i]
    const segs = []
    for (let di = 0; di < allEdgeRays.length; di++) {
      const end = starPts[di][i]
      segs.push({ origin: allEdgeRays[di][i].left.origin,      end, isA: true  })
      segs.push({ origin: allEdgeRays[di][jPair].right.origin, end, isA: false })
    }
    return { segs, jPair }
  })

  const edgeLens = Array.from({ length: n }, (_, i) => {
    const va = vertices[i], vb = vertices[(i + 1) % n]
    return Math.sqrt((vb[0] - va[0]) ** 2 + (vb[1] - va[1]) ** 2)
  })

  // Lacería centrelines: the thin-mode rays, one per band.
  const centerSegs = (outCenter && thick) ? (() => {
    const [cEdges] = makeEdgeRays(vertices, thetaAt, delta, false)
    const segs = []
    for (let i = 0; i < n; i++) {
      const j = pairWith[i]
      const rayA = cEdges[i].left, rayB = cEdges[j].right
      const pt = rayIntersect(rayA.origin, rayA.dir, rayB.origin, rayB.dir)?.[2]
      const end = pt && pointInPolygon(pt, vertices)
        ? pt
        : [(rayA.origin[0] + rayB.origin[0]) / 2, (rayA.origin[1] + rayB.origin[1]) / 2]
      segs.push({ origin: rayA.origin, end }, { origin: rayB.origin, end })   // + band, − band
    }
    return segs
  })() : null

  // No weave: push all segments flat
  if (!overlap || !thick) {
    for (const strand of strands) {
      for (const seg of strand.segs) outOver.push([seg.origin, seg.end])
    }
    if (centerSegs) for (const seg of centerSegs) outCenter.push([seg.origin, seg.end])
    return
  }

  // ── Weave rendering ────────────────────────────────────────────────────────

  // Step 1: split each strand into its two bands. The + band is the left ray
  // of edge i; the − band is the right ray of edge jPair. Each band owns the
  // segments of both bplus/bminus boundary lines of that ray.
  const bands = []
  for (let i = 0; i < n; i++) {
    const { segs, jPair } = strands[i]
    bands.push({ segs: segs.filter(s => s.isA),  plus: true,  strand: i, edgeLen: edgeLens[i] })
    bands.push({ segs: segs.filter(s => !s.isA), plus: false, strand: i, edgeLen: edgeLens[jPair] })
  }

  // Step 2: find every ribbon crossing between bands of different strands.
  // (The two bands of one strand join at the star point — that is a bend in
  // the ribbon, not a crossing.) For each crossing record, per boundary
  // segment of each band, the clamped t-values where it crosses the other
  // band's boundary lines, plus a representative t for ordering along travel.
  const crossTs = (segsA, segsB) => segsA.map(sa =>
    segsB.flatMap(sb => bandCrossParam(sa.origin, sa.end, sb.origin, sb.end))
         .filter(t => t > -1e-4 && t < 1 - 1e-6)
         .map(t => Math.max(0, Math.min(1, t))))

  const crossings = []
  for (let x = 0; x < bands.length; x++) {
    for (let y = x + 1; y < bands.length; y++) {
      if (bands[x].strand === bands[y].strand) continue
      const tsOnA = crossTs(bands[x].segs, bands[y].segs)
      const tsOnB = crossTs(bands[y].segs, bands[x].segs)
      const flatA = tsOnA.flat(), flatB = tsOnB.flat()
      if (flatA.length === 0 || flatB.length === 0) continue
      crossings.push({
        a: x, b: y, tsOnA, tsOnB,
        repA: flatA.reduce((s, t) => s + t, 0) / flatA.length,
        repB: flatB.reduce((s, t) => s + t, 0) / flatB.length,
      })
    }
  }

  // Step 3: alternate over/under along each band. Sorted by distance from the
  // band's origin, crossing k is "over" for a + band when k is even, and for
  // a − band when k is odd — so at the shared-edge crossing (first for both)
  // the + band sits on top of the − band, and the weave alternates from there.
  for (let bi = 0; bi < bands.length; bi++) {
    const mine = []
    for (const c of crossings) {
      if (c.a === bi)      mine.push({ c, rep: c.repA, side: 'a' })
      else if (c.b === bi) mine.push({ c, rep: c.repB, side: 'b' })
    }
    mine.sort((p, q) => p.rep - q.rep)
    mine.forEach((m, k) => {
      const over = bands[bi].plus ? k % 2 === 0 : k % 2 === 1
      if (m.side === 'a') m.c.aOver = over
      else                m.c.bOver = over
    })
  }

  // Step 4: cut a gap in whichever band is under at each crossing.
  // When both bands claim the same state (non-alternating geometry), the
  // + band wins over the − band; between same-sign bands the first wins.
  const gaps = bands.map(b => b.segs.map(() => []))
  const centerGaps = bands.map(() => [])
  for (const c of crossings) {
    let aOver
    if (c.aOver !== c.bOver) aOver = c.aOver
    else if (bands[c.a].plus !== bands[c.b].plus) aOver = bands[c.a].plus
    else aOver = true
    const underIdx = aOver ? c.b : c.a
    if (centerSegs) {
      // Bands are listed as (+, −) per strand, matching centerSegs' order.
      const cs = centerSegs[underIdx]
      const over = bands[aOver ? c.a : c.b]
      const ts = over.segs.flatMap(sb => bandCrossParam(cs.origin, cs.end, sb.origin, sb.end))
        .filter(t => t > -1e-4 && t < 1 + 1e-4)
      // Near the shared edge the over ribbon can cover the centreline's own
      // start (or end), so only one boundary crossing lies on the segment;
      // extend the gap to that end when it sits inside the over ribbon.
      if (over.segs.length === 2) {
        const [s0, s1] = over.segs
        const quad = [s0.origin, s0.end, s1.end, s1.origin]
        const at = t => [cs.origin[0] + (cs.end[0] - cs.origin[0]) * t, cs.origin[1] + (cs.end[1] - cs.origin[1]) * t]
        if (ts.length && pointInPolygon(at(1e-3), quad)) ts.push(0)
        if (ts.length && pointInPolygon(at(1 - 1e-3), quad)) ts.push(1)
      }
      const sl = Math.hypot(cs.end[0] - cs.origin[0], cs.end[1] - cs.origin[1])
      if (ts.length && sl > 1e-8) {
        const extraG = (overlapGap * (refLen ?? bands[underIdx].edgeLen)) / sl
        centerGaps[underIdx].push([Math.min(...ts) - extraG, Math.max(...ts) + extraG])
      }
    }
    const tsUnder  = aOver ? c.tsOnB : c.tsOnA
    const under = bands[underIdx]
    tsUnder.forEach((ts, si2) => {
      if (ts.length === 0) return
      const seg = under.segs[si2]
      const sl = Math.sqrt((seg.end[0] - seg.origin[0]) ** 2 + (seg.end[1] - seg.origin[1]) ** 2)
      const extraG = sl > 1e-8 ? (overlapGap * (refLen ?? under.edgeLen)) / sl : 0
      // One contiguous gap: entry to exit through the over band's ribbon
      gaps[underIdx][si2].push([Math.min(...ts) - extraG, Math.max(...ts) + extraG])
    })
  }

  // Step 5: push segments. Gapped segments go to outUnder (drawn first),
  // untouched ones to outOver.
  for (let bi = 0; bi < bands.length; bi++) {
    bands[bi].segs.forEach((seg, si2) => {
      const intervals = gaps[bi][si2]
      if (intervals.length === 0) outOver.push([seg.origin, seg.end])
      else pushWithGaps(outUnder, seg.origin, seg.end, mergeIntervals(intervals))
    })
  }
  if (centerSegs) {
    centerSegs.forEach((seg, bi) =>
      pushWithGaps(outCenter, seg.origin, seg.end, mergeIntervals(centerGaps[bi])))
  }
}

// Per-polygon-class angle override: tiles whose side count has an entry in
// `thetaBySides` (radians) use that constant angle instead of thetaAt.
function tileThetaAt(thetaAt, n, thetaBySides) {
  const t = thetaBySides?.[n]
  return t === undefined ? thetaAt : () => t
}

// ── Motif caching ────────────────────────────────────────────────────────────
// When θ is spatially constant (no parquet deformation), every offset in the
// motif scales with edge length and the weave is decided by intra-tile geometry
// alone, so a tile's motif is equivariant under rotation + translation.
// Congruent tiles therefore share one computation: each tile is mapped to a
// canonical frame (vertex 0 at the origin, edge 0→1 along +x), the motif is
// computed once per distinct canonical shape, and the cached segments are
// stamped back through each tile's own rigid transform.

const MOTIF_CACHE_MAX = 4096
const motifCache = { params: null, map: new Map() }

// Rigid transform of a clockwise polygon into the canonical frame. The cache
// key quantises canonical vertices to 0.01 px: congruent tiles collide, and a
// near-miss at a rounding boundary causes a redundant recompute, never a
// wrong reuse. Reflected tiles get distinct keys, which is required — the
// motif is not mirror-symmetric in general.
function canonicalize(vertices) {
  const [ox, oy] = vertices[0]
  const angle = Math.atan2(vertices[1][1] - oy, vertices[1][0] - ox)
  const c = Math.cos(angle), s = Math.sin(angle)
  const canon = vertices.map(([x, y]) => {
    const dx = x - ox, dy = y - oy
    return [dx * c + dy * s, dy * c - dx * s]
  })
  const key = canon.map(([x, y]) => `${Math.round(x * 100)},${Math.round(y * 100)}`).join(';')
  return { canon, key, ox, oy, c, s }
}

// Maps cached segments out of the canonical frame: rotate back, then translate.
function stampSegments(out, segs, c, s, ox, oy) {
  for (const [[x1, y1], [x2, y2]] of segs) {
    out.push([
      [x1 * c - y1 * s + ox, x1 * s + y1 * c + oy],
      [x2 * c - y2 * s + ox, x2 * s + y2 * c + oy],
    ])
  }
}

export function getHankinSegments(shapes, theta = Math.PI / 4, delta = 0, thick = false, overlap = false, overlapGap = 0.05, bandWidth = 0.2, parquetDirection = 'none', thetaMin = theta, thetaMax = theta, parquetFunction = 'wave-ltr', time = 0, speed = 1, linearAngle = 0, centerX = 0, centerY = 0, ellipseAngle = 0, ellipseMajorScale = 1, ellipseMinorScale = 1, skip = 0, extra = {}) {
  const { thetaBySides = null, center = false, rosetteQ = null } = extra
  const allUnder = [], allOver = []
  const allCenter = center ? [] : null

  const thetaAt = buildThetaAt(shapes, parquetDirection, parquetFunction, theta, thetaMin, thetaMax, time, speed, linearAngle, centerX, centerY, ellipseAngle, ellipseMajorScale, ellipseMinorScale)

  // With spatially varying θ a tile's motif depends on its position, so
  // congruent tiles cannot share results and the cache is bypassed.
  const cacheable = parquetDirection === 'none'
  const refLen = referenceEdgeLength(shapes)
  if (cacheable) {
    const params = `${theta}|${delta}|${thick}|${overlap}|${overlapGap}|${bandWidth}|${skip}|${refLen}|${center}|${JSON.stringify(thetaBySides)}|${rosetteQ}`
    if (motifCache.params !== params) {
      motifCache.params = params
      motifCache.map.clear()
    }
  }

  // Rosette motif: regular tiles with 7+ sides get a Lee rosette, falling
  // back to the Hankin star when its geometry degenerates.
  const tile = (verts, ta, under, over, centerOut) => {
    if (rosetteQ !== null && wantsRosette(verts) &&
        computeRosetteSegments(verts, ta, delta, thick, overlap, overlapGap, bandWidth, skip, rosetteQ, under, over, refLen, centerOut)) return
    computeTileSegments(verts, ta, delta, thick, overlap, overlapGap, bandWidth, skip, under, over, refLen, centerOut)
  }

  for (const shape of shapes) {
    const raw = shape[0]
    if (!raw || raw.length < 3) continue
    const vertices = ensureClockwise(raw)
    const ta = tileThetaAt(thetaAt, vertices.length, thetaBySides)

    if (!cacheable) {
      tile(vertices, ta, allUnder, allOver, allCenter)
      continue
    }

    const { canon, key, ox, oy, c, s } = canonicalize(vertices)
    let entry = motifCache.map.get(key)
    if (!entry) {
      entry = { under: [], over: [], center: center ? [] : null }
      tile(canon, ta, entry.under, entry.over, entry.center)
      if (motifCache.map.size < MOTIF_CACHE_MAX) motifCache.map.set(key, entry)
    }
    stampSegments(allUnder, entry.under, c, s, ox, oy)
    stampSegments(allOver, entry.over, c, s, ox, oy)
    if (center) stampSegments(allCenter, entry.center, c, s, ox, oy)
  }

  return { underSegs: allUnder, overSegs: allOver, centerSegs: allCenter ?? [] }
}

// ── Star-only fill ───────────────────────────────────────────────────────────
// Returns, per tile, the closed outline(s) of its central star: the thin-mode
// motif lines followed strand by strand (ray origin → star point → partner's
// ray origin, then on along the partner edge's own left ray). With Density 0
// this is the star 2n-gon; with skip > 0 the chain is a {n/(1+skip)} star
// polygon (possibly several cycles), which the nonzero fill rule fills
// solid. Where two consecutive rays cross before reaching the edge (Inset
// > 0) the outline is cut at the crossing, so only the star itself is filled.
// Result: [{ pts: [[x, y]...][], shape }] in world coordinates.
function segCross(p1, p2, p3, p4) {
  const d1 = sub2D(p2, p1), d2 = sub2D(p4, p3)
  const den = cross2D(d1, d2)
  if (Math.abs(den) < 1e-10) return null
  const w = sub2D(p3, p1)
  const t = cross2D(w, d2) / den, u = cross2D(w, d1) / den
  if (t <= 1e-6 || t >= 1 - 1e-6 || u <= 1e-6 || u >= 1 - 1e-6) return null
  return add2D(p1, scale2D(d1, t))
}

export function getStarPolygons(shapes, theta = Math.PI / 4, delta = 0, parquetDirection = 'none', thetaMin = theta, thetaMax = theta, parquetFunction = 'wave-ltr', time = 0, speed = 1, linearAngle = 0, centerX = 0, centerY = 0, ellipseAngle = 0, ellipseMajorScale = 1, ellipseMinorScale = 1, skip = 0, extra = {}) {
  const { thetaBySides = null } = extra
  const thetaAt = buildThetaAt(shapes, parquetDirection, parquetFunction, theta, thetaMin, thetaMax, time, speed, linearAngle, centerX, centerY, ellipseAngle, ellipseMajorScale, ellipseMinorScale)
  const out = []
  for (const shape of shapes) {
    const raw = shape[0]
    if (!raw || raw.length < 3) continue
    const vertices = ensureClockwise(raw)
    const n = vertices.length
    const pairWith = buildPairMap(vertices, skip, tileThetaAt(thetaAt, n, thetaBySides), delta)
    const [edges] = makeEdgeRays(vertices, tileThetaAt(thetaAt, n, thetaBySides), delta, false)
    const star = Array.from({ length: n }, (_, i) => {
      const rayA = edges[i].left, rayB = edges[pairWith[i]].right
      const pt = rayIntersect(rayA.origin, rayA.dir, rayB.origin, rayB.dir)?.[2]
      return pt && pointInPolygon(pt, vertices)
        ? pt
        : [(rayA.origin[0] + rayB.origin[0]) / 2, (rayA.origin[1] + rayB.origin[1]) / 2]
    })
    const seen = new Array(n).fill(false)
    const loops = []
    for (let s0 = 0; s0 < n; s0++) {
      if (seen[s0]) continue
      // Chain of V's: [left origin of e, star of e, right origin of pairWith[e]]
      const vs = []
      for (let e = s0; !seen[e]; e = pairWith[e]) {
        seen[e] = true
        vs.push([edges[e].left.origin, star[e], edges[pairWith[e]].right.origin])
      }
      const pts = []
      for (let k = 0; k < vs.length; k++) {
        const cur = vs[k], next = vs[(k + 1) % vs.length]
        // The V's second ray (star → right origin) and the next V's first
        // ray (left origin → star) both reach the same edge; if they cross
        // first, cut the outline there.
        const x = segCross(cur[1], cur[2], next[0], next[1])
        if (x) pts.push(cur[1], x)
        else pts.push(cur[1], cur[2], next[0])
      }
      if (pts.length >= 3) loops.push(pts)
    }
    if (loops.length) out.push({ loops, shape })
  }
  return out
}

// Semi-transparent palette for region fills; assigned in encounter order so same-shape
// regions always get the same colour within a single draw call.
const REGION_COLORS = [
  'rgba(255, 80, 80,0.35)',
  'rgba( 70,145,255,0.35)',
  'rgba( 70,215,110,0.35)',
  'rgba(200, 70,255,0.35)',
  'rgba(255,200, 45,0.35)',
  'rgba( 70,225,225,0.35)',
  'rgba(255,135, 45,0.35)',
  'rgba(175,240, 70,0.35)',
  'rgba(255, 70,175,0.35)',
  'rgba(115,195,255,0.35)',
  'rgba(255,175, 95,0.35)',
  'rgba(155,255,155,0.35)',
]

// Region boundaries follow the Hankin rays: vertices alternate between star points
// (ray intersections) and tile-edge midpoints (where the rays originate from).
// Sorting all 2n points by angle around the region centre naturally interleaves them.
//
// Tile-centre region: n star points + n tile-edge midpoints → 2n-gon.
// Vertex region:      k star points (one per adjacent tile) + k edge midpoints
//                     (one per edge radiating from the vertex) → 2k-gon.
function drawHankinRegions(ctx, shapes, thetaAt, delta, bandWidth, skip) {
  const colorMap = new Map()
  let nextIdx = 0
  const colorFor = key => {
    if (!colorMap.has(key)) colorMap.set(key, REGION_COLORS[nextIdx++ % REGION_COLORS.length])
    return colorMap.get(key)
  }

  const SNAP = 0.5  // tolerance for deduplicating shared points
  // vertex key → { pos, stars:[{pt,tileN}], edgeMids:[[x,y]…] }
  const vertexMap = new Map()

  function fillPoly(pts) {
    if (pts.length < 3) return
    ctx.beginPath()
    ctx.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
    ctx.closePath()
    ctx.fill()
  }

  ctx.save()

  for (const shape of shapes) {
    const raw = shape[0]
    if (!raw || raw.length < 3) continue
    const vertices = ensureClockwise(raw)
    const n = vertices.length
    const pairWith = buildPairMap(vertices, skip, thetaAt, delta)
    const [edges] = makeEdgeRays(vertices, thetaAt, delta, false, bandWidth)
    const c = centroid(vertices)

    const starPts = Array.from({ length: n }, (_, i) => {
      const j = pairWith[i]
      const rayA = edges[i].left, rayB = edges[j].right
      const pt = rayIntersect(rayA.origin, rayA.dir, rayB.origin, rayB.dir)?.[2]
      return (pt && pointInPolygon(pt, vertices))
        ? pt
        : [(rayA.origin[0] + rayB.origin[0]) / 2, (rayA.origin[1] + rayB.origin[1]) / 2]
    })

    // Midpoint of each tile edge (shared with the neighbour tile)
    const tileMids = Array.from({ length: n }, (_, i) => {
      const a = vertices[i], b = vertices[(i + 1) % n]
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    })

    // Tile-centre region: interleave star points with edge midpoints sorted by angle
    const tilePoly = [...starPts, ...tileMids]
      .sort((a, b) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0]))
    ctx.fillStyle = colorFor(`t${n}`)
    fillPoly(tilePoly)

    // Accumulate vertex-region data. Round to 0.5-unit grid for stable key matching.
    for (let k = 0; k < n; k++) {
      const v = vertices[k]
      const vkey = `${Math.round(v[0] * 2)},${Math.round(v[1] * 2)}`

      let best = starPts[0], bestD = Infinity
      for (const sp of starPts) {
        const d = (sp[0] - v[0]) ** 2 + (sp[1] - v[1]) ** 2
        if (d < bestD) { bestD = d; best = sp }
      }

      if (!vertexMap.has(vkey)) vertexMap.set(vkey, { pos: v, stars: [], edgeMids: [] })
      const vm = vertexMap.get(vkey)
      vm.stars.push({ pt: best, tileN: n })

      // Two edge midpoints radiating outward from V; shared with neighbours so dedup by position.
      for (const mid of [tileMids[k], tileMids[(k - 1 + n) % n]]) {
        if (!vm.edgeMids.some(m => Math.abs(m[0] - mid[0]) < SNAP && Math.abs(m[1] - mid[1]) < SNAP))
          vm.edgeMids.push(mid)
      }
    }
  }

  // Vertex regions
  for (const { pos: v, stars, edgeMids } of vertexMap.values()) {
    if (stars.length < 3) continue
    const uniq = stars.filter((e, idx) =>
      stars.findIndex(f =>
        Math.abs(f.pt[0] - e.pt[0]) < SNAP &&
        Math.abs(f.pt[1] - e.pt[1]) < SNAP) === idx)
    if (uniq.length < 3) continue

    // Merge star points and edge midpoints; sort angularly round the vertex
    const allPts = [...uniq.map(e => e.pt), ...edgeMids]
      .sort((a, b) =>
        Math.atan2(a[1] - v[1], a[0] - v[0]) - Math.atan2(b[1] - v[1], b[0] - v[0]))

    const nsKey = uniq.map(e => e.tileN).sort((a, b) => a - b).join('.')
    ctx.fillStyle = colorFor(`v${uniq.length}.${nsKey}`)
    fillPoly(allPts)
  }

  ctx.restore()
}

export function drawHankin(ctx, shapes, theta = Math.PI / 4, delta = 0, debug = false, thick = false, overlap = false, overlapGap = 0.05, bandWidth = 0.2, parquetDirection = 'none', thetaMin = theta, thetaMax = theta, parquetFunction = 'wave-ltr', time = 0, speed = 1, linearAngle = 0, centerX = 0, centerY = 0, ellipseAngle = 0, ellipseMajorScale = 1, ellipseMinorScale = 1, skip = 0, extra = {}) {
  // Compute thetaAt once when in debug mode; reused by both region fills and ray visualisation.
  const thetaAt = debug
    ? buildThetaAt(shapes, parquetDirection, parquetFunction, theta, thetaMin, thetaMax, time, speed, linearAngle, centerX, centerY, ellipseAngle, ellipseMajorScale, ellipseMinorScale)
    : null

  // Region fills drawn first so they sit behind the motif lines
  if (debug) drawHankinRegions(ctx, shapes, thetaAt, delta, bandWidth, skip)

  const { underSegs, overSegs, centerSegs } = getHankinSegments(shapes, theta, delta, thick, overlap, overlapGap, bandWidth, parquetDirection, thetaMin, thetaMax, parquetFunction, time, speed, linearAngle, centerX, centerY, ellipseAngle, ellipseMajorScale, ellipseMinorScale, skip, extra)

  for (const [p1, p2] of underSegs) {
    ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke()
  }
  for (const [p1, p2] of overSegs) {
    ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke()
  }
  if (centerSegs.length) {
    // Lacería: the inlaid centreline in a second colour.
    ctx.save()
    ctx.strokeStyle = extra.centerColor ?? 'rgba(255,196,80,0.95)'
    ctx.beginPath()
    for (const [p1, p2] of centerSegs) { ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]) }
    ctx.stroke()
    ctx.restore()
  }

  if (debug) {
    const r = 3 / (ctx.getTransform?.().a ?? 1)
    ctx.save()
    ctx.lineWidth = 1 / (ctx.getTransform?.().a ?? 1)

    for (const shape of shapes) {
      const raw = shape[0]
      if (!raw || raw.length < 3) continue
      const vertices = ensureClockwise(raw)
      const n = vertices.length

      const pairWith = buildPairMap(vertices, skip, tileThetaAt(thetaAt, n, extra.thetaBySides), delta)
      const allEdgeRays = makeEdgeRays(vertices, tileThetaAt(thetaAt, n, extra.thetaBySides), delta, thick, bandWidth, referenceEdgeLength(shapes))
      for (let di = 0; di < allEdgeRays.length; di++) {
        const edges = allEdgeRays[di]
        for (let i = 0; i < n; i++) {
          const j = pairWith[i]
          const rayA = edges[i].left, rayB = edges[j].right
          const pt = rayIntersect(rayA.origin, rayA.dir, rayB.origin, rayB.dir)?.[2]
          const ptInside = pt && pointInPolygon(pt, vertices)
          const end = ptInside ? pt : [(rayA.origin[0] + rayB.origin[0]) / 2, (rayA.origin[1] + rayB.origin[1]) / 2]
          if (!end) continue

          const hue = (i / n) * 360
          const color = `hsl(${hue}, 90%, ${di === 0 ? 55 : 75}%)`
          ctx.strokeStyle = color; ctx.fillStyle = color

          ctx.beginPath(); ctx.moveTo(rayA.origin[0], rayA.origin[1]); ctx.lineTo(end[0], end[1]); ctx.stroke()
          ctx.beginPath(); ctx.moveTo(rayB.origin[0], rayB.origin[1]); ctx.lineTo(end[0], end[1]); ctx.stroke()
          ctx.beginPath(); ctx.arc(end[0], end[1], r, 0, Math.PI * 2); ctx.fill()
        }
      }
    }
    ctx.restore()
  }
}
