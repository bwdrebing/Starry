// Holly & berries — a tile-set motif for the Penrose P3 rhomb tiling, in the
// spirit of Arts & Crafts art tile (flat matte glazes, a raised dark outline
// around every colour field, earthy palette).
//
// Every rhombus carries its own design, and the designs join seamlessly across
// tile edges, exactly like a physical tile set.  The decoration is a variant
// of Penrose's matching-rule arcs, driven by the de Bruijn vertex index that
// generateMultigrid() records per vertex (meta.vindex).
//
// ── Why the curves always join ──────────────────────────────────────────────
// Around every rhombus the vertex indices run s, s+1, s+2, s+1 (s mod 5 is 0
// or 1), so each edge joins a vertex of class c to one of class c+1 and is
// "directed" by the index.  If a curve crosses each edge of class (c, c+1) at
// distance f(c)·L from its class-c end — a rule that depends only on the edge,
// never on the tile — then both tiles sharing an edge put the crossing at the
// same point.  Every curve here is a circular arc centred on a tile corner, so
// at an edge it is perpendicular to that edge: the join is tangent-continuous
// as well as continuous.
//
// Two curve families:
//
//   Vines   — arcs around the two middle-index corners of each tile (obtuse
//             corners of thick rhombs, acute corners of thin ones).  A middle
//             corner of class c is the upper end of one edge and the lower end
//             of the other, so its radius must satisfy r = f(c) = 1 − f(c−1).
//             With f(1) = v and f(0) = f(2) = 1 − v the arcs have radius v in
//             tiles with s ≡ 0 and 1 − v in tiles with s ≡ 1.  For v in
//             (0.412, 0.5] the two arcs in a thick rhomb never touch.
//
//   Wreaths — arcs of radius w around corners of class 0 and class 3.  Those
//             corners are extreme (lowest or highest index) in *every* tile
//             that meets there, so the arcs close into a full ring around each
//             such vertex: a holly wreath, with a berry cluster at its centre.
//
// The display list is built once per (shapes, options) and rendered through
// Path2D on canvas, or serialised straight into SVG for export.

const TAU = Math.PI * 2

export const HOLLY_PALETTES = {
  cream: {
    label: 'Cream',
    ground: { a: '#e8dcc0', b: '#d6c79e', c: '#c9b98a', d: '#b9a46e' },
    grout: '#a8957000', groutLine: 'rgba(92,72,44,0.35)',
    outline: '#2b2118',
    stem: '#6a4e2e',
    leaf: ['#3f5d36', '#4f6e3f', '#5a7a43'], vein: '#a9b585',
    berry: '#9e2b29', berryHi: 'rgba(255,238,214,0.85)',
    ring: '#7a6a3a',
  },
  sage: {
    label: 'Sage',
    ground: { a: '#c9c39a', b: '#a9b48c', c: '#93a079', d: '#d8c792' },
    groutLine: 'rgba(48,46,30,0.35)',
    outline: '#241e15',
    stem: '#5a4127',
    leaf: ['#2f4a2e', '#3c5a35', '#46663b'], vein: '#c7cfa2',
    berry: '#a52f27', berryHi: 'rgba(255,236,210,0.85)',
    ring: '#5a4127',
  },
  midnight: {
    label: 'Midnight',
    ground: { a: '#2f4054', b: '#3b4c5c', c: '#47566a', d: '#283646' },
    groutLine: 'rgba(10,14,20,0.55)',
    outline: '#141312',
    stem: '#8a6a40',
    leaf: ['#5f8250', '#6c8f58', '#7b9c62'], vein: '#c9d3a5',
    berry: '#c0413a', berryHi: 'rgba(255,236,210,0.9)',
    ring: '#8a6a40',
  },
}

const mod5 = n => ((n % 5) + 5) % 5

// Deterministic per-tile jitter in [0, 1) from a centroid.
function hash01(x, y) {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return s - Math.floor(s)
}

const f = n => n.toFixed(2)

// Shift a #rrggbb colour's lightness by `amt` (−1…1).
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16)
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  const t = amt < 0 ? 0 : 255, p = Math.abs(amt)
  r = Math.round((t - r) * p + r); g = Math.round((t - g) * p + g); b = Math.round((t - b) * p + b)
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)
}

