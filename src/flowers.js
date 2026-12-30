// Flowers fill: one flower per tile, whose petals share out the whole tile.
//
// After art nouveau exercises in filling a square with one flower: the eye
// sits off centre, seams sweep from it to the tile's edge in S curves, one
// petal is larger than the rest, and a dark line with a light rim inside runs
// round every piece like cloisonné.
//
// Petals are plain shapes from the eye towards the corners, stacked like
// cards: the big one in front, the next ones hooking round behind it. The
// pieces are what shows of each, split exactly, so nothing overlaps and the
// same pieces serve paint, bevels and cut paper. With Open above 0 the petals
// stop short of the tile and the ground shows between them.

import { referenceEdgeLength } from './hankin.js'
import { boundaryEdges, buildCutRegion } from './cutPaper.js'
import { add, sub, scale, norm, dot, cross, dist, lerp, centroid, signedArea, pointInPolygon, distToBoundary, bounds, insetPolygon, insetRegions, facesFromSegments, simplifyPolyline, hashString01 } from './geom/index.js'
import { tileFill } from './palette.js'
import { plantBases } from './nouveauPlants.js'
import { fillOp, loop, renderCanvas, renderSVG } from './layers/paint.js'

export const FLOWERS_DEFAULTS = {
  petals: 0, sway: 0.6, offset: 0.5, big: 0.6, open: 0.6, ruffle: 0.4, eye: true,
  turn: 'vary', seed: 1, weight: 0.04, scheme: 'iris', rim: true,
}

// line: the leading. petal: three tones, taken in turn. ground: the pieces
// between open petals.
export const FLOWERS_SCHEMES = {
  blush:     { line: '#4d6b3c', rim: '#f6eedd', petal: ['#e39a86', '#e09480', '#e5a08d'], ground: '#a9b98a', eye: '#d9a03f' },
  narcissus: { line: '#47683a', rim: '#d9dba0', petal: ['#f3f0df', '#ece8d2', '#f8f5e8'], ground: '#25233f', eye: '#d8963c' },
  iris:      { line: '#1d1f2e', rim: null, petal: ['#c3b8cb', '#b6aac1', '#cfc6d5'], ground: '#52793f', eye: '#efd89a' },
  sage:      { line: '#453f35', rim: '#ece7d6', petal: ['#a5a78a', '#979a7d', '#b2b498'], ground: '#6c6f58', eye: '#d9cfa6' },
  ink:       { line: '#2b2620', rim: null, petal: ['#f3ecd8', '#f3ecd8', '#f3ecd8'], ground: '#a39c8b', eye: '#f3ecd8' },
}

const Z_LINE = -2
const Z_INK = -0.75
const BATCH = 120
const TAU = 2 * Math.PI

const withDefaults = o => ({ ...FLOWERS_DEFAULTS, ...Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) })

// Distance from p along d to the outline.
function reach(p, d, poly) {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], e = sub(poly[(i + 1) % poly.length], a), den = cross(d, e)
    if (Math.abs(den) < 1e-12) continue
    const w = sub(a, p), t = cross(w, e) / den, u = cross(w, d) / den
    if (t > 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 && t < best) best = t
  }
  return Number.isFinite(best) ? best : 0
}

// Drops the tiny thorns that noding leaves: near U-turns on a short side.
function despike(pts, len) {
  let p = pts
  for (let again = true; again && p.length > 3;) {
    again = false
    for (let i = 0; i < p.length; i++) {
      const a = sub(p[i], p[(i + p.length - 1) % p.length]), b = sub(p[(i + 1) % p.length], p[i])
      const la = Math.hypot(a[0], a[1]), lb = Math.hypot(b[0], b[1]), short = Math.min(la, lb)
      if (short < len * 0.01 || (short < len && dot(a, b) < -0.3 * la * lb)) { p = p.filter((_, j) => j !== i); again = true; break }
    }
  }
  return p
}

