// Band faces: the geometry inside the bands of a banded motif (Hankin /
// Rosette with Band → Thick, Celtic ribbons, Edge-arc ribbons).
//
// Every band piece is described by its spine: the strand's centreline as it
// is drawn after the weave, i.e. cut short where the band passes under
// another. A band face is the spine thickened by the band half-width h, with
// mitred bends and ends cut along the geometry they meet:
//
//   • two spines that share an end (a Hankin star point) are mitred against
//     each other along the bisector, or squared off where they continue
//     straight on (a strand crossing a tile edge, a Celtic over strand);
//   • an end that stops short of an over band is cut parallel to that band,
//     so the face ends flush on its outline;
//   • anything else is squared off.
//
// The faces carry their spine and half-width, so later layers can shade the
// two sides of the strap (bevel) or lay patterns along it (band patterns).

import { pointInPolygon, signedArea } from './geom/index.js'

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1]]
const mul = (a, s) => [a[0] * s, a[1] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const crs = (a, b) => a[0] * b[1] - a[1] * b[0]
const len = a => Math.hypot(a[0], a[1])
const unit = a => { const l = len(a); return l ? [a[0] / l, a[1] / l] : [0, 0] }

// ── Strap runs (Hankin) ─────────────────────────────────────────────────────

// Centreline runs of thick Hankin straps from the lacería segments, which
// are already cut where a strap passes under another. Collinear runs that
// touch end to end (a strap crossing a tile edge) are joined into one.
export function strapRuns(centerSegs, eps) {
  const runs = centerSegs
    .map(([a, b]) => [a, b])
    .filter(([a, b]) => len(sub(b, a)) > eps)
  const key = p => `${Math.round(p[0] / eps)},${Math.round(p[1] / eps)}`
  let merged = true
  while (merged) {
    merged = false
    const byEnd = new Map()
    runs.forEach((r, i) => {
      for (const e of [0, 1]) {
        const k = key(r[e])
        if (!byEnd.has(k)) byEnd.set(k, [])
        byEnd.get(k).push([i, e])
      }
    })
    const dead = new Set(), used = new Set()
    for (const list of byEnd.values()) {
      // Several straps can meet at one point (an edge midpoint at Inset 0):
      // join only the pairs that continue straight through it.
      for (let x = 0; x < list.length; x++) {
        for (let y = x + 1; y < list.length; y++) {
          const [i, ei] = list[x], [j, ej] = list[y]
          if (i === j || used.has(i) || used.has(j)) continue
          const ri = runs[i], rj = runs[j]
          const oi = unit(sub(ri[1 - ei], ri[ei])), oj = unit(sub(rj[1 - ej], rj[ej]))
          if (dot(oi, oj) > -0.9995) continue
          runs[i] = [ri[1 - ei], rj[1 - ej]]
          dead.add(j); used.add(i); used.add(j)
          merged = true
        }
      }
    }
    if (merged) {
      const keep = runs.filter((_, i) => !dead.has(i))
      runs.length = 0
      runs.push(...keep)
    }
  }
  return runs
}

// ── Spine cleanup ───────────────────────────────────────────────────────────

// Drops repeated points; returns null for spines shorter than eps.
function cleanSpine(pts, eps) {
  const out = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    if (len(sub(pts[i], out[out.length - 1])) > eps) out.push(pts[i])
  }
  return out.length >= 2 ? out : null
}

// ── Band faces ──────────────────────────────────────────────────────────────

