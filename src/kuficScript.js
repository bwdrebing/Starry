// Kufic "script": letter-like square-Kufic writing on a tile's cell lattice.
//
// The maze mode (kufic.js) carves ground corridors through solid ink, which
// reads as an even texture with nothing to look at. Square-Kufic writing has
// two kinds of area instead: letters that carry information near a baseline
// (counters, teeth, hooks, dots) and long strokes that fill the rest of the
// space (ascenders, which fold when they run out of room). This module builds
// that structure on the same lattice of cells.
//
// Here the ink is drawn on the cells (stroked at half a cell through cell
// centres) and the ground is what's left: two neighbouring cells that are not
// joined show a ground slit of half a cell. So as long as every cell is inked,
// ink and ground both stay exactly half a cell wide, the one strict rule of
// square Kufic ("absolute evenness of full and empty spaces"). The whole
// design is then the choice of which neighbouring cells to join.
//
//   1. Baseline — the outer ring of cells (those missing one of their eight
//      neighbours) is joined into a loop, optionally broken into words.
//   2. Letters — walking along the cells just inside the baseline, glyphs are
//      stood on it, each a small template in baseline coordinates (along t,
//      inward n), modelled on square-Kufic letter skeletons: alif / lam stems,
//      lam-alif, mim / waw / fa counters, ha bowls, dal and kaf hooks, sin
//      combs, and ba / ta / shin dots. They spell nothing.
//   3. Ascenders — alif stems grow inward round-robin, and fold along the
//      baseline direction when blocked, so the middle fills with long
//      parallel strokes.
//   4. Filler — leftover cells are covered by straight-biased paths, mostly
//      joined onto a neighbouring stroke end; single leftovers become dots
//      (or are joined on when dots are off).
//
// Symmetric glyphs place every piece with its images under the lattice's
// symmetry group (mirrors / half turn, never quarter turns).

const N4 = [[1, 0], [0, 1], [-1, 0], [0, -1]]
const N8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]

const K = (i, j) => `${i},${j}`

// Glyph templates in baseline coordinates [a, b]: a along the baseline (t),
// b inward (n), b = 0 the row standing on the baseline. edges join cell
// indices, attach lists the cells joined down onto the baseline, grow the cell
// an ascender grows from, dots the cells left unjoined as dots.
function stem(h) { return Array.from({ length: h }, (_, b) => [0, b]) }
function path(n, off = 0) { return Array.from({ length: n - 1 }, (_, i) => [off + i, off + i + 1]) }
function cycle(n) { return Array.from({ length: n }, (_, i) => [i, (i + 1) % n]) }

const GLYPHS = [
  { name: 'alif', w: 4, cells: stem(2), edges: path(2), attach: [0], grow: 1 },
  { name: 'tooth', w: 1, cells: stem(1), edges: [], attach: [0] },
  { name: 'tooth2', w: 1.2, cells: stem(2), edges: path(2), attach: [0] },
  { name: 'ba', w: 0.8, dots: [2], cells: stem(3), edges: path(2), attach: [0] },
  { name: 'ta', w: 0.6, dots: [2, 3], cells: [...stem(3), [1, 2]], edges: path(2), attach: [0] },
  { name: 'mim', w: 1.6, cells: [[0, 0], [1, 0], [1, 1], [0, 1]], edges: cycle(4), attach: [0] },
  { name: 'waw', w: 1.2, cells: [[0, 0], [0, 1], [1, 1], [1, 2], [0, 2]], edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 1]], attach: [0] },
  { name: 'fa', w: 0.6, dots: [5], cells: [[0, 0], [0, 1], [1, 1], [1, 2], [0, 2], [0, 3]], edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 1]], attach: [0] },
  { name: 'ha', w: 1, cells: [[0, 0], [1, 0], [2, 0], [2, 1], [1, 1], [0, 1]], edges: cycle(6), attach: [0] },
  { name: 'dal', w: 1.2, cells: [[0, 0], [0, 1], [0, 2], [1, 2]], edges: path(4), attach: [0] },
  { name: 'kaf', w: 1, cells: [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 1]], edges: path(6), attach: [0] },
  { name: 'sin', w: 1, cells: [[0, 0], [0, 1], [2, 0], [2, 1], [4, 0], [4, 1]], edges: [[0, 1], [2, 3], [4, 5]], attach: [0, 2, 4] },
  { name: 'shin', w: 0.4, dots: [6, 7, 8], cells: [[0, 0], [0, 1], [2, 0], [2, 1], [4, 0], [4, 1], [1, 2], [2, 3], [3, 2]], edges: [[0, 1], [2, 3], [4, 5]], attach: [0, 2, 4] },
  { name: 'lamalif', w: 1.4, lamalif: true },
]

