import { describe, it, expect } from 'vitest'
import {
  compileGraph, makeNode, connect, canConnect, disconnect, removeNode, outputsOf, accepts,
  GRAPH_PRESETS, sanitizeGraph, autoLayout, tilingOf, withTiling, paintOrder, movePaint, resetPaintOrder, arrivesAs, setScene,
} from './graph.js'
import { PRESETS } from './catalogue.js'
import { createEngine } from './engine.js'
import { builtinRegistry } from './builtin.js'
import { generateMultigrid } from '../penrose.js'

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

  it('a list of input types takes any of them, converting shapes only where needed', () => {
    expect(arrivesAs(['tiles', 'faces'], 'faces')).toBe('faces')
    expect(arrivesAs(['tiles', 'strands'], 'faces')).toBe('tiles')
    expect(arrivesAs(['faces', 'strands'], 'tiles')).toBe(null)
  })

  it('paint order: automatic follows z, and moving a node fixes the order', () => {
    const g = GRAPH_PRESETS.find(p => p.id === 'zellij').make()
    const id = l => g.nodes.find(n => n.layer === l).id
    expect(paintOrder(g)).toEqual([id('face-fill'), id('tiles'), id('hankin')])
    expect(compileGraph(g).stack.some(e => 'z' in e)).toBe(false)
    const moved = movePaint(movePaint(g, id('face-fill'), 1), id('face-fill'), 1)
    expect(paintOrder(moved)).toEqual([id('tiles'), id('hankin'), id('face-fill')])
    const z = l => compileGraph(moved).stack.find(e => e.id === id(l)).z
    expect(z('face-fill')).toBeGreaterThan(z('hankin'))
    expect(movePaint(moved, id('face-fill'), 1)).toBe(moved)          // already on top
    // Saved with the graph; a node added later goes on top, a deleted one drops out.
    const saved = sanitizeGraph(JSON.parse(JSON.stringify(moved)))
    expect(paintOrder(saved)).toEqual(paintOrder(moved))
    const extra = makeNode('guides')
    expect(paintOrder({ ...moved, nodes: [...moved.nodes, extra] }).at(-1)).toBe(extra.id)
    expect(paintOrder(removeNode(moved, id('hankin')))).toEqual([id('tiles'), id('face-fill')])
    expect(resetPaintOrder(moved).order).toBeUndefined()
  })

  it('Celtic hands on the spaces between its strands, none covering the patch', () => {
    const engine = createEngine(builtinRegistry())
    const shapes = generateMultigrid(400, 300, 5)
    const { stack } = compileGraph(GRAPH_PRESETS.find(p => p.id === 'celtic-windows').make())
    const { results } = engine.evaluate(stack.map(e => e.layer === 'tiles' ? { ...e, params: { ...e.params, shapes } } : e))
    const { faces, refLen } = results.find(r => r.layer === 'arrange' && r.value.kind === 'gap').value
    expect(faces.length).toBeGreaterThan(shapes.length)      // one per tile and most corners
    expect(Math.max(...faces.map(f => f.area))).toBeLessThan(4 * refLen * refLen)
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

  it('keeps the picture settings, dropping what it does not know', () => {
    const g = setScene(GRAPH_PRESETS[0].make(), 'light', 90)
    expect(sanitizeGraph(JSON.parse(JSON.stringify(g))).scene).toMatchObject({ light: 90, ground: 'basalt' })
    expect(sanitizeGraph({ ...g, scene: { ground: 'cheese', lift: 'high' } }).scene).toEqual({ ground: 'basalt', light: 320, lift: 36, exposure: 1 })
  })
})

