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
import { fillOp, strokeOp, loop, polyline, renderCanvas, renderSVG } from './layers/paint.js'
import { writeScript } from './kuficScript.js'

export const KUFIC_INK = '#e3bd5f'
export const KUFIC_GROUND = '#1b2248'
export const KUFIC_OUTLINE = '#000'
export const KUFIC_DOT = '#c8402f'

// Paint order in the layer graph (see engine.js): the ink and ground fills go
// under face fills (−1) and bevels (−0.5), the strokes / corridors over the
// fills, the outline on top. The default stack sets z 0 on the whole entry,
// which keeps the legacy order.
const Z_FILL = -2, Z_STROKE = -0.75, Z_OUTLINE = 0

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

function latticeCells(local, s, margin, ux, uy, ox, oy, R, keep = null) {
  const wx = -uy, wy = ux
  const cells = new Map()
  for (let i = -R; i <= R; i++) {
    for (let j = -R; j <= R; j++) {
      const a = (i + ox) * s, b = (j + oy) * s
      const p = [a * ux + b * wx, a * uy + b * wy]
      if (!inside(p, local) || distToEdges(p, local) < margin) continue
      if (keep && !keep(p, ux, uy)) continue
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

export { inside as pointInTile, distToEdges }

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

// Also used by the knotwork fill (knotFill.js), which passes `keep` to accept
// only cells whose whole square lies inside the tile.
export function chooseLattice(local, s, margin, symmetric, keep = null) {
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
      const cells = latticeCells(local, s, margin, ux, uy, ox, oy, R, keep)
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

// opts: { k, frame, symmetric, straight, seed, vary, global, style, dots, words }
// style 'maze' (default) carves corridors; 'script' writes letter-like glyphs
// (kuficScript.js) in ink on a ground fill.
function optionsKey(o, s) {
  return [s.toFixed(6), o.frame ? 1 : 0, o.symmetric ? 1 : 0, o.straight, o.seed, o.vary ? 1 : 0, o.global ? 1 : 0,
    o.style === 'script' ? 's' : 'm', o.dots ?? 'ink', o.words === false ? 0 : 1, o.rows === false ? 0 : 1, o.big === false ? 0 : 1, o.join ? 1 : 0].join('|')
}

const isScript = o => o.style === 'script'

// Script margins: the outer ring of cells is the baseline. Frame off puts it
// half a cell in (its ink a quarter cell from the edge, so two tiles' baselines
// are half a cell apart); Frame on leaves room for a half-cell ink frame and a
// half-cell gap inside it.
function cellMargin(o) {
  if (isScript(o)) return (o.frame ? 1.25 : 0.5)
  return o.frame ? 0.75 : 0.5
}

let classCache = { key: '', lattices: new Map(), mazes: new Map() }
const tileCache = new WeakMap()

function buildTile(vertices, o, s) {
  const c = vertexCentroid(vertices)
  const local = vertices.map(([x, y]) => [x - c[0], y - c[1]])
  const margin = cellMargin(o) * s
  const clipInset = (isScript(o) ? (o.frame ? 0.5 : 0) : (o.frame ? 0.5 : 0.25)) * s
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
    const group = o.symmetric ? lat.group : []
    let edges = [], ties = [], dots = [], big = null, strokeCells = lat.cells, groundNet = null, counters = null, bigLinks = []
    if (lat.cells.size && isScript(o)) {
      const w = writeScript(lat.cells, rnd, {
        group, ox: lat.ox, oy: lat.oy, straight: o.straight,
        dots: o.dots !== 'off', words: o.words !== false, ties: !!o.frame,
        rows: o.rows !== false, big: o.big !== false, join: !!o.join,
      })
      edges = w.edges; ties = w.ties
      bigLinks = w.bigLinks.map(([a, b]) => [lat.cells.get(a).p, lat.cells.get(b).p])
      const skip = new Set([...w.dotKeys, ...(w.big ? w.big.blocks.flat() : [])])
      strokeCells = new Map([...lat.cells].filter(([k]) => !skip.has(k)))
      dots = [...w.dotKeys].map(k => lat.cells.get(k).p)
      if (w.big) big = bigShapes(w.big, lat.cells, [lat.ux, lat.uy], s)
      // Cut paper and the graph's Centres only: built when first asked for.
      const cellsRef = lat.cells, u = [lat.ux, lat.uy]
      groundNet = lazy(() => scriptGround(cellsRef, [...edges, ...w.bigLinks], w.big, w.ties, u, s, w.dotKeys))
      counters = lazy(() => counterLoops(cellsRef, edges, w.base))
    } else if (lat.cells.size) {
      edges = carve(lat.cells, rnd, o.straight, group, lat.ox, lat.oy)
    }
    maze = {
      dots, big, groundNet, counters, bigLinks,
      lines: strokeCells.size ? chain(strokeCells, edges) : [],
      ties: ties.map(({ key, dir: [di, dj] }) => {
        const p = lat.cells.get(key).p
        const u = [di * lat.ux - dj * lat.uy, di * lat.uy + dj * lat.ux]
        return [p, [p[0] + u[0] * s / 2, p[1] + u[1] * s / 2]]
      }),
    }
    classCache.mazes.set(mazeKey, maze)
  }

  const tr = ([x, y]) => [x + c[0], y + c[1]]
  return {
    verts: vertices,
    s,
    u: [lat.ux, lat.uy],
    lines: maze.lines.map(l => ({ pts: l.pts.map(tr), deadEnds: l.deadEnds })),
    ties: [...maze.ties, ...(maze.bigLinks ?? [])].map(l => l.map(tr)),
    dots: (maze.dots ?? []).map(tr),
    ground: maze.groundNet ? lazy(() => { const n = maze.groundNet(); return { segs: n.segs.map(l => l.map(tr)), holes: n.holes.map(q => q.map(tr)) } }) : null,
    convex: isConvex(vertices),
    counters: maze.counters ? lazy(() => maze.counters().map(l => l.map(tr))) : () => [],
    big: maze.big ? { ink: maze.big.ink.map(q => q.map(tr)), dots: maze.big.dots.map(q => q.map(tr)) } : null,
    clip: maze.lines.length ? insetPolygon(local, clipInset).map(tr) : null,
    groundRuns: isScript(o) ? groundRuns(lat.cells).map(r => r.map(tr)) : null,
  }
}

// Script ground as a network for cut paper: every cell side that no stroke,
// tie or big-letter block crosses is a ground centreline (half a cell wide),
// sides with no cell beyond them make the moat. Ends where a side meets no
// other ground side are pushed out a quarter cell (square caps), and the
// middle of every 2 × 2 counter is a half-cell square hole.
function scriptGround(cells, edges, big, ties, u, s, dotKeys = new Set()) {
  const w = [-u[1], u[0]]
  const joined = new Set(edges.map(([a, b]) => a < b ? `${a}|${b}` : `${b}|${a}`))
  for (const { key, dir } of ties) joined.add(`${key}|out${dir[0]},${dir[1]}`)
  const blockOf = new Map()
  if (big) {
    big.blocks.forEach((b, i) => { for (const k of b) blockOf.set(k, i) })
    for (const [a, b] of big.joins) joined.add(`B${Math.min(a, b)}|${Math.max(a, b)}`)
  }
  const isJoined = (a, b) => {
    if (joined.has(a < b ? `${a}|${b}` : `${b}|${a}`)) return true
    const A = blockOf.get(a), B = blockOf.get(b)
    if (A != null && B != null) return A === B || joined.has(`B${Math.min(A, B)}|${Math.max(A, B)}`)
    return false
  }
  const P = (c, x, y) => [c.p[0] + (x * u[0] + y * w[0]) * s, c.p[1] + (x * u[1] + y * w[1]) * s]
  const segs = []
  const ptKey = q => `${Math.round(q[0] * 1e3)},${Math.round(q[1] * 1e3)}`
  const degree = new Map()
  const push = (a, b) => {
    segs.push([a, b])
    for (const q of [a, b]) degree.set(ptKey(q), (degree.get(ptKey(q)) || 0) + 1)
  }
  for (const [k, c] of cells) {
    for (const [di, dj] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const q = `${c.i + di},${c.j + dj}`
      const a = P(c, di / 2 - dj / 2, dj / 2 + di / 2), b = P(c, di / 2 + dj / 2, dj / 2 - di / 2)
      if (cells.has(q)) {
        if ((di > 0 || dj > 0) && !isJoined(k, q)) push(a, b)
      } else if (!joined.has(`${k}|out${di},${dj}`)) push(a, b)
    }
  }
  const ext = (a, b) => {
    const dx = a[0] - b[0], dy = a[1] - b[1], L = Math.hypot(dx, dy) || 1
    return [a[0] + dx / L * s / 4, a[1] + dy / L * s / 4]
  }
  const out = segs.map(([a, b]) => [degree.get(ptKey(a)) === 1 ? ext(a, b) : a, degree.get(ptKey(b)) === 1 ? ext(b, a) : b])
  const holes = []
  for (const [k, c] of cells) {
    const r = `${c.i + 1},${c.j}`, d = `${c.i},${c.j + 1}`, rd = `${c.i + 1},${c.j + 1}`
    if (!cells.has(rd)) continue
    if (isJoined(k, r) && isJoined(k, d) && isJoined(r, rd) && isJoined(d, rd) && blockOf.get(k) == null) {
      const m = P(c, 0.5, 0.5), h = s / 4
      holes.push([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [m[0] + (x * u[0] + y * w[0]) * h, m[1] + (x * u[1] + y * w[1]) * h]))
    }
  }
  // Dots (and the big letter's dot blocks) would be loose confetti in a
  // paper sheet: they are cut away with the ground round them instead, which
  // leaves a square hole where the dot was.
  const sq = (m, h) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [m[0] + (x * u[0] + y * w[0]) * h, m[1] + (x * u[1] + y * w[1]) * h])
  for (const k of dotKeys) holes.push(sq(cells.get(k).p, s / 4 + 1e-3 * s))
  if (big) {
    for (const i of big.dots) {
      const b = big.blocks[i]
      let x = 0, y = 0
      for (const k of b) { x += cells.get(k).p[0]; y += cells.get(k).p[1] }
      holes.push(sq([x / b.length, y / b.length], (big.m * s - s / 2) / 2 + 1e-3 * s))
    }
  }
  return { segs: out, holes }
}

// The letters' counters (mim, waw, fa, ha eyes) as centreline loops: the
// 2-core of the strokes off the baselines (dead-end strokes peeled away), so
// the Gaps / Centres outputs are the closed eyes and never a whole tile.
function counterLoops(cells, edges, base) {
  const es = edges.filter(([a, b]) => !base.has(a) && !base.has(b))
  const adj = new Map()
  for (const [a, b] of es) {
    if (!adj.has(a)) adj.set(a, new Set())
    if (!adj.has(b)) adj.set(b, new Set())
    adj.get(a).add(b); adj.get(b).add(a)
  }
  const stack = [...adj.keys()].filter(k => adj.get(k).size < 2)
  while (stack.length) {
    const k = stack.pop()
    if (!adj.has(k)) continue
    for (const n of adj.get(k)) {
      adj.get(n).delete(k)
      if (adj.get(n).size < 2) stack.push(n)
    }
    adj.delete(k)
  }
  const core = es.filter(([a, b]) => adj.has(a) && adj.has(b) && adj.get(a).has(b))
  if (!core.length) return []
  const sub = new Map([...adj.keys()].map(k => [k, cells.get(k)]))
  return chain(sub, core).map(l => l.pts)
}

// Runs of consecutive cells along the lattice's first axis, as [first, last]
// cell centres: the script's ground is these stroked 1.5 cells wide.
function groundRuns(cells) {
  const out = []
  for (const c of cells.values()) {
    if (cells.has(`${c.i - 1},${c.j}`)) continue
    let e = c
    while (cells.has(`${e.i + 1},${e.j}`)) e = cells.get(`${e.i + 1},${e.j}`)
    out.push([c.p, e.p])
  }
  return out
}

function lazy(f) { let v; let done = false; return () => { if (!done) { v = f(); done = true } return v } }

function isConvex(v) {
  let sgn = 0
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length], c = v[(i + 2) % v.length]
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (Math.abs(cr) < 1e-9) continue
    if (sgn && Math.sign(cr) !== sgn) return false
    sgn = Math.sign(cr)
  }
  return true
}