// Where a moved outline crosses itself (tight hollows and corners) some points
// lie closer than d to the old one. The part to keep is the largest loop.
function untangle(moved, pts, d) {
  if (moved.every(p => distToBoundary(p, pts) >= d)) return moved
  const eps = d * 1e-3
  const faces = facesFromSegments(moved.map((p, i) => [p, moved[(i + 1) % moved.length]]), eps)
  return faces.reduce((a, f) => !a || f.area > a.area ? f : a, null)?.pts ?? []
}

// Grows a shape by r with round corners.
function grow(pts, r) {
  const n = pts.length, out = []
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = norm(sub(p, pts[(i + n - 1) % n])), b = norm(sub(pts[(i + 1) % n], p))
    const turn = Math.atan2(cross(a, b), dot(a, b)), from = Math.atan2(-a[0], a[1])
    if (turn > 0) {
      const k = Math.max(1, Math.ceil(turn / 0.3))
      for (let j = 0; j <= k; j++) out.push(add(p, scale([Math.cos(from + turn * j / k), Math.sin(from + turn * j / k)], r)))
    } else {
      const m = from + turn / 2, l = r / Math.max(0.5, Math.cos(turn / 2))
      out.push(add(p, scale([Math.cos(m), Math.sin(m)], l)))
    }
  }
  return untangle(out, pts, r * 0.98)
}

// Moves a smooth outline inwards by d.
function shrink(pts, d) {
  const n = pts.length
  return untangle(pts.map((p, i) => {
    const t = norm(sub(pts[(i + 1) % n], pts[(i + n - 1) % n]))
    return add(p, scale([-t[1], t[0]], d))
  }), pts, d * 0.9)
}

// What is left of a cell when it keeps d off its outline, with corners of
// radius r; narrow cells take a smaller radius. A cell that pinches gives
// several parts.
function pieces(cell, d, r, E) {
  for (const k of [1, 0.5, 0.2]) {
    const parts = insetRegions(cell, d + r * k, E * 1e-4).map(p => despike(p, E * 0.02)).filter(p => p.length > 2 && signedArea(p) > 0)
    const area = parts.reduce((s, p) => s + signedArea(p), 0)
    if (area > 0 && (k < 0.3 || area > signedArea(cell) * 0.25)) {
      // Parts either side of a pinch can run into each other again once
      // rounded: the larger one stays.
      const out = []
      for (const p of parts.sort((a, b) => signedArea(b) - signedArea(a))) {
        const q = simplifyPolyline(grow(p, r * k), E * 0.0014, true)
        if (!out.some(o => q.some(x => pointInPolygon(x, o)))) out.push(q)
      }
      if (k > 0.3 && out.some(q => q.some(x => !pointInPolygon(x, cell)))) continue
      return out.filter(q => q.every(x => pointInPolygon(x, cell)))
    }
  }
  return []
}

// A petal from H: narrow at the eye, widest past the middle, round at the
// tip, along a midline that sets out in one direction and hooks into another.
// Half-widths differ on both sides (wl, wr).
function petalShape(H, dir, len, wl, wr, hook, ruffle) {
  const u = [Math.cos(dir), Math.sin(dir)], s = [-u[1], u[0]], P = 36
  const mid = t => add(H, add(scale(u, len * t), scale(s, hook * len * 4 * t * (1 - t) * (1 - 0.35 * t))))
  const side = [[], []]
  for (let i = 0; i <= P; i++) {
    const t = Math.sin(Math.PI / 2 * i / P), k = 1e-3
    const d = norm(sub(mid(Math.min(1, t + k)), mid(Math.max(0, t - k)))), m = mid(t)
    // Obovate, with an elliptic tip.
    const w = t < 0.62 ? Math.sin(Math.PI / 2 * t / 0.62) ** 1.25 : Math.sqrt(Math.max(0, 1 - ((t - 0.62) / 0.38) ** 2))
    const wave = 1 - ruffle * 0.16 * Math.max(0, Math.sin(3.2 * Math.PI * t - 0.5)) * Math.min(1, t * 1.5)
    side[0].push(add(m, scale([-d[1], d[0]], -wr * w * wave)))
    side[1].push(add(m, scale([-d[1], d[0]], wl * w * (2 - wave) * (1 - 0.08 * ruffle))))
  }
  return [...side[0], ...side[1].slice(1, -1).reverse()]
}

