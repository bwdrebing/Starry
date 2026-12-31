// Planar arrangement of line segments.
//
// Nodes a set of segments into a planar graph (split at every crossing,
// T-junction, collinear overlap and shared endpoint; split points within
// `eps` snapped into one vertex) and traces the faces of that graph with the
// "turn as far left as possible" walk. Cut paper builds its region from the
// face walks; zellij regions, echo rings and recursive layers use the bounded
// faces.
//
// Pair tests are kept local with a uniform grid over segment bounding boxes,
// so noding is close to linear in the number of segments for tiling-like
// input.

import { signedArea, pointInPolygon } from './polygon.js'

function cross(ax, ay, bx, by) { return ax * by - ay * bx }

const OFF = 1 << 20
const gkey = (gx, gy) => (gx + OFF) * 2 * OFF + (gy + OFF)

// Polylines → segments, dropping pieces no longer than eps.
export function segmentsFromPolylines(polylines, eps) {
  const segs = []
  for (const pl of polylines) {
    for (let i = 0; i + 1 < pl.length; i++) {
      const a = pl[i], b = pl[i + 1]
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > eps) segs.push([a, b])
    }
  }
  return segs
}

// Splits segments against each other. Returns { verts, adj }: vertex
// coordinates and, per vertex, its neighbours sorted by angle.
export function planarGraph(segs, eps) {
  const n = segs.length
  let total = 0
  for (const [a, b] of segs) total += Math.hypot(b[0] - a[0], b[1] - a[1])
  const cell = Math.max(eps * 16, n ? 2 * total / n : 1)

  const grid = new Map()
  segs.forEach(([a, b], i) => {
    const x0 = Math.floor((Math.min(a[0], b[0]) - eps) / cell)
    const x1 = Math.floor((Math.max(a[0], b[0]) + eps) / cell)
    const y0 = Math.floor((Math.min(a[1], b[1]) - eps) / cell)
    const y1 = Math.floor((Math.max(a[1], b[1]) + eps) / cell)
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const key = gkey(gx, gy)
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
        const list = vgrid.get(gkey(qx + dx, qy + dy))
        if (!list) continue
        for (const id of list) {
          if (Math.hypot(verts[id][0] - x, verts[id][1] - y) < eps) return id
        }
      }
    }
    const id = verts.length
    verts.push([x, y])
    const key = gkey(qx, qy)
    let list = vgrid.get(key)
    if (!list) vgrid.set(key, list = [])
    list.push(id)
    return id
  }

  const edgeSet = new Set()
  const adj = []
  const addEdge = (u, v) => {
    if (u === v) return
    const key = u < v ? u * 4194304 + v : v * 4194304 + u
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

// Traces every face walk of the graph; each directed edge is used once.
// Arriving at v from u, the walk leaves along the edge just clockwise of
// v→u, which keeps the face on its left. In canvas coordinates (y down)
// bounded faces come out with positive signed area and the outer walk of each
// connected piece with negative area. Returns vertex-index walks.
export function traceFaceIds(verts, adj) {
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
      walks.push(walk)
    }
  }
  return walks
}

// As traceFaceIds, with coordinates instead of vertex ids.
export function traceFaces(verts, adj) {
  return traceFaceIds(verts, adj).map(walk => walk.map(id => verts[id]))
}

// Drops collinear (flat) corners and zero-width spikes, so the corner count
// reflects the face's real shape.
export function simplifyLoop(pts, eps) {
  let cur = pts
  for (let pass = 0; pass < 4; pass++) {
    const out = []
    const n = cur.length
    for (let i = 0; i < n; i++) {
      const a = cur[(i - 1 + n) % n], b = cur[i], c = cur[(i + 1) % n]
      const abx = b[0] - a[0], aby = b[1] - a[1], bcx = c[0] - b[0], bcy = c[1] - b[1]
      const lab = Math.hypot(abx, aby), lbc = Math.hypot(bcx, bcy)
      if (lab < eps || lbc < eps) continue
      // Flat corner or spike: tiny cross product relative to the edge lengths.
      if (Math.abs(cross(abx, aby, bcx, bcy)) < 1e-6 * lab * lbc) continue
      out.push(b)
    }
    if (out.length === cur.length) return out
    cur = out
    if (cur.length < 3) return cur
  }
  return cur
}