// Arc around `c` from the direction of `p` to the direction of `q`, through
// the tile interior (the corner angle is always < π).
function cornerArc(c, p, q, r) {
  const a1 = Math.atan2(p[1] - c[1], p[0] - c[0])
  let d = Math.atan2(q[1] - c[1], q[0] - c[0]) - a1
  while (d > Math.PI) d -= TAU
  while (d <= -Math.PI) d += TAU
  return { c, r, a1, d }
}

const arcPoint = (arc, t) => {
  const a = arc.a1 + arc.d * t
  return [arc.c[0] + arc.r * Math.cos(a), arc.c[1] + arc.r * Math.sin(a)]
}

function arcPath(arc) {
  const [x1, y1] = arcPoint(arc, 0)
  const [x2, y2] = arcPoint(arc, 1)
  return `M${f(x1)} ${f(y1)}A${f(arc.r)} ${f(arc.r)} 0 0 ${arc.d > 0 ? 1 : 0} ${f(x2)} ${f(y2)}`
}

// A spiky holly leaf.  Base at `base`, pointing along unit `dir`, length `len`.
// Returns { outline, vein } SVG path strings.
function leafPaths(base, dir, len, width) {
  const [bx, by] = base
  const ux = dir[0], uy = dir[1]
  const nx = -uy, ny = ux
  const P = (s, w) => [bx + ux * s * len + nx * w * width, by + uy * s * len + ny * w * width]
  const SPIKES = 3
  // Half-width envelope: a lens, fattest just behind the middle.
  const env = s => Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.04)), 0.75) * 0.5
  // Spike tips sit on the envelope, leaning a little toward the leaf tip.
  const tips = []
  for (let k = 1; k <= SPIKES; k++) {
    const s = 0.12 + (k - 0.25) * (0.80 / SPIKES)
    tips.push(s)
  }
  const side = sign => {
    let d = ''
    let prev = 0.02
    for (const s of tips) {
      const mid = (prev + s) / 2
      // Scallop between spikes: pulled in toward the midrib.
      const [cx, cy] = P(mid - 0.02, sign * env(mid) * 0.45)
      const [tx, ty] = P(s + 0.03, sign * env(s) * 1.18)
      d += `Q${f(cx)} ${f(cy)} ${f(tx)} ${f(ty)}`
      prev = s
    }
    const mid = (prev + 1) / 2
    const [cx, cy] = P(mid, sign * env(mid) * 0.5)
    const [tx, ty] = P(1.04, 0)
    d += `Q${f(cx)} ${f(cy)} ${f(tx)} ${f(ty)}`
    return d
  }
  const [x0, y0] = P(0, 0)
  const top = side(1)
  // Second side runs tip → base: rebuild it reversed by mirroring the path
  // construction from the tip back down.
  let bottom = ''
  {
    const pts = [0.02, ...tips, 1.04]
    for (let i = pts.length - 1; i > 0; i--) {
      const s0 = pts[i], s1 = pts[i - 1]
      const mid = (s0 + s1) / 2
      const isLast = i === pts.length - 1
      const [cx, cy] = P(isLast ? mid : mid - 0.02, -env(mid) * (isLast ? 0.5 : 0.45))
      const [tx, ty] = i - 1 === 0 ? P(0, 0) : P(s1 + 0.03, -env(s1) * 1.18)
      bottom += `Q${f(cx)} ${f(cy)} ${f(tx)} ${f(ty)}`
    }
  }
  const outline = `M${f(x0)} ${f(y0)}${top}${bottom}Z`
  const [vx1, vy1] = P(0.0, 0)
  const [vc1, vc2] = P(0.5, 0.06)
  const [vx2, vy2] = P(0.86, 0)
  const vein = `M${f(vx1)} ${f(vy1)}Q${f(vc1)} ${f(vc2)} ${f(vx2)} ${f(vy2)}`
  return { outline, vein }
}

const circlePath = (x, y, r) =>
  `M${f(x + r)} ${f(y)}A${f(r)} ${f(r)} 0 1 1 ${f(x - r)} ${f(y)}A${f(r)} ${f(r)} 0 1 1 ${f(x + r)} ${f(y)}Z`

