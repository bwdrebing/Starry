// The layer type language: each data type has a colour, a glyph and a plug
// shape, used on graph ports and wires so it's clear what fits where.
//   Tiles   blue  hexagon       square plug
//   Strands gold  crossing      round plug
//   Shapes  teal  4-point star  diamond plug
//   Points  violet three dots     triangle plug
//   Paint   coral brush         end cap

export const TYPE_COLOR = {
  tiles: '#5aa2f5',
  strands: '#ffc94d',
  faces: '#3fd1a0',
  points: '#cf9bff',
  paint: '#ff8f70',
  region: '#ff8f70',
}

export function TypeIcon({ type, size = 14 }) {
  const c = TYPE_COLOR[type] ?? 'rgba(255,255,255,0.5)'
  const common = { width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': true, className: 'type-icon' }
  if (type === 'tiles') return (
    <svg {...common}><path d="M8 1.5 13.6 4.75v6.5L8 14.5 2.4 11.25v-6.5Z" fill="none" stroke={c} strokeWidth="1.6" strokeLinejoin="round" /></svg>
  )
  if (type === 'strands') return (
    <svg {...common}><path d="M2.5 3.5 13.5 12.5M2.5 12.5 6.6 9.1M9.4 6.9l4.1-3.4" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" /></svg>
  )
  if (type === 'faces') return (
    <svg {...common}><path d="M8 1.5 9.7 6.3 14.5 8 9.7 9.7 8 14.5 6.3 9.7 1.5 8 6.3 6.3Z" fill={c} fillOpacity="0.35" stroke={c} strokeWidth="1.3" strokeLinejoin="round" /></svg>
  )
  if (type === 'points') return (
    <svg {...common}>{[[8, 3.6], [3.6, 11.6], [12.4, 11.6]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.1" fill={c} fillOpacity="0.35" stroke={c} strokeWidth="1.3" />)}</svg>
  )
  return (
    <svg {...common}><path d="M10.5 2.5 13.5 5.5 7.5 11.5 4.5 8.5ZM4.5 8.5 3 13l4.5-1.5" fill="none" stroke={c} strokeWidth="1.5" strokeLinejoin="round" /></svg>
  )
}

// The plug at a port: square (tiles), round (strands), diamond (shapes),
// triangle (points).
export function Plug({ type, filled }) {
  const c = TYPE_COLOR[type] ?? '#888'
  const fill = filled ? c : 'rgba(8,8,24,0.95)'
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className="plug">
      {type === 'tiles' && <rect x="2" y="2" width="8" height="8" rx="1" fill={fill} stroke={c} strokeWidth="1.6" />}
      {type === 'strands' && <circle cx="6" cy="6" r="4" fill={fill} stroke={c} strokeWidth="1.6" />}
      {type === 'faces' && <path d="M6 1.3 10.7 6 6 10.7 1.3 6Z" fill={fill} stroke={c} strokeWidth="1.6" />}
      {type === 'points' && <path d="M2 1.6 10.4 6 2 10.4Z" fill={fill} stroke={c} strokeWidth="1.6" strokeLinejoin="round" />}
      {(type === 'paint' || type === 'region') && <rect x="1.5" y="3.5" width="9" height="5" rx="2.5" fill={fill} stroke={c} strokeWidth="1.6" />}
    </svg>
  )
}
