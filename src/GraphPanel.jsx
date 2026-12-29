// Layers tab: a node graph editor. Each node is a layer; nodes expose named
// outputs (a tiling or subtiling has Tiles and Edges, a motif has Strands, Gaps and
// Centres) and you wire an output into another node's input by tapping the
// output, then the input. Shapes (Gaps / Centres) plug straight into a
// motif's Tiles input: they turn into tiles on the wire.
//
// The graph is compiled to a plain engine stack in App (layers/graph.js).

import { useEffect, useMemo, useRef, useState } from 'react'
import { LAYER_UI, SCENE_CONTROLS, setParam } from './layers/catalogue.js'
import {
  addChain, chainsFor, NODE_GROUPS, GRAPH_PARAMS, GRAPH_PRESETS, MOTIF_LAYERS, NODE_GAP_X, NODE_GAP_Y, NODE_W, TYPE_LABEL,
  accepts, arrivesAs, autoLayout, canConnect, connect, disconnect, inputsOf, makeNode, movePaint, nodeHeight, outputsOf,
  paintOrder, readersOf, removeNode, resetPaintOrder, setScene, takesText, tilingOf, updateNode, usesRelief, withTiling,
} from './layers/graph.js'
import { SCENE_DEFAULTS } from './relief/materials.js'
import { Control } from './LayerControls.jsx'
import { Plug, TYPE_COLOR, TypeIcon } from './TypeIcon.jsx'

const HEAD = 34
const ROW = 24
const PAD = 4
const portY = row => HEAD + PAD + row * ROW + ROW / 2

// What an input says it takes.
const inputLabel = layer => { const t = inputsOf(layer); return t.length > 1 ? 'Input' : TYPE_LABEL[t[0]] }

function nodeType(node, graph) {
  const layer = typeof node === 'string' ? node : node.layer
  const outs = outputsOf(node, graph)
  return outs.length ? outs[0].type : (LAYER_UI[layer]?.output ?? 'paint')
}

