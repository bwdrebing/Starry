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
    // Vary: one of a few designs per tile, so some of a row of squares differ.
    const row = Array.from({ length: 8 }, (_, i) => square(i * 200, 0, 200))
    const v = getArabesqueGeometry(row, { vary: true })
    const inkSig = (g, dx) => JSON.stringify(g.ink.map(r => r.map(([x, y]) => [Math.round(x - dx), Math.round(y)])))
    expect(new Set(v.map((g, i) => inkSig(g, i * 200))).size).toBeGreaterThan(1)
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

  it('cut paper leaves out holes too small to cut, and bridges gaps between face tiles', () => {
    const [g] = getArabesqueGeometry([kite], {})
    const W = g.unit
    const cut = getArabesqueCutContours([kite], {})
    for (const h of cut.slice(1)) expect(Math.abs(signedArea(h))).toBeGreaterThanOrEqual(0.2 * W * W - 1e-9)
    // Two squares 10 apart, cut from gaps inset 6: their sheets grow and overlap.
    const sq = x => [[x, 0], [x + 200, 0], [x + 200, 200], [x, 200]]
    const faces = [[sq(0), { face: true, inset: 6 }], [sq(210), { face: true, inset: 6 }]]
    const [a, b] = [getArabesqueCutContours([faces[0]], {})[0], getArabesqueCutContours([faces[1]], {})[0]]
    expect(Math.max(...a.map(p => p[0]))).toBeGreaterThan(Math.min(...b.map(p => p[0])))
  })

  it('fills every regular tile at any Scale, however small it is on screen', () => {
    for (const n of [3, 4, 6, 8, 12]) {
      const R = 24 / (2 * Math.sin(Math.PI / n))   // 24 px edges, as in the uniform tilings
      const seen = new Set()
      for (const width of [0.03, 0.07, 0.12, 0.2]) {
        const tile = [Array.from({ length: n }, (_, i) => [R * Math.cos(2 * Math.PI * i / n), R * Math.sin(2 * Math.PI * i / n)]), {}]
        const [g] = getArabesqueGeometry([tile], { width })
        expect(g.centre.length).toBeGreaterThanOrEqual(6 * n)
        seen.add(g.ink.length + ':' + g.ink[0][0].map(v => v.toFixed(2)))
      }
      expect(seen.size).toBe(4)   // the slider always does something
    }
  })

  it('gives a tile the same design whichever way it is wound', () => {
    const a = square(0, 0, 24), b = [[...square(0, 0, 24)[0]].reverse(), {}]
    const [g, h] = getArabesqueGeometry([a, b], {})
    expect(h.ink.length).toBe(g.ink.length)
  })

  it('keeps the piece count bounded on a canvas full of small tiles', () => {
    const many = []
    for (let i = 0; i < 60; i++) for (let j = 0; j < 40; j++) many.push(square(i * 20, j * 20, 20))
    const pieces = getArabesqueGeometry(many, { width: 0.03 }).reduce((s, g) => s + g.ink.length, 0)
    expect(pieces).toBeLessThan(250000)
  })
})
