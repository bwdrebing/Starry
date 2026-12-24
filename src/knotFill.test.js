import { describe, it, expect } from 'vitest'
import { generateGirih } from './girih.js'
import { getKnotGeometry, getKnotCutLines, knotPaint, knotCellSize } from './knotFill.js'
import { pointInPolygon } from './geom/index.js'
import { makeTiles } from './layers/types.js'
import { knotStrands } from './layers/knotLayer.js'

const square = (x, y, L) => [[[x, y], [x + L, y], [x + L, y + L], [x, y + L]], {}]

describe('knotwork fill', () => {
  it('knots stay inside their tile', () => {
    const shapes = generateGirih(900, 700, 'dhb')
    const geom = getKnotGeometry(shapes, { k: 5 })
    expect(geom.length).toBeGreaterThan(5)
    let pts = 0
    for (const g of geom) {
      for (const run of g.runs) for (const p of run) { expect(pointInPolygon(p, g.verts)).toBe(true); pts++ }
    }
    expect(pts).toBeGreaterThan(1000)
  })

  it('a square tile with no breaks is one plait of closed runs', () => {
    const shapes = [square(0, 0, 100)]
    const [g] = getKnotGeometry(shapes, { k: 4, breaks: 0, frame: false })
    // 4×4 cells, no breaks: the runs end only where they pass under.
    expect(g.runs.length).toBeGreaterThan(4)
    // A mirror swaps over and under, but a half turn keeps the weave.
    const all = g.runs.flatMap(r => r)
    for (const [x, y] of all) expect(all.some(q => Math.hypot(100 - x - q[0], 100 - y - q[1]) < 0.5)).toBe(true)
  })

  it('repeat mode stamps one knot per tile class; vary does not', () => {
    const shapes = [square(0, 0, 100), square(100, 0, 100)]
    const opts = { k: 5, breaks: 0.4, symmetric: false }
    const [a, b] = getKnotGeometry(shapes, opts)
    const sig = (g, dx) => JSON.stringify(g.runs.map(r => r.map(([x, y]) => [Math.round(x - dx), Math.round(y)])))
    expect(sig(b, 100)).toBe(sig(a, 0))
    const [c, d] = getKnotGeometry(shapes, { ...opts, vary: true })
    expect(sig(d, 100)).not.toBe(sig(c, 0))
  })

  it('paint, cut lines and the layer agree on the cell unit', () => {
    const shapes = [square(0, 0, 100), square(100, 0, 100)]
    const ops = knotPaint(shapes, {})
    expect(ops.map(o => o.group)).toEqual(expect.arrayContaining(['knot-ground', 'knot-ribbon', 'knot-outline']))
    expect(getKnotCutLines(shapes, {}).length).toBeGreaterThan(2)
    const strands = knotStrands(makeTiles(shapes), {})
    expect(strands.cutUnit).toBeCloseTo(knotCellSize(shapes, {}))
    expect(strands.bandSpines.spines.length).toBeGreaterThan(0)
  })
})