// Sutherland–Hodgman: a contour clipped to a convex polygon, keeping its winding.
function clipContour(c, poly) {
  const sgn = signedArea(poly) > 0 ? 1 : -1
  let out = c
  for (let i = 0; i < poly.length && out.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const side = p => sgn * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]))
    const inp = out
    out = []
    for (let j = 0; j < inp.length; j++) {
      const p = inp[j], q = inp[(j + 1) % inp.length]
      const sp = side(p), sq = side(q)
      if (sp >= 0) out.push(p)
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq)
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
      }
    }
  }
  return out.length >= 3 ? out : null
}

// Big letter outlines: a square of m cells less a slit per macro block, and
// a bar of the same width across the slit of every join. Dot blocks apart.
function bigShapes(big, cells, u, s) {
  const w = [-u[1], u[0]]
  const W = big.m * s - s / 2
  const centre = keys => {
    let x = 0, y = 0
    for (const k of keys) { const p = cells.get(k).p; x += p[0]; y += p[1] }
    return [x / keys.length, y / keys.length]
  }
  const cs = big.blocks.map(centre)
  const sq = (c, a, b) => [[-a, -b], [a, -b], [a, b], [-a, b]].map(([x, y]) =>
    [c[0] + x * u[0] + y * w[0], c[1] + x * u[1] + y * w[1]])
  const dotSet = new Set(big.dots)
  const ink = [], dots = []
  cs.forEach((c, i) => (dotSet.has(i) ? dots : ink).push(sq(c, W / 2, W / 2)))
  for (const [a, b] of big.joins) {
    const p = cs[a], q = cs[b]
    const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
    const along = Math.abs((q[0] - p[0]) * u[0] + (q[1] - p[1]) * u[1]) > Math.abs((q[0] - p[0]) * w[0] + (q[1] - p[1]) * w[1])
    ink.push(along ? sq(mid, s / 2, W / 2) : sq(mid, W / 2, s / 2))
  }
  return { ink, dots }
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


// Paint ops for the motif (see layers/paint.js), shared by the legacy draw
// path and the layer engine so both draw the same pixels: ink-filled tiles
// (one fill per ink colour), then corridors stroked in the ground colour at
// half a cell and clipped to each tile's inset, then the optional outline.
// inkFor(shape) picks the ink colour.
export function kuficPaint(shapes, opts, inkFor = () => KUFIC_INK) {
  const geom = getKuficGeometry(shapes, opts)
  if (!geom.length) return []
  const s = geom[0].s
  if (isScript(opts)) return scriptPaint(geom, opts, inkFor, s)
  const inks = new Map()
  for (const g of geom) {
    const col = inkFor(g.shape)
    if (!inks.has(col)) inks.set(col, [])
    inks.get(col).push(loop(g.verts))
  }
  const ops = [...inks].map(([col, paths]) => fillOp(paths, { color: col, exportColor: col }, { group: 'kufic-ink', z: Z_FILL }))
  const clip = [], lines = [], dots = []
  for (const g of geom) {
    if (!g.clip) continue
    clip.push(loop(g.clip))
    for (const { pts } of g.lines) {
      if (pts.length === 1) dots.push(loop(cellSquare(pts[0], g.u, g.s)))
      else lines.push(polyline(pts))
    }
  }
  if (clip.length) {
    const ground = { color: KUFIC_GROUND, exportColor: KUFIC_GROUND }
    ops.push(strokeOp(lines, { ...ground, width: s / 2, cap: 'square', join: 'miter', miterLimit: 4 },
      { clip, group: 'kufic-corridors', z: Z_STROKE }))
    if (dots.length) ops.push(fillOp(dots, ground, { clip, group: 'kufic-corridors', z: Z_STROKE }))
  }
  const ow = outlineWidth(opts, s)
  if (ow > 0) {
    ops.push(strokeOp(geom.map(g => loop(g.verts)),
      { color: KUFIC_OUTLINE, exportColor: KUFIC_OUTLINE, width: ow, join: 'miter', miterLimit: 10 },
      { group: 'kufic-outline', z: Z_OUTLINE }))
  }
  return ops
}

// Script: the tiles are filled with ink, and the ground is laid as a
// 1.5-cell square on every cell (so between cells and in a half-cell moat
// round the outer ring), clipped to the tile's inset. The strokes, the ties
// across the moat and the dots (lone cells) are then drawn back in ink at
// half a cell. Ink and ground stay half a cell wide wherever the lattice
// reaches; what the lattice can't reach (slanted edges) stays ink, as in the
// maze.
function scriptPaint(geom, opts, inkFor, s) {
  const ops = []
  const byInk = new Map()
  for (const g of geom) {
    const col = inkFor(g.shape)
    if (!byInk.has(col)) byInk.set(col, [])
    byInk.get(col).push(g)
  }
  for (const [col, gs] of byInk) {
    ops.push(fillOp(gs.map(g => loop(g.verts)), { color: col, exportColor: col }, { group: 'kufic-ink', z: Z_FILL }))
  }
  const clip = [], runs = [], singles = []
  for (const g of geom) {
    if (!g.clip) continue
    clip.push(loop(g.clip))
    for (const [a, b] of g.groundRuns) {
      if (a === b || (a[0] === b[0] && a[1] === b[1])) singles.push(loop(cellSquare(a, g.u, g.s * 3)))
      else runs.push(polyline([a, b]))
    }
  }
  const groundStyle = { color: KUFIC_GROUND, exportColor: KUFIC_GROUND }
  if (runs.length) {
    ops.push(strokeOp(runs, { ...groundStyle, width: 1.5 * s, cap: 'square' }, { clip, group: 'kufic-ground', z: Z_FILL }))
  }
  if (singles.length) ops.push(fillOp(singles, groundStyle, { clip, group: 'kufic-ground', z: Z_FILL }))
  for (const [col, gs] of byInk) {
    const ink = { color: col, exportColor: col }
    const lines = [], lone = [], dots = [], bigInk = [], bigDots = []
    for (const g of gs) {
      for (const { pts } of g.lines) {
        if (pts.length === 1) lone.push(loop(cellSquare(pts[0], g.u, g.s)))
        else lines.push(polyline(pts))
      }
      for (const t of g.ties) lines.push(polyline(t))
      for (const p of g.dots) dots.push(loop(cellSquare(p, g.u, g.s)))
      if (g.big) { bigInk.push(...g.big.ink.map(loop)); bigDots.push(...g.big.dots.map(loop)) }
    }
    const stroke = { ...ink, width: s / 2, cap: 'square', join: 'miter', miterLimit: 4 }
    if (lines.length) ops.push(strokeOp(lines, stroke, { group: 'kufic-ink', z: Z_STROKE }))
    if (lone.length || bigInk.length) ops.push(fillOp([...lone, ...bigInk], ink, { group: 'kufic-ink', z: Z_STROKE }))
    const dotCol = opts.dots === 'colour' ? { color: KUFIC_DOT, exportColor: KUFIC_DOT } : ink
    if (dots.length || bigDots.length) ops.push(fillOp([...dots, ...bigDots], dotCol, { group: 'kufic-dots', z: Z_STROKE }))
  }
  const ow = outlineWidth(opts, s)
  if (ow > 0) {
    ops.push(strokeOp(geom.map(g => loop(g.verts)),
      { color: KUFIC_OUTLINE, exportColor: KUFIC_OUTLINE, width: ow, join: 'miter', miterLimit: 10 },
      { group: 'kufic-outline', z: Z_OUTLINE }))
  }
  return ops
}

export function drawKufic(ctx, shapes, opts, inkFor = () => KUFIC_INK, scale = 1) {
  renderCanvas(ctx, kuficPaint(shapes, opts, inkFor), scale)
}

// SVG fragment for the legacy export (the engine path renders kuficPaint itself).
export function getKuficSVG(shapes, opts, inkFor = () => KUFIC_INK, scale = 1) {
  return '\n' + renderSVG(kuficPaint(shapes, opts, inkFor), scale)
}

// Cut paper: the ink is the paper. Returns { tiles, corridors, dots, s } for
// the canvas to turn into contours: tile outlines, the corridor centrelines
// (dead ends pushed out by s/4 to mimic square caps) and lone-cell squares.
export function getKuficCutInput(shapes, opts) {
  const geom = getKuficGeometry(shapes, opts)
  const tiles = [], corridors = [], dots = []
  let s = 0
  for (const g of geom) {
    tiles.push(cutSheet(g))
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

// The paper sheet of one tile. Tiles cut from another motif's gaps sit
// `inset` inside the band centrelines (meta from arrange, as in PR 86), so
// they don't touch and every face would fall out as its own piece: grow the
// sheet back over the band, a little past the centreline, so neighbours
// overlap and the paper joins across every band.
function cutSheet(g) {
  const inset = g.shape?.[1]?.inset ?? 0
  if (!(inset > 0)) return g.verts
  const v = signedArea(g.verts) > 0 ? g.verts : g.verts.slice().reverse()
  return growLoop(v, inset + 0.05 * g.s)
}

// Moves every edge of a positively wound loop outward by d, mitred; mitres
// longer than 3d are bevelled.
function growLoop(pts, d) {
  const n = pts.length, out = []
  const nrm = i => {
    const a = pts[i], b = pts[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]
  }
  for (let i = 0; i < n; i++) {
    const p = pts[i], n0 = nrm((i - 1 + n) % n), n1 = nrm(i)
    const k = 1 + n0[0] * n1[0] + n0[1] * n1[1]
    if (k > 2 / 9) out.push([p[0] + (n0[0] + n1[0]) * d / k, p[1] + (n0[1] + n1[1]) * d / k])
    else out.push([p[0] + n0[0] * d, p[1] + n0[1] * d], [p[0] + n1[0] * d, p[1] + n1[1] * d])
  }
  return out
}

// Kufic ink colour: gold, or each tile's own palette colour.
export function kuficInkFor(opts) {
  return opts.ink === 'tiles' ? shape => tileFill(shape, 0.9) : () => KUFIC_INK
}

// Cut-paper contours: the ink is the paper. Tile outlines all take the
// winding of the corridor outlines; reversed corridor outlines and lone-cell
// squares cut the holes (nonzero rule).
export function getKuficCutContours(shapes, opts) {
  if (isScript(opts)) return scriptCutContours(shapes, opts)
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

// Script cut paper: the ink is the paper. Each tile's ground network is
// thickened to half a cell (buildCutRegion) and cut out of the tile, clipped
// to the tile with Frame off (the moat runs along the edge there). Pieces of
// writing that touch nothing (dots, floating words with Frame off) come out
// as loose paper.
function scriptCutContours(shapes, opts) {
  const geom = getKuficGeometry(shapes, opts)
  const area = c => { let a = 0; for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; a += p[0] * q[1] - q[0] * p[1] } return a / 2 }
  const tiles = [], holes = [], squares = []
  const clip = (c, g) => !opts.frame && g.convex ? clipContour(c, g.verts) : c
  for (const g of geom) {
    tiles.push(cutSheet(g))
    if (!g.ground) continue
    const ground = g.ground()
    for (const c of buildCutRegion(ground.segs, g.s / 4, { eps: g.s * 1e-4 })) {
      const k = clip(c, g)
      if (k) holes.push(k)
    }
    for (const h of ground.holes) { const k = clip(h, g); if (k) squares.push(k) }
  }
  if (!tiles.length) return []
  // Paper winding = opposite of the ground pieces' outer walks.
  let sign = -1, best = 0
  for (const c of holes) { const a = area(c); if (Math.abs(a) > best) { best = Math.abs(a); sign = Math.sign(a) } }
  const orient = (c, sg) => Math.sign(area(c)) === sg ? c : c.slice().reverse()
  return [...tiles.map(t => orient(t, sign)), ...holes.map(c => c.slice().reverse()), ...squares.map(c => orient(c, -sign))]
}
