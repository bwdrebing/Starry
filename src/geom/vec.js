// 2D vector helpers. Points and vectors are plain [x, y] arrays.
//
// The `*2D` names are the ones hankin.js has always exported; they are kept
// so existing imports keep working. The short names are aliases for new code.

export function sub2D([ax, ay], [bx, by]) { return [ax - bx, ay - by] }
export function add2D([ax, ay], [bx, by]) { return [ax + bx, ay + by] }
export function scale2D([x, y], s) { return [x * s, y * s] }
export function norm2D([x, y]) { const l = Math.sqrt(x * x + y * y); return l ? [x / l, y / l] : [0, 0] }
export function dot2D([ax, ay], [bx, by]) { return ax * bx + ay * by }
export function cross2D([ax, ay], [bx, by]) { return ax * by - ay * bx }
export function rotate2D([x, y], a) {
  const c = Math.cos(a), s = Math.sin(a)
  return [x * c - y * s, x * s + y * c]
}

export const sub = sub2D
export const add = add2D
export const scale = scale2D
export const norm = norm2D
export const dot = dot2D
export const cross = cross2D
export const rotate = rotate2D

export function len([x, y]) { return Math.hypot(x, y) }
export function dist(p, q) { return Math.hypot(q[0] - p[0], q[1] - p[1]) }
export function lerp(p, q, t) { return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] }
export function mid(p, q) { return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] }

// Intersection of the infinite lines p + t·d and q + s·e, or null if parallel.
export function lineIntersect(p, d, q, e) {
  const den = cross2D(d, e)
  if (Math.abs(den) < 1e-12) return null
  return add2D(p, scale2D(d, cross2D(sub2D(q, p), e) / den))
}

// Distance from p to the segment a–b.
export function distToSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}
