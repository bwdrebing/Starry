// Arabesque fill: scrolling stems with leaves, buds and flowers packed into
// every tile, after the Timurid / Ottoman rumi–hatayi panels (the blue and
// gold kites of a star pattern, colouring-book arabesques).
//
// Those panels fill each tile with stems that scroll, fork and pass over and
// under one another, mirror-symmetric about the tile's axes. It reads as a
// knot, but it isn't one: the stems are open-ended trees, and the knotted
// look comes from stems crossing their own mirror twins on the axis.
//
// Per tile class (translates share one design; Vary picks one of 5 designs per tile):
//   • Symmetry — the tile's own rotations and mirrors about its vertex
//     centroid (Full), one mirror (Mirror) or none. Everything is placed in
//     whole orbits, so the design keeps the tile's symmetry.
//   • Scrolls — the tile is packed with circles, largest first (Scrolls sets
//     the largest). Each circle holds a scroll: a stem that sweeps round
//     near the rim and then curls in (Curl). A circle that is its own mirror
//     image can't hold a spiral, which is chiral: it becomes a flower.
//   • Forks — a new scroll's stem forks off the nearest stem already placed,
//     leaving along it and arriving tangent to its own circle, so every join
//     is a smooth S or C. Only the stems block the packing, not the circles,
//     so later scrolls nest inside the sweep of bigger ones. The first scroll
//     of a tree grows in from the tile edge, which anchors the ink (cut
//     paper holds together).
//   • Interlace — beside a mirror axis a scroll prefers to fork off the far
//     side, so its stem crosses its twin's; circles may also overlap their
//     mirror image. Crossings alternate over / under along each stem and the
//     under stem stops a gap short of the over one.
//   • Leaves — rumi leaves are set along the stems wherever one fits, and
//     stems end in a dot, a trefoil bud or a leaf.
//
// Widths are fractions of the reference edge length, so the scale is the
// same in every tile. Designs are cached per tile class and stamped.

import { referenceEdgeLength } from './hankin.js'
import { hashString, mulberry32, signedArea, pointInPolygon, distToBoundary, planarGraph, segmentsFromPolylines, facesFromSegments, insetPolygon, simplifyPolyline } from './geom/index.js'
import { tileFill } from './palette.js'
import { fillOp, strokeOp, loop, renderCanvas, renderSVG } from './layers/paint.js'

export const ARABESQUE_DEFAULTS = {
  width: 0.07,      // layout unit U (scroll spacing), fraction of the reference edge length
  stem: 0.4,        // stem width, in U
  scrolls: 0.5,     // size of the largest scrolls (0 small and even, 1 large)
  fill: 1.1,        // space between stems, ~U/2 at 1
  curl: 0.5,        // how far scrolls sweep and curl in
  leaves: 0.5,      // how many leaves, and stem ends that are leaves or buds
  interlace: 0.6,   // how often stems cross their mirror twins
  symmetry: 'full', // 'full' | 'mirror' | 'none'
  vary: false, seed: 1,
  look: 'filled',   // 'filled' | 'outline' (colouring-book line art)
  ink: 'navy',      // 'navy' | 'gold' | 'black' | 'tiles'
  ground: 'cream',  // 'cream' | 'dark' | 'tiles' | 'none'
  margin: 0.6,      // clearance from the tile edge, in U
}

export const ARABESQUE_INKS = { navy: '#1f2a8a', gold: '#d9ad4a', black: '#161616' }
export const ARABESQUE_GROUNDS = { cream: '#f1ead6', dark: '#17203f' }
const OUTLINE_INK = '#1a1a1a'
const PAPER = '#fbf8ef'

const Z_GROUND = -2
const Z_INK = -0.75

const TAU = Math.PI * 2

// ── Small helpers ───────────────────────────────────────────────────────────

function vertexCentroid(v) {
  let x = 0, y = 0
  for (const p of v) { x += p[0]; y += p[1] }
  return [x / v.length, y / v.length]
}

// The tile turned so one of its edges lies along +x, listed from that edge's
// start: of all edges, the one giving the smallest key. Returns the turned
// outline, its key and the turn back (cos, sin).
function canonicalFrame(local) {
  const n = local.length
  let best = null
  for (let i = 0; i < n; i++) {
    const a = local[i], b = local[(i + 1) % n]
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
    const cs = Math.cos(ang), sn = Math.sin(ang)
    const pts = []
    for (let k = 0; k < n; k++) {
      const [x, y] = local[(i + k) % n]
      pts.push([cs * x + sn * y, -sn * x + cs * y])
    }
    // Offset so symmetric coordinates don't sit on a rounding boundary, where
    // float noise would split congruent tiles into several classes.
    const key = pts.map(([x, y]) => `${Math.round(x * 20 + 0.137)},${Math.round(y * 20 + 0.137)}`).join(';')
    if (!best || key < best.key) best = { pts, key, cos: cs, sin: sn }
  }
  return best
}

// Signed distance to the polygon outline: positive inside.
function edgeDist(p, v) {
  const d = distToBoundary(p, v)
  return pointInPolygon(p, v) ? d : -d
}

// ── Symmetry ────────────────────────────────────────────────────────────────

// Affine maps [a, b, c, d] (x' = a x + b y, y' = c x + d y) about the origin
// that take the vertex set onto itself.
export function symmetryGroup(local, mode) {
  const n = local.length
  let R = 0
  for (const [x, y] of local) R = Math.max(R, Math.hypot(x, y))
  const tol = R * 0.01
  const same = (m) => local.every(([x, y]) => {
    const X = m[0] * x + m[1] * y, Y = m[2] * x + m[3] * y
    return local.some(q => Math.hypot(q[0] - X, q[1] - Y) < tol)
  })
  const rots = [], mirrors = []
  if (mode === 'none') return [[1, 0, 0, 1]]
  for (let k = 1; k < n; k++) {
    const a = TAU * k / n, m = [Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a)]
    if (same(m)) rots.push(m)
  }
  // Mirror axes through the centroid and a vertex or an edge midpoint.
  const axes = []
  for (let i = 0; i < n; i++) {
    const a = local[i], b = local[(i + 1) % n]
    axes.push(Math.atan2(a[1], a[0]), Math.atan2((a[1] + b[1]) / 2, (a[0] + b[0]) / 2))
  }
  for (const t of axes) {
    const c = Math.cos(2 * t), s = Math.sin(2 * t), m = [c, s, s, -c]
    if (mirrors.some(q => Math.abs(q[0] - c) < 1e-6 && Math.abs(q[1] - s) < 1e-6)) continue
    if (same(m)) mirrors.push(m)
  }
  if (mode === 'mirror') return mirrors.length ? [[1, 0, 0, 1], mirrors[0]] : [[1, 0, 0, 1]]
  // Close the group: identity, rotations, mirrors (rotations × one mirror).
  const group = [[1, 0, 0, 1], ...rots]
  if (mirrors.length) {
    const m0 = mirrors[0]
    for (const r of [[1, 0, 0, 1], ...rots]) {
      group.push([r[0] * m0[0] + r[1] * m0[2], r[0] * m0[1] + r[1] * m0[3], r[2] * m0[0] + r[3] * m0[2], r[2] * m0[1] + r[3] * m0[3]])
    }
  }
  return group
}

const apply = (m, [x, y]) => [m[0] * x + m[1] * y, m[2] * x + m[3] * y]
const det = m => m[0] * m[3] - m[1] * m[2]

// ── Spatial hash of stem samples ───────────────────────────────────────────

