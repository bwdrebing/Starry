// Square-Kufic labyrinth motif.
//
// Every tile is filled with ink and a maze of ground-coloured corridors is
// carved into it. Kufic only reads right when the corridors and the ink bands
// between them keep one width, so the lattice is never warped: each tile gets
// undistorted square cells of one size for the whole tiling (reference edge
// length ÷ cells per edge), packed into the tile and clipped to an inset of it
// so a solid ink frame remains.
//
//   • Lattice choice — per tile class (tiles congruent by translation), every
//     edge direction (mod 90°) and four half-cell offsets are tried, and the
//     one keeping the most cells wins. With Symmetric on, lattices whose cell
//     set is mirror- or half-turn-symmetric about the tile centre are
//     preferred (never quarter turns: those make swastikas).
//   • Maze — seeded depth-first carve with a straightness bias, so corridors
//     run in long straight strokes like Kufic letters. Symmetric mazes carve
//     whole orbits at once; the corridors always form a forest, so the ink
//     stays in one piece.
//   • Drawing — corridors are stroked at half a cell (square caps, mitred
//     corners), so corridor and ink band are both s/2 wide.
//   • Frame — on: cells stay 0.75 s inside the edge, leaving a frame of s/2
//     per tile (a double band where two tiles meet). Off: cells stay 0.5 s
//     inside, so the band across a shared edge is s/2, like every other band.
//
// Repeat mode stamps one glyph per tile class (cached); Vary gives every tile
// its own maze. Global lattice uses one axis-aligned lattice for the whole
// patch, so corridors in neighbouring tiles line up.

import { referenceEdgeLength } from './hankin.js'
import { buildCutRegion } from './cutPaper.js'
import { tileFill } from './palette.js'

export const KUFIC_INK = '#e3bd5f'
export const KUFIC_GROUND = '#1b2248'
export const KUFIC_OUTLINE = '#000'

// Width of the tile outline in world units: a hairline-ish line (a twelfth of
// a cell) or a band of `outlineWidth` cells centred on every tile edge.
function outlineWidth(o, s) {
  if (o.outline === 'line') return s / 12
  if (o.outline === 'band') return (o.outlineWidth ?? 0.5) * s
  return 0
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

// ── Polygon helpers ─────────────────────────────────────────────────────────

function signedArea(v) {
  let a = 0
  for (let i = 0; i < v.length; i++) {
    const p = v[i], q = v[(i + 1) % v.length]
    a += p[0] * q[1] - q[0] * p[1]
  }
  return a / 2
}

function inside([x, y], v) {
  let c = false
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const [xi, yi] = v[i], [xj, yj] = v[j]
    if ((yi > y) !== (yj > y) && x < xi + (y - yi) * (xj - xi) / (yj - yi)) c = !c
  }
  return c
}

function distToEdges([x, y], v) {
  let best = Infinity
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length]
    const ex = b[0] - a[0], ey = b[1] - a[1]
    const L2 = ex * ex + ey * ey
    let t = L2 ? ((x - a[0]) * ex + (y - a[1]) * ey) / L2 : 0
    t = Math.max(0, Math.min(1, t))
    const d = Math.hypot(x - a[0] - t * ex, y - a[1] - t * ey)
    if (d < best) best = d
  }
  return best
}

// Mitred inward offset of a simple polygon by d (works for reflex and flat
// corners; only used as a clip, so slight self-overlap in thin tiles is harmless).
function insetPolygon(v, d) {
  const n = v.length
  const sgn = signedArea(v) > 0 ? 1 : -1
  const out = []
  for (let i = 0; i < n; i++) {
    const p = v[(i - 1 + n) % n], a = v[i], q = v[(i + 1) % n]
    const n1 = inwardNormal(p, a, sgn), n2 = inwardNormal(a, q, sgn)
    let bx = n1[0] + n2[0], by = n1[1] + n2[1]
    const bl = Math.hypot(bx, by)
    if (bl < 1e-9) { out.push([a[0] + n1[0] * d, a[1] + n1[1] * d]); continue }
    bx /= bl; by /= bl
    const c = bx * n1[0] + by * n1[1]           // cos of half the turn
    const m = d / Math.max(c, 0.2)               // mitre length, limited
    out.push([a[0] + bx * m, a[1] + by * m])
  }
  return out
}

