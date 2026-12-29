// The built-in layers: today's features registered with the engine. Their
// paint reproduces the legacy draw path call for call, so the Layers render
// path is pixel-identical to Legacy (the snapshot suite checks both).

import { createRegistry, objId } from './engine.js'
import { makeTiles } from './types.js'
import {
  hankinStrands, starPolygons, celticStrands, celticOptions, edgeArcStrands, tileEdgeStrands,
  arrange, facesToTiles,
} from './adapters.js'
import { strokeOp, fillOp, segPath, polyline, loop } from './paint.js'
import { getEdgeTruchetRegions } from '../edgeTruchet.js'
import { edgeKey, randomCelticBreaks } from '../celtic.js'
import {
  buildCutRegion, boundaryEdges, FRAME_RATIOS, patchInradius, framePolygon,
  insetConvex, clipToConvex, closedPolyline,
} from '../cutPaper.js'
import { clipToPolygon, signedArea } from '../geom/index.js'
import { insetShape } from '../ornament/reshape.js'
import { tilingViewColors, tileFill, CELTIC_REGION_COLORS } from '../palette.js'
import { subtile } from '../subtile.js'
import { EMBELLISH_LAYERS } from './embellish.js'
import { kuficLayer } from './kuficLayer.js'
import { surfaceLayer } from './surface.js'
import { pointsLayer } from './points.js'
import { stampLayer } from './stamp.js'
import { selectLayer } from './select.js'
import { growLayer } from './grow.js'
import { frameLayer, reshapeLayer, strokeLayer } from './shapers.js'
import { knotLayer } from './knotLayer.js'

const STRAND = 'rgba(255,255,255,0.85)'
const LACERIA = 'rgba(255,196,80,0.95)'
const strandStyle = { color: STRAND, screenWidth: 1.5, exportColor: '#000' }
const isFn = p => p.parquet?.direction === 'fn'
// Stack-panel layers may recolour their strands; the default stack never sets
// these, so its paint is unchanged.
const strandStyleFor = p => (p.color || p.lineWidth)
  ? { ...strandStyle, color: p.color ?? STRAND, screenWidth: p.lineWidth ?? 1.5 }
  : strandStyle

const tilePolys = shapes => shapes.filter(s => s[0]?.length >= 3).map(s => s[0])

// ── Tiles ───────────────────────────────────────────────────────────────────

// Root of every stack: a tiling's shapes. params: { shapes, refLen?, view }
// view 'tiling' paints the coloured tiles (the Tiling view).
export const tilesLayer = {
  id: 'tiles', input: 'none', output: 'tiles',
  key: p => `${p.shapes ? `#${objId(p.shapes)}` : ''}|${p.refLen ?? ''}|${p.view ?? ''}|${p.screen ?? ''}|${p.zoom ?? ''}`,
  // reach: half the shorter side of the screen as the graph opens, for Frame.
  run: (_, p) => Object.assign(makeTiles(p.shapes, { refLen: p.refLen ?? null }), { reach: p.screen ? p.screen / 2 / (p.zoom || 1) : Infinity }),
  paint: (tiles, p) => (p.view === 'tiling' ? paintTiles(tiles) : []),
}

function paintTiles(tiles) {
  const paths = []
  for (const [v, meta] of tiles.shapes) {
    if (!v || v.length < 3) continue
    const [fill, stroke] = tilingViewColors(v, meta)
    paths.push({ pts: v, closed: true, fill, stroke })
  }
  return [{ kind: 'fillStroke', paths, style: { screenWidth: 1 } }]
}

