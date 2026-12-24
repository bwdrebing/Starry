// Geometry types that flow between layers.
//
//   Tiles    polygons + meta (today's `shapes` array), a reference length,
//            a depth and, for derived tilings, parent links
//   Strands  motif output: centreline segments / polylines / Béziers, already
//            woven (under / over / centre lists as the motif returns them)
//   Faces    closed loops of a strand arrangement
//   Points   places on the others, with a heading and a size (points.js)
//   Paint    ordered fill and stroke operations for a renderer
//
// Each value is a plain object tagged with `type`. Anything expensive to
// derive (edge maps, centrelines, gap faces) is a memoised getter, so a layer
// only pays for what it reads.

import { referenceEdgeLength, setReferenceEdgeLength } from '../hankin.js'
import { signedArea, centroid, cleanFace } from '../geom/index.js'
import { insetShape } from '../ornament/reshape.js'

function memo(obj, name, fn) {
  let done = false, value
  Object.defineProperty(obj, name, {
    enumerable: true,
    get() {
      if (!done) { value = fn(); done = true }
      return value
    },
  })
}

const edgeKeyOf = (a, b, q) => {
  const mx = Math.round((a[0] + b[0]) / 2 / q), my = Math.round((a[1] + b[1]) / 2 / q)
  return `${mx},${my}`
}

// ── Tiles ───────────────────────────────────────────────────────────────────

// shapes: [[vertices, meta], …] as every tiling generator returns them.
// refLen: the length unit for widths and gaps. Defaults to the mean edge
// length; a derived tiling passes its root's, so bands keep one width at
// every depth. It is registered with referenceEdgeLength, so the existing
// motif code picks it up unchanged.
export function makeTiles(shapes, { refLen = null, depth = 0, parentIds = null } = {}) {
  if (refLen != null) setReferenceEdgeLength(shapes, refLen)
  const tiles = { type: 'tiles', shapes, depth, parentIds }
  memo(tiles, 'refLen', () => referenceEdgeLength(shapes))
  // Edge map: midpoint key → { a, b, tiles: [index, …] }. Edges with one tile
  // are on the patch boundary.
  memo(tiles, 'edges', () => {
    const q = tiles.refLen * 1e-3
    const map = new Map()
    shapes.forEach((shape, t) => {
      const v = shape[0]
      if (!v || v.length < 3) return
      for (let i = 0; i < v.length; i++) {
        const a = v[i], b = v[(i + 1) % v.length]
        const k = edgeKeyOf(a, b, q)
        const e = map.get(k)
        if (e) e.tiles.push(t)
        else map.set(k, { a, b, tiles: [t] })
      }
    })
    return map
  })
  memo(tiles, 'boundary', () => {
    const out = []
    for (const e of tiles.edges.values()) if (e.tiles.length === 1) out.push([e.a, e.b])
    return out
  })
  return tiles
}

// ── Strands ─────────────────────────────────────────────────────────────────

const BEZIER_STEPS = 24

function sampleBezier(B, steps = BEZIER_STEPS) {
  const pts = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
    pts.push([a * B[0][0] + b * B[1][0] + c * B[2][0] + d * B[3][0],
              a * B[0][1] + b * B[1][1] + c * B[2][1] + d * B[3][1]])
  }
  return pts
}

// under / over / center: segment lists [[a, b], …] (Hankin's shape).
// polylines: [[x, y], …] lists. beziers: cubic control-point quadruples.
// halfWidth: strand half-width in world units (0 for thin lines).
// centreline: optional thin, un-gapped version of the same strands; the
// arrangement uses it to find faces, so gaps cut by the weave never open a
// face. An array, or a function computing it on first use. Falls back to
// everything the value holds.
// depths: for lines that branch, how many forks each polyline is from the root.
// insides: the shape each polyline grew in, for what is made from it to stay in.
// cutLines: optional function returning the lines cut paper cuts (above).
// bands: optional function returning { spines, stopAt } for band faces (see
// bands.js): the band centrelines as drawn after the weave (cut short under
// other bands) and how far such a cut end sits from the over band's
// centreline. Thin strands have no bands.
export function makeStrands({
  under = [], over = [], center = [], polylines = [], beziers = [], dots = [],
  halfWidth = 0, source = null, centreline = null, refLen = null, bands = null, cutLines = null, depths = null, insides = null,
} = {}) {
  const strands = { type: 'strands', under, over, center, polylines, beziers, dots, halfWidth, source, refLen, depths, insides }
  memo(strands, 'centrelines', () => {
    if (typeof centreline === 'function') return centreline()
    if (centreline) return centreline
    return [...under, ...over, ...polylines, ...beziers.map(B => sampleBezier(B))]
  })
  // What cut paper cuts: the centrelines for thin strands; for banded ones
  // both boundary lines of every band, woven with zero gap (an under band's
  // lines stop on the over band's outline, so the paper joins there).
  memo(strands, 'cutLines', () => (cutLines?.() ?? strands.centrelines))
  memo(strands, 'bandSpines', () => {
    if (!(halfWidth > 0) || !bands) return { spines: [], stopAt: halfWidth }
    return bands()
  })
  return strands
}

// ── Faces ───────────────────────────────────────────────────────────────────

// faces: [{ pts, area }] with positive signed area (as facesFromSegments
// returns them). Each face gets `cls`, a key shared by congruent faces (corner
// count + quantised area), and classes are numbered by decreasing area.
// Extra fields on a face are kept: band faces carry { spine, halfWidth,
// left, right } (bands.js), and a frame's border { hole }, a loop wound the
// other way. kind: 'centre' | 'gap' | 'band'.
export function makeFaces(faces, { refLen = 1, depth = 0, kind = 'centre' } = {}) {
  const q = refLen * refLen * 1e-3
  const keyed = faces.map(f => ({ ...f, key: `${f.pts.length}:${Math.round(f.area / q)}` }))
  const firstArea = new Map()
  for (const f of keyed) if (!firstArea.has(f.key)) firstArea.set(f.key, f.area)
  const byArea = [...firstArea].sort((a, b) => b[1] - a[1])
  const clsOf = new Map(byArea.map(([k], i) => [k, i]))
  const list = keyed.map(({ key, ...f }) => ({ ...f, cls: clsOf.get(key) }))
  return { type: 'faces', faces: list, refLen, depth, kind }
}

// Faces inset by d (e.g. the bounding strands' half-width plus a margin):
// the space strictly between strands. Faces that collapse are dropped.
export function insetFaces(faces, d, eps = 1e-3) {
  const out = []
  for (const f of faces.faces) {
    const clean = cleanFace(f.pts, eps)
    if (!clean) continue
    // A face with a narrow waist comes apart into several.
    for (const pts of insetShape(clean, d, eps)) out.push({ pts, area: signedArea(pts), cls: f.cls })
  }
  return { ...faces, faces: out, kind: 'gap' }
}

// ── Paint ───────────────────────────────────────────────────────────────────

// ops: [{ kind: 'fill' | 'stroke', paths: [[x, y], …][], closed, style, z }]
// style: { color, width (world units) or screenWidth (pixels), rule,
// cap, join, dash }. Renderers draw ops in ascending z, stable.
export function makePaint(ops = []) {
  return { type: 'paint', ops }
}

export { sampleBezier, centroid }
