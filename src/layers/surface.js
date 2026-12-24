// Surface: gives shapes a material, a height and an edge, as part of one lit
// relief picture (src/relief). Tiles, Shapes or Strands → Paint.
//
// Paint op: { kind: 'relief', paths: [{ pts, closed, m, k }], relief, refLen }
// where relief is a layer for the renderer without its paths. Renderers
// without relief (SVG, no WebGL2) draw the shapes in flat colour.

import { itemsOf } from './items.js'
import { rangeOf, varied } from './vary.js'
import { MATERIALS } from '../relief/materials.js'

export const PROFILES = [['chamfer', 'Bevel'], ['round', 'Round'], ['stepped', 'Stepped'], ['gem', 'Gem'], ['flat', 'Flat']]
export const NO_MATERIAL = 'none'

// params: { material, profile, height, bevel, cut, steps, trim, trimWidth,
// glow, glowColor, lineWidth, seed }; lengths in reference lengths.
export const surfaceLayer = {
  id: 'surface', input: ['tiles', 'faces', 'strands'], output: 'paint',
  run: v => v,
  paint(v, p) {
    const R = v.refLen
    const items = itemsOf(v)
    if (!items.length) return []
    const mats = [...new Set(rangeOf(p.material))].filter(id => MATERIALS[id])
    const top = Math.max(0, ...rangeOf(p.height))
    const at = { refLen: R, seed: p.seed ?? 1 }
    const paths = []
    for (const it of items) {
      const id = varied(p.material, it, { ...at, key: 'material' })
      if (mats.length && id === NO_MATERIAL) continue
      paths.push({
        pts: it.pts, closed: it.closed, ...(it.hole ? { hole: it.hole } : {}),
        m: Math.max(0, mats.indexOf(id)),
        k: top > 0 ? varied(p.height, it, { ...at, key: 'height' }) / top : 1,
      })
    }
    return [{
      kind: 'relief', paths, refLen: R, group: 'surface',
      relief: {
        materials: mats.length ? mats : null, profile: p.profile,
        height: top * R, bevel: p.bevel * R, cut: !!p.cut, steps: p.steps,
        lineWidth: p.lineWidth * R,
        trim: MATERIALS[p.trim] ? { material: p.trim, width: p.trimWidth * R } : null,
        glow: p.glow > 0 ? { color: p.glowColor ?? '#ffb050', amount: p.glow, core: p.glowCore ?? 0.15 } : null,
      },
    }]
  },
}
