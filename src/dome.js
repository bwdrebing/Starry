// Dome projection: lifts a flat tiling and its motif onto a dome and draws it
// in 3D, like the elevation of a muqarnas vault drawn from its plan.
//
// The flat pattern is the plan (its vertical projection). Every point of it
// gets a height:
//
//   base   the dome's profile at that point. Tiers (default): every tile sits
//          at one height, set by its ring, so the central tile is highest,
//          its neighbours a step lower and so on, with vertical walls where
//          rings meet. Smooth: the profile at each point, one continuous
//          shell.
//   cell   each tile bulges into its own small dome, zero on its outline, so
//          the vault reads as a dome made of small domes.
//
// The rings are a breadth-first walk over shared edges from the central
// tiles (those nearest the dome's centre; several when the centre is a
// vertex, e.g. the Penrose sun). A ring's height is the profile at the
// ring's mean radius.
//
// The scene is drawn with an orthographic camera and the painter's
// algorithm: tile surfaces are cut into small quads, walls into strips, the
// motif into short pieces, all sorted far to near. Lines are pulled a little
// towards the camera so they sit on their own surface.
//
// Coordinates: plan (x, y) as on the canvas (y down), height z up. Output is
// in the same world units as the plan, centred on the origin.

import { signedArea, centroid } from './geom/index.js'

const DEG = Math.PI / 180

export const DOME_DEFAULTS = {
  size: 0.9,          // dome radius as a fraction of the patch inradius
  height: 0.9,        // dome height / radius
  point: 0.25,        // 0 = round dome; more = pointed (two-centred) profile
  tiers: 'smooth',    // 'smooth' | 'rings'
  cell: 0.25,         // cell bulge (fraction of the tile's size); < 0 dents
  tilt: 35 * DEG,     // 0 = straight up / down, 90° = side elevation
  turn: 0,            // rotation about the vertical axis
  look: 'inside',     // 'inside' (ceiling, from below) | 'outside'
  slice: false,       // keep only the far half (a section)
  mesh: 3,            // quad rings per tile
}

// Dome profile: height at radius u (0 centre, 1 rim) for a round (c = 0) or
// pointed (c > 0) dome, 1 at the centre. A pointed dome is two arcs whose
// centres sit c beyond the axis, as in a Persian two-centred arch.
export function domeProfile(u, c = 0) {
  if (u >= 1) return 0
  const R = 1 + c
  return Math.sqrt(Math.max(0, R * R - (u + c) * (u + c))) / Math.sqrt(R * R - c * c)
}

// Where the ray from c through p leaves polygon v: the boundary distance
// along that direction (Infinity if none). Tiles are star-shaped about their
// vertex centroid (convex tiles, bow ties, unions), which is all the cell
// bulge needs.
function boundaryReach(v, c, dx, dy) {
  let best = Infinity
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length]
    const ex = b[0] - a[0], ey = b[1] - a[1]
    const den = dx * ey - dy * ex
    if (Math.abs(den) < 1e-12) continue
    const ax = a[0] - c[0], ay = a[1] - c[1]
    const t = (ax * ey - ay * ex) / den
    const s = (ax * dy - ay * dx) / den
    if (t > 1e-9 && s >= -1e-9 && s <= 1 + 1e-9 && t < best) best = t
  }
  return best
}

// Which fan triangle (centroid c, edge i) of polygon v the point q lies in:
// { edge, s (0 at c, 1 on the edge), u (along the edge) }.
function fanHit(v, c, q) {
  const dx = q[0] - c[0], dy = q[1] - c[1]
  const d = Math.hypot(dx, dy)
  if (d < 1e-12) return { edge: 0, s: 0, u: 0 }
  let best = null
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length]
    const ex = b[0] - a[0], ey = b[1] - a[1]
    const den = dx * ey - dy * ex
    if (Math.abs(den) < 1e-12) continue
    const ax = a[0] - c[0], ay = a[1] - c[1]
    const t = (ax * ey - ay * ex) / den
    const u = (ax * dy - ay * dx) / den
    if (t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 && (!best || t < best.t)) best = { edge: i, t, u }
  }
  return best && { edge: best.edge, s: Math.min(1, 1 / best.t), u: Math.min(1, Math.max(0, best.u)) }
}

