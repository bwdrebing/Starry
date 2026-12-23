import { describe, it, expect } from 'vitest'
import { generateSubgrid, getSubgrid, subtile, fittingFolds, fillLeftover } from './subtile.js'
import { generateMultigrid } from './penrose.js'
import { signedArea, pointInPolygon, centroid } from './geom/index.js'

const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const sides = pts => pts.map((p, i) => len(p, pts[(i + 1) % pts.length]))
const tally = shapes => {
  const c = {}
  for (const [pts, m] of shapes) c[`${m.kind}:${pts.length}`] = (c[`${m.kind}:${pts.length}`] ?? 0) + 1
  return c
}

// Undirected edge → number of tiles using it (midpoint key).
function edgeUse(shapes, q) {
  const use = new Map()
  for (const [pts] of shapes) {
    pts.forEach((p, i) => {
      const r = pts[(i + 1) % pts.length]
      const k = `${Math.round((p[0] + r[0]) / 2 / q)},${Math.round((p[1] + r[1]) / 2 / q)}`
      const e = use.get(k) ?? { n: 0, r: Math.hypot((p[0] + r[0]) / 2, (p[1] + r[1]) / 2) }
      e.n++
      use.set(k, e)
    })
  }
  return [...use.values()]
}

describe.each([
  [5, ['hexagon:6', 'pentagon:5', 'rosette:10', 'union:16', 'union:22']],
  [8, ['octagon:8', 'rhombus:4', 'rosette:8', 'square:4']],
])('%i-fold sub-grid', (symmetry, kinds) => {
  const shapes = generateSubgrid(1000, 1000, symmetry)
  const a = sides(shapes[0][0])[0]

  it('uses the expected tiles', () => {
    expect(Object.keys(tally(shapes)).sort()).toEqual(kinds)
  })

  it('has one edge length', () => {
    for (const [pts] of shapes) for (const s of sides(pts)) expect(s).toBeCloseTo(a, 3)
  })

  it('is edge to edge: inside the patch every edge has exactly two tiles', () => {
    const inner = edgeUse(shapes, a / 20).filter(e => e.r < 350)
    expect(inner.length).toBeGreaterThan(1000)
    expect(inner.every(e => e.n === 2)).toBe(true)
  })

  it('covers the plane once', () => {
    // Off-lattice sample points, each in exactly one tile.
    const near = shapes.filter(([p]) => Math.hypot(...centroid(p)) < 260)
    for (let i = 0; i < 400; i++) {
      const r = 200 * Math.sqrt((i + 0.5) / 400), t = i * 2.399963
      const p = [r * Math.cos(t) + 0.137, r * Math.sin(t) + 0.071]
      expect(near.filter(([pts]) => pointInPolygon(p, pts)).length).toBe(1)
    }
  })

  it('winds every tile the same way', () => {
    for (const [pts] of shapes) expect(signedArea(pts)).toBeGreaterThan(0)
  })

  it('scales with the smaller canvas side', () => {
    const half = getSubgrid(900, 500, symmetry)
    expect(half.length).toBe(shapes.length)
    expect(sides(half[0][0])[0]).toBeCloseTo(a / 2, 3)
  })
})

it('5-fold: the hexagon has angles 144°, 108°, 108° twice', () => {
  const [pts] = generateSubgrid(1000, 1000, 5).find(([, m]) => m.kind === 'hexagon')
  const angles = pts.map((b, i) => {
    const p = pts[(i + 5) % 6], c = pts[(i + 1) % 6]
    const u = [p[0] - b[0], p[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]]
    return Math.round(Math.acos((u[0] * v[0] + u[1] * v[1]) / Math.hypot(...u) / Math.hypot(...v)) * 180 / Math.PI)
  })
  expect(angles.sort((x, y) => x - y)).toEqual([108, 108, 108, 108, 144, 144])
})

it('the 7-fold sub-grid keeps its tiles', () => {
  expect(Object.keys(tally(generateSubgrid(1000, 1000, 7))).sort()).toEqual([
    'bowtie:6', 'interstice:10', 'interstice:8', 'rosette:14', 'shield:5', 'union:20', 'union:26', 'union:38',
  ])
})

