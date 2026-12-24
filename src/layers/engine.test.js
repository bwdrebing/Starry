import { describe, it, expect } from 'vitest'
import { createEngine, createRegistry, keyOf } from './engine.js'
import { builtinRegistry } from './builtin.js'
import { buildDefaultStack } from './defaultStack.js'
import { renderSVG } from './paint.js'
import { generateGirih } from '../girih.js'

function counting() {
  const runs = {}
  const count = id => { runs[id] = (runs[id] ?? 0) + 1 }
  const reg = createRegistry([
    { id: 'src', input: 'none', output: 'tiles', run: (_, p) => { count('src'); return { n: p.n } } },
    { id: 'motif', input: 'tiles', output: 'strands', volatile: p => !!p.animated,
      run: (t, p) => { count('motif'); return { n: t.n * p.k } },
      paint: v => [{ kind: 'stroke', paths: [], style: {}, tag: v.n }] },
    { id: 'deco', input: 'strands', output: 'strands', run: (s) => { count('deco'); return { n: s.n + 1 } },
      paint: v => [{ kind: 'fill', paths: [], style: {}, tag: v.n }] },
  ])
  return { reg, runs }
}

describe('engine: ports, several input types and clips', () => {
  const reg = () => createRegistry([
    { id: 'src', input: 'none', output: 'tiles', run: () => ({ type: 'tiles', n: 1 }) },
    { id: 'split', input: ['tiles', 'faces'], output: 'same',
      run: v => ({ ...v, n: 10, ports: { rest: () => ({ type: 'faces', n: 20, clip: null }) }, clip: ['outline'] }) },
    builtinRegistry().get('port'),
    { id: 'show', input: ['faces', 'tiles'], output: 'paint', run: v => v, paint: v => [{ kind: 'fill', paths: [], n: v.n }] },
  ])

  it('follows the value\'s type, hands on extra outputs, and carries the clip', () => {
    const { byId, ops } = createEngine(reg()).evaluate([
      { id: 'a', layer: 'src' },
      { id: 'b', layer: 'split', input: 'a' },
      { id: 'b~rest', layer: 'port', params: { port: 'rest' }, input: 'b' },
      { id: 'c', layer: 'show', input: 'b' },
      { id: 'd', layer: 'show', input: 'b~rest' },
    ])
    expect(byId.get('b').output).toBe('tiles')
    expect(byId.get('b~rest').output).toBe('faces')
    expect(ops.map(o => [o.n, o.frame ?? null])).toEqual([[10, ['outline']], [20, null]])
  })

  it('an unknown port is an error', () => {
    expect(() => createEngine(reg()).evaluate([
      { id: 'a', layer: 'src' }, { id: 'p', layer: 'port', params: { port: 'nope' }, input: 'a' },
    ])).toThrow(/nope/)
  })
})

