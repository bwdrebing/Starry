import { describe, it, expect } from 'vitest'
import { pointsOf } from './points.js'
import { chosen } from './select.js'
import { stamp } from './stamp.js'
import { makeFaces, makeStrands, makeTiles } from './types.js'
import { addChain, chainsFor, compileGraph, connect, GRAPH_LAYERS, makeNode, NODE_GROUPS, outputsOf } from './graph.js'
import { createEngine } from './engine.js'
import { builtinRegistry } from './builtin.js'
import { generateMultigrid } from '../penrose.js'
import { distToBoundary, pointInPolygon, signedArea } from '../geom/index.js'
import { SYMBOLS } from '../ornament/symbols.js'
import { insetShape, roundShape } from '../ornament/reshape.js'
import { frameOutline } from '../ornament/frames.js'
import { branches, scroll } from '../ornament/grow.js'
import { acanthus } from '../ornament/acanthus.js'
import { growLayer } from './grow.js'
import { CHAINS } from './chains.js'
import { frameLayer, reshapeLayer, strokeLayer } from './shapers.js'

const box = (x, y, s = 10) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]]
const tiles = makeTiles([[box(0, 0), 0], [box(10, 0), 0], [[[0, 10], [10, 10], [5, 18]], 0]], { refLen: 10 })
const at = (value, place, more = {}) => pointsOf(value, { ...makeNode('points').params, at: place, ...more })
const params = (layer, more) => ({ ...makeNode(layer).params, ...more })

describe('Points', () => {
  it('counts shared corners and edges once', () => {
    expect(at(tiles, 'centres').map(q => q.n)).toEqual([4, 4, 3])
    expect(at(tiles, 'centres')[0]).toMatchObject({ p: [5, 5], room: 5 })
    const corners = at(tiles, 'corners')
    expect(corners).toHaveLength(7)
    expect(corners.find(q => q.p[0] === 10 && q.p[1] === 10).n).toBe(3)
    expect(at(tiles, 'mids')).toHaveLength(9)
  })

  it('spaces points along lines and keeps them off the ends', () => {
    const line = makeStrands({ polylines: [[[0, 0], [100, 0]]], refLen: 10 })
    const run = at(line, 'along', { spacing: 1, margin: 1 })
    expect(run).toHaveLength(8)
    expect(run[0].p[0]).toBeGreaterThanOrEqual(10)
    expect(run[1].p[0] - run[0].p[0]).toBeCloseTo(10)
    const back = makeStrands({ polylines: [[[100, 0], [0, 0]]], refLen: 10 })
    for (const q of at(back, 'along', { facing: 'upright' })) expect(Math.cos(q.a)).toBeCloseTo(1)
  })

  it('finds crossings and ends of lines', () => {
    const cross = makeStrands({ polylines: [[[0, 0], [20, 0]], [[10, -10], [10, 10]]], refLen: 10 })
    const found = at(cross, 'crossings')
    expect(found).toHaveLength(1)
    expect(found[0].n).toBe(4)
    expect(at(cross, 'ends')).toHaveLength(2)
  })

  it('scatters inside the shape, apart, the same way every time', () => {
    const big = makeFaces([{ pts: box(0, 0, 100), area: 1e4 }], { refLen: 10 })
    const a = at(big, 'scatter', { spacing: 1 })
    expect(a.length).toBeGreaterThan(30)
    expect(at(big, 'scatter', { spacing: 1 })).toEqual(a)
    a.forEach((q, i) => {
      expect(pointInPolygon(q.p, box(0, 0, 100))).toBe(true)
      for (let j = 0; j < i; j++) expect(Math.hypot(q.p[0] - a[j].p[0], q.p[1] - a[j].p[1])).toBeGreaterThanOrEqual(10)
    })
  })
})

