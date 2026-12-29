// Ornaments that sit on the faces of a motif: echo rings and the bevel /
// gilt finish. Pure geometry and colour; the layer engine paints them
// (src/layers/embellish.js).
//
//   • Echo rings — nested mitred inset copies of every face outline (zellij
//     borders in the gaps; inline lines inside the bands).
//   • Bevel / gilt — a face is either sunk (a recessed rim, lit on the slopes
//     facing the light) or raised: band faces as a ridge along their spine
//     (two lit half-strips), any other face as a pillow (the rim, lit the
//     other way round).

import { cleanFace, insetPolygon, distToBoundary, offsetLoop } from './geom/index.js'

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const unit = a => { const l = Math.hypot(a[0], a[1]); return l ? [a[0] / l, a[1] / l] : [0, 0] }

// ── Echo rings ──────────────────────────────────────────────────────────────

// Closed loops inset start + k·spacing into each face, k = 1 … count, stopping
// when a face is used up.
export function echoRings(faces, { count = 3, spacing = 10, start = 0, eps = 1e-3 } = {}) {
  const out = []
  for (const f of faces) {
    const p = cleanFace(f.pts, eps)
    if (!p) continue
    if (f.hole) { out.push(...holeRings(p, f.hole, count, spacing, start)); continue }
    for (let k = 0; k < count; k++) {
      const r = insetPolygon(p, start + (k + 1) * spacing)
      if (!r) break
      out.push(r.pts)
    }
  }
  return out
}

// How far in from both its loops a face with a hole (a frame's border) can
// take rings: half the narrowest width of the band.
function halfBand(outer, hole) {
  let m = Infinity
  for (const q of hole) m = Math.min(m, distToBoundary(q, outer))
  for (const q of outer) m = Math.min(m, distToBoundary(q, hole))
  return m / 2
}

// Rings in a band: the outline drawn in, and the hole drawn out, the same
// steps from each, as far as the band's middle.
function holeRings(outer, hole, count, spacing, start) {
  const out = [], max = halfBand(outer, hole)
  for (let k = 0; k < count; k++) {
    const d = start + (k + 1) * spacing
    if (d >= max) break
    out.push(offsetLoop(outer, d), offsetLoop(hole, d))
  }
  return out
}

// ── Rim facets ──────────────────────────────────────────────────────────────

// The inner rim of every face: one quad per edge between the face outline
// (inset by start) and a copy inset by width, with the slope's normal (the
// inward edge normal: the face reads as a recessed panel).
export function faceRim(faces, { width = 6, start = 0, eps = 1e-3 } = {}) {
  const facets = []
  for (const f of faces) {
    const p0 = cleanFace(f.pts, eps)
    if (!p0) continue
    const outer = start > 0 ? insetPolygon(p0, start) : { pts: p0 }
    if (!outer) continue
    const p = outer.pts
    // Narrow faces: shrink the rim until it fits.
    let inner = null
    for (let w = width; w > eps && !inner; w *= 0.6) {
      const r = insetPolygon(p, w)
      if (r && r.pts.length === p.length) inner = r
    }
    if (!inner) continue
    // A hole gets a rim too, sloping the same way (into the face).
    if (f.hole && !(start > 0)) {
      const w = Math.min(width, halfBand(p, f.hole) * 0.9), h = offsetLoop(f.hole, w), m = f.hole.length
      for (let i = 0; i < m; i++) {
        const a = f.hole[i], b = f.hole[(i + 1) % m], dir = unit(sub(b, a))
        facets.push({ pts: [a, b, h[(i + 1) % m], h[i]], normal: [-dir[1], dir[0]], a, b })
      }
    }
    const n = p.length
    for (let i = 0; i < n; i++) {
      const a = p[i], b = p[(i + 1) % n]
      const dir = unit(sub(b, a))
      facets.push({ pts: [a, b, inner.pts[(i + 1) % n], inner.pts[i]], normal: [-dir[1], dir[0]], a, b })
    }
  }
  return facets
}

// ── Lighting ────────────────────────────────────────────────────────────────

// Light from the upper left of the screen (canvas y points down).
const LIGHT = unit([-1, -1.3])

// Facing of a facet towards the light, −1 … 1.
export function facing(normal) { return dot(normal, LIGHT) }

const mix = (c0, c1, t) => c0.map((v, i) => Math.round(v + (c1[i] - v) * t))
const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`
const clamp01 = t => Math.max(0, Math.min(1, t))

// Opaque colour of a strap facet at world point p. Stone is carved ivory;
// gilt is gold leaf with a slow diagonal sheen, so a long strap shades from
// dull to bright along its length.
export function strapColor(finish, normal, p, refLen) {
  const f = facing(normal)
  if (finish === 'gilt') {
    const sheen = 0.5 + 0.5 * Math.sin((p[0] * 0.8 + p[1] * 0.6) / (refLen * 1.7))
    const t = clamp01(0.5 + 0.42 * f + 0.28 * (sheen - 0.5))
    return t < 0.5
      ? rgb(mix([92, 58, 14], [205, 150, 52], t / 0.5))
      : rgb(mix([205, 150, 52], [255, 238, 170], (t - 0.5) / 0.5))
  }
  return rgb(mix([40, 36, 30], [236, 228, 208], clamp01(0.62 + 0.38 * f)))
}

// Translucent overlay for a rim facet: light on lit slopes, dark on shaded
// ones.
export function rimColor(finish, normal) {
  const f = facing(normal)
  if (f >= 0) {
    return finish === 'gilt' ? `rgba(255,214,120,${(0.42 * f).toFixed(3)})` : `rgba(255,255,255,${(0.34 * f).toFixed(3)})`
  }
  return `rgba(0,0,0,${(0.5 * -f).toFixed(3)})`
}

// Outline colour that reads on a finished strap.
export function finishLineColor(finish) {
  return finish === 'gilt' ? 'rgba(70,40,8,0.9)' : 'rgba(30,24,18,0.85)'
}

// Echo-ring colour for a finish ('flat' when there is none).
export function echoColor(finish) {
  return finish === 'gilt' ? 'rgba(232,186,90,0.7)' : 'rgba(236,228,208,0.55)'
}