// Plan → tiles kept on the dome, each with its base height and cell height.
// shapes: [[vertices, meta], …]. Returns { tiles, R, H } where each tile is
// { v, meta, c, ring, base, bulge, index }.
export function domeTiles(shapes, edges, inradius, o = {}) {
  const p = { ...DOME_DEFAULTS, ...o }
  const R = Math.max(1e-9, inradius * p.size)
  const kept = []
  const byIndex = new Map()
  shapes.forEach((s, index) => {
    const v = s[0]
    if (!v || v.length < 3) return
    const c = centroid(v)
    if (Math.hypot(c[0], c[1]) > R) return
    const t = { v, meta: s[1], c, index, ring: -1, area: Math.abs(signedArea(v)) }
    kept.push(t)
    byIndex.set(index, t)
  })
  if (!kept.length) return { tiles: [], R, H: R * p.height }

  // Rings: breadth-first over shared edges from the central tiles.
  const nbrs = new Map(kept.map(t => [t.index, []]))
  for (const e of edges.values()) {
    if (e.tiles.length !== 2) continue
    const [i, j] = e.tiles
    if (byIndex.has(i) && byIndex.has(j)) { nbrs.get(i).push(j); nbrs.get(j).push(i) }
  }
  const d0 = Math.min(...kept.map(t => Math.hypot(t.c[0], t.c[1])))
  const tol = Math.max(1e-6, d0 * 0.01 + R * 1e-4)
  let frontier = kept.filter(t => Math.hypot(t.c[0], t.c[1]) <= d0 + tol)
  frontier.forEach(t => { t.ring = 0 })
  let ring = 0
  while (frontier.length) {
    const next = []
    for (const t of frontier) {
      for (const j of nbrs.get(t.index)) {
        const u = byIndex.get(j)
        if (u.ring < 0) { u.ring = ring + 1; next.push(u) }
      }
    }
    frontier = next
    ring++
  }
  // The profile spans the tiles actually kept: their farthest corner is the
  // rim, where the dome meets the ground.
  let rim = 0
  for (const t of kept) for (const [x, y] of t.v) rim = Math.max(rim, Math.hypot(x, y))
  const H = rim * p.height
  // A ring's height is the profile where the ring starts (the mean of its
  // tiles' nearest corners), so ring 0 is at the top and the last ring still
  // stands above the ground; rim walls drop it the rest of the way. Tiles cut
  // off from the centre (islands at the rim) take the ring their radius
  // would have.
  const near = t => Math.min(...t.v.map(([x, y]) => Math.hypot(x, y)))
  const rings = []
  for (const t of kept) if (t.ring >= 0) (rings[t.ring] ??= []).push(near(t))
  const ringR = rings.map(rs => rs.reduce((a, b) => a + b, 0) / rs.length)
  ringR[0] = 0
  for (let k = 1; k < ringR.length; k++) ringR[k] = Math.max(ringR[k], ringR[k - 1])
  for (const t of kept) {
    if (t.ring < 0) {
      const r = near(t)
      const k = ringR.findLastIndex(x => x <= r)
      t.ring = Math.max(0, k)
    }
  }

  for (const t of kept) {
    t.base = p.tiers === 'smooth' ? null : H * domeProfile(ringR[t.ring] / rim, p.point)
    t.bulge = p.cell * Math.sqrt(t.area)
  }
  return { tiles: kept, R: rim, H, ringCount: ringR.length }
}

// Height of plan point q on tile t.
export function heightOn(t, q, R, H, point) {
  const base = t.base ?? H * domeProfile(Math.hypot(q[0], q[1]) / R, point)
  if (!t.bulge) return base
  const dx = q[0] - t.c[0], dy = q[1] - t.c[1]
  const d = Math.hypot(dx, dy)
  if (d < 1e-12) return base + t.bulge
  const reach = boundaryReach(t.v, t.c, dx / d, dy / d)
  const s = Math.min(1, d / reach)
  return base + t.bulge * (1 - s * s)
}

// Orthographic camera for the params: maps (x, y, z) to screen (X, Y) and a
// depth that grows towards the camera.
export function domeCamera(o = {}, H = 0) {
  const p = { ...DOME_DEFAULTS, ...o }
  const ct = Math.cos(p.tilt), st = Math.sin(p.tilt)
  const cf = Math.cos(p.turn), sf = Math.sin(p.turn)
  const inside = p.look !== 'outside'
  // Rotated plan frame (x', y'); the camera sits towards +y' (the front),
  // above the dome (outside) or below it (inside).
  const cy = st, cz = inside ? -ct : ct            // towards the camera
  const dy = inside ? -ct : ct, dz = -st           // screen down
  const shift = H * st / 2                          // keep the dome centred
  const rot = (x, y) => [cf * x - sf * y, sf * x + cf * y]
  return {
    rot,
    unrot: (x, y) => [cf * x + sf * y, -sf * x + cf * y],
    project(x, y, z) {
      const [xr, yr] = rot(x, y)
      return [xr, yr * dy + z * dz + shift, yr * cy + z * cz]
    },
    // World direction towards the camera, and the light (upper left, in front).
    viewDir(n) { // n in rotated frame components [nx, ny, nz]
      return n[1] * cy + n[2] * cz
    },
    light: normalise([-0.45, 0.62 * cy - 0.55 * dy, 0.62 * cz - 0.55 * dz]),
  }
}

