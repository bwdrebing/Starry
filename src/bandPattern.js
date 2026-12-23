// Band patterns: line art laid along the inside of each band face (see
// bands.js). Styles:
//
//   inline  one line down the middle of the band
//   twist   two-strand rope
//   braid   three-strand plait
//
// Twist and braid strands are curved (sine waves) or angular (triangle
// waves, hard corners that match the strapwork), drawn as outlined ribbons
// or single lines.
//
// Strands are laid out in the band's straightened frame, X along the spine
// (arc length) and Y across it, and mapped through the spine. Each band fits
// a whole number of repeats, so the phase is 0 at both ends of every band
// face and the strands meet up across bends and tile edges (the start sets
// of both profiles are symmetric across the spine, so this holds whichever
// way the neighbouring spine runs). Everything is clipped to the band's own
// face, which already stops at the outline of any band it passes under: the
// weave carries over with no extra work.
//
// Internal crossings: the strand heading toward the middle of the band goes
// over (the plait rule); when both are equally central, the one rising
// across the band goes over (a fixed rope handedness). The under strand is
// hidden within hw + clr of the over strand's centreline, only within its own
// crossing's zone (halfway to the neighbouring crossings), so rope strands
// that run close together aren't cut again at the next crossing.

import { spineFrame } from './bands.js'
import { pointInPolygon } from './geom/index.js'

const TAU = Math.PI * 2
const triSin = x => { const f = x - Math.floor(x); return f < 0.25 ? 4 * f : f < 0.75 ? 2 - 4 * f : 4 * f - 4 }
const triCos = x => triSin(x + 0.25)
const waveSin = x => Math.sin(TAU * x)
const waveCos = x => Math.cos(TAU * x)

// A profile: strand offsets f(φ) across the band (one repeat per unit of φ)
// plus constants, all in units of the band width W:
//   period  length of one repeat along the band
//   hw      strand half-width when drawn as outlined ribbons
//   clr     clearance cut around an over strand where an under strand passes
function makeProfile(style, shape) {
  const angular = shape === 'angular'
  if (style === 'inline') return { strands: [() => 0], period: Infinity, hw: 0.08, clr: 0 }
  if (style === 'twist') {
    const c = angular ? triCos : waveCos, A = 0.2
    return { strands: [x => A * c(x), x => -A * c(x)], period: angular ? 1.3 : 1.4, hw: 0.14, clr: 0.05 }
  }
  if (style === 'braid') {
    const s = angular ? triSin : waveSin, A = 0.3
    return { strands: [0, 1, 2].map(k => x => A * s(x + k / 3)), period: angular ? 2.4 : 2.6, hw: 0.075, clr: 0.06 }
  }
  return null
}

function profileCrossings(strands) {
  const out = []
  const N = 480, h = 1e-6
  const slope = (f, x) => (f(x + h) - f(x - h)) / (2 * h)
  for (let i = 0; i < strands.length; i++) {
    for (let j = i + 1; j < strands.length; j++) {
      const d = x => strands[i](x) - strands[j](x)
      for (let k = 0; k < N; k++) {
        let a = k / N, b = (k + 1) / N
        const da = d(a), db = d(b)
        if (da === 0 || da * db > 0) continue
        for (let it = 0; it < 40; it++) {
          const m = (a + b) / 2
          if (d(a) * d(m) <= 0) b = m; else a = m
        }
        const phi = (a + b) / 2
        const ci = strands[i](phi) * slope(strands[i], phi), cj = strands[j](phi) * slope(strands[j], phi)
        const iOver = Math.abs(ci - cj) > 1e-6 ? ci < cj : slope(strands[i], phi) > slope(strands[j], phi)
        out.push({ phi, over: iOver ? i : j, under: iOver ? j : i })
      }
    }
  }
  return out
}

const profileCache = new Map()
export function getProfile(style, shape) {
  const k = `${style}|${shape}`
  if (!profileCache.has(k)) {
    const p = makeProfile(style, shape)
    if (p) p.crossings = profileCrossings(p.strands)
    profileCache.set(k, p)
  }
  return profileCache.get(k)
}

// Offsets a frame polyline sideways by d with mitred joins (sharp corners
// stay sharp).
function offsetPolyline(pts, d) {
  const m = pts.length
  const nrm = []
  for (let i = 0; i + 1 < m; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1]
    const l = Math.hypot(dx, dy) || 1
    nrm.push([-dy / l, dx / l])
  }
  return pts.map((p, i) => {
    const a = nrm[Math.max(0, i - 1)], b = nrm[Math.min(nrm.length - 1, i)]
    let nx = a[0] + b[0], ny = a[1] + b[1]
    const l = Math.hypot(nx, ny)
    if (l < 1e-9) { nx = b[0]; ny = b[1] } else { nx /= l; ny /= l }
    const k = Math.max(0.25, nx * b[0] + ny * b[1])
    return [p[0] + nx * d / k, p[1] + ny * d / k]
  })
}

