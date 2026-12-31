import { useState, useRef, useEffect, useMemo } from 'react'
import StarryCanvas from './StarryCanvas'
import AntwerpCanvas from './AntwerpCanvas'
import TilingThumbnail from './TilingThumbnail'
import GraphPanel from './GraphPanel'
import { GRAPH_PRESETS, compileGraph, sanitizeGraph, tilingOf, withTiling } from './layers/graph.js'
import { VERTEX_COLORS } from './truchet'
import { SQUARE_VERTEX_COLORS } from './squareTruchet'
import { KNOT_DEFAULTS } from './knotFill.js'
import { ARABESQUE_DEFAULTS } from './arabesque.js'
import { NOUVEAU_DEFAULTS } from './nouveau.js'
import { LEAVES_DEFAULTS } from './leaves.js'
import { FLOWERS_DEFAULTS } from './flowers.js'
import './App.css'

const TILING_GROUPS = [
  { label: '1-Uniform',      prefix: '1-Uniform' },
  { label: '2-Uniform',      prefix: '2-Uniform' },
  { label: '3-Uniform',      prefix: '3-Uniform' },
  { label: 'Quasi-periodic', prefix: 'Quasi-periodic' },
  { label: 'Girih',          prefix: 'Girih' },
  { label: 'Dual 1-Uniform (Laves)', prefix: 'Dual 1-Uniform' },
  { label: 'Dual 2-Uniform', prefix: 'Dual 2-Uniform' },
  { label: 'Dual 3-Uniform', prefix: 'Dual 3-Uniform' },
  { label: 'Subdivision',    prefix: 'Subdivision' },
]

// Bonner's pattern families (Islamic Geometric Patterns, 2017), named by the
// angle at which two strands cross at an edge midpoint. In Starry θ is
// measured from the edge's inward normal, so that crossing angle is 2θ:
// acute 36°, median 72°, obtuse 108°. Two-point patterns split each
// crossing into two points along the edge, which is the Inset control.
const BONNER_PRESETS = [
  { key: 'acute',  label: 'Acute',  theta: 18, delta: 0,    title: 'Acute: strands cross at 36°' },
  { key: 'median', label: 'Median', theta: 36, delta: 0,    title: 'Median: strands cross at 72°' },
  { key: 'obtuse', label: 'Obtuse', theta: 54, delta: 0,    title: 'Obtuse: strands cross at 108°' },
  { key: 'two',    label: '2-point', theta: 36, delta: 0.4, title: 'Two-point: two crossings per edge' },
]

// Polygon class names for the per-side θ sliders.
const SIDE_NAMES = { 3: 'Tri', 4: 'Quad', 5: 'Pent', 6: 'Hex', 7: 'Hept', 8: 'Oct', 9: '9-gon', 10: 'Dec', 12: 'Dodec' }

function tilingShortLabel(label) {
  return label
    .replace(/^(Dual )?\d+-Uniform:\s*/, '')
    .replace(/^Quasi-periodic:\s*/, '')
    .replace(/^Girih:\s*/, '')
    .replace(/^Subdivision:\s*/, '')
}

const TILINGS = [
  // ── 1-Uniform (Archimedean) ──────────────────────────────────────────────
  { label: '1-Uniform: 3⁶ — Triangular',                config: '3/m30/r(h2)',    truchetConfig: 'truchet' },
  { label: '1-Uniform: 4⁴ — Square',                     config: '4/m45/r(h1)',    truchetConfig: 'squareTruchet' },
  { label: '1-Uniform: 6³ — Hexagonal',                  config: '6/m30/r(h1)' },
  { label: '1-Uniform: (3.6)² — Trihexagonal',           config: '6-3-6/m30/r(v4)' },
  { label: '1-Uniform: 3.4.6.4 — Rhombitrihexagonal',    config: '6-4-3/m30/r(c2)' },
  { label: '1-Uniform: 4.6.12 — Truncated Trihexagonal', config: '12-6,4/m30/r(c2)' },
  { label: '1-Uniform: 3.12² — Truncated Hexagonal',     config: '12-3/m30/r(h3)' },
  { label: '1-Uniform: 4.8² — Truncated Square',         config: '8-4/m90/r(h4)' },
  { label: '1-Uniform: 3³.4² — Elongated Triangular',    config: '4-3/m90/r(h2)' },
  { label: '1-Uniform: 3⁴.6 — Snub Hexagonal',           config: '6-3-3/r60/r(h5)' },
  // ── 2-Uniform ────────────────────────────────────────────────────────────
  { label: '2-Uniform: 3⁶; 3².4.3.4',                   config: '3-4-3/m30/r(c3)' },
  { label: '2-Uniform: 3.4.6.4; 3².4.3.4',               config: '6-4-3,3/m30/r(h1)' },
  { label: '2-Uniform: 3⁶; 3².6²',                       config: '3-6/m30/r(c2)' },
  { label: '2-Uniform: [3⁶; 3⁴.6]¹',                    config: '6-3,3-3/m30/r(h1)' },
  { label: '2-Uniform: [3⁶; 3⁴.6]²',                    config: '6-3-3,3-3/r60/r(h8)' },
  { label: '2-Uniform: 3².6²; 3⁴.6',                     config: '6-3/m90/r(h1)' },
  { label: '2-Uniform: 3.6.3.6; 3².6²',                  config: '6-3,6/m90/r(h3)' },
  { label: '2-Uniform: [3.4².6; 3.6.3.6]²',              config: '6-3,4/m90/r(h4)' },
  { label: '2-Uniform: [3³.4²; 3².4.3.4]¹',              config: '4-3,3-4,3/r90/m(h3)' },
  { label: '2-Uniform: [4⁴; 3³.4²]¹',                    config: '4-3/m(h4)/m(h3)/r(h2)' },
  { label: '2-Uniform: [4⁴; 3³.4²]²',                    config: '4-4-3-3/m90/r(h3)' },
  { label: '2-Uniform: [3⁶; 3³.4²]¹',                    config: '4-3,4-3,3/m90/r(h3)' },
  { label: '2-Uniform: [3⁶; 3³.4²]²',                    config: '4-3-3-3/m90/r(h7)/r(h5)' },
  // ── 3-Uniform (2 vertex types) ───────────────────────────────────────────
  { label: '3-Uniform: [(3⁶)²; 3⁴.6]¹',                 config: '6-3-3/m30/r(v3)' },
  { label: '3-Uniform: 3⁶; (3².4.3.4)²',                 config: '3-4-3,3/m30/m(h2)' },
  { label: '3-Uniform: [3³.4²; (4⁴)²]¹',                 config: '4-4-4-3/m90/r(h4)' },
  { label: '3-Uniform: [(3³.4²)²; 4⁴]¹',                 config: '4-4-3-3-4/m90/r(h10)/r(c3)' },
  { label: '3-Uniform: [(3⁶)²; 3³.4²]²',                 config: '4-3-3-3-3/m90/r(h2)/m(h22)' },
  { label: '3-Uniform: (3.4.6.4)²; 3.4².6',              config: '6-4-3,4-6,3/m30/r(c2)' },
  // ── 3-Uniform (3 vertex types) ───────────────────────────────────────────
  { label: '3-Uniform: 3.4².6; 3.6.3.6; 4.6.12',         config: '12-6,4-3,3,4/m30/r(c5)' },
  { label: '3-Uniform: 3⁶; 3².4.12; 4.6.12',             config: '12-3,4,6-3/m60/m(c5)' },
  { label: '3-Uniform: 3⁶; 3².4.3.4; 3.4².6',            config: '3-4-3,4-6/m30/r(c5)' },
  { label: '3-Uniform: 3⁶; 3³.4²; 3².4.3.4',             config: '3-4-3-3/m30/r(h6)' },
  { label: '3-Uniform: 3⁶; 3³.4²; 3.4.6.4',              config: '6-4-3,4-3,3/m30/r(c5)' },
  { label: '3-Uniform: [3⁶; 3³.4²; 4⁴]²',                config: '4-4-3-3-3/m90/r(h9)/r(h3)' },
  { label: '3-Uniform: [3⁶; 3⁴.6; 3².6²]³',              config: '6-3-3/m90/r(h2)' },
  { label: '3-Uniform: [3⁶; 3⁴.6; 3.6.3.6]³',            config: '3-3-6/r60/r(v4)' },
  { label: '3-Uniform: [3².6²; 3.6.3.6; 6³]¹',           config: '6-6-3,3,3/r60/r(h2)' },
  // ── Quasi-periodic ───────────────────────────────────────────────────────
  { label: 'Quasi-periodic: 5-fold (Penrose P3)',          config: 'penrose' },
  { label: 'Quasi-periodic: 7-fold',                       config: 'penrose7' },
  { label: 'Quasi-periodic: 8-fold (Ammann-Beenker)',      config: 'penrose8' },
  { label: 'Quasi-periodic: 7-fold sub-grid (14-gons)',    config: 'subgrid7' },
  { label: 'Quasi-periodic: 5-fold sub-grid (10-gons)',    config: 'subgrid5' },
  { label: 'Quasi-periodic: 8-fold sub-grid (8-gons)',     config: 'subgrid8' },
  // ── Girih (Persian strapwork tiles) ──────────────────────────────────────
  { label: 'Girih: Decagons & Bowties',                    config: 'girih-db' },
  { label: 'Girih: Decagons, Hexagons & Bowties',          config: 'girih-dhb' },
  { label: 'Girih: Rosette — radial, aperiodic',           config: 'girih-rosette' },
  { label: 'Girih: Wreath — radial, aperiodic',            config: 'girih-wreath' },
  // ── Self-similar subdivision (substitution tilings, mixed scales) ────────
  { label: 'Subdivision: Penrose — finer at centre',       config: 'sub-penrose-centre' },
  { label: 'Subdivision: Penrose — finer at rim',          config: 'sub-penrose-rim' },
  { label: 'Subdivision: Penrose — random depth',          config: 'sub-penrose-random' },
  { label: 'Subdivision: Penrose — uniform',               config: 'sub-penrose-uniform' },
  { label: 'Subdivision: Squares — finer at centre',       config: 'sub-square-centre' },
  { label: 'Subdivision: Squares — random depth',          config: 'sub-square-random' },
  { label: 'Subdivision: Triangles — finer at centre',     config: 'sub-triangle-centre' },
  { label: 'Subdivision: Triangles — random depth',        config: 'sub-triangle-random' },
]

// ── Duals ────────────────────────────────────────────────────────────────────
// Each uniform tiling's dual joins the centres of adjacent tiles (src/dual.js).
// The duals of 3⁶, 4⁴ and 6³ are 6³, 4⁴ and 3⁶, already in the list above, so
// they are left out. The Archimedean duals are the Laves tilings; their faces
// are named by the vertex figure they surround (V3.6.3.6 etc.). Appended after
// the base list so existing tiling indices are unchanged.
const SELF_LISTED_DUALS = new Set(['3/m30/r(h2)', '4/m45/r(h1)', '6/m30/r(h1)'])
// Antwerp stops these two after the seed patch (ErrorTransformNoChange), so
// their duals would be a handful of faces; leave them out until the base
// configs are fixed.
const BROKEN_BASES = new Set(['6-3-3/m30/r(v3)', '3-3-6/r60/r(v4)'])
// Built directly from 6³ (see src/dual.js): the trihexagonal config above
// hits the same antwerp error.
const DUAL_CONFIG_OVERRIDES = { '6-3-6/m30/r(v4)': 'dual:rhombille' }
const LAVES_NAMES = {
  '6-3-6/m30/r(v4)':  'V(3.6)² — Rhombille',
  '6-4-3/m30/r(c2)':  'V3.4.6.4 — Deltoidal Trihexagonal',
  '12-6,4/m30/r(c2)': 'V4.6.12 — Kisrhombille',
  '12-3/m30/r(h3)':   'V3.12² — Triakis Triangular',
  '8-4/m90/r(h4)':    'V4.8² — Tetrakis Square',
  '4-3/m90/r(h2)':    'V3³.4² — Prismatic Pentagonal',
  '6-3-3/r60/r(h5)':  'V3⁴.6 — Floret Pentagonal',
}
TILINGS.push(...TILINGS
  .filter(t => /^\d-Uniform:/.test(t.label) && !SELF_LISTED_DUALS.has(t.config) && !BROKEN_BASES.has(t.config))
  .map(t => {
    const [kind, name] = t.label.split(/:\s*/)
    return {
      label: `Dual ${kind}: ${LAVES_NAMES[t.config] ?? name}`,
      config: DUAL_CONFIG_OVERRIDES[t.config] ?? `dual:${t.config}`,
    }
  }))

