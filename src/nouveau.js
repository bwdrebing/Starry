// Art nouveau fill: whiplash curves that fill every tile.
//
// The curves are streamlines of an ideal fluid (potentialFlow.js) that pours
// into each tile round its edge midpoints and drains into a swirling sink
// near every corner. Streamlines never cross, so bundles of strands sweep
// side by side, fan apart and coil into the corners, and they fill the tile
// evenly whatever its shape. A strand carries a fixed share of the flow, so
// its width is share / speed: it swells where the flow spreads and thins as
// it speeds up into the coil.
//
//   • Strands — a few per half edge, unequal (heavier near the edge's axis).
//     Every other one runs deep into the coil and ends in a berry, the rest
//     taper to a point on the way.
//   • Flow — Mirrored: neighbouring corners swirl opposite ways, so each edge
//     opens like a lyre (tiles with an odd number of corners can't alternate
//     and swirl one way). Pinwheel: every corner swirls the same way.
//   • Across edges — start points and widths depend only on the edge, so the
//     strands of two tiles meet and are joined into one curve, coil to coil.
//   • Centre bloom — a flower in the still water round the tile centre, its
//     petals as long as the strands leave room for.
//   • Plants — some tiles (or all) hold a flower, tulip or leaf drawn to fit
//     them (nouveauPlants.js, plantTiles). Their edges are walls to the
//     fluid, so the curves run round them.
//
// That is Curves → Flowing. Curves → Pointed (the default) fills the same
// tiles with three-cornered coils instead (nouveauCoils.js), with buds in the
// ground round the tiling vertices. Tiles too lopsided for coils flow.
//
// There is no randomness. Congruent tiles share one design (tileDesign).

import { referenceEdgeLength } from './hankin.js'
import { edgeKey } from './celtic.js'
import { boundaryEdges, buildCutRegion } from './cutPaper.js'
import { makeSide, potentialFlow, streamline, inflow, inflowPosition } from './potentialFlow.js'
import { add, sub, scale, norm, dot, cross, len, dist, lerp, centroid, signedArea, pointInPolygon, distToBoundary, insetPolygon } from './geom/index.js'
import { tileFill } from './palette.js'
import { buildPlant, plantBase } from './nouveauPlants.js'
import { buildCoils, buildBuds, coilable } from './nouveauCoils.js'
import { fillOp, strokeOp, loop, renderCanvas, renderSVG } from './layers/paint.js'

export const NOUVEAU_DEFAULTS = {
  fill: 'both', plant: 'flower', where: 'auto',
  curve: 'coil', flow: 'mirror', strands: 3, weight: 0.62, curl: 1, reach: 0.42, berries: true,
  bloom: 'lily', scheme: 'glaze', style: 'outline',
}

export const NOUVEAU_SCHEMES = {
  gold:  { ground: '#1b2248', ink: '#e3bd5f', bloom: '#f3dfa8', leaf: '#93b59a', line: '#0a0d1f' },
  paper: { ground: '#f3ecd8', ink: '#2b2620', bloom: '#b5523c', leaf: '#5f7350', line: '#2b2620', open: '#f3ecd8' },
  blush: { ground: '#1d1b1c', ink: '#f2d4c4', bloom: '#f2d4c4', leaf: '#f2d4c4', line: '#8a5a4c' },
  glaze: { ground: '#4a7f8f', ink: '#8fc49a', bloom: '#f3f0d0', leaf: '#c9a834', line: '#dff0d8' },
  green: { ground: '#20352c', ink: '#d9c98e', bloom: '#e9a58a', leaf: '#9dbb84', line: '#0f1a15' },
}

const INLET = 0.46        // half-width of the inflow, in edge lengths
const MAX_HALF = 0.055    // widest strand half-width, in edge lengths
const SWIRL = 5           // circulation per unit flux at Curl 1
const MAX_EDGES = 16      // more edges than this: treat the outline as a curve
const MIN_GAP = 0.014    // ground kept between two strands, in edge lengths (at most 28 % of their distance)
const FILLET = 0.1        // how far from a tile edge a strand's corner there is rounded, in edge lengths
const TAU = Math.PI * 2
// Paint order in the layer graph (see knotFill.js): ground under face fills,
// strands under bevels, so steps fed by this node's outputs show.
const Z_GROUND = -2
const Z_LINE = -0.8
const Z_INK = -0.75
const BATCH = 120         // subpaths per canvas path (see arabesque.js)

function withDefaults(o) {
  return { ...NOUVEAU_DEFAULTS, ...Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) }
}

// ── Sides and sinks ─────────────────────────────────────────────────────────

const turnAt = (v, i) => {
  const n = v.length
  const a = sub(v[i], v[(i + n - 1) % n]), b = sub(v[(i + 1) % n], v[i])
  return Math.atan2(cross(a, b), dot(a, b))
}