function wirePath(x1, y1, x2, y2) {
  const dx = Math.max(36, Math.abs(x2 - x1) / 2)
  return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`
}

// Buttons for the nodes that fit, grouped by what they are for.
function NodeMenu({ prefix, fits = () => true, onPick }) {
  return NODE_GROUPS.map(([title, layers]) => {
    const list = layers.filter(fits)
    return list.length > 0 && (
      <span key={title} className="graph-menu-group">
        <span className="graph-menu-title">{title}</span>
        {list.map(l => (
          <button key={l} id={`${prefix}-${l}`} className="graph-btn" onClick={() => onPick(l)}>
            <TypeIcon type={nodeType(l)} size={12} /> {LAYER_UI[l].label}
          </button>
        ))}
      </span>
    )
  })
}

export default function GraphPanel({ graph, onGraphChange, useGraph, onUseGraphChange, problems, error, tilingName, tilingScale, tilingGrid, onExportPNG }) {
  const [selected, setSelected] = useState(null)
  const [pending, setPending] = useState(null)       // { node, port } waiting for an input
  const [adding, setAdding] = useState(false)
  const [dragPos, setDragPos] = useState(null)       // { id, x, y } while dragging
  const drag = useRef(null)
  const area = useRef(null)
  const [reveal, setReveal] = useState(null)        // node id to scroll into view

  useEffect(() => {
    if (!reveal) return
    area.current?.querySelector(`[data-id="${CSS.escape(reveal)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
    setReveal(null)
  }, [reveal])

  const byId = useMemo(() => new Map(graph.nodes.map(n => [n.id, n])), [graph])
  const pos = n => (dragPos && dragPos.id === n.id ? { ...n, x: dragPos.x, y: dragPos.y } : n)

  const change = g => { onGraphChange(g); onUseGraphChange(true) }

  // ── Wiring ────────────────────────────────────────────────────────────────
  const pendingOut = pending && outputsOf(byId.get(pending.node), graph).find(o => o.port === pending.port)
  const clickOutput = (node, port) => {
    setAdding(false)
    setPending(p => (p && p.node === node.id && p.port === port ? null : { node: node.id, port }))
  }
  const clickInput = node => {
    if (pending) {
      if (canConnect(graph, pending.node, pending.port, node.id)) {
        change(connect(graph, pending.node, pending.port, node.id))
        setSelected(node.id)
      }
      setPending(null)
    } else if (node.from) {
      change(disconnect(graph, node.id))
    }
  }

  // Where a new node goes: the column to the right of `src`, under anything
  // already there.
  const placeRightOf = src => {
    const x = (src ? src.x + NODE_W + NODE_GAP_X : 16 + NODE_W + NODE_GAP_X)
    const col = graph.nodes.filter(n => Math.abs(n.x - x) < NODE_W)
    const y = col.length ? Math.max(...col.map(n => n.y + nodeHeight(n))) + NODE_GAP_Y : (src?.y ?? 16)
    return { x, y }
  }

  const addNode = (layer, from = null) => {
    const src = from && byId.get(from.node)
    const node = makeNode(layer, {}, placeRightOf(src))
    if (from) node.from = { node: from.node, port: from.port }
    change({ ...graph, nodes: [...graph.nodes, node] })
    setSelected(node.id)
    setReveal(node.id)
    setPending(null)
    setAdding(false)
  }

  const plugChain = id => {
    const next = addChain(graph, id, pending)
    const added = next.nodes[graph.nodes.length]
    change(next)
    setSelected(added.id)
    setReveal(added.id)
    setPending(null)
  }

  // ── Dragging nodes by their header ───────────────────────────────────────
  // A drag lives on `window`, not the header: moves and the release are seen
  // wherever the pointer goes, even if pointer capture fails or is lost. It
  // ends on release, cancel, lost capture, window blur, a context menu (Mac
  // ctrl-click opens one and swallows the release) or a move with no button
  // held, so a drag can never outlive the press and make the node leap to the
  // cursor later. Escape puts the node back. Positions follow the area's
  // scroll, and the area scrolls by itself while the pointer is near an edge.
  const latest = useRef({})
  latest.current = { graph, onGraphChange }

  const dragPoint = d => {
    const el = area.current
    const dx = d.cx - d.sx + (el ? el.scrollLeft - d.sl : 0)
    const dy = d.cy - d.sy + (el ? el.scrollTop - d.st : 0)
    return { dx, dy, x: Math.max(0, Math.round(d.x0 + dx)), y: Math.max(0, Math.round(d.y0 + dy)) }
  }

  const endDrag = (commit = true) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    d.cleanup()
    if (d.moved) {
      if (commit && d.pos) {
        const { graph: g, onGraphChange: set } = latest.current
        set(updateNode(g, d.id, n => ({ ...n, x: d.pos.x, y: d.pos.y })))
      }
      // The release after a drag must not also count as a click (that would
      // deselect, or toggle a port under the pointer).
      const swallow = ev => { ev.stopPropagation(); ev.preventDefault() }
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
    } else if (commit) {
      setSelected(s => (s === d.id ? null : d.id))
    }
    setDragPos(null)
  }

  const stepDrag = d => {
    const p = dragPoint(d)
    if (!d.moved && Math.hypot(p.dx, p.dy) < 4) return
    d.moved = true
    if (d.pos && d.pos.x === p.x && d.pos.y === p.y) return
    d.pos = { x: p.x, y: p.y }
    setDragPos({ id: d.id, x: p.x, y: p.y })
  }

  // Scroll the area while the pointer sits near (or past) one of its edges.
  const EDGE = 28, MAX_STEP = 14
  const autoScroll = () => {
    const d = drag.current, el = area.current
    if (!d || !el) return
    d.raf = 0
    if (!d.moved) return
    const r = el.getBoundingClientRect()
    const push = (lo, hi, c) => (c < lo + EDGE ? -Math.min(MAX_STEP, (lo + EDGE - c) / 2)
      : c > hi - EDGE ? Math.min(MAX_STEP, (c - hi + EDGE) / 2) : 0)
    const vx = push(r.left, r.right, d.cx), vy = push(r.top, r.bottom, d.cy)
    if (!vx && !vy) return
    const l = el.scrollLeft, t = el.scrollTop
    el.scrollLeft += vx
    el.scrollTop += vy
    if (el.scrollLeft === l && el.scrollTop === t) return
    stepDrag(d)
    d.raf = requestAnimationFrame(autoScroll)
  }

  const onHeadDown = (e, node) => {
    if (!e.isPrimary || (e.button != null && e.button !== 0)) return
    if (e.pointerType === 'mouse' && e.ctrlKey) return   // Mac right-click
    endDrag(false)
    e.preventDefault()           // no text selection or native drag from here
    const el = area.current
    const d = {
      id: node.id, pointerId: e.pointerId, x0: node.x, y0: node.y,
      sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY,
      sl: el?.scrollLeft ?? 0, st: el?.scrollTop ?? 0, moved: false, pos: null, raf: 0,
    }
    const target = e.currentTarget
    const mine = ev => ev.pointerId === d.pointerId
    const move = ev => {
      if (!mine(ev)) return
      // A mouse move with no button held means the release was lost.
      if (ev.pointerType === 'mouse' && !(ev.buttons & 1)) { endDrag(true); return }
      d.cx = ev.clientX; d.cy = ev.clientY
      stepDrag(d)
      if (d.moved && !d.raf) d.raf = requestAnimationFrame(autoScroll)
    }
    const up = ev => { if (mine(ev)) endDrag(true) }
    const cancel = ev => { if (mine(ev)) endDrag(d.moved) }
    const lost = ev => { if (mine(ev) && drag.current === d) endDrag(true) }
    const blur = () => endDrag(true)
    const key = ev => { if (ev.key === 'Escape') { ev.preventDefault(); endDrag(false) } }
    const scroll = () => { if (d.moved) stepDrag(d) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', blur)
    window.addEventListener('contextmenu', blur)
    window.addEventListener('keydown', key)
    el?.addEventListener('scroll', scroll)
    target.addEventListener('lostpointercapture', lost)
    try { target.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
    d.cleanup = () => {
      if (d.raf) cancelAnimationFrame(d.raf)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', blur)
      window.removeEventListener('contextmenu', blur)
      window.removeEventListener('keydown', key)
      el?.removeEventListener('scroll', scroll)
      target.removeEventListener('lostpointercapture', lost)
      try { if (target.hasPointerCapture?.(d.pointerId)) target.releasePointerCapture(d.pointerId) } catch { /* gone */ }
    }
    drag.current = d
  }

  // A drag in progress when the panel unmounts (tab switch) is dropped.
  useEffect(() => () => { drag.current?.cleanup(); drag.current = null }, [])

  // ── Layout extents and wires ─────────────────────────────────────────────
  const placed = graph.nodes.map(pos)
  const width = Math.max(320, ...placed.map(n => n.x + NODE_W + 40))
  const height = Math.max(160, ...placed.map(n => n.y + nodeHeight(n) + 24))
  const placedById = new Map(placed.map(n => [n.id, n]))

  const wires = []
  for (const n of placed) {
    if (!n.from) continue
    const src = placedById.get(n.from.node)
    if (!src) continue
    const outs = outputsOf(src, graph)
    const i = outs.findIndex(o => o.port === n.from.port)
    if (i < 0) continue
    const out = outs[i]
    const inp = arrivesAs(inputsOf(n.layer), out.type)
    const x1 = src.x + NODE_W, y1 = src.y + portY(i)
    const x2 = n.x, y2 = n.y + portY(0)
    wires.push({
      id: n.id, d: wirePath(x1, y1, x2, y2), color: TYPE_COLOR[out.type],
      ok: !!inp, hot: selected === n.id || selected === src.id,
      convert: inp && out.type !== inp && x2 - x1 >= 60 ? `→ ${TYPE_LABEL[inp]}` : null,
      mx: (x1 + x2) / 2, my: (y1 + y2) / 2,
    })
  }

  const sel = selected && byId.get(selected)

  return (
    <div className="graph-panel">
      <div className="graph-toolbar">
        <div className="seg-ctrl">
          <button id="stack-off" className={!useGraph ? 'active' : ''} onClick={() => onUseGraphChange(false)}
            title="Draw from the Motif and Style tabs">Controls</button>
          <button id="stack-on" className={useGraph ? 'active' : ''} onClick={() => onUseGraphChange(true)}
            title="Draw the graph below">Graph</button>
        </div>
        <select id="stack-preset" className="layer-select" value="" aria-label="Start from a preset"
          onChange={e => {
            const p = GRAPH_PRESETS.find(x => x.id === e.target.value)
            if (p) { const g = p.make(); change(tilingOf(g) ? g : withTiling(g, tilingOf(graph))); setSelected(null); setPending(null) }
          }}>
          <option value="">Preset…</option>
          {[null, 'Frames', 'Relief'].map(group => {
            const opts = GRAPH_PRESETS.filter(p => (p.group ?? null) === group).map(p => <option key={p.id} value={p.id}>{p.label}</option>)
            return <optgroup key={group ?? ''} label={group ?? 'Line work'}>{opts}</optgroup>
          })}
        </select>
        <button id="graph-tidy" className="graph-btn" onClick={() => onGraphChange(autoLayout(graph))} title="Tidy the layout">Tidy</button>
        <button id="add-node" className="graph-btn" onClick={() => { setAdding(a => !a); setPending(null) }}>+ Node</button>
      </div>

      {error && <div className="layer-error" role="alert">{error}</div>}

      {pending && pendingOut && (
        <div className="graph-plugbar" data-type={pendingOut.type}>
          <span className="graph-plugbar-label">
            <Plug type={pendingOut.type} filled /> Plug <b>{LAYER_UI[byId.get(pending.node).layer].label} · {pendingOut.label}</b> into an input, or a new
          </span>
          <span className="graph-plugbar-new">
            <NodeMenu prefix="plug" fits={l => accepts(inputsOf(l), pendingOut.type)} onPick={l => addNode(l, pending)} />
            {chainsFor(pendingOut.type).length > 0 && (
              <span className="graph-menu-group">
                <span className="graph-menu-title">Ready-made</span>
                {chainsFor(pendingOut.type).map(c => (
                  <button key={c.id} id={`chain-${c.id}`} className="graph-btn" title={`Adds ${Object.keys(c.nodes).length} nodes`}
                    onClick={() => plugChain(c.id)}>{c.label}</button>
                ))}
              </span>
            )}
            <button className="graph-btn graph-btn-quiet" onClick={() => setPending(null)}>Cancel</button>
          </span>
        </div>
      )}

      {adding && (
        <div className="graph-plugbar">
          <span className="graph-plugbar-label">Add an unplugged node, or tap an output for ready-made sets</span>
          <span className="graph-plugbar-new">
            <NodeMenu prefix="add" onPick={l => addNode(l)} />
            <button className="graph-btn graph-btn-quiet" onClick={() => setAdding(false)}>Cancel</button>
          </span>
        </div>
      )}

      <div ref={area} className={`graph-area${pending ? ' wiring' : ''}`}
        onClick={e => { if (e.target === e.currentTarget || e.target.classList?.contains('graph-surface')) { setSelected(null); setPending(null) } }}>
        <div className="graph-surface" style={{ width, height }}>
          <svg className="graph-wires" width={width} height={height}>
            {wires.map(w => (
              <g key={w.id} className={`graph-wire${w.hot ? ' hot' : ''}`} data-to={w.id}>
                <path d={w.d} stroke={w.color} strokeOpacity={w.hot ? 1 : 0.7} strokeWidth={w.hot ? 2.6 : 2}
                  strokeDasharray={w.ok ? undefined : '4 4'} fill="none" />
                {w.convert && (
                  <g transform={`translate(${w.mx},${w.my})`}>
                    <rect x={-26} y={-9} width={52} height={18} rx={9} fill="rgba(8,8,24,0.95)" stroke={TYPE_COLOR.tiles} strokeOpacity="0.7" />
                    <text x={0} y={4} textAnchor="middle" fontSize="10" fill={TYPE_COLOR.tiles}>{w.convert}</text>
                  </g>
                )}
              </g>
            ))}
          </svg>

          {placed.map(n => {
            const ui = LAYER_UI[n.layer]
            const inp = inputsOf(n.layer)[0]
            const outs = outputsOf(n, graph)
            const problem = problems?.get(n.id)
            const src = n.from && byId.get(n.from.node)
            const srcOut = src && outputsOf(src, graph).find(o => o.port === n.from.port)
            const canTake = pending && canConnect(graph, pending.node, pending.port, n.id)
            return (
              <div key={n.id} data-id={n.id} data-layer={n.layer}
                className={`gnode${selected === n.id ? ' selected' : ''}${n.visible ? '' : ' hidden'}${problem ? ' unfed' : ''}${dragPos?.id === n.id ? ' dragging' : ''}`}
                style={{ left: n.x, top: n.y, width: NODE_W, height: nodeHeight(n) }}
                title={problem ?? undefined}>
                <div className="gnode-head" onPointerDown={e => onHeadDown(e, n)}>
                  <TypeIcon type={nodeType(n, graph)} />
                  <span className="gnode-name">{ui.label}{(n.layer === 'tiles' ? tilingName : ui.detail) && <small> {n.layer === 'tiles' ? tilingName : ui.detail(n.params)}</small>}</span>
                  {problem && <span className="gnode-problem" aria-label={problem}>!</span>}
                  <button className="gnode-eye" aria-label={n.visible ? 'Hide node' : 'Show node'}
                    title={n.visible ? 'Hide (still feeds the nodes it is plugged into)' : 'Show'}
                    onPointerDown={e => e.stopPropagation()}
                    onClick={() => change(updateNode(graph, n.id, m => ({ ...m, visible: !m.visible })))}>
                    {n.visible ? '●' : '○'}
                  </button>
                  {n.layer !== 'tiles' && (
                    <button className="gnode-del" aria-label="Delete node" onPointerDown={e => e.stopPropagation()}
                      onClick={() => { change(removeNode(graph, n.id)); if (selected === n.id) setSelected(null); setPending(null) }}>✕</button>
                  )}
                </div>
                {inp && (
                  <button className={`gport gport-in${n.from ? ' wired' : ''}${canTake ? ' can' : ''}${pending && !canTake ? ' cant' : ''}`}
                    data-type={srcOut?.type ?? inp} style={{ top: portY(0) - ROW / 2 }}
                    title={n.from ? 'Tap to unplug' : `Takes ${takesText(n.layer)}`}
                    onClick={() => clickInput(n)}>
                    <Plug type={srcOut?.type ?? inp} filled={!!n.from} />
                    <span>{inputLabel(n.layer)}</span>
                  </button>
                )}
                {outs.map((o, i) => {
                  const on = pending && pending.node === n.id && pending.port === o.port
                  return (
                    <button key={o.port} data-port={o.port} data-type={o.type}
                      className={`gport gport-out${on ? ' on' : ''}`} style={{ top: portY(i) - ROW / 2 }}
                      title={`Plug ${o.label} into another node`} onClick={() => clickOutput(n, o.port)}>
                      <span>{o.label}</span>
                      <Plug type={o.type} filled={on} />
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>

      {sel ? <Inspector node={sel} graph={graph} byId={byId} problem={problems?.get(sel.id)}
        tilingName={tilingName} tilingScale={tilingScale} tilingGrid={tilingGrid}
        onChange={g => change(g)} /> : (
        <div className="graph-hint">
          <div className="layer-hint">
            Tap an output, then an input, to plug them together. Tap a node’s name to edit it; drag it to move it.
          </div>
          {usesRelief(graph) && (
            <div className="graph-scene">
              <div className="paint-order-head">
                <span>Picture</span>
                <button id="graph-png" className="graph-btn" onClick={onExportPNG}>Save PNG</button>
              </div>
              {SCENE_CONTROLS.map(ctl => <Control key={ctl.key} id="scene" params={{ ...SCENE_DEFAULTS, ...graph.scene }} ctl={ctl}
                onChange={(k, v) => change(setScene(graph, k, v))} />)}
            </div>
          )}
          <PaintOrder graph={graph} byId={byId} onChange={change} onSelect={setSelected} />
        </div>
      )}
    </div>
  )
}

// What covers what: the painting nodes, nearest the viewer first.
function PaintOrder({ graph, byId, onChange, onSelect }) {
  const ids = paintOrder(graph).reverse()
  if (ids.length < 2) return null
  return (
    <div className="paint-order">
      <div className="paint-order-head">
        <span>Drawn on top</span>
        {graph.order && <button id="paint-reset" className="graph-btn graph-btn-quiet" onClick={() => onChange(resetPaintOrder(graph))}>Automatic</button>}
      </div>
      <ol>
        {ids.map((id, i) => {
          const n = byId.get(id)
          const label = LAYER_UI[n.layer].label
          return (
            <li key={id} data-paint={id} className={n.visible ? '' : 'off'}>
              <button className="paint-order-name" onClick={() => onSelect(id)}>
                <TypeIcon type={nodeType(n, graph)} size={12} /> {label}{LAYER_UI[n.layer].detail && <small> {LAYER_UI[n.layer].detail(n.params)}</small>}
              </button>
              <button className="paint-order-move" aria-label={`Move ${label} up`} disabled={i === 0} onClick={() => onChange(movePaint(graph, id, 1))}>↑</button>
              <button className="paint-order-move" aria-label={`Move ${label} down`} disabled={i === ids.length - 1} onClick={() => onChange(movePaint(graph, id, -1))}>↓</button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function Inspector({ node, graph, byId, problem, onChange, tilingName, tilingScale, tilingGrid }) {
  const ui = LAYER_UI[node.layer]
  const src = node.from && byId.get(node.from.node)
  const srcOut = src && outputsOf(src, graph).find(o => o.port === node.from.port)
  const ctls = ui.params.filter(c => !c.when || c.when(node.params, srcOut?.type))
  const set = (k, v) => onChange(updateNode(graph, node.id, n => setParam(n, k, v)))
  return (
    <div className="graph-inspector" data-layer={node.layer}>
      <div className="graph-inspector-head">
        <TypeIcon type={nodeType(node, graph)} />
        <b>{ui.label}</b>
        {node.layer === 'tiles' && <span className="layer-types">{tilingName}</span>}
        {src && srcOut && <span className="layer-types">reads {LAYER_UI[src.layer].label} · {srcOut.label}</span>}
      </div>
      {problem && <div className="layer-error" role="alert">{problem}</div>}
      {ui.hint && <div className="layer-hint">{ui.hint}</div>}
      {ctls.map(ctl => <Control key={ctl.key} id={node.id} params={node.params} ctl={ctl} onChange={set} />)}
      {node.layer === 'tiles' && (
        <>
          {tilingScale}
          <div className="graph-tilings">{tilingGrid}</div>
        </>
      )}
      {/* The gap margin belongs to the motif whose Gaps are read, so show it
          there only while something reads them, and on every node that reads
          them (editing the source's value), never on a node whose own Gaps
          go nowhere. */}
      {src && srcOut?.port === 'gaps' && (
        <Control id={`${node.id}-in`} params={src.params} ctl={GRAPH_PARAMS.gapMargin}
          onChange={(k, v) => onChange(updateNode(graph, src.id, n => setParam(n, k, v)))} />
      )}
      {MOTIF_LAYERS.includes(node.layer) && readersOf(graph, node.id, 'gaps').length > 0 && (
        <Control id={node.id} params={node.params} onChange={set}
          ctl={src && srcOut?.port === 'gaps' ? { ...GRAPH_PARAMS.gapMargin, label: 'Its gaps margin' } : GRAPH_PARAMS.gapMargin} />
      )}
    </div>
  )
}
