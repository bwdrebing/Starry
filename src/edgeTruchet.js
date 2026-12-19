// Generalised "edge-arc" Truchet motif.
//
// Unlike the vertex-centred Truchet tiles in truchet.js / squareTruchet.js,
// this motif works on any tiling: every tile edge carries k connection points
// (symmetric about the edge midpoint, so both tiles that share the edge agree
// on their positions), and each tile joins its boundary points in pairs with
// smooth cubic Béziers whose end tangents follow the edges' inward normals.
// Because every curve meets its edge at 90°, a curve leaving one tile through
// an edge point continues smoothly (G1) into the neighbouring tile's curve at
// the same point, so the strands flow across the whole tiling.
//
// Pairing is a seeded random perfect matching of the tile's boundary points —
// non-crossing by default (curves never cross inside a tile), or unrestricted
// with the resulting crossings woven over/under.
//
// Odd point counts (k odd on an odd-sided tile, e.g. k = 1 on a triangle)
// cannot be perfectly matched. One point — chosen by the same seeded RNG —
// becomes a *terminal*: a short stub running inward along its normal and
// ending in a dot (or a rounded cap for ribbons). The neighbouring tile still
// meets the stub smoothly at the edge, so the strand simply ends there.

import { referenceEdgeLength } from './hankin.js'

// ── Small vector helpers ────────────────────────────────────────────────────

function len2([x, y]) { return Math.sqrt(x * x + y * y) }

function signedArea(v) {
  let a = 0
  for (let i = 0, n = v.length; i < n; i++) {
    const [ax, ay] = v[i], [bx, by] = v[(i + 1) % n]
    a += ax * by - bx * ay
  }
  return a / 2
}

// ── Seeded randomness ───────────────────────────────────────────────────────

function hashString(s) {
  let h = 2166136261 >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

function mulberry32(a) {
  return function () {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Per-tile RNG keyed by the global seed, the tile's (quantised) centroid and
// its edit variant. Keying by position rather than array index keeps a tile's
// matching stable when the Scale slider filters the shape list.
function tileRng(vertices, seed, variant) {
  let cx = 0, cy = 0
  for (const [x, y] of vertices) { cx += x; cy += y }
  cx /= vertices.length; cy /= vertices.length
  return mulberry32(hashString(`${seed}|${Math.round(cx * 2)}|${Math.round(cy * 2)}|${variant}`))
}

// ── Boundary points ─────────────────────────────────────────────────────────

// k points per edge at t = j/(k+1). The set is symmetric under t → 1−t, so the
// neighbouring tile (which walks the shared edge the other way) generates the
// identical points. Points are listed in boundary order around the tile.
export function edgePoints(vertices, k) {
  const n = vertices.length
  const flip = signedArea(vertices) < 0 ? -1 : 1
  const pts = []
  for (let i = 0; i < n; i++) {
    const a = vertices[i], b = vertices[(i + 1) % n]
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const L = Math.sqrt(dx * dx + dy * dy)
    if (L < 1e-9) continue
    // Interior lies to the left of each edge for positive signed area.
    const nrm = [-dy / L * flip, dx / L * flip]
    const tan = [dx / L, dy / L]
    for (let j = 1; j <= k; j++) {
      const t = j / (k + 1)
      pts.push({ p: [a[0] + dx * t, a[1] + dy * t], n: nrm, tan, edge: i, spacing: L / (k + 1) })
    }
  }
  return pts
}

// ── Matchings ───────────────────────────────────────────────────────────────

const CATALAN = [1]
function catalan(m) {
  while (CATALAN.length <= m) {
    const i = CATALAN.length
    CATALAN.push(CATALAN[i - 1] * 2 * (2 * i - 1) / (i + 1))
  }
  return CATALAN[m]
}

// Uniformly random non-crossing perfect matching of an even-length cyclic
// list: pair item 0 with item j (j odd), weighting j by the number of
// matchings of the two sides, then recurse on each side.
function nonCrossingMatch(items, rng, out) {
  const len = items.length
  if (len < 2) return
  const m = len / 2
  let r = rng() * catalan(m)
  let j = len - 1
  for (let jj = 1; jj < len; jj += 2) {
    r -= catalan((jj - 1) / 2) * catalan((len - jj - 1) / 2)
    if (r < 0) { j = jj; break }
  }
  out.push([items[0], items[j]])
  nonCrossingMatch(items.slice(1, j), rng, out)
  nonCrossingMatch(items.slice(j + 1), rng, out)
}

// Unrestricted random perfect matching (Fisher–Yates, then consecutive pairs).
function anyMatch(items, rng, out) {
  const a = items.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]])
}