// Where the fluid enters (sides) and the corners it drains to, as indices
// into the sides: corner c sits between side c − 1 and side c. Outlines with
// many vertices (faces cut from curved motifs) are cut into sides at their
// real corners, or evenly when they have none.
function layout(v) {
  const n = v.length
  if (n <= MAX_EDGES) {
    return {
      sides: v.map((p, i) => makeSide([p, v[(i + 1) % n]])),
      corners: v.map((_, i) => i).filter(i => turnAt(v, i) > 0.26),
    }
  }
  let cut = v.map((_, i) => i).filter(i => Math.abs(turnAt(v, i)) > 0.5)
    .sort((a, b) => Math.abs(turnAt(v, b)) - Math.abs(turnAt(v, a))).slice(0, 10).sort((a, b) => a - b)
  if (cut.length < 3) cut = [0, 1, 2, 3, 4, 5].map(k => Math.floor(k * n / 6))
  const sides = cut.map((a, k) => {
    const b = cut[(k + 1) % cut.length]
    const pts = [v[a]]
    for (let i = a; i !== b;) { i = (i + 1) % n; pts.push(v[i]) }
    return makeSide(pts)
  })
  return { sides, corners: cut.map((_, k) => k) }
}

// Distance from p along d to the polygon.
function rayExit(p, d, v) {
  let best = Infinity
  for (let i = 0; i < v.length; i++) {
    const a = v[i], e = sub(v[(i + 1) % v.length], a)
    const den = cross(d, e)
    if (Math.abs(den) < 1e-9) continue
    const w = sub(a, p), t = cross(w, e) / den, u = cross(w, d) / den
    if (t > 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.min(best, t)
  }
  return best
}

// One sink per corner, part of the way (reach) from the corner to the centre,
// each taking half the flow of the sides next to it.
function placeSinks(v, { sides, corners, open }, o) {
  const C = centroid(v)
  const convex = v.every((_, i) => turnAt(v, i) > -1e-3)
  const sinks = []
  for (const c of corners) {
    const V = sides[c].pts[0]
    const inDir = sides[(c + sides.length - 1) % sides.length].at(1).normal
    let dir = norm(add(inDir, sides[c].at(0).normal))
    let d = 0.22 / 0.42 * o.reach * rayExit(V, dir, v)
    if (convex) { dir = norm(sub(C, V)); d = o.reach * dist(C, V) }
    let S = null
    for (let k = 0; k < 4 && !S; k++, d *= 0.6) {
      const q = add(V, scale(dir, d))
      if (Number.isFinite(d) && pointInPolygon(q, v) && distToBoundary(q, v) > 1e-3 * d) S = q
    }
    if (S) sinks.push({ p: S, side: c, room: distToBoundary(S, v), flux: 0 })
  }
  if (!sinks.length) return []
  // Sinks crowding each other share the room between them.
  for (const s of sinks) for (const t of sinks) if (s !== t) s.room = Math.min(s.room, dist(s.p, t.p) / 2)
  // With plants next door, the fluid that comes in through the open sides is
  // shared out over every corner, so strands run round the plants. Otherwise
  // each half side drains to the nearest sink along the outline.
  const walled = open.some(x => !x)
  const inflowing = sides.reduce((a, s, i) => a + (open[i] ? s.L : 0), 0)
  const m = sides.length
  if (walled) for (const s of sinks) s.flux = inflowing / sinks.length
  else sides.forEach((side, i) => {
    let prev = sinks[0], next = sinks[0], dp = Infinity, dn = Infinity
    for (const s of sinks) {
      const a = (i - s.side + m) % m, b = (s.side - i - 1 + m) % m
      if (a < dp) { dp = a; prev = s }
      if (b < dn) { dn = b; next = s }
    }
    prev.flux += side.L / 2
    next.flux += side.L / 2
  })
  const alternate = o.flow === 'mirror' && sinks.length % 2 === 0
  // Same-way swirls add up to one big circulation round the tile, which
  // presses the strands into a tight ring in many-sided tiles: ease off there.
  const ease = alternate ? 1 : Math.min(1, 5.5 / sinks.length)
  sinks.forEach((s, k) => { s.swirl = (alternate && k % 2 ? -1 : 1) * (alternate ? -1 : 1) * SWIRL * ease * o.curl * s.flux })
  return sinks
}

// ── Strands ─────────────────────────────────────────────────────────────────

// The strands of one half edge, from its axis outwards: at = share of the
// half's flux inside the strand's centre, share = flux it carries, end = how
// close to the sink it runs (in units of the sink's room), berry = ends in
// a berry.
export function strandPlan(count, weight, berries) {
  const w = Array.from({ length: count }, (_, k) => (1 - 0.5 * k / Math.max(1, count - 1)) * (k % 2 ? 1.2 : 0.95))
  const total = w.reduce((a, b) => a + b, 0)
  let at = 0
  return w.map((x, k) => {
    const cell = x / total
    const deep = k % 2 === 1 || count === 1
    const s = { at: at + cell / 2, share: cell * weight, end: deep ? 0.36 : 0.6 + 0.12 * (k / count), berry: berries && deep }
    at += cell
    return s
  })
}

// Drop points a polyline can do without; x, y and half-width all stay within
// tol. Indices are kept, so both sides of the ribbon thin out together.
function thin(pts, w, tol) {
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    let worst = tol, at = -1
    const d = sub(pts[b], pts[a]), L2 = dot(d, d) || 1
    for (let i = a + 1; i < b; i++) {
      const t = Math.min(1, Math.max(0, dot(sub(pts[i], pts[a]), d) / L2))
      const e = Math.hypot(pts[a][0] + d[0] * t - pts[i][0], pts[a][1] + d[1] * t - pts[i][1])
        + Math.abs(w[a] + (w[b] - w[a]) * t - w[i])
      if (e > worst) { worst = e; at = i }
    }
    if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]) }
  }
  return pts.map((_, i) => i).filter(i => keep[i])
}

