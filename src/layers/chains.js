// Ready-made sets of wired nodes, offered while an output is being plugged in.
// Nodes are listed by name like the relief presets (reliefPresets.js); 'in'
// stands for the output they are plugged into. `for` lists the types a set
// makes sense on, where that is narrower than what its nodes can read.

export const CHAINS = [
  { id: 'runes', label: 'Runes on bands', for: ['faces', 'strands'], nodes: {
    strap: ['surface', { material: 'iron', height: 0.07, bevel: 0.035 }, 'in'],
    spots: ['points', { at: 'along', spacing: 0.13, margin: 0.06, facing: 'upright' }, 'in'],
    glyphs: ['stamp', { symbol: 'glyph', size: 0.15 }, 'spots.points'],
    inlay: ['surface', { material: 'gold', height: 0.02, bevel: 0.011, cut: true, lineWidth: 0.025 }, 'glyphs.lines'],
  } },
  { id: 'studs', label: 'Studs along', for: ['faces', 'strands'], nodes: {
    spots: ['points', { at: 'along', spacing: 0.3 }, 'in'],
    studs: ['stamp', { symbol: 'dot', size: 0.06 }, 'spots.points'],
    gold: ['surface', { material: 'gold', profile: 'round', height: 0.07, bevel: 0.06 }, 'studs.shapes'],
  } },
  { id: 'leaves', label: 'Leaves along', for: ['strands'], nodes: {
    spots: ['points', { at: 'along', spacing: 0.15, margin: 0 }, 'in'],
    leaves: ['stamp', { symbol: 'leaf', size: 0.22, ratio: 0.41, turn: 36, bend: -0.45, mirror: true }, 'spots.points'],
    gold: ['surface', { material: 'palegold', profile: 'round', height: 0.04, bevel: 0.04 }, 'leaves.shapes'],
    ribs: ['surface', { material: 'none', height: 0.008, bevel: 0.004, cut: true, lineWidth: 0.01 }, 'leaves.lines'],
  } },
  { id: 'gems', label: 'Gem in each', for: ['tiles', 'faces'], nodes: {
    hearts: ['points', { at: 'centres' }, 'in'],
    stones: ['stamp', { symbol: 'polygon', sizeBy: 'room', fit: 0.5, n: 0 }, 'hearts.points'],
    ruby: ['surface', { material: 'ruby', profile: 'gem', height: 0.14, bevel: 0.16, trim: 'gold', trimWidth: 0.04 }, 'stones.shapes'],
  } },
  { id: 'flowers', label: 'Flower on each corner', for: ['tiles', 'faces'], nodes: {
    corners: ['points', { at: 'corners' }, 'in'],
    petals: ['stamp', { symbol: 'leaf', size: 0.3, copies: 5, ratio: 0.55 }, 'corners.points'],
    eyes: ['stamp', { symbol: 'dot', size: 0.05 }, 'corners.points'],
    white: ['surface', { material: 'pearl', profile: 'round', height: 0.04, bevel: 0.05 }, 'petals.shapes'],
    gold: ['surface', { material: 'palegold', profile: 'round', height: 0.04, bevel: 0.035 }, 'eyes.shapes'],
  } },
  { id: 'scrolls', label: 'Leafy scrolls', for: ['tiles', 'faces'], nodes: {
    scrolls: ['grow', { turns: 1.5 }, 'in'],
    stems: ['stroke', { profile: 'taper', width: 0.075, thin: 0.3 }, 'scrolls.strands'],
    spots: ['points', { at: 'along', spacing: 0.17, margin: 0.3 }, 'scrolls.strands'],
    leaves: ['stamp', { symbol: 'leaf', size: 0.2, ratio: 0.44, turn: 42, bend: -0.9, mirror: true }, 'spots.points'],
    gold: ['surface', { material: 'palegold', profile: 'round', height: 0.03, bevel: 0.02 }, 'stems.shapes'],
    green: ['surface', { material: 'leaf', profile: 'round', height: 0.025, bevel: 0.03 }, 'leaves.shapes'],
  } },
  { id: 'acanthus', label: 'Acanthus scrolls', for: ['tiles', 'faces'], nodes: {
    scrolls: ['grow', { turns: 1.6 }, 'in'],
    foliage: ['stroke', { profile: 'acanthus', width: 0.34, thin: 0.4 }, 'scrolls.strands'],
    gold: ['surface', { material: 'gold', profile: 'round', height: 0.06, bevel: 0.06 }, 'foliage.shapes'],
    grooves: ['surface', { material: 'none', height: 0.018, bevel: 0.01, cut: true, lineWidth: 0.014 }, 'foliage.lines'],
  } },
  { id: 'terraces', label: 'Stepped terraces', for: ['tiles', 'faces'], nodes: {
    rings: ['reshape', { inset: 0.05, copies: 4, step: 0.1 }, 'in'],
    stone: ['surface', { material: 'granite', height: 0.05, bevel: 0.03 }, 'rings.shapes'],
  } },
]
