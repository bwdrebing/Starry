// Cut-paper regions.
//
// Turns a network of motif centrelines into the outline of one solid region:
// every point within `halfWidth` of a line, with mitred corners. The result is
// what is left of a sheet of paper after cutting out the holes between the
// strands, so it can be filled on screen and exported as a single SVG path for
// a cutting machine.
//
// Method: the centrelines are noded into a planar graph (split at every
// crossing, T-junction and shared endpoint), the faces of that graph are traced
// with the usual "turn as far left as possible" walk, and each face walk is
// offset by `halfWidth` towards the face it bounds:
//
//   - a bounded face (positive signed area) is shrunk: its inset is a hole;
//   - the outer walk of each connected piece is grown: it is that piece's
//     outer outline.
//
// Offsetting a walk edge by edge and meeting neighbouring offset lines at
// their intersection gives sharp mitres for free. Where a corner is so sharp
// that the mitre would spike (more than `miterLimit` × halfWidth from the
// line) it is bevelled, as SVG's stroke-miterlimit does, and a dead-end strand
// gets a square-cut (butt) end. Edges of a small face whose offset runs
// backwards are dropped and the walk recomputed, so faces narrower than the
// strand width close up instead of turning inside out.
//
// Holes keep the walk's counter-clockwise orientation and outer outlines its
// clockwise one, so the contours fill correctly with the nonzero rule even
// where separate pieces (e.g. a Celtic knot inside a border) overlap.

function cross(ax, ay, bx, by) { return ax * by - ay * bx }

// ── Noding ──────────────────────────────────────────────────────────────────

function segmentsFrom(polylines, eps) {
  const segs = []
  for (const pl of polylines) {
    for (let i = 0; i + 1 < pl.length; i++) {
      const a = pl[i], b = pl[i + 1]
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > eps) segs.push([a, b])
    }
  }
  return segs
}