// One strand from side `side` into its coil: dense centreline with arc length
// and half-widths, plus `tail`, the centreline carried on into the sink.
function traceStrand(vel, side, sinks, s, plan, v) {
  const start = side.at(s)
  const near = p => {
    let r = Infinity, k = null
    for (const q of sinks) { const d = dist(p, q.p); if (d < r) { r = d; k = q } }
    return { r, k }
  }
  const step = p => Math.max(side.L * 0.002, Math.min(side.L * 0.012, near(p).r * 0.1))
  const full = streamline(vel, start.p, step, p => { const { r, k } = near(p); return r < k.room * 0.09 })
  let m = full.pts.findIndex(p => { const { r, k } = near(p); return r < k.room * plan.end })
  if (m < 0) m = full.pts.length
  // The walls are only a fit: where a strand slips through one, end it there.
  const slip = full.pts.findIndex((p, i) => i > 2 && !pointInPolygon(p, v))
  if (slip >= 0 && slip < m) m = slip
  if (m < 4) return null
  const pts = full.pts.slice(0, m)
  const cum = [0]
  for (let i = 1; i < m; i++) cum.push(cum[i - 1] + dist(pts[i], pts[i - 1]))
  const total = cum[m - 1]
  const sink = near(pts[m - 1]).k
  const flux = plan.share * side.L / 2
  const cap = side.L * MAX_HALF
  const berry = plan.berry ? Math.min(side.L * 0.024, sink.room * 0.17) : 0
  // Half-width on the edge comes from the edge's own inflow, so the tile next
  // door gets the same; the first stretch blends into the width measured here.
  const w0 = Math.min(cap, flux / 2 / inflow(s, INLET))
  const w = pts.map((_, i) => {
    const u = cum[i] / total, left = total - cum[i]
    const b = Math.min(1, u / 0.15), blend = b * b * (3 - 2 * b)
    let h = w0 * (1 - blend) + Math.min(cap, flux / 2 / full.speed[i]) * blend
    if (berry) {
      h = Math.max(h * Math.max(0.5, Math.min(1, (1 - u) * 2.2)), side.L * 0.006)
      if (left < 2 * berry) h = Math.max(left < berry ? 0 : h, Math.sqrt(Math.max(0, berry * berry - (left - berry) ** 2)))
    } else h *= Math.min(1, (1 - u) * 1.8) ** 0.8
    return h
  })
  return { pts, w, cum, side, tail: [...full.pts.slice(m).filter((_, i) => i % 3 === 0), sink.p] }
}

// Slim strands down where two of them come closer than MIN_GAP (in slack
// water a share of the flow is wider than the room it has). Each pair splits
// the room in proportion to its widths. Keeps every strand a shape of its
// own, which cut paper relies on.
function separate(strands, E) {
  const gap = E * MIN_GAP
  const cell = Math.max(...strands.map(s => s.side.L)) * MAX_HALF * 2 + gap
  const grid = new Map()
  const at = p => [Math.floor(p[0] / cell), Math.floor(p[1] / cell)]
  strands.forEach((s, k) => s.pts.forEach((p, i) => {
    const [x, y] = at(p), key = x * 100003 + y
    if (!grid.has(key)) grid.set(key, [])
    grid.get(key).push([p, s.w[i], k])
  }))
  const slim = strands.map((s, k) => s.pts.map((p, i) => {
    let h = s.w[i]
    const [x, y] = at(p)
    for (let gx = x - 1; gx <= x + 1; gx++) for (let gy = y - 1; gy <= y + 1; gy++) {
      for (const [q, wq, kq] of grid.get(gx * 100003 + gy) ?? []) {
        if (kq === k) continue
        const d = Math.hypot(p[0] - q[0], p[1] - q[1])
        if (d - gap < s.w[i] + wq) h = Math.min(h, Math.max(d - gap, d * 0.72) * s.w[i] / (s.w[i] + wq || 1))
      }
    }
    return h
  }))
  // Soften the notches this leaves, without widening past the limit again.
  strands.forEach((s, k) => {
    const l = slim[k]
    s.w = l.map((h, i) => {
      let sum = 0, n = 0
      for (let j = Math.max(0, i - 5); j <= Math.min(l.length - 1, i + 5); j++) { sum += l[j]; n++ }
      return i === 0 ? h : Math.min(h, sum / n)
    })
  })
}

