// What the stack panel offers: each layer's label, default params and the
// controls that edit them, plus ready-made stacks to start from.
//
// A layer's entry: label, input (a type, or a list of types it takes), output,
// params, and where they differ from the defaults
//   outputs: [{ port, type, label }]  named outputs; the first is the layer's
//            value, the others its extra ports (engine.js); type 'same' is
//            whatever the node reads
//   preview: true for a layer that shows itself on screen (params.preview)
//            while no other node reads it
//   detail:  params => a word that tells two of these nodes apart
//   paints:  false if the layer never draws (left out of the paint order)
//   z:       the layer's own paint order, as in its definition
//
// A control's `when(params, inputType)` hides it where it has no effect.
// A param with `vary: true` can also hold a varying value (vary.js).
//
// Params are stored in engine units (θ in radians, widths as fractions of
// the root reference length); a control with `deg: true` shows degrees.

import { MATERIALS } from '../relief/materials.js'
import { NO_MATERIAL, PROFILES } from './surface.js'
import { PLACES } from './points.js'
import { SYMBOL_LIST } from './stamp.js'
import { SELECT_BY } from './select.js'
import { GROW_RULES } from './grow.js'
import { FRAME_SHAPES, STROKE_PROFILES } from './shapers.js'
import { FRAME_RATIOS as FRAME_RATIO_LIST } from '../ornament/frames.js'
import { isVarying } from './vary.js'

const DEG = Math.PI / 180
const spaced = p => ['along', 'outline', 'scatter'].includes(p.at)
const materialOptions = Object.entries(MATERIALS).map(([id, m]) => [id, m.label, m.group])
const strandColor = { key: 'color', label: 'Colour', type: 'color', default: null }