// Splits segments against each other and returns the planar graph:
// vertex coordinates and, per vertex, its neighbours sorted by angle.
function planarGraph(segs, eps) {
  const n = segs.length
  let total = 0
  for (const [a, b] of segs) total += Math.hypot(b[0] - a[0], b[1] - a[1])
  const cell = Math.max(eps * 16, n ? 2 * total / n : 1)

  // Uniform grid over segment bounding boxes.
  const grid = new Map()
  const OFF = 1 << 20
  segs.forEach(([a, b], i) => {
    const x0 = Math.floor((Math.min(a[0], b[0]) - eps) / cell)
    const x1 = Math.floor((Math.max(a[0], b[0]) + eps) / cell)
    const y0 = Math.floor((Math.min(a[1], b[1]) - eps) / cell)
    const y1 = Math.floor((Math.max(a[1], b[1]) + eps) / cell)
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const key = (gx + OFF) * 2 * OFF + (gy + OFF)
        let list = grid.get(key)
        if (!list) grid.set(key, list = [])
        list.push(i)
      }
    }
  })

  const params = segs.map(() => [0, 1])

  // Adds the parameter of point e on segment i when e lies on it.
  const onSeg = (i, e) => {
    const [p, q] = segs[i]
    const dx = q[0] - p[0], dy = q[1] - p[1]
    const l2 = dx * dx + dy * dy
    const t = ((e[0] - p[0]) * dx + (e[1] - p[1]) * dy) / l2
    if (t <= 0 || t >= 1) return
    if (Math.hypot(p[0] + t * dx - e[0], p[1] + t * dy - e[1]) < eps) params[i].push(t)
  }

  const seen = new Set()
  for (const list of grid.values()) {
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const i = Math.min(list[a], list[b]), j = Math.max(list[a], list[b])
        const key = i * n + j
        if (seen.has(key)) continue
        seen.add(key)
        const [p, q] = segs[i], [r, s] = segs[j]
        const d1x = q[0] - p[0], d1y = q[1] - p[1]
        const d2x = s[0] - r[0], d2y = s[1] - r[1]
        const L1 = Math.hypot(d1x, d1y), L2 = Math.hypot(d2x, d2y)
        const den = cross(d1x, d1y, d2x, d2y)
        if (Math.abs(den) > 1e-9 * L1 * L2) {
          const wx = r[0] - p[0], wy = r[1] - p[1]
          const t = cross(wx, wy, d2x, d2y) / den
          const u = cross(wx, wy, d1x, d1y) / den
          const tt = eps / L1, tu = eps / L2
          if (t >= -tt && t <= 1 + tt && u >= -tu && u <= 1 + tu) {
            params[i].push(Math.min(1, Math.max(0, t)))
            params[j].push(Math.min(1, Math.max(0, u)))
          }
        }
        // T-junctions and collinear overlaps.
        onSeg(i, r); onSeg(i, s); onSeg(j, p); onSeg(j, q)
      }
    }
  }

  // Snap split points to shared vertices.
  const verts = []
  const vgrid = new Map()
  const vid = (x, y) => {
    const qx = Math.round(x / eps), qy = Math.round(y / eps)
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = vgrid.get((qx + dx + OFF) * 2 * OFF + (qy + dy + OFF))
        if (!list) continue
        for (const id of list) {
          if (Math.hypot(verts[id][0] - x, verts[id][1] - y) < eps) return id
        }
      }
    }
    const id = verts.length
    verts.push([x, y])
    const key = (qx + OFF) * 2 * OFF + (qy + OFF)
    let list = vgrid.get(key)
    if (!list) vgrid.set(key, list = [])
    list.push(id)
    return id
  }

  const edgeSet = new Set()
  const adj = []
  const addEdge = (u, v) => {
    if (u === v) return
    const key = u < v ? `${u},${v}` : `${v},${u}`
    if (edgeSet.has(key)) return
    edgeSet.add(key)
    ;(adj[u] ??= []).push(v)
    ;(adj[v] ??= []).push(u)
  }
  segs.forEach(([p, q], i) => {
    const ts = params[i].sort((a, b) => a - b)
    let prev = -1
    for (const t of ts) {
      const id = vid(p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]))
      if (prev >= 0) addEdge(prev, id)
      prev = id
    }
  })

  for (let u = 0; u < verts.length; u++) {
    const list = adj[u] ?? (adj[u] = [])
    const [ux, uy] = verts[u]
    const ang = new Map(list.map(v => [v, Math.atan2(verts[v][1] - uy, verts[v][0] - ux)]))
    list.sort((a, b) => ang.get(a) - ang.get(b))
  }
  return { verts, adj }
}

// ── Faces ───────────────────────────────────────────────────────────────────

// Traces every face of the graph. Each directed edge is used once; arriving
// at v from u, the walk leaves along the edge just clockwise of v→u, which
// keeps the face on its left. Bounded faces come out counter-clockwise
// (positive area, in x-right/y-up terms), outer walks clockwise.
function traceFaces(verts, adj) {
  const index = adj.map(list => new Map(list.map((v, k) => [v, k])))
  const used = adj.map(list => new Uint8Array(list.length))
  const walks = []
  for (let u0 = 0; u0 < verts.length; u0++) {
    for (let k0 = 0; k0 < adj[u0].length; k0++) {
      if (used[u0][k0]) continue
      const walk = []
      let u = u0, k = k0
      let guard = 0
      while (!used[u][k] && guard++ < 1e6) {
        used[u][k] = 1
        walk.push(u)
        const v = adj[u][k]
        const deg = adj[v].length
        const back = index[v].get(u)
        u = v
        k = (back - 1 + deg) % deg
      }
      walks.push(walk.map(id => verts[id]))
    }
  }
  return walks
}

function signedArea(pts) {
  let a = 0
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += cross(pts[j][0], pts[j][1], pts[i][0], pts[i][1])
  }
  return a / 2
}

// ── Offsetting ──────────────────────────────────────────────────────────────

