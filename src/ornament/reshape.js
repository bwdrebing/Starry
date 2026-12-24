// Insetting and rounding of any outline, straight or curved.

import { cleanFace, dist, distToBoundary, facesFromSegments, insetPolygon, mid, pointInPolygon, signedArea } from '../geom/index.js'
import { heading, polar, turnBy } from './path.js'

const closedSegs = pts => pts.map((p, i) => [p, pts[(i + 1) % pts.length]])

// Every edge moved in by d and joined at the corners, loops and all.
function rawOffset(pts, d) {
  const n = pts.length, out = []
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = heading(pts[(i + n - 1) % n], p), b = heading(p, pts[(i + 1) % n])
    const t = turnBy(a, b), k = Math.cos(t / 2)
    // Inward is a quarter turn on from the edge for positive area.
    if (Math.abs(k) > 0.25) out.push(polar(p, a + t / 2 + Math.PI / 2, d / k))
    else out.push(polar(p, a + Math.PI / 2, d), polar(p, b + Math.PI / 2, d))
  }
  return out
}

// The parts of a shape at least d from its outline, as a list: none if it is
// too narrow, several if it falls apart at a waist. eps is a length too small
// to see.
export function insetShape(outline, d, eps) {
  const pts = cleanFace(outline, eps)
  if (!pts) return []
  if (!(d > 0)) return [pts]
  const easy = insetPolygon(pts, d)
  if (easy) return [easy.pts]
  // Curves and waists: offset everything, then keep the loops that are really
  // d away from the outline all the way round.
  const far = q => pointInPolygon(q, pts) && distToBoundary(q, pts) > d - Math.max(eps * 2, d * 0.03)
  return facesFromSegments(closedSegs(rawOffset(pts, d)), eps * 0.2)
    .map(f => cleanFace(f.pts, eps)).filter(f => f && closedSegs(f).every(s => far(s[0]) && far(mid(...s))))
}

// Corners turned into arcs of radius r, less where the edges are short.
export function roundShape(pts, r) {
  if (!(r > 0)) return pts
  const n = pts.length, out = []
  for (let i = 0; i < n; i++) {
    const p = pts[i], q0 = pts[(i + n - 1) % n], q1 = pts[(i + 1) % n]
    const a = heading(q0, p), t = turnBy(a, heading(p, q1))
    if (Math.abs(t) < 0.3) { out.push(p); continue }
    const tan = Math.tan(Math.abs(t) / 2)
    const len = Math.min(r * tan, dist(q0, p) * 0.499, dist(p, q1) * 0.499), R = len / tan
    const s = Math.sign(t), c = polar(polar(p, a, -len), a + s * Math.PI / 2, R)
    const steps = Math.max(2, Math.ceil(Math.abs(t) / 0.2))
    for (let k = 0; k <= steps; k++) out.push(polar(c, a - s * Math.PI / 2 + t * k / steps, R))
  }
  return signedArea(out) > 0 ? out : pts
}
