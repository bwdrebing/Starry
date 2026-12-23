// Subtilings: a tiling as the guide for a finer one.
//
// A vocabulary puts a regular 2n-gon ("rosette") on every vertex of the guide
// and cuts up what is left of the guide's tiles. It works on any guide whose
// edges all point in n directions (multiples of π/n from each other), because
// the 2n-gon then meets every edge the same way: with a corner on it for odd
// n, with a side across it for even n (that keeps the 2n-gon's own sides in
// the same direction set).
//
//  1. Rosettes, sized so that neighbours along a guide edge S sit one tile
//     edge a apart (spacing 'edge') or touch (spacing 'touch').
//  2. Rosettes that overlap across a narrow corner merge into a union.
//  3. Bridges (even n, spacing 'edge'): a square across each guide edge,
//     between the two facing sides.
//  4. Leftovers: each guide tile minus all of that. Its sides are tile edges
//     too, so it can be cut into tiles of the vocabulary (`fillLeftover`), or
//     kept whole.
//
// The 14-gon vocabulary has its own spacing and pieces; see subgrid.js.
//
// Shapes are `[vertices, meta]` with meta `{ subgrid: true, kind }`; kind is
// 'rosette' | 'union' | 'square' | 'interstice' or a piece's name.

import { generateMultigrid } from './penrose.js'
import { signedArea, centroid, pointInPolygon, distToBoundary } from './geom/index.js'
import { conformTiling } from './subdivide.js'
import { shieldSubgrid } from './subgrid.js'
import {
  sub, rosettePolygon, chainLoops, boundaryPieces, pointInConvex,
  indexFaces, vertexLookup, mergeRosettes, pointIndex,
} from './subgridGeom.js'

// ── vocabularies ────────────────────────────────────────────────────────────
// Pieces are given by their turns, in units of π/n, with every side one tile
// edge long. Listed in order of preference.
const reg = (m, n) => Array(m).fill(2 * n / m)
export const VOCABULARIES = {
  3: { label: '6-gons', pieces: [['hexagon', reg(6, 3)], ['triangle', reg(3, 3)], ['rhombus', [1, 2, 1, 2]]] },
  4: { label: '8-gons', pieces: [['octagon', reg(8, 4)], ['square', reg(4, 4)], ['rhombus', [3, 1, 3, 1]]] },
  5: { label: '10-gons', pieces: [
    ['decagon', reg(10, 5)], ['pentagon', reg(5, 5)], ['hexagon', [1, 2, 2, 1, 2, 2]],
    ['longhex', [3, 1, 1, 3, 1, 1]], ['bowtie', [3, 3, -1, 3, 3, -1]], ['rhombus', [3, 2, 3, 2]],
  ] },
  6: { label: '12-gons', pieces: [
    ['dodecagon', reg(12, 6)], ['hexagon', reg(6, 6)], ['square', reg(4, 6)], ['triangle', reg(3, 6)],
    ['rhombus', [5, 1, 5, 1]],
  ] },
  7: { label: '14-gons', pieces: [] },
}
const FOLDS = Object.keys(VOCABULARIES).map(Number)

// ── which vocabularies fit ──────────────────────────────────────────────────
const TURN_TOL = 0.004   // rad

// Distinct edge directions mod π, and the shortest and longest edge.
export function guideEdges(shapes) {
  const dirs = []
  let min = Infinity, max = 0
  for (const [pts] of shapes) {
    for (let i = 0; i < pts.length; i++) {
      const d = sub(pts[(i + 1) % pts.length], pts[i])
      const l = Math.hypot(d[0], d[1])
      min = Math.min(min, l)
      max = Math.max(max, l)
      const a = Math.atan2(d[1], d[0])
      if (dirs.length < 64 && !dirs.some(b => Math.abs(Math.sin(a - b)) < TURN_TOL)) dirs.push(a)
    }
  }
  return { dirs, min, max }
}

const fits = (dirs, n) => dirs.every(a => {
  const k = (a - dirs[0]) * n / Math.PI
  return Math.abs(k - Math.round(k)) * Math.PI / n < TURN_TOL
})

// The folds whose vocabulary can be laid over a tiling, simplest first.
export function fittingFolds(shapes) {
  const { dirs } = guideEdges(shapes)
  return dirs.length === 0 ? [] : FOLDS.filter(n => fits(dirs, n))
}

