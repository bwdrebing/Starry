import { test, expect } from '@playwright/test'

const CANVAS = '[data-testid="tiling-canvas"]'

// Wait until the canvas has emitted at least one completed draw with shapes.
async function waitForRender(page) {
  await page.locator(`${CANVAS}[data-rendered]`).waitFor({ timeout: 10_000 })
}

// Extract the canvas bitmap composited onto a black background as a PNG buffer.
// Black background makes the light-colored motif lines clearly visible in snapshots.
// Using toDataURL() rather than a page screenshot avoids the animated StarryCanvas
// background bleeding through.
async function canvasSnapshot(page) {
  const dataURL = await page.locator(CANVAS).evaluate(el => {
    const offscreen = document.createElement('canvas')
    offscreen.width = el.width
    offscreen.height = el.height
    const ctx = offscreen.getContext('2d')
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, offscreen.width, offscreen.height)
    ctx.drawImage(el, 0, 0)
    return offscreen.toDataURL('image/png')
  })
  return Buffer.from(dataURL.split(',')[1], 'base64')
}

// Set a range slider value and fire the React input event.
async function setSlider(page, id, value) {
  await page.locator(id).evaluate((el, v) => {
    el.value = String(v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  await page.waitForTimeout(80)
}

// Like setSlider, but sets the value through the native setter so React's
// value tracker sees a change and fires onChange. (Assigning el.value
// directly updates the tracker too, so React ignores the event.)
async function setRange(page, id, value) {
  await page.locator(id).evaluate((el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v))
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  await page.waitForTimeout(80)
}

// Open a drawer tab by index: 0=Tiling, 1=Motif, 2=Style.
// If the tab is already active this is a no-op (clicking it again would close it).
async function openTab(page, idx) {
  const tab = page.locator('.drawer-tab').nth(idx)
  const isActive = await tab.evaluate(el => el.classList.contains('active'))
  if (!isActive) {
    await tab.click()
    await page.waitForTimeout(200)
  }
}

// Count lit canvas pixels and hash their positions — used where the tiling is
// randomly generated, so a pixel-exact baseline isn't possible.
async function canvasInk(page) {
  return page.locator(CANVAS).evaluate(el => {
    const o = document.createElement('canvas')
    o.width = el.width; o.height = el.height
    const ctx = o.getContext('2d')
    ctx.drawImage(el, 0, 0)
    const d = ctx.getImageData(0, 0, o.width, o.height).data
    let count = 0, hash = 0
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 128) { count++; hash = (hash * 31 + i) | 0 }
    }
    return { count, hash }
  })
}

// Switch the motif type to Truchet and select an arc mode from the Motif tab.
async function truchetArcs(page, label) {
  await page.locator('.seg-ctrl button', { hasText: /^Truchet$/ }).click()
  await page.waitForTimeout(120)
  await page.locator('.prop-row').filter({ hasText: 'Arcs' }).getByText(label, { exact: true }).click()
  await page.waitForTimeout(200)
}

test.describe('canvas rendering', () => {
  // ── Default tiling (index 0) ──────────────────────────────────────────────

  test('default tiling — default state', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('default-tiling.png')
  })

  test('default tiling — motif off', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    // Motif tab is open by default; toggle switch is directly accessible
    await page.locator('[aria-label="Toggle motif"]').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('default-tiling-no-motif.png')
  })

  test('default tiling — thick bands', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 2) // Style tab
    await page.locator('.prop-row').filter({ hasText: 'Band' }).getByText('Thick').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('default-tiling-thick.png')
  })

  test('default tiling — theta 30°', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 2) // Style tab
    await setSlider(page, '#theta-slider', 30)
    expect(await canvasSnapshot(page)).toMatchSnapshot('default-tiling-theta-30.png')
  })

  test('default tiling — delta 0.3', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 2) // Style tab
    await setSlider(page, '#delta-slider', 0.3)
    expect(await canvasSnapshot(page)).toMatchSnapshot('default-tiling-delta-03.png')
  })

  // ── Parquet deformation ───────────────────────────────────────────────────

  // Spatially varying θ takes the non-cached path in getHankinSegments (the
  // congruent-tile motif cache only applies when parquet is off).
  test('default tiling — parquet linear', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 2) // Style tab
    await page.locator('button[title="Linear gradient"]').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('default-tiling-parquet-ltr.png')
  })

  // ── Truncated hexagonal tiling ────────────────────────────────────────────

  // Density (skip) only affects polygons with more than 6 sides, so the
  // weave-interleaving tests use a tiling with 12-gons.
  test('truncated hexagonal — thick bands, density 1', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0) // Tiling tab
    await page.locator('.tiling-thumb-item[title="1-Uniform: 3.12² — Truncated Hexagonal"]').click()
    await waitForRender(page)
    await openTab(page, 2) // Style tab
    await page.locator('.prop-row').filter({ hasText: 'Band' }).getByText('Thick').click()
    await page.locator('.prop-row').filter({ hasText: 'Density' }).getByText('1', { exact: true }).click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('trunc-hex-thick-density-1.png')
  })

  // ── Square tiling ─────────────────────────────────────────────────────────

  test('square — default state', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0) // Tiling tab
    await page.locator('.tiling-thumb-item[title="1-Uniform: 4⁴ — Square"]').click()
    await waitForRender(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('square-default.png')
  })

  test('square — thick bands', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0) // Tiling tab
    await page.locator('.tiling-thumb-item[title="1-Uniform: 4⁴ — Square"]').click()
    await waitForRender(page)
    await openTab(page, 2) // Style tab
    await page.locator('.prop-row').filter({ hasText: 'Band' }).getByText('Thick').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('square-thick.png')
  })

  // ── Penrose 5-fold ────────────────────────────────────────────────────────

  test('penrose 5-fold — default state', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0) // Tiling tab
    await page.locator('.tiling-thumb-item[title="Quasi-periodic: 5-fold (Penrose P3)"]').click()
    await waitForRender(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('penrose5-default.png')
  })

  // ── 7-fold sub-grid (14-gons, unions, shields) ───────────────────────────

  test('7-fold sub-grid — default state', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0) // Tiling tab
    await page.locator('.tiling-thumb-item[title="Quasi-periodic: 7-fold sub-grid (14-gons)"]').click()
    await waitForRender(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('subgrid7-default.png')
  })

  // Density must reach the 14-gon unions (pre-paired lobes), not just lone 14-gons.
  test('7-fold sub-grid — theta 51°, density 2', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0) // Tiling tab
    await page.locator('.tiling-thumb-item[title="Quasi-periodic: 7-fold sub-grid (14-gons)"]').click()
    await waitForRender(page)
    await openTab(page, 2) // Style tab
    await setSlider(page, '#theta-slider', 51)   // ≈ 14-s3
    await page.locator('.prop-row').filter({ hasText: 'Density' }).getByText('2', { exact: true }).click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('subgrid7-theta-51-density-2.png')
  })

  // ── 5-fold and 8-fold sub-grids (one tile edge between the 2n-gons) ───────

  for (const [name, title] of [
    ['subgrid5', 'Quasi-periodic: 5-fold sub-grid (10-gons)'],
    ['subgrid8', 'Quasi-periodic: 8-fold sub-grid (8-gons)'],
  ]) {
    test(`${name} — default state`, async ({ page }) => {
      await page.goto('/')
      await waitForRender(page)
      await openTab(page, 0) // Tiling tab
      await page.locator(`.tiling-thumb-item[title="${title}"]`).click()
      await waitForRender(page)
      expect(await canvasSnapshot(page)).toMatchSnapshot(`${name}-default.png`)
    })

    test(`${name} — theta 36°, thick bands`, async ({ page }) => {
      await page.goto('/')
      await waitForRender(page)
      await openTab(page, 0) // Tiling tab
      await page.locator(`.tiling-thumb-item[title="${title}"]`).click()
      await waitForRender(page)
      await openTab(page, 2) // Style tab
      await setRange(page, '#theta-slider', 36)
      await page.getByText('Thick', { exact: true }).click()
      await page.waitForTimeout(80)
      expect(await canvasSnapshot(page)).toMatchSnapshot(`${name}-theta-36-thick.png`)
    })
  }

  // ── Girih ─────────────────────────────────────────────────────────────────

  test('girih decagons-hexagons-bowties — default state', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0) // Tiling tab
    await page.locator('.tiling-thumb-item[title="Girih: Decagons, Hexagons & Bowties"]').click()
    await waitForRender(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('girih-dhb-default.png')
  })

  test('girih rosette — default state', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0) // Tiling tab
    await page.locator('.tiling-thumb-item[title="Girih: Rosette — radial, aperiodic"]').click()
    await waitForRender(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('girih-rosette-default.png')
  })

  // θ = 36° is the canonical girih angle (straps cross tile edges at 54°);
  // at Density 2 the decagon motif becomes the classic {10/3} ten-pointed star.
  test('girih decagons-bowties — theta 36°, density 2', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0) // Tiling tab
    await page.locator('.tiling-thumb-item[title="Girih: Decagons & Bowties"]').click()
    await waitForRender(page)
    await openTab(page, 2) // Style tab
    await setSlider(page, '#theta-slider', 36)
    await page.locator('.prop-row').filter({ hasText: 'Density' }).getByText('2', { exact: true }).click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('girih-db-theta-36-density-2.png')
  })
})

