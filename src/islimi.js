// Islimi (arabesque) infill.
//
// Islimi is the vegetal half of Islamic ornament: a vine that coils into
// spirals, throws off smaller counter-turning spirals, and fills the leftover
// space with split leaves (rumi) and buds. Here it grows inside every region
// between the Hankin straps (an engine Faces → Paint layer, see
// src/layers/islimi.js), so the geometric strapwork and
// the vine read as two layers, as on a tiled dado or a carved minbar panel.
//
// Growth, per region, is a greedy "largest empty circle" packing on a small
// distance field (after Wong, Zongker & Salesin, "Computer-Generated Floral
// Ornament", 1998, simplified):
//
//   1. The field holds, at each grid point inside the face, the distance to
//      the face outline less a clearance margin (the gap faces it gets already
//      stop at the band edges), so nothing grows into the straps.
//   2. The deepest point seeds the main spiral, coiling inward from almost the
//      full free radius to a bud.
//   3. While the deepest remaining point is at least `detail` × the main
//      radius, a smaller spiral turning the other way is grown there and
//      joined to the nearest point of the existing vine by an S-shaped stem
//      that leaves the vine along its tangent and enters the new spiral along
//      its starting direction (so the joins are smooth). A stem that would
//      cross the face outline is dropped and the spiral floats free.
//   4. With leaves on, remaining pockets get a curved, asymmetric leaf rooted
//      on the nearest vine point and reaching into the pocket. Leaves that
//      would hit the outline or other growth are shrunk, then given up on.
//
// Every element updates the field, so later growth keeps a gap from it.
//
// Congruent faces under translation get identical vines (cached per
// translation-normalised outline), so periodic tilings read like a repeat
// pattern. The random choices (start angle, chirality, leaf curl) are seeded
// from the global seed and the face's shape, so a reshuffle changes all of
// them at once and the first render is deterministic.

import { loop } from './layers/paint.js'
import { mulberry32, hashString, pointInPolygon } from './geom/index.js'

// ── Small helpers ───────────────────────────────────────────────────────────

function distToOutline(x, y, pts) {
  let best = Infinity
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ax = pts[j][0], ay = pts[j][1], bx = pts[i][0], by = pts[i][1]
    const dx = bx - ax, dy = by - ay
    const l2 = dx * dx + dy * dy
    let t = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0
    t = t < 0 ? 0 : t > 1 ? 1 : t
    const ex = ax + t * dx - x, ey = ay + t * dy - y
    const d = ex * ex + ey * ey
    if (d < best) best = d
  }
  return Math.sqrt(best)
}

function bezier(p0, p1, p2, p3, n) {
  const out = []
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
    out.push([
      a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
    ])
  }
  return out
}

// ── Growth in one face ──────────────────────────────────────────────────────

// Hand-drawn irregularity ("Organic"). A wobble bends a spiral away from the
// perfect curve: its radius breathes with two slow random waves and a slight
// oval squash, its tightness varies, and it coils a little faster or slower
// along the way. Everything fades in from the outer end, so the entry point
// and direction (where a stem joins) stay exact, and the radius never exceeds
// the nominal one, so a spiral still fits the disc it was given.
const NO_WOBBLE = { k: 1.25, angle: s => s, radius: () => 1 }
function makeWobble(rng, org) {
  if (!(org > 0)) return NO_WOBBLE
  const f1 = 1.2 + rng() * 1.6, p1 = rng() * 2 * Math.PI
  const f2 = 2.6 + rng() * 2.4, p2 = rng() * 2 * Math.PI
  const sq = (rng() - 0.5) * 0.3 * org, sp = rng() * Math.PI
  const amp = 0.1 * org
  const pace = (rng() - 0.5) * 0.5 * org
  const fade = s => Math.min(1, s / 0.12)
  return {
    k: 1.25 + (rng() - 0.5) * 0.5 * org,
    // Uneven pace: s + pace·s(1−s) keeps both ends fixed.
    angle: s => s + pace * s * (1 - s),
    radius: (s, a) => {
      const w = amp * (0.6 * Math.sin(2 * Math.PI * f1 * s + p1) + 0.4 * Math.sin(2 * Math.PI * f2 * s + p2)) +
        sq * Math.cos(2 * (a - sp))
      // w ∈ [−(amp+|sq|), amp+|sq|], so the factor stays in (1 − 2(amp+|sq|), 1].
      return 1 + fade(s) * (w - amp - Math.abs(sq))
    },
  }
}

// A polyline nudged sideways by a slow random wave that vanishes at both
// ends (amplitude `amp`, world units), so stems meander without moving
// their joins.
function meander(pts, amp, rng) {
  if (!(amp > 0) || pts.length < 3) return pts
  const f = 0.6 + rng() * 1.1, ph = rng() * 2 * Math.PI
  const n = pts.length - 1
  return pts.map((p, i) => {
    if (i === 0 || i === n) return p
    const a = pts[i - 1], b = pts[i + 1]
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
    const t = i / n
    const o = amp * Math.sin(Math.PI * t) ** 2 * Math.sin(2 * Math.PI * f * t + ph)
    return [p[0] - dy / l * o, p[1] + dx / l * o]
  })
}