// ── Curves ──────────────────────────────────────────────────────────────────

// Cubic Bézier from P to Q leaving P along nP and arriving at Q along −nQ.
// The handle length is that of the circular arc with the same chord and
// turning angle φ: h = (4/3)·tan(φ/4)·r with r = c / (2 sin(φ/2)). This gives
// c/3 for points on opposite parallel edges (φ = 0, a straight line or gentle
// S-curve) and 2c/3 for two points on the same edge (φ = π, a semicircular
// U-turn), with smooth interpolation in between.
export function arcBezier(a, b) {
  const P = a.p, Q = b.p
  const c = len2([Q[0] - P[0], Q[1] - P[1]])
  const cosPhi = Math.max(-1, Math.min(1, -(a.n[0] * b.n[0] + a.n[1] * b.n[1])))
  const phi = Math.acos(cosPhi)
  const h = phi < 1e-4 ? c / 3 : (4 / 3) * Math.tan(phi / 4) * c / (2 * Math.sin(phi / 2))
  return [P, [P[0] + a.n[0] * h, P[1] + a.n[1] * h], [Q[0] + b.n[0] * h, Q[1] + b.n[1] * h], Q]
}

function bezAt(B, t) {
  const u = 1 - t
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
  return [a * B[0][0] + b * B[1][0] + c * B[2][0] + d * B[3][0],
          a * B[0][1] + b * B[1][1] + c * B[2][1] + d * B[3][1]]
}

function bezTangent(B, t) {
  const u = 1 - t
  const a = 3 * u * u, b = 6 * u * t, c = 3 * t * t
  const x = a * (B[1][0] - B[0][0]) + b * (B[2][0] - B[1][0]) + c * (B[3][0] - B[2][0])
  const y = a * (B[1][1] - B[0][1]) + b * (B[2][1] - B[1][1]) + c * (B[3][1] - B[2][1])
  const l = Math.sqrt(x * x + y * y) || 1
  return [x / l, y / l]
}

// A drawable "line" of a curve: a function t → point, for t ∈ [0, 1]. For
// thin strands this is the Bézier itself; ribbons have two, offset by ±hw(t)
// along the curve normal (hw interpolated between the endpoints' widths so the
// ribbon edges land exactly where the neighbouring tile's ribbon edges do).
function curveLine(curve, side) {
  const { B, hw0, hw1 } = curve
  if (side === 0) return t => bezAt(B, t)
  return t => {
    const p = bezAt(B, t)
    const [tx, ty] = bezTangent(B, t)
    const hw = (hw0 + (hw1 - hw0) * t) * side
    return [p[0] - ty * hw, p[1] + tx * hw]
  }
}

function sampleLine(fn, N) {
  const pts = new Array(N + 1)
  for (let i = 0; i <= N; i++) pts[i] = fn(i / N)
  return pts
}

function segIntersect(p1, p2, p3, p4) {
  const d1x = p2[0] - p1[0], d1y = p2[1] - p1[1]
  const d2x = p4[0] - p3[0], d2y = p4[1] - p3[1]
  const den = d1x * d2y - d1y * d2x
  if (Math.abs(den) < 1e-12) return null
  const ex = p3[0] - p1[0], ey = p3[1] - p1[1]
  const s = (ex * d2y - ey * d2x) / den
  const u = (ex * d1y - ey * d1x) / den
  if (s < 0 || s > 1 || u < 0 || u > 1) return null
  return [s, u]
}

function distToPolyline(p, pts, i0, i1) {
  let best = Infinity
  for (let i = Math.max(0, i0); i < Math.min(pts.length - 1, i1); i++) {
    const a = pts[i], b = pts[i + 1]
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const l2 = dx * dx + dy * dy
    let t = l2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0
    t = Math.max(0, Math.min(1, t))
    const ex = p[0] - a[0] - dx * t, ey = p[1] - a[1] - dy * t
    const d = Math.sqrt(ex * ex + ey * ey)
    if (d < best) best = d
  }
  return best
}