// ── Truchet arcs: rings vs spirals ──────────────────────────────────────────
//
// Truchet tilings are randomly generated per page load, so these compare rings
// against spirals within one page rather than against a committed baseline.
test.describe('truchet spirals', () => {
  test('triangular truchet — spiral redraws the arcs', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)

    await truchetArcs(page, 'Rings')
    const rings = await canvasInk(page)
    expect(rings.count).toBeGreaterThan(0)

    await page.locator('.prop-row').filter({ hasText: 'Arcs' }).getByText('Spiral ↻', { exact: true }).click()
    await page.waitForTimeout(200)
    const spiral = await canvasInk(page)

    // Same tiling, different curves: one fewer arc per vertex, comparable ink.
    expect(spiral.hash).not.toBe(rings.hash)
    expect(spiral.count).toBeGreaterThan(rings.count * 0.5)
    expect(spiral.count).toBeLessThan(rings.count * 1.5)
  })

  test('triangular truchet — both spiral chiralities draw', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)

    await truchetArcs(page, 'Spiral ↻')
    const cw = await canvasInk(page)
    await page.locator('.prop-row').filter({ hasText: 'Arcs' }).getByText('Spiral ↺', { exact: true }).click()
    await page.waitForTimeout(200)
    const ccw = await canvasInk(page)

    expect(cw.count).toBeGreaterThan(0)
    expect(ccw.count).toBeGreaterThan(0)
    expect(ccw.hash).not.toBe(cw.hash)
  })

  test('square truchet — spiral redraws the arcs', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0) // Tiling tab
    await page.locator('.tiling-thumb-item[title="1-Uniform: 4⁴ — Square"]').click()
    await waitForRender(page)
    await openTab(page, 1) // Motif tab

    await truchetArcs(page, 'Rings')
    const rings = await canvasInk(page)
    expect(rings.count).toBeGreaterThan(0)

    await page.locator('.prop-row').filter({ hasText: 'Arcs' }).getByText('Spiral ↻', { exact: true }).click()
    await page.waitForTimeout(200)
    const spiral = await canvasInk(page)

    expect(spiral.hash).not.toBe(rings.hash)
    expect(spiral.count).toBeGreaterThan(rings.count * 0.5)
    expect(spiral.count).toBeLessThan(rings.count * 1.5)
  })
})

// ── Celtic knot motif ───────────────────────────────────────────────────────
//
// The medial-graph knot (src/celtic.js): crossings at every interior edge
// midpoint, alternating over/under, breaklines turning strands back.
async function selectTiling(page, title) {
  await openTab(page, 0) // Tiling tab
  await page.locator(`.tiling-thumb-item[title="${title}"]`).click()
  await waitForRender(page)
}

async function celticMotif(page) {
  await openTab(page, 1) // Motif tab
  await page.locator('.seg-ctrl button', { hasText: /^Celtic$/ }).click()
  await page.waitForTimeout(120)
}

test.describe('celtic knot', () => {
  test('square — celtic ribbon plait', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4⁴ — Square')
    await celticMotif(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('celtic-square-ribbon.png')
  })

  test('square — celtic single line', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4⁴ — Square')
    await celticMotif(page)
    await page.locator('.prop-row').filter({ hasText: 'Strand' }).getByText('Line', { exact: true }).click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('celtic-square-line.png')
  })

  // Gap 0: the under strand's outlines end exactly on the over strand's outline.
  test('square — celtic ribbon, gap 0', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4⁴ — Square')
    await celticMotif(page)
    await page.locator('#celtic-gap-slider').fill('0')
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('celtic-square-ribbon-gap-0.png')
  })

  // Clicking a tile edge toggles a breakline; clicking it again restores it.
  test('square — click an edge to toggle a break', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4⁴ — Square')
    await celticMotif(page)
    const before = await canvasSnapshot(page)
    const box = await page.locator(CANVAS).boundingBox()
    const at = { x: box.width / 2, y: box.height / 2 + 24 }
    await page.locator(CANVAS).click({ position: at })
    await page.waitForTimeout(80)
    const broken = await canvasSnapshot(page)
    expect(broken.equals(before)).toBe(false)
    expect(broken).toMatchSnapshot('celtic-square-click-break.png')
    await page.locator(CANVAS).click({ position: at })
    await page.waitForTimeout(80)
    expect((await canvasSnapshot(page)).equals(before)).toBe(true)
  })

  // The break seed starts at a fixed value per page load, so the first
  // "Random" press is deterministic.
  test('square — symmetric random breaks', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4⁴ — Square')
    await celticMotif(page)
    await page.locator('#celtic-random-breaks').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('celtic-square-random-sym.png')
  })

  test('truncated square — celtic ribbon', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await celticMotif(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('celtic-488-ribbon.png')
  })

  test('penrose 5-fold — celtic ribbon', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    await celticMotif(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('celtic-penrose5-ribbon.png')
  })

  // Girih includes the non-convex bow tie, whose lobes are knotted separately.
  test('girih decagons-hexagons-bowties — celtic ribbon', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons, Hexagons & Bowties')
    await page.locator('#radius-slider').fill('0.5')
    await page.waitForTimeout(80)
    await celticMotif(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('celtic-girih-dhb-ribbon.png')
  })

  test('celtic — SVG export contains the knot', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await celticMotif(page)
    await openTab(page, 2) // Style tab
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByText('Export SVG').click(),
    ])
    const fs = await import('fs')
    const svg = fs.readFileSync(await download.path(), 'utf8')
    expect(svg.startsWith('<svg')).toBe(true)
    expect((svg.match(/<path d="M /g) ?? []).length).toBeGreaterThan(20)
  })
})

// ── Dual tilings ────────────────────────────────────────────────────────────
//
// Duals of the uniform tilings (src/dual.js): one face per interior vertex of
// the base tiling, through the centres of the tiles that meet there.
test.describe('dual tilings', () => {
  test('rhombille (dual of trihexagonal) — default state', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Dual 1-Uniform: V(3.6)² — Rhombille')
    expect(await canvasSnapshot(page)).toMatchSnapshot('dual-rhombille-default.png')
  })

  test('floret pentagonal (dual of snub hexagonal) — default state', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Dual 1-Uniform: V3⁴.6 — Floret Pentagonal')
    expect(await canvasSnapshot(page)).toMatchSnapshot('dual-floret-default.png')
  })

  test('kisrhombille — celtic ribbon', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Dual 1-Uniform: V4.6.12 — Kisrhombille')
    await celticMotif(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('dual-kisrhombille-celtic.png')
  })

  // Two edge lengths: bands keep one width (measured in the tiling's mean
  // edge length) instead of narrowing on the short edges.
  test('floret pentagonal — thick bands keep one width', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Dual 1-Uniform: V3⁴.6 — Floret Pentagonal')
    await openTab(page, 2) // Style tab
    await page.getByRole('button', { name: 'Thick', exact: true }).click()
    await page.waitForTimeout(120)
    expect(await canvasSnapshot(page)).toMatchSnapshot('dual-floret-thick.png')
  })

  // Tetrakis triangles at θ = 45°: many ray pairs don't meet inside the tile,
  // so their bands are chorded (src/hankin.js chordBand); they must keep one
  // width and join the neighbouring tiles' bands without notches.
  test('tetrakis square — thick chorded bands keep one width', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Dual 1-Uniform: V4.8² — Tetrakis Square')
    await openTab(page, 2) // Style tab
    await page.getByRole('button', { name: 'Thick', exact: true }).click()
    await page.waitForTimeout(120)
    expect(await canvasSnapshot(page)).toMatchSnapshot('dual-tetrakis-thick.png')
  })

  test('dual of a 2-uniform tiling — default state', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Dual 2-Uniform: 3⁶; 3².6²')
    expect(await canvasSnapshot(page)).toMatchSnapshot('dual-2u-3-6-default.png')
  })

  // Duals of 3⁶ / 4⁴ / 6³ are 6³ / 4⁴ / 3⁶, already listed, so none is added;
  // two 3-uniform bases that antwerp can't generate are also skipped.
  test('self-listed duals are left out of the menu', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0)
    const titles = await page.locator('.tiling-thumb-item').evaluateAll(els => els.map(e => e.title))
    const duals = titles.filter(t => t.startsWith('Dual '))
    expect(duals.length).toBe(titles.filter(t => /^\d-Uniform:/.test(t)).length - 5)
    expect(duals.some(t => /Triangular$|Square$|Hexagonal$/.test(t) && !/Triakis|Tetrakis/.test(t))).toBe(false)
  })
})