function normalise(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

// Grid index of tiles by bounding box, for "which tile is this point on".
export function tileIndex(tiles, cell) {
  const grid = new Map()
  const key = (i, j) => i * 73856093 ^ j * 19349663
  for (const t of tiles) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [x, y] of t.v) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) {
      for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) {
        const k = key(i, j)
        if (!grid.has(k)) grid.set(k, [])
        grid.get(k).push(t)
      }
    }
  }
  return q => {
    const list = grid.get(key(Math.floor(q[0] / cell), Math.floor(q[1] / cell)))
    if (!list) return null
    for (const t of list) if (inside(t.v, q)) return t
    return null
  }
}

function inside(v, [x, y]) {
  let c = false
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const [xi, yi] = v[i], [xj, yj] = v[j]
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c
  }
  return c
}

// The dome as a height field: zAt(x, y) is the surface height over a plan
// point, or null off the dome. Slice keeps the far half, as in domeScene.
export function domeField({ shapes, edges, inradius, refLen = 1 }, o = {}) {
  const p = { ...DOME_DEFAULTS, ...o }
  const { tiles, R, H } = domeTiles(shapes, edges, inradius, p)
  const cam = domeCamera(p, H)
  const keep = p.slice ? tiles.filter(t => cam.rot(t.c[0], t.c[1])[1] <= 1e-9) : tiles
  const find = tileIndex(keep, refLen * 2)
  let top = 0
  for (const t of keep) top = Math.max(top, heightOn(t, t.c, R, H, p.point), t.base ?? 0)
  return {
    R, H, top, tiles: keep, cam,
    zAt(x, y) {
      const t = find([x, y])
      return t ? heightOn(t, [x, y], R, H, p.point) : null
    },
    tileAt: (x, y) => find([x, y]),
  }
}

const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