// A vocabulary laid over the tiles (subtile.js). params: { fold, spacing,
// cut, variant, view }. Its tiles are a tiling of their own: widths are
// measured in their edges, not the guide's. Where the vocabulary doesn't fit,
// the guide passes through unchanged and `problem` says why.
export const subtileLayer = {
  id: 'subtile', input: 'tiles', output: 'tiles',
  run(tiles, p) {
    const { shapes, problem } = subtile(tiles.shapes, {
      fold: p.fold, spacing: p.spacing, cut: p.cut, variant: (p.variant ?? 1) - 1,
    })
    if (problem) return Object.create(tiles, { problem: { value: problem, enumerable: true } })
    return makeTiles(shapes, { depth: tiles.depth })
  },
  paint: (tiles, p) => (p.view === 'tiling' && !tiles.problem ? paintTiles(tiles) : []),
}

// Faint tile outlines and dashed midpoint (ambo) polygons.
export const guidesLayer = {
  id: 'guides', input: 'tiles', output: 'paint',
  run: tiles => tiles,
  paint(tiles, p) {
    const ops = []
    const polys = tilePolys(tiles.shapes)
    if (p.outline) {
      ops.push(strokeOp(polys.map(pts => loop(pts)), { color: 'rgba(255,255,255,0.1)', screenWidth: 1 },
        { separate: true, screenOnly: true }))
    }
    if (p.ambo) {
      const mids = polys.map(v => v.map((a, i) => {
        const b = v[(i + 1) % v.length]
        return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      }))
      ops.push(strokeOp(mids.map(pts => loop(pts)), { color: 'rgba(120,200,255,0.45)', screenWidth: 1, dash: [4, 3] },
        { screenOnly: true }))
    }
    return ops
  },
}

// ── Motifs ──────────────────────────────────────────────────────────────────

// Hankin / Rosette. params: Hankin options (adapters.js) + starFill.
export const hankinLayer = {
  id: 'hankin', input: 'tiles', output: 'strands',
  volatile: isFn,
  run(tiles, p) {
    const s = hankinStrands(tiles, p)
    s.tiles = tiles
    return s
  },
  paint(s, p) {
    const ops = []
    if (p.starFill) {
      for (const { loops, shape } of starPolygons(s.tiles.shapes, p)) {
        ops.push(fillOp(loops.map(pts => loop(pts)), { color: tileFill(shape, 0.5) }, { group: 'fills' }))
      }
    }
    const st = strandStyleFor(p)
    ops.push(strokeOp(s.under.map(segPath), st, { separate: true, group: 'under' }))
    ops.push(strokeOp(s.over.map(segPath), st, { separate: true, group: 'over' }))
    if (s.center.length) {
      ops.push(strokeOp(s.center.map(segPath), { ...strandStyleFor(p), color: LACERIA, exportColor: '#c8962a' },
        { group: 'centre', svgSeparate: true }))
    }
    return ops
  },
}

// Celtic knot. params: celtic options (theta, parquet, ribbon, width, …,
// breaks) + regionFill + breakMarks; or, instead of breaks, breakProb,
// breakSymmetric and breakSeed for random ones (the graph node).
export const celticLayer = {
  id: 'celtic', input: 'tiles', output: 'strands',
  volatile: isFn,
  run(tiles, p) {
    const breaks = p.breakProb > 0 ? randomCelticBreaks(tiles.shapes, p.breakProb, p.breakSymmetric, p.breakSeed) : p.breaks
    const s = celticStrands(tiles, { ...p, breaks })
    s.tiles = tiles
    return s
  },
  paint(s, p) {
    const ops = []
    const shapes = s.tiles.shapes
    if (p.regionFill) {
      const centres = s.regions().flatMap(r => r.loops)
      ops.push(fillOp([...tilePolys(shapes), ...centres].map(pts => loop(pts)), { color: CELTIC_REGION_COLORS[1], rule: 'evenodd' }, { group: 'fills' }))
      ops.push(fillOp(centres.map(pts => loop(pts)), { color: CELTIC_REGION_COLORS[0] }, { group: 'fills' }))
    }
    const breaks = celticOptions(p).breaks
    if (p.breakMarks && breaks.size > 0) {
      const marks = []
      for (const v of tilePolys(shapes)) {
        for (let i = 0; i < v.length; i++) {
          const a = v[i], b = v[(i + 1) % v.length]
          if (breaks.has(edgeKey(a, b))) marks.push(polyline([a, b]))
        }
      }
      ops.push(strokeOp(marks, { color: 'rgba(255,210,60,0.35)', screenWidth: 1.5 }, { screenOnly: true }))
    }
    ops.push(strokeOp(s.polylines.filter(pl => pl.length >= 2).map(polyline),
      { ...strandStyleFor(p), cap: 'round', join: 'round' }, { group: 'motif', svgSeparate: true }))
    return ops
  },
}