// Splits closed shapes { pts, id }, listed front to back, into the pieces that
// show inside the outline v. Shapes with the same id flow together. Returns
// [{ pts, id }], id −1 where there is no shape. Open lines split that ground.
function visible(shapes, lines, v, E) {
  const segs = v.map((p, i) => [p, v[(i + 1) % v.length]])
  const boxes = shapes.map(s => bounds(s.pts))
  const within = (p, b) => p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.y0 && p[1] <= b.y1
  const idAt = p => shapes.find((s, i) => within(p, boxes[i]) && pointInPolygon(p, s.pts))?.id ?? -1
  const run = (a, b, i) => {
    const d = sub(b, a), size = Math.hypot(d[0], d[1])
    if (size < E * 1e-6) return
    const cuts = [0, 1]
    const against = l => l.forEach((p, j) => {
      const e = sub(l[(j + 1) % l.length], p), den = cross(d, e)
      if (Math.abs(den) < 1e-12) return
      const w = sub(p, a), t = cross(w, e) / den, q = cross(w, d) / den
      if (t > 0 && t < 1 && q >= 0 && q <= 1) cuts.push(t)
    })
    against(v)
    shapes.forEach((o, j) => {
      const c = boxes[j]
      if (j !== i && Math.max(a[0], b[0]) >= c.x0 && Math.min(a[0], b[0]) <= c.x1 && Math.max(a[1], b[1]) >= c.y0 && Math.min(a[1], b[1]) <= c.y1) against(o.pts)
    })
    cuts.sort((x, y) => x - y)
    const nudge = scale([-d[1], d[0]], E * 1e-5 / size)
    for (let c = 1; c < cuts.length; c++) {
      if (cuts[c] - cuts[c - 1] < 1e-9) continue
      // A stretch is an edge where the two sides show different shapes.
      const m = lerp(a, b, (cuts[c] + cuts[c - 1]) / 2)
      const edge = i < 0 ? idAt(m) < 0 : idAt(add(m, nudge)) !== idAt(sub(m, nudge))
      if (edge && pointInPolygon(m, v)) segs.push([lerp(a, b, cuts[c - 1]), lerp(a, b, cuts[c])])
    }
  }
  shapes.forEach((s, i) => s.pts.forEach((a, k) => run(a, s.pts[(k + 1) % s.pts.length], i)))
  for (const [a, b] of lines) run(a, b, -1)
  const faces = facesFromSegments(segs, E * 1e-4).map(f => { const q = innerPoint(f.pts); return { ...f, q, id: idAt(q) } })
  // A scrap that touches nothing lies on top of the piece round it: leave it
  // out. (Shape 0 is the eye.)
  return faces.filter(f => f.id === 0 || !faces.some(g => g.area > f.area && pointInPolygon(f.q, g.pts)))
}

// A point well inside a face: the best of a few candidates.
function innerPoint(pts) {
  const n = pts.length, step = Math.max(1, Math.floor(n / 12))
  let best = null, room = -1
  const test = q => { if (pointInPolygon(q, pts)) { const d = distToBoundary(q, pts); if (d > room) { room = d; best = q } } }
  test(centroid(pts))
  for (let i = 0; i < n; i += step) for (let j = i + step; j < n; j += step) test(lerp(pts[i], pts[j], 0.5))
  return best ?? pts[0]
}

const TAU_IN = a => ((a % TAU) + TAU) % TAU