function inwardNormal(a, b, sgn) {
  const ex = b[0] - a[0], ey = b[1] - a[1]
  const L = Math.hypot(ex, ey) || 1
  // For a CCW polygon (positive area, y-down canvas: visually CW) the interior
  // lies to the left of each edge: (-ey, ex).
  return sgn > 0 ? [-ey / L, ex / L] : [ey / L, -ex / L]
}

// ── Lattice choice ──────────────────────────────────────────────────────────

const OFFSETS = [[0, 0], [0.5, 0.5], [0.5, 0], [0, 0.5]]

function latticeCells(local, s, margin, ux, uy, ox, oy, R) {
  const wx = -uy, wy = ux
  const cells = new Map()
  for (let i = -R; i <= R; i++) {
    for (let j = -R; j <= R; j++) {
      const a = (i + ox) * s, b = (j + oy) * s
      const p = [a * ux + b * wx, a * uy + b * wy]
      if (!inside(p, local) || distToEdges(p, local) < margin) continue
      cells.set(`${i},${j}`, { i, j, p })
    }
  }
  return cells
}

// Symmetry groups tried for Symmetric mazes, as maps on lattice coordinates
// (a, b) = (i + ox, j + oy) about the tile centre. Quarter turns are left out
// on purpose: a 4-fold rotationally symmetric maze on a small grid is a
// swastika. The mirror groups are achiral and the half turn gives S-shapes.
const R180 = ([a, b]) => [-a, -b]
const MX = ([a, b]) => [-a, b]
const MY = ([a, b]) => [a, -b]
const GROUPS = [[R180, MX, MY], [R180], [MX], [MY]]

function cellAt(cells, [a, b], ox, oy) {
  const i = a - ox, j = b - oy
  if (Math.abs(i - Math.round(i)) > 1e-6 || Math.abs(j - Math.round(j)) > 1e-6) return null
  const k = `${Math.round(i)},${Math.round(j)}`
  return cells.has(k) ? k : null
}

// Largest group (non-identity elements) leaving the cell set invariant.
function symmetryGroup(cells, ox, oy) {
  for (const g of GROUPS) {
    let ok = true
    for (const { i, j } of cells.values()) {
      if (g.some(t => !cellAt(cells, t([i + ox, j + oy]), ox, oy))) { ok = false; break }
    }
    if (ok) return g
  }
  return []
}