// Spiral polyline coiling inward from radius ro at angle a0, turning `turns`
// times in direction `chir` (+1 / −1). Returns points and unit tangents.
function spiralPoints(c, ro, a0, chir, turns, wob = NO_WOBBLE) {
  const n = Math.max(32, Math.round(turns * 56))
  const pts = [], tans = []
  const span = turns * 2 * Math.PI
  for (let i = 0; i <= n; i++) {
    const s = i / n
    const a = a0 + chir * wob.angle(s) * span
    const r = ro * Math.pow(1 - 0.86 * s, wob.k) * wob.radius(s, a)
    pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)])
  }
  for (let i = 0; i <= n; i++) {
    const p = pts[Math.max(0, i - 1)], q = pts[Math.min(n, i + 1)]
    const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1
    tans.push([dx / l, dy / l])
  }
  return { pts, tans, budR: ro * Math.pow(0.14, 1.25) }
}

// Asymmetric rumi leaf from base q along unit u, length len, max half-width w,
// curling sideways by `curl` (signed fraction of length).
function leafOutline(q, u, len, w, curl, n = 14, edge = null) {
  const nx = -u[1], ny = u[0]
  const centre = [], half = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const bend = curl * len * Math.sin(Math.PI * t) * (0.4 + 0.6 * t)
    centre.push([q[0] + u[0] * len * t + nx * bend, q[1] + u[1] * len * t + ny * bend])
    // Narrow stalk, fat belly two-thirds out, pointed tip.
    half.push(w * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), 1.1) * (t < 0.08 ? t / 0.08 * 0.5 + 0.5 : 1))
  }
  const left = [], right = []
  for (let i = 0; i <= n; i++) {
    const p = centre[Math.max(0, i - 1)], r = centre[Math.min(n, i + 1)]
    const dx = r[0] - p[0], dy = r[1] - p[1], l = Math.hypot(dx, dy) || 1
    const mx = -dy / l, my = dx / l
    // The outer side (away from the curl) swells more: the rumi split-leaf look.
    // `edge` ({ amp, f, ph }) ripples each side independently: hand-cut lobes.
    const t = i / n
    const rl = edge ? 1 + edge.amp * Math.sin(2 * Math.PI * edge.f * t + edge.ph) : 1
    const rr = edge ? 1 + edge.amp * Math.sin(2 * Math.PI * edge.f * 1.3 * t + edge.ph * 1.7) : 1
    const hl = half[i] * (curl >= 0 ? 0.7 : 1.15) * rl
    const hr = half[i] * (curl >= 0 ? 1.15 : 0.7) * rr
    left.push([centre[i][0] + mx * hl, centre[i][1] + my * hl])
    right.push([centre[i][0] - mx * hr, centre[i][1] - my * hr])
  }
  return { outline: [...left, ...right.reverse()], midrib: centre }
}

// Equal-angle (logarithmic) spiral, as in Wong et al.'s "bamboo spirals":
// r = ro·e^(−bθ), coiling from ro down to 8 % of it over `turns`.
function logSpiralPoints(c, ro, a0, chir, turns, wob = NO_WOBBLE) {
  const n = Math.max(32, Math.round(turns * 56))
  const span = turns * 2 * Math.PI
  const b = Math.log(1 / 0.08) / span
  const pts = [], tans = []
  for (let i = 0; i <= n; i++) {
    const s = i / n, th = s * span
    const a = a0 + chir * wob.angle(s) * span
    const r = ro * Math.exp(-b * th * wob.k / 1.25) * wob.radius(s, a)
    pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)])
  }
  for (let i = 0; i <= n; i++) {
    const p = pts[Math.max(0, i - 1)], q = pts[Math.min(n, i + 1)]
    const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1
    tans.push([dx / l, dy / l])
  }
  return { pts, tans, budR: ro * 0.08 }
}

function circlePts(c, r, n = 20) {
  const out = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI
    out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)])
  }
  return out
}

// Teardrop: round head of radius r at `head`, tail pointing along unit u.
function teardrop(head, u, r, len) {
  const n = 18, out = []
  const nx = -u[1], ny = u[0]
  // Back half of the head: from +normal round through −u to −normal.
  for (let i = 0; i <= n; i++) {
    const p = (i / n) * Math.PI
    out.push([head[0] + r * (Math.cos(p) * nx - Math.sin(p) * u[0]),
              head[1] + r * (Math.cos(p) * ny - Math.sin(p) * u[1])])
  }
  out.push([head[0] + u[0] * len, head[1] + u[1] * len])
  return out
}

