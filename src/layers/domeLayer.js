// Dome projection as an engine layer (see ../dome.js for the geometry).
//
// Input is Strands, which carry the tiles they were built on, so a Dome node
// takes any motif's Strands, or a tiling's Edges for the bare tiles. It lifts
// the tiles into a vault of small domes and draws the motif on them, depth
// sorted, as one paint op. Output is Paint only.
//
// It sits above other paint (z 1). The flat motif it reads is best hidden
// (presets do); Cover flat paints a dark ground over the patch instead.

import { domeScene, domeField, DOME_DEFAULTS } from '../dome.js'
import { domeSlices, slicesSVG } from '../domeSlices.js'
import { patchInradius } from '../cutPaper.js'
import { tileColors } from '../palette.js'

const SURFACES = {
  stone: { rgb: () => [226, 214, 190], line: 'rgba(92,58,28,0.95)' },
  plaster: { rgb: () => [238, 236, 230], line: 'rgba(200,140,40,1)' },
  gilt: { rgb: () => [214, 170, 82], line: 'rgba(70,40,8,0.95)' },
  tiles: {
    rgb: t => {
      const m = tileColors(t.v, t.meta)[1].match(/[\d.]+/g)
      return m ? [+m[0], +m[1], +m[2]] : [200, 200, 255]
    },
    line: 'rgba(255,255,255,0.9)',
  },
}
export const DOME_BACKDROP = '#0c0d16'

const BEZ_STEPS = 24
function bezPts(B) {
  const out = []
  for (let i = 0; i <= BEZ_STEPS; i++) {
    const t = i / BEZ_STEPS, u = 1 - t
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
    out.push([a * B[0][0] + b * B[1][0] + c * B[2][0] + d * B[3][0], a * B[0][1] + b * B[1][1] + c * B[2][1] + d * B[3][1]])
  }
  return out
}

// The lines a strands value draws, as polylines in plan coordinates.
export function strandLines(s) {
  return [
    ...s.under, ...s.over, ...s.center,
    ...s.polylines.filter(pl => pl.length >= 2),
    ...s.beziers.map(bezPts),
  ]
}

const rgbStr = ([r, g, b], k = 1) => `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`

// params: DOME_DEFAULTS (angles in radians) + surface, color, lineWidth,
// backdrop, and the paper slices: paper ('off' | 'z' | 'x' | 'y' | 'xy'),
// count, paperMm, domeMm.
export function domePaint(v, p) {
  const s = v.strands
  const tiles = s.tiles
  const surf = SURFACES[p.surface] ?? SURFACES.stone
  const line = p.color ?? surf.line
  const lw = p.lineWidth ?? 1.5
  const ops = []
  if (p.backdrop) ops.push(backdrop(tiles.shapes))
  if (v.slices) {
    ops.push(...slicePaint(v.field, v.slices, line, lw))
    return ops
  }
  const scene = domeScene({
    shapes: tiles.shapes, edges: tiles.edges, inradius: patchInradius(tiles.shapes),
    lines: strandLines(s), refLen: tiles.refLen, colourOf: surf.rgb,
  }, { ...DOME_DEFAULTS, ...p })
  const paths = []
  for (const pr of scene.prims) {
    const c = rgbStr(pr.rgb, pr.shade)
    // The stroke in the fill colour closes the hairline seams between quads.
    paths.push({ pts: pr.pts, closed: true, fill: c, stroke: c, screenWidth: 0.6 })
    if (pr.lines) paths.push(...pr.lines.map(pts => ({ pts, closed: false, stroke: line, screenWidth: lw })))
  }
  ops.push({ kind: 'fillStroke', paths, style: { screenWidth: 0.6, cap: 'round' }, group: 'dome' })
  return ops
}

function backdrop(shapes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [v] of shapes) for (const [x, y] of v ?? []) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
  }
  if (!Number.isFinite(x0)) return null
  const m = Math.max(x1 - x0, y1 - y0)
  return {
    kind: 'fill', paths: [{ pts: [[x0 - m, y0 - m], [x1 + m, y0 - m], [x1 + m, y1 + m], [x0 - m, y1 + m]], closed: true }],
    style: { color: DOME_BACKDROP, exportColor: '#fff' }, group: 'dome-backdrop',
  }
}