function chooseLattice(local, s, margin, symmetric) {
  let R = 2
  for (const [x, y] of local) R = Math.max(R, Math.ceil(Math.hypot(x, y) / s) + 2)
  const dirs = []
  for (let e = 0; e < local.length; e++) {
    const a = local[e], b = local[(e + 1) % local.length]
    let ang = Math.atan2(b[1] - a[1], b[0] - a[0])
    ang = ((ang % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2)
    if (ang > Math.PI / 2 - 1e-7) ang = 0
    if (!dirs.some(d => Math.abs(d - ang) < 1e-6)) dirs.push(ang)
  }
  let best = null
  for (const ang of dirs) {
    const ux = Math.cos(ang), uy = Math.sin(ang)
    for (const [ox, oy] of OFFSETS) {
      const cells = latticeCells(local, s, margin, ux, uy, ox, oy, R)
      const group = symmetric ? symmetryGroup(cells, ox, oy) : []
      // Symmetric: a symmetric lattice beats an asymmetric one unless it
      // loses more than about 15 % of the cells per group element.
      const score = cells.size * (1 + 0.15 * group.length)
      if (!best || score > best.score + 1e-9) best = { score, cells, ux, uy, ox, oy, group }
    }
  }
  return best
}

// ── Maze ────────────────────────────────────────────────────────────────────

const STEPS = [[1, 0], [0, 1], [-1, 0], [0, -1]]

function neighbours(cells, c) {
  const out = []
  for (const [di, dj] of STEPS) {
    const k = `${c.i + di},${c.j + dj}`
    if (cells.has(k)) out.push([k, di, dj])
  }
  return out
}

// Depth-first carve. Returns edges as [keyA, keyB] pairs. A symmetric carve
// copies each edge to its images under the group; a union-find keeps the
// result a forest even where symmetry would close a loop, so the ink between
// corridors stays in one piece (cut paper relies on this).
function carve(cells, rnd, straight, group, ox, oy) {
  const edges = []
  const seen = new Set()
  const img = (key, t) => {
    const c = cells.get(key)
    return cellAt(cells, t([c.i + ox, c.j + oy]), ox, oy) ?? key
  }
  const orbit = key => [key, ...group.map(t => img(key, t))]
  const parent = new Map()
  for (const k of cells.keys()) parent.set(k, k)
  const find = k => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k) } return k }
  const link = (a, b) => {
    const ra = find(a), rb = find(b)
    if (ra === rb) return
    parent.set(ra, rb); edges.push([a, b])
  }
  const addOrbit = (a, b) => { link(a, b); for (const t of group) link(img(a, t), img(b, t)) }

  const keys = [...cells.keys()].sort()
  // Symmetric mazes grow from the centre-most cell.
  const centreFirst = keys.slice().sort((p, q) => {
    const a = cells.get(p).p, b = cells.get(q).p
    return (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]) || (p < q ? -1 : 1)
  })
  const starts = group.length ? centreFirst : [keys[Math.floor(rnd() * keys.length)], ...keys]
  for (const startKey of starts) {
    if (seen.has(startKey)) continue
    for (const k of orbit(startKey)) seen.add(k)
    const stack = [[startKey, null]]
    while (stack.length) {
      const [key, dir] = stack[stack.length - 1]
      const c = cells.get(key)
      const nb = neighbours(cells, c).filter(([k]) => !seen.has(k))
      if (!nb.length) { stack.pop(); continue }
      let pick = null
      if (dir && rnd() < straight) pick = nb.find(([, di, dj]) => di === dir[0] && dj === dir[1])
      if (!pick) pick = nb[Math.floor(rnd() * nb.length)]
      const [nk, di, dj] = pick
      for (const k of orbit(nk)) seen.add(k)
      addOrbit(key, nk)
      stack.push([nk, [di, dj]])
    }
  }
  if (group.length) {
    // Starting off-centre leaves mirrored copies of one tree: join them with
    // the edges nearest the centre (self-symmetric ones first, as they are).
    const cand = []
    for (const [k, c] of cells) {
      for (const [nk] of neighbours(cells, c)) {
        if (k < nk && find(k) !== find(nk)) {
          const q = cells.get(nk).p
          cand.push([(c.p[0] + q[0]) ** 2 + (c.p[1] + q[1]) ** 2, k, nk])
        }
      }
    }
    cand.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1))
    for (const [, k, nk] of cand) if (find(k) !== find(nk)) addOrbit(k, nk)
  }
  return edges
}