// ── Styles ──────────────────────────────────────────────────────────────────
//
// After Wong, Zongker & Salesin's examples. Each style says what sits at a
// growth node (spiral, flower, rosette), how pockets are filled, how strokes
// are weighted, and its colours. The growth itself is shared.
export const ISLIMI_STYLES = {
  // Rumi vine: hairline spirals, curled leaves, gold buds.
  vine: {
    label: 'Vine',
    colors: {
      stem: 'rgba(150,226,170,0.92)', leafFill: 'rgba(150,226,170,0.28)',
      leafStroke: 'rgba(150,226,170,0.85)', bud: 'rgba(236,200,96,0.95)',
    },
  },
  // Bamboo spirals (Wong et al. fig. 12): equal-angle spirals as tapered
  // calligraphic strokes, every gap filled by a smaller counter-turning one.
  bamboo: {
    label: 'Spirals',
    colors: { stem: 'rgba(242,232,206,0.96)', bud: 'rgba(242,232,206,0.96)' },
  },
  // Chinese vase (fig. 9): white chrysanthemum rosettes on curving stems over
  // a red ground, gaps filled with little hooks tipped by teardrops.
  vase: {
    label: 'Vase',
    ground: 'rgba(170,22,28,0.92)',
    colors: {
      stem: 'rgba(255,248,236,0.96)', petalFill: 'rgba(255,248,236,0.22)',
      petalStroke: 'rgba(255,248,236,0.96)', bud: 'rgba(255,248,236,0.96)',
      leafFill: 'rgba(255,248,236,0.9)', leafStroke: 'rgba(255,248,236,0.96)',
    },
  },
  // Flowers & leaves (fig. 10): blue three-petal and pink five-petal flowers
  // on dark stems over a pale ground, dark leaves, and tiny ❞ marks.
  blossom: {
    label: 'Blossom',
    ground: 'rgba(246,240,226,0.94)',
    straps: 'rgba(40,36,44,0.85)',
    colors: {
      stem: 'rgba(26,26,30,0.95)', leafFill: 'rgba(30,98,56,0.95)',
      leafStroke: 'rgba(20,60,36,0.95)', petalA: 'rgba(42,140,190,1)',
      petalB: 'rgba(214,150,190,1)', petalStroke: 'rgba(26,26,30,0.95)',
      centreA: 'rgba(246,170,28,1)', centreB: 'rgba(250,244,236,1)',
      bud: 'rgba(26,26,30,0.95)', mark: 'rgba(26,26,30,0.95)',
    },
  },
}

// ── Growth in one face ──────────────────────────────────────────────────────