export default function App() {
  const canvasRef = useRef(null)
  const [tilingIndex, setTilingIndexState] = useState(0)
  const [motifType, setMotifType] = useState('hankin') // 'hankin' | 'rosette' | 'celtic' | 'truchet' | 'edge' | 'kufic' | 'knot' | 'arabesque' | 'nouveau' | 'leaves' | 'flowers'
  const [showMotif, setShowMotif] = useState(true)
  const [thetaDeg, setThetaDeg] = useState(45)
  const [parquetDirection, setParquetDirection] = useState('none')
  const [parquetFunction, setParquetFunction] = useState('wave-ltr')
  const [animSpeed, setAnimSpeed] = useState(1)
  const [thetaMinDeg, setThetaMinDeg] = useState(30)
  const [thetaMaxDeg, setThetaMaxDeg] = useState(60)
  const [linearAngle, setLinearAngle] = useState(0)
  const [parquetCenterX, setParquetCenterX] = useState(0)
  const [parquetCenterY, setParquetCenterY] = useState(0)
  const [ellipseAngle, setEllipseAngle] = useState(0)
  const [ellipseMajorScale, setEllipseMajorScale] = useState(1.0)
  const [ellipseMinorScale, setEllipseMinorScale] = useState(1.0)
  const [radius, setRadius] = useState(0.15)
  const [delta, setDelta] = useState(0)
  const [debug, setDebug] = useState(false)
  const [thick, setThick] = useState(false)
  const [bandWidth, setBandWidth] = useState(0.2)
  const [skip, setSkip] = useState(0)
  const [truchetSpiral, setTruchetSpiral] = useState(0)  // 0 = rings, ±1 = spiral chirality
  const [celticRibbon, setCelticRibbon] = useState(true)
  const [celticWidth, setCelticWidth] = useState(0.18)
  const [celticTension, setCelticTension] = useState(0.66)
  const [celticGap, setCelticGap] = useState(0.04)
  const [breakProb, setBreakProb] = useState(0.2)
  const [breakSymmetric, setBreakSymmetric] = useState(true)
  const breakSeedRef = useRef(1)
  // Edge-arc Truchet ("Truchet (edge arcs)") — works on every tiling.
  const [edgePoints, setEdgePoints] = useState(1)         // connection points per edge
  const [edgeSeed, setEdgeSeed] = useState(1)             // fixed default → deterministic first render
  const [edgeStyle, setEdgeStyle] = useState('line')      // 'line' | 'ribbon'
  const [edgeWidth, setEdgeWidth] = useState(0.5)         // ribbon width, fraction of point spacing
  const [subDepth, setSubDepth] = useState(2)           // subdivision: extra levels
  const [edgeWeave, setEdgeWeave] = useState(false)       // allow crossings, woven over/under
  const [rosetteQ, setRosetteQ] = useState(1)             // rosette petals: 0 = plain star, 1 = Lee rosette
  // Kufic labyrinth: packed square cells per tile, maze corridors at half a cell.
  const [kuficCells, setKuficCells] = useState(5)           // cells per reference edge length
  const [kuficStraight, setKuficStraight] = useState(0.8)   // maze straightness bias
  const [kuficFrame, setKuficFrame] = useState(true)        // solid frame per tile (off: even bands across edges)
  const [kuficSymmetric, setKuficSymmetric] = useState(true) // rotationally symmetric glyphs
  const [kuficVary, setKuficVary] = useState(false)         // a different maze in every tile
  const [kuficGlobal, setKuficGlobal] = useState(false)     // one axis-aligned lattice for the whole patch
  const [kuficSeed, setKuficSeed] = useState(1)
  const [kuficInk, setKuficInk] = useState('gold')          // 'gold' | 'tiles'
  const [kuficOutline, setKuficOutline] = useState('none')  // tile outline: 'none' | 'line' | 'band'
  const [kuficOutlineWidth, setKuficOutlineWidth] = useState(0.5) // band width in cells
  // Knotwork fill: a Celtic knot in every tile (src/knotFill.js).
  const [knotOpts, setKnotOpts] = useState({ ...KNOT_DEFAULTS })
  const setKnot = (key, value) => setKnotOpts(o => ({ ...o, [key]: typeof value === 'function' ? value(o[key]) : value }))
  // Art nouveau fill: whiplash curves and tile-fitted plants (src/nouveau.js).
  const [nouveauOpts, setNouveauOpts] = useState({ ...NOUVEAU_DEFAULTS })
  const setNouveau = (key, value) => setNouveauOpts(o => ({ ...o, [key]: typeof value === 'function' ? value(o[key]) : value }))
  // Leaves fill: leaves drawn to fit every tile (src/leaves.js).
  const [leavesOpts, setLeavesOpts] = useState({ ...LEAVES_DEFAULTS })
  const setLeaves = (key, value) => setLeavesOpts(o => ({ ...o, [key]: typeof value === 'function' ? value(o[key]) : value }))
  // Flowers fill: one flower sharing out every tile (src/flowers.js).
  const [flowersOpts, setFlowersOpts] = useState({ ...FLOWERS_DEFAULTS })
  const setFlowers = (key, value) => setFlowersOpts(o => ({ ...o, [key]: typeof value === 'function' ? value(o[key]) : value }))
  // Arabesque fill: scrolling stems, leaves and flowers in every tile (src/arabesque.js).
  const [arabesqueOpts, setArabesqueOpts] = useState({ ...ARABESQUE_DEFAULTS })
  const setAra = (key, value) => setArabesqueOpts(o => ({ ...o, [key]: typeof value === 'function' ? value(o[key]) : value }))
  // Render path: 'legacy' draw code or the 'layers' engine (src/layers). Both
  // should draw identical pixels; the toggle is for side-by-side comparison
  // while the engine takes over. ?engine=layers in the URL or a saved choice
  // picks the starting value.
  const [engine, setEngine] = useState(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('engine')
    const v = fromUrl ?? window.localStorage?.getItem('starry.engine')
    return v === 'layers' ? 'layers' : 'legacy'
  })
  useEffect(() => { window.localStorage?.setItem('starry.engine', engine) }, [engine])
  // Layer graph (Layers tab): a node graph of layers, compiled to an engine
  // stack and drawn instead of the Motif / Style controls when "Draw: Graph"
  // is on. Saved between visits.
  const [layerGraph, setLayerGraph] = useState(() => {
    try {
      const saved = sanitizeGraph(JSON.parse(window.localStorage?.getItem('starry.graph') ?? 'null'))
      if (saved) return saved
    } catch { /* fall through to the preset */ }
    return GRAPH_PRESETS[0].make()
  })
  const [useStack, setUseStack] = useState(() => new URLSearchParams(window.location.search).get('stack') === '1')
  const [stackError, setStackError] = useState(null)
  useEffect(() => { window.localStorage?.setItem('starry.graph', JSON.stringify(layerGraph)) }, [layerGraph])
  // Node positions don't change the picture: recompile only when the wiring
  // or params do, so dragging a node doesn't redraw the canvas.
  const graphKey = JSON.stringify(layerGraph.nodes.map(({ x, y, ...rest }) => rest)) // eslint-disable-line no-unused-vars
  const compiledGraph = useMemo(() => compileGraph(layerGraph), [graphKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // What the canvas found out while drawing (a subtiling that doesn't fit),
  // shown on the nodes next to the wiring problems.
  const [stackNotes, setStackNotes] = useState({})
  const graphProblems = useMemo(() => new Map([...Object.entries(stackNotes), ...compiledGraph.problems]),
    [stackNotes, compiledGraph])

  // The base tiling lives in two places that follow each other: the Tiling tab
  // and the graph's Tiling node, so a saved graph or preset brings its own.
  const setTilingIndex = index => {
    setTilingIndexState(index)
    setLayerGraph(g => withTiling(g, TILINGS[index].config))
  }
  const graphTiling = tilingOf(layerGraph)
  const graphDraws = useStack && engine === 'layers'
  useEffect(() => {
    if (!graphDraws || !graphTiling) return
    const index = TILINGS.findIndex(t => t.config === graphTiling)
    if (index >= 0) setTilingIndexState(index)
  }, [graphDraws, graphTiling])
  const chooseUseStack = on => {
    setUseStack(on)
    if (on) setEngine('layers')   // the stack only exists on the engine path
  }
  // Cut-paper render: strands drawn as one solid region for paper cutting.
  const [cutPaper, setCutPaper] = useState(false)
  const [cutWidth, setCutWidth] = useState(0.1)          // strand width, fraction of edge length
  const [cutFrameShape, setCutFrameShape] = useState('outline') // 'none' | 'outline' | 'rect' | 'circle'
  const [cutFrameWidth, setCutFrameWidth] = useState(0.1)  // frame thickness, fraction of edge length
  const [cutFrameRatio, setCutFrameRatio] = useState('5:4')
  const [cutFramePortrait, setCutFramePortrait] = useState(true)
  const [cutFrameSize, setCutFrameSize] = useState(0.9)    // fraction of the largest frame the patch covers
  const cutFrame = useMemo(() => ({
    shape: cutFrameShape, width: cutFrameWidth, ratio: cutFrameRatio,
    portrait: cutFramePortrait, size: cutFrameSize,
  }), [cutFrameShape, cutFrameWidth, cutFrameRatio, cutFramePortrait, cutFrameSize])
  // Motif research quick wins
  const [starFill, setStarFill] = useState(false)           // Hankin: fill each tile's central star
  const [laceria, setLaceria] = useState(false)             // Hankin thick: inlaid centreline
  const [showTilingGuide, setShowTilingGuide] = useState(true)
  const [showAmbo, setShowAmbo] = useState(false)           // midpoint-to-midpoint guide lines
  const [perSideTheta, setPerSideTheta] = useState(false)   // separate θ per polygon class
  const [sideThetaDeg, setSideThetaDeg] = useState({})      // side count → degrees
  const [sideCounts, setSideCounts] = useState([])          // side counts in the current tiling
  const [regionFill, setRegionFill] = useState(false) // two-colour faces (Celtic, Edge arcs)
  const [activeTab, setActiveTab] = useState('motif')
  const [tilingScrolled, setTilingScrolled] = useState(false)
  const [selectedTileIdx, setSelectedTileIdx] = useState(-1)
  const selectedTilingRef = useRef(null)
  const [selectedTileMeta, setSelectedTileMeta] = useState(null)

  const currentTiling   = TILINGS[tilingIndex]
  const hasTruchet      = !!currentTiling.truchetConfig
  const isAnyTruchet    = motifType === 'truchet' && hasTruchet
  const effectiveConfig = isAnyTruchet ? currentTiling.truchetConfig : currentTiling.config
  const isTruchet       = effectiveConfig === 'truchet'
  const isSquareTruchet = effectiveConfig === 'squareTruchet'
  const isCeltic        = motifType === 'celtic'
  const isEdgeTruchet   = motifType === 'edge'
  const isRosette       = motifType === 'rosette'
  const isKufic         = motifType === 'kufic'
  const isKnot          = motifType === 'knot'
  const isNouveau       = motifType === 'nouveau'
  const isLeaves        = motifType === 'leaves'
  const isFlowers       = motifType === 'flowers'
  const isArabesque     = motifType === 'arabesque'

  const thetaBySides = useMemo(() => {
    if (!perSideTheta || parquetDirection !== 'none') return null
    const out = {}
    for (const n of sideCounts) out[n] = (sideThetaDeg[n] ?? thetaDeg) * Math.PI / 180
    return out
  }, [perSideTheta, parquetDirection, sideCounts, sideThetaDeg, thetaDeg])

  const maxEdgePoints = edgeWeave ? 6 : 20

  function applyPreset(p) {
    setParquetDirection('none')
    setPerSideTheta(false)
    setThetaDeg(p.theta)
    setDelta(p.delta)
  }

  function toggleTab(tab) {
    if (tab !== 'tiling') setTilingScrolled(false)
    setActiveTab(t => t === tab ? null : tab)
  }

  function onInnerScroll(e) {
    if (activeTab !== 'tiling') return
    setTilingScrolled(e.currentTarget.scrollTop > 30)
  }

  function updateTileMeta(updates) {
    if (selectedTileIdx < 0) return
    canvasRef.current?.updateTileMeta(selectedTileIdx, updates)
    setSelectedTileMeta(prev => ({ ...prev, ...updates }))
  }

  useEffect(() => {
    if (!isTruchet) return
    function handleKeyDown(e) {
      if (selectedTileIdx < 0 || !selectedTileMeta) return

      if (e.key === 'w' || e.key === 'W') {
        e.preventDefault()
        const newStartPt = (selectedTileMeta.startPt + 1) % 3
        canvasRef.current?.updateTileMeta(selectedTileIdx, { startPt: newStartPt })
        setSelectedTileMeta(prev => ({ ...prev, startPt: newStartPt }))
        return
      }
      if (e.key === 'q' || e.key === 'Q') {
        e.preventDefault()
        const newStartPt = (selectedTileMeta.startPt + 2) % 3
        canvasRef.current?.updateTileMeta(selectedTileIdx, { startPt: newStartPt })
        setSelectedTileMeta(prev => ({ ...prev, startPt: newStartPt }))
        return
      }
      if (e.key === 'Backspace') {
        e.preventDefault()
        const updates = { suppressA: true, suppressB: true, suppressC: true }
        canvasRef.current?.updateTileMeta(selectedTileIdx, updates)
        setSelectedTileMeta(prev => ({ ...prev, ...updates }))
        return
      }
      const ARC_TOGGLE = { a: 'suppressA', s: 'suppressB', d: 'suppressC' }
      const arcKey = ARC_TOGGLE[e.key.toLowerCase()]
      if (arcKey) {
        e.preventDefault()
        const newVal = !selectedTileMeta[arcKey]
        canvasRef.current?.updateTileMeta(selectedTileIdx, { [arcKey]: newVal })
        setSelectedTileMeta(prev => ({ ...prev, [arcKey]: newVal }))
        return
      }

      const DIRS = {
        ArrowRight: [1, 0], ArrowLeft: [-1, 0],
        ArrowDown:  [0, 1], ArrowUp:   [0, -1],
      }
      const dir = DIRS[e.key]
      if (!dir) return
      e.preventDefault()

      const shapes = canvasRef.current?.getShapes()
      if (!shapes) return
      const currentShape = shapes[selectedTileIdx]
      if (!currentShape?.[0] || currentShape[0].length < 3) return

      const pts0 = currentShape[0]
      const n0 = pts0.length
      const cx = pts0.reduce((s, p) => s + p[0], 0) / n0
      const cy = pts0.reduce((s, p) => s + p[1], 0) / n0

      let bestIdx = -1
      let bestScore = -Infinity
      for (const [pts, meta] of shapes) {
        if (meta._idx === selectedTileIdx) continue
        if (!pts || pts.length < 3) continue
        const n = pts.length
        const tx = pts.reduce((s, p) => s + p[0], 0) / n
        const ty = pts.reduce((s, p) => s + p[1], 0) / n
        const dx = tx - cx
        const dy = ty - cy
        const dot = dx * dir[0] + dy * dir[1]
        if (dot <= 0) continue
        const score = dot / (dx * dx + dy * dy)
        if (score > bestScore) { bestScore = score; bestIdx = meta._idx }
      }

      if (bestIdx >= 0) {
        const meta = canvasRef.current.getTileMeta(bestIdx)
        setSelectedTileIdx(bestIdx)
        setSelectedTileMeta(meta)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isTruchet, selectedTileIdx, selectedTileMeta])

  useEffect(() => {
    // Subdivision tilings are about the change of scale across the canvas,
    // so they open showing the whole patch.
    setRadius(TILINGS[tilingIndex].config.startsWith('sub-') ? 1 : 0.15)
    if (!TILINGS[tilingIndex].truchetConfig) setMotifType(t => t === 'truchet' ? 'hankin' : t)
  }, [tilingIndex])

  // Scroll the selected tiling into view after the panel opens
  useEffect(() => {
    if (activeTab !== 'tiling') return
    const timer = setTimeout(() => {
      selectedTilingRef.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    }, 290)
    return () => clearTimeout(timer)
  }, [activeTab])

  // The Tiling tab's controls; the graph's Tiling node shows the same ones.
  const tilingScale = (
    <>
      <div className="prop-row">
        <span className="prop-label">Scale</span>
        <div className="prop-control">
          <input id="radius-slider" type="range" min={0.05} max={1} step={0.05}
            value={radius} onChange={e => setRadius(Number(e.target.value))} />
        </div>
        <span className="prop-value">{Math.round(radius * 100)}%</span>
      </div>

      {currentTiling.config.startsWith('sub-') && (
        <div className="prop-row">
          <span className="prop-label">Depth</span>
          <div className="prop-control">
            <input id="sub-depth-slider" type="range" min={0} max={4} step={1}
              value={subDepth} onChange={e => setSubDepth(Number(e.target.value))} />
          </div>
          <span className="prop-value">{subDepth}</span>
        </div>
      )}
    </>
  )
  const tilingGrid = TILING_GROUPS.map(group => {
    const items = TILINGS
      .map((t, i) => ({ ...t, index: i }))
      .filter(t => t.label.startsWith(group.prefix))
    if (items.length === 0) return null
    return (
      <div key={group.label} className="tiling-group">
        <div className="tiling-group-label">{group.label}</div>
        <div className="tiling-grid">
          {items.map(({ config, label, index }) => (
            <button
              key={index}
              ref={index === tilingIndex ? selectedTilingRef : null}
              className={`tiling-thumb-item${index === tilingIndex ? ' selected' : ''}`}
              onClick={() => setTilingIndex(index)}
              title={label}
            >
              <TilingThumbnail configuration={config} size={72} />
              <span className="tiling-thumb-label">{tilingShortLabel(label)}</span>
            </button>
          ))}
        </div>
      </div>
    )
  })

  const panelOpen = activeTab !== null

  // On narrow screens the drawer sits over the middle of the canvas: shift the
  // view up by half its height so the pattern stays centred in what's visible.
  // At >= 900 px the drawer docks to the right and nothing moves, except on the
  // Layers tab, where it spans the full width and covers the middle again.
  const drawerRef = useRef(null)
  const [viewShiftY, setViewShiftY] = useState(0)
  useEffect(() => {
    const el = drawerRef.current
    if (!el) return
    const update = () => {
      const covered = window.innerWidth < 900 || el.classList.contains('drawer-wide')
        ? el.getBoundingClientRect().height : 0
      setViewShiftY(-Math.round(covered / 2))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    window.addEventListener('resize', update)
    return () => { ro.disconnect(); window.removeEventListener('resize', update) }
  }, [activeTab])

  return (
    <div className="app">
      <StarryCanvas />

      <div className="canvas-layer">
        <AntwerpCanvas
          ref={canvasRef}
          viewShiftY={viewShiftY}
          configuration={effectiveConfig}
          mode="motif"
          theta={thetaDeg * Math.PI / 180}
          parquetDirection={parquetDirection}
          thetaMin={thetaMinDeg * Math.PI / 180}
          thetaMax={thetaMaxDeg * Math.PI / 180}
          radius={radius}
          delta={delta}
          debug={debug}
          thick={thick}
          bandWidth={bandWidth}
          overlap={thick}
          overlapGap={0}
          showMotif={showMotif}
          parquetFunction={parquetFunction}
          animSpeed={animSpeed}
          linearAngle={linearAngle}
          centerX={parquetCenterX}
          centerY={parquetCenterY}
          ellipseAngle={ellipseAngle}
          ellipseMajorScale={ellipseMajorScale}
          ellipseMinorScale={ellipseMinorScale}
          skip={skip}
          truchetSpiral={truchetSpiral}
          motifType={isAnyTruchet ? 'truchet' : motifType}
          celticRibbon={celticRibbon}
          celticWidth={celticWidth}
          celticTension={celticTension}
          celticGap={celticGap}
          edgePoints={edgePoints}
          edgeSeed={edgeSeed}
          edgeStyle={edgeStyle}
          edgeWidth={edgeWidth}
          edgeWeave={edgeWeave}
          engine={engine}
          customStack={engine === 'layers' && useStack ? compiledGraph.stack : null}
          onStackError={setStackError}
          onStackNotes={setStackNotes}
          cutPaper={cutPaper && !isAnyTruchet}
          cutWidth={cutWidth}
          cutFrame={cutFrame}
          kuficCells={kuficCells}
          kuficStraight={kuficStraight}
          kuficFrame={kuficFrame}
          kuficSymmetric={kuficSymmetric}
          kuficVary={kuficVary}
          kuficGlobal={kuficGlobal}
          kuficSeed={kuficSeed}
          kuficInk={kuficInk}
          kuficOutline={kuficOutline}
          kuficOutlineWidth={kuficOutlineWidth}
          knotOpts={knotOpts}
          arabesqueOpts={arabesqueOpts}
          nouveauOpts={nouveauOpts}
          leavesOpts={leavesOpts}
          flowersOpts={flowersOpts}
          starFill={starFill && !isRosette}
          laceria={laceria}
          hideTiling={!showTilingGuide}
          showAmbo={showAmbo}
          thetaBySides={thetaBySides}
          regionFill={regionFill}
          onSideCounts={setSideCounts}
          subDepth={subDepth}
          rosetteQ={rosetteQ}
          onParquetParamChange={updates => {
            if (updates.linearAngle !== undefined) setLinearAngle(updates.linearAngle)
            if (updates.centerX !== undefined) setParquetCenterX(updates.centerX)
            if (updates.centerY !== undefined) setParquetCenterY(updates.centerY)
            if (updates.ellipseAngle !== undefined) setEllipseAngle(updates.ellipseAngle)
            if (updates.ellipseMajorScale !== undefined) setEllipseMajorScale(updates.ellipseMajorScale)
            if (updates.ellipseMinorScale !== undefined) setEllipseMinorScale(updates.ellipseMinorScale)
          }}
          onTileClick={(idx, meta) => {
            setSelectedTileIdx(idx)
            setSelectedTileMeta(meta)
          }}
          selectedTileIdx={selectedTileIdx}
        />
      </div>

      {/* ── 3-tab bottom drawer ── */}
      <div ref={drawerRef} className={`drawer${activeTab === 'layers' ? ' drawer-wide' : ''}`}>

        <div className={`drawer-panel${panelOpen ? ' open' : ''}`}>
          <div
            className={`drawer-panel-inner${activeTab === 'tiling' && tilingScrolled ? ' tiling-expanded' : ''}${activeTab === 'layers' ? ' layers-expanded' : ''}`}
            onScroll={onInnerScroll}
          >

            {/* ── TILING TAB ────────────────────────────────────────────── */}
            {activeTab === 'tiling' && (
              <>
                {tilingScale}

                <div className="prop-section" />

                {tilingGrid}
              </>
            )}

            {/* ── MOTIF TAB ─────────────────────────────────────────────── */}
            {activeTab === 'motif' && (
              <>
                <div className="prop-row">
                  <span className="prop-label">Type</span>
                  <div className="prop-control">
                    <div className="seg-ctrl motif-types">
                      <button className={motifType === 'hankin' ? 'active' : ''}
                        onClick={() => { setMotifType('hankin'); setSelectedTileIdx(-1); setSelectedTileMeta(null) }}>
                        Hankin
                      </button>
                      <button id="motif-rosette" className={motifType === 'rosette' ? 'active' : ''}
                        title="Lee rosettes in regular tiles with 7+ sides; Hankin stars elsewhere"
                        onClick={() => {
                          setMotifType('rosette'); setSelectedTileIdx(-1); setSelectedTileMeta(null)
                          const lee = canvasRef.current?.leeAngleDeg()
                          if (lee) setThetaDeg(lee)
                        }}>
                        Rosette
                      </button>
                      <button className={motifType === 'celtic' ? 'active' : ''}
                        onClick={() => { setMotifType('celtic'); setSelectedTileIdx(-1); setSelectedTileMeta(null) }}>
                        Celtic
                      </button>
                      {hasTruchet && (
                        <button className={motifType === 'truchet' ? 'active' : ''}
                          onClick={() => { setMotifType('truchet'); setSelectedTileIdx(-1); setSelectedTileMeta(null) }}>
                          Truchet
                        </button>
                      )}
                      <button className={motifType === 'edge' ? 'active' : ''} title="Truchet (edge arcs)"
                        onClick={() => { setMotifType('edge'); setSelectedTileIdx(-1); setSelectedTileMeta(null) }}>
                        Edge arcs
                      </button>
                      <button id="motif-kufic" className={motifType === 'kufic' ? 'active' : ''}
                        title="Square-Kufic labyrinth: a maze of even-width corridors in every tile"
                        onClick={() => { setMotifType('kufic'); setSelectedTileIdx(-1); setSelectedTileMeta(null) }}>
                        Kufic
                      </button>
                      <button id="motif-knot" className={motifType === 'knot' ? 'active' : ''}
                        title="Knotwork: a Celtic knot filling every tile"
                        onClick={() => { setMotifType('knot'); setSelectedTileIdx(-1); setSelectedTileMeta(null) }}>
                        Knotwork
                      </button>
                      <button id="motif-arabesque" className={motifType === 'arabesque' ? 'active' : ''}
                        title="Arabesque: scrolling stems, leaves and flowers filling every tile"
                        onClick={() => { setMotifType('arabesque'); setSelectedTileIdx(-1); setSelectedTileMeta(null) }}>
                        Arabesque
                      </button>
                      <button id="motif-nouveau" className={motifType === 'nouveau' ? 'active' : ''}
                        title="Art nouveau: whiplash curves flowing round flowers and leaves that fit their tile"
                        onClick={() => { setMotifType('nouveau'); setSelectedTileIdx(-1); setSelectedTileMeta(null) }}>
                        Nouveau
                      </button>
                      <button id="motif-leaves" className={motifType === 'leaves' ? 'active' : ''}
                        title="Leaves: leaves that swell to fill their tile"
                        onClick={() => { setMotifType('leaves'); setSelectedTileIdx(-1); setSelectedTileMeta(null) }}>
                        Leaves
                      </button>
                      <button id="motif-flowers" className={motifType === 'flowers' ? 'active' : ''}
                        title="Flowers: one off-centre flower per tile, its petals filling the whole tile"
                        onClick={() => { setMotifType('flowers'); setSelectedTileIdx(-1); setSelectedTileMeta(null) }}>
                        Flowers
                      </button>
                    </div>
                  </div>
                </div>

                {isRosette && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Petals</span>
                      <div className="prop-control">
                        <input id="rosette-q-slider" type="range" min={0} max={1} step={0.01}
                          title="0 = plain star, 1 = Lee rosette with parallel-sided petals"
                          value={rosetteQ} onChange={e => setRosetteQ(Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{rosetteQ.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Angle</span>
                      <div className="prop-control">
                        <button id="rosette-lee-angle" className="action-btn"
                          title="Set the strap angle to Lee's classic rosette angle for the largest tile"
                          onClick={() => { const lee = canvasRef.current?.leeAngleDeg(); if (lee) setThetaDeg(lee) }}>
                          Classic
                        </button>
                      </div>
                      <span className="prop-value">{thetaDeg}°</span>
                    </div>
                    <div className="empty-hint">Rosettes fill regular tiles with 7+ sides; other tiles keep Hankin stars</div>
                    <div className="prop-section" />
                  </>
                )}

                {isEdgeTruchet && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Points</span>
                      <div className="prop-control">
                        <input id="edge-points-slider" type="range" min={1} max={maxEdgePoints} step={1}
                          title="Connection points per edge"
                          value={Math.min(edgePoints, maxEdgePoints)}
                          onChange={e => setEdgePoints(Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{Math.min(edgePoints, maxEdgePoints)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Paths</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button className={!edgeWeave ? 'active' : ''} onClick={() => setEdgeWeave(false)}
                            title="Non-crossing matching inside each tile">Separate</button>
                          <button className={edgeWeave ? 'active' : ''}
                            onClick={() => { setEdgeWeave(true); setEdgePoints(k => Math.min(k, 6)) }}
                            title="Any matching; crossings woven over/under (up to 6 points)">Woven</button>
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Random</span>
                      <div className="prop-control">
                        <button className="action-btn"
                          onClick={() => setEdgeSeed(s => (s * 1103515245 + 12345) % 2147483647 || 1)}>
                          Reshuffle
                        </button>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Regions</span>
                      <div className="prop-control">
                        <button id="edge-regions-toggle"
                          className={`toggle-switch${regionFill ? ' on' : ''}`}
                          onClick={() => setRegionFill(v => !v)}
                          aria-label="Two-colour regions" title="Colour the faces between arcs in two colours">
                          <span className="toggle-knob" />
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {isKufic && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Cells</span>
                      <div className="prop-control">
                        <input id="kufic-cells-slider" type="range" min={2} max={12} step={1}
                          title="Cell size: cells per tile edge (one size for the whole tiling)"
                          value={kuficCells} onChange={e => setKuficCells(Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{kuficCells}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Straight</span>
                      <div className="prop-control">
                        <input id="kufic-straight-slider" type="range" min={0} max={1} step={0.05}
                          title="How strongly corridors keep going straight"
                          value={kuficStraight} onChange={e => setKuficStraight(Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{kuficStraight.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Frame</span>
                      <div className="prop-control">
                        <button id="kufic-frame-toggle"
                          className={`toggle-switch${kuficFrame ? ' on' : ''}`}
                          onClick={() => setKuficFrame(v => !v)}
                          aria-label="Solid frame round each tile (off: even bands across tile edges)" title="Solid frame round each tile (off: even bands across tile edges)">
                          <span className="toggle-knob" />
                        </button>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Symmetric</span>
                      <div className="prop-control">
                        <button id="kufic-sym-toggle"
                          className={`toggle-switch${kuficSymmetric ? ' on' : ''}`}
                          onClick={() => setKuficSymmetric(v => !v)}
                          aria-label="Rotationally symmetric mazes where the tile allows" title="Rotationally symmetric mazes where the tile allows">
                          <span className="toggle-knob" />
                        </button>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Glyphs</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="kufic-repeat" className={!kuficVary ? 'active' : ''} onClick={() => setKuficVary(false)}
                            title="One maze per tile shape, stamped on every copy">Repeat</button>
                          <button id="kufic-vary" className={kuficVary ? 'active' : ''} onClick={() => setKuficVary(true)}
                            title="A different maze in every tile">Vary</button>
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Lattice</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="kufic-lattice-tile" className={!kuficGlobal ? 'active' : ''} onClick={() => setKuficGlobal(false)}
                            title="Each tile shape gets the square lattice that fits it best">Per tile</button>
                          <button id="kufic-lattice-global" className={kuficGlobal ? 'active' : ''} onClick={() => setKuficGlobal(true)}
                            title="One axis-aligned lattice for the whole pattern, so corridors line up across tiles">Global</button>
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Random</span>
                      <div className="prop-control">
                        <button id="kufic-reshuffle" className="action-btn"
                          onClick={() => setKuficSeed(s => (s * 1103515245 + 12345) % 2147483647 || 1)}>
                          Reshuffle
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {isKnot && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Cells</span>
                      <div className="prop-control">
                        <input id="knot-cells-slider" type="range" min={2} max={12} step={1}
                          title="Cell size: cells per tile edge (one size for the whole tiling)"
                          value={knotOpts.k} onChange={e => setKnot('k', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{knotOpts.k}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Width</span>
                      <div className="prop-control">
                        <input id="knot-width-slider" type="range" min={0.15} max={0.45} step={0.01}
                          title="Ribbon width, as a fraction of a cell"
                          value={knotOpts.width} onChange={e => setKnot('width', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{knotOpts.width.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Breaks</span>
                      <div className="prop-control">
                        <input id="knot-breaks-slider" type="range" min={0} max={0.6} step={0.01}
                          title="Share of crossings opened into U-turns"
                          value={knotOpts.breaks} onChange={e => setKnot('breaks', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{knotOpts.breaks.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Frame</span>
                      <div className="prop-control">
                        <button id="knot-frame-toggle"
                          className={`toggle-switch${knotOpts.frame ? ' on' : ''}`}
                          onClick={() => setKnot('frame', v => !v)}
                          aria-label="Keep the knot a quarter cell inside each tile" title="Keep the knot a quarter cell inside each tile">
                          <span className="toggle-knob" />
                        </button>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Symmetric</span>
                      <div className="prop-control">
                        <button id="knot-sym-toggle"
                          className={`toggle-switch${knotOpts.symmetric ? ' on' : ''}`}
                          onClick={() => setKnot('symmetric', v => !v)}
                          aria-label="Symmetric knots where the tile allows" title="Symmetric knots where the tile allows">
                          <span className="toggle-knob" />
                        </button>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Glyphs</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="knot-repeat" className={!knotOpts.vary ? 'active' : ''} onClick={() => setKnot('vary', false)}
                            title="One knot per tile shape, stamped on every copy">Repeat</button>
                          <button id="knot-vary" className={knotOpts.vary ? 'active' : ''} onClick={() => setKnot('vary', true)}
                            title="A different knot in every tile">Vary</button>
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Random</span>
                      <div className="prop-control">
                        <button id="knot-reshuffle" className="action-btn"
                          onClick={() => setKnot('seed', s => (s * 1103515245 + 12345) % 2147483647 || 1)}>
                          Reshuffle
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {isFlowers && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Petals</span>
                      <div className="prop-control">
                        <input id="flowers-petals-slider" type="range" min={0} max={9} step={1}
                          title="Petals per flower; 0 picks a number that suits each tile"
                          value={flowersOpts.petals} onChange={e => setFlowers('petals', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{flowersOpts.petals || 'Auto'}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Open</span>
                      <div className="prop-control">
                        <input id="flowers-open-slider" type="range" min={0} max={1} step={0.05}
                          title="0 fills the whole tile with petals; higher lets the ground show between them"
                          value={flowersOpts.open} onChange={e => setFlowers('open', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{flowersOpts.open.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Big petal</span>
                      <div className="prop-control">
                        <input id="flowers-big-slider" type="range" min={0} max={1} step={0.05}
                          title="How far the largest petal spreads"
                          value={flowersOpts.big} onChange={e => setFlowers('big', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{flowersOpts.big.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Sway</span>
                      <div className="prop-control">
                        <input id="flowers-sway-slider" type="range" min={0} max={1} step={0.05}
                          title="How far the petals hook round"
                          value={flowersOpts.sway} onChange={e => setFlowers('sway', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{flowersOpts.sway.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Off centre</span>
                      <div className="prop-control">
                        <input id="flowers-offset-slider" type="range" min={0} max={1} step={0.05}
                          title="How far the eye sits from the middle of the tile"
                          value={flowersOpts.offset} onChange={e => setFlowers('offset', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{flowersOpts.offset.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Ruffle</span>
                      <div className="prop-control">
                        <input id="flowers-ruffle-slider" type="range" min={0} max={1} step={0.05}
                          title="Waves along the petal edges"
                          value={flowersOpts.ruffle} onChange={e => setFlowers('ruffle', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{flowersOpts.ruffle.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Eye</span>
                      <div className="prop-control">
                        <button id="flowers-eye-toggle"
                          className={`toggle-switch${flowersOpts.eye ? ' on' : ''}`}
                          onClick={() => setFlowers('eye', v => !v)}
                          aria-label="Toggle eye" />
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Facing</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['vary', 'Vary'], ['same', 'Same way']].map(([k, label]) => (
                            <button key={k} id={`flowers-turn-${k}`} className={flowersOpts.turn === k ? 'active' : ''}
                              onClick={() => setFlowers('turn', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    {flowersOpts.turn === 'vary' && (
                      <div className="prop-row">
                        <span className="prop-label">Reshuffle</span>
                        <div className="prop-control">
                          <button id="flowers-reshuffle" className="action-btn" title="Turn the flowers another way"
                            onClick={() => setFlowers('seed', s => s + 1)}>Reshuffle</button>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {isLeaves && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Layout</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['inflated', 'Inflated'], ['rosette', 'Rosette'], ['sprig', 'Sprig'], ['single', 'Single'], ['auto', 'Mixed']].map(([k, label]) => (
                            <button key={k} id={`leaves-layout-${k}`} className={leavesOpts.layout === k ? 'active' : ''}
                              onClick={() => setLeaves('layout', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Edge</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['smooth', 'Smooth'], ['toothed', 'Toothed'], ['lobed', 'Lobed']].map(([k, label]) => (
                            <button key={k} id={`leaves-edge-${k}`} className={leavesOpts.edge === k ? 'active' : ''}
                              onClick={() => setLeaves('edge', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Size</span>
                      <div className="prop-control">
                        <input id="leaves-size-slider" type="range" min={0.4} max={1} step={0.02}
                          title="How wide the leaves grow in the room they have"
                          value={leavesOpts.size} onChange={e => setLeaves('size', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{leavesOpts.size.toFixed(2)}</span>
                    </div>
                    {leavesOpts.layout === 'inflated' && (
                      <>
                        <div className="prop-row">
                          <span className="prop-label">Inlets</span>
                          <div className="prop-control">
                            <input id="leaves-inlets-slider" type="range" min={0} max={1} step={0.05}
                              title="How far the inlets push in towards the midrib"
                              value={leavesOpts.inlets} onChange={e => setLeaves('inlets', Number(e.target.value))} />
                          </div>
                          <span className="prop-value">{leavesOpts.inlets.toFixed(2)}</span>
                        </div>
                        <div className="prop-row">
                          <span className="prop-label">Inlet width</span>
                          <div className="prop-control">
                            <input id="leaves-mouth-slider" type="range" min={0} max={1} step={0.05}
                              title="How wide the inlets are"
                              value={leavesOpts.mouth} onChange={e => setLeaves('mouth', Number(e.target.value))} />
                          </div>
                          <span className="prop-value">{leavesOpts.mouth.toFixed(2)}</span>
                        </div>
                        <div className="prop-row">
                          <span className="prop-label">Round ends</span>
                          <div className="prop-control">
                            <button id="leaves-drops-toggle"
                              className={`toggle-switch${leavesOpts.drops ? ' on' : ''}`}
                              onClick={() => setLeaves('drops', v => !v)}
                              aria-label="Toggle round inlet ends" />
                          </div>
                        </div>
                      </>
                    )}
                    <div className="prop-row">
                      <span className="prop-label">Sway</span>
                      <div className="prop-control">
                        <input id="leaves-sway-slider" type="range" min={0} max={1} step={0.05}
                          title="How far the midrib leans, or the inlets curve"
                          value={leavesOpts.sway} onChange={e => setLeaves('sway', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{leavesOpts.sway.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Veins</span>
                      <div className="prop-control">
                        <button id="leaves-veins-toggle"
                          className={`toggle-switch${leavesOpts.veins ? ' on' : ''}`}
                          onClick={() => setLeaves('veins', v => !v)}
                          aria-label="Toggle veins" />
                      </div>
                    </div>
                    {leavesOpts.layout !== 'inflated' && (
                    <div className="prop-row">
                      <span className="prop-label">Berries</span>
                      <div className="prop-control">
                        <button id="leaves-berries-toggle"
                          className={`toggle-switch${leavesOpts.berries ? ' on' : ''}`}
                          onClick={() => setLeaves('berries', v => !v)}
                          aria-label="Toggle berries" />
                      </div>
                    </div>
                    )}
                  </>
                )}

                {isNouveau && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Fill</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['both', 'Both'], ['curves', 'Curves'], ['plants', 'Plants']].map(([k, label]) => (
                            <button key={k} id={`nouveau-fill-${k}`} className={nouveauOpts.fill === k ? 'active' : ''}
                              onClick={() => setNouveau('fill', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    {nouveauOpts.fill !== 'curves' && (
                    <div className="prop-row">
                      <span className="prop-label">Plant</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['flower', 'Flower'], ['tulip', 'Tulip'], ['leaf', 'Leaf'], ['mixed', 'Mixed']].map(([k, label]) => (
                            <button key={k} id={`nouveau-plant-${k}`} className={nouveauOpts.plant === k ? 'active' : ''}
                              onClick={() => setNouveau('plant', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    )}
                    {nouveauOpts.fill === 'both' && (
                    <div className="prop-row">
                      <span className="prop-label">Plants in</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['auto', 'Auto'], ['small', 'Small'], ['large', 'Large']].map(([k, label]) => (
                            <button key={k} id={`nouveau-where-${k}`} className={nouveauOpts.where === k ? 'active' : ''}
                              onClick={() => setNouveau('where', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    )}
                    {nouveauOpts.fill !== 'plants' && (
                      <>
                    <div className="prop-row">
                      <span className="prop-label">Curves</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['coil', 'Pointed'], ['flow', 'Flowing']].map(([k, label]) => (
                            <button key={k} id={`nouveau-curve-${k}`} className={nouveauOpts.curve === k ? 'active' : ''}
                              onClick={() => setNouveau('curve', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Flow</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['mirror', 'Mirrored'], ['pin', 'Pinwheel']].map(([k, label]) => (
                            <button key={k} id={`nouveau-flow-${k}`} className={nouveauOpts.flow === k ? 'active' : ''}
                              onClick={() => setNouveau('flow', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    {nouveauOpts.curve === 'flow' && (
                    <div className="prop-row">
                      <span className="prop-label">Strands</span>
                      <div className="prop-control">
                        <input id="nouveau-strands-slider" type="range" min={1} max={7} step={1}
                          title="Curves on each side of an edge"
                          value={nouveauOpts.strands} onChange={e => setNouveau('strands', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{nouveauOpts.strands}</span>
                    </div>
                    )}
                    <div className="prop-row">
                      <span className="prop-label">Weight</span>
                      <div className="prop-control">
                        <input id="nouveau-weight-slider" type="range" min={0.25} max={0.85} step={0.01}
                          title="How much of the tile the curves cover"
                          value={nouveauOpts.weight} onChange={e => setNouveau('weight', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{nouveauOpts.weight.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Curl</span>
                      <div className="prop-control">
                        <input id="nouveau-curl-slider" type="range" min={0.2} max={1.8} step={0.05}
                          title="How tightly the curves coil"
                          value={nouveauOpts.curl} onChange={e => setNouveau('curl', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{nouveauOpts.curl.toFixed(2)}</span>
                    </div>
                    {nouveauOpts.curve === 'flow' && (
                    <div className="prop-row">
                      <span className="prop-label">Spiral</span>
                      <div className="prop-control">
                        <input id="nouveau-reach-slider" type="range" min={0.28} max={0.56} step={0.01}
                          title="How far the coils sit from the corners"
                          value={nouveauOpts.reach} onChange={e => setNouveau('reach', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{nouveauOpts.reach.toFixed(2)}</span>
                    </div>
                    )}
                    {nouveauOpts.curve === 'flow' && (
                    <div className="prop-row">
                      <span className="prop-label">Berries</span>
                      <div className="prop-control">
                        <button id="nouveau-berries-toggle"
                          className={`toggle-switch${nouveauOpts.berries ? ' on' : ''}`}
                          onClick={() => setNouveau('berries', v => !v)}
                          aria-label="Toggle berries" />
                      </div>
                    </div>
                    )}
                    <div className="prop-row">
                      <span className="prop-label">Centre</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['lily', 'Lily'], ['poppy', 'Poppy'], ['none', 'None']].map(([k, label]) => (
                            <button key={k} id={`nouveau-bloom-${k}`} className={nouveauOpts.bloom === k ? 'active' : ''}
                              onClick={() => setNouveau('bloom', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                      </>
                    )}
                  </>
                )}

                {isArabesque && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Scale</span>
                      <div className="prop-control">
                        <input id="ara-scale-slider" type="range" min={0.03} max={0.2} step={0.005}
                          title="Scroll spacing, as a fraction of the tile edge (one size for the whole tiling)"
                          value={arabesqueOpts.width} onChange={e => setAra('width', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{arabesqueOpts.width.toFixed(3)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Stem</span>
                      <div className="prop-control">
                        <input id="ara-stem-slider" type="range" min={0.2} max={0.8} step={0.02}
                          title="Stem width"
                          value={arabesqueOpts.stem} onChange={e => setAra('stem', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{arabesqueOpts.stem.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Scrolls</span>
                      <div className="prop-control">
                        <input id="ara-scrolls-slider" type="range" min={0} max={1} step={0.05}
                          title="Size of the largest scrolls: small and even, or a few large ones"
                          value={arabesqueOpts.scrolls} onChange={e => setAra('scrolls', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{arabesqueOpts.scrolls.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Curl</span>
                      <div className="prop-control">
                        <input id="ara-curl-slider" type="range" min={0} max={1} step={0.05}
                          title="How far each scroll sweeps round and curls in"
                          value={arabesqueOpts.curl} onChange={e => setAra('curl', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{arabesqueOpts.curl.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Spacing</span>
                      <div className="prop-control">
                        <input id="ara-fill-slider" type="range" min={0.4} max={2.5} step={0.05}
                          title="Space left between stems"
                          value={arabesqueOpts.fill} onChange={e => setAra('fill', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{arabesqueOpts.fill.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Leaves</span>
                      <div className="prop-control">
                        <input id="ara-leaves-slider" type="range" min={0} max={1} step={0.05}
                          title="Leaves along the stems, and stems ending in leaves or buds"
                          value={arabesqueOpts.leaves} onChange={e => setAra('leaves', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{arabesqueOpts.leaves.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Interlace</span>
                      <div className="prop-control">
                        <input id="ara-interlace-slider" type="range" min={0} max={1} step={0.05}
                          title="How often stems cross their mirror twins, over and under"
                          value={arabesqueOpts.interlace} onChange={e => setAra('interlace', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{arabesqueOpts.interlace.toFixed(2)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Symmetry</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="ara-sym-full" className={arabesqueOpts.symmetry === 'full' ? 'active' : ''} onClick={() => setAra('symmetry', 'full')}
                            title="Every rotation and mirror the tile has">Full</button>
                          <button id="ara-sym-mirror" className={arabesqueOpts.symmetry === 'mirror' ? 'active' : ''} onClick={() => setAra('symmetry', 'mirror')}
                            title="One mirror axis">Mirror</button>
                          <button id="ara-sym-none" className={arabesqueOpts.symmetry === 'none' ? 'active' : ''} onClick={() => setAra('symmetry', 'none')}>None</button>
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Glyphs</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="ara-repeat" className={!arabesqueOpts.vary ? 'active' : ''} onClick={() => setAra('vary', false)}
                            title="One design per tile shape, stamped on every copy">Repeat</button>
                          <button id="ara-vary" className={arabesqueOpts.vary ? 'active' : ''} onClick={() => setAra('vary', true)}
                            title="A different design in every tile">Vary</button>
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Random</span>
                      <div className="prop-control">
                        <button id="ara-reshuffle" className="action-btn"
                          onClick={() => setAra('seed', s => (s * 1103515245 + 12345) % 2147483647 || 1)}>
                          Reshuffle
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {isAnyTruchet && (
                  <div className="prop-row">
                    <span className="prop-label">Arcs</span>
                    <div className="prop-control">
                      <div className="seg-ctrl">
                        <button className={truchetSpiral === 0 ? 'active' : ''}
                          onClick={() => setTruchetSpiral(0)} title="Concentric rings">
                          Rings
                        </button>
                        <button className={truchetSpiral === 1 ? 'active' : ''}
                          onClick={() => setTruchetSpiral(1)} title="Spiral outward along each arc">
                          Spiral ↻
                        </button>
                        <button className={truchetSpiral === -1 ? 'active' : ''}
                          onClick={() => setTruchetSpiral(-1)} title="Spiral inward along each arc">
                          Spiral ↺
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {isAnyTruchet ? (
                selectedTileMeta ? (() => {
                  const nVerts     = isSquareTruchet ? 4 : 3
                  const vertColors = isSquareTruchet ? SQUARE_VERTEX_COLORS : VERTEX_COLORS
                  const aCount     = (selectedTileMeta.arcCount ?? 15) - 2
                  const vertexLabels = ['A', 'B', 'C', ...(isSquareTruchet ? ['D'] : [])]
                  return (
                    <>
                      <div className="prop-row">
                        <span className="prop-label">Rotate</span>
                        <div className="prop-control">
                          <div className="seg-ctrl">
                            <button onClick={() => updateTileMeta({ startPt: (selectedTileMeta.startPt + 2) % nVerts })}>↺</button>
                            <button onClick={() => updateTileMeta({ startPt: (selectedTileMeta.startPt + 1) % nVerts })}>↻</button>
                          </div>
                        </div>
                      </div>

                      {(selectedTileMeta.size === 'large' || selectedTileMeta.size === 'medium') && (
                        <div className="prop-row">
                          <span className="prop-label">Split</span>
                          <div className="prop-control">
                            <button className="action-btn" onClick={() => {
                              canvasRef.current?.subdivideTile(selectedTileIdx)
                              setSelectedTileIdx(-1)
                              setSelectedTileMeta(null)
                            }}>
                              {selectedTileMeta.size === 'large' ? '→ Medium' : '→ Small'}
                            </button>
                          </div>
                        </div>
                      )}

                      {(selectedTileMeta.size === 'medium' || selectedTileMeta.size === 'small') &&
                        canvasRef.current?.canMergeTile(selectedTileIdx) && (
                        <div className="prop-row">
                          <span className="prop-label">Merge</span>
                          <div className="prop-control">
                            <button className="action-btn" onClick={() => {
                              const newIdx = canvasRef.current?.mergeTile(selectedTileIdx)
                              if (newIdx >= 0) {
                                const meta = canvasRef.current?.getTileMeta(newIdx)
                                setSelectedTileIdx(newIdx)
                                setSelectedTileMeta(meta)
                              } else {
                                setSelectedTileIdx(-1)
                                setSelectedTileMeta(null)
                              }
                            }}>
                              {selectedTileMeta.size === 'medium' ? '→ Large' : '→ Medium'}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="prop-section" />

                      {vertexLabels.map((v, i) => {
                        const sk = `suppress${v}`
                        const rk = `arcRange${v}`
                        const suppressed = !!selectedTileMeta[sk]
                        const defaultMax = v === 'D' ? Math.min(2, aCount)
                                         : v === 'C' && !isSquareTruchet ? Math.min(3, aCount)
                                         : aCount
                        const range = selectedTileMeta[rk] ?? [1, defaultMax]
                        return (
                          <div key={v} className="prop-row">
                            <span className="prop-label vertex-label" style={{ color: vertColors[i] }}>{v}</span>
                            <div className="prop-control vertex-control">
                              <label className="suppress-label">
                                <input type="checkbox" checked={suppressed}
                                  onChange={e => updateTileMeta({ [sk]: e.target.checked })} />
                                off
                              </label>
                              <input type="range" min={1} max={Math.max(1, range[1])} value={range[0]}
                                disabled={suppressed} className="arc-range-input"
                                onChange={e => updateTileMeta({ [rk]: [Number(e.target.value), range[1]] })} />
                              <input type="range" min={Math.min(range[0], aCount)} max={aCount} value={range[1]}
                                disabled={suppressed} className="arc-range-input"
                                onChange={e => updateTileMeta({ [rk]: [range[0], Number(e.target.value)] })} />
                            </div>
                            <span className="prop-value">{range[0]}–{range[1]}</span>
                          </div>
                        )
                      })}
                    </>
                  )
                })() : (
                  <div className="empty-hint">Tap a tile on the canvas to edit it</div>
                )
              ) : (
                <>
                <div className="prop-row">
                  <span className="prop-label">Visible</span>
                  <div className="prop-control">
                    <button
                      className={`toggle-switch${showMotif ? ' on' : ''}`}
                      onClick={() => setShowMotif(v => !v)}
                      aria-label="Toggle motif"
                    >
                      <span className="toggle-knob" />
                    </button>
                  </div>
                </div>

                {isCeltic && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Strand</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button className={celticRibbon ? 'active' : ''} onClick={() => setCelticRibbon(true)}>Ribbon</button>
                          <button className={!celticRibbon ? 'active' : ''} onClick={() => setCelticRibbon(false)}>Line</button>
                        </div>
                      </div>
                    </div>

                    <div className="prop-row">
                      <span className="prop-label">Regions</span>
                      <div className="prop-control">
                        <button id="celtic-regions-toggle"
                          className={`toggle-switch${regionFill ? ' on' : ''}`}
                          onClick={() => setRegionFill(v => !v)}
                          aria-label="Two-colour regions" title="Colour the faces between strands in two colours">
                          <span className="toggle-knob" />
                        </button>
                      </div>
                    </div>

                    {celticRibbon && (
                      <div className="prop-row">
                        <span className="prop-label">Width</span>
                        <div className="prop-control">
                          <input id="celtic-width-slider" type="range" min={0.05} max={0.4} step={0.01}
                            value={celticWidth} onChange={e => setCelticWidth(Number(e.target.value))} />
                        </div>
                        <span className="prop-value">{celticWidth.toFixed(2)}</span>
                      </div>
                    )}

                    <div className="prop-row">
                      <span className="prop-label">Gap</span>
                      <div className="prop-control">
                        <input id="celtic-gap-slider" type="range" min={0} max={0.2} step={0.01}
                          value={celticGap} onChange={e => setCelticGap(Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{celticGap.toFixed(2)}</span>
                    </div>

                    <div className="prop-row">
                      <span className="prop-label">Tension</span>
                      <div className="prop-control">
                        <input id="celtic-tension-slider" type="range" min={0.2} max={1.2} step={0.02}
                          value={celticTension} onChange={e => setCelticTension(Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{celticTension.toFixed(2)}</span>
                    </div>

                    <div className="prop-section" />

                    <div className="prop-row">
                      <span className="prop-label">Breaks</span>
                      <div className="prop-control">
                        <input id="celtic-break-slider" type="range" min={0.05} max={0.6} step={0.01}
                          value={breakProb} onChange={e => setBreakProb(Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{Math.round(breakProb * 100)}%</span>
                    </div>

                    <div className="prop-row prop-row-sub">
                      <span className="prop-label" />
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="celtic-random-breaks" onClick={() => {
                            breakSeedRef.current += 1
                            canvasRef.current?.randomizeCelticBreaks(breakProb, breakSymmetric, breakSeedRef.current)
                          }}>Random</button>
                          <button id="celtic-clear-breaks" onClick={() => canvasRef.current?.clearCelticBreaks()}>Clear</button>
                        </div>
                      </div>
                      <label className="suppress-label">
                        <input id="celtic-break-symmetric" type="checkbox" checked={breakSymmetric}
                          onChange={e => setBreakSymmetric(e.target.checked)} />
                        sym
                      </label>
                    </div>

                    <div className="empty-hint">Tap a tile edge to toggle a break</div>
                  </>
                )}
                {isEdgeTruchet && (
                  <div className="empty-hint">Tap a tile to re-randomise its arcs (shift-click: undo)</div>
                )}
                </>
              )}
              </>
            )}

            {/* ── LAYERS TAB ────────────────────────────────────────────── */}
            {activeTab === 'layers' && (
              isAnyTruchet
                ? <div className="layer-hint">Layer stacks aren't available on the Truchet tilings yet.</div>
                : <GraphPanel graph={layerGraph} onGraphChange={setLayerGraph}
                    useGraph={useStack && engine === 'layers'} onUseGraphChange={chooseUseStack}
                    tilingName={tilingShortLabel(currentTiling.label)} tilingScale={tilingScale} tilingGrid={tilingGrid}
                    problems={graphProblems} error={useStack && !compiledGraph.problems.size ? stackError : null} />
            )}

            {/* ── STYLE TAB ─────────────────────────────────────────────── */}
            {activeTab === 'style' && (
              <>
                {isEdgeTruchet && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Band</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button className={edgeStyle === 'line' ? 'active' : ''} onClick={() => setEdgeStyle('line')}>Line</button>
                          <button className={edgeStyle === 'ribbon' ? 'active' : ''} onClick={() => setEdgeStyle('ribbon')}>Ribbon</button>
                        </div>
                      </div>
                    </div>
                    {edgeStyle === 'ribbon' && (
                      <div className="prop-row prop-row-sub">
                        <span className="prop-label">Width</span>
                        <div className="prop-control">
                          <input id="edge-width-slider" type="range" min={0.1} max={0.9} step={0.05}
                            value={edgeWidth} onChange={e => setEdgeWidth(Number(e.target.value))} />
                        </div>
                        <span className="prop-value">{edgeWidth.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="prop-section" />
                  </>
                )}

                {isKufic && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Ink</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="kufic-ink-gold" className={kuficInk === 'gold' ? 'active' : ''} onClick={() => setKuficInk('gold')}>Gold</button>
                          <button id="kufic-ink-tiles" className={kuficInk === 'tiles' ? 'active' : ''} onClick={() => setKuficInk('tiles')}
                            title="Each tile in its palette colour">Tiles</button>
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Outline</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="kufic-outline-none" className={kuficOutline === 'none' ? 'active' : ''} onClick={() => setKuficOutline('none')}>None</button>
                          <button id="kufic-outline-line" className={kuficOutline === 'line' ? 'active' : ''} onClick={() => setKuficOutline('line')}
                            title="Thin black line round every tile">Line</button>
                          <button id="kufic-outline-band" className={kuficOutline === 'band' ? 'active' : ''} onClick={() => setKuficOutline('band')}
                            title="Black band along every tile edge">Band</button>
                        </div>
                      </div>
                    </div>
                    {kuficOutline === 'band' && (
                      <div className="prop-row prop-row-sub">
                        <span className="prop-label">Width</span>
                        <div className="prop-control">
                          <input id="kufic-outline-width-slider" type="range" min={0.1} max={1.5} step={0.05}
                            title="Band width in cells (0.5 = same as a corridor)"
                            value={kuficOutlineWidth} onChange={e => setKuficOutlineWidth(Number(e.target.value))} />
                        </div>
                        <span className="prop-value">{kuficOutlineWidth.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="prop-section" />
                  </>
                )}

                {isKnot && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Ground</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="knot-ground-dark" className={knotOpts.ground === 'dark' ? 'active' : ''} onClick={() => setKnot('ground', 'dark')}>Dark</button>
                          <button id="knot-ground-tiles" className={knotOpts.ground === 'tiles' ? 'active' : ''} onClick={() => setKnot('ground', 'tiles')}
                            title="Each tile's knot on its palette colour">Tiles</button>
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Border</span>
                      <div className="prop-control">
                        <button id="knot-border-toggle"
                          className={`toggle-switch${knotOpts.border ? ' on' : ''}`}
                          onClick={() => setKnot('border', v => !v)}
                          aria-label="A line in the ribbon colour round every tile" title="A line in the ribbon colour round every tile">
                          <span className="toggle-knob" />
                        </button>
                      </div>
                    </div>
                    <div className="prop-section" />
                  </>
                )}

                {isFlowers && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Colours</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['blush', 'Blush'], ['narcissus', 'Narcissus'], ['iris', 'Iris'], ['sage', 'Sage'], ['ink', 'Ink'], ['tiles', 'Tiles']].map(([k, label]) => (
                            <button key={k} id={`flowers-scheme-${k}`} className={flowersOpts.scheme === k ? 'active' : ''}
                              onClick={() => setFlowers('scheme', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Line</span>
                      <div className="prop-control">
                        <input id="flowers-weight-slider" type="range" min={0.01} max={0.1} step={0.005}
                          title="Width of the leading between petals"
                          value={flowersOpts.weight} onChange={e => setFlowers('weight', Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{flowersOpts.weight.toFixed(3)}</span>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Light rim</span>
                      <div className="prop-control">
                        <button id="flowers-rim-toggle"
                          className={`toggle-switch${flowersOpts.rim ? ' on' : ''}`}
                          onClick={() => setFlowers('rim', v => !v)}
                          aria-label="Toggle light rim" />
                      </div>
                    </div>
                  </>
                )}

                {isLeaves && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Colours</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['forest', 'Forest'], ['autumn', 'Autumn'], ['glaze', 'Glazed'], ['gold', 'Gold'], ['paper', 'Paper'], ['tiles', 'Tiles']].map(([k, label]) => (
                            <button key={k} id={`leaves-scheme-${k}`} className={leavesOpts.scheme === k ? 'active' : ''}
                              onClick={() => setLeaves('scheme', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Line</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['solid', 'Solid'], ['outline', 'Outlined']].map(([k, label]) => (
                            <button key={k} id={`leaves-style-${k}`} className={leavesOpts.style === k ? 'active' : ''}
                              onClick={() => setLeaves('style', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Two-tone</span>
                      <div className="prop-control">
                        <button id="leaves-shade-toggle"
                          className={`toggle-switch${leavesOpts.shade ? ' on' : ''}`}
                          onClick={() => setLeaves('shade', v => !v)}
                          aria-label="Toggle two-tone" />
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Ground</span>
                      <div className="prop-control">
                        <button id="leaves-ground-toggle"
                          className={`toggle-switch${leavesOpts.ground ? ' on' : ''}`}
                          onClick={() => setLeaves('ground', v => !v)}
                          aria-label="Toggle ground" />
                      </div>
                    </div>
                  </>
                )}

                {isNouveau && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Colours</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['glaze', 'Glazed'], ['gold', 'Gold'], ['paper', 'Paper'], ['blush', 'Blush'], ['green', 'Green'], ['tiles', 'Tiles']].map(([k, label]) => (
                            <button key={k} id={`nouveau-scheme-${k}`} className={nouveauOpts.scheme === k ? 'active' : ''}
                              onClick={() => setNouveau('scheme', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Line</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[['solid', 'Solid'], ['outline', 'Outlined']].map(([k, label]) => (
                            <button key={k} id={`nouveau-style-${k}`} className={nouveauOpts.style === k ? 'active' : ''}
                              onClick={() => setNouveau('style', k)}>{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {isArabesque && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Look</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="ara-look-filled" className={arabesqueOpts.look === 'filled' ? 'active' : ''} onClick={() => setAra('look', 'filled')}>Filled</button>
                          <button id="ara-look-outline" className={arabesqueOpts.look === 'outline' ? 'active' : ''} onClick={() => setAra('look', 'outline')}
                            title="Black line art on paper, like a colouring book">Outline</button>
                        </div>
                      </div>
                    </div>
                    {arabesqueOpts.look !== 'outline' && (
                      <>
                        <div className="prop-row">
                          <span className="prop-label">Ink</span>
                          <div className="prop-control">
                            <div className="seg-ctrl">
                              {[['navy', 'Navy'], ['gold', 'Gold'], ['black', 'Black'], ['tiles', 'Tiles']].map(([k, l]) => (
                                <button key={k} id={`ara-ink-${k}`} className={arabesqueOpts.ink === k ? 'active' : ''} onClick={() => setAra('ink', k)}>{l}</button>
                              ))}
                            </div>
                          </div>
                        </div>
                        <div className="prop-row">
                          <span className="prop-label">Ground</span>
                          <div className="prop-control">
                            <div className="seg-ctrl">
                              {[['cream', 'Cream'], ['dark', 'Dark'], ['tiles', 'Tiles'], ['none', 'None']].map(([k, l]) => (
                                <button key={k} id={`ara-ground-${k}`} className={arabesqueOpts.ground === k ? 'active' : ''} onClick={() => setAra('ground', k)}>{l}</button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                    <div className="prop-section" />
                  </>
                )}

                {!isAnyTruchet && !isEdgeTruchet && !isKufic && !isKnot && !isArabesque && !isNouveau && !isLeaves && !isFlowers && (
                  <>
                    {!isCeltic && (
                      <div className="prop-row">
                        <span className="prop-label">Preset</span>
                        <div className="prop-control">
                          <div className="seg-ctrl bonner-presets">
                            {BONNER_PRESETS.map(p => (
                              <button key={p.key} id={`preset-${p.key}`} title={p.title}
                                className={parquetDirection === 'none' && !perSideTheta && thetaDeg === p.theta && Math.abs(delta - p.delta) < 1e-9 ? 'active' : ''}
                                onClick={() => applyPreset(p)}>{p.label}</button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {parquetDirection === 'none' ? (
                      <>
                      <div className="prop-row">
                        <span className="prop-label">Angle</span>
                        <div className="prop-control">
                          <input id="theta-slider" type="range" min={10} max={80} step={1}
                            value={thetaDeg} onChange={e => setThetaDeg(Number(e.target.value))} />
                        </div>
                        <span className="prop-value">{thetaDeg}°</span>
                      </div>
                      {!isCeltic && sideCounts.length > 1 && (
                        <div className="prop-row prop-row-sub">
                          <span className="prop-label">Per side</span>
                          <div className="prop-control">
                            <button id="per-side-toggle"
                              className={`toggle-switch${perSideTheta ? ' on' : ''}`}
                              onClick={() => setPerSideTheta(v => !v)}
                              aria-label="Separate angle per polygon class"
                              title="Separate angle per polygon class">
                              <span className="toggle-knob" />
                            </button>
                          </div>
                        </div>
                      )}
                      {!isCeltic && perSideTheta && sideCounts.length > 1 && sideCounts.map(n => {
                        const v = sideThetaDeg[n] ?? thetaDeg
                        return (
                          <div key={n} className="prop-row prop-row-sub">
                            <span className="prop-label">{SIDE_NAMES[n] ?? `${n}-gon`}</span>
                            <div className="prop-control">
                              <input id={`theta-side-${n}`} type="range" min={10} max={80} step={1}
                                value={v} onChange={e => setSideThetaDeg(m => ({ ...m, [n]: Number(e.target.value) }))} />
                            </div>
                            <span className="prop-value">{v}°</span>
                          </div>
                        )
                      })}
                      </>
                    ) : (
                      <>
                        <div className="prop-row">
                          <span className="prop-label">Min θ</span>
                          <div className="prop-control">
                            <input id="theta-min-slider" type="range" min={10} max={80} step={1}
                              value={thetaMinDeg} onChange={e => setThetaMinDeg(Number(e.target.value))} />
                          </div>
                          <span className="prop-value">{thetaMinDeg}°</span>
                        </div>
                        <div className="prop-row">
                          <span className="prop-label">Max θ</span>
                          <div className="prop-control">
                            <input id="theta-max-slider" type="range" min={10} max={80} step={1}
                              value={thetaMaxDeg} onChange={e => setThetaMaxDeg(Number(e.target.value))} />
                          </div>
                          <span className="prop-value">{thetaMaxDeg}°</span>
                        </div>
                      </>
                    )}

                    <div className="prop-row">
                      <span className="prop-label">Variation</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button className={parquetDirection === 'none' ? 'active' : ''}
                            onClick={() => setParquetDirection('none')} title="Off">
                            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                              <line x1="4" y1="10" x2="16" y2="10"/>
                            </svg>
                          </button>
                          <button className={parquetDirection === 'ltr' ? 'active' : ''}
                            onClick={() => { setParquetDirection('ltr'); setLinearAngle(0) }} title="Linear gradient">
                            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                              <line x1="3" y1="10" x2="15" y2="10"/><polyline points="13,8 15,10 13,12"/>
                              <path d="M 6,6 A 6 6 0 0 1 14,6" strokeWidth="1.2" strokeDasharray="2,1.5"/>
                              <path d="M 6,14 A 6 6 0 0 0 14,14" strokeWidth="1.2" strokeDasharray="2,1.5"/>
                            </svg>
                          </button>
                          <button className={parquetDirection === 'centered' ? 'active' : ''}
                            onClick={() => { setParquetDirection('centered'); setParquetCenterX(0); setParquetCenterY(0) }} title="Radial">
                            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                              <circle cx="10" cy="10" r="2" fill="currentColor" stroke="none"/>
                              <line x1="10" y1="7" x2="10" y2="3"/><polyline points="8.5,4.5 10,3 11.5,4.5"/>
                              <line x1="10" y1="13" x2="10" y2="17"/><polyline points="8.5,15.5 10,17 11.5,15.5"/>
                              <line x1="13" y1="10" x2="17" y2="10"/><polyline points="15.5,8.5 17,10 15.5,11.5"/>
                              <line x1="7" y1="10" x2="3" y2="10"/><polyline points="4.5,8.5 3,10 4.5,11.5"/>
                            </svg>
                          </button>
                          <button className={parquetDirection === 'fn' ? 'active' : ''}
                            onClick={() => setParquetDirection('fn')} title="Animated">
                            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M 2,10 C 4,4 6,4 8,10 C 10,16 12,16 14,10 C 16,4 18,4 19,7"/>
                              <circle cx="19" cy="7" r="1.2" fill="currentColor" stroke="none"/>
                            </svg>
                          </button>
                        </div>
                      </div>
                    </div>

                    {parquetDirection === 'ltr' && (
                      <div className="prop-row prop-row-sub">
                        <span className="prop-label">Direction</span>
                        <div className="prop-control">
                          <input id="linear-angle-slider" type="range" min={0} max={359} step={1}
                            value={Math.round(((linearAngle * 180 / Math.PI) % 360 + 360) % 360)}
                            onChange={e => setLinearAngle(Number(e.target.value) * Math.PI / 180)} />
                        </div>
                        <span className="prop-value">{Math.round(((linearAngle * 180 / Math.PI) % 360 + 360) % 360)}°</span>
                      </div>
                    )}

                    {parquetDirection === 'centered' && (
                      <>
                        <div className="prop-row prop-row-sub">
                          <span className="prop-label">Rotation</span>
                          <div className="prop-control">
                            <input id="ellipse-angle-slider" type="range" min={0} max={179} step={1}
                              value={Math.round(((ellipseAngle * 180 / Math.PI) % 180 + 180) % 180)}
                              onChange={e => setEllipseAngle(Number(e.target.value) * Math.PI / 180)} />
                          </div>
                          <span className="prop-value">{Math.round(((ellipseAngle * 180 / Math.PI) % 180 + 180) % 180)}°</span>
                        </div>
                        <div className="prop-row prop-row-sub">
                          <span className="prop-label">Major</span>
                          <div className="prop-control">
                            <input id="ellipse-major-slider" type="range" min={0.1} max={5} step={0.05}
                              value={ellipseMajorScale} onChange={e => setEllipseMajorScale(Number(e.target.value))} />
                          </div>
                          <span className="prop-value">{ellipseMajorScale.toFixed(2)}×</span>
                        </div>
                        <div className="prop-row prop-row-sub">
                          <span className="prop-label">Minor</span>
                          <div className="prop-control">
                            <input id="ellipse-minor-slider" type="range" min={0.1} max={5} step={0.05}
                              value={ellipseMinorScale} onChange={e => setEllipseMinorScale(Number(e.target.value))} />
                          </div>
                          <span className="prop-value">{ellipseMinorScale.toFixed(2)}×</span>
                        </div>
                      </>
                    )}

                    {parquetDirection === 'fn' && (
                      <>
                        <div className="prop-row prop-row-sub">
                          <span className="prop-label">Shape</span>
                          <div className="prop-control">
                            <div className="seg-ctrl">
                              <button className={parquetFunction === 'wave-ltr' ? 'active' : ''}
                                onClick={() => setParquetFunction('wave-ltr')} title="Wave left to right">
                                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M 1,10 C 3,4 5,4 7,10 C 9,16 11,16 13,10 C 15,4 17,4 19,10"/>
                                  <polyline points="16,8 19,10 16,12" strokeWidth="1.2"/>
                                </svg>
                              </button>
                              <button className={parquetFunction === 'wave-btt' ? 'active' : ''}
                                onClick={() => setParquetFunction('wave-btt')} title="Wave bottom to top">
                                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M 10,19 C 4,17 4,15 10,13 C 16,11 16,9 10,7 C 4,5 4,3 10,1"/>
                                  <polyline points="8,4 10,1 12,4" strokeWidth="1.2"/>
                                </svg>
                              </button>
                              <button className={parquetFunction === 'ripple' ? 'active' : ''}
                                onClick={() => setParquetFunction('ripple')} title="Ripple">
                                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                                  <circle cx="10" cy="10" r="1.8" fill="currentColor" stroke="none"/>
                                  <circle cx="10" cy="10" r="4.5" opacity="0.7"/>
                                  <circle cx="10" cy="10" r="8" opacity="0.35"/>
                                </svg>
                              </button>
                              <button className={parquetFunction === 'pulse' ? 'active' : ''}
                                onClick={() => setParquetFunction('pulse')} title="Pulse">
                                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M 1,10 L 5,10 L 7,4 L 9,16 L 11,4 L 13,16 L 15,10 L 19,10"/>
                                </svg>
                              </button>
                            </div>
                          </div>
                        </div>
                        <div className="prop-row prop-row-sub">
                          <span className="prop-label">Speed</span>
                          <div className="prop-control">
                            <input id="anim-speed-slider" type="range" min={0} max={4} step={0.1}
                              value={animSpeed} onChange={e => setAnimSpeed(Number(e.target.value))} />
                          </div>
                          <span className="prop-value">{animSpeed.toFixed(1)}×</span>
                        </div>
                      </>
                    )}

                    <div className="prop-section" />

                    {!isCeltic && (<>
                    <div className="prop-row">
                      <span className="prop-label">Inset</span>
                      <div className="prop-control">
                        <input id="delta-slider" type="range" min={0} max={0.9} step={0.01}
                          value={delta} onChange={e => setDelta(Number(e.target.value))} />
                      </div>
                      <span className="prop-value">{delta.toFixed(2)}</span>
                    </div>

                    <div className="prop-row">
                      <span className="prop-label">Density</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          {[0, 1, 2, 3].map(v => (
                            <button key={v} className={skip === v ? 'active' : ''}
                              onClick={() => setSkip(v)}>{v}</button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="prop-row">
                      <span className="prop-label">Band</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button className={!thick ? 'active' : ''} onClick={() => setThick(false)}>Thin</button>
                          <button className={thick ? 'active' : ''} onClick={() => setThick(true)}>Thick</button>
                        </div>
                      </div>
                    </div>

                    {thick && (
                      <div className="prop-row prop-row-sub">
                        <span className="prop-label">Width</span>
                        <div className="prop-control">
                          <input id="bandwidth-slider" type="range" min={0.01} max={0.5} step={0.01}
                            value={bandWidth} onChange={e => setBandWidth(Number(e.target.value))} />
                        </div>
                        <span className="prop-value">{bandWidth.toFixed(2)}</span>
                      </div>
                    )}

                    {thick && (
                      <div className="prop-row prop-row-sub">
                        <span className="prop-label">Inlay</span>
                        <div className="prop-control">
                          <button id="laceria-toggle"
                            className={`toggle-switch${laceria ? ' on' : ''}`}
                            onClick={() => setLaceria(v => !v)}
                            aria-label="Lacería centreline"
                            title="Lacería: a gold centreline inlaid in each strap">
                            <span className="toggle-knob" />
                          </button>
                        </div>
                      </div>
                    )}

                    {!isRosette && (
                    <div className="prop-row">
                      <span className="prop-label">Fill</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button className={!starFill ? 'active' : ''} onClick={() => setStarFill(false)}>None</button>
                          <button id="star-fill-on" className={starFill ? 'active' : ''} onClick={() => setStarFill(true)}
                            title="Fill each tile's central star">Stars</button>
                        </div>
                      </div>
                    </div>
                    )}

                    <div className="prop-section" />
                    </>)}
                  </>
                )}

                {!isAnyTruchet && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Engine</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="engine-legacy" className={engine === 'legacy' ? 'active' : ''} onClick={() => setEngine('legacy')}
                            title="Draw with the original render code">Legacy</button>
                          <button id="engine-layers" className={engine === 'layers' ? 'active' : ''} onClick={() => setEngine('layers')}
                            title="Draw with the layer engine (should look identical)">Layers</button>
                        </div>
                      </div>
                    </div>
                    <div className="prop-row">
                      <span className="prop-label">Render</span>
                      <div className="prop-control">
                        <div className="seg-ctrl">
                          <button id="render-lines" className={!cutPaper ? 'active' : ''} onClick={() => setCutPaper(false)}>Lines</button>
                          <button id="render-cut" className={cutPaper ? 'active' : ''} onClick={() => setCutPaper(true)}
                            title="Draw the pattern as one solid region with mitred corners, for cutting from paper">Cut paper</button>
                        </div>
                      </div>
                    </div>
                    {cutPaper && isKufic && showMotif && (
                      <div className="empty-hint">Kufic cuts the ink as paper; the corridors are the holes</div>
                    )}
                    {cutPaper && isArabesque && showMotif && (
                      <div className="empty-hint">Arabesque cuts the ink as paper; the ground between the stems is cut away</div>
                    )}
                    {cutPaper && isNouveau && showMotif && (
                      <div className="empty-hint">Nouveau cuts the curves and petals out; the ground is the paper, in one piece</div>
                    )}
                    {cutPaper && isFlowers && showMotif && (
                      <div className="empty-hint">Every petal is cut out; the lines between them are the paper, so set Line wide enough to hold</div>
                    )}
                    {cutPaper && isLeaves && showMotif && (
                      <div className="empty-hint">Leaves are cut out of the ground, in one piece; with veins on, each keeps a strip of paper for its midrib</div>
                    )}
                    {cutPaper && !((isKufic || isArabesque || isNouveau || isLeaves || isFlowers) && showMotif) && (
                      <>
                        <div className="prop-row prop-row-sub">
                          <span className="prop-label">Width</span>
                          <div className="prop-control">
                            <input id="cut-width-slider" type="range" min={0.02} max={0.5} step={0.01}
                              value={cutWidth} onChange={e => setCutWidth(Number(e.target.value))} />
                          </div>
                          <span className="prop-value">{cutWidth.toFixed(2)}</span>
                        </div>
                        <div className="prop-row prop-row-sub">
                          <span className="prop-label">Frame</span>
                          <div className="prop-control">
                            <div className="seg-ctrl">
                              {[['none', 'None'], ['outline', 'Outline'], ['rect', 'Rect'], ['circle', 'Circle']].map(([v, label]) => (
                                <button key={v} id={`cut-frame-${v}`} className={cutFrameShape === v ? 'active' : ''}
                                  onClick={() => setCutFrameShape(v)}>{label}</button>
                              ))}
                            </div>
                          </div>
                        </div>
                        {cutFrameShape !== 'none' && (
                          <div className="prop-row prop-row-sub">
                            <span className="prop-label">Thickness</span>
                            <div className="prop-control">
                              <input id="cut-frame-width-slider" type="range" min={0.02} max={1.5} step={0.01}
                                value={cutFrameWidth} onChange={e => setCutFrameWidth(Number(e.target.value))} />
                            </div>
                            <span className="prop-value">{Math.max(cutFrameWidth, cutWidth).toFixed(2)}</span>
                          </div>
                        )}
                        {cutFrameShape === 'rect' && (
                          <>
                            <div className="prop-row prop-row-sub">
                              <span className="prop-label">Ratio</span>
                              <div className="prop-control">
                                <select id="cut-frame-ratio" className="prop-select" value={cutFrameRatio}
                                  onChange={e => setCutFrameRatio(e.target.value)}>
                                  <option value="1:1">1:1 square</option>
                                  <option value="5:4">4:5 (8×10)</option>
                                  <option value="4:3">3:4</option>
                                  <option value="7:5">5:7</option>
                                  <option value="3:2">2:3 (4×6)</option>
                                  <option value="14:11">11:14</option>
                                  <option value="A">A-series (A4, A3…)</option>
                                  <option value="16:9">9:16</option>
                                </select>
                              </div>
                            </div>
                            <div className="prop-row prop-row-sub">
                              <span className="prop-label">Orient</span>
                              <div className="prop-control">
                                <div className="seg-ctrl">
                                  <button id="cut-frame-portrait" className={cutFramePortrait ? 'active' : ''} onClick={() => setCutFramePortrait(true)}>Portrait</button>
                                  <button id="cut-frame-landscape" className={!cutFramePortrait ? 'active' : ''} onClick={() => setCutFramePortrait(false)}>Landscape</button>
                                </div>
                              </div>
                            </div>
                          </>
                        )}
                        {(cutFrameShape === 'rect' || cutFrameShape === 'circle') && (
                          <div className="prop-row prop-row-sub">
                            <span className="prop-label">Size</span>
                            <div className="prop-control">
                              <input id="cut-frame-size-slider" type="range" min={0.3} max={1} step={0.01}
                                value={cutFrameSize} onChange={e => setCutFrameSize(Number(e.target.value))} />
                            </div>
                            <span className="prop-value">{Math.round(cutFrameSize * 100)}%</span>
                          </div>
                        )}
                      </>
                    )}
                    <div className="prop-section" />
                  </>
                )}

                {!isAnyTruchet && (
                  <>
                    <div className="prop-row">
                      <span className="prop-label">Guides</span>
                      <div className="prop-control">
                        <label className="suppress-label">
                          <input id="guide-tiling" type="checkbox" checked={showTilingGuide}
                            onChange={e => setShowTilingGuide(e.target.checked)} />
                          tiling
                        </label>
                        <label className="suppress-label">
                          <input id="guide-ambo" type="checkbox" checked={showAmbo}
                            onChange={e => setShowAmbo(e.target.checked)} />
                          midpoints
                        </label>
                      </div>
                    </div>
                    <div className="prop-section" />
                  </>
                )}

                <div className="prop-row prop-row-action">
                  <button className="export-btn" onClick={() => canvasRef.current?.exportSVG()}>
                    Export SVG
                  </button>
                </div>

                <label className="debug-toggle">
                  <input type="checkbox" checked={debug} onChange={e => setDebug(e.target.checked)} />
                  debug
                </label>
              </>
            )}

          </div>
        </div>

        {/* Always-visible tab bar */}
        <div className="drawer-tabs">
          <button className={`drawer-tab${activeTab === 'tiling' ? ' active' : ''}`}
            onClick={() => toggleTab('tiling')}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor"
              strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="2" width="7" height="7" rx="1.5"/>
              <rect x="11" y="2" width="7" height="7" rx="1.5"/>
              <rect x="2" y="11" width="7" height="7" rx="1.5"/>
              <rect x="11" y="11" width="7" height="7" rx="1.5"/>
            </svg>
            <span>Tiling</span>
          </button>
          <button className={`drawer-tab${activeTab === 'motif' ? ' active' : ''}`}
            onClick={() => toggleTab('motif')}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor"
              strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 3 L11.8 8.2 L17.5 7 L13.2 10.5 L15.9 16 L10 12.8 L4.1 16 L6.8 10.5 L2.5 7 L8.2 8.2 Z"/>
            </svg>
            <span>Motif</span>
          </button>
          <button className={`drawer-tab${activeTab === 'style' ? ' active' : ''}`}
            onClick={() => toggleTab('style')}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor"
              strokeWidth="1.4" strokeLinecap="round">
              <line x1="3" y1="6" x2="17" y2="6"/>
              <line x1="3" y1="11" x2="17" y2="11"/>
              <line x1="3" y1="16" x2="17" y2="16"/>
              <circle cx="7"  cy="6"  r="2.2" fill="currentColor" stroke="none"/>
              <circle cx="13" cy="11" r="2.2" fill="currentColor" stroke="none"/>
              <circle cx="8"  cy="16" r="2.2" fill="currentColor" stroke="none"/>
            </svg>
            <span>Style</span>
          </button>
          <button id="tab-layers" className={`drawer-tab${activeTab === 'layers' ? ' active' : ''}`}
            onClick={() => toggleTab('layers')}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor"
              strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 2.5 L17.5 6.5 L10 10.5 L2.5 6.5 Z"/>
              <path d="M2.5 10 L10 14 L17.5 10"/>
              <path d="M2.5 13.5 L10 17.5 L17.5 13.5"/>
            </svg>
            <span>Layers</span>
          </button>
        </div>
      </div>

    </div>
  )
}
