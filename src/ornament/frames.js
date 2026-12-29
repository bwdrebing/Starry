// Outlines for the Frame node, centred on the origin, wound with positive
// area. half is half of the longer side; aspect is height over width.

const circle = R => Array.from({ length: 180 }, (_, i) => [R * Math.cos(i * Math.PI / 90), R * Math.sin(i * Math.PI / 90)])

// The right half of the outline from the top down; the left is its mirror.
function mirrored(right) {
  const left = right.filter(p => p[0] > 1e-9).map(([x, y]) => [-x, y]).reverse()
  return [...right, ...left]
}

// A pointed arch: two arcs, each a little over the width across.
function arch(w, h) {
  const R = w * 2.15, rise = Math.min(Math.sqrt(R * R - (R - w) ** 2), 1.7 * h), n = 36
  const top = -h, spring = top + rise, right = []
  for (let i = n; i >= 0; i--) {
    const a = i / n * Math.asin(rise / R)
    right.push([w - R + R * Math.cos(a), spring - R * Math.sin(a)])
  }
  right[0] = [0, top]
  return mirrored([...right, [w, h]])
}

// A stepped gable over a doorway.
function gable(w, h, steps) {
  const dx = w / (steps + 1), dy = Math.min(1.35 * dx, 1.4 * h / steps), right = []
  for (let i = 0; i <= steps; i++) {
    const x = (i + 1) * dx, y = -h + i * dy
    right.push([x, y])
    if (i < steps) right.push([x, y + dy])
  }
  return mirrored([...right, [w, h]])
}

// Long side over short side for Rect and Oval: the standard print sizes.
export const FRAME_RATIOS = [
  ['1:1', 'Square 1:1', 1], ['5:4', '5:4 (8×10)', 5 / 4], ['4:3', '4:3', 4 / 3], ['7:5', '7:5 (5×7)', 7 / 5],
  ['3:2', '3:2 (4×6)', 3 / 2], ['14:11', '14:11 (11×14)', 14 / 11], ['A', 'A4 / A3 (1:√2)', Math.SQRT2],
  ['16:9', '16:9', 16 / 9],
]
const ratioOf = key => FRAME_RATIOS.find(r => r[0] === key)?.[2] ?? 1

// Half width and half height for a ratio, the long side 2·half.
function sides(half, ratio, portrait) {
  const s = half / ratio
  return portrait ? [s, half] : [half, s]
}

// A regular polygon with circumradius R, a corner at the top (or a flat top).
function polygon(R, n, pointUp) {
  const a0 = -Math.PI / 2 + (pointUp ? 0 : Math.PI / n)
  return Array.from({ length: n }, (_, i) => [R * Math.cos(a0 + 2 * Math.PI * i / n), R * Math.sin(a0 + 2 * Math.PI * i / n)])
}

export function frameOutline(shape, half, { aspect = 1, steps = 5, ratio = '1:1', portrait = true, sides: n = 6, pointUp = true } = {}) {
  if (shape === 'circle') return circle(half)
  if (shape === 'oval') {
    const [w, h] = sides(half, ratioOf(ratio), portrait)
    return circle(1).map(([x, y]) => [x * w, y * h])
  }
  if (shape === 'rect') {
    const [w, h] = sides(half, ratioOf(ratio), portrait)
    return [[w, -h], [w, h], [-w, h], [-w, -h]]
  }
  if (shape === 'polygon') return polygon(half, Math.max(3, Math.round(n)), pointUp)
  const w = aspect > 1 ? half / aspect : half, h = aspect > 1 ? half : half * aspect
  if (shape === 'arch') return arch(w, h)
  if (shape === 'steps') return gable(w, h, steps)
  return [[w, -h], [w, h], [-w, h], [-w, -h]]
}

// ── Border cells ────────────────────────────────────────────────────────────

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const unit = v => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l] }
// Outward normal of edge a→b on a loop wound with positive area (y down).
const outward = (a, b) => { const [dx, dy] = unit(sub(b, a)); return [dy, -dx] }

// Arc-length walker over a closed loop.
function walker(pts) {
  const n = pts.length, cum = [0]
  for (let i = 0; i < n; i++) cum.push(cum[i] + Math.hypot(...sub(pts[(i + 1) % n], pts[i])))
  const L = cum[n]
  const at = s => {
    s = ((s % L) + L) % L
    let i = 0
    while (i < n - 1 && cum[i + 1] <= s) i++
    const t = (s - cum[i]) / ((cum[i + 1] - cum[i]) || 1), a = pts[i], b = pts[(i + 1) % n]
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
  }
  // The points from s0 forward to s1 (vertices in between included).
  const chain = (s0, s1) => {
    while (s1 <= s0 + 1e-9) s1 += L
    if (s1 > s0 + L) s1 = s0 + L
    const out = [at(s0)]
    for (let k = 0; k < 2 * n; k++) {
      const s = cum[k % n] + Math.floor(k / n) * L
      if (s > s0 + 1e-9 && s < s1 - 1e-9) out.push(pts[k % n])
    }
    out.push(at(s1))
    return out
  }
  return { L, cum, at, chain }
}

