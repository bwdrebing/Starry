import { useEffect, useRef, useCallback, forwardRef, useImperativeHandle } from 'react'
import toShapes from '@hhogg/antwerp/lib/cjs/toShapes'
import { drawHankin, getHankinSegments, getStarPolygons, referenceEdgeLength } from './hankin'
import { drawCeltic, getCelticPaths, getCelticPolylines, getCelticRegions, nearestEdge, randomCelticBreaks, edgeKey } from './celtic'
import { buildCutRegion, boundaryEdges, tileEdges, contoursToPath, fillContours,
         FRAME_RATIOS, patchInradius, framePolygon, insetConvex, clipToConvex, closedPolyline } from './cutPaper'
import { wantsRosette, leeClassicTheta } from './rosette'
import { generateMultigrid } from './penrose'
import { generateGirih } from './girih'
import { generateDualTiling, DUAL_PREFIX } from './dual'
import { generateSubdivision, SUB_COLORS } from './subdivide'
import { drawEdgeTruchet, getEdgeTruchetSVG, getEdgeTruchetGeometry, getEdgeTruchetRegions, bumpEdgeTruchetVariant } from './edgeTruchet'
import { getHankinRegions, regionColor, facesFromSegments, patchBoundary } from './regions'
import { dropHoledFaces, echoRings, guillocheRosettes, strapRuns, bandPattern, strapFacets, faceBevel, strapColor, rimColor, finishLineColor } from './ornaments'
import { getIslimi, drawIslimi, islimiSVG } from './islimi'
import { generateTruchetTiling, drawTruchetShapes, getTruchetPaths, VERTEX_COLORS,
         subdivideTruchetShapes, canMergeTruchetShapes, mergeTruchetShapes } from './truchet'
import { generateSquareTruchetTiling, drawSquareTruchetShapes, getSquareTruchetPaths,
         subdivideSquareTruchetShapes, canMergeSquareTruchetShapes, mergeSquareTruchetShapes } from './squareTruchet'

const PALETTE = {
  3:  ['rgba(255,107, 87,0.2)', 'rgba(255,107, 87,0.9)'],
  4:  ['rgba( 72,149,239,0.2)', 'rgba( 72,149,239,0.9)'],
  5:  ['rgba( 67,210,163,0.2)', 'rgba( 67,210,163,0.9)'],
  6:  ['rgba(167, 86,255,0.2)', 'rgba(167, 86,255,0.9)'],
  8:  ['rgba( 67,210,163,0.2)', 'rgba( 67,210,163,0.9)'],
  12: ['rgba(255,200, 55,0.2)', 'rgba(255,200, 55,0.9)'],
}
// Cut-paper frame: shape 'none' | 'outline' (patch outline) | 'rect' | 'circle';
// width = total frame thickness (fraction of reference edge length);
// ratio = FRAME_RATIOS key; size = fraction of the largest frame the patch covers.
export const DEFAULT_ORNAMENT = {
  echo: false, echoCount: 3, echoSpacing: 0.1,
  guilloche: false, guiLoops: 1, guiLines: 4, guiSwing: 0.6,
  band: 'none',      // 'none' | 'key' | 'scroll'
  finish: 'flat',    // 'flat' | 'bevel' | 'gilt'
}

const DEFAULT_CUT_FRAME = { shape: 'outline', width: 0.1, ratio: '5:4', portrait: true, size: 0.9 }
const DEFAULT_COLOR = ['rgba(200,200,255,0.2)', 'rgba(200,200,255,0.8)']

// Rhombus colours indexed by angular-step difference between line families.
// diff=1 → most acute rhombus; higher diff → closer to a square.
const MULTIGRID_COLORS = [
  ['rgba(255,195, 40,0.28)', 'rgba(255,195, 40,0.90)'],  // diff 1 — gold
  ['rgba(255,120, 40,0.22)', 'rgba(255,140, 50,0.85)'],  // diff 2 — amber
  ['rgba(220,  60, 60,0.22)', 'rgba(230,  80, 80,0.85)'], // diff 3 — red
  ['rgba(140,  60,220,0.22)', 'rgba(160,  80,230,0.85)'], // diff 4 — purple
]

