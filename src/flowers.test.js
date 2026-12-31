import { describe, it, expect } from 'vitest'
import { getFlowersGeometry, getFlowersCutContours } from './flowers.js'
import { signedArea, pointInPolygon, distToBoundary } from './geom/index.js'

const regular = (n, r = 100, rot = -Math.PI / 2) => Array.from({ length: n }, (_, k) => [r * Math.cos(rot + k * 2 * Math.PI / n), r * Math.sin(rot + k * 2 * Math.PI / n)])
const TILES = {
  triangle: regular(3), square: regular(4), pentagon: regular(5), octagon: regular(8), dodecagon: regular(12), round: regular(48),
  rhomb: [[0, 0], [95, 31], [190, 0], [95, -31]],
  bow: [[0, 0], [100, 40], [200, 0], [200, 120], [100, 80], [0, 120]],
}
const area = g => g.parts.reduce((s, p) => s + Math.abs(signedArea(p.pts)), 0)

describe('flowers', () => {
  it.each(Object.entries(TILES))('share out the %s without leaving it or overlapping', (name, v) => {
    for (const open of [0, 0.5, 1]) for (const sway of [0, 0.6, 1]) for (const offset of [0, 1]) {
      const at = `open ${open} sway ${sway} offset ${offset}`
      const g = getFlowersGeometry([[v, {}]], { open, sway, offset })
      expect(g.parts.filter(p => p.kind === 'petal').length, at).toBeGreaterThan(1)
      g.parts.forEach((q, i) => {
        for (const p of q.pts) {
          expect(Number.isFinite(p[0] + p[1])).toBe(true)
          expect(pointInPolygon(p, v) || distToBoundary(p, v) < 0.5, `${at} leaves the tile`).toBe(true)
          g.parts.forEach((o, j) => { if (i !== j && pointInPolygon(p, o.pts)) expect(distToBoundary(p, o.pts), `${at} overlap`).toBeLessThan(0.6) })
        }
      })
      // Leading aside, the pieces fill the tile.
      expect(area(g) / Math.abs(signedArea(v)), at).toBeGreaterThan(name === 'rhomb' || name === 'triangle' ? 0.45 : 0.6)
    }
  })

  it('leave no ground when closed, and some when open', () => {
    const ground = open => getFlowersGeometry([[regular(6), {}]], { open }).parts.filter(p => p.kind === 'ground').length
    expect(ground(0)).toBe(0)
    expect(ground(0.8)).toBeGreaterThan(0)
  })

  it('take the number of petals asked for', () => {
    for (const petals of [3, 5, 6]) expect(getFlowersGeometry([[regular(12), {}]], { petals, sway: 0.3 }).parts.filter(p => p.kind === 'petal').length).toBe(petals)
  })

  it('face the same way, or vary with the seed', () => {
    const S = Array.from({ length: 12 }, (_, i) => [regular(4).map(p => [p[0] + 200 * i, p[1]]), {}])
    const eyes = o => getFlowersGeometry(S, o).parts.filter(p => p.kind === 'eye').map((p, i) => `${Math.round(p.pts[0][0] - 200 * i)},${Math.round(p.pts[0][1])}`)
    expect(new Set(eyes({ turn: 'same' })).size).toBe(1)
    expect(new Set(eyes({ turn: 'vary' })).size).toBeGreaterThan(2)
    expect(eyes({ seed: 1 })).not.toEqual(eyes({ seed: 2 }))
  })

  it('cut as one sheet with a slot for every piece', () => {
    const S = [[regular(6), {}]]
    const cut = getFlowersCutContours(S, {})
    expect(cut.filter(l => signedArea(l) < 0).length).toBe(1)
    expect(cut.length).toBe(1 + getFlowersGeometry(S, {}).parts.length)
  })
})
