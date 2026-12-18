// Seeded randomness and hashing. Everything here is deterministic, so a
// pattern renders the same way on every load (the snapshot tests rely on it).

// FNV-1a hash of a string to an unsigned 32-bit integer.
export function hashString(s) {
  let h = 2166136261 >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

// FNV-1a of a string, salted by an integer seed, finished with an avalanche
// mix, mapped to [0, 1).
export function hashString01(str, seed) {
  let h = (2166136261 ^ seed) >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  h = Math.imul(h ^ (h >>> 15), 2246822519)
  h = Math.imul(h ^ (h >>> 13), 3266489917)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

// Small, fast seeded PRNG. Returns a function giving floats in [0, 1).
export function mulberry32(a) {
  return function () {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// A PRNG keyed by any string (e.g. a layer id plus a tile's stable id).
export function rngFor(key) { return mulberry32(hashString(String(key))) }
