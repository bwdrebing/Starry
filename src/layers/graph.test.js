import { describe, it, expect } from 'vitest'
import {
  compileGraph, makeNode, connect, canConnect, disconnect, removeNode, outputsOf, accepts,
  GRAPH_PRESETS, sanitizeGraph, autoLayout, tilingOf, withTiling,
} from './graph.js'
import { PRESETS } from './catalogue.js'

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

describe('graph files', () => {
  it('round-trips a graph and fills in the tiling it was made on', async () => {
    const { exportGraph, importGraph, GRAPH_FILE_KIND } = await import('./graph.js')
    const g = GRAPH_PRESETS.find(p => p.id === 'gaps').make()
    const text = exportGraph(withTiling(g, null), 'girih-db', 'Girih')
    const data = JSON.parse(text)
    expect(data.kind).toBe(GRAPH_FILE_KIND)
    expect(data.version).toBe(1)
    const { graph, name, dropped } = importGraph(text)
    expect(name).toBe('Girih')
    expect(dropped).toBe(0)
    expect(tilingOf(graph)).toBe('girih-db')
    expect(compileGraph(graph).stack.map(e => e.layer)).toEqual(compileGraph(withTiling(g, 'girih-db')).stack.map(e => e.layer))
    expect(graph.nodes.map(n => n.params)).toEqual(withTiling(g, 'girih-db').nodes.map(n => n.params))
  })

  it('keeps a tiling the graph already names', async () => {
    const { exportGraph, importGraph } = await import('./graph.js')
    const g = withTiling(GRAPH_PRESETS[0].make(), 'penrose5')
    expect(tilingOf(importGraph(exportGraph(g, 'girih-db')).graph)).toBe('penrose5')
  })

  it('reads a bare saved graph and drops unknown nodes', async () => {
    const { importGraph } = await import('./graph.js')
    const t = makeNode('tiles'), h = makeNode('hankin', {}, { from: { node: t.id, port: 'tiles' } })
    const text = JSON.stringify({ nodes: [t, h, { id: 'x', layer: 'not-a-layer', params: {} }] })
    const { graph, dropped } = importGraph(text)
    expect(graph.nodes.map(n => n.layer)).toEqual(['tiles', 'hankin'])
    expect(dropped).toBe(1)
  })

  it('refuses files that are not graphs', async () => {
    const { importGraph } = await import('./graph.js')
    expect(() => importGraph('not json')).toThrow(/not JSON/)
    expect(() => importGraph('{"kind":"something-else","nodes":[]}')).toThrow(/isn’t a saved graph/)
    expect(() => importGraph('{"kind":"starry-layer-graph","version":99,"nodes":[]}')).toThrow(/newer version/)
    expect(() => importGraph('{"nodes":[{"id":"a","layer":"hankin"}]}')).toThrow(/no Tiling node/)
  })
})
