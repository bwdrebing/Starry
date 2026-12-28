// What the stack panel offers: each layer's label, default params and the
// controls that edit them, plus ready-made stacks to start from.
//
// Params are stored in engine units (θ in radians, widths as fractions of
// the root reference length); a control with `deg: true` shows degrees.

const DEG = Math.PI / 180
const strandColor = { key: 'color', label: 'Colour', type: 'color', default: null }

export const LAYER_UI = {
  'tiles': {
    label: 'Tiling', input: 'none', output: 'tiles',
    hint: 'The base tiling everything else is built on.',
    params: [
      { key: 'view', label: 'Fill', type: 'select', options: [['none', 'Off'], ['tiling', 'Coloured']], default: 'none' },
    ],
    // The tiling's config string; null follows the one picked in the Tiling tab.
    fixed: { config: null },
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
      { key: 'tension', label: 'Tension', type: 'range', min: 0.2, max: 1.2, step: 0.01, default: 0.66 },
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
    hint: 'A Celtic knot in every tile: square cells knotted at 45°, closed inside the tile.',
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
    hint: 'Colours faces by shape, under the strands.',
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
    hint: 'Carved stone or gold leaf, lit from the top left. Bands become ridges; gaps sink in.',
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
  'cut-paper': {
    label: 'Cut paper', input: 'strands', output: 'region',
    hint: 'The strands above as one solid region.',
    params: [
      { key: 'width', label: 'Width', type: 'range', min: 0.02, max: 0.5, step: 0.01, default: 0.1 },
    ],
    fixed: { frame: { shape: 'outline', width: 0.1, ratio: '5:4', portrait: true, size: 0.9 } },
  },
  'dome': {
    label: 'Dome', input: 'strands', output: 'paint',
    hint: 'Lifts the pattern into a vault of small domes: the centre tile highest, each ring a step lower, every tile curved. Plug any motif’s Strands (or a tiling’s Edges) into it, and hide that motif’s node (●) so the flat pattern stays out of the picture.',
    params: [
      { key: 'tilt', label: 'Tilt', type: 'range', min: 0, max: 90 * DEG, step: 1 * DEG, deg: true, default: 35 * DEG },
      { key: 'turn', label: 'Turn', type: 'range', min: 0, max: 360 * DEG, step: 1 * DEG, deg: true, default: 0 },
      { key: 'look', label: 'View', type: 'select', options: [['inside', 'From below'], ['outside', 'From above']], default: 'inside' },
      { key: 'slice', label: 'Slice', type: 'toggle', default: false },
      { key: 'tiers', label: 'Rings', type: 'select', options: [['smooth', 'Smooth'], ['rings', 'Stepped']], default: 'smooth' },
      { key: 'height', label: 'Height', type: 'range', min: 0.1, max: 1.5, step: 0.01, default: 0.9 },
      { key: 'point', label: 'Point', type: 'range', min: 0, max: 1, step: 0.01, default: 0.25 },
      { key: 'cell', label: 'Cell curve', type: 'range', min: -0.6, max: 0.6, step: 0.01, default: 0.25 },
      { key: 'size', label: 'Radius', type: 'range', min: 0.2, max: 1.2, step: 0.01, default: 0.9 },
      { key: 'surface', label: 'Surface', type: 'select', options: [['stone', 'Stone'], ['plaster', 'Plaster'], ['gilt', 'Gilt'], ['tiles', 'Tiles']], default: 'stone' },
      strandColor,
      { key: 'lineWidth', label: 'Line', type: 'range', min: 0.5, max: 4, step: 0.1, default: 1.5 },
      { key: 'backdrop', label: 'Cover flat', type: 'toggle', default: false },
      { key: 'paper', label: 'Paper', type: 'select', options: [['off', 'Off'], ['z', 'Layers'], ['x', 'X ribs'], ['y', 'Y ribs'], ['xy', 'X + Y'], ['relief', 'Relief']], default: 'off' },
      { key: 'count', label: 'Ribs', type: 'range', min: 3, max: 40, step: 1, default: 12, when: p => ['x', 'y', 'xy'].includes(p.paper) },
      { key: 'squish', label: 'Depth', type: 'range', min: 0.05, max: 1, step: 0.01, default: 0.3, when: p => p.paper === 'relief' },
      { key: 'paperMm', label: 'Card mm', type: 'range', min: 0.3, max: 6, step: 0.1, default: 1.5, when: p => p.paper && p.paper !== 'off' },
      { key: 'domeMm', label: 'Width mm', type: 'range', min: 50, max: 600, step: 10, default: 200, when: p => p.paper && p.paper !== 'off' },
    ],
  },
}

export const ADDABLE = ['guides', 'hankin', 'celtic', 'edge', 'kufic', 'knot', 'tile-edges', 'arrange', 'face-fill', 'face-outline', 'echo', 'bevel', 'band-pattern', 'faces-to-tiles', 'cut-paper', 'dome']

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