// Ribbon outline of a traced strand: spine, left and right share indices.
function ribbon({ pts, w, side, tail }, tol) {
  const m = pts.length
  const start = side.at(0.5)
  const keep = thin(pts, w, tol)
  const nrm = i => {
    const d = norm(sub(pts[Math.min(i + 1, m - 1)], pts[Math.max(i - 1, 0)]))
    return [-d[1], d[0]]
  }
  const line = sgn => keep.map(i => {
    // On the edge the ribbon is cut along the edge itself, and stays inside.
    if (i === 0) return add(pts[0], scale(start.t, -w[0] * sgn))
    const q = add(pts[i], scale(nrm(i), w[i] * sgn))
    const d = side.pts.length === 2 ? dot(sub(q, pts[0]), start.normal) : 0
    return d < 0 ? sub(q, scale(start.normal, d)) : q
  })
  return { spine: keep.map(i => pts[i]), left: line(1), right: line(-1), widths: keep.map(i => w[i]), tail }
}

// ── Bloom ───────────────────────────────────────────────────────────────────

function petal(C, a, r0, r1, half, round) {
  const u = [Math.cos(a), Math.sin(a)], t = [-u[1], u[0]], L = r1 - r0
  const at = (x, y) => add(C, add(scale(u, x), scale(t, y)))
  // Half outline: rises from a point, widest past the middle, then a point
  // (lily) or a rounded lobe (poppy).
  const N = 12
  const prof = q => round ? Math.sin(Math.PI * q ** 1.5) ** 0.6 : Math.sin(Math.PI * q ** 0.85) ** 1.15
  const one = []
  for (let i = 0; i <= N; i++) { const q = i / N; one.push([r0 + L * q, half * Math.max(0, prof(q))]) }
  return [...one.map(([x, y]) => at(x, y)), ...one.slice(1, -1).reverse().map(([x, y]) => at(x, -y))]
}

// Petals towards every edge (slit down the middle) and, behind them, every
// corner, sized to stay clear of the strands. Returns [{ pts, hole }].
function buildBloom(v, sides, corners, strands, o, E) {
  if (o.bloom === 'none') return []
  const C = centroid(v)
  if (!pointInPolygon(C, v)) return []
  const pts = strands.flatMap(s => s.pts.map((p, i) => {
    const d = sub(p, C)
    return { a: Math.atan2(d[1], d[0]), r: len(d) - s.w[i] }
  }))
  const clearance = (a, half) => {
    let r = distToBoundary(C, v)
    for (const q of pts) {
      let d = Math.abs(q.a - a) % TAU
      if (d > Math.PI) d = TAU - d
      if (d < half) r = Math.min(r, q.r)
    }
    return r
  }
  const angle = p => Math.atan2(p[1] - C[1], p[0] - C[0])
  const gap = E * 0.012
  const round = o.bloom === 'poppy'
  const inner = sides.length <= 12 ? sides.map(s => angle(s.at(0.5).p)) : corners.map(c => angle(sides[c].pts[0]))
  const n = inner.length
  const sep = Math.PI / n
  const open = inner.map(a => clearance(a, Math.min(0.35, sep * 0.6)) - 2 * gap)
  const least = Math.min(...open)
  if (least < E * 0.07) return []
  const out = []
  const eye = Math.min(E * 0.05, least * 0.2)
  out.push({ pts: Array.from({ length: 20 }, (_, i) => [C[0] + eye * Math.cos(i * TAU / 20), C[1] + eye * Math.sin(i * TAU / 20)]) })
  inner.forEach((a, i) => {
    const r0 = eye + gap, r1 = Math.min(open[i], least * 1.7)
    const half = Math.min((r1 - r0) * 0.24, Math.max(0, (r0 + (r1 - r0) * 0.45) * Math.sin(Math.min(sep, 1)) * (round ? 0.9 : 0.62) - gap / 2))
    const slit = half > 3 * gap ? petal(C, a, r0 + (r1 - r0) * 0.22, r0 + (r1 - r0) * 0.72, half * 0.34, false).reverse() : null
    out.push({ pts: petal(C, a, r0, r1, half, round), hole: slit })
    // Outer petals in the gaps between, starting where the inner ones narrow.
    const b = angle(sides.length <= 12 ? sides[i].at(1).p : sides[i].at(0.5).p)
    const R1 = clearance(b, Math.min(0.25, sep * 0.5)) - 2 * gap
    const R0 = r1 * 0.72
    if (R1 > R0 + E * 0.05) out.push({ pts: petal(C, b, R0, Math.min(R1, R0 * 2.6), Math.min((R1 - R0) * 0.2, R0 * Math.sin(sep) * 0.4), round) })
  })
  return out
}

// ── One tile ────────────────────────────────────────────────────────────────

// open: which edges the strands may cross (null: all of them).
function buildTile(v, o, tol, open) {
  const lay = layout(v)
  lay.open = lay.sides.map((_, i) => v.length > MAX_EDGES || !open || open[i])
  const sinks = placeSinks(v, lay, o)
  if (!sinks.length) return { strands: [], bloom: [] }
  const vel = potentialFlow(lay.sides.map((s, i) => ({ ...s, wall: !lay.open[i] })), sinks, { inlet: INLET })
  const plan = strandPlan(o.strands, o.weight, o.berries)
  const traced = []
  lay.sides.forEach((side, i) => {
    if (!lay.open[i]) return
    for (const sgn of [-1, 1]) {
      plan.forEach((p, k) => {
        const s = traceStrand(vel, side, sinks, inflowPosition(0.5 + sgn * p.at / 2, INLET), p, v)
        if (s) traced.push({ ...s, edge: v.length <= MAX_EDGES ? i : -1, rank: sgn * (k + 1) })
      })
    }
  })
  const E = lay.sides.reduce((a, s) => a + s.L, 0) / lay.sides.length
  separate(traced, E)
  const strands = traced.map(s => ({ ...ribbon(s, tol), edge: s.edge, rank: s.rank }))
  return { strands, bloom: buildBloom(v, lay.sides, lay.corners, traced, o, E) }
}

