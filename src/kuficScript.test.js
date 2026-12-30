import { describe, it, expect } from 'vitest'
import { writeScript } from './kuficScript.js'
import { mulberry32 } from './geom/index.js'

// A square patch of lattice cells, as kufic.js's chooseLattice hands them over.
function grid(n) {
  const cells = new Map()
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) cells.set(`${i},${j}`, { i, j, p: [i - (n - 1) / 2, j - (n - 1) / 2] })
  return cells
}

describe('Kufic script', () => {
  it('holds together for cut paper: every non-dot cell reaches the outer baseline', () => {
    for (const n of [8, 14, 22]) for (let seed = 1; seed <= 6; seed++) {
      const cells = grid(n)
      const w = writeScript(cells, mulberry32(seed), { ties: true, dots: true, big: true, join: true })
      const parent = new Map([...cells.keys()].map(k => [k, k]))
      const find = k => { while (parent.get(k) !== k) k = parent.get(k); return k }
      const unite = (a, b) => parent.set(find(a), find(b))
      for (const [a, b] of [...w.edges, ...w.bigLinks]) unite(a, b)
      if (w.big) {
        for (const b of w.big.blocks) for (const k of b) unite(k, b[0])
        for (const [x, y] of w.big.joins) unite(w.big.blocks[x][0], w.big.blocks[y][0])
      }
      // Each baseline word has a tie to the frame; everything else hangs off a word.
      const tied = new Set(w.ties.map(t => find(t.key)))
      for (const k of cells.keys()) {
        if (w.dotKeys.has(k)) continue
        expect(tied.has(find(k))).toBe(true)
      }
      if (n >= 22) expect(w.big).not.toBe(null)
    }
  })

  it('dots never get joined to anything', () => {
    const w = writeScript(grid(16), mulberry32(3), { dots: true })
    expect(w.dotKeys.size).toBeGreaterThan(0)
    for (const [a, b] of [...w.edges, ...w.bigLinks]) {
      expect(w.dotKeys.has(a) || w.dotKeys.has(b)).toBe(false)
    }
  })
})

describe('Kufic cut paper in another motif\'s gaps', () => {
  it('grows each gap tile\'s sheet over the band so neighbours join', async () => {
    const { getKuficCutContours } = await import('./kufic.js')
    // Two squares 10 apart, cut from gaps inset 5 each side of the band.
    const sq = x => [[x, 0], [x + 200, 0], [x + 200, 200], [x, 200]]
    for (const style of ['maze', 'script']) {
      const opts = { k: 10, frame: true, style, seed: 1, straight: 0.8 }
      const plain = getKuficCutContours([[sq(0), {}], [sq(210), {}]], opts)
      expect(Math.max(...plain[0].map(p => p[0]))).toBeLessThan(Math.min(...plain[1].map(p => p[0])))
      const cut = getKuficCutContours([[sq(0), { face: true, inset: 5 }], [sq(210), { face: true, inset: 5 }]], opts)
      expect(Math.max(...cut[0].map(p => p[0]))).toBeGreaterThan(Math.min(...cut[1].map(p => p[0])))
    }
  })
})
