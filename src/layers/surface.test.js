import { describe, it, expect } from 'vitest'
import { surfaceLayer } from './surface.js'
import { itemsOf } from './items.js'
import { defaultParams } from './catalogue.js'
import { compileGraph, GRAPH_PRESETS } from './graph.js'
import { createEngine } from './engine.js'
import { builtinRegistry } from './builtin.js'
import { makeTiles, makeStrands } from './types.js'
import { renderSVG } from './paint.js'
import { densityFor, reliefLayers } from '../relief/view.js'
import { generateGirih } from '../girih.js'
import { generateMultigrid } from '../penrose.js'
import toShapes from '../antwerp.js'

const square = (x, s) => [[[x, 0], [x + s, 0], [x + s, s], [x, s]], {}]
const tiles = makeTiles([square(0, 10), square(20, 10), square(40, 20)], { refLen: 10 })
const surface = (value, over = {}) => surfaceLayer.paint(value, { ...defaultParams('surface'), ...over })[0]

describe('Surface', () => {
  it('sees tiles, lines and bands shape by shape, with classes by size', () => {
    expect(itemsOf(tiles).map(i => i.cls)).toEqual([1, 1, 0])
    const s = makeStrands({ polylines: [[[0, 0], [5, 0], [10, 0]]], dots: [[3, 3, 1]], refLen: 10 })
    expect(itemsOf(s).map(i => i.closed)).toEqual([false, true])
    expect(itemsOf(s)[0].p).toEqual([5, 0])
  })

  it('measures in reference lengths and gives each shape its share of a varying height', () => {
    const op = surface(tiles, { height: { vary: 'class', from: 0.4, to: 0.1 }, material: { vary: 'class', values: ['gold', 'ruby'] } })
    expect(op.kind).toBe('relief')
    expect(op.relief.height).toBeCloseTo(4)
    expect(op.relief.materials).toEqual(['gold', 'ruby'])
    expect(op.paths.map(p => p.m)).toEqual([1, 1, 0])
    expect(op.paths[2].k).toBe(1)
    expect(op.paths[0].k).toBeCloseTo(0.75)
  })

  it('draws flat colours in SVG, with trim and clips', () => {
    const op = { ...surface(tiles, { material: 'ruby', trim: 'gold' }), frame: [{ pts: tiles.shapes[0][0], closed: true }] }
    const svg = renderSVG([op], 1)
    expect(svg).toContain('fill="#b3121f"')
    expect(svg).toContain('stroke="#d79a35"')
    expect(svg).toContain('clipPath')
    expect(reliefLayers([op])[0].clips).toHaveLength(1)
  })

  it('keeps the picture under the pixel budget', () => {
    expect(densityFor(400, 800, 8192)).toBe(2)
    const d = densityFor(3000, 2000, 8192)
    expect(3000 * 2000 * d * d).toBeLessThanOrEqual(3.2e6 + 1)
  })

  it('every relief preset draws something for each surface', () => {
    const engine = createEngine(builtinRegistry())
    const tilingFor = c => (c.startsWith('girih-') ? generateGirih(260, 260, c.slice(6))
      : c.startsWith('penrose') ? generateMultigrid(260, 260, parseInt(c.slice(7)) || 5)
        : toShapes({ configuration: c, width: 260, height: 260, shapeSize: 48 }).shapes)
    for (const preset of GRAPH_PRESETS.filter(p => p.group === 'Relief')) {
      const { stack, problems } = compileGraph(preset.make())
      expect(problems.size, preset.id).toBe(0)
      const root = stack.find(e => e.layer === 'tiles').params
      root.shapes = tilingFor(root.config)
      const ops = engine.evaluate(stack).ops.filter(o => o.kind === 'relief')
      expect(ops.length).toBe(stack.filter(e => e.layer === 'surface').length)
      expect(ops.every(o => o.paths.length), preset.id).toBe(true)
    }
  }, 30_000)
})