// Everything on one tile, in a frame with the flower's axis along −y and the
// tile's outline wound positively: [{ pts, kind, tone }].
function layout(v, E, o) {
  const n = v.length
  let C = centroid(v)
  if (!pointInPolygon(C, v)) C = innerPoint(v)
  const room = distToBoundary(C, v)
  const H = add(C, scale([0.34, -0.7], o.offset * room))
  const R = a => reach(H, [Math.cos(a), Math.sin(a)], v)
  const south = Math.PI / 2 + 0.25 * o.sway * o.offset

  // One petal opposite the eye's side, one into every corner that is left and
  // more in the widest gaps. Tiles with many corners get an even spread.
  const turnOf = p => TAU_IN(Math.atan2(p[1] - H[1], p[0] - H[0]) - south)
  const tips = v.filter((p, i) => {
    const a = sub(p, v[(i + n - 1) % n]), b = sub(v[(i + 1) % n], p)
    return Math.atan2(cross(a, b), dot(a, b)) > 0.35
  }).map(turnOf).filter(a => a > 0.35 && a < TAU - 0.35).sort((a, b) => a - b)
  const m = o.petals || (tips.length <= 3 ? 4 : tips.length <= 4 ? 5 : tips.length <= 6 ? 6 : 8)
  let dirs = tips.length && tips.length <= m - 1 ? tips.slice() : Array.from({ length: m - 1 }, (_, i) => TAU * (i + 1) / m)
  while (dirs.length < m - 1) {
    const all = [0, ...dirs, TAU]
    let at = 0
    for (let i = 1; i < all.length - 1; i++) if (all[i + 1] - all[i] > all[at + 1] - all[at] + 1e-6) at = i
    dirs.push((all[at] + all[at + 1]) / 2)
    dirs.sort((a, b) => a - b)
  }

  const shapes = [], info = []
  const put = (pts, kind, tone) => { shapes.push({ pts, id: info.length }); info.push({ kind, tone }) }
  const r0 = Math.min(room * 0.24, E * 0.13)
  if (o.eye) put(Array.from({ length: 28 }, (_, i) => { const a = i * TAU / 28; return add(H, [r0 * (0.78 * Math.cos(a) - 0.15 * Math.sin(a)), r0 * 1.08 * Math.sin(a)]) }), 'eye', 0)

  const full = 1 - o.open
  // The big petal is as round as its side of the tile allows.
  const L = R(south) * (1.02 - 0.1 * o.open)
  const belly = add(H, scale([Math.cos(south), Math.sin(south)], L * 0.62))
  const wide = s => Math.min(L * 0.62, reach(belly, [Math.cos(south + s * Math.PI / 2), Math.sin(south + s * Math.PI / 2)], v) * (0.55 + 0.35 * o.big))
  put(petalShape(H, south, L, wide(1), wide(-1), -0.1 * o.sway, o.ruffle * 0.6), 'petal', 0)
  // The others hook round it, nearest in front.
  const all = [0, ...dirs, TAU]
  const rest = dirs.map((d, i) => {
    const s = Math.sin(d), away = Math.min(d, TAU - d) / Math.PI
    const near = 1 - away, len = R(south + d) * (0.97 - 0.14 * o.open + (0.12 + 0.3 * away) * full)
    const span = Math.max(d - all[i], all[i + 2] - d)
    const w = Math.min(len * (0.4 + 0.25 * full * away), len * 0.62 * Math.tan(Math.min(1.1, span / 2)) * (0.85 - 0.15 * o.open + (0.1 + 0.9 * away) * full))
    // The side towards the big petal runs on underneath it.
    const tuck = w * (1 + 1.3 * full * near)
    return { d, wl: s < 0 ? tuck : w, wr: s < 0 ? w : tuck, away: away + (s < 0 ? 0.08 : 0), len, hook: o.sway * (0.62 * Math.sign(s) * near ** 0.7 * Math.min(1, Math.abs(s) * 2) + 0.4 * away) }
  }).sort((a, b) => a.away - b.away)
  rest.forEach((q, i) => { q.id = info.length; put(petalShape(H, south + q.d, q.len, q.wl, q.wr, q.hook, o.ruffle), 'petal', 1 + i % 2) })
  // Filled right up: whatever is left goes to the petal next to it, split along
  // curves between the petals.
  if (o.open < 0.02) {
    const far = 4 * E * Math.max(1, Math.sqrt(signedArea(v)) / E)
    const order = [...rest].sort((a, b) => a.d - b.d)
    const line = i => {
      const p = order[i - 1], q = order[i]
      const dir = south + (!p ? 0 : !q ? TAU : (p.d + q.d) / 2), hook = p && q ? (p.hook + q.hook) / 2 : 0
      const u = [Math.cos(dir), Math.sin(dir)], len = R(dir)
      return Array.from({ length: 25 }, (_, k) => { const t = k / 24 * 1.2; return add(H, add(scale(u, len * t), scale([-u[1], u[0]], hook * len * 4 * t * (1 - t) * (1 - 0.35 * t)))) }).concat([add(H, scale(u, far))])
    }
    order.forEach((q, i) => {
      const a = line(i), b = line(i + 1), from = south + (i ? (order[i - 1].d + q.d) / 2 : 0), to = south + (i + 1 < order.length ? (q.d + order[i + 1].d) / 2 : TAU)
      const arc = Array.from({ length: 5 }, (_, k) => { const g = from + (to - from) * (k + 1) / 6; return add(H, scale([Math.cos(g), Math.sin(g)], far)) })
      shapes.push({ pts: [...a, ...arc, ...b.slice(1).reverse()], id: q.id })
    })
  }
  // Open petals are held by a line from each tip to the outline.
  const lines = o.open < 0.02 ? [] : [{ d: 0, len: L }, ...rest].map(q => {
    const u = [Math.cos(south + q.d), Math.sin(south + q.d)]
    return [add(H, scale(u, q.len * 0.9)), add(H, scale(u, R(south + q.d) * 1.02))]
  })
  return visible(shapes, lines, v, E).map(f => ({ pts: f.pts, ...(info[f.id] ?? { kind: 'ground', tone: 0 }) }))
}

