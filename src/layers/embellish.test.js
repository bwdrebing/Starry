import { describe, it, expect } from 'vitest'
import { generateGirih } from '../girih.js'
import { signedArea, pointInPolygon } from '../geom/index.js'
import { bandFaces, bandFacets, strapRuns, spineFrame } from '../bands.js'
import { bandPatternLines } from '../bandPattern.js'
import { echoRings, faceRim } from '../ornaments.js'
import { makeTiles } from './types.js'
import { hankinStrands, celticStrands, edgeArcStrands, arrange } from './adapters.js'
import { builtinRegistry } from './builtin.js'
import { createEngine } from './engine.js'
import { compileGraph, makeNode, connect, GRAPH_PRESETS } from './graph.js'

const girih = () => generateGirih(600, 400, 'db')

describe('band faces', () => {
  it('a lone straight spine gives a 2h-wide rectangle', () => {
    const [f] = bandFaces([[[0, 0], [10, 0]]], 1)
    expect(f.area).toBeCloseTo(20, 6)
    expect(signedArea(f.pts)).toBeGreaterThan(0)
    expect(f.halfWidth).toBe(1)
  })

  it('two spines meeting at a point are mitred along the bisector', () => {
    const faces = bandFaces([[[0, 0], [10, 0]], [[10, 0], [10, 10]]], 1)
    expect(faces).toHaveLength(2)
    // The shared corner points lie on the bisector line y = 10 − x (outer and inner).
    const pts = faces[0].pts.filter(p => Math.abs(p[0] - 10) < 1.5)
    expect(pts).toHaveLength(2)
    for (const p of pts) expect(Math.abs(p[1] - (10 - p[0]))).toBeLessThan(1e-9)
  })

  it('an end cut short under a crossing band is cut parallel to it', () => {
    // Under spine stops 1 short of the over spine (x = 0 line), crossing at 60°.
    const a = Math.PI / 3
    const end = [-1 / Math.sin(a) * Math.sin(a), 0]
    const under = [[end[0] - 10 * Math.cos(a), end[1] - 10 * Math.sin(a)], end]
    const faces = bandFaces([[[0, -20], [0, 20]], under], 1, { stopAt: 1 })
    const f = faces[1]
    const endCorners = [f.left[f.left.length - 1], f.right[f.right.length - 1]]
    // Both end corners sit on one vertical line (parallel to the over band).
    expect(endCorners[0][0]).toBeCloseTo(endCorners[1][0], 9)
  })

  it('facets cover the face, two per spine segment', () => {
    const [f] = bandFaces([[[0, 0], [10, 0], [20, 5]]], 1)
    const facets = bandFacets(f)
    expect(facets).toHaveLength(4)
    const sum = facets.reduce((s, q) => s + Math.abs(signedArea(q.pts)), 0)
    expect(sum).toBeCloseTo(f.area, 0)
  })

  it('spineFrame maps arc length and offset', () => {
    const { length, at } = spineFrame([[0, 0], [10, 0], [10, 10]])
    expect(length).toBe(20)
    expect(at(15, 0)).toEqual([10, 5])
    expect(at(5, 2)).toEqual([5, 2])
  })

  it('strapRuns joins collinear runs', () => {
    expect(strapRuns([[[0, 0], [5, 0]], [[5, 0], [10, 0]], [[10, 0], [10, 5]]], 1e-3)).toHaveLength(2)
  })
})

