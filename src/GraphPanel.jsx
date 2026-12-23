// Layers tab: a node graph editor. Each node is a layer; nodes expose named
// outputs (a tiling or subtiling has Tiles and Edges, a motif has Strands, Gaps and
// Centres) and you wire an output into another node's input by tapping the
// output, then the input. Shapes (Gaps / Centres) plug straight into a
// motif's Tiles input: they turn into tiles on the wire.
//
// The graph is compiled to a plain engine stack in App (layers/graph.js).

import { useEffect, useMemo, useRef, useState } from 'react'
import { LAYER_UI, setParam } from './layers/catalogue.js'
import {
  GRAPH_LAYERS, GRAPH_PARAMS, GRAPH_PRESETS, MOTIF_LAYERS, NODE_GAP_X, NODE_GAP_Y, NODE_W, TYPE_LABEL,
  accepts, autoLayout, canConnect, connect, disconnect, exportGraph, importGraph, inputOf, makeNode,
  nodeHeight, outputsOf, readersOf, removeNode, tilingOf, updateNode, withTiling,
} from './layers/graph.js'
import { Control } from './LayerControls.jsx'
import { Plug, TYPE_COLOR, TypeIcon } from './TypeIcon.jsx'

const HEAD = 34
const ROW = 24
const PAD = 4
const portY = row => HEAD + PAD + row * ROW + ROW / 2

// What an input says it takes.
const INPUT_LABEL = { tiles: 'Tiles', faces: 'Shapes', strands: 'Strands' }
const INPUT_TAKES = { tiles: 'Tiles, Gaps, Centres or Bands', faces: 'Gaps, Centres or Bands', strands: 'Strands or Edges' }

function nodeType(layer) {
  const outs = outputsOf(layer)
  return outs.length ? outs[0].type : (LAYER_UI[layer]?.output ?? 'paint')
}

// A file name for an exported graph: tiling + local date and time.
function graphFileName(tilingName) {
  const d = new Date()
  const p = n => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
  const slug = (tilingName ?? '').split('—').pop().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase()
  return `starry-graph${slug ? `-${slug}` : ''}-${stamp}.json`
}