// spines: open polylines. h: band half-width. stopAt: how far a cut-short
// end sits from the over band's centreline (h for Hankin, more where the
// motif leaves a gap). Returns [{ pts, area, spine, halfWidth, left, right }]
// with pts wound to positive area; left / right are the two side lines,
// point for point along the spine.
export function bandFaces(spines, h, { eps = 1e-3, stopAt = h } = {}) {
  if (!(h > 0)) return []
  const list = spines.map(s => cleanSpine(s, eps)).filter(Boolean)
  if (!list.length) return []

  // Grid of spine segments, for end-cut lookups.
  const cell = Math.max(h * 4, eps * 10)
  const grid = new Map()
  const segs = []
  list.forEach((sp, si) => {
    for (let k = 0; k + 1 < sp.length; k++) {
      const a = sp[k], b = sp[k + 1]
      const id = segs.length
      segs.push({ a, b, si, k, last: sp.length - 2 })
      const x0 = Math.floor((Math.min(a[0], b[0]) - 3 * h) / cell), x1 = Math.floor((Math.max(a[0], b[0]) + 3 * h) / cell)
      const y0 = Math.floor((Math.min(a[1], b[1]) - 3 * h) / cell), y1 = Math.floor((Math.max(a[1], b[1]) + 3 * h) / cell)
      for (let gx = x0; gx <= x1; gx++) {
        for (let gy = y0; gy <= y1; gy++) {
          const kk = `${gx},${gy}`
          if (!grid.has(kk)) grid.set(kk, [])
          grid.get(kk).push(id)
        }
      }
    }
  })
  const near = p => grid.get(`${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`) ?? []
  const tol = eps * 4

  // Direction of the cut line at end e of spine si (dir: the spine's
  // direction at e, pointing into the spine).
  const cutAt = (si, e, dir) => {
    const cands = near(e)
    // Another spine ends here: mitre along the bisector, or square where the
    // two continue straight on.
    for (const id of cands) {
      const s = segs[id]
      if (s.si === si) continue
      let other = null
      if (s.k === 0 && len(sub(s.a, e)) < tol) other = unit(sub(s.b, s.a))
      else if (s.k === s.last && len(sub(s.b, e)) < tol) other = unit(sub(s.a, s.b))
      if (!other) continue
      const bis = add(dir, other)
      if (len(bis) < 1e-6) return [-dir[1], dir[0]]
      return unit(bis)
    }
    // Cut short under an over band: its centreline crosses about stopAt away.
    let best = null, bestErr = Infinity
    for (const id of cands) {
      const s = segs[id]
      if (s.si === si) continue
      const L = len(sub(s.b, s.a))
      if (L < eps) continue
      const d = mul(sub(s.b, s.a), 1 / L)
      if (Math.abs(crs(d, dir)) < 0.05) continue
      const t = dot(sub(e, s.a), d)
      if (t < -h || t > L + h) continue
      const dist = Math.abs(crs(d, sub(e, s.a)))
      if (dist > stopAt + 2 * h) continue
      const err = Math.abs(dist - stopAt)
      if (err < bestErr) { bestErr = err; best = d }
    }
    return best ?? [-dir[1], dir[0]]
  }

  // Point on the cut line c through e that is side·h off the spine.
  const corner = (e, c, nrm, side) => {
    const cn = dot(c, nrm)
    if (Math.abs(cn) < 0.2) return add(e, mul(nrm, side * h))
    return add(e, mul(c, side * h / cn))
  }

  const out = []
  list.forEach((sp, si) => {
    const n = sp.length
    const nrms = []
    for (let k = 0; k + 1 < n; k++) {
      const d = unit(sub(sp[k + 1], sp[k]))
      nrms.push([-d[1], d[0]])
    }
    const d0 = unit(sub(sp[1], sp[0])), d1 = unit(sub(sp[n - 2], sp[n - 1]))
    const c0 = cutAt(si, sp[0], d0), c1 = cutAt(si, sp[n - 1], d1)
    const side = s => sp.map((p, k) => {
      if (k === 0) return corner(p, c0, nrms[0], s)
      if (k === n - 1) return corner(p, c1, nrms[n - 2], s)
      // Mitred join, clamped so hairpins don't shoot off.
      const a = nrms[k - 1], b = nrms[k]
      const m = unit(add(a, b))
      const kk = Math.max(0.3, dot(m, b))
      return add(p, mul(m, s * h / kk))
    })
    const left = side(1), right = side(-1)
    let pts = [...left, ...right.slice().reverse()]
    let area = signedArea(pts)
    if (area < 0) { pts = pts.reverse(); area = -area }
    if (area < eps * eps) return
    out.push({ pts, area, spine: sp, halfWidth: h, left, right })
  })
  return out
}

// Shading facets of a band face: for each spine segment, the half-strip from
// the spine to each side line, with its outward normal (the strap seen as a
// ridge along its spine).
export function bandFacets(face) {
  const { spine, left, right } = face
  const out = []
  // Sides that don't follow the spine station by station (leaves with inlets)
  // make one facet each.
  if (face.halves) {
    const a = spine[0], b = spine[spine.length - 1], d = unit(sub(b, a)), nrm = [-d[1], d[0]]
    return [{ pts: left, normal: nrm, a, b, whole: true }, { pts: right, normal: mul(nrm, -1), a, b, whole: true }]
  }
  for (let k = 0; k + 1 < spine.length; k++) {
    const a = spine[k], b = spine[k + 1]
    const d = unit(sub(b, a))
    const nrm = [-d[1], d[0]]
    out.push({ pts: [a, b, left[k + 1], left[k]], normal: nrm, a, b })
    out.push({ pts: [a, b, right[k + 1], right[k]], normal: mul(nrm, -1), a, b })
  }
  return out
}

// ── Spine geometry ──────────────────────────────────────────────────────────

// Arc-length frame of a spine: at(X, Y) is the point X along the spine, Y to
// its left (the face's `left` side). X outside [0, length] runs on straight
// past the ends.
export function spineFrame(spine) {
  const cum = [0]
  for (let k = 1; k < spine.length; k++) cum.push(cum[k - 1] + len(sub(spine[k], spine[k - 1])))
  const L = cum[cum.length - 1]
  const dirs = []
  for (let k = 0; k + 1 < spine.length; k++) dirs.push(unit(sub(spine[k + 1], spine[k])))
  const at = (X, Y) => {
    let k = 0
    if (X >= L) k = dirs.length - 1
    else if (X > 0) {
      let lo = 0, hi = dirs.length - 1
      while (lo < hi) {
        const m = (lo + hi + 1) >> 1
        if (cum[m] <= X) lo = m; else hi = m - 1
      }
      k = lo
    }
    const d = dirs[k]
    const t = X - cum[k]
    return [spine[k][0] + d[0] * t - d[1] * Y, spine[k][1] + d[1] * t + d[0] * Y]
  }
  return { length: L, at }
}

export function insideFace(p, face) {
  return pointInPolygon(p, face.pts)
}
