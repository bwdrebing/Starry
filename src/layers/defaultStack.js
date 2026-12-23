// The stack the current controls describe. The drawer still sets the same
// props it always has; this turns them into layers:
//
//   Tiling view   tiles (coloured)
//   Motif view    tiles → guides → motif (Hankin / Rosette / Celtic / Edge arcs / Kufic)
//   Cut paper     tiles → motif or tile edges (hidden) → cut-paper region
//   Islimi        tiles → guides → Hankin (straps, optional) → gap faces →
//                 islimi growth (painted under the straps)
//   Fill Regions  … → Hankin → centre faces → face-fill (zellij), Hankin and
//                 Islimi only
//
// Returns null for what the engine does not draw yet (the vertex Truchet
// tilings and Hankin's debug overlay); the canvas then uses the legacy path.

import { ISLIMI_STYLES } from '../islimi.js'

export function buildDefaultStack(s) {
  if (s.isTruchet || (s.debug && s.mode !== 'tiling')) return null
  const stack = [{ id: 'tiles', layer: 'tiles', params: { shapes: s.shapes, view: s.mode === 'tiling' ? 'tiling' : 'motif' } }]
  if (s.mode === 'tiling') return stack

  const parquet = { ...s.parquet }
  // Time only matters to the animated parquet mode; leaving it out elsewhere
  // keeps the motif cached between frames.
  if (parquet.direction !== 'fn') { parquet.time = 0 }

  const motif = () => {
    if (s.motifType === 'celtic') {
      return { id: 'motif', layer: 'celtic', params: {
        theta: s.theta, parquet, ...s.celtic, breaks: s.breaks,
        regionFill: s.regionFill, breakMarks: !s.hideTiling,
      } }
    }
    if (s.motifType === 'kufic') {
      return { id: 'motif', layer: 'kufic', params: { ...s.kufic } }
    }
    if (s.motifType === 'edge') {
      return { id: 'motif', layer: 'edge', params: { ...s.edge, regionFill: s.regionFill, rev: s.rev } }
    }
    return { id: 'motif', layer: 'hankin', params: {
      theta: s.theta, delta: s.delta, thick: s.thick, overlap: s.overlap, overlapGap: s.overlapGap,
      bandWidth: s.bandWidth, skip: s.skip, parquet, thetaBySides: s.thetaBySides,
      center: s.laceria && s.thick && s.overlap,
      rosetteQ: s.motifType === 'rosette' ? s.rosetteQ : null,
      starFill: s.starFill && s.motifType === 'hankin',
    } }
  }

  if (s.cutPaper) {
    if (!s.showMotif) stack.push({ id: 'edges', layer: 'tile-edges', visible: false })
    else {
      const m = motif()
      // Cut paper reads centrelines only: drop what only the line render uses.
      if (m.layer === 'hankin') Object.assign(m.params, { starFill: false, center: false })
      if (m.layer === 'celtic') Object.assign(m.params, { regionFill: false, breakMarks: false })
      if (m.layer === 'edge') Object.assign(m.params, { regionFill: false })
      stack.push({ ...m, visible: false })
    }
    stack.push({ id: 'cut', layer: 'cut-paper', params: { width: s.cutWidth, frame: s.cutFrame } })
    return stack
  }

  stack.push({ id: 'guides', layer: 'guides', params: { outline: !s.hideTiling, ambo: s.showAmbo } })
  if (!s.showMotif) return stack
  const m = motif()
  const isl = s.motifType === 'islimi' ? (s.islimi ?? {}) : null
  if (isl) {
    // Straps in the style's colour (dark on Blossom's pale ground), or
    // hidden: the gap faces still come from them.
    const strapColor = ISLIMI_STYLES[isl.style]?.straps
    if (strapColor) m.params.color = strapColor
    if (isl.straps === false) m.visible = false
  }
  stack.push(m)
  if (s.zellijFill && (s.motifType === 'hankin' || isl)) {
    stack.push({ id: 'zellij-faces', layer: 'arrange', params: { mode: 'centre' }, input: 'motif' })
    stack.push({ id: 'zellij', layer: 'face-fill', params: { palette: 'zellij', opacity: 0.55 } })
  }
  if (isl) {
    stack.push({ id: 'islimi-faces', layer: 'arrange', params: { mode: 'gap', margin: 0.02 }, input: 'motif' })
    stack.push({ id: 'islimi', layer: 'islimi', params: {
      style: isl.style, filigree: isl.filigree, turns: isl.turns, detail: isl.detail,
      leaves: isl.leaves, organic: isl.organic, seed: isl.seed, ground: !s.zellijFill,
    } })
  }
  return stack
}
