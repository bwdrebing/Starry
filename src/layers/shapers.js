// Reshape, Stroke and Frame: make shapes out of shapes, lines and tilings.

import { dist, offsetLoop, pointInPolygon, signedArea } from '../geom/index.js'
import { patchInradius } from '../cutPaper.js'
import { acanthus } from '../ornament/acanthus.js'
import { borderCells, frameOutline } from '../ornament/frames.js'
import { insetShape, roundShape } from '../ornament/reshape.js'
import { along, heading, middleOf, polar, turnBy } from '../ornament/path.js'
import { itemsOf } from './items.js'
import { linesOf, PREVIEW_Z } from './points.js'
import { makeFaces, makeStrands, makeTiles } from './types.js'
import { tileEdgeStrands } from './adapters.js'
import { loop, strokeOp } from './paint.js'

const preview = faces => [strokeOp(faces.slice(0, 5000).map(f => loop(f.pts, f.hole)),
  { color: 'rgba(63,209,160,0.8)', screenWidth: 1.2 }, { screenOnly: true, z: PREVIEW_Z })]

const face = pts => ({ pts, area: Math.abs(signedArea(pts)), p: middleOf(pts) })

// ── Reshape ─────────────────────────────────────────────────────────────────

// params: { inset, round, copies, step, smallest }; lengths in reference
// lengths. Copies nest, outermost first, so each paints over the last.
export const reshapeLayer = {
  id: 'reshape', input: ['tiles', 'faces'], output: 'faces',
  run(v, p) {
    const R = v.refLen, out = []
    // Borders have a hole and no simple inside.
    const items = itemsOf(v).filter(i => !i.hole)
    for (let k = 0; k < p.copies; k++) {
      for (const it of items) {
        for (const pts of insetShape(it.pts, (p.inset + k * p.step) * R, R * 2e-3)) {
          const f = face(roundShape(pts, p.round * R))
          if (Math.sqrt(f.area) >= p.smallest * R) out.push(f)
        }
      }
    }
    return makeFaces(out, { refLen: R, depth: v.depth, kind: 'reshape' })
  },
  paint: (v, p) => (p.preview ? preview(v.faces) : []),
}

// ── Stroke ──────────────────────────────────────────────────────────────────

export const STROKE_PROFILES = [['even', 'Even'], ['taper', 'Taper'], ['swell', 'Swell'], ['acanthus', 'Acanthus']]
const WIDTH = {
  even: () => 1,
  taper: (u, thin) => 1 - (1 - thin) * u,
  swell: (u, thin) => thin + (1 - thin) * Math.sin(Math.PI * u) ** 1.5,
}
const FORK = 0.64            // a branch is this much thinner than its parent

// A line as an outline: width(u) across at the fraction u of its length.
export function strokeOutline(line, width, step) {
  const L = along(line), n = Math.max(2, Math.ceil(L.length / step))   // ends and middle at least
  // Even samples, plus the line's own corners so bends stay sharp.
  const at = new Set(Array.from({ length: n + 1 }, (_, i) => L.length * i / n))
  let s = 0
  for (let i = 1; i + 1 < line.length; i++) {
    s += dist(line[i - 1], line[i])
    if (Math.abs(turnBy(heading(line[i - 1], line[i]), heading(line[i], line[i + 1]))) > 0.3) at.add(s)
  }
  const pts = [...at].sort((a, b) => a - b).map(d => ({ ...L.at(d), u: d / L.length })).filter((q, i, l) => !i || dist(q.p, l[i - 1].p) > step * 1e-3)
  const left = [], right = []
  pts.forEach((q, i) => {
    const before = pts[Math.max(0, i - 1)].p, after = pts[Math.min(pts.length - 1, i + 1)].p
    const a = i ? heading(before, q.p) : heading(q.p, after)
    const t = i && i < pts.length - 1 ? turnBy(a, heading(q.p, after)) : 0
    const h = width(q.u) / 2 / Math.max(0.5, Math.cos(t / 2)), side = a + t / 2 + Math.PI / 2
    left.push(polar(q.p, side, h))
    right.push(polar(q.p, side, -h))
  })
  return [...left, ...right.reverse()]
}

