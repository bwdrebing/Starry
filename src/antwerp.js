import rawToShapes from '@hhogg/antwerp/lib/cjs/toShapes'
import Group from '@hhogg/antwerp/lib/cjs/Group'
import Shape from '@hhogg/antwerp/lib/cjs/Shape'

// Two fixes for @hhogg/antwerp 3.0.x, applied from here so node_modules stays
// untouched.
//
// 1. Group.addShape de-duplicates by comparing the new shape's centroid with
//    every shape already in the group (Vector.equals: |dx| < 1 and |dy| < 1).
//    toShapes adds every transformed copy that way, so building a full-canvas
//    tiling is quadratic in its tile count: ~4.5 s for the default tiling at
//    1280×800 on a desktop CPU, far more on a phone. We keep a grid of the
//    group's shape centroids (1 px cells, the comparison's tolerance) and only
//    compare against the 3×3 neighbouring cells. Same test, same result.
//    The grid is rebuilt whenever the group's items array is replaced or
//    changed behind addShape's back, and dropped when the group transforms its
//    items in place (which moves their centroids). addLineSegments and
//    connectLineSegments had the same quadratic shape (array concat per shape,
//    all-pairs segment matching) and get the same treatment.
//
// 2. toShapes ships a leftover debug `console.log(vertices, index, type)` in
//    its transform loop, so every call logs dozens of vertex arrays. Browsers
//    keep logged objects alive for the console. console.log is silenced for the
//    duration of the (synchronous) call.

const GRID = Symbol('centroidGrid')
const PATCHED = Symbol.for('starry.antwerpPatched')
const cellKey = (cx, cy) => cx * 1e6 + cy

function gridFor(group) {
  let g = group[GRID]
  if (g && g.items === group.items && g.count === group.items.length) return g
  g = { items: group.items, count: 0, cells: new Map() }
  for (const item of group.items) if (item instanceof Shape) insert(g, item)
  g.count = group.items.length
  group[GRID] = g
  return g
}

function insert(g, shape) {
  const c = shape.centroid
  const k = cellKey(Math.floor(c.x), Math.floor(c.y))
  let list = g.cells.get(k)
  if (!list) g.cells.set(k, (list = []))
  list.push(shape)
}

function includes(g, shape) {
  const c = shape.centroid
  const cx = Math.floor(c.x), cy = Math.floor(c.y)
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const list = g.cells.get(cellKey(cx + dx, cy + dy))
      if (!list) continue
      for (const item of list) if (item.equals(shape)) return true
    }
  }
  return false
}

if (!Group.prototype[PATCHED]) {
  Group.prototype[PATCHED] = true
  Group.prototype.addShape = function addShape(shape) {
    const g = gridFor(this)
    if (!includes(g, shape)) {
      this.items.push(shape)
      insert(g, shape)
      g.count = this.items.length
      this.addLineSegments(shape.lineSegments)
      if (this.stage !== undefined) shape.setStage(this.stage)
    }
    return this
  }
  // concat copies the whole list on every shape: quadratic. Append in place
  // (the list is already sorted in place by lineSegmentsSorted).
  Group.prototype.addLineSegments = function addLineSegments(lineSegments) {
    for (const ls of lineSegments) this.lineSegments.push(ls)
    return this
  }
  // Pairs each unconnected segment with the first later unconnected segment
  // (in sorted order) whose centroid matches, exactly like the original, but
  // looks the candidates up in a centroid grid instead of scanning every later
  // segment, which made each call quadratic in the boundary length.
  Group.prototype.connectLineSegments = function connectLineSegments() {
    const lss = this.lineSegmentsSorted
    const length = lss.length
    const cells = new Map()
    for (let i = 0; i < length; i++) {
      const c = lss[i].centroid
      const k = cellKey(Math.floor(c.x), Math.floor(c.y))
      let list = cells.get(k)
      if (!list) cells.set(k, (list = []))
      list.push(i)
    }
    this.disconnectedVectorDistanceMax = undefined
    this.disconnectedVectorDistanceMin = undefined
    for (let i = 0; i < length; i++) {
      const a = lss[i]
      if (!a.isConnected) {
        const c = a.centroid
        const cx = Math.floor(c.x), cy = Math.floor(c.y)
        let best = -1
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const list = cells.get(cellKey(cx + dx, cy + dy))
            if (!list) continue
            for (const j of list) {
              if (j > i && (best < 0 || j < best) && !lss[j].connection && a.equals(lss[j])) best = j
            }
          }
        }
        if (best >= 0) {
          a.connect(lss[best])
          lss[best].connect(a)
        }
      }
      if (!a.isConnected) {
        if (this.disconnectedVectorDistanceMax === undefined ||
            a.maxDistance > this.disconnectedVectorDistanceMax) {
          this.disconnectedVectorDistanceMax = a.maxDistance
        }
        if (this.disconnectedVectorDistanceMin === undefined ||
            a.minDistance < this.disconnectedVectorDistanceMin) {
          this.disconnectedVectorDistanceMin = a.minDistance
        }
      }
    }
    return this
  }
  const transform = Group.prototype.transform
  Group.prototype.transform = function (fn) {
    this[GRID] = null
    return transform.call(this, fn)
  }
}

export default function toShapes(options) {
  const log = console.log
  console.log = () => {}
  try {
    return rawToShapes(options)
  } finally {
    console.log = log
  }
}
