// Relief renderer: draws a set of layers as one carved, lit surface (WebGL2).
//
// Each layer is a set of shapes with a material, a height and an edge
// profile. For every layer, in order:
//
//   1. its shapes are drawn with a 2D canvas into a mask: red = coverage,
//      green = the shape's share of the layer height, blue = material slot;
//   2. jump flooding finds each covered pixel's distance to the nearest edge
//      (only as far as the bevel is wide, so narrow bevels are cheap);
//   3. the profile turns that distance into height, which is added to (or cut
//      out of) the height map, and the material is laid over the colour maps.
//
// Then the height map is lit once, so a rune cut into a raised strap catches
// the light on the correct side.
//
// layer: {
//   paths:   [{ pts, closed, m = 0, k = 1 }]   m: material slot, k: 0–1 height share
//   clips:   [[path, …], …]                    each list clips (nonzero)
//   materials: [id, …] (at most 7), or null for glow only
//   profile: 'flat' | 'chamfer' | 'round' | 'stepped' | 'gem'
//   height, bevel, lineWidth: world units; cut: true lowers instead
//   steps, trim: { material, width } | null
//   glow: { color: '#rrggbb', amount, core } | null
// }
// view: { width, height (CSS px), density (pixels per CSS px), x, y (CSS px of
// the world origin), scale (CSS px per world unit) }
// refLen: the tiling's reference edge length, the unit of textures and glow.

import { VERT, SEED, JUMP, LAYER, BLUR, SHADE } from './shaders.js'
import { linear, lightVector, materialOf, SCENE_DEFAULTS } from './materials.js'

const PROFILES = { flat: 0, chamfer: 1, round: 2, stepped: 3, gem: 4 }

function program(gl, frag) {
  const p = gl.createProgram()
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type)
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader failed')
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link failed')
  const u = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '')
    u[name] = gl.getUniformLocation(p, name)
  }
  return { p, u }
}

// Draws a layer's mask. Shapes are separated by a dark hairline, so tiles
// that share an edge keep their own bevels.
export function drawMask(ctx, layer, view) {
  const { width: W, height: H } = ctx.canvas
  const k = view.density * view.scale
  const ox = view.x * view.density, oy = view.y * view.density
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  ctx.save()
  const trace = p => {
    const pts = p.pts
    ctx.moveTo(pts[0][0] * k + ox, pts[0][1] * k + oy)
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * k + ox, pts[i][1] * k + oy)
    if (p.closed) ctx.closePath()
    if (p.hole) trace({ pts: p.hole, closed: true })
  }
  for (const clip of layer.clips ?? []) {
    ctx.beginPath()
    clip.forEach(trace)
    ctx.clip()
  }
  const lw = (layer.lineWidth ?? 0) * k
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  // Lines of one kind go in one path: their joints must not show.
  const lines = new Map()
  for (const p of layer.paths) {
    if (!p.pts || p.pts.length < 2) continue
    // Skip what is off the picture.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (const [x, y] of p.pts) {
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
    if (x1 * k + ox + lw < 0 || x0 * k + ox - lw > W || y1 * k + oy + lw < 0 || y0 * k + oy - lw > H) continue
    const color = `rgb(255,${Math.round((p.k ?? 1) * 255)},${(p.m ?? 0) * 32})`
    if (!p.closed) {
      if (!lines.has(color)) lines.set(color, [])
      lines.get(color).push(p)
      continue
    }
    ctx.beginPath()
    trace(p)
    ctx.fillStyle = color
    ctx.fill(p.rule ?? 'nonzero')
    if (layer.separate !== false) {
      ctx.strokeStyle = '#000'
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }
  for (const [color, list] of lines) {
    ctx.beginPath()
    list.forEach(trace)
    ctx.strokeStyle = color
    ctx.lineWidth = lw
    ctx.stroke()
  }
  ctx.restore()
}

