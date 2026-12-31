// Adapters: every existing tiling and motif wrapped as a typed converter,
// without touching its internals.
//
//   tiling generators      none    → Tiles
//   Hankin / Rosette       Tiles   → Strands
//   Celtic                 Tiles   → Strands
//   Edge arcs              Tiles   → Strands
//   tile edges             Tiles   → Strands   (the "motif off" centrelines)
//   arrange                Strands → Faces     (centre faces, or gap faces)
//   facesToTiles           Faces   → Tiles     (recursion)
//
// Motif options travel as one object instead of the 20 positional arguments
// of getHankinSegments / drawHankin / getStarPolygons.

import { getHankinSegments, getStarPolygons, drawHankin } from '../hankin.js'
import { getCelticPolylines, getCelticRegions } from '../celtic.js'
import { getEdgeTruchetGeometry } from '../edgeTruchet.js'
import { facesFromSegments, segmentsFromPolylines, cleanFace, signedArea } from '../geom/index.js'
import { makeTiles, makeStrands, makeFaces, insetFaces, sampleBezier } from './types.js'
import { strapRuns, bandFaces } from '../bands.js'

// ── Options ─────────────────────────────────────────────────────────────────

// Parquet (spatially varying θ). direction 'none' keeps θ constant.
export const PARQUET_NONE = Object.freeze({
  direction: 'none', thetaMin: null, thetaMax: null, fn: 'wave-ltr', time: 0, speed: 1,
  linearAngle: 0, centerX: 0, centerY: 0, ellipseAngle: 0, ellipseMajorScale: 1, ellipseMinorScale: 1,
})

export const HANKIN_DEFAULTS = Object.freeze({
  theta: Math.PI / 4, delta: 0, thick: false, overlap: false, overlapGap: 0.05, bandWidth: 0.2,
  skip: 0, parquet: PARQUET_NONE, thetaBySides: null, center: false, rosetteQ: null,
})

function withDefaults(o) {
  const h = { ...HANKIN_DEFAULTS, ...o }
  const p = { ...PARQUET_NONE, ...(o?.parquet ?? {}) }
  if (p.thetaMin == null) p.thetaMin = h.theta
  if (p.thetaMax == null) p.thetaMax = h.theta
  h.parquet = p
  return h
}

// Positional arguments after `shapes` for getHankinSegments.
export function hankinArgs(o) {
  const h = withDefaults(o), p = h.parquet
  return [h.theta, h.delta, h.thick, h.overlap, h.overlapGap, h.bandWidth,
    p.direction, p.thetaMin, p.thetaMax, p.fn, p.time, p.speed,
    p.linearAngle, p.centerX, p.centerY, p.ellipseAngle, p.ellipseMajorScale, p.ellipseMinorScale,
    h.skip, { thetaBySides: h.thetaBySides, center: h.center, rosetteQ: h.rosetteQ }]
}

export function hankinSegments(shapes, o) {
  return getHankinSegments(shapes, ...hankinArgs(o))
}

export function starPolygons(shapes, o) {
  const h = withDefaults(o), p = h.parquet
  return getStarPolygons(shapes, h.theta, h.delta, p.direction, p.thetaMin, p.thetaMax, p.fn, p.time, p.speed,
    p.linearAngle, p.centerX, p.centerY, p.ellipseAngle, p.ellipseMajorScale, p.ellipseMinorScale,
    h.skip, { thetaBySides: h.thetaBySides, center: h.center, rosetteQ: h.rosetteQ })
}

export function drawHankinMotif(ctx, shapes, o, debug = false) {
  const [theta, delta, ...rest] = hankinArgs(o)
  return drawHankin(ctx, shapes, theta, delta, debug, ...rest)
}

