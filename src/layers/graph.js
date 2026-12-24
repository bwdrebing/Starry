// Layer graphs: the Layers tab's node editor.
//
// A graph is { nodes: [{ id, layer, params, visible, x, y, from }] }. Each
// node is one layer (see catalogue.js). A node with an input names where it
// reads from: from = { node, port }. Nodes have named outputs:
//
//   Tiling, Subtiling         → Tiles, Edges (the tile outlines as strands)
//   Hankin / Celtic / Edges / Kufic / Knotwork → Strands, Gaps, Centres, Bands (faces)
//   fills, outlines, cut paper → nothing (they only paint)
//
// Gaps, Centres and Bands (the shapes inside the bands, empty for thin
// strands) plug into a Faces input (fills, outlines, bevel, …) or straight into
// a Tiles input (another motif): the conversion happens on the wire.
//
// compileGraph turns a graph into a plain stack for the engine (engine.js):
// one entry per node, in dependency order, plus hidden helper entries for the
// derived ports (arrange for Gaps / Centres, faces-to-tiles where they feed a
// Tiles input, tile-edges for Edges). Helpers are shared by every wire from
// the same port, so the engine computes each port once and caches it like any
// other layer.

import { LAYER_UI, defaultParams } from './catalogue.js'
import { MATERIALS, SCENE_DEFAULTS } from '../relief/materials.js'

const DEG = Math.PI / 180

export const MOTIF_LAYERS = ['hankin', 'celtic', 'edge', 'kufic', 'knot']

// The node types the editor offers, in menu order.
export const GRAPH_LAYERS = ['subtile', 'hankin', 'celtic', 'edge', 'kufic', 'knot', 'face-fill', 'face-outline', 'echo', 'bevel', 'band-pattern', 'surface', 'guides', 'cut-paper']

export const TYPE_LABEL = { tiles: 'Tiles', strands: 'Strands', faces: 'Shapes', paint: 'Paint', region: 'Paint', none: '' }

// Named outputs of a node: [{ port, type, label }]. Takes a layer name, or a
// node and its graph: an output marked 'same' (Select's, say) has the type of
// whatever the node is reading, or the first type it takes while unplugged.
export function outputsOf(node, graph = null) {
  const layer = typeof node === 'string' ? node : node?.layer
  const own = LAYER_UI[layer]?.outputs
  if (own) return own.map(o => (o.type === 'same' ? { ...o, type: readType(node, graph) ?? inputsOf(layer)[0] } : o))
  if (layer === 'tiles' || layer === 'subtile') return [
    { port: 'tiles', type: 'tiles', label: 'Tiles' },
    { port: 'edges', type: 'strands', label: 'Edges' },
  ]
  if (LAYER_UI[layer]?.output === 'strands') return [
    { port: 'strands', type: 'strands', label: 'Strands' },
    { port: 'gaps', type: 'faces', label: 'Gaps' },
    { port: 'centres', type: 'faces', label: 'Centres' },
    { port: 'bands', type: 'faces', label: 'Bands' },
  ]
  return []
}

// The type a node's input is reading, or null.
function readType(node, graph, seen = new Set()) {
  if (!graph || !node?.from || seen.has(node.id)) return null
  seen.add(node.id)
  const src = graph.nodes.find(n => n.id === node.from.node)
  const own = src && LAYER_UI[src.layer]?.outputs?.find(o => o.port === node.from.port)
  if (own?.type === 'same') return readType(src, graph, seen) ?? inputsOf(src.layer)[0]
  return (src && outputsOf(src, graph).find(o => o.port === node.from.port)?.type) ?? null
}

// The types a layer's input takes ([] for none), and the first of them.
export function inputsOf(layer) {
  const inp = LAYER_UI[layer]?.input ?? 'none'
  return inp === 'none' ? [] : [].concat(inp)
}
export function inputOf(layer) {
  return inputsOf(layer)[0] ?? 'none'
}

