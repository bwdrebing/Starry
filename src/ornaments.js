// Ornament layers that sit on top of an existing motif (from the ornament
// ideas doc):
//
//   • Echo rings      — nested inset copies of every face outline.
//   • Finish          — bevel / gilt lighting on straps and face rims.
//
// Faces come from regions.js (the planar faces between strand centrelines);
// straps come from the Hankin lacería centrelines (`extra.center`), which are
// already gapped where a band passes under another. Everything here is pure
// geometry: the canvas and the SVG export do the drawing.

// ── Small vector helpers ────────────────────────────────────────────────────

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1]]
const mul = (a, s) => [a[0] * s, a[1] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const crs = (a, b) => a[0] * b[1] - a[1] * b[0]
const len = a => Math.hypot(a[0], a[1])
const unit = a => { const l = len(a); return l ? [a[0] / l, a[1] / l] : [0, 0] }

function signedArea(pts) {
  let a = 0
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += crs(pts[j], pts[i])
  return a / 2
}

function distToSeg(p, a, b) {
  const d = sub(b, a), l2 = dot(d, d)
  const t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / l2)) : 0
  return len(sub(p, add(a, mul(d, t))))
}

function insidePoly(p, pts) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j]
    if ((a[1] > p[1]) !== (b[1] > p[1]) &&
        p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

function boundaryDist(p, pts) {
  let d = Infinity
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) d = Math.min(d, distToSeg(p, pts[j], pts[i]))
  return d
}

// ── Face cleanup ────────────────────────────────────────────────────────────

// Faces from the planar graph can carry zero-width spikes (a dangling strand
// walked on both sides) and flat corners. Both break mitred offsets, so drop
// them: repeat until every corner turns by a visible angle. Result is wound
// with positive signed area, or null if nothing is left.
export function cleanFace(pts, eps) {
  let p = pts.slice()
  // Merge near-duplicate neighbours first.
  p = p.filter((v, i) => len(sub(v, p[(i + 1) % p.length])) > eps)
  let changed = true
  while (changed && p.length >= 3) {
    changed = false
    for (let i = 0; i < p.length; i++) {
      const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length]
      const u = sub(b, a), v = sub(c, b)
      const lu = len(u), lv = len(v)
      if (lu < eps || lv < eps || Math.abs(crs(u, v)) / (lu * lv) < 1e-3) {
        // Collinear (flat corner) or a spike (u and v opposite): drop b.
        p.splice(i, 1)
        changed = true
        break
      }
    }
  }
  if (p.length < 3) return null
  const A = signedArea(p)
  if (Math.abs(A) < eps * eps) return null
  return A > 0 ? p : p.reverse()
}

// Faces traced from a graph with several pieces (Celtic loops that touch
// neither each other nor the patch outline) come back as outer walks only, so
// a face around an island would swallow it. Drop every face that has another
// face inside it.
export function dropHoledFaces(faces) {
  const info = faces.map(f => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [x, y] of f.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
    // A point strictly inside the face: the centroid, or a nudge in from an edge.
    let cx = 0, cy = 0
    for (const [x, y] of f.pts) { cx += x; cy += y }
    let inner = [cx / f.pts.length, cy / f.pts.length]
    if (!insidePoly(inner, f.pts)) {
      for (let i = 0; i < f.pts.length && !insidePoly(inner, f.pts); i++) {
        const a = f.pts[i], b = f.pts[(i + 1) % f.pts.length]
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = unit(sub(b, a))
        const k = 1e-3 * Math.max(x1 - x0, y1 - y0)
        inner = [m[0] - d[1] * k, m[1] + d[0] * k]
      }
    }
    return { x0, y0, x1, y1, inner, area: f.area ?? Math.abs(signedArea(f.pts)) }
  })
  const order = faces.map((_, i) => i).sort((a, b) => info[b].area - info[a].area)
  const holed = new Set()
  for (let ai = 0; ai < order.length; ai++) {
    const A = info[order[ai]]
    for (let bi = ai + 1; bi < order.length; bi++) {
      const B = info[order[bi]]
      if (B.x0 < A.x0 || B.x1 > A.x1 || B.y0 < A.y0 || B.y1 > A.y1) continue
      if (insidePoly(B.inner, faces[order[ai]].pts)) { holed.add(order[ai]); break }
    }
  }
  return faces.filter((_, i) => !holed.has(i))
}

// ── Inset (inward mitred offset) ────────────────────────────────────────────

