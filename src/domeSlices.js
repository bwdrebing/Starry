// Paper slices of a dome (see dome.js): the vault cut into flat pieces that
// can be cut out of card and assembled.
//
//   z    stacked layers, one sheet per paper thickness. Seen from below (a
//        ceiling) each layer is a ring: a disc a little wider than the rim
//        with the part of the vault above that height cut out, so the hole
//        edges step up into the cells. Seen from above each layer is the
//        solid cross-section, so the stack builds the dome's outside. The
//        motif is scored on the strip of each layer that shows.
//   x/y  vertical ribs: the profile under the surface along evenly spaced
//        lines across the plan.
//   xy   both families, slotted halfway so they slide together (a
//        sliceform): x ribs are slotted from the top, y ribs from the bottom.
//   relief  a bas-relief of half the dome, seen side on: frames parallel to
//        the cut, from the cut back to the far wall, each with the hollow of
//        the dome at that depth cut out, so the stack forms the empty vault.
//        Depth is squished (`squish` × the dome's radius), the last sheet is
//        a solid back, and the motif is scored on the strip of each frame
//        that shows.
//
// Sizes: `domeMm` is the finished dome's diameter, `paperMm` the card
// thickness (layer spacing for z, slot width for xy). Pieces are returned in
// world units with mmPerUnit for the export.

const DEFAULTS = { paper: 'z', count: 12, paperMm: 1.5, domeMm: 200, look: 'inside', squish: 0.3 }
const MAX_LAYERS = 160

// Marching squares on a (n+1)² grid of values (null = off the dome, below
// every level) at x0 + i·d, y0 + j·d: closed loops of the region ≥ h.
// f(x, y), when given, is the field itself: where a grid edge runs off the
// dome its crossing is found by bisection, so outlines follow the dome's real
// edge instead of stepping along the grid.
export function contours(vals, n, x0, y0, d, h, f = null) {
  const at = (i, j) => (i < 0 || j < 0 || i > n || j > n) ? -Infinity : (vals[j * (n + 1) + i] ?? -Infinity)
  const pt = (i0, j0, i1, j1) => {
    const a = at(i0, j0), b = at(i1, j1)
    if (f && (a === -Infinity) !== (b === -Infinity)) {
      // Bisect between the inside end (≥ h) and the outside one.
      let lo = a >= h ? 0 : 1, hi = 1 - lo
      for (let k = 0; k < 12; k++) {
        const m = (lo + hi) / 2
        const z = f(x0 + (i0 + (i1 - i0) * m) * d, y0 + (j0 + (j1 - j0) * m) * d)
        if (z != null && z >= h) lo = m; else hi = m
      }
      const t = (lo + hi) / 2
      return [x0 + (i0 + (i1 - i0) * t) * d, y0 + (j0 + (j1 - j0) * t) * d]
    }
    let t = (h - a) / (b - a)
    if (!Number.isFinite(t)) t = 0.5
    t = Math.min(1, Math.max(0, t))
    return [x0 + (i0 + (i1 - i0) * t) * d, y0 + (j0 + (j1 - j0) * t) * d]
  }
  // Edge ids: horizontal edge (i, j)-(i+1, j) and vertical (i, j)-(i, j+1),
  // over a grid padded by one cell so every loop closes.
  const W = n + 4
  const hId = (i, j) => ((j + 1) * W + (i + 1)) * 2
  const vId = (i, j) => ((j + 1) * W + (i + 1)) * 2 + 1
  const next = new Map(), where = new Map()
  const seg = (e0, p0, e1, p1) => { next.set(e0, e1); where.set(e0, p0); where.set(e1, p1) }
  for (let j = -1; j <= n; j++) {
    for (let i = -1; i <= n; i++) {
      const a = at(i, j) >= h, b = at(i + 1, j) >= h, c = at(i + 1, j + 1) >= h, e = at(i, j + 1) >= h
      const code = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (e ? 8 : 0)
      if (code === 0 || code === 15) continue
      const T = [hId(i, j), () => pt(i, j, i + 1, j)]          // top    (a-b)
      const R = [vId(i + 1, j), () => pt(i + 1, j, i + 1, j + 1)] // right  (b-c)
      const B = [hId(i, j + 1), () => pt(i, j + 1, i + 1, j + 1)] // bottom (e-c)
      const L = [vId(i, j), () => pt(i, j, i, j + 1)]          // left   (a-e)
      // Segments run with the region on their left (y down: clockwise on screen).
      const s = (p, q) => seg(p[0], p[1](), q[0], q[1]())
      const centre = (at(i, j) + at(i + 1, j) + at(i + 1, j + 1) + at(i, j + 1)) / 4 >= h
      switch (code) {
        case 1: s(L, T); break
        case 2: s(T, R); break
        case 3: s(L, R); break
        case 4: s(R, B); break
        case 5: if (centre) { s(L, B); s(R, T) } else { s(L, T); s(R, B) } break
        case 6: s(T, B); break
        case 7: s(L, B); break
        case 8: s(B, L); break
        case 9: s(B, T); break
        case 10: if (centre) { s(T, L); s(B, R) } else { s(T, R); s(B, L) } break
        case 11: s(B, R); break
        case 12: s(R, L); break
        case 13: s(R, T); break
        case 14: s(T, L); break
      }
    }
  }
  const loops = []
  const seen = new Set()
  for (const start of next.keys()) {
    if (seen.has(start)) continue
    const loop = []
    let e = start
    while (e != null && !seen.has(e)) {
      seen.add(e)
      loop.push(where.get(e))
      e = next.get(e)
    }
    if (loop.length >= 3) loops.push(loop)
  }
  return loops
}

