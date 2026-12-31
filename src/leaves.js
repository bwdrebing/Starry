// Leaves fill: every tile holds leaves drawn to its own shape.
//
// Each leaf gets a cell of the tile and a line from its base to its tip. The
// distance from that line to the cell's outline, measured at stations along
// it and smoothed, is the leaf's half-width there, so a leaf swells wherever
// its cell leaves room and both halves follow their own side.
//
//   • Inflated — one leaf as large as the tile with deep inlets, in
//     leafBlade.js. The rest are for the other layouts.
//   • Rosette — a leaf from the middle into every corner. Neighbours split
//     the outline halfway between their corners.
//   • Sprig — a stem up the tile's mirror axis with pairs of leaves and one at
//     the top. Slanted cuts between the pairs make the cells.
//   • Single — one leaf along the axis, as wide as the tile.
//   • Mixed (auto) — Single for long tiles, Rosette for the rest.
//
// Edges are smooth, toothed or lobed; teeth and lobes only take away, so a
// leaf never leaves its cell. There is no randomness.

import { referenceEdgeLength } from './hankin.js'
import { boundaryEdges, buildCutRegion } from './cutPaper.js'
import { add, sub, scale, norm, dot, cross, dist, lerp, centroid, signedArea, pointInPolygon, distToBoundary, insetPolygon, thinTogether } from './geom/index.js'
import { tileFill } from './palette.js'
import { plantBase } from './nouveauPlants.js'
import { growBlade } from './leafBlade.js'
import { fillOp, strokeOp, loop, renderCanvas, renderSVG } from './layers/paint.js'

export const LEAVES_DEFAULTS = {
  layout: 'inflated', edge: 'smooth', size: 0.94, inlets: 0.75, mouth: 0.45, drops: false, sway: 0.35, veins: true, shade: true, berries: true,
  scheme: 'forest', style: 'solid', ground: true,
}

// Three leaf colours (long, triangular and roundish tiles take turns), each
// with the darker half's colour next to it.
export const LEAVES_SCHEMES = {
  forest: { ground: '#17332b', leaf: ['#8fb573', '#c9b458', '#5f9a78'], shade: ['#769e5e', '#b19a43', '#4a8265'], stem: '#c9b458', berry: '#d9694a', line: '#0c1d18' },
  autumn: { ground: '#f1e6cf', leaf: ['#c8562f', '#dd9a35', '#8a3a2b'], shade: ['#ab4323', '#c58325', '#702c20'], stem: '#6b4a2f', berry: '#6e7b3a', line: '#4a2c1e' },
  glaze:  { ground: '#4a7f8f', leaf: ['#8fc49a', '#c9a834', '#f3f0d0'], shade: ['#78b087', '#b39324', '#dcd8b0'], stem: '#8fc49a', berry: '#c9a834', line: '#dff0d8' },
  gold:   { ground: '#1b2248', leaf: ['#e3bd5f', '#93b59a', '#f3dfa8'], shade: ['#c9a147', '#7a9f83', '#dcc587'], stem: '#e3bd5f', berry: '#f3dfa8', line: '#0a0d1f' },
  paper:  { ground: '#f3ecd8', leaf: ['#2b2620', '#2b2620', '#2b2620'], shade: ['#4d463b', '#4d463b', '#4d463b'], stem: '#2b2620', berry: '#b5523c', line: '#2b2620', open: '#f3ecd8' },
}

const N = 40              // stations along a leaf
const GAP = 0.035         // ground between a leaf and its cell, in edge lengths (each side)
const SLANT = 0.85        // angle between a sprig's stem and its leaves
const Z_GROUND = -2
const Z_LINE = -0.8
const Z_INK = -0.75
const BATCH = 120         // subpaths per canvas path (see arabesque.js)

const withDefaults = o => ({ ...LEAVES_DEFAULTS, ...Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) })

