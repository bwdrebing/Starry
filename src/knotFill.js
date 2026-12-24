// Knotwork fill: a self-contained Celtic knot in every tile.
//
// The Kufic labyrinth's sibling. Each tile packs undistorted square cells of
// one size for the whole tiling (reference edge length ÷ cells per edge,
// lattice choice shared with kufic.js), and the cells are knotted with the
// Celtic medial construction (celtic.js) at θ = 45°: a crossing at every edge
// shared by two cells, strands running diagonally. The edges round the cell
// patch are breaks, so each tile's knot closes on itself; a few interior edges
// are broken at random (Breaks), which is where the knot's character comes
// from, as the maze does for Kufic.
//
//   • Cells — a cell is kept only when its whole square lies inside the tile
//     (Frame on: a quarter cell inside), so the knot never crosses a tile edge.
//     In a layer graph, tiles made from another motif's Centres run on under
//     its bands; there the cells also stay clear of the band's half-width.
//   • Symmetric — lattices whose cell set is mirror- or half-turn-symmetric
//     are preferred (kufic.js), and breaks are chosen per symmetry orbit.
//   • Weave — Celtic's own: an under strand stops a small gap short of the
//     over ribbon. The ribbon is its centreline stroked at the ribbon width
//     (pieces chained into runs, so joins leave no seams), cut where it
//     passes under, with the two trimmed boundary lines drawn over it as a
//     dark outline.
//   • Repeat stamps one knot per tile class (translates); Vary gives every
//     tile its own breaks. Reshuffle changes the seed.
//
// The Celtic code works in a normalised frame (cell side NORM) so its 0.5 px
// edge keys stay unambiguous however small the cells get on screen.

import { referenceEdgeLength } from './hankin.js'
import { chooseLattice, pointInTile, distToEdges } from './kufic.js'
import { getCelticPolylines, edgeKey } from './celtic.js'
import { hashString01 } from './geom/index.js'
import { tileFill } from './palette.js'
import { fillOp, strokeOp, loop, polyline, renderCanvas, renderSVG } from './layers/paint.js'

export const KNOT_INK = '#e3bd5f'
export const KNOT_GROUND = '#1b2248'
export const KNOT_OUTLINE = '#0a0d1f'
const NORM = 20
const THETA = Math.PI / 4
const OUTLINE = 0.08   // ribbon outline line, in cells
const GAP = 0.07       // clearance where a ribbon passes under, in cells
const BORDER = 0.12    // tile border line, in cells

// Paint order in the layer graph: the ground goes under face fills (−1) and
// the ribbon under bevels (−0.5), so steps fed by a Knotwork node's Gaps or
// Bands show; the outlines stay on top (0).
const Z_GROUND = -2
const Z_RIBBON = -0.75

export const KNOT_DEFAULTS = {
  k: 4, width: 0.32, breaks: 0.2, frame: true, symmetric: true, vary: false, border: true, seed: 1, ground: 'dark',
}

function vertexCentroid(v) {
  let x = 0, y = 0
  for (const p of v) { x += p[0]; y += p[1] }
  return [x / v.length, y / v.length]
}

function classKey(local) {
  return local.map(([x, y]) => `${Math.round(x * 20)},${Math.round(y * 20)}`).sort().join(';')
}

function optionsKey(o, s) {
  return [s.toFixed(6), o.width, o.breaks, o.frame ? 1 : 0, o.symmetric ? 1 : 0, o.vary ? 1 : 0, o.seed].join('|')
}

// Corners of the cell square centred on p (half side h) in lattice axes u, w.
function square(p, ux, uy, h) {
  const wx = -uy, wy = ux
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
    [p[0] + (a * ux + b * wx) * h, p[1] + (a * uy + b * wy) * h])
}

function insideSquare(q, sq) {
  // sq is convex; q is inside when it is left of every edge (or right of all).
  let sgn = 0
  for (let i = 0; i < 4; i++) {
    const a = sq[i], b = sq[(i + 1) % 4]
    const c = (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])
    if (Math.abs(c) < 1e-9) return false
    const sc = Math.sign(c)
    if (sgn && sc !== sgn) return false
    sgn = sc
  }
  return true
}