describe('engine', () => {
  it('re-evaluating an unchanged stack runs nothing (pan / zoom)', () => {
    const { reg, runs } = counting()
    const eng = createEngine(reg)
    const stack = [
      { id: 'a', layer: 'src', params: { n: 2 } },
      { id: 'b', layer: 'motif', params: { k: 3 } },
    ]
    eng.evaluate(stack)
    eng.evaluate(stack)
    eng.evaluate(stack.map(e => ({ ...e, params: { ...e.params } })))
    expect(runs).toEqual({ src: 1, motif: 1 })
  })

  it('a param change re-runs that layer and what reads it, never the root', () => {
    const { reg, runs } = counting()
    const eng = createEngine(reg)
    const stack = k => [
      { id: 'a', layer: 'src', params: { n: 2 } },
      { id: 'b', layer: 'motif', params: { k } },
      { id: 'c', layer: 'deco' },
    ]
    eng.evaluate(stack(3))
    const r = eng.evaluate(stack(4))
    expect(runs).toEqual({ src: 1, motif: 2, deco: 2 })
    expect(r.results[2].value.n).toBe(9)
  })

  it('a volatile layer re-runs per frame with only its descendants', () => {
    const { reg, runs } = counting()
    const eng = createEngine(reg)
    const stack = [
      { id: 'a', layer: 'src', params: { n: 1 } },
      { id: 'b', layer: 'motif', params: { k: 1, animated: true } },
      { id: 'c', layer: 'deco' },
    ]
    for (let t = 0; t < 5; t++) eng.evaluate(stack, { time: t })
    expect(runs).toEqual({ src: 1, motif: 5, deco: 5 })
    eng.evaluate(stack, { time: 4 })
    expect(runs.motif).toBe(5)
  })

  it('a hidden layer still feeds the next one but paints nothing', () => {
    const { reg } = counting()
    const eng = createEngine(reg)
    const { ops, results } = eng.evaluate([
      { id: 'a', layer: 'src', params: { n: 2 } },
      { id: 'b', layer: 'motif', params: { k: 2 }, visible: false },
      { id: 'c', layer: 'deco' },
    ])
    expect(results[2].value.n).toBe(5)
    expect(ops.map(o => o.tag)).toEqual([5])
  })

  it('missing inputs and unknown layers are errors', () => {
    const { reg } = counting()
    const eng = createEngine(reg)
    expect(() => eng.evaluate([{ layer: 'deco' }])).toThrow(/no strands input/)
    expect(() => eng.evaluate([{ layer: 'nope' }])).toThrow(/unknown layer/)
  })

  it('keyOf: plain data by value, Sets sorted, big arrays by identity', () => {
    expect(keyOf({ b: 1, a: [1, 2] })).toBe(keyOf({ a: [1, 2], b: 1 }))
    expect(keyOf(new Set(['x', 'y']))).toBe(keyOf(new Set(['y', 'x'])))
    const big = Array.from({ length: 100 }, (_, i) => i)
    expect(keyOf(big)).toBe(keyOf(big))
    expect(keyOf(big)).not.toBe(keyOf([...big]))
    expect(keyOf({ f: () => 1 })).toBe(keyOf({ f: () => 2 }))
  })
})

describe('built-in layers', () => {
  const shapes = generateGirih(600, 400, 'db')
  const state = over => ({
    shapes, mode: 'motif', isTruchet: false, debug: false, cutPaper: false, cutWidth: 0.1,
    cutFrame: { shape: 'outline', width: 0.1, ratio: '5:4', portrait: true, size: 0.9 },
    showMotif: true, motifType: 'hankin', theta: Math.PI / 4, delta: 0, thick: false, overlap: false,
    overlapGap: 0.05, bandWidth: 0.2, skip: 0,
    parquet: { direction: 'none', thetaMin: Math.PI / 4, thetaMax: Math.PI / 4, fn: 'wave-ltr', time: 12.5, speed: 1,
      linearAngle: 0, centerX: 0, centerY: 0, ellipseAngle: 0, ellipseMajorScale: 1, ellipseMinorScale: 1 },
    thetaBySides: null, laceria: false, starFill: false, rosetteQ: 1,
    celtic: { ribbon: true, width: 0.18, tension: 0.66, gap: 0.04 }, breaks: new Set(), regionFill: false,
    edge: { k: 1, seed: 1, style: 'line', width: 0.5, weave: false }, rev: 0, hideTiling: false, showAmbo: false,
    ...over,
  })

  it('every default stack evaluates', () => {
    const eng = createEngine(builtinRegistry())
    for (const over of [
      { mode: 'tiling' }, {}, { thick: true, overlap: true, laceria: true, starFill: true },
      { motifType: 'rosette' }, { motifType: 'celtic', regionFill: true, breaks: new Set(['1,1']) },
      { motifType: 'edge', regionFill: true }, { cutPaper: true }, { cutPaper: true, showMotif: false },
      { cutPaper: true, motifType: 'celtic', cutFrame: { shape: 'circle', width: 0.2, size: 0.8 } },
    ]) {
      const { ops } = eng.evaluate(buildDefaultStack(state(over)), { time: 1 })
      expect(ops.length).toBeGreaterThan(0)
    }
  })

  it('the motif stays cached across frames unless parquet is animated', () => {
    const eng = createEngine(builtinRegistry())
    eng.evaluate(buildDefaultStack(state()), { time: 1 })
    const runs = eng.stats.runs
    eng.evaluate(buildDefaultStack(state({ parquet: { ...state().parquet, time: 99 } })), { time: 2 })
    expect(eng.stats.runs).toBe(runs)
  })

  it('truchet tilings and debug fall back to legacy', () => {
    expect(buildDefaultStack(state({ isTruchet: true }))).toBeNull()
    expect(buildDefaultStack(state({ debug: true }))).toBeNull()
  })

  it('SVG export keeps the legacy group ids and leaves guides out', () => {
    const eng = createEngine(builtinRegistry())
    const { ops } = eng.evaluate(buildDefaultStack(state({ thick: true, overlap: true, laceria: true, starFill: true })))
    const svg = renderSVG(ops, 1)
    expect(svg).toContain('<g id="fills"')
    expect(svg).toContain('<g id="centre"')
    expect(svg).not.toContain('rgba(255,255,255,0.1)')
  })

  it('a recursive stack: Hankin in the gaps between Hankin bands', () => {
    const eng = createEngine(builtinRegistry())
    const { results } = eng.evaluate([
      { id: 't', layer: 'tiles', params: { shapes } },
      { id: 'm1', layer: 'hankin', params: { theta: 0.94, thick: true, overlap: true } },
      { id: 'f', layer: 'arrange', params: { mode: 'gap', margin: 0.02 } },
      { id: 't2', layer: 'faces-to-tiles' },
      { id: 'm2', layer: 'hankin', params: { theta: 0.52 } },
    ])
    const inner = results[3].value
    expect(inner.depth).toBe(1)
    expect(inner.refLen).toBe(results[0].value.refLen)
    expect(results[4].value.under.length + results[4].value.over.length).toBeGreaterThan(100)
  })
})