export const LAYER_UI = {
  'tiles': {
    label: 'Tiling', input: 'none', output: 'tiles',
    hint: 'The base tiling everything else is built on.',
    params: [
      { key: 'view', label: 'Fill', type: 'select', options: [['none', 'Off'], ['tiling', 'Coloured']], default: 'none' },
    ],
    // The tiling's config string and its Scale (0–1); null follows the Tiling
    // tab. zoom: how far in the view starts (null = 1).
    fixed: { config: null, radius: null, zoom: null },
  },
  'subtile': {
    label: 'Subtiling', input: 'tiles', output: 'tiles',
    hint: 'Uses the tiles as a guide for finer ones: a polygon on every corner, and the space between cut up to match. Vocab is that polygon’s number of sides.',
    params: [
      { key: 'fold', label: 'Vocab', type: 'select', options: [[0, 'Auto'], [3, '6'], [4, '8'], [5, '10'], [6, '12'], [7, '14']], default: 0 },
      { key: 'spacing', label: 'Spacing', type: 'select', options: [['edge', 'One edge'], ['touch', 'Touching']], default: 'edge', when: p => p.fold !== 7 },
      { key: 'cut', label: 'Leftovers', type: 'select', options: [[true, 'Cut up'], [false, 'Whole']], default: true, when: p => p.fold !== 7 },
      { key: 'variant', label: 'Cut', type: 'range', min: 1, max: 12, step: 1, default: 1, when: p => p.fold !== 7 && p.cut },
      { key: 'view', label: 'Fill', type: 'select', options: [['none', 'Off'], ['tiling', 'Coloured']], default: 'none' },
    ],
  },
  'guides': {
    label: 'Outlines', input: 'tiles', output: 'paint',
    hint: 'Faint outlines of the tiles above.',
    params: [
      { key: 'outline', label: 'Edges', type: 'toggle', default: true },
      { key: 'ambo', label: 'Midpoints', type: 'toggle', default: false },
    ],
  },
  'hankin': {
    label: 'Hankin', input: 'tiles', output: 'strands',
    params: [
      { key: 'theta', label: 'Angle', type: 'range', min: 10 * DEG, max: 80 * DEG, step: 0.5 * DEG, deg: true, default: 54 * DEG },
      { key: 'delta', label: 'Inset', type: 'range', min: 0, max: 0.9, step: 0.01, default: 0 },
      { key: 'skip', label: 'Density', type: 'range', min: 0, max: 4, step: 1, default: 0 },
      { key: 'thick', label: 'Bands', type: 'toggle', default: false, also: { overlap: 'same' } },
      { key: 'bandWidth', label: 'Width', type: 'range', min: 0.02, max: 0.5, step: 0.01, default: 0.2, when: p => p.thick },
      // Clearance cut where a band passes under another (fraction of refLen).
      { key: 'overlapGap', label: 'Weave gap', type: 'range', min: 0, max: 0.2, step: 0.005, default: 0.05, when: p => p.thick },
      { key: 'center', label: 'Inlay', type: 'toggle', default: false, when: p => p.thick },
      { key: 'rosetteQ', label: 'Rosette', type: 'select', options: [[null, 'Off'], [1, 'On']], default: null },
      strandColor,
    ],
  },
  'celtic': {
    label: 'Celtic', input: 'tiles', output: 'strands',
    params: [
      { key: 'theta', label: 'Angle', type: 'range', min: 10 * DEG, max: 80 * DEG, step: 0.5 * DEG, deg: true, default: 45 * DEG },
      { key: 'ribbon', label: 'Ribbon', type: 'toggle', default: true },
      { key: 'width', label: 'Width', type: 'range', min: 0.04, max: 0.4, step: 0.01, default: 0.14, when: p => p.ribbon },
      { key: 'gap', label: 'Gap', type: 'range', min: 0, max: 0.2, step: 0.01, default: 0.04 },
      { key: 'tension', label: 'Tension', type: 'range', min: 0.05, max: 1.2, step: 0.01, default: 0.66 },
      // Strands turn back at a broken edge instead of crossing it.
      { key: 'breakProb', label: 'Breaks', type: 'range', min: 0, max: 0.6, step: 0.01, default: 0 },
      { key: 'breakSymmetric', label: 'Symmetric', type: 'toggle', default: true, when: p => p.breakProb > 0 },
      { key: 'breakSeed', label: 'Seed', type: 'range', min: 1, max: 50, step: 1, default: 1, when: p => p.breakProb > 0 },
      strandColor,
    ],
  },
  'edge': {
    label: 'Edge arcs', input: 'tiles', output: 'strands',
    params: [
      { key: 'k', label: 'Points', type: 'range', min: 1, max: 6, step: 1, default: 1 },
      { key: 'seed', label: 'Seed', type: 'range', min: 1, max: 50, step: 1, default: 1 },
      { key: 'style', label: 'Band', type: 'select', options: [['line', 'Line'], ['ribbon', 'Ribbon']], default: 'line' },
      { key: 'width', label: 'Width', type: 'range', min: 0.1, max: 0.9, step: 0.01, default: 0.5, when: p => p.style === 'ribbon' },
      { key: 'weave', label: 'Woven', type: 'toggle', default: false },
      strandColor,
    ],
  },
  'kufic': {
    label: 'Kufic', input: 'tiles', output: 'strands',
    hint: 'A square-Kufic maze in every tile: even corridors on an ink fill.',
    params: [
      { key: 'k', label: 'Cells', type: 'range', min: 2, max: 16, step: 1, default: 5 },
      { key: 'straight', label: 'Straight', type: 'range', min: 0, max: 1, step: 0.05, default: 0.8 },
      { key: 'frame', label: 'Frame', type: 'toggle', default: true },
      { key: 'symmetric', label: 'Symmetric', type: 'toggle', default: true },
      { key: 'vary', label: 'Vary', type: 'toggle', default: false },
      { key: 'global', label: 'Global grid', type: 'toggle', default: false },
      { key: 'seed', label: 'Seed', type: 'range', min: 1, max: 50, step: 1, default: 1 },
      { key: 'ink', label: 'Ink', type: 'select', options: [['gold', 'Gold'], ['tiles', 'Tiles']], default: 'gold' },
      { key: 'outline', label: 'Outline', type: 'select', options: [['none', 'None'], ['line', 'Line'], ['band', 'Band']], default: 'none' },
      { key: 'outlineWidth', label: 'Band', type: 'range', min: 0.1, max: 1.5, step: 0.05, default: 0.5, when: p => p.outline === 'band' },
    ],
  },
  'knot': {
    label: 'Knotwork', input: 'tiles', output: 'strands',
    hint: 'A Celtic knot in every tile: square cells knotted at 45°, closed inside the tile.', z: -0.75,
    params: [
      { key: 'k', label: 'Cells', type: 'range', min: 2, max: 16, step: 1, default: 4 },
      { key: 'width', label: 'Width', type: 'range', min: 0.15, max: 0.45, step: 0.01, default: 0.32 },
      { key: 'breaks', label: 'Breaks', type: 'range', min: 0, max: 0.6, step: 0.01, default: 0.2 },
      { key: 'frame', label: 'Frame', type: 'toggle', default: true },
      { key: 'symmetric', label: 'Symmetric', type: 'toggle', default: true },
      { key: 'vary', label: 'Vary', type: 'toggle', default: false },
      { key: 'border', label: 'Border', type: 'toggle', default: true },
      { key: 'seed', label: 'Seed', type: 'range', min: 1, max: 50, step: 1, default: 1 },
      { key: 'ground', label: 'Ground', type: 'select', options: [['dark', 'Dark'], ['tiles', 'Tiles']], default: 'dark' },
    ],
  },
  'tile-edges': {
    label: 'Tile edges as strands', input: 'tiles', output: 'strands',
    hint: 'Treats the tile outlines as lines, e.g. for cut paper.',
    params: [],
  },
  'arrange': {
    label: 'Faces', input: 'strands', output: 'faces',
    hint: 'The spaces between the strands above. Gap faces stop at the band edges.',
    params: [
      { key: 'mode', label: 'Faces', type: 'select', options: [['gap', 'Gaps'], ['centre', 'Centre'], ['band', 'Bands']], default: 'gap' },
      { key: 'margin', label: 'Margin', type: 'range', min: 0, max: 0.2, step: 0.005, default: 0.02, when: p => p.mode === 'gap' },
    ],
  },
  'face-fill': {
    label: 'Fill faces', input: 'faces', output: 'paint',
    hint: 'Colours faces by shape, under the strands.', z: -1,
    params: [
      { key: 'palette', label: 'Colours', type: 'select', options: [['zellij', 'Zellij'], ['mono', 'Mono']], default: 'zellij' },
      { key: 'opacity', label: 'Opacity', type: 'range', min: 0.05, max: 1, step: 0.05, default: 0.35 },
    ],
  },
  'face-outline': {
    label: 'Face outlines', input: 'faces', output: 'paint',
    params: [],
  },
  'faces-to-tiles': {
    label: 'Faces → tiles', input: 'faces', output: 'tiles',
    hint: 'Turns each face into a tile, so the next motif runs inside it.',
    params: [],
  },
  'echo': {
    label: 'Echo rings', input: 'faces', output: 'paint',
    hint: 'Nested outlines inside each shape: zellij borders in the gaps, inline lines in the bands.',
    params: [
      { key: 'count', label: 'Rings', type: 'range', min: 1, max: 12, step: 1, default: 3 },
      { key: 'spacing', label: 'Spacing', type: 'range', min: 0.02, max: 0.3, step: 0.005, default: 0.1 },
      { key: 'start', label: 'Start', type: 'range', min: 0, max: 0.3, step: 0.005, default: 0 },
      { key: 'finish', label: 'Tone', type: 'select', options: [['flat', 'Ivory'], ['gilt', 'Gold']], default: 'flat' },
    ],
  },
  'bevel': {
    label: 'Bevel', input: 'faces', output: 'paint',
    hint: 'Carved stone or gold leaf, lit from the top left. Bands become ridges; gaps sink in.', z: -0.5,
    params: [
      { key: 'finish', label: 'Finish', type: 'select', options: [['stone', 'Stone'], ['gilt', 'Gilt']], default: 'stone' },
      { key: 'profile', label: 'Profile', type: 'select', options: [['auto', 'Auto'], ['sunk', 'Sunk'], ['raised', 'Raised']], default: 'auto' },
      { key: 'width', label: 'Rim', type: 'range', min: 0.02, max: 0.3, step: 0.005, default: 0.07 },
      { key: 'base', label: 'Ground', type: 'toggle', default: true },
    ],
  },
  'band-pattern': {
    label: 'Band pattern', input: 'faces', output: 'paint',
    hint: 'Rope, plait or an inline along each band. Plug Bands into it.',
    params: [
      { key: 'style', label: 'Pattern', type: 'select', options: [['twist', 'Rope'], ['braid', 'Plait'], ['inline', 'Inline']], default: 'twist' },
      { key: 'shape', label: 'Strands', type: 'select', options: [['curved', 'Curved'], ['angular', 'Angular']], default: 'curved', when: p => p.style !== 'inline' },
      { key: 'ribbon', label: 'Outlined', type: 'toggle', default: true },
      strandColor,
    ],
  },
  'points': {
    label: 'Points', input: ['tiles', 'faces', 'strands'], output: 'points',
    outputs: [{ port: 'points', type: 'points', label: 'Points' }], paints: false, preview: true,
    detail: p => (PLACES.find(o => o[0] === p.at)?.[1] ?? '').toLowerCase(),
    hint: 'Marks places on tiles, shapes or lines. Plug it into a Stamp.',
    params: [
      { key: 'at', label: 'Where', type: 'menu', options: PLACES, default: 'centres' },
      { key: 'spacing', label: 'Spacing', type: 'range', min: 0.04, max: 1.5, step: 0.01, default: 0.25, when: spaced },
      { key: 'margin', label: 'Clear ends', type: 'range', min: 0, max: 0.5, step: 0.01, default: 0.05, when: p => spaced(p) && p.at !== 'outline' },
      { key: 'facing', label: 'Facing', type: 'select', options: [['along', 'Along'], ['outward', 'Outward'], ['upright', 'Upright']], default: 'along' },
      { key: 'seed', label: 'Seed', type: 'range', min: 1, max: 50, step: 1, default: 1, when: p => p.at === 'scatter' },
    ],
  },
  'stamp': {
    label: 'Stamp', input: 'points', output: 'faces',
    outputs: [{ port: 'shapes', type: 'faces', label: 'Shapes' }, { port: 'lines', type: 'strands', label: 'Lines' }], paints: false, preview: true,
    detail: p => (SYMBOL_LIST.find(o => o[0] === p.symbol)?.[1] ?? '').toLowerCase(),
    hint: 'Puts a symbol on every point. Lines are ribs, veins and glyph strokes. Give the result a Surface.',
    params: [
      { key: 'symbol', label: 'Symbol', type: 'menu', options: SYMBOL_LIST, default: 'star' },
      { key: 'sizeBy', label: 'Size by', type: 'select', options: [['fixed', 'Fixed'], ['room', 'Room'], ['reach', 'Corner']], default: 'fixed' },
      { key: 'size', label: 'Size', type: 'range', vary: true, min: 0.005, max: 1, step: 0.005, default: 0.15, when: p => p.sizeBy === 'fixed' },
      { key: 'fit', label: 'Fill', type: 'range', vary: true, min: 0.05, max: 2, step: 0.01, default: 0.6, when: p => p.sizeBy !== 'fixed' },
      { key: 'n', label: 'Points', type: 'range', min: 0, max: 24, step: 1, zero: 'Auto', default: 0, when: p => ['star', 'polygon'].includes(p.symbol) },
      { key: 'ratio', label: 'Shape', type: 'range', vary: true, min: 0, max: 1, step: 0.01, zero: 'Auto', default: 0.45, when: p => !['polygon', 'dot', 'moon', 'glyph'].includes(p.symbol) },
      { key: 'bend', label: 'Curl', type: 'range', min: -2, max: 2, step: 0.05, default: 0, when: p => p.symbol === 'leaf' },
      { key: 'veins', label: 'Veins', type: 'toggle', default: false, when: p => p.symbol === 'leaf' },
      { key: 'wane', label: 'Phase', type: 'range', vary: true, min: -1, max: 1, step: 0.05, default: -0.4, when: p => p.symbol === 'moon' },
      { key: 'turn', label: 'Turn', type: 'range', min: -180, max: 180, step: 1, default: 0 },
      { key: 'copies', label: 'Ring of', type: 'range', min: 0, max: 24, step: 1, zero: 'Auto', default: 1 },
      { key: 'phase', label: 'Ring turn', type: 'range', min: 0, max: 1, step: 0.05, default: 0, when: p => p.copies !== 1 },
      { key: 'offset', label: 'Offset', type: 'range', min: -1, max: 4, step: 0.05, default: 0 },
      { key: 'mirror', label: 'Pairs', type: 'toggle', default: false },
      { key: 'inside', label: 'Keep inside', type: 'toggle', default: false },
      { key: 'seed', label: 'Seed', type: 'range', min: 1, max: 50, step: 1, default: 1, when: p => p.symbol === 'glyph' || [p.size, p.fit, p.ratio, p.wane].some(v => v?.vary === 'random') },
    ],
  },
  'select': {
    label: 'Select', input: ['tiles', 'faces', 'points'], output: 'same',
    outputs: [{ port: 'matches', type: 'same', label: 'Matches' }, { port: 'rest', type: 'same', label: 'Rest' }], paints: false, preview: true,
    detail: p => (p.by === 'sides' ? `${p.sides} sides` : SELECT_BY.find(o => o[0] === p.by)?.[1].toLowerCase()),
    hint: 'Splits tiles, shapes or points in two, so each part can be treated differently.',
    params: [
      { key: 'by', label: 'By', type: 'menu', options: SELECT_BY, default: 'sides' },
      { key: 'sides', label: 'Sides', type: 'range', min: 1, max: 14, step: 1, default: 4, when: p => p.by === 'sides' },
      { key: 'rank', label: 'Rank', type: 'range', min: 1, max: 12, step: 1, default: 1, when: p => p.by === 'class' },
      { key: 'distance', label: 'Within', type: 'range', min: 0.5, max: 20, step: 0.5, default: 4, when: p => p.by === 'near' },
      { key: 'every', label: 'Every', type: 'range', min: 2, max: 12, step: 1, default: 2, when: p => p.by === 'every' },
      { key: 'start', label: 'Start at', type: 'range', min: 1, max: 12, step: 1, default: 1, when: p => p.by === 'every' },
      { key: 'share', label: 'Share', type: 'range', min: 0, max: 1, step: 0.05, default: 0.5, when: p => p.by === 'random' },
      { key: 'seed', label: 'Seed', type: 'range', min: 1, max: 50, step: 1, default: 1, when: p => p.by === 'random' },
    ],
  },
  'reshape': {
    label: 'Reshape', input: ['tiles', 'faces'], output: 'faces',
    outputs: [{ port: 'shapes', type: 'faces', label: 'Shapes' }], paints: false, preview: true,
    hint: 'Shrinks shapes, rounds their corners, or nests copies inside each other.',
    params: [
      { key: 'inset', label: 'Shrink', type: 'range', min: 0, max: 1, step: 0.01, default: 0.08 },
      { key: 'round', label: 'Round', type: 'range', min: 0, max: 0.6, step: 0.01, default: 0 },
      { key: 'copies', label: 'Copies', type: 'range', min: 1, max: 8, step: 1, default: 1 },
      { key: 'step', label: 'Step', type: 'range', min: 0.02, max: 0.5, step: 0.01, default: 0.1, when: p => p.copies > 1 },
      { key: 'smallest', label: 'Drop below', type: 'range', min: 0, max: 1, step: 0.01, default: 0.05 },
    ],
  },
  'stroke': {
    label: 'Stroke', input: 'strands', output: 'faces',
    outputs: [{ port: 'shapes', type: 'faces', label: 'Shapes' }, { port: 'lines', type: 'strands', label: 'Lines' }], paints: false, preview: true,
    detail: p => (STROKE_PROFILES.find(o => o[0] === p.profile)?.[1] ?? '').toLowerCase(),
    hint: 'Gives lines a width that can taper or swell, like a pen or a stem, or turns them into acanthus leaves with grooves as Lines.',
    params: [
      { key: 'profile', label: 'Width runs', type: 'menu', options: STROKE_PROFILES, default: 'swell' },
      { key: 'width', label: 'Width', type: 'range', min: 0.01, max: 0.6, step: 0.005, default: 0.12 },
      { key: 'thin', label: 'Thin end', type: 'range', min: 0, max: 1, step: 0.05, default: 0.1, when: p => p.profile !== 'even' },
    ],
  },
  'grow': {
    label: 'Grow', input: ['tiles', 'faces'], output: 'strands',
    outputs: [{ port: 'strands', type: 'strands', label: 'Strands' }], paints: false, preview: true,
    detail: p => (GROW_RULES.find(o => o[0] === p.rule)?.[1] ?? '').toLowerCase(),
    hint: 'Grows a scroll or a branching stem inside every shape. Plug it into a Stroke, or into Points to put leaves on it.',
    params: [
      { key: 'rule', label: 'Grows', type: 'select', options: GROW_RULES, default: 'scroll' },
      { key: 'turns', label: 'Turns', type: 'range', min: 0.5, max: 3, step: 0.05, default: 1.5, when: p => p.rule === 'scroll' },
      { key: 'side', label: 'Curls', type: 'select', options: [[1, '↻'], [-1, '↺'], [0, 'Mixed']], default: 1, when: p => p.rule === 'scroll' },
      { key: 'depth', label: 'Forks', type: 'range', min: 0, max: 6, step: 1, default: 4, when: p => p.rule === 'branch' },
      { key: 'spread', label: 'Spread', type: 'range', min: 10, max: 60, step: 1, default: 26, when: p => p.rule === 'branch' },
      { key: 'room', label: 'Min room', type: 'range', min: 0, max: 1, step: 0.01, default: 0.2 },
      { key: 'seed', label: 'Seed', type: 'range', min: 1, max: 50, step: 1, default: 1, when: p => p.rule === 'scroll' && p.side === 0 },
    ],
  },
  'frame': {
    label: 'Frame', input: 'tiles', output: 'tiles',
    outputs: [{ port: 'inside', type: 'tiles', label: 'Inside' }, { port: 'edges', type: 'strands', label: 'Edges' }, { port: 'border', type: 'faces', label: 'Border' }, { port: 'cells', type: 'tiles', label: 'Border tiles' }], paints: false, preview: true,
    detail: p => (FRAME_SHAPES.find(o => o[0] === p.shape)?.[1] ?? '').toLowerCase(),
    hint: 'Frames the pattern: a circle, rectangle, polygon, Gothic arch or stepped opening. Whatever reads Inside stops at the edge (cut paper uses this frame as its paper frame); Border is the band around it, for fills and embellishments.',
    params: [
      { key: 'shape', label: 'Shape', type: 'menu', options: FRAME_SHAPES, default: 'circle' },
      { key: 'size', label: 'Size', type: 'range', min: 0.2, max: 1, step: 0.01, default: 0.9 },
      { key: 'ratio', label: 'Ratio', type: 'menu', options: FRAME_RATIO_LIST.map(r => [r[0], r[1]]), default: '5:4', when: p => p.shape === 'rect' || p.shape === 'oval' },
      { key: 'portrait', label: 'Portrait', type: 'toggle', default: true, when: p => (p.shape === 'rect' || p.shape === 'oval') && p.ratio !== '1:1' },
      { key: 'sides', label: 'Sides', type: 'range', min: 3, max: 12, step: 1, default: 6, when: p => p.shape === 'polygon' },
      { key: 'pointUp', label: 'Point up', type: 'toggle', default: true, when: p => p.shape === 'polygon' },
      { key: 'aspect', label: 'Height', type: 'range', min: 0.5, max: 2, step: 0.05, default: 1.4, when: p => p.shape === 'arch' || p.shape === 'steps' },
      { key: 'steps', label: 'Steps', type: 'range', min: 1, max: 8, step: 1, default: 5, when: p => p.shape === 'steps' },
      { key: 'width', label: 'Border', type: 'range', min: 0.05, max: 2, step: 0.05, default: 0.5 },
      { key: 'cells', label: 'Border tiles', type: 'range', min: 0.5, max: 4, step: 0.25, default: 1 },
    ],
  },
  'surface': {
    label: 'Surface', input: ['tiles', 'faces', 'strands'], output: 'paint',
    detail: p => (isVarying(p.material) ? 'mixed' : MATERIALS[p.material]?.label ?? 'glow'),
    hint: 'Carves shapes, tiles or lines out of stone, metal or gems. All surfaces are lit together as one picture.',
    params: [
      { key: 'material', label: 'Material', type: 'menu', vary: true, options: [...materialOptions, [NO_MATERIAL, 'None (shape only)', 'Other']], default: 'gold' },
      { key: 'profile', label: 'Edge', type: 'menu', options: PROFILES, default: 'chamfer' },
      { key: 'height', label: 'Height', type: 'range', vary: true, min: 0, max: 0.4, step: 0.005, default: 0.06 },
      { key: 'bevel', label: 'Edge width', type: 'range', min: 0.005, max: 0.8, step: 0.005, default: 0.045, when: p => p.profile !== 'flat' },
      { key: 'steps', label: 'Steps', type: 'range', min: 2, max: 8, step: 1, default: 4, when: p => p.profile === 'stepped' },
      { key: 'cut', label: 'Cut in', type: 'toggle', default: false },
      { key: 'lineWidth', label: 'Line width', type: 'range', min: 0.01, max: 0.4, step: 0.005, default: 0.05, when: (p, type) => type === 'strands' },
      { key: 'trim', label: 'Trim', type: 'menu', options: [[NO_MATERIAL, 'None'], ...materialOptions], default: NO_MATERIAL },
      { key: 'trimWidth', label: 'Trim width', type: 'range', min: 0.01, max: 0.2, step: 0.005, default: 0.04, when: p => p.trim !== NO_MATERIAL },
      { key: 'glow', label: 'Glow', type: 'range', min: 0, max: 1, step: 0.05, default: 0 },
      { key: 'glowColor', label: 'Light', type: 'menu', options: [['#ff5a0c', 'Ember'], ['#ffb050', 'Candle'], ['#8fb8ff', 'Moon'], ['#7dffb0', 'Green'], ['#dbe8ff', 'White']], default: '#ffb050', when: p => p.glow > 0 },
      { key: 'glowCore', label: 'Burn', type: 'range', min: 0, max: 1, step: 0.05, default: 0.15, when: p => p.glow > 0 },
      { key: 'seed', label: 'Seed', type: 'range', min: 1, max: 50, step: 1, default: 1, when: p => [p.material, p.height].some(v => v?.vary === 'random') },
    ],
  },
  'cut-paper': {
    label: 'Cut paper', input: 'strands', output: 'region',
    hint: 'The strands above as one solid region. Framed by the Frame node they come from (its Inside), else by the patch outline.',
    params: [
      { key: 'width', label: 'Width', type: 'range', min: 0.02, max: 0.5, step: 0.01, default: 0.1 },
    ],
    fixed: { frame: { shape: 'outline', width: 0.1, ratio: '5:4', portrait: true, size: 0.9 } },
  },
}