describe('Stamp', () => {
  const points = { type: 'points', refLen: 10, items: at(tiles, 'centres') }
  it('draws every symbol, with outlines wound the same way', () => {
    for (const symbol of Object.keys(SYMBOLS)) {
      const { faces, lines } = stamp(points, params('stamp', { symbol }))
      expect(faces.length + lines.length, symbol).toBeGreaterThan(0)
      expect(faces.every(f => f.area > 0 && f.pts.flat().every(Number.isFinite)), symbol).toBe(true)
    }
  })
  it('takes its sides and copies from the point, and stays inside when asked', () => {
    const n = stamp(points, params('stamp', { symbol: 'polygon', n: 0, copies: 1 })).faces.map(f => f.pts.length)
    expect(n).toEqual([4, 4, 3])
    expect(stamp(points, params('stamp', { symbol: 'petal', copies: 0 })).faces).toHaveLength(11)
    const big = stamp(points, params('stamp', { symbol: 'polygon', size: 0.8, inside: true })).faces
    expect(big[0].pts.every(q => pointInPolygon(q, tiles.shapes[0][0]))).toBe(true)
  })
})

describe('Select', () => {
  it('chooses by sides, size, distance, turn and share', () => {
    const pick = more => chosen(tiles, params('select', more))
    expect(pick({ by: 'sides', sides: 3 })).toEqual([false, false, true])
    expect(pick({ by: 'class', rank: 1 })).toEqual([true, true, false])
    expect(pick({ by: 'near', distance: 1 })).toEqual([true, false, false])
    expect(pick({ by: 'every', every: 2, start: 1 })).toEqual([true, false, true])
    expect(pick({ by: 'random', share: 1 })).toEqual([true, true, true])
  })
})

describe('Reshape', () => {
  it('insets curves and splits shapes at a waist', () => {
    const ring = Array.from({ length: 80 }, (_, i) => [50 * Math.cos(i * Math.PI / 40), 30 * Math.sin(i * Math.PI / 40)])
    const [oval] = insetShape(ring, 22, 0.02)
    expect(oval.every(q => distToBoundary(q, ring) > 21.8)).toBe(true)
    const waist = [[0, 0], [40, 0], [50, 8], [60, 0], [100, 0], [100, 20], [60, 20], [50, 12], [40, 20], [0, 20]]
    expect(insetShape(waist, 1, 0.01)).toHaveLength(1)
    expect(insetShape(waist, 4, 0.01)).toHaveLength(2)
    expect(insetShape(waist, 11, 0.01)).toHaveLength(0)
  })
  it('rounds corners inside the outline', () => {
    const r = roundShape(box(0, 0), 3)
    expect(r.length).toBeGreaterThan(12)
    expect(signedArea(r)).toBeCloseTo(100 - (4 - Math.PI) * 9, 0)
  })
  it('nests copies and drops small ones', () => {
    const run = more => reshapeLayer.run(tiles, params('reshape', more)).faces
    expect(run({ inset: 0, copies: 3, step: 0.1 })).toHaveLength(9)
    expect(run({ inset: 0, smallest: 0.8 })).toHaveLength(2)
  })
})

describe('Stroke', () => {
  it('swells, tapers and thins at forks', () => {
    const lines = [[[0, 0], [100, 0]], [[0, 50], [100, 50]]]
    const across = (f, x) => { const y = f.pts.filter(q => Math.abs(q[0] - x) < 1).map(q => q[1]); return Math.max(...y) - Math.min(...y) }
    const run = (more, depths) => strokeLayer.run(makeStrands({ polylines: lines, refLen: 10, depths }), params('stroke', { width: 1, thin: 0.2, ...more })).faces
    const [swell] = run({ profile: 'swell' }), [taper] = run({ profile: 'taper' })
    expect(across(swell, 50)).toBeCloseTo(10, 1)
    expect(across(swell, 0)).toBeCloseTo(2, 0)
    expect(across(taper, 0)).toBeCloseTo(10, 0)
    expect(across(taper, 100)).toBeCloseTo(2, 0)
    const [root, branch] = run({ profile: 'even' }, [0, 1])
    expect(across(branch, 50) / across(root, 50)).toBeCloseTo(0.64)
  })
})

