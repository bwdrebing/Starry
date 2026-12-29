import { describe, it, expect } from 'vitest'
import { generateGirih } from './girih.js'
import { getArabesqueGeometry, getArabesqueCutContours, arabesquePaint, symmetryGroup } from './arabesque.js'
import { pointInPolygon, signedArea, distToBoundary } from './geom/index.js'
import { makeTiles } from './layers/types.js'
import { arabesqueStrands } from './layers/arabesqueLayer.js'

const square = (x, y, L) => [[[x, y], [x + L, y], [x + L, y + L], [x, y + L]], {}]
const kite = [[[0, -330], [200, -30], [0, 300], [-200, -30]], {}]

describe('arabesque fill', () => {
  it('finds the symmetry of regular polygons and kites', () => {
    const reg = n => Array.from({ length: n }, (_, i) => [Math.cos(2 * Math.PI * i / n), Math.sin(2 * Math.PI * i / n)])
    expect(symmetryGroup(reg(10), 'full').length).toBe(20)
    expect(symmetryGroup(reg(4), 'full').length).toBe(8)
    expect(symmetryGroup(reg(4), 'mirror').length).toBe(2)
    expect(symmetryGroup(reg(4), 'none').length).toBe(1)
    const k = kite[0].map(([x, y]) => [x, y + 22.5])   // about the vertex centroid
    expect(symmetryGroup(k, 'full').length).toBe(2)
  })

  it('stems stay in their tile and the design keeps the tile\'s mirror', () => {
    const [g] = getArabesqueGeometry([kite], {})
    expect(g.spines.length).toBeGreaterThan(10)
    let n = 0
    // (roots start exactly on the edge midpoints)
    for (const sp of g.spines) for (const p of sp) { expect(pointInPolygon(p, g.verts) || distToBoundary(p, g.verts) < 1e-6).toBe(true); n++ }
    expect(n).toBeGreaterThan(150)
    // Mirror x → −x: every stem point has a twin.
    const pts = g.centre.flat()
    for (const [x, y] of pts.filter((_, i) => i % 7 === 0)) {
      expect(pts.some(q => Math.hypot(q[0] + x, q[1] - y) < 0.5)).toBe(true)
    }
  })

  it('over / under: some stems are cut where they cross', () => {
    const [g] = getArabesqueGeometry([kite], { interlace: 1 })
    const [h] = getArabesqueGeometry([kite], { interlace: 0 })
    expect(g.spines.length).toBeGreaterThan(g.centre.length)
    expect(h.spines.length).toBe(h.centre.length)
  })

  it('repeat mode stamps one design per tile class; vary does not', () => {
    const shapes = [square(0, 0, 200), square(200, 0, 200)]
    const sig = (g, dx) => JSON.stringify(g.centre.map(r => r.map(([x, y]) => [Math.round(x - dx), Math.round(y)])))
    const [a, b] = getArabesqueGeometry(shapes, {})
    expect(sig(b, 200)).toBe(sig(a, 0))
    const [c, d] = getArabesqueGeometry(shapes, { vary: true })
    expect(sig(d, 200)).not.toBe(sig(c, 0))
  })

  it('paints ground and ink, outline as line art, and cuts the ink as paper', () => {
    const shapes = generateGirih(600, 500, 'dhb')
    const groups = arabesquePaint(shapes, {}).map(o => o.group)
    expect(groups).toEqual(expect.arrayContaining(['arabesque-ground', 'arabesque-ink']))
    expect(arabesquePaint(shapes, { look: 'outline' }).map(o => o.group)).toContain('arabesque-paper')
    const cut = getArabesqueCutContours([kite], {})
    // The sheet, and holes wound the other way.
    expect(cut.length).toBeGreaterThan(5)
    const sheet = Math.sign(signedArea(cut[0]))
    expect(cut.slice(1).every(c => Math.sign(signedArea(c)) === -sheet)).toBe(true)
    // Most of the ink is joined to the sheet: the holes leave plenty of paper.
    const holes = cut.slice(1).reduce((a, c) => a + Math.abs(signedArea(c)), 0)
    expect(holes).toBeLessThan(Math.abs(signedArea(cut[0])) * 0.85)
    const strands = arabesqueStrands(makeTiles([kite]), {})
    expect(strands.bandSpines.spines.length).toBeGreaterThan(0)
    expect(strands.cutRegion().length).toBe(cut.length)
  })
})
