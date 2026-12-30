import { describe, it, expect } from 'vitest'
import { insetRegions,
  signedArea, centroid, pointInPolygon, ensureClockwise, insetConvex, insetPolygon,
  cleanFace, clipToConvex, planarGraph, traceFaces, facesFromSegments,
  segmentsFromPolylines, simplifyPolyline, hashString, hashString01, mulberry32, rngFor, lineIntersect,
} from './index.js'

const square = (s = 10, x = 0, y = 0) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]]
const close = (a, b, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps)

// Unit-edge grid of n × n squares as segments (every edge listed once).
function gridSegments(n) {
  const segs = []
  for (let i = 0; i <= n; i++) {
    segs.push([[0, i], [n, i]])
    segs.push([[i, 0], [i, n]])
  }
  return segs
}

describe('polygon', () => {
  it('signed area follows winding', () => {
    expect(signedArea(square())).toBe(100)
    expect(signedArea(square().reverse())).toBe(-100)
  })

  it('centroid is the vertex average', () => {
    expect(centroid(square())).toEqual([5, 5])
  })

  it('point in polygon, convex and concave', () => {
    expect(pointInPolygon([5, 5], square())).toBe(true)
    expect(pointInPolygon([15, 5], square())).toBe(false)
    const L = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]]
    expect(pointInPolygon([2, 8], L)).toBe(true)
    expect(pointInPolygon([8, 8], L)).toBe(false)
  })

  it('ensureClockwise gives non-positive area', () => {
    expect(signedArea(ensureClockwise(square()))).toBeLessThanOrEqual(0)
    const cw = square().reverse()
    expect(ensureClockwise(cw)).toBe(cw)
  })

  it('insetConvex moves every edge in by d', () => {
    const r = insetConvex(square(), 1)
    expect(r.map(p => p.map(v => Math.round(v * 1e9) / 1e9))).toEqual([[1, 1], [9, 1], [9, 9], [1, 9]])
  })

  it('insetPolygon handles a concave L and collapses when too deep', () => {
    const L = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]]
    const r = insetPolygon(L, 1)
    expect(r.pts).toHaveLength(6)
    close(signedArea(r.pts), 8 * 2 + 2 * 6)
    expect(insetPolygon(L, 3)).toBeNull()
  })

  it('insetPolygon drops edges that shrink away', () => {
    // A square with a small chamfered corner: the chamfer shrinks away.
    const p = [[0, 0], [10, 0], [10, 9.8], [9.8, 10], [0, 10]]
    const r = insetPolygon(p, 1)
    expect(r.pts).toHaveLength(4)
    expect(r.src).toEqual([0, 1, 3, 4])
  })

  it('inset round-trip: outset of an inset square is the square', () => {
    const a = insetConvex(square(), 2)
    const b = insetConvex(a, -2)
    b.forEach((p, i) => { close(p[0], square()[i][0]); close(p[1], square()[i][1]) })
  })

  it('cleanFace removes spikes and flat corners', () => {
    const spiky = [[0, 0], [5, 0], [5, 3], [5, 0], [10, 0], [10, 10], [5, 10], [0, 10]]
    const r = cleanFace(spiky, 1e-6)
    expect(r).toHaveLength(4)
    expect(signedArea(r)).toBeGreaterThan(0)
  })

  it('clipToConvex clips a crossing segment', () => {
    const out = clipToConvex([[[-5, 5], [15, 5]]], square())
    expect(out).toEqual([[[0, 5], [10, 5]]])
  })
})

describe('vec', () => {
  it('lineIntersect', () => {
    expect(lineIntersect([0, 0], [1, 0], [5, -5], [0, 1])).toEqual([5, 0])
    expect(lineIntersect([0, 0], [1, 0], [0, 1], [1, 0])).toBeNull()
  })
})