class Grid {
  constructor(cell) { this.cell = cell; this.map = new Map() }
  // Numeric keys (string keys made most of the garbage while packing).
  key(x, y) { return (Math.floor(x / this.cell) + 32768) * 65536 + Math.floor(y / this.cell) + 32768 }
  add(s) {
    const k = this.key(s.x, s.y)
    let b = this.map.get(k)
    if (!b) { b = []; this.map.set(k, b) }
    b.push(s)
  }
  // Drops entries for good (dead candidates), so later queries skip them.
  prune(dead) {
    for (const [k, b] of this.map) {
      const keep = b.filter(s => !dead(s))
      if (keep.length) this.map.set(k, keep); else this.map.delete(k)
    }
  }
  near(x, y, r, fn) {
    const c = this.cell
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c)
    const y0 = Math.floor((y - r) / c), y1 = Math.floor((y + r) / c)
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) {
      const b = this.map.get((i + 32768) * 65536 + j + 32768)
      if (b) for (const s of b) fn(s)
    }
  }
}

// ── Scroll layout ───────────────────────────────────────────────────────────

// Returns { stems, ornaments, leaves } in the tile frame. A stem is
// { pts, hw, fam, m, pc, lead, end, endKind }: fam is shared by an orbit's
// images (so they end alike), m is the symmetry map of this image, pc the
// stem it forks off and lead the number of samples before its scroll.
function buildArabesque(local, o, W, seedKey, edgeW = W) {
  const rng = mulberry32(hashString(`${seedKey}|${o.seed}`))
  const group = symmetryGroup(local, o.symmetry)
  const mirrors = group.filter(m => det(m) < 0)
  const hw0 = W * o.stem / 2
  const gap = Math.max(0.2, o.fill) * W * 0.5
  const margin = o.margin * W
  const pitch = 2 * hw0 + gap
  const rhoMax = W * (2.2 + 2.6 * o.scrolls)
  const rhoMin = W * 0.95
  const hubMax = W * 2
  let R = 0
  for (const [x, y] of local) R = Math.max(R, Math.hypot(x, y))

  const stems = [], ornaments = []
  const mids = [], midUsed = []
  {
    const area = signedArea(local)
    for (let i = 0; i < local.length; i++) {
      const a = local[i], b = local[(i + 1) % local.length]
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1
      // inward normal from the winding
      const n = area > 0 ? [-dy / L, dx / L] : [dy / L, -dx / L]
      // Edges too short for a stem (flat corners of conformed tiles) get none.
      if (L > W * 1.5) { mids.push({ p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n }); midUsed.push(false) }
    }
  }
  // One width for the whole tiling where stems cross an edge (edgeW is the
  // tiling's unit), but not much wider than this tile's own stems.
  const hwEdge = edgeW * o.stem / 2 * 1.1
  const samples = new Grid(W * 1.5)          // every stem sample: { x, y, hw, stem }
  const reachMax = rhoMax + gap

  // Candidate centres with their clearance, kept up to date as stems land.
  const cstep = Math.max(W / 2.2, R / 110)
  const cand = []
  const cgrid = new Grid(reachMax)
  for (let x = -R; x <= R; x += cstep) for (let y = -R; y <= R; y += cstep) {
    const e = edgeDist([x, y], local) - margin
    if (e > rhoMin) { const c = { x, y, e, d: e }; cand.push(c); cgrid.add(c) }
  }
  // A candidate whose clearance drops under rhoMin can never be picked:
  // every so often they are pruned, so packing gets cheaper as it fills.
  let occupied = 0
  const occupy = (p, r, stem) => {
    samples.add({ x: p[0], y: p[1], hw: r, stem })
    cgrid.near(p[0], p[1], reachMax, c => {
      const dx = c.x - p[0], dy = c.y - p[1], lim = c.d + r + gap * 0.5
      if (lim <= 0 || dx * dx + dy * dy >= lim * lim) return
      c.d = Math.hypot(dx, dy) - r - gap * 0.5
    })
    if (++occupied % 400 === 0) cgrid.prune(c => c.d < rhoMin)
  }
  const addStem = st => {
    st.id = stems.length
    stems.push(st)
    st.pts.forEach((q, j) => { if (j % 3 === 0 || j === st.pts.length - 1) occupy(q, st.hw[j], st.id) })
    return st
  }

  const ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0])
  const bez = (P, T0, Q, T1, hwA, hwB, k = 0.45) => {
    const L = Math.hypot(Q[0] - P[0], Q[1] - P[1]) * k
    const C1 = [P[0] + T0[0] * L, P[1] + T0[1] * L], C2 = [Q[0] - T1[0] * L, Q[1] - T1[1] * L]
    const m = Math.max(3, Math.ceil(Math.hypot(Q[0] - P[0], Q[1] - P[1]) / (hw0 * 0.8)))
    const pts = [], hws = []
    for (let j = 0; j < m; j++) {
      const u = j / m, v = 1 - u
      pts.push([v * v * v * P[0] + 3 * v * v * u * C1[0] + 3 * v * u * u * C2[0] + u * u * u * Q[0],
        v * v * v * P[1] + 3 * v * v * u * C1[1] + 3 * v * u * u * C2[1] + u * u * u * Q[1]])
      hws.push(hwA + (hwB - hwA) * u)
    }
    return { pts, hws }
  }

  // The scroll inside a circle (centre c, radius rho) entered at angle phi0,
  // turning `s`: a sweep near the rim, then a curl that tightens to the
  // centre. The radius loses max(pitch, (1 − q)·r) per turn once curling.
  const sweep = TAU * (0.45 + 0.35 * o.curl)
  const q = 0.42 - 0.12 * o.curl
  const curlTurns = 0.55 + 0.9 * o.curl
  const scroll = (c, rho, phi0, s, hw) => {
    const r0 = rho - hw - gap / 2
    const rEnd = hw * 1.3
    const dt = Math.max(0.03, Math.min(0.2, hw0 * 0.9 / Math.max(r0, 1e-6)))
    const pts = [], hws = []
    let r = r0
    for (let t = 0; t < TAU * 4; t += dt) {
      const a = phi0 + s * t
      pts.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r])
      hws.push(hw * (0.55 + 0.45 * Math.min(1, Math.max(0, (r - rEnd) / Math.max(1e-6, r0 - rEnd)) * 1.4)))
      if (t > sweep) r -= Math.max(pitch, (1 - q) * r) * dt / TAU
      else r -= pitch * 0.15 * dt / TAU
      if (t > sweep && (r < rEnd || t > sweep + TAU * curlTurns)) break
    }
    return { pts, hws }
  }

  // Where a new circle's stem forks off: the stem sample near it with the
  // best mix of distance and tangency, away from stem tips. Returns
  // { stem, j, F, T } or null.
  const forkFor = (c, rho) => {
    let best = null
    samples.near(c[0], c[1], rho + W * (1.2 + 2.5 * o.interlace), s => {
      if (s.stem < 0) return
      const st = stems[s.stem]
      if (!st || st.noFork) return
      const pts = st.pts
      // the sample's index: nearest point
      let j = st.index.get(`${s.x},${s.y}`)
      if (j == null || j < 2 || j > pts.length - Math.max(4, pts.length * 0.12)) return
      const a = pts[j - 1], b = pts[j + 1]
      const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      let T = [(b[0] - a[0]) / tl, (b[1] - a[1]) / tl]
      const v = [c[0] - s.x, c[1] - s.y]
      const dist = Math.hypot(v[0], v[1]) - rho
      if (dist < -hw0) return
      // Branches leave forwards along the parent.
      const along = (T[0] * v[0] + T[1] * v[1]) / (Math.hypot(v[0], v[1]) || 1)
      const jitter = hashString(`${seedKey}|${o.seed}|${st.fam}|${j}`) / 4294967296
      let sc = dist / W - 0.8 * along + o.interlace * jitter * 1.5
      // Interlace: a scroll beside a mirror axis prefers to fork off the far
      // side, so its stem crosses its mirror twin's on the axis.
      for (const m of mirrors) {
        const mc = apply(m, c)
        const dm = Math.hypot(mc[0] - c[0], mc[1] - c[1])
        if (dm > rho * 0.5 && dm < rho * 2 + W * 3 && Math.hypot(s.x - mc[0], s.y - mc[1]) < Math.hypot(s.x - c[0], s.y - c[1])) sc -= 2.2 * o.interlace
      }
      if (!best || sc < best.sc) best = { sc, stem: s.stem, j, F: [s.x, s.y], T }
    })
    return best
  }

  let fam = 0
  const placeOrbit = (c, rho, hub) => {
    const f = fam++
    const hw = hw0 * (stems.length ? 1 : 1.15)
    if (hub) {
      const fr = Math.min(rho * 0.85, W * 1.9)
      const first = ornaments.length
      for (const m of group) {
        const at = apply(m, c)
        if (ornaments.slice(first).some(f => Math.hypot(f.at[0] - at[0], f.at[1] - at[1]) < fr * 0.3)) continue
        ornaments.push({ kind: 'flower', at, size: fr, petals: group.length >= 6 ? Math.min(8, group.length / 2) : 6, dir: Math.atan2(at[1], at[0]) })
        // disc for the packing
        for (let t = 0; t < 10; t++) occupy([at[0] + Math.cos(TAU * t / 10) * fr * 0.4, at[1] + Math.sin(TAU * t / 10) * fr * 0.4], fr * 0.62, -1)
      }
      const fk = forkFor(c, fr)
      if (fk) {
        for (const f of ornaments.slice(first)) f.tied = true
        const a = ang(c, fk.F)
        const Q = [c[0] + Math.cos(a) * fr * 0.8, c[1] + Math.sin(a) * fr * 0.8]
        const sgn = (fk.T[0] * (Q[0] - fk.F[0]) + fk.T[1] * (Q[1] - fk.F[1])) >= 0 ? 1 : -1
        const b = bez(fk.F, [fk.T[0] * sgn, fk.T[1] * sgn], Q, [-Math.cos(a), -Math.sin(a)], stems[fk.stem].hw[fk.j] * 0.9, hw * 0.8)
        // mirror pairs of this branch
        const seen = []
        for (const m of group) {
          const F = apply(m, fk.F)
          if (seen.some(p => Math.hypot(p[0] - F[0], p[1] - F[1]) < hw0 * 0.3)) continue
          seen.push(F)
          addStem(withIndex({ pts: b.pts.map(p => apply(m, p)), hw: b.hws, fam: f, m, pc: parentOf(F), lead: b.pts.length, end: 'flower', noFork: true }))
        }
      }
      return
    }
    const fk = forkFor(c, rho)
    let lead = null, phi0, s, anchor = null
    if (fk || !mids.length) {
      if (!fk) return
      phi0 = ang(c, fk.F)
      const E0 = [c[0] + Math.cos(phi0) * rho, c[1] + Math.sin(phi0) * rho]
      const sgn = (fk.T[0] * (E0[0] - fk.F[0]) + fk.T[1] * (E0[1] - fk.F[1])) >= 0 ? 1 : -1
      const T0 = [fk.T[0] * sgn, fk.T[1] * sgn]
      // Turn so the entry tangent carries on from the branch.
      const perp = [-Math.sin(phi0), Math.cos(phi0)]
      s = (perp[0] * T0[0] + perp[1] * T0[1]) >= 0 ? 1 : -1
      // Enter a little round the circle, so the branch arrives tangentially.
      phi0 += s * 0.5
    } else {
      // Root: grows in from the nearest point of the tile edge, so every
      // stem is anchored (cut paper holds together).
      anchor = nearestEdgePoint(c)
      phi0 = ang(c, anchor.p)
      s = rng() < 0.5 ? 1 : -1
      phi0 += s * 0.5
    }
    const sc = scroll(c, rho, phi0, s, hw)
    if (anchor) {
      const E = sc.pts[0]
      const Ta = phi0 + s * Math.PI / 2
      const P = anchor.p
      lead = bez(P, anchor.n, E, [Math.cos(Ta), Math.sin(Ta)], hwEdge, sc.hws[0], 0.5)
      markMids(P)
    } else if (fk) {
      const E = sc.pts[0]
      const Ta = phi0 + s * Math.PI / 2
      const sgn = (fk.T[0] * (E[0] - fk.F[0]) + fk.T[1] * (E[1] - fk.F[1])) >= 0 ? 1 : -1
      lead = bez(fk.F, [fk.T[0] * sgn, fk.T[1] * sgn], E, [Math.cos(Ta), Math.sin(Ta)], Math.min(hw, stems[fk.stem].hw[fk.j]) * 0.95, sc.hws[0])
    }
    const pts = lead ? [...lead.pts, ...sc.pts] : sc.pts
    const hws = lead ? [...lead.hws, ...sc.hws] : sc.hws
    const seen = []
    for (const m of group) {
      const q0 = apply(m, c)
      if (seen.some(p => Math.hypot(p[0] - q0[0], p[1] - q0[1]) < rho * 0.2)) continue
      seen.push(q0)
      const F = lead ? apply(m, pts[0]) : null
      addStem(withIndex({ pts: pts.map(p => apply(m, p)), hw: hws, fam: f, m, pc: F && !anchor ? parentOf(F) : -1, anchored: !!anchor, lead: lead ? lead.pts.length : 0, end: 'curl', kSign: s * Math.sign(det(m)) }))
    }
  }
  // Nearest point on the tile outline, with the inward normal there.
  // Roots start at edge midpoints, which the neighbouring tile shares: every
  // midpoint gets a stem leaving along the inward normal at the same width,
  // so stems run straight on from tile to tile.
  function nearestEdgePoint(c) {
    let best = null
    for (let i = 0; i < mids.length; i++) {
      const d = Math.hypot(c[0] - mids[i].p[0], c[1] - mids[i].p[1]) + (midUsed[i] ? R * 4 : 0)
      if (!best || d < best.d) best = { ...mids[i], i, d }
    }
    return best
  }
  function markMids(P) {
    for (const m of group) {
      const q = apply(m, P)
      for (let i = 0; i < mids.length; i++) if (Math.hypot(q[0] - mids[i].p[0], q[1] - mids[i].p[1]) < hw0 * 0.3) midUsed[i] = true
    }
  }
  function withIndex(st) {
    st.index = new Map(st.pts.map((p, j) => [`${p[0]},${p[1]}`, j]))
    return st
  }
  function parentOf(F) {
    let best = -1, bd = Infinity
    samples.near(F[0], F[1], W, s => {
      if (s.stem < 0) return
      const d = Math.hypot(s.x - F[0], s.y - F[1])
      if (d < bd) { bd = d; best = s.stem }
    })
    return best
  }

  let hubs = 0
  const maxHubs = group.length > 2 ? 1 + Math.floor(group.length / 6) : 2
  for (let guard = 0; guard < 600; guard++) {
    let best = null
    if (guard % 16 === 0) {
      let k = 0
      for (const cc of cand) if (cc.d >= rhoMin) cand[k++] = cc
      cand.length = k
    }
    for (const cc of cand) {
      if (cc.d < rhoMin) continue
      const v = Math.min(cc.d, rhoMax)
      if (!best || v > best.v + 1e-9 || (Math.abs(v - best.v) < 1e-9 && cc.e > best.c.e)) best = { c: cc, v }
    }
    if (!best) break
    let c = [best.c.x, best.c.y], rho = best.v, hub = false
    for (const m of mirrors) {
      const im = apply(m, c)
      const dd = Math.hypot(im[0] - c[0], im[1] - c[1])
      if (dd < rho * 2) {
        // A flower goes on the tile's centre. On an axis its whole orbit
        // would have to follow, which turns the tile into a flower bed; only
        // tiles with a single mirror get flowers along it.
        if (dd < rho * 0.45 && hubs < maxHubs && (group.length <= 2 || Math.hypot(c[0], c[1]) < rho * 0.45)) {
          c = group.length > 2 ? [0, 0] : [(im[0] + c[0]) / 2, (im[1] + c[1]) / 2]; hub = true
          rho = Math.min(rho, hubMax)
        } else rho = Math.min(rho, Math.max(dd / 2 - gap * 0.25, Math.min(rho, dd / 2 + dd * 0.35 * o.interlace)))
      }
    }
    if (rho < rhoMin) { best.c.d = Math.min(best.c.d, rhoMin * 0.99); continue }
    if (hub) hubs++
    placeOrbit(c, rho, hub)
    // never pick the same spot twice
    best.c.d = Math.min(best.c.d, 0)
  }

  // Flowers placed before any stem was near: tie each to the nearest stem.
  for (const orn of ornaments) {
    if (orn.tied) continue
    let best = null
    samples.near(orn.at[0], orn.at[1], orn.size + W * 4, s2 => {
      if (s2.stem < 0) return
      const st = stems[s2.stem]
      if (!st || st.end === 'flower') return
      const j = st.index.get(`${s2.x},${s2.y}`)
      if (j == null || j < 2 || j > st.pts.length - 4) return
      const d = Math.hypot(s2.x - orn.at[0], s2.y - orn.at[1])
      if (!best || d < best.d) best = { d, st, j }
    })
    if (!best) continue
    const { st, j } = best
    const F = st.pts[j], a0 = st.pts[j - 1], a1 = st.pts[j + 1]
    const tl = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) || 1
    const a = ang(orn.at, F)
    const Q = [orn.at[0] + Math.cos(a) * orn.size * 0.8, orn.at[1] + Math.sin(a) * orn.size * 0.8]
    let T = [(a1[0] - a0[0]) / tl, (a1[1] - a0[1]) / tl]
    if (T[0] * (Q[0] - F[0]) + T[1] * (Q[1] - F[1]) < 0) T = [-T[0], -T[1]]
    const b = bez(F, T, Q, [-Math.cos(a), -Math.sin(a)], st.hw[j] * 0.9, hw0 * 0.8)
    orn.tied = true
    const f = fam++, seen = []
    for (const m of group) {
      const Fm = apply(m, F)
      if (seen.some(p => Math.hypot(p[0] - Fm[0], p[1] - Fm[1]) < hw0 * 0.3)) continue
      seen.push(Fm)
      addStem(withIndex({ pts: b.pts.map(p => apply(m, p)), hw: b.hws, fam: f, m, pc: parentOf(Fm), lead: b.pts.length, end: 'flower', noFork: true }))
    }
  }

  // Edge midpoints no root reached: a stem from each joins the nearest stem,
  // merging along it, so the neighbouring tile's stem has one to meet.
  for (let i = 0; i < mids.length; i++) {
    if (midUsed[i]) continue
    const { p: P, n } = mids[i]
    let best = null
    samples.near(P[0], P[1], R, s2 => {
      if (s2.stem < 0) return
      const st = stems[s2.stem]
      if (!st || st.end === 'flower' || st.end === 'join') return
      const j = st.index.get(`${s2.x},${s2.y}`)
      if (j == null || j < 2 || j > st.pts.length - 4) return
      const v = [s2.x - P[0], s2.y - P[1]]
      const d = Math.hypot(v[0], v[1])
      if (d < W) return
      // Prefer targets ahead (along the inward normal) and stems already thick.
      const sc = d * (1.6 - (n[0] * v[0] + n[1] * v[1]) / d * 0.6)
      if (!best || sc < best.sc) best = { sc, st, j }
    })
    markMids(P)
    if (!best) continue
    const { st, j } = best
    const F = st.pts[j], a0 = st.pts[j - 1], a1 = st.pts[j + 1]
    const tl = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) || 1
    let T = [(a1[0] - a0[0]) / tl, (a1[1] - a0[1]) / tl]
    if (T[0] * (F[0] - P[0]) + T[1] * (F[1] - P[1]) < 0) T = [-T[0], -T[1]]
    const b = bez(P, n, F, T, hwEdge, st.hw[j], 0.5)
    const f = fam++, seen = []
    for (const m of group) {
      const Pm = apply(m, P)
      if (seen.some(q => Math.hypot(q[0] - Pm[0], q[1] - Pm[1]) < hw0 * 0.3)) continue
      seen.push(Pm)
      addStem(withIndex({ pts: b.pts.map(q => apply(m, q)), hw: b.hws, fam: f, m, pc: parentOf(apply(m, F)), anchored: true, lead: b.pts.length, end: 'join', noFork: true }))
    }
  }

  // Stem ends: one choice per orbit so images match.
  const endKind = new Map()
  for (const st of stems) {
    if (st.end === 'flower' || st.end === 'join') { st.endKind = 'none'; continue }
    if (!endKind.has(st.fam)) {
      const r = rng()
      endKind.set(st.fam, r < o.leaves * 0.45 ? 'leaf' : r < o.leaves * 0.8 ? 'bud' : 'dot')
    }
    st.endKind = endKind.get(st.fam)
  }

  // ── Leaves along the stems, wherever one fits. Placed on one stem of each
  // orbit and copied to its images, so the leaves keep the symmetry.
  const leaves = []
  if (o.leaves > 0) {
    const occ = new Grid(W)
    const add = (x, y, r, tag) => occ.add({ x, y, hw: r, tag })
    for (const st of stems) st.pts.forEach((q, j) => add(q[0], q[1], st.hw[j], -1))
    for (const orn of ornaments) add(orn.at[0], orn.at[1], orn.size, -1)
    const lgap = gap * 0.45
    let baseR = 0
    const free = (q, r, base) => {
      let ok = true
      occ.near(q[0], q[1], r + W * 1.5, s2 => {
        if (!ok) return
        const dx = s2.x - q[0], dy = s2.y - q[1], lim = s2.hw + r + lgap
        if (dx * dx + dy * dy >= lim * lim) return
        if (base && s2.tag === -1) {
          const bx = s2.x - base[0], by = s2.y - base[1]
          if (bx * bx + by * by < baseR * baseR) return
        }
        ok = false
      })
      return ok && edgeDist(q, local) - margin * 0.5 >= r
    }
    const isId = m => Math.abs(m[0] - 1) < 1e-9 && Math.abs(m[3] - 1) < 1e-9 && Math.abs(m[1]) < 1e-9
    const L0 = W * (1.2 + 1.3 * o.leaves)
    const spacing = W * (1.8 - 1.0 * o.leaves)
    let tag = 0
    const reps = stems.filter(st => isId(st.m)).sort((a, b) => b.hw[0] - a.hw[0])
    for (const st of reps) {
      const pts = st.pts, nP = pts.length
      let arc = 0, next = spacing * (0.5 + 0.5 * rng())
      for (let j = 2; j < nP - 3; j++) {
        arc += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1])
        if (arc < next) continue
        const a0 = pts[j - 2], a1 = pts[j + 2]
        const tan = Math.atan2(a1[1] - a0[1], a1[0] - a0[0])
        const cr = (pts[j][0] - a0[0]) * (a1[1] - pts[j][1]) - (pts[j][1] - a0[1]) * (a1[0] - pts[j][0])
        const outs = cr > 0 ? [-1, 1] : [1, -1]
        let placed = false
        for (const out of outs) {
          for (const [scale, spread] of [[1, 0.75], [1, 0.45], [1, 1.1], [0.75, 0.75], [0.75, 0.45], [0.55, 0.75]]) {
            const len = L0 * scale, wid = len * 0.26
            const hw = st.hw[j]
            const dir = tan + out * spread
            const base = [pts[j][0] + Math.cos(tan + out * Math.PI / 2) * hw * 0.6, pts[j][1] + Math.sin(tan + out * Math.PI / 2) * hw * 0.6]
            const bend = -out * 0.9
            const shape = leafShape(base, dir, len, wid, bend, scale === 1)
            baseR = len * 0.45
            // Test the leaf's spine and all its images.
            const spine = leafSpine(base, dir, len, bend)
            let ok = true
            for (const m of group) {
              for (let u = spine.length - 1; u >= 2 && ok; u--) {
                const r = wid * Math.sin(Math.PI * Math.pow(u / (spine.length - 1), 0.7))
                if (!free(apply(m, spine[u]), Math.max(r, hw0 * 0.5), apply(m, pts[j]))) ok = false
              }
              if (!ok) break
            }
            if (!ok) continue
            tag++
            const seen = []
            for (const m of group) {
              const key = apply(m, base)
              if (seen.some(q => Math.hypot(q[0] - key[0], q[1] - key[1]) < hw0 * 0.3)) continue
              seen.push(key)
              leaves.push(shape.map(q => apply(m, q)))
              for (let u = 1; u < spine.length; u++) {
                const r = wid * Math.sin(Math.PI * Math.pow(u / (spine.length - 1), 0.7))
                const q = apply(m, spine[u])
                add(q[0], q[1], Math.max(r, hw0 * 0.5), tag)
              }
            }
            placed = true
            break
          }
          if (placed) break
        }
        next = arc + (placed ? spacing : spacing * 0.3)
      }
    }
  }
  return { stems, ornaments, leaves }
}