// Settings of the picture as a whole, shown while no node is selected and
// saved with the graph (graph.scene). They only affect Surface nodes.
export const SCENE_CONTROLS = [
  { key: 'ground', label: 'Ground', type: 'menu', options: [...materialOptions, [NO_MATERIAL, 'None (see-through)', 'Other']] },
  { key: 'light', label: 'Light', type: 'range', min: 0, max: 355, step: 5 },
  { key: 'lift', label: 'Lift', type: 'range', min: 15, max: 75, step: 1 },
  { key: 'exposure', label: 'Bright', type: 'range', min: 0.5, max: 2, step: 0.05 },
]

export const ADDABLE = ['guides', 'hankin', 'celtic', 'edge', 'kufic', 'knot', 'tile-edges', 'arrange', 'face-fill', 'face-outline', 'echo', 'bevel', 'band-pattern', 'faces-to-tiles', 'cut-paper']

let counter = 0
const newId = layer => `${layer}-${Date.now().toString(36)}-${(counter++).toString(36)}`

export function defaultParams(layer) {
  const ui = LAYER_UI[layer]
  const p = { ...(ui.fixed ?? {}) }
  for (const c of ui.params) p[c.key] = c.default
  if (layer === 'hankin') p.overlap = p.thick
  return p
}

export function makeEntry(layer, over = {}) {
  return { id: newId(layer), layer, visible: true, params: { ...defaultParams(layer), ...over } }
}