// Output primitives (colours are keys into the style's palette):
//   strokes: { pts, w0, w1, color }  — w = 0 is a hairline, otherwise a filled
//            ribbon tapering linearly from w0 (start) to w1 (end);
//   shapes:  { pts, fill, stroke }   — closed outlines (leaves, petals, drops);
//   dots:    { x, y, r, color }.
export function growFace(face, opts, rng) {
  const { margin, gap, turns, detail, leaves, minR, style = 'vine', filigree = false, organic = 0 } = opts
  // Irregularity draws from its own stream, so Organic reshapes curves
  // without moving where elements grow.
  const wrng = opts.wrng ?? rng
  const wob = () => makeWobble(wrng, organic)
  const leafEdge = () => organic > 0 ? { amp: 0.12 * organic, f: 0.7 + wrng() * 0.8, ph: wrng() * 2 * Math.PI } : null
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of face) {
    if (x < minX) minX = x; if (x > maxX) maxX = x
    if (y < minY) minY = y; if (y > maxY) maxY = y
  }
  const h = Math.max(maxX - minX, maxY - minY) / 30
  if (!(h > 0)) return null

  // Distance field on grid points inside the face.
  const gx = [], gy = [], f = []
  const cols = Math.ceil((maxX - minX) / h), rows = Math.ceil((maxY - minY) / h)
  const cell = new Int32Array(cols * rows).fill(-1)
  for (let r = 0; r < rows; r++) {
    for (let q = 0; q < cols; q++) {
      const x = minX + (q + 0.5) * h, y = minY + (r + 0.5) * h
      if (!pointInPolygon([x, y], face)) continue
      const d = distToOutline(x, y, face) - margin
      if (d <= 0) continue
      cell[r * cols + q] = gx.length
      gx.push(x); gy.push(y); f.push(d)
    }
  }
  // Field value at an arbitrary point (nearest grid cell; −∞ inside the
  // outline margin or outside the face).
  const fieldAt = (x, y) => {
    const q = Math.floor((x - minX) / h), r = Math.floor((y - minY) / h)
    if (q < 0 || r < 0 || q >= cols || r >= rows) return -Infinity
    const i = cell[r * cols + q]
    return i < 0 ? -Infinity : f[i]
  }
  if (!f.length) return null
  const N = f.length
  const deepest = (dead) => {
    let bi = -1, bv = 0
    for (let i = 0; i < N; i++) if ((!dead || !dead[i]) && f[i] > bv) { bv = f[i]; bi = i }
    return bi
  }
  const carveDisc = (c, r) => {
    for (let i = 0; i < N; i++) {
      const d = Math.hypot(gx[i] - c[0], gy[i] - c[1]) - r - gap
      if (d < f[i]) f[i] = d
    }
  }
  const carvePolyline = (pl, pad = 0) => {
    for (let i = 0; i < N; i++) {
      let best = f[i]
      for (const p of pl) {
        const d = Math.hypot(gx[i] - p[0], gy[i] - p[1]) - gap - pad
        if (d < best) best = d
      }
      f[i] = best
    }
  }
  const clearOf = (pl, need) => pl.every(([x, y]) => pointInPolygon([x, y], face) && distToOutline(x, y, face) >= need)
  // Clear of the outline and of earlier growth, except within `near` of
  // the point `from` (where a stem leaves the vine it grows from).
  const freeOf = (pl, need, from = null, near = 0) => clearOf(pl, need) &&
    pl.every(([x, y]) => {
      if (from && Math.hypot(x - from[0], y - from[1]) < near) return true
      const v = fieldAt(x, y)
      return v === -Infinity || v > -gap * 0.3
    })
  const killNear = (dead, c, rad) => { for (let j = 0; j < N; j++) if (Math.hypot(gx[j] - c[0], gy[j] - c[1]) < rad) dead[j] = 1 }

  const out = { strokes: [], shapes: [], dots: [] }
  const anchors = [] // vine points that stems and leaves may attach to: { p, t, chir }

  const i0 = deepest()
  if (i0 < 0 || f[i0] < minR) return null
  const R0 = f[i0]
  // Stroke weight for tapered styles, from the main free radius.
  const W = R0 * 0.07

  const addAnchors = (pts, tans, chir, frac = 0.67) => {
    pts.forEach((p, j) => { if (j < pts.length * frac) anchors.push({ p, t: tans[j], chir }) })
  }
  const polyTangents = pl => pl.map((_, j) => {
    const p = pl[Math.max(0, j - 1)], q = pl[Math.min(pl.length - 1, j + 1)]
    const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1
    return [dx / l, dy / l]
  })

  // ── Node elements: what grows at a node of radius R. Returns its entry
  // point and direction (where a stem from the parent arrives) and the radius
  // it occupies. `kind` is 'main', 'side' or 'tendril'.
  let flowerCount = 0
  const makeNode = (c, R, a0, chir, kind) => {
    const u = [Math.cos(a0), Math.sin(a0)]
    if (style === 'vine' || style === 'bamboo' || (style === 'vase' && kind === 'tendril')) {
      const ro = R * (kind === 'main' ? 0.55 : kind === 'side' ? 0.8 : 0.75)
      const tn = kind === 'tendril' ? Math.min(turns, 1.25) : turns
      if (style === 'bamboo') {
        const sp = logSpiralPoints(c, ro, a0, chir, tn, wob())
        const wo = Math.min(W * (ro / R0) * 2.2, ro * 0.16), wi = wo * 0.12
        out.strokes.push({ pts: sp.pts, w0: filigree ? wi : wo, w1: filigree ? wo * 0.9 : wi, color: 'stem' })
        out.dots.push({ x: sp.pts[sp.pts.length - 1][0], y: sp.pts[sp.pts.length - 1][1], r: (filigree ? wo : wi * 2.2) * 0.6, color: 'bud' })
        addAnchors(sp.pts, sp.tans, chir)
        return { entry: sp.pts[0], dir: sp.tans[0], ro, w: filigree ? wi : wo, sp }
      }
      const sp = spiralPoints(c, ro, a0, chir, tn, wob())
      // Organic vines swell at the outer end and thin into the coil, like a
      // brush stroke; at 0 they stay even hairlines.
      const tw = style === 'vine' ? organic * W * (kind === 'main' ? 0.75 : 0.55) : 0
      // `hair` keeps the hairline underneath, so small growths never vanish.
      out.strokes.push({ pts: sp.pts, w0: tw, w1: tw * 0.25, color: 'stem', hair: true })
      out.dots.push({ x: sp.pts[sp.pts.length - 1][0], y: sp.pts[sp.pts.length - 1][1], r: sp.budR, color: 'bud' })
      addAnchors(sp.pts, sp.tans, chir)
      return { entry: sp.pts[0], dir: sp.tans[0], ro, w: 0, sp }
    }
    // Flowers: entry on the rim facing the parent, heading inward.
    const fr = R * (kind === 'main' ? 0.5 : kind === 'side' ? 0.72 : 0.7)
    const rot = rng() * 2 * Math.PI
    if (style === 'vase') {
      // Chrysanthemum rosette: two rings of narrow petals around a disc.
      const outer = 16, inner = 10
      for (let k = 0; k < outer; k++) {
        const a = rot + (k / outer) * 2 * Math.PI, d = [Math.cos(a), Math.sin(a)]
        const base = [c[0] + d[0] * fr * 0.34, c[1] + d[1] * fr * 0.34]
        out.shapes.push({ pts: leafOutline(base, d, fr * 0.66, fr * 0.11, 0, 6).outline, fill: 'petalFill', stroke: 'petalStroke' })
      }
      for (let k = 0; k < inner; k++) {
        const a = rot + ((k + 0.5) / inner) * 2 * Math.PI, d = [Math.cos(a), Math.sin(a)]
        const base = [c[0] + d[0] * fr * 0.2, c[1] + d[1] * fr * 0.2]
        out.shapes.push({ pts: leafOutline(base, d, fr * 0.36, fr * 0.1, 0, 5).outline, fill: 'petalFill', stroke: 'petalStroke' })
      }
      out.shapes.push({ pts: circlePts(c, fr * 0.2, 16), fill: 'petalFill', stroke: 'petalStroke' })
      out.dots.push({ x: c[0], y: c[1], r: fr * 0.07, color: 'bud' })
    } else {
      // Blossom: alternate a blue three-petal flower and a pink five-petal one.
      const type = flowerCount++ % 2
      if (type === 0) {
        for (let k = 0; k < 3; k++) {
          const a = rot + (k / 3) * 2 * Math.PI, d = [Math.cos(a), Math.sin(a)]
          out.shapes.push({ pts: leafOutline(c, d, fr, fr * 0.42, 0.12).outline, fill: 'petalA', stroke: 'petalStroke' })
        }
        out.shapes.push({ pts: circlePts(c, fr * 0.3, 18), fill: 'centreA', stroke: 'petalStroke' })
      } else {
        for (let k = 0; k < 5; k++) {
          const a = rot + (k / 5) * 2 * Math.PI
          const pc = [c[0] + Math.cos(a) * fr * 0.55, c[1] + Math.sin(a) * fr * 0.55]
          out.shapes.push({ pts: circlePts(pc, fr * 0.43, 18), fill: 'petalB', stroke: 'petalStroke' })
        }
        out.shapes.push({ pts: circlePts(c, fr * 0.28, 16), fill: 'centreB', stroke: 'petalStroke' })
        for (let k = 0; k < 5; k++) {
          const a = rot + ((k + 0.5) / 5) * 2 * Math.PI
          out.dots.push({ x: c[0] + Math.cos(a) * fr * 0.14, y: c[1] + Math.sin(a) * fr * 0.14, r: fr * 0.045, color: 'bud' })
        }
      }
    }
    // Rim anchors so children can stem off the flower.
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * 2 * Math.PI, d = [Math.cos(a), Math.sin(a)]
      anchors.push({ p: [c[0] + d[0] * fr, c[1] + d[1] * fr], t: d, chir, rim: true })
    }
    return { entry: [c[0] + u[0] * fr, c[1] + u[1] * fr], dir: [-u[0], -u[1]], ro: fr, w: W * 0.5 }
  }

  // Stem from anchor `best` to a node's entry; null if it would not fit.
  const stemWidth = () => (style === 'bamboo' ? W * 0.9 : style === 'blossom' ? W * 0.5 : style === 'vine' ? organic * W * 0.5 : 0)
  const makeStem = (best, node, R, strict) => {
    const S = node.entry, d0 = node.dir, P = best.p
    let t = best.t
    if (t[0] * (S[0] - P[0]) + t[1] * (S[1] - P[1]) < 0) t = [-t[0], -t[1]]
    const L = Math.hypot(S[0] - P[0], S[1] - P[1])
    if (!(L > 1e-6) || L > (strict ? 3 : 2.5) * R0) return null
    const arm = strict ? 0.4 * L : 0.45 * L + 0.1 * node.ro
    const raw = bezier(P, [P[0] + t[0] * arm, P[1] + t[1] * arm], [S[0] - d0[0] * arm, S[1] - d0[1] * arm], S, strict ? 24 : 16)
    // Organic stems meander; if the wavy one does not fit, the smooth one may.
    const wavy = meander(raw, organic * 0.1 * L, wrng)
    const fits = pl => strict ? freeOf(pl, margin * 0.5, P, Math.min(0.45 * L, 1.5 * R + gap)) : clearOf(pl, margin * 0.5)
    const pl = wavy !== raw && fits(wavy) ? wavy : raw
    if (pl === raw && !fits(raw)) return null
    const w = stemWidth()
    if (style === 'vine') return { pts: pl, w0: w, w1: w * 0.45, color: 'stem', hair: true }
    return { pts: pl, w0: w, w1: style === 'bamboo' ? Math.max(node.w, w * 0.4) : w, color: 'stem' }
  }

  // 1–2. Main node and side nodes.
  let chir = rng() < 0.5 ? 1 : -1
  for (let k = 0; k < 9; k++) {
    const i = k === 0 ? i0 : deepest()
    if (i < 0) break
    const R = f[i]
    if (k > 0 && (R < detail * R0 || R < minR)) break
    const c = [gx[i], gy[i]]
    if (!anchors.length) {
      const node = makeNode(c, R, rng() * 2 * Math.PI, chir, 'main')
      carveDisc(c, node.ro)
      // Vine: the main spiral's free outer end finishes in a leaf.
      if (style === 'vine' && leaves && node.sp) {
        const S = node.sp.pts[0], d0 = node.sp.tans[0]
        const leaf = leafOutline(S, [-d0[0], -d0[1]], node.ro * 0.45, node.ro * 0.13, chir * 0.18, 14, leafEdge())
        if (clearOf(leaf.outline, margin * 0.6)) {
          out.shapes.push({ pts: leaf.outline, fill: 'leafFill', stroke: 'leafStroke' })
          carvePolyline(leaf.outline)
        }
      }
      continue
    }
    let best = null, bd = Infinity
    for (const an of anchors) {
      const d = Math.hypot(an.p[0] - c[0], an.p[1] - c[1])
      if (d < bd) { bd = d; best = an }
    }
    const a0 = Math.atan2(best.p[1] - c[1], best.p[0] - c[0])
    chir = -best.chir
    const node = makeNode(c, R, a0, chir, 'side')
    const stem = makeStem(best, node, R, false)
    if (stem) {
      out.strokes.push(stem)
      addAnchors(stem.pts, polyTangents(stem.pts), chir, 1)
    }
    carveDisc(c, node.ro)
    if (stem) carvePolyline(stem.pts)
  }

  // 3. Tendrils into far pockets (star points); for Spirals also into every
  // pocket big enough, which is how fig. 12 fills its gaps.
  {
    const deadT = new Uint8Array(N)
    let grown = 0
    const floor = style === 'bamboo' ? Math.max(minR * 0.6, 0.06 * R0) : Math.max(minR, 0.08 * R0)
    const cap = style === 'bamboo' ? 40 : 12
    for (let tries = 0; tries < cap * 2.5 && grown < cap; tries++) {
      const i = deepest(deadT)
      if (i < 0 || f[i] < floor) break
      const R = f[i]
      const c = [gx[i], gy[i]]
      let best = null, bd = Infinity
      for (const an of anchors) {
        const d = Math.hypot(an.p[0] - c[0], an.p[1] - c[1])
        if (d < bd) { bd = d; best = an }
      }
      const far = bd >= 2.5 * R + gap
      if (!best || (style !== 'bamboo' && !far) || bd > 3 * R0) { killNear(deadT, c, R); continue }
      const a0 = Math.atan2(best.p[1] - c[1], best.p[0] - c[0])
      const ch = -best.chir
      // Build tentatively: render into a scratch buffer, keep it if the stem fits.
      const saved = { s: out.strokes.length, h: out.shapes.length, d: out.dots.length, a: anchors.length }
      const node = makeNode(c, R, a0, ch, 'tendril')
      const stem = makeStem(best, node, R, true)
      if (!stem) {
        out.strokes.length = saved.s; out.shapes.length = saved.h; out.dots.length = saved.d; anchors.length = saved.a
        killNear(deadT, c, R * 0.6)
        continue
      }
      out.strokes.push(stem)
      addAnchors(stem.pts, polyTangents(stem.pts), ch, 1)
      carveDisc(c, node.ro)
      carvePolyline(stem.pts)
      grown++
    }
  }

  // 4. Pocket fill.
  if (leaves && (style === 'vine' || style === 'blossom')) {
    const narrow = style === 'blossom'
    const dead = new Uint8Array(N)
    for (let tries = 0, n = 0; tries < 40 && n < 16; tries++) {
      const i = deepest(dead)
      if (i < 0 || f[i] < Math.max(minR * 0.4, 0.07 * R0)) break
      const d = f[i]
      const p = [gx[i], gy[i]]
      let best = null, bd = Infinity
      for (const an of anchors) {
        if (an.rim) continue
        const dd = Math.hypot(an.p[0] - p[0], an.p[1] - p[1])
        if (dd < bd) { bd = dd; best = an }
      }
      if (!best || bd > 4 * d + gap) { dead[i] = 1; continue }
      // Lean the leaf along the vine (the way it grows) rather than straight
      // out; if that does not fit, try it straighter, then smaller.
      const ur = [(p[0] - best.p[0]) / bd, (p[1] - best.p[1]) / bd]
      const ts = best.t[0] * ur[0] + best.t[1] * ur[1] >= 0 ? 1 : -1
      const curl = (rng() < 0.5 ? 1 : -1) * (narrow ? 0.08 : 0.12 + 0.12 * rng()) * (1 + 0.5 * organic * (wrng() - 0.5))
      let placed = null
      for (let s = 0; s < 12 && !placed; s++) {
        const lean = [0.55, 0.2, -0.15][s % 3]
        const shrink = Math.pow(0.8, Math.floor(s / 3))
        const ux = ur[0] + lean * ts * best.t[0], uy = ur[1] + lean * ts * best.t[1]
        const ul = Math.hypot(ux, uy) || 1
        const u = [ux / ul, uy / ul]
        const len = (bd + d * 0.85) * shrink, w = d * (narrow ? 0.42 : 0.7) * shrink
        const leaf = leafOutline(best.p, u, len, w, curl, 14, leafEdge())
        const ok = clearOf(leaf.outline, margin * 0.6) && leaf.outline.every(([x, y], j) => {
          if (j < 3 || j > leaf.outline.length - 4) return true
          const v = fieldAt(x, y) // −∞: inside the outline margin, already checked above
          return v === -Infinity || v > -gap * 0.5 || Math.hypot(x - best.p[0], y - best.p[1]) < w
        })
        if (ok) placed = leaf
      }
      if (!placed) { dead[i] = 1; continue }
      out.shapes.push({ pts: placed.outline, fill: 'leafFill', stroke: 'leafStroke' })
      carvePolyline(placed.outline)
      killNear(dead, p, d * 0.5)
      n++
    }
  }
  if (style === 'blossom' || style === 'vase') {
    // Free-floating fillers: ❞ marks (blossom) or hooks with teardrops (vase).
    const dead = new Uint8Array(N)
    const floor = Math.max(minR * 0.3, 0.045 * R0)
    for (let tries = 0, n = 0; tries < 90 && n < 45; tries++) {
      const i = deepest(dead)
      if (i < 0 || f[i] < floor) break
      const d = Math.min(f[i] * 0.85, (style === 'blossom' ? 0.1 : 0.16) * R0)
      const c = [gx[i], gy[i]]
      const a = rng() * 2 * Math.PI
      const ch = rng() < 0.5 ? 1 : -1
      const parts = []
      if (style === 'blossom') {
        // Two commas side by side.
        const u = [Math.cos(a), Math.sin(a)], nrm = [-u[1], u[0]]
        for (const s of [-0.38, 0.38]) {
          const head = [c[0] + nrm[0] * s * d - u[0] * d * 0.25, c[1] + nrm[1] * s * d - u[1] * d * 0.25]
          parts.push({ pts: teardrop(head, u, d * 0.26, d * 0.9), fill: 'mark', stroke: null })
        }
      } else {
        // Hook: a short spiral whose outer end carries a teardrop.
        const sp = spiralPoints(c, d * 0.75, a, ch, 0.85, wob())
        parts.push({ stroke: { pts: sp.pts, w0: 0, w1: 0, color: 'stem' } })
        const S = sp.pts[0], t0 = sp.tans[0]
        parts.push({ pts: teardrop([S[0] - t0[0] * d * 0.2, S[1] - t0[1] * d * 0.2], [-t0[0], -t0[1]], d * 0.18, d * 0.55), fill: 'leafFill', stroke: null })
      }
      const all = parts.flatMap(p => p.pts ?? p.stroke.pts)
      if (!freeOf(all, margin * 0.5)) { dead[i] = 1; continue }
      for (const p of parts) {
        if (p.stroke) out.strokes.push(p.stroke)
        else out.shapes.push(p)
      }
      carveDisc(c, d)
      killNear(dead, c, d * 0.5)
      n++
    }
  }

  return out
}