function berryCluster(out, cx, cy, rot, br, n) {
  // n berries packed around (cx, cy); a single highlight dot on each.
  const items = []
  if (n === 1) items.push([cx, cy])
  else {
    const R = br * (n === 2 ? 1.0 : n === 3 ? 1.16 : 1.45)
    for (let k = 0; k < n; k++) {
      const a = rot + k * TAU / n
      items.push([cx + R * Math.cos(a), cy + R * Math.sin(a)])
    }
  }
  for (const [x, y] of items) {
    out.berries.push(circlePath(x, y, br))
    out.highlights.push(circlePath(x - br * 0.35, y - br * 0.35, br * 0.24))
  }
}

// Penrose P3 display list.
//   vine     — v, the vine crossing fraction (see header)
//   wreath   — w, wreath ring radius as a fraction of edge length
//   berries  — berry count per wreath cluster (0 = none)
export function buildHolly(shapes, opts = {}) {
  return shapes[0]?.[1]?.vindex ? buildPenroseHolly(shapes, opts) : buildPolygonHolly(shapes, opts)
}

function buildPenroseHolly(shapes, { vine = 0.46, wreath = 0.27, berries = 3 } = {}) {
  const out = {
    tiles: [],      // { d, fill }
    edges: [],      // grout lines (one path)
    vines: [],      // stem arcs
    rings: [],      // wreath arcs
    leaves: [],     // { d, fill }
    veins: [],
    berries: [],
    highlights: [],
  }
  const centres = new Map()
  // Rosette centres: vertices of class 1 / 2, keyed by position, counting the
  // leaves that radiate from them.  Where two or more meet, a berry cluster
  // sits at the centre.
  const rosettes = new Map()
  const radiate = c => {
    const key = `${Math.round(c[0] * 10)},${Math.round(c[1] * 10)}`
    const r = rosettes.get(key)
    if (r) r.n++
    else rosettes.set(key, { c, n: 1 })
  }
  let edgeD = ''
  let L = 0

  for (const [pts, meta] of shapes) {
    if (!pts || pts.length !== 4 || !meta?.vindex) continue
    const idx = meta.vindex
    const s = Math.min(...idx)
    const sClass = mod5(s)
    const thick = meta.diff === 1
    const cx = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4
    const cy = (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) / 4
    L = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1])
    const jit = hash01(cx, cy)

    let d = `M${f(pts[0][0])} ${f(pts[0][1])}`
    for (let i = 1; i < 4; i++) d += `L${f(pts[i][0])} ${f(pts[i][1])}`
    d += 'Z'
    out.tiles.push({ d, ground: thick ? 'a' : 'b', jit })
    edgeD += d

    // Vine radius: v in s≡0 tiles, 1 − v in s≡1 tiles.
    const rv = (sClass === 0 ? vine : 1 - vine) * L

    for (let i = 0; i < 4; i++) {
      const c = pts[i], p = pts[(i + 3) % 4], q = pts[(i + 1) % 4]
      const rel = idx[i] - s
      const cls = mod5(idx[i])

      if (rel === 1) {
        // ── Vine arc around a middle corner, with a holly sprig on it ──
        const arc = cornerArc(c, p, q, rv)
        out.vines.push(arcPath(arc))
        const span = Math.abs(arc.d) * rv
        const mid = arcPoint(arc, 0.5)
        // Outward normal at the arc midpoint (away from the corner).
        const am = arc.a1 + arc.d * 0.5
        const nOut = [Math.cos(am), Math.sin(am)]
        const sgn = Math.sign(arc.d)
        const tan = [-Math.sin(am) * sgn, Math.cos(am) * sgn]
        if (thick) {
          // Obtuse corner: a pair of leaves spreading from the sprig along the
          // vine, mirror-symmetric about the tile's short diagonal.
          const len = Math.min(span * 0.46, 0.4 * L)
          for (const dirSign of [1, -1]) {
            const ang = 0.55
            const dx = tan[0] * dirSign * Math.cos(ang) + nOut[0] * Math.sin(ang)
            const dy = tan[1] * dirSign * Math.cos(ang) + nOut[1] * Math.sin(ang)
            const lp = leafPaths(mid, [dx, dy], len, len * 0.62)
            out.leaves.push({ d: lp.outline, shade: (jit + (dirSign > 0 ? 0 : 0.5)) % 1 })
            out.veins.push(lp.vein)
          }
          if (berries > 0) berryCluster(out, mid[0] - nOut[0] * 0.02 * L, mid[1] - nOut[1] * 0.02 * L, am, 0.055 * L, 2)
          // Inside the vine, a leaf along the corner's bisector.  Where a
          // vertex is ringed by vines these form a rosette within the loop.
          const ilen = Math.min(rv - 0.14 * L, 0.34 * L)
          const lp = leafPaths(arcPoint({ ...arc, r: 0.06 * L }, 0.5), nOut, ilen, ilen * 0.52)
          out.leaves.push({ d: lp.outline, shade: (jit + 0.33) % 1 })
          out.veins.push(lp.vein)
          radiate(c)
        } else {
          // Acute corner of a thin rhomb: a single berry on the vine.
          if (berries > 0) berryCluster(out, mid[0], mid[1], 0, 0.05 * L, 1)
        }
      } else if (cls === 1 || cls === 2) {
        // ── Free corner (extreme but not a wreath class) ──
        // Thick rhombs carry a holly leaf along the long diagonal; five of
        // them meet at a star vertex as a rosette.  The vines in this tile
        // never come within 0.05 L of that diagonal, so the leaf is sized to
        // the space left near the corner.
        if (thick) {
          radiate(c)
          const ox = pts[(i + 2) % 4][0] - c[0], oy = pts[(i + 2) % 4][1] - c[1]
          const dl = Math.hypot(ox, oy)
          const len = 0.5 * L
          const base = [c[0] + ox / dl * 0.07 * L, c[1] + oy / dl * 0.07 * L]
          const lp = leafPaths(base, [ox / dl, oy / dl], len, len * 0.5)
          out.leaves.push({ d: lp.outline, shade: jit })
          out.veins.push(lp.vein)
        }
      } else if (cls === 0 || cls === 3) {
        // ── Wreath arc: closes into a full ring around this vertex ──
        const rw = wreath * L
        const arc = cornerArc(c, p, q, rw)
        out.rings.push(arcPath(arc))
        // Leaves run clockwise around the ring (a global orientation, so they
        // agree from tile to tile), tilted slightly outward.
        const nLeaves = Math.max(1, Math.round(Math.abs(arc.d) / (TAU / 5)))
        const len = Math.min(0.4 * L, Math.abs(arc.d) * rw / nLeaves * 1.3)
        for (let k = 0; k < nLeaves; k++) {
          const t = arc.d > 0 ? (k + 0.12) / nLeaves : 1 - (k + 0.12) / nLeaves
          const a = arc.a1 + arc.d * t
          const base = [c[0] + rw * Math.cos(a), c[1] + rw * Math.sin(a)]
          const tilt = 0.32
          // Clockwise on screen (y down) = increasing angle.
          const tx = -Math.sin(a), ty = Math.cos(a)
          const ox = Math.cos(a), oy = Math.sin(a)
          const dir = [tx * Math.cos(tilt) + ox * Math.sin(tilt), ty * Math.cos(tilt) + oy * Math.sin(tilt)]
          const lp = leafPaths(base, dir, len, len * 0.6)
          out.leaves.push({ d: lp.outline, shade: hash01(base[0], base[1]) })
          out.veins.push(lp.vein)
        }
        const key = `${Math.round(c[0] * 10)},${Math.round(c[1] * 10)}`
        if (!centres.has(key)) centres.set(key, c)
      }
    }
  }

  if (berries > 0) {
    for (const c of centres.values()) {
      berryCluster(out, c[0], c[1], hash01(c[0], c[1]) * TAU, 0.075 * L, berries)
    }
    for (const { c, n } of rosettes.values()) {
      if (n >= 2) berryCluster(out, c[0], c[1], hash01(c[0], c[1]) * TAU, 0.065 * L, Math.min(berries, 3))
    }
  }
  out.edges = edgeD
  out.L = L
  return out
}

