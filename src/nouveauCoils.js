// Three-cornered whiplash coils, after the raised-line art nouveau tiles of
// about 1900: a flat band that winds inwards as a triangle, with bowed sides
// and sharp points.
//
// Every tile is cut into triangles from its centre to its edges, and each
// triangle holds one coil. The band enters across the edge midpoint at a
// slant, runs to one end of the edge, up to the point in the middle of the
// tile, down to the other end and so on inwards. Crossings are symmetric
// under a half turn, so the coils on both sides of an edge form one S.
//
// Corner k of a coil is a corner of its triangle shrunk towards the incentre
// by S(k). Shrinking a triangle that way insets its three sides by the same
// distance, so the band keeps an even width through every point.

import { edgeKey } from './celtic.js'
import { add, sub, scale, dist, lerp, centroid, cross, norm } from './geom/index.js'

const SLANT = 0.62        // angle between band and edge where they cross
const STEPS = 10          // points per side
const FIRST_TURN = STEPS * 4 + 1   // points of a band's outer side that face its surroundings
const SLIVER = 0.1        // flattest triangle that gets a coil: inradius over edge

const incentre = ([A, B, Q]) => {
  const a = dist(B, Q), b = dist(Q, A), c = dist(A, B), p = a + b + c
  const area = Math.abs(cross(sub(B, A), sub(Q, A))) / 2
  return { I: [(a * A[0] + b * B[0] + c * Q[0]) / p, (a * A[1] + b * B[1] + c * Q[1]) / p], r: 2 * area / p, longest: Math.max(a, b, c) }
}

// Can the tile be cut into triangles from its centre?
export function coilable(v, maxEdges) {
  if (v.length > maxEdges) return false
  const C = centroid(v)
  return v.every((p, i) => {
    const q = v[(i + 1) % v.length]
    return cross(sub(p, C), sub(q, C)) > 0.05 * dist(p, q) ** 2
  })
}

// Which way each edge's band leans: Pinwheel all alike, Mirrored alternating
// round every tile where the tiling allows it, spreading from the middle.
function leans(polys, use, flow) {
  const sign = new Map()
  if (flow !== 'mirror') return () => 1
  const C = polys.map(centroid)
  const keys = polys.map(v => v.map((p, k) => edgeKey(p, v[(k + 1) % v.length])))
  const byEdge = new Map()
  keys.forEach((l, i) => { if (use[i]) for (const k of l) { if (!byEdge.has(k)) byEdge.set(k, []); byEdge.get(k).push(i) } })
  const order = polys.map((_, i) => i).filter(i => use[i]).sort((a, b) => Math.round(Math.hypot(...C[a]) - Math.hypot(...C[b])) || a - b)
  const seen = new Set()
  for (const root of order) {
    if (seen.has(root)) continue
    seen.add(root)
    const queue = [root]
    for (let q = 0; q < queue.length; q++) {
      const l = keys[queue[q]], n = l.length
      const from = Math.max(0, l.findIndex(k => sign.has(k)))
      if (!sign.has(l[from])) sign.set(l[from], 1)
      for (let j = 1; j < n; j++) {
        const k = l[(from + j) % n]
        if (!sign.has(k)) sign.set(k, -sign.get(l[(from + j - 1) % n]))
      }
      for (const k of l) for (const t of byEdge.get(k)) if (!seen.has(t)) { seen.add(t); queue.push(t) }
    }
  }
  return k => sign.get(k) ?? 1
}

// Points from a to b along a bowed side; out is the side's outward normal.
// from / to: how much of the side the rounded corners at its ends take. The
// corner at b is rounded here, up to where the next side starts.
function side(a, b, out, bow, put, from = 0, to = 0, next = null) {
  const at = t => add(lerp(a, b, t), scale(out, bow * dist(a, b) * 4 * t * (1 - t)))
  for (let i = from ? 0 : 1; i <= STEPS; i++) put(at(from + (1 - from - to) * i / STEPS))
  if (!to || !next) return
  const p = at(1 - to), q = next(to)
  for (let i = 1; i < 8; i++) { const t = i / 8, u = 1 - t; put([0, 1].map(c => u * u * p[c] + 2 * u * t * b[c] + t * t * q[c])) }
}

function cubic(a, ta, b, tb, put) {
  const l = dist(a, b) * 0.38
  const p = add(a, scale(ta, l)), q = sub(b, scale(tb, l))
  for (let i = 1; i <= STEPS; i++) {
    const t = i / STEPS, u = 1 - t
    put([0, 1].map(c => u * u * u * a[c] + 3 * u * u * t * p[c] + 3 * u * t * t * q[c] + t * t * t * b[c]))
  }
}