// Distance from p along d to the first (or last) edge of a polygon.
function reach(p, d, poly, last = false) {
  let best = last ? 0 : Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], e = sub(poly[(i + 1) % poly.length], a), den = cross(d, e)
    if (Math.abs(den) < 1e-12) continue
    const w = sub(a, p), t = cross(w, e) / den, u = cross(w, d) / den
    if (t > 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) best = last ? Math.max(best, t) : Math.min(best, t)
  }
  return Number.isFinite(best) ? best : 0
}

// The part of a polygon on the side of the line through p that n points to.
function clipHalf(poly, p, n) {
  const out = []
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length], da = dot(sub(a, p), n), db = dot(sub(b, p), n)
    if (da >= 0) out.push(a)
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) out.push(lerp(a, b, da / (da - db)))
  })
  return out
}

const taper = (line, w) => {
  const L = [], R = [], m = line.length - 1
  line.forEach((p, i) => {
    const d = norm(sub(line[Math.min(i + 1, m)], line[Math.max(i - 1, 0)])), h = w * (1 - 0.8 * i / m)
    L.push([p[0] - d[1] * h, p[1] + d[0] * h])
    R.push([p[0] + d[1] * h, p[1] - d[0] * h])
  })
  return [...L, ...R.reverse()]
}

const smooth = (l, r) => l.map((_, i) => {
  let s = 0, n = 0
  for (let j = Math.max(0, i - r); j <= Math.min(l.length - 1, i + r); j++) { s += l[j]; n++ }
  return s / n
})

// The smaller of two lengths, without a corner where they cross.
const softMin = (a, b) => a > 0 && b > 0 ? (a ** -4 + b ** -4) ** -0.25 : 0

// One leaf from base to tip inside its cell. Returns { left, right, rib }
// (N + 1 stations each) plus veins, or null when there is no room.
function growLeaf(base, tip, cell, E, o, bend) {
  const L = dist(base, tip)
  if (L < E * 0.12) return null
  const ax = norm(sub(tip, base)), side = [-ax[1], ax[0]], gap = E * GAP
  const T = Array.from({ length: N + 1 }, (_, i) => i / N)
  const at = t => add(base, scale(ax, L * t))
  const widths = [1, -1].map(s => {
    const raw = T.map(t => Math.max(0, reach(at(Math.min(0.995, Math.max(0.005, t))), scale(side, s), cell) - gap))
    const soft = smooth(smooth(raw, 4), 3)
    return T.map((t, i) => {
      // Rounded at the base, drawn out to a point at the tip.
      const env = Math.min(1, (t / 0.3) ** 0.62) * Math.min(1, ((1 - t) / 0.42) ** 0.85)
      return Math.min(raw[i], softMin(softMin(raw[i], soft[i]), L * 0.5) * 1.06) * env * o.size
    })
  })
  const widest = Math.max(...widths[0], ...widths[1])
  if (widest < E * 0.025) return null
  // Teeth and lobes, leaning towards the tip and lined up with the veins.
  const teeth = Math.max(3, Math.min(9, Math.round(L / widest * 2.2)))
  const lobes = Math.max(2, Math.min(5, Math.round(L / widest * 1.1)))
  const cut = t => {
    if (o.edge === 'toothed') { const x = t * teeth * 2; return t > 0.94 ? 1 : 0.8 + 0.2 * (x - Math.floor(x)) }
    if (o.edge === 'lobed') { const x = t * (lobes + 0.5); return 0.5 + 0.5 * Math.abs(Math.sin(Math.PI * x)) ** 0.6 }
    return 1
  }
  // The midrib leans to one side in the middle, so the halves differ.
  const lean = T.map((t, i) => o.sway * bend * 0.42 * Math.min(widths[0][i], widths[1][i]) * Math.sin(Math.PI * t))
  // More stations for sharp teeth than the widths need.
  const M = o.edge === 'smooth' ? N : N * 3
  const val = (l, t) => { const x = t * N, k = Math.min(N - 1, Math.floor(x)); return l[k] + (l[k + 1] - l[k]) * (x - k) }
  const line = f => Array.from({ length: M + 1 }, (_, i) => { const t = i / M; return add(at(t), scale(side, f(t))) })
  const rib = line(t => val(lean, t))
  const edge = (w, s) => line(t => { const m = val(lean, t), y = s * val(w, t); return m + (y - m) * cut(t) })
  const left = edge(widths[0], 1), right = edge(widths[1], -1)
  const veins = []
  if (o.veins) {
    const w = Math.min(E * 0.013, widest * 0.07)
    veins.push(taper(T.filter((t, i) => i % 4 === 0 && t <= 0.92).map(t => add(at(t), scale(side, val(lean, t)))), w * 1.25))
    const m = o.edge === 'lobed' ? lobes : Math.max(3, Math.min(7, Math.round(L / widest * 1.7)))
    for (const s of [1, -1]) for (let k = 0; k < m; k++) {
      const t0 = o.edge === 'lobed' ? (k + 0.1) / (m + 0.5) : 0.1 + 0.68 * k / m
      const t1 = o.edge === 'lobed' ? (k + 0.54) / (m + 0.5) : Math.min(0.94, t0 + 0.17)
      const W = widths[s > 0 ? 0 : 1], y0 = val(lean, t0), y1 = val(lean, t1), end = y1 + (s * val(W, t1) - y1) * cut(t1) * 0.84
      if (Math.abs(end - y1) < w * 4) continue
      const line = [0, 0.35, 0.7, 1].map(q => add(at(t0 + (t1 - t0) * q ** 1.35), scale(side, y0 + (end - y0) * q)))
      veins.push(taper(line, w * 0.8))
    }
  }
  const keep = thinTogether([left, right, rib], E * 0.0025)
  const pick = l => keep.map(i => l[i])
  return { left: pick(left), right: pick(right), rib: pick(rib), veins, widest }
}