// ── Regular-polygon tilings ──────────────────────────────────────────────────
//
// For edge-to-edge tilings by regular polygons (all edges length L) the rule
// is simpler: every vine crosses every edge at its midpoint, perpendicular to
// it.  Then *any* choice of vines inside a tile joins its neighbours, so each
// polygon is free to pick a design that suits its size.
//
// Within an n-gon, the midpoint of edge i is joined to those of edges i ± k
// by a circular arc centred where the two edge lines meet: the centre lies on
// both edge lines, so the arc meets each edge at a right angle.  k = 1 gives
// arcs around the corners (radius L/2); large polygons use k = round(n/4), a
// curved star that leaves a big open medallion in the middle.
//
// Leaf size then follows the space available: each leaf is sized to the
// distance along its ray to the nearest vine, so octagons and dodecagons get
// a large central rosette, hexagons a medium one, squares and triangles small
// sprigs or a single berry.  Leaves along each corner's bisector meet at the
// tiling's vertices as small rosettes, with berries at their centre.

function lineIntersect(p1, d1, p2, d2) {
  const den = d1[0] * d2[1] - d1[1] * d2[0]
  if (Math.abs(den) < 1e-9) return null
  const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den
  return [p1[0] + d1[0] * t, p1[1] + d1[1] * t]
}