const N_SAMPLES = 40

// Split a line (t → point) into visible polyline runs, given a predicate
// hidden(point) that is true inside the over-strands' footprints. Transitions
// are refined by bisection so gap ends are crisp regardless of sampling.
function visibleRuns(fn, hidden, N) {
  const runs = []
  let cur = null
  let prevT = 0, prevHidden = hidden(fn(0))
  if (!prevHidden) cur = [fn(0)]
  for (let i = 1; i <= N; i++) {
    const t = i / N
    const p = fn(t)
    const h = hidden(p)
    if (h !== prevHidden) {
      let lo = prevT, hi = t
      for (let it = 0; it < 10; it++) {
        const mid = (lo + hi) / 2
        if (hidden(fn(mid)) === prevHidden) lo = mid; else hi = mid
      }
      const edgePt = fn(prevHidden ? hi : lo)
      if (prevHidden) cur = [edgePt]
      else { cur.push(edgePt); if (cur.length > 1) runs.push(cur); cur = null }
    }
    if (!h) cur.push(p)
    prevT = t; prevHidden = h
  }
  if (cur && cur.length > 1) runs.push(cur)
  return runs
}

function isConvex(v) {
  let sign = 0
  for (let i = 0, n = v.length; i < n; i++) {
    const a = v[i], b = v[(i + 1) % n], c = v[(i + 2) % n]
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (Math.abs(cr) < 1e-9) continue
    if (sign === 0) sign = Math.sign(cr)
    else if (Math.sign(cr) !== sign) return false
  }
  return true
}

// True if some vertex is a flat (180°) corner: a finer neighbour's vertex
// inserted into a coarse tile's edge by subdivision tilings. Points on the
// two collinear sub-edges get U-turn arcs whose long chords can bow out of
// the tile, so such tiles get the same curve-inside check as non-convex ones.
function hasFlatCorner(v) {
  for (let i = 0, n = v.length; i < n; i++) {
    const a = v[(i - 1 + n) % n], b = v[i], c = v[(i + 1) % n]
    const ux = b[0] - a[0], uy = b[1] - a[1], wx = c[0] - b[0], wy = c[1] - b[1]
    const cr = ux * wy - uy * wx
    if (Math.abs(cr) <= 1e-7 * Math.hypot(ux, uy) * Math.hypot(wx, wy) && ux * wx + uy * wy > 0) return true
  }
  return false
}