// Flat options for the Celtic functions, from a Hankin-style options object
// (theta + parquet) plus the Celtic fields.
export function celticOptions(o) {
  const h = withDefaults(o), p = h.parquet
  return {
    theta: h.theta, ribbon: o.ribbon ?? true, width: o.width ?? 0.18, tension: o.tension ?? 0.66,
    gap: o.gap ?? 0.04, breaks: o.breaks ?? new Set(),
    parquetDirection: p.direction, thetaMin: p.thetaMin, thetaMax: p.thetaMax, parquetFunction: p.fn,
    time: p.time, speed: p.speed, linearAngle: p.linearAngle, centerX: p.centerX, centerY: p.centerY,
    ellipseAngle: p.ellipseAngle, ellipseMajorScale: p.ellipseMajorScale, ellipseMinorScale: p.ellipseMinorScale,
  }
}

// ── Tiles → Strands ─────────────────────────────────────────────────────────

export function hankinStrands(tiles, o) {
  const h = withDefaults(o)
  const { underSegs, overSegs, centerSegs } = hankinSegments(tiles.shapes, h)
  const strands = makeStrands({
    under: underSegs, over: overSegs, center: centerSegs,
    halfWidth: h.thick ? h.bandWidth * tiles.refLen / 2 : 0,
    source: h.rosetteQ != null ? 'rosette' : 'hankin', refLen: tiles.refLen,
    centreline: () => {
      if (!h.thick) return [...underSegs, ...overSegs]
      const t = hankinSegments(tiles.shapes, { ...h, thick: false, overlap: false, overlapGap: 0, center: false })
      return [...t.underSegs, ...t.overSegs]
    },
    cutLines: () => {
      if (!h.thick) return strands.centrelines
      const t = hankinSegments(tiles.shapes, { ...h, overlap: true, overlapGap: 0, center: false })
      return [...t.underSegs, ...t.overSegs]
    },
    // The lacería centrelines are the band spines: cut where a band passes
    // under, ending on the over band's outline.
    bands: () => {
      const hw = h.bandWidth * tiles.refLen / 2
      const segs = centerSegs?.length ? centerSegs : hankinSegments(tiles.shapes, { ...h, center: true }).centerSegs
      return { spines: strapRuns(segs, tiles.refLen * 1e-3), stopAt: hw }
    },
  })
  return strands
}

export function celticStrands(tiles, o) {
  const opts = celticOptions(o)
  const s = makeStrands({
    polylines: getCelticPolylines(tiles.shapes, opts),
    halfWidth: opts.ribbon ? opts.width * tiles.refLen / 2 : 0,
    source: 'celtic', refLen: tiles.refLen,
    centreline: () => getCelticPolylines(tiles.shapes, { ...opts, ribbon: false, gap: 0 }),
    cutLines: () => getCelticPolylines(tiles.shapes, { ...opts, gap: 0 }),
    // Line mode trims the centreline at gap·L from the over strand's
    // centreline: widen it by the half-width so it stops on the over ribbon.
    bands: () => {
      const g = opts.width / 2 + opts.gap
      return {
        spines: getCelticPolylines(tiles.shapes, { ...opts, ribbon: false, gap: g }),
        stopAt: g * tiles.refLen,
      }
    },
  })
  s.regions = () => getCelticRegions(tiles.shapes, opts)
  return s
}

// o: { k, seed, style, width, weave } as getEdgeTruchetGeometry takes it.
export function edgeArcStrands(tiles, o) {
  const beziers = [], polylines = [], dots = []
  for (const g of getEdgeTruchetGeometry(tiles.shapes, o)) {
    beziers.push(...g.beziers)
    polylines.push(...g.polys)
    dots.push(...g.dots)
  }
  const k = o.k ?? 1
  const spacing = tiles.refLen / (k + 1)
  return makeStrands({
    beziers, polylines, dots,
    halfWidth: o.style === 'ribbon' ? (o.width ?? 0.5) * spacing / 2 : 0,
    // Ribbon centrelines, cut where they pass under (the weave hides an
    // under strand within the over ribbon's half-width plus 0.06 spacing).
    bands: () => {
      const spines = []
      for (const g of getEdgeTruchetGeometry(tiles.shapes, { ...o, bandCentre: true })) spines.push(...g.polys)
      return { spines, stopAt: ((o.width ?? 0.5) / 2 + 0.06) * spacing }
    },
    source: 'edge', refLen: tiles.refLen,
    // Ribbons: both outlines, woven with zero gap. Lines: the centrelines.
    cutLines: () => {
      if (o.style !== 'ribbon') return null
      const out = []
      for (const g of getEdgeTruchetGeometry(tiles.shapes, { ...o, weaveGap: 0 })) {
        for (const B of g.beziers) out.push(sampleBezier(B))
        out.push(...g.polys)
      }
      return out
    },
    centreline: () => {
      const out = []
      for (const g of getEdgeTruchetGeometry(tiles.shapes, { ...o, style: 'line', centerline: true })) {
        for (const B of g.beziers) out.push(sampleBezier(B))
        out.push(...g.polys)
      }
      return out
    },
  })
}