function lineIntersect(p, d, q, e) {
  const den = crs(d, e)
  if (Math.abs(den) < 1e-12) return null
  return add(p, mul(d, crs(sub(q, p), e) / den))
}

// Insets a positively wound simple polygon by d with mitred corners. Edges
// that shrink to nothing are removed and the corners recomputed; returns null
// once the polygon has collapsed (or the offset would be invalid). `keep`
// reports, per output corner, which input edge its *following* edge came
// from, so callers can pair outer and inner edges (used by the face bevel).
export function insetPolygon(pts, d) {
  let edges = pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length]
    const dir = unit(sub(b, a))
    const n = [-dir[1], dir[0]]            // inward for positive area
    return { p: add(a, mul(n, d)), dir, src: i }
  })
  for (let iter = 0; iter < pts.length + 2 && edges.length >= 3; iter++) {
    const corners = []
    let ok = true
    for (let i = 0; i < edges.length; i++) {
      const e0 = edges[(i - 1 + edges.length) % edges.length], e1 = edges[i]
      const x = lineIntersect(e0.p, e0.dir, e1.p, e1.dir)
      if (!x) { ok = false; break }
      corners.push(x)
    }
    if (!ok) return null
    // An edge runs backwards once its two corners have crossed: drop it.
    const keep = []
    for (let i = 0; i < edges.length; i++) {
      const a = corners[i], b = corners[(i + 1) % edges.length]
      if (dot(sub(b, a), edges[i].dir) > 1e-9) keep.push(i)
    }
    if (keep.length === edges.length) {
      // Valid only if every corner sits d inside the original outline.
      for (const c of corners) {
        if (!insidePoly(c, pts) || boundaryDist(c, pts) < d * 0.98) return null
      }
      if (signedArea(corners) <= 0) return null
      return { pts: corners, src: edges.map(e => e.src) }
    }
    if (keep.length < 3) return null
    edges = keep.map(i => edges[i])
  }
  return null
}

// ── Echo rings ──────────────────────────────────────────────────────────────

// Closed loops (first point repeated) inset `start + k·spacing` into each face,
// k = 0 … count−1, stopping when a face is used up.
export function echoRings(faces, { count = 3, spacing = 10, start = 0, eps = 1e-3 } = {}) {
  const out = []
  for (const f of faces) {
    const p = cleanFace(f.pts, eps)
    if (!p) continue
    for (let k = 0; k < count; k++) {
      const r = insetPolygon(p, start + (k + 1) * spacing)
      if (!r) break
      out.push([...r.pts, r.pts[0]])
    }
  }
  return out
}

// ── Strap runs ──────────────────────────────────────────────────────────────

// Centreline runs of the thick straps: the lacería segments, which are cut
// where a strap passes under another. Collinear runs that touch end to end
// (a strap crossing a tile edge) are joined into one.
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

// ── Finish: bevel and gilt ──────────────────────────────────────────────────

// Light from the upper left of the screen (canvas y points down).
const LIGHT = unit([-1, -1.3])

