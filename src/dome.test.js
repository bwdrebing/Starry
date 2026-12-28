import { describe, it, expect } from 'vitest'
import { domeProfile, domeTiles, domeField, domeScene, heightOn } from './dome.js'
import { contours, domeSlices, slicesSVG } from './domeSlices.js'
import { makeTiles } from './layers/types.js'

// A 10 × 10 grid of squares centred on the origin, with a big square in the
// middle standing in for the central star.
function grid() {
  const S = []
  for (let i = -5; i < 5; i++) for (let j = -5; j < 5; j++) {
    const x = i * 20, y = j * 20
    S.push([[[x, y], [x + 20, y], [x + 20, y + 20], [x, y + 20]], {}])
  }
  return makeTiles(S)
}
const field = (o = {}) => { const t = grid(); return domeField({ shapes: t.shapes, edges: t.edges, inradius: 100, refLen: t.refLen }, o) }

describe('dome', () => {
  it('profile: 1 at the top, 0 at the rim, falling; pointed domes are steeper near the top', () => {
    expect(domeProfile(0)).toBeCloseTo(1)
    expect(domeProfile(1)).toBe(0)
    expect(domeProfile(0.5)).toBeCloseTo(Math.sqrt(0.75))
    for (let u = 0; u < 1; u += 0.1) expect(domeProfile(u + 0.1, 0.3)).toBeLessThan(domeProfile(u, 0.3))
    expect(domeProfile(0.3, 0.5)).toBeLessThan(domeProfile(0.3, 0))
  })

  it('rings step down from the central tiles; stepped tiles sit flat, cells bulge to zero at the edge', () => {
    const t = grid()
    const { tiles, ringCount } = domeTiles(t.shapes, t.edges, 100, { tiers: 'rings', size: 1 })
    expect(tiles.filter(x => x.ring === 0).length).toBe(4)   // the centre is a vertex: four tiles share it
    expect(ringCount).toBeGreaterThan(3)
    const byRing = new Map()
    for (const x of tiles) byRing.set(x.ring, x.base)
    for (let k = 1; k < ringCount; k++) expect(byRing.get(k)).toBeLessThan(byRing.get(k - 1))
    const c = tiles.find(x => x.ring === 0)
    const edgeMid = [(c.v[0][0] + c.v[1][0]) / 2, (c.v[0][1] + c.v[1][1]) / 2]
    expect(heightOn(c, edgeMid, 1, 1, 0)).toBeCloseTo(c.base)
    expect(heightOn(c, c.c, 1, 1, 0)).toBeCloseTo(c.base + c.bulge)
  })

  it('scene: one quad grid per tile, walls only when stepped, slicing keeps the far half', () => {
    const t = grid()
    const args = { shapes: t.shapes, edges: t.edges, inradius: 100, refLen: t.refLen, lines: [[[-40, -40], [40, 40]]] }
    const smooth = domeScene(args, {})
    const stepped = domeScene(args, { tiers: 'rings' })
    expect(stepped.prims.length).toBeGreaterThan(smooth.prims.length)
    expect(smooth.prims.some(p => p.lines?.length)).toBe(true)
    for (let i = 1; i < smooth.prims.length; i++) expect(smooth.prims[i].depth).toBeGreaterThanOrEqual(smooth.prims[i - 1].depth)
    const half = domeScene(args, { slice: true })
    expect(half.tiles.length).toBeLessThan(smooth.tiles.length * 0.6)
    expect(half.tiles.every(x => x.c[1] <= 0)).toBe(true)
  })

  it('contours trace closed loops of the region above a level', () => {
    const n = 60, vals = []
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) vals.push(10 - Math.hypot(i - 30, j - 30) / 3)
    const loops = contours(vals, n, 0, 0, 1, 5)
    expect(loops.length).toBe(1)
    const area = loops[0].reduce((s, p, i) => { const q = loops[0][(i + 1) % loops[0].length]; return s + p[0] * q[1] - q[0] * p[1] }, 0) / 2
    expect(Math.abs(area)).toBeCloseTo(Math.PI * 15 * 15, -1)
  })

  it('paper layers: one per card thickness, rings from below and solid discs from above', () => {
    const f = field()
    const z = domeSlices(f, { paper: 'z', paperMm: 2, domeMm: 200 })
    const layers = z.pieces.length
    expect(Math.abs(layers - 1 - Math.round(f.top * z.mmPerUnit / 2))).toBeLessThanOrEqual(1)
    expect(z.pieces[0].loops.length).toBeGreaterThan(1)            // outer ring + the hole
    expect(z.pieces.at(-1).loops.length).toBe(1)                     // the cap
    const solid = domeSlices(f, { paper: 'z', paperMm: 2, domeMm: 200, look: 'outside' })
    expect(solid.pieces.length).toBe(layers - 1)
    expect(slicesSVG(z)).toMatch(/<svg[^>]+mm/)
  })

  it('paper ribs: x and y families slot together at half height', () => {
    const f = field()
    const r = domeSlices(f, { paper: 'xy', count: 6, paperMm: 2, domeMm: 200 })
    const xs = r.pieces.filter(p => p.axis === 'x'), ys = r.pieces.filter(p => p.axis === 'y')
    expect(xs.length).toBe(6)
    expect(ys.length).toBe(6)
    // A middle x rib: the outline dips to half the height at each y rib.
    const mid = xs[2], loop = mid.loops[0]
    const yAt = r.ribAt.y[2], xAt = r.ribAt.x[2]
    expect(loop.some(([u, v]) => Math.abs(u - (yAt - r.thick / 2)) < 1e-6 && Math.abs(v - f.zAt(mid.at, yAt) / 2) < 0.5)).toBe(true)
    const y = ys[2].loops[0]
    expect(y.some(([u, v]) => Math.abs(u - (xAt + r.thick / 2)) < 1e-6 && Math.abs(v - f.zAt(xAt, ys[2].at) / 2) < 0.5)).toBe(true)
  })

  it('paper relief: frames from the cut back, openings shrinking, then a solid back', () => {
    const f = field({ turn: 0 })
    const lines = [[[-60, -30], [60, -30]], [[-60, 30], [60, 30]]]
    const r = domeSlices(f, { paper: 'relief', squish: 0.5, paperMm: 2, domeMm: 200 }, lines)
    const n = r.pieces.length - 1
    expect(n).toBeGreaterThan(5)
    expect(r.pieces.at(-1).loops.length).toBe(1)                     // the back
    const area = l => Math.abs(l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0) / 2)
    const open = r.pieces.slice(0, n).map(p => p.loops.slice(1).reduce((s, l) => s + area(l), 0))
    // The cells make the openings wobble a little, but they close towards the back.
    expect(open[n - 1]).toBeLessThan(open[0] * 0.6)
    expect(open[Math.floor(n / 2)]).toBeLessThan(open[0])
    // Only the far half is scored (the line at y = 30 is in front of the cut).
    const scored = r.pieces.flatMap(p => p.scores)
    expect(scored.length).toBeGreaterThan(0)
    expect(r.pieces.every(p => p.axis === 'relief')).toBe(true)
  })
})
