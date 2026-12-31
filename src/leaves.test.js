import { describe, it, expect } from 'vitest'
import { getLeavesGeometry, getLeavesCutContours, leafOutline } from './leaves.js'
import { signedArea, pointInPolygon, distToBoundary } from './geom/index.js'

const regular = (n, r = 100, rot = -Math.PI / 2) => Array.from({ length: n }, (_, k) => [r * Math.cos(rot + k * 2 * Math.PI / n), r * Math.sin(rot + k * 2 * Math.PI / n)])
const rhomb = [[0, 0], [95, 31], [190, 0], [95, -31]]
const bow = [[0, 0], [100, 40], [200, 0], [200, 120], [100, 80], [0, 120]]
const TILES = { triangle: regular(3), square: regular(4), pentagon: regular(5), octagon: regular(8), dodecagon: regular(12), round: regular(48), rhomb, bow }

const crossings = l => {
  const n = l.length, o = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  let k = 0
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue
    const a = l[i], b = l[i + 1], c = l[j], d = l[(j + 1) % n]
    if (o(a, b, c) * o(a, b, d) < -1e-9 && o(c, d, a) * o(c, d, b) < -1e-9) k++
  }
  return k
}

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

  it.each(Object.entries(TILES).filter(([k]) => k !== 'bow'))('inflated: one leaf fills the %s, with inlets running far in', (name, v) => {
    const A = Math.abs(signedArea(v)), perimeter = l => l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + Math.hypot(p[0] - q[0], p[1] - q[1]) }, 0)
    for (const edge of ['smooth', 'toothed', 'lobed']) for (const drops of [false, true]) for (const inlets of [0, 0.75, 1]) for (const mouth of [0, 0.45, 1]) {
      const at = `${edge} ${drops} ${inlets} ${mouth}`
      const g = getLeavesGeometry([[v, {}]], { edge, drops, inlets, mouth, size: 1 })
      expect(g.leaves.length, at).toBe(1)
      const l = leafOutline(g.leaves[0])
      for (const p of l) expect(pointInPolygon(p, v) || distToBoundary(p, v) < 0.5, `${at} leaves the tile`).toBe(true)
      expect(crossings(l), `${at} crosses itself`).toBe(0)
      if (mouth < 1) expect(Math.abs(signedArea(l)) / A, at).toBeGreaterThan(name === 'rhomb' ? 0.45 : 0.55)
      if (inlets > 0.7 && mouth < 1) expect(perimeter(l) / perimeter(v), at).toBeGreaterThan(name === 'rhomb' ? 0.95 : 1.15)
    }
  })

  it('inflated leaves cut as one sheet, two slots each beside the midrib', () => {
    const c = getLeavesCutContours([[regular(6), {}]], {})
    expect(c.filter(l => signedArea(l) < 0).length).toBe(1)
    const slots = c.filter(l => signedArea(l) > 0)
    expect(slots.length).toBe(2)
    for (const l of slots) expect(crossings(l)).toBe(0)
    const [a, b] = slots
    for (const p of a) expect(pointInPolygon(p, b)).toBe(false)
  })

  it('cut as one sheet, each leaf in two halves along its midrib', () => {
    const S = [[regular(6), {}]]
    const outer = c => c.filter(l => signedArea(l) < 0).length
    const veined = getLeavesCutContours(S, { layout: 'auto' }), plain = getLeavesCutContours(S, { layout: 'auto', veins: false })
    expect(outer(veined)).toBe(1)
    expect(outer(plain)).toBe(1)
    expect(plain.length).toBe(1 + 6 + 1)
    expect(veined.length).toBe(1 + 12 + 1)
  })
})
