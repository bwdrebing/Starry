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

import { segmentsFromPolylines, planarGraph, traceFaces, signedArea, insetConvex, clipToConvex } from './geom/index.js'

export { insetConvex, clipToConvex }

function cross(ax, ay, bx, by) { return ax * by - ay * bx }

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
  const segs = segmentsFromPolylines(polylines, eps)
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