// The tile outlines as strands (what cut paper uses when the motif is off).
export function tileEdgeStrands(tiles) {
  const polylines = []
  for (const shape of tiles.shapes) {
    const v = shape[0]
    if (!v || v.length < 3) continue
    for (let i = 0; i < v.length; i++) polylines.push([v[i], v[(i + 1) % v.length]])
  }
  return makeStrands({ polylines, source: 'tiles', refLen: tiles.refLen })
}

// ── Strands → Faces ─────────────────────────────────────────────────────────

// Faces of the strand centrelines, closed off by the patch outline.
//   mode 'centre': faces between centrelines; edge-to-edge, so a motif in
//                  them continues across faces (and runs under the strands).
//   mode 'gap':    centre faces inset by the strands' half-width plus
//                  margin·refLen; the space strictly between strands.
//   mode 'band':   the faces inside the bands (bands.js), one per band
//                  piece, each carrying its spine. Empty for thin strands.
export function arrange(strands, { boundary = [], mode = 'gap', margin = 0, eps = null } = {}) {
  const refLen = strands.refLen ?? 1
  const e = eps ?? refLen * 1e-4
  if (mode === 'band') {
    // Strands of varying width bring their band faces ready made.
    const { spines, stopAt, faces } = strands.bandSpines
    if (faces) return makeFaces(faces, { refLen, kind: 'band' })
    return makeFaces(bandFaces(spines, strands.halfWidth, { eps: refLen * 1e-3, stopAt }), { refLen, kind: 'band' })
  }
  const segs = segmentsFromPolylines([...strands.centrelines, ...boundary], e)
  const faces = makeFaces(facesFromSegments(segs, e), { refLen })
  if (mode !== 'gap') {
    // Centre faces run on under the bands. Fills that must stay in the open
    // part (Knotwork) read how far in that starts: the same line as Gaps.
    if (strands.halfWidth > 0) faces.clear = strands.halfWidth + margin * refLen
    return faces
  }
  const d = strands.halfWidth + margin * refLen
  // Strands that curl need more than a plain inset (Nouveau).
  if (strands.gapContours) {
    const open = strands.gapContours(faces.faces, d).map(pts => ({ pts, area: signedArea(pts) }))
    return { ...makeFaces(open, { refLen }), kind: 'gap', inset: d }
  }
  const inset = insetFaces(faces, strands.halfWidth + margin * refLen, e)
  // How far the faces sit inside the strand centrelines: fills cut from them
  // (Arabesque cut paper) grow back by this much to bridge the bands.
  inset.inset = strands.halfWidth + margin * refLen
  return inset
}

// ── Faces → Tiles ───────────────────────────────────────────────────────────

// Each face becomes a tile: spikes and flat corners removed, meta
// { face: true, cls, depth }. Widths stay in the root's unit (refLen), so a
// motif in the faces draws bands as wide as the layer above.
export function facesToTiles(faces, { refLen = faces.refLen, depth = (faces.depth ?? 0) + 1, eps = null } = {}) {
  const e = eps ?? refLen * 1e-4
  const shapes = []
  for (const f of faces.faces) {
    const pts = cleanFace(f.pts, e)
    if (pts) shapes.push([pts, { face: true, cls: f.cls, depth, ...(f.spine ? { band: true } : {}), ...(faces.clear ? { clear: faces.clear } : {}), ...(faces.inset ? { inset: faces.inset } : {}) }])
  }
  return makeTiles(shapes, { refLen, depth })
}

export { makeTiles }
