// Celtic knot motif — the medial-graph construction (Mercat; Cromwell;
// Kaplan & Cohen, "Computer Generated Celtic Design").
//
// Every interior tile edge carries a crossing at its midpoint. Inside each
// tile, consecutive edge midpoints are joined around each tile corner by a
// cubic Bézier "piece" that leaves midpoint i along the Hankin left-ray
// direction (θ from the inward normal, leaning toward the corner) and arrives
// at midpoint i+1 along the reversed right-ray direction. Because the left ray
// of an edge, continued straight through the midpoint, is exactly the left ray
// of the same edge seen from the neighbouring tile, the pieces join smoothly
// into strands, and the two strands through a midpoint cross at 2θ (90° at the
// default θ = 45°).
//
// Weave: every piece starts at one crossing and ends at another. With all
// tiles wound the same way, the piece that *starts* at a crossing is over and
// the piece that *ends* there is under. Following a strand therefore goes
// over (where its piece starts), under (where it ends and the neighbouring
// piece of the same strand also ends), over, … — an alternating weave on the
// 4-regular medial graph, with no global search.
//
// Breaklines: a broken edge carries no crossing. The two pieces on each side
// that would meet there instead end at a point inset from the midpoint along
// the inward normal, arriving with a tangent parallel to the edge, so they
// join into a smooth U-turn. Edges with only one tile (the patch boundary) are
// always breaks, so every strand is a closed loop.
//
// Pairing reuses Hankin's buildPairMap with skip 0: convex tiles pair edge i
// with i+1; the non-convex girih bow tie is split at its two reflex vertices
// into two lobes, each closed across the waist, so its strands never wrap the
// concave pinch. Every edge still has exactly one piece starting and one
// ending on it, which is all the weave rule needs.

import { ensureClockwise, buildPairMap, buildThetaAt, referenceEdgeLength } from './hankin.js'

// ── Edge identity ────────────────────────────────────────────────────────────
// An edge is identified by its midpoint quantised to a 0.5 px grid. The odd
// offset keeps exact quarter-pixel coordinates (common in generated tilings)
// away from rounding boundaries, so both tiles sharing an edge agree on its key.
const KEY_SCALE = 2
const KEY_OFF = 0.1373
export function edgeKey(a, b) {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2
  return `${Math.round(mx * KEY_SCALE + KEY_OFF)},${Math.round(my * KEY_SCALE + KEY_OFF)}`
}

// Number of tiles that use each edge. Count 1 = boundary of the patch.
function edgeCounts(shapes) {
  const counts = new Map()
  for (const shape of shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    for (let i = 0; i < v.length; i++) {
      const k = edgeKey(v[i], v[(i + 1) % v.length])
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
  }
  return counts
}

// ── Bézier helpers ───────────────────────────────────────────────────────────
function bez(p, t) {
  const u = 1 - t
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
  return [
    a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0],
    a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1],
  ]
}
function bezTangent(p, t) {
  const u = 1 - t
  const a = 3 * u * u, b = 6 * u * t, c = 3 * t * t
  let x = a * (p[1][0] - p[0][0]) + b * (p[2][0] - p[1][0]) + c * (p[3][0] - p[2][0])
  let y = a * (p[1][1] - p[0][1]) + b * (p[2][1] - p[1][1]) + c * (p[3][1] - p[2][1])
  let l = Math.hypot(x, y)
  if (l < 1e-9) { x = p[3][0] - p[0][0]; y = p[3][1] - p[0][1]; l = Math.hypot(x, y) || 1 }
  return [x / l, y / l]
}

// Point on a piece's centreline offset sideways by `side` half-widths.
function offsetPoint(piece, t, side) {
  const c = bez(piece.ctrl, t)
  if (side === 0) return c
  const [tx, ty] = bezTangent(piece.ctrl, t)
  const hw = 0.5 * (piece.wA + (piece.wB - piece.wA) * t) * side
  return [c[0] - ty * hw, c[1] + tx * hw]
}

function distToPolyline(p, pts) {
  let best = Infinity
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1]
    const ex = b[0] - a[0], ey = b[1] - a[1]
    const l2 = ex * ex + ey * ey
    let t = l2 > 0 ? ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2 : 0
    t = Math.max(0, Math.min(1, t))
    const dx = p[0] - (a[0] + t * ex), dy = p[1] - (a[1] + t * ey)
    const d = dx * dx + dy * dy
    if (d < best) best = d
  }
  return Math.sqrt(best)
}