// Sutherland–Hodgman against the half plane y' ≤ 0 of the turned plan.
function clipHalf(loop, rot) {
  const out = []
  const side = q => rot(q[0], q[1])[1]
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length]
    const sa = side(a), sb = side(b)
    if (sa <= 0) out.push(a)
    if ((sa <= 0) !== (sb <= 0)) {
      const t = sa / (sa - sb)
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    }
  }
  return out
}

const circle = (r, n = 96) => Array.from({ length: n }, (_, i) => [r * Math.cos(2 * Math.PI * i / n), r * Math.sin(2 * Math.PI * i / n)])

// The dome's surface sampled on a grid over its footprint (cached per field).
const grids = new WeakMap()
function sampleGrid(field, n) {
  let g = grids.get(field)
  if (g && g.n === n) return g
  const R = field.R
  const d = 2 * R / n
  const vals = new Array((n + 1) * (n + 1))
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) vals[j * (n + 1) + i] = field.zAt(-R + i * d, -R + j * d)
  g = { n, d, x0: -R, y0: -R, vals }
  grids.set(field, g)
  return g
}

// Profile of the surface along a line: runs of [[u, z], …] where the line
// is over the dome. line(u) → [x, y].
function profileRuns(field, line, u0, u1, steps, cuts = []) {
  const us = []
  for (let k = 0; k <= steps; k++) us.push(u0 + (u1 - u0) * k / steps)
  us.push(...cuts.filter(u => u > u0 && u < u1))
  us.sort((a, b) => a - b)
  const runs = []
  let run = null
  for (const u of us) {
    const z = field.zAt(...line(u))
    if (z == null || z <= 0) { if (run && run.length > 1) runs.push(run); run = null; continue }
    ;(run ??= []).push([u, z])
  }
  if (run && run.length > 1) runs.push(run)
  return runs
}

const zOn = (run, u) => {
  for (let k = 0; k + 1 < run.length; k++) {
    const [a, za] = run[k], [b, zb] = run[k + 1]
    if (u >= a && u <= b) return b > a ? za + (zb - za) * (u - a) / (b - a) : za
  }
  return null
}