function lamAlif(h) {
  const cells = [...stem(h), [1, h - 1], ...stem(h).reverse().map(([, b]) => [2, b])]
  return { name: 'lamalif', cells, edges: path(cells.length), attach: [0, cells.length - 1] }
}

// cells: Map key → { i, j, p } (kufic.js lattice cells, p in tile-local
// coordinates). opts: { group, ox, oy, dots, words, ties, straight, rows, big }.
// Returns { edges: [[keyA, keyB]], dotKeys: Set, base: Set (baseline cells), ties: [{ key, dir: [di, dj] }],
//   bigLinks: [[keyA, keyB]] (joins between a big-letter block and a small cell),
//   big: { m, blocks: [[key…]], joins: [[blockA, blockB]], dots: [block…] } | null }.
export function writeScript(cells, rnd, opts = {}) {
  const { group = [], ox = 0, oy = 0, dots = true, words = true, ties = false } = opts
  const useRows = opts.rows !== false
  const useBig = opts.big !== false
  const straight = opts.straight ?? 0.8
  const has = k => cells.has(k)
  const cellOf = k => cells.get(k)

  // Orbit of a cell under the symmetry group.
  const img = (k, t) => {
    const c = cellOf(k)
    const [a, b] = t([c.i + ox, c.j + oy])
    const i = Math.round(a - ox), j = Math.round(b - oy)
    if (Math.abs(a - ox - i) > 1e-6 || Math.abs(b - oy - j) > 1e-6) return k
    const q = K(i, j)
    return has(q) ? q : k
  }
  const orbit = k => [k, ...group.map(t => img(k, t))]

  // ── Depth: rings counted inward from the outside (8-neighbour) ──
  const depth = new Map()
  let frontier = []
  for (const [k, c] of cells) {
    if (N8.some(([di, dj]) => !has(K(c.i + di, c.j + dj)))) { depth.set(k, 1); frontier.push(k) }
  }
  for (let d = 2; frontier.length; d++) {
    const next = []
    for (const k of frontier) {
      const c = cellOf(k)
      for (const [di, dj] of N8) {
        const q = K(c.i + di, c.j + dj)
        if (has(q) && !depth.has(q)) { depth.set(q, d); next.push(q) }
      }
    }
    frontier = next
  }

  const step = (k, [di, dj]) => { const c = cellOf(k); return K(c.i + di, c.j + dj) }
  const used = new Set()
  const edgeSet = new Map()
  const eid = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`
  const deg = new Map()
  const addEdge1 = (a, b) => {
    if (a === b) return
    const id = eid(a, b)
    if (edgeSet.has(id)) return
    edgeSet.set(id, [a, b])
    deg.set(a, (deg.get(a) || 0) + 1)
    deg.set(b, (deg.get(b) || 0) + 1)
  }
  const delEdge1 = (a, b) => {
    const id = eid(a, b)
    if (!edgeSet.has(id)) return
    edgeSet.delete(id)
    deg.set(a, deg.get(a) - 1)
    deg.set(b, deg.get(b) - 1)
  }
  const addEdge = (a, b) => {
    addEdge1(a, b)
    for (const t of group) addEdge1(img(a, t), img(b, t))
  }
  const free = k => has(k) && !used.has(k)
  // Claims a set of keys with all their images, or nothing.
  // A glyph laid across a mirror line may meet its own reflection (fine for
  // a symmetric one), but a dot must never land on a stroke cell: role[i]
  // tells dots (true) from strokes.
  const claim = (keys, role = null) => {
    const all = new Set(), roleOf = new Map()
    keys.forEach((k, i) => {
      for (const q of orbit(k)) { all.add(q); roleOf.set(q, [...(roleOf.get(q) ?? []), !!(role && role[i])]) }
    })
    for (const r of roleOf.values()) if (r.some(x => x !== r[0])) return false
    for (const q of all) if (!free(q)) return false
    for (const q of all) used.add(q)
    return true
  }

  // ── 1. Baseline ──
  const ring = [...cells.keys()].filter(k => depth.get(k) === 1).sort()
  for (const k of ring) used.add(k)
  const isRing = k => depth.get(k) === 1
  const closesSquare = (a, b) => {
    const A = cellOf(a), B = cellOf(b)
    const di = B.i - A.i, dj = B.j - A.j
    for (const s of [1, -1]) {
      const pi = -dj * s, pj = di * s
      const c = K(A.i + pi, A.j + pj), d = K(B.i + pi, B.j + pj)
      if (edgeSet.has(eid(a, c)) && edgeSet.has(eid(c, d)) && edgeSet.has(eid(d, b))) return true
    }
    return false
  }
  for (const k of ring) {
    const c = cellOf(k)
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const q = K(c.i + di, c.j + dj)
      if (isRing(q) && !closesSquare(k, q)) addEdge1(k, q)
    }
  }
  // Word breaks: drop a baseline edge now and then (whole orbits), never
  // leaving a cell with no baseline neighbour.
  if (words) {
    const cand = [...edgeSet.values()].sort((x, y) => (x[0] + x[1] < y[0] + y[1] ? -1 : 1))
    for (const [a, b] of cand) {
      if (!edgeSet.has(eid(a, b)) || rnd() > 0.14) continue
      const ims = [[a, b], ...group.map(t => [img(a, t), img(b, t)])]
      if (ims.every(([x, y]) => edgeSet.has(eid(x, y)) && deg.get(x) >= 2 && deg.get(y) >= 2)) {
        for (const [x, y] of ims) delEdge1(x, y)
      }
    }
  }

  let maxDepth = 0
  for (const d of depth.values()) maxDepth = Math.max(maxDepth, d)

  // ── 1b. Big letter: on large tiles one glyph is drawn in macro cells of
  // m × m cells, near the centre; its strokes are solid (m cells less a slit)
  // and the small writing packs round it. ──
  let big = null
  const mMax = Math.min(4, Math.floor((maxDepth - 2) / 3))
  if (useBig && mMax >= 2) {
    const ci = [...cells.values()]
    const cx = ci.reduce((a, c) => a + c.i, 0) / ci.length, cy = ci.reduce((a, c) => a + c.j, 0) / ci.length
    for (let tries = 0; tries < 16 && !big; tries++) {
      const m = Math.max(2, mMax - Math.floor(tries / 5))
      const g = bigWord(rnd, 6 - Math.floor(tries / 6), dots)
      const side = rnd() < 0.5 ? 1 : -1
      const maxA = Math.max(...g.cells.map(c => c[0])), maxB = Math.max(...g.cells.map(c => c[1]))
      // Centre the footprint, then jiggle it a little.
      const jig = group.length ? (tries % 3) - 1 : (rnd() - 0.5) * m
      const i0 = Math.round(cx - (side > 0 ? maxA + 1 : -maxA) * m / 2 + jig)
      const j0 = Math.round(cy - (maxB + 1) * m / 2 + (group.length ? 0 : (rnd() - 0.5) * m))
      const blocks = g.cells.map(([a, b]) => {
        const keys = []
        const bi = i0 + side * a * m - (side < 0 ? m - 1 : 0), bj = j0 + (maxB - b) * m
        for (let x = 0; x < m; x++) for (let y = 0; y < m; y++) keys.push(K(bi + x, bj + y))
        return keys
      })
      // With symmetry the images are drawn too: each image block must either
      // be one of the blocks (a self-symmetric glyph) or miss them all.
      const sig = b => b.slice().sort().join(';')
      const allBlocks = [], joins = [], dotIdx = []
      const index = new Map()
      const addBlock = b => {
        const k = sig(b)
        if (!index.has(k)) { index.set(k, allBlocks.length); allBlocks.push(b) }
        return index.get(k)
      }
      for (const t of [null, ...group]) {
        const ids = blocks.map(b => addBlock(t ? b.map(k => img(k, t)) : b))
        for (const [x, y] of g.edges) joins.push([ids[x], ids[y]])
        for (const d of g.dots ?? []) dotIdx.push(ids[d])
      }
      const all = allBlocks.flat()
      if (new Set(all).size !== all.length) continue
      if (!all.every(k => has(k) && depth.get(k) >= 3 && free(k))) continue
      for (const k of all) used.add(k)
      const seenJ = new Set()
      big = {
        m, blocks: allBlocks, dots: [...new Set(dotIdx)],
        joins: joins.filter(([x, y]) => { const id = x < y ? `${x},${y}` : `${y},${x}`; if (seenJ.has(id)) return false; seenJ.add(id); return true }),
      }
    }
  }

  // ── 1c. Rows: on deep tiles, extra baselines run across the inside every
  // ROW cells, so the writing stacks in lines like a page of square Kufic. ──
  const ROW = 5
  const base = new Set(ring)
  const rowFeet = []
  if (useRows && maxDepth >= 6) {
    const anyOy = Math.abs(oy - Math.round(oy)) > 1e-6
    const c0 = group.length ? (anyOy ? (ROW - 1) / 2 + 0.5 : 0) : Math.floor(rnd() * ROW)
    const isRowJ = j => ((Math.round(j + oy - c0) % ROW) + ROW) % ROW === 0
    const rowCells = [...cells.keys()].filter(k => depth.get(k) >= 3 && free(k) && isRowJ(cellOf(k).j))
    const rowSet = new Set(rowCells)
    // Keep runs of at least three cells.
    const seenR = new Set()
    for (const k of rowCells.sort()) {
      if (seenR.has(k)) continue
      let a = k
      while (rowSet.has(step(a, [-1, 0]))) a = step(a, [-1, 0])
      const runKeys = []
      for (let q = a; rowSet.has(q); q = step(q, [1, 0])) { runKeys.push(q); seenR.add(q) }
      if (runKeys.length < 3) continue
      const ok = runKeys.filter(q => free(q))
      if (ok.length !== runKeys.length || !claim(runKeys)) continue
      for (let x = 1; x < runKeys.length; x++) {
        if (words && x > 1 && x < runKeys.length - 1 && rnd() < 0.1) continue
        addEdge(runKeys[x - 1], runKeys[x])
      }
      for (const q of runKeys) for (const r of orbit(q)) base.add(r)
    }
    // Letters stand on the side of each row away from the centre line when
    // mirrored, above it otherwise.
    for (const k of base) {
      if (isRing(k)) continue
      const c = cellOf(k)
      const up = group.length && c.j + oy < 0 ? [0, -1] : [0, 1]
      const f = step(k, up)
      if (free(f)) rowFeet.push({ k: f, c: cellOf(f), n: up })
    }
    rowFeet.sort((x, y) => x.c.j - y.c.j || x.c.i - y.c.i)
  }

  // ── 2. Letters ──
  // Feet: cells one ring in, with their inward direction off the baseline.
  const feet = []
  for (const [k, c] of cells) {
    if (depth.get(k) !== 2) continue
    for (const [di, dj] of N4) {
      const below = K(c.i - di, c.j - dj)
      if (isRing(below)) { feet.push({ k, c, n: [di, dj] }); break }
    }
  }
  const ang = f => Math.atan2(f.c.p[1], f.c.p[0])
  feet.sort((x, y) => ang(x) - ang(y) || (x.k < y.k ? -1 : 1))
  const start = feet.length ? Math.floor(rnd() * feet.length) : 0
  const ringFeet = feet.length
  feet.push(...rowFeet)
  const growers = []
  const dotKeys = new Set()
  const totalW = GLYPHS.reduce((s, g) => s + (g.dots && !dots ? 0 : g.w), 0)
  const pickGlyph = () => {
    let r = rnd() * totalW
    for (const g of GLYPHS) {
      if (g.dots && !dots) continue
      if ((r -= g.w) <= 0) return g
    }
    return GLYPHS[0]
  }
  for (let f = 0; f < feet.length; f++) {
    const { k, c, n } = f < ringFeet ? feet[(start + f) % ringFeet] : feet[f]
    if (!free(k)) continue
    if (rnd() < 0.15) continue
    const side = rnd() < 0.5 ? 1 : -1
    const t = [-n[1] * side, n[0] * side]
    const at = ([a, b]) => K(c.i + a * t[0] + b * n[0], c.j + a * t[1] + b * n[1])
    for (let tries = 0; tries < 3; tries++) {
      let g = pickGlyph()
      if (g.lamalif) g = lamAlif(3 + Math.floor(rnd() * 3))
      const keys = g.cells.map(at)
      if (!keys.every(q => free(q) && depth.get(q) >= 2)) continue
      if (!g.attach.every(i => base.has(K(cellOf(keys[i]).i - n[0], cellOf(keys[i]).j - n[1])))) continue
      const dotSet = new Set(g.dots ?? [])
      if (!claim(keys, keys.map((_, i) => dotSet.has(i)))) continue
      for (const d of g.dots ?? []) for (const q of orbit(keys[d])) dotKeys.add(q)
      for (const [x, y] of g.edges) addEdge(keys[x], keys[y])
      for (const i of g.attach) addEdge(keys[i], K(cellOf(keys[i]).i - n[0], cellOf(keys[i]).j - n[1]))
      if (g.grow != null) growers.push({ k: keys[g.grow], dir: n, turned: 0 })
      break
    }
  }

  // ── 3. Ascenders: grow round-robin, fold along the baseline when blocked ──
  const run = (k, d) => { let n = 0; for (let q = step(k, d); free(q) && n < 50; q = step(q, d)) n++; return n }
  let active = growers.slice()
  while (active.length) {
    const next = []
    for (const g of active) {
      let d = g.dir
      if (!free(step(g.k, d))) {
        if (g.turned >= 3) continue
        const l = [-d[1], d[0]], r = [d[1], -d[0]]
        const rl = run(g.k, l), rr = run(g.k, r)
        if (!rl && !rr) continue
        d = rl > rr || (rl === rr && rnd() < 0.5) ? l : r
        g.turned++
      }
      const q = step(g.k, d)
      if (!claim([q])) continue
      addEdge(g.k, q)
      g.k = q; g.dir = d
      next.push(g)
    }
    active = next
  }

  // ── 4. Filler ──
  const bigKeys = new Set(big ? big.blocks.flat() : [])
  const freeNb = k => N4.map(d => step(k, d)).filter(free)
  let pool = [...cells.keys()].filter(free).sort()
  for (;;) {
    let best = null, bestN = 9
    pool = pool.filter(free)
    for (const k of pool) {
      const n = freeNb(k).length
      if (n < bestN) { best = k; bestN = n; if (n === 0) break }
    }
    if (best == null) break
    if (!claim([best])) { used.add(best); continue }
    const pathKeys = [best]
    let dir = null
    for (;;) {
      const cur = pathKeys[pathKeys.length - 1]
      const opts = N4.filter(d => free(step(cur, d)))
      if (!opts.length) break
      let d = null
      // Filler runs straight unless blocked, turning by choice only rarely.
      if (dir && rnd() > (1 - straight) * 0.3) d = opts.find(o => o[0] === dir[0] && o[1] === dir[1]) || null
      if (!d) {
        opts.sort((a, b) => freeNb(step(cur, a)).length - freeNb(step(cur, b)).length)
        d = opts[0]
      }
      const q = step(cur, d)
      if (!claim([q])) break
      addEdge(cur, q)
      pathKeys.push(q); dir = d
    }
    // Join an end onto a neighbouring stroke, preferring stroke ends that
    // continue in line (so the filler reads as a longer stroke).
    // Single leftovers are always joined on where they can be: the only dots
    // are the letters' own (square Kufic uses all its dots or none).
    const single = pathKeys.length === 1
    const mustJoin = single || ties
    if (!mustJoin && rnd() < 0.15) continue
    const ends = single ? [pathKeys[0]] : [pathKeys[0], pathKeys[pathKeys.length - 1]]
    let join = null, joinScore = -Infinity
    for (let e = 0; e < ends.length; e++) {
      const k = ends[e]
      const inward = single ? null : (e === 0 ? pathKeys[1] : pathKeys[pathKeys.length - 2])
      for (const d of N4) {
        const q = step(k, d)
        if (!has(q) || !used.has(q) || q === inward || pathKeys.includes(q) || dotKeys.has(q) || bigKeys.has(q)) continue
        const dq = deg.get(q) || 0
        if (dq >= 3) continue
        let score = dq === 1 ? 2 : dq === 0 ? 1 : 0
        if (inward) {
          const ci = cellOf(inward), ck = cellOf(k)
          if (ci.i - ck.i === -d[0] && ci.j - ck.j === -d[1]) score += 1
        }
        score += rnd() * 0.5
        if (score > joinScore) { joinScore = score; join = [k, q] }
      }
    }
    if (join) addEdge(join[0], join[1])
  }

  // ── 5. Hold together (opts.join, off by default: the extra joins cost
  // the writing its loose, wordy look): every piece of ink that isn't a dot reaches a
  // baseline, so a cut-paper sheet has no loose pieces (the big letter and
  // the writing inside its counters would otherwise float). Pieces are joined
  // Kruskal-style across a slit to a neighbouring piece, stroke ends first;
  // the outer baseline's words (tied to the frame) count as one anchor, so
  // word breaks stay; the inner rows must link to something like any piece. ──
  const bigLinks = []
  if (opts.join) {
    const blockOf = new Map()
    if (big) big.blocks.forEach((b, i) => { for (const k of b) blockOf.set(k, i) })
    const parent = new Map()
    const find = k => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k) } return k }
    const unite = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); return ra !== rb }
    const ANCHOR = '@'
    parent.set(ANCHOR, ANCHOR)
    for (const k of cells.keys()) if (!dotKeys.has(k)) parent.set(k, k)
    for (const k of ring) if (parent.has(k)) unite(k, ANCHOR)
    for (const [a, b] of edgeSet.values()) if (parent.has(a) && parent.has(b)) unite(a, b)
    if (big) {
      for (const b of big.blocks) for (const k of b) unite(k, b[0])
      for (const [x, y] of big.joins) unite(big.blocks[x][0], big.blocks[y][0])
    }
    const cand = []
    for (const [k, c] of cells) {
      if (!parent.has(k)) continue
      for (const d of [[1, 0], [0, 1]]) {
        const q = K(c.i + d[0], c.j + d[1])
        if (!parent.has(q) || find(k) === find(q)) continue
        if (blockOf.has(k) && blockOf.get(k) === blockOf.get(q)) continue
        const score = (deg.get(k) || 0) + (deg.get(q) || 0) + (blockOf.has(k) || blockOf.has(q) ? 1 : 0)
        cand.push([score, k, q])
      }
    }
    cand.sort((x, y) => x[0] - y[0] || (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : (x[2] < y[2] ? -1 : 1)))
    for (const [, a, b] of cand) {
      if (!unite(a, b)) continue
      if (blockOf.has(a) || blockOf.has(b)) bigLinks.push([a, b])
      else addEdge1(a, b)
    }
  }

  // ── Ties from each baseline word out to the frame ──
  const tieList = []
  if (ties) {
    const parent = new Map()
    for (const k of cells.keys()) parent.set(k, k)
    const find = k => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k) } return k }
    for (const [a, b] of edgeSet.values()) parent.set(find(a), find(b))
    const byComp = new Map()
    for (const k of ring) {
      const c = cellOf(k)
      const out = N4.find(([di, dj]) => !has(K(c.i + di, c.j + dj)))
      if (!out) continue
      const r = find(k)
      if (!byComp.has(r)) byComp.set(r, [])
      byComp.get(r).push({ key: k, dir: out })
    }
    for (const list of byComp.values()) tieList.push(list[Math.floor(list.length / 2)])
  }

  return { edges: [...edgeSet.values()], ties: tieList, dotKeys, big, base, bigLinks }
}

// Big letter, in macro cells (a across, b up). Single square letters (a
// ring, a ring with a tail, a hook) read as Latin O, P, r, n, so the big
// letter is a word fragment instead, built the way square Kufic builds one:
// a long baseline with a tall stem at its right-hand end (where the writing
// starts), and from right to left a few features with an empty column
// between them: counters sitting on the baseline (a ring round an empty
// macro cell that the small writing fills), shorter stems, teeth with a
// dot above, plain stretches of baseline, and sometimes a final tail that
// drops below the baseline and turns back under it.
function bigWord(rnd, W, withDots) {
  const cells = [], index = new Map(), edges = [], dots = []
  const add = (a, b) => {
    const k = `${a},${b}`
    if (!index.has(k)) { index.set(k, cells.length); cells.push([a, b]) }
    return index.get(k)
  }
  const join = (p, q) => edges.push([add(...p), add(...q)])
  for (let a = 0; a < W - 1; a++) join([a, 0], [a + 1, 0])
  for (let b = 0; b < 3; b++) join([W - 1, b], [W - 1, b + 1])
  let rings = 0
  for (let a = W - 3; a >= 0;) {
    const r = rnd()
    if (a >= 2 && rings === 0 && r < 0.45) {
      join([a, 0], [a, 1]); join([a, 1], [a, 2]); join([a, 2], [a - 1, 2])
      join([a - 1, 2], [a - 2, 2]); join([a - 2, 2], [a - 2, 1]); join([a - 2, 1], [a - 2, 0])
      rings++
      a -= 4
    } else if (r < 0.7) {
      const h = rnd() < 0.5 ? 2 : 1
      for (let b = 0; b < h; b++) join([a, b], [a, b + 1])
      if (h === 1 && withDots && rnd() < 0.6) dots.push(add(a, 3))
      a -= 2
    } else {
      a -= 1
    }
  }
  // Final tail: down past the baseline and back under it.
  if (rnd() < 0.5) { join([0, 0], [0, -1]); join([0, -1], [0, -2]); join([0, -2], [1, -2]); join([1, -2], [2, -2]) }
  else if (withDots && rnd() < 0.5 && !index.has('1,1')) dots.push(add(1, -2))
  const minB = Math.min(...cells.map(c => c[1]))
  return { cells: cells.map(([a, b]) => [a, b - minB]), edges, dots }
}