const PAPER = [242, 234, 216]
const EDGE = 'rgba(120,96,60,0.9)'

// The slices standing in the dome, depth sorted. Layers are flat rings or
// discs; ribs are cut into strips between the crossing ribs (xy), so the
// painter's order holds where they cross.
function slicePaint(field, res, line, lw) {
  const cam = field.cam
  const L = cam.light
  const items = []
  const proj = P => cam.project(P[0], P[1], P[2])
  const shadeFor = n => {
    const [nx, ny] = cam.rot(n[0], n[1])
    const nn = [nx, ny, n[2]]
    const sgn = cam.viewDir(nn) < 0 ? -1 : 1
    return 0.62 + 0.38 * Math.max(0, sgn * (nn[0] * L[0] + nn[1] * L[1] + nn[2] * L[2]))
  }
  for (const pc of res.pieces) {
    if (pc.axis === 'z' || pc.axis === 'relief') {
      const S = pc.loops.map(l => l.map(([u, w]) => proj(pc.place(u, w))))
      const depth = proj(pc.place(0, 0))[2]
      const scores = pc.scores.map(([a, b]) => [proj(pc.place(...a)), proj(pc.place(...b))])
      const odd = parseInt(pc.label.slice(1), 10) % 2
      items.push({ depth, loops: S, shade: shadeFor(pc.normal ?? [0, 0, 1]) * (odd ? 0.97 : 1), scores })
    } else {
      const n = pc.axis === 'x' ? [1, 0, 0] : [0, 1, 0]
      const shade = shadeFor(n)
      const cuts = pc.cuts
      const run = pc.run
      const u0 = run[0][0], u1 = run.at(-1)[0]
      const edges = [u0, ...cuts.filter(c => c > u0 && c < u1), u1]
      for (let k = 0; k + 1 < edges.length; k++) {
        const a = edges[k], b = edges[k + 1]
        const top = run.filter(([u]) => u >= a - 1e-9 && u <= b + 1e-9)
        if (top.length < 2) continue
        const poly = [[a, 0], [b, 0], ...[...top].reverse()].map(([u, w]) => proj(pc.place(u, w)))
        const depth = poly.reduce((t, q) => t + q[2], 0) / poly.length
        items.push({ depth, loops: [poly], shade, scores: [] })
      }
    }
  }
  items.sort((x, y) => x.depth - y.depth)
  const ops = []
  for (const it of items) {
    const loops = it.loops.map(l => ({ pts: l.map(q => [q[0], q[1]]), closed: true }))
    ops.push({ kind: 'fill', paths: loops, style: { color: rgbStr(PAPER, it.shade), rule: 'evenodd', exportColor: rgbStr(PAPER, it.shade) }, group: 'dome' })
    ops.push({ kind: 'stroke', paths: loops, style: { color: EDGE, screenWidth: 0.8, join: 'round' }, group: 'dome' })
    if (it.scores.length) {
      ops.push({ kind: 'stroke', paths: it.scores.map(([a, b]) => ({ pts: [[a[0], a[1]], [b[0], b[1]]], closed: false })),
        style: { color: line, screenWidth: lw * 0.7, cap: 'round' }, group: 'dome' })
    }
  }
  return ops
}

export function domeValue(s, p) {
  const v = { strands: s, field: null, slices: null }
  if (p.paper && p.paper !== 'off') {
    const tiles = s.tiles
    v.field = domeField({ shapes: tiles.shapes, edges: tiles.edges, inradius: patchInradius(tiles.shapes), refLen: tiles.refLen },
      { ...DOME_DEFAULTS, ...p })
    v.slices = domeSlices(v.field, p, strandLines(s))
  }
  return v
}

// The cut sheet for a dome node's value (null when slices are off).
export const domeSlicesSVG = v => (v?.slices?.pieces.length ? slicesSVG(v.slices) : null)

export const domeLayer = {
  id: 'dome', input: 'strands', output: 'paint', z: 1,
  run: (s, p) => domeValue(s, p),
  paint: (v, p) => domePaint(v, p).filter(Boolean),
}