// What an output of type `out` arrives as at an input that takes `inp` (a
// type or a list), or null if it doesn't fit. Shapes become tiles on the wire
// where only tiles are taken.
export function arrivesAs(inp, out) {
  const list = [].concat(inp)
  if (list.includes(out)) return out
  return out === 'faces' && list.includes('tiles') ? 'tiles' : null
}
export function accepts(inp, out) {
  return arrivesAs(inp, out) !== null
}

const TAKES = { tiles: 'Tiles, Gaps, Centres or Bands', faces: 'Shapes', strands: 'Strands or Edges', points: 'Points' }
// "Tiles, Gaps, Centres or Bands", for messages and tooltips.
export function takesText(layer) {
  const list = inputsOf(layer)
  if (list.length === 1) return TAKES[list[0]] ?? TYPE_LABEL[list[0]]
  return list.map(t => TYPE_LABEL[t]).join(', ').replace(/, ([^,]*)$/, ' or $1')
}

// Extra controls the graph adds to motif nodes (the Gaps port's inset).
export const GRAPH_PARAMS = {
  gapMargin: { key: 'gapMargin', label: 'Gap margin', type: 'range', min: 0, max: 0.3, step: 0.005, default: 0.02 },
}

let counter = 0
export const newNodeId = layer => `${layer}-${Date.now().toString(36)}${(counter++).toString(36)}`

export function makeNode(layer, over = {}, extra = {}) {
  const params = { ...defaultParams(layer), ...over }
  if (MOTIF_LAYERS.includes(layer) && params.gapMargin == null) params.gapMargin = GRAPH_PARAMS.gapMargin.default
  return { id: newNodeId(layer), layer, visible: true, params, from: null, x: 0, y: 0, ...extra }
}

const portKey = (node, port) => `${node}:${port}`

// Does `node` (transitively) read from `target`? Used to refuse cycles.
export function dependsOn(graph, node, target) {
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const seen = new Set()
  let cur = byId.get(node)
  while (cur && !seen.has(cur.id)) {
    if (cur.id === target) return true
    seen.add(cur.id)
    cur = cur.from ? byId.get(cur.from.node) : null
  }
  return false
}

// May output (fromNode, port) be wired into toNode's input?
export function canConnect(graph, fromNode, port, toNode) {
  if (fromNode === toNode) return false
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const src = byId.get(fromNode), dst = byId.get(toNode)
  if (!src || !dst) return false
  const out = outputsOf(src, graph).find(o => o.port === port)
  if (!out || !accepts(inputsOf(dst.layer), out.type)) return false
  return !dependsOn(graph, fromNode, toNode)
}

export function connect(graph, fromNode, port, toNode) {
  if (!canConnect(graph, fromNode, port, toNode)) return graph
  return { ...graph, nodes: graph.nodes.map(n => n.id === toNode ? { ...n, from: { node: fromNode, port } } : n) }
}

export function disconnect(graph, toNode) {
  return { ...graph, nodes: graph.nodes.map(n => n.id === toNode ? { ...n, from: null } : n) }
}

// Removes a node; anything that read from it is left unplugged.
export function removeNode(graph, id) {
  return {
    ...graph,
    nodes: graph.nodes.filter(n => n.id !== id).map(n => n.from?.node === id ? { ...n, from: null } : n),
  }
}

export function updateNode(graph, id, f) {
  return { ...graph, nodes: graph.nodes.map(n => n.id === id ? f(n) : n) }
}

// Every node's input that is wired from (node, port).
export function readersOf(graph, node, port) {
  return graph.nodes.filter(n => n.from?.node === node && n.from?.port === port)
}

// ── Paint order ─────────────────────────────────────────────────────────────

const paints = n => LAYER_UI[n.layer]?.paints !== false