function drawTile(v, E, ref, o) {
  // One line width for the whole tiling, finer only on tiles much smaller than
  // the rest.
  const L = Math.min(ref, E), w = L * o.weight / 2, rim = o.rim ? L * 0.018 : 0
  const out = []
  for (const c of layout(v, E, o)) {
    if (signedArea(c.pts) < E * E * (c.kind === 'ground' ? 0.008 : 0.002)) continue
    for (const pts of pieces(c.pts, w, E * (c.kind === 'petal' ? 0.06 : 0.02), E)) {
      const core = rim ? shrink(pts, rim) : pts
      if (core.length > 2 && signedArea(core) > E * E * 0.002) out.push({ kind: c.kind, tone: c.tone, pts, core })
    }
  }
  return out
}

// ── Whole tiling ────────────────────────────────────────────────────────────

const cache = new WeakMap()

// { tiles, parts: [{ kind, tone, pts, core }], ref }
export function getFlowersGeometry(shapes, opts) {
  const o = withDefaults(opts)
  const key = [o.petals, o.sway, o.offset, o.big, o.open, o.ruffle, o.eye, o.turn, o.seed, o.weight, o.rim].join('|')
  const hit = cache.get(shapes)
  if (hit?.key === key) return hit.geom
  const geom = { tiles: [], parts: [], ref: referenceEdgeLength(shapes) }
  // Congruent tiles share one drawing, however the flower is turned.
  const drawn = new Map()
  for (const shape of shapes) {
    let v = shape[0]
    if (!v || v.length < 3) continue
    geom.tiles.push({ verts: v, shape })
    if (signedArea(v) < 0) v = v.slice().reverse()
    const clear = shape[1]?.clear ?? 0
    if (clear) v = insetPolygon(v, clear)?.pts
    if (!(v?.length >= 3)) continue
    const n = v.length, C = centroid(v)
    const all = plantBases(v), cls = all.reduce((m, b) => Math.min(m, b.cls), Infinity)
    const good = all.filter(b => b.cls === cls)
    const roll = s => hashString01(`${Math.round(C[0])},${Math.round(C[1])},${s}`, o.seed)
    const vary = o.turn === 'vary'
    const base = vary ? good[Math.floor(roll('turn') * good.length)] : good.reduce((m, b) => b.up > m.up + 1e-6 ? b : m)
    const flip = vary && roll('flip') < 0.5 ? -1 : 1
    const B = base.corner ? v[base.index] : lerp(v[base.index], v[(base.index + 1) % n], 0.5)
    const y = scale(norm(sub(C, B)), -1), x = scale([y[1], -y[0]], flip)
    let local = v.map((_, i) => { const d = sub(v[(i + base.index) % n], C); return [dot(d, x), dot(d, y)] })
    if (flip < 0) { local.reverse(); local = [...local.slice(-1), ...local.slice(0, -1)] }
    const id = local.map(p => `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`).sort().join(' ')
    let d = drawn.get(id)
    if (!d) {
      const area = Math.abs(signedArea(v)), mean = v.reduce((a, p, i) => a + dist(p, v[(i + 1) % n]), 0) / n
      drawn.set(id, d = drawTile(local, Math.min(Math.max(mean, Math.sqrt(area) * 0.4), Math.sqrt(area) * 1.2), geom.ref, o))
    }
    const put = l => { const out = l.map(p => [C[0] + p[0] * x[0] + p[1] * y[0], C[1] + p[0] * x[1] + p[1] * y[1]]); return flip < 0 ? out.reverse() : out }
    for (const q of d) geom.parts.push({ kind: q.kind, tone: q.tone, pts: put(q.pts), core: q.core && put(q.core) })
  }
  cache.set(shapes, { key, geom })
  return geom
}