// A rib's outline from its profile run: along the ground, then back along
// the surface. Slots: [{ u, depth, from: 'top' | 'bottom' }], `half` wide.
function ribOutline(run, slots, half) {
  const u0 = run[0][0], u1 = run.at(-1)[0]
  const bottom = [[u0, 0]]
  for (const s of slots.filter(s => s.from === 'bottom').sort((a, b) => a.u - b.u)) {
    if (s.u - half <= u0 || s.u + half >= u1) continue
    bottom.push([s.u - half, 0], [s.u - half, s.depth], [s.u + half, s.depth], [s.u + half, 0])
  }
  bottom.push([u1, 0])
  const top = []
  const topSlots = slots.filter(s => s.from === 'top' && s.u - half > u0 && s.u + half < u1)
  for (let k = run.length - 1; k >= 0; k--) {
    const [u, z] = run[k]
    const inSlot = topSlots.some(s => Math.abs(u - s.u) < half)
    if (!inSlot) top.push([u, z])
    for (const s of topSlots) {
      const next = run[k - 1]?.[0]
      if (next != null && s.u + half <= u && s.u + half > next) top.push([s.u + half, zOn(run, s.u + half)], [s.u + half, zOn(run, s.u) - s.depth])
      if (next != null && s.u - half < u && s.u - half >= next) top.push([s.u - half, zOn(run, s.u) - s.depth], [s.u - half, zOn(run, s.u - half)])
    }
  }
  return [...bottom, ...top]
}

// The pieces for the params. field: domeField(…); lines: motif polylines in
// plan coordinates (scored on z layers). Returns
// { mode, mmPerUnit, thick, pieces: [{ label, axis, at, loops, scores, place }] }
// where loops / scores are in the piece's own flat frame (world units) and
// place(u, v) → [x, y, z] puts a flat point back in the dome (preview).
export function domeSlices(field, o = {}, lines = []) {
  const p = { ...DEFAULTS, ...o }
  const R = field.R
  const mmPerUnit = p.domeMm / (2 * R)
  const thick = p.paperMm / mmPerUnit
  const pieces = []

  if (p.paper === 'z') {
    const top = field.top
    const count = Math.max(2, Math.min(MAX_LAYERS, Math.round(top / thick)))
    const dz = top / count
    const g = sampleGrid(field, 200)
    const ring = p.look !== 'outside'
    // Sliced domes keep the far half (y' ≤ 0 in the turned plan).
    const clip = p.slice ? l => clipHalf(l, field.cam.rot) : l => l
    const outer = clip(circle(R * 1.06))
    // Motif pieces binned by the layer whose visible strip they lie on.
    const scores = Array.from({ length: count + 1 }, () => [])
    const step = R / 150
    for (const line of lines) {
      for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i], b = line[i + 1]
        const N = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
        for (let k = 0; k < N; k++) {
          const q0 = [a[0] + (b[0] - a[0]) * k / N, a[1] + (b[1] - a[1]) * k / N]
          const q1 = [a[0] + (b[0] - a[0]) * (k + 1) / N, a[1] + (b[1] - a[1]) * (k + 1) / N]
          const z = field.zAt((q0[0] + q1[0]) / 2, (q0[1] + q1[1]) / 2)
          if (z == null) continue
          // From below, the strip of layer k is where the vault lies between
          // its level and the one below; from above, between its level and
          // the one above.
          const k0 = ring ? Math.ceil(z / dz - 0.5) : Math.floor(z / dz - 0.5)
          const kk = Math.min(count - 1, Math.max(0, k0))
          scores[kk].push([q0, q1])
        }
      }
    }
    for (let k = 0; k < count; k++) {
      const h = (k + 0.5) * dz
      const holes = contours(g.vals, g.n, g.x0, g.y0, g.d, h, field.zAt).map(clip)
      const loops = (ring ? [outer, ...holes] : holes).filter(l => l.length >= 3)
      if (!loops.length) continue
      pieces.push({
        label: `Z${k + 1}`, axis: 'z', at: h, loops, scores: scores[k],
        place: (u, v) => [u, v, h],
      })
    }
    if (ring) pieces.push({ label: `Z${count + 1}`, axis: 'z', at: top + dz / 2, loops: [outer], scores: [], place: (u, v) => [u, v, top + dz / 2] })
    return { mode: 'z', mmPerUnit, thick, layerStep: dz, pieces }
  }

  if (p.paper === 'relief') return reliefSlices(field, p, lines, mmPerUnit, thick)

  // Ribs, spread evenly across the dome's extent along each axis.
  const n = Math.max(1, Math.round(p.count))
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const t of field.tiles) for (const [x, y] of t.v) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
  const spread = (a, b) => Array.from({ length: n }, (_, i) => a + (b - a) * (i + 0.5) / n)
  const ribAt = { x: spread(x0, x1), y: spread(y0, y1) }
  const steps = 240
  const axes = p.paper === 'xy' ? ['x', 'y'] : [p.paper]
  for (const axis of axes) {
    for (const [i, c] of ribAt[axis].entries()) {
      // An x rib stands on the line x = c and runs along y (u = y).
      const line = axis === 'x' ? u => [c, u] : u => [u, c]
      const place = axis === 'x' ? (u, v) => [c, u, v] : (u, v) => [u, c, v]
      const others = p.paper === 'xy' ? ribAt[axis === 'x' ? 'y' : 'x'] : []
      const runs = profileRuns(field, line, -R, R, steps, others.flatMap(b => [b - thick / 2, b, b + thick / 2]))
      runs.forEach((run, r) => {
        const slots = others.map(b => {
          const z = zOn(run, b)
          return z == null ? null : { u: b, depth: z / 2, from: axis === 'x' ? 'top' : 'bottom' }
        }).filter(Boolean)
        pieces.push({
          label: `${axis.toUpperCase()}${i + 1}${runs.length > 1 ? String.fromCharCode(97 + r) : ''}`,
          axis, at: c, run, cuts: others, loops: [ribOutline(run, slots, thick / 2)], scores: [], place,
        })
      })
    }
  }
  return { mode: p.paper, mmPerUnit, thick, ribAt, pieces }
}