// Edge-arc Truchet. params: { k, seed, style, width, weave, regionFill, rev }
// (rev: bumped when a tile's variant changes, which the params can't see).
export const edgeArcsLayer = {
  id: 'edge', input: 'tiles', output: 'strands',
  run(tiles, p) {
    const s = edgeArcStrands(tiles, p)
    s.tiles = tiles
    return s
  },
  paint(s, p) {
    const ops = []
    if (p.regionFill) {
      for (const { verts, base, loops } of getEdgeTruchetRegions(s.tiles.shapes, p)) {
        ops.push(fillOp([verts, ...loops].map(pts => loop(pts)), { color: CELTIC_REGION_COLORS[base], rule: 'evenodd' }, { group: 'fills' }))
        if (loops.length) ops.push(fillOp(loops.map(pts => loop(pts)), { color: CELTIC_REGION_COLORS[1 - base], rule: 'evenodd' }, { group: 'fills' }))
      }
    }
    const style = { ...strandStyleFor(p), cap: 'round', join: 'round' }
    ops.push(strokeOp([...s.beziers.map(bez => ({ bez })), ...s.polylines.map(polyline)], style,
      { group: 'motif', svgSeparate: true }))
    if (s.dots.length) ops.push(fillOp(s.dots.map(circle => ({ circle })), { ...style, exportColor: '#000' }, { group: 'motif' }))
    return ops
  },
}

// The tile outlines as strands: what cut paper cuts when the motif is off.
export const tileEdgesLayer = {
  id: 'tile-edges', input: 'tiles', output: 'strands',
  run: tileEdgeStrands,
}

// ── Faces and recursion ─────────────────────────────────────────────────────

// params: { mode: 'gap' | 'centre' | 'band', margin }
export const arrangeLayer = {
  id: 'arrange', input: 'strands', output: 'faces',
  // Self-contained strands (Celtic, Knotwork) never reach the patch outline, so it
  // would only add a face covering everything.
  run: (s, p) => arrange(s, { boundary: s.selfContained ? [] : s.tiles?.boundary ?? [], mode: p.mode ?? 'gap', margin: p.margin ?? 0 }),
}

export const facesToTilesLayer = {
  id: 'faces-to-tiles', input: 'faces', output: 'tiles',
  run: f => facesToTiles(f),
}

// Picks one of a value's extra outputs by name (see engine.js). params: { port }
export const portLayer = {
  id: 'port', input: ['tiles', 'strands', 'faces', 'points'], output: 'same',
  run(v, p) {
    const port = v.ports?.[p.port]
    if (!port) throw new Error(`no output called "${p.port}"`)
    return port()
  },
}

// Faces filled by shape class, like zellij tilework. Paints under the strand
// layers (z −1) so it can sit after the motif in the stack.
// params: { opacity, palette: 'zellij' | 'mono' }
export const FACE_PALETTES = {
  zellij: [[72, 149, 239], [255, 195, 40], [67, 210, 163], [220, 70, 60], [167, 86, 255], [255, 140, 50], [240, 240, 240]],
  mono: [[255, 255, 255], [180, 180, 200], [120, 120, 150], [80, 80, 110]],
}
export const faceFillLayer = {
  id: 'face-fill', input: 'faces', output: 'paint', z: -1,
  run: f => f,
  paint(f, p) {
    const pal = FACE_PALETTES[p.palette] ?? FACE_PALETTES.zellij
    const a = p.opacity ?? 0.35
    const byCls = new Map()
    for (const face of f.faces) {
      if (!byCls.has(face.cls)) byCls.set(face.cls, [])
      byCls.get(face.cls).push(loop(face.pts, face.hole))
    }
    return [...byCls].sort((x, y) => x[0] - y[0]).map(([cls, paths]) => {
      const [r, g, b] = pal[cls % pal.length]
      return fillOp(paths, { color: `rgba(${r},${g},${b},${a})` }, { group: 'fills' })
    })
  },
}