// Chains tree/graph edges into polylines through degree-2 cells. Each line
// records whether its ends are dead ends (for square caps in cut paper).
function chain(cells, edges) {
  const adj = new Map()
  for (const k of cells.keys()) adj.set(k, [])
  for (const [a, b] of edges) { adj.get(a).push(b); adj.get(b).push(a) }
  const used = new Set()
  const eid = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`
  const lines = []
  const walk = (start, next) => {
    const keys = [start, next]
    used.add(eid(start, next))
    let prev = start, cur = next
    while (adj.get(cur).length === 2) {
      const nxt = adj.get(cur)[0] === prev ? adj.get(cur)[1] : adj.get(cur)[0]
      if (used.has(eid(cur, nxt))) break
      used.add(eid(cur, nxt))
      keys.push(nxt); prev = cur; cur = nxt
    }
    lines.push(keys)
  }
  const order = [...cells.keys()].sort()
  for (const k of order) {
    if (adj.get(k).length === 2) continue
    for (const n of adj.get(k)) if (!used.has(eid(k, n))) walk(k, n)
  }
  for (const k of order) for (const n of adj.get(k)) if (!used.has(eid(k, n))) walk(k, n)   // pure cycles
  for (const k of order) if (adj.get(k).length === 0) lines.push([k])                    // lone cells
  return lines.map(keys => {
    const pts = simplify(keys.map(k => cells.get(k).p))
    const closed = keys.length > 2 && keys[0] === keys[keys.length - 1]
    return {
      pts,
      deadEnds: [adj.get(keys[0]).length <= 1 && !closed, adj.get(keys[keys.length - 1]).length <= 1 && !closed],
    }
  })
}

// Drops collinear interior points.
function simplify(pts) {
  if (pts.length < 3) return pts
  const out = [pts[0]]
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1], b = pts[i], c = pts[i + 1]
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (Math.abs(cr) > 1e-6 * (Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]) + 1)) out.push(b)
  }
  out.push(pts[pts.length - 1])
  return out
}

// ── Per-tile geometry ───────────────────────────────────────────────────────

function vertexCentroid(v) {
  let x = 0, y = 0
  for (const p of v) { x += p[0]; y += p[1] }
  return [x / v.length, y / v.length]
}

// Translation-invariant key: tiles that are translates share a class.
function classKey(local) {
  return local.map(([x, y]) => `${Math.round(x * 20)},${Math.round(y * 20)}`).sort().join(';')
}

// opts: { k, frame, symmetric, straight, seed, vary, global }
function optionsKey(o, s) {
  return [s.toFixed(6), o.frame ? 1 : 0, o.symmetric ? 1 : 0, o.straight, o.seed, o.vary ? 1 : 0, o.global ? 1 : 0].join('|')
}

let classCache = { key: '', lattices: new Map(), mazes: new Map() }
const tileCache = new WeakMap()

function buildTile(vertices, o, s) {
  const c = vertexCentroid(vertices)
  const local = vertices.map(([x, y]) => [x - c[0], y - c[1]])
  const margin = (o.frame ? 0.75 : 0.5) * s
  const clipInset = (o.frame ? 0.5 : 0.25) * s
  const ck = classKey(local)

  let lat
  if (o.global) {
    // Axis-aligned world lattice with a cell centred on the origin: express it
    // in tile-local coordinates through the offset of the centroid.
    const fx = c[0] / s, fy = c[1] / s
    const ox = Math.round(fx) - fx, oy = Math.round(fy) - fy
    let R = 2
    for (const [x, y] of local) R = Math.max(R, Math.ceil(Math.hypot(x, y) / s) + 2)
    lat = { cells: latticeCells(local, s, margin, 1, 0, ox, oy, R), ux: 1, uy: 0, ox, oy, group: [] }
  } else {
    lat = classCache.lattices.get(ck)
    if (!lat) { lat = chooseLattice(local, s, margin, o.symmetric); classCache.lattices.set(ck, lat) }
  }

  let maze
  const perTile = o.vary || o.global
  const mazeKey = perTile ? `${ck}@${Math.round(c[0] * 2)},${Math.round(c[1] * 2)}` : ck
  maze = classCache.mazes.get(mazeKey)
  if (!maze) {
    const rnd = mulberry32(hashString(`${o.seed}|${mazeKey}`))
    const edges = lat.cells.size ? carve(lat.cells, rnd, o.straight, o.symmetric ? lat.group : [], lat.ox, lat.oy) : []
    maze = { lines: lat.cells.size ? chain(lat.cells, edges) : [] }
    classCache.mazes.set(mazeKey, maze)
  }

  const tr = ([x, y]) => [x + c[0], y + c[1]]
  return {
    verts: vertices,
    s,
    u: [lat.ux, lat.uy],
    lines: maze.lines.map(l => ({ pts: l.pts.map(tr), deadEnds: l.deadEnds })),
    clip: maze.lines.length ? insetPolygon(local, clipInset).map(tr) : null,
  }
}

// Geometry for every tile: { verts, shape, s, u, lines: [{ pts, deadEnds }], clip }.
export function getKuficGeometry(shapes, opts) {
  const refLen = referenceEdgeLength(shapes)
  const s = refLen / Math.max(1, opts.k)
  const key = optionsKey(opts, s)
  if (classCache.key !== key) classCache = { key, lattices: new Map(), mazes: new Map() }
  const out = []
  for (const shape of shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    let g = tileCache.get(shape)
    if (!g || g.key !== key) {
      g = { key, geom: buildTile(v, opts, s) }
      tileCache.set(shape, g)
    }
    out.push({ ...g.geom, shape })
  }
  return out
}

// Square marker for a lone cell (no corridor neighbours), side s/2.
function cellSquare(p, u, s) {
  const h = s / 4, w = [-u[1], u[0]]
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
    [p[0] + (a * u[0] + b * w[0]) * h, p[1] + (a * u[1] + b * w[1]) * h])
}

function addPoly(path, pts) {
  path.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1])
  path.closePath()
}

// Draws the motif: ink-filled tiles, then corridors stroked in the ground
// colour, clipped to each tile's inset. inkFor(shape) picks the ink colour.
export function drawKufic(ctx, shapes, opts, inkFor = () => KUFIC_INK) {
  const geom = getKuficGeometry(shapes, opts)
  if (!geom.length) return
  const inks = new Map()
  for (const g of geom) {
    const col = inkFor(g.shape)
    if (!inks.has(col)) inks.set(col, new Path2D())
    addPoly(inks.get(col), g.verts)
  }
  ctx.save()
  for (const [col, path] of inks) { ctx.fillStyle = col; ctx.fill(path) }
  const clip = new Path2D(), lines = new Path2D(), dots = new Path2D()
  let any = false
  for (const g of geom) {
    if (!g.clip) continue
    any = true
    addPoly(clip, g.clip)
    for (const { pts } of g.lines) {
      if (pts.length === 1) { addPoly(dots, cellSquare(pts[0], g.u, g.s)); continue }
      lines.moveTo(pts[0][0], pts[0][1])
      for (let i = 1; i < pts.length; i++) lines.lineTo(pts[i][0], pts[i][1])
    }
  }
  if (any) {
    ctx.clip(clip)
    ctx.strokeStyle = KUFIC_GROUND
    ctx.fillStyle = KUFIC_GROUND
    ctx.lineWidth = geom[0].s / 2
    ctx.lineCap = 'square'
    ctx.lineJoin = 'miter'
    ctx.miterLimit = 4
    ctx.stroke(lines)
    ctx.fill(dots)
  }
  ctx.restore()
  const ow = outlineWidth(opts, geom[0].s)
  if (ow > 0) {
    const edges = new Path2D()
    for (const g of geom) addPoly(edges, g.verts)
    ctx.save()
    ctx.strokeStyle = KUFIC_OUTLINE
    ctx.lineWidth = ow
    ctx.lineJoin = 'miter'
    ctx.miterLimit = 10
    ctx.stroke(edges)
    ctx.restore()
  }
}

const f = n => n.toFixed(3)
const polyD = pts => 'M' + pts.map(p => `${f(p[0])},${f(p[1])}`).join('L') + 'Z'

// SVG fragment: ink paths, then clipped corridors.
export function getKuficSVG(shapes, opts, inkFor = () => KUFIC_INK) {
  const geom = getKuficGeometry(shapes, opts)
  if (!geom.length) return ''
  const inks = new Map()
  for (const g of geom) {
    const col = inkFor(g.shape)
    inks.set(col, (inks.get(col) ?? '') + polyD(g.verts))
  }
  let clip = '', lines = '', dots = ''
  for (const g of geom) {
    if (!g.clip) continue
    clip += polyD(g.clip)
    for (const { pts } of g.lines) {
      if (pts.length === 1) dots += polyD(cellSquare(pts[0], g.u, g.s))
      else lines += 'M' + pts.map(p => `${f(p[0])},${f(p[1])}`).join('L')
    }
  }
  const s = geom[0].s
  return `
  <defs><clipPath id="kufic-clip"><path d="${clip}"/></clipPath></defs>
  <g id="kufic-ink" stroke="none">
${[...inks].map(([col, d]) => `    <path fill="${col}" d="${d}"/>`).join('\n')}
  </g>
  <g id="kufic-corridors" clip-path="url(#kufic-clip)">
    <path fill="none" stroke="${KUFIC_GROUND}" stroke-width="${f(s / 2)}" stroke-linecap="square" stroke-linejoin="miter" d="${lines}"/>
    <path fill="${KUFIC_GROUND}" stroke="none" d="${dots}"/>
  </g>${outlineWidth(opts, s) > 0 ? `
  <path id="kufic-outline" fill="none" stroke="${KUFIC_OUTLINE}" stroke-width="${f(outlineWidth(opts, s))}" stroke-linejoin="miter" stroke-miterlimit="10" d="${geom.map(g => polyD(g.verts)).join('')}"/>` : ''}`
}

// Cut paper: the ink is the paper. Returns { tiles, corridors, dots, s } for
// the canvas to turn into contours: tile outlines, the corridor centrelines
// (dead ends pushed out by s/4 to mimic square caps) and lone-cell squares.
export function getKuficCutInput(shapes, opts) {
  const geom = getKuficGeometry(shapes, opts)
  const tiles = [], corridors = [], dots = []
  let s = 0
  for (const g of geom) {
    tiles.push(g.verts)
    s = g.s
    for (const { pts, deadEnds } of g.lines) {
      if (pts.length === 1) { dots.push(cellSquare(pts[0], g.u, g.s)); continue }
      const p = pts.map(q => [q[0], q[1]])
      const ext = (i, j) => {
        const dx = p[i][0] - p[j][0], dy = p[i][1] - p[j][1], L = Math.hypot(dx, dy) || 1
        p[i] = [p[i][0] + dx / L * g.s / 4, p[i][1] + dy / L * g.s / 4]
      }
      if (deadEnds[0]) ext(0, 1)
      if (deadEnds[1]) ext(p.length - 1, p.length - 2)
      corridors.push(p)
    }
  }
  return { tiles, corridors, dots, s }
}

// Kufic ink colour: gold, or each tile's own palette colour.
export function kuficInkFor(opts) {
  return opts.ink === 'tiles' ? shape => tileFill(shape, 0.9) : () => KUFIC_INK
}

// Cut-paper contours: the ink is the paper. Tile outlines all take the
// winding of the corridor outlines; reversed corridor outlines and lone-cell
// squares cut the holes (nonzero rule).
export function getKuficCutContours(shapes, opts) {
  const { tiles, corridors, dots, s } = getKuficCutInput(shapes, opts)
  if (!tiles.length) return []
  const area = c => { let a = 0; for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; a += p[0] * q[1] - q[0] * p[1] } return a / 2 }
  const holes = corridors.length ? buildCutRegion(corridors, s / 4, { eps: s * 1e-4 }) : []
  let sign = -1, best = 0
  for (const c of holes) { const a = area(c); if (Math.abs(a) > best) { best = Math.abs(a); sign = Math.sign(a) } }
  const orient = (c, sg) => Math.sign(area(c)) === sg ? c : c.slice().reverse()
  return [
    ...tiles.map(t => orient(t, sign)),
    ...holes.map(c => c.slice().reverse()),
    ...dots.map(d => orient(d, -sign)),
  ]
}
