import { describe, it, expect } from 'vitest'
import { generateGirih } from '../girih.js'
import { generateMultigrid } from '../penrose.js'
import { getHankinSegments, referenceEdgeLength } from '../hankin.js'
import { getCelticPolylines } from '../celtic.js'
import { signedArea } from '../geom/index.js'
import { makeTiles } from './types.js'
import {
  hankinArgs, hankinSegments, hankinStrands, celticStrands, celticOptions, edgeArcStrands,
  tileEdgeStrands, arrange, facesToTiles,
} from './adapters.js'

// n × n unit squares, as shapes.
function squareGrid(n, s = 10) {
  const shapes = []
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = i * s, y = j * s
    shapes.push([[[x, y], [x + s, y], [x + s, y + s], [x, y + s]], { sq: true }])
  }
  return shapes
}

const girih = () => generateGirih(600, 400, 'db')

describe('Tiles', () => {
  it('edge map finds shared and boundary edges', () => {
    const t = makeTiles(squareGrid(3))
    expect(t.refLen).toBe(10)
    // 3×3 grid: 24 distinct edges, 12 on the boundary.
    expect(t.edges.size).toBe(24)
    expect(t.boundary).toHaveLength(12)
  })

  it('an explicit refLen overrides the mean edge length everywhere', () => {
    const shapes = squareGrid(2)
    const t = makeTiles(shapes, { refLen: 40 })
    expect(t.refLen).toBe(40)
    expect(referenceEdgeLength(shapes)).toBe(40)
  })
})

describe('Hankin adapter', () => {
  it('options object matches the positional call exactly', () => {
    const shapes = girih()
    const o = { theta: 0.9, delta: 0.1, thick: true, overlap: true, bandWidth: 0.25, skip: 1 }
    const a = hankinSegments(shapes, o)
    const b = getHankinSegments(shapes, 0.9, 0.1, true, true, 0.05, 0.25, 'none', 0.9, 0.9,
      'wave-ltr', 0, 1, 0, 0, 0, 0, 1, 1, 1, { thetaBySides: null, center: false, rosetteQ: null })
    expect(a).toEqual(b)
    expect(hankinArgs(o)).toHaveLength(20)
  })

  it('strands carry the weave lists and a thin centreline', () => {
    const tiles = makeTiles(girih())
    const s = hankinStrands(tiles, { theta: 0.94, thick: true, overlap: true, bandWidth: 0.2 })
    expect(s.type).toBe('strands')
    expect(s.under.length + s.over.length).toBeGreaterThan(0)
    expect(s.halfWidth).toBeCloseTo(0.1 * tiles.refLen)
    // The centreline is the thin motif: one segment per ray.
    const thin = getHankinSegments(tiles.shapes, 0.94)
    expect(s.centrelines).toHaveLength(thin.underSegs.length + thin.overSegs.length)
  })
})

describe('Celtic and edge-arc adapters', () => {
  it('celtic strands equal getCelticPolylines', () => {
    const tiles = makeTiles(squareGrid(3))
    const o = { theta: Math.PI / 4, ribbon: true, width: 0.2 }
    const s = celticStrands(tiles, o)
    expect(s.polylines).toEqual(getCelticPolylines(tiles.shapes, celticOptions(o)))
    expect(s.halfWidth).toBeCloseTo(1)
    expect(s.centrelines.length).toBeLessThan(s.polylines.length)
  })

  it('edge arcs give Béziers and sampled centrelines', () => {
    const tiles = makeTiles(squareGrid(2))
    const s = edgeArcStrands(tiles, { k: 2, seed: 1, style: 'line', width: 0.5, weave: false })
    expect(s.beziers.length).toBe(4 * 4)   // 8 points per square, 4 curves each
    expect(s.centrelines.every(pl => pl.length >= 2)).toBe(true)
  })
})

describe('arrange and recursion', () => {
  it('tile edges arrange back into the tiles', () => {
    const tiles = makeTiles(squareGrid(3))
    const faces = arrange(tileEdgeStrands(tiles), { mode: 'centre' })
    expect(faces.faces).toHaveLength(9)
    expect(faces.faces.every(f => f.cls === 0)).toBe(true)
  })

  it('gap faces are centre faces inset by the strand half-width', () => {
    const tiles = makeTiles(squareGrid(3))
    const strands = { ...tileEdgeStrands(tiles), halfWidth: 1 }
    const gap = arrange(strands, { mode: 'gap' })
    expect(gap.faces).toHaveLength(9)
    for (const f of gap.faces) expect(f.area).toBeCloseTo(64)
  })

  it('spike: Hankin in the gaps between Hankin bands on girih', () => {
    const tiles = makeTiles(girih())
    const bands = hankinStrands(tiles, { theta: 54 * Math.PI / 180, thick: true, overlap: true, bandWidth: 0.2 })
    const faces = arrange(bands, { boundary: tiles.boundary, mode: 'gap', margin: 0.02 })
    expect(faces.faces.length).toBeGreaterThan(20)
    const inner = facesToTiles(faces)
    expect(inner.depth).toBe(1)
    expect(inner.refLen).toBe(tiles.refLen)            // widths inherit the root's unit
    expect(inner.shapes.every(([v]) => signedArea(v) > 0)).toBe(true)
    const s2 = hankinStrands(inner, { theta: 30 * Math.PI / 180 })
    expect(s2.under.length + s2.over.length).toBeGreaterThan(inner.shapes.length)
  })

  it('penrose centre faces form a partition of the patch', () => {
    const tiles = makeTiles(generateMultigrid(500, 400, 5))
    const strands = hankinStrands(tiles, { theta: 54 * Math.PI / 180 })
    const faces = arrange(strands, { boundary: tiles.boundary, mode: 'centre' })
    const patchArea = tiles.shapes.reduce((s, [v]) => s + Math.abs(signedArea(v)), 0)
    const faceArea = faces.faces.reduce((s, f) => s + f.area, 0)
    expect(faceArea / patchArea).toBeCloseTo(1, 3)
  })
})