// ── Truchet (edge arcs) ─────────────────────────────────────────────────────
//
// The edge-arc Truchet motif is seeded (default seed 1), so unlike the vertex
// Truchet tilings above its output is deterministic and pixel baselines work.
async function edgeArcs(page, { tiling, points = '1', paths = 'Separate', band = 'Line' } = {}) {
  if (tiling) {
    await openTab(page, 0) // Tiling tab
    await page.locator(`.tiling-thumb-item[title="${tiling}"]`).click()
    await waitForRender(page)
  }
  await openTab(page, 1) // Motif tab
  await page.locator('.seg-ctrl button', { hasText: 'Edge arcs' }).click()
  await page.locator('.prop-row').filter({ hasText: 'Paths' }).getByText(paths, { exact: true }).click()
  await setRange(page, '#edge-points-slider', Number(points))
  await openTab(page, 2) // Style tab
  await page.locator('.prop-row').filter({ hasText: 'Band' }).getByText(band, { exact: true }).click()
  await page.waitForTimeout(120)
}

test.describe('edge-arc truchet', () => {
  test('triangular — 1 point per edge, terminal stubs', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('edge-truchet-triangular-k1.png')
  })

  test('4.8.8 — 1 point per edge, lines', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page, { tiling: '1-Uniform: 4.8² — Truncated Square' })
    expect(await canvasSnapshot(page)).toMatchSnapshot('edge-truchet-488-k1.png')
  })

  test('hexagonal — 2 points per edge, ribbons', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page, { tiling: '1-Uniform: 6³ — Hexagonal', points: '2', band: 'Ribbon' })
    expect(await canvasSnapshot(page)).toMatchSnapshot('edge-truchet-hex-k2-ribbon.png')
  })

  test('2-uniform — 2 points per edge, woven lines', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page, { tiling: '2-Uniform: 3.4.6.4; 3².4.3.4', points: '2', paths: 'Woven' })
    expect(await canvasSnapshot(page)).toMatchSnapshot('edge-truchet-2u-k2-woven.png')
  })

  test('penrose 5-fold — 2 points per edge, lines', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page, { tiling: 'Quasi-periodic: 5-fold (Penrose P3)', points: '2' })
    expect(await canvasSnapshot(page)).toMatchSnapshot('edge-truchet-penrose5-k2.png')
  })

  test('girih decagons-hexagons-bowties — woven ribbons', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page, { tiling: 'Girih: Decagons, Hexagons & Bowties', paths: 'Woven', band: 'Ribbon' })
    expect(await canvasSnapshot(page)).toMatchSnapshot('edge-truchet-girih-dhb-woven-ribbon.png')
  })

  test('reshuffle and tile clicks re-randomise; shift-click undoes', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page, { tiling: '1-Uniform: 4.8² — Truncated Square' })
    const base = await canvasInk(page)

    // Click a tile near the centre (the origin itself is a tile vertex).
    const box = await page.locator(CANVAS).boundingBox()
    const cx = box.x + box.width / 2 + 13, cy = box.y + box.height / 2 + 9
    // A square has only two non-crossing matchings, so a re-roll can repeat:
    // click until the drawing changes (deterministic for the fixed seed).
    let clicks = 0, clicked = base
    while (clicked.hash === base.hash && clicks < 6) {
      await page.mouse.click(cx, cy)
      await page.waitForTimeout(80)
      clicked = await canvasInk(page)
      clicks++
    }
    expect(clicked.hash).not.toBe(base.hash)

    await page.keyboard.down('Shift')
    for (let i = 0; i < clicks; i++) await page.mouse.click(cx, cy)
    await page.keyboard.up('Shift')
    await page.waitForTimeout(80)
    expect((await canvasInk(page)).hash).toBe(base.hash)

    await openTab(page, 1) // Motif tab
    await page.getByRole('button', { name: 'Reshuffle' }).click()
    await page.waitForTimeout(80)
    expect((await canvasInk(page)).hash).not.toBe(base.hash)
  })

  test('SVG export contains the Bézier arcs', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page, { tiling: '1-Uniform: 6³ — Hexagonal' })
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.export-btn').click(),
    ])
    const fs = await import('fs')
    const svg = fs.readFileSync(await download.path(), 'utf8')
    expect(svg).toMatch(/<path d="M [-\d.]+,[-\d.]+ C /)
  })
})

// ── Motif research quick wins ───────────────────────────────────────────────
//
// Bonner presets, star-only fill, lacería centreline, guide layers, per-side
// θ, the wider edge-arc Points range and two-colour Celtic regions.
test.describe('motif quick wins', () => {
  test('4.8.8 — Bonner obtuse preset', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await openTab(page, 2) // Style tab
    await page.locator('#preset-obtuse').click()
    await page.waitForTimeout(80)
    await expect(page.locator('#theta-slider')).toHaveValue('54')
    await expect(page.locator('#preset-obtuse')).toHaveClass(/active/)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-488-preset-obtuse.png')
  })

  test('4.8.8 — Bonner two-point preset sets the inset', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await openTab(page, 2)
    await page.locator('#preset-two').click()
    await page.waitForTimeout(80)
    await expect(page.locator('#delta-slider')).toHaveValue('0.4')
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-488-preset-two-point.png')
  })

  test('4.6.12 — star-only fill', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.6.12 — Truncated Trihexagonal')
    await openTab(page, 2)
    await page.locator('#star-fill-on').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-4612-star-fill.png')
  })

  test('girih decagons-bowties — star fill at density 2 with inset', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons & Bowties')
    await openTab(page, 2)
    await page.locator('#preset-median').click()
    await page.locator('.prop-row').filter({ hasText: 'Density' }).getByText('2', { exact: true }).click()
    await setRange(page, '#delta-slider', 0.2)
    await page.locator('#star-fill-on').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-girih-db-star-fill-density-2.png')
  })

  test('4.8.8 — thick lacería straps', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await openTab(page, 2)
    await page.locator('.prop-row').filter({ hasText: 'Band' }).getByText('Thick', { exact: true }).click()
    await page.locator('#laceria-toggle').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-488-laceria.png')
  })

  test('hexagonal — guides: tiling hidden, midpoints shown', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 6³ — Hexagonal')
    await openTab(page, 2)
    await page.locator('#guide-tiling').uncheck()
    await page.locator('#guide-ambo').check()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-hex-guides.png')
  })

  test('4.6.12 — separate angle per side count', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.6.12 — Truncated Trihexagonal')
    await openTab(page, 2)
    await page.locator('#per-side-toggle').click()
    await setRange(page, '#theta-side-12', 66)
    await setRange(page, '#theta-side-4', 30)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-4612-theta-per-side.png')
  })

  test('hexagonal — edge arcs with 12 points per edge', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page, { tiling: '1-Uniform: 6³ — Hexagonal', points: '12' })
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-hex-edge-arcs-k12.png')
  })

  test('4.8.8 — two-colour celtic regions', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await celticMotif(page)
    await page.locator('#celtic-regions-toggle').click()
    await page.locator('#celtic-random-breaks').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-488-celtic-regions.png')
  })

  test('square — celtic breaks with tiling guide off hides break marks', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4⁴ — Square')
    await celticMotif(page)
    await page.locator('#celtic-random-breaks').click()
    await openTab(page, 2)
    await page.locator('#guide-tiling').uncheck()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-celtic-square-breaks-no-guides.png')
  })

  test('4.8.8 — edge arcs two-colour regions, 2 points woven', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page, { tiling: '1-Uniform: 4.8² — Truncated Square', points: '2', paths: 'Woven' })
    await openTab(page, 1)
    await page.locator('#edge-regions-toggle').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-488-edge-regions-woven.png')
  })

  test('square — edge arcs two-colour regions, 1 point', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page, { tiling: '1-Uniform: 4⁴ — Square', points: '1' })
    await openTab(page, 1)
    await page.locator('#edge-regions-toggle').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-square-edge-regions-k1.png')
  })

  test('SVG export includes star fills and lacería centrelines', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 2)
    await page.locator('#star-fill-on').click()
    await page.locator('.prop-row').filter({ hasText: 'Band' }).getByText('Thick', { exact: true }).click()
    await page.locator('#laceria-toggle').click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.export-btn').click(),
    ])
    const fs = await import('fs')
    const svg = fs.readFileSync(await download.path(), 'utf8')
    expect(svg).toContain('<g id="fills"')
    expect(svg).toContain('<g id="centre"')
  })
})