// ── Weave ───────────────────────────────────────────────────────────────────

function segX(a, b, c, d) {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1]
  const den = rx * sy - ry * sx
  if (Math.abs(den) < 1e-12) return null
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den
  if (t < 0 || t > 1 || u < 0 || u > 1) return null
  return [t, u]
}

// Visible sample ranges of every stem after the weave: [{ stem, i0, i1, t0, t1 }]
// where t0 / t1 are fractional sample indices.
// Bounding boxes of runs of CHUNK segments, to skip far-apart stretches.
const CHUNK = 8
function chunkBoxes(pts) {
  const out = []
  for (let k = 0; k + 1 < pts.length; k += CHUNK) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (let i = k; i <= Math.min(pts.length - 1, k + CHUNK); i++) {
      const [x, y] = pts[i]
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
    }
    out.push([x0, y0, x1, y1])
  }
  return out
}
const overlaps = (p, q) => p[0] <= q[2] && q[0] <= p[2] && p[1] <= q[3] && q[1] <= p[3]

function weave(stems, gap, seedKey) {
  const X = stems.map(() => [])
  const boxes = stems.map(st => chunkBoxes(st.pts))
  const whole = boxes.map(bs => bs.reduce((u, b) => [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]))
  for (let a = 0; a < stems.length; a++) {
    const A = stems[a].pts
    for (let b = a + 1; b < stems.length; b++) {
      if (!overlaps(whole[a], whole[b])) continue
      const B = stems[b].pts
      for (let ca = 0; ca < boxes[a].length; ca++) for (let cb = 0; cb < boxes[b].length; cb++) {
      if (!overlaps(boxes[a][ca], boxes[b][cb])) continue
      for (let i = ca * CHUNK; i < Math.min(A.length - 1, (ca + 1) * CHUNK); i++) {
        const ax0 = Math.min(A[i][0], A[i + 1][0]), ax1 = Math.max(A[i][0], A[i + 1][0])
        const ay0 = Math.min(A[i][1], A[i + 1][1]), ay1 = Math.max(A[i][1], A[i + 1][1])
        for (let j = cb * CHUNK; j < Math.min(B.length - 1, (cb + 1) * CHUNK); j++) {
          if (Math.max(B[j][0], B[j + 1][0]) < ax0 || Math.min(B[j][0], B[j + 1][0]) > ax1) continue
          if (Math.max(B[j][1], B[j + 1][1]) < ay0 || Math.min(B[j][1], B[j + 1][1]) > ay1) continue
          const r = segX(A[i], A[i + 1], B[j], B[j + 1])
          if (!r) continue
          // Skip junctions: a branch leaving its parent near its own root.
          // A branch never weaves with the stem it forks from, and shallow
          // touches (near-parallel stretches) are not crossings.
          if (stems[b].pc === a || stems[a].pc === b) continue
          if (stems[a].pc >= 0 && stems[a].pc === stems[b].pc && (i < stems[a].lead || j < stems[b].lead)) continue
          {
            const d1x = A[i + 1][0] - A[i][0], d1y = A[i + 1][1] - A[i][1], d2x = B[j + 1][0] - B[j][0], d2y = B[j + 1][1] - B[j][1]
            const sn = Math.abs(d1x * d2y - d1y * d2x) / ((Math.hypot(d1x, d1y) * Math.hypot(d2x, d2y)) || 1)
            if (sn < 0.3) continue
          }
          const c = { a, b, ta: i + r[0], tb: j + r[1], over: null }
          X[a].push(c); X[b].push(c)
        }
      }
      }
    }
  }
  // Alternate along each stem, thickest stems first.
  const order = stems.map((_, i) => i).sort((u, v) => stems[v].hw[0] - stems[u].hw[0])
  for (const s of order) {
    const xs = X[s].sort((p, q) => (p.a === s ? p.ta : p.tb) - (q.a === s ? q.ta : q.tb))
    // Phase from the first decided crossing, else from the seed.
    let phase = null
    xs.forEach((c, i) => { if (phase == null && c.over != null) phase = ((c.over === s) ? 0 : 1) ^ (i & 1) })
    if (phase == null) phase = hashString(`${seedKey}|${stems[s].fam}`) & 1
    xs.forEach((c, i) => {
      if (c.over != null) return
      const sOver = ((i & 1) ^ phase) === 0
      c.over = sOver ? s : (c.a === s ? c.b : c.a)
    })
  }
  // Cut under stems.
  const runs = []
  for (let s = 0; s < stems.length; s++) {
    const st = stems[s], n = st.pts.length
    const cuts = []
    for (const c of X[s]) {
      if (c.over === s) continue
      const t = c.a === s ? c.ta : c.tb
      const o = stems[c.over], to = c.a === s ? c.tb : c.ta
      const ohw = o.hw[Math.min(o.hw.length - 1, Math.round(to))]
      // Half the cut length along this stem: the over ribbon + gap, divided
      // by the sine of the crossing angle (capped).
      const i = Math.min(n - 2, Math.floor(t)), j = Math.min(o.pts.length - 2, Math.floor(to))
      const d1 = [st.pts[i + 1][0] - st.pts[i][0], st.pts[i + 1][1] - st.pts[i][1]]
      const d2 = [o.pts[j + 1][0] - o.pts[j][0], o.pts[j + 1][1] - o.pts[j][1]]
      const sn = Math.abs(d1[0] * d2[1] - d1[1] * d2[0]) / ((Math.hypot(...d1) * Math.hypot(...d2)) || 1)
      const half = (ohw + gap + st.hw[Math.min(n - 1, Math.round(t))] * 0.15) / Math.max(0.35, sn)
      const stepLen = Math.hypot(...d1) || 1
      cuts.push([t - half / stepLen, t + half / stepLen])
    }
    cuts.sort((p, q) => p[0] - q[0])
    let t0 = 0
    for (const [c0, c1] of cuts) {
      if (c0 > t0) runs.push({ stem: s, t0, t1: Math.min(c0, n - 1), tail: false })
      t0 = Math.max(t0, c1)
    }
    if (t0 < n - 1) runs.push({ stem: s, t0, t1: n - 1, tail: true })
  }
  return { runs, crossings: X }
}

