import { describe, it, expect } from 'vitest'
import { getNouveauGeometry, getNouveauCutContours, plantTiles, strandPlan, NOUVEAU_DEFAULTS } from './nouveau.js'
import { buildPlant, plantBase } from './nouveauPlants.js'
import { makeSide, potentialFlow } from './potentialFlow.js'
import { signedArea, pointInPolygon, distToBoundary } from './geom/index.js'

const regular = (n, r = 100, cx = 0, cy = 0, rot = -Math.PI / 2) =>
  Array.from({ length: n }, (_, k) => [cx + r * Math.cos(rot + k * 2 * Math.PI / n), cy + r * Math.sin(rot + k * 2 * Math.PI / n)])
const squares = (n, s = 100) => {
  const out = []
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = (i - n / 2) * s, y = (j - n / 2) * s
    out.push([[[x, y], [x + s, y], [x + s, y + s], [x, y + s]], {}])
  }
  return out
}

describe('potential flow', () => {
  it('lets nothing through the walls and pours in round the edge midpoints', () => {
    const v = regular(6)
    const sides = v.map((p, i) => makeSide([p, v[(i + 1) % 6]]))
    const vel = potentialFlow(sides, v.map((p, i) => ({ p: [p[0] * 0.58, p[1] * 0.58], flux: 100, swirl: (i % 2 ? 1 : -1) * 500 })))
    const across = (s, q) => { const { p, normal } = s.at(q); const u = vel(p); return u[0] * normal[0] + u[1] * normal[1] }
    for (const s of sides) {
      expect(across(s, 0.5)).toBeGreaterThan(1.8)
      expect(Math.abs(across(s, 0.04))).toBeLessThan(0.3)   // peak inflow is 2.2
    }
  })
})

describe('nouveau strands', () => {
  it('join into one curve across every shared edge', () => {
    const o = { ...NOUVEAU_DEFAULTS, curve: 'flow', fill: 'curves' }
    const g = getNouveauGeometry(squares(3), o)
    // 12 interior edges and 12 on the outline, 2 × strands curves on each.
    expect(g.whips.length).toBe(24 * 2 * o.strands)
    for (const w of g.whips) {
      expect(w.left.length).toBe(w.spine.length)
      expect(w.right.length).toBe(w.spine.length)
      // No corner where the halves meet.
      for (let i = 1; i + 1 < w.spine.length; i++) {
        const [a, b, c] = [w.spine[i - 1], w.spine[i], w.spine[i + 1]]
        const turn = Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]))
        expect(Math.abs(turn)).toBeLessThan(1)
      }
    }
  })

  it('share out the flow without overlapping', () => {
    for (const n of [1, 2, 3, 7]) {
      const plan = strandPlan(n, 0.8, true)
      let end = 0
      for (const s of plan) { expect(s.at - s.share / 2).toBeGreaterThanOrEqual(end - 1e-9); end = s.at + s.share / 2 }
      expect(end).toBeLessThanOrEqual(1)
    }
  })

  it('fill odd, pointed, concave and many-sided tiles', () => {
    const bow = [[0, 0], [100, 40], [200, 0], [200, 120], [100, 80], [0, 120]]
    for (const v of [regular(3), regular(5), regular(10), regular(48), bow, [[0, 0], [95, 31], [190, 0], [95, -31]]]) {
      const g = getNouveauGeometry([[v, {}]], { curve: 'flow', fill: 'curves' })
      expect(g.whips.length).toBeGreaterThan(5)
      for (const w of g.whips) for (const p of w.spine) expect(pointInPolygon(p, v) || distToBoundary(p, v) < 0.5).toBe(true)
    }
  })
})

describe('pointed coils', () => {
  it('pair up across every shared edge and stand alone on the outline', () => {
    const g = getNouveauGeometry(squares(3), { fill: 'curves' })
    expect(g.whips.length).toBe(12 + 12)
    for (const w of g.whips) {
      expect(w.left.length).toBe(w.spine.length)
      expect(w.right.length).toBe(w.spine.length)
    }
  })

  it('keep clear of each other, the blooms, the buds and the plants', () => {
    const rhomb = [[0, 0], [95, 31], [190, 0], [95, -31]]
    for (const [S, o] of [[squares(3), {}], [squares(3), { flow: 'pin', weight: 0.85, curl: 1.8 }], [squares(3), { weight: 0.25, curl: 0.2 }],
      ...[regular(3), regular(5), regular(6), regular(12), rhomb].map(v => [[[v, {}]], { fill: 'curves' }])]) {
      const g = getNouveauGeometry(S, o)
      expect(g.whips.length).toBeGreaterThan(2)
      const all = [...g.ribbons, ...g.blooms.map(b => b.pts), ...g.buds, ...g.plants.flatMap(p => p.shapes.map(s => s.pts))]
      const box = l => [0, 1].flatMap(c => [Math.min(...l.map(p => p[c])), Math.max(...l.map(p => p[c]))])
      const boxes = all.map(box)
      for (let i = 0; i < all.length; i++) for (let j = 0; j < all.length; j++) {
        if (i === j || (i >= g.ribbons.length && j >= g.ribbons.length)) continue
        const [x0, x1, y0, y1] = boxes[j]
        for (const p of all[i]) {
          if (p[0] < x0 || p[0] > x1 || p[1] < y0 || p[1] > y1 || !pointInPolygon(p, all[j])) continue
          expect(distToBoundary(p, all[j])).toBeLessThan(0.3)
        }
      }
      if (S.length === 1) for (const l of g.ribbons) for (const p of l) expect(pointInPolygon(p, S[0][0]) || distToBoundary(p, S[0][0]) < 0.5).toBe(true)
    }
  })
})

describe('plants', () => {
  it('stay inside their tile', () => {
    for (const v of [regular(3), regular(4), regular(5), regular(6), regular(8), regular(10), [[0, 0], [95, 31], [190, 0], [95, -31]].reverse()]) {
      const tile = signedArea(v) > 0 ? v : v.slice().reverse()
      for (const kind of ['flower', 'tulip', 'leaf']) {
        const d = buildPlant(tile, kind, plantBase(tile))
        expect(d.shapes.length).toBeGreaterThan(1)
        for (const s of d.shapes) for (const p of s.pts) {
          expect(Number.isFinite(p[0] + p[1])).toBe(true)
          expect(pointInPolygon(p, tile) || distToBoundary(p, tile) < 3).toBe(true)
        }
      }
    }
  })

  it('take every other tile of a square grid in both directions, never touching', () => {
    const polys = squares(8).map(s => s[0])
    const set = plantTiles(polys, 'auto')
    expect(set.size).toBe(16)
    const cells = [...set].map(i => [Math.floor(i / 8), i % 8])
    for (const [x, y] of cells) for (const [u, w] of cells) if (x !== u || y !== w) expect(Math.max(Math.abs(x - u), Math.abs(y - w))).toBeGreaterThan(1)
  })
})

describe('nouveau cut paper', () => {
  it.each(['coil', 'flow'])('is one sheet with every strand and petal as a hole (%s)', curve => {
    const S = squares(3)
    const g = getNouveauGeometry(S, { curve })
    const c = getNouveauCutContours(S, { curve })
    expect(c.filter(l => signedArea(l) < 0).length).toBe(1)
    const plants = g.plants.reduce((n, p) => n + p.shapes.length, 0)
    expect(c.length).toBe(1 + g.ribbons.length + g.blooms.length + g.buds.length + plants)
  })
})
