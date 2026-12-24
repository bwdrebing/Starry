// Paint: the renderer-neutral output of a layer stack, and the renderers that
// draw it.
//
// An op is
//   { kind: 'stroke' | 'fill' | 'fillStroke', paths, separate, style, group, screenOnly }
// or { kind: 'relief', … } (surface.js): carved shapes that the app lights as one
// picture (relief/view.js). These renderers draw them flat.
// paths: [{ pts, closed, hole? } | { bez: [P, C1, C2, Q] } | { circle: [x, y, r] }]
//   (fillStroke paths carry their own { fill, stroke } colours; no stroke
//   colour fills only)
// separate: begin a new path (and fill / stroke) for each entry. Translucent
//   strokes that overlap look different drawn one by one, so a motif that has
//   always been drawn that way keeps it.
// style: { color, screenWidth (px, divided by the view scale) or width
//   (world units, e.g. Kufic corridors), cap, join, miterLimit, dash (px),
//   rule: 'nonzero' | 'evenodd', exportColor }
// clip: closed paths the op is clipped to (nonzero), e.g. Kufic corridors
//   kept inside each tile's frame.
// frame: closed paths set by the engine when the op's layer reads from a
//   clipped value (see engine.js); applied on top of clip.
// z: optional paint order for this op alone (see engine.js), so one layer can
//   put its ground under other layers' fills and its outlines over them.
// group: SVG group id for export (e.g. 'fills', 'under', 'over', 'centre').
// screenOnly: guides and marks that the SVG export leaves out.
// svgSeparate: one <path> per entry in the SVG (pen plotters), even where the
//   canvas strokes them as one path.

import { flatRelief } from '../relief/flat.js'

const flat = ops => ops.flatMap(op => (op.kind === 'relief' ? flatRelief(op) : [op]))

export function strokeOp(paths, style, extra = {}) { return { kind: 'stroke', paths, style, ...extra } }
export function fillOp(paths, style, extra = {}) { return { kind: 'fill', paths, style, ...extra } }

export const segPath = ([a, b]) => ({ pts: [a, b], closed: false })
export const polyline = pts => ({ pts, closed: false })
export const loop = (pts, hole) => ({ pts, closed: true, ...(hole ? { hole } : {}) })

// ── Canvas ──────────────────────────────────────────────────────────────────

function tracePath(ctx, p) {
  if (p.bez) {
    const [P, C1, C2, Q] = p.bez
    ctx.moveTo(P[0], P[1])
    ctx.bezierCurveTo(C1[0], C1[1], C2[0], C2[1], Q[0], Q[1])
  } else if (p.circle) {
    const [x, y, r] = p.circle
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, Math.PI * 2)
  } else {
    const pts = p.pts
    if (!pts || pts.length === 0) return
    ctx.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
    if (p.closed) ctx.closePath()
    if (p.hole) tracePath(ctx, { pts: p.hole, closed: true })
  }
}

function applyStyle(ctx, s, scale) {
  if (s.color) { ctx.strokeStyle = s.color; ctx.fillStyle = s.color }
  ctx.lineWidth = s.width ?? (s.screenWidth ?? 1) / scale
  ctx.lineCap = s.cap ?? 'butt'
  ctx.lineJoin = s.join ?? 'miter'
  if (s.miterLimit) ctx.miterLimit = s.miterLimit
  ctx.setLineDash(s.dash ? s.dash.map(d => d / scale) : [])
}

// Draws paint ops in order. `scale` is the view zoom, so screen widths stay
// constant while zooming.
export function renderCanvas(ctx, ops, scale) {
  for (const op of flat(ops)) {
    const s = op.style ?? {}
    ctx.save()
    applyStyle(ctx, s, scale)
    for (const clip of [op.frame, op.clip]) {
      if (!clip) continue
      ctx.beginPath()
      for (const p of clip) tracePath(ctx, p)
      ctx.clip()
    }
    const rule = s.rule ?? 'nonzero'
    if (op.kind === 'fillStroke') {
      for (const p of op.paths) {
        ctx.beginPath(); tracePath(ctx, p)
        ctx.fillStyle = p.fill; ctx.fill()
        if (p.stroke) { ctx.strokeStyle = p.stroke; ctx.stroke() }
      }
    } else if (op.separate) {
      for (const p of op.paths) {
        ctx.beginPath(); tracePath(ctx, p)
        if (op.kind === 'fill') ctx.fill(rule); else ctx.stroke()
      }
    } else {
      ctx.beginPath()
      for (const p of op.paths) tracePath(ctx, p)
      if (op.kind === 'fill') ctx.fill(rule); else ctx.stroke()
    }
    ctx.restore()
  }
}

