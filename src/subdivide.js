// Self-similar subdivision (substitution) tilings.
//
// A substitution rule replaces every tile by smaller tiles of the same set,
// scaled down by a fixed factor λ. Applying it to some tiles and not others
// gives a patch that mixes scales: coarse tiles in one region, finer copies of
// the same tiling in another. Three rules are provided:
//
//   penrose  — Robinson half-rhombs, λ = φ. Thin halves are golden triangles
//              (36° apex at A), thick halves golden gnomons (108° apex at A).
//              Two halves sharing their BC side merge back into a P3 rhomb.
//   square   — quadtree, λ = 2
//   triangle — equilateral triangle into four, λ = 2
//
// How deep each tile goes is decided by a mode (`uniform`, `centre`, `rim`,
// `random`). The decision for a Penrose half is made at the midpoint of its BC
// side, which it shares with its partner half, so the two halves of a rhomb
// always split together and the coarse rhombs stay whole.
//
// Mixed depths create T-junctions: a coarse edge meets several finer edges.
// Every motif in Starry assumes an edge-to-edge tiling (rays, crossings and
// connection points all live on shared edges), so `conformTiling` inserts each
// hanging vertex into the coarse neighbour's outline as a flat (180°) corner.
// After that every edge is shared by exactly two tiles again and the motifs
// need no changes of their own.
//
// Config strings: `sub-<rule>-<mode>`, e.g. `sub-penrose-centre`.

const PHI = (1 + Math.sqrt(5)) / 2

// Tile colours by kind (rhombs and half-rhombs, squares, triangles). Halves
// get a lighter tint of their rhomb's colour so unpaired halves stand out.
export const SUB_COLORS = {
  thick:     ['rgba(255,195, 40,0.26)', 'rgba(255,195, 40,0.90)'],
  thin:      ['rgba(167, 86,255,0.24)', 'rgba(167, 86,255,0.88)'],
  thickHalf: ['rgba(255,225,140,0.16)', 'rgba(255,215,110,0.80)'],
  thinHalf:  ['rgba(205,165,255,0.16)', 'rgba(195,150,255,0.80)'],
  square:    ['rgba( 72,149,239,0.22)', 'rgba( 72,149,239,0.90)'],
  triangle:  ['rgba(255,107, 87,0.22)', 'rgba(255,107, 87,0.90)'],
}

const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
const dist = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1])
const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]

function centroid(pts) {
  let x = 0, y = 0
  for (const p of pts) { x += p[0]; y += p[1] }
  return [x / pts.length, y / pts.length]
}

// Deterministic hash of a point and level → [0, 1).
function hash01(p, level, seed = 1) {
  let h = Math.imul(Math.round(p[0] * 8) | 0, 0x9e3779b1) ^ Math.imul(Math.round(p[1] * 8) | 0, 0x85ebca77)
  h ^= Math.imul(level + 1, 0xc2b2ae3d) ^ Math.imul(seed, 0x27d4eb2f)
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d)
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}

// ── Rules ────────────────────────────────────────────────────────────────────
// Each rule supplies: seed tiles covering the canvas, a split function, the
// point its depth decision is made at, its outline, and its edge length.

const penroseRule = {
  lambda: PHI,
  seed(W, H) {
    // The classic "sun": ten thin halves around the origin, alternately
    // mirrored so neighbouring halves pair across their BC sides.
    const R = Math.hypot(W / 2, H / 2) * 1.05
    const tiles = []
    for (let i = 0; i < 10; i++) {
      let b = [R * Math.cos((2 * i - 1) * Math.PI / 10), R * Math.sin((2 * i - 1) * Math.PI / 10)]
      let c = [R * Math.cos((2 * i + 1) * Math.PI / 10), R * Math.sin((2 * i + 1) * Math.PI / 10)]
      if (i % 2 === 0) [b, c] = [c, b]
      tiles.push({ kind: 'thin', a: [0, 0], b, c, level: 0 })
    }
    return tiles
  },
  split(t) {
    const L = t.level + 1
    if (t.kind === 'thin') {
      const p = lerp(t.a, t.b, 1 / PHI)
      return [
        { kind: 'thin',  a: t.c, b: p,   c: t.b, level: L },
        { kind: 'thick', a: p,   b: t.c, c: t.a, level: L },
      ]
    }
    const q = lerp(t.b, t.a, 1 / PHI)
    const r = lerp(t.b, t.c, 1 / PHI)
    return [
      { kind: 'thick', a: r, b: t.c, c: t.a, level: L },
      { kind: 'thick', a: q, b: r,   c: t.b, level: L },
      { kind: 'thin',  a: r, b: q,   c: t.a, level: L },
    ]
  },
  decisionPoint: t => mid(t.b, t.c),
  outline: t => [t.a, t.b, t.c],
  edge: t => dist(t.a, t.b), // legs AB = AC are the rhomb's sides
}

