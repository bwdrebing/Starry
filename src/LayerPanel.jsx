// Stack panel: build the picture from a list of layers. Each card is one
// layer; it reads the nearest layer above it whose output it takes (tiles,
// strands or faces), so order matters. Hidden layers still feed the next.

import { useState } from 'react'
import { LAYER_UI, ADDABLE, PRESETS, makeEntry, setParam, typesBefore } from './layers/catalogue.js'

const TYPE_LABEL = { tiles: 'tiles', strands: 'strands', faces: 'faces', paint: 'paint', region: 'region', none: '—' }

const SWATCHES = [
  [null, 'White'],
  ['rgba(255,196,80,0.95)', 'Gold'],
  ['rgba(110,230,200,0.9)', 'Teal'],
  ['rgba(255,120,110,0.9)', 'Coral'],
  ['rgba(150,170,255,0.9)', 'Blue'],
]

function Control({ entry, ctl, onChange }) {
  const v = entry.params[ctl.key]
  const id = `layer-${entry.id}-${ctl.key}`
  if (ctl.type === 'range') {
    const shown = ctl.deg ? `${(v * 180 / Math.PI).toFixed(1)}°` : (ctl.step >= 1 ? String(v) : Number(v).toFixed(2))
    return (
      <div className="prop-row prop-row-sub">
        <span className="prop-label">{ctl.label}</span>
        <div className="prop-control">
          <input id={id} type="range" min={ctl.min} max={ctl.max} step={ctl.step} value={v}
            onChange={e => onChange(ctl.key, Number(e.target.value))} />
          <span className="prop-value">{shown}</span>
        </div>
      </div>
    )
  }
  if (ctl.type === 'toggle') {
    return (
      <div className="prop-row prop-row-sub">
        <span className="prop-label">{ctl.label}</span>
        <div className="prop-control">
          <div className="seg-ctrl">
            <button id={`${id}-off`} className={!v ? 'active' : ''} onClick={() => onChange(ctl.key, false)}>Off</button>
            <button id={`${id}-on`} className={v ? 'active' : ''} onClick={() => onChange(ctl.key, true)}>On</button>
          </div>
        </div>
      </div>
    )
  }
  if (ctl.type === 'select') {
    return (
      <div className="prop-row prop-row-sub">
        <span className="prop-label">{ctl.label}</span>
        <div className="prop-control">
          <div className="seg-ctrl">
            {ctl.options.map(([val, label], i) => (
              <button key={i} id={`${id}-${i}`} className={v === val ? 'active' : ''} onClick={() => onChange(ctl.key, val)}>{label}</button>
            ))}
          </div>
        </div>
      </div>
    )
  }
  if (ctl.type === 'color') {
    return (
      <div className="prop-row prop-row-sub">
        <span className="prop-label">{ctl.label}</span>
        <div className="prop-control">
          <div className="layer-swatches">
            {SWATCHES.map(([c, name]) => (
              <button key={name} title={name} aria-label={name}
                className={`layer-swatch${(v ?? null) === c ? ' active' : ''}`}
                style={{ background: c ?? 'rgba(255,255,255,0.85)' }}
                onClick={() => onChange(ctl.key, c)} />
            ))}
          </div>
        </div>
      </div>
    )
  }
  return null
}