// Girih tiles coloured by kind (bow tie and hexagon both have 6 sides, so the
// side-count palette cannot distinguish them).
const GIRIH_COLORS = {
  decagon: ['rgba(255,195, 40,0.24)', 'rgba(255,195, 40,0.90)'],  // gold
  hexagon: ['rgba( 67,210,163,0.22)', 'rgba( 67,210,163,0.85)'],  // teal
  bowtie:  ['rgba(220,  70, 60,0.22)', 'rgba(230,  90, 75,0.85)'], // red
  pentagon: ['rgba( 72,149,239,0.22)', 'rgba( 72,149,239,0.85)'],  // blue
  rhombus: ['rgba(167,  86,255,0.22)', 'rgba(167,  86,255,0.85)'], // purple
}

// Base [fill, stroke] colours of a tile, as the tiling view colours it.
function tileColors(vertices, meta) {
  let c = PALETTE[vertices.length] ?? DEFAULT_COLOR
  if (meta?.multigrid) c = MULTIGRID_COLORS[meta.diff - 1] ?? DEFAULT_COLOR
  if (meta?.girih) c = GIRIH_COLORS[meta.kind] ?? DEFAULT_COLOR
  return c
}

// The tile's stroke colour with a new alpha (star-only fill).
function tileFill(shape, alpha) {
  const stroke = tileColors(shape[0], shape[1])[1]
  return stroke.replace(/,\s*[\d.]+\)$/, `,${alpha})`)
}

// Two-colour Celtic regions: tile-centre faces and vertex faces.
const CELTIC_REGION_COLORS = ['rgba( 72,149,239,0.38)', 'rgba(255,195, 40,0.26)']

// Adds an open polyline to the current path.
function polyline(ctx, pts) {
  if (pts.length < 2) return
  ctx.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
}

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
  const blob = new Blob([svg], { type: 'image/svg+xml' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'starry-pattern.svg'
  a.click()
  URL.revokeObjectURL(url)
}

function pointInPoly(px, py, pts) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1]
    const xj = pts[j][0], yj = pts[j][1]
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi)
      inside = !inside
  }
  return inside
}

