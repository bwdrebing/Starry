# Starry — Codebase Guide

## Overview

Starry is a browser-based Islamic geometric pattern generator. It renders quasi-periodic and uniform tilings, then overlays a **Hankin motif** — a star-polygon pattern derived from the Polygons-in-Contact (PIC) algorithm. The UI is React + Vite; all geometry is drawn onto an HTML5 Canvas.

---

## Key Concepts

### 1. Tiling Generation

Two tiling systems are supported:

**Uniform / Archimedean tilings** (`src/AntwerpCanvas.jsx`)
- Configurations are string-encoded (e.g. `'6-3/m30/r(h1)'`) and parsed by the `@hhogg/antwerp` library via `toShapes()`.
- Each shape is an array of 2D vertex coordinates (canvas pixels).

**Quasi-periodic tilings** (`src/penrose.js`)
- Uses **de Bruijn's multigrid method**: draw *n* families of equally-spaced parallel lines at angles `k·2π/n`, then find every pairwise intersection and project nearby sample points into the dual lattice to obtain rhombus vertices.
- `generateMultigrid(width, height, symmetry, steps)` returns `shapes` in the same format as Antwerp.
- Symmetry 5 → Penrose P3; 7 → heptagonal; 8 → Ammann-Beenker.
- All line families share one equal offset (`1/symmetry`), which makes the multigrid invariant under rotation by `2π/n` — the dual tiling therefore has exact n-fold rotational symmetry about the canvas centre (for n = 5 this is the classic Penrose "sun" pattern; the offset sum satisfies de Bruijn's Σγ ≡ 0 condition).

**Girih tilings** (`src/girih.js`)
- Periodic patterns of the classic Persian girih tiles (regular decagon, elongated hexagon, bow tie), all edges equal, all angles multiples of 36°.
- Tiles are built by a turtle walk over interior-angle lists and assembled with rigid edge-to-edge gluing; the resulting unit cells are replicated over an oblique lattice.
- Two periodic variants: `'db'` (decagons linked by bow-tie bridges; one decagon + one bow tie per cell) and `'dhb'` (staggered decagon rows with upright hexagons and mirrored bow-tie pairs; decagon + hexagon + 2 bow ties per cell). Config strings are `girih-db` / `girih-dhb`.
- Two radial **aperiodic** variants: `'rosette'` / `'wreath'` (configs `girih-rosette` / `girih-wreath`) grow a D10-symmetric patch outward from a central decagon, drawing on all five girih tiles (pentagon and rhombus included). `fillRadial` repeatedly fills the open vertex nearest the origin with the first tile corner (from a per-variant preference list) whose whole 20-element symmetry orbit fits without overlap, with a small backtracking budget. Global 10-fold symmetry makes the result necessarily non-periodic. Patches grow monotonically with radius, so they are memoised per variant and reused for smaller canvases.
- Tile meta is `{ girih: true, kind }`. Girih tiles follow the global Density (skip) setting like any other polygon: at Density 2 the decagon pairs edge *i* with edge *i+3*, producing the classic {10/3} ten-pointed star, while hexagons and bow ties (cycles of 6 edges or fewer) keep their adjacent-edge knots at every Density. The canonical girih angle is θ = 36° (straps cross edges at 54°).
- Both arrangements are verified combinatorially (interior vertex angles sum to 360°, every interior edge shared by exactly two tiles); the bow tie is non-convex and gets special motif handling (see edge pairing below).

### 2. Hankin Motif (`src/hankin.js`)

The core algorithm. For every polygon in the tiling:

1. **Edge rays** — Each edge emits two rays angled inward at ±θ from the inward normal, offset along the edge by `delta·edgeLen/2`. The left ray of edge *i* pairs with the right ray of edge *i+1*.
2. **Star points** — `rayIntersect()` finds where the paired rays meet. If they are parallel or diverge, `rayExitPolygon()` clips each ray to the polygon boundary instead.
3. **Segments** — Each ray is drawn from its origin to its computed endpoint.

#### Edge pairing (`buildPairMap`)

Ray pairing is computed by `buildPairMap(vertices, skip)`. Convex tiles pair edge *i* with edge *i+1+skip* around a single cycle (skip only activates for cycles with strictly more than 6 edges, so hexagons and smaller polygons always pair adjacent edges). Tiles with **exactly two reflex vertices** — the girih bow tie — are split at the reflex vertices into two 3-edge chains, and each chain pairs as its own closed cycle: the chain-closing pair meets across the waist, so each lobe gets a self-contained motif instead of straps straddling the concave pinch. The detection is purely geometric (no tile metadata), so it works identically through the motif cache's canonical frame.

#### Thick mode

When `thick=true`, `makeEdgeRays()` produces **two band variants** per polygon:
- `bplus` — outer band (`delta - bandWidth/cos(θ)`)
- `bminus` — inner band (`delta + bandWidth/cos(θ)`)

The band offsets are evaluated at each edge's **midpoint** (shared between adjacent tiles), so both tiles compute the same offset and the band lines are continuous across tile boundaries.

#### Painters algorithm / overlap (`getHankinSegments`)

With thick bands, each tile edge radiates a **+ band** (its left ray) and a **− band** (its right ray); each band is a ribbon bounded by its `bplus`/`bminus` boundary lines. Bands weave by alternating over/under at successive ribbon crossings, decided **per crossing** along each band's travel:

- Crossings between bands of different strands are found with `bandCrossParam()` and sorted along each band by a representative `t`. (The two bands of one strand join at the star point — a bend in the ribbon, not a crossing — so they are never woven against each other.)
- A **+ band** is *over* at its even-numbered crossings (0th, 2nd, …); since its first crossing is the − band of its own edge, + always occludes − at the shared edge. A **− band** is *over* at its odd-numbered crossings, so the two rules agree wherever the geometry alternates cleanly.
- When both bands at a crossing claim the same state, the + band wins over the − band; between same-sign bands the first wins.
- The under band at each crossing gets a gap cut over the span where it passes behind the other band's ribbon (entry to exit through both boundary lines, plus an `extraGap` margin), via `mergeIntervals()` + `pushWithGaps()`.

Segments that received gaps are returned in `underSegs` (drawn first); untouched segments in `overSegs`.

**Parallel-ray special case:** When two adjacent edge rays are exactly parallel, `rayIntersect()` returns `null` (denominator `< 1e-10`) and the code falls back to `rayExitPolygon()`. Likewise, `bandCrossParam()` returns `[]` for parallel non-collinear band segments — meaning no crossing is found and the bands are not woven there, which breaks the weave appearance. This is the known bug with thick motifs at parallel-ray angles.

#### Motif caching (congruent tiles)

When `parquetDirection === 'none'`, θ is spatially constant and every motif quantity scales with edge length, so a tile's motif is equivariant under rotation + translation. `getHankinSegments` exploits this: each tile is mapped to a canonical frame (vertex 0 at the origin, edge 0→1 along +x), the per-tile computation (`computeTileSegments`) runs once per distinct canonical shape, and the cached segments are stamped onto every congruent tile through its own rigid transform. The cache key is the canonical vertex list quantised to 0.01 px — a near-miss only costs a redundant recompute, never a wrong reuse — and the whole cache is cleared whenever any motif parameter (θ, delta, thick, overlap, overlapGap, bandWidth, skip) changes. Reflected tiles hash to different keys, as required since the motif is chiral. Any spatially varying θ mode bypasses the cache entirely.

### 3. Parquet deformation

`buildThetaAt(shapes, ...)` returns a `(x, y) => theta` function that maps canvas position to a local θ value, producing a smooth variation across the pattern. Modes:
- `'none'` — constant θ everywhere
- `'ltr'` / `'btt'` — linear gradient left-to-right or bottom-to-top
- `'centered'` — radial gradient from origin
- `'fn'` — animated function (wave, ripple, pulse) driven by `time * speed`

Each edge samples θ at its **midpoint**, ensuring both tiles that share an edge use identical θ and band offsets.

### 4. Truchet arcs (`src/truchet.js`, `src/squareTruchet.js`, `src/spiral.js`)

The Truchet motif (available on the triangular and square 1-uniform tilings via
Motif → Type → Truchet) draws arcs around each tile vertex in turn: vertex A
draws freely, B is clipped outside A's disc, C outside A's and B's, and so on,
producing a stacked-disc occlusion illusion from stroked lines alone.

**Rings vs spirals** — the Arcs control picks how consecutive control points on
a wedge's two edges are joined:

- `spiral = 0` (Rings) — point *k* joins point *k*, so each arc is a circular
  arc of constant radius `k·lineSpacing`, drawn with `ctx.arc` and clipped
  analytically by `clipArcOutsideDisc`.
- `spiral = ±1` (Spiral ↻ / ↺) — point *k* joins point *k±1*, so the radius
  ramps by one `lineSpacing` across the arc's angular span: one turn of an
  Archimedean spiral. The index range is shifted one step inward
  (`spiralArcStarts`) so the arc count matches rings: the innermost arc runs
  between index `r0−1` and `r0`, which at the default `r0 = 1` starts at index 0
  — the tile vertex itself. Without it the innermost turn would begin in mid-air
  one `lineSpacing` out with nothing joining it. The outer end stays at `r1`.

Spirals chain across tiles: every wedge is swept in the direction of increasing
angle, and the wedges around a shared vertex tile the full 2π, so an arc leaving
a shared edge at radius `(k+1)·lineSpacing` meets its neighbour's arc arriving
there at the same radius. The spiral therefore continues through every tile that
meets at the vertex instead of stopping at the tile boundary.

Canvas has no spiral primitive, so `src/spiral.js` strokes spirals as polylines
(`spiralPolylines`) sampled at ~2.5 px. Occlusion is resolved by testing samples
and bisecting at each visibility flip: a spiralling vertex's outer boundary is
not a disc but a ramping radius, so occluders carry their wedge (`a1`, `a2`)
alongside their outermost ring index (`occluderRadius`). Ring mode keeps the
original analytic path untouched, so its output is unchanged.

### 5. Holly & berries tile set (`src/holly.js`)

A **tile-set motif**: instead of overlaying straps, every tile carries its own
illustrated design (flat matte glaze, dark raised outline around each colour
field — Arts & Crafts art-tile style), and the designs join seamlessly across
edges. Defined for the 5-fold Penrose P3 tiling and for tilings of regular
polygons; the TILINGS entry flag `holly: true` enables it (Penrose plus the
tilings containing octagons or dodecagons). Motif → Type → Holly.
`buildHolly` dispatches on `meta.vindex`.

#### Penrose P3

It is driven by the de Bruijn **vertex index** that `generateMultigrid` records
per vertex (`meta.vindex`, Σk over the families; `meta.symmetry` is also
recorded). Around every rhombus the indices run s, s+1, s+2, s+1 with s mod 5
∈ {0, 1}, so each edge joins classes c and c+1. Any curve that crosses each
edge of class (c, c+1) at a fixed fraction f(c) from its class-c end meets its
neighbour's curve at the same point; curves are arcs centred on tile corners,
so they meet the edge perpendicularly and the join is tangent-continuous.

- **Vines** — arcs around the two middle-index corners (radius `vine`·L in
  s≡0 tiles, `(1−vine)`·L in s≡1 tiles; non-touching for vine ∈ (0.412, 0.5]).
  Thick tiles hang a sprig (leaf pair + berries) on each vine and a leaf inside it.
- **Wreaths** — arcs of radius `wreath`·L around class-0 and class-3 corners.
  Those corners are extreme in every tile that meets them, so the arcs close
  into full rings; leaves run clockwise around each ring and a berry cluster
  sits at its centre.
- **Free corners** (extreme, class 1/2) — a leaf along the thick tile's long
  diagonal; where ≥2 radiating leaves meet at a vertex, a berry cluster.

#### Regular-polygon tilings

Every vine crosses every edge at its midpoint, perpendicular to it, so any
per-tile choice of vines joins its neighbours. In an n-gon the midpoint of edge
i joins those of edges i ± k by an arc centred where the two edge lines meet
(that centre lies on both lines, so the arc is perpendicular to both). k = 1
(corner arcs of radius L/2, closing into a ring around every vertex) for
n ≤ 8; k = round(n/4) for dodecagons, a curved star. Leaf size follows the
space: each leaf is sized by ray-casting to the nearest vine (`rayToArcs`), so
octagons and dodecagons get large central sprays (alternating big/small
leaves, bigger berries), while squares and triangles get small sprigs. Corner
leaves meet as rosettes at vertices, with small berries where vines fork at
edge midpoints. Ground colour is chosen by side count. Controls: Glaze,
Leaves (`hollyLeafScale`), Berries.

#### Rendering

`buildHolly(shapes, opts)` returns a display list of SVG path strings, which
`drawHolly` renders through cached `Path2D`s (the canvas caches the list per
shapes + geometry options, so pan/zoom is cheap) and `hollySVG` serialises for
Export SVG. Palettes live in `HOLLY_PALETTES`.

### 6. Rendering (`src/AntwerpCanvas.jsx`)

- `AntwerpCanvas` is a `forwardRef` component that owns the `<canvas>` element.
- A `requestAnimationFrame` loop calls `drawHankin()` every frame when animated.
- All mutable props are mirrored into refs so the rAF callback always sees current values without re-subscribing.
- Polygon colours are looked up by side-count (triangles, squares, hexagons, etc.) from `PALETTE`; quasi-periodic rhombuses are coloured by the angular-step difference between the two multigrid families that produced them.
- **Export SVG** calls `getHankinSegments()` to collect all segment data and serialises it directly to an SVG `<path>` string.

### 7. UI (`src/App.jsx`)

All state lives in `App`. Key controls:

| Control | State | Effect |
|---|---|---|
| Pattern | `tilingIndex` | Selects Archimedean or quasi-periodic config |
| Radius | `radius` | Scales how much of the canvas the tiling fills |
| Motif | `showMotif` | Toggles Hankin overlay |
| Angle (θ) | `thetaDeg` | Ray angle in degrees (10–80°) |
| Parquet | `parquetDirection` | Spatial θ variation mode |
| Delta | `delta` | Along-edge offset of ray origins (0–0.9) |
| Thick | `thick` | Enables double-band mode; forces `overlap=true` |
| Width | `bandWidth` | Half-width of thick bands (0.01–0.5) |
| Type | `motifType` | Hankin motif, Truchet arcs (triangular / square tilings only) or Holly (Penrose P3 only) |
| Arcs | `truchetSpiral` | Truchet arcs as rings (`0`) or spirals (`±1` for chirality) |
| Glaze / Vine / Wreath / Leaves / Berries | `hollyPalette`, `hollyVine`, `hollyWreath`, `hollyLeafScale`, `hollyBerries` | Holly tile-set palette and geometry (Vine/Wreath: Penrose; Leaves: polygon tilings) |

`overlap` is always set equal to `thick` (`overlap={thick}` in JSX), so overlap rendering is inseparable from thick mode in the current UI.

---

## Testing

Screenshot tests use Playwright to render the app in a headless browser and compare the canvas bitmap against committed baseline images.

### Running tests

```bash
npm test               # run all tests against committed baselines
npm run test:update    # re-generate baselines after an intentional visual change
```

Each test builds the app (`vite build`) and serves it via `vite preview`, then takes a pixel-exact screenshot of the tiling canvas (composited on black). Tests take ~60 seconds due to the build step.

Baseline PNGs live in `tests/__snapshots__/`. Commit them whenever you run `test:update`.

### After implementing a feature

1. Run `npm test` to confirm nothing regressed.
2. If the feature intentionally changes canvas output, run `npm run test:update` to regenerate the affected snapshots, review the diff, then commit the updated PNGs alongside the code change.
3. Add new test cases in `tests/canvas.spec.js` for any new rendering states the feature introduces (new tiling type, new control combination, etc.).

### Adding a new snapshot test

```js
test('my new state', async ({ page }) => {
  await page.goto('/')
  await waitForRender(page)
  // interact with the UI to reach the state under test
  expect(await canvasSnapshot(page)).toMatchSnapshot('my-new-state.png')
})
```

Run `npm run test:update` once to create the baseline, then `npm test` on subsequent runs to guard it.

---



| File | Purpose |
|---|---|
| `src/hankin.js` | All motif geometry: ray construction, intersection, thick bands, painters algorithm |
| `src/truchet.js` | Triangular Truchet tiling, arc drawing and tile editing |
| `src/squareTruchet.js` | Square Truchet tiling, arc drawing and tile editing |
| `src/spiral.js` | Spiral Truchet arcs: polyline sampling and spiral-boundary occlusion |
| `src/penrose.js` | Quasi-periodic tiling via de Bruijn multigrid |
| `src/holly.js` | Holly & berries tile-set motif (Penrose P3 and regular-polygon tilings) |
| `src/girih.js` | Periodic girih tilings (decagon / hexagon / bow tie) |
| `src/AntwerpCanvas.jsx` | Canvas component, rAF loop, Antwerp tiling, SVG export |
| `src/App.jsx` | Root component, all UI controls and state |
| `src/StarryCanvas.jsx` | Decorative starfield background canvas |

---

## Geometry Conventions

- **Canvas coordinates**: origin top-left, y increases downward.
- **Shapes**: arrays of `[x, y]` vertices. `ensureClockwise()` normalises winding order before ray construction.
- **Rays**: `{ origin: [x,y], dir: [dx,dy] }` where `dir` is a unit vector.
- **Segments**: `[[x1,y1], [x2,y2]]` pairs stored in `underSegs` / `overSegs`.
- **`t` parameter**: fractional position along a segment (0 = start, 1 = end). `bandCrossParam` returns an unclamped `t`; callers clamp it to `[0,1]`.
