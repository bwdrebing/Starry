// The layer engine.
//
// A layer is a pure converter between geometry types (see types.js):
//
//   {
//     id: 'hankin',
//     input: 'tiles',             // 'none' | 'tiles' | 'strands' | 'faces'
//     output: 'strands',          // the value it hands to the next layer
//     volatile: p => bool,        // optional: re-run every frame (animated θ)
//     key: p => string,           // optional: cache key for params (default: keyOf)
//     run(input, params, ctx),    // → value
//     paint(value, params, ctx),  // optional → paint ops (see paint.js)
//     z: number,                  // optional paint order (default 0; stack order breaks ties);
//                                 // entry.z overrides an op's own z, which overrides this
//   }
//
// A stack is an array of entries { id, layer, params, visible = true,
// input }. Each entry reads the output of the nearest earlier entry whose
// output type matches its input type (or the entry named by `input`), so a
// paint-only layer never breaks the chain. A hidden layer still runs and
// feeds the layers below it; only its paint is left out.
//
// Every result is cached per entry under (input result id, layer id, params
// key). Changing θ re-runs the motif and what reads it, never the tiling;
// panning and zooming re-run nothing. A volatile layer adds the frame time to
// its key, so only it and its descendants follow the animation.

let nextId = 1
const objIds = new WeakMap()

// Identity of an object (e.g. a shapes array) for use in cache keys.
export function objId(o) {
  let id = objIds.get(o)
  if (id === undefined) { id = nextId++; objIds.set(o, id) }
  return id
}

// Stable key for layer params: plain data by value, Sets sorted, functions
// left out, large arrays (geometry) and class instances by identity.
export function keyOf(v) {
  if (v === null || typeof v !== 'object') return typeof v === 'function' ? '' : JSON.stringify(v) ?? 'u'
  if (v instanceof Set) return `S[${[...v].map(keyOf).sort().join(',')}]`
  if (v instanceof Map) return `M[${[...v].map(([k, x]) => keyOf(k) + ':' + keyOf(x)).sort().join(',')}]`
  if (Array.isArray(v)) return v.length > 64 ? `#${objId(v)}` : `[${v.map(keyOf).join(',')}]`
  const proto = Object.getPrototypeOf(v)
  if (proto !== Object.prototype && proto !== null) return `#${objId(v)}`
  return `{${Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + keyOf(v[k])).join(',')}}`
}

export function createRegistry(layers = []) {
  const map = new Map()
  const reg = {
    add(def) {
      if (!def?.id || typeof def.run !== 'function') throw new Error('layer needs an id and a run function')
      map.set(def.id, def)
      return reg
    },
    get(id) {
      const def = map.get(id)
      if (!def) throw new Error(`unknown layer "${id}"`)
      return def
    },
    has(id) { return map.has(id) },
    ids() { return [...map.keys()] },
  }
  layers.forEach(reg.add)
  return reg
}

export function createEngine(registry) {
  // entry id → { key, result }
  const cache = new Map()
  const stats = { runs: 0, hits: 0 }

  function evaluate(stack, ctx = {}) {
    const results = []
    const byId = new Map()
    const ops = []
    const live = new Set()

    stack.forEach((entry, i) => {
      const def = registry.get(entry.layer)
      const slot = entry.id ?? `${i}:${entry.layer}`
      live.add(slot)

      let input = null
      if (def.input !== 'none') {
        if (entry.input != null) input = byId.get(entry.input) ?? null
        else {
          for (let j = results.length - 1; j >= 0; j--) {
            if (results[j].output === def.input) { input = results[j]; break }
          }
        }
        if (!input) throw new Error(`layer "${entry.layer}" found no ${def.input} input`)
      }

      const params = entry.params ?? {}
      const volatile = def.volatile?.(params) ?? false
      const key = `${input ? input.rid : 0}|${def.id}|${def.key ? def.key(params) : keyOf(params)}` +
        (volatile ? `|t${ctx.time ?? 0}` : '')

      let cached = cache.get(slot)
      if (cached && cached.key === key) {
        stats.hits++
      } else {
        stats.runs++
        const lctx = { ...ctx, layerId: slot, root: results[0]?.value ?? null }
        const value = def.run(input ? input.value : null, params, lctx)
        const paint = def.paint ? def.paint(value, params, lctx) : []
        cached = { key, result: { rid: nextId++, value, paint } }
        cache.set(slot, cached)
      }
      const r = { slot, layer: def.id, output: def.output, rid: cached.result.rid,
        value: cached.result.value, paint: cached.result.paint, visible: entry.visible !== false }
      results.push(r)
      byId.set(slot, r)
      if (r.visible) {
        for (const op of r.paint) ops.push({ op, z: entry.z ?? op.z ?? def.z ?? 0, n: ops.length })
      }
    })
    // Paint in stack order, except layers with a z (e.g. fills at −1 go under
    // the strands drawn before them in the stack). Stable.
    ops.sort((a, b) => a.z - b.z || a.n - b.n)

    // Forget entries that left the stack.
    for (const slot of cache.keys()) if (!live.has(slot)) cache.delete(slot)
    return { results, ops: ops.map(o => o.op), byId }
  }

  return { evaluate, stats, clear: () => cache.clear() }
}