// Where the line through m along d first meets the loop, as an arc length.
function hit(pts, w, m, d) {
  let best = null
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], e = sub(b, a)
    const den = d[0] * e[1] - d[1] * e[0]
    if (Math.abs(den) < 1e-12) continue
    const am = sub(a, m)
    const t = (am[0] * e[1] - am[1] * e[0]) / den
    const u = (am[0] * d[1] - am[1] * d[0]) / den
    if (t > -1e-9 && u > -1e-9 && u < 1 + 1e-9 && (!best || t < best.t)) {
      best = { t, s: w.cum[i] + Math.max(0, Math.min(1, u)) * (w.cum[i + 1] - w.cum[i]) }
    }
  }
  return best?.s ?? null
}

// The border band between outer and inner (both wound with positive area)
// cut into cells about cellLen long, along the middle line: cut at every
// corner (on the bisector, a mitre) and evenly along the runs between.
// Returns cell outlines wound with positive area.
export function borderCells(outer, inner, middle, cellLen, band) {
  const n = middle.length
  if (n < 3 || !(cellLen > 0)) return []
  const mw = walker(middle), ow = walker(outer), iw = walker(inner)
  const dirAt = i => {
    const a = middle[(i + n - 1) % n], p = middle[i], b = middle[(i + 1) % n]
    const n0 = outward(a, p), n1 = outward(p, b)
    return [unit([n0[0] + n1[0], n0[1] + n1[1]]), n0, n1]
  }
  // Corners: where the middle line turns by more than ~17°.
  const corners = []
  for (let i = 0; i < n; i++) {
    const [, n0, n1] = dirAt(i)
    if (n0[0] * n1[0] + n0[1] * n1[1] < Math.cos(0.3)) corners.push(i)
  }
  const cuts = []                      // { s (on middle), m, d }
  const addRun = (s0, s1, withStart) => {
    const len = s1 - s0, k = Math.max(1, Math.round(len / cellLen))
    for (let j = withStart ? 0 : 1; j < k; j++) {
      const s = s0 + len * j / k, m = mw.at(s)
      // Normal of the middle edge under s.
      let i = 0
      const ss = ((s % mw.L) + mw.L) % mw.L
      while (i < n - 1 && mw.cum[i + 1] <= ss) i++
      cuts.push({ m, d: outward(middle[i], middle[(i + 1) % n]) })
    }
  }
  if (!corners.length) addRun(0, mw.L, true)
  else {
    corners.forEach((c, j) => {
      cuts.push({ m: middle[c], d: dirAt(c)[0] })
      const next = corners[(j + 1) % corners.length]
      let s0 = mw.cum[c], s1 = mw.cum[next]
      if (s1 <= s0) s1 += mw.L
      addRun(s0, s1, false)
    })
  }
  // Each cut as arc lengths on the outer and inner loops. A cut whose ends
  // run out of order (a corner the inset rounded away, as on Steps) or that
  // is far longer than the band is wide is dropped, merging two cells.
  const hits = []
  for (const { m, d } of cuts) {
    const a = hit(outer, ow, m, d), b = hit(inner, iw, m, [-d[0], -d[1]])
    if (a == null || b == null) continue
    const pa = ow.at(a), pb = iw.at(b)
    if (Math.hypot(...sub(pa, pb)) > band * 3) continue
    hits.push([a, b])
  }
  if (!hits.length) return []
  const rel = (x, x0, L) => ((x - x0) % L + L) % L
  const keep = [hits[0]]
  for (const h of hits.slice(1)) {
    const last = keep[keep.length - 1]
    if (rel(h[0], hits[0][0], ow.L) > rel(last[0], hits[0][0], ow.L) + 1e-9 &&
        rel(h[1], hits[0][1], iw.L) > rel(last[1], hits[0][1], iw.L) + 1e-9) keep.push(h)
  }
  const cells = []
  for (let k = 0; k < keep.length; k++) {
    const [a0, b0] = keep[k], [a1, b1] = keep[(k + 1) % keep.length]
    const o = ow.chain(a0, keep.length > 1 ? a1 : a0 + ow.L), q = iw.chain(b0, keep.length > 1 ? b1 : b0 + iw.L)
    cells.push([...o, ...q.reverse()])
  }
  return cells
}