function pointInPoly([px, py], v) {
  let inside = false
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const [xi, yi] = v[i], [xj, yj] = v[j]
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

// True if the curve's interior samples all lie inside the tile.
function curveInside(B, vertices) {
  for (let i = 1; i < 24; i++) if (!pointInPoly(bezAt(B, i / 24), vertices)) return false
  return true
}

// ── Per-tile geometry ───────────────────────────────────────────────────────

// opts: { k, seed, style: 'line' | 'ribbon', width, weave }
// Returns { beziers: [[P, C1, C2, Q]], polys: [[pt, …]], dots: [[x, y, r]] },
// in the tile's own (canvas) coordinates.
export function computeTileGeometry(vertices, opts, variant = 0) {
  const { k = 1, seed = 1, style = 'line', width = 0.5, weave = false, refLen = null, centerline = false, weaveGap = null } = opts
  const out = { beziers: [], polys: [], dots: [] }
  if (!vertices || vertices.length < 3) return out

  const pts = edgePoints(vertices, k)
  const rng = tileRng(vertices, seed, variant)
  const idx = pts.map((_, i) => i)

  // Odd count: one seeded point becomes a terminal stub.
  let stub = -1
  if (idx.length % 2 === 1) stub = idx.splice(Math.floor(rng() * idx.length), 1)[0]

  // Draw matchings until every curve stays inside the tile. Convex tiles
  // virtually always pass first time; on non-convex tiles (the girih bow tie)
  // a curve joining the two flanks of a reflex vertex would cut across the
  // notch, so those matchings are rejected. After a fixed budget the matching
  // with the fewest escaping curves is kept.
  const convex = isConvex(vertices) && !hasFlatCorner(vertices)
  let pairs = null, bestBad = Infinity
  for (let attempt = 0; attempt < (convex ? 1 : 80); attempt++) {
    const cand = []
    if (weave) anyMatch(idx, rng, cand)
    else nonCrossingMatch(idx, rng, cand)
    if (convex) { pairs = cand; break }
    let bad = 0
    for (const [i, j] of cand) if (!curveInside(arcBezier(pts[i], pts[j]), vertices)) bad++
    if (bad < bestBad) { bestBad = bad; pairs = cand }
    if (bad === 0) break
  }

  const ribbon = style === 'ribbon'
  // Ribbon half-width is measured in the tiling's reference spacing
  // (refLen/(k+1)) rather than each edge's own, so a strand keeps one width
  // across edges of different lengths; it only narrows where an edge is too
  // short to fit it between neighbouring points.
  const refSpacing = refLen ? refLen / (k + 1) : null
  const hwOf = pt => {
    if (!ribbon) return 0
    const w = Math.max(0.02, Math.min(0.95, width))
    return Math.min(w * (refSpacing ?? pt.spacing), 0.95 * pt.spacing) / 2
  }

  const curves = pairs.map(([i, j]) => ({
    B: arcBezier(pts[i], pts[j]),
    hw0: hwOf(pts[i]), hw1: hwOf(pts[j]),
  }))

  // ── Weave: find crossings between curves and decide over/under ──
  // Each crossing is decided along both strands' travel: a strand is over at
  // its even-numbered crossings; when both claim the same state the earlier
  // curve wins. The under strand gets a gap where it passes beneath the over
  // strand's footprint (its ribbon, or a margin around a thin line).
  const underCuts = curves.map(() => [])   // per curve: [{ over, iu, io }]
  // `centerline` keeps the woven matching but skips the gaps (cut-paper mode
  // needs whole strands).
  if (weave && !centerline && curves.length > 1) {
    const samples = curves.map(c => sampleLine(curveLine(c, 0), N_SAMPLES))
    const crossings = []
    for (let a = 0; a < curves.length; a++) {
      for (let b = a + 1; b < curves.length; b++) {
        const A = samples[a], Bs = samples[b]
        for (let i = 0; i < N_SAMPLES; i++) {
          for (let j = 0; j < N_SAMPLES; j++) {
            const hit = segIntersect(A[i], A[i + 1], Bs[j], Bs[j + 1])
            if (!hit) continue
            const ta = (i + hit[0]) / N_SAMPLES, tb = (j + hit[1]) / N_SAMPLES
            // Ignore touching endpoints (shared edge points never occur, but be safe).
            if ((ta < 1e-6 || ta > 1 - 1e-6) && (tb < 1e-6 || tb > 1 - 1e-6)) continue
            crossings.push({ a, b, ta, tb })
          }
        }
      }
    }
    const perCurve = curves.map(() => [])
    crossings.forEach((c, ci) => {
      perCurve[c.a].push({ ci, t: c.ta })
      perCurve[c.b].push({ ci, t: c.tb })
    })
    const rank = crossings.map(() => ({}))
    perCurve.forEach((list, cv) => {
      list.sort((x, y) => x.t - y.t)
      list.forEach((e, order) => { rank[e.ci][cv] = order })
    })
    for (let ci = 0; ci < crossings.length; ci++) {
      const { a, b, ta, tb } = crossings[ci]
      const aOver = rank[ci][a] % 2 === 0
      const bOver = rank[ci][b] % 2 === 0
      const overIsA = aOver !== bOver ? aOver : true
      const [over, under, tOver, tUnder] = overIsA ? [a, b, ta, tb] : [b, a, tb, ta]
      underCuts[under].push({ over, io: Math.round(tOver * N_SAMPLES), iu: tUnder })
    }

    // weaveGap overrides the clearance (cut paper uses 0, so the under
    // ribbon's lines end exactly on the over ribbon's outline).
    const gap = (weaveGap ?? (ribbon ? 0.06 : 0.14)) * (refSpacing ?? pts[0]?.spacing ?? 10)
    curves.forEach((c, cv) => {
      const cuts = underCuts[cv]
      if (!cuts.length) return
      c.hidden = p => {
        for (const cut of cuts) {
          const o = curves[cut.over]
          const reach = Math.max(o.hw0, o.hw1) + gap
          const W = Math.ceil(N_SAMPLES / 4)
          if (distToPolyline(p, samples[cut.over], cut.io - W, cut.io + W) < reach) return true
        }
        return false
      }
      // Only hide near the crossing on this curve, not wherever it happens to
      // come close to the over strand.
      c.hiddenAt = (t, p) => cuts.some(cut => Math.abs(t - cut.iu) < 0.3) && c.hidden(p)
    })
  }

  // ── Region loops (two-colour fill) ──
  // Each curve plus the stretch of tile boundary between its endpoints (in
  // boundary order) closes a loop. Filled even-odd, the loops toggle colour
  // across every curve, so the faces between strands alternate. The interval
  // right after vertex 0 is in no loop (every point sits after it).
  {
    const ring = []          // boundary positions: vertices and points in order
    const posOf = new Map()  // point index → position in ring
    for (let e = 0; e < vertices.length; e++) {
      ring.push(vertices[e])
      pts.forEach((q, qi) => { if (q.edge === e) { posOf.set(qi, ring.length); ring.push(q.p) } })
    }
    out.regionLoops = pairs.map(([i, j]) => {
      const [a, b] = posOf.get(i) < posOf.get(j) ? [i, j] : [j, i]
      const B = arcBezier(pts[a], pts[b])
      const loop = []
      for (let t = 0; t <= 16; t++) loop.push(bezAt(B, t / 16))
      for (let q = posOf.get(b) - 1; q > posOf.get(a); q--) loop.push(ring[q])
      return loop
    })
  }

  // ── Emit drawable lines ──
  for (const c of curves) {
    const sides = ribbon ? [-1, 1] : [0]
    if (!c.hiddenAt && !ribbon) { out.beziers.push(c.B); continue }
    for (const side of sides) {
      const fn = curveLine(c, side)
      if (!c.hiddenAt) { out.polys.push(sampleLine(fn, N_SAMPLES)); continue }
      // visibleRuns needs t alongside the point, so close over it.
      let curT = 0
      const fnT = t => { curT = t; return fn(t) }
      out.polys.push(...visibleRuns(fnT, p => c.hiddenAt(curT, p), N_SAMPLES))
    }
  }

  // ── Terminal stub for the unmatched point ──
  if (stub >= 0) {
    const s = pts[stub]
    let cx = 0, cy = 0
    for (const [x, y] of vertices) { cx += x; cy += y }
    cx /= vertices.length; cy /= vertices.length
    const reach = 0.5 * len2([cx - s.p[0], cy - s.p[1]])
    const T = [s.p[0] + s.n[0] * reach, s.p[1] + s.n[1] * reach]
    if (!ribbon) {
      out.polys.push([s.p, T])
      out.dots.push([T[0], T[1], Math.max(1.2, 0.08 * (refSpacing ?? s.spacing))])
    } else {
      // Two parallel sides capped by a semicircle around T.
      const hw = hwOf(s)
      const [tx, ty] = s.tan
      const cap = [[s.p[0] + tx * hw, s.p[1] + ty * hw]]
      const base = Math.atan2(ty, tx)
      // Sweep from +tan through the inward normal to −tan.
      const dir = (tx * s.n[1] - ty * s.n[0]) > 0 ? 1 : -1
      for (let i = 0; i <= 16; i++) {
        const ang = base + dir * Math.PI * i / 16
        cap.push([T[0] + Math.cos(ang) * hw, T[1] + Math.sin(ang) * hw])
      }
      cap.push([s.p[0] - tx * hw, s.p[1] - ty * hw])
      out.polys.push(cap)
    }
  }
  return out
}

// ── Whole-tiling API ────────────────────────────────────────────────────────

// Geometry is cached per shape (keyed on the shape array, which persists until
// the tiling is regenerated) and recomputed only when a motif option or the
// tile's edit variant changes — panning and zooming reuse it.
const geomCache = new WeakMap()

// Per-tile edit variants (bumped by clicking a tile). Kept here rather than in
// the shape's meta slot because Antwerp shapes carry a frozen number there.
const variants = new WeakMap()

export function bumpEdgeTruchetVariant(shape, step = 1) {
  variants.set(shape, (variants.get(shape) ?? 0) + step)
}

function optsKey(o) {
  return `${o.k}|${o.seed}|${o.style}|${o.width}|${o.weave ? 1 : 0}|${o.refLen}|${o.centerline ? 1 : 0}|${o.weaveGap ?? ''}`
}

export function getEdgeTruchetGeometry(shapes, baseOpts) {
  const opts = { ...baseOpts, refLen: referenceEdgeLength(shapes) }
  const ok = optsKey(opts)
  const all = []
  for (const shape of shapes) {
    const verts = shape[0]
    if (!verts || verts.length < 3) continue
    const variant = variants.get(shape) ?? 0
    const key = `${ok}|${variant}`
    let entry = geomCache.get(shape)
    if (!entry || entry.key !== key) {
      entry = { key, geom: computeTileGeometry(verts, opts, variant) }
      geomCache.set(shape, entry)
    }
    all.push(entry.geom)
  }
  return all
}

export function drawEdgeTruchet(ctx, shapes, opts) {
  const geoms = getEdgeTruchetGeometry(shapes, opts)
  ctx.beginPath()
  for (const g of geoms) {
    for (const [P, C1, C2, Q] of g.beziers) {
      ctx.moveTo(P[0], P[1])
      ctx.bezierCurveTo(C1[0], C1[1], C2[0], C2[1], Q[0], Q[1])
    }
    for (const poly of g.polys) {
      ctx.moveTo(poly[0][0], poly[0][1])
      for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1])
    }
  }
  ctx.stroke()
  const fill = ctx.fillStyle
  ctx.fillStyle = ctx.strokeStyle
  ctx.beginPath()
  for (const g of geoms) {
    for (const [x, y, r] of g.dots) {
      ctx.moveTo(x + r, y)
      ctx.arc(x, y, r, 0, Math.PI * 2)
    }
  }
  ctx.fill()
  ctx.fillStyle = fill
}