describe('Grow', () => {
  const hexagon = Array.from({ length: 6 }, (_, i) => [50 * Math.cos(i * Math.PI / 3), 50 * Math.sin(i * Math.PI / 3)])
  it('coils a scroll from a corner in to the middle, either way round', () => {
    for (const side of [1, -1]) {
      const line = scroll(hexagon, { turns: 1.5, side })
      expect(Math.hypot(...line[0])).toBeCloseTo(50)
      expect(Math.hypot(...line[line.length - 1])).toBeLessThan(10)
      expect(line.slice(1).every(q => pointInPolygon(q, hexagon))).toBe(true)
      let turned = 0
      for (let i = 1; i < line.length; i++) turned += Math.asin((line[i - 1][0] * line[i][1] - line[i - 1][1] * line[i][0]) / Math.hypot(...line[i - 1]) / Math.hypot(...line[i]))
      expect(turned / (2 * Math.PI)).toBeCloseTo(1.5 * side, 1)
    }
  })
  it('branches toward every corner and stays inside', () => {
    const all = branches(hexagon, { depth: 2 })
    expect(all.filter(b => b.depth === 0)).toHaveLength(6)
    expect(all.filter(b => b.depth === 2).length).toBeGreaterThan(6)
    expect(all.every(b => b.pts.every(q => pointInPolygon(q, hexagon)))).toBe(true)
  })
  it('leaves small shapes bare, and marks only the outer tips as ends', () => {
    const v = makeFaces([{ pts: hexagon, area: 6495 }, { pts: box(100, 0, 2), area: 4 }], { refLen: 10 })
    const g = growLayer.run(v, params('grow', { rule: 'branch', depth: 1 }))
    expect(g.polylines).toHaveLength(18)
    expect(at(g, 'ends')).toHaveLength(12)
    expect(growLayer.run(v, params('grow')).polylines).toHaveLength(1)
  })
  it('acanthus leaves keep inside the shape', () => {
    const { shapes, lines } = acanthus(scroll(hexagon), 15, hexagon)
    expect(shapes).toHaveLength(2)
    expect(lines.length).toBeGreaterThan(6)
    // The very root sits on the corner itself.
    expect(shapes.flat().filter(q => Math.hypot(...q) < 48).every(q => pointInPolygon(q, hexagon))).toBe(true)
  })
})

describe('Frame', () => {
  const patch = makeTiles(Array.from({ length: 400 }, (_, i) => [box(i % 20 * 10 - 100, Math.floor(i / 20) * 10 - 100), 0]), { refLen: 10 })
  it('keeps the tiles that show, clips them, and makes a ring for a border', () => {
    for (const shape of ['circle', 'rect', 'arch', 'steps']) {
      const v = frameLayer.run(patch, params('frame', { shape, size: 0.5 }), { root: { reach: 80 } })
      expect(v.shapes.length, shape).toBeLessThan(patch.shapes.length)
      const [b] = v.ports.border().faces
      expect(signedArea(b.pts)).toBeGreaterThan(0)
      expect(signedArea(b.hole)).toBeLessThan(0)
      expect(Math.max(...b.pts.flat().map(Math.abs))).toBeCloseTo(40)
      expect(b.hole.every(q => pointInPolygon(q, b.pts))).toBe(true)
      expect(v.ports.border().clip).toBe(null)
      expect(at(v.ports.border(), 'along').length).toBeGreaterThan(40)
    }
    expect(frameOutline('steps', 10, { steps: 4 })).toHaveLength(20)
  })
  it('clips what is made from it, but not its border', () => {
    const t = makeNode('tiles', { visible: false }), f = makeNode('frame'), h = makeNode('hankin'), s = makeNode('surface')
    let g = { nodes: [t, f, h, s] }
    for (const [from, out, to] of [[t, 'tiles', f], [f, 'inside', h], [f, 'border', s]]) g = connect(g, from.id, out, to.id)
    const { stack } = compileGraph(g)
    stack.find(e => e.layer === 'tiles').params.shapes = patch.shapes
    const { ops } = createEngine(builtinRegistry()).evaluate(stack)
    expect(ops.find(o => o.kind === 'relief').frame ?? null).toBe(null)
    expect(ops.filter(o => o.kind === 'stroke').every(o => o.frame?.length === 1)).toBe(true)
  })
})