// ── cutting up a leftover ───────────────────────────────────────────────────
const STEPS = 6000        // placements tried per symmetry order
const MAX_SIDES = 40      // sides per symmetry sector; past that a leftover is kept whole
const EPS = 1e-4          // in tile edges

// Symmetry orders k: rotating by 2π/k about the centroid maps the loop onto
// itself. Largest first, always ending in 1.
function rotationOrders(turns) {
  const m = turns.length, out = []
  for (let k = m; k >= 1; k--) {
    if (m % k === 0 && turns.every((t, i) => t === turns[(i + m / k) % m])) out.push(k)
  }
  return out
}

// Every way (up to the step budget) to fill `loop` with the pieces, keeping
// k-fold rotational symmetry: whole orbits of a piece are placed at a time.
// Unit edges; loop positively oriented. Returns lists of [kind, points].
function symmetricFills(loop, n, pieces, k, want) {
  const { id, points } = pointIndex(EPS)
  const c = centroid(loop)
  const rot = Array.from({ length: k }, (_, i) => [Math.cos(2 * Math.PI * i / k), Math.sin(2 * Math.PI * i / k)])
  const spin = (p, [co, si]) => {
    const d = sub(p, c)
    return [c[0] + d[0] * co - d[1] * si, c[1] + d[0] * si + d[1] * co]
  }
  // Each piece once per distinct starting side.
  const starts = pieces.flatMap(([kind, turns]) => {
    const seen = new Set(), list = []
    turns.forEach((_, j) => {
      const t = [...turns.slice(j), ...turns.slice(0, j)]
      if (!seen.has(t.join())) { seen.add(t.join()); list.push([kind, t]) }
    })
    return list
  })

  // The open region is its directed boundary: 'a,b' → [a, b], region on the left.
  const key = (a, b) => `${a},${b}`
  const inside = (p, region) => {
    let on = false, odd = false
    for (const [a, b] of region.values()) {
      const [x1, y1] = points[a], [x2, y2] = points[b]
      const dx = x2 - x1, dy = y2 - y1
      const t = ((p[0] - x1) * dx + (p[1] - y1) * dy) / (dx * dx + dy * dy)
      if (t > -EPS && t < 1 + EPS && Math.abs((p[0] - x1) * dy - (p[1] - y1) * dx) < 10 * EPS) { on = true; break }
      if ((y1 > p[1]) !== (y2 > p[1]) && p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1) odd = !odd
    }
    return on ? 0 : odd ? 1 : -1      // on the boundary, inside, outside
  }
  const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
  const crosses = (p, q, r, s) => {
    const a = side(r, s, p), b = side(r, s, q), d = side(p, q, r), e = side(p, q, s)
    const E = 10 * EPS
    return ((a > E && b < -E) || (a < -E && b > E)) && ((d > E && e < -E) || (d < -E && e > E))
  }

  // Region with one tile taken out, or null if the tile doesn't fit.
  const place = (region, ids) => {
    const m = ids.length
    const pts = ids.map(i => points[i])
    const next = new Map(region)
    const corners = new Set()
    for (const [a, b] of region.values()) { corners.add(a); corners.add(b) }
    for (let i = 0; i < m; i++) {
      const a = ids[i], b = ids[(i + 1) % m]
      if (!corners.has(a) && inside(points[a], region) <= 0) return null
      if (region.has(key(a, b))) { next.delete(key(a, b)); continue }
      if (region.has(key(b, a))) return null
      const p = points[a], q = points[b]
      if (inside([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], region) <= 0) return null
      for (const [r, s] of region.values()) if (crosses(p, q, points[r], points[s])) return null
      next.set(key(b, a), [b, a])
    }
    // No corner of the region strictly inside the tile, or on one of its sides.
    for (const v of corners) {
      if (ids.includes(v)) continue
      if (pointInPolygon(points[v], pts) || distToBoundary(points[v], pts) < 10 * EPS) return null
    }
    return next
  }

  const start = new Map()
  const ids0 = loop.map(id)
  ids0.forEach((a, i) => { const b = ids0[(i + 1) % ids0.length]; start.set(key(a, b), [a, b]) })

  const found = []
  let steps = 0
  const search = (region, tiles) => {
    if (region.size === 0) { found.push(tiles); return }
    // Fill at the sharpest corner: it has the fewest candidates.
    let pick = null, best = Infinity
    const into = new Map()
    for (const [a, b] of region.values()) {
      if (!into.has(b)) into.set(b, [])
      into.get(b).push(a)
    }
    for (const [a, b] of region.values()) {
      const p = points[a], q = points[b]
      const h = Math.atan2(q[1] - p[1], q[0] - p[0])
      let ang = 2 * Math.PI
      for (const w of into.get(a) ?? []) {
        const r = points[w]
        const t = (Math.atan2(r[1] - p[1], r[0] - p[0]) - h + 4 * Math.PI) % (2 * Math.PI)
        if (t > 1e-6) ang = Math.min(ang, t)
      }
      if (ang < best - 1e-6) { best = ang; pick = [p, h] }
    }
    const [p0, h0] = pick
    for (const [kind, turns] of starts) {
      if (found.length >= want || steps++ > STEPS) return
      if (Math.PI - turns[0] * Math.PI / n > best + 1e-6) continue
      const pts = [p0]
      let h = h0
      for (let i = 1; i < turns.length; i++) {
        const p = pts[i - 1]
        pts.push([p[0] + Math.cos(h), p[1] + Math.sin(h)])
        h += turns[i] * Math.PI / n
      }
      // Take the whole orbit out, skipping images that are the tile itself.
      let next = region
      const orbit = new Map()
      for (const r of rot) {
        const ids = pts.map(p => id(spin(p, r)))
        const name = [...ids].sort((a, b) => a - b).join()
        if (orbit.has(name)) continue
        next = place(next, ids)
        if (!next) break
        orbit.set(name, [kind, ids.map(i => points[i])])
      }
      if (next) search(next, [...tiles, ...orbit.values()])
    }
  }
  search(start, [])
  return found
}

