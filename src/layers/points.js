// Points: places worth decorating, read off tiles, shapes or strands.
//
// Value: { type: 'points', items, refLen, clip? }; an item is
//   { p, a, room, reach, n, cls, parent }
//   a       which way something placed there should face (radians)
//   room    how big it can be before it meets the nearest edge
//   reach   distance to the farthest corner (room again where there is none)
//   n       corners of the shape, or how many edges meet
//   parent  outline of the shape the point belongs to, or null
//
// Where a choice makes no sense for the input (corners of a line, say), the
// closest thing is used: bends for corners, its middle for centres.

import { cleanFace, dist, pointInPolygon, planarGraph, rngFor, segmentsFromPolylines } from '../geom/index.js'
import { along, corners, heading, middleOf, polar, roomAt, turnBy } from '../ornament/path.js'
import { itemsOf } from './items.js'
import { place } from './vary.js'
import { strokeOp } from './paint.js'

export const PLACES = [
  ['centres', 'Centres'], ['corners', 'Corners'], ['mids', 'Edge midpoints'], ['along', 'Along lines or bands'],
  ['outline', 'Round the outline'], ['crossings', 'Crossings'], ['ends', 'Line ends'], ['scatter', 'Scattered'],
]

export const makePoints = (items, { refLen, clip } = {}) => ({ type: 'points', items, refLen, ...(clip !== undefined ? { clip } : {}) })

// Remembers places taken: true the first time a spot is offered.
function spots(cell) {
  const seen = new Set()
  return p => {
    const x = Math.round(p[0] / cell), y = Math.round(p[1] / cell)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (seen.has(`${x + i},${y + j}`)) return false
    seen.add(`${x},${y}`)
    return true
  }
}

// The lines of strands: band centrelines, or the thin lines themselves.
export function linesOf(v) {
  if (v.halfWidth > 0) return v.bandSpines.spines
  return itemsOf(v).filter(i => !i.closed).map(i => i.pts)
}