// ── Self-similar subdivision tilings ────────────────────────────────────────
//
// Substitution tilings with mixed depth (src/subdivide.js). Coarse tiles meet
// finer ones at T-junctions; conformTiling inserts the hanging vertices as
// flat corners so every motif sees an edge-to-edge tiling.
test.describe('subdivision', () => {
  test('penrose finer at centre — hankin default', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Subdivision: Penrose — finer at centre')
    expect(await canvasSnapshot(page)).toMatchSnapshot('sub-penrose-centre-hankin.png')
  })

  test('penrose finer at centre — thick woven hankin', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Subdivision: Penrose — finer at centre')
    await openTab(page, 2) // Style tab
    await page.locator('.prop-row').filter({ hasText: 'Band' }).getByText('Thick').click()
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('sub-penrose-centre-thick.png')
  })

  test('penrose random depth — celtic ribbon', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Subdivision: Penrose — random depth')
    await celticMotif(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('sub-penrose-random-celtic.png')
  })

  test('squares finer at centre — depth 3, edge arcs', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Subdivision: Squares — finer at centre')
    await setSlider(page, '#sub-depth-slider', 3)
    await waitForRender(page)
    await edgeArcs(page, { points: '2', band: 'Ribbon' })
    expect(await canvasSnapshot(page)).toMatchSnapshot('sub-square-centre-edge-arcs.png')
  })

  test('triangles finer at centre — hankin', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Subdivision: Triangles — finer at centre')
    expect(await canvasSnapshot(page)).toMatchSnapshot('sub-triangle-centre-hankin.png')
  })
})

// ── Lee rosettes ────────────────────────────────────────────────────────────
//
// Motif → Type → Rosette (src/rosette.js): regular tiles with 7+ sides get a
// Lee rosette, every other tile keeps its Hankin star. Picking Rosette sets θ
// to Lee's classic angle for the largest such tile.
async function rosetteMotif(page) {
  await openTab(page, 1) // Motif tab
  await page.locator('#motif-rosette').click()
  await page.waitForTimeout(150)
}

// Sets a range input through the native value setter so React sees the change.
async function setRosetteQ(page, value) {
  await page.locator('#rosette-q-slider').evaluate((el, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    set.call(el, String(v))
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  await page.waitForTimeout(120)
}

test.describe('lee rosettes', () => {
  test('truncated square — rosette at the classic angle', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await rosetteMotif(page)
    await expect(page.locator('.prop-row').filter({ hasText: 'Classic' }).locator('.prop-value')).toHaveText('67.5°')
    expect(await canvasSnapshot(page)).toMatchSnapshot('rosette-488.png')
  })

  test('truncated square — thick woven rosette', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await rosetteMotif(page)
    await openTab(page, 2) // Style tab
    await page.locator('.prop-row').filter({ hasText: 'Band' }).getByText('Thick').click()
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('rosette-488-thick.png')
  })

  test('truncated trihexagonal — rosette, petals 0.5', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.6.12 — Truncated Trihexagonal')
    await rosetteMotif(page)
    await setRosetteQ(page, 0.5)
    expect(await canvasSnapshot(page)).toMatchSnapshot('rosette-4612-petals-half.png')
  })

  test('girih decagons-bowties — rosette', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons & Bowties')
    await rosetteMotif(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('rosette-girih-db.png')
  })

  test('rosette changes the SVG export', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    const exportSvg = async () => {
      await openTab(page, 2) // Style tab
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByText('Export SVG').click(),
      ])
      const fs = await import('fs')
      return fs.readFileSync(await download.path(), 'utf8')
    }
    const hankin = await exportSvg()
    await rosetteMotif(page)
    const rosette = await exportSvg()
    const count = svg => (svg.match(/<path d="M /g) ?? []).length
    // Each octagon gains a shoulder bend per strap: more segments than Hankin
    expect(count(rosette)).toBeGreaterThan(count(hankin))
  })
})

// ── Cut-paper render ────────────────────────────────────────────────────────
//
// Style → Render → Cut paper draws the motif's centrelines as one solid region
// (src/cutPaper.js): strands of a set width with mitred corners, framed by the
// patch outline.
async function cutPaper(page) {
  await openTab(page, 2) // Style tab
  await page.locator('#render-cut').click()
  await page.waitForTimeout(150)
}

test.describe('cut paper', () => {
  test('hankin default — cut paper', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await cutPaper(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('cut-paper-hankin-default.png')
  })

  test('hankin thick — cut paper cuts both band lines', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 2) // Style tab
    await page.locator('.prop-row').filter({ hasText: 'Band' }).getByText('Thick').click()
    await cutPaper(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('cut-paper-hankin-thick.png')
  })

  test('hexagonal woven edge-arc ribbons — cut paper cuts both ribbon lines', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await edgeArcs(page, { tiling: '1-Uniform: 6³ — Hexagonal', points: '2', paths: 'Woven', band: 'Ribbon' })
    await cutPaper(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('cut-paper-edge-ribbon-woven-hex.png')
  })

  test('square celtic — cut paper, no frame', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4⁴ — Square')
    await celticMotif(page)
    await cutPaper(page)
    await page.locator('#cut-frame-none').click()
    await page.waitForTimeout(150)
    expect(await canvasSnapshot(page)).toMatchSnapshot('cut-paper-celtic-square-noborder.png')
  })

  test('penrose — rectangular A-series frame, landscape, thick', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    await cutPaper(page)
    await page.locator('#cut-frame-rect').click()
    await page.locator('#cut-frame-ratio').selectOption('A')
    await page.locator('#cut-frame-landscape').click()
    await page.locator('#cut-frame-width-slider').evaluate(el => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '0.6')
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await page.waitForTimeout(150)
    expect(await canvasSnapshot(page)).toMatchSnapshot('cut-paper-penrose-rect-a-landscape.png')
  })

  test('penrose — circle frame', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    await cutPaper(page)
    await page.locator('#cut-frame-circle').click()
    await page.waitForTimeout(150)
    expect(await canvasSnapshot(page)).toMatchSnapshot('cut-paper-penrose-circle.png')
  })

  test('svg export is a single filled path', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await cutPaper(page)
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.export-btn').click(),
    ])
    const fs = await import('fs')
    const svg = fs.readFileSync(await download.path(), 'utf8')
    const paths = svg.match(/<path /g) ?? []
    expect(paths.length).toBe(1)
    expect(svg).toContain('fill-rule="nonzero"')
    expect(svg).not.toContain('stroke="#000"')
  })
})

// ── Kufic labyrinth ─────────────────────────────────────────────────────────
//
// Seeded (default seed 1) and deterministic, so pixel baselines work.
async function kufic(page, tiling) {
  if (tiling) {
    await openTab(page, 0)
    await page.locator(`.tiling-thumb-item[title="${tiling}"]`).click()
    await waitForRender(page)
  }
  await openTab(page, 1)
  await page.locator('#motif-kufic').click()
  await page.waitForTimeout(120)
}