// Two-colour regions. Every corner face of a tile touches a tiling vertex,
// and moving along an edge crosses k strand ends, so the global colour of the
// face at vertex v is g(v) with g(a) xor g(b) = k mod 2 along each edge: all
// vertices alike for even k, a 2-colouring of the vertex graph for odd k.
// Odd tilings (triangles) cannot satisfy that, and terminal stubs end inside
// a face without separating it, so those leave small seams.
// Returns [{ verts, base: 0 | 1, loops }]: fill the tile with colour `base`,
// then its loops even-odd with the other colour.
const vkey = ([x, y]) => `${Math.round(x * 2 + 0.1373)},${Math.round(y * 2 + 0.1373)}`
export function getEdgeTruchetRegions(shapes, opts) {
  const geoms = getEdgeTruchetGeometry(shapes, opts)
  const k = opts.k ?? 1
  const adj = new Map()
  const tiles = shapes.filter(sh => sh[0]?.length >= 3)
  for (const sh of tiles) {
    const v = sh[0]
    for (let i = 0; i < v.length; i++) {
      const a = vkey(v[i]), b = vkey(v[(i + 1) % v.length])
      if (!adj.has(a)) adj.set(a, new Set())
      if (!adj.has(b)) adj.set(b, new Set())
      adj.get(a).add(b); adj.get(b).add(a)
    }
  }
  const g = new Map()
  const flip = k % 2
  for (const start of adj.keys()) {
    if (g.has(start)) continue
    g.set(start, 0)
    const queue = [start]
    while (queue.length) {
      const a = queue.shift()
      for (const b of adj.get(a)) {
        if (!g.has(b)) { g.set(b, g.get(a) ^ flip); queue.push(b) }
      }
    }
  }
  return tiles.map((sh, i) => ({
    verts: sh[0],
    base: g.get(vkey(sh[0][0])) ?? 0,
    loops: geoms[i]?.regionLoops ?? [],
  }))
}

// SVG serialisation: returns { paths: [d], dots: [[x, y, r]] }.
export function getEdgeTruchetSVG(shapes, opts) {
  const f = n => n.toFixed(3)
  const paths = [], dots = []
  for (const g of getEdgeTruchetGeometry(shapes, opts)) {
    for (const [P, C1, C2, Q] of g.beziers)
      paths.push(`M ${f(P[0])},${f(P[1])} C ${f(C1[0])},${f(C1[1])} ${f(C2[0])},${f(C2[1])} ${f(Q[0])},${f(Q[1])}`)
    for (const poly of g.polys)
      paths.push('M ' + poly.map(p => `${f(p[0])},${f(p[1])}`).join(' L '))
    dots.push(...g.dots)
  }
  return { paths, dots }
}