describe('Frame node', () => {
  const root = generateMultigrid(300, 300, 5)
  const run = (g, reach = 120) => {
    const { stack, problems } = compileGraph(g)
    expect(problems.size).toBe(0)
    const t = stack.find(e => e.layer === 'tiles')
    t.params.shapes = root
    t.params.screen = reach * 2
    return createEngine(builtinRegistry()).evaluate(stack)
  }
  const framed = (frameParams, wiring) => {
    const t = makeNode('tiles'), f = makeNode('frame', frameParams)
    let g = { nodes: [t, f] }
    g = connect(g, t.id, 'tiles', f.id)
    for (const [layer, params, port] of wiring) {
      const n = makeNode(layer, params)
      g = connect({ nodes: [...g.nodes, n] }, f.id, port, n.id)
    }
    return { g, f }
  }

  it('offers every shape, and polygons by their sides', () => {
    for (const shape of ['circle', 'oval', 'rect', 'polygon', 'arch', 'steps']) {
      const { g } = framed({ shape, sides: 5 }, [['face-fill', {}, 'border'], ['hankin', {}, 'inside']])
      const { ops } = run(g)
      expect(ops.find(o => o.kind === 'fill' && o.frame == null), shape).toBeTruthy()
      expect(ops.filter(o => o.kind === 'stroke').every(o => o.frame?.length === 1), shape).toBe(true)
    }
  })

  it('cuts its border into tiles that a motif can fill, clipped to the band', () => {
    const { g } = framed({ shape: 'rect', ratio: '3:2', portrait: false }, [['celtic', { width: 0.3 }, 'cells']])
    const { ops } = run(g)
    const knot = ops.filter(o => o.kind === 'stroke' && !o.screenOnly)
    expect(knot.length).toBeGreaterThan(0)
    expect(knot.every(o => o.frame?.length === 1 && o.frame[0].hole)).toBe(true)
  })

  it('takes embellishments on its border: bevel ridge, echo rings both sides, rope', () => {
    const { g } = framed({ shape: 'arch' }, [['bevel', {}, 'border'], ['echo', { count: 2 }, 'border'], ['band-pattern', {}, 'border']])
    const { ops } = run(g)
    expect(ops.find(o => o.kind === 'fillStroke').paths.length).toBeGreaterThan(20)
    expect(ops.find(o => o.group === 'echo').paths).toHaveLength(4)
  })

  it('is the paper frame of cut paper made from its Inside', () => {
    const t = makeNode('tiles'), f = makeNode('frame', { shape: 'polygon', sides: 6, width: 0.5 })
    const h = makeNode('hankin'), c = makeNode('cut-paper')
    let g = { nodes: [t, f, h, c] }
    g = connect(g, t.id, 'tiles', f.id)
    g = connect(g, f.id, 'inside', h.id)
    g = connect(g, h.id, 'strands', c.id)
    const { ops, results } = run(g)
    const cut = ops.find(o => o.group === 'cut-region')
    expect(cut.frame ?? null).toBe(null)
    const frame = results.find(r => r.slot === f.id).value.clip.border
    const far = Math.max(...cut.paths.flatMap(p => p.pts).map(q => Math.hypot(...q)))
    expect(far).toBeCloseTo(Math.max(...frame.outer.map(q => Math.hypot(...q))), 0)
  })

  it('works on another motif\'s Gaps and on a Subtiling', () => {
    for (const [layer, params, port] of [['hankin', { thick: true, overlap: true, bandWidth: 0.15 }, 'gaps'], ['subtile', { fold: 5 }, 'tiles']]) {
      const t = makeNode('tiles'), m = makeNode(layer, params), f = makeNode('frame', { shape: 'circle' }), h = makeNode('hankin')
      let g = { nodes: [t, m, f, h] }
      g = connect(g, t.id, 'tiles', m.id)
      g = connect(g, m.id, port, f.id)
      g = connect(g, f.id, 'inside', h.id)
      const { results } = run(g)
      const inside = results.find(r => r.slot === f.id).value
      expect(inside.shapes.length, layer).toBeGreaterThan(0)
    }
  })

  it('has presets that compile cleanly', () => {
    for (const id of ['frame-celtic', 'frame-gothic', 'frame-hex-cut']) {
      expect(compileGraph(GRAPH_PRESETS.find(p => p.id === id).make()).problems.size, id).toBe(0)
    }
  })
})
