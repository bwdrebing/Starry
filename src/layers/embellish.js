// Embellishment layers: Faces → Paint steps that decorate the faces a motif
// hands on. Each works on any faces (Gaps, Centres or Bands), so the same
// step can finish the spaces between the straps or the straps themselves.
//
//   echo          nested inset outlines (zellij borders; inline lines in bands)
//   bevel         stone / gilt lighting: sunk rims, raised pillows, or (band
//                 faces) a ridge along the strap's spine
//   band-pattern  rope twist, plait or inline line along each band face

import { echoRings, faceRim, strapColor, rimColor, echoColor } from '../ornaments.js'
import { bandFacets } from '../bands.js'
import { bandPatternLines } from '../bandPattern.js'
import { strokeOp, fillOp, loop, polyline } from './paint.js'

// Ground colour under rimmed faces: dark stone, or deep red-brown bole (the
// clay laid under gold leaf).
const BASE = { stone: 'rgb(58,52,44)', gilt: 'rgb(74,34,20)' }

const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]

// params: { count, spacing, start (fractions of refLen), finish, color }
export const echoLayer = {
  id: 'echo', input: 'faces', output: 'paint',
  run(f, p) {
    const R = f.refLen ?? 1
    return echoRings(f.faces, {
      count: p.count ?? 3, spacing: (p.spacing ?? 0.1) * R, start: (p.start ?? 0) * R, eps: R * 1e-3,
    })
  },
  paint: (rings, p) => [strokeOp(rings.map(loop),
    { color: p.color ?? echoColor(p.finish), screenWidth: p.lineWidth ?? 1, join: 'round', exportColor: '#6b6250' },
    { group: 'echo', svgSeparate: true })],
}

// Splits a facet along its spine into pieces about `step` long, so gilt's
// sheen varies along a long strap.
function splitFacet(f, step) {
  const L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1])
  const k = Math.max(1, Math.min(12, Math.round(L / step)))
  if (k === 1 || f.whole) return [f]
  const [a, b, c, d] = f.pts   // a, b on the spine; d, c on the side line
  const out = []
  for (let i = 0; i < k; i++) {
    const t0 = i / k, t1 = (i + 1) / k
    const p0 = lerp(a, b, t0), p1 = lerp(a, b, t1)
    out.push({ pts: [p0, p1, lerp(d, c, t1), lerp(d, c, t0)], normal: f.normal, a: p0, b: p1 })
  }
  return out
}

// params: { finish: 'stone' | 'gilt', profile: 'auto' | 'sunk' | 'raised',
// width (rim width, fraction of refLen), base (fill rimmed faces with the
// finish's ground colour first, so the rim reads on any background) }. Paints under the strands (z −0.5)
// and over face fills (−1).
export const bevelLayer = {
  id: 'bevel', input: 'faces', output: 'paint', z: -0.5,
  run(f, p) {
    const R = f.refLen ?? 1
    const profile = p.profile ?? 'auto'
    const ridges = [], rims = []
    for (const face of f.faces) {
      if (face.spine && profile !== 'sunk' && profile !== 'pillow') ridges.push(face)
      else rims.push(face)
    }
    // Pillow: raised, bands too, which otherwise become opaque ridges.
    const flip = profile === 'raised' || profile === 'pillow' ? -1 : 1
    return {
      refLen: R,
      bases: p.base === false ? [] : rims.map(f => f.pts),
      ridges: ridges.flatMap(bandFacets),
      rims: faceRim(rims, { width: (p.width ?? 0.07) * R, eps: R * 1e-3 })
        .map(r => flip > 0 ? r : { ...r, normal: [-r.normal[0], -r.normal[1]] }),
    }
  },
  paint(v, p) {
    const finish = p.finish === 'gilt' ? 'gilt' : 'stone'
    const ops = []
    if (v.ridges.length) {
      const facets = finish === 'gilt' ? v.ridges.flatMap(f => splitFacet(f, v.refLen * 0.25)) : v.ridges
      ops.push({
        kind: 'fillStroke', group: 'finish',
        // A hairline in the facet's own colour hides antialiasing seams.
        style: { screenWidth: 0.6 },
        paths: facets.map(f => {
          const c = strapColor(finish, f.normal, lerp(f.a, f.b, 0.5), v.refLen)
          return { pts: f.pts, closed: true, fill: c, stroke: c }
        }),
      })
    }
    if (v.bases.length) {
      ops.push(fillOp(v.bases.map(loop), { color: BASE[finish], exportColor: BASE[finish] }, { group: 'finish' }))
    }
    if (v.rims.length) {
      ops.push({
        kind: 'fillStroke', group: 'finish', style: {},
        paths: v.rims.map(f => ({ pts: f.pts, closed: true, fill: rimColor(finish, f.normal) })),
      })
    }
    return ops
  },
}

// params: { style: 'inline' | 'twist' | 'braid', shape: 'curved' | 'angular',
// ribbon, color, lineWidth }. Only band faces (with a spine) get a pattern.
export const bandPatternLayer = {
  id: 'band-pattern', input: 'faces', output: 'paint',
  run(f, p) {
    const opts = { style: p.style ?? 'twist', shape: p.shape ?? 'curved', ribbon: p.ribbon ?? true }
    const out = []
    for (const face of f.faces) if (face.spine) out.push(...bandPatternLines(face, opts))
    return out
  },
  paint: (lines, p) => [strokeOp(lines.map(polyline),
    { color: p.color ?? 'rgba(255,255,255,0.85)', screenWidth: p.lineWidth ?? 1.2, cap: 'round', join: 'round', exportColor: '#000' },
    { group: 'band-pattern', svgSeparate: true })],
}

export const EMBELLISH_LAYERS = [echoLayer, bevelLayer, bandPatternLayer]