// ── SVG ─────────────────────────────────────────────────────────────────────

const f = n => n.toFixed(3)

export function pathData(p) {
  if (p.bez) {
    const [P, C1, C2, Q] = p.bez
    return `M ${f(P[0])},${f(P[1])} C ${f(C1[0])},${f(C1[1])} ${f(C2[0])},${f(C2[1])} ${f(Q[0])},${f(Q[1])}`
  }
  if (p.circle) {
    const [x, y, r] = p.circle
    return `M ${f(x + r)},${f(y)} A ${f(r)},${f(r)} 0 1 0 ${f(x - r)},${f(y)} A ${f(r)},${f(r)} 0 1 0 ${f(x + r)},${f(y)} Z`
  }
  const pts = p.pts ?? []
  if (!pts.length) return ''
  return 'M ' + pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' L ') + (p.closed ? ' Z' : '')
    + (p.hole ? ' ' + pathData({ pts: p.hole, closed: true }) : '')
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// SVG elements for paint ops (screen-only ops left out). Consecutive ops with
// the same group share one <g id="…">. Strokes use exportColor (default
// black) so the file prints on white.
export function renderSVG(ops, scale) {
  const out = []
  let open = null
  let clips = 0
  for (const op of flat(ops)) {
    if (op.screenOnly) continue
    const g = op.group ?? null
    if (g !== open) {
      if (open) out.push('  </g>')
      if (g) out.push(`  <g id="${esc(g)}">`)
      open = g
    }
    const s = op.style ?? {}
    const rule = ` fill-rule="${s.rule === 'evenodd' ? 'evenodd' : 'nonzero'}"`
    const split = op.separate || op.svgSeparate
    const width = s.width ?? (s.screenWidth ?? 1) / scale
    let clipEnds = 0
    for (const clip of [op.frame, op.clip]) {
      if (!clip) continue
      const id = `clip-${++clips}`
      out.push(`    <clipPath id="${id}"><path d="${clip.map(pathData).join(' ')}"/></clipPath>`)
      out.push(`    <g clip-path="url(#${id})">`)
      clipEnds++
    }
    if (op.kind === 'fill') {
      const color = esc(s.exportColor ?? s.color ?? '#000')
      const ds = split ? op.paths.map(pathData) : [op.paths.map(pathData).join(' ')]
      for (const d of ds) out.push(`    <path d="${d}" fill="${color}" stroke="none"${rule}/>`)
    } else if (op.kind === 'fillStroke') {
      for (const p of op.paths) {
        out.push(p.stroke
          ? `    <path d="${pathData(p)}" fill="${esc(p.fill)}" stroke="${esc(p.stroke)}" stroke-width="${f(width)}"/>`
          : `    <path d="${pathData(p)}" fill="${esc(p.fill)}" stroke="none"/>`)
      }
    } else {
      const color = esc(s.exportColor ?? '#000')
      const attrs = `fill="none" stroke="${color}" stroke-width="${f(width)}"` +
        (s.cap && s.cap !== 'butt' ? ` stroke-linecap="${s.cap}"` : '') +
        (s.join && s.join !== 'miter' ? ` stroke-linejoin="${s.join}"` : '') +
        (s.miterLimit ? ` stroke-miterlimit="${s.miterLimit}"` : '')
      const ds = split ? op.paths.map(pathData) : [op.paths.map(pathData).join(' ')]
      for (const d of ds) out.push(`    <path d="${d}" ${attrs}/>`)
    }
    for (; clipEnds > 0; clipEnds--) out.push('    </g>')
  }
  if (open) out.push('  </g>')
  return out.join('\n')
}
