// Art nouveau fill: a whiplash rosette in every tile.
//
// Jugendstil line ornament, after the border and panel designs of the 1890s:
// every line is a ribbon of one width with a dark outline, lines merge where
// they meet (no weave), stems end in stylised blooms and long sweeping
// "whiplash" curves roll into spirals.
//
//   • Centre ring — a circle round the tile's vertex centroid C.
//   • Stems — one per edge, from the ring straight out to the edge midpoint
//     M, so it runs on into the neighbouring tile's stem. Stems and rings
//     make one connected network (paper cutting, the Gaps output).
//   • Blooms — on each stem, opening towards the edge: Fan (a ginkgo fan with
//     ribs and a crossbar under the neck), Tulip (two outer petals round a
//     pointed one) or Lily (a long petal and two side petals rolling into
//     curls). Each is placed along the stem where it can be widest without
//     touching the spirals, and dropped where there is no room.
//   • Whiplashes — one spiral per corner, on the line from the corner to C,
//     as big as the corner allows without crossing an edge or a stem. Each
//     edge sends a long curve from the ring, a little round from its stem,
//     into the spiral of its next corner, winding the way it was already
//     turning, so the tile reads as a pinwheel.
//
// Sizes follow each tile; the line width is a fraction of the tiling's
// reference edge length, like every other band. Pieces that do not fit are
// dropped tile by tile, so every tiling works, non-convex tiles included.
// There is no randomness. Congruent tiles share one build (tileLines).

import { referenceEdgeLength } from './hankin.js'
import { centroid, pointInPolygon, distToBoundary, distToSegment } from './geom/index.js'
import { tileFill } from './palette.js'
import { fillOp, strokeOp, loop, polyline, renderCanvas, renderSVG } from './layers/paint.js'

export const NOUVEAU_DEFAULTS = {
  bloom: 'fan', curl: 1, reach: 0.6, width: 0.03, ring: true, whip: true, scheme: 'gold', style: 'outline',
}

// Colour schemes: [ground, ribbon, outline].
export const NOUVEAU_SCHEMES = {
  gold:  { ground: '#1b2248', ink: '#e3bd5f', line: '#0a0d1f' },
  paper: { ground: '#f3ecd8', ink: '#f3ecd8', line: '#2b2620' },
  blush: { ground: '#1d1b1c', ink: '#f2d4c4', line: '#1d1b1c' },
  green: { ground: '#20352c', ink: '#d9c98e', line: '#0f1a15' },
}

const OUTLINE = 0.32   // outline line each side, as a fraction of the ribbon width
// Paint order in the layer graph (see knotFill.js): ground under face fills,
// ribbons under bevels, so steps fed by this node's outputs show.
const Z_GROUND = -2
const Z_LINE = -0.8
const Z_RIBBON = -0.75

function withDefaults(o) {
  return { ...NOUVEAU_DEFAULTS, ...Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) }
}

// ── Small vector helpers ────────────────────────────────────────────────────

const add = (a, b) => [a[0] + b[0], a[1] + b[1]]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const mul = (a, s) => [a[0] * s, a[1] * s]
const len = a => Math.hypot(a[0], a[1])
const unit = a => { const l = len(a); return l ? [a[0] / l, a[1] / l] : [0, 0] }
const perp = a => [-a[1], a[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]

function cubic(P, C1, C2, Q, n = 24) {
  const out = []
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
    out.push([a * P[0] + b * C1[0] + c * C2[0] + d * Q[0], a * P[1] + b * C1[1] + c * C2[1] + d * Q[1]])
  }
  return out
}

function circle(C, r, n = 48) {
  const out = []
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2
    out.push([C[0] + r * Math.cos(a), C[1] + r * Math.sin(a)])
  }
  return out
}

// Local frame: origin O, x = side (unit), y = up (unit). Maps [x, y] to world.
const frame = (O, side, up) => ([x, y]) => [O[0] + side[0] * x + up[0] * y, O[1] + side[1] * x + up[1] * y]

// ── Whiplash ────────────────────────────────────────────────────────────────

// Spiral round S starting at its top (S + r·up), heading along `side`,
// winding inwards for `turns` turns down to a fifth of its radius.
function spiral(S, r, side, up, turns, end = 0.25) {
  const Phi = turns * Math.PI * 2
  const k = Math.log(1 / end) / Phi
  const steps = Math.max(12, Math.round(turns * 40))
  const out = []
  for (let i = 0; i <= steps; i++) {
    const phi = (i / steps) * Phi
    const rho = r * Math.exp(-k * phi)
    const c = Math.cos(phi), s = Math.sin(phi)
    out.push([S[0] + rho * (c * up[0] + s * side[0]), S[1] + rho * (c * up[1] + s * side[1])])
  }
  return out
}