// Joins polylines whose ends coincide into longer runs (closed loops end
// where they start), so a stroke has no butt-cap seams at the joins.
function chainRuns(lines, tol) {
  const key = p => `${Math.round(p[0] / tol)},${Math.round(p[1] / tol)}`
  const ends = new Map()
  const add = (k, v) => { if (!ends.has(k)) ends.set(k, []); ends.get(k).push(v) }
  lines.forEach((l, i) => { add(key(l[0]), [i, 0]); add(key(l[l.length - 1]), [i, 1]) })
  const used = new Array(lines.length).fill(false)
  const other = (k, i) => (ends.get(k) ?? []).find(([j]) => j !== i && !used[j])
  const out = []
  for (let i = 0; i < lines.length; i++) {
    if (used[i]) continue
    used[i] = true
    let run = lines[i].slice()
    for (let dir = 0; dir < 2; dir++) {
      for (;;) {
        const k = key(run[run.length - 1])
        const nb = other(k, -1)
        if (!nb) break
        const [j, end] = nb
        used[j] = true
        const l = end === 0 ? lines[j] : lines[j].slice().reverse()
        run = run.concat(l.slice(1))
      }
      run.reverse()
    }
    out.push(run)
  }
  return out
}

// ── Per-tile geometry ───────────────────────────────────────────────────────

let classCache = { key: '', lattices: new Map(), knots: new Map() }
const tileCache = new WeakMap()

function buildKnot(lat, local, o, s, knotKey) {
  const f = s / NORM
  const cells = [...lat.cells.values()]
  if (!cells.length) return { runs: [], edges: [], cut: () => [], centre: () => [] }
  const toN = p => [p[0] / f, p[1] / f]
  const cellShapes = cells.map(c => [square(toN(c.p), lat.ux, lat.uy, NORM / 2)])

  // Breaks: interior cell edges, chosen per symmetry orbit of the edge midpoint.
  const breaks = new Set()
  const group = o.symmetric ? lat.group : []
  const maps = group   // maps on lattice coordinates (kufic.js)
  for (const c of cells) {
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      if (!lat.cells.has(`${c.i + di},${c.j + dj}`)) continue
      const m = [c.i + lat.ox + di / 2, c.j + lat.oy + dj / 2]
      const orbit = [m, ...maps.map(t => t(m))].map(([a, b]) => `${Math.round(a * 2)},${Math.round(b * 2)}`).sort()
      if (hashString01(`${knotKey}|${orbit[0]}`, o.seed) >= o.breaks) continue
      const q = lat.cells.get(`${c.i + di},${c.j + dj}`).p
      const mid = toN([(c.p[0] + q[0]) / 2, (c.p[1] + q[1]) / 2])
      breaks.add(edgeKey(mid, mid))
    }
  }

  const back = p => [p[0] * f, p[1] * f]
  const base = { theta: THETA, width: o.width, breaks }
  // Ribbon centrelines, stopping GAP short of the over ribbon, chained into runs.
  const runs = chainRuns(getCelticPolylines(cellShapes, { ...base, ribbon: false, gap: o.width / 2 + GAP }), 1e-3)
    .map(l => l.map(back))
  // The two boundary lines of every ribbon piece, trimmed to match.
  const edges = getCelticPolylines(cellShapes, { ...base, ribbon: true, gap: GAP }).map(l => l.map(back))
  const cut = () => getCelticPolylines(cellShapes, { ...base, ribbon: true, gap: 0 }).map(l => l.map(back))
  const centre = () => getCelticPolylines(cellShapes, { ...base, ribbon: false, gap: 0 }).map(l => l.map(back))
  return { runs, edges, cut, centre }
}

function buildTile(vertices, o, s, clear = 0) {
  const c = vertexCentroid(vertices)
  const local = vertices.map(([x, y]) => [x - c[0], y - c[1]])
  // `clear`: how far a band above reaches in over a Centres face (adapters.js).
  const fr = (o.frame ? 0.25 * s : 0) + clear
  const ck = clear ? `${classKey(local)}|${clear.toFixed(3)}` : classKey(local)
  let lat = classCache.lattices.get(ck)
  if (!lat) {
    const keep = (p, ux, uy) => {
      const sq = square(p, ux, uy, s / 2)
      if (!sq.every(q => pointInTile(q, local) && distToEdges(q, local) >= fr - 1e-9)) return false
      return !local.some(q => insideSquare(q, sq))   // a reflex corner poking in
    }
    lat = chooseLattice(local, s, s / 2 + fr, o.symmetric, keep)
    classCache.lattices.set(ck, lat)
  }
  const knotKey = o.vary ? `${ck}@${Math.round(c[0] * 2)},${Math.round(c[1] * 2)}` : ck
  let knot = classCache.knots.get(knotKey)
  if (!knot) { knot = buildKnot(lat, local, o, s, knotKey); classCache.knots.set(knotKey, knot) }
  const tr = ([x, y]) => [x + c[0], y + c[1]]
  return {
    verts: vertices, s,
    runs: knot.runs.map(l => l.map(tr)),
    edges: knot.edges.map(l => l.map(tr)),
    cut: () => knot.cut().map(l => l.map(tr)),
    centre: () => knot.centre().map(l => l.map(tr)),
  }
}