// Relief frames. The turned plan's y' axis points at the viewer; the cut is
// y' = 0 and the far half (y' < 0) is kept. Frame k samples the vault at
// depth d_k = (k + ½)/n of the dome's reach and stands squished at
// (k + ½)·thickness behind the cut in the preview.
function reliefSlices(field, p, lines, mmPerUnit, thick) {
  const { rot, unrot } = field.cam
  let reach = 0, x0 = Infinity, x1 = -Infinity
  for (const t of field.tiles) for (const [x, y] of t.v) {
    const [xr, yr] = rot(x, y)
    if (yr <= 0) { reach = Math.max(reach, -yr); x0 = Math.min(x0, xr); x1 = Math.max(x1, xr) }
  }
  const R = field.R
  if (!(reach > 0)) return { mode: 'relief', mmPerUnit, thick, pieces: [] }
  const depthMm = reach * mmPerUnit * p.squish
  const n = Math.max(2, Math.min(MAX_LAYERS, Math.round(depthMm / p.paperMm)))
  const margin = 0.06 * R
  const fx0 = Math.min(x0, -R) - margin, fx1 = Math.max(x1, R) + margin
  const frame = [[fx0, -margin], [fx1, -margin], [fx1, field.top + margin], [fx0, field.top + margin]]
  // Motif bits binned by depth, drawn side on: (x', z).
  const scores = Array.from({ length: n }, () => [])
  const step = R / 150
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1]
      const N = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
      for (let k = 0; k < N; k++) {
        const q0 = [a[0] + (b[0] - a[0]) * k / N, a[1] + (b[1] - a[1]) * k / N]
        const q1 = [a[0] + (b[0] - a[0]) * (k + 1) / N, a[1] + (b[1] - a[1]) * (k + 1) / N]
        const m = [(q0[0] + q1[0]) / 2, (q0[1] + q1[1]) / 2]
        const d = -rot(m[0], m[1])[1]
        if (d < 0) continue
        const z0 = field.zAt(...q0), z1 = field.zAt(...q1)
        if (z0 == null || z1 == null) continue
        // The strip of frame k that shows lies between its opening and the
        // (larger) opening of the frame in front of it: the first frame at or
        // behind the point, whose opening edge there is no higher than it.
        const kk = Math.min(n - 1, Math.max(0, Math.ceil(d / reach * n - 0.5)))
        scores[kk].push([[rot(...q0)[0], z0], [rot(...q1)[0], z1]])
      }
    }
  }
  const pieces = []
  const steps = 300
  const normal = unrot(0, 1)
  for (let k = 0; k <= n; k++) {
    const back = k === n
    const d = (k + 0.5) / n * reach
    const yPreview = -(k + 0.5) * thick
    const place = (u, v) => { const [x, y] = unrot(u, yPreview); return [x, y, v] }
    let holes = []
    if (!back) {
      const line = u => unrot(u, -d)
      holes = profileRuns(field, line, fx0, fx1, steps).map(run => ribOutline(run, [], 0))
    }
    pieces.push({
      label: back ? `R${k + 1} back` : `R${k + 1}`, axis: 'relief', at: d,
      loops: [frame, ...holes], scores: back ? [] : scores[k], place, normal: [normal[0], normal[1], 0],
    })
  }
  return { mode: 'relief', mmPerUnit, thick, layerStep: reach / n, pieces }
}