// One whiplash from B (on the ring, heading out along a) into the corner V
// of the edge with midpoint M and inward normal n. It sweeps out beside the
// bloom and enters the spiral at its edge-side top, moving towards the
// corner, so the turn never reverses.
// A whiplash from P (heading along t0) into a spiral round S of radius r:
// a long cubic that arrives beside S, then winds inwards the same way it
// was turning, so the curve never reverses its bend.
function whiplash(P, t0, S, r, o, sense) {
  const toS = unit(sub(S, P))
  // Arrive heading past S: the direction to S turned away from the bend.
  const ang = -sense * 0.9
  const tE = [toS[0] * Math.cos(ang) - toS[1] * Math.sin(ang), toS[0] * Math.sin(ang) + toS[1] * Math.cos(ang)]
  // The centre lies on the bend's side of the arrival tangent.
  const toCentre = sense > 0 ? [-tE[1], tE[0]] : [tE[1], -tE[0]]
  const E = sub(S, mul(toCentre, r))
  const sp = spiral(S, r, tE, mul(toCentre, -1), o.curl, 0.3)
  const d = len(sub(E, P))
  const sweep = cubic(P, add(P, mul(t0, d * 0.5)), sub(E, mul(tE, d * 0.45)), E, 32)
  return [...sweep, ...sp.slice(1)]
}

// ── Blooms ──────────────────────────────────────────────────────────────────

// Each bloom is drawn in a frame at the neck N with y along the stem towards
// the edge, of height h (neck to tip) and half-width hw at the top. Returns
// centrelines.
function bloomLines(kind, N, a, h, hw, w) {
  const side = perp(a)
  const f = frame(N, side, a)
  const lines = []
  const neck = Math.min(hw * 0.25, w * 1.4)
  if (kind === 'fan') {
    // Ginkgo fan: sides flaring out in a concave curve, a scalloped top and
    // ribs fanning from the neck.
    const lobes = hw > 9 * w ? 5 : 3
    const topY = x => h * (0.86 - 0.14 * (x * x) / (hw * hw))
    const top = []
    for (let i = 0; i <= lobes * 8; i++) {
      const t = i / (lobes * 8)
      const x = -hw + 2 * hw * t
      const scallop = Math.abs(Math.sin(t * lobes * Math.PI)) * Math.min(h * 0.14, (hw / lobes) * 0.7)
      top.push([x, topY(x) + scallop])
    }
    const sideL = cubic([-neck, 0], [-neck, h * 0.35], [-hw * 0.7, topY(hw) * 0.7], [-hw, topY(hw)], 14)
    const sideR = sideL.map(([x, y]) => [-x, y]).reverse()
    lines.push([...sideL, ...top.slice(1), ...sideR.slice(1)].map(f))
    for (let j = 1; j < lobes; j++) {
      const x = -hw + 2 * hw * j / lobes
      lines.push(cubic([0, h * 0.06], [x * 0.1, h * 0.35], [x * 0.75, topY(x) * 0.75], [x, topY(x)], 14).map(f))
    }
    // Crossbar under the neck.
    lines.push([f([-neck * 2.2, -h * 0.04]), f([neck * 2.2, -h * 0.04])])
  } else if (kind === 'tulip') {
    // Tulip: two outer petals and a pointed middle one.
    const outerL = [
      ...cubic(f([0, 0]), f([-hw * 1.15, h * 0.1]), f([-hw * 1.1, h * 0.75]), f([-hw * 0.7, h]), 20),
      ...cubic(f([-hw * 0.7, h]), f([-hw * 0.55, h * 0.75]), f([-hw * 0.35, h * 0.6]), f([-hw * 0.15, h * 0.55]), 12).slice(1),
    ]
    const outerR = outerL.map(p => mirror(p, N, a))
    lines.push(outerL, outerR)
    lines.push([
      ...cubic(f([0, h * 0.05]), f([-hw * 0.65, h * 0.3]), f([-hw * 0.45, h * 0.8]), f([0, h]), 18),
      ...cubic(f([0, h]), f([hw * 0.45, h * 0.8]), f([hw * 0.65, h * 0.3]), f([0, h * 0.05]), 18).slice(1),
    ])
  } else if (kind === 'lily') {
    // Lily: a tall central petal and two side petals that sweep out and
    // roll over into curls.
    lines.push([
      ...cubic(f([0, 0]), f([-hw * 0.85, h * 0.3]), f([-hw * 0.45, h * 0.8]), f([0, h * 1.02]), 18),
      ...cubic(f([0, h * 1.02]), f([hw * 0.45, h * 0.8]), f([hw * 0.85, h * 0.3]), f([0, 0]), 18).slice(1),
    ])
    const cr = Math.min(hw * 0.4, h * 0.24)
    if (cr > 1.2 * w) {
      for (const sx of [1, -1]) {
        const S = f([sx * (hw * 1.05 - cr), h * 0.58])
        const sp = spiral(S, cr, mul(side, sx), a, 1.1, 0.3)
        const E = sp[0]
        lines.push([...cubic(f([0, 0]), f([sx * hw * 0.15, h * 0.45]), sub(E, mul(side, sx * hw * 0.45)), E, 18), ...sp.slice(1)])
      }
    }
  }
  return lines
}