// Returns a renderer, or null where WebGL2 (with float targets) is missing.
export function createReliefRenderer() {
  const canvas = document.createElement('canvas')
  let gl = canvas.getContext('webgl2', {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, preserveDrawingBuffer: true,
  })
  if (!gl) return null
  const float32 = !!gl.getExtension('EXT_color_buffer_float')
  if (!float32 && !gl.getExtension('EXT_color_buffer_half_float')) return null
  const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE)

  let prog = null
  const setup = () => {
    prog = {
      seed: program(gl, SEED), jump: program(gl, JUMP), layer: program(gl, LAYER),
      blur: program(gl, BLUR), shade: program(gl, SHADE),
    }
    gl.bindVertexArray(gl.createVertexArray())
  }
  setup()

  const mask = document.createElement('canvas')
  const mctx = mask.getContext('2d', { alpha: false })
  let size = '', res = null

  const texture = (w, h, internal, format, type, filter = gl.NEAREST) => {
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }
  const target = (...texs) => {
    const fb = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0))
    gl.drawBuffers(texs.map((_, i) => gl.COLOR_ATTACHMENT0 + i))
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('relief: framebuffer not supported')
    return { fb, texs }
  }
  const free = r => {
    for (const t of r.all) {
      t.texs.forEach(x => gl.deleteTexture(x))
      gl.deleteFramebuffer(t.fb)
    }
    gl.deleteTexture(r.mask)
  }
  const resize = (w, h) => {
    if (size === `${w}x${h}`) return
    if (res) free(res)
    canvas.width = mask.width = w
    canvas.height = mask.height = h
    const seed = () => target(texture(w, h, gl.RG16I, gl.RG_INTEGER, gl.SHORT))
    const pic = () => target(
      float32 ? texture(w, h, gl.RG32F, gl.RG, gl.FLOAT) : texture(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT),
      ...[0, 1, 2].map(() => texture(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE)))
    const qw = Math.ceil(w / 4), qh = Math.ceil(h / 4)
    const quarter = () => target(texture(qw, qh, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR))
    const r = {
      w, h, qw, qh, mask: texture(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE),
      seeds: [seed(), seed()], pics: [pic(), pic()],
      tmp: quarter(), soft: quarter(), halo: quarter(), halo2: quarter(),
    }
    r.all = [...r.seeds, ...r.pics, r.tmp, r.soft, r.halo, r.halo2]
    res = r
    size = `${w}x${h}`
  }

  const use = (pr, texs) => {
    gl.useProgram(pr.p)
    Object.entries(texs).forEach(([name, t], i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.uniform1i(pr.u[name], i)
    })
    return pr.u
  }
  const draw = (t, w, h) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null)
    gl.viewport(0, 0, w, h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  function distances(reach) {
    const { w, h } = res
    use(prog.seed, { uMask: res.mask })
    draw(res.seeds[0], w, h)
    let cur = 0
    const jump = step => {
      const u = use(prog.jump, { uSeed: res.seeds[cur].texs[0] })
      gl.uniform1i(u.uStep, step)
      gl.uniform2i(u.uSize, w, h)
      draw(res.seeds[1 - cur], w, h)
      cur = 1 - cur
    }
    for (let step = 2 ** Math.ceil(Math.log2(Math.max(1, reach))); step >= 1; step /= 2) jump(step)
    jump(1)   // one more small step mends most of jump flooding's misses
    return res.seeds[cur].texs[0]
  }

  // Blurs `tex` into the quarter-size target `out`. sigma: full-size pixels.
  function blur(tex, out, sigma) {
    const { w, h, qw, qh } = res
    const s = Math.max(0.6, sigma / 4)
    let u = use(prog.blur, { uTex: tex })
    gl.uniform2f(u.uScale, w / qw, h / qh)
    gl.uniform2f(u.uDir, 4, 0)
    gl.uniform1f(u.uSigma, s)
    draw(res.tmp, qw, qh)
    u = use(prog.blur, { uTex: res.tmp.texs[0] })
    gl.uniform2f(u.uScale, 1, 1)
    gl.uniform2f(u.uDir, 0, 1)
    gl.uniform1f(u.uSigma, s)
    draw(out, qw, qh)
  }

  const slot = (id, i, color, surf) => {
    const m = materialOf(id)
    color.set([...linear(m.color).map(Math.sqrt), m.metal], i * 4)
    surf.set([m.spec / 1.25, m.gloss / 64, m.stone, m.hammer], i * 4)
  }

  function render(layers, view, scene, refLen) {
    if (gl.isContextLost()) throw new Error('relief: graphics context lost')
    const sc = { ...SCENE_DEFAULTS, ...scene }
    const w = Math.min(maxSize, Math.max(1, Math.round(view.width * view.density)))
    const h = Math.min(maxSize, Math.max(1, Math.round(view.height * view.density)))
    resize(w, h)
    const px = view.density * view.scale     // pixels per world unit
    const R = refLen * px

    // Start from flat ground.
    const color = new Float32Array(32), surf = new Float32Array(32)
    const ground = sc.ground !== 'none'
    slot(ground ? sc.ground : 'basalt', 0, color, surf)
    gl.bindFramebuffer(gl.FRAMEBUFFER, res.pics[0].fb)
    gl.viewport(0, 0, w, h)
    gl.clearBufferfv(gl.COLOR, 0, [0, ground ? 1 : 0, 0, 0])
    gl.clearBufferfv(gl.COLOR, 1, color.subarray(0, 4))
    gl.clearBufferfv(gl.COLOR, 2, surf.subarray(0, 4))
    gl.clearBufferfv(gl.COLOR, 3, [0, 0, 0, 0])

    let cur = 0, glows = false
    for (const L of layers) {
      if (!L.paths.length) continue
      drawMask(mctx, L, view)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, res.mask)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, mask)
      const profile = PROFILES[L.profile] ?? 1
      const bevel = Math.max(1, (L.bevel ?? 0) * px)
      const trim = L.trim ? Math.max(1, L.trim.width * px) : 0
      const reach = Math.min(1024, Math.max(profile === 0 ? 1 : bevel, trim))
      const seeds = distances(reach)
      const from = res.pics[cur].texs
      const u = use(prog.layer, {
        uMask: res.mask, uSeed: seeds, uHeight: from[0], uAlbedo: from[1], uProps: from[2], uGlow: from[3],
      })
      const mats = L.materials ?? []
      mats.slice(0, 7).forEach((id, i) => slot(id, i, color, surf))
      if (L.trim) slot(L.trim.material, 7, color, surf)
      gl.uniform4fv(u.uColor, color)
      gl.uniform4fv(u.uSurf, surf)
      gl.uniform1f(u.uH, (L.cut ? -1 : 1) * (L.height ?? 0) * px)
      gl.uniform1f(u.uBevel, bevel)
      gl.uniform1i(u.uProfile, profile)
      gl.uniform1f(u.uSteps, L.steps ?? 3)
      gl.uniform1f(u.uTrim, trim)
      const g = L.glow
      if (g) glows = true
      gl.uniform4f(u.uGlowCol, ...(g ? [...linear(g.color).map(c => Math.sqrt(c * g.amount)), g.core ?? 0.15] : [0, 0, 0, 0]))
      gl.uniform1i(u.uPaint, mats.length ? 1 : 0)
      draw(res.pics[1 - cur], w, h)
      cur = 1 - cur
    }

    const [hTex, aTex, pTex, gTex] = res.pics[cur].texs
    blur(hTex, res.soft, R * 0.037)
    if (glows) {
      blur(gTex, res.halo, R * 0.09)
      blur(gTex, res.halo2, R * 0.032)
    }
    const u = use(prog.shade, {
      uHeight: hTex, uAlbedo: aTex, uProps: pTex, uGlow: gTex,
      uSoft: res.soft.texs[0], uHalo: res.halo.texs[0], uHalo2: res.halo2.texs[0],
    })
    gl.uniform1i(u.uHasGlow, glows ? 1 : 0)
    gl.uniform3f(u.uLight, ...lightVector(sc))
    gl.uniform1f(u.uExposure, sc.exposure)
    gl.uniform4f(u.uView, view.x * view.density, view.y * view.density, 1 / R, h)
    gl.uniform1f(u.uRef, R)
    gl.uniform1i(u.uFlip, 1)
    draw(null, w, h)
    return canvas
  }

  // Waits for the graphics card, for timing.
  const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))

  // The browser may drop the context (a phone switching apps); rebuild on
  // return. The caller redraws.
  let onRestore = null
  canvas.addEventListener('webglcontextlost', e => e.preventDefault())
  canvas.addEventListener('webglcontextrestored', () => {
    gl.getExtension('EXT_color_buffer_float')
    gl.getExtension('EXT_color_buffer_half_float')
    size = ''
    res = null
    setup()
    onRestore?.()
  })

  return { render, finish, canvas, maxSize, set onRestore(f) { onRestore = f } }
}