// ── Outlines ────────────────────────────────────────────────────────────────

function sampleAt(st, t) {
  const n = st.pts.length
  t = Math.max(0, Math.min(n - 1, t))
  const i = Math.min(n - 2, Math.floor(t)), u = t - i
  const a = st.pts[i], b = st.pts[i + 1]
  return { p: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], hw: st.hw[i] + (st.hw[i + 1] - st.hw[i]) * u }
}

function smoothNormals(pts) {
  const n = pts.length
  return pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]
  })
}

// Closed outline of a stem run [t0, t1], tapering to a point at a free tail
// end (curls) and rounded elsewhere.
function runOutline(st, t0, t1, taperTail) {
  const pts = [], hws = []
  const a = Math.ceil(t0), b = Math.floor(t1)
  const s0 = sampleAt(st, t0); pts.push(s0.p); hws.push(s0.hw)
  for (let i = a; i <= b; i++) { if (i > t0 + 1e-6 && i < t1 - 1e-6) { pts.push(st.pts[i]); hws.push(st.hw[i]) } }
  const s1 = sampleAt(st, t1); pts.push(s1.p); hws.push(s1.hw)
  if (pts.length < 2) return null
  const n = pts.length
  if (taperTail) {
    const k = Math.min(n - 1, 8)
    for (let i = 0; i < k; i++) hws[n - 1 - i] *= 0.45 + 0.55 * (i / k)
  }
  const N = smoothNormals(pts)
  const L = pts.map((p, i) => [p[0] + N[i][0] * hws[i], p[1] + N[i][1] * hws[i]])
  const Rr = pts.map((p, i) => [p[0] - N[i][0] * hws[i], p[1] - N[i][1] * hws[i]])
  const cap = (c, nrm, r, fwd) => {
    const out = []
    const base = Math.atan2(nrm[1], nrm[0])
    for (let j = 1; j < 6; j++) {
      const ang = base + (fwd ? -1 : 1) * Math.PI * j / 6
      out.push([c[0] + Math.cos(ang) * r, c[1] + Math.sin(ang) * r])
    }
    return out
  }
  return [...L, ...cap(pts[n - 1], N[n - 1], hws[n - 1], true), ...Rr.reverse(), ...cap(pts[0], [-N[0][0], -N[0][1]], hws[0], true)]
}