// params: { at, spacing, margin, facing, seed }; lengths in reference lengths.
export function pointsOf(v, p) {
  const R = v.refLen, out = [], free = spots(R * 0.01)
  const put = it => out.push({ n: 1, cls: 0, parent: null, ...it, reach: it.reach ?? it.room })
  const facing = a => (p.facing === 'upright' ? -Math.PI / 2 : a)
  const step = Math.max(0.02, p.spacing) * R

  // Evenly along a line, centred, clear of its ends.
  const run = (pts, closed, extra = {}) => {
    const L = along(pts, closed)
    const n = closed ? Math.floor(L.length / step + 1e-6) : Math.floor((L.length - 2 * p.margin * R) / step + 1e-6)
    const gap = closed ? L.length / n : step
    for (let i = 0; i < n; i++) {
      let { p: q, a } = L.at(closed ? (i + 0.5) * gap : L.length / 2 + (i - (n - 1) / 2) * gap)
      // Upright on a line means readable: never upside down.
      if (p.facing === 'upright' && (Math.cos(a) < -1e-6 || (Math.abs(Math.cos(a)) < 1e-6 && Math.sin(a) > 0))) a += Math.PI
      if (p.facing === 'outward') a -= Math.PI / 2
      put({ p: q, a, room: step / 2, n: 2, ...extra })
    }
  }

  if (v.type === 'strands') {
    const lines = linesOf(v)
    if (p.at === 'crossings') {
      const { verts, adj } = planarGraph(segmentsFromPolylines(v.centrelines, R * 1e-4), R * 1e-3)
      verts.forEach((q, i) => {
        if (adj[i].length < 3) return
        // Bends of a curve are not crossings: count directions, not edges.
        put({ p: q, a: facing(heading(q, verts[adj[i][0]])), room: R * 0.15, n: adj[i].length })
      })
    } else if (p.at === 'ends') {
      // Where another line carries on is no end.
      const starts = new Set(lines.map(l => place(l[0], R / 50)))
      for (const l of lines) if (!starts.has(place(l[l.length - 1], R / 50))) put({ p: l[l.length - 1], a: facing(heading(l[l.length - 2], l[l.length - 1])), room: R * 0.1 })
    } else if (p.at === 'centres') {
      for (const l of lines) { const L = along(l), m = L.at(L.length / 2); put({ p: m.p, a: facing(m.a), room: L.length / 2, n: 2 }) }
    } else if (p.at === 'corners' || p.at === 'mids') {
      for (const l of lines) {
        for (let i = 1; i < l.length; i++) {
          if (p.at === 'mids') put({ p: [(l[i - 1][0] + l[i][0]) / 2, (l[i - 1][1] + l[i][1]) / 2], a: facing(heading(l[i - 1], l[i])), room: R * 0.1, n: 2 })
          else if (i + 1 < l.length) {
            const a = heading(l[i - 1], l[i]), t = turnBy(a, heading(l[i], l[i + 1]))
            if (Math.abs(t) > 0.3) put({ p: l[i], a: facing(a + t / 2 - Math.sign(t) * Math.PI / 2), room: R * 0.1, n: 2 })
          }
        }
      }
    } else for (const l of lines) run(l, false)
    return out
  }

  const items = itemsOf(v)
  if (p.at === 'corners') {
    const at = new Map()
    const key = q => `${Math.round(q[0] / R * 50)},${Math.round(q[1] / R * 50)}`
    for (const s of items) {
      const c = middleOf(s.pts), Q = corners(s.pts, R * 1e-3)
      Q.forEach((q, i) => {
        const edge = Math.min(...[Q[(i + 1) % Q.length], Q[(i + Q.length - 1) % Q.length]].map(o => Math.hypot(o[0] - q[0], o[1] - q[1])))
        const e = at.get(key(q))
        if (e) { e.n++; e.room = Math.min(e.room, edge / 2) }
        else at.set(key(q), { p: q, a: facing(heading(c, q)), room: edge / 2, n: 1 })
      })
    }
    at.forEach(put)
    return out
  }
  for (const s of items) {
    const Q = cleanFace(s.pts, R * 1e-3) ?? s.pts
    if (p.at === 'mids' || p.at === 'crossings') {
      const c = middleOf(Q), K = corners(s.pts, R * 1e-3)
      K.forEach((a, i) => {
        const b = K[(i + 1) % K.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        if (free(m)) put({ p: m, a: facing(p.facing === 'outward' ? heading(c, m) : heading(a, b)), room: Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, n: 2 })
      })
    } else if (p.at === 'along' && s.spine) {
      // A ring's spine ends where it starts.
      const ring = dist(s.spine[0], s.spine[s.spine.length - 1]) < R * 1e-3
      run(ring ? s.spine.slice(0, -1) : s.spine, ring, { cls: s.cls })
    }
    else if (p.at === 'along' || p.at === 'outline') run(Q, true, { cls: s.cls, parent: s.pts })
    else if (p.at === 'scatter') {
      const xs = Q.map(q => q[0]), ys = Q.map(q => q[1])
      const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0
      const rnd = rngFor(`scatter|${p.seed}|${place(s.p, R)}`), grid = new Map()
      const tries = Math.min(20000, Math.ceil(w * h / (step * step) * 3))
      for (let k = 0; k < tries; k++) {
        const q = [x0 + rnd() * w, y0 + rnd() * h]
        if (!pointInPolygon(q, Q) || (p.margin > 0 && roomAt(q, Q) < p.margin * R)) continue
        const gx = Math.floor(q[0] / step), gy = Math.floor(q[1] / step)
        let clear = true
        for (let i = -1; i <= 1 && clear; i++) for (let j = -1; j <= 1 && clear; j++) {
          const o = grid.get(`${gx + i},${gy + j}`)
          if (o) clear = o.every(t => Math.hypot(t[0] - q[0], t[1] - q[1]) >= step)
        }
        if (!clear) continue
        const cell = `${gx},${gy}`
        if (!grid.has(cell)) grid.set(cell, [])
        grid.get(cell).push(q)
        put({ p: q, a: facing(rnd() * 2 * Math.PI), room: step / 2, n: 4, cls: s.cls, parent: s.pts })
      }
    } else {
      // Centres: face the farthest corner, so a leaf runs down a rhombus.
      const c = middleOf(Q), K = corners(s.pts, R * 1e-3)
      let far = null, reach = 0
      for (const q of K.length ? K : Q) {
        const d = Math.hypot(q[0] - c[0], q[1] - c[1])
        if (d > reach + R * 0.01) { reach = d; far = q }
      }
      put({ p: c, a: facing(far ? heading(c, far) : 0), room: roomAt(c, Q), reach, n: Math.max(3, K.length), cls: s.cls, parent: s.pts })
    }
  }
  return out
}

// Little arrows on the screen while nothing reads a node.
export function previewPoints(points) {
  const s = points.refLen * 0.06
  return [strokeOp(points.items.slice(0, 5000).map(({ p, a }) => ({
    pts: [polar(p, a + 2.5, s), polar(p, a, s), polar(p, a - 2.5, s)], closed: true,
  })), { color: 'rgba(214,150,255,0.8)', screenWidth: 1.2 }, { screenOnly: true, z: PREVIEW_Z })]
}
export const PREVIEW_Z = 1000

export const pointsLayer = {
  id: 'points', input: ['tiles', 'faces', 'strands'], output: 'points',
  run: (v, p) => makePoints(pointsOf(v, p), { refLen: v.refLen }),
  paint: (v, p) => (p.preview ? previewPoints(v) : []),
}
