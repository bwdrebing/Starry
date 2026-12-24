// Outlines for the Frame node, centred on the origin, wound with positive
// area. half is half of the longer side; aspect is height over width.

const circle = R => Array.from({ length: 180 }, (_, i) => [R * Math.cos(i * Math.PI / 90), R * Math.sin(i * Math.PI / 90)])

// The right half of the outline from the top down; the left is its mirror.
function mirrored(right) {
  const left = right.filter(p => p[0] > 1e-9).map(([x, y]) => [-x, y]).reverse()
  return [...right, ...left]
}

// A pointed arch: two arcs, each a little over the width across.
function arch(w, h) {
  const R = w * 2.15, rise = Math.min(Math.sqrt(R * R - (R - w) ** 2), 1.7 * h), n = 36
  const top = -h, spring = top + rise, right = []
  for (let i = n; i >= 0; i--) {
    const a = i / n * Math.asin(rise / R)
    right.push([w - R + R * Math.cos(a), spring - R * Math.sin(a)])
  }
  right[0] = [0, top]
  return mirrored([...right, [w, h]])
}

// A stepped gable over a doorway.
function gable(w, h, steps) {
  const dx = w / (steps + 1), dy = Math.min(1.35 * dx, 1.4 * h / steps), right = []
  for (let i = 0; i <= steps; i++) {
    const x = (i + 1) * dx, y = -h + i * dy
    right.push([x, y])
    if (i < steps) right.push([x, y + dy])
  }
  return mirrored([...right, [w, h]])
}

export function frameOutline(shape, half, { aspect = 1, steps = 5 } = {}) {
  if (shape === 'circle') return circle(half)
  const w = aspect > 1 ? half / aspect : half, h = aspect > 1 ? half : half * aspect
  if (shape === 'arch') return arch(w, h)
  if (shape === 'steps') return gable(w, h, steps)
  return [[w, -h], [w, h], [-w, h], [-w, -h]]
}