// Corners of an outline that a leaf can point into, as vertex indices.
function corners(v) {
  const n = v.length
  const turn = v.map((p, i) => {
    const a = sub(p, v[(i + n - 1) % n]), b = sub(v[(i + 1) % n], p)
    return Math.atan2(cross(a, b), dot(a, b))
  })
  return v.map((_, i) => i).filter(i => turn[i] > (n > 16 ? 0.5 : 0.26))
}

// How long a tile is for its width: 1 for regular ones.
function stretch(v, C) {
  let xx = 0, yy = 0, xy = 0
  for (const p of v) { const x = p[0] - C[0], y = p[1] - C[1]; xx += x * x; yy += y * y; xy += x * y }
  const m = (xx + yy) / 2, d = Math.hypot((xx - yy) / 2, xy)
  return Math.sqrt((m + d) / Math.max(1e-9, m - d))
}

function rosette(v, C, tips, E, o) {
  const n = v.length, leaves = [], m = tips.length
  // Outline from corner a to corner b, and its halfway point.
  const run = (a, b) => { const l = [v[a]]; for (let i = a; i !== b;) { i = (i + 1) % n; l.push(v[i]) } return l }
  const halve = l => {
    const total = l.slice(1).reduce((s, p, i) => s + dist(p, l[i]), 0)
    let left = total / 2, k = 0
    while (k < l.length - 2 && dist(l[k], l[k + 1]) < left) { left -= dist(l[k], l[k + 1]); k++ }
    const p = lerp(l[k], l[k + 1], left / (dist(l[k], l[k + 1]) || 1))
    return [[...l.slice(0, k + 1), p], [p, ...l.slice(k + 1)]]
  }
  const halves = tips.map((a, k) => halve(run(a, tips[(k + 1) % m])))
  const inner = distToBoundary(C, v)
  // Leaves start where their wedge is wider than the gaps along it.
  const from = Math.min(inner * 0.4, Math.max(E * 0.09, E * GAP * 1.5 / Math.sin(Math.PI / Math.max(3, m))))
  const hub = Math.min(from * 0.5, inner * 0.12)
  tips.forEach((t, k) => {
    const cell = [C, ...halves[(k + m - 1) % m][1], ...halves[k][0].slice(1)]
    const u = norm(sub(v[t], C)), R = dist(v[t], C)
    // Stop short of the corner by as much as the sides keep off the edges.
    const leaf = growLeaf(add(C, scale(u, from)), add(C, scale(u, R - E * GAP * 1.6)), cell, E, o, 1)
    if (leaf) leaves.push(leaf)
  })
  return { leaves, stems: [], berries: o.berries && leaves.length ? [{ c: C, r: hub }] : [] }
}