const squareRule = {
  lambda: 2,
  seed(W, H) {
    const e = Math.min(W, H) / 3
    const nx = Math.ceil(W / 2 / e) + 1, ny = Math.ceil(H / 2 / e) + 1
    const tiles = []
    for (let i = -nx; i < nx; i++) {
      for (let j = -ny; j < ny; j++) {
        const x = i * e, y = j * e
        tiles.push({ kind: 'square', pts: [[x, y], [x + e, y], [x + e, y + e], [x, y + e]], level: 0 })
      }
    }
    return tiles
  },
  split(t) {
    const [p0, p1, p2, p3] = t.pts
    const m01 = mid(p0, p1), m12 = mid(p1, p2), m23 = mid(p2, p3), m30 = mid(p3, p0), c = mid(p0, p2)
    const L = t.level + 1
    return [
      [p0, m01, c, m30], [m01, p1, m12, c], [c, m12, p2, m23], [m30, c, m23, p3],
    ].map(pts => ({ kind: 'square', pts, level: L }))
  },
  decisionPoint: t => centroid(t.pts),
  outline: t => t.pts,
  edge: t => dist(t.pts[0], t.pts[1]),
}

const triangleRule = {
  lambda: 2,
  seed(W, H) {
    // Triangular lattice with a vertex at the origin.
    const e = Math.min(W, H) / 3
    const h = e * Math.sqrt(3) / 2
    const ny = Math.ceil(H / 2 / h) + 1
    const tiles = []
    for (let j = -ny; j < ny; j++) {
      const y0 = j * h, y1 = y0 + h
      const shift = (j & 1) ? e / 2 : 0
      const nx = Math.ceil(W / 2 / e) + 2
      for (let i = -nx; i < nx; i++) {
        const x = i * e + shift
        tiles.push({ kind: 'triangle', pts: [[x, y0], [x + e, y0], [x + e / 2, y1]], level: 0 })
        tiles.push({ kind: 'triangle', pts: [[x + e, y0], [x + 1.5 * e, y1], [x + e / 2, y1]], level: 0 })
      }
    }
    return tiles
  },
  split(t) {
    const [p0, p1, p2] = t.pts
    const a = mid(p0, p1), b = mid(p1, p2), c = mid(p2, p0)
    const L = t.level + 1
    return [[p0, a, c], [a, p1, b], [c, b, p2], [a, b, c]].map(pts => ({ kind: 'triangle', pts, level: L }))
  },
  decisionPoint: t => centroid(t.pts),
  outline: t => t.pts,
  edge: t => dist(t.pts[0], t.pts[1]),
}

const RULES = { penrose: penroseRule, square: squareRule, triangle: triangleRule }

// ── Depth selection ──────────────────────────────────────────────────────────

// Base level: deep enough that the coarsest tiles are about a quarter of the
// smaller canvas side.
function baseLevel(rule, seeds, W, H) {
  const target = Math.min(W, H) / 4
  const e0 = rule.edge(seeds[0])
  return Math.max(0, Math.round(Math.log(e0 / target) / Math.log(rule.lambda)))
}

function makeShouldSplit(mode, base, depth, R, minEdge, rule) {
  return t => {
    if (rule.edge(t) / rule.lambda < minEdge) return false
    if (t.level < base) return true
    if (t.level >= base + depth) return false
    const p = rule.decisionPoint(t)
    const r = Math.min(1, Math.hypot(p[0], p[1]) / R)
    switch (mode) {
      case 'uniform': return true
      case 'centre':  return t.level < base + depth * (1 - r)
      case 'rim':     return t.level < base + depth * r
      case 'random':  return hash01(p, t.level) < 0.5
      default:        return false
    }
  }
}

function outsideCanvas(pts, W, H, margin) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const [x, y] of pts) {
    if (x < minX) minX = x; if (x > maxX) maxX = x
    if (y < minY) minY = y; if (y > maxY) maxY = y
  }
  return maxX < -W / 2 - margin || minX > W / 2 + margin || maxY < -H / 2 - margin || minY > H / 2 + margin
}

// ── Penrose half merging ─────────────────────────────────────────────────────