// Mirror p in the line through N along a.
function mirror(p, N, a) {
  const d = sub(p, N)
  const t = dot(d, a)
  const q = add(N, mul(a, t))
  return [2 * q[0] - p[0], 2 * q[1] - p[1]]
}

// ── One tile ────────────────────────────────────────────────────────────────

function buildTile(vertsIn, o, w) {
  const verts = vertsIn
  const n = verts.length
  const C = centroid(verts)
  const lines = []
  if (!pointInPolygon(C, verts)) return { lines, verts: vertsIn }
  const inr = distToBoundary(C, verts)
  const ringOn = o.ring && inr > 6 * w
  const rc = ringOn ? Math.max(0.22 * inr, 1.5 * w) : 0
  if (ringOn) lines.push(circle(C, rc))
  // Corner spirals: one per corner, on the line from the corner to C, as big
  // as the corner allows.
  const spirals = verts.map((V, j) => {
    const P = verts[(j + n - 1) % n], Q = verts[(j + 1) % n]
    const toC = sub(C, V)
    const dc = len(toC)
    const S = add(V, mul(toC, 0.42 * o.reach / NOUVEAU_DEFAULTS.reach))
    if (!pointInPolygon(S, verts)) return null
    // Clear of both edges and both stems (C to the edge midpoints).
    const mp = [(P[0] + V[0]) / 2, (P[1] + V[1]) / 2], mq = [(Q[0] + V[0]) / 2, (Q[1] + V[1]) / 2]
    const r = Math.min(distToLine(S, V, P), distToLine(S, V, Q), distToBoundary(S, verts), len(sub(S, C)) - rc,
      distToSegment(S, C, mp), distToSegment(S, C, mq)) * 0.85 - w
    return r > 1.5 * w && dc > 0 ? { S, r } : null
  })
  for (let i = 0; i < n; i++) {
    const A = verts[i], B = verts[(i + 1) % n]
    const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]
    const D = len(sub(M, C))
    if (D - rc < 5 * w) continue
    const a = unit(sub(M, C))          // outwards, centre to edge
    const base = add(C, mul(a, rc))    // where the stem leaves the ring
    const sp = spirals[(i + 1) % n]
    // Bloom on the axis, placed where it can be widest between the spirals.
    let best = null
    const yn0 = rc + Math.max(0.06 * (D - rc), w)
    for (let k = 0; k <= 8; k++) {
      const yt = D * (0.5 + 0.05 * k) - w
      if (yt - yn0 < 4 * w) continue
      const T = add(C, mul(a, yt))
      let room = Math.min(distToLine(T, C, A), distToLine(T, C, B), distToBoundary(T, verts) * 2)
      for (const q of [spirals[i], sp]) if (q) room = Math.min(room, len(sub(q.S, T)) - q.r - w)
      const hw = Math.min(room * 0.85, (yt - yn0) * 0.5) - w
      if (!best || hw > best.hw + 0.5 * w) best = { yt, hw }
    }
    const kind = o.bloom
    const bloomOn = kind !== 'none' && best && best.hw > 2 * w
    if (bloomOn) {
      const { yt, hw } = best
      const yn = Math.max(yn0, yt - 2.4 * hw)
      const N = add(C, mul(a, yn)), T = add(C, mul(a, yt))
      if (yn > rc + 0.1 * w) lines.push([base, N])
      lines.push(...bloomLines(kind, N, a, yt - yn, hw, w))
      lines.push([T, M])
    } else {
      lines.push([base, M])
    }
    if (o.whip && sp) {
      // From the ring, a little round from the stem towards the next corner,
      // out in a long sweep into that corner's spiral.
      const sgn = Math.sign(a[0] * (B[1] - M[1]) - a[1] * (B[0] - M[0])) || 1
      const half = Math.atan2(len(sub(B, M)), D) * 0.45
      const ang = Math.atan2(a[1], a[0]) + sgn * half
      const ra = [Math.cos(ang), Math.sin(ang)]
      const P = add(C, mul(ra, rc))
      lines.push(whiplash(P, ra, sp.S, sp.r, o, sgn))
    }
  }
  return { lines, verts: vertsIn }
}

function distToLine(p, a, b) {
  const d = unit(sub(b, a))
  const q = sub(p, a)
  return Math.abs(q[0] * d[1] - q[1] * d[0])
}

function angGap(a, b) {
  let d = Math.abs(a - b) % (Math.PI * 2)
  if (d > Math.PI) d = Math.PI * 2 - d
  return d
}