function axisOf(v) {
  const base = plantBase(v), n = v.length
  const B = base.corner ? v[base.index] : lerp(v[base.index], v[(base.index + 1) % n], 0.5)
  const ax = norm(sub(centroid(v), B))
  return { B, ax, H: reach(B, ax, v, true) }
}

function single(v, E, o) {
  const { B, ax, H } = axisOf(v)
  const at = t => add(B, scale(ax, H * t))
  const leaf = growLeaf(at(0.13), at(1 - E * GAP * 1.6 / H), v, E, o, 1)
  return { leaves: leaf ? [leaf] : [], stems: [taper([at(E * GAP / H), at(0.07), at(0.13)], E * 0.02)], berries: [] }
}

function sprig(v, E, o) {
  const { B, ax, H } = axisOf(v)
  const side = [-ax[1], ax[0]], at = t => add(B, scale(ax, t))
  const area = Math.abs(signedArea(v)), W = area / H
  const pairs = Math.max(1, Math.min(5, Math.round(H / (W * 0.95))))
  const foot = H * 0.13, top = H * (1 - 1.35 / (pairs + 1.6)), step = (top - foot) / pairs
  const stemW = E * 0.012, leaves = [], berries = []
  for (const s of [1, -1]) {
    const d = add(scale(ax, Math.cos(SLANT)), scale(side, s * Math.sin(SLANT)))
    const up = add(scale(ax, Math.sin(SLANT)), scale(side, -s * Math.cos(SLANT)))
    const half = clipHalf(v, add(B, scale(side, s * stemW * 0.5)), scale(side, s))
    for (let k = 0; k < pairs; k++) {
      const root = foot + step * k
      let cell = clipHalf(half, at(root + step * 0.5), scale(up, -1))
      if (k) cell = clipHalf(cell, at(root - step * 0.5), up)
      if (cell.length < 3) continue
      const p = add(at(root), scale(d, stemW * 3))
      const R = reach(p, d, cell) - E * GAP * 1.5
      const leaf = R > 0 ? growLeaf(p, add(p, scale(d, R)), cell, E, o, -s) : null
      if (leaf) leaves.push(leaf)
    }
  }
  // The last leaf has what is left above the top pair.
  let cell = v
  for (const s of [1, -1]) cell = clipHalf(cell, at(top - step * 0.5), add(scale(ax, Math.sin(SLANT)), scale(side, -s * Math.cos(SLANT))))
  const crown = cell.length > 2 ? growLeaf(at(top - step * 0.12), at(H - E * GAP * 1.6), cell, E, o, 1) : null
  if (crown) leaves.push(crown)
  const stem = taper([0, 0.25, 0.5, 0.75, 1].map(t => at(E * GAP + (top - E * GAP) * t)), stemW)
  return { leaves, stems: [stem], berries }
}

// One leaf as large as the tile, with inlets.
function inflated(v, E, o) {
  const b = growBlade(v, E, E * (GAP * 0.8 + (1 - o.size) * 0.25), o)
  if (!b) return null
  const w = b.unit * 0.013
  const veins = o.veins ? b.veins.map(q => taper(q.line, w * q.w)) : []
  return { leaves: [{ ...b, veins, blade: true }], stems: [taper(b.stem, b.stemW)], berries: [] }
}