// params: { profile, width, thin }. Acanthus gives each line leaves as well,
// width across at the widest, with the grooves in them as Lines.
export const strokeLayer = {
  id: 'stroke', input: 'strands', output: 'faces',
  run(v, p) {
    const R = v.refLen, out = [], lines = []
    linesOf(v).forEach((line, i) => {
      if (along(line).length < R * 1e-3) return
      const depth = v.depths?.[i]
      let w = p.width * R * (depth != null ? FORK ** depth : 1), profile = p.profile
      if (profile === 'acanthus') {
        const leaf = acanthus(line, w, v.insides?.[i])
        for (const pts of leaf.shapes) out.push(face(signedArea(pts) < 0 ? pts.reverse() : pts))
        lines.push(...leaf.lines)
        profile = 'taper'
        w = leaf.stem
      }
      const shape = u => Math.max(R * 1e-3, w * WIDTH[profile](depth != null ? u * 0.5 : u, p.thin))
      let pts = strokeOutline(line, shape, R * 0.03)
      if (signedArea(pts) < 0) pts = pts.reverse()
      out.push({ ...face(pts), spine: line, halfWidth: w / 2, p: line[line.length >> 1] })
    })
    return Object.assign(makeFaces(out, { refLen: R, kind: 'stroke' }), { ports: { lines: () => makeStrands({ polylines: lines, refLen: R }) } })
  },
  paint: (v, p) => (p.preview ? preview(v.faces) : []),
}

// ── Frame ───────────────────────────────────────────────────────────────────

export const FRAME_SHAPES = [
  ['circle', 'Circle'], ['oval', 'Oval'], ['rect', 'Rectangle'], ['polygon', 'Polygon'], ['arch', 'Gothic arch'], ['steps', 'Steps'],
]

// Whether segments ab and cd cross.
function cross(a, b, c, d) {
  const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}

function touches(pts, outline) {
  if (pts.some(q => pointInPolygon(q, outline)) || outline.some(q => pointInPolygon(q, pts))) return true
  return pts.some((a, i) => outline.some((c, j) =>
    cross(a, pts[(i + 1) % pts.length], c, outline[(j + 1) % outline.length])))
}

// params: { shape, size, ratio, portrait (rect / oval), sides, pointUp
// (polygon), aspect (arch / steps), steps, width }. size is a share of what fits
// the screen as the graph opens, and the patch. The tiles keep their own outlines; the clip does the cutting.
export const frameLayer = {
  id: 'frame', input: 'tiles', output: 'tiles',
  run(tiles, p, ctx) {
    const R = tiles.refLen, half = Math.min(patchInradius(tiles.shapes), ctx?.root?.reach ?? Infinity)
    const outer = frameOutline(p.shape, half * p.size, p)
    // A border too wide for the opening is made narrower.
    let width = Math.min(p.width * R, half * p.size), inner
    const by = d => insetShape(outer, d, R * 1e-3).sort((a, b) => signedArea(b) - signedArea(a))[0]
    while (!(inner = by(width))) width *= 0.8
    const middle = by(width / 2)
    const out = makeTiles(tiles.shapes.filter(s => s[0]?.length >= 3 && touches(s[0], inner)), { refLen: R, depth: tiles.depth })
    // The opening clips everything read from Inside. border rides along with
    // it so cut paper further down can use this frame as its paper frame.
    out.clip = Object.assign([loop(inner)], { border: { outer, inner, width } })
    out.ports = {
      edges: () => tileEdgeStrands(out),
      // left / right: the spine's side lines (inner, outer), so a bevel can
      // shade the border as a ridge and band patterns run along it.
      border: () => {
        const close = l => [...l, l[0]]
        return Object.assign(makeFaces([{
          ...face(outer), p: [0, 0], hole: [...inner].reverse(), spine: close(middle), halfWidth: width / 2,
          left: close(offsetLoop(middle, width / 2)), right: close(offsetLoop(middle, -width / 2)),
        }], { refLen: R, kind: 'frame' }), { clip: null })
      },
      // The border as a row of tiles, about Cells border widths long, so a
      // motif or embellishment can run round the frame. Clipped to the band.
      cells: () => {
        const cells = borderCells(outer, inner, middle, width * (p.cells ?? 1), width)
        const t = makeTiles(cells.map(c => [c, { frame: true }]), { depth: tiles.depth + 1 })
        t.clip = [loop(outer, [...inner].reverse())]
        return t
      },
    }
    return out
  },
  paint: (v, p) => (p.preview ? preview(v.ports.border().faces).map(op => ({ ...op, frame: null })) : []),
}