// ── Piece construction ───────────────────────────────────────────────────────
// Builds every piece of every tile. Returns the pieces plus an index from
// crossing (edge key) to the pieces that start there — the over strand.
// Ribbon widths and gaps are measured in `R`, the tiling's reference edge
// length, so a strand keeps one width across edges of different lengths.
function buildPieces(shapes, { thetaAt, tension, width, breaks, R }) {
  const counts = edgeCounts(shapes)
  const isBreak = k => (counts.get(k) ?? 0) < 2 || breaks.has(k)
  const pieces = []
  const startsAt = new Map()

  for (let si = 0; si < shapes.length; si++) {
    const shape = shapes[si]
    const raw = shape[0]
    if (!raw || raw.length < 3) continue
    const v = ensureClockwise(raw)
    const n = v.length
    let area = 0
    for (let i = 0; i < n; i++) {
      const a = v[i], b = v[(i + 1) % n]
      area += a[0] * b[1] - b[0] * a[1]
    }
    const inSign = area < 0 ? 1 : -1
    const pairWith = buildPairMap(v, 0)

    // Interior angle at each vertex (> π at reflex vertices).
    const corner = Array.from({ length: n }, (_, k) => {
      const p = v[(k - 1 + n) % n], q = v[k], r = v[(k + 1) % n]
      const ax = p[0] - q[0], ay = p[1] - q[1], bx = r[0] - q[0], by = r[1] - q[1]
      const a = Math.atan2(Math.abs(ax * by - ay * bx), ax * bx + ay * by)
      const convex = ((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0])) * -inSign >= 0
      return convex ? a : 2 * Math.PI - a
    })

    const edges = Array.from({ length: n }, (_, i) => {
      const a = v[i], b = v[(i + 1) % n]
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const E = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
      const N = [E[1] * inSign, -E[0] * inSign]
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const th = thetaAt(mid[0], mid[1])
      const c = Math.cos(th), s = Math.sin(th)
      const key = edgeKey(a, b)
      // The break point must stay on this edge's side of the bisector at
      // both of its corners, or at an acute corner (36° Penrose tips) the two
      // break points swap sides and their pieces cross.
      // Inset distance (px): far enough in for the ribbon to clear the edge.
      let inset = Math.max(0.2 * L, 0.85 * width * R)
      for (const ang of [corner[i], corner[(i + 1) % n]]) {
        if (ang < Math.PI) inset = Math.min(inset, 0.4 * L * Math.tan(ang / 2))
      }
      return {
        L, E, N, mid, key, brk: isBreak(key),
        left:  [c * N[0] + s * E[0], c * N[1] + s * E[1]],   // toward v[i+1]
        right: [c * N[0] - s * E[0], c * N[1] - s * E[1]],   // toward v[i]
        inset: [mid[0] + N[0] * inset, mid[1] + N[1] * inset],
      }
    })

    const tilePieces = []
    for (let i = 0; i < n; i++) {
      const ei = edges[i], ej = edges[pairWith[i]]
      const A  = ei.brk ? ei.inset : ei.mid
      const dA = ei.brk ? ei.E : ei.left
      const B  = ej.brk ? ej.inset : ej.mid
      const dB = ej.brk ? ej.E : [-ej.right[0], -ej.right[1]]  // arrival direction

      // Control arms: a fraction (tension) of the distance to where the two
      // tangent lines meet; tension 2/3 reproduces the quadratic through that
      // point. Parallel or diverging tangents fall back to a third of the chord
      // (a straight line when the tangents are collinear, e.g. squares at 45°).
      const ABx = B[0] - A[0], ABy = B[1] - A[1]
      const chord = Math.hypot(ABx, ABy)
      const den = dA[0] * dB[1] - dA[1] * dB[0]
      let kA = chord * tension / 2, kB = kA
      if (Math.abs(den) > 1e-9) {
        const t = (ABx * dB[1] - ABy * dB[0]) / den
        const s = (dA[0] * ABy - dA[1] * ABx) / den
        if (t > 1e-6 && s > 1e-6 && t < 3 * chord && s < 3 * chord) { kA = tension * t; kB = tension * s }
      }
      tilePieces.push({ A, B, dA, dB, kA, kB, ei, ej, i, next: pairWith[i] })
    }

    // Bulge cap. Where a corner is obtuse the tangents lean into the tile's
    // middle and a piece bows inward; in narrow tiles (Penrose thin rhombs,
    // 36°/144°) the pieces round the two obtuse corners would then cross each
    // other mid-tile — a crossing the weave knows nothing about. Each piece may
    // bow at most halfway to the nearest other chord of the tile (less half
    // the ribbon), so pieces of one tile never meet; arms are shortened just
    // enough to respect that.
    for (const tp of tilePieces) {
      const { A, B } = tp
      const cx = B[0] - A[0], cy = B[1] - A[1]
      const cl = Math.hypot(cx, cy)
      if (cl < 1e-9) continue
      const nx = -cy / cl, ny = cx / cl
      const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]
      const hw = width * R / 2
      const room = [1, -1].map(sgn => {
        let hit = Infinity
        for (const other of tilePieces) {
          if (other === tp) continue
          const d = raySegment(M, [nx * sgn, ny * sgn], other.A, other.B)
          if (d < hit) hit = d
        }
        return hit / 2 - hw
      })
      if (room[0] === Infinity && room[1] === Infinity) continue
      const bulge = scale => {
        const ctrl = controlPoints(tp, scale)
        let pos = 0, neg = 0
        for (let k = 1; k < 16; k++) {
          const p = bez(ctrl, k / 16)
          const d = (p[0] - A[0]) * nx + (p[1] - A[1]) * ny
          if (d > pos) pos = d
          if (-d > neg) neg = -d
        }
        return pos <= Math.max(0, room[0]) && neg <= Math.max(0, room[1])
      }
      if (bulge(1)) continue
      let lo = 0.05, hi = 1
      for (let it = 0; it < 10; it++) {
        const mid = (lo + hi) / 2
        if (bulge(mid)) lo = mid
        else hi = mid
      }
      tp.kA *= lo; tp.kB *= lo
    }

    for (const tp of tilePieces) {
      const { ei, ej } = tp
      const piece = {
        ctrl: controlPoints(tp, 1),
        wA: width * R, wB: width * R,
        endKey: ej.brk ? null : ej.key,
        tile: si, i: tp.i, next: tp.next,
      }
      pieces.push(piece)
      if (!ei.brk) {
        if (!startsAt.has(ei.key)) startsAt.set(ei.key, [])
        startsAt.get(ei.key).push(piece)
      }
    }
  }
  return { pieces, startsAt }
}