// The ids of the nodes that paint, bottom first. graph.order holds the order
// the user set, if any; nodes added since go on top. Without one, the layers'
// own z decides, then the order the engine runs them in.
export function paintOrder(graph) {
  const ids = graph.nodes.filter(paints).map(n => n.id)
  if (graph.order) {
    const have = new Set(ids)
    const set = graph.order.filter(id => have.has(id))
    const listed = new Set(set)
    return [...set, ...ids.filter(id => !listed.has(id))]
  }
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const run = runOrder(graph)
  const z = id => LAYER_UI[byId.get(id).layer].z ?? 0
  return run.filter(id => paints(byId.get(id))).sort((a, b) => z(a) - z(b) || run.indexOf(a) - run.indexOf(b))
}

// Sources before their readers, as compileGraph visits them.
function runOrder(graph) {
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const out = [], seen = new Set()
  const visit = n => {
    if (seen.has(n.id)) return
    seen.add(n.id)
    const src = n.from && byId.get(n.from.node)
    if (src) visit(src)
    out.push(n.id)
  }
  graph.nodes.forEach(visit)
  return out
}

// Moves a node one place up (+1, nearer the viewer) or down (−1).
export function movePaint(graph, id, by) {
  const order = paintOrder(graph)
  const i = order.indexOf(id), j = i + by
  if (i < 0 || j < 0 || j >= order.length) return graph
  ;[order[i], order[j]] = [order[j], order[i]]
  return { ...graph, order }
}

export function resetPaintOrder(graph) {
  const { order, ...rest } = graph
  return rest
}

// ── The picture as a whole ─────────────────────────────────────────────────

export const usesRelief = graph => graph.nodes.some(n => n.layer === 'surface')

export function setScene(graph, key, value) {
  return { ...graph, scene: { ...SCENE_DEFAULTS, ...graph.scene, [key]: value } }
}

// The engine stack for a graph, and the nodes that can't be drawn:
// { stack, problems: Map(nodeId → message), order: [nodeId] }.
export function compileGraph(graph) {
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const stack = []
  const problems = new Map()
  const state = new Map()     // id → 'visiting' | 'ok' | 'bad'
  const helpers = new Set()
  const order = []

  // A paint order the user set replaces the layers' own z.
  const zOf = graph.order ? new Map(paintOrder(graph).map((id, i) => [id, i])) : null

  const helper = (id, layer, params, input) => {
    if (!helpers.has(id)) {
      helpers.add(id)
      stack.push({ id, layer, params, visible: false, input })
    }
    return id
  }

  // Engine entry id that yields `port` of node `src`, as type `want`.
  const portEntry = (src, out, want) => {
    const own = LAYER_UI[src.layer].outputs
    if (own) {
      const e = out.port === own[0].port ? src.id : helper(`${src.id}~${out.port}`, 'port', { port: out.port }, src.id)
      return want === 'tiles' && out.type === 'faces' ? helper(`${e}~tiles`, 'faces-to-tiles', {}, e) : e
    }
    if (out.port === 'tiles' || out.port === 'strands') return src.id
    if (out.port === 'edges') return helper(`${src.id}~edges`, 'tile-edges', {}, src.id)
    const mode = out.port === 'gaps' ? 'gap' : out.port === 'bands' ? 'band' : 'centre'
    const faces = helper(`${src.id}~${out.port}`, 'arrange',
      mode === 'band' ? { mode } : { mode, margin: src.params?.gapMargin ?? GRAPH_PARAMS.gapMargin.default }, src.id)
    return want === 'tiles' ? helper(`${faces}~tiles`, 'faces-to-tiles', {}, faces) : faces
  }

  const visit = id => {
    const s = state.get(id)
    if (s) return s === 'ok'
    state.set(id, 'visiting')
    const n = byId.get(id)
    const inp = inputsOf(n.layer)
    let input
    if (inp.length) {
      const src = n.from && byId.get(n.from.node)
      const out = src && outputsOf(src, graph).find(o => o.port === n.from.port)
      let why = null
      if (!src || !out) why = `Not connected: plug ${takesText(n.layer)} into it`
      else if (!accepts(inp, out.type)) why = `${out.label} can't feed ${inp.map(t => TYPE_LABEL[t]).join(' or ')}`
      else if (state.get(src.id) === 'visiting') why = 'Wired in a loop'
      else if (!visit(src.id)) why = 'Its input is not connected'
      if (why) { problems.set(id, why); state.set(id, 'bad'); return false }
      input = portEntry(src, out, arrivesAs(inp, out.type))
    }
    const params = { ...n.params }
    delete params.gapMargin
    stack.push({
      id, layer: n.layer, params, visible: n.visible !== false,
      ...(input ? { input } : {}), ...(zOf ? { z: zOf.get(id) } : {}),
    })
    order.push(id)
    state.set(id, 'ok')
    return true
  }
  graph.nodes.forEach(n => visit(n.id))
  return { stack, problems, order }
}