// Offsets a closed walk by d to its left with mitred joins. Returns the
// contour, or null when a bounded face closes up entirely.
function offsetWalk(pts, d, miterLimit, bounded) {
  const n = pts.length
  if (n < 2) return null
  const dir = [], nrm = []
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l
    dir.push([ux, uy])
    nrm.push([-uy, ux])
  }

  // Offset points where edge e (incoming) meets edge f (outgoing).
  const junction = (e, f) => {
    const [nax, nay] = nrm[e], [nbx, nby] = nrm[f]
    if (f === (e + 1) % n) {
      const p = pts[f]
      const [ax, ay] = dir[e], [bx, by] = dir[f]
      const dot = ax * bx + ay * by
      if (dot < -0.9999) {
        // Dead end: square-cut the strand.
        return [[p[0] + nax * d, p[1] + nay * d], [p[0] + nbx * d, p[1] + nby * d]]
      }
      const k = 1 + dot
      const mx = (nax + nbx) * d / k, my = (nay + nby) * d / k
      const turnsLeft = cross(ax, ay, bx, by) > 0
      if (!turnsLeft && Math.hypot(mx, my) > miterLimit * d) {
        return [[p[0] + nax * d, p[1] + nay * d], [p[0] + nbx * d, p[1] + nby * d]]
      }
      return [[p[0] + mx, p[1] + my]]
    }
    // Edges between e and f were dropped: meet the two offset lines directly.
    const pe = pts[e], pf = pts[f]
    const ex = pe[0] + nax * d, ey = pe[1] + nay * d
    const fx = pf[0] + nbx * d, fy = pf[1] + nby * d
    const [ux, uy] = dir[e], [vx, vy] = dir[f]
    const den = cross(ux, uy, vx, vy)
    if (Math.abs(den) < 1e-9) {
      const qe = pts[(e + 1) % n]
      return [[(qe[0] + nax * d + fx) / 2, (qe[1] + nay * d + fy) / 2]]
    }
    const t = cross(fx - ex, fy - ey, vx, vy) / den
    return [[ex + ux * t, ey + uy * t]]
  }

  let keep = Array.from({ length: n }, (_, i) => i)
  let out = null
  for (let iter = 0; iter <= n; iter++) {
    const m = keep.length
    if (m < 2 || (bounded && m < 3)) return null
    out = []
    const startAt = new Array(m), endAt = new Array(m)
    for (let idx = 0; idx < m; idx++) {
      const e = keep[(idx - 1 + m) % m], f = keep[idx]
      const jp = junction(e, f)
      endAt[(idx - 1 + m) % m] = out.length
      out.push(...jp)
      startAt[idx] = out.length - 1
    }
    const reversed = new Set()
    for (let idx = 0; idx < m; idx++) {
      const s = out[startAt[idx]], t = out[endAt[idx]]
      const [ux, uy] = dir[keep[idx]]
      if ((t[0] - s[0]) * ux + (t[1] - s[1]) * uy < -1e-9 * d) reversed.add(idx)
    }
    if (reversed.size === 0) break
    if (reversed.size === m) return null
    keep = keep.filter((_, idx) => !reversed.has(idx))
  }
  if (!out || out.length < 3) return null
  if (bounded) {
    const a = signedArea(out)
    if (!(a > 0) || a > signedArea(pts)) return null
  }
  return out
}

// ── Public API ──────────────────────────────────────────────────────────────

// polylines: arrays of [x, y] points (centrelines). halfWidth: half the strand
// width. Returns closed contours (arrays of [x, y]) to fill with the nonzero
// rule.
//
// outerHalfWidth: when set, the outermost walk (most negative area: the walk
// around a frame line) is grown by this much instead, so a frame can be
// thicker than the strands.
export function buildCutRegion(polylines, halfWidth, { eps = 1e-3, miterLimit = 4, outerHalfWidth = null } = {}) {
  if (!(halfWidth > 0)) return []
  const segs = segmentsFrom(polylines, eps)
  if (!segs.length) return []
  const { verts, adj } = planarGraph(segs, eps)
  const walks = traceFaces(verts, adj)
  const areas = walks.map(signedArea)
  let outer = -1
  if (outerHalfWidth != null) {
    areas.forEach((a, i) => { if (a < 0 && (outer < 0 || a < areas[outer])) outer = i })
  }
  const contours = []
  walks.forEach((walk, i) => {
    const d = i === outer ? Math.max(halfWidth, outerHalfWidth) : halfWidth
    // A tree's walk goes down and back along every edge, so its area is zero
    // up to rounding: count it as an outer walk, not a bounded face.
    let per = 0
    for (let j = 0; j < walk.length; j++) {
      const p = walk[j], q = walk[(j + 1) % walk.length]
      per += Math.hypot(q[0] - p[0], q[1] - p[1])
    }
    const c = offsetWalk(walk, d, miterLimit, areas[i] > eps * per)
    if (c) contours.push(c)
  })
  return contours
}