// Rumi leaf: a curved teardrop from `base` along `dir`, bending by `bend`
// radians over its length, with the split-palmette notch on its inner side.
function leafSpine(base, dir, len, bend, n = 18) {
  const pts = [base]
  let x = base[0], y = base[1]
  for (let i = 1; i <= n; i++) {
    const a = dir + bend * (i - 0.5) / n
    x += Math.cos(a) * len / n; y += Math.sin(a) * len / n
    pts.push([x, y])
  }
  return pts
}

function leafShape(base, dir, len, wid, bend, notch = true) {
  const n = 18
  const spine = leafSpine(base, dir, len, bend, n)
  const left = [], right = []
  const side = bend >= 0 ? 1 : -1
  for (let i = 0; i <= n; i++) {
    const u = i / n
    const a = dir + bend * u
    const nx = -Math.sin(a), ny = Math.cos(a)
    let w = wid * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.6)), 1.25)
    let wl = w, wr = w
    const cut = notch && u > 0.5 && u < 0.8 ? 0.6 * Math.sin(Math.PI * (u - 0.5) / 0.3) : 0
    if (side > 0) wl *= 1 - cut; else wr *= 1 - cut
    // a slight asymmetry: the outer side swells more (the rumi's comma)
    if (side > 0) wr *= 1.15; else wl *= 1.15
    const p = spine[i]
    left.push([p[0] + nx * wl, p[1] + ny * wl]); right.push([p[0] - nx * wr, p[1] - ny * wr])
  }
  return [...left, ...right.reverse()]
}