function controlPoints({ A, B, dA, dB, kA, kB }, scale) {
  return [A, [A[0] + dA[0] * kA * scale, A[1] + dA[1] * kA * scale],
             [B[0] - dB[0] * kB * scale, B[1] - dB[1] * kB * scale], B]
}

// Distance along ray o + t·d (d unit) to segment a–b, or Infinity.
function raySegment(o, d, a, b) {
  const ex = b[0] - a[0], ey = b[1] - a[1]
  const den = d[0] * ey - d[1] * ex
  if (Math.abs(den) < 1e-12) return Infinity
  const wx = a[0] - o[0], wy = a[1] - o[1]
  const t = (wx * ey - wy * ex) / den
  const u = (wx * d[1] - wy * d[0]) / den
  return t > 1e-6 && u >= 0 && u <= 1 ? t : Infinity
}

// ── Public API ───────────────────────────────────────────────────────────────

// Returns the Celtic knot as a list of polylines (arrays of [x, y]) in world
// coordinates. Ribbon mode yields the two boundary lines of every piece; line
// mode yields its centreline. Under-crossings are trimmed where they pass
// beneath the over strand (plus a small margin); `trim: false` keeps every
// line whole (cut-paper mode).
export function getCelticPolylines(shapes, opts = {}) {
  const {
    theta = Math.PI / 4, ribbon = true, width = 0.18, tension = 0.66,
    breaks = new Set(), gap = 0.04, trim = true,
    parquetDirection = 'none', thetaMin = theta, thetaMax = theta, parquetFunction = 'wave-ltr',
    time = 0, speed = 1, linearAngle = 0, centerX = 0, centerY = 0,
    ellipseAngle = 0, ellipseMajorScale = 1, ellipseMinorScale = 1,
  } = opts
  const thetaAt = buildThetaAt(shapes, parquetDirection, parquetFunction, theta, thetaMin, thetaMax, time, speed,
    linearAngle, centerX, centerY, ellipseAngle, ellipseMajorScale, ellipseMinorScale)
  const R = referenceEdgeLength(shapes)
  const { pieces, startsAt } = buildPieces(shapes, { thetaAt, tension, width, breaks, R })

  // Sample every centreline once; the over strand's samples drive gap tests.
  for (const p of pieces) {
    const c = p.ctrl
    const len = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) +
                Math.hypot(c[2][0] - c[1][0], c[2][1] - c[1][1]) +
                Math.hypot(c[3][0] - c[2][0], c[3][1] - c[2][1])
    p.N = Math.max(8, Math.min(64, Math.ceil(len / 2)))
    p.center = Array.from({ length: p.N + 1 }, (_, k) => bez(c, k / p.N))
  }

  const sides = ribbon ? [-1, 1] : [0]
  const out = []
  for (const p of pieces) {
    const overs = p.endKey ? (startsAt.get(p.endKey) ?? []).filter(q => q !== p) : []
    for (const side of sides) {
      const pts = []
      for (let k = 0; k <= p.N; k++) pts.push(side === 0 ? p.center[k] : offsetPoint(p, k / p.N, side))
      if (overs.length === 0 || !trim) { out.push(pts); continue }

      // This piece is under at its end crossing: walk back from the end while
      // the line is within `thr` of the over strand's centreline, then bisect
      // for the exact exit point. Ribbon mode: thr is the over ribbon's
      // half-width plus the gap, so gap 0 makes the under outline end exactly
      // on the over outline. Line mode: thr is the gap alone, so gap 0 makes
      // the under line run right up to the over line.
      const thr = (ribbon ? width * R / 2 : 0) + gap * R
      if (thr <= 0) { out.push(pts); continue }
      // Only the stretch of each over piece near the crossing can be in reach.
      const reach = 2 * thr + width * R
      const heads = overs.map(o => {
        const c0 = o.center[0]
        let k = 1
        while (k < o.N && Math.hypot(o.center[k][0] - c0[0], o.center[k][1] - c0[1]) < reach) k++
        return o.center.slice(0, k + 1)
      })
      const inside = q => heads.some(h => distToPolyline(q, h) < thr)
      let k = p.N
      while (k >= 0 && inside(pts[k])) k--
      if (k < 0) continue
      if (k < p.N) {
        let lo = k / p.N, hi = (k + 1) / p.N
        for (let it = 0; it < 14; it++) {
          const mid = (lo + hi) / 2
          if (inside(offsetPoint(p, mid, side))) hi = mid
          else lo = mid
        }
        pts.length = k + 1
        pts.push(offsetPoint(p, lo, side))
      }
      out.push(pts)
    }
  }
  return out
}

