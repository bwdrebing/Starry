// Filled regions (zellij colouring).
//
// The thin Hankin centrelines, together with the outline of the tiled patch,
// cut the plane into faces: the stars, the rosette petals around tile
// vertices, the kites and the background shapes between them. This module
// finds those faces and classifies them by shape, so they can be coloured
// like zellij tilework and used as the containers that islimi vines grow in.
//
// Method: every segment is split at every crossing, T-junction and shared
// endpoint (a uniform grid keeps the pair tests local), split points are
// snapped together into vertices, and the faces of the resulting planar graph
// are traced with the usual "next edge clockwise" walk. Bounded faces come out
// with one orientation and the outer walk of each connected piece with the
// other, so the sign of the area separates them. Dangling strands (a ray that
// stops on a tile edge) are walked on both sides and leave a zero-width spike
// in the face outline, which is harmless for filling.
//
// Faces are returned as plain vertex loops. `classKey` groups congruent faces
// (same corner count and area, quantised); classes are numbered by decreasing
// area so the colouring is stable whatever order the tiles come in.

import { getHankinSegments, referenceEdgeLength } from './hankin'

function cross(ax, ay, bx, by) { return ax * by - ay * bx }

export function signedArea(pts) {
  let a = 0
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += cross(pts[j][0], pts[j][1], pts[i][0], pts[i][1])
  }
  return a / 2
}

// ── Planar graph ────────────────────────────────────────────────────────────