const AntwerpCanvas = forwardRef(function AntwerpCanvas({ configuration, shapeSize = 48, mode = 'tiling', theta = Math.PI / 4, delta = 0, debug = false, thick = false, overlap = false, overlapGap = 0.05, bandWidth = 0.2, showMotif = true, parquetDirection = 'none', thetaMin = Math.PI / 4, thetaMax = Math.PI / 4, radius = 1, parquetFunction = 'wave-ltr', animSpeed = 1, onTileClick = null, selectedTileIdx = -1, linearAngle = 0, centerX = 0, centerY = 0, ellipseAngle = 0, ellipseMajorScale = 1, ellipseMinorScale = 1, onParquetParamChange = null, skip = 0, truchetSpiral = 0, motifType = 'hankin', celticRibbon = true, celticWidth = 0.18, celticTension = 0.66, celticGap = 0.04, edgePoints = 1, edgeSeed = 1, edgeStyle = 'line', edgeWidth = 0.5, edgeWeave = false, subDepth = 2, starFill = false, laceria = false, hideTiling = false, showAmbo = false, thetaBySides = null, regionFill = false, onSideCounts = null, rosetteQ = 1, cutPaper = false, cutWidth = 0.1, cutFrame = DEFAULT_CUT_FRAME, ornament = DEFAULT_ORNAMENT, zellijFill = false, islimiTurns = 1.5, islimiDetail = 0.22, islimiLeaves = true, islimiSeed = 1, islimiStraps = true }, ref) {
  const canvasRef = useRef(null)
  const allShapesRef = useRef([])
  const shapesRef = useRef([])
  const transformRef = useRef({ x: 0, y: 0, scale: 1 })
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
  const cutPaperRef = useRef(cutPaper)
  const cutWidthRef = useRef(cutWidth)
  const cutFrameRef = useRef(cutFrame)
  // Last cut-paper outline, reused until the shapes or any input changes.
  const cutCacheRef = useRef({ shapes: null, key: '', contours: [] })
  const ornamentRef = useRef(ornament)
  const ornCacheRef = useRef({ shapes: null, key: '', value: null })
  const cutRevRef = useRef(0)   // bumped by edits the key can't see (edge-arc tile variants)
  // Motif-research quick wins: star-only fill, lacería centreline, guide
  // layers, per-side-count θ and two-colour Celtic regions.
  const extrasRef = useRef({ starFill, laceria, hideTiling, showAmbo, thetaBySides, regionFill })
  const onSideCountsRef = useRef(onSideCounts)
  // Zellij region fill and islimi vines.
  const islimiRef = useRef({ zellijFill, turns: islimiTurns, detail: islimiDetail, leaves: islimiLeaves, seed: islimiSeed, straps: islimiStraps })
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

  // Centrelines of the current motif (or the tile edges when the motif is
  // off), as polylines for the cut-paper outline.
  const cutCenterlines = useCallback((time, speed) => {
    const shapes = shapesRef.current
    const lines = []
    if (!showMotifRef.current) {
      lines.push(...tileEdges(shapes))
    } else if (motifTypeRef.current === 'celtic') {
      lines.push(...getCelticPolylines(shapes, { ...celticOpts(time, speed), ribbon: false, gap: 0 }))
    } else if (motifTypeRef.current === 'edge') {
      for (const g of getEdgeTruchetGeometry(shapes, { ...edgeOptsRef.current, style: 'line', centerline: true })) {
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
      // Thin Hankin lines: the strand is the region, so Band/overlap are ignored.
      const { underSegs, overSegs } = getHankinSegments(
        shapes, thetaRef.current, deltaRef.current, false, false, 0, bandWidthRef.current,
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
      parquetDirectionRef.current, thetaMinRef.current, thetaMaxRef.current, parquetFunctionRef.current,
      linearAngleRef.current, centerXRef.current, centerYRef.current,
      ellipseAngleRef.current, ellipseMajorScaleRef.current, ellipseMinorScaleRef.current,
      celticTensionRef.current, [...celticBreaksRef.current].sort().join(';'),
      edgeOptsRef.current, hankinExtra().thetaBySides, hankinExtra().rosetteQ, cutRevRef.current, animated ? time * speed : 0,
    ])
    const cache = cutCacheRef.current
    if (cache.shapes === shapes && cache.key === key) return cache.contours
    const R = referenceEdgeLength(shapes)
    const half = cutWidthRef.current * R / 2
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
  // Arguments of getHankinSegments after `shapes`, from the current refs.
  const hankinArgs = useCallback((time, speed) => [
    thetaRef.current, deltaRef.current, thickRef.current, overlapRef.current,
    overlapGapRef.current, bandWidthRef.current,
    parquetDirectionRef.current, thetaMinRef.current, thetaMaxRef.current,
    parquetFunctionRef.current, time, speed,
    linearAngleRef.current, centerXRef.current, centerYRef.current,
    ellipseAngleRef.current, ellipseMajorScaleRef.current, ellipseMinorScaleRef.current,
    skipRef.current, hankinExtra(),
  ], [hankinExtra])

  // Islimi growth for the current Hankin pattern.
  const islimiFor = useCallback((shapes, time, speed) => {
    const io = islimiRef.current
    return getIslimi(shapes, hankinArgs(time, speed), {
      seed: io.seed, turns: io.turns, detail: io.detail, leaves: io.leaves,
      thick: thickRef.current, bandWidth: bandWidthRef.current,
    })
  }, [hankinArgs])

  // Half-width of the current strands, so face ornaments start clear of them.
  const strandHalfWidth = useCallback(shapes => {
    const R = referenceEdgeLength(shapes)
    const mt = motifTypeRef.current
    if (mt === 'celtic') return celticRibbonRef.current ? celticWidthRef.current * R / 2 : 0
    if (mt === 'edge') {
      const e = edgeOptsRef.current
      return e.style === 'ribbon' ? e.width * R / (e.k + 1) / 2 : 0
    }
    return thickRef.current ? bandWidthRef.current * R / 2 : 0
  }, [])

  // Ornament layers (echo rings, guilloché, band patterns, finish facets) for
  // the current motif, cached so pan/zoom reuse them.
  const getOrnaments = useCallback((time, speed) => {
    const shapes = shapesRef.current
    const orn = ornamentRef.current
    const mt = motifTypeRef.current
    const hankinLike = mt === 'hankin' || mt === 'rosette' || mt === 'islimi'
    const finished = orn.finish !== 'flat'
    const wantFaces = orn.echo || orn.guilloche || finished
    const wantStraps = hankinLike && thickRef.current && overlapRef.current && (orn.band !== 'none' || finished)
    if (!showMotifRef.current || (!wantFaces && !wantStraps)) return null
    const animated = parquetDirectionRef.current === 'fn' && mt !== 'edge'
    const key = JSON.stringify([
      orn, mt, hankinArgs(time, speed), celticRibbonRef.current, celticWidthRef.current,
      celticTensionRef.current, [...celticBreaksRef.current].sort().join(';'),
      edgeOptsRef.current, cutRevRef.current, animated ? time * speed : 0,
    ])
    const cache = ornCacheRef.current
    if (cache.shapes === shapes && cache.key === key) return cache.value

    const R = referenceEdgeLength(shapes)
    const eps = R * 1e-3
    const hw = strandHalfWidth(shapes)
    const value = { echo: [], guilloche: [], band: [], straps: [], rims: [], refLen: R }
    if (wantFaces) {
      let faces
      if (hankinLike) {
        faces = getHankinRegions(shapes, hankinArgs(time, speed)).faces
      } else {
        const segs = []
        for (const line of cutCenterlines(time, speed)) {
          for (let i = 1; i < line.length; i++) segs.push([line[i - 1], line[i]])
        }
        faces = dropHoledFaces(facesFromSegments([...segs, ...patchBoundary(shapes)], eps))
      }
      const clear = hw + 0.03 * R
      if (orn.echo) value.echo = echoRings(faces, { count: orn.echoCount, spacing: orn.echoSpacing * R, start: clear, eps })
      if (orn.guilloche) value.guilloche = guillocheRosettes(faces, {
        loops: orn.guiLoops, lines: orn.guiLines, swing: orn.guiSwing, inset: clear, minR: 0.06 * R, eps,
      })
      if (finished) value.rims = faceBevel(faces, { width: 0.07 * R, start: hw, eps })
    }
    if (wantStraps) {
      const args = hankinArgs(time, speed)
      args[args.length - 1] = { ...args[args.length - 1], center: true }
      const { centerSegs } = getHankinSegments(shapes, ...args)
      const runs = strapRuns(centerSegs, eps)
      if (orn.band !== 'none') value.band = bandPattern(runs, hw, orn.band)
      if (finished) value.straps = strapFacets(runs, hw, eps)
    }
    ornCacheRef.current = { shapes, key, value }
    return value
  }, [hankinArgs, cutCenterlines, strandHalfWidth])

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const W = canvas.width
    const H = canvas.height
    const { x, y, scale } = transformRef.current
    const currentMode = modeRef.current

    ctx.clearRect(0, 0, W, H)

    const firstMeta = shapesRef.current[0]?.[1]
    const isTruchet = firstMeta?.truchet === true || firstMeta?.squareTruchet === true
    isTruchetRef.current = isTruchet

    ctx.save()
    ctx.translate(W / 2 + x, H / 2 + y)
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
    } else if (currentMode === 'tiling') {
      for (const shape of shapesRef.current) {
        const vertices = shape[0]
        const meta     = shape[1]
        if (!vertices || vertices.length < 3) continue
        let [fill, stroke] = PALETTE[vertices.length] ?? DEFAULT_COLOR
        if (meta?.multigrid) [fill, stroke] = MULTIGRID_COLORS[meta.diff - 1] ?? DEFAULT_COLOR
        if (meta?.girih) [fill, stroke] = GIRIH_COLORS[meta.kind] ?? DEFAULT_COLOR
        if (meta?.sub) [fill, stroke] = SUB_COLORS[meta.kind] ?? DEFAULT_COLOR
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

      const isHankinLike = ['hankin', 'rosette', 'islimi'].includes(motifTypeRef.current)
      const io = islimiRef.current
      // Zellij colouring: every face between the strap centrelines, coloured by shape class.
      if (showMotifRef.current && isHankinLike && io.zellijFill) {
        const { faces, classes } = getHankinRegions(shapesRef.current, hankinArgs(performance.now() / 1000, animSpeedRef.current))
        ctx.save()
        for (let c = 0; c < classes; c++) {
          ctx.fillStyle = regionColor(c)
          ctx.beginPath()
          for (const f of faces) if (f.cls === c) polyPath(ctx, f.pts)
          ctx.fill()
        }
        ctx.restore()
      }

      if (showMotifRef.current && isHankinLike && ex.starFill) {
        ctx.save()
        for (const { loops, shape } of getStarPolygons(shapesRef.current, thetaRef.current, deltaRef.current, parquetDirectionRef.current, thetaMinRef.current, thetaMaxRef.current, parquetFunctionRef.current, performance.now() / 1000, animSpeedRef.current, linearAngleRef.current, centerXRef.current, centerYRef.current, ellipseAngleRef.current, ellipseMajorScaleRef.current, ellipseMinorScaleRef.current, skipRef.current, hankinExtra())) {
          ctx.fillStyle = tileFill(shape, 0.5)
          ctx.beginPath()
          for (const pts of loops) polyPath(ctx, pts)
          ctx.fill('nonzero')
        }
        ctx.restore()
      }

      // Ornament layers inside the faces: bevelled rims, echo rings, guilloché.
      const orn = ornamentRef.current
      const ornData = getOrnaments(performance.now() / 1000, animSpeedRef.current)
      if (ornData) {
        ctx.save()
        for (const f of ornData.rims) {
          ctx.fillStyle = rimColor(orn.finish, f.normal)
          ctx.beginPath(); polyPath(ctx, f.pts); ctx.fill()
        }
        ctx.lineJoin = 'round'
        if (ornData.echo.length) {
          ctx.strokeStyle = orn.finish === 'gilt' ? 'rgba(232,186,90,0.7)' : 'rgba(236,228,208,0.55)'
          ctx.lineWidth = 1 / scale
          ctx.beginPath()
          for (const pts of ornData.echo) polyline(ctx, pts)
          ctx.stroke()
        }
        if (ornData.guilloche.length) {
          ctx.strokeStyle = orn.finish === 'gilt' ? 'rgba(240,200,110,0.75)' : 'rgba(160,205,255,0.6)'
          ctx.lineWidth = 0.75 / scale
          ctx.beginPath()
          for (const pts of ornData.guilloche) polyline(ctx, pts)
          ctx.stroke()
        }
        ctx.restore()
      }
      const strapLine = orn.finish === 'flat' ? 'rgba(255,255,255,0.85)'
        : thickRef.current ? finishLineColor(orn.finish)
        : orn.finish === 'gilt' ? 'rgba(236,190,90,0.95)' : 'rgba(236,228,208,0.95)'
      // Bevel / gilt straps under the Hankin outlines, band patterns over them.
      const drawStrapsUnder = () => {
        if (!ornData?.straps.length) return
        const R = ornData.refLen
        for (const f of ornData.straps) {
          if (orn.finish === 'gilt') {
            const g = ctx.createLinearGradient(f.a[0], f.a[1], f.b[0], f.b[1])
            g.addColorStop(0, strapColor('gilt', f.normal, f.a, R))
            g.addColorStop(0.5, strapColor('gilt', f.normal, [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2], R))
            g.addColorStop(1, strapColor('gilt', f.normal, f.b, R))
            ctx.fillStyle = g
          } else {
            ctx.fillStyle = strapColor(orn.finish, f.normal, f.a, R)
          }
          ctx.beginPath(); polyPath(ctx, f.pts); ctx.fill()
          // Hairline in the same colour hides antialiasing seams between facets.
          ctx.strokeStyle = ctx.fillStyle
          ctx.lineWidth = 0.6 / scale
          ctx.stroke()
        }
      }
      const drawBandsOver = () => {
        if (!ornData?.band.length) return
        ctx.save()
        ctx.strokeStyle = orn.finish === 'flat' ? 'rgba(255,214,120,0.9)' : finishLineColor(orn.finish)
        ctx.lineWidth = 1.1 / scale
        ctx.lineJoin = 'miter'
        ctx.lineCap = 'butt'
        ctx.beginPath()
        for (const pts of ornData.band) polyline(ctx, pts)
        ctx.stroke()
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
        ctx.strokeStyle = strapLine
        ctx.lineWidth = 1.5 / scale
        drawCeltic(ctx, shapesRef.current, celticOpts(performance.now() / 1000, animSpeedRef.current))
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
        ctx.strokeStyle = strapLine
        ctx.lineWidth = 1.5 / scale
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        drawEdgeTruchet(ctx, shapesRef.current, edgeOptsRef.current)
      } else if (showMotifRef.current && motifTypeRef.current === 'islimi') {
        // Islimi vines in every region, then (optionally) the straps over them.
        drawIslimi(ctx, islimiFor(shapesRef.current, performance.now() / 1000, animSpeedRef.current), 1.5 / scale)
        if (io.straps) {
          drawStrapsUnder()
          ctx.strokeStyle = strapLine
          ctx.lineWidth = 1.5 / scale
          drawHankin(ctx, shapesRef.current, thetaRef.current, deltaRef.current, debugRef.current, thickRef.current, overlapRef.current, overlapGapRef.current, bandWidthRef.current, parquetDirectionRef.current, thetaMinRef.current, thetaMaxRef.current, parquetFunctionRef.current, performance.now() / 1000, animSpeedRef.current, linearAngleRef.current, centerXRef.current, centerYRef.current, ellipseAngleRef.current, ellipseMajorScaleRef.current, ellipseMinorScaleRef.current, skipRef.current, hankinExtra())
          drawBandsOver()
        }
      } else if (showMotifRef.current) {
        // Hankin straps
        drawStrapsUnder()
        ctx.strokeStyle = strapLine
        ctx.lineWidth = 1.5 / scale
        drawHankin(ctx, shapesRef.current, thetaRef.current, deltaRef.current, debugRef.current, thickRef.current, overlapRef.current, overlapGapRef.current, bandWidthRef.current, parquetDirectionRef.current, thetaMinRef.current, thetaMaxRef.current, parquetFunctionRef.current, performance.now() / 1000, animSpeedRef.current, linearAngleRef.current, centerXRef.current, centerYRef.current, ellipseAngleRef.current, ellipseMajorScaleRef.current, ellipseMinorScaleRef.current, skipRef.current, hankinExtra())
        drawBandsOver()
      }
    }

    // Interactive control handles for linear and centered parquet modes.
    const pd = motifTypeRef.current === 'edge' ? 'none' : parquetDirectionRef.current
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
    if (shapesRef.current.length > 0) canvas.dataset.rendered = '1'
  }, [celticOpts, hankinExtra, getCutContours, hankinArgs, islimiFor, getOrnaments])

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
    extrasRef.current = { starFill, laceria, hideTiling, showAmbo, thetaBySides, regionFill }
    onSideCountsRef.current = onSideCounts
    cutPaperRef.current = cutPaper
    cutWidthRef.current = cutWidth
    cutFrameRef.current = cutFrame
    ornamentRef.current = ornament
    islimiRef.current = { zellijFill, turns: islimiTurns, detail: islimiDetail, leaves: islimiLeaves, seed: islimiSeed, straps: islimiStraps }
    applyRadius()
    draw()
  }, [zellijFill, islimiTurns, islimiDetail, islimiLeaves, islimiSeed, islimiStraps, starFill, laceria, hideTiling, showAmbo, thetaBySides, regionFill, onSideCounts, mode, theta, delta, debug, thick, overlap, overlapGap, bandWidth, showMotif, parquetDirection, thetaMin, thetaMax, radius, parquetFunction, animSpeed, linearAngle, centerX, centerY, ellipseAngle, ellipseMajorScale, ellipseMinorScale, onParquetParamChange, skip, truchetSpiral, motifType, celticRibbon, celticWidth, celticTension, celticGap, edgePoints, edgeSeed, edgeStyle, edgeWidth, edgeWeave, rosetteQ, cutPaper, cutWidth, cutFrame, ornament, applyRadius, draw])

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

    if (configuration === 'truchet') {
      allShapesRef.current = generateTruchetTiling(W, H)
    } else if (configuration === 'squareTruchet') {
      allShapesRef.current = generateSquareTruchetTiling(W, H)
    } else if (configuration.startsWith('penrose')) {
      const sym = parseInt(configuration.slice(6)) || 5
      allShapesRef.current = generateMultigrid(W, H, sym)
    } else if (configuration.startsWith('girih-')) {
      allShapesRef.current = generateGirih(W, H, configuration.slice(6))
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

    transformRef.current = { x: 0, y: 0, scale: 1 }
    draw()
  }, [configuration, shapeSize, subDepth, applyRadius, draw])

  // All canvas interaction: pan/pinch/zoom, parquet handle drag (mouse + touch), cursor feedback.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    // ── coordinate helpers ───────────────────────────────────────────────────
    function cssToWorld(cssX, cssY) {
      const rect = canvas.getBoundingClientRect()
      const { x: px, y: py, scale } = transformRef.current
      return [(cssX - rect.width / 2 - px) / scale, (cssY - rect.height / 2 - py) / scale]
    }

    function getHandleHit(wx, wy) {
      const pd = motifTypeRef.current === 'edge' ? 'none' : parquetDirectionRef.current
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
        if (pts?.length >= 3 && pointInPoly(wx, wy, pts)) {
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
        const dy = (cy - rect.height / 2 - y) / scale
        for (const [pts, meta] of shapesRef.current) {
          if (pts?.length >= 3 && pointInPoly(dx, dy, pts)) {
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
      const dy = (cy - rect.height / 2 - y) / scale
      for (const [pts, meta] of shapesRef.current) {
        if (pts?.length >= 3 && pointInPoly(dx, dy, pts)) {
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
    exportSVG() {
      const canvas = canvasRef.current
      if (!canvas) return
      const W = canvas.width
      const H = canvas.height
      const { x, y, scale } = transformRef.current
      const shapes = shapesRef.current

      const px = n => n.toFixed(4)

      let motifContent = ''
      let fillContent = ''
      const firstMetaSVG = shapes[0]?.[1]
      const isTruchetSVG = firstMetaSVG?.squareTruchet || firstMetaSVG?.truchet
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
        if (islimiRef.current.zellijFill) {
          const { faces, classes } = getHankinRegions(shapes, hankinArgs(0, 1))
          let zellij = ''
          for (let c = 0; c < classes; c++) {
            zellij += `\n    <path d="${loopsToSVG(faces.filter(f => f.cls === c).map(f => f.pts))}" fill="${regionColor(c)}"/>`
          }
          fillContent = zellij + fillContent
        }
        const isIslimi = motifTypeRef.current === 'islimi'
        const showStraps = !isIslimi || islimiRef.current.straps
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
        if (!showStraps) motifContent = ''
        if (isIslimi) motifContent = islimiSVG(islimiFor(shapes, 0, 1), 1.5 / scale) + motifContent
      }

      // Ornament layers: rims and finished straps under the motif lines,
      // echo / guilloché / band patterns over them.
      let finishContent = '', ornamentContent = ''
      const ornData = !isTruchetSVG ? getOrnaments(0, 1) : null
      if (ornData) {
        const orn = ornamentRef.current
        const fillAttr = c => {
          const m = /rgba\(([^,]+),([^,]+),([^,]+),([^)]+)\)/.exec(c.replace(/\s/g, ''))
          return m ? `fill="rgb(${m[1]},${m[2]},${m[3]})" fill-opacity="${m[4]}"` : `fill="${c}"`
        }
        const polyD = pts => 'M' + pts.map(q => `${px(q[0])},${px(q[1])}`).join('L') + 'Z'
        const lineD = pts => 'M' + pts.map(q => `${px(q[0])},${px(q[1])}`).join('L')
        for (const f of ornData.rims) finishContent += `\n    <path d="${polyD(f.pts)}" ${fillAttr(rimColor(orn.finish, f.normal))}/>`
        for (const f of ornData.straps) {
          const mid = [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2]
          finishContent += `\n    <path d="${polyD(f.pts)}" ${fillAttr(strapColor(orn.finish, f.normal, mid, ornData.refLen))}/>`
        }
        const group = (id, list, colour, width) => list.length ? `
  <g id="${id}" fill="none" stroke="${colour}" stroke-width="${px(width / scale)}">
${list.map(pts => `    <path d="${lineD(pts)}"/>`).join('\n')}
  </g>` : ''
        ornamentContent = group('echo', ornData.echo, '#6b6250', 1) +
          group('guilloche', ornData.guilloche, '#3d6d9e', 0.75) +
          group('fret', ornData.band, '#9a6b1c', 1.1)
      }

      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<g transform="translate(${px(W / 2 + x)},${px(H / 2 + y)}) scale(${px(scale)})">${fillContent ? `
  <g id="fills" stroke="none">${fillContent}
  </g>` : ''}${finishContent ? `
  <g id="finish" stroke="none">${finishContent}
  </g>` : ''}
  <g id="motif" fill="none" stroke="#000" stroke-width="${px(1.5 / scale)}">${motifContent}
  </g>${ornamentContent}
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