// ── Whole tiling ────────────────────────────────────────────────────────────

// Translation-normalised key and origin of a face.
function faceKey(pts, q) {
  let k0 = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i], b = pts[k0]
    const ax = Math.round(a[0] / q), bx = Math.round(b[0] / q)
    if (ax < bx || (ax === bx && Math.round(a[1] / q) < Math.round(b[1] / q))) k0 = i
  }
  const o = pts[k0]
  const parts = []
  for (let i = 0; i < pts.length; i++) {
    const p = pts[(k0 + i) % pts.length]
    parts.push(Math.round((p[0] - o[0]) / q), Math.round((p[1] - o[1]) / q))
  }
  return { key: parts.join(','), origin: o }
}

const shift = (pl, dx, dy) => pl.map(([x, y]) => [x + dx, y + dy])

let faceCache = new Map()
let faceCacheOpts = ''

// Islimi growth in every face of an engine Faces value ({ faces, refLen }).
// opts: { seed, turns, detail, leaves, style, filigree, margin (clearance
// from the face outline, fraction of refLen) }.
// Result: { style, refLen, outlines, stamps: [{ local, at: [[dx, dy], …] }] }:
// one growth per translation class of faces, placed at every copy.
export function growIslimi(faces, opts = {}) {
  const refLen = faces.refLen ?? 1
  const { seed = 1, turns = 1.5, detail = 0.22, leaves = true, margin = 0.03, organic = 0.6 } = opts
  const style = ISLIMI_STYLES[opts.style] ? opts.style : 'vine'
  const filigree = !!opts.filigree
  const gap = 0.05 * refLen
  // Centre faces carry `cover`, the strand half-width over their outline;
  // grow clear of it as well as of the margin.
  const cover = faces.cover ?? 0
  const growOpts = { margin: margin * refLen + cover, gap, turns, detail, leaves, minR: 0.045 * refLen, style, filigree, organic }

  // Growth depends only on the options and the face outline relative to the
  // reference length, so the cache survives pan/zoom and tiling changes of
  // the same scale.
  const optsKey = JSON.stringify([seed, turns, detail, leaves, margin, cover, style, filigree, organic, refLen])
  if (optsKey !== faceCacheOpts || faceCache.size > 20000) {
    faceCache = new Map()
    faceCacheOpts = optsKey
  }

  const q = refLen * 2e-3
  const byKey = new Map()
  for (const face of faces.faces) {
    const { key, origin } = faceKey(face.pts, q)
    let local = faceCache.get(key)
    if (local === undefined) {
      const rel = shift(face.pts, -origin[0], -origin[1])
      local = growFace(rel, { ...growOpts, wrng: mulberry32(hashString(`${seed}:${key}:organic`)) }, mulberry32(hashString(`${seed}:${key}`)))
      faceCache.set(key, local)
    }
    if (!local) continue
    let st = byKey.get(key)
    if (!st) byKey.set(key, st = { local, at: [] })
    st.at.push(origin)
  }
  return { style, refLen, outlines: faces.faces.map(f => f.pts), stamps: [...byKey.values()] }
}