// Does the set of tiles have a mirror line through c? Tries the lines through
// c and each loop corner or side middle.
function mirrored(tiles, loop, c) {
  const q = 0.01
  const cs = tiles.map(([, pts]) => centroid(pts))
  const pts = [...loop, ...loop.map((p, i) => {
    const r = loop[(i + 1) % loop.length]
    return [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2]
  })]
  return pts.some(p => {
    const a = 2 * Math.atan2(p[1] - c[1], p[0] - c[0])
    const flip = x => {
      const d = sub(x, c)
      return [c[0] + d[0] * Math.cos(a) + d[1] * Math.sin(a), c[1] + d[0] * Math.sin(a) - d[1] * Math.cos(a)]
    }
    return [...cs, ...loop].map(flip).every((x, i) =>
      (i < cs.length ? cs : loop).some(y => Math.hypot(x[0] - y[0], x[1] - y[1]) < q))
  })
}

const WANT = 24      // fills looked at per leftover

// The ways to cut a leftover (unit edges, turns in π/n) into pieces, best
// first: most symmetric, then fewest tiles. Empty when it has to stay whole.
export function fillLeftover(turns, n) {
  const loop = [[0, 0]]
  let h = 0
  for (let i = 1; i < turns.length; i++) {
    const p = loop[i - 1]
    loop.push([p[0] + Math.cos(h), p[1] + Math.sin(h)])
    h += turns[i] * Math.PI / n
  }
  const c = centroid(loop)
  const out = [], seen = new Set()
  for (const k of rotationOrders(turns)) {
    if (turns.length / k > MAX_SIDES) break
    for (const tiles of symmetricFills(loop, n, VOCABULARIES[n].pieces, k, WANT)) {
      const name = tiles.map(([kind, pts]) => kind + centroid(pts).map(x => Math.round(x * 100)).join()).sort().join(';')
      if (seen.has(name)) continue
      seen.add(name)
      out.push({ tiles, k, mirror: mirrored(tiles, loop, c) })
    }
    if (out.length >= WANT) break
  }
  return out
    .sort((a, b) => b.k - a.k || b.mirror - a.mirror || a.tiles.length - b.tiles.length)
    .map(o => o.tiles)
}

const fillCache = new Map()