// Paint ops, shared by the legacy draw path and the layer engine.
export function flowersPaint(shapes, opts) {
  const o = withDefaults(opts)
  const g = getFlowersGeometry(shapes, o)
  const byTile = o.scheme === 'tiles'
  const sch = FLOWERS_SCHEMES[byTile ? 'ink' : o.scheme] ?? FLOWERS_SCHEMES.blush
  const ops = []
  const fill = (paths, color, group, z) => {
    for (let i = 0; i < paths.length; i += BATCH) ops.push(fillOp(paths.slice(i, i + BATCH), { color, exportColor: color }, { group, z }))
  }
  fill(g.tiles.map(t => loop(t.verts)), sch.line, 'flowers-line', Z_LINE)
  if (o.rim && sch.rim) fill(g.parts.map(p => loop(p.pts)), sch.rim, 'flowers-rim', Z_INK)
  const core = p => loop((sch.rim ? p.core : p.pts))
  const pick = (kind, tone) => g.parts.filter(p => p.kind === kind && (tone === undefined || p.tone === tone)).map(core)
  fill(pick('ground'), sch.ground, 'flowers-ground', Z_INK)
  for (const tone of [0, 1, 2]) fill(pick('petal', tone), sch.petal[tone], 'flowers', Z_INK)
  fill(pick('eye'), sch.eye, 'flowers-eye', Z_INK)
  return ops
}

export function drawFlowers(ctx, shapes, opts, scale = 1) {
  renderCanvas(ctx, flowersPaint(shapes, opts), scale)
}

export function getFlowersSVG(shapes, opts, scale = 1) {
  return '\n' + renderSVG(flowersPaint(shapes, opts), scale)
}

// The leading is the paper, every piece a slot. Slots never touch, so it stays
// one sheet.
export function getFlowersCutContours(shapes, opts) {
  const g = getFlowersGeometry(shapes, opts)
  const inset = shapes.reduce((m, s) => Math.max(m, s[1]?.inset ?? 0), 0)
  const sheet = buildCutRegion(boundaryEdges(shapes), Math.max(g.ref * 0.08, inset * 1.1), { eps: g.ref * 1e-4 }).filter(c => signedArea(c) < 0)
  return [...sheet, ...g.parts.map(p => signedArea(p.pts) < 0 ? p.pts.slice().reverse() : p.pts)]
}