function downloadText(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

function wirePath(x1, y1, x2, y2) {
  const dx = Math.max(36, Math.abs(x2 - x1) / 2)
  return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`
}

export default function GraphPanel({ graph, onGraphChange, useGraph, onUseGraphChange, problems, error, tilingName, tilingConfig, tilingScale, tilingGrid }) {
  const [selected, setSelected] = useState(null)
  const [pending, setPending] = useState(null)       // { node, port } waiting for an input
  const [adding, setAdding] = useState(false)
  const [dragPos, setDragPos] = useState(null)       // { id, x, y } while dragging
  const drag = useRef(null)
  const area = useRef(null)
  const [reveal, setReveal] = useState(null)        // node id to scroll into view
  const [fileNote, setFileNote] = useState(null)    // { error?, text } after an import
  const fileInput = useRef(null)

  useEffect(() => {
    if (!reveal) return
    area.current?.querySelector(`[data-id="${CSS.escape(reveal)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
    setReveal(null)
  }, [reveal])

  const byId = useMemo(() => new Map(graph.nodes.map(n => [n.id, n])), [graph])
  const pos = n => (dragPos && dragPos.id === n.id ? { ...n, x: dragPos.x, y: dragPos.y } : n)

  const change = g => { onGraphChange(g); onUseGraphChange(true) }

  // ── Files ─────────────────────────────────────────────────────────────────
  const exportFile = () => {
    downloadText(exportGraph(graph, tilingConfig, tilingName), graphFileName(tilingName))
    setFileNote(null)
  }
  const importFile = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''                 // so picking the same file again still fires
    if (!file) return
    try {
      const { graph: g, dropped } = importGraph(await file.text())
      change(tilingOf(g) ? g : withTiling(g, tilingOf(graph)))
      setSelected(null); setPending(null); setAdding(false)
      setFileNote(dropped > 0
        ? { error: true, text: `Opened ${file.name}, but left out ${dropped} node${dropped > 1 ? 's' : ''} this version doesn’t know.` }
        : null)
    } catch (err) {
      setFileNote({ error: true, text: err.message })
    }
  }

  // ── Wiring ────────────────────────────────────────────────────────────────
  const pendingOut = pending && outputsOf(byId.get(pending.node)?.layer).find(o => o.port === pending.port)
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

  // ── Dragging nodes by their header ───────────────────────────────────────
  const onHeadDown = (e, node) => {
    if (e.button != null && e.button !== 0) return
    drag.current = { id: node.id, sx: e.clientX, sy: e.clientY, x0: node.x, y0: node.y, moved: false }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onHeadMove = e => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    setDragPos({ id: d.id, x: Math.max(0, Math.round(d.x0 + dx)), y: Math.max(0, Math.round(d.y0 + dy)) })
  }
  const onHeadUp = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (d.moved && dragPos) onGraphChange(updateNode(graph, d.id, n => ({ ...n, x: dragPos.x, y: dragPos.y })))
    else setSelected(s => (s === d.id ? null : d.id))
    setDragPos(null)
  }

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
    const outs = outputsOf(src.layer)
    const i = outs.findIndex(o => o.port === n.from.port)
    if (i < 0) continue
    const out = outs[i]
    const inp = inputOf(n.layer)
    const x1 = src.x + NODE_W, y1 = src.y + portY(i)
    const x2 = n.x, y2 = n.y + portY(0)
    wires.push({
      id: n.id, d: wirePath(x1, y1, x2, y2), color: TYPE_COLOR[out.type],
      ok: accepts(inp, out.type), hot: selected === n.id || selected === src.id,
      convert: out.type !== inp && accepts(inp, out.type) && x2 - x1 >= 60 ? `→ ${TYPE_LABEL[inp]}` : null,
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
          {GRAPH_PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <button id="graph-tidy" className="graph-btn" onClick={() => onGraphChange(autoLayout(graph))} title="Tidy the layout">Tidy</button>
        <button id="add-node" className="graph-btn" onClick={() => { setAdding(a => !a); setPending(null) }}>+ Node</button>
        <button id="graph-export" className="graph-btn" onClick={exportFile} title="Save this graph as a file">Export</button>
        <button id="graph-import" className="graph-btn" onClick={() => fileInput.current?.click()} title="Open a saved graph file">Import</button>
        <input id="graph-import-file" ref={fileInput} type="file" accept=".json,application/json" hidden onChange={importFile} />
      </div>

      {fileNote && <div className="layer-error" role="alert" onClick={() => setFileNote(null)}>{fileNote.text}</div>}

      {error && <div className="layer-error" role="alert">{error}</div>}

      {pending && pendingOut && (
        <div className="graph-plugbar" data-type={pendingOut.type}>
          <span className="graph-plugbar-label">
            <Plug type={pendingOut.type} filled /> Plug <b>{LAYER_UI[byId.get(pending.node).layer].label} · {pendingOut.label}</b> into an input, or a new
          </span>
          <span className="graph-plugbar-new">
            {GRAPH_LAYERS.filter(l => accepts(inputOf(l), pendingOut.type)).map(l => (
              <button key={l} id={`plug-${l}`} className="graph-btn" onClick={() => addNode(l, pending)}>
                <TypeIcon type={nodeType(l)} size={12} /> {LAYER_UI[l].label}
              </button>
            ))}
            <button className="graph-btn graph-btn-quiet" onClick={() => setPending(null)}>Cancel</button>
          </span>
        </div>
      )}

      {adding && (
        <div className="graph-plugbar">
          <span className="graph-plugbar-label">Add an unplugged node</span>
          <span className="graph-plugbar-new">
            {GRAPH_LAYERS.map(l => (
              <button key={l} id={`add-${l}`} className="graph-btn" onClick={() => addNode(l)}>
                <TypeIcon type={nodeType(l)} size={12} /> {LAYER_UI[l].label}
              </button>
            ))}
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
            const inp = inputOf(n.layer)
            const outs = outputsOf(n.layer)
            const problem = problems?.get(n.id)
            const src = n.from && byId.get(n.from.node)
            const srcOut = src && outputsOf(src.layer).find(o => o.port === n.from.port)
            const canTake = pending && canConnect(graph, pending.node, pending.port, n.id)
            return (
              <div key={n.id} data-id={n.id} data-layer={n.layer}
                className={`gnode${selected === n.id ? ' selected' : ''}${n.visible ? '' : ' hidden'}${problem ? ' unfed' : ''}${dragPos?.id === n.id ? ' dragging' : ''}`}
                style={{ left: n.x, top: n.y, width: NODE_W, height: nodeHeight(n) }}
                title={problem ?? undefined}>
                <div className="gnode-head" onPointerDown={e => onHeadDown(e, n)} onPointerMove={onHeadMove}
                  onPointerUp={onHeadUp} onPointerCancel={onHeadUp}>
                  <TypeIcon type={nodeType(n.layer)} />
                  <span className="gnode-name">{ui.label}{n.layer === 'tiles' && tilingName ? <small> {tilingName}</small> : null}</span>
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
                {inp !== 'none' && (
                  <button className={`gport gport-in${n.from ? ' wired' : ''}${canTake ? ' can' : ''}${pending && !canTake ? ' cant' : ''}`}
                    data-type={srcOut?.type ?? inp} style={{ top: portY(0) - ROW / 2 }}
                    title={n.from ? 'Tap to unplug' : `Takes ${INPUT_TAKES[inp]}`}
                    onClick={() => clickInput(n)}>
                    <Plug type={srcOut?.type ?? inp} filled={!!n.from} />
                    <span>{INPUT_LABEL[inp]}</span>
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
        <div className="layer-hint graph-hint">
          Tap an output, then an input, to plug them together. Tap a node’s name to edit it; drag it to move it.
        </div>
      )}
    </div>
  )
}

function Inspector({ node, graph, byId, problem, onChange, tilingName, tilingScale, tilingGrid }) {
  const ui = LAYER_UI[node.layer]
  const src = node.from && byId.get(node.from.node)
  const srcOut = src && outputsOf(src.layer).find(o => o.port === node.from.port)
  const ctls = ui.params.filter(c => !c.when || c.when(node.params))
  const set = (k, v) => onChange(updateNode(graph, node.id, n => setParam(n, k, v)))
  return (
    <div className="graph-inspector" data-layer={node.layer}>
      <div className="graph-inspector-head">
        <TypeIcon type={nodeType(node.layer)} />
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