function withDefaults(o) {
  return { ...KNOT_DEFAULTS, ...Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) }
}

// Geometry for every tile: { verts, shape, s, runs, edges, cut() }.
export function getKnotGeometry(shapes, opts) {
  const o = withDefaults(opts)
  const s = referenceEdgeLength(shapes) / Math.max(1, o.k)
  const key = optionsKey(o, s)
  if (classCache.key !== key) classCache = { key, lattices: new Map(), knots: new Map() }
  const out = []
  for (const shape of shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    let g = tileCache.get(shape)
    if (!g || g.key !== key) { g = { key, geom: buildTile(v, o, s, shape[1]?.clear ?? 0) }; tileCache.set(shape, g) }
    out.push({ ...g.geom, shape })
  }
  return out
}

// Ground colour: dark navy, or each tile's own palette colour.
function groundFor(opts) {
  return opts.ground === 'tiles' ? shape => tileFill(shape, 1) : () => KNOT_GROUND
}

// Paint ops, shared by the legacy draw path and the layer engine: the ground
// in every tile, the optional border, the gold ribbons, then their outlines.
export function knotPaint(shapes, opts) {
  const o = withDefaults(opts)
  const geom = getKnotGeometry(shapes, o)
  if (!geom.length) return []
  const s = geom[0].s
  const grounds = new Map()
  const groundOf = groundFor(o)
  for (const g of geom) {
    const col = groundOf(g.shape)
    if (!grounds.has(col)) grounds.set(col, [])
    grounds.get(col).push(loop(g.verts))
  }
  const ops = [...grounds].map(([col, paths]) => fillOp(paths, { color: col, exportColor: col }, { group: 'knot-ground', z: Z_GROUND }))
  const gold = { color: KNOT_INK, exportColor: KNOT_INK }
  if (o.border) {
    ops.push(strokeOp(geom.map(g => loop(g.verts)), { ...gold, width: BORDER * s, join: 'miter', miterLimit: 10 },
      { group: 'knot-border', z: Z_GROUND }))
  }
  const w = o.width * s
  ops.push(strokeOp(geom.flatMap(g => g.runs.map(polyline)), { ...gold, width: w, join: 'round' }, { group: 'knot-ribbon', z: Z_RIBBON }))
  ops.push(strokeOp(geom.flatMap(g => g.edges.map(polyline)),
    { color: KNOT_OUTLINE, exportColor: KNOT_OUTLINE, width: OUTLINE * s, cap: 'round', join: 'round' },
    { group: 'knot-outline' }))
  return ops
}

export function drawKnot(ctx, shapes, opts, scale = 1) {
  renderCanvas(ctx, knotPaint(shapes, opts), scale)
}

export function getKnotSVG(shapes, opts, scale = 1) {
  return '\n' + renderSVG(knotPaint(shapes, opts), scale)
}

// Cell size: the knot's unit, also the unit of the cut-paper strand width.
export function knotCellSize(shapes, opts) {
  return referenceEdgeLength(shapes) / Math.max(1, withDefaults(opts).k)
}

// What cut paper cuts: both boundary lines of every ribbon (woven with zero
// gap, so under ribbons stop on the over ribbon's outline) plus the tile
// outlines. With Frame off the outer loops come close enough to the outline
// to join it.
export function getKnotCutLines(shapes, opts) {
  const lines = []
  for (const g of getKnotGeometry(shapes, opts)) {
    lines.push(...g.cut(), [...g.verts, g.verts[0]])
  }
  return lines
}

// Band spines for the layer engine's Bands output: the ribbon runs, which
// stop (width/2 + GAP)·s from the over ribbon's centreline.
export function getKnotBandSpines(shapes, opts) {
  return getKnotGeometry(shapes, opts).flatMap(g => g.runs)
}

export const KNOT_STOP = GAP

// Un-gapped centrelines of the knots, for face extraction in the layer engine.
export function getKnotCentrelines(shapes, opts) {
  return getKnotGeometry(shapes, opts).flatMap(g => g.centre())
}