function planarGraph(segs, eps) {
  const n = segs.length
  let total = 0
  for (const [a, b] of segs) total += Math.hypot(b[0] - a[0], b[1] - a[1])
  const cell = Math.max(eps * 16, n ? 2 * total / n : 1)
  const OFF = 1 << 20
  const gkey = (gx, gy) => (gx + OFF) * 2 * OFF + (gy + OFF)

  const grid = new Map()
  segs.forEach(([a, b], i) => {
    const x0 = Math.floor((Math.min(a[0], b[0]) - eps) / cell)
    const x1 = Math.floor((Math.max(a[0], b[0]) + eps) / cell)
    const y0 = Math.floor((Math.min(a[1], b[1]) - eps) / cell)
    const y1 = Math.floor((Math.max(a[1], b[1]) + eps) / cell)
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const k = gkey(gx, gy)
        let list = grid.get(k)
        if (!list) grid.set(k, list = [])
        list.push(i)
      }
    }
  })

  const params = segs.map(() => [0, 1])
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
        onSeg(i, r); onSeg(i, s); onSeg(j, p); onSeg(j, q)
      }
    }
  }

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
    const k = gkey(qx, qy)
    let list = vgrid.get(k)
    if (!list) vgrid.set(k, list = [])
    list.push(id)
    return id
  }

  const edgeSet = new Set()
  const adj = []
  const addEdge = (u, v) => {
    if (u === v) return
    const k = u < v ? u * 4194304 + v : v * 4194304 + u
    if (edgeSet.has(k)) return
    edgeSet.add(k)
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

// Traces every face walk; each directed edge is used exactly once.
function traceFaces(verts, adj) {
  const index = adj.map(list => new Map(list.map((v, k) => [v, k])))
  const used = adj.map(list => new Uint8Array(list.length))
  const walks = []
  for (let u0 = 0; u0 < verts.length; u0++) {
    for (let k0 = 0; k0 < adj[u0].length; k0++) {
      if (used[u0][k0]) continue
      const walk = []
      let u = u0, k = k0, guard = 0
      while (!used[u][k] && guard++ < 1e6) {
        used[u][k] = 1
        walk.push(verts[u])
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

// Drops collinear (flat) corners and zero-width spikes, so the corner count
// reflects the face's real shape.
function simplify(pts, eps) {
  let cur = pts
  for (let pass = 0; pass < 4; pass++) {
    const out = []
    const n = cur.length
    for (let i = 0; i < n; i++) {
      const a = cur[(i - 1 + n) % n], b = cur[i], c = cur[(i + 1) % n]
      const abx = b[0] - a[0], aby = b[1] - a[1], bcx = c[0] - b[0], bcy = c[1] - b[1]
      const lab = Math.hypot(abx, aby), lbc = Math.hypot(bcx, bcy)
      if (lab < eps || lbc < eps) continue
      // flat: tiny cross relative to lengths, and continuing forward
      if (Math.abs(cross(abx, aby, bcx, bcy)) < 1e-6 * lab * lbc && abx * bcx + aby * bcy > 0) continue
      // spike: doubling back on itself
      if (Math.abs(cross(abx, aby, bcx, bcy)) < 1e-6 * lab * lbc) continue
      out.push(b)
    }
    if (out.length === cur.length) return out
    cur = out
    if (cur.length < 3) return cur
  }
  return cur
}

// ── Public API ──────────────────────────────────────────────────────────────

// Faces of an arbitrary set of segments: [{ pts, area }], bounded faces only,
// each wound so that its signed area is positive.
export function facesFromSegments(segs, eps = 1e-3) {
  const clean = segs.filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > eps)
  const { verts, adj } = planarGraph(clean, eps)
  const walks = traceFaces(verts, adj)
  // With canvas angles (y down) and this walk, bounded faces have negative
  // signed area and outer walks positive. Check the sign on the largest walk
  // (always an outer one) to stay correct whichever way that falls.
  let big = null, bigAbs = 0
  for (const w of walks) {
    const a = Math.abs(signedArea(w))
    if (a > bigAbs) { bigAbs = a; big = w }
  }
  const outerSign = big ? Math.sign(signedArea(big)) : 1
  const faces = []
  for (const w of walks) {
    if (w.length < 3) continue
    const a = signedArea(w)
    if (Math.sign(a) === outerSign || Math.abs(a) < eps * eps * 100) continue
    const pts = a < 0 ? w.slice().reverse() : w
    const simple = simplify(pts, eps)
    if (simple.length < 3) continue
    faces.push({ pts: simple, area: Math.abs(a) })
  }
  return faces
}

// Edges of the tiled patch that belong to one tile only.
export function patchBoundary(shapes) {
  const refLen = referenceEdgeLength(shapes)
  const q = refLen * 1e-3
  const key = (a, b) => {
    const mx = Math.round((a[0] + b[0]) / 2 / q), my = Math.round((a[1] + b[1]) / 2 / q)
    return `${mx},${my}`
  }
  const count = new Map()
  for (const shape of shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length]
      const k = key(a, b)
      const e = count.get(k)
      if (e) e.n++
      else count.set(k, { n: 1, seg: [a, b] })
    }
  }
  const out = []
  for (const { n, seg } of count.values()) if (n === 1) out.push(seg)
  return out
}

// Shape class of a face, for colouring: corner count + quantised area.
function classKeyOf(face, refLen) {
  return `${face.pts.length}|${Math.round(face.area / (refLen * refLen) * 200)}`
}

// Faces between the thin Hankin centrelines of a tiling. `hankinArgs` is the
// argument list of getHankinSegments after `shapes` (theta, delta, ...); the
// thick/overlap flags in it are ignored, because the regions are always cut
// by the strap centrelines. Result: { faces: [{ pts, area, cls }], classes }.
const cache = new WeakMap()
export function getHankinRegions(shapes, hankinArgs) {
  const key = JSON.stringify(hankinArgs)
  let byShapes = cache.get(shapes)
  if (byShapes?.key === key) return byShapes.value
  const [theta, delta, , , , , ...rest] = hankinArgs
  const { overSegs, underSegs } = getHankinSegments(shapes, theta, delta, false, false, 0, 0, ...rest)
  const segs = [...overSegs, ...underSegs, ...patchBoundary(shapes)]
  const refLen = referenceEdgeLength(shapes)
  const faces = facesFromSegments(segs, refLen * 1e-3)

  // Number classes by decreasing area so the colouring does not depend on
  // tile order.
  const classArea = new Map()
  for (const f of faces) {
    f.key = classKeyOf(f, refLen)
    classArea.set(f.key, Math.max(classArea.get(f.key) ?? 0, f.area))
  }
  const order = [...classArea.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
  const clsIndex = new Map(order.map(([k], i) => [k, i]))
  for (const f of faces) f.cls = clsIndex.get(f.key)
  const value = { faces, classes: order.length, refLen }
  cache.set(shapes, { key, value })
  return value
}

// Zellij palette: glazed-tile colours, roughly in the order a craftsman would
// reach for them (the biggest class gets the first colour).
export const ZELLIJ_COLORS = [
  'rgba( 32, 92,168,0.55)', // cobalt
  'rgba( 30,140,120,0.50)', // malachite green
  'rgba(232,226,208,0.40)', // ivory
  'rgba(196, 72, 44,0.50)', // terracotta
  'rgba(220,170, 48,0.50)', // ochre
  'rgba( 24, 30, 48,0.60)', // black-blue
  'rgba( 92,170,210,0.45)', // turquoise
  'rgba(130, 60,110,0.45)', // aubergine
]

export function regionColor(cls) {
  return ZELLIJ_COLORS[cls % ZELLIJ_COLORS.length]
}