test.describe('kufic labyrinth', () => {
  test('4.8.8 — symmetric repeated glyphs with frames', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await kufic(page, '1-Uniform: 4.8² — Truncated Square')
    expect(await canvasSnapshot(page)).toMatchSnapshot('kufic-488-default.png')
  })

  test('Penrose — no frame, even bands across edges', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await kufic(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    await page.locator('#kufic-frame-toggle').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('kufic-penrose-no-frame.png')
  })

  test('girih — decagons, hexagons and bow ties', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await kufic(page, 'Girih: Decagons, Hexagons & Bowties')
    expect(await canvasSnapshot(page)).toMatchSnapshot('kufic-girih-dhb.png')
  })

  test('square — 8 cells, varied glyphs, global lattice, tile ink', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await kufic(page, '1-Uniform: 4⁴ — Square')
    await setRange(page, '#kufic-cells-slider', 8)
    await page.locator('#kufic-vary').click()
    await page.locator('#kufic-lattice-global').click()
    await openTab(page, 2)
    await page.locator('#kufic-ink-tiles').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('kufic-square-vary-global.png')
  })

  test('4.8.8 — cut paper (ink is the paper)', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await kufic(page, '1-Uniform: 4.8² — Truncated Square')
    await openTab(page, 2)
    await page.locator('#render-cut').click()
    await page.waitForTimeout(150)
    expect(await canvasSnapshot(page)).toMatchSnapshot('kufic-488-cut-paper.png')
  })

  test('4.8.8 — black outline band', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await kufic(page, '1-Uniform: 4.8² — Truncated Square')
    await openTab(page, 2)
    await page.locator('#kufic-outline-band').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('kufic-488-outline-band.png')
  })

  test('4.8.8 — black outline line', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await kufic(page, '1-Uniform: 4.8² — Truncated Square')
    await openTab(page, 2)
    await page.locator('#kufic-outline-line').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('kufic-488-outline-line.png')
  })
})

// ── Knotwork fill ───────────────────────────────────────────────────────────
//
// A Celtic knot in every tile, seeded (default seed 1), so pixel baselines work.
async function knotwork(page, tiling) {
  if (tiling) {
    await openTab(page, 0)
    await page.locator(`.tiling-thumb-item[title="${tiling}"]`).click()
    await waitForRender(page)
  }
  await openTab(page, 1)
  await page.locator('#motif-knot').click()
  await page.waitForTimeout(120)
}

test.describe('knotwork fill', () => {
  test('girih — symmetric knots with breaks', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await knotwork(page, 'Girih: Decagons, Hexagons & Bowties')
    expect(await canvasSnapshot(page)).toMatchSnapshot('knot-girih-dhb.png')
  })

  test('4.8.8 — 6 cells, no breaks, varied, tile grounds, no border', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await knotwork(page, '1-Uniform: 4.8² — Truncated Square')
    await setRange(page, '#knot-cells-slider', 6)
    await setRange(page, '#knot-breaks-slider', 0)
    await page.locator('#knot-vary').click()
    await openTab(page, 2)
    await page.locator('#knot-ground-tiles').click()
    await page.locator('#knot-border-toggle').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('knot-488-plait-tiles.png')
  })

  test('Penrose — no frame, cut paper in cell units', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await knotwork(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    await page.locator('#knot-frame-toggle').click()
    await openTab(page, 2)
    await page.locator('#render-cut').click()
    await page.waitForTimeout(150)
    expect(await canvasSnapshot(page)).toMatchSnapshot('knot-penrose-cut.png')
  })
})

// ── Arabesque fill ──────────────────────────────────────────────────────────
//
// Scrolling stems, leaves and flowers in every tile, seeded (default seed 1).
async function arabesque(page, tiling) {
  if (tiling) {
    await openTab(page, 0)
    await page.locator(`.tiling-thumb-item[title="${tiling}"]`).click()
    await waitForRender(page)
  }
  await openTab(page, 1)
  await page.locator('#motif-arabesque').click()
  await page.waitForTimeout(150)
}

test.describe('arabesque fill', () => {
  test('girih — navy on cream, full symmetry', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await arabesque(page, 'Girih: Decagons, Hexagons & Bowties')
    expect(await canvasSnapshot(page)).toMatchSnapshot('arabesque-girih-dhb.png')
  })

  test('triangular — small tiles fill, Scale changes them', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await arabesque(page, '1-Uniform: 3⁶ — Triangular')
    const before = await canvasSnapshot(page)
    expect(before).toMatchSnapshot('arabesque-triangular.png')
    await setRange(page, '#ara-scale-slider', 0.12)
    await page.waitForTimeout(150)
    expect((await canvasSnapshot(page)).equals(before)).toBe(false)
  })

  test('4.8.8 — larger scale, outline look, varied', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await arabesque(page, '1-Uniform: 4.8² — Truncated Square')
    await setRange(page, '#ara-scale-slider', 0.1)
    await setRange(page, '#ara-leaves-slider', 0.9)
    await page.locator('#ara-vary').click()
    await openTab(page, 2)
    await page.locator('#ara-look-outline').click()
    await page.waitForTimeout(150)
    expect(await canvasSnapshot(page)).toMatchSnapshot('arabesque-488-outline.png')
  })

  test('Penrose — mirror symmetry, cut paper', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await arabesque(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    await page.locator('#ara-sym-mirror').click()
    await openTab(page, 2)
    await page.locator('#render-cut').click()
    await page.waitForTimeout(300)
    expect(await canvasSnapshot(page)).toMatchSnapshot('arabesque-penrose-cut.png')
  })
})

// ── Art nouveau fill ────────────────────────────────────────────────────────

// Whiplash curves and tile-fitted plants (src/nouveau.js). No randomness, so
// pixel baselines work.
async function nouveau(page, tiling) {
  await page.goto('/')
  await waitForRender(page)
  await selectTiling(page, tiling)
  await openTab(page, 1)
  await page.locator('#motif-nouveau').click()
  await page.waitForTimeout(300)
}