describe('arrangement', () => {
  it('nodes a crossing into four edges', () => {
    const { verts, adj } = planarGraph([[[0, 0], [2, 2]], [[0, 2], [2, 0]]], 1e-6)
    expect(verts).toHaveLength(5)
    const centre = verts.findIndex(([x, y]) => x === 1 && y === 1)
    expect(adj[centre]).toHaveLength(4)
  })

  it('n × n grid has n² bounded faces and one outer walk', () => {
    for (const n of [1, 3, 6]) {
      const { verts, adj } = planarGraph(gridSegments(n), 1e-6)
      const walks = traceFaces(verts, adj)
      expect(walks).toHaveLength(n * n + 1)
      expect(walks.filter(w => signedArea(w) > 0)).toHaveLength(n * n)
      expect(facesFromSegments(gridSegments(n), 1e-6)).toHaveLength(n * n)
    }
  })

  it('bounded faces are simplified and positively wound', () => {
    // 2 × 2 grid traced as one face each, flat corners removed.
    for (const f of facesFromSegments(gridSegments(2), 1e-6)) {
      expect(f.pts).toHaveLength(4)
      expect(signedArea(f.pts)).toBeGreaterThan(0)
      close(f.area, 1)
    }
  })

  it('T-junctions split the through segment', () => {
    const faces = facesFromSegments([
      [[0, 0], [4, 0]], [[4, 0], [4, 4]], [[4, 4], [0, 4]], [[0, 4], [0, 0]],
      [[2, 0], [2, 4]],
    ], 1e-6)
    expect(faces).toHaveLength(2)
  })

  it('dangling strands do not add faces', () => {
    const segs = [...gridSegments(1), [[0.5, 0.5], [0.5, 0.9]]]
    expect(facesFromSegments(segs, 1e-6)).toHaveLength(1)
  })

  it('a closed outline that touches nothing keeps the faces inside it', () => {
    // Its two walks have the same area with opposite signs.
    const ring = [[-5, -5], [9, -5], [9, 9], [-5, 9]]
    const outline = ring.map((p, i) => [p, ring[(i + 1) % 4]])
    for (const segs of [[...gridSegments(2), ...outline], [...outline.map(([a, b]) => [b, a]).reverse(), ...gridSegments(2)]]) {
      const areas = facesFromSegments(segs, 1e-6).map(f => f.area).sort((a, b) => a - b)
      expect(areas).toEqual([1, 1, 1, 1, 14 * 14])
    }
  })

  it('insetRegions splits where the shape is too narrow', () => {
    // Two 10 × 10 rooms joined by a corridor 1 wide.
    const p = [[0, 0], [10, 0], [10, 4], [20, 4], [20, 0], [30, 0], [30, 10], [20, 10], [20, 5], [10, 5], [10, 10], [0, 10]]
    const parts = insetRegions(p, 1, 1e-6)
    expect(parts).toHaveLength(2)
    for (const q of parts) expect(signedArea(q)).toBeCloseTo(64, 0)
  })

  it('segmentsFromPolylines drops degenerate pieces', () => {
    expect(segmentsFromPolylines([[[0, 0], [0, 0], [1, 0]]], 1e-6)).toEqual([[[0, 0], [1, 0]]])
  })
})

describe('rng', () => {
  it('hashString is FNV-1a', () => {
    expect(hashString('')).toBe(2166136261)
    expect(hashString('a')).toBe(0xe40c292c)
  })

  it('mulberry32 is deterministic and in [0, 1)', () => {
    const a = mulberry32(42), b = mulberry32(42)
    for (let i = 0; i < 100; i++) {
      const x = a()
      expect(x).toBe(b())
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(1)
    }
    expect(rngFor('layer|tile')()).toBe(rngFor('layer|tile')())
  })

  it('hashString01 depends on the seed', () => {
    expect(hashString01('edge', 1)).not.toBe(hashString01('edge', 2))
    expect(hashString01('edge', 1)).toBe(hashString01('edge', 1))
  })

  it('simplifyPolyline drops points close to the line and keeps the ends', () => {
    const arc = Array.from({ length: 101 }, (_, i) => [i, Math.sin(i / 100 * Math.PI) * 10])
    const s1 = simplifyPolyline(arc, 0.05)
    expect(s1.length).toBeLessThan(40)
    expect(s1[0]).toBe(arc[0]); expect(s1[s1.length - 1]).toBe(arc[100])
    const line = [[0, 0], [1, 0.001], [2, 0], [3, 0.001], [4, 0]]
    expect(simplifyPolyline(line, 0.01)).toEqual([[0, 0], [4, 0]])
    const circle = Array.from({ length: 200 }, (_, i) => [Math.cos(i / 200 * 2 * Math.PI) * 50, Math.sin(i / 200 * 2 * Math.PI) * 50])
    const c = simplifyPolyline(circle, 0.1, true)
    expect(c.length).toBeGreaterThan(10); expect(c.length).toBeLessThan(80)
    expect(Math.abs(signedArea(c)) / Math.abs(signedArea(circle))).toBeGreaterThan(0.99)
  })
})
