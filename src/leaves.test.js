import { describe, it, expect } from 'vitest'
import { getLeavesGeometry, getLeavesCutContours, leafOutline } from './leaves.js'
import { signedArea, pointInPolygon, distToBoundary } from './geom/index.js'

const regular = (n, r = 100, rot = -Math.PI / 2) => Array.from({ length: n }, (_, k) => [r * Math.cos(rot + k * 2 * Math.PI / n), r * Math.sin(rot + k * 2 * Math.PI / n)])
const rhomb = [[0, 0], [95, 31], [190, 0], [95, -31]]
const bow = [[0, 0], [100, 40], [200, 0], [200, 120], [100, 80], [0, 120]]
const TILES = { triangle: regular(3), square: regular(4), pentagon: regular(5), octagon: regular(8), dodecagon: regular(12), round: regular(48), rhomb, bow }

describe('leaves', () => {
  it.each(Object.entries(TILES))('fit the %s in every layout without touching each other', (name, v) => {
    for (const layout of ['auto', 'rosette', 'sprig', 'single']) for (const edge of ['smooth', 'toothed', 'lobed']) {
      if (name === 'bow' && layout !== 'auto' && layout !== 'rosette') continue
      const g = getLeavesGeometry([[v, {}]], { layout, edge, size: 1, sway: 1 })
      expect(g.leaves.length, `${layout} ${edge}`).toBeGreaterThan(0)
      const all = g.leaves.map(leafOutline)
      all.forEach((l, i) => {
        for (const p of l) {
          expect(Number.isFinite(p[0] + p[1])).toBe(true)
          expect(pointInPolygon(p, v) || distToBoundary(p, v) < 0.5, `${layout} ${edge} leaves the tile`).toBe(true)
          all.forEach((m, j) => { if (i !== j && pointInPolygon(p, m)) expect(distToBoundary(p, m), `${layout} ${edge} overlap`).toBeLessThan(0.3) })
        }
      })
    }
  })

  it('point into every corner as a rosette', () => {
    for (const n of [3, 4, 5, 8]) expect(getLeavesGeometry([[regular(n), {}]], { layout: 'rosette' }).leaves.length).toBe(n)
  })

  it('cut as one sheet, each leaf in two halves along its midrib', () => {
    const S = [[regular(6), {}]]
    const outer = c => c.filter(l => signedArea(l) < 0).length
    const veined = getLeavesCutContours(S, {}), plain = getLeavesCutContours(S, { veins: false })
    expect(outer(veined)).toBe(1)
    expect(outer(plain)).toBe(1)
    expect(plain.length).toBe(1 + 6 + 1)
    expect(veined.length).toBe(1 + 12 + 1)
  })
})
