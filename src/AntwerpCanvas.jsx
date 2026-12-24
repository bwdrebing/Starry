import { useEffect, useRef, useCallback, forwardRef, useImperativeHandle } from 'react'
import toShapes from './antwerp'
import { pointInPolygon } from './geom/index.js'
import { createEngine } from './layers/engine.js'
import { builtinRegistry } from './layers/builtin.js'
import { buildDefaultStack } from './layers/defaultStack.js'
import { renderCanvas, renderSVG } from './layers/paint.js'
import { createReliefView, isRelief, reliefImage, sceneOf } from './relief/view.js'
import { groundColor } from './relief/flat.js'
import { PALETTE, DEFAULT_COLOR, MULTIGRID_COLORS, GIRIH_COLORS, SUBGRID_COLORS, CELTIC_REGION_COLORS, tileFill } from './palette.js'
import { drawHankin, getHankinSegments, getStarPolygons, referenceEdgeLength } from './hankin'
import { drawCeltic, getCelticPaths, getCelticPolylines, getCelticRegions, nearestEdge, randomCelticBreaks, edgeKey } from './celtic'
import { buildCutRegion, boundaryEdges, tileEdges, contoursToPath, fillContours,
         FRAME_RATIOS, patchInradius, framePolygon, insetConvex, clipToConvex, closedPolyline } from './cutPaper'
import { wantsRosette, leeClassicTheta } from './rosette'
import { generateMultigrid } from './penrose'
import { generateGirih } from './girih'
import { getSubgrid } from './subtile'
import { generateDualTiling, DUAL_PREFIX } from './dual'
import { generateSubdivision, SUB_COLORS } from './subdivide'
import { drawKufic, getKuficSVG, getKuficCutContours, kuficInkFor } from './kufic'
import { drawKnot, getKnotSVG, getKnotCutLines, knotCellSize } from './knotFill'
import { drawEdgeTruchet, getEdgeTruchetSVG, getEdgeTruchetGeometry, getEdgeTruchetRegions, bumpEdgeTruchetVariant } from './edgeTruchet'
import { generateTruchetTiling, drawTruchetShapes, getTruchetPaths, VERTEX_COLORS,
         subdivideTruchetShapes, canMergeTruchetShapes, mergeTruchetShapes } from './truchet'
import { generateSquareTruchetTiling, drawSquareTruchetShapes, getSquareTruchetPaths,
         subdivideSquareTruchetShapes, canMergeSquareTruchetShapes, mergeSquareTruchetShapes } from './squareTruchet'

// Cut-paper frame: shape 'none' | 'outline' (patch outline) | 'rect' | 'circle';
// width = total frame thickness (fraction of reference edge length);
// ratio = FRAME_RATIOS key; size = fraction of the largest frame the patch covers.
const DEFAULT_CUT_FRAME = { shape: 'outline', width: 0.1, ratio: '5:4', portrait: true, size: 0.9 }
function polyPath(ctx, pts) {
  ctx.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
  ctx.closePath()
}

function loopsToSVG(loops) {
  const f = n => n.toFixed(3)
  return loops.map(pts => 'M ' + pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' L ') + ' Z').join(' ')
}

function touchDist(touches) {
  const dx = touches[0].clientX - touches[1].clientX
  const dy = touches[0].clientY - touches[1].clientY
  return Math.sqrt(dx * dx + dy * dy)
}

function touchCenter(touches) {
  return {
    x: (touches[0].clientX + touches[1].clientX) / 2,
    y: (touches[0].clientY + touches[1].clientY) / 2,
  }
}

function fmt(n) { return n.toFixed(4) }
function segPath([p1, p2]) { return `M ${fmt(p1[0])},${fmt(p1[1])} L ${fmt(p2[0])},${fmt(p2[1])}` }

function downloadSVG(svg) {
  download(new Blob([svg], { type: 'image/svg+xml' }), 'starry-pattern.svg')
}