// Congruent tiles (turned and moved, not mirrored) share one design, built in
// a frame that has the first vertex at the origin and the first edge along
// +x. Trying every start vertex and keeping the first in order makes the
// frame the same for all of them.
const compareTol = (a, b, tol) => {
  for (let i = 0; i < a.length; i++) for (let j = 0; j < 3; j++) {
    const d = a[i][j] - b[i][j]
    if (Math.abs(d) > tol) return d
  }
  return 0
}

let designs = { key: null, map: new Map() }

function tileDesign(v, o, tol, key, open) {
  const n = v.length, C = centroid(v)
  let best = null
  for (let k = 0; k < (n <= MAX_EDGES ? n : 1); k++) {
    const [x0, y0] = v[k], b = v[(k + 1) % n]
    const l = dist(v[k], b) || 1
    const c = (b[0] - x0) / l, s = (b[1] - y0) / l
    const local = v.map((_, i) => {
      const [x, y] = v[(i + k) % n]
      return [(x - x0) * c + (y - y0) * s, -(x - x0) * s + (y - y0) * c, open && !open[(i + k) % n] ? 1 : 0]
    })
    // Which way a tile swirls depends on its first vertex. Where symmetry
    // leaves a choice, take the one highest up, so that tiles standing the
    // same way swirl the same way.
    const up = (C[1] - y0) + 0.01 * (x0 - C[0])
    const d = best ? compareTol(local, best.local, 0.05) : -1
    if (d < 0 || (d === 0 && up > best.up + 1e-3)) best = { local, up, x0, y0, c, s, first: k }
  }
  best.ck = best.local.map(p => p.map(x => Math.round(x * 50)).join()).join(';')
  if (designs.key !== key) designs = { key, map: new Map() }
  let d = designs.map.get(best.ck)
  if (!d) { d = buildTile(best.local, o, tol, open && v.map((_, i) => open[(i + best.first) % n])); designs.map.set(best.ck, d) }
  return { d, ...best }
}

// Two strands that meet on a shared edge as one, coil to coil. Streamlines
// fan out a little as they enter a tile, so the two make a corner on the
// edge; a curve over `reach` on either side of it takes its place.
function joinStrands(h, g, reach) {
  const cut = s => {
    let run = 0, k = 1
    for (; k < s.spine.length - 1; k++) {
      const l = dist(s.spine[k], s.spine[k - 1])
      if (run + l >= reach) break
      run += l
    }
    const l = dist(s.spine[k], s.spine[k - 1]) || 1
    const t = Math.min(1, (reach - run) / l)
    return { k, p: lerp(s.spine[k - 1], s.spine[k], t), w: s.widths[k - 1] + (s.widths[k] - s.widths[k - 1]) * t }
  }
  const a = cut(h), b = cut(g), M = h.spine[0], N = 14
  const spine = [], widths = [], left = [], right = []
  for (let i = 0; i <= N; i++) {
    const t = i / N, u = 1 - t
    const p = [0, 1].map(c => u * u * a.p[c] + 2 * u * t * M[c] + t * t * b.p[c])
    const d = norm([0, 1].map(c => u * (M[c] - a.p[c]) + t * (b.p[c] - M[c])))
    const w = u * u * a.w + 2 * u * t * h.widths[0] + t * t * b.w
    spine.push(p)
    widths.push(w)
    left.push([p[0] - d[1] * w, p[1] + d[0] * w])
    right.push([p[0] + d[1] * w, p[1] - d[0] * w])
  }
  const back = (l, k) => l.slice(k).reverse()
  return {
    spine: [...back(h.spine, a.k), ...spine, ...g.spine.slice(b.k)],
    widths: [...back(h.widths, a.k), ...widths, ...g.widths.slice(b.k)],
    // Walked backwards, a ribbon's left is its right.
    left: [...back(h.right, a.k), ...left, ...g.left.slice(b.k)],
    right: [...back(h.left, a.k), ...right, ...g.right.slice(b.k)],
  }
}

// ── Plants ──────────────────────────────────────────────────────────────────

