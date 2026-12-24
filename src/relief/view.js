// The relief picture inside the app's canvas: gathers a frame's relief ops
// into one lit image, and keeps moving views responsive.
//
//   - Nothing changed: the last image is drawn again.
//   - Only the view moved (pan, zoom): the last image is moved with it, and a
//     sharp one follows once the view has rested.
//   - The shapes or settings changed: a sharp image straight away where that
//     is quick, else a half-size draft first.

import { createReliefRenderer } from './renderer.js'
import { SCENE_DEFAULTS } from './materials.js'
import { groundColor } from './flat.js'

const REST = 160               // ms without change before the sharp image
const QUICK = 60               // ms a sharp image may take while things change
const MAX_PIXELS = 3.2e6

export const isRelief = op => op.kind === 'relief'

export function reliefLayers(ops) {
  return ops.filter(isRelief).map(op => ({
    ...op.relief, paths: op.paths, clips: [op.frame, op.clip].filter(Boolean),
  }))
}

export function densityFor(width, height, maxSize, want = 2, maxPixels = MAX_PIXELS) {
  return Math.min(want, Math.sqrt(maxPixels / (width * height)), maxSize / Math.max(width, height))
}

const sameOps = (a, b) => a && a.length === b.length && a.every((op, i) => op === b[i])

// redraw(): asks the app to draw its canvas again.
export function createReliefView(redraw) {
  let renderer                 // undefined until first needed, null if unsupported
  let last = null              // { ops, scene, view, sharp }
  let sharpMs = 0
  let timer = null
  let pending = false          // a sharp image is due

  const start = () => {
    if (renderer === undefined) {
      try { renderer = createReliefRenderer() } catch { renderer = null }
      if (renderer) renderer.onRestore = () => { last = null; redraw() }
    }
    return renderer
  }
  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(() => { pending = true; redraw() }, REST)
  }
  const paint = (ops, view, scene, density) => {
    const t = performance.now()
    renderer.render(reliefLayers(ops), { ...view, density }, scene, ops[0].refLen)
    renderer.finish()
    return performance.now() - t
  }

  return {
    // Draws the relief ops onto ctx, which is in CSS pixels. view: { width,
    // height, x, y, scale } as in renderer.js. Returns 'full' (sharp),
    // 'draft' (a sharper one follows) or 'flat' (no relief here: the caller
    // draws the ops flat).
    draw(ctx, ops, view, scene) {
      if (!start()) return 'flat'
      const sc = JSON.stringify(scene)
      const same = last && sameOps(last.ops, ops) && last.scene === sc && last.view.width === view.width && last.view.height === view.height
      const still = same && ['x', 'y', 'scale'].every(k => last.view[k] === view[k])
      const { width: W, height: H } = view
      try {
        if (!(still && last.sharp)) {
          const due = pending
          pending = false
          const quick = sharpMs < QUICK
          if (!last || due || (quick && !same)) {
            clearTimeout(timer)
            sharpMs = paint(ops, view, scene, densityFor(W, H, renderer.maxSize))
            last = { ops, scene: sc, view: { ...view }, sharp: true }
          } else if (!same) {
            paint(ops, view, scene, densityFor(W, H, renderer.maxSize, 1, MAX_PIXELS / 4))
            last = { ops, scene: sc, view: { ...view }, sharp: false }
            later()
          } else {
            later()
          }
        }
      } catch {
        // Lost graphics context: it comes back through onRestore.
        last = null
        return 'flat'
      }
      const v = last.view, s = view.scale / v.scale
      const ground = groundColor(scene)
      ctx.save()
      if (ground && (s !== 1 || v.x !== view.x || v.y !== view.y)) {
        ctx.fillStyle = ground
        ctx.fillRect(0, 0, W, H)
      }
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(renderer.canvas, view.x - v.x * s, view.y - v.y * s, W * s, H * s)
      ctx.restore()
      return last.sharp && v.x === view.x && v.y === view.y && s === 1 ? 'full' : 'draft'
    },
    dispose() { clearTimeout(timer) },
  }
}

export const sceneOf = scene => ({ ...SCENE_DEFAULTS, ...scene })

// One picture at a chosen density, for export. Uses its own renderer, so the
// view on screen is left alone.
export function reliefImage(ops, view, scene, density) {
  const r = createReliefRenderer()
  if (!r) return null
  return r.render(reliefLayers(ops), { ...view, density: densityFor(view.width, view.height, r.maxSize, density, 6e6) }, scene, ops[0].refLen)
}