function circlePts(c, r, n = 14) {
  const out = []
  for (let i = 0; i < n; i++) { const a = TAU * i / n; out.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]) }
  return out
}

// Trefoil bud: three lobes.
function budShape(at, dir, r) {
  const out = []
  for (let i = 0; i <= 48; i++) {
    const t = TAU * i / 48
    const rr = r * (0.55 + 0.45 * Math.abs(Math.cos(1.5 * t)))
    out.push([at[0] + Math.cos(dir + t) * rr, at[1] + Math.sin(dir + t) * rr])
  }
  return out
}

function flowerShape(at, r, petals, dir) {
  const out = []
  const n = petals * 12
  for (let i = 0; i <= n; i++) {
    const t = TAU * i / n
    const rr = r * (0.62 + 0.38 * Math.pow(Math.abs(Math.cos(petals * t / 2)), 0.6))
    out.push([at[0] + Math.cos(dir + t) * rr, at[1] + Math.sin(dir + t) * rr])
  }
  return out
}

// Shapes for one tile class, in the local frame: { ink: [loop pts], holes: [loop pts], cut: [polylines], centre: [polylines], spines: [polylines] }
function tileShapes(design, o, W, seedKey, gapOverride = null, minTol = 0) {
  const { stems, ornaments, leaves = [] } = design
  const gap = gapOverride ?? Math.max(0.35, o.fill) * W * 0.3
  const { runs } = weave(stems, gap, seedKey)
  const ink = [], holes = [], spines = []
  for (const r of runs) {
    const st = stems[r.stem]
    const ol = runOutline(st, r.t0, r.t1, r.tail && st.endKind !== 'leaf')
    if (ol) ink.push(ol)
    const sp = []
    const a = sampleAt(st, r.t0).p
    sp.push(a)
    for (let i = Math.ceil(r.t0); i <= Math.floor(r.t1); i++) sp.push(st.pts[i])
    sp.push(sampleAt(st, r.t1).p)
    if (sp.length > 1) spines.push(sp)
  }
  for (const st of stems) {
    const n = st.pts.length
    const tip = st.pts[n - 1], prev = st.pts[Math.max(0, n - 3)]
    const dir = Math.atan2(tip[1] - prev[1], tip[0] - prev[0])
    const hw = st.hw[n - 1]
    if (st.endKind === 'leaf') ink.push(leafShape(tip, dir, W * 1.1, W * 0.38, (st.kSign || 1) * 1.2))
    else if (st.endKind === 'bud') ink.push(budShape([tip[0] + Math.cos(dir) * W * 0.25, tip[1] + Math.sin(dir) * W * 0.25], dir, W * 0.34))
    else ink.push(circlePts([tip[0] + Math.cos(dir) * hw * 0.8, tip[1] + Math.sin(dir) * hw * 0.8], Math.max(hw * 1.9, W * 0.24)))
  }
  for (const l of leaves) ink.push(l)
  for (const orn of ornaments) {
    ink.push(flowerShape(orn.at, orn.size, orn.petals, orn.dir))
    holes.push(circlePts(orn.at, orn.size * 0.28, 16))
  }
  // Centrelines for face extraction, thinned to about a stem width apart
  // (the arrangement's cost grows with the point count).
  const step = W * 0.35
  const centre = stems.map(st => {
    const out = [st.pts[0]]
    for (let i = 1; i < st.pts.length - 1; i++) {
      const q = out[out.length - 1], p = st.pts[i]
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= step) out.push(p)
    }
    out.push(st.pts[st.pts.length - 1])
    return out
  })
  // Curves are sampled finely for the construction; drop what doesn't show
  // (well under a tenth of a stem), so big patches stay
  // light to transform and draw. Very big patches also drop what is
  // under a quarter pixel (minTol).
  // Cut paper keeps the full sampling: its union needs exact outlines.
  if (gapOverride != null) return { ink, holes, spines, centre }
  const tol = Math.max(W * 0.03, minTol)
  return {
    ink: ink.map(l => simplifyPolyline(l, tol, true)),
    holes,
    spines: spines.map(l => simplifyPolyline(l, tol)),
    centre,
  }
}