// Sets a param; keeps linked params in step (Hankin's overlap follows thick).
export function setParam(entry, key, value) {
  const ui = LAYER_UI[entry.layer]
  const ctl = ui.params.find(c => c.key === key)
  const params = { ...entry.params, [key]: value }
  if (ctl?.also) for (const [k, how] of Object.entries(ctl.also)) if (how === 'same') params[k] = value
  return { ...entry, params }
}

// Which types are available just before position i (for the add menu and
// for flagging a layer that has nothing to read).
export function typesBefore(stack, i) {
  const have = new Set(['none'])
  for (let j = 0; j < i && j < stack.length; j++) have.add(LAYER_UI[stack[j].layer]?.output)
  return have
}

const GOLD = 'rgba(255,196,80,0.95)'
const TEAL = 'rgba(110,230,200,0.9)'

export const PRESETS = [
  { id: 'gaps', label: 'Hankin in the gaps', make: () => [
    makeEntry('tiles'),
    makeEntry('guides'),
    makeEntry('hankin', { theta: 54 * DEG, thick: true, overlap: true, bandWidth: 0.2 }),
    makeEntry('arrange', { mode: 'gap', margin: 0.02 }),
    makeEntry('faces-to-tiles'),
    makeEntry('hankin', { theta: 30 * DEG, color: GOLD }),
  ] },
  { id: 'zellij', label: 'Zellij faces', make: () => [
    makeEntry('tiles'),
    makeEntry('hankin', { theta: 54 * DEG }),
    makeEntry('arrange', { mode: 'centre' }),
    makeEntry('face-fill', { opacity: 0.45 }),
  ] },
  { id: 'celtic-gaps', label: 'Celtic in Hankin gaps', make: () => [
    makeEntry('tiles'),
    makeEntry('hankin', { theta: 54 * DEG, thick: true, overlap: true, bandWidth: 0.24 }),
    makeEntry('arrange', { mode: 'gap', margin: 0.03 }),
    makeEntry('faces-to-tiles'),
    makeEntry('celtic', { width: 0.08, gap: 0.02, color: TEAL }),
  ] },
  { id: 'nested', label: 'Three levels deep', make: () => [
    makeEntry('tiles'),
    makeEntry('hankin', { theta: 54 * DEG, thick: true, overlap: true, bandWidth: 0.16 }),
    makeEntry('arrange', { mode: 'gap', margin: 0.02 }),
    makeEntry('face-fill', { opacity: 0.25 }),
    makeEntry('faces-to-tiles'),
    makeEntry('hankin', { theta: 36 * DEG, thick: true, overlap: true, bandWidth: 0.06, color: GOLD }),
    makeEntry('arrange', { mode: 'gap', margin: 0.01 }),
    makeEntry('faces-to-tiles'),
    makeEntry('hankin', { theta: 45 * DEG, color: TEAL, lineWidth: 1 }),
  ] },
  { id: 'edge-gaps', label: 'Edge arcs in the gaps', make: () => [
    makeEntry('tiles'),
    makeEntry('guides'),
    makeEntry('hankin', { theta: 36 * DEG, thick: true, overlap: true, bandWidth: 0.2 }),
    makeEntry('arrange', { mode: 'gap', margin: 0.02 }),
    makeEntry('faces-to-tiles'),
    makeEntry('edge', { k: 2, color: TEAL }),
  ] },
]

// Stacks are saved as JSON; drop anything the catalogue doesn't know.
export function sanitizeStack(stack) {
  if (!Array.isArray(stack)) return null
  const out = stack.filter(e => e && LAYER_UI[e.layer]).map(e => ({
    id: String(e.id ?? newId(e.layer)), layer: e.layer, visible: e.visible !== false,
    params: { ...defaultParams(e.layer), ...(e.params ?? {}) },
  }))
  return out.length ? out : null
}