// ── vocabularies over other guides ──────────────────────────────────────────
const S = 48
const range = m => Array.from({ length: 2 * m + 1 }, (_, i) => i - m)
const squares = range(6).flatMap(i => range(6).map(j =>
  [[[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([x, y]) => [x * S, y * S]), 4]))
const at = (i, j) => [(i + j / 2) * S, j * S * Math.sqrt(3) / 2]
const triangles = range(6).flatMap(i => range(6).flatMap(j =>
  [[[at(i, j), at(i + 1, j), at(i, j + 1)], 3], [[at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], 3]]))
const spun = (shapes, t) => shapes.map(([p, m]) =>
  [p.map(([x, y]) => [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)]), m])

describe('subtile', () => {
  it('knows which vocabularies fit', () => {
    expect(fittingFolds(squares)).toEqual([4, 6])
    expect(fittingFolds(triangles)).toEqual([3, 6])
    expect(fittingFolds(spun(triangles, 0.3))).toEqual([3, 6])
    expect(fittingFolds(generateMultigrid(400, 400, 5))).toEqual([5])
    expect(fittingFolds(generateMultigrid(400, 400, 7))).toEqual([7])
  })

  it.each([
    ['squares', squares, 4, 'edge', ['octagon:8', 'rosette:8', 'square:4']],
    ['squares', squares, 4, 'touch', ['rosette:8', 'square:4']],
    ['squares', squares, 6, 'edge', ['rosette:12', 'square:4', 'triangle:3']],
    ['triangles', triangles, 3, 'edge', ['hexagon:6', 'rosette:6']],
    ['triangles', triangles, 6, 'edge', ['hexagon:6', 'rosette:12', 'square:4']],
    ['turned triangles', spun(triangles, 0.3), 6, 'touch', ['rosette:12', 'triangle:3']],
  ])('%s: %#. one edge length, edge to edge', (_, guide, fold, spacing, kinds) => {
    const { shapes, problem } = subtile(guide, { fold, spacing })
    expect(problem).toBe(null)
    expect(Object.keys(tally(shapes)).sort()).toEqual(kinds)
    const a = sides(shapes[0][0])[0]
    for (const [pts] of shapes) for (const s of sides(pts)) expect(s).toBeCloseTo(a, 3)
    const inner = edgeUse(shapes, a / 20).filter(e => e.r < 120)
    expect(inner.length).toBeGreaterThan(40)
    expect(inner.every(e => e.n === 2)).toBe(true)
  })

  it('can run on its own output', () => {
    const once = subtile(squares.filter(([p]) => Math.hypot(...p[0]) < 120), { fold: 4 }).shapes
    const twice = subtile(once, { fold: 4 })
    expect(twice.problem).toBe(null)
    const a = sides(twice.shapes[0][0])[0]
    const inner = edgeUse(twice.shapes, a / 20).filter(e => e.r < 50)
    expect(inner.length).toBeGreaterThan(100)
    expect(inner.every(e => e.n === 2)).toBe(true)
  })

  it('returns the guide and says why when a vocabulary does not fit', () => {
    const r = subtile(squares, { fold: 5 })
    expect(r.shapes).toBe(squares)
    expect(r.problem).toMatch(/10-gons don't fit.*8-gons or 12-gons/)
    expect(subtile(generateMultigrid(400, 400, 8), { fold: 4, spacing: 'touch' }).problem).toMatch(/one edge apart/)
  })

  it('cuts leftovers several ways, or keeps them whole', () => {
    // The Penrose wide rhombus's 14-gon leftover.
    const wide = subtile(generateMultigrid(400, 400, 5), { cut: false }).shapes.find(([p, m]) => m.kind === 'interstice' && p.length === 14)
    expect(wide).toBeTruthy()
    const square = fillLeftover([3, 3, 3, 3], 6)     // unit square, 12-gon pieces
    expect(square.length).toBe(1)
    expect(square[0].map(([kind]) => kind)).toEqual(['square'])
    expect(fillLeftover(Array(12).fill(1), 6).length).toBeGreaterThan(1)
  })
})