// ── Cut paper ───────────────────────────────────────────────────────────────

// The ink is the paper: the tile outline is the sheet, and every patch of
// ground (inside a thin border, outside all ink) is cut away. Stems are
// anchored to the tile edge, so the ink holds together through the border.
// Returns closed contours in the local frame, filled with the nonzero rule.
// Smallest ground hole cut paper keeps, in W² and as a mean width in W.
const MIN_HOLE_AREA = 0.2
const MIN_HOLE_WIDTH = 0.12

export function cutContours(d, local, W, margin, grow = 0) {
  const polys = d.ink.map(pts => ({ pts, box: boxOf(pts) }))
  const holes = d.holes.map(pts => ({ pts, box: boxOf(pts) }))
  // Nonzero winding per shape: a stem outline that folds over itself in a
  // tight curl still counts as ink there.
  const inside = (q, list) => list.some(({ pts, box }) =>
    q[0] >= box[0] && q[0] <= box[2] && q[1] >= box[1] && q[1] <= box[3] && winding(q, pts) !== 0)
  const inInk = q => inside(q, polys) && !inside(q, holes)
  const eps = W * 1e-3
  const pos = signedArea(local) > 0 ? local : local.slice().reverse()
  const border = insetPolygon(pos, margin * 0.35)?.pts ?? pos
  const loops = [...d.ink, ...d.holes].map(l => [...l, l[0]])
  const { verts, adj } = planarGraph(segmentsFromPolylines(loops, eps), eps)
  // Outline of the ink: graph edges with ink on exactly one side.
  const segs = []
  for (let u = 0; u < verts.length; u++) {
    for (const v of adj[u]) {
      if (v < u) continue
      const a = verts[u], b = verts[v]
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const off = Math.min(W * 0.01, L * 0.2)
      const l = inInk([m[0] - dy / L * off, m[1] + dx / L * off]), r = inInk([m[0] + dy / L * off, m[1] - dx / L * off])
      if (l !== r) segs.push([a, b])
    }
  }
  // Close the odd break left where two outlines meet almost tangentially:
  // join each loose end to the nearest outline vertex close by.
  {
    const g = planarGraph(segs, eps)
    const tol = W * 0.2
    const loose = g.verts.map((v, i) => i).filter(i => g.adj[i].length === 1)
    for (const i of loose) {
      const v = g.verts[i], nb = g.adj[i][0]
      let best = -1, bd = tol
      for (const j of loose) {
        if (j === i) continue
        const d2 = Math.hypot(g.verts[j][0] - v[0], g.verts[j][1] - v[1])
        if (d2 < bd) { bd = d2; best = j }
      }
      if (best < 0) {
        for (let j = 0; j < g.verts.length; j++) {
          if (j === i || j === nb) continue
          const d2 = Math.hypot(g.verts[j][0] - v[0], g.verts[j][1] - v[1])
          if (d2 < bd && d2 > eps) { bd = d2; best = j }
        }
      }
      if (best >= 0) segs.push([v, g.verts[best]])
    }
  }
  segs.push(...segmentsFromPolylines([[...border, border[0]]], eps))
  const faces = facesFromSegments(segs, eps)
  // Tiles cut from another motif's gaps don't touch: grow each sheet over
  // the band between them, so neighbouring sheets overlap and the paper
  // stays one piece (the bands are paper too).
  const sheet = grow > 0 ? growLoop(pos, grow) : pos
  const ground = []
  for (const f of faces) {
    const q = interiorPoint(f.pts)
    if (!q || !pointInPolygon(q, border) || inInk(q)) continue
    // Pinholes and slivers (where a leaf or bud meets a stem) can't be cut
    // out of paper: leave them as paper.
    const A = Math.abs(signedArea(f.pts))
    let P = 0
    for (let i = 0; i < f.pts.length; i++) { const a = f.pts[i], b = f.pts[(i + 1) % f.pts.length]; P += Math.hypot(b[0] - a[0], b[1] - a[1]) }
    if (A < MIN_HOLE_AREA * W * W || 2 * A / P < MIN_HOLE_WIDTH * W) continue
    ground.push(f.pts.slice().reverse())   // faces come out positive: reversed they are holes
  }
  return [sheet, ...ground]
}

// Moves every edge of a positively wound loop outward by g, mitred; mitres
// longer than 3g are bevelled.
function growLoop(pts, g) {
  const n = pts.length, out = []
  const nrm = i => {
    const a = pts[i], b = pts[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]      // outward for positive area
  }
  for (let i = 0; i < n; i++) {
    const p = pts[i], n0 = nrm((i - 1 + n) % n), n1 = nrm(i)
    const k = 1 + n0[0] * n1[0] + n0[1] * n1[1]
    if (k > 2 / 9) out.push([p[0] + (n0[0] + n1[0]) * g / k, p[1] + (n0[1] + n1[1]) * g / k])
    else out.push([p[0] + n0[0] * g, p[1] + n0[1] * g], [p[0] + n1[0] * g, p[1] + n1[1] * g])
  }
  return out
}

function winding([px, py], v) {
  let w = 0
  for (let i = 0, n = v.length; i < n; i++) {
    const a = v[i], b = v[(i + 1) % n]
    if (a[1] <= py) {
      if (b[1] > py && (b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1]) > 0) w++
    } else if (b[1] <= py && (b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1]) < 0) w--
  }
  return w
}

function boxOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y }
  return [x0, y0, x1, y1]
}

// A point strictly inside a simple polygon: just off the middle of an edge.
function interiorPoint(pts) {
  const n = pts.length
  let best = null
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (!best || L > best.L) best = { a, b, L }
  }
  if (!best || best.L === 0) return null
  const { a, b, L } = best
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  for (const k of [1e-3, 1e-2, 5e-2]) {
    const off = L * k
    for (const sg of [1, -1]) {
      const q = [m[0] - (b[1] - a[1]) / L * off * sg, m[1] + (b[0] - a[0]) / L * off * sg]
      if (pointInPolygon(q, pts)) return q
    }
  }
  return null
}

// ── Per-tile geometry with caching ─────────────────────────────────────────

const VARIANTS = 5
let classCache = { key: '', designs: new Map() }
const tileCache = new WeakMap()

function withDefaults(o) {
  return { ...ARABESQUE_DEFAULTS, ...Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) }
}

function optionsKey(o, W) {
  return [W.toFixed(6), o.fill, o.curl, o.leaves, o.interlace, o.symmetry, o.vary ? 1 : 0, o.seed, o.margin].join('|')
}

// The design of one tile class. A tile too small for the tiling's unit W has
// room for one flower and no stems, or for nothing: there the unit steps down
// until enough stems fit, so every tile is filled at any setting. Slivers
// that would need a unit under W / 5 are left as they are.
function fitDesign(local, o, W, clear, key) {
  let first = null
  for (let w = W; w > W * 0.2; w *= 0.88) {
    const oo = clear ? { ...o, margin: o.margin + clear / w } : o
    const design = buildArabesque(local, oo, w, key, W)
    const fit = { design, oo, w }
    first ??= fit
    if (design.stems.length >= MIN_STEMS * local.length) return fit
  }
  return first
}
const MIN_STEMS = 6       // per tile side: its edge stem and a few scrolls

