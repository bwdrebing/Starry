// A leaf blown up to the limits of its tile: the outline runs along the tile's
// edges and narrow inlets push in from it almost to the midrib. After BD's
// plates of leaves fitted to squares and pentagons (principles, no tracing).
//
// The blade is the inset tile, walked from the stem up both sides. A lobe goes
// into every corner and to the top; between lobes the walk turns off into an
// inlet, a curved channel with a round or pointed end, and comes back out. Two
// more inlets either side of the stem make the notch at the foot. Between
// inlets the edge is plain, toothed or scalloped by pulling it in a little.

import { add, sub, scale, norm, dot, cross, dist, lerp, centroid, signedArea, pointInPolygon, distToSegment, distToBoundary, insetPolygon, simplifyPolyline } from './geom/index.js'
import { plantBase } from './nouveauPlants.js'

const clamp = (x, a, b) => Math.min(b, Math.max(a, x))

// Rounds every corner with a curve that starts r before it, or less on short
// sides.
function soften(v, r) {
  const n = v.length, out = []
  v.forEach((p, i) => {
    const a = v[(i + n - 1) % n], b = v[(i + 1) % n], la = dist(p, a), lb = dist(p, b), d = Math.min(r, la * 0.45, lb * 0.45)
    const s = lerp(p, a, d / la), e = lerp(p, b, d / lb)
    for (let k = 0; k <= 8; k++) { const t = k / 8; out.push(lerp(lerp(s, p, t), lerp(p, e, t), t)) }
  })
  return out
}

// An open line by arc length: { at(s), inward(s), total }.
function ruler(line, hand) {
  const cum = [0]
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + dist(line[i], line[i - 1]))
  const total = cum[cum.length - 1]
  const at = s => {
    const x = clamp(s, 0, total)
    let lo = 0, hi = line.length - 1
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= x) lo = m; else hi = m }
    return lerp(line[lo], line[hi], (x - cum[lo]) / (cum[hi] - cum[lo] || 1))
  }
  const inward = (s, h) => { const d = norm(sub(at(s + h), at(s - h))); return [-d[1] * hand, d[0] * hand] }
  return { at, inward, total, cum }
}

const bez = (a, b, c, t) => lerp(lerp(a, b, t), lerp(b, c, t), t)
const toLine = (p, l) => { let d = Infinity; for (let i = 1; i < l.length; i++) d = Math.min(d, distToSegment(p, l[i - 1], l[i])); return d }

// Evens out the points and rounds off kinks, averaging over k steps each way.
function relax(line, step, k) {
  const R = ruler(line, 1), n = Math.max(8, Math.round(R.total / step))
  const p = Array.from({ length: n + 1 }, (_, i) => R.at(R.total * i / n))
  return p.map((q, i) => {
    const r = Math.min(k, i, n - i)
    if (!r) return q
    let x = 0, y = 0, sum = 0
    for (let j = -r; j <= r; j++) { const w = r + 1 - Math.abs(j); x += p[i + j][0] * w; y += p[i + j][1] * w; sum += w }
    return [x / sum, y / sum]
  })
}

// No two parts of the line cross and none of it leaves the tile.
function sound(l, tile, slack) {
  for (const p of l) if (!pointInPolygon(p, tile) && distToBoundary(p, tile) > slack) return false
  for (let i = 0; i + 1 < l.length; i++) {
    const [ax, ay] = l[i], [bx, by] = l[i + 1], x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by)
    for (let j = i + 2; j + 1 < l.length; j++) {
      const [cx, cy] = l[j], [dx, dy] = l[j + 1]
      if ((cx < x0 && dx < x0) || (cx > x1 && dx > x1) || (cy < y0 && dy < y0) || (cy > y1 && dy > y1)) continue
      const o = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px)
      if (o(ax, ay, bx, by, cx, cy) * o(ax, ay, bx, by, dx, dy) <= 0 && o(cx, cy, dx, dy, ax, ay) * o(cx, cy, dx, dy, bx, by) <= 0) return false
    }
  }
  return true
}