export default function LayerPanel({ stack, onStackChange, useStack, onUseStackChange, error }) {
  const [open, setOpen] = useState(() => new Set())
  const [adding, setAdding] = useState(false)

  const update = (i, entry) => onStackChange(stack.map((e, j) => j === i ? entry : e))
  const move = (i, d) => {
    const j = i + d
    if (j < 1 || j >= stack.length) return       // the tiling stays first
    const next = stack.slice()
    ;[next[i], next[j]] = [next[j], next[i]]
    onStackChange(next)
  }
  const remove = i => onStackChange(stack.filter((_, j) => j !== i))
  const toggleOpen = id => setOpen(s => {
    const n = new Set(s)
    n.has(id) ? n.delete(id) : n.add(id)
    return n
  })
  const add = layer => {
    const entry = makeEntry(layer)
    onStackChange([...stack, entry])
    setOpen(s => new Set(s).add(entry.id))
    setAdding(false)
  }
  const have = typesBefore(stack, stack.length)

  return (
    <div className="layer-panel">
      <div className="prop-row">
        <span className="prop-label">Draw</span>
        <div className="prop-control">
          <div className="seg-ctrl">
            <button id="stack-off" className={!useStack ? 'active' : ''} onClick={() => onUseStackChange(false)}
              title="Draw from the Motif and Style tabs">Controls</button>
            <button id="stack-on" className={useStack ? 'active' : ''} onClick={() => onUseStackChange(true)}
              title="Draw the layer stack below">Stack</button>
          </div>
        </div>
      </div>
      <div className="prop-row">
        <span className="prop-label">Start from</span>
        <div className="prop-control">
          <select id="stack-preset" className="layer-select" value=""
            onChange={e => {
              const p = PRESETS.find(x => x.id === e.target.value)
              if (p) { onStackChange(p.make()); onUseStackChange(true); setOpen(new Set()) }
            }}>
            <option value="">Preset…</option>
            {PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>
      </div>
      {error && <div className="layer-error" role="alert">{error}</div>}

      <ol className="layer-list">
        {stack.map((entry, i) => {
          const ui = LAYER_UI[entry.layer]
          const fed = ui.input === 'none' || typesBefore(stack, i).has(ui.input)
          const isOpen = open.has(entry.id)
          const ctls = ui.params.filter(c => !c.when || c.when(entry.params))
          return (
            <li key={entry.id} className={`layer-card${entry.visible ? '' : ' hidden'}${fed ? '' : ' unfed'}`} data-layer={entry.layer}>
              <div className="layer-head">
                <button className="layer-eye" aria-label={entry.visible ? 'Hide layer' : 'Show layer'}
                  title={entry.visible ? 'Hide (still feeds the layers below)' : 'Show'}
                  onClick={() => update(i, { ...entry, visible: !entry.visible })}>
                  {entry.visible ? '●' : '○'}
                </button>
                <button className="layer-name" onClick={() => toggleOpen(entry.id)} disabled={!ctls.length}>
                  {ui.label}
                  <span className="layer-types">{TYPE_LABEL[ui.input]} → {TYPE_LABEL[ui.output]}</span>
                </button>
                {i > 0 && (
                  <span className="layer-actions">
                    <button aria-label="Move up" disabled={i <= 1} onClick={() => move(i, -1)}>↑</button>
                    <button aria-label="Move down" disabled={i >= stack.length - 1} onClick={() => move(i, 1)}>↓</button>
                    <button aria-label="Delete layer" onClick={() => remove(i)}>✕</button>
                  </span>
                )}
              </div>
              {!fed && <div className="layer-hint">Needs {ui.input} from a layer above.</div>}
              {isOpen && (
                <div className="layer-body">
                  {ui.hint && <div className="layer-hint">{ui.hint}</div>}
                  {ctls.map(ctl => (
                    <Control key={ctl.key} entry={entry} ctl={ctl}
                      onChange={(k, v) => update(i, setParam(entry, k, v))} />
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ol>

      {adding ? (
        <div className="layer-add-menu">
          {ADDABLE.map(layer => {
            const ui = LAYER_UI[layer]
            const ok = have.has(ui.input)
            return (
              <button key={layer} id={`add-${layer}`} disabled={!ok} onClick={() => add(layer)}
                title={ok ? ui.hint ?? '' : `Needs ${ui.input} from a layer above`}>
                {ui.label} <span className="layer-types">{TYPE_LABEL[ui.input]} → {TYPE_LABEL[ui.output]}</span>
              </button>
            )
          })}
          <button className="layer-add-cancel" onClick={() => setAdding(false)}>Cancel</button>
        </div>
      ) : (
        <div className="prop-row prop-row-action">
          <button id="add-layer" className="layer-add" onClick={() => setAdding(true)}>+ Add layer</button>
        </div>
      )}
    </div>
  )
}