function nearPolyline(px, py, pts, i0, i1, r) {
  const r2 = r * r
  const end = Math.min(pts.length - 1, i1)
  for (let i = Math.max(0, i0); i < end; i++) {
    const a = pts[i], b = pts[i + 1]
    const ax = a[0], ay = a[1], dx = b[0] - ax, dy = b[1] - ay
    const l2 = dx * dx + dy * dy
    let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0
    t = t < 0 ? 0 : t > 1 ? 1 : t
    const ex = ax + dx * t - px, ey = ay + dy * t - py
    if (ex * ex + ey * ey < r2) return true
  }
  return false
}

// Pattern polylines for one band face ({ pts, spine, halfWidth }).
export function bandPatternLines(face, { style = 'twist', shape = 'curved', ribbon = true } = {}) {
  const profile = getProfile(style, shape)
  if (!profile || !face.spine || !(face.halfWidth > 0)) return []
  const W = 2 * face.halfWidth
  const { length: L, at } = spineFrame(face.spine)
  if (L < 1e-6) return []
  // Bands too short for one repeat (the leg past a sharp bend) carry the
  // strands straight through at their end offsets.
  const n = Number.isFinite(profile.period) ? Math.round(L / (profile.period * W)) : 0
  const hw = ribbon ? profile.hw * W : 0
  const reach = hw + Math.max(profile.clr * W, 1e-9)

  // Sample past both ends, running straight on at the end offsets: the
  // face's mitred / slanted end cuts clip the strands exactly, and the
  // neighbouring band picks them up at the same offsets.
  const ext = 4 * face.halfWidth
  const X0 = -ext, X1 = L + ext
  const STEPS = Math.max(8, Math.ceil(24 * n * (X1 - X0) / L))
  const dX = (X1 - X0) / STEPS
  const centre = profile.strands.map(f => {
    const pts = []
    for (let i = 0; i <= STEPS; i++) {
      const X = X0 + i * dX
      pts.push([X, f(n * Math.max(0, Math.min(L, X)) / L) * W])
    }
    return pts
  })

  const xings = []
  for (const c of profile.crossings) {
    for (let m = 0; m < n; m++) xings.push({ X: (m + c.phi) / n * L, over: c.over, under: c.under })
  }

  // Box test first: most samples are well inside the face.
  const face2 = face.pts
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity
  for (const [x, y] of face2) { bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y) }
  const inFace = P => {
    const q = at(P[0], P[1])
    return q[0] >= bx0 && q[0] <= bx1 && q[1] >= by0 && q[1] <= by1 && pointInPolygon(q, face2)
  }

  const out = []
  profile.strands.forEach((_, k) => {
    const along = xings.filter(x => x.under === k || x.over === k).map(x => x.X).sort((a, b) => a - b)
    const mine = xings.filter(x => x.under === k).map(x => {
      let zone = 2 * W
      for (const X of along) if (Math.abs(X - x.X) > 1e-9) zone = Math.min(zone, Math.abs(X - x.X) / 2)
      return { ...x, zone }
    })
    const underStrand = P => {
      for (const x of mine) {
        if (Math.abs(P[0] - x.X) < x.zone &&
            nearPolyline(P[0], P[1], centre[x.over], Math.floor((P[0] - reach - X0) / dX), Math.ceil((P[0] + reach - X0) / dX) + 1, reach)) return true
      }
      return false
    }
    const visible = P => inFace(P) && !underStrand(P)

    const lines = ribbon ? [offsetPolyline(centre[k], hw), offsetPolyline(centre[k], -hw)] : [centre[k]]
    for (const pts of lines) {
      let line = null
      let prev = pts[0], prevVis = visible(prev)
      if (prevVis) line = [at(prev[0], prev[1])]
      for (let i = 1; i < pts.length; i++) {
        const P = pts[i]
        const vis = visible(P)
        if (vis !== prevVis) {
          let a = 0, b = 1
          const lerp = t => [prev[0] + (P[0] - prev[0]) * t, prev[1] + (P[1] - prev[1]) * t]
          for (let it = 0; it < 12; it++) {
            const mid = (a + b) / 2
            if (visible(lerp(mid)) === prevVis) a = mid; else b = mid
          }
          const E = lerp(prevVis ? a : b)
          if (prevVis) { line.push(at(E[0], E[1])); if (line.length > 1) out.push(line); line = null }
          else line = [at(E[0], E[1])]
        }
        if (vis) line.push(at(P[0], P[1]))
        prev = P; prevVis = vis
      }
      if (line && line.length > 1) out.push(line)
    }
  })
  return out
}
