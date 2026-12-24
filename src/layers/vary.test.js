import { describe, it, expect } from 'vitest'
import { varied, isVarying, rangeOf } from './vary.js'

const at = (x, y, cls = 0) => ({ p: [x, y], cls })

describe('varying values', () => {
  it('constants pass through', () => {
    for (const v of [3, 'gold', null, true]) {
      expect(varied(v, at(0, 0))).toBe(v)
      expect(isVarying(v)).toBe(false)
      expect(rangeOf(v)).toEqual([v])
    }
  })

  it('random is keyed on the place, not on order, and differs per setting', () => {
    const v = { vary: 'random', from: 2, to: 4 }
    const o = { key: 'size', refLen: 50 }
    const a = varied(v, at(100, 40), o)
    expect(a).toBeGreaterThanOrEqual(2)
    expect(a).toBeLessThanOrEqual(4)
    expect(varied(v, at(100 + 1e-9, 40 - 1e-9), o)).toBe(a)
    expect(varied(v, at(100, 40), { ...o, key: 'turn' })).not.toBe(a)
    expect(varied(v, at(100, 40), { ...o, seed: 2 })).not.toBe(a)
    const seen = new Set(Array.from({ length: 40 }, (_, i) => varied(v, at(i * 50, 0), o)))
    expect(seen.size).toBeGreaterThan(30)
  })

  it('class, radius and across', () => {
    expect(varied({ vary: 'class', from: 0, to: 3 }, at(0, 0, 2))).toBe(2)
    expect(varied({ vary: 'class', values: ['a', 'b', 'c'] }, at(0, 0, 4))).toBe('b')
    const r = { vary: 'radius', from: 1, to: 2 }
    expect(varied(r, at(0, 0), { refLen: 10 })).toBe(1)
    expect(varied(r, at(1000, 0), { refLen: 10 })).toBe(2)
    expect(varied({ vary: 'across', values: ['l', 'r'] }, at(-20, 5), { refLen: 10 })).toBe('l')
    expect(varied({ vary: 'across', values: ['l', 'r'] }, at(20, 5), { refLen: 10 })).toBe('r')
  })
})