// ── Frames ──────────────────────────────────────────────────────────────────

// Standard print / paper aspect ratios (long side : short side).
export const FRAME_RATIOS = {
  '1:1': 1, '5:4': 5 / 4, '4:3': 4 / 3, '7:5': 7 / 5, '3:2': 3 / 2,
  '14:11': 14 / 11, 'A': Math.SQRT2, '16:9': 16 / 9,
}

// Radius of the largest circle about the origin covered by the patch: the
// distance to the nearest boundary edge.
export function patchInradius(shapes) {
  let best = Infinity
  for (const [a, b] of boundaryEdges(shapes)) {
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const l2 = dx * dx + dy * dy
    const t = l2 ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / l2)) : 0
    best = Math.min(best, Math.hypot(a[0] + t * dx, a[1] + t * dy))
  }
  return Number.isFinite(best) ? best : 0
}

// Outer outline of a rectangle or circle frame (CCW, x-right/y-up terms)
// centred on the origin. size scales it within the patch's inradius, so the
// tiling covers the whole frame.
export function framePolygon(shape, { ratio = 1, portrait = true, size = 0.9, inradius }) {
  const R = inradius * size
  if (shape === 'circle') {
    const n = 192
    return Array.from({ length: n }, (_, i) => [R * Math.cos(2 * Math.PI * i / n), R * Math.sin(2 * Math.PI * i / n)])
  }
  // Half-diagonal = R, long side / short side = ratio.
  const s = R / Math.hypot(1, ratio)
  const hw = portrait ? s : s * ratio, hh = portrait ? s * ratio : s
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]
}

// Shrinks a convex CCW polygon by d (each edge moved inward, mitred).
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

// Clips polylines to the inside of a convex CCW polygon (Cyrus–Beck per
// segment). Returns segments.
export function clipToConvex(polylines, poly) {
  const n = poly.length
  const edges = poly.map((p, i) => {
    const q = poly[(i + 1) % n]
    return { p, nx: -(q[1] - p[1]), ny: q[0] - p[0] }   // inward normal (CCW)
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

export function closedPolyline(poly) { return [...poly, poly[0]] }

// Tile edges used by only one tile in the patch: the patch's outline.
export function boundaryEdges(shapes) {
  const q = p => `${Math.round(p[0] * 8)},${Math.round(p[1] * 8)}`
  const count = new Map()
  const list = []
  for (const shape of shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length]
      const ka = q(a), kb = q(b)
      const key = ka < kb ? ka + '|' + kb : kb + '|' + ka
      count.set(key, (count.get(key) ?? 0) + 1)
      list.push([key, a, b])
    }
  }
  return list.filter(([key]) => count.get(key) === 1).map(([, a, b]) => [a, b])
}

// All tile edges (each shared edge listed twice; the graph dedupes them).
export function tileEdges(shapes) {
  const out = []
  for (const shape of shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    for (let i = 0; i < v.length; i++) out.push([v[i], v[(i + 1) % v.length]])
  }
  return out
}

export function contoursToPath(contours, f = x => x.toFixed(3)) {
  return contours.map(c => 'M ' + c.map(([x, y]) => `${f(x)},${f(y)}`).join(' L ') + ' Z').join(' ')
}

export function fillContours(ctx, contours) {
  ctx.beginPath()
  for (const c of contours) {
    ctx.moveTo(c[0][0], c[0][1])
    for (let i = 1; i < c.length; i++) ctx.lineTo(c[i][0], c[i][1])
    ctx.closePath()
  }
  ctx.fill('nonzero')
}