const pkey = p => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`
const ekey = (p, q) => { const a = pkey(p), b = pkey(q); return a < b ? `${a}|${b}` : `${b}|${a}` }

// Two halves of the same kind and level that share their BC side form a
// rhomb [A, B, A', C]. Halves whose partner is at another depth (or off the
// canvas) stay as triangles.
function mergePenroseHalves(tiles) {
  const byBC = new Map()
  for (const t of tiles) {
    const k = `${t.kind}|${t.level}|${ekey(t.b, t.c)}`
    const list = byBC.get(k)
    if (list) list.push(t); else byBC.set(k, [t])
  }
  const shapes = []
  for (const list of byBC.values()) {
    if (list.length === 2) {
      const [t, u] = list
      shapes.push([[t.a, t.b, u.a, t.c], { sub: true, kind: t.kind, level: t.level }])
    } else {
      for (const t of list) shapes.push([[t.a, t.b, t.c], { sub: true, kind: `${t.kind}Half`, level: t.level }])
    }
  }
  return shapes
}

// ── Conforming pass ──────────────────────────────────────────────────────────

/**
 * Inserts every vertex that lies strictly inside another tile's edge into that
 * tile's outline, so the tiling becomes combinatorially edge-to-edge. Returns
 * new shapes; meta is kept and `conformed: true` is set on tiles that gained
 * flat corners.
 */
export function conformTiling(shapes) {
  if (shapes.length === 0) return shapes
  // Unique vertices, bucketed on a grid sized to the median edge length.
  const lens = []
  for (const [v] of shapes) lens.push(dist(v[0], v[1]))
  lens.sort((a, b) => a - b)
  const cell = Math.max(1e-6, lens[lens.length >> 1])
  const verts = new Map()
  for (const [v] of shapes) for (const p of v) { const k = pkey(p); if (!verts.has(k)) verts.set(k, p) }
  const grid = new Map()
  for (const p of verts.values()) {
    const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`
    const list = grid.get(k)
    if (list) list.push(p); else grid.set(k, [p])
  }

  return shapes.map(([v, meta]) => {
    const out = []
    let added = false
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length]
      out.push(a)
      const dx = b[0] - a[0], dy = b[1] - a[1]
      const L2 = dx * dx + dy * dy
      const L = Math.sqrt(L2)
      if (L < 1e-9) continue
      const tol = Math.max(1e-4, L * 1e-7)
      const hits = []
      const i0 = Math.floor(Math.min(a[0], b[0]) / cell), i1 = Math.floor(Math.max(a[0], b[0]) / cell)
      const j0 = Math.floor(Math.min(a[1], b[1]) / cell), j1 = Math.floor(Math.max(a[1], b[1]) / cell)
      for (let gi = i0; gi <= i1; gi++) {
        for (let gj = j0; gj <= j1; gj++) {
          const list = grid.get(`${gi},${gj}`)
          if (!list) continue
          for (const p of list) {
            const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2
            if (t * L < tol || (1 - t) * L < tol) continue
            const off = Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / L
            if (off > tol) continue
            // Snap onto the edge so the new corner is exactly flat.
            hits.push([t, [a[0] + dx * t, a[1] + dy * t]])
          }
        }
      }
      if (hits.length) {
        hits.sort((h1, h2) => h1[0] - h2[0])
        for (const [, p] of hits) out.push(p)
        added = true
      }
    }
    return added ? [out, { ...meta, conformed: true }] : [v, meta]
  })
}

// ── Entry point ──────────────────────────────────────────────────────────────

/**
 * Generate a subdivision tiling for a W × H canvas centred on the origin.
 * `config` is `sub-<rule>-<mode>`; `depth` is the number of extra levels the
 * mode may add on top of the base level (0–4).
 */
export function generateSubdivision(W, H, config = 'sub-penrose-centre', depth = 2) {
  const [, ruleName = 'penrose', mode = 'centre'] = config.split('-')
  const rule = RULES[ruleName] ?? penroseRule
  const seeds = rule.seed(W, H)
  const base = baseLevel(rule, seeds, W, H)
  const R = Math.hypot(W / 2, H / 2)
  const minEdge = Math.max(3, Math.min(W, H) / 120)
  const shouldSplit = makeShouldSplit(mode, base, Math.max(0, depth), R, minEdge, rule)
  const margin = Math.min(W, H) * 0.05

  const leaves = []
  const stack = [...seeds]
  while (stack.length) {
    const t = stack.pop()
    if (outsideCanvas(rule.outline(t), W, H, margin)) continue
    if (shouldSplit(t)) stack.push(...rule.split(t))
    else leaves.push(t)
  }

  const shapes = ruleName === 'penrose'
    ? mergePenroseHalves(leaves)
    : leaves.map(t => [t.pts, { sub: true, kind: t.kind, level: t.level }])
  return conformTiling(shapes)
}