// Each strap run as two half-strips (centreline to each side), every one with
// its outward normal for shading. Ends are cut along the line that meets the
// neighbouring geometry: the mitre at a bend, the over strap's direction at
// an under-gap, square otherwise.
export function strapFacets(runs, halfWidth, eps) {
  const h = halfWidth
  if (h <= 0 || !runs.length) return []
  const cell = Math.max(h * 4, eps * 10)
  const grid = new Map()
  const gk = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`
  runs.forEach(([a, b], i) => {
    const x0 = Math.min(a[0], b[0]) - 2 * h, x1 = Math.max(a[0], b[0]) + 2 * h
    const y0 = Math.min(a[1], b[1]) - 2 * h, y1 = Math.max(a[1], b[1]) + 2 * h
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
      for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
        const k = `${gx},${gy}`
        if (!grid.has(k)) grid.set(k, [])
        grid.get(k).push(i)
      }
    }
  })
  const near = p => grid.get(gk(p[0], p[1])) ?? []

  // Direction of the cut line at end point e of run i (dir = unit direction
  // of the run pointing away from e, into the run).
  const cutAt = (i, e, dir) => {
    const cands = near(e)
    // Shared endpoint: mitre along the bisector of the two arms.
    for (const j of cands) {
      if (j === i) continue
      const [a, b] = runs[j]
      let other = null
      if (len(sub(a, e)) < eps * 4) other = unit(sub(b, a))
      else if (len(sub(b, e)) < eps * 4) other = unit(sub(a, b))
      if (!other) continue
      const bis = add(dir, other)
      if (len(bis) < 1e-6) return [-dir[1], dir[0]]   // straight through
      return unit(bis)
    }
    // Under-gap: the over strap's centreline runs about h away.
    let best = null, bestErr = Infinity
    for (const j of cands) {
      if (j === i) continue
      const [a, b] = runs[j]
      const dj = unit(sub(b, a))
      if (Math.abs(crs(dj, dir)) < 0.05) continue
      const t = dot(sub(e, a), dj), Lj = len(sub(b, a))
      if (t < -h || t > Lj + h) continue
      const dist = Math.abs(crs(dj, sub(e, a)))
      if (dist > 3 * h) continue
      const err = Math.abs(dist - h)
      if (err < bestErr) { bestErr = err; best = dj }
    }
    if (best) return best
    return [-dir[1], dir[0]]
  }

  const corner = (e, c, nrm, side) => {
    // Point on the cut line through e that is `side·h` off the centreline.
    const cn = dot(c, nrm)
    if (Math.abs(cn) < 0.2) return add(e, mul(nrm, side * h))
    return add(e, mul(c, side * h / cn))
  }

  const facets = []
  runs.forEach(([a, b], i) => {
    const d = unit(sub(b, a))
    const nrm = [-d[1], d[0]]
    const ca = cutAt(i, a, d), cb = cutAt(i, b, mul(d, -1))
    for (const side of [1, -1]) {
      const pa = corner(a, ca, nrm, side), pb = corner(b, cb, nrm, side)
      facets.push({ pts: [a, b, pb, pa], normal: mul(nrm, side), a, b })
    }
  })
  return facets
}

// Inner rim of every face: one quad per edge between the face outline and its
// inset copy, shaded by the slope's normal (the inward edge normal) so the
// face reads as a recessed panel.
export function faceBevel(faces, { width = 6, start = 0, eps = 1e-3 } = {}) {
  const facets = []
  for (const f of faces) {
    const p0 = cleanFace(f.pts, eps)
    if (!p0) continue
    const outer = start > 0 ? insetPolygon(p0, start) : { pts: p0, src: p0.map((_, i) => i) }
    if (!outer) continue
    const p = outer.pts
    const inner = insetPolygon(p, width)
    if (!inner || inner.pts.length !== p.length) continue
    const n = p.length
    for (let i = 0; i < n; i++) {
      const a = p[i], b = p[(i + 1) % n]
      const ia = inner.pts[i], ib = inner.pts[(i + 1) % n]
      const dir = unit(sub(b, a))
      facets.push({ pts: [a, b, ib, ia], normal: [-dir[1], dir[0]], a, b })
    }
  }
  return facets
}

// Facing of a facet towards the light, −1 … 1.
export function facing(normal) { return dot(normal, LIGHT) }

const mix = (c0, c1, t) => c0.map((v, i) => Math.round(v + (c1[i] - v) * t))
const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`

// Colour of a strap facet at world point p. Bevel is carved ivory stone;
// gilt is gold leaf with a slow diagonal sheen across the canvas, so a long
// strap shades from dull to bright along its length.
export function strapColor(finish, normal, p, refLen) {
  const f = facing(normal)
  if (finish === 'gilt') {
    const sheen = 0.5 + 0.5 * Math.sin((p[0] * 0.8 + p[1] * 0.6) / (refLen * 1.7))
    const t = Math.max(0, Math.min(1, 0.5 + 0.42 * f + 0.28 * (sheen - 0.5)))
    return t < 0.5
      ? rgb(mix([92, 58, 14], [205, 150, 52], t / 0.5))
      : rgb(mix([205, 150, 52], [255, 238, 170], (t - 0.5) / 0.5))
  }
  const t = 0.62 + 0.38 * f
  return rgb(mix([40, 36, 30], [236, 228, 208], Math.max(0, Math.min(1, t))))
}

// Overlay for a face-rim facet: white on lit slopes, black on shaded ones.
export function rimColor(finish, normal) {
  const f = facing(normal)
  if (f >= 0) {
    return finish === 'gilt' ? `rgba(255,214,120,${(0.42 * f).toFixed(3)})` : `rgba(255,255,255,${(0.34 * f).toFixed(3)})`
  }
  return `rgba(0,0,0,${(0.5 * -f).toFixed(3)})`
}

// Outline colour drawn over a finished strap.
export function finishLineColor(finish) {
  return finish === 'gilt' ? 'rgba(70,40,8,0.9)' : 'rgba(30,24,18,0.85)'
}
