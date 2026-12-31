import { describe, it, expect } from 'vitest'
import {
  compileGraph, makeNode, connect, canConnect, disconnect, removeNode, outputsOf, accepts,
  GRAPH_PRESETS, sanitizeGraph, autoLayout, tilingOf, withTiling,
} from './graph.js'
import { PRESETS } from './catalogue.js'
import { createEngine } from './engine.js'
import { builtinRegistry } from './builtin.js'

const strip = stack => stack.map(e => ({ layer: e.layer, visible: e.visible !== false, params: e.params }))

describe('layer graph', () => {
  it('names outputs per layer', () => {
    expect(outputsOf('tiles').map(o => o.port)).toEqual(['tiles', 'edges'])
    expect(outputsOf('hankin').map(o => o.port)).toEqual(['strands', 'gaps', 'centres', 'bands'])
    expect(outputsOf('face-fill')).toEqual([])
    expect(accepts('tiles', 'faces')).toBe(true)
    expect(accepts('faces', 'tiles')).toBe(false)
  })

  it('compiles gaps into a Tiles input as arrange + faces-to-tiles, shared per port', () => {
    const t = makeNode('tiles'), h = makeNode('hankin'), a = makeNode('celtic'), f = makeNode('face-fill')
    let g = { nodes: [t, h, a, f] }
    g = connect(g, t.id, 'tiles', h.id)
    g = connect(g, h.id, 'gaps', a.id)
    g = connect(g, h.id, 'gaps', f.id)
    const { stack, problems } = compileGraph(g)
    expect(problems.size).toBe(0)
    expect(stack.map(e => e.layer)).toEqual(['tiles', 'hankin', 'arrange', 'faces-to-tiles', 'celtic', 'face-fill'])
    const arrange = stack.find(e => e.layer === 'arrange')
    expect(arrange.input).toBe(h.id)
    expect(arrange.visible).toBe(false)
    expect(stack.find(e => e.layer === 'face-fill').input).toBe(arrange.id)
    expect(stack.find(e => e.layer === 'hankin').params.gapMargin).toBeUndefined()
  })

  it('refuses type mismatches and cycles; flags unplugged nodes and their readers', () => {
    const t = makeNode('tiles'), h = makeNode('hankin'), h2 = makeNode('hankin'), f = makeNode('face-fill')
    let g = { nodes: [t, h, h2, f] }
    expect(canConnect(g, t.id, 'tiles', f.id)).toBe(false)   // fill needs shapes
    g = connect(g, h.id, 'gaps', h2.id)
    expect(canConnect(g, h2.id, 'gaps', h.id)).toBe(false)   // loop
    g = connect(g, h2.id, 'centres', f.id)
    const { problems, stack } = compileGraph(g)
    expect([...problems.keys()].sort()).toEqual([h.id, h2.id, f.id].sort())
    expect(stack.map(e => e.layer)).toEqual(['tiles'])
    g = connect(g, t.id, 'tiles', h.id)
    expect(compileGraph(g).problems.size).toBe(0)
    expect(compileGraph(disconnect(g, h.id)).problems.size).toBe(3)
    expect(removeNode(g, h.id).nodes.find(n => n.id === h2.id).from).toBe(null)
  })

  it('edges port feeds strand readers through tile-edges', () => {
    const t = makeNode('tiles'), c = makeNode('cut-paper')
    const g = connect({ nodes: [t, c] }, t.id, 'edges', c.id)
    expect(compileGraph(g).stack.map(e => e.layer)).toEqual(['tiles', 'tile-edges', 'cut-paper'])
  })

  it('presets compile to the same stacks as the old list presets', () => {
    for (const id of ['gaps', 'zellij', 'celtic-gaps', 'nested', 'edge-gaps']) {
      const g = GRAPH_PRESETS.find(p => p.id === id).make()
      const { stack, problems } = compileGraph(g)
      expect(problems.size).toBe(0)
      const old = PRESETS.find(p => p.id === id).make()
      const hide = new Set(['arrange', 'faces-to-tiles'])
      expect(strip(stack).map(e => ({ ...e, visible: hide.has(e.layer) ? true : e.visible })))
        .toEqual(strip(old).map(e => ({ ...e })))
    }
  })

  it('a Knotwork node feeds bands and gaps, and reads any motif\'s gaps', () => {
    const engine = createEngine(builtinRegistry())
    const S = [[[[0, 0], [100, 0], [100, 100], [0, 100]], {}]]
    const run = nodes => {
      const { stack, problems } = compileGraph(nodes)
      expect(problems.size).toBe(0)
      return engine.evaluate(stack.map(e => e.layer === 'tiles' ? { ...e, params: { ...e.params, shapes: S } } : e))
    }
    const g = GRAPH_PRESETS.find(p => p.id === 'knot-gilt').make()
    const { byId, ops } = run(g)
    const knot = g.nodes.find(n => n.layer === 'knot').id
    const tileArea = 100 * 100
    for (const port of ['bands', 'gaps']) {
      const { faces } = byId.get(`${knot}~${port}`).value
      expect(faces.length).toBeGreaterThan(3)
      expect(Math.max(...faces.map(f => f.area))).toBeLessThan(tileArea / 4)   // never the whole tile
    }
    // Ground, then the gap fills, the ribbon, the bevel on it, the outlines.
    const at = group => ops.findIndex(o => o.group === group)
    const fill = ops.findIndex(o => o.kind === 'fill' && o.group !== 'knot-ground')
    expect(at('knot-ground')).toBeLessThan(fill)
    expect(fill).toBeLessThan(at('knot-ribbon'))
    expect(at('knot-ribbon')).toBeLessThan(at('finish'))
    expect(at('finish')).toBeLessThan(at('knot-outline'))
    const inGaps = GRAPH_PRESETS.find(p => p.id === 'knot-gaps').make()
    expect(run(inGaps).ops.some(o => o.group === 'knot-ribbon' && o.paths.length)).toBe(true)
  })

  it('Knotwork stays clear of the bands of the motif it sits in, from Gaps and Centres', () => {
    const engine = createEngine(builtinRegistry())
    const S = []
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const x = i * 100, y = j * 100
      S.push([[[x, y], [x + 100, y], [x + 100, y + 100], [x, y + 100]], {}])
    }
    const toSeg = (p, a, b) => {
      const x = b[0] - a[0], y = b[1] - a[1]
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1)))
      return Math.hypot(p[0] - a[0] - t * x, p[1] - a[1] - t * y)
    }
    for (const port of ['gaps', 'centres']) for (const bandWidth of [0.1, 0.3]) for (const frame of [true, false]) {
      const t = makeNode('tiles'), h = makeNode('hankin', { thick: true, overlap: true, bandWidth })
      const k = makeNode('knot', { k: 12, frame })
      let g = connect({ nodes: [t, h, k] }, t.id, 'tiles', h.id)
      g = connect(g, h.id, port, k.id)
      const { byId } = engine.evaluate(compileGraph(g).stack
        .map(e => e.layer === 'tiles' ? { ...e, params: { ...e.params, shapes: S } } : e))
      const bands = byId.get(h.id).value, pts = byId.get(k.id).value.polylines.flat().filter((_, i) => i % 5 === 0)
      expect(pts.length).toBeGreaterThan(20)
      const near = Math.min(...pts.map(p => Math.min(...bands.centrelines.map(c => toSeg(p, c[0], c[c.length - 1])))))
      expect(near).toBeGreaterThan(bands.halfWidth)
    }
  })

  it('an Arabesque node feeds bands, gaps and cut paper, and reads any motif\'s gaps', () => {
    const engine = createEngine(builtinRegistry())
    const S = [[[[0, 0], [300, 0], [300, 300], [0, 300]], {}]]
    const run = nodes => {
      const { stack, problems } = compileGraph(nodes)
      expect(problems.size).toBe(0)
      return engine.evaluate(stack.map(e => e.layer === 'tiles' ? { ...e, params: { ...e.params, shapes: S } } : e))
    }
    const g = GRAPH_PRESETS.find(p => p.id === 'arabesque-gilt').make()
    const { byId, ops } = run(g)
    const ara = g.nodes.find(n => n.layer === 'arabesque').id
    // Bands into a bevel: the bevel paints over the ink, under nothing opaque.
    const at = group => ops.findIndex(o => o.group === group)
    expect(at('arabesque-ground')).toBeLessThan(at('arabesque-ink'))
    expect(at('arabesque-ink')).toBeLessThan(at('finish'))
    expect(byId.get(`${ara}~bands`).value.faces.length).toBeGreaterThan(10)
    // Gaps and Centres: the spaces stems close off, never the whole tile.
    for (const port of ['gaps', 'centres']) {
      const t = makeNode('tiles'), a = makeNode('arabesque', { width: 0.04, interlace: 1 }), f = makeNode('face-fill')
      let gg = connect({ nodes: [t, a, f] }, t.id, 'tiles', a.id)
      gg = connect(gg, a.id, port, f.id)
      const { faces } = run(gg).byId.get(`${a.id}~${port}`).value
      if (port === 'centres') expect(faces.length).toBeGreaterThan(0)
      expect(Math.max(0, ...faces.map(x => x.area))).toBeLessThan(300 * 300 / 2)
    }
    // Strands into cut paper: the ink is the paper, so there are holes.
    const t = makeNode('tiles'), a = makeNode('arabesque'), c = makeNode('cut-paper')
    let gc = connect({ nodes: [t, a, c] }, t.id, 'tiles', a.id)
    gc = connect(gc, a.id, 'strands', c.id)
    expect(run(gc).byId.get(c.id).value.length).toBeGreaterThan(5)
    // In another motif's gaps.
    const inGaps = GRAPH_PRESETS.find(p => p.id === 'arabesque-gaps').make()
    expect(run(inGaps).ops.some(o => o.group === 'arabesque-ink' && o.paths.length)).toBe(true)
  })

  it('an Art nouveau node feeds bands, gaps and cut paper, and reads any motif\'s gaps', () => {
    const engine = createEngine(builtinRegistry())
    const S = []
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const x = i * 100, y = j * 100
      S.push([[[x, y], [x + 100, y], [x + 100, y + 100], [x, y + 100]], {}])
    }
    const run = g => {
      const { stack, problems } = compileGraph(g)
      expect(problems.size).toBe(0)
      return engine.evaluate(stack.map(e => e.layer === 'tiles' ? { ...e, params: { ...e.params, shapes: S } } : e))
    }
    // Bands into a bevel: over the strands, each with its own width.
    const g = GRAPH_PRESETS.find(p => p.id === 'nouveau-gilt').make()
    const { byId, ops } = run(g)
    const id = g.nodes.find(n => n.layer === 'nouveau').id
    const at = group => ops.findIndex(o => o.group === group)
    expect(at('nouveau-ground')).toBeLessThan(at('nouveau-strands'))
    expect(at('nouveau-strands')).toBeLessThan(at('finish'))
    const bands = byId.get(`${id}~bands`).value.faces
    expect(bands.length).toBeGreaterThan(100)
    expect(new Set(bands.map(b => b.halfWidth.toFixed(2))).size).toBeGreaterThan(3)
    // Gaps and Centres: at most the open water between four tiles (a little
    // over a tile's worth), never the patch, with or without plants.
    for (const curve of ['coil', 'flow']) for (const fill of ['curves', 'both', 'plants']) for (const port of ['gaps', 'centres']) {
      const t = makeNode('tiles'), n = makeNode('nouveau', { curve, fill }), f = makeNode('face-fill')
      let gg = connect({ nodes: [t, n, f] }, t.id, 'tiles', n.id)
      gg = connect(gg, n.id, port, f.id)
      const { faces } = run(gg).byId.get(`${n.id}~${port}`).value
      expect(faces.length, `${curve} ${fill} ${port}`).toBeGreaterThan(9)
      expect(Math.max(...faces.map(x => x.area)), `${curve} ${fill} ${port}`).toBeLessThan(100 * 100 * 1.5)
    }
    // Strands into cut paper: the ground is the paper.
    const t = makeNode('tiles'), n = makeNode('nouveau'), c = makeNode('cut-paper')
    let gc = connect({ nodes: [t, n, c] }, t.id, 'tiles', n.id)
    gc = connect(gc, n.id, 'strands', c.id)
    expect(run(gc).byId.get(c.id).value.length).toBeGreaterThan(50)
    // The glazed tile lights its coils over their own colour.
    const tile = run(GRAPH_PRESETS.find(p => p.id === 'nouveau-tile').make()).ops.map(o => o.group)
    expect(tile.lastIndexOf('nouveau-strands')).toBeLessThan(tile.indexOf('finish'))
    // In another motif's gaps, and on a Subtiling.
    const inGaps = GRAPH_PRESETS.find(p => p.id === 'nouveau-gaps').make()
    expect(run(inGaps).ops.some(o => o.group === 'nouveau-leaves' && o.paths.length)).toBe(true)
    const t2 = makeNode('tiles'), sub = makeNode('subtile'), n2 = makeNode('nouveau')
    let g2 = connect({ nodes: [t2, sub, n2] }, t2.id, 'tiles', sub.id)
    g2 = connect(g2, sub.id, 'tiles', n2.id)
    expect(run(g2).byId.get(n2.id).value.polylines.length).toBeGreaterThan(0)
  })

  it('a Flowers node feeds bands, gaps and cut paper, and reads gaps and subtilings', () => {
    const engine = createEngine(builtinRegistry())
    const S = []
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const x = i * 100, y = j * 100
      S.push([[[x, y], [x + 100, y], [x + 100, y + 100], [x, y + 100]], {}])
    }
    const run = g => {
      const { stack, problems } = compileGraph(g)
      expect(problems.size).toBe(0)
      return engine.evaluate(stack.map(e => e.layer === 'tiles' ? { ...e, params: { ...e.params, shapes: S } } : e))
    }
    // The pillow bevel lies over the petals.
    const { ops } = run(GRAPH_PRESETS.find(p => p.id === 'flowers-glazed').make())
    const groups = ops.map(o => o.group)
    expect(groups.lastIndexOf('flowers')).toBeLessThan(groups.indexOf('finish'))
    // Gaps and Centres are the petals: nothing covers a whole tile.
    for (const port of ['gaps', 'centres']) {
      const t = makeNode('tiles'), n = makeNode('flowers'), f = makeNode('face-fill')
      let g = connect({ nodes: [t, n, f] }, t.id, 'tiles', n.id)
      g = connect(g, n.id, port, f.id)
      const { faces } = run(g).byId.get(`${n.id}~${port}`).value
      expect(faces.length).toBeGreaterThanOrEqual(16 * 4)
      expect(Math.max(...faces.map(x => x.area))).toBeLessThan(100 * 100 * 0.6)
    }
    const t = makeNode('tiles'), n = makeNode('flowers'), c = makeNode('cut-paper')
    let g = connect({ nodes: [t, n, c] }, t.id, 'tiles', n.id)
    g = connect(g, n.id, 'strands', c.id)
    expect(run(g).ops.length).toBeGreaterThan(0)
    const inGaps = run(GRAPH_PRESETS.find(p => p.id === 'flowers-gaps').make())
    expect(inGaps.ops.some(o => o.group === 'flowers' && o.paths.length)).toBe(true)
    const t2 = makeNode('tiles'), sub = makeNode('subtile'), n2 = makeNode('flowers')
    let g2 = connect({ nodes: [t2, sub, n2] }, t2.id, 'tiles', sub.id)
    g2 = connect(g2, sub.id, 'tiles', n2.id)
    expect(run(g2).byId.get(n2.id).value.polylines.length).toBeGreaterThan(0)
  })

  it('a Leaves node feeds bands, gaps and cut paper, and reads any motif\'s gaps', () => {
    const engine = createEngine(builtinRegistry())
    const S = []
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const x = i * 100, y = j * 100
      S.push([[[x, y], [x + 100, y], [x + 100, y + 100], [x, y + 100]], {}])
    }
    const run = g => {
      const { stack, problems } = compileGraph(g)
      expect(problems.size).toBe(0)
      return engine.evaluate(stack.map(e => e.layer === 'tiles' ? { ...e, params: { ...e.params, shapes: S } } : e))
    }
    // The gilt bevel folds every leaf, over its paint.
    const g = GRAPH_PRESETS.find(p => p.id === 'leaves-gilt').make()
    const { byId, ops } = run(g)
    const id = g.nodes.find(n => n.layer === 'leaves').id
    const groups = ops.map(o => o.group)
    expect(groups.lastIndexOf('leaves')).toBeLessThan(groups.indexOf('finish'))
    expect(byId.get(`${id}~bands`).value.faces.length).toBe(32)   // a leaf and a stem per tile
    // Gaps and Centres are the leaves.
    for (const port of ['gaps', 'centres']) {
      const t = makeNode('tiles'), n = makeNode('leaves'), f = makeNode('face-fill')
      let gg = connect({ nodes: [t, n, f] }, t.id, 'tiles', n.id)
      gg = connect(gg, n.id, port, f.id)
      const { faces } = run(gg).byId.get(`${n.id}~${port}`).value
      expect(faces.length).toBeGreaterThanOrEqual(16)
      expect(Math.max(...faces.map(x => x.area))).toBeLessThan(100 * 100)
    }
    const t = makeNode('tiles'), n = makeNode('leaves'), c = makeNode('cut-paper')
    let gc = connect({ nodes: [t, n, c] }, t.id, 'tiles', n.id)
    gc = connect(gc, n.id, 'strands', c.id)
    expect(run(gc).byId.get(c.id).value.length).toBeGreaterThanOrEqual(33)   // two halves per tile, and the sheet
    const inGaps = run(GRAPH_PRESETS.find(p => p.id === 'leaves-gaps').make())
    expect(inGaps.ops.some(o => o.group === 'leaves' && o.paths.length)).toBe(true)
    const t2 = makeNode('tiles'), sub = makeNode('subtile'), n2 = makeNode('leaves')
    let g2 = connect({ nodes: [t2, sub, n2] }, t2.id, 'tiles', sub.id)
    g2 = connect(g2, sub.id, 'tiles', n2.id)
    expect(run(g2).byId.get(n2.id).value.polylines.length).toBeGreaterThan(0)
  })

  it('sanitizes saved graphs and lays nodes out by depth', () => {
    const g = GRAPH_PRESETS[0].make()
    const back = sanitizeGraph(JSON.parse(JSON.stringify(g)))
    expect(compileGraph(back).stack.map(e => e.layer)).toEqual(compileGraph(g).stack.map(e => e.layer))
    expect(sanitizeGraph({ nodes: [{ id: 'x', layer: 'bogus' }] })).toBe(null)
    const laid = autoLayout(g)
    const xs = laid.nodes.map(n => n.x)
    expect(xs[0]).toBeLessThan(xs[2])
    expect(xs[2]).toBeLessThan(xs[3])
  })

  it('a subtiling reads tiles and hands on tiles and edges', () => {
    expect(outputsOf('subtile').map(o => o.port)).toEqual(['tiles', 'edges'])
    const t = makeNode('tiles'), s = makeNode('subtile', { fold: 4 }), h = makeNode('hankin'), c = makeNode('cut-paper')
    let g = { nodes: [t, s, h, c] }
    g = connect(g, t.id, 'tiles', s.id)
    g = connect(g, s.id, 'tiles', h.id)
    g = connect(g, s.id, 'edges', c.id)
    const { stack, problems } = compileGraph(g)
    expect(problems.size).toBe(0)
    expect(stack.find(e => e.layer === 'hankin').input).toBe(s.id)
    expect(stack.find(e => e.layer === 'tile-edges').input).toBe(s.id)
  })

  it('remembers the base tiling on the Tiling node', () => {
    const g = withTiling(GRAPH_PRESETS[0].make(), 'penrose')
    expect(tilingOf(sanitizeGraph(JSON.parse(JSON.stringify(g))))).toBe('penrose')
    expect(tilingOf(GRAPH_PRESETS[0].make())).toBe(null)
  })
})