// Lays nodes out in columns by depth (tiling on the left), keeping the
// order nodes appear in within a column. Returns a new graph.
export const NODE_W = 172
export const NODE_GAP_X = 68
export const NODE_GAP_Y = 22
export function nodeHeight(node) {
  const rows = Math.max(outputsOf(node).length, inputOf(node.layer) === 'none' ? 0 : 1, 1)
  return 34 + rows * 24 + 8
}
export function autoLayout(graph) {
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const depth = new Map()
  const d = (n, seen = new Set()) => {
    if (depth.has(n.id)) return depth.get(n.id)
    if (seen.has(n.id)) return 0
    seen.add(n.id)
    const src = n.from && byId.get(n.from.node)
    const v = src ? d(src, seen) + 1 : (inputOf(n.layer) === 'none' ? 0 : 1)
    depth.set(n.id, v)
    return v
  }
  graph.nodes.forEach(n => d(n))
  const colY = new Map()
  return {
    ...graph,
    nodes: graph.nodes.map(n => {
      const c = depth.get(n.id)
      const y = colY.get(c) ?? 16
      colY.set(c, y + nodeHeight(n) + NODE_GAP_Y)
      return { ...n, x: 16 + c * (NODE_W + NODE_GAP_X), y }
    }),
  }
}

// ── Presets ─────────────────────────────────────────────────────────────────

const GOLD = 'rgba(255,196,80,0.95)'
const TEAL = 'rgba(110,230,200,0.9)'
const BROWN = 'rgba(30,24,18,0.85)'
const DARK_GOLD = 'rgba(70,40,8,0.9)'

// Node fields for a motif that only feeds others, and a preset's picture.
const HIDDEN = { visible: false }
const scene = (ground, more = {}) => ({ ...SCENE_DEFAULTS, ground, ...more })

function chain(spec, more = {}) {
  // spec: [[layer, params, fromIndex, port, node fields], …]; more: graph fields
  const nodes = []
  for (const [layer, params = {}, from = null, port = null, extra = {}] of spec) {
    const n = makeNode(layer, params, extra)
    if (from != null) n.from = { node: nodes[from].id, port }
    nodes.push(n)
  }
  return autoLayout({ nodes, ...more })
}