// The whole scene, sorted far to near.
//   shapes, edges, inradius  the plan (Tiles' shapes, edge map, patch inradius)
//   lines    polylines [[x, y], …] of the motif, in plan coordinates
//   refLen   the tiling's length unit (line sampling, depth bias)
//   colourOf (tile) → [r, g, b] base colour of a tile's surface
// Returns { faces: [{ pts, rgb, shade, depth }], pieces: [{ pts, depth }],
// prims (both, sorted), stats }.
export function domeScene({ shapes, edges, inradius, lines = [], refLen = 1, colourOf }, o = {}) {
  const p = { ...DOME_DEFAULTS, ...o }
  const { tiles, R, H, ringCount } = domeTiles(shapes, edges, inradius, p)
  const cam = domeCamera(p, H)
  const L = cam.light
  const rgbOf = colourOf ?? (() => [230, 220, 200])

  // Slice: keep the far half (y' < 0 in the turned plan).
  const keep = p.slice ? tiles.filter(t => cam.rot(t.c[0], t.c[1])[1] <= 1e-9) : tiles
  const keptSet = new Set(keep.map(t => t.index))
  const byIndex = new Map(keep.map(t => [t.index, t]))
  const onDome = new Set(tiles.map(t => t.index))
  const hOf = (t, q) => heightOn(t, q, R, H, p.point)

  const prims = []
  const face = (P3, rgb) => {
    // P3: [[x, y, z], …] world points (≥ 3). Normal from the first triangle
    // fan, in the turned frame.
    const S = P3.map(([x, y, z]) => cam.project(x, y, z))
    let nx = 0, ny = 0, nz = 0
    for (let i = 0; i < P3.length; i++) {
      const [ax, ay, az] = P3[i], [bx, by, bz] = P3[(i + 1) % P3.length]
      const [arx, ary] = cam.rot(ax, ay), [brx, bry] = cam.rot(bx, by)
      nx += (ary - bry) * (az + bz)
      ny += (az - bz) * (arx + brx)
      nz += (arx - brx) * (ary + bry)
    }
    const n = normalise([nx, ny, nz])
    // Face the camera (the inside of the shell is seen as well as the outside).
    const toward = cam.viewDir(n)
    const s = toward < 0 ? -1 : 1
    const lam = Math.max(0, s * (n[0] * L[0] + n[1] * L[1] + n[2] * L[2]))
    const shade = 0.38 + 0.62 * lam
    let depth = 0
    for (const q of S) depth += q[2]
    const prim = { kind: 'face', pts: S.map(q => [q[0], q[1]]), rgb, shade, depth: depth / S.length, lines: null }
    prims.push(prim)
    return prim
  }

  // Surfaces: each edge's fan triangle cut into a (rings × steps) grid.
  const M = Math.max(1, Math.round(p.mesh))
  const quads = new Map()      // `${tile}:${edge}:${ring}:${step}` → face prim
  const stepsOf = (a, b) => Math.max(1, Math.min(4, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / refLen * 2)))
  for (const t of keep) {
    const rgb = rgbOf(t)
    const v = t.v
    const n = v.length
    const lift = q => [q[0], q[1], hOf(t, q)]
    for (let i = 0; i < n; i++) {
      const a = v[i], b = v[(i + 1) % n]
      const E = stepsOf(a, b)
      for (let r = 0; r < M; r++) {
        const s0 = r / M, s1 = (r + 1) / M
        for (let k = 0; k < E; k++) {
          const e0 = lerp2(a, b, k / E), e1 = lerp2(a, b, (k + 1) / E)
          const q00 = lerp2(t.c, e0, s0), q01 = lerp2(t.c, e1, s0)
          const q10 = lerp2(t.c, e0, s1), q11 = lerp2(t.c, e1, s1)
          const f = r === 0 ? face([lift(t.c), lift(q11), lift(q10)], rgb)
            : face([lift(q00), lift(q01), lift(q11), lift(q10)], rgb)
          quads.set(`${t.index}:${i}:${r}:${k}`, f)
        }
      }
    }
  }

  // Walls between tiers: from the higher tile's edge down to the lower's.
  if (p.tiers !== 'smooth') {
    for (const e of edges.values()) {
      if (e.tiles.length > 2) continue
      const [ti, tj = -1] = e.tiles
      let hi, lo, bottom
      if (keptSet.has(ti) && keptSet.has(tj)) {
        const A = byIndex.get(ti), B = byIndex.get(tj)
        if (Math.abs(A.base - B.base) < 1e-9) continue
        hi = A.base > B.base ? A : B; lo = hi === A ? B : A; bottom = lo.base
      } else {
        // The dome's rim: a wall down to the ground (not along the slice).
        const k = keptSet.has(ti) ? ti : keptSet.has(tj) ? tj : null
        const other = k === ti ? tj : ti
        if (k == null || onDome.has(other)) continue
        hi = lo = byIndex.get(k); bottom = 0
      }
      const E = Math.max(1, Math.round(Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) / refLen * 2))
      for (let k = 0; k < E; k++) {
        const a = lerp2(e.a, e.b, k / E), b = lerp2(e.a, e.b, (k + 1) / E)
        face([[a[0], a[1], hi.base], [b[0], b[1], hi.base], [b[0], b[1], bottom], [a[0], a[1], bottom]],
          rgbOf(lo).map(c => c * 0.92))
      }
    }
  }

  // Motif: pieces about refLen/10 long, each drawn straight after the quad
  // under its midpoint, so it shows exactly where that bit of surface does.
  // (Sorting the pieces on their own fails against quads much larger than
  // they are.)
  const find = tileIndex(keep, refLen * 2)
  const step = refLen / 10
  const quadAt = (t, q) => {
    const hit = fanHit(t.v, t.c, q)
    if (!hit) return null
    const a = t.v[hit.edge], b = t.v[(hit.edge + 1) % t.v.length]
    const E = stepsOf(a, b)
    const r = Math.min(M - 1, Math.floor(hit.s * M)), k = Math.min(E - 1, Math.max(0, Math.floor(hit.u * E)))
    return quads.get(`${t.index}:${hit.edge}:${r}:${k}`) ?? null
  }
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 1e-9) continue
      const N = Math.max(1, Math.ceil(len / step))
      for (let k = 0; k < N; k++) {
        const q0 = lerp2(a, b, k / N), q1 = lerp2(a, b, (k + 1) / N)
        const t = find(lerp2(q0, q1, 0.5))
        if (!t) continue
        const P0 = cam.project(q0[0], q0[1], hOf(t, q0)), P1 = cam.project(q1[0], q1[1], hOf(t, q1))
        const f = quadAt(t, lerp2(q0, q1, 0.5))
        if (f) (f.lines ??= []).push([[P0[0], P0[1]], [P1[0], P1[1]]])
      }
    }
  }

  prims.sort((x, y) => x.depth - y.depth)
  return { prims, tiles: keep, R, H, ringCount, cam }
}