// Indices the two sides of a band can't do without: both stay within tol; must are kept anyway.
function thin(a, b, tol, must) {
  const keep = new Uint8Array(a.length)
  keep[0] = keep[a.length - 1] = 1
  const off = (l, i, j, k) => {
    const dx = l[j][0] - l[i][0], dy = l[j][1] - l[i][1], x = l[k][0] - l[i][0], y = l[k][1] - l[i][1]
    const t = Math.min(1, Math.max(0, (x * dx + y * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(x - dx * t, y - dy * t)
  }
  for (const i of must) keep[i] = 1
  const stack = []
  for (let i = 0, j = 1; j < a.length; j++) if (keep[j]) { stack.push([i, j]); i = j }
  while (stack.length) {
    const [i, j] = stack.pop()
    let worst = tol, at = -1
    for (let k = i + 1; k < j; k++) { const e = Math.max(off(a, i, j, k), off(b, i, j, k)); if (e > worst) { worst = e; at = k } }
    if (at > 0) { keep[at] = 1; stack.push([i, at], [at, j]) }
  }
  return a.map((_, i) => i).filter(i => keep[i])
}

// One coil: both sides of the band from the edge inwards, thinned out, its
// first turn as neighbours see it (rim) and the middle of the band at its
// first four corners (tips), which stay vertices of the spine.
function drawArm(c, A, B, Q, tol) {
  const { S, W, bow } = c
  const { I } = incentre([A, B, Q]), M = lerp(A, B, 0.5)
  const T = c.s > 0 ? [B, Q, A] : [A, Q, B]
  const at = (k, sc) => add(I, scale(sub(T[(k + 3) % 3], I), sc))
  const outer = [], inner = []
  const po = p => outer.push(p), pi = p => inner.push(p)
  const normal = k => { const a = T[(k + 3) % 3], b = T[(k + 1) % 3], d = norm(sub(b, a)); const m = [d[1], -d[0]]; return cross(d, sub(I, a)) > 0 ? m : [-m[0], -m[1]] }
  if (c.mate) {
    const along = scale(norm(sub(B, A)), c.s)
    const nIn = scale(normal(2), -1)
    const h = c.enter / Math.sin(SLANT)
    const dir = add(scale(along, Math.cos(SLANT)), scale(nIn, Math.sin(SLANT)))
    const a = add(M, scale(along, h)), b = sub(M, scale(along, h))
    const end = norm(sub(along, scale(nIn, 0.12)))
    po(a); cubic(a, dir, at(0, S(0)), end, po)
    pi(b); cubic(b, dir, at(0, S(0) - W(0)), end, pi)
  } else {
    const p = at(2, S(0))
    po(p); side(p, at(0, S(0)), normal(2), bow, po)
    pi(p); side(p, at(0, S(0) - W(0)), normal(2), bow, pi)
  }
  // Corners get rounder towards the middle of the coil.
  const round = k => k < 2 || k >= c.last ? 0 : Math.min(0.42, 0.12 * (k - 1))
  const ends = k => { const x = Math.min(k, c.last); return [S(x), S(x) - (k >= c.last ? 0 : W(x))] }
  for (let k = 0; k < c.last; k++) {
    [po, pi].forEach((put, j) => {
      const p = at(k, ends(k)[j]), q = at(k + 1, ends(k + 1)[j]), z = at(k + 2, ends(k + 2)[j])
      const out = normal(k + 1)
      side(p, q, normal(k), bow, put, round(k), round(k + 1), t => add(lerp(q, z, t), scale(out, bow * dist(q, z) * 4 * t * (1 - t))))
    })
  }
  const must = [0, 1, 2, 3].map(k => {
    const goal = at(k, S(k) - W(k) / 2)
    let best = 0, d = Infinity
    for (let i = 0; i < outer.length; i++) { const e = dist(lerp(outer[i], inner[i], 0.5), goal); if (e < d) { d = e; best = i } }
    return best
  })
  const keep = thin(outer, inner, tol, must)
  return {
    outer: keep.map(i => outer[i]), inner: keep.map(i => inner[i]), rim: outer.slice(0, FIRST_TURN),
    tips: must.map(i => lerp(outer[i], inner[i], 0.5)),
  }
}

// polys: outlines (positive area); use[i]: tile i holds coils; walls: keys of
// edges no band may cross. Returns whips as nouveau.js keeps them, plus the
// open middle of every tile (rooms) for a bloom, and ties (see below).
export function buildCoils(polys, use, walls, o, tol) {
  const lean = leans(polys, use, o.flow)
  const turns = 0.9 + 0.95 * o.curl
  const last = 3 * turns
  const coils = [], edges = new Map(), rooms = []
  polys.forEach((v, i) => {
    if (!use[i]) return
    const C = centroid(v), n = v.length
    const inr = Math.min(...v.map((p, k) => { const q = v[(k + 1) % n]; return cross(sub(p, C), sub(q, C)) / dist(p, q) }))
    const hole = o.bloom === 'none' || n < 4 ? 0.03 * inr : inr * (n > 6 ? 0.24 : 0.2)
    rooms.push({ v, coils: [], arms: [] })
    v.forEach((A, k) => {
      const B = v[(k + 1) % n], M = lerp(A, B, 0.5)
      const Q = add(C, scale(norm(sub(M, C)), hole))
      const T = [A, B, Q]
      const { I, r, longest } = incentre(T)
      const key = edgeKey(A, B)
      const s = lean(key)
      const L = dist(A, B)
      if (r < SLIVER * L) return   // too flat to coil in; the tile next door closes its own coil
      const bow = Math.min(0.13, 0.3 * r / longest)
      const S0 = (1 - 0.08) / (1 + bow * longest / r)
      const S = x => S0 * Math.max(0, 1 - Math.max(0, x) / (last + 1.6)) ** 1.5
      const W = x => o.weight * (S(x) - S(x + 3))
      const c = { v, k, A, B, M, L, S, W, s, bow, last, half: W(0) * r / 2, mate: null, wall: walls.has(key), room: rooms[rooms.length - 1] }
      c.Q = Q
      coils.push(c)
      c.room.arms.push(c)
      if (c.wall) return
      const e = edges.get(key)
      if (e && dist(e.M, M) < 0.05 * L) { e.mate = c; c.mate = e } else edges.set(key, c)
    })
  })
  for (const c of coils) c.enter = c.mate ? Math.min(c.half, c.mate.half) : 0
  // Most coils of a tiling are congruent: each distinct one is drawn once, in
  // a frame with its edge along +x, and stamped.
  const drawn = new Map()
  const arm = c => {
    const { A, B, L, Q, s } = c
    const u = scale(sub(B, A), 1 / L), d = sub(Q, A)
    const q = [d[0] * u[0] + d[1] * u[1], cross(u, d)]
    const key = [L, q[0], q[1], c.enter].map(x => Math.round(x * 50)).join() + s
    let a = drawn.get(key)
    if (!a) drawn.set(key, a = drawArm(c, [0, 0], [L, 0], q, tol))
    const put = l => l.map(([x, y]) => [A[0] + x * u[0] - y * u[1], A[1] + x * u[1] + y * u[0]])
    c.tips = put(a.tips)
    return { outer: put(a.outer), inner: put(a.inner), rim: put(a.rim) }
  }
  const whips = [], done = new Set()
  for (const c of coils) {
    if (done.has(c)) continue
    done.add(c)
    const a = arm(c)
    c.room.coils.push(a.rim)
    let left = a.outer, right = a.inner
    if (c.mate) {
      done.add(c.mate)
      const b = arm(c.mate)
      c.mate.room.coils.push(b.rim)
      left = [...b.inner.slice().reverse(), ...a.outer.slice(1)]
      right = [...b.outer.slice().reverse(), ...a.inner.slice(1)]
    }
    whips.push({ spine: left.map((p, i) => lerp(p, right[i], 0.5)), left, right, halfWidth: c.half })
  }
  // Ties make faces of the open ground: the pocket inside every coil, the
  // middle of the tile, the lanes between coils and the space round vertices.
  const ties = []
  const link = (a, b) => { if (a && b) ties.push([a, b]) }
  for (const c of coils) {
    link(c.tips[0], c.tips[3])
    if (c.mate && !c.tied) { c.mate.tied = true; link(c.tips[0], c.mate.tips[2]); link(c.tips[2], c.mate.tips[0]) }
  }
  for (const { arms } of rooms) arms.forEach((c, i) => {
    const d = arms[(i + 1) % arms.length]
    link(c.tips[1], d.tips[1])
    link(c.tips[c.s > 0 ? 0 : 2], d.tips[d.s > 0 ? 2 : 0])
  })
  // Two lone coils beside the same plant: close off the space at the corner
  // between them, so the plant's face is little more than its tile.
  const lone = new Map()
  for (const c of coils) if (!c.mate) for (const k of [0, 2]) {
    const V = (k === 0) === c.s > 0 ? c.B : c.A, key = `${Math.round(V[0])},${Math.round(V[1])}`
    const e = lone.get(key)
    if (e) { link(e, c.tips[k]); lone.delete(key) } else lone.set(key, c.tips[k])
  }
  return { whips, rooms, ties, lean }
}

// The ground left open round every tiling vertex, where the points of the
// coils meet, gets a bud: one petal towards the centre of each coiled tile,
// as long as the coils leave room for. Returns petal outlines.
// shapes: every outline a petal has to stay clear of.
// sig(i) describes tile i's design; tiles are the outlines of all of them.
// Vertices with the same tiles round them share their petals.
export function buildBuds(rooms, shapes, tiles, sig) {
  const at = new Map()
  const key = p => `${Math.round(p[0])},${Math.round(p[1])}`
  const spots = []
  for (const { v } of rooms) {
    const C = centroid(v), E = dist(v[0], v[1])
    for (const p of v) {
      let s = null
      for (let x = -1; x <= 1 && !s; x++) for (let y = -1; y <= 1 && !s; y++) {
        s = (at.get(key([p[0] + x, p[1] + y])) ?? []).find(q => dist(q.p, p) < 0.5) ?? null
      }
      if (!s) { s = { p, to: [], E, tiles: [] }; spots.push(s); const k = key(p); if (!at.has(k)) at.set(k, []); at.get(k).push(s) }
      s.E = Math.min(s.E, E)
      s.to.push(Math.atan2(C[1] - p[1], C[0] - p[0]))
    }
  }
  tiles.forEach((v, i) => { for (const p of v) for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) {
    const s = (at.get(key([p[0] + x, p[1] + y])) ?? []).find(q => dist(q.p, p) < 0.5)
    if (s && !s.tiles.includes(i)) s.tiles.push(i)
  } })
  const kinds = spots.map(({ p, tiles: round }) => round.map(i => tiles[i].map(q => `${Math.round((q[0] - p[0]) * 5)},${Math.round((q[1] - p[1]) * 5)}`).sort().join(' ') + sig(i)).sort().join('|'))
  const known = new Map()
  const cell = spots.reduce((m, s) => Math.max(m, s.E), 1) * 0.6
  const grid = new Map()
  const slot = (x, y) => x * 100003 + y
  // Only the ground round the first vertex of every kind is looked at.
  const wanted = new Set(), first = new Set()
  spots.forEach(({ p }, n) => {
    if (first.has(kinds[n])) return
    first.add(kinds[n])
    const x = Math.floor(p[0] / cell), y = Math.floor(p[1] / cell)
    for (let i = x - 2; i <= x + 2; i++) for (let j = y - 2; j <= y + 2; j++) wanted.add(slot(i, j))
  })
  const isWanted = p => wanted.has(slot(Math.floor(p[0] / cell), Math.floor(p[1] / cell)))
  const put = p => {
    const k = slot(Math.floor(p[0] / cell), Math.floor(p[1] / cell))
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k).push(p)
  }
  for (const l of shapes) l.forEach((p, i) => {
    const q = l[(i + 1) % l.length]
    if (!isWanted(p) && !isWanted(q)) return
    const n = Math.min(40, Math.ceil(dist(p, q) / (cell * 0.07)))
    for (let j = 0; j < n; j++) put(lerp(p, q, j / n))
  })
  const out = []
  spots.forEach(({ p, to, E }, n) => {
    const k = kinds[n]
    const same = known.get(k)
    if (same) { for (const l of same.petals) out.push(l.map(q => [q[0] - same.p[0] + p[0], q[1] - same.p[1] + p[1]])); return }
    const petals = []
    known.set(k, { p, petals })
    const x = Math.floor(p[0] / cell), y = Math.floor(p[1] / cell)
    const near = []
    for (let i = x - 1; i <= x + 1; i++) for (let j = y - 1; j <= y + 1; j++) {
      for (const q of grid.get(slot(i, j)) ?? []) if (dist(p, q) < 0.6 * E) near.push(q)
    }
    const gap = 0.03 * E, base = 0.03 * E
    const sep = to.length < 3 ? 0.6 : Math.min(0.6, Math.PI / to.length)
    for (const a of to) {
      const u = [Math.cos(a), Math.sin(a)]
      // Longest lens (half as wide as FAT allows) that clears every coil.
      let L = 0.55 * E
      const FAT = Math.min(0.2, 0.42 * Math.tan(sep))
      const half = (q, l) => { const t = (q - base) / (l - base); return t <= 0 || t >= 1 ? 0 : FAT * l * Math.sin(Math.PI * t ** 0.85) ** 1.15 }
      for (const q of near) {
        const d = sub(q, p), f = d[0] * u[0] + d[1] * u[1], g = Math.abs(cross(u, d))
        if (g >= FAT * L + gap) continue
        for (let i = 0; i < 40 && L > base && f < L + gap && f > -gap && g < half(Math.min(Math.max(f, base), L), L) + gap; i++) L *= 0.95
      }
      if (L < 0.12 * E) continue
      const one = []
      for (let i = 0; i <= 10; i++) { const f = base + (L - base) * i / 10; one.push([f, half(f, L)]) }
      const put = (f, g) => [p[0] + u[0] * f - u[1] * g, p[1] + u[1] * f + u[0] * g]
      petals.push([...one.map(([f, g]) => put(f, g)), ...one.slice(1, -1).reverse().map(([f, g]) => put(f, -g))])
    }
    out.push(...petals)
  })
  return out
}