function buildTile(vertices, o, W, clear = 0, grow = 0, minTol = 0) {
  const c = vertexCentroid(vertices)
  const ordered = signedArea(vertices) < 0 ? [...vertices].reverse() : vertices
  // Congruent tiles share a design whatever their winding or rotation (Penrose rhombs
  // come in 10 orientations): the design is built in a canonical frame and
  // turned into place.
  const { pts: local, key: shapeKey, cos, sin } = canonicalFrame(ordered.map(([x, y]) => [x - c[0], y - c[1]]))
  const ck = `${shapeKey}|${clear.toFixed(3)}`
  // Vary picks one of a few designs per tile class, so a big patch costs
  // VARIANTS designs per class instead of one per tile.
  const key = o.vary ? `${ck}@${hashString(`${Math.round(c[0] * 2)},${Math.round(c[1] * 2)}`) % VARIANTS}` : ck
  let d = classCache.designs.get(key)
  if (!d) {
    const { design, oo, w } = fitDesign(local, o, W, clear, key)
    d = tileShapes(design, oo, w, key, null, minTol)
    d.w = w
    // Cut paper weaves with no gap (an under stem stops on the over stem's
    // outline), so the paper joins at every crossing.
    d.cutShapes = () => tileShapes(design, oo, w, key, -w * 0.02)
    classCache.designs.set(key, d)
  }
  const tr = l => l.map(([x, y]) => [cos * x - sin * y + c[0], sin * x + cos * y + c[1]])
  let sp = null, ce = null
  const margin = o.margin * d.w + clear
  return {
    verts: vertices, W, unit: d.w,
    ink: d.ink.map(tr), holes: d.holes.map(tr),
    // Only the graph's Bands / Gaps / Centres read these: placed on demand.
    get spines() { return (sp ??= d.spines.map(tr)) },
    get centre() { return (ce ??= d.centre.map(tr)) },
    cut: () => {
      d.cuts ??= new Map()
      if (!d.cuts.has(grow)) d.cuts.set(grow, cutContours(d.cutShapes(), local, d.w, margin, grow))
      return d.cuts.get(grow).map(tr)
    },
  }
}

export function getArabesqueGeometry(shapes, opts) {
  const o = withDefaults(opts)
  const W = arabesqueWidth(shapes, o)
  const minTol = shapes.length > 2000 ? 0.25 : 0
  const key = `${optionsKey(o, W)}|${minTol}`
  if (classCache.key !== key) classCache = { key, designs: new Map() }
  const out = []
  for (const shape of shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    let g = tileCache.get(shape)
    if (!g || g.key !== key) { g = { key, geom: buildTile(v, o, W, shape[1]?.clear ?? 0, (shape[1]?.inset ?? 0) * 1.1, minTol) }; tileCache.set(shape, g) }
    const t = Object.create(g.geom)
    t.shape = shape
    out.push(t)
  }
  return out
}

function inkColour(o, shape) {
  if (o.ink === 'tiles') return tileFill(shape, 1)
  return ARABESQUE_INKS[o.ink] ?? ARABESQUE_INKS.navy
}

// Paint ops, shared by the legacy draw path and the layer engine: the ground
// in every tile, then the ink (stems, leaves, buds, flowers) clipped to the
// tiles, then the flowers' eyes in the ground colour. Outline draws the ink as
// line art: every shape stroked and filled black, then all of them filled with
// paper, which leaves one outline round the union.
// Chrome slows down badly on one canvas path with hundreds of thousands of
// closed subpaths, so big patches fill in batches. The ink is opaque and one
// colour per op, so batches overlap exactly like one nonzero fill.
// A batch is whole tiles, clipped to just those tiles.
const CHUNK_PATHS = 120
// Fills close by themselves, and canvas closePath is the slow part.
const open = pts => ({ pts, closed: false })
function batches(geom, path = open) {
  const out = []
  let cur = null
  for (const g of geom) {
    if (!cur || cur.paths.length >= CHUNK_PATHS) out.push(cur = { paths: [], clip: [] })
    for (const l of g.ink) cur.paths.push(path(l))
    cur.clip.push(open(g.verts))
  }
  return out.filter(b => b.paths.length)
}

export function arabesquePaint(shapes, opts) {
  const o = withDefaults(opts)
  const geom = getArabesqueGeometry(shapes, o)
  if (!geom.length) return []
  const W = geom[0].W
  const ops = []
  const outline = o.look === 'outline'
  const groundOf = g => outline ? PAPER
    : o.ground === 'tiles' ? tileFill(g.shape, 1)
    : o.ground === 'none' ? null
    : (ARABESQUE_GROUNDS[o.ground] ?? ARABESQUE_GROUNDS.cream)
  const byColour = (pick, paths) => {
    const m = new Map()
    for (const g of geom) {
      const col = pick(g)
      if (col == null) continue
      if (!m.has(col)) m.set(col, [])
      m.get(col).push(...paths(g))
    }
    return m
  }
  for (const [col, paths] of byColour(groundOf, g => [open(g.verts)])) {
    ops.push(fillOp(paths, { color: col, exportColor: col }, { group: 'arabesque-ground', z: Z_GROUND }))
  }
  if (outline) {
    for (const { paths, clip } of batches(geom, loop)) ops.push(strokeOp(paths, { color: OUTLINE_INK, exportColor: OUTLINE_INK, width: W * 0.12 * 2, join: 'round' },
      { group: 'arabesque-ink', z: Z_INK, clip }))
    for (const { paths, clip } of batches(geom)) ops.push(fillOp(paths, { color: PAPER, exportColor: PAPER }, { group: 'arabesque-paper', z: Z_INK, clip }))
    ops.push(fillOp(geom.flatMap(g => g.holes.map(open)), { color: OUTLINE_INK, exportColor: OUTLINE_INK }, { group: 'arabesque-eyes', z: Z_INK }))
    return ops
  }
  for (const [col, tiles] of byColour(g => inkColour(o, g.shape), g => [g])) {
    for (const { paths, clip } of batches(tiles)) ops.push(fillOp(paths, { color: col, exportColor: col }, { group: 'arabesque-ink', z: Z_INK, clip }))
  }
  for (const [col, paths] of byColour(groundOf, g => g.holes.map(open))) {
    ops.push(fillOp(paths, { color: col, exportColor: col }, { group: 'arabesque-eyes', z: Z_INK }))
  }
  return ops
}

export function drawArabesque(ctx, shapes, opts, scale = 1) {
  renderCanvas(ctx, arabesquePaint(shapes, opts), scale)
}

export function getArabesqueSVG(shapes, opts, scale = 1) {
  return '\n' + renderSVG(arabesquePaint(shapes, opts), scale)
}

// Scroll spacing W: a fraction of the tile edge. A pattern has about
// PIECES · area / W² leaves and stems, so a whole canvas of small tiles (the
// Radius slider at full) would run to millions: past MAX_PIECES, W grows to
// hold the count there. Smaller patches always follow the Scale setting.
const PIECES = 0.45
const MAX_PIECES = 100000
const areas = new WeakMap()
function patchArea(shapes) {
  if (!areas.has(shapes)) areas.set(shapes, shapes.reduce((s, sh) => s + (sh[0]?.length >= 3 ? Math.abs(signedArea(sh[0])) : 0), 0))
  return areas.get(shapes)
}
export function arabesqueWidth(shapes, opts) {
  const W = referenceEdgeLength(shapes) * withDefaults(opts).width
  const least = Math.sqrt(PIECES * patchArea(shapes) / MAX_PIECES)
  // In steps, so the design doesn't change with every tile Radius adds.
  return W >= least ? W : W * 2 ** (Math.ceil(Math.log2(least / W) * 4) / 4)
}

// Cut paper: closed contours (nonzero) of the paper left when the ground is
// cut away, the ink holding on through a thin border at every tile edge.
export function getArabesqueCutContours(shapes, opts) {
  return getArabesqueGeometry(shapes, opts).flatMap(g => g.cut())
}

export function getArabesqueCentrelines(shapes, opts) {
  return getArabesqueGeometry(shapes, opts).flatMap(g => g.centre)
}

export function getArabesqueBandSpines(shapes, opts) {
  return getArabesqueGeometry(shapes, opts).flatMap(g => g.spines)
}