// Outline of a polyline drawn with a width tapering linearly (by arc length)
// from w0 to w1.
function taperedOutline(pts, w0, w1) {
  const n = pts.length
  const len = [0]
  for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const L = len[n - 1] || 1
  const left = [], right = []
  for (let i = 0; i < n; i++) {
    const p = pts[Math.max(0, i - 1)], q = pts[Math.min(n - 1, i + 1)]
    const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1
    const w = (w0 + (w1 - w0) * len[i] / L) / 2
    const nx = -dy / l * w, ny = dx / l * w
    left.push([pts[i][0] + nx, pts[i][1] + ny])
    right.push([pts[i][0] - nx, pts[i][1] - ny])
  }
  return [...left, ...right.reverse()]
}

// One face's growth as stamp layers, in its local frame: tapered strokes
// become filled outlines, hairlines stay polylines, then leaves / petals,
// then dots, each grouped by colour (palette keys resolved here).
function stampLayers(local, pal) {
  const hair = new Map(), fills = new Map(), shapeGroups = new Map(), dots = new Map()
  const push = (m, k, v) => { let a = m.get(k); if (!a) m.set(k, a = []); a.push(v) }
  for (const s of local.strokes) {
    const thin = s.w0 === 0 && s.w1 === 0
    if (thin || s.hair) push(hair, s.color, { pts: s.pts, closed: false })
    if (!thin) push(fills, s.color, loop(taperedOutline(s.pts, s.w0, s.w1)))
  }
  for (const s of local.shapes) push(shapeGroups, `${s.fill}|${s.stroke ?? ''}`, loop(s.pts))
  for (const d of local.dots) push(dots, d.color, { circle: [d.x, d.y, d.r] })
  const layers = []
  for (const [c, paths] of fills) layers.push({ paths, fill: pal[c] })
  for (const [c, paths] of hair) layers.push({ paths, stroke: pal[c] })
  for (const [key, paths] of shapeGroups) {
    const [fill, stroke] = key.split('|')
    layers.push({ paths, fill: pal[fill], stroke: stroke ? pal[stroke] : null })
  }
  for (const [c, paths] of dots) layers.push({ paths, fill: pal[c] })
  return layers
}

// Paint ops for a growIslimi result: the style's ground over every face
// (unless `ground` is false), then one stamp op that places each face's
// growth at all its copies. Hairlines are `lineWidth` screen pixels.
export function islimiPaint(r, { ground = true, lineWidth = 1 } = {}) {
  const st = ISLIMI_STYLES[r.style]
  const ops = []
  if (ground && st.ground) {
    ops.push({ kind: 'fill', paths: r.outlines.map(loop), style: { color: st.ground, exportColor: st.ground }, group: 'fills' })
  }
  ops.push({
    kind: 'stamp', group: 'islimi',
    style: { screenWidth: lineWidth, cap: 'round', join: 'round' },
    stamps: r.stamps.map(({ local, at }) => ({ layers: stampLayers(local, st.colors), at })),
  })
  return ops
}