// Cuts one leftover loop, or null to keep it whole.
function cutLeftover(loop, a, n, variant) {
  const m = loop.length
  const heads = loop.map((p, i) => {
    const d = sub(loop[(i + 1) % m], p)
    return Math.abs(Math.hypot(d[0], d[1]) - a) < 1e-3 * a ? Math.atan2(d[1], d[0]) : NaN
  })
  if (heads.some(Number.isNaN)) return null           // uneven sides
  const turns = heads.map((h, i) => {
    let t = h - heads[(i + m - 1) % m]
    t = ((t + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
    return Math.round(t * n / Math.PI)
  })
  // Same shape → same cut: start from the smallest reading of the turns; when
  // several corners give it, from the one whose side heads closest to +x.
  let s = 0
  const read = i => [...turns.slice(i), ...turns.slice(0, i)]
  const less = (x, y) => { for (let i = 0; i < m; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0 }
  const lean = h => Math.round(((h + 2 * Math.PI + 1e-6) % (2 * Math.PI)) * 1e4)
  for (let i = 1; i < m; i++) {
    const cmp = less(read(i), read(s))
    if (cmp < 0 || (cmp === 0 && lean(heads[i]) < lean(heads[s]))) s = i
  }
  const canon = read(s)
  const key = `${n}|${canon}`
  if (!fillCache.has(key)) fillCache.set(key, fillLeftover(canon, n))
  const fills = fillCache.get(key)
  if (fills.length === 0) return null
  const [ox, oy] = loop[s]
  const co = Math.cos(heads[s]) * a, si = Math.sin(heads[s]) * a
  return fills[variant % fills.length].map(([kind, pts]) =>
    [pts.map(([x, y]) => [ox + x * co - y * si, oy + x * si + y * co]), { subgrid: true, kind }])
}

// ── the subtiling ───────────────────────────────────────────────────────────
const MAX_GUIDE = 6000      // guide tiles
const MAX_UNION = 5         // more rosettes than this running together is a mess

// Lays a vocabulary over a tiling. Returns { shapes, fold, problem }: `shapes`
// is the guide itself, with `problem` saying why, when the vocabulary doesn't
// fit it.
//   fold     3…7, or 0 for the simplest one that fits
//   spacing  'edge' | 'touch' (not used by the 14-gons)
//   cut      cut the leftovers into pieces, or keep them whole
//   variant  which way to cut them, from 0 (wraps around)
export function subtile(guide, { fold = 0, spacing = 'edge', cut = true, variant = 0 } = {}) {
  const input = guide.filter(s => s[0]?.length >= 3)
  const refuse = problem => ({ shapes: guide, fold: null, problem })
  if (input.length === 0) return { shapes: guide, fold: null, problem: null }
  if (input.length > MAX_GUIDE) return refuse('Too many tiles to subdivide: turn the Scale down')
  const { dirs, min: S, max } = guideEdges(input)
  const ok = FOLDS.filter(n => fits(dirs, n))
  if (ok.length === 0) return refuse('No vocabulary fits: the edges of these tiles point in too many directions')
  const n = fold || ok[0]
  if (!ok.includes(n)) {
    return refuse(`${VOCABULARIES[n].label} don't fit this tiling. Try ${ok.map(k => VOCABULARIES[k].label).join(' or ')}`)
  }
  if (n === 7) {
    if (input.some(([p]) => p.length !== 4)) return refuse('14-gons only fit rhombus tilings')
    return { shapes: shieldSubgrid(input.map(([p]) => [turnTo(p, dirs[0])]), 7).map(([p, m]) => [turnTo(p, -dirs[0]), m]), fold: 7, problem: null }
  }

  const step = Math.PI / n
  const odd = n % 2 === 1
  const gap = spacing === 'touch' ? 0 : 1
  // Half the rosette's extent along a guide edge, in tile edges.
  const reach = odd ? 1 / (2 * Math.sin(step / 2)) : 1 / (2 * Math.tan(step / 2))
  const a = S / (2 * reach + gap)
  const R = a / (2 * Math.sin(step / 2))
  const tol = 1e-6 * S, q = 1e-4 * S
  const { verts, faces } = indexFaces(input, 10 * q)
  const near = vertexLookup(verts, 2 * R)
  const rosettes = verts.map(c => rosettePolygon(c, R, n, dirs[0] + (odd ? 0 : step / 2)))
  const shapes = mergeRosettes(verts, rosettes, R, near, 10 * tol, q)

  if (shapes.some(([, m]) => m.count > MAX_UNION)) {
    return refuse(`${VOCABULARIES[n].label} run into each other here. Try another vocabulary${gap ? '' : ', or set them one edge apart'}`)
  }

  // Bridges, by guide edge.
  const bridges = new Map()
  const edgeId = (i, j) => (i < j ? `${i},${j}` : `${j},${i}`)
  if (!odd && gap > 0) {
    for (const { ids } of faces) {
      ids.forEach((i, e) => {
        const j = ids[(e + 1) % ids.length], k = edgeId(i, j)
        if (bridges.has(k)) return
        const h = Math.atan2(verts[j][1] - verts[i][1], verts[j][0] - verts[i][0])
        const at = (c, t) => [c[0] + R * Math.cos(t), c[1] + R * Math.sin(t)]
        bridges.set(k, [at(verts[i], h - step / 2), at(verts[j], h + Math.PI + step / 2),
          at(verts[j], h + Math.PI - step / 2), at(verts[i], h + step / 2)])
      })
    }
    for (const b of bridges.values()) shapes.push([b, { subgrid: true, kind: 'square' }])
  }

  // Leftovers.
  for (const { poly, ids } of faces) {
    const c = centroid(poly)
    const rad = Math.max(...poly.map(p => Math.hypot(p[0] - c[0], p[1] - c[1])))
    const obstacles = near(c, rad + R).map(i => rosettes[i])
    ids.forEach((i, e) => {
      const b = bridges.get(edgeId(i, ids[(e + 1) % ids.length]))
      if (b) obstacles.push(b)
    })
    const boxes = obstacles.map(o => {
      const m = centroid(o)
      return [m, Math.max(...o.map(p => Math.hypot(p[0] - m[0], p[1] - m[1])))]
    })
    const covered = (m, k, by) => obstacles.some((o, i) => i !== k
      && Math.hypot(m[0] - boxes[i][0][0], m[1] - boxes[i][0][1]) < boxes[i][1] + 10 * tol
      && pointInConvex(m, o, by))
    const pieces = boundaryPieces(poly, obstacles, m => !covered(m, -1, -10 * tol), false)
    obstacles.forEach((ob, k) => {
      const others = [poly, ...obstacles.filter((_, i) => i !== k
        && Math.hypot(boxes[i][0][0] - boxes[k][0][0], boxes[i][0][1] - boxes[k][0][1]) < boxes[i][1] + boxes[k][1] + tol)]
      pieces.push(...boundaryPieces(ob, others, m => pointInPolygon(m, poly)
        && distToBoundary(m, poly) > 10 * tol && !covered(m, k, -10 * tol), true))
    })
    for (const loop of chainLoops(pieces, q)) {
      if (signedArea(loop) < 1e-3 * a * a) continue
      const tiles = cut ? cutLeftover(loop, a, n, variant) : null
      if (tiles) shapes.push(...tiles)
      else shapes.push([loop, { subgrid: true, kind: 'interstice' }])
    }
  }
  // With guide edges of several lengths a leftover's corner can land on a side
  // of its neighbour; make that a flat corner there too.
  return { shapes: max > S * 1.001 ? conformTiling(shapes) : shapes, fold: n, problem: null }
}

// Rotates points by −t about the origin (the shield sub-grid wants the guide's
// first direction along +x).
function turnTo(pts, t) {
  if (Math.abs(t) < 1e-12) return pts
  const co = Math.cos(t), si = Math.sin(t)
  return pts.map(([x, y]) => [x * co + y * si, y * co - x * si])
}

// ── menu entries ────────────────────────────────────────────────────────────
// The sub-grids listed as tilings: a vocabulary over a multigrid.
export function generateSubgrid(width, height, symmetry = 7) {
  const rhombi = generateMultigrid(width, height, symmetry)
  if (rhombi.length === 0) return []
  return symmetry === 7 ? shieldSubgrid(rhombi, 7) : subtile(rhombi, { fold: symmetry === 8 ? 4 : symmetry }).shapes
}

// The multigrid's tiles scale linearly with min(width, height) and nothing
// else, so generate once per symmetry at a reference size and rescale.
const REF = 1000
const cache = new Map()
export function getSubgrid(width, height, symmetry = 7) {
  if (!cache.has(symmetry)) cache.set(symmetry, generateSubgrid(REF, REF, symmetry))
  const k = Math.min(width, height) / REF
  return cache.get(symmetry).map(([pts, meta]) => [pts.map(([x, y]) => [x * k, y * k]), meta])
}