describe('band faces from motifs', () => {
  it('Hankin thick bands: one face per strap run, inside no gap face', () => {
    const tiles = makeTiles(girih())
    const s = hankinStrands(tiles, { theta: 54 * Math.PI / 180, thick: true, overlap: true, bandWidth: 0.2 })
    const bands = arrange(s, { mode: 'band' })
    expect(bands.kind).toBe('band')
    expect(bands.faces.length).toBeGreaterThan(50)
    for (const f of bands.faces) {
      expect(f.spine.length).toBeGreaterThanOrEqual(2)
      expect(f.area).toBeGreaterThan(0)
    }
    const gaps = arrange(s, { mode: 'gap', margin: 0.02, boundary: tiles.boundary })
    // A band's spine midpoint never lies in a gap face.
    for (const f of bands.faces.slice(0, 40)) {
      const m = spineFrame(f.spine).at(spineFrame(f.spine).length / 2, 0)
      expect(gaps.faces.some(g => pointInPolygon(m, g.pts))).toBe(false)
    }
  })

  it('thin strands have no bands; Celtic and edge ribbons do', () => {
    const tiles = makeTiles(girih())
    expect(arrange(hankinStrands(tiles, { thick: false }), { mode: 'band' }).faces).toHaveLength(0)
    expect(arrange(celticStrands(tiles, { ribbon: true, width: 0.2 }), { mode: 'band' }).faces.length).toBeGreaterThan(20)
    expect(arrange(celticStrands(tiles, { ribbon: false }), { mode: 'band' }).faces).toHaveLength(0)
    expect(arrange(edgeArcStrands(tiles, { k: 1, style: 'ribbon', width: 0.5 }), { mode: 'band' }).faces.length).toBeGreaterThan(20)
  })
})

describe('ornaments', () => {
  const sq = { pts: [[0, 0], [10, 0], [10, 10], [0, 10]], area: 100 }
  it('echo rings stop when the face is used up', () => {
    expect(echoRings([sq], { count: 10, spacing: 2 })).toHaveLength(2)   // 2, 4 fit; 6 doesn't
  })
  it('rim: one facet per edge', () => {
    expect(faceRim([sq], { width: 1 })).toHaveLength(4)
  })
  it('band patterns stay inside their face', () => {
    const [f] = bandFaces([[[0, 0], [60, 0]]], 5)
    for (const style of ['inline', 'twist', 'braid']) {
      const lines = bandPatternLines(f, { style, ribbon: true })
      expect(lines.length).toBeGreaterThan(0)
      for (const l of lines) for (const p of l) expect(Math.abs(p[1])).toBeLessThanOrEqual(5 + 1e-6)
    }
  })
})

describe('embellishment layers in the engine', () => {
  it('bevel on bands and gaps, echo, band pattern all paint', () => {
    const engine = createEngine(builtinRegistry())
    for (const id of ['bevel', 'gilt', 'rope', 'celtic-plait']) {
      const g = GRAPH_PRESETS.find(p => p.id === id).make()
      const { stack, problems } = compileGraph(g)
      expect(problems.size).toBe(0)
      stack[0].params = { ...stack[0].params, shapes: girih() }
      const { ops } = engine.evaluate(stack)
      const groups = new Set(ops.map(o => o.group))
      if (id !== 'rope') expect(groups.has('finish')).toBe(true)
      if (id === 'rope' || id === 'celtic-plait') expect(groups.has('band-pattern')).toBe(true)
      if (id === 'gilt') expect(groups.has('echo')).toBe(true)
      // Finish paints under the strands.
      const iFinish = ops.findIndex(o => o.group === 'finish')
      const iOver = ops.findIndex(o => o.group === 'over' || o.group === 'motif')
      if (iFinish >= 0) expect(iFinish).toBeLessThan(iOver)
    }
  })

  it('Bands port compiles to arrange mode band and can feed a motif', () => {
    const t = makeNode('tiles'), h = makeNode('hankin', { thick: true, overlap: true }), c = makeNode('celtic')
    let g = { nodes: [t, h, c] }
    g = connect(g, t.id, 'tiles', h.id)
    g = connect(g, h.id, 'bands', c.id)
    const { stack } = compileGraph(g)
    expect(stack.map(e => e.layer)).toEqual(['tiles', 'hankin', 'arrange', 'faces-to-tiles', 'celtic'])
    expect(stack[2].params).toEqual({ mode: 'band' })
  })
})
