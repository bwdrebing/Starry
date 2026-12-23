// Paint: the renderer-neutral output of a layer stack, and the renderers that
// draw it.
//
// An op is
//   { kind: 'stroke' | 'fill' | 'fillStroke', paths, separate, style, group, screenOnly }
// paths: [{ pts, closed } | { bez: [P, C1, C2, Q] } | { circle: [x, y, r] }]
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
// group: SVG group id for export (e.g. 'fills', 'under', 'over', 'centre').
// screenOnly: guides and marks that the SVG export leaves out.
// svgSeparate: one <path> per entry in the SVG (pen plotters), even where the
//   canvas strokes them as one path.
//
// A stamp op draws the same geometry at many offsets (islimi grows once per
// translation class of faces): { kind: 'stamp', stamps: [{ layers, at }],
// style, group } with layers [{ paths, fill?, stroke?, rule? }] in local
// coordinates and at [[dx, dy], …]. The canvas builds one Path2D per layer
// with every copy once (cached on the layer object), so a redraw never walks
// millions of points in JavaScript; the SVG writes every copy.

export function strokeOp(paths, style, extra = {}) { return { kind: 'stroke', paths, style, ...extra } }
export function fillOp(paths, style, extra = {}) { return { kind: 'fill', paths, style, ...extra } }

export const segPath = ([a, b]) => ({ pts: [a, b], closed: false })
export const polyline = pts => ({ pts, closed: false })
export const loop = pts => ({ pts, closed: true })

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
// One Path2D per stamp layer holding every copy (addPath with a translation),
// built once and cached on the layer object: a redraw is one fill / stroke
// per layer, however many faces share it.
const stampPaths = new WeakMap()
function stampPath(layer, at) {
  let p = stampPaths.get(layer)
  if (!p) {
    const one = new Path2D()
    for (const q of layer.paths) tracePath(one, q)
    p = new Path2D()
    for (const [dx, dy] of at) p.addPath(one, new DOMMatrix([1, 0, 0, 1, dx, dy]))
    stampPaths.set(layer, p)
  }
  return p
}

function renderStamp(ctx, op) {
  for (const { layers, at } of op.stamps) {
    for (const L of layers) {
      const path = stampPath(L, at)
      if (L.fill) { ctx.fillStyle = L.fill; ctx.fill(path, L.rule ?? 'nonzero') }
      if (L.stroke) { ctx.strokeStyle = L.stroke; ctx.stroke(path) }
    }
  }
}

export function renderCanvas(ctx, ops, scale) {
  for (const op of ops) {
    const s = op.style ?? {}
    ctx.save()
    applyStyle(ctx, s, scale)
    if (op.clip) {
      ctx.beginPath()
      for (const p of op.clip) tracePath(ctx, p)
      ctx.clip()
    }
    const rule = s.rule ?? 'nonzero'
    if (op.kind === 'stamp') {
      renderStamp(ctx, op)
    } else if (op.kind === 'fillStroke') {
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
}

function shiftPath(p, dx, dy) {
  if (p.bez) return { bez: p.bez.map(([x, y]) => [x + dx, y + dy]) }
  if (p.circle) return { circle: [p.circle[0] + dx, p.circle[1] + dy, p.circle[2]] }
  return { pts: (p.pts ?? []).map(([x, y]) => [x + dx, y + dy]), closed: p.closed }
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// SVG elements for paint ops (screen-only ops left out). Consecutive ops with
// the same group share one <g id="…">. Strokes use exportColor (default
// black) so the file prints on white.
export function renderSVG(ops, scale) {
  const out = []
  let open = null
  let clips = 0
  for (const op of ops) {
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
    let clipEnd = null
    if (op.clip) {
      const id = `clip-${++clips}`
      out.push(`    <clipPath id="${id}"><path d="${op.clip.map(pathData).join(' ')}"/></clipPath>`)
      out.push(`    <g clip-path="url(#${id})">`)
      clipEnd = '    </g>'
    }
    if (op.kind === 'stamp') {
      const sw = f(width)
      const cap = s.cap && s.cap !== 'butt' ? ` stroke-linecap="${s.cap}"` : ''
      const join = s.join && s.join !== 'miter' ? ` stroke-linejoin="${s.join}"` : ''
      // One <path> per layer per colour class, every copy in its d.
      for (const { layers, at } of op.stamps) {
        for (const L of layers) {
          const d = at.map(([dx, dy]) => L.paths.map(p => pathData(shiftPath(p, dx, dy))).join(' ')).join(' ')
          const fill = L.fill ? esc(L.fill) : 'none'
          const stroke = L.stroke ? `stroke="${esc(L.stroke)}" stroke-width="${sw}"${cap}${join}` : 'stroke="none"'
          out.push(`    <path d="${d}" fill="${fill}" ${stroke}/>`)
        }
      }
    } else if (op.kind === 'fill') {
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
    if (clipEnd) out.push(clipEnd)
  }
  if (open) out.push('  </g>')
  return out.join('\n')
}