describe('ornament nodes in a graph', () => {
  const root = generateMultigrid(200, 200, 5)
  const evaluate = g => {
    const { stack, problems } = compileGraph(g)
    expect(problems.size).toBe(0)
    stack.find(e => e.layer === 'tiles').params.shapes = root
    return createEngine(builtinRegistry()).evaluate(stack)
  }

  for (const [name, layer, port, over] of [['Gaps', 'hankin', 'gaps', { thick: true, overlap: true }], ['Subtiling', 'subtile', 'tiles', {}]]) {
    it(`decorates ${name}: Select → Points → Stamp → Surface`, () => {
      const t = makeNode('tiles'), m = makeNode(layer, over), s = makeNode('select', { by: 'class', rank: 1 })
      const p = makeNode('points'), st = makeNode('stamp', { symbol: 'leaf' }), a = makeNode('surface'), b = makeNode('surface'), rest = makeNode('surface')
      let g = { nodes: [t, m, s, p, st, a, b, rest] }
      for (const [from, out, to] of [[t, 'tiles', m], [m, port, s], [s, 'matches', p], [s, 'rest', rest], [p, 'points', st], [st, 'shapes', a], [st, 'lines', b]]) g = connect(g, from.id, out, to.id)
      const ops = evaluate(g).ops.filter(o => o.kind === 'relief')
      expect(ops).toHaveLength(3)
      expect(ops.every(o => o.paths.length > 0)).toBe(true)
    })
  }

  for (const [name, layer, port, over] of [['Centres', 'celtic', 'centres', {}], ['Subtiling', 'subtile', 'tiles', {}]]) {
    it(`Reshape → Hankin, and Stroke, work from ${name}`, () => {
      const t = makeNode('tiles'), m = makeNode(layer, over), r = makeNode('reshape'), h = makeNode('hankin'), st = makeNode('stroke'), s = makeNode('surface')
      let g = { nodes: [t, m, r, h, st, s] }
      for (const [from, out, to] of [[t, 'tiles', m], [m, port, r], [r, 'shapes', h], [h, 'strands', st], [st, 'shapes', s]]) g = connect(g, from.id, out, to.id)
      expect(evaluate(g).ops.find(o => o.kind === 'relief').paths.length).toBeGreaterThan(10)
    }, 20_000)
  }

  it('every ready-made set wires up and draws, next to what is there', () => {
    const t = makeNode('tiles'), h = makeNode('hankin', { thick: true, overlap: true }, { x: 200 })
    const g = connect({ nodes: [t, h] }, t.id, 'tiles', h.id)
    for (const c of CHAINS) {
      expect(chainsFor(c.for[0])).toContain(c)
      const wire = c.for[0] === 'tiles' ? { node: t.id, port: 'tiles' } : c.for[0] === 'faces' ? { node: h.id, port: 'bands' } : { node: h.id, port: 'strands' }
      const next = addChain(g, c.id, wire)
      expect(next.nodes).toHaveLength(2 + Object.keys(c.nodes).length)
      expect(new Set(next.nodes.map(n => `${n.x},${n.y}`)).size).toBe(next.nodes.length)
      const relief = evaluate(next).ops.filter(o => o.kind === 'relief')
      expect(relief.length, c.id).toBeGreaterThan(0)
      expect(relief.every(o => o.paths.length), c.id).toBe(true)
    }
  }, 30_000)

  it('the add menu lists every node once', () => {
    expect(new Set(GRAPH_LAYERS).size).toBe(GRAPH_LAYERS.length)
    expect(NODE_GROUPS.map(g => g[0])).toEqual(['Pattern', 'Place', 'Shape', 'Finish', 'Older'])
  })

  it('Select has the type of what it reads', () => {
    const t = makeNode('tiles'), p = makeNode('points'), s = makeNode('select')
    let g = connect({ nodes: [t, p, s] }, t.id, 'tiles', p.id)
    g = connect(g, p.id, 'points', s.id)
    expect(outputsOf(g.nodes.find(n => n.id === s.id), g).map(o => o.type)).toEqual(['points', 'points'])
  })

  it('shows itself only while nothing reads it', () => {
    const t = makeNode('tiles', { visible: false }), p = makeNode('points'), st = makeNode('stamp')
    let g = connect({ nodes: [t, p] }, t.id, 'tiles', p.id)
    const marks = r => r.ops.filter(o => o.screenOnly && o.z === 1000).length
    expect(marks(evaluate(g))).toBe(1)
    g = connect({ nodes: [...g.nodes, st] }, p.id, 'points', st.id)
    expect(marks(evaluate(g))).toBeGreaterThan(0)
    const { stack } = compileGraph(g)
    expect(stack.find(e => e.id === p.id).params.preview).toBeFalsy()
    expect(stack.find(e => e.id === st.id).params.preview).toBe(true)
  })
})