// Bounded faces of a set of segments: [{ pts, area }], each wound with
// positive signed area and simplified. traceFaceIds keeps every face on the
// left of its walk, so bounded faces have positive area and the outer walk of
// each connected piece has negative area; the outer walks are left out. (The
// sign must not be read off the largest walk: a closed outline that nothing
// touches gives one walk of each sign with the same area.)
export function facesFromSegments(segs, eps = 1e-3) {
  const clean = segs.filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > eps)
  const { verts, adj } = planarGraph(clean, eps)
  const faces = []
  for (const w of traceFaces(verts, adj)) {
    if (w.length < 3) continue
    const area = signedArea(w)
    if (area < eps * eps * 100) continue
    const simple = simplifyLoop(w, eps)
    if (simple.length < 3) continue
    faces.push({ pts: simple, area })
  }
  return faces
}

// All parts of a simple polygon (positive area) at least d inside it, as
// polygons. Unlike insetPolygon this copes with curved outlines that pinch:
// a face with a long coiling tail keeps its body and loses the tail. The
// shifted edges are noded against each other and only the cells that really
// are d away from the outline are kept.
export function insetRegions(pts, d, eps = 1e-3) {
  let best = insetOnce(pts, d, eps)
  if (pts.length < 3 || !(d > 0)) return best
  // Snapping can, rarely, join the wrong points of a finely sampled outline and
  // lose the face or part of it. An inset takes at most d times the outline's
  // length, plus a wedge at each corner that turns outwards, so when more is
  // missing try other tolerances and keep the fullest result.
  let around = 0, turn = 0
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length], r = pts[(i + 2) % pts.length]
    around += Math.hypot(q[0] - p[0], q[1] - p[1])
    const ux = q[0] - p[0], uy = q[1] - p[1], vx = r[0] - q[0], vy = r[1] - q[1]
    turn += Math.max(0, -Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy))
  })
  const least = signedArea(pts) - around * d - turn * d * d * 0.5
  const total = l => l.reduce((s, f) => s + signedArea(f), 0)
  let got = total(best)
  for (const k of [0.23, 0.07, 3, 10]) {
    if (got >= least * 0.98 - d * d) break
    const again = insetOnce(pts, d, eps * k), a = total(again)
    if (a > got) { best = again; got = a }
  }
  return best
}

function insetOnce(pts, d, eps) {
  const n = pts.length
  if (n < 3 || !(d > 0)) return n < 3 ? [] : [pts]
  if (signedArea(pts) < d * d) return []
  const nrm = pts.map((a, i) => {
    const b = pts[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]
  })
  const raw = []
  for (let i = 0; i < n; i++) {
    const a = nrm[(i + n - 1) % n], b = nrm[i], p = pts[i]
    const cr = a[0] * b[1] - a[1] * b[0], dt = a[0] * b[0] + a[1] * b[1]
    // Turning away from the inside: round the corner. Towards it: the two
    // shifted edges cross by themselves.
    if (cr < 0) {
      const ang = Math.atan2(cr, dt), k = Math.max(1, Math.ceil(-ang / 0.5))
      for (let j = 0; j <= k; j++) {
        const t = ang * j / k, c = Math.cos(t), s = Math.sin(t)
        raw.push([p[0] + (a[0] * c - a[1] * s) * d, p[1] + (a[0] * s + a[1] * c) * d])
      }
    } else raw.push([p[0] + a[0] * d, p[1] + a[1] * d], [p[0] + b[0] * d, p[1] + b[1] * d])
  }
  const far = q => {
    const lim = (d * 0.97) ** 2
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n]
      const ux = b[0] - a[0], uy = b[1] - a[1]
      const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * ux + (q[1] - a[1]) * uy) / (ux * ux + uy * uy || 1)))
      if ((a[0] + ux * t - q[0]) ** 2 + (a[1] + uy * t - q[1]) ** 2 < lim) return false
    }
    return true
  }
  const out = []
  for (const f of facesFromSegments(segmentsFromPolylines([[...raw, raw[0]]], eps), eps)) {
    if (f.area < d * d * 0.05) continue
    // Test just inside the longest side.
    let at = 0, best = 0
    f.pts.forEach((p, i) => { const q = f.pts[(i + 1) % f.pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > best) { best = l; at = i } })
    const a = f.pts[at], b = f.pts[(at + 1) % f.pts.length], h = Math.min(best, d) * 0.02
    const q = [(a[0] + b[0]) / 2 - (b[1] - a[1]) / best * h, (a[1] + b[1]) / 2 + (b[0] - a[0]) / best * h]
    if (pointInPolygon(q, pts) && far(q)) out.push(f.pts)
  }
  return out
}