function drawTile(v, o) {
  const n = v.length, C = centroid(v), area = Math.abs(signedArea(v))
  const mean = v.reduce((a, p, i) => a + dist(p, v[(i + 1) % n]), 0) / n
  const E = Math.min(Math.max(mean, Math.sqrt(area) * 0.4), Math.sqrt(area) * 1.2)
  const tips = corners(v), long = stretch(v, C)
  const open = pointInPolygon(C, v)
  const convex = v.every((p, i) => cross(sub(p, v[(i + n - 1) % n]), sub(v[(i + 1) % n], p)) > -1e-3 * area)
  const tone = tips.length <= 3 ? 1 : long > 1.25 ? 0 : tips.length % 4 === 0 && tips.length < 5 ? 0 : 2
  if (o.layout === 'inflated') { const d = inflated(v, E, o); if (d) return { ...d, tone } }
  const kind = o.layout !== 'auto' && o.layout !== 'inflated' ? o.layout : tips.length < 3 ? 'single' : long > 1.25 && tips.length < 7 && convex ? 'single' : 'rosette'
  if (!open) return { leaves: [], stems: [], berries: [], tone }
  const d = kind === 'rosette' && tips.length >= 2 ? rosette(v, C, tips, E, o) : kind === 'sprig' ? sprig(v, E, o) : single(v, E, o)
  return { ...d, tone }
}

// ── Whole tiling ────────────────────────────────────────────────────────────

const cache = new WeakMap()
const disc = ({ c, r }) => Array.from({ length: 16 }, (_, i) => [c[0] + r * Math.cos(i * Math.PI / 8), c[1] + r * Math.sin(i * Math.PI / 8)])

// { tiles, leaves: [{ left, right, rib, veins, widest, tone }], stems, berries (outlines), ref }
export function getLeavesGeometry(shapes, opts) {
  const o = withDefaults(opts)
  const key = [o.layout, o.edge, o.size, o.inlets, o.mouth, o.drops, o.sway, o.veins, o.berries].join('|')
  const hit = cache.get(shapes)
  if (hit?.key === key) return hit.geom
  const geom = { tiles: [], leaves: [], stems: [], berries: [], ref: referenceEdgeLength(shapes) }
  // Tiles standing the same way share a drawing (which way is up matters).
  const drawn = new Map()
  for (const shape of shapes) {
    let v = shape[0]
    if (!v || v.length < 3) continue
    geom.tiles.push({ verts: v, shape })
    if (signedArea(v) < 0) v = v.slice().reverse()
    const clear = shape[1]?.clear ?? 0
    if (clear) v = insetPolygon(v, clear)?.pts
    if (!(v?.length >= 3)) continue
    const O = v.reduce((a, p) => p[1] < a[1] - 1e-3 || (Math.abs(p[1] - a[1]) <= 1e-3 && p[0] < a[0]) ? p : a)
    const first = v.indexOf(O)
    const local = v.map((_, i) => sub(v[(i + first) % v.length], O))
    const id = local.map(p => `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`).join(' ')
    let d = drawn.get(id)
    if (!d) drawn.set(id, d = drawTile(local, o))
    const put = l => l.map(p => add(p, O))
    for (const l of d.leaves) geom.leaves.push({ left: put(l.left), right: put(l.right), rib: put(l.rib), veins: l.veins.map(put), widest: l.widest, blade: l.blade, tone: d.tone })
    for (const s of d.stems) geom.stems.push(put(s))
    for (const b of d.berries) geom.berries.push(put(disc(b)))
  }
  cache.set(shapes, { key, geom })
  return geom
}

export const leafOutline = l => [...l.left, ...l.right.slice(1, -1).reverse()]

