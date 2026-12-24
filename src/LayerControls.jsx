// One control row for a layer param (range / toggle / select / colour), as
// described by LAYER_UI in layers/catalogue.js. Used by the graph editor's
// inspector.

import { isVarying, VARY_MODES } from './layers/vary.js'

export const SWATCHES = [
  [null, 'White'],
  ['rgba(255,196,80,0.95)', 'Gold'],
  ['rgba(110,230,200,0.9)', 'Teal'],
  ['rgba(255,120,110,0.9)', 'Coral'],
  ['rgba(150,170,255,0.9)', 'Blue'],
]

// A setting that can vary from item to item (layers/vary.js): how it varies,
// then its two ends (numbers) or the choices it picks from.
function VaryControl({ id: owner, params, ctl, onChange }) {
  const v = params[ctl.key]
  const on = isVarying(v)
  const id = `layer-${owner}-${ctl.key}`
  const setMode = mode => {
    if (mode === 'fixed') return onChange(ctl.key, on ? (v.values ? v.values[0] : v.from) : v)
    if (on) return onChange(ctl.key, { ...v, vary: mode })
    if (ctl.type !== 'range') {
      const others = ctl.options.map(o => o[0]).filter(o => o !== v)
      return onChange(ctl.key, { vary: mode, values: [v, others[0]] })
    }
    // Start with a spread of a quarter of the slider either side.
    const q = (ctl.max - ctl.min) / 4, snap = x => Number((Math.round(x / ctl.step) * ctl.step).toFixed(6))
    onChange(ctl.key, { vary: mode, from: snap(Math.max(ctl.min, v - q)), to: snap(Math.min(ctl.max, v + q)) })
  }
  const part = (k, label) => (
    <Control id={`${owner}-${k}`} params={{ [ctl.key]: v[k] }} ctl={{ ...ctl, vary: false, label }}
      onChange={(_, x) => onChange(ctl.key, { ...v, [k]: x })} />
  )
  return (
    <>
      {!on && <Control id={owner} params={params} ctl={{ ...ctl, vary: false }} onChange={onChange} />}
      <div className="prop-row prop-row-sub vary-row">
        <span className="prop-label">{on ? ctl.label : ''}</span>
        <div className="prop-control">
          <select id={`${id}-vary`} className="layer-select vary-select" aria-label={`How ${ctl.label} varies`}
            value={on ? v.vary : 'fixed'} onChange={e => setMode(e.target.value)}>
            <option value="fixed">Same everywhere</option>
            {VARY_MODES.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
          </select>
        </div>
      </div>
      {on && !v.values && <>{part('from', 'from')}{part('to', 'to')}</>}
      {on && v.values && v.values.map((x, i) => (
        <Control key={i} id={`${owner}-v${i}`} params={{ [ctl.key]: x }} ctl={{ ...ctl, vary: false, label: String(i + 1) }}
          onChange={(_, y) => onChange(ctl.key, { ...v, values: v.values.map((z, j) => (j === i ? y : z)) })} />
      ))}
      {on && v.values && (
        <div className="prop-row prop-row-sub">
          <span className="prop-label" />
          <div className="prop-control">
            {v.values.length < 6 && <button id={`${id}-more`} className="graph-btn" onClick={() => onChange(ctl.key, { ...v, values: [...v.values, v.values[v.values.length - 1]] })}>+ Choice</button>}
            {v.values.length > 2 && <button id={`${id}-less`} className="graph-btn graph-btn-quiet" onClick={() => onChange(ctl.key, { ...v, values: v.values.slice(0, -1) })}>Remove last</button>}
          </div>
        </div>
      )}
    </>
  )
}

export function Control({ id: owner, params, ctl, onChange }) {
  if (ctl.vary) return <VaryControl id={owner} params={params} ctl={ctl} onChange={onChange} />
  const v = params[ctl.key]
  const id = `layer-${owner}-${ctl.key}`
  const row = body => (
    <div className="prop-row prop-row-sub">
      <span className="prop-label">{ctl.label}</span>
      <div className="prop-control">{body}</div>
    </div>
  )
  if (ctl.type === 'range') {
    const shown = ctl.zero && v === 0 ? ctl.zero : ctl.deg ? `${(v * 180 / Math.PI).toFixed(1)}°` : (ctl.step >= 1 ? String(v) : Number(v).toFixed(2))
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
  // Long lists (materials) are a drop-down; groups come from the options.
  if (ctl.type === 'menu') {
    const groups = [...new Set(ctl.options.map(o => o[2]))]
    return row(
      <select id={id} className="layer-select" value={v ?? ''} onChange={e => onChange(ctl.key, e.target.value)}>
        {groups.map(g => {
          const opts = ctl.options.filter(o => o[2] === g).map(([val, label]) => <option key={val} value={val}>{label}</option>)
          return g ? <optgroup key={g} label={g}>{opts}</optgroup> : opts
        })}
      </select>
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