// Cut sheet: every piece laid flat in rows, in millimetres. Cut lines red,
// scored motif blue, labels engraved (blue text).
export function slicesSVG(result, { sheetMm = null } = {}) {
  const k = result.mmPerUnit
  const gap = 6
  const boxes = result.pieces.map(pc => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const l of pc.loops) for (const [u, v] of l) { x0 = Math.min(x0, u); y0 = Math.min(y0, v); x1 = Math.max(x1, u); y1 = Math.max(y1, v) }
    return { pc, x0, y0, w: (x1 - x0) * k, h: (y1 - y0) * k }
  })
  const width = sheetMm ?? Math.max(600, ...boxes.map(b => b.w + 2 * gap))
  // Shelf packing, tallest first.
  const order = [...boxes].sort((a, b) => b.h - a.h)
  let x = gap, y = gap, rowH = 0
  for (const b of order) {
    if (x + b.w + gap > width && x > gap) { x = gap; y += rowH + gap; rowH = 0 }
    b.ox = x; b.oy = y
    x += b.w + gap; rowH = Math.max(rowH, b.h)
  }
  const height = y + rowH + gap
  const f = n => n.toFixed(3)
  const out = []
  for (const b of boxes) {
    // Ribs are drawn with height up (flip v); layers as seen from above.
    const flip = b.pc.axis !== 'z'
    const ty = flip ? (v => b.oy + b.h - (v - b.y0) * k) : (v => b.oy + (v - b.y0) * k)
    const tx = u => b.ox + (u - b.x0) * k
    const d = l => 'M ' + l.map(([u, v]) => `${f(tx(u))},${f(ty(v))}`).join(' L ') + ' Z'
    out.push(`  <g id="piece-${b.pc.label}">`)
    out.push(`    <path d="${b.pc.loops.map(d).join(' ')}" fill="none" stroke="#e00" stroke-width="0.1"/>`)
    if (b.pc.scores.length) {
      out.push(`    <path d="${b.pc.scores.map(([a, c]) => `M ${f(tx(a[0]))},${f(ty(a[1]))} L ${f(tx(c[0]))},${f(ty(c[1]))}`).join(' ')}" fill="none" stroke="#00e" stroke-width="0.1"/>`)
    }
    const lx = b.ox + b.w / 2
    const ly = b.pc.axis === 'z' ? b.oy + b.h / 2 : b.oy + b.h * 0.3
    out.push(`    <text x="${f(lx)}" y="${f(ly)}" font-size="3" text-anchor="middle" fill="#00e" font-family="sans-serif">${b.pc.label}</text>`)
    out.push('  </g>')
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(width)}mm" height="${f(height)}mm" viewBox="0 0 ${f(width)} ${f(height)}">
${out.join('\n')}
</svg>
`
}
