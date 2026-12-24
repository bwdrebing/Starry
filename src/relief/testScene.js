// A fixed scene for timing the relief renderer (?relief=test): girih straps
// in iron with gold runes-like ticks cut into them, stepped slate medallions
// with gold stars, and glowing lines, i.e. every kind of work the renderer
// does. Returns { layers, refLen }.

import { generateGirih } from '../girih.js'
import { hankinStrands, arrange, makeTiles } from '../layers/adapters.js'
import { centroid } from '../geom/index.js'
import { spineFrame } from '../bands.js'

const star = (c, r, n, ratio) => Array.from({ length: 2 * n }, (_, i) => {
  const a = i * Math.PI / n, q = i % 2 ? r * ratio : r
  return [c[0] + q * Math.cos(a), c[1] + q * Math.sin(a)]
})

export function reliefTestScene(width, height) {
  const shapes = generateGirih(width, height, 'db')
  const tiles = makeTiles(shapes)
  const R = tiles.refLen
  const strands = hankinStrands(tiles, { theta: Math.PI / 5, thick: true, overlap: true, bandWidth: 0.3, overlapGap: 0.02, skip: 1 })
  const bands = arrange(strands, { mode: 'band' }).faces
  const ticks = []
  for (const b of bands) {
    const { length, at } = spineFrame(b.spine)
    const n = Math.floor(length / (0.12 * R))
    for (let i = 0; i < n; i++) {
      const x = length / 2 + (i - (n - 1) / 2) * 0.12 * R
      ticks.push({ pts: [at(x, -0.06 * R), at(x, 0.06 * R)] }, { pts: [at(x, -0.06 * R), at(x + 0.05 * R, 0)] })
    }
  }
  const big = tiles.shapes.filter(([v]) => v.length === 10).map(([v]) => centroid(v))
  const loops = list => list.map(pts => ({ pts, closed: true }))
  return {
    refLen: R,
    layers: [
      { paths: tiles.shapes.map(([pts]) => ({ pts, closed: true })), materials: ['slate'], profile: 'chamfer', height: 0.03 * R, bevel: 0.05 * R },
      { paths: loops(big.map(c => star(c, 0.95 * R, 10, 0.86))), materials: ['slate'], profile: 'stepped', steps: 3, height: 0.13 * R, bevel: 0.14 * R },
      { paths: loops(big.map(c => star(c, 0.4 * R, 10, 0.6))), materials: ['gold'], profile: 'chamfer', height: 0.1 * R, bevel: 0.18 * R, glow: { color: '#ffb050', amount: 0.3, core: 0.05 } },
      { paths: loops(bands.map(b => b.pts)), materials: ['iron'], profile: 'chamfer', height: 0.07 * R, bevel: 0.035 * R },
      { paths: ticks, materials: ['gold'], profile: 'chamfer', cut: true, height: 0.018 * R, bevel: 0.011 * R, lineWidth: 0.022 * R },
    ],
  }
}