test.describe('art nouveau fill', () => {
  test('Penrose — flowers among flowing curves, gold', async ({ page }) => {
    await nouveau(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    await page.locator('#nouveau-curve-flow').click()
    await openTab(page, 2)
    await page.locator('#nouveau-scheme-gold').click()
    await page.locator('#nouveau-style-solid').click()
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('nouveau-penrose-flowers.png')
  })

  test('4.8.8 — curves only, pinwheel, five strands, on paper', async ({ page }) => {
    await nouveau(page, '1-Uniform: 4.8² — Truncated Square')
    await page.locator('#nouveau-fill-curves').click()
    await page.locator('#nouveau-curve-flow').click()
    await page.locator('#nouveau-flow-pin').click()
    await setRange(page, '#nouveau-strands-slider', 5)
    await setRange(page, '#nouveau-curl-slider', 1.3)
    await openTab(page, 2)
    await page.locator('#nouveau-scheme-paper').click()
    await page.locator('#nouveau-style-solid').click()
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('nouveau-488-curves-paper.png')
  })

  test('girih — a plant in every tile, outlined', async ({ page }) => {
    await nouveau(page, 'Girih: Decagons, Hexagons & Bowties')
    await page.locator('#nouveau-fill-plants').click()
    await page.locator('#nouveau-plant-mixed').click()
    await openTab(page, 2)
    await page.locator('#nouveau-scheme-green').click()
    await page.locator('#nouveau-style-outline').click()
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('nouveau-girih-plants.png')
  })

  test('hexagons — tulips, cut paper', async ({ page }) => {
    await nouveau(page, '1-Uniform: 6³ — Hexagonal')
    await page.locator('#nouveau-plant-tulip').click()
    await page.locator('#nouveau-curve-flow').click()
    await openTab(page, 2)
    await page.locator('#render-cut').click()
    await page.waitForTimeout(300)
    expect(await canvasSnapshot(page)).toMatchSnapshot('nouveau-hex-cut.png')
  })

  test('squares — pointed coils round flowers, glazed', async ({ page }) => {
    await nouveau(page, '1-Uniform: 4⁴ — Square')
    expect(await canvasSnapshot(page)).toMatchSnapshot('nouveau-square-coils.png')
  })

  test('4.8.8 — pointed coils, pinwheel, cut paper', async ({ page }) => {
    await nouveau(page, '1-Uniform: 4.8² — Truncated Square')
    await page.locator('#nouveau-fill-curves').click()
    await page.locator('#nouveau-flow-pin').click()
    await openTab(page, 2)
    await page.locator('#render-cut').click()
    await page.waitForTimeout(300)
    expect(await canvasSnapshot(page)).toMatchSnapshot('nouveau-488-coils-cut.png')
  })
})

// ── Leaves fill ─────────────────────────────────────────────────────────────

test.describe('leaves fill', () => {
  const leaves = async (page, tiling) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, tiling)
    await openTab(page, 1)
    await page.locator('#motif-leaves').click()
    await page.waitForTimeout(300)
  }

  test('Penrose — a leaf in every rhomb', async ({ page }) => {
    await leaves(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    expect(await canvasSnapshot(page)).toMatchSnapshot('leaves-penrose.png')
  })

  test('4.8.8 — toothed rosettes, autumn', async ({ page }) => {
    await leaves(page, '1-Uniform: 4.8² — Truncated Square')
    await page.locator('#leaves-layout-rosette').click()
    await page.locator('#leaves-edge-toothed').click()
    await openTab(page, 2)
    await page.locator('#leaves-scheme-autumn').click()
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('leaves-488-autumn.png')
  })

  test('4.8.8 — one toothed leaf per tile, deep inlets', async ({ page }) => {
    await leaves(page, '1-Uniform: 4.8² — Truncated Square')
    await page.locator('#leaves-edge-toothed').click()
    await setRange(page, '#leaves-inlets-slider', 1)
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('leaves-488-inflated.png')
  })

  test('triangles — scalloped leaves, round inlet ends', async ({ page }) => {
    await leaves(page, '1-Uniform: 3⁶ — Triangular')
    await page.locator('#leaves-edge-lobed').click()
    await setRange(page, '#leaves-mouth-slider', 0.3)
    await page.locator('#leaves-drops-toggle').click()
    await openTab(page, 2)
    await page.locator('#leaves-scheme-autumn').click()
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('leaves-tri-drops.png')
  })

  test('hexagons — lobed sprigs, line drawing', async ({ page }) => {
    await leaves(page, '1-Uniform: 6³ — Hexagonal')
    await page.locator('#leaves-layout-sprig').click()
    await page.locator('#leaves-edge-lobed').click()
    await openTab(page, 2)
    await page.locator('#leaves-scheme-paper').click()
    await page.locator('#leaves-style-outline').click()
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('leaves-hex-sprigs.png')
  })

  test('girih — cut paper', async ({ page }) => {
    await leaves(page, 'Girih: Decagons, Hexagons & Bowties')
    await openTab(page, 2)
    await page.locator('#render-cut').click()
    await page.waitForTimeout(300)
    expect(await canvasSnapshot(page)).toMatchSnapshot('leaves-girih-cut.png')
  })
})

// ── Flowers fill ────────────────────────────────────────────────────────────

test.describe('flowers fill', () => {
  const flowers = async (page, tiling) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, tiling)
    await openTab(page, 1)
    await page.locator('#motif-flowers').click()
    await page.waitForTimeout(300)
  }

  test('hexagons — open iris flowers', async ({ page }) => {
    await flowers(page, '1-Uniform: 6³ — Hexagonal')
    expect(await canvasSnapshot(page)).toMatchSnapshot('flowers-hex.png')
  })

  test('squares — petals filling the tile, blush', async ({ page }) => {
    await flowers(page, '1-Uniform: 4⁴ — Square')
    await setRange(page, '#flowers-open-slider', 0)
    await openTab(page, 2)
    await page.locator('#flowers-scheme-blush').click()
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('flowers-square-blush.png')
  })

  test('Penrose — same way up, reshuffle hidden', async ({ page }) => {
    await flowers(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    await page.locator('#flowers-reshuffle').click()
    await page.locator('#flowers-turn-same').click()
    await expect(page.locator('#flowers-reshuffle')).toHaveCount(0)
    await openTab(page, 2)
    await page.locator('#flowers-scheme-narcissus').click()
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('flowers-penrose-same.png')
  })

  test('4.8.8 — cut paper', async ({ page }) => {
    await flowers(page, '1-Uniform: 4.8² — Truncated Square')
    await openTab(page, 2)
    await page.locator('#render-cut').click()
    await page.waitForTimeout(300)
    expect(await canvasSnapshot(page)).toMatchSnapshot('flowers-488-cut.png')
  })
})

test.describe('tiling menu thumbnails', () => {
  // Thumbnails render in the background (one per task) and are cached, so
  // reopening the Tiling tab redraws them from the cache straight away.
  const inkOf = (page, title) => page.locator(`.tiling-thumb-item[title="${title}"] canvas`).evaluate(el => {
    const d = el.getContext('2d').getImageData(0, 0, el.width, el.height).data
    let n = 0
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++
    return n
  })

  test('thumbnails fill in and survive reopening the tab', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await openTab(page, 0)
    const titles = ['1-Uniform: 6³ — Hexagonal', 'Girih: Decagons & Bowties', 'Subdivision: Squares — random depth']
    for (const t of titles) await expect.poll(() => inkOf(page, t), { timeout: 15000 }).toBeGreaterThan(500)
    const before = await Promise.all(titles.map(t => inkOf(page, t)))
    await page.locator('.drawer-tab').nth(0).click()   // close
    await page.waitForTimeout(200)
    await page.locator('.drawer-tab').nth(0).click()   // reopen
    const after = await Promise.all(titles.map(t => inkOf(page, t)))
    expect(after).toEqual(before)
  })
})

// ── Layer engine ──────────────────────────────────────────────────────────────
// The Layers render path must draw exactly what the legacy path draws, so
// these compare against the legacy baselines. `npm run test:layers` runs the
// whole suite this way; these few guard the drawer toggle itself.

async function useLayers(page) {
  await openTab(page, 2) // Style tab
  await page.locator('#engine-layers').click()
  await page.waitForTimeout(120)
  await expect(page.locator(`${CANVAS}[data-engine="layers"]`)).toHaveCount(1)
}

test.describe('layer engine', () => {
  test('toggle switches paths; default tiling matches legacy', async ({ page }) => {
    await page.goto('/?engine=legacy')
    await waitForRender(page)
    await expect(page.locator(`${CANVAS}[data-engine="legacy"]`)).toHaveCount(1)
    await useLayers(page)
    expect(await canvasSnapshot(page)).toMatchSnapshot('default-tiling.png')
    await page.locator('#engine-legacy').click()
    await expect(page.locator(`${CANVAS}[data-engine="legacy"]`)).toHaveCount(1)
  })

  test('thick lacería and star fill match legacy', async ({ page }) => {
    await page.goto('/?engine=layers')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await openTab(page, 2)
    await page.locator('.prop-row').filter({ hasText: 'Band' }).getByText('Thick', { exact: true }).click()
    await page.locator('#laceria-toggle').click()
    await page.waitForTimeout(80)
    await expect(page.locator(`${CANVAS}[data-engine="layers"]`)).toHaveCount(1)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-488-laceria.png')
  })

  test('celtic regions match legacy', async ({ page }) => {
    await page.goto('/?engine=layers')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await celticMotif(page)
    await page.locator('#celtic-regions-toggle').click()
    await page.locator('#celtic-random-breaks').click()
    await page.waitForTimeout(80)
    expect(await canvasSnapshot(page)).toMatchSnapshot('quick-488-celtic-regions.png')
  })

  test('cut paper matches legacy', async ({ page }) => {
    await page.goto('/?engine=layers')
    await waitForRender(page)
    await selectTiling(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    await cutPaper(page)
    await page.locator('#cut-frame-circle').click()
    await page.waitForTimeout(150)
    expect(await canvasSnapshot(page)).toMatchSnapshot('cut-paper-penrose-circle.png')
  })

  test('SVG export on the layers path keeps fills and centre groups', async ({ page }) => {
    await page.goto('/?engine=layers')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await openTab(page, 2)
    await page.locator('.prop-row').filter({ hasText: 'Band' }).getByText('Thick', { exact: true }).click()
    await page.locator('#laceria-toggle').click()
    await page.locator('#star-fill-on').click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.export-btn').click(),
    ])
    const fs = await import('fs')
    const svg = fs.readFileSync(await download.path(), 'utf8')
    expect(svg).toContain('<g id="fills"')
    expect(svg).toContain('<g id="centre"')
    expect(svg).toContain('<g id="over"')
  })
})

// ── Layer stack panel ─────────────────────────────────────────────────────────
// Layers tab: a hand-built stack drawn instead of the Motif / Style controls.

