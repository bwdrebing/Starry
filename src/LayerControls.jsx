// One control row for a layer param (range / toggle / select / colour), as
// described by LAYER_UI in layers/catalogue.js. Used by the graph editor's
// inspector.

export const SWATCHES = [
  [null, 'White'],
  ['rgba(255,196,80,0.95)', 'Gold'],
  ['rgba(110,230,200,0.9)', 'Teal'],
  ['rgba(255,120,110,0.9)', 'Coral'],
  ['rgba(150,170,255,0.9)', 'Blue'],
]

export function Control({ id: owner, params, ctl, onChange }) {
  const v = params[ctl.key]
  const id = `layer-${owner}-${ctl.key}`
  const row = body => (
    <div className="prop-row prop-row-sub">
      <span className="prop-label">{ctl.label}</span>
      <div className="prop-control">{body}</div>
    </div>
  )
  if (ctl.type === 'range') {
    const shown = ctl.deg ? `${(v * 180 / Math.PI).toFixed(1)}°` : (ctl.step >= 1 ? String(v) : Number(v).toFixed(2))
    return row(<>
      <input id={id} type="range" min={ctl.min} max={ctl.max} step={ctl.step} value={v}
        onChange={e => onChange(ctl.key, Number(e.target.value))} />
      <span className="prop-value">{shown}</span>
    </>)
  }
  if (ctl.type === 'toggle') {
    return row(
      <div className="seg-ctrl">
        <button id={`${id}-off`} className={!v ? 'active' : ''} onClick={() => onChange(ctl.key, false)}>Off</button>
        <button id={`${id}-on`} className={v ? 'active' : ''} onClick={() => onChange(ctl.key, true)}>On</button>
      </div>
    )
  }
  if (ctl.type === 'select') {
    return row(
      <div className="seg-ctrl">
        {ctl.options.map(([val, label], i) => (
          <button key={i} id={`${id}-${i}`} className={v === val ? 'active' : ''} onClick={() => onChange(ctl.key, val)}>{label}</button>
        ))}
      </div>
    )
  }
  if (ctl.type === 'color') {
    return row(
      <div className="layer-swatches">
        {SWATCHES.map(([c, name]) => (
          <button key={name} title={name} aria-label={name}
            className={`layer-swatch${(v ?? null) === c ? ' active' : ''}`}
            style={{ background: c ?? 'rgba(255,255,255,0.85)' }}
            onClick={() => onChange(ctl.key, c)} />
        ))}
      </div>
    )
  }
  return null
}