export const GRAPH_PRESETS = [
  { id: 'gaps', label: 'Hankin in the gaps', make: () => chain([
    ['tiles'],
    ['guides', {}, 0, 'tiles'],
    ['hankin', { theta: 54 * DEG, thick: true, overlap: true, bandWidth: 0.2, gapMargin: 0.02 }, 0, 'tiles'],
    ['hankin', { theta: 30 * DEG, color: GOLD }, 2, 'gaps'],
  ]) },
  { id: 'zellij', label: 'Zellij shapes', make: () => chain([
    ['tiles'],
    ['hankin', { theta: 54 * DEG }, 0, 'tiles'],
    ['face-fill', { opacity: 0.45 }, 1, 'centres'],
  ]) },
  { id: 'celtic-gaps', label: 'Celtic in Hankin gaps', make: () => chain([
    ['tiles'],
    ['hankin', { theta: 54 * DEG, thick: true, overlap: true, bandWidth: 0.24, gapMargin: 0.03 }, 0, 'tiles'],
    ['celtic', { width: 0.08, gap: 0.02, color: TEAL }, 1, 'gaps'],
  ]) },
  { id: 'celtic-windows', label: 'Celtic, filled gaps', make: () => chain([
    ['tiles'],
    ['celtic', { width: 0.2, gap: 0.03, gapMargin: 0 }, 0, 'tiles'],
    ['bevel', { finish: 'gilt' }, 1, 'bands'],
    ['face-fill', { opacity: 0.6 }, 1, 'gaps'],
  ]) },
  { id: 'nested', label: 'Three levels deep', make: () => chain([
    ['tiles'],
    ['hankin', { theta: 54 * DEG, thick: true, overlap: true, bandWidth: 0.16, gapMargin: 0.02 }, 0, 'tiles'],
    ['face-fill', { opacity: 0.25 }, 1, 'gaps'],
    ['hankin', { theta: 36 * DEG, thick: true, overlap: true, bandWidth: 0.06, color: GOLD, gapMargin: 0.01 }, 1, 'gaps'],
    ['hankin', { theta: 45 * DEG, color: TEAL, lineWidth: 1 }, 3, 'gaps'],
  ]) },
  { id: 'bevel', label: 'Bevelled bands', make: () => chain([
    ['tiles'],
    ['hankin', { theta: 54 * DEG, thick: true, overlap: true, bandWidth: 0.22, gapMargin: 0, color: BROWN }, 0, 'tiles'],
    ['bevel', { finish: 'stone' }, 1, 'bands'],
    ['bevel', { finish: 'stone', profile: 'sunk' }, 1, 'gaps'],
  ]) },
  { id: 'gilt', label: 'Gilt bands, echo gaps', make: () => chain([
    ['tiles'],
    ['hankin', { theta: 36 * DEG, thick: true, overlap: true, bandWidth: 0.2, gapMargin: 0.02, color: DARK_GOLD }, 0, 'tiles'],
    ['bevel', { finish: 'gilt' }, 1, 'bands'],
    ['echo', { finish: 'gilt', count: 3, spacing: 0.07 }, 1, 'gaps'],
  ]) },
  { id: 'rope', label: 'Rope in the bands', make: () => chain([
    ['tiles'],
    ['guides', {}, 0, 'tiles'],
    ['hankin', { theta: 54 * DEG, thick: true, overlap: true, bandWidth: 0.26 }, 0, 'tiles'],
    ['band-pattern', { style: 'twist', color: GOLD }, 2, 'bands'],
  ]) },
  { id: 'celtic-plait', label: 'Plaited Celtic', make: () => chain([
    ['tiles'],
    ['celtic', { width: 0.3, gap: 0.03 }, 0, 'tiles'],
    ['bevel', { finish: 'gilt' }, 1, 'bands'],
    ['band-pattern', { style: 'braid', shape: 'curved', ribbon: false, color: 'rgba(70,40,8,0.9)' }, 1, 'bands'],
  ]) },
  { id: 'edge-gaps', label: 'Edge arcs in the gaps', make: () => chain([
    ['tiles'],
    ['guides', {}, 0, 'tiles'],
    ['hankin', { theta: 36 * DEG, thick: true, overlap: true, bandWidth: 0.2, gapMargin: 0.02 }, 0, 'tiles'],
    ['edge', { k: 2, color: TEAL }, 2, 'gaps'],
  ]) },
  { id: 'kufic-gaps', label: 'Kufic in Hankin gaps', make: () => chain([
    ['tiles'],
    ['hankin', { theta: 54 * DEG, thick: true, overlap: true, bandWidth: 0.12, gapMargin: 0.02 }, 0, 'tiles'],
    ['kufic', { k: 9, frame: false }, 1, 'gaps'],
  ]) },
  { id: 'kufic-carved', label: 'Carved Kufic', make: () => chain([
    ['tiles'],
    ['kufic', { frame: false }, 0, 'tiles'],
    ['bevel', { finish: 'gilt', profile: 'sunk', base: false }, 1, 'bands'],
  ]) },
  { id: 'knot-gaps', label: 'Knotwork in Hankin gaps', make: () => chain([
    ['tiles'],
    ['hankin', { theta: 54 * DEG, thick: true, overlap: true, bandWidth: 0.12, gapMargin: 0.02 }, 0, 'tiles'],
    ['knot', { k: 7, border: false }, 1, 'gaps'],
  ]) },
  { id: 'knot-gilt', label: 'Gilt knotwork', make: () => chain([
    ['tiles'],
    ['knot', { gapMargin: 0 }, 0, 'tiles'],
    ['bevel', { finish: 'gilt' }, 1, 'bands'],
    ['face-fill', { opacity: 0.6 }, 1, 'gaps'],
  ]) },
  { id: 'subtile-penrose', label: 'Decagons on Penrose', make: () => chain([
    ['tiles', { config: 'penrose' }],
    ['subtile', { fold: 5, view: 'tiling' }, 0, 'tiles'],
    ['hankin', { theta: 36 * DEG }, 1, 'tiles'],
  ]) },
  { id: 'subtile-12', label: 'Dodecagons on hexagons', make: () => chain([
    ['tiles', { config: '6/m30/r(h1)' }],
    ['guides', {}, 0, 'tiles'],
    ['subtile', { fold: 6 }, 0, 'tiles'],
    ['hankin', { theta: 30 * DEG, thick: true, overlap: true, bandWidth: 0.12 }, 2, 'tiles'],
  ]) },
  // Relief: the motif nodes are hidden and only feed the surfaces.
  { id: 'deep-hall', label: 'Deep hall (relief)', make: () => chain([
    ['tiles', { config: '8-4/m90/r(h4)', radius: 1, zoom: 2.2 }],
    ['hankin', { theta: 28 * DEG, thick: true, overlap: true, overlapGap: 0.02, bandWidth: 0.17, gapMargin: 0 }, 0, 'tiles', HIDDEN],
    ['kufic', { k: 9 }, 1, 'gaps', HIDDEN],
    ['surface', { material: 'basalt', cut: true, height: 0.03, bevel: 0.012 }, 2, 'bands'],
    ['surface', { material: 'gold', height: 0.07, bevel: 0.05 }, 1, 'bands'],
  ], { scene: scene('granite') }) },
  { id: 'stepped-vault', label: 'Stepped vault (relief)', make: () => chain([
    ['tiles', { config: 'penrose8', radius: 1, zoom: 1.8 }],
    ['hankin', { theta: 45 * DEG, thick: true, overlap: true, overlapGap: 0.02, bandWidth: 0.12, gapMargin: 0 }, 0, 'tiles', HIDDEN],
    ['surface', { material: 'granite', profile: 'stepped', steps: 5, cut: true, height: 0.24, bevel: 0.22 }, 1, 'gaps'],
    ['surface', { material: 'gold', height: 0.05, bevel: 0.036 }, 1, 'bands'],
  ], { scene: scene('granite') }) },
  { id: 'angular-knot', label: 'Angular knot (relief)', make: () => chain([
    ['tiles', { config: '4/m45/r(h1)', radius: 1, zoom: 1.6 }],
    ['celtic', { width: 0.26, tension: 0.05, gap: 0.015, breakProb: 0.2, breakSeed: 9 }, 0, 'tiles', HIDDEN],
    ['surface', { material: 'silver', height: 0.09, bevel: 0.06, trim: 'gold', trimWidth: 0.03 }, 1, 'bands'],
  ], { scene: scene('basalt') }) },
  { id: 'jewel-tiles', label: 'Cut jewels (relief)', make: () => chain([
    ['tiles', { config: 'girih-dhb', radius: 1 }],
    ['surface', {
      material: { vary: 'class', values: ['sapphire', 'emerald', 'ruby'] }, profile: 'gem', height: 0.3, bevel: 0.5,
    }, 0, 'tiles'],
    ['surface', { material: 'gold', lineWidth: 0.1, height: 0.06, bevel: 0.05 }, 0, 'edges'],
  ], { scene: scene('basalt') }) },
  { id: 'embers', label: 'Basalt and ember (relief)', make: () => chain([
    ['tiles', { config: '6/m30/r(h1)', radius: 1, zoom: 1.3 }],
    ['surface', {
      material: { vary: 'random', values: ['basalt', 'slate', 'basalt', 'granite'] },
      height: { vary: 'random', from: 0.06, to: 0.4 }, bevel: 0.07, seed: 4,
    }, 0, 'tiles'],
    ['surface', { material: 'none', cut: true, height: 0.02, lineWidth: 0.07, glow: 0.45, glowColor: '#ff5a0c', glowCore: 0.5 }, 0, 'edges'],
  ], { scene: scene('basalt') }) },
  { id: 'silver-enamel', label: 'Silver on enamel (relief)', make: () => chain([
    ['tiles', { config: 'penrose', radius: 1, zoom: 1.8 }],
    ['celtic', { width: 0.09, tension: 0.9, gap: 0.02, gapMargin: 0.02 }, 0, 'tiles', HIDDEN],
    ['surface', { material: { vary: 'class', values: ['midnight', 'teal', 'night', 'teal'] }, profile: 'round', height: 0.05, bevel: 0.12 }, 1, 'gaps'],
    ['surface', { material: 'silver', profile: 'round', height: 0.05, bevel: 0.05 }, 1, 'bands'],
  ], { scene: scene('midnight') }) },
]