function download(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

const AntwerpCanvas = forwardRef(function AntwerpCanvas({ configuration, shapeSize = 48, mode = 'tiling', theta = Math.PI / 4, delta = 0, debug = false, thick = false, overlap = false, overlapGap = 0.05, bandWidth = 0.2, showMotif = true, parquetDirection = 'none', thetaMin = Math.PI / 4, thetaMax = Math.PI / 4, radius = 1, parquetFunction = 'wave-ltr', animSpeed = 1, onTileClick = null, selectedTileIdx = -1, linearAngle = 0, centerX = 0, centerY = 0, ellipseAngle = 0, ellipseMajorScale = 1, ellipseMinorScale = 1, onParquetParamChange = null, skip = 0, truchetSpiral = 0, motifType = 'hankin', celticRibbon = true, celticWidth = 0.18, celticTension = 0.66, celticGap = 0.04, edgePoints = 1, edgeSeed = 1, edgeStyle = 'line', edgeWidth = 0.5, edgeWeave = false, subDepth = 2, starFill = false, laceria = false, hideTiling = false, showAmbo = false, thetaBySides = null, regionFill = false, onSideCounts = null, rosetteQ = 1, cutPaper = false, cutWidth = 0.1, cutFrame = DEFAULT_CUT_FRAME, engine = 'legacy', customStack = null, onStackError = null, onStackNotes = null, viewShiftY = 0, kuficCells = 5, kuficFrame = true, kuficSymmetric = false, kuficStraight = 0.8, kuficSeed = 1, kuficVary = false, kuficGlobal = false, kuficInk = 'gold', kuficOutline = 'none', kuficOutlineWidth = 0.5, knotOpts = null, scene = null, startZoom = 1 }, ref) {
  const canvasRef = useRef(null)
  const allShapesRef = useRef([])
  const shapesRef = useRef([])
  // The canvas in CSS pixels. Its bitmap is that size too, except while a
  // relief picture is on it, when it follows the screen's pixel ratio.
  const startZoomRef = useRef(startZoom)
  const sizeRef = useRef({ W: 600, H: 500 })
  const transformRef = useRef({ x: 0, y: 0, scale: 1 })
  // Vertical offset of the view centre in CSS px (negative = up), so the
  // pattern stays centred in the part of the canvas the drawer doesn't cover.
  // Screen only: SVG export stays centred.
  const viewShiftRef = useRef(viewShiftY)
  const gestureRef = useRef(null)
  const modeRef = useRef(mode)
  const thetaRef = useRef(theta)
  const deltaRef = useRef(delta)
  const debugRef = useRef(debug)
  const thickRef = useRef(thick)
  const overlapRef = useRef(overlap)
  const overlapGapRef = useRef(overlapGap)
  const bandWidthRef = useRef(bandWidth)
  const showMotifRef = useRef(showMotif)
  const parquetDirectionRef = useRef(parquetDirection)
  const thetaMinRef = useRef(thetaMin)
  const thetaMaxRef = useRef(thetaMax)
  const radiusRef = useRef(radius)
  const parquetFunctionRef = useRef(parquetFunction)
  const animSpeedRef = useRef(animSpeed)
  const linearAngleRef = useRef(linearAngle)
  const centerXRef = useRef(centerX)
  const centerYRef = useRef(centerY)
  const ellipseAngleRef = useRef(ellipseAngle)
  const ellipseMajorScaleRef = useRef(ellipseMajorScale)
  const ellipseMinorScaleRef = useRef(ellipseMinorScale)
  const onParquetParamChangeRef = useRef(onParquetParamChange)
  const skipRef = useRef(skip)
  const truchetSpiralRef = useRef(truchetSpiral)
  const motifTypeRef = useRef(motifType)
  const rosetteQRef = useRef(rosetteQ)
  const celticRibbonRef = useRef(celticRibbon)
  const celticWidthRef = useRef(celticWidth)
  const celticTensionRef = useRef(celticTension)
  const celticGapRef = useRef(celticGap)
  // Edge keys (see celtic.js edgeKey) the user has marked as breaklines.
  const celticBreaksRef = useRef(new Set())
  const edgeOptsRef = useRef({ k: edgePoints, seed: edgeSeed, style: edgeStyle, width: edgeWidth, weave: edgeWeave })
  const knotOptsRef = useRef(knotOpts)
  const kuficOptsRef = useRef({ k: kuficCells, frame: kuficFrame, symmetric: kuficSymmetric, straight: kuficStraight, seed: kuficSeed, vary: kuficVary, global: kuficGlobal, ink: kuficInk, outline: kuficOutline, outlineWidth: kuficOutlineWidth })
  const cutPaperRef = useRef(cutPaper)
  const cutWidthRef = useRef(cutWidth)
  const cutFrameRef = useRef(cutFrame)
  // Last cut-paper outline, reused until the shapes or any input changes.
  const cutCacheRef = useRef({ shapes: null, key: '', contours: [] })
  const cutRevRef = useRef(0)   // bumped by edits the key can't see (edge-arc tile variants)
  // Motif-research quick wins: star-only fill, lacería centreline, guide
  // layers, per-side-count θ and two-colour Celtic regions.
  const extrasRef = useRef({ starFill, laceria, hideTiling, showAmbo, thetaBySides, regionFill })
  const onSideCountsRef = useRef(onSideCounts)
  // Render path: 'legacy' (the hand-wired draw below) or 'layers' (the layer
  // engine, src/layers). Both draw the same pixels; the toggle is for A/B
  // comparison while the engine takes over.
  const engineModeRef = useRef(engine)
  const customStackRef = useRef(customStack)   // Layers tab stack, or null
  const onStackErrorRef = useRef(onStackError)
  const stackNotesRef = useRef('{}')
  const onStackNotesRef = useRef(onStackNotes)   // { entry id: why it had nothing to do }
  const stackErrorRef = useRef(null)
  const layerEngineRef = useRef(null)
  if (!layerEngineRef.current) layerEngineRef.current = createEngine(builtinRegistry())
  const boundsRef = useRef({ minX: -200, maxX: 200, minY: -200, maxY: 200, maxR: 200 })
  const isTruchetRef        = useRef(false)
  const selectedTileIdxRef  = useRef(-1)
  const onTileClickRef      = useRef(onTileClick)

  // Filter allShapesRef by radius fraction and write result into shapesRef.
  const applyRadius = useCallback(() => {
    const r = radiusRef.current
    const all = allShapesRef.current
    if (r >= 1) { shapesRef.current = all } else {
      const dists = all.map(shape => {
        const raw = shape[0]
        if (!raw || raw.length < 3) return 0
        const n = raw.length
        const cx = raw.reduce((s, v) => s + v[0], 0) / n
        const cy = raw.reduce((s, v) => s + v[1], 0) / n
        return Math.sqrt(cx * cx + cy * cy)
      })
      const maxDist = Math.max(...dists, 1e-8)
      shapesRef.current = all.filter((_, i) => dists[i] <= r * maxDist)
    }
    // Recompute spatial bounds used for handle positioning.
    let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity, bMaxR = 0
    for (const shape of shapesRef.current) {
      const raw = shape[0]; if (!raw) continue
      for (const [x, y] of raw) {
        if (x < bMinX) bMinX = x; if (x > bMaxX) bMaxX = x
        if (y < bMinY) bMinY = y; if (y > bMaxY) bMaxY = y
        const rr = Math.sqrt(x * x + y * y); if (rr > bMaxR) bMaxR = rr
      }
    }
    if (bMaxR > 0) boundsRef.current = { minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY, maxR: bMaxR }
  }, [])

  // Options for the Celtic motif, read from the current refs.
  const celticOpts = useCallback((time, speed) => ({
    theta: thetaRef.current,
    ribbon: celticRibbonRef.current,
    width: celticWidthRef.current,
    tension: celticTensionRef.current,
    gap: celticGapRef.current,
    breaks: celticBreaksRef.current,
    parquetDirection: parquetDirectionRef.current,
    thetaMin: thetaMinRef.current, thetaMax: thetaMaxRef.current,
    parquetFunction: parquetFunctionRef.current, time, speed,
    linearAngle: linearAngleRef.current, centerX: centerXRef.current, centerY: centerYRef.current,
    ellipseAngle: ellipseAngleRef.current,
    ellipseMajorScale: ellipseMajorScaleRef.current, ellipseMinorScale: ellipseMinorScaleRef.current,
  }), [])

  // Extra Hankin options (per-side θ, lacería centreline).
  const hankinExtra = useCallback(() => {
    const ex = extrasRef.current
    return {
      thetaBySides: ex.thetaBySides,
      center: ex.laceria && thickRef.current && overlapRef.current,
      rosetteQ: motifTypeRef.current === 'rosette' ? rosetteQRef.current : null,
    }
  }, [])

  // Lines of the current motif (or the tile edges when the motif is off), as
  // polylines for the cut-paper outline. Thin motifs give their whole
  // centrelines; banded ones (Hankin Thick, Celtic / Edge-arc ribbons) give
  // both boundary lines of every band, woven with zero gap: an under band's
  // lines stop exactly on the over band's outline, so the paper joins there
  // and the occluded stretch is left out.
  const cutCenterlines = useCallback((time, speed) => {
    const shapes = shapesRef.current
    const lines = []
    if (!showMotifRef.current) {
      lines.push(...tileEdges(shapes))
    } else if (motifTypeRef.current === 'celtic') {
      lines.push(...getCelticPolylines(shapes, { ...celticOpts(time, speed), gap: 0 }))
    } else if (motifTypeRef.current === 'knot') {
      lines.push(...getKnotCutLines(shapes, knotOptsRef.current))
    } else if (motifTypeRef.current === 'edge') {
      for (const g of getEdgeTruchetGeometry(shapes, edgeOptsRef.current.style === 'ribbon'
        ? { ...edgeOptsRef.current, weaveGap: 0 }
        : { ...edgeOptsRef.current, centerline: true })) {
        for (const B of g.beziers) {
          const pts = []
          for (let i = 0; i <= 24; i++) {
            const t = i / 24, u = 1 - t
            const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
            pts.push([a * B[0][0] + b * B[1][0] + c * B[2][0] + d * B[3][0],
                      a * B[0][1] + b * B[1][1] + c * B[2][1] + d * B[3][1]])
          }
          lines.push(pts)
        }
        lines.push(...g.polys)
      }
    } else {
      // Hankin / Rosette: thin centrelines, or with Thick both boundary lines
      // of each band, woven with no extra gap.
      const { underSegs, overSegs } = getHankinSegments(
        shapes, thetaRef.current, deltaRef.current, thickRef.current, thickRef.current, 0, bandWidthRef.current,
        parquetDirectionRef.current, thetaMinRef.current, thetaMaxRef.current,
        parquetFunctionRef.current, time, speed,
        linearAngleRef.current, centerXRef.current, centerYRef.current,
        ellipseAngleRef.current, ellipseMajorScaleRef.current, ellipseMinorScaleRef.current,
        skipRef.current, { ...hankinExtra(), center: false })
      lines.push(...underSegs, ...overSegs)
    }
    return lines
  }, [celticOpts, hankinExtra])

  // Cut-paper outline: contours of the region within cutWidth/2 of every
  // centreline, cached so pan/zoom reuse it.
  const getCutContours = useCallback((time, speed) => {
    const shapes = shapesRef.current
    const animated = parquetDirectionRef.current === 'fn' && showMotifRef.current &&
      motifTypeRef.current !== 'edge'
    const key = JSON.stringify([
      showMotifRef.current, motifTypeRef.current, cutWidthRef.current, cutFrameRef.current,
      thetaRef.current, deltaRef.current, skipRef.current,
      thickRef.current, bandWidthRef.current, celticRibbonRef.current, celticWidthRef.current,
      parquetDirectionRef.current, thetaMinRef.current, thetaMaxRef.current, parquetFunctionRef.current,
      linearAngleRef.current, centerXRef.current, centerYRef.current,
      ellipseAngleRef.current, ellipseMajorScaleRef.current, ellipseMinorScaleRef.current,
      celticTensionRef.current, [...celticBreaksRef.current].sort().join(';'),
      edgeOptsRef.current, kuficOptsRef.current, knotOptsRef.current, hankinExtra().thetaBySides, hankinExtra().rosetteQ, cutRevRef.current, animated ? time * speed : 0,
    ])
    const cache = cutCacheRef.current
    if (cache.shapes === shapes && cache.key === key) return cache.contours
    if (showMotifRef.current && motifTypeRef.current === 'kufic') {
      const contours = getKuficCutContours(shapes, kuficOptsRef.current)
      cutCacheRef.current = { shapes, key, contours }
      return contours
    }
    const R = referenceEdgeLength(shapes)
    // Knotwork ribbons are a fraction of a cell wide: its strand width is
    // measured in cells.
    const unit = showMotifRef.current && motifTypeRef.current === 'knot' ? knotCellSize(shapes, knotOptsRef.current) : R
    const half = cutWidthRef.current * unit / 2
    let lines = cutCenterlines(time, speed)
    // Frame: a line the strands join, whose outside is grown so the band of
    // paper it leaves is the frame thickness (never thinner than a strand).
    const frame = cutFrameRef.current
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
    const contours = buildCutRegion(lines, half, { eps: R * 1e-4, outerHalfWidth })
    cutCacheRef.current = { shapes, key, contours }
    return contours
  }, [cutCenterlines, hankinExtra])

  // The layer stack for the current controls (null where the engine falls
  // back to the legacy path). time: seconds, for the animated parquet mode.
  const currentStack = useCallback((time, isTruchet) => {
    const custom = customStackRef.current
    if (custom && !isTruchet) {
      // The tiling layer reads the current tiling; everything else is as the
      // panel set it.
      return custom.map(e => e.layer === 'tiles'
        ? { ...e, params: { ...e.params, shapes: shapesRef.current, screen: Math.min(sizeRef.current.W, sizeRef.current.H) } }
        : e)
    }
    const ex = extrasRef.current
    return buildDefaultStack({
      shapes: shapesRef.current, mode: modeRef.current, isTruchet, debug: debugRef.current,
      cutPaper: cutPaperRef.current, cutWidth: cutWidthRef.current, cutFrame: cutFrameRef.current,
      showMotif: showMotifRef.current, motifType: motifTypeRef.current,
      theta: thetaRef.current, delta: deltaRef.current, thick: thickRef.current, overlap: overlapRef.current,
      overlapGap: overlapGapRef.current, bandWidth: bandWidthRef.current, skip: skipRef.current,
      parquet: {
        direction: parquetDirectionRef.current, thetaMin: thetaMinRef.current, thetaMax: thetaMaxRef.current,
        fn: parquetFunctionRef.current, time, speed: animSpeedRef.current,
        linearAngle: linearAngleRef.current, centerX: centerXRef.current, centerY: centerYRef.current,
        ellipseAngle: ellipseAngleRef.current, ellipseMajorScale: ellipseMajorScaleRef.current,
        ellipseMinorScale: ellipseMinorScaleRef.current,
      },
      thetaBySides: ex.thetaBySides, laceria: ex.laceria, starFill: ex.starFill, rosetteQ: rosetteQRef.current,
      celtic: {
        ribbon: celticRibbonRef.current, width: celticWidthRef.current,
        tension: celticTensionRef.current, gap: celticGapRef.current,
      },
      breaks: celticBreaksRef.current, regionFill: ex.regionFill,
      edge: edgeOptsRef.current, rev: cutRevRef.current, kufic: kuficOptsRef.current, knot: knotOptsRef.current,
      hideTiling: ex.hideTiling, showAmbo: ex.showAmbo,
    })
  }, [])

  // Lays the relief picture (or, without WebGL2, just its ground colour) onto
  // ctx, whose transform is the view's. Returns the state for data-relief.
  const sceneRef = useRef(sceneOf(scene))
  const reliefViewRef = useRef(null)
  const redrawRef = useRef(null)
  const drawRelief = useCallback((ctx, ops, view, target) => {
    const sc = sceneRef.current
    ctx.save()
    const { a, d } = ctx.getTransform()
    ctx.setTransform(a / view.scale, 0, 0, d / view.scale, 0, 0)
    let state
    if (target) {
      const img = reliefImage(ops, view, sc, target.ratio)
      if (img) ctx.drawImage(img, 0, 0, view.width, view.height)
      state = img ? 'full' : 'flat'
    } else {
      if (!reliefViewRef.current) reliefViewRef.current = createReliefView(() => redrawRef.current?.())
      state = reliefViewRef.current.draw(ctx, ops, view, sc)
    }
    const ground = groundColor(sc)
    if (state === 'flat' && ground) {
      ctx.fillStyle = ground
      ctx.fillRect(0, 0, view.width, view.height)
    }
    ctx.restore()
    return state
  }, [])

  // Draws one frame. target: null for the screen, or { canvas, ratio } to
  // draw the same view into another canvas for export.
  const drawInto = useCallback(target => {
    const canvas = target?.canvas ?? canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const { W, H } = sizeRef.current
    const { x, y, scale } = transformRef.current
    const currentMode = modeRef.current

    const firstMeta = shapesRef.current[0]?.[1]
    const isTruchet = firstMeta?.truchet === true || firstMeta?.squareTruchet === true
    isTruchetRef.current = isTruchet
    const now = performance.now() / 1000
    const layerStack = engineModeRef.current === 'layers' ? currentStack(now, isTruchet) : null

    // A hand-built stack can be incomplete (a layer with nothing to read):
    // draw nothing and report it to the panel.
    let ops = [], err = null
    if (layerStack) {
      try {
        const out = layerEngineRef.current.evaluate(layerStack, { time: now })
        ops = out.ops
        const notes = {}
        for (const r of out.results) if (r.layer === 'subtile' && r.value.problem) notes[r.slot] = r.value.problem
        const key = JSON.stringify(notes)
        if (key !== stackNotesRef.current) {
          stackNotesRef.current = key
          onStackNotesRef.current?.(notes)
        }
      } catch (e) {
        err = e.message
      }
    }
    const relief = ops.filter(isRelief)
    if (!relief.length) delete canvas.dataset.relief
    const ratio = target?.ratio ?? (relief.length ? Math.min(2, window.devicePixelRatio || 1) : 1)
    const bw = Math.round(W * ratio), bh = Math.round(H * ratio)
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw
      canvas.height = bh
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, W, H)

    const view = { width: W, height: H, x: W / 2 + x, y: H / 2 + y + (target ? 0 : viewShiftRef.current), scale }
    ctx.save()
    ctx.translate(view.x, view.y)
    ctx.scale(scale, scale)

    if (isTruchet) {
      // Faint triangle outlines — always visible as a debugging aid
      ctx.strokeStyle = 'rgba(255,255,255,0.15)'
      ctx.lineWidth = 1 / scale
      for (const [pts] of shapesRef.current) {
        if (!pts || pts.length < 3) continue
        ctx.beginPath()
        ctx.moveTo(pts[0][0], pts[0][1])
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
        ctx.closePath()
        ctx.stroke()
      }

      // Highlight selected tile
      const selIdx = selectedTileIdxRef.current
      if (selIdx >= 0) {
        const sel = allShapesRef.current[selIdx]
        if (sel?.[0]?.length >= 3) {
          const sp = sel[0]
          ctx.strokeStyle = 'rgba(255,255,80,0.9)'
          ctx.lineWidth = 2.5 / scale
          ctx.beginPath()
          ctx.moveTo(sp[0][0], sp[0][1])
          for (let i = 1; i < sp.length; i++) ctx.lineTo(sp[i][0], sp[i][1])
          ctx.closePath()
          ctx.stroke()
        }
      }

      if (showMotifRef.current) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'
        ctx.lineWidth = 1.5 / scale
        const spiral = truchetSpiralRef.current
        if (shapesRef.current[0]?.[1]?.squareTruchet) {
          drawSquareTruchetShapes(ctx, shapesRef.current, selectedTileIdxRef.current, spiral)
        } else {
          drawTruchetShapes(ctx, shapesRef.current, selectedTileIdxRef.current, spiral)
        }
      }
    } else if (layerStack) {
      try {
        if (relief.length) {
          // All surfaces are one lit picture, laid down where the first is.
          const i = ops.indexOf(relief[0])
          renderCanvas(ctx, ops.slice(0, i), scale)
          canvas.dataset.relief = drawRelief(ctx, relief, view, target)
          renderCanvas(ctx, canvas.dataset.relief === 'flat' ? ops.slice(i) : ops.slice(i).filter(op => !isRelief(op)), scale)
        } else {
          renderCanvas(ctx, ops, scale)
        }
      } catch (e) {
        err = e.message
      }
      if (err !== stackErrorRef.current) {
        stackErrorRef.current = err
        onStackErrorRef.current?.(err)
      }
    } else if (currentMode === 'tiling') {
      for (const shape of shapesRef.current) {
        const vertices = shape[0]
        const meta     = shape[1]
        if (!vertices || vertices.length < 3) continue
        let [fill, stroke] = PALETTE[vertices.length] ?? DEFAULT_COLOR
        if (meta?.multigrid) [fill, stroke] = MULTIGRID_COLORS[meta.diff - 1] ?? DEFAULT_COLOR
        if (meta?.girih) [fill, stroke] = GIRIH_COLORS[meta.kind] ?? DEFAULT_COLOR
        if (meta?.sub) [fill, stroke] = SUB_COLORS[meta.kind] ?? DEFAULT_COLOR
        if (meta?.subgrid) [fill, stroke] = SUBGRID_COLORS[meta.kind] ?? DEFAULT_COLOR
        ctx.beginPath()
        ctx.moveTo(vertices[0][0], vertices[0][1])
        for (let i = 1; i < vertices.length; i++) ctx.lineTo(vertices[i][0], vertices[i][1])
        ctx.closePath()
        ctx.fillStyle = fill
        ctx.fill()
        ctx.strokeStyle = stroke
        ctx.lineWidth = 1 / scale
        ctx.stroke()
      }
    } else if (cutPaperRef.current) {
      // Cut-paper preview: the strands as one solid sheet.
      ctx.fillStyle = '#f2ead8'
      fillContours(ctx, getCutContours(performance.now() / 1000, animSpeedRef.current))
    } else {
      // Motif mode: faint outlines + Hankin straps
      ctx.lineWidth = 1 / scale

      const ex = extrasRef.current

      // Faint polygon outlines (Guides → Tiling)
      if (!ex.hideTiling) {
        ctx.strokeStyle = 'rgba(255,255,255,0.1)'
        for (const shape of shapesRef.current) {
          const vertices = shape[0]
          if (!vertices || vertices.length < 3) continue
          ctx.beginPath()
          ctx.moveTo(vertices[0][0], vertices[0][1])
          for (let i = 1; i < vertices.length; i++) ctx.lineTo(vertices[i][0], vertices[i][1])
          ctx.closePath()
          ctx.stroke()
        }
      }

      // Ambo guide: joins consecutive edge midpoints in every tile
      if (ex.showAmbo) {
        ctx.save()
        ctx.strokeStyle = 'rgba(120,200,255,0.45)'
        ctx.setLineDash([4 / scale, 3 / scale])
        ctx.beginPath()
        for (const shape of shapesRef.current) {
          const v = shape[0]
          if (!v || v.length < 3) continue
          const mids = v.map((a, i) => {
            const b = v[(i + 1) % v.length]
            return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
          })
          polyPath(ctx, mids)
        }
        ctx.stroke()
        ctx.restore()
      }

      if (showMotifRef.current && motifTypeRef.current === 'celtic' && ex.regionFill) {
        // Vertex faces: fill the whole tile, then paint the tile-centre faces over it.
        ctx.save()
        // Translucent colours: paint the tiles minus the centre faces (even-odd),
        // then the centre faces, so the two never overlap.
        const centres = getCelticRegions(shapesRef.current, celticOpts(performance.now() / 1000, animSpeedRef.current))
        ctx.fillStyle = CELTIC_REGION_COLORS[1]
        ctx.beginPath()
        for (const shape of shapesRef.current) {
          if (shape[0]?.length >= 3) polyPath(ctx, shape[0])
        }
        for (const { loops } of centres) for (const pts of loops) polyPath(ctx, pts)
        ctx.fill('evenodd')
        ctx.fillStyle = CELTIC_REGION_COLORS[0]
        ctx.beginPath()
        for (const { loops } of centres) for (const pts of loops) polyPath(ctx, pts)
        ctx.fill()
        ctx.restore()
      }

      if (showMotifRef.current && motifTypeRef.current === 'hankin' && ex.starFill) {
        ctx.save()
        for (const { loops, shape } of getStarPolygons(shapesRef.current, thetaRef.current, deltaRef.current, parquetDirectionRef.current, thetaMinRef.current, thetaMaxRef.current, parquetFunctionRef.current, performance.now() / 1000, animSpeedRef.current, linearAngleRef.current, centerXRef.current, centerYRef.current, ellipseAngleRef.current, ellipseMajorScaleRef.current, ellipseMinorScaleRef.current, skipRef.current, hankinExtra())) {
          ctx.fillStyle = tileFill(shape, 0.5)
          ctx.beginPath()
          for (const pts of loops) polyPath(ctx, pts)
          ctx.fill('nonzero')
        }
        ctx.restore()
      }

      if (showMotifRef.current && motifTypeRef.current === 'celtic') {
        // Faint marks on user-set breaklines, so they can be found and toggled back
        // Hidden with the tiling guide (Style → Guides → tiling).
        const breaks = celticBreaksRef.current
        if (breaks.size > 0 && !ex.hideTiling) {
          ctx.strokeStyle = 'rgba(255,210,60,0.35)'
          ctx.lineWidth = 1.5 / scale
          ctx.beginPath()
          for (const shape of shapesRef.current) {
            const v = shape[0]
            if (!v || v.length < 3) continue
            for (let i = 0; i < v.length; i++) {
              const a = v[i], b = v[(i + 1) % v.length]
              if (!breaks.has(edgeKey(a, b))) continue
              ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1])
            }
          }
          ctx.stroke()
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'
        ctx.lineWidth = 1.5 / scale
        drawCeltic(ctx, shapesRef.current, celticOpts(performance.now() / 1000, animSpeedRef.current))
      } else if (showMotifRef.current && motifTypeRef.current === 'knot') {
        drawKnot(ctx, shapesRef.current, knotOptsRef.current, scale)
      } else if (showMotifRef.current && motifTypeRef.current === 'kufic') {
        drawKufic(ctx, shapesRef.current, kuficOptsRef.current, kuficInkFor(kuficOptsRef.current), scale)
      } else if (showMotifRef.current && motifTypeRef.current === 'edge') {
        // Edge-arc Truchet strands
        if (ex.regionFill) {
          ctx.save()
          for (const { verts, base, loops } of getEdgeTruchetRegions(shapesRef.current, edgeOptsRef.current)) {
            // The colours are translucent, so paint disjoint areas: the tile
            // minus the loops (even-odd with the tile outline), then the loops.
            ctx.fillStyle = CELTIC_REGION_COLORS[base]
            ctx.beginPath(); polyPath(ctx, verts)
            for (const pts of loops) polyPath(ctx, pts)
            ctx.fill('evenodd')
            if (!loops.length) continue
            ctx.fillStyle = CELTIC_REGION_COLORS[1 - base]
            ctx.beginPath()
            for (const pts of loops) polyPath(ctx, pts)
            ctx.fill('evenodd')
          }
          ctx.restore()
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'
        ctx.lineWidth = 1.5 / scale
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        drawEdgeTruchet(ctx, shapesRef.current, edgeOptsRef.current)
      } else if (showMotifRef.current) {
        // Hankin straps
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'
        ctx.lineWidth = 1.5 / scale
        drawHankin(ctx, shapesRef.current, thetaRef.current, deltaRef.current, debugRef.current, thickRef.current, overlapRef.current, overlapGapRef.current, bandWidthRef.current, parquetDirectionRef.current, thetaMinRef.current, thetaMaxRef.current, parquetFunctionRef.current, performance.now() / 1000, animSpeedRef.current, linearAngleRef.current, centerXRef.current, centerYRef.current, ellipseAngleRef.current, ellipseMajorScaleRef.current, ellipseMinorScaleRef.current, skipRef.current, hankinExtra())
      }
    }

    // Interactive control handles for linear and centered parquet modes.
    const pd = (motifTypeRef.current === 'edge' || motifTypeRef.current === 'kufic' || motifTypeRef.current === 'knot') ? 'none' : parquetDirectionRef.current
    if (pd === 'ltr' || pd === 'centered') {
      const { maxR } = boundsRef.current
      const baseR = maxR * 0.45
      const hr = 8 / scale
      const lw = 1.5 / scale

      ctx.save()
      ctx.lineWidth = lw

      if (pd === 'ltr') {
        const a = linearAngleRef.current
        const hx = Math.cos(a) * baseR, hy = Math.sin(a) * baseR

        ctx.strokeStyle = 'rgba(255,210,60,0.75)'
        ctx.setLineDash([5 / scale, 4 / scale])
        ctx.beginPath(); ctx.moveTo(-hx, -hy); ctx.lineTo(hx, hy); ctx.stroke()
        ctx.setLineDash([])

        // Arrowhead at the positive end
        const as = hr * 1.3
        const px = -Math.sin(a), py = Math.cos(a)
        ctx.beginPath()
        ctx.moveTo(hx, hy)
        ctx.lineTo(hx - Math.cos(a) * as + px * as * 0.5, hy - Math.sin(a) * as + py * as * 0.5)
        ctx.moveTo(hx, hy)
        ctx.lineTo(hx - Math.cos(a) * as - px * as * 0.5, hy - Math.sin(a) * as - py * as * 0.5)
        ctx.stroke()

        ctx.fillStyle = 'rgba(255,210,60,0.9)'
        ctx.strokeStyle = 'rgba(255,255,255,0.6)'
        for (const [px2, py2] of [[hx, hy], [-hx, -hy]]) {
          ctx.beginPath(); ctx.arc(px2, py2, hr, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        }
      }

      if (pd === 'centered') {
        const cx2 = centerXRef.current, cy2 = centerYRef.current
        const ea = ellipseAngleRef.current
        const majorS = ellipseMajorScaleRef.current || 1
        const minorS = ellipseMinorScaleRef.current || 1
        const baseR = maxR * 0.45
        const majorLen = majorS * baseR
        const minorLen = minorS * baseR
        const ax = cx2 + Math.cos(ea) * majorLen, ay = cy2 + Math.sin(ea) * majorLen
        const rx2 = cx2 - Math.sin(ea) * minorLen, ry2 = cy2 + Math.cos(ea) * minorLen

        // Ellipse outline
        ctx.strokeStyle = 'rgba(255,210,60,0.45)'
        ctx.setLineDash([5 / scale, 4 / scale])
        ctx.save()
        ctx.translate(cx2, cy2); ctx.rotate(ea)
        ctx.beginPath(); ctx.ellipse(0, 0, majorLen, minorLen, 0, 0, Math.PI * 2); ctx.stroke()
        ctx.restore()
        ctx.setLineDash([])

        // Spoke lines from center to handles
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'
        ctx.beginPath()
        ctx.moveTo(cx2, cy2); ctx.lineTo(ax, ay)
        ctx.moveTo(cx2, cy2); ctx.lineTo(rx2, ry2)
        ctx.stroke()

        // Center handle (gold)
        ctx.fillStyle = 'rgba(255,210,60,0.9)'; ctx.strokeStyle = 'rgba(255,255,255,0.6)'
        ctx.beginPath(); ctx.arc(cx2, cy2, hr, 0, Math.PI * 2); ctx.fill(); ctx.stroke()

        // Major-axis handle (blue) — drag sets angle + major scale
        ctx.fillStyle = 'rgba(80,180,255,0.9)'
        ctx.beginPath(); ctx.arc(ax, ay, hr, 0, Math.PI * 2); ctx.fill(); ctx.stroke()

        // Minor-axis handle (green) — drag sets minor scale
        ctx.fillStyle = 'rgba(80,235,110,0.9)'
        ctx.beginPath(); ctx.arc(rx2, ry2, hr, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
      }

      ctx.restore()
    }

    ctx.restore()
    // Which path drew this frame (tests and A/B checks read it).
    canvas.dataset.engine = layerStack ? 'layers' : 'legacy'
    if (shapesRef.current.length > 0) canvas.dataset.rendered = '1'
  }, [celticOpts, hankinExtra, getCutContours, currentStack, drawRelief])
  const draw = useCallback(() => drawInto(null), [drawInto])
  useEffect(() => { redrawRef.current = draw }, [draw])
  useEffect(() => () => reliefViewRef.current?.dispose(), [])

  // Keep refs in sync and redraw when display props change
  useEffect(() => {
    modeRef.current = mode
    thetaRef.current = theta
    deltaRef.current = delta
    debugRef.current = debug
    thickRef.current = thick
    overlapRef.current = overlap
    overlapGapRef.current = overlapGap
    bandWidthRef.current = bandWidth
    showMotifRef.current = showMotif
    parquetDirectionRef.current = parquetDirection
    thetaMinRef.current = thetaMin
    thetaMaxRef.current = thetaMax
    radiusRef.current = radius
    parquetFunctionRef.current = parquetFunction
    animSpeedRef.current = animSpeed
    linearAngleRef.current = linearAngle
    centerXRef.current = centerX
    centerYRef.current = centerY
    ellipseAngleRef.current = ellipseAngle
    ellipseMajorScaleRef.current = ellipseMajorScale
    ellipseMinorScaleRef.current = ellipseMinorScale
    onParquetParamChangeRef.current = onParquetParamChange
    skipRef.current = skip
    truchetSpiralRef.current = truchetSpiral
    motifTypeRef.current = motifType
    rosetteQRef.current = rosetteQ
    celticRibbonRef.current = celticRibbon
    celticWidthRef.current = celticWidth
    celticTensionRef.current = celticTension
    celticGapRef.current = celticGap
    edgeOptsRef.current = { k: edgePoints, seed: edgeSeed, style: edgeStyle, width: edgeWidth, weave: edgeWeave }
    knotOptsRef.current = knotOpts
    kuficOptsRef.current = { k: kuficCells, frame: kuficFrame, symmetric: kuficSymmetric, straight: kuficStraight, seed: kuficSeed, vary: kuficVary, global: kuficGlobal, ink: kuficInk, outline: kuficOutline, outlineWidth: kuficOutlineWidth }
    extrasRef.current = { starFill, laceria, hideTiling, showAmbo, thetaBySides, regionFill }
    onSideCountsRef.current = onSideCounts
    cutPaperRef.current = cutPaper
    cutWidthRef.current = cutWidth
    cutFrameRef.current = cutFrame
    engineModeRef.current = engine
    customStackRef.current = customStack
    sceneRef.current = sceneOf(scene)
    onStackErrorRef.current = onStackError
    onStackNotesRef.current = onStackNotes
    applyRadius()
    draw()
  }, [starFill, laceria, hideTiling, showAmbo, thetaBySides, regionFill, onSideCounts, mode, theta, delta, debug, thick, overlap, overlapGap, bandWidth, showMotif, parquetDirection, thetaMin, thetaMax, radius, parquetFunction, animSpeed, linearAngle, centerX, centerY, ellipseAngle, ellipseMajorScale, ellipseMinorScale, onParquetParamChange, skip, truchetSpiral, motifType, celticRibbon, celticWidth, celticTension, celticGap, edgePoints, edgeSeed, edgeStyle, edgeWidth, edgeWeave, rosetteQ, cutPaper, cutWidth, cutFrame, engine, customStack, scene, onStackError, onStackNotes, kuficCells, kuficFrame, kuficSymmetric, kuficStraight, kuficSeed, kuficVary, kuficGlobal, kuficInk, kuficOutline, kuficOutlineWidth, knotOpts, applyRadius, draw])

  useEffect(() => {
    viewShiftRef.current = viewShiftY
    draw()
  }, [viewShiftY, draw])

  // Animation loop for time-based function mode
  useEffect(() => {
    if (parquetDirection !== 'fn') return
    let animId
    function animate() {
      animId = requestAnimationFrame(animate)
      draw()
    }
    animId = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(animId)
  }, [parquetDirection, draw])

  useEffect(() => {
    onTileClickRef.current = onTileClick
  }, [onTileClick])

  useEffect(() => {
    selectedTileIdxRef.current = selectedTileIdx
    draw()
  }, [selectedTileIdx, draw])

  // Recompute shapes and reset view when configuration changes
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !configuration) return

    const rect = canvas.getBoundingClientRect()
    const W = rect.width || 600
    const H = rect.height || 500
    canvas.width = W
    canvas.height = H
    sizeRef.current = { W: canvas.width, H: canvas.height }

    if (configuration === 'truchet') {
      allShapesRef.current = generateTruchetTiling(W, H)
    } else if (configuration === 'squareTruchet') {
      allShapesRef.current = generateSquareTruchetTiling(W, H)
    } else if (configuration.startsWith('penrose')) {
      const sym = parseInt(configuration.slice(7)) || 5
      allShapesRef.current = generateMultigrid(W, H, sym)
    } else if (configuration.startsWith('girih-')) {
      allShapesRef.current = generateGirih(W, H, configuration.slice(6))
    } else if (configuration.startsWith('subgrid')) {
      allShapesRef.current = getSubgrid(W, H, parseInt(configuration.slice(7)) || 7)
    } else if (configuration.startsWith(DUAL_PREFIX)) {
      try {
        allShapesRef.current = generateDualTiling(toShapes, configuration, W, H, shapeSize)
      } catch (err) {
        console.error('Failed to generate dual tiling:', err)
        allShapesRef.current = []
      }
    } else if (configuration.startsWith('sub-')) {
      allShapesRef.current = generateSubdivision(W, H, configuration, subDepth)
    } else {
      try {
        const data = toShapes({ configuration, width: W, height: H, shapeSize })
        allShapesRef.current = data?.shapes ?? []
      } catch (err) {
        console.error('Failed to generate tiling:', err)
        allShapesRef.current = []
      }
    }
    applyRadius()
    celticBreaksRef.current = new Set()
    {
      const counts = [...new Set(allShapesRef.current.map(sh => sh[0]?.length ?? 0).filter(n => n >= 3))]
      onSideCountsRef.current?.(counts.sort((a, b) => a - b))
    }

    transformRef.current = { x: 0, y: 0, scale: startZoomRef.current }
    draw()
  }, [configuration, shapeSize, subDepth, applyRadius, draw])

  // A graph may ask for a closer first view.
  useEffect(() => {
    if (startZoomRef.current === startZoom) return
    startZoomRef.current = startZoom
    transformRef.current = { x: 0, y: 0, scale: startZoom }
    draw()
  }, [startZoom, draw])

  // All canvas interaction: pan/pinch/zoom, parquet handle drag (mouse + touch), cursor feedback.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    // ── coordinate helpers ───────────────────────────────────────────────────
    function cssToWorld(cssX, cssY) {
      const rect = canvas.getBoundingClientRect()
      const { x: px, y: py, scale } = transformRef.current
      return [(cssX - rect.width / 2 - px) / scale, (cssY - rect.height / 2 - viewShiftRef.current - py) / scale]
    }

    function getHandleHit(wx, wy) {
      const pd = (motifTypeRef.current === 'edge' || motifTypeRef.current === 'kufic' || motifTypeRef.current === 'knot') ? 'none' : parquetDirectionRef.current
      if (pd !== 'ltr' && pd !== 'centered') return null
      const { maxR } = boundsRef.current
      const { scale } = transformRef.current
      const HR = 18 / scale
      const baseR = maxR * 0.45
      if (pd === 'ltr') {
        const a = linearAngleRef.current
        const hx = Math.cos(a) * baseR, hy = Math.sin(a) * baseR
        if (Math.hypot(wx - hx, wy - hy) < HR || Math.hypot(wx + hx, wy + hy) < HR) return 'linear'
      }
      if (pd === 'centered') {
        const cx2 = centerXRef.current, cy2 = centerYRef.current
        const ea = ellipseAngleRef.current
        const majorLen = (ellipseMajorScaleRef.current || 1) * baseR
        const minorLen = (ellipseMinorScaleRef.current || 1) * baseR
        const ax = cx2 + Math.cos(ea) * majorLen, ay = cy2 + Math.sin(ea) * majorLen
        const rx2 = cx2 - Math.sin(ea) * minorLen, ry2 = cy2 + Math.cos(ea) * minorLen
        if (Math.hypot(wx - ax, wy - ay) < HR) return 'ellipse-major'
        if (Math.hypot(wx - rx2, wy - ry2) < HR) return 'ellipse-minor'
        if (Math.hypot(wx - cx2, wy - cy2) < HR) return 'center'
      }
      return null
    }

    function applyHandleUpdate(handleType, wx, wy) {
      const { maxR } = boundsRef.current
      const baseR = maxR * 0.45
      if (handleType === 'linear') {
        const angle = Math.atan2(wy, wx)
        linearAngleRef.current = angle
        draw()
        onParquetParamChangeRef.current?.({ linearAngle: angle })
      } else if (handleType === 'center') {
        centerXRef.current = wx; centerYRef.current = wy
        draw()
        onParquetParamChangeRef.current?.({ centerX: wx, centerY: wy })
      } else if (handleType === 'ellipse-major') {
        // Drag sets both rotation angle and major-axis scale.
        const angle = Math.atan2(wy - centerYRef.current, wx - centerXRef.current)
        const dist = Math.hypot(wx - centerXRef.current, wy - centerYRef.current)
        const majorScale = Math.max(0.1, Math.min(5, dist / baseR))
        ellipseAngleRef.current = angle
        ellipseMajorScaleRef.current = majorScale
        draw()
        onParquetParamChangeRef.current?.({ ellipseAngle: angle, ellipseMajorScale: majorScale })
      } else if (handleType === 'ellipse-minor') {
        // Project onto the current minor-axis direction and use the length as the scale.
        const ea = ellipseAngleRef.current
        const minorX = -Math.sin(ea), minorY = Math.cos(ea)
        const proj = Math.abs((wx - centerXRef.current) * minorX + (wy - centerYRef.current) * minorY)
        const minorScale = Math.max(0.1, Math.min(5, proj / baseR))
        ellipseMinorScaleRef.current = minorScale
        draw()
        onParquetParamChangeRef.current?.({ ellipseMinorScale: minorScale })
      }
    }

    // ── touch events ──────────────────────────────────────────────────────────
    function onTouchStart(e) {
      e.preventDefault()
      if (e.touches.length === 1) {
        const t = e.touches[0]
        const rect = canvas.getBoundingClientRect()
        const [wx, wy] = cssToWorld(t.clientX - rect.left, t.clientY - rect.top)
        const hit = getHandleHit(wx, wy)
        if (hit) {
          gestureRef.current = { type: 'handle-drag', handleType: hit }
          return
        }
        gestureRef.current = {
          type: 'pan',
          startX: t.clientX - transformRef.current.x,
          startY: t.clientY - transformRef.current.y,
          startClientX: t.clientX,
          startClientY: t.clientY,
          moved: false,
        }
      } else if (e.touches.length === 2) {
        gestureRef.current = {
          type: 'pinch',
          startDist: touchDist(e.touches),
          startScale: transformRef.current.scale,
          startCenter: touchCenter(e.touches),
          startPan: { x: transformRef.current.x, y: transformRef.current.y },
        }
      }
    }

    function onTouchMove(e) {
      e.preventDefault()
      const g = gestureRef.current
      if (!g) return
      if (g.type === 'handle-drag' && e.touches.length === 1) {
        const t = e.touches[0]
        const rect = canvas.getBoundingClientRect()
        const [wx, wy] = cssToWorld(t.clientX - rect.left, t.clientY - rect.top)
        applyHandleUpdate(g.handleType, wx, wy)
      } else if (g.type === 'pan' && e.touches.length === 1) {
        const ddx = e.touches[0].clientX - g.startClientX
        const ddy = e.touches[0].clientY - g.startClientY
        if (ddx * ddx + ddy * ddy > 64) g.moved = true
        transformRef.current.x = e.touches[0].clientX - g.startX
        transformRef.current.y = e.touches[0].clientY - g.startY
        draw()
      } else if (g.type === 'pinch' && e.touches.length === 2) {
        const scale = Math.max(0.2, Math.min(10, g.startScale * (touchDist(e.touches) / g.startDist)))
        const center = touchCenter(e.touches)
        transformRef.current = {
          scale,
          x: g.startPan.x + (center.x - g.startCenter.x),
          y: g.startPan.y + (center.y - g.startCenter.y),
        }
        draw()
      }
    }

    // Edge-arc Truchet: tapping a tile re-randomises its matching (shift-click
    // steps back to the previous variant). Returns true if a tile was hit.
    function edgeTileClick(cssX, cssY, back) {
      if (isTruchetRef.current || motifTypeRef.current !== 'edge' || !showMotifRef.current) return false
      const [wx, wy] = cssToWorld(cssX, cssY)
      for (const shape of shapesRef.current) {
        const pts = shape[0]
        if (pts?.length >= 3 && pointInPolygon([wx, wy], pts)) {
          bumpEdgeTruchetVariant(shape, back ? -1 : 1)
          cutRevRef.current++
          draw()
          return true
        }
      }
      return false
    }

    function onTouchEnd() {
      const g = gestureRef.current
      if (g?.type === 'pan' && !g.moved && isCelticEditable()) {
        const rect = canvas.getBoundingClientRect()
        toggleBreakAt(...cssToWorld(g.startClientX - rect.left, g.startClientY - rect.top))
        gestureRef.current = null
        return
      }
      if (g?.type === 'pan' && !g.moved && !isTruchetRef.current) {
        const rect = canvas.getBoundingClientRect()
        edgeTileClick(g.startClientX - rect.left, g.startClientY - rect.top, false)
      }
      if (g?.type === 'pan' && !g.moved && isTruchetRef.current) {
        const rect = canvas.getBoundingClientRect()
        const cx = g.startClientX - rect.left
        const cy = g.startClientY - rect.top
        const { x, y, scale } = transformRef.current
        const dx = (cx - rect.width / 2 - x) / scale
        const dy = (cy - rect.height / 2 - viewShiftRef.current - y) / scale
        for (const [pts, meta] of shapesRef.current) {
          if (pts?.length >= 3 && pointInPolygon([dx, dy], pts)) {
            onTileClickRef.current?.(meta._idx ?? -1, { ...meta })
            gestureRef.current = null
            return
          }
        }
        onTileClickRef.current?.(-1, null)
      }
      gestureRef.current = null
    }

    // ── mouse events ──────────────────────────────────────────────────────────
    let mouseDragging = null

    function onMouseDown(e) {
      if (e.button !== 0) return
      const rect = canvas.getBoundingClientRect()
      const [wx, wy] = cssToWorld(e.clientX - rect.left, e.clientY - rect.top)
      const hit = getHandleHit(wx, wy)
      if (hit) {
        mouseDragging = hit
        canvas.style.cursor = 'grabbing'
        e.preventDefault()
        e.stopPropagation()
      }
    }

    function onMouseMove(e) {
      const rect = canvas.getBoundingClientRect()
      const [wx, wy] = cssToWorld(e.clientX - rect.left, e.clientY - rect.top)
      if (mouseDragging) {
        applyHandleUpdate(mouseDragging, wx, wy)
        e.preventDefault()
        return
      }
      // Cursor feedback when hovering over a handle
      const hit = getHandleHit(wx, wy)
      canvas.style.cursor = hit ? 'grab' : ''
    }

    function onMouseUp(e) {
      if (!mouseDragging) return
      mouseDragging = null
      const rect = canvas.getBoundingClientRect()
      const [wx, wy] = cssToWorld(e.clientX - rect.left, e.clientY - rect.top)
      canvas.style.cursor = getHandleHit(wx, wy) ? 'grab' : ''
    }

    // ── wheel zoom ────────────────────────────────────────────────────────────
    function onWheel(e) {
      e.preventDefault()
      const factor = e.deltaY > 0 ? 0.9 : 1.1
      transformRef.current.scale = Math.max(0.2, Math.min(10, transformRef.current.scale * factor))
      draw()
    }

    // ── celtic breaklines: tap/click an edge to toggle it ─────────────────────
    function isCelticEditable() {
      return !isTruchetRef.current && motifTypeRef.current === 'celtic' && showMotifRef.current
    }

    function toggleBreakAt(wx, wy) {
      const shapes = shapesRef.current
      // Tolerance: a quarter of a typical edge, but at least ~8 screen px
      const v = shapes[0]?.[0]
      const L = v ? Math.hypot(v[1][0] - v[0][0], v[1][1] - v[0][1]) : 40
      const hit = nearestEdge(shapes, wx, wy, Math.max(L * 0.25, 8 / transformRef.current.scale))
      if (!hit) return
      const next = new Set(celticBreaksRef.current)
      if (next.has(hit.key)) next.delete(hit.key)
      else next.add(hit.key)
      celticBreaksRef.current = next
      draw()
    }

    // ── click (truchet tile selection / celtic break toggling) ────────────────
    function onCanvasClick(e) {
      if (isCelticEditable()) {
        const rect = canvas.getBoundingClientRect()
        toggleBreakAt(...cssToWorld(e.clientX - rect.left, e.clientY - rect.top))
        return
      }
      if (!isTruchetRef.current) {
        const r = canvas.getBoundingClientRect()
        edgeTileClick(e.clientX - r.left, e.clientY - r.top, e.shiftKey)
        return
      }
      const rect = canvas.getBoundingClientRect()
      const cx = e.clientX - rect.left
      const cy = e.clientY - rect.top
      const { x, y, scale } = transformRef.current
      const dx = (cx - rect.width / 2 - x) / scale
      const dy = (cy - rect.height / 2 - viewShiftRef.current - y) / scale
      for (const [pts, meta] of shapesRef.current) {
        if (pts?.length >= 3 && pointInPolygon([dx, dy], pts)) {
          onTileClickRef.current?.(meta._idx ?? -1, { ...meta })
          return
        }
      }
      onTileClickRef.current?.(-1, null)
    }

    canvas.addEventListener('touchstart', onTouchStart, { passive: false })
    canvas.addEventListener('touchmove', onTouchMove, { passive: false })
    canvas.addEventListener('touchend', onTouchEnd)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('click', onCanvasClick)
    canvas.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      canvas.removeEventListener('touchstart', onTouchStart)
      canvas.removeEventListener('touchmove', onTouchMove)
      canvas.removeEventListener('touchend', onTouchEnd)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('click', onCanvasClick)
      canvas.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [draw])

  useImperativeHandle(ref, () => ({
    // Lee's classic rosette angle (degrees, one decimal) for the largest
    // regular tile with 7+ sides in the current tiling, or null if none.
    leeAngleDeg() {
      let best = 0
      for (const shape of shapesRef.current ?? []) {
        const v = shape[0]
        if (v && v.length > best && wantsRosette(v)) best = v.length
      }
      return best ? Math.round(leeClassicTheta(best) * 1800 / Math.PI) / 10 : null
    },
    // The view as a picture, with relief lit. Transparent where there is no
    // ground; line patterns get the app's black.
    exportPNG() {
      const { W, H } = sizeRef.current
      const canvas = document.createElement('canvas')
      const ratio = Math.min(3, Math.sqrt(6e6 / (W * H)))
      drawInto({ canvas, ratio })
      if (!canvas.dataset.relief) {
        const ctx = canvas.getContext('2d')
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.globalCompositeOperation = 'destination-over'
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
      canvas.toBlob(blob => blob && download(blob, 'starry-pattern.png'), 'image/png')
    },
    exportSVG() {
      const canvas = canvasRef.current
      if (!canvas) return
      const { W, H } = sizeRef.current
      const { x, y, scale } = transformRef.current
      const shapes = shapesRef.current

      const px = n => n.toFixed(4)

      let motifContent = ''
      let fillContent = ''
      const firstMetaSVG = shapes[0]?.[1]
      const isTruchetSVG = firstMetaSVG?.squareTruchet || firstMetaSVG?.truchet
      const layerStack = engineModeRef.current === 'layers' ? currentStack(0, isTruchetSVG) : null
      if (layerStack) {
        // Layers path: one group per paint group; screen-only guides left out.
        let ops = []
        try { ops = layerEngineRef.current.evaluate(layerStack, { time: 0 }).ops } catch { /* incomplete stack */ }
        // Relief is flat here: its ground is a plain rectangle.
        const ground = ops.some(isRelief) ? groundColor(sceneRef.current) : null
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${ground ? `
<rect id="ground" width="${W}" height="${H}" fill="${ground}"/>` : ''}
<g transform="translate(${px(W / 2 + x)},${px(H / 2 + y)}) scale(${px(scale)})">
${renderSVG(ops, scale)}
</g>
</svg>`
        downloadSVG(svg)
        return
      }
      if (cutPaperRef.current && !isTruchetSVG) {
        // One filled region: outer outlines and holes in a single path.
        const d = contoursToPath(getCutContours(0, 1))
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<g transform="translate(${px(W / 2 + x)},${px(H / 2 + y)}) scale(${px(scale)})">
  <path id="cut-region" fill="#000" fill-rule="nonzero" stroke="none" d="${d}"/>
</g>
</svg>`
        downloadSVG(svg)
        return
      }
      if (firstMetaSVG?.squareTruchet) {
        const arcPaths = getSquareTruchetPaths(shapes, truchetSpiralRef.current)
        const pathEls  = arcPaths.map(d => `    <path d="${d}"/>`).join('\n')
        motifContent = `\n${pathEls}`
      } else if (firstMetaSVG?.truchet) {
        const arcPaths = getTruchetPaths(shapes, truchetSpiralRef.current)
        const pathEls  = arcPaths.map(d => `    <path d="${d}"/>`).join('\n')
        motifContent = `\n${pathEls}`
      } else if (showMotifRef.current && motifTypeRef.current === 'celtic') {
        const paths = getCelticPaths(shapes, celticOpts(0, 1))
        motifContent = '\n' + paths.map(d => `    <path d="${d}"/>`).join('\n')
        if (extrasRef.current.regionFill) {
          const tiles = shapes.filter(sh => sh[0]?.length >= 3).map(sh => sh[0])
          const centres = getCelticRegions(shapes, celticOpts(0, 1)).flatMap(r => r.loops)
          fillContent = `
    <path d="${loopsToSVG([...tiles, ...centres])}" fill="${CELTIC_REGION_COLORS[1]}" fill-rule="evenodd"/>
    <path d="${loopsToSVG(centres)}" fill="${CELTIC_REGION_COLORS[0]}"/>`
        }
      } else if (showMotifRef.current && motifTypeRef.current === 'knot') {
        fillContent = getKnotSVG(shapes, knotOptsRef.current, scale)
      } else if (showMotifRef.current && motifTypeRef.current === 'kufic') {
        fillContent = getKuficSVG(shapes, kuficOptsRef.current, kuficInkFor(kuficOptsRef.current), scale)
      } else if (showMotifRef.current && motifTypeRef.current === 'edge') {
        const { paths, dots } = getEdgeTruchetSVG(shapes, edgeOptsRef.current)
        if (extrasRef.current.regionFill) {
          fillContent = getEdgeTruchetRegions(shapes, edgeOptsRef.current).map(({ verts, base, loops }) =>
            `\n    <path d="${loopsToSVG([verts, ...loops])}" fill="${CELTIC_REGION_COLORS[base]}" fill-rule="evenodd"/>` +
            (loops.length ? `\n    <path d="${loopsToSVG(loops)}" fill="${CELTIC_REGION_COLORS[1 - base]}" fill-rule="evenodd"/>` : '')).join('')
        }
        const pathEls = paths.map(d => `    <path d="${d}"/>`).join('\n')
        const dotEls  = dots.map(([cx, cy, r]) =>
          `    <circle cx="${px(cx)}" cy="${px(cy)}" r="${px(r)}" fill="#000" stroke="none"/>`).join('\n')
        motifContent = `\n${pathEls}${dotEls ? '\n' + dotEls : ''}`
      } else if (showMotifRef.current) {
        const { underSegs, overSegs, centerSegs } = getHankinSegments(
          shapes,
          thetaRef.current, deltaRef.current,
          thickRef.current, overlapRef.current,
          overlapGapRef.current, bandWidthRef.current,
          parquetDirectionRef.current, thetaMinRef.current, thetaMaxRef.current,
          parquetFunctionRef.current, 0, 1,
          linearAngleRef.current, centerXRef.current, centerYRef.current,
          ellipseAngleRef.current, ellipseMajorScaleRef.current, ellipseMinorScaleRef.current,
          skipRef.current, hankinExtra()
        )
        if (extrasRef.current.starFill) {
          fillContent = getStarPolygons(shapes, thetaRef.current, deltaRef.current,
            parquetDirectionRef.current, thetaMinRef.current, thetaMaxRef.current,
            parquetFunctionRef.current, 0, 1, linearAngleRef.current, centerXRef.current, centerYRef.current,
            ellipseAngleRef.current, ellipseMajorScaleRef.current, ellipseMinorScaleRef.current,
            skipRef.current, hankinExtra())
            .map(({ loops, shape }) => `\n    <path d="${loopsToSVG(loops)}" fill="${tileFill(shape, 0.5)}"/>`).join('')
        }
        const underPaths = underSegs.map(s => `    <path d="${segPath(s)}"/>`).join('\n')
        const overPaths  = overSegs.map(s  => `    <path d="${segPath(s)}"/>`).join('\n')
        motifContent = `
  <g id="under">
${underPaths}
  </g>
  <g id="over">
${overPaths}
  </g>${centerSegs.length ? `
  <g id="centre" stroke="#c8962a">
${centerSegs.map(s => `    <path d="${segPath(s)}"/>`).join('\n')}
  </g>` : ''}`
      }

      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<g transform="translate(${px(W / 2 + x)},${px(H / 2 + y)}) scale(${px(scale)})">${fillContent ? `
  <g id="fills" stroke="none">${fillContent}
  </g>` : ''}
  <g id="motif" fill="none" stroke="#000" stroke-width="${px(1.5 / scale)}">${motifContent}
  </g>
</g>
</svg>`

      downloadSVG(svg)
    },
    updateTileMeta(idx, updates) {
      const shapes = allShapesRef.current
      if (!shapes[idx]) return
      Object.assign(shapes[idx][1], updates)
      draw()
    },
    getTileMeta(idx) {
      return allShapesRef.current[idx]?.[1] ?? null
    },
    subdivideTile(idx) {
      const meta = allShapesRef.current[idx]?.[1]
      const ok = meta?.squareTruchet
        ? subdivideSquareTruchetShapes(allShapesRef.current, idx)
        : subdivideTruchetShapes(allShapesRef.current, idx)
      if (ok) { applyRadius(); draw() }
      return ok
    },
    canMergeTile(idx) {
      const meta = allShapesRef.current[idx]?.[1]
      return meta?.squareTruchet
        ? canMergeSquareTruchetShapes(allShapesRef.current, idx)
        : canMergeTruchetShapes(allShapesRef.current, idx)
    },
    mergeTile(idx) {
      const meta = allShapesRef.current[idx]?.[1]
      const newIdx = meta?.squareTruchet
        ? mergeSquareTruchetShapes(allShapesRef.current, idx)
        : mergeTruchetShapes(allShapesRef.current, idx)
      if (newIdx >= 0) { applyRadius(); draw() }
      return newIdx
    },
    getShapes() {
      return allShapesRef.current
    },
    // Replaces the Celtic breaklines with a random subset of interior edges
    // of the visible patch.
    randomizeCelticBreaks(prob, symmetric, seed) {
      celticBreaksRef.current = randomCelticBreaks(shapesRef.current, prob, symmetric, seed)
      draw()
    },
    clearCelticBreaks() {
      celticBreaksRef.current = new Set()
      draw()
    },
  }))

  return (
    <canvas
      ref={canvasRef}
      data-testid="tiling-canvas"
      style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }}
    />
  )
})

export default AntwerpCanvas
