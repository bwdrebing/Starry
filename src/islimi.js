// Islimi (arabesque) infill.
//
// Islimi is the vegetal half of Islamic ornament: a vine that coils into
// spirals, throws off smaller counter-turning spirals, and fills the leftover
// space with split leaves (rumi) and buds. Here it grows inside every region
// between the Hankin straps (see regions.js), so the geometric strapwork and
// the vine read as two layers, as on a tiled dado or a carved minbar panel.
//
// Growth, per region, is a greedy "largest empty circle" packing on a small
// distance field (after Wong, Zongker & Salesin, "Computer-Generated Floral
// Ornament", 1998, simplified):
//
//   1. The field holds, at each grid point inside the face, the distance to
//      the face outline less a clearance margin (half the strap width plus a
//      gap), so nothing grows into the straps.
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

import { getHankinRegions } from './regions'

// ── Small helpers ───────────────────────────────────────────────────────────

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

function hashString(s, seed) {
  let h = 2166136261 ^ seed
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function pointInPolygon(x, y, pts) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1]
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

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

// Spiral polyline coiling inward from radius ro at angle a0, turning `turns`
// times in direction `chir` (+1 / −1). Returns points and unit tangents.
function spiralPoints(c, ro, a0, chir, turns) {
  const n = Math.max(32, Math.round(turns * 56))
  const pts = [], tans = []
  const span = turns * 2 * Math.PI
  for (let i = 0; i <= n; i++) {
    const s = i / n
    const a = a0 + chir * s * span
    const r = ro * Math.pow(1 - 0.86 * s, 1.25)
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
function leafOutline(q, u, len, w, curl) {
  const n = 14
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
    const hl = half[i] * (curl >= 0 ? 0.7 : 1.15)
    const hr = half[i] * (curl >= 0 ? 1.15 : 0.7)
    left.push([centre[i][0] + mx * hl, centre[i][1] + my * hl])
    right.push([centre[i][0] - mx * hr, centre[i][1] - my * hr])
  }
  return { outline: [...left, ...right.reverse()], midrib: centre }
}

export function growFace(face, opts, rng) {
  const { margin, gap, turns, detail, leaves, minR } = opts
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
      if (!pointInPolygon(x, y, face)) continue
      const d = distToOutline(x, y, face) - margin
      if (d <= 0) continue
      cell[r * cols + q] = gx.length
      gx.push(x); gy.push(y); f.push(d)
    }
  }
  // Field value at an arbitrary point (nearest grid cell; outside = blocked).
  const fieldAt = (x, y) => {
    const q = Math.floor((x - minX) / h), r = Math.floor((y - minY) / h)
    if (q < 0 || r < 0 || q >= cols || r >= rows) return -Infinity
    const i = cell[r * cols + q]
    return i < 0 ? -Infinity : f[i]
  }
  if (!f.length) return null
  const N = f.length
  const deepest = () => {
    let bi = -1, bv = 0
    for (let i = 0; i < N; i++) if (f[i] > bv) { bv = f[i]; bi = i }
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
  const clearOf = (pl, need) => pl.every(([x, y]) => pointInPolygon(x, y, face) && distToOutline(x, y, face) >= need)

  const stems = []   // polylines
  const leafList = [] // { outline, midrib }
  const buds = []    // [x, y, r]
  const anchors = [] // vine points leaves / stems may attach to: { p, t }

  // 1–3. Spirals.
  const i0 = deepest()
  if (i0 < 0 || f[i0] < minR) return null
  const R0 = f[i0]
  let chir = rng() < 0.5 ? 1 : -1
  for (let k = 0; k < 9; k++) {
    const i = k === 0 ? i0 : deepest()
    if (i < 0) break
    const R = f[i]
    if (k > 0 && (R < detail * R0 || R < minR)) break
    const c = [gx[i], gy[i]]
    const ro = R * (k === 0 ? 0.55 : 0.8)
    let a0 = rng() * 2 * Math.PI
    let stem = null
    if (anchors.length) {
      // Nearest point on the existing vine.
      let best = null, bd = Infinity
      for (const an of anchors) {
        const d = Math.hypot(an.p[0] - c[0], an.p[1] - c[1])
        if (d < bd) { bd = d; best = an }
      }
      a0 = Math.atan2(best.p[1] - c[1], best.p[0] - c[0])
      chir = -best.chir
      const sp = spiralPoints(c, ro, a0, chir, turns)
      const S = sp.pts[0], d0 = sp.tans[0]
      const P = best.p
      let t = best.t
      if (t[0] * (S[0] - P[0]) + t[1] * (S[1] - P[1]) < 0) t = [-t[0], -t[1]]
      const L = Math.hypot(S[0] - P[0], S[1] - P[1])
      if (L > 1e-6 && L < 2.5 * R0) {
        const arm = 0.45 * L + 0.1 * ro
        const pl = bezier(P, [P[0] + t[0] * arm, P[1] + t[1] * arm], [S[0] - d0[0] * arm, S[1] - d0[1] * arm], S, 16)
        if (clearOf(pl, margin * 0.5)) stem = pl
      }
      if (stem) stems.push(stem)
      stems.push(sp.pts)
      buds.push([...sp.pts[sp.pts.length - 1], sp.budR])
      sp.pts.forEach((p, j) => { if (j < sp.pts.length * 0.67) anchors.push({ p, t: sp.tans[j], chir }) })
      carveDisc(c, ro)
      if (stem) carvePolyline(stem)
    } else {
      const sp = spiralPoints(c, ro, a0, chir, turns)
      stems.push(sp.pts)
      buds.push([...sp.pts[sp.pts.length - 1], sp.budR])
      sp.pts.forEach((p, j) => { if (j < sp.pts.length * 0.67) anchors.push({ p, t: sp.tans[j], chir }) })
      carveDisc(c, ro)
      // The main spiral's free outer end finishes in a leaf continuing the vine.
      if (leaves) {
        const S = sp.pts[0], d0 = sp.tans[0]
        const leaf = leafOutline(S, [-d0[0], -d0[1]], ro * 0.45, ro * 0.13, chir * 0.18)
        if (clearOf(leaf.outline, margin * 0.6)) {
          leafList.push(leaf)
          carvePolyline(leaf.outline)
        }
      }
    }
  }

  // 3b. Tendrils: pockets too far from the vine for a leaf (the points of a
  // big star) get a small curl on a long stem, if the stem can get there
  // without touching the outline or earlier growth.
  {
    const deadT = new Uint8Array(N)
    let grown = 0
    for (let tries = 0; tries < 30 && grown < 12; tries++) {
      let i = -1, bv = 0
      for (let j = 0; j < N; j++) if (!deadT[j] && f[j] > bv) { bv = f[j]; i = j }
      if (i < 0 || f[i] < Math.max(minR, 0.08 * R0)) break
      const R = f[i]
      const c = [gx[i], gy[i]]
      const kill = rad => { for (let j = 0; j < N; j++) if (Math.hypot(gx[j] - c[0], gy[j] - c[1]) < rad) deadT[j] = 1 }
      let best = null, bd = Infinity
      for (const an of anchors) {
        const d = Math.hypot(an.p[0] - c[0], an.p[1] - c[1])
        if (d < bd) { bd = d; best = an }
      }
      if (!best || bd < 2.5 * R + gap || bd > 3 * R0) { kill(R); continue }
      const ro = R * 0.75
      const a0 = Math.atan2(best.p[1] - c[1], best.p[0] - c[0])
      const ch = -best.chir
      const sp = spiralPoints(c, ro, a0, ch, Math.min(turns, 1.25))
      const S = sp.pts[0], d0 = sp.tans[0], P = best.p
      let t = best.t
      if (t[0] * (S[0] - P[0]) + t[1] * (S[1] - P[1]) < 0) t = [-t[0], -t[1]]
      const L = Math.hypot(S[0] - P[0], S[1] - P[1])
      const arm = 0.4 * L
      const pl = bezier(P, [P[0] + t[0] * arm, P[1] + t[1] * arm], [S[0] - d0[0] * arm, S[1] - d0[1] * arm], S, 24)
      const ok = clearOf(pl, margin * 0.5) &&
        pl.every(([x, y], j) => { const v = fieldAt(x, y); return j < 4 || v === -Infinity || v > -gap * 0.3 })
      if (!ok) { kill(R * 0.6); continue }
      stems.push(pl, sp.pts)
      buds.push([...sp.pts[sp.pts.length - 1], sp.budR])
      pl.forEach((p, j) => { if (j > 2 && j < pl.length - 2) anchors.push({ p, t: [pl[j + 1][0] - pl[j - 1][0], pl[j + 1][1] - pl[j - 1][1]].map(v => v / (Math.hypot(pl[j + 1][0] - pl[j - 1][0], pl[j + 1][1] - pl[j - 1][1]) || 1)), chir: ch }) })
      sp.pts.forEach((p, j) => { if (j < sp.pts.length * 0.67) anchors.push({ p, t: sp.tans[j], chir: ch }) })
      carveDisc(c, ro)
      carvePolyline(pl)
      grown++
    }
  }

  // 4. Leaves into the leftover pockets.
  if (leaves) {
    const dead = new Uint8Array(N)
    for (let tries = 0; tries < 40 && leafList.length < 16; tries++) {
      let i = -1, bv = 0
      for (let j = 0; j < N; j++) if (!dead[j] && f[j] > bv) { bv = f[j]; i = j }
      if (i < 0 || f[i] < Math.max(minR * 0.4, 0.07 * R0)) break
      const d = f[i]
      const p = [gx[i], gy[i]]
      let best = null, bd = Infinity
      for (const an of anchors) {
        const dd = Math.hypot(an.p[0] - p[0], an.p[1] - p[1])
        if (dd < bd) { bd = dd; best = an }
      }
      if (!best || bd > 4 * d + gap) { dead[i] = 1; continue }
      // Lean the leaf along the vine (the way it grows) rather than straight
      // out; if that does not fit, try it straighter, then smaller.
      const ur = [(p[0] - best.p[0]) / bd, (p[1] - best.p[1]) / bd]
      const ts = best.t[0] * ur[0] + best.t[1] * ur[1] >= 0 ? 1 : -1
      const curl = (rng() < 0.5 ? 1 : -1) * (0.12 + 0.12 * rng())
      let placed = null
      for (let s = 0; s < 12 && !placed; s++) {
        const lean = [0.55, 0.2, -0.15][s % 3]
        const shrink = Math.pow(0.8, Math.floor(s / 3))
        const ux = ur[0] + lean * ts * best.t[0], uy = ur[1] + lean * ts * best.t[1]
        const ul = Math.hypot(ux, uy) || 1
        const u = [ux / ul, uy / ul]
        const len = (bd + d * 0.85) * shrink, w = d * 0.7 * shrink
        const leaf = leafOutline(best.p, u, len, w, curl)
        // Stay clear of the straps, and of other growth except at the root.
        const ok = clearOf(leaf.outline, margin * 0.6) && leaf.outline.every(([x, y], j) => {
          if (j < 3 || j > leaf.outline.length - 4) return true
          const v = fieldAt(x, y) // −∞: inside the outline margin, already checked above
          return v === -Infinity || v > -gap * 0.5 || Math.hypot(x - best.p[0], y - best.p[1]) < w
        })
        if (ok) placed = leaf
      }
      if (!placed) { dead[i] = 1; continue }
      leafList.push(placed)
      carvePolyline(placed.outline)
      for (let j = 0; j < N; j++) if (Math.hypot(gx[j] - p[0], gy[j] - p[1]) < d * 0.5) dead[j] = 1
    }
  }

  return { stems, leaves: leafList, buds }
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
const resultCache = new WeakMap()

// Islimi growth for every region of the Hankin pattern.
// `hankinArgs` as for getHankinRegions; opts: { seed, turns, detail, leaves,
// thick, bandWidth }. Result: { regions, items: [{ stems, leaves, buds }] }.
export function getIslimi(shapes, hankinArgs, opts) {
  const regions = getHankinRegions(shapes, hankinArgs)
  const { refLen } = regions
  const { seed = 1, turns = 1.5, detail = 0.22, leaves = true, thick = false, bandWidth = 0.2 } = opts
  const gap = 0.05 * refLen
  const margin = (thick ? bandWidth * refLen / 2 : 0) + gap
  const growOpts = { margin, gap, turns, detail, leaves, minR: 0.045 * refLen }

  const optsKey = JSON.stringify([seed, turns, detail, leaves, margin / refLen])
  const fullKey = optsKey + JSON.stringify(hankinArgs)
  const prev = resultCache.get(shapes)
  if (prev?.key === fullKey) return prev.value

  if (optsKey !== faceCacheOpts || faceCache.size > 20000) {
    faceCache = new Map()
    faceCacheOpts = optsKey
  }

  const q = refLen * 2e-3
  const items = []
  for (const face of regions.faces) {
    const { key, origin } = faceKey(face.pts, q)
    let local = faceCache.get(key)
    if (local === undefined) {
      const rel = shift(face.pts, -origin[0], -origin[1])
      local = growFace(rel, growOpts, mulberry32(hashString(key, seed)))
      faceCache.set(key, local)
    }
    if (!local) continue
    const [dx, dy] = origin
    items.push({
      stems: local.stems.map(pl => shift(pl, dx, dy)),
      leaves: local.leaves.map(l => ({ outline: shift(l.outline, dx, dy), midrib: shift(l.midrib, dx, dy) })),
      buds: local.buds.map(([x, y, r]) => [x + dx, y + dy, r]),
    })
  }
  const value = { regions, items }
  resultCache.set(shapes, { key: fullKey, value })
  return value
}

export const ISLIMI_COLORS = {
  stem: 'rgba(150,226,170,0.92)',
  leafFill: 'rgba(150,226,170,0.28)',
  leafStroke: 'rgba(150,226,170,0.85)',
  bud: 'rgba(236,200,96,0.95)',
}

export function drawIslimi(ctx, islimi, lineWidth) {
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = lineWidth
  ctx.fillStyle = ISLIMI_COLORS.leafFill
  ctx.strokeStyle = ISLIMI_COLORS.leafStroke
  ctx.beginPath()
  for (const it of islimi.items) {
    for (const l of it.leaves) {
      const o = l.outline
      ctx.moveTo(o[0][0], o[0][1])
      for (let i = 1; i < o.length; i++) ctx.lineTo(o[i][0], o[i][1])
      ctx.closePath()
    }
  }
  ctx.fill()
  ctx.stroke()
  ctx.strokeStyle = ISLIMI_COLORS.stem
  ctx.beginPath()
  for (const it of islimi.items) {
    for (const pl of it.stems) {
      ctx.moveTo(pl[0][0], pl[0][1])
      for (let i = 1; i < pl.length; i++) ctx.lineTo(pl[i][0], pl[i][1])
    }
  }
  ctx.stroke()
  ctx.fillStyle = ISLIMI_COLORS.bud
  ctx.beginPath()
  for (const it of islimi.items) {
    for (const [x, y, r] of it.buds) {
      ctx.moveTo(x + r, y)
      ctx.arc(x, y, r, 0, Math.PI * 2)
    }
  }
  ctx.fill()
  ctx.restore()
}

// SVG fragment for export.
export function islimiSVG(islimi, strokeWidth) {
  const f = n => n.toFixed(3)
  const pl = pts => 'M ' + pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' L ')
  const leaves = [], stems = [], buds = []
  for (const it of islimi.items) {
    for (const l of it.leaves) leaves.push(pl(l.outline) + ' Z')
    for (const s of it.stems) stems.push(pl(s))
    for (const [x, y, r] of it.buds) buds.push(`    <circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/>`)
  }
  return `
  <g id="islimi" stroke-linecap="round" stroke-linejoin="round" stroke-width="${f(strokeWidth)}">
    <path d="${leaves.join(' ')}" fill="${ISLIMI_COLORS.leafFill}" stroke="${ISLIMI_COLORS.leafStroke}"/>
    <path d="${stems.join(' ')}" fill="none" stroke="${ISLIMI_COLORS.stem}"/>
    <g fill="${ISLIMI_COLORS.bud}" stroke="none">
${buds.join('\n')}
    </g>
  </g>`
}