// Two-colour regions. The medial construction splits the plane into faces of
// two kinds: one inside each tile (bounded by that tile's pieces) and one
// around each tile vertex. Strands always separate a tile face from a vertex
// face, so colouring by kind is a proper 2-colouring; breaklines only merge
// vertex faces with each other, so it stays proper with breaks too.
// Returns [{ shape, loops: [[x, y]...][] }]: each tile's centre face(s)
// (one per lobe of a bow tie), traced along the piece centrelines.
export function getCelticRegions(shapes, opts = {}) {
  const {
    theta = Math.PI / 4, width = 0.18, tension = 0.66, breaks = new Set(),
    parquetDirection = 'none', thetaMin = theta, thetaMax = theta, parquetFunction = 'wave-ltr',
    time = 0, speed = 1, linearAngle = 0, centerX = 0, centerY = 0,
    ellipseAngle = 0, ellipseMajorScale = 1, ellipseMinorScale = 1,
  } = opts
  const thetaAt = buildThetaAt(shapes, parquetDirection, parquetFunction, theta, thetaMin, thetaMax, time, speed,
    linearAngle, centerX, centerY, ellipseAngle, ellipseMajorScale, ellipseMinorScale)
  const R = referenceEdgeLength(shapes)
  const { pieces } = buildPieces(shapes, { thetaAt, tension, width, breaks, R })
  const byTile = new Map()
  for (const p of pieces) {
    if (!byTile.has(p.tile)) byTile.set(p.tile, new Map())
    byTile.get(p.tile).set(p.i, p)
  }
  const out = []
  for (const [tile, map] of byTile) {
    const seen = new Set()
    const loops = []
    for (const start of map.keys()) {
      if (seen.has(start)) continue
      const pts = []
      for (let e = start; map.has(e) && !seen.has(e); e = map.get(e).next) {
        seen.add(e)
        const c = map.get(e).ctrl
        for (let k = 0; k < 12; k++) pts.push(bez(c, k / 12))
      }
      if (pts.length >= 3) loops.push(pts)
    }
    out.push({ shape: shapes[tile], loops })
  }
  return out
}

export function drawCeltic(ctx, shapes, opts = {}) {
  const lines = getCelticPolylines(shapes, opts)
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (const pts of lines) {
    if (pts.length < 2) continue
    ctx.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
  }
  ctx.stroke()
  ctx.restore()
}