// ── Whole tiling ────────────────────────────────────────────────────────────

const tileCache = new WeakMap()
let classCache = { key: null, map: new Map() }

export function nouveauRibbonWidth(shapes, opts) {
  return referenceEdgeLength(shapes) * withDefaults(opts).width
}

// Congruent tiles (rotated and moved, not mirrored) get the same lines, so
// each tile is built once per shape in a canonical frame (vertex 0 at the
// origin, edge 0 along +x) and stamped onto every copy.
function tileLines(v, o, w, key) {
  const [x0, y0] = v[0]
  const ang = Math.atan2(v[1][1] - y0, v[1][0] - x0)
  const c = Math.cos(ang), s = Math.sin(ang)
  const canon = v.map(([x, y]) => [(x - x0) * c + (y - y0) * s, -(x - x0) * s + (y - y0) * c])
  const ck = canon.map(([x, y]) => `${Math.round(x * 100)},${Math.round(y * 100)}`).join(';')
  if (classCache.key !== key) classCache = { key, map: new Map() }
  let lines = classCache.map.get(ck)
  if (!lines) { lines = buildTile(canon, o, w).lines; classCache.map.set(ck, lines) }
  return lines.map(l => l.map(([x, y]) => [x0 + x * c - y * s, y0 + x * s + y * c]))
}

// Geometry for every tile: { verts, shape, lines }.
export function getNouveauGeometry(shapes, opts) {
  const o = withDefaults(opts)
  const w = nouveauRibbonWidth(shapes, o)
  const key = [o.bloom, o.curl, o.reach, o.ring, o.whip, w.toFixed(4)].join('|')
  const out = []
  for (const shape of shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    let g = tileCache.get(shape)
    if (!g || g.key !== key) { g = { key, geom: { verts: v, lines: tileLines(v, o, w, key) } }; tileCache.set(shape, g) }
    out.push({ ...g.geom, shape })
  }
  return out
}

// Paint ops, shared by the legacy draw path and the layer engine: ground,
// then every line stroked wide in the outline colour, then narrower in the
// ribbon colour, so lines merge where they meet. Solid style skips the
// outline (a paper-cut look).
export function nouveauPaint(shapes, opts) {
  const o = withDefaults(opts)
  const geom = getNouveauGeometry(shapes, o)
  if (!geom.length) return []
  const w = nouveauRibbonWidth(shapes, o)
  const sch = NOUVEAU_SCHEMES[o.scheme] ?? NOUVEAU_SCHEMES.gold
  const ops = []
  if (o.scheme === 'tiles') {
    const byCol = new Map()
    for (const g of geom) {
      const col = tileFill(g.shape, 1)
      if (!byCol.has(col)) byCol.set(col, [])
      byCol.get(col).push(loop(g.verts))
    }
    for (const [col, paths] of byCol) ops.push(fillOp(paths, { color: col, exportColor: col }, { group: 'nouveau-ground', z: Z_GROUND }))
  } else {
    ops.push(fillOp(geom.map(g => loop(g.verts)), { color: sch.ground, exportColor: sch.ground }, { group: 'nouveau-ground', z: Z_GROUND }))
  }
  const ink = o.scheme === 'tiles' ? NOUVEAU_SCHEMES.gold.ink : sch.ink
  const line = o.scheme === 'tiles' ? NOUVEAU_SCHEMES.gold.line : sch.line
  // Batch paths so one canvas path never holds too many subpaths.
  const all = geom.flatMap(g => g.lines.map(polyline))
  const batches = []
  for (let i = 0; i < all.length; i += 500) batches.push(all.slice(i, i + 500))
  if (o.style !== 'solid') {
    for (const b of batches) ops.push(strokeOp(b, { color: line, exportColor: line, width: w * (1 + 2 * OUTLINE), cap: 'round', join: 'round' }, { group: 'nouveau-line', z: Z_LINE }))
  }
  for (const b of batches) ops.push(strokeOp(b, { color: ink, exportColor: ink, width: w, cap: 'round', join: 'round' }, { group: 'nouveau-ribbon', z: Z_RIBBON }))
  return ops
}

export function drawNouveau(ctx, shapes, opts, scale = 1) {
  renderCanvas(ctx, nouveauPaint(shapes, opts), scale)
}

export function getNouveauSVG(shapes, opts, scale = 1) {
  return '\n' + renderSVG(nouveauPaint(shapes, opts), scale)
}

// Centrelines of every line: what cut paper cuts (at the cut-paper width)
// and what the Gaps / Centres faces are traced from. Stems cross each edge
// and meet the blooms and ring, so the faces are the spaces round tiling
// vertices, never a whole tile.
export function getNouveauCentrelines(shapes, opts) {
  return getNouveauGeometry(shapes, opts).flatMap(g => g.lines)
}
