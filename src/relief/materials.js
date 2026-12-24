// Materials for the relief renderer: one shared table.
//
// color: base colour (sRGB). metal: 0 dielectric, 1 metal (reflections take
// the base colour). spec: highlight strength. gloss: highlight exponent
// (higher is tighter). stone: how rough and mottled the surface is. hammer:
// 1 for a dimpled, hand-beaten surface.

const m = (label, group, color, metal, spec, gloss, stone = 0, hammer = 0) =>
  ({ label, group, color, metal, spec, gloss, stone, hammer })

export const MATERIALS = {
  granite: m('Granite', 'Stone', '#54565e', 0, 0.12, 12, 0.5),
  basalt: m('Basalt', 'Stone', '#25272d', 0, 0.15, 14, 0.4),
  slate: m('Slate', 'Stone', '#39424d', 0, 0.15, 14, 0.35),
  sandstone: m('Sandstone', 'Stone', '#8a7355', 0, 0.08, 8, 0.5),
  marble: m('Marble', 'Stone', '#cfc9bd', 0, 0.25, 30, 0.12),
  wood: m('Wood', 'Stone', '#4a3220', 0, 0.12, 12, 0.3),
  gold: m('Gold', 'Metal', '#d79a35', 1, 0.9, 26),
  palegold: m('Pale gold', 'Metal', '#e8cd86', 1, 0.9, 30),
  bronze: m('Bronze', 'Metal', '#a2602b', 1, 0.75, 20),
  copper: m('Copper', 'Metal', '#b8633f', 1, 0.8, 22),
  iron: m('Iron', 'Metal', '#555a63', 1, 0.6, 16, 0.08),
  silver: m('Silver', 'Metal', '#cfd9e4', 1, 0.95, 34),
  hammeredbronze: m('Hammered bronze', 'Metal', '#ab6a31', 1, 0.8, 18, 0.03, 1),
  hammerediron: m('Hammered iron', 'Metal', '#5c626c', 1, 0.7, 16, 0.05, 1),
  ruby: m('Ruby', 'Gem', '#b3121f', 0, 1.2, 60),
  emerald: m('Emerald', 'Gem', '#0e8a55', 0, 1.2, 60),
  sapphire: m('Sapphire', 'Gem', '#1e4fc2', 0, 1.2, 60),
  amber: m('Amber', 'Gem', '#e08a1a', 0, 1.2, 60),
  pearl: m('Pearl', 'Gem', '#efe9e2', 0, 0.8, 30),
  night: m('Night', 'Enamel', '#0b1430', 0, 0.05, 10),
  midnight: m('Midnight', 'Enamel', '#101c44', 0, 0.1, 14),
  forest: m('Forest', 'Enamel', '#12352c', 0, 0.12, 14, 0.04),
  teal: m('Teal', 'Enamel', '#17505a', 0, 0.4, 30),
  moss: m('Moss', 'Enamel', '#2f6a48', 0, 0.35, 24),
  leaf: m('Leaf', 'Enamel', '#4f9460', 0, 0.35, 24),
  autumn: m('Autumn', 'Enamel', '#d98f2b', 0.4, 0.5, 24),
}

export const materialOf = id => MATERIALS[id] ?? MATERIALS.gold

// '#rrggbb' → linear-light [r, g, b].
export const linear = hex => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2)

// Defaults for the picture as a whole. ground: a material, or 'none' to leave
// everything outside the shapes transparent. light: compass direction the
// light comes from (degrees clockwise from the top); lift: its height above
// the picture (degrees).
export const SCENE_DEFAULTS = Object.freeze({ ground: 'basalt', light: 320, lift: 36, exposure: 1 })

export function lightVector({ light, lift }) {
  const a = light * Math.PI / 180, e = lift * Math.PI / 180
  return [Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)]
}