// Graphs are saved as JSON; drop anything the catalogue doesn't know, and
// wires to nodes that are gone.
export function sanitizeGraph(g) {
  if (!g || !Array.isArray(g.nodes)) return null
  const nodes = g.nodes.filter(n => n && LAYER_UI[n.layer] && (n.layer === 'tiles' || GRAPH_LAYERS.includes(n.layer)))
    .map(n => ({
      id: String(n.id), layer: n.layer, visible: n.visible !== false,
      params: { ...makeNode(n.layer).params, ...(n.params ?? {}) },
      x: Number.isFinite(n.x) ? n.x : 0, y: Number.isFinite(n.y) ? n.y : 0,
      from: n.from && typeof n.from.node === 'string' ? { node: n.from.node, port: String(n.from.port) } : null,
    }))
  if (!nodes.some(n => n.layer === 'tiles')) return null
  const ids = new Set(nodes.map(n => n.id))
  for (const n of nodes) if (n.from && !ids.has(n.from.node)) n.from = null
  const out = { nodes }
  if (g.scene && typeof g.scene === 'object') {
    out.scene = { ...SCENE_DEFAULTS }
    for (const k of ['light', 'lift', 'exposure']) if (Number.isFinite(g.scene[k])) out.scene[k] = g.scene[k]
    if (MATERIALS[g.scene.ground] || g.scene.ground === 'none') out.scene.ground = g.scene.ground
  }
  if (Array.isArray(g.order)) out.order = g.order.map(String).filter(id => ids.has(id))
  return out
}

// The tiling a graph asks for (its Tiling node's config string), or null.
export const tilingOf = graph => graph.nodes.find(n => n.layer === 'tiles')?.params.config ?? null

export const radiusOf = graph => graph.nodes.find(n => n.layer === 'tiles')?.params.radius ?? null

export const zoomOf = graph => graph.nodes.find(n => n.layer === 'tiles')?.params.zoom ?? 1

const setTiles = (graph, params) => ({
  ...graph, nodes: graph.nodes.map(n => n.layer === 'tiles' ? { ...n, params: { ...n.params, ...params } } : n),
})

// A newly picked tiling opens at its own scale.
export const withTiling = (graph, config) => setTiles(graph, { config, radius: null, zoom: null })
export const withRadius = (graph, radius) => setTiles(graph, { radius })