// Which tiles hold a plant when curves and plants share the tiling. Tilings
// with several tile shapes give one shape to the plants (the smallest or the
// largest; Auto takes the smallest that isn't a sliver), as many of them as fit without two sharing an edge. With a single
// shape no two plants share even a corner, so the curves can run between
// them. The set grows outwards from the middle, always at the tile that is
// hemmed in most, which settles into a regular pattern on regular tilings.
export function plantTiles(polys, where) {
  const n = polys.length
  const area = polys.map(v => Math.abs(signedArea(v)))
  const round = polys.map(v => v.length <= MAX_EDGES && pointInPolygon(centroid(v), v) && v.every((_, i) => turnAt(v, i) > -1e-3))
  // Groups of equal area, smallest first.
  const sizes = []
  for (const a of area.slice().sort((x, y) => x - y)) if (!sizes.length || a > sizes[sizes.length - 1] * 1.02) sizes.push(a)
  const group = a => { let k = 0; while (k + 1 < sizes.length && a >= sizes[k + 1] * 0.999) k++; return k }
  const groups = area.map(group)
  const usable = [...new Set(groups.filter((_, i) => round[i]))].sort((a, b) => a - b)
  if (!usable.length) return new Set()
  const compact = v => 4 * Math.PI * Math.abs(signedArea(v)) / v.reduce((a, p, i) => a + dist(p, v[(i + 1) % v.length]), 0) ** 2
  const pick = where === 'large' ? usable[usable.length - 1]
    : where === 'small' ? usable[0]
    : usable.find(g => compact(polys[groups.indexOf(g)]) > 0.5) ?? usable[0]
  const single = sizes.length === 1
  const touch = new Map()
  const at = p => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`
  polys.forEach((v, i) => v.forEach((p, k) => {
    const key = single ? at(p) : edgeKey(p, v[(k + 1) % v.length])
    if (!touch.has(key)) touch.set(key, [])
    touch.get(key).push(i)
  }))
  const near = polys.map(() => new Set())
  for (const l of touch.values()) for (const a of l) for (const b of l) if (a !== b) near[a].add(b)
  const free = new Set()
  for (let i = 0; i < n; i++) if (groups[i] === pick && round[i]) free.add(i)
  const C = polys.map(centroid)
  const R = C.map(c => Math.hypot(c[0], c[1]))
  const blocked = new Float64Array(n)
  // Bucket queue on how hemmed in a tile is; ties go to the one nearest the
  // middle (rounded, so equal rings keep a stable order).
  const order = [...free].sort((a, b) => Math.round(R[a] - R[b]) || a - b)
  const rank = new Map(order.map((t, i) => [t, i]))
  const levels = []
  const push = i => { const l = blocked[i]; (levels[l] ??= []).push(i) }
  const chosen = new Set()
  const take = i => {
    chosen.add(i)
    free.delete(i)
    for (const j of near[i]) {
      free.delete(j)
      for (const k of near[j]) if (free.has(k)) { blocked[k]++; push(k) }
    }
  }
  let next = 0
  while (free.size) {
    let best = -1
    for (let l = levels.length - 1; l > 0 && best < 0; l--) {
      const list = (levels[l] ?? []).filter(i => free.has(i) && blocked[i] === l)
      levels[l] = list
      for (const i of list) if (best < 0 || rank.get(i) < rank.get(best)) best = i
    }
    if (best < 0) { while (!free.has(order[next])) next++; best = order[next] }
    take(best)
  }
  return chosen
}

let plantDesigns = { key: null, map: new Map() }

// Plant for a tile, shared by congruent tiles standing the same way round.
function plantDesign(v, kind) {
  const base = plantBase(v)
  const n = v.length, k = base.index
  const [x0, y0] = v[k], b = v[(k + 1) % n], l = dist(v[k], b) || 1
  const c = (b[0] - x0) / l, s = (b[1] - y0) / l
  const local = v.map((_, i) => {
    const [x, y] = v[(i + k) % n]
    return [(x - x0) * c + (y - y0) * s, -(x - x0) * s + (y - y0) * c]
  })
  const ck = `${base.corner}|${local.map(([x, y]) => `${Math.round(x * 50)},${Math.round(y * 50)}`).join(';')}`
  if (plantDesigns.key !== kind || plantDesigns.map.size > 500) plantDesigns = { key: kind, map: new Map() }
  let d = plantDesigns.map.get(ck)
  if (!d) { d = buildPlant(local, kind, { index: 0, corner: base.corner }); plantDesigns.map.set(ck, d) }
  return { d, x0, y0, c, s }
}

// ── Whole tiling ────────────────────────────────────────────────────────────

const geometryCache = new WeakMap()

// { tiles: [{ verts, shape }], plants: [{ shapes, detail }], whips: [{ spine, left, right, halfWidth }],
//   ribbons (outline of each whip), blooms: [{ pts, hole }], buds: [outline],
//   lines (centrelines run into the coil centres, plus ties across edges) }
export function getNouveauGeometry(shapes, opts) {
  const o = withDefaults(opts)
  const key = [o.curve, o.fill, o.plant, o.where, o.flow, o.strands, o.weight, o.curl, o.reach, o.berries, o.bloom].join('|')
  const hit = geometryCache.get(shapes)
  if (hit?.key === key) return hit.geom
  const ref = referenceEdgeLength(shapes)
  const tol = Math.max(ref * 0.0012, 0.03)
  const tiles = [], polys = [], blooms = [], plants = [], halves = [], edges = new Map()
  for (const shape of shapes) {
    let v = shape[0]
    if (!v || v.length < 3) continue
    tiles.push({ verts: v, shape })
    if (signedArea(v) < 0) v = v.slice().reverse()
    // Faces that run on under another motif's bands: stay in the open part.
    const clear = shape[1]?.clear ?? 0
    if (clear) v = insetPolygon(v, clear)?.pts
    if (v?.length >= 3) polys.push(v)
  }
  const planted = o.fill === 'curves' ? new Set() : o.fill === 'plants' ? new Set(polys.keys()) : plantTiles(polys, o.where)
  const walls = new Set()
  for (const i of planted) {
    const v = polys[i]
    const { d, x0, y0, c, s } = plantDesign(v, o.plant)
    const put = l => l.map(([x, y]) => [x0 + x * c - y * s, y0 + x * s + y * c])
    plants.push({ shapes: d.shapes.map(q => ({ pts: put(q.pts), part: q.part })), detail: d.detail.map(put) })
    v.forEach((p, k) => walls.add(edgeKey(p, v[(k + 1) % v.length])))
  }
  const coiled = polys.map((v, i) => o.curve === 'coil' && !planted.has(i) && coilable(v, MAX_EDGES))
  const coils = buildCoils(polys, coiled, walls, o, tol * 1.6)
  const plantWalls = new Set(walls)
  polys.forEach((v, i) => { if (coiled[i]) v.forEach((p, k) => walls.add(edgeKey(p, v[(k + 1) % v.length]))) })
  for (const { v, coils: arms } of coils.rooms) {
    const lay = layout(v)
    const E = v.reduce((a, p, i) => a + dist(p, v[(i + 1) % v.length]), 0) / v.length
    blooms.push(...buildBloom(v, lay.sides, lay.corners, arms.map(pts => ({ pts, w: new Float64Array(pts.length) })), o, E))
  }
  // Which way a tile's bands lean, by where its edges lie.
  const signs = i => { const v = polys[i], C = centroid(v); return v.map((p, k) => { const q = v[(k + 1) % v.length], e = edgeKey(p, q); return `${Math.round(5 * ((p[0] + q[0]) / 2 - C[0]))},${Math.round(5 * ((p[1] + q[1]) / 2 - C[1]))}${plantWalls.has(e) ? 'w' : coils.lean(e)}` }).sort().join(' ') }
  const buds = o.bloom === 'none' ? [] : buildBuds(coils.rooms, [
    ...coils.rooms.flatMap(r => r.coils), ...blooms.map(b => b.pts), ...plants.flatMap(p => p.shapes.map(s => s.pts)),
  ], polys, i => planted.has(i) ? 'p' : signs(i))
  for (let i = 0; i < polys.length; i++) {
    if (planted.has(i) || coiled[i]) continue
    const v = polys[i]
    // Strands don't run into plants. A tile shut in by them on every side
    // keeps its strands to itself.
    let open = walls.size ? v.map((p, k) => !walls.has(edgeKey(p, v[(k + 1) % v.length]))) : null
    const shut = open && !open.some(Boolean)
    if (shut || open?.every(Boolean)) open = null
    const { d, x0, y0, c, s, first } = tileDesign(v, o, tol, `${key}|${tol}`, open)
    const put = l => l.map(([x, y]) => [x0 + x * c - y * s, y0 + x * s + y * c])
    for (const b of d.bloom) blooms.push({ pts: put(b.pts), hole: b.hole ? put(b.hole) : null })
    for (const st of d.strands) {
      const h = { spine: put(st.spine), left: put(st.left), right: put(st.right), tail: put(st.tail), widths: st.widths, mate: null, edgeLen: 0 }
      halves.push(h)
      if (st.edge < 0) continue
      const a = v[(st.edge + first) % v.length], b = v[(st.edge + first + 1) % v.length]
      h.edgeLen = dist(a, b)
      const ek = edgeKey(a, b)
      let e = edges.get(ek)
      if (!e) edges.set(ek, e = { a, b, byRank: new Map() })
      // Ranks count from the edge midpoint towards b; the other tile walks
      // the edge backwards.
      const rank = dot(sub(b, a), sub(e.b, e.a)) < 0 ? -st.rank : st.rank
      const mate = e.byRank.get(rank)
      if (!mate) e.byRank.set(rank, h)
      else if (!mate.mate && dist(mate.spine[0], h.spine[0]) < 0.02 * dist(a, b)) { mate.mate = h; h.mate = mate }
    }
  }
  const whips = coils.whips, lines = [...whips.map(w => w.spine), ...coils.ties]
  const done = new Set()
  for (const h of halves) {
    if (done.has(h)) continue
    done.add(h)
    const g = h.mate
    if (g) done.add(g)
    const w = g ? joinStrands(h, g, h.edgeLen * FILLET) : h
    whips.push({ spine: w.spine, left: w.left, right: w.right, halfWidth: w.widths.slice().sort((a, b) => a - b)[w.widths.length >> 1] })
    lines.push([...(g ? h.tail.slice().reverse() : []), ...w.spine, ...(g ? g.tail : h.tail)])
  }
  // Ties close the channel down each edge's axis, so the open centres of
  // neighbouring tiles are separate faces; on the patch outline they close
  // the whole bundle.
  for (const e of edges.values()) {
    const ranks = [...e.byRank.keys()].sort((a, b) => a - b)
    const at = r => e.byRank.get(r)?.spine[0]
    const open = [...e.byRank.values()].some(h => !h.mate)
    if (open) lines.push(ranks.map(at))
    else if (at(-1) && at(1)) lines.push([at(-1), at(1)])
  }
  const geom = {
    tiles, plants, buds, whips, blooms, lines, ref,
    ribbons: whips.map(w => [...w.left, ...w.right.slice().reverse()]),
  }
  geometryCache.set(shapes, { key, geom })
  return geom
}

const batches = list => {
  const out = []
  for (let i = 0; i < list.length; i += BATCH) out.push(list.slice(i, i + BATCH))
  return out
}

// Paint ops, shared by the legacy draw path and the layer engine: ground,
// strands, bloom. Outlined style draws a thin line round every shape.
export function nouveauPaint(shapes, opts) {
  const o = withDefaults(opts)
  const { tiles, plants, buds, ribbons, blooms, ref } = getNouveauGeometry(shapes, o)
  if (!tiles.length) return []
  const byTile = o.scheme === 'tiles'
  const sch = NOUVEAU_SCHEMES[byTile ? 'gold' : o.scheme] ?? NOUVEAU_SCHEMES.gold
  const outlined = o.style === 'outline'
  const ops = []
  const fill = (paths, color, group, z) => { for (const b of batches(paths)) ops.push(fillOp(b, { color, exportColor: color }, { group, z })) }
  const grounds = new Map()
  for (const t of tiles) {
    const col = byTile ? tileFill(t.shape, 1) : sch.ground
    if (!grounds.has(col)) grounds.set(col, [])
    grounds.get(col).push(loop(t.verts))
  }
  for (const [col, paths] of grounds) fill(paths, col, 'nouveau-ground', Z_GROUND)
  const strands = ribbons.map(loop)
  const plantShapes = part => [...plants.flatMap(p => p.shapes.filter(q => q.part === part).map(q => loop(q.pts))), ...(part === 'leaf' ? buds.map(loop) : [])]
  const petals = blooms.flatMap(b => b.hole ? [loop(b.pts), loop(b.hole)] : [loop(b.pts)])
  if (outlined) {
    for (const b of batches([...strands, ...petals, ...plantShapes('petal'), ...plantShapes('leaf')])) {
      ops.push(strokeOp(b, { color: sch.line, exportColor: sch.line, width: ref * (o.curve === 'coil' ? 0.026 : 0.04), cap: 'round', join: 'round' }, { group: 'nouveau-line', z: Z_LINE }))
    }
  }
  fill(strands, outlined ? sch.open ?? sch.ink : sch.ink, 'nouveau-strands', Z_INK)
  // A petal and its slit are consecutive paths and BATCH is even, but discs
  // have no slit: keep each bloom shape in one op.
  const bloomInk = outlined ? sch.open ?? sch.bloom : sch.bloom
  let run = []
  const flush = () => { if (run.length) ops.push(fillOp(run, { color: bloomInk, exportColor: bloomInk }, { group: 'nouveau-bloom', z: Z_INK })); run = [] }
  for (const b of blooms) {
    run.push(loop(b.pts))
    if (b.hole) run.push(loop(b.hole))
    if (run.length >= BATCH) flush()
  }
  flush()
  fill(plantShapes('petal'), outlined ? sch.open ?? sch.bloom : sch.bloom, 'nouveau-petals', Z_INK)
  fill(plantShapes('leaf'), outlined ? sch.open ?? sch.leaf : sch.leaf, 'nouveau-leaves', Z_INK)
  // Veins, rims and stamens show the ground through (ink on line drawings).
  const mark = outlined && sch.open ? sch.line : byTile ? sch.line : sch.ground
  fill(plants.flatMap(p => p.detail.map(loop)), mark, 'nouveau-detail', Z_INK)
  return ops
}

export function drawNouveau(ctx, shapes, opts, scale = 1) {
  renderCanvas(ctx, nouveauPaint(shapes, opts), scale)
}

export function getNouveauSVG(shapes, opts, scale = 1) {
  return '\n' + renderSVG(nouveauPaint(shapes, opts), scale)
}

// ── Cut paper ───────────────────────────────────────────────────────────────

// The ground is the paper: strands and petals are cut out of it as slots.
// Slots never touch each other, so the sheet is always one piece; it grows a
// little past the patch outline to close the slots that end there. Tiles cut
// from another motif's Gaps grow by as much as they were inset, so the bands
// between them are paper too. Closed contours for the nonzero rule.
export function getNouveauCutContours(shapes, opts) {
  const { ribbons, blooms, plants, buds, ref } = getNouveauGeometry(shapes, opts)
  const inset = shapes.reduce((m, s) => Math.max(m, s[1]?.inset ?? 0), 0)
  const border = Math.max(ref * 0.08, inset * 1.1)
  const sheet = buildCutRegion(boundaryEdges(shapes), border, { eps: ref * 1e-4 }).filter(c => signedArea(c) < 0)
  const slot = pts => signedArea(pts) < 0 ? pts.slice().reverse() : pts
  return [...sheet, ...ribbons.map(slot), ...blooms.map(b => slot(b.pts)), ...buds.map(slot), ...plants.flatMap(p => p.shapes.map(q => slot(q.pts)))]
}