// SVG path data, one path per polyline.
export function getCelticPaths(shapes, opts = {}) {
  const f = x => x.toFixed(3)
  return getCelticPolylines(shapes, opts)
    .filter(pts => pts.length >= 2)
    .map(pts => 'M ' + pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' L '))
}

// Finds the interior or boundary edge nearest (px, py) within `tol`, returning
// its key and endpoints, or null.
export function nearestEdge(shapes, px, py, tol) {
  let best = null, bestD = tol
  for (const shape of shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length]
      const ex = b[0] - a[0], ey = b[1] - a[1]
      const l2 = ex * ex + ey * ey
      if (l2 < 1e-9) continue
      const t = Math.max(0, Math.min(1, ((px - a[0]) * ex + (py - a[1]) * ey) / l2))
      const d = Math.hypot(px - (a[0] + t * ex), py - (a[1] + t * ey))
      if (d < bestD) { bestD = d; best = { key: edgeKey(a, b), a, b } }
    }
  }
  return best
}

// ── Random breaks ────────────────────────────────────────────────────────────

// Deterministic hash of a string + seed to [0, 1).
function hash01(str, seed) {
  let h = (2166136261 ^ seed) >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  h = Math.imul(h ^ (h >>> 15), 2246822519)
  h = Math.imul(h ^ (h >>> 13), 3266489917)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

// Detects the rotational order n (and a mirror axis, if any) about the origin
// under which the set of edge midpoints is invariant, testing midpoints well
// inside the patch so its ragged rim does not interfere.
function detectSymmetry(mids) {
  const grid = new Map()
  const cell = ([x, y]) => `${Math.round(x)},${Math.round(y)}`
  for (const m of mids) {
    const k = cell(m)
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k).push(m)
  }
  const has = ([x, y]) => {
    const cx = Math.round(x), cy = Math.round(y)
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const m of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
        if (Math.abs(m[0] - x) < 0.75 && Math.abs(m[1] - y) < 0.75) return true
      }
    }
    return false
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const [x, y] of mids) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x)
    minY = Math.min(minY, y); maxY = Math.max(maxY, y)
  }
  const R = 0.8 * Math.min(-minX, maxX, -minY, maxY)
  const inner = R > 0 ? mids.filter(([x, y]) => x * x + y * y < R * R) : []
  const step = Math.max(1, Math.floor(inner.length / 400))
  const sample = inner.filter((_, i) => i % step === 0)
  const test = map => sample.length > 0 && sample.filter(m => has(map(m))).length >= 0.98 * sample.length

  let order = 1
  for (const n of [12, 10, 8, 7, 6, 5, 4, 3, 2]) {
    const c = Math.cos(2 * Math.PI / n), s = Math.sin(2 * Math.PI / n)
    if (test(([x, y]) => [x * c - y * s, x * s + y * c])) { order = n; break }
  }
  let mirror = null
  for (const phi of [0, Math.PI / (2 * order)]) {
    const c = Math.cos(2 * phi), s = Math.sin(2 * phi)
    if (test(([x, y]) => [x * c + y * s, x * s - y * c])) { mirror = phi; break }
  }
  return { order, mirror }
}

// Picks a random subset of interior edges as breaks, each with probability
// `prob`. With `symmetric`, the decision depends only on the edge's orbit
// under the patch's detected rotation/reflection symmetry, so the breaks
// share the tiling's symmetry.
export function randomCelticBreaks(shapes, prob, symmetric = false, seed = 1) {
  const counts = new Map()
  const mids = new Map()
  for (const shape of shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length]
      const k = edgeKey(a, b)
      counts.set(k, (counts.get(k) ?? 0) + 1)
      mids.set(k, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
    }
  }
  const sym = symmetric ? detectSymmetry([...mids.values()]) : null
  const out = new Set()
  for (const [k, c] of counts) {
    if (c < 2) continue
    let id = k
    if (sym) {
      const [x, y] = mids.get(k)
      const r = Math.hypot(x, y)
      const sector = 2 * Math.PI / sym.order
      let a = Math.atan2(y, x) - (sym.mirror ?? 0)
      a = ((a % sector) + sector) % sector
      if (sym.mirror !== null) a = Math.min(a, sector - a)
      else if ((sector - a) * r < 0.5) a = 0
      id = `${Math.round(r * 2)}:${Math.round(a * r * 2)}`
    }
    if (hash01(id, seed) < prob) out.add(k)
  }
  return out
}
