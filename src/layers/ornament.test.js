import { describe, it, expect } from 'vitest'
import { pointsOf } from './points.js'
import { chosen } from './select.js'
import { stamp } from './stamp.js'
import { makeFaces, makeStrands, makeTiles } from './types.js'
import { compileGraph, connect, makeNode, outputsOf } from './graph.js'
import { createEngine } from './engine.js'
import { builtinRegistry } from './builtin.js'
import { generateMultigrid } from '../penrose.js'
import { pointInPolygon } from '../geom/index.js'
import { SYMBOLS } from '../ornament/symbols.js'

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

describe('ornament nodes in a graph', () => {
  const root = generateMultigrid(300, 300, 5)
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
