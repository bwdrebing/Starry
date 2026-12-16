// Dual tilings.
//
// The dual of an edge-to-edge tiling puts a vertex at the centre of every tile
// and joins the centres of every pair of tiles that share an edge. Each vertex
// of the original tiling becomes a face of the dual: the polygon through the
// centres of the tiles that meet there, in angular order. For the Archimedean
// tilings these are the Laves tilings (rhombille, kisrhombille, floret
// pentagonal, …); for k-uniform tilings they are the corresponding k-isohedral
// duals.
//
// Every tile in the uniform tilings is a regular polygon, so its vertex
// average is its true centre and each dual edge is the perpendicular bisector
// of the edge it crosses. Original vertices on the patch boundary (not fully
// surrounded by tiles) produce no dual face, so the dual patch is the
// original's interior.

const SNAP = 0.05 // px: vertices closer than this are the same vertex

function vertexIndexer() {
  const cells = new Map()
  const points = []
  return {
    points,
    index(x, y) {
      const cx = Math.round(x / SNAP), cy = Math.round(y / SNAP)
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const ids = cells.get(`${cx + dx},${cy + dy}`)
          if (!ids) continue
          for (const id of ids) {
            const p = points[id]
            if (Math.abs(p[0] - x) <= SNAP && Math.abs(p[1] - y) <= SNAP) return id
          }
        }
      }
      const id = points.length
      points.push([x, y])
      const key = `${cx},${cy}`
      if (cells.has(key)) cells.get(key).push(id)
      else cells.set(key, [id])
      return id
    },
  }
}

function interiorAngle(prev, cur, next) {
  const a = Math.atan2(prev[1] - cur[1], prev[0] - cur[0])
  const b = Math.atan2(next[1] - cur[1], next[0] - cur[0])
  let d = Math.abs(a - b)
  if (d > Math.PI) d = 2 * Math.PI - d
  return d // tiles are convex, so the interior angle is the smaller one
}

/**
 * Compute the dual of a tiling given in the shared `[vertices, meta]` shape
 * format. Returns shapes in the same format, tagged `{ dual: true, degree }`
 * where `degree` is the number of tiles that met at the original vertex.
 */
export function dualShapes(shapes) {
  const vx = vertexIndexer()
  const centres = []
  const incident = [] // vertex id → [{ tile, angle }]

  shapes.forEach((shape, tile) => {
    const verts = shape[0]
    if (!verts || verts.length < 3) return
    const n = verts.length
    let sx = 0, sy = 0
    for (const [x, y] of verts) { sx += x; sy += y }
    centres[tile] = [sx / n, sy / n]
    for (let i = 0; i < n; i++) {
      const id = vx.index(verts[i][0], verts[i][1])
      const angle = interiorAngle(verts[(i + n - 1) % n], verts[i], verts[(i + 1) % n])
      ;(incident[id] ??= []).push({ tile, angle })
    }
  })

  const out = []
  incident.forEach((list, id) => {
    if (!list || list.length < 3) return
    const total = list.reduce((s, e) => s + e.angle, 0)
    if (Math.abs(total - 2 * Math.PI) > 1e-3) return // boundary vertex
    const [px, py] = vx.points[id]
    const face = list
      .map(({ tile }) => {
        const c = centres[tile]
        return { c, a: Math.atan2(c[1] - py, c[0] - px) }
      })
      .sort((p, q) => p.a - q.a)
      .map(({ c }) => [c[0], c[1]])
    out.push([face, { dual: true, degree: face.length }])
  })
  return out
}

/** Config-string prefix for a dual tiling: `dual:<antwerp config>`. */
export const DUAL_PREFIX = 'dual:'

// The rhombille tiling is the dual of the trihexagonal tiling, but antwerp
// cannot generate the trihexagonal config used in the menu (it stops after the
// seed patch with ErrorTransformNoChange). It is built instead by splitting
// every hexagon of 6³ into three 60° rhombi, joining the centre to alternate
// corners. 6³'s vertices fall into two classes (edges at 0/120/240° vs
// 60/180/300°); using the same class in every hexagon makes neighbouring
// rhombi meet edge to edge, giving degree-3 and degree-6 vertices as required.
const HEXAGONAL = '6/m30/r(h1)'

function rhombilleFromHexagonal(shapes) {
  const out = []
  let ref = null
  for (const [verts] of shapes) {
    if (!verts || verts.length !== 6) continue
    const cx = verts.reduce((s, v) => s + v[0], 0) / 6
    const cy = verts.reduce((s, v) => s + v[1], 0) / 6
    // Direction from corner to centre, mod 120°, identifies the corner's class.
    const cls = ([x, y]) => {
      const a = Math.atan2(cy - y, cx - x)
      return ((a % (2 * Math.PI / 3)) + 2 * Math.PI / 3) % (2 * Math.PI / 3)
    }
    if (ref === null) ref = cls(verts[0])
    const near = a => {
      const d = Math.abs(a - ref)
      return Math.min(d, 2 * Math.PI / 3 - d) < 0.2
    }
    const start = near(cls(verts[0])) ? 0 : 1
    for (let k = 0; k < 3; k++) {
      const i = start + 2 * k
      out.push([[[cx, cy], verts[i], verts[(i + 1) % 6], verts[(i + 2) % 6]], { dual: true, degree: 4 }])
    }
  }
  return out
}

/**
 * Generate the dual of an antwerp configuration. `toShapes` is passed in so
 * this module stays free of the antwerp import.
 */
export function generateDualTiling(toShapes, configuration, width, height, shapeSize) {
  const base = configuration.slice(DUAL_PREFIX.length)
  if (base === 'rhombille') {
    const data = toShapes({ configuration: HEXAGONAL, width, height, shapeSize })
    return rhombilleFromHexagonal(data?.shapes ?? [])
  }
  const data = toShapes({ configuration: base, width, height, shapeSize })
  return dualShapes(data?.shapes ?? [])
}