// Face outlines as a guide (screen only).
export const faceOutlineLayer = {
  id: 'face-outline', input: 'faces', output: 'paint',
  run: f => f,
  paint: (f, p) => [strokeOp(f.faces.map(face => loop(face.pts, face.hole)),
    { color: p.color ?? 'rgba(120,200,255,0.45)', screenWidth: 1 }, { screenOnly: true })],
}

// ── Cut paper ───────────────────────────────────────────────────────────────

// The strands as one solid region (see cutPaper.js). params: { width, frame }.
// Strands made from a Frame node's Inside are framed by that node instead
// (its outline and border width; ctx.clip.border), which replaces the frame
// settings here.
export const cutPaperLayer = {
  id: 'cut-paper', input: 'strands', output: 'region',
  run(s, p, ctx) {
    // Kufic: the ink is the paper (tile outlines minus the corridors).
    if (s.cutRegion) return s.cutRegion()
    const shapes = s.tiles.shapes
    const R = s.tiles.refLen
    const half = p.width * (s.cutUnit ?? R) / 2
    let lines = [...s.cutLines]
    const border = ctx?.clip?.border
    if (border) {
      // The paper frame is the Frame node's border: a line placed so the cut
      // band reaches from the outline in to the opening, never thinner than
      // a strand.
      const grow = Math.max(border.width, 2 * half) - half
      const line = insetShape(border.outer, grow, R * 1e-3).sort((a, b) => signedArea(b) - signedArea(a))[0]
      if (line) {
        lines = [...clipToPolygon(lines, line), closedPolyline(line)]
        // The paper reaches past the opening, out to the frame's outline.
        return Object.assign(buildCutRegion(lines, half, { eps: R * 1e-4, outerHalfWidth: grow }), { clip: null })
      }
    }
    const frame = p.frame
    const grow = Math.max(frame.width * R, 2 * half) - half
    let outerHalfWidth = null
    if (frame.shape === 'outline') {
      lines.push(...boundaryEdges(shapes))
      outerHalfWidth = grow
    } else if (frame.shape === 'rect' || frame.shape === 'circle') {
      const outer = framePolygon(frame.shape, {
        ratio: FRAME_RATIOS[frame.ratio] ?? 1, portrait: frame.portrait, size: frame.size,
        inradius: patchInradius(shapes),
      })
      const line = insetConvex(outer, grow)
      lines = [...clipToConvex(lines, line), closedPolyline(line)]
      outerHalfWidth = grow
    }
    return buildCutRegion(lines, half, { eps: R * 1e-4, outerHalfWidth })
  },
  paint: contours => [fillOp(contours.map(pts => loop(pts)), { color: '#f2ead8', exportColor: '#000' }, { group: 'cut-region' })],
}

export const BUILTIN_LAYERS = [
  tilesLayer, subtileLayer, guidesLayer, hankinLayer, celticLayer, edgeArcsLayer, kuficLayer, knotLayer, tileEdgesLayer,
  arrangeLayer, facesToTilesLayer, portLayer, faceFillLayer, faceOutlineLayer, cutPaperLayer,
  ...EMBELLISH_LAYERS, surfaceLayer, pointsLayer, stampLayer, selectLayer, reshapeLayer, strokeLayer, frameLayer, growLayer,
]

export function builtinRegistry() {
  return createRegistry(BUILTIN_LAYERS)
}