async function openLayers(page) {
  await openTab(page, 3)
}

async function pickPreset(page, id) {
  await openLayers(page)
  await page.locator('#stack-preset').selectOption(id)
  await page.waitForTimeout(400)
}

test.describe('layer graph editor', () => {
  test('4.8.8 — Kufic in the gaps between Hankin bands', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await pickPreset(page, 'kufic-gaps')
    await expect(page.locator(`${CANVAS}[data-engine="layers"]`)).toHaveCount(1)
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-488-kufic-gaps.png')
  })

  test('Penrose — carved Kufic (gilt bevel sunk into the corridors)', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    await pickPreset(page, 'kufic-carved')
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-penrose-kufic-carved.png')
  })

  test('girih — Knotwork in the gaps between Hankin bands', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons, Hexagons & Bowties')
    await pickPreset(page, 'knot-gaps')
    await expect(page.locator(`${CANVAS}[data-engine="layers"]`)).toHaveCount(1)
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-girih-knot-gaps.png')
  })

  test('girih — gilt Knotwork: bevelled bands, filled gaps', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons, Hexagons & Bowties')
    await pickPreset(page, 'knot-gilt')
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-girih-knot-gilt.png')
  })

  test('girih — Arabesque in the gaps between gold Hankin bands', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons, Hexagons & Bowties')
    await pickPreset(page, 'arabesque-gaps')
    await expect(page.locator(`${CANVAS}[data-engine="layers"]`)).toHaveCount(1)
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-girih-arabesque-gaps.png')
  })

  test('girih — gilded arabesque: bevelled stems on a dark ground', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons, Hexagons & Bowties')
    await pickPreset(page, 'arabesque-gilt')
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-girih-arabesque-gilt.png')
  })

  test('4.8.8 — gilt whiplash: every strand bevelled at its own width', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await pickPreset(page, 'nouveau-gilt')
    await expect(page.locator(`${CANVAS}[data-engine="layers"]`)).toHaveCount(1)
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-488-nouveau-gilt.png')
  })

  test('hexagons — glazed whiplash tile: coils and tulips lit in relief', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 6³ — Hexagonal')
    await pickPreset(page, 'nouveau-tile')
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-hex-nouveau-tile.png')
  })

  test('girih — art nouveau leaves in the gaps between Hankin bands', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons, Hexagons & Bowties')
    await pickPreset(page, 'nouveau-gaps')
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-girih-nouveau-gaps.png')
  })

  test('girih — leaves in the gaps between Hankin bands', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons, Hexagons & Bowties')
    await pickPreset(page, 'leaves-gaps')
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-girih-leaves-gaps.png')
  })

  test('4.8.8 — gilded leaves, folded along the midrib', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 4.8² — Truncated Square')
    await pickPreset(page, 'leaves-gilt')
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-488-leaves-gilt.png')
  })

  test('hexagons — glazed flower tiles', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, '1-Uniform: 6³ — Hexagonal')
    await pickPreset(page, 'flowers-glazed')
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-hex-flowers-glazed.png')
  })

  test('girih — flowers in the gaps between Hankin bands', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons, Hexagons & Bowties')
    await pickPreset(page, 'flowers-gaps')
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-girih-flowers-gaps.png')
  })

  test('girih — Hankin in the gaps between Hankin bands', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons & Bowties')
    await pickPreset(page, 'gaps')
    await expect(page.locator(`${CANVAS}[data-engine="layers"]`)).toHaveCount(1)
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-girih-hankin-gaps.png')
  })

  test('girih — three levels deep', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons & Bowties')
    await pickPreset(page, 'nested')
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-girih-nested.png')
  })

  test('penrose — zellij face fill', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Quasi-periodic: 5-fold (Penrose P3)')
    await pickPreset(page, 'zellij')
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-penrose-zellij.png')
  })

  // Subtiling: a vocabulary over the base tiling, which the preset brings along.
  for (const id of ['subtile-penrose', 'subtile-12']) {
    test(`subtiling preset — ${id}`, async ({ page }) => {
      await page.goto('/')
      await waitForRender(page)
      await pickPreset(page, id)
      await expect(page.locator('.gnode.unfed')).toHaveCount(0)
      expect(await canvasSnapshot(page)).toMatchSnapshot(`stack-${id}.png`)
    })
  }

  test('the Tiling node picks the base tiling; a vocabulary that does not fit is flagged', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await pickPreset(page, 'subtile-penrose')
    const node = l => page.locator(`.gnode[data-layer="${l}"]`)
    await node('tiles').locator('.gnode-name').click()
    await page.locator('.graph-tilings button[title="1-Uniform: 4⁴ — Square"]').click()
    await expect(node('tiles').locator('.gnode-name')).toContainText('4⁴')
    await expect(node('subtile')).toHaveClass(/unfed/)       // 10-gons on squares
    await node('subtile').locator('.gnode-name').click()
    await expect(page.locator('.graph-inspector .layer-error')).toContainText('8-gons or 12-gons')
    await page.locator('.graph-inspector button[id$="-fold-2"]').click()
    await expect(node('subtile')).not.toHaveClass(/unfed/)
  })

  // Embellishments: Faces → Paint steps fed by a motif's Bands or Gaps.
  for (const [id, file] of [
    ['bevel', 'stack-bevel-bands-gaps.png'],
    ['gilt', 'stack-gilt-bands-echo.png'],
    ['rope', 'stack-rope-bands.png'],
    ['celtic-plait', 'stack-celtic-plait.png'],
  ]) {
    test(`embellish preset — ${id}`, async ({ page }) => {
      await page.goto('/')
      await waitForRender(page)
      await pickPreset(page, id)
      expect(await canvasSnapshot(page)).toMatchSnapshot(file)
    })
  }

  test('gap margin works from the motif in the gaps too', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await pickPreset(page, 'gaps')
    // Selecting the inner Hankin (it reads the outer one's Gaps) shows the
    // outer one's margin, and moving it changes the drawing.
    await page.locator('.gnode[data-layer="hankin"] .gnode-head').nth(1).click()
    const slider = page.locator('.graph-inspector input[id$="-in-gapMargin"]')
    await expect(slider).toHaveCount(1)
    // Its own Gaps go nowhere, so it has no margin of its own.
    await expect(page.locator('.graph-inspector input[id$="-gapMargin"]')).toHaveCount(1)
    const before = await canvasInk(page)
    await setRange(page, '.graph-inspector input[id$="-in-gapMargin"]', 0.15)
    await page.waitForTimeout(300)
    expect((await canvasInk(page)).hash).not.toBe(before.hash)
  })

  test('weave gap slider closes the gap where bands cross', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await pickPreset(page, 'gaps')
    await page.locator('.gnode[data-layer="hankin"] .gnode-head').nth(0).click()
    const sel = '.graph-inspector input[id$="-overlapGap"]'
    await expect(page.locator(sel)).toHaveCount(1)
    const before = await canvasInk(page)
    await setRange(page, sel, 0)
    await page.waitForTimeout(300)
    expect((await canvasInk(page)).hash).not.toBe(before.hash)
  })

  test('wire Bands into a bevel by hand', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await pickPreset(page, 'rope')
    const before = await canvasInk(page)
    await page.locator('.gnode[data-layer="hankin"] .gport-out[data-port="bands"]').click()
    await page.locator('#plug-bevel').click()
    await page.waitForTimeout(300)
    await expect(page.locator('.gnode.unfed')).toHaveCount(0)
    const after = await canvasInk(page)
    expect(after.count).toBeGreaterThan(before.count)
  })

  test('hiding a node keeps it feeding the next; Controls switches back', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons & Bowties')
    await pickPreset(page, 'gaps')
    const before = await canvasInk(page)
    // Hide the outer Hankin: the inner one (fed by its Gaps) still draws.
    await page.locator('.gnode[data-layer="hankin"] .gnode-eye').first().click()
    await page.waitForTimeout(200)
    const hidden = await canvasInk(page)
    expect(hidden.count).toBeGreaterThan(0)
    expect(hidden.count).toBeLessThan(before.count)
    await page.locator('#stack-off').click()
    await page.waitForTimeout(200)
    expect(await canvasSnapshot(page)).toMatchSnapshot('girih-db-default-layers.png')
  })

  test('wire Gaps into a new node, unplug and replug it', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons & Bowties')
    await pickPreset(page, 'zellij')
    await expect(page.locator('.gnode')).toHaveCount(3)
    const before = await canvasInk(page)
    // Tap Hankin's Gaps output, then make a Celtic node plugged into it.
    await page.locator('.gnode[data-layer="hankin"] .gport-out[data-port="gaps"]').click()
    await expect(page.locator('.graph-plugbar')).toHaveCount(1)
    await page.locator('#plug-celtic').click()
    await page.waitForTimeout(300)
    await expect(page.locator('.gnode')).toHaveCount(4)
    await expect(page.locator('.gnode.unfed')).toHaveCount(0)
    await expect(page.locator('.graph-inspector[data-layer="celtic"]')).toHaveCount(1)
    const wired = await canvasInk(page)
    expect(wired.count).toBeGreaterThan(before.count)
    // Tapping a wired input unplugs it: the node is flagged and draws nothing.
    await page.locator('.gnode[data-layer="celtic"] .gport-in').click()
    await expect(page.locator('.gnode.unfed')).toHaveCount(1)
    await expect(page.locator('.graph-inspector .layer-error')).toHaveCount(1)
    await page.waitForTimeout(300)
    expect((await canvasInk(page)).count).toBe(before.count)
    // Plug the tiling's Tiles straight back into it.
    await page.locator('.gnode[data-layer="tiles"] .gport-out[data-port="tiles"]').click()
    await page.locator('.gnode[data-layer="celtic"] .gport-in').click()
    await expect(page.locator('.gnode.unfed')).toHaveCount(0)
  })

  test('outputs only plug into inputs that take them; deleting unplugs readers', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await pickPreset(page, 'zellij')
    // Strands can't feed a fill (it takes shapes).
    await page.locator('.gnode[data-layer="hankin"] .gport-out[data-port="strands"]').click()
    await expect(page.locator('.gnode[data-layer="face-fill"] .gport-in.cant')).toHaveCount(1)
    await expect(page.locator('#plug-face-fill')).toHaveCount(0)
    await page.locator('.gnode[data-layer="face-fill"] .gport-in').click()
    await expect(page.locator('.gnode.unfed')).toHaveCount(0)
    // Delete Hankin: the fill is left unplugged and flagged.
    await page.locator('.gnode[data-layer="hankin"] .gnode-del').click()
    await expect(page.locator('.gnode')).toHaveCount(2)
    await expect(page.locator('.gnode.unfed[data-layer="face-fill"]')).toHaveCount(1)
  })

  test('dragging a node moves it without redrawing differently', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await selectTiling(page, 'Girih: Decagons & Bowties')
    await pickPreset(page, 'gaps')
    const head = page.locator('.gnode[data-layer="guides"] .gnode-head')
    const box = await head.boundingBox()
    await page.mouse.move(box.x + 40, box.y + 10)
    await page.mouse.down()
    await page.mouse.move(box.x + 60, box.y + 90, { steps: 5 })
    await page.mouse.up()
    const after = await head.boundingBox()
    expect(after.y - box.y).toBeGreaterThan(60)
    expect(await canvasSnapshot(page)).toMatchSnapshot('stack-girih-hankin-gaps.png')
  })

  test('a drag never outlives the mouse press', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await pickPreset(page, 'gaps')
    const node = page.locator('.gnode[data-layer="guides"]')
    const head = node.locator('.gnode-head')
    const top = async () => (await node.boundingBox()).y

    // A lost release (e.g. a context menu swallowed it): the next move with no
    // button held ends the drag where it was, instead of the node leaping to
    // the cursor later.
    let box = await head.boundingBox()
    await page.mouse.move(box.x + 40, box.y + 10)
    await page.mouse.down()
    await page.mouse.move(box.x + 40, box.y + 50, { steps: 4 })
    const dropped = await top()
    await page.dispatchEvent('.gnode[data-layer="guides"] .gnode-head', 'contextmenu')
    await page.mouse.up()
    await page.mouse.move(box.x + 40, box.y + 120, { steps: 4 })
    await expect(node).not.toHaveClass(/dragging/)
    expect(Math.abs(await top() - dropped)).toBeLessThan(2)

    // Same with a release the page never hears about at all.
    box = await head.boundingBox()
    const before = await top()
    await page.mouse.move(box.x + 40, box.y + 10)
    await page.mouse.down()
    await page.mouse.move(box.x + 40, box.y + 40, { steps: 4 })
    const held = await top()
    await page.evaluate(() => {
      const stop = e => e.stopImmediatePropagation()
      window.addEventListener('pointerup', stop, { capture: true, once: true })
    })
    await page.mouse.up()
    await page.mouse.move(box.x + 40, box.y + 140, { steps: 4 })
    await expect(node).not.toHaveClass(/dragging/)
    expect(held - before).toBeGreaterThan(20)
    expect(Math.abs(await top() - held)).toBeLessThan(2)

    // Escape puts the node back.
    box = await head.boundingBox()
    const home = await top()
    await page.mouse.move(box.x + 40, box.y + 10)
    await page.mouse.down()
    await page.mouse.move(box.x + 40, box.y + 60, { steps: 4 })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    expect(Math.abs(await top() - home)).toBeLessThan(2)

    // Ctrl-click (a Mac right-click) does not start a drag.
    await page.keyboard.down('Control')
    await page.mouse.move(box.x + 40, box.y + 10)
    await page.mouse.down()
    await page.mouse.move(box.x + 40, box.y + 60, { steps: 4 })
    await page.mouse.up()
    await page.keyboard.up('Control')
    expect(Math.abs(await top() - home)).toBeLessThan(2)
  })

  test('a node stays under the cursor when the pointer leaves the header', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await pickPreset(page, 'gaps')
    const node = page.locator('.gnode[data-layer="guides"]')
    const box = await node.locator('.gnode-head').boundingBox()
    const nb = await node.boundingBox()
    await page.mouse.move(box.x + 40, box.y + 10)
    await page.mouse.down()
    // Fast moves well outside the header, then back: the grab point holds.
    await page.mouse.move(box.x + 300, box.y + 10)
    await page.mouse.move(box.x - 30, box.y + 70)
    await page.mouse.move(box.x + 80, box.y + 40)
    const during = await node.boundingBox()
    await page.mouse.up()
    const after = await node.boundingBox()
    expect(Math.abs(during.x - (nb.x + 40))).toBeLessThan(2)
    expect(Math.abs(during.y - (nb.y + 30))).toBeLessThan(2)
    expect(Math.abs(after.x - during.x)).toBeLessThan(2)
    expect(Math.abs(after.y - during.y)).toBeLessThan(2)
    await expect(node).not.toHaveClass(/selected/)
  })

  test('on a phone the view shifts up so the pattern clears the drawer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await waitForRender(page)
    const inkCentreY = () => page.locator(CANVAS).evaluate(el => {
      const o = document.createElement('canvas')
      o.width = el.width; o.height = el.height
      const ctx = o.getContext('2d')
      ctx.drawImage(el, 0, 0)
      const d = ctx.getImageData(0, 0, o.width, o.height).data
      let sum = 0, n = 0
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { sum += Math.floor(i / 4 / o.width); n++ }
      return sum / n
    })
    await pickPreset(page, 'gaps')
    await page.waitForTimeout(500)
    const drawerTop = (await page.locator('.drawer').boundingBox()).y
    const y = await inkCentreY()
    expect(y).toBeLessThan(drawerTop)
    expect(Math.abs(y - drawerTop / 2)).toBeLessThan(12)
  })

  test('on desktop the Layers drawer spans the viewport, inspector beside the graph', async ({ page }) => {
    await page.goto('/')
    await waitForRender(page)
    await pickPreset(page, 'gaps')
    const drawer = await page.locator('.drawer').boundingBox()
    expect(drawer.x).toBe(0)
    expect(drawer.width).toBe(1280)
    await page.locator('.gnode-name').first().click()
    const area = await page.locator('.graph-area').boundingBox()
    const insp = await page.locator('.graph-inspector').boundingBox()
    expect(insp.x).toBeGreaterThan(area.x + area.width - 1)
    expect(Math.abs(insp.y - area.y)).toBeLessThan(2)
    // Other tabs keep the narrow drawer docked on the right.
    await openTab(page, 1)
    expect((await page.locator('.drawer').boundingBox()).width).toBeLessThan(500)
  })
})