// Distance along the ray (o, unit u) to the first point on any arc.
function rayToArcs(o, u, arcs) {
  let best = Infinity
  for (const a of arcs) {
    const fx = o[0] - a.c[0], fy = o[1] - a.c[1]
    const b = fx * u[0] + fy * u[1]
    const disc = b * b - (fx * fx + fy * fy - a.r * a.r)
    if (disc < 0) continue
    const sq = Math.sqrt(disc)
    for (const t of [-b - sq, -b + sq]) {
      if (t <= 1e-6 || t >= best) continue
      const ang = Math.atan2(fy + u[1] * t, fx + u[0] * t)
      let rel = (ang - a.a1) * Math.sign(a.d)
      rel = ((rel % TAU) + TAU) % TAU
      if (rel <= Math.abs(a.d) + 1e-9) best = t
    }
  }
  return best
}

const ptKey = p => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`

function groundFor(n) {
  return n >= 8 ? 'a' : n === 6 ? 'c' : n === 4 ? 'b' : 'd'
}

function buildPolygonHolly(shapes, { leafScale = 1, berries = 3 } = {}) {
  const out = { tiles: [], edges: '', vines: [], rings: [], leaves: [], veins: [], berries: [], highlights: [] }
  const vertexLeaves = new Map()   // vertex key → { c, n, size }
  let edgeD = ''
  let Lsum = 0, Lcount = 0

  for (const [raw, meta] of shapes) {
    if (!raw || raw.length < 3 || meta?.girih || meta?.multigrid) continue
    const n = raw.length
    // Work clockwise-agnostic: everything below is computed from geometry.
    const pts = raw
    const cx = pts.reduce((a, p) => a + p[0], 0) / n
    const cy = pts.reduce((a, p) => a + p[1], 0) / n
    const ctr = [cx, cy]
    const L = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1])
    Lsum += L; Lcount++
    const jit = hash01(cx, cy)

    let d = `M${f(pts[0][0])} ${f(pts[0][1])}`
    for (let i = 1; i < n; i++) d += `L${f(pts[i][0])} ${f(pts[i][1])}`
    d += 'Z'
    out.tiles.push({ d, ground: groundFor(n), jit })
    edgeD += d

    // Edge i runs pts[i] → pts[i+1].
    const mids = [], dirs = []
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n]
      mids.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
      dirs.push([(b[0] - a[0]) / L, (b[1] - a[1]) / L])
    }

    // ── Vines ──
    const k = n >= 12 ? Math.round(n / 4) : 1
    const arcs = []
    for (let i = 0; i < n; i++) {
      const j = (i + k) % n
      const P = lineIntersect(mids[i], dirs[i], mids[j], dirs[j])
      if (!P) continue
      const r = Math.hypot(mids[i][0] - P[0], mids[i][1] - P[1])
      // Minor arc from M_i to M_j: it bows away from P, into the tile.
      const arc = cornerArc(P, mids[i], mids[j], r)
      arcs.push(arc)
      out.vines.push(arcPath(arc))
    }

    // ── Central medallion ──
    // Free radius: how far the centre is from the nearest vine.
    let free = Infinity
    for (const a of arcs) free = Math.min(free, Math.hypot(a.c[0] - cx, a.c[1] - cy) - a.r)
    const big = free > 0.3 * L
    const br = Math.min(0.14 * L, Math.max(0.045 * L, free * 0.16))
    if (big) {
      // n leaves radiating from the centre toward the gaps between vines,
      // alternating large and small on polygons with eight or more sides.
      const nLeaf = n
      const phase = Math.atan2(mids[0][1] - cy, mids[0][0] - cx) + Math.PI / n
      for (let i = 0; i < nLeaf; i++) {
        const a = phase + i * TAU / nLeaf
        const u = [Math.cos(a), Math.sin(a)]
        const reach = rayToArcs(ctr, u, arcs)
        const alt = n >= 8 && i % 2 === 1 ? 0.62 : 1
        const start = br * (berries > 1 ? 1.6 : 0.9)
        const len = Math.min((reach - start) * 1.08, 0.95 * L) * alt * leafScale
        if (len < 0.12 * L) continue
        const lp = leafPaths([cx + u[0] * start, cy + u[1] * start], u, len, len * (alt < 1 ? 0.5 : 0.46))
        out.leaves.push({ d: lp.outline, shade: (jit + i * 0.37) % 1 })
        out.veins.push(lp.vein)
      }
      // A second, inner ring of small leaves between the big ones on the
      // largest tiles, so sizes step down toward the berries.
      if (n >= 12) {
        for (let i = 0; i < nLeaf; i += 2) {
          const a = phase + (i + 0.5) * TAU / nLeaf
          const u = [Math.cos(a), Math.sin(a)]
          const start = br * 1.5
          const len = Math.min(free * 0.55, 0.45 * L) * leafScale
          const lp = leafPaths([cx + u[0] * start, cy + u[1] * start], u, len, len * 0.5)
          out.leaves.push({ d: lp.outline, shade: (jit + i * 0.21 + 0.5) % 1 })
          out.veins.push(lp.vein)
        }
      }
    }
    if (berries > 0) {
      const nb = big ? berries : 1
      berryCluster(out, cx, cy, jit * TAU, big ? br : Math.min(br, Math.max(0.04 * L, free * 0.6)), nb)
    }

    // ── Corner leaves ──
    // Along each corner's bisector, sized to the space before the nearest
    // vine.  They meet at the tiling's vertices as rosettes.
    for (let i = 0; i < n; i++) {
      const V = pts[i]
      const ux = cx - V[0], uy = cy - V[1]
      const ul = Math.hypot(ux, uy)
      const u = [ux / ul, uy / ul]
      const reach = rayToArcs(V, u, arcs)
      const start = 0.06 * L
      const len = Math.min((reach - start) * 0.82, 0.5 * L) * leafScale
      if (!(len > 0.14 * L)) continue
      const lp = leafPaths([V[0] + u[0] * start, V[1] + u[1] * start], u, len, len * 0.5)
      out.leaves.push({ d: lp.outline, shade: hash01(V[0] + cx, V[1] + cy) })
      out.veins.push(lp.vein)
      const key = ptKey(V)
      const e = vertexLeaves.get(key)
      if (e) e.n++
      else vertexLeaves.set(key, { c: V, n: 1 })
    }
  }

  const L = Lcount ? Lsum / Lcount : 1
  if (berries > 0) {
    for (const { c, n } of vertexLeaves.values()) {
      if (n >= 2) berryCluster(out, c[0], c[1], hash01(c[0], c[1]) * TAU, 0.06 * L, Math.min(berries, 3))
    }
    // Small berries where the vines fork at each edge midpoint.
    const seen = new Set()
    for (const [raw, meta] of shapes) {
      if (!raw || raw.length < 3 || meta?.girih || meta?.multigrid) continue
      for (let i = 0; i < raw.length; i++) {
        const a = raw[i], b = raw[(i + 1) % raw.length]
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        const key = ptKey(m)
        if (seen.has(key)) continue
        seen.add(key)
        berryCluster(out, m[0], m[1], 0, 0.045 * L, 1)
      }
    }
  }
  out.edges = edgeD
  out.L = L
  return out
}

// ── Rendering ────────────────────────────────────────────────────────────────

function groundColour(pal, tile) {
  const base = pal.ground[tile.ground] ?? pal.ground.a
  return shade(base, (tile.jit - 0.5) * 0.06)
}

function leafColour(pal, s) {
  return pal.leaf[Math.floor(s * pal.leaf.length) % pal.leaf.length]
}

// Strokes are given in units of the tile edge length L.
const W = { outline: 0.028, stem: 0.07, ring: 0.05, grout: 0.035, vein: 0.018 }

let cache = null

function getPathCache(list) {
  if (cache?.list === list) return cache
  const P = d => new Path2D(d)
  cache = {
    list,
    tiles: list.tiles.map(t => ({ ...t, p: P(t.d) })),
    edges: P(list.edges),
    vines: P(list.vines.join('')),
    rings: P(list.rings.join('')),
    leaves: list.leaves.map(l => ({ ...l, p: P(l.d) })),
    veins: P(list.veins.join('')),
    berries: P(list.berries.join('')),
    highlights: P(list.highlights.join('')),
  }
  return cache
}

export function drawHolly(ctx, list, paletteKey = 'cream') {
  const pal = HOLLY_PALETTES[paletteKey] ?? HOLLY_PALETTES.cream
  const c = getPathCache(list)
  const L = list.L || 1
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  // Ground glaze, one flat colour per tile with a little kiln variation.
  for (const t of c.tiles) {
    ctx.fillStyle = groundColour(pal, t)
    ctx.fill(t.p)
  }
  // Grout between tiles.
  ctx.strokeStyle = pal.groutLine
  ctx.lineWidth = W.grout * L
  ctx.stroke(c.edges)

  // Vines and wreath rings: raised dark outline, then the glaze inside it.
  ctx.strokeStyle = pal.outline
  ctx.lineWidth = (W.stem + 2 * W.outline) * L
  ctx.stroke(c.vines)
  ctx.lineWidth = (W.ring + 2 * W.outline) * L
  ctx.stroke(c.rings)
  ctx.strokeStyle = pal.stem
  ctx.lineWidth = W.stem * L
  ctx.stroke(c.vines)
  ctx.strokeStyle = pal.ring
  ctx.lineWidth = W.ring * L
  ctx.stroke(c.rings)

  // Leaves.
  ctx.lineWidth = W.outline * L
  ctx.strokeStyle = pal.outline
  for (const l of c.leaves) {
    ctx.fillStyle = leafColour(pal, l.shade)
    ctx.fill(l.p)
    ctx.stroke(l.p)
  }
  ctx.strokeStyle = pal.vein
  ctx.lineWidth = W.vein * L
  ctx.stroke(c.veins)

  // Berries.
  ctx.fillStyle = pal.berry
  ctx.fill(c.berries)
  ctx.strokeStyle = pal.outline
  ctx.lineWidth = W.outline * L
  ctx.stroke(c.berries)
  ctx.fillStyle = pal.berryHi
  ctx.fill(c.highlights)

  ctx.restore()
}

// Serialise the display list as SVG elements (inside an already-transformed <g>).
export function hollySVG(list, paletteKey = 'cream') {
  const pal = HOLLY_PALETTES[paletteKey] ?? HOLLY_PALETTES.cream
  const L = list.L || 1
  const sw = k => f(W[k] * L)
  const lines = []
  lines.push('  <g id="ground" stroke="none">')
  for (const t of list.tiles) lines.push(`    <path d="${t.d}" fill="${groundColour(pal, t)}"/>`)
  lines.push('  </g>')
  lines.push(`  <path id="grout" d="${list.edges}" fill="none" stroke="${pal.groutLine}" stroke-width="${sw('grout')}"/>`)
  const vines = list.vines.join('')
  const rings = list.rings.join('')
  lines.push(`  <g id="stems" fill="none" stroke-linecap="round">`)
  lines.push(`    <path d="${vines}" stroke="${pal.outline}" stroke-width="${f((W.stem + 2 * W.outline) * L)}"/>`)
  lines.push(`    <path d="${rings}" stroke="${pal.outline}" stroke-width="${f((W.ring + 2 * W.outline) * L)}"/>`)
  lines.push(`    <path d="${vines}" stroke="${pal.stem}" stroke-width="${sw('stem')}"/>`)
  lines.push(`    <path d="${rings}" stroke="${pal.ring}" stroke-width="${sw('ring')}"/>`)
  lines.push('  </g>')
  lines.push(`  <g id="leaves" stroke="${pal.outline}" stroke-width="${sw('outline')}" stroke-linejoin="round">`)
  for (const l of list.leaves) lines.push(`    <path d="${l.d}" fill="${leafColour(pal, l.shade)}"/>`)
  lines.push('  </g>')
  lines.push(`  <path id="veins" d="${list.veins.join('')}" fill="none" stroke="${pal.vein}" stroke-width="${sw('vein')}" stroke-linecap="round"/>`)
  lines.push(`  <path id="berries" d="${list.berries.join('')}" fill="${pal.berry}" stroke="${pal.outline}" stroke-width="${sw('outline')}"/>`)
  lines.push(`  <path id="highlights" d="${list.highlights.join('')}" fill="${pal.berryHi}"/>`)
  return lines.join('\n')
}