// Paint ops, shared by the legacy draw path and the layer engine.
export function leavesPaint(shapes, opts) {
  const o = withDefaults(opts)
  const g = getLeavesGeometry(shapes, o)
  const byTile = o.scheme === 'tiles'
  const sch = LEAVES_SCHEMES[byTile ? 'paper' : o.scheme] ?? LEAVES_SCHEMES.forest
  const outlined = o.style === 'outline', open = outlined ? sch.open : null
  const ops = []
  const fill = (paths, color, group, z) => {
    for (let i = 0; i < paths.length; i += BATCH) ops.push(fillOp(paths.slice(i, i + BATCH), { color, exportColor: color }, { group, z }))
  }
  if (o.ground) {
    const by = new Map()
    for (const t of g.tiles) {
      const col = byTile ? tileFill(t.shape, 1) : sch.ground
      if (!by.has(col)) by.set(col, [])
      by.get(col).push(loop(t.verts))
    }
    for (const [col, paths] of by) fill(paths, col, 'leaves-ground', Z_GROUND)
  }
  if (outlined) {
    const all = [...g.leaves.map(l => loop(leafOutline(l))), ...g.stems.map(loop), ...g.berries.map(loop)]
    for (let i = 0; i < all.length; i += BATCH) {
      ops.push(strokeOp(all.slice(i, i + BATCH), { color: sch.line, exportColor: sch.line, width: g.ref * 0.026, cap: 'round', join: 'round' }, { group: 'leaves-line', z: Z_LINE }))
    }
  }
  fill(g.stems.map(loop), open ?? sch.stem, 'leaves-stems', Z_INK)
  for (const tone of [0, 1, 2]) {
    const l = g.leaves.filter(x => x.tone === tone)
    if (!l.length) continue
    fill(l.map(x => loop(leafOutline(x))), open ?? sch.leaf[tone], 'leaves', Z_INK)
    if (o.shade && !open) fill(l.map(x => loop([...x.rib, ...x.right.slice(1, -1).reverse()])), sch.shade[tone], 'leaves-shade', Z_INK)
  }
  // Veins let the ground through; without one plain ground they are dark.
  const vein = open ? sch.line : o.ground && !byTile ? sch.ground : LEAVES_SCHEMES.forest.line
  fill(g.leaves.flatMap(l => l.veins.map(loop)), vein, 'leaves-veins', Z_INK)
  fill(g.berries.map(loop), open ?? sch.berry, 'leaves-berries', Z_INK)
  return ops
}

export function drawLeaves(ctx, shapes, opts, scale = 1) {
  renderCanvas(ctx, leavesPaint(shapes, opts), scale)
}

export function getLeavesSVG(shapes, opts, scale = 1) {
  return '\n' + renderSVG(leavesPaint(shapes, opts), scale)
}

// The ground is the paper. With veins on, each leaf is two slots with the
// midrib left standing between them as a strip of paper.
export function getLeavesCutContours(shapes, opts) {
  const o = withDefaults(opts)
  const g = getLeavesGeometry(shapes, o)
  const inset = shapes.reduce((m, s) => Math.max(m, s[1]?.inset ?? 0), 0)
  const sheet = buildCutRegion(boundaryEdges(shapes), Math.max(g.ref * 0.08, inset * 1.1), { eps: g.ref * 1e-4 }).filter(c => signedArea(c) < 0)
  const slot = pts => signedArea(pts) < 0 ? pts.slice().reverse() : pts
  const slots = g.leaves.flatMap(l => {
    if (!o.veins) return [leafOutline(l)]
    const strip = Math.min(g.ref * 0.022, l.widest * 0.12)
    if (l.blade) {
      // Keep each half off the midrib; the loop closes along it.
      const a = l.rib[0], d = norm(sub(l.rib[l.rib.length - 1], a)), side = [-d[1], d[0]]
      return [l.left, l.right].map(e => {
        const s = dot(sub(e[e.length >> 1], a), side) < 0 ? -1 : 1
        return e.map(p => { const w = dot(sub(p, a), side) * s; return w < strip ? add(p, scale(side, s * (strip - w))) : p })
      })
    }
    const halves = [l.left, l.right].map(e => {
      const far = [], near = []
      e.forEach((p, i) => {
        const w = dist(p, l.rib[i])
        if (w < strip * 1.5) return
        far.push(p)
        near.push(lerp(l.rib[i], p, strip / w))
      })
      return far.length > 2 ? [...far, ...near.reverse()] : null
    })
    return halves.filter(Boolean)
  })
  // An inflated leaf's stem stays paper: its slot would cut the midrib loose.
  const stems = o.layout === 'inflated' ? [] : g.stems
  return [...sheet, ...slots.map(slot), ...stems.map(slot), ...g.berries.map(slot)]
}
