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
  'arabesque': {
    label: 'Arabesque', input: 'tiles', output: 'strands',
    hint: 'Scrolling stems with leaves, buds and flowers filling every tile, crossing over and under on the mirror axes.',
    params: [
      { key: 'width', label: 'Scale', type: 'range', min: 0.03, max: 0.2, step: 0.005, default: 0.07 },
      { key: 'stem', label: 'Stem', type: 'range', min: 0.2, max: 0.8, step: 0.02, default: 0.4 },
      { key: 'scrolls', label: 'Scrolls', type: 'range', min: 0, max: 1, step: 0.05, default: 0.5 },
      { key: 'curl', label: 'Curl', type: 'range', min: 0, max: 1, step: 0.05, default: 0.5 },
      { key: 'fill', label: 'Spacing', type: 'range', min: 0.4, max: 2.5, step: 0.05, default: 1.1 },
      { key: 'leaves', label: 'Leaves', type: 'range', min: 0, max: 1, step: 0.05, default: 0.5 },
      { key: 'interlace', label: 'Interlace', type: 'range', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'symmetry', label: 'Symmetry', type: 'select', options: [['full', 'Full'], ['mirror', 'Mirror'], ['none', 'None']], default: 'full' },
      { key: 'vary', label: 'Vary', type: 'toggle', default: false },
      { key: 'seed', label: 'Seed', type: 'range', min: 1, max: 50, step: 1, default: 1 },
      { key: 'look', label: 'Look', type: 'select', options: [['filled', 'Filled'], ['outline', 'Outline']], default: 'filled' },
      { key: 'ink', label: 'Ink', type: 'select', options: [['navy', 'Navy'], ['gold', 'Gold'], ['black', 'Black'], ['tiles', 'Tiles']], default: 'navy', when: p => p.look !== 'outline' },
      { key: 'ground', label: 'Ground', type: 'select', options: [['cream', 'Cream'], ['dark', 'Dark'], ['tiles', 'Tiles'], ['none', 'None']], default: 'cream', when: p => p.look !== 'outline' },
    ],
  },
  'nouveau': {
    label: 'Art nouveau', input: 'tiles', output: 'strands',
    hint: 'Whiplash curves that fill every tile, as pointed three-cornered coils or flowing strands, round flowers and leaves drawn to fit their tile.',
    params: [
      { key: 'fill', label: 'Fill', type: 'select', options: [['both', 'Both'], ['curves', 'Curves'], ['plants', 'Plants']], default: 'both' },
      { key: 'plant', label: 'Plant', type: 'select', options: [['flower', 'Flower'], ['tulip', 'Tulip'], ['leaf', 'Leaf'], ['mixed', 'Mixed']], default: 'flower', when: p => p.fill !== 'curves' },
      { key: 'where', label: 'Plants in', type: 'select', options: [['auto', 'Auto'], ['small', 'Small tiles'], ['large', 'Large tiles']], default: 'auto', when: p => (p.fill ?? 'both') === 'both' },
      { key: 'curve', label: 'Curves', type: 'select', options: [['coil', 'Pointed'], ['flow', 'Flowing']], default: 'coil', when: p => p.fill !== 'plants' },
      { key: 'flow', label: 'Flow', type: 'select', options: [['mirror', 'Mirrored'], ['pin', 'Pinwheel']], default: 'mirror', when: p => p.fill !== 'plants' },
      { key: 'strands', label: 'Strands', type: 'range', min: 1, max: 7, step: 1, default: 3, when: p => p.fill !== 'plants' && p.curve === 'flow' },
      { key: 'weight', label: 'Weight', type: 'range', min: 0.25, max: 0.85, step: 0.01, default: 0.62, when: p => p.fill !== 'plants' },
      { key: 'curl', label: 'Curl', type: 'range', min: 0.2, max: 1.8, step: 0.05, default: 1, when: p => p.fill !== 'plants' },
      { key: 'reach', label: 'Spiral', type: 'range', min: 0.28, max: 0.56, step: 0.01, default: 0.42, when: p => p.fill !== 'plants' && p.curve === 'flow' },
      { key: 'berries', label: 'Berries', type: 'toggle', default: true, when: p => p.fill !== 'plants' && p.curve === 'flow' },
      { key: 'bloom', label: 'Centre', type: 'select', options: [['lily', 'Lily'], ['poppy', 'Poppy'], ['none', 'None']], default: 'lily', when: p => p.fill !== 'plants' },
      { key: 'scheme', label: 'Colours', type: 'select', options: [['glaze', 'Glazed'], ['gold', 'Gold'], ['paper', 'Paper'], ['blush', 'Blush'], ['green', 'Green'], ['tiles', 'Tiles']], default: 'glaze' },
      { key: 'style', label: 'Line', type: 'select', options: [['solid', 'Solid'], ['outline', 'Outlined']], default: 'outline' },
    ],
  },
  'leaves': {
    label: 'Leaves', input: 'tiles', output: 'strands',
    hint: 'Leaves drawn to fit every tile: one leaf blown up to its edges with deep inlets, one into each corner, a sprig, or a single leaf. Ground off lays them over other layers.',
    params: [
      { key: 'layout', label: 'Layout', type: 'select', options: [['inflated', 'Inflated'], ['rosette', 'Rosette'], ['sprig', 'Sprig'], ['single', 'Single'], ['auto', 'Mixed']], default: 'inflated' },
      { key: 'edge', label: 'Edge', type: 'select', options: [['smooth', 'Smooth'], ['toothed', 'Toothed'], ['lobed', 'Lobed']], default: 'smooth' },
      { key: 'size', label: 'Size', type: 'range', min: 0.4, max: 1, step: 0.02, default: 0.94 },
      { key: 'inlets', label: 'Inlets', type: 'range', min: 0, max: 1, step: 0.05, default: 0.75, when: p => (p.layout ?? 'inflated') === 'inflated' },
      { key: 'mouth', label: 'Inlet width', type: 'range', min: 0, max: 1, step: 0.05, default: 0.45, when: p => (p.layout ?? 'inflated') === 'inflated' },
      { key: 'drops', label: 'Round ends', type: 'toggle', default: false, when: p => (p.layout ?? 'inflated') === 'inflated' },
      { key: 'sway', label: 'Sway', type: 'range', min: 0, max: 1, step: 0.05, default: 0.35 },
      { key: 'veins', label: 'Veins', type: 'toggle', default: true },
      { key: 'berries', label: 'Berries', type: 'toggle', default: true, when: p => (p.layout ?? 'inflated') !== 'inflated' },
      { key: 'scheme', label: 'Colours', type: 'select', options: [['forest', 'Forest'], ['autumn', 'Autumn'], ['glaze', 'Glazed'], ['gold', 'Gold'], ['paper', 'Paper'], ['tiles', 'Tiles']], default: 'forest' },
      { key: 'style', label: 'Line', type: 'select', options: [['solid', 'Solid'], ['outline', 'Outlined']], default: 'solid' },
      { key: 'shade', label: 'Two-tone', type: 'toggle', default: true },
      { key: 'ground', label: 'Ground', type: 'toggle', default: true },
    ],
  },
  'flowers': {
    label: 'Flowers', input: 'tiles', output: 'strands',
    hint: 'One off-centre flower per tile whose petals share out the whole tile, with leading between them like cloisonné.',
    params: [
      { key: 'petals', label: 'Petals (0 = auto)', type: 'range', min: 0, max: 9, step: 1, default: 0 },
      { key: 'open', label: 'Open', type: 'range', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'big', label: 'Big petal', type: 'range', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'sway', label: 'Sway', type: 'range', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'offset', label: 'Off centre', type: 'range', min: 0, max: 1, step: 0.05, default: 0.5 },
      { key: 'ruffle', label: 'Ruffle', type: 'range', min: 0, max: 1, step: 0.05, default: 0.4 },
      { key: 'eye', label: 'Eye', type: 'toggle', default: true },
      { key: 'turn', label: 'Facing', type: 'select', options: [['vary', 'Vary'], ['same', 'Same way']], default: 'vary' },
      { key: 'seed', label: 'Seed', type: 'range', min: 1, max: 50, step: 1, default: 1 },
      { key: 'scheme', label: 'Colours', type: 'select', options: [['blush', 'Blush'], ['narcissus', 'Narcissus'], ['iris', 'Iris'], ['sage', 'Sage'], ['ink', 'Ink'], ['tiles', 'Tiles']], default: 'iris' },
      { key: 'weight', label: 'Line', type: 'range', min: 0.01, max: 0.1, step: 0.005, default: 0.04 },
      { key: 'rim', label: 'Light rim', type: 'toggle', default: true },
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
      { key: 'profile', label: 'Profile', type: 'select', options: [['auto', 'Auto'], ['sunk', 'Sunk'], ['raised', 'Raised'], ['pillow', 'Pillow']], default: 'auto' },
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
}

export const ADDABLE = ['guides', 'hankin', 'celtic', 'edge', 'kufic', 'knot', 'arabesque', 'nouveau', 'leaves', 'flowers', 'tile-edges', 'arrange', 'face-fill', 'face-outline', 'echo', 'bevel', 'band-pattern', 'faces-to-tiles', 'cut-paper']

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
