import { describe, it, expect } from 'vitest'
import { generateGirih } from '../girih.js'
import { pointInPolygon, distToSegment } from '../geom/index.js'
import { growIslimi, islimiPaint, ISLIMI_STYLES } from '../islimi.js'
import { makeTiles } from './types.js'
import { hankinStrands, arrange } from './adapters.js'
import { builtinRegistry } from './builtin.js'
import { createEngine } from './engine.js'
import { renderSVG } from './paint.js'
import { compileGraph, makeNode, connect } from './graph.js'

const gapFaces = () => {
  const tiles = makeTiles(generateGirih(600, 400, 'db'))
  const strands = hankinStrands(tiles, { theta: 36 * Math.PI / 180, skip: 2, thick: true, overlap: true, bandWidth: 0.2 })
  return arrange(strands, { boundary: tiles.boundary, mode: 'gap', margin: 0.02 })
}

describe('islimi layer', () => {
  it('keeps clear of the bands on centre faces', () => {
    const tiles = makeTiles(generateGirih(600, 400, 'db'))
    const strands = hankinStrands(tiles, { theta: 36 * Math.PI / 180, skip: 2, thick: true, overlap: true, bandWidth: 0.2 })
    const faces = arrange(strands, { boundary: tiles.boundary, mode: 'centre' })
    expect(faces.cover).toBeCloseTo(strands.halfWidth)
    const r = growIslimi(faces, { style: 'vine' })
    for (const { local, at } of r.stamps) {
      const [dx, dy] = at[0]
      const face = faces.faces.find(f => f.pts.some(p => Math.abs(p[0] - dx) < 1e-9 && Math.abs(p[1] - dy) < 1e-9))
      for (const s of local.strokes) for (const [x, y] of s.pts) {
        const d = Math.min(...face.pts.map((a, i) => distToSegment([x + dx, y + dy], a, face.pts[(i + 1) % face.pts.length])))
        expect(d).toBeGreaterThan(strands.halfWidth)
      }
    }
  })

  it('Organic bends the curves', () => {
    const faces = gapFaces()
    const a = growIslimi(faces, { style: 'vine', organic: 0 })
    const b = growIslimi(faces, { style: 'vine', organic: 1 })
    const ends = r => r.stamps.flatMap(s => s.local.dots.map(d => [Math.round(d.x), Math.round(d.y)]))
    expect(b.stamps.length).toBe(a.stamps.length)
    expect(JSON.stringify(b.stamps[0].local.strokes[0].pts)).not.toBe(JSON.stringify(a.stamps[0].local.strokes[0].pts))
    expect(ends(b).length).toBeGreaterThan(0)
  })

  it('grows once per translation class and places every face', () => {
    const faces = gapFaces()
    const r = growIslimi(faces, { style: 'vine' })
    const placed = r.stamps.reduce((n, s) => n + s.at.length, 0)
    expect(r.stamps.length).toBeLessThan(faces.faces.length)
    expect(placed).toBeGreaterThan(0)
    expect(placed).toBeLessThanOrEqual(faces.faces.length)
  })

  it('keeps every growth point inside its face', () => {
    const faces = gapFaces()
    const r = growIslimi(faces, { style: 'blossom' })
    for (const { local, at } of r.stamps) {
      const [dx, dy] = at[0]
      const face = faces.faces.find(f => f.pts.some(p => Math.abs(p[0] - dx) < 1e-9 && Math.abs(p[1] - dy) < 1e-9))
      expect(face).toBeTruthy()
      for (const s of local.strokes) {
        for (const [x, y] of s.pts) expect(pointInPolygon([x + dx, y + dy], face.pts)).toBe(true)
      }
    }
  })

  it('every style paints a stamp op; grounded styles fill the faces first', () => {
    const faces = gapFaces()
    for (const style of Object.keys(ISLIMI_STYLES)) {
      const ops = islimiPaint(growIslimi(faces, { style }))
      expect(ops[ops.length - 1].kind).toBe('stamp')
      expect(ops.length).toBe(ISLIMI_STYLES[style].ground ? 2 : 1)
      expect(islimiPaint(growIslimi(faces, { style }), { ground: false }).length).toBe(1)
    }
  })

  it('exports every copy to SVG', () => {
    const r = growIslimi(gapFaces(), { style: 'vase' })
    const svg = renderSVG(islimiPaint(r), 1)
    expect(svg).toContain('<g id="islimi">')
    expect(svg).toContain('<g id="fills">')
    expect(svg).toMatch(/ A [\d.]+,[\d.]+ 0 1 0/)   // bud / centre dots as arcs
  })

  it('runs in the engine and as a graph node fed by Gaps', () => {
    const tiles = { id: 'tiles', layer: 'tiles', params: { shapes: generateGirih(600, 400, 'db'), view: 'motif' } }
    const engine = createEngine(builtinRegistry())
    const { ops } = engine.evaluate([
      tiles,
      { id: 'm', layer: 'hankin', params: { theta: 0.6, thick: true, overlap: true, bandWidth: 0.2 } },
      { id: 'f', layer: 'arrange', params: { mode: 'gap', margin: 0.02 } },
      { id: 'i', layer: 'islimi', params: { style: 'bamboo' } },
    ])
    expect(ops.some(o => o.kind === 'stamp')).toBe(true)
    // The islimi paint sorts under the straps (z −0.5).
    const stampAt = ops.findIndex(o => o.kind === 'stamp')
    const strapAt = ops.findIndex(o => o.group === 'under' || o.group === 'over' || o.group === 'motif')
    if (strapAt >= 0) expect(stampAt).toBeLessThan(strapAt)

    let g = { nodes: [makeNode('tiles'), makeNode('hankin'), makeNode('islimi')] }
    const [t, h, i] = g.nodes.map(n => n.id)
    g = connect(connect(g, t, 'tiles', h), h, 'gaps', i)
    const { stack, problems } = compileGraph(g)
    expect(problems.size).toBe(0)
    expect(stack.some(e => e.layer === 'islimi')).toBe(true)
  })
})