// One leaf in the outline v (positive area), or null if the tile is too tight.
// Returns { left, right, rib, veins: [{ line, w }], stem, widest }. left and
// right run from the stem to the top and share both ends.
export function growBlade(v, edge, gap, o) {
  // Details follow the edge length, within limits set by the tile's size: small
  // tiles have less room, and gaps between bands can have very short sides.
  const size = Math.sqrt(signedArea(v)), E = clamp(edge, size * 0.3, size * 0.68)
  const base = plantBase(v), n = v.length
  const Bo = base.corner ? v[base.index] : lerp(v[base.index], v[(base.index + 1) % n], 0.5)
  const inner = insetPolygon(v, gap)?.pts
  if (!inner || signedArea(inner) < 0.2 * signedArea(v)) return null
  const C = centroid(v), ax = norm(sub(C, Bo)), side = [-ax[1], ax[0]]
  const up = p => dot(sub(p, Bo), ax), off = p => dot(sub(p, Bo), side)
  const corner = { smooth: 0.1, toothed: 0.03, lobed: 0.22 }[o.edge] * E
  const ring = soften(inner, corner)

  // Cut the ring where the axis crosses it: lowest and highest crossing.
  const hits = []
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length], a = off(p), b = off(q)
    if ((a <= 0 && b > 0) || (a >= 0 && b < 0)) { const c = lerp(p, q, a / (a - b)); hits.push({ i, c, h: up(c) }) }
  })
  if (hits.length < 2) return null
  const foot = hits.reduce((m, x) => x.h < m.h ? x : m), top = hits.reduce((m, x) => x.h > m.h ? x : m)
  const walk = (a, b) => { const l = [a.c]; for (let i = (a.i + 1) % ring.length; ; i = (i + 1) % ring.length) { l.push(ring[i]); if (i === b.i) break } l.push(b.c); return l.filter((p, i) => !i || dist(p, l[i - 1]) > E * 1e-6) }
  const one = walk(foot, top), two = walk(top, foot).reverse()
  const H = top.h - foot.h
  const area = signedArea(inner), W = area / H
  const long = clamp((H / W - 1.15) / 0.7, 0, 1)       // 0 round tile, 1 long
  const axis = h => add(foot.c, scale(ax, h))
  const heart = 0.27 * H                                // where the veins part

  const cw = E * 0.012 + E * 0.05 * o.mouth, c = cw              // half-width of a channel
  const drop = o.drops ? c * 1.1 + E * 0.01 : 0
  const web = E * 0.035 + drop                          // leaf left between two inlets
  const stemW = E * 0.026

  const half = (line, hand) => {
    const R = ruler(line, hand)
    const corners = inner.filter((p, i) => cross(sub(p, inner[(i + inner.length - 1) % inner.length]), sub(inner[(i + 1) % inner.length], p)) > 0 && off(p) * hand < -E * 0.02).map(p => { let b = 0; line.forEach((q, i) => { if (dist(p, q) < dist(p, line[b])) b = i }); return R.cum[b] }).sort((a, b) => a - b)
    // Lobes: every corner and the top. Outlines with many corners share the
    // length evenly instead.
    let tips = []
    for (const s of corners) if (s < 0.86 * R.total && (!tips.length || s - tips[tips.length - 1] > 0.12 * R.total)) tips.push(s)
    const most = R.total > 2.6 * E ? 3 : 2
    if (tips.length > most) tips = Array.from({ length: most }, (_, i) => R.total * (0.2 + 0.8 * i / most))
    tips.push(R.total)
    const mouths = tips.slice(1).map((s, i) => (s + tips[i]) / 2)
    if (base.corner ? long > 0.5 && tips[0] > 0.36 * R.total : tips[0] > 0.36 * R.total) mouths.unshift(tips[0] * (base.corner ? 0.7 : 0.56))
    // Room for the stem notch first, then the lobe beside it.
    const flare = c * 1.9 + E * 0.02
    const inlets = mouths.map(s => {
      const Q = R.at(s), h = up(Q) - foot.h
      const target = axis(lerp([heart, 0], [clamp(h * 0.72 - 0.06 * H, 0.12 * H, 0.8 * H), 0], long)[0])
      const S = lerp(Q, target, 0.3 + 0.52 * o.inlets)
      const d = dist(Q, S)
      // Set out square to the edge, then bend towards the stem.
      return { s, flare, Q, S, ctrl: lerp(lerp(Q, S, 0.5), add(Q, scale(R.inward(s, flare), d * 0.62)), clamp(0.35 + o.sway, 0, 1)) }
    })
    const s0 = stemW + flare * 1.15 + (base.corner ? E * 0.1 : 0), Q0 = R.at(s0)
    const out0 = scale(side, -hand)
    const S0 = add(axis(H * (0.09 + 0.07 * o.inlets) + (base.corner ? E * 0.08 : 0)), scale(out0, stemW + drop * 1.1 + c + E * 0.03))
    const basal = { s: s0, flare, Q: Q0, S: S0, ctrl: add(lerp(Q0, S0, 0.6), scale(out0, -E * 0.02)), basal: true }
    if (base.corner) basal.gone = true       // a corner narrows to the stem by itself
    return { R, tips, inlets: [basal, ...inlets], hand }
  }
  const halves = [half(one, 1), half(two, -1)]

  // Shorten inlets until enough leaf is left round each: to its neighbours, to
  // the midrib and to the outline.
  for (const { R, inlets, hand } of halves) {
    const path = q => Array.from({ length: 13 }, (_, i) => bez(q.Q, q.ctrl, q.S, i / 12))
    const rim = Array.from({ length: 80 }, (_, i) => ({ s: R.total * i / 79, p: R.at(R.total * i / 79) }))
    const tight = q => {
      const l = path(q), deep = l.slice(5)
      if (deep.some(p => -off(p) * hand < stemW + web * (q.basal ? 0.55 : 0.8))) return true
      if (rim.some(e => Math.abs(e.s - q.s) > dist(q.Q, q.S) * 0.9 + web && deep.some(p => dist(p, e.p) < web + c))) return true
      return inlets.some(r => r !== q && !r.gone && deep.some(p => toLine(p, path(r)) < web + 2 * c + drop * 0.5))
    }
    for (const q of [...inlets].reverse()) {
      if (q.gone) continue
      for (let k = 0; k < 14 && tight(q); k++) { q.S = lerp(q.S, q.Q, 0.1); q.ctrl = lerp(q.ctrl, q.Q, 0.1) }
      if (dist(q.Q, q.S) < (q.basal ? 0.05 : 0.13) * E + drop) q.gone = true
    }
  }

  const trace = ({ R, tips, inlets, hand }, slim) => {
    const c = cw * slim, veins = []
    const live = inlets.filter(q => !q.gone && q.s - q.flare * slim > 0 && q.s + q.flare * slim < R.total).sort((a, b) => a.s - b.s)
    // Small steps in the edge between inlets.
    const marks = []
    const stops = [0, ...live.map(q => q.s), R.total]
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1] + (i > 1 ? c * 1.7 : 0), b = stops[i] - (i < stops.length - 1 ? c * 1.7 : 0), l = b - a
      if (i === 1 && live[0]?.basal) continue
      const k = o.edge === 'smooth' ? 0 : Math.max(0, Math.round(l / (E * (o.edge === 'lobed' ? 0.42 : 0.3))) - 1)
      for (let j = 1; j <= k; j++) marks.push(a + l * j / (k + 1))
    }
    const all = [...live.map(q => ({ s: q.s, half: q.flare * slim, basal: q.basal })), ...marks.map(s => ({ s, half: 0 }))].sort((a, b) => a.s - b.s)
    const pull = s => {
      let g = 0
      all.forEach((m, i) => {
        if (m.basal && s < m.s) return          // the stem's own side stays straight
        const x = Math.abs(s - m.s) - m.half
        const other = s < m.s ? all[i - 1] : all[i + 1]
        const room = (Math.abs((other ? other.s : s < m.s ? 0 : R.total) - m.s) - m.half - (other?.half ?? 0)) * (other ? 0.5 : 1)
        if (room <= 0) return
        if (o.edge === 'toothed' && !m.half) {
          // A tooth points towards the top: long slope before, step after.
          const l = Math.min(room, E * 0.16)
          if (s >= m.s && x < l) g = Math.max(g, E * 0.05 * (1 - x / l) ** 1.3)
        } else {
          const l = Math.min(room, E * (o.edge === 'lobed' ? 0.2 : 0.2)), a = o.edge === 'lobed' ? (m.half ? 0.07 : 0.085) * E : E * 0.07
          if (x < l) { const u = 1 - Math.max(0, x) / l; g = Math.max(g, Math.min(a, l) * (1 - Math.sqrt(1 - u * u))) }
        }
      })
      return g
    }
    const h = E * 0.04
    const pt = s => { const g = pull(s); return g ? add(R.at(s), scale(R.inward(s, h), g)) : R.at(s) }
    const line = []
    const run = (a, b) => {
      const k = Math.max(2, Math.ceil((b - a) / (E * 0.018))), at = Array.from({ length: k + 1 }, (_, i) => a + (b - a) * i / k)
      for (const m of marks) if (m > a && m < b) at.push(m - E * 1e-3, m)
      for (const s of at.sort((x, y) => x - y)) line.push(pt(s))
    }
    let from = 0
    for (const q of live) {
      const a = q.s - q.flare * slim, b = q.s + q.flare * slim
      run(from, a)
      const A = pt(a), B = pt(b), Q = lerp(A, B, 0.5), D = dist(Q, q.S), L = [], Rr = []
      const N = 22, last = drop ? clamp(1 - drop * 0.8 / D, 0.3, 1) : 1
      for (let i = 1; i <= N; i++) {
        const t = last * i / N, p = bez(Q, q.ctrl, q.S, t), d = norm(sub(bez(Q, q.ctrl, q.S, t + 0.01), bez(Q, q.ctrl, q.S, t - 0.01)))
        const m = [-d[1], d[0]], open = Math.max(0, 1 - t * D / (D * 0.3 + c * 2)) ** 2
        const w = drop ? c * 0.8 + (q.flare * slim - c * 0.8) * open : (c * 0.95 + (q.flare * slim - c * 0.95) * open) * Math.min(1, ((1 - t) / 0.55) ** 0.7)
        L.push(add(p, scale(m, w * hand))); Rr.push(add(p, scale(m, -w * hand)))
      }
      const flip = dist(L[0], A) > dist(Rr[0], A), go = flip ? Rr : L, back = (flip ? L : Rr).reverse()
      line.push(...go)
      if (drop) {
        const g = go[N - 1], e = back[0], d = norm(sub(q.S, lerp(g, e, 0.5)))
        const a0 = Math.atan2(g[1] - q.S[1], g[0] - q.S[0]), a1 = Math.atan2(e[1] - q.S[1], e[0] - q.S[0])
        let turn = a1 - a0
        const through = Math.atan2(d[1], d[0]) - a0, tau = 2 * Math.PI, pos = x => ((x % tau) + tau) % tau
        turn = pos(through) < pos(turn) ? pos(turn) : pos(turn) - tau
        for (let i = 1; i < 16; i++) line.push(add(q.S, scale([Math.cos(a0 + turn * i / 16), Math.sin(a0 + turn * i / 16)], drop)))
      }
      line.push(...back)
      from = b
    }
    run(from, R.total)
    // A vein into every lobe, between the inlets either side of it.
    const ends = live.filter(q => !q.basal), low = live.find(q => q.basal)
    ends.forEach((q, i) => {
      const before = ends[i - 1] ?? low, s = before ? (before.s + q.s) / 2 : q.s / 2
      const real = tips.slice(0, -1).find(t => t > (before?.s ?? 0) && t < q.s), tip = real ?? s
      if (!before && real === undefined) return      // the foot of a long leaf
      const P = R.at(tip), M = before ? lerp(before.S, q.S, 0.5) : lerp(axis(heart), P, 0.45)
      const a = axis(clamp(lerp([Math.min(heart * 0.92, up(M) - foot.h - Math.abs(off(M)) * 0.1), 0], [up(M) - foot.h - Math.abs(off(M)) * 0.55, 0], long)[0], 0.06 * H, 0.85 * H))
      veins.push({ from: a, via: M, to: lerp(P, M, 0.24), w: 0.8 })
    })
    return { line: simplifyPolyline(relax(line, E * 0.012, o.edge === 'smooth' ? 4 : 1), E * 0.0012), veins }
  }
  // Inlets that make the outline cross itself or leave the tile are narrowed,
  // then dropped, shortest first.
  const fit = side => {
    for (let slim = 1; ; slim *= 0.75) {
      if (slim < 0.45) {
        const live = side.inlets.filter(q => !q.gone)
        if (!live.length) return trace(side, 1)
        live.reduce((m, q) => dist(q.Q, q.S) < dist(m.Q, m.S) ? q : m).gone = true
        slim = 1
      }
      const t = trace(side, slim)
      if (sound(t.line, inner, gap * 0.8)) return t
    }
  }
  const [L, R] = halves.map(fit), left = L.line, right = R.line, veins = [...L.veins, ...R.veins]
  const rib = [foot.c, ...Array.from({ length: 6 }, (_, i) => axis(H * (i + 1) / 7)), top.c]
  const lines = [{ line: [0.02, 0.2, 0.4, 0.6, 0.75, 0.9].map(t => axis(H * t)), w: 1.1 }]
  for (const q of veins) {
    const ctrl = sub(scale(q.via, 2), scale(add(q.from, q.to), 0.5))
    lines.push({ line: [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1].map(t => bez(q.from, lerp(ctrl, q.via, 0.4), q.to, t)), w: q.w })
  }
  return { left, right, rib, veins: lines, stem: [Bo, lerp(Bo, foot.c, 0.5), axis(E * 0.01)], unit: E, stemW, widest: W / 2 }
}