describe('stack panel catalogue', async () => {
  const { PRESETS, LAYER_UI, ADDABLE, makeEntry, setParam, typesBefore, sanitizeStack } = await import('./catalogue.js')
  const shapes = generateGirih(600, 400, 'db')
  const withShapes = stack => stack.map(e => e.layer === 'tiles' ? { ...e, params: { ...e.params, shapes } } : e)

  it('every preset evaluates and paints', () => {
    const eng = createEngine(builtinRegistry())
    for (const p of PRESETS) {
      const { ops } = eng.evaluate(withShapes(p.make()))
      expect(ops.length, p.id).toBeGreaterThan(0)
    }
  })

  it('every catalogue layer is registered', () => {
    const reg = builtinRegistry()
    for (const id of Object.keys(LAYER_UI)) expect(reg.has(id)).toBe(true)
    for (const id of ADDABLE) expect(LAYER_UI[id]).toBeTruthy()
  })

  it('face fills paint under strands that come before them', () => {
    const eng = createEngine(builtinRegistry())
    const { ops } = eng.evaluate(withShapes(PRESETS.find(p => p.id === 'zellij').make()))
    expect(ops[0].kind).toBe('fill')
    expect(ops.at(-1).kind).toBe('stroke')
  })

  it('setParam keeps Hankin overlap with thick; typesBefore tracks outputs', () => {
    const e = setParam(makeEntry('hankin'), 'thick', true)
    expect(e.params.overlap).toBe(true)
    const stack = [makeEntry('tiles'), makeEntry('hankin'), makeEntry('arrange')]
    expect([...typesBefore(stack, 2)]).toEqual(['none', 'tiles', 'strands'])
  })

  it('sanitizeStack drops unknown layers and fills defaults', () => {
    const s = sanitizeStack([{ layer: 'tiles' }, { layer: 'bogus' }, { layer: 'hankin', params: { theta: 1 } }])
    expect(s.map(e => e.layer)).toEqual(['tiles', 'hankin'])
    expect(s[1].params.theta).toBe(1)
    expect(s[1].params.skip).toBe(0)
    expect(sanitizeStack('nope')).toBeNull()
  })
})
