// Tile and region colours shared by the legacy draw path and the layer engine.

import { SUB_COLORS } from './subdivide.js'

export const PALETTE = {
  3:  ['rgba(255,107, 87,0.2)', 'rgba(255,107, 87,0.9)'],
  4:  ['rgba( 72,149,239,0.2)', 'rgba( 72,149,239,0.9)'],
  5:  ['rgba( 67,210,163,0.2)', 'rgba( 67,210,163,0.9)'],
  6:  ['rgba(167, 86,255,0.2)', 'rgba(167, 86,255,0.9)'],
  8:  ['rgba( 67,210,163,0.2)', 'rgba( 67,210,163,0.9)'],
  12: ['rgba(255,200, 55,0.2)', 'rgba(255,200, 55,0.9)'],
}
export const DEFAULT_COLOR = ['rgba(200,200,255,0.2)', 'rgba(200,200,255,0.8)']

// Rhombus colours indexed by angular-step difference between line families.
// diff=1 → most acute rhombus; higher diff → closer to a square.
export const MULTIGRID_COLORS = [
  ['rgba(255,195, 40,0.28)', 'rgba(255,195, 40,0.90)'],  // diff 1 — gold
  ['rgba(255,120, 40,0.22)', 'rgba(255,140, 50,0.85)'],  // diff 2 — amber
  ['rgba(220,  60, 60,0.22)', 'rgba(230,  80, 80,0.85)'], // diff 3 — red
  ['rgba(140,  60,220,0.22)', 'rgba(160,  80,230,0.85)'], // diff 4 — purple
]

// Girih tiles coloured by kind (bow tie and hexagon both have 6 sides, so the
// side-count palette cannot distinguish them).
export const GIRIH_COLORS = {
  decagon: ['rgba(255,195, 40,0.24)', 'rgba(255,195, 40,0.90)'],  // gold
  hexagon: ['rgba( 67,210,163,0.22)', 'rgba( 67,210,163,0.85)'],  // teal
  bowtie:  ['rgba(220,  70, 60,0.22)', 'rgba(230,  90, 75,0.85)'], // red
  pentagon: ['rgba( 72,149,239,0.22)', 'rgba( 72,149,239,0.85)'],  // blue
  rhombus: ['rgba(167,  86,255,0.22)', 'rgba(167,  86,255,0.85)'], // purple
}

// Sub-grid tiles (quasi-periodic rhombi refined into 2n-gons etc.) by kind.
export const SUBGRID_COLORS = {
  rosette:    ['rgba(255,195, 40,0.24)', 'rgba(255,195, 40,0.90)'],  // gold
  union:      ['rgba(255,120, 40,0.22)', 'rgba(255,140, 50,0.85)'],  // amber
  shield:     ['rgba( 72,149,239,0.22)', 'rgba( 72,149,239,0.85)'],  // blue
  bowtie:     ['rgba(220,  70, 60,0.22)', 'rgba(230,  90, 75,0.85)'],  // red
  interstice: ['rgba( 67,210,163,0.22)', 'rgba( 67,210,163,0.85)'],  // teal
  pentagon:   ['rgba( 72,149,239,0.22)', 'rgba( 72,149,239,0.85)'],  // blue
  hexagon:    ['rgba( 67,210,163,0.22)', 'rgba( 67,210,163,0.85)'],  // teal
  square:     ['rgba( 72,149,239,0.22)', 'rgba( 72,149,239,0.85)'],  // blue
  rhombus:    ['rgba(220,  70, 60,0.22)', 'rgba(230,  90, 75,0.85)'],  // red
  octagon:    ['rgba( 67,210,163,0.22)', 'rgba( 67,210,163,0.85)'],  // teal
  triangle:   ['rgba(220,  70, 60,0.22)', 'rgba(230,  90, 75,0.85)'],  // red
  longhex:    ['rgba(167,  86,255,0.22)', 'rgba(167,  86,255,0.85)'],  // purple
  decagon:    ['rgba(167,  86,255,0.22)', 'rgba(167,  86,255,0.85)'],  // purple
  dodecagon:  ['rgba(167,  86,255,0.22)', 'rgba(167,  86,255,0.85)'],  // purple
}

// Base [fill, stroke] colours of a tile, as the tiling view colours it.
export function tileColors(vertices, meta) {
  let c = PALETTE[vertices.length] ?? DEFAULT_COLOR
  if (meta?.multigrid) c = MULTIGRID_COLORS[meta.diff - 1] ?? DEFAULT_COLOR
  if (meta?.girih) c = GIRIH_COLORS[meta.kind] ?? DEFAULT_COLOR
  if (meta?.subgrid) c = SUBGRID_COLORS[meta.kind] ?? DEFAULT_COLOR
  return c
}

// The tile's stroke colour with a new alpha (star-only fill).
export function tileFill(shape, alpha) {
  const stroke = tileColors(shape[0], shape[1])[1]
  return stroke.replace(/,\s*[\d.]+\)$/, `,${alpha})`)
}

// Two-colour Celtic regions: tile-centre faces and vertex faces.
export const CELTIC_REGION_COLORS = ['rgba( 72,149,239,0.38)', 'rgba(255,195, 40,0.26)']

// [fill, stroke] of a tile in the Tiling view. Unlike tileColors this also
// colours subdivision tiles by kind (the order of the checks is the view's).
export function tilingViewColors(vertices, meta) {
  let c = PALETTE[vertices.length] ?? DEFAULT_COLOR
  if (meta?.multigrid) c = MULTIGRID_COLORS[meta.diff - 1] ?? DEFAULT_COLOR
  if (meta?.girih) c = GIRIH_COLORS[meta.kind] ?? DEFAULT_COLOR
  if (meta?.sub) c = SUB_COLORS[meta.kind] ?? DEFAULT_COLOR
  if (meta?.subgrid) c = SUBGRID_COLORS[meta.kind] ?? DEFAULT_COLOR
  return c
}
