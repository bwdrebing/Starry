# Starry — Codebase Guide

## Overview

Starry is a browser-based Islamic geometric pattern generator. It renders quasi-periodic and uniform tilings, then overlays a **Hankin motif** — a star-polygon pattern derived from the Polygons-in-Contact (PIC) algorithm. The UI is React + Vite; all geometry is drawn onto an HTML5 Canvas.

---

## Every feature ships as a layer graph node

The layer graph (Layers tab, §9a) is where features get combined, so a new motif, fill, tiling operation or embellishment is **not done until it works as a graph node**. A Motif / Style control alone is not enough. New options on an existing feature must be added to its node too. Do this in the same PR, without being asked:

1. **Layer** — define it in `src/layers/` with typed `input` / `output` (Tiles, Strands, Faces, Paint) and register it in `BUILTIN_LAYERS` (`builtin.js`). Draw through paint ops (`paint.js`) that the legacy path shares, so both engines stay pixel-identical.
2. **Node** — add it to `GRAPH_LAYERS` in `graph.js` (and `MOTIF_LAYERS` if it outputs Strands), and to `LAYER_UI` in `catalogue.js` with a label, a hint and **every** user-facing option, using the same ranges and defaults as the drawer.
3. **Outputs** — a motif supplies `centrelines` (Gaps / Centres), `bandSpines` (Bands) and `cutLines` or `cutRegion` (cut paper). Wire each output to a real reader and look at the result:
   - Gaps / Centres into a face fill and into another motif: no face may cover the whole tile or patch.
   - Bands into a bevel: the bevel has to be visible. A layer that paints opaque fills must set `z` on its ops, or it hides the fills (−1) and bevels (−0.5) that read from it.
   - Strands into cut paper.
4. **Input** — a node that takes Tiles must also work when fed another motif's Gaps, and a Subtiling.
5. **Preset and tests** — add at least one `GRAPH_PRESETS` entry that combines it with another node, a snapshot test of that preset (`layer graph editor` in `tests/canvas.spec.js`), and a unit test in `graph.test.js`.

If a feature can't be a node (e.g. pure UI), say so in the PR description.

---

## Key Concepts

### 1. Tiling Generation

Two tiling systems are supported:

**Uniform / Archimedean tilings** (`src/AntwerpCanvas.jsx`)
- Configurations are string-encoded (e.g. `'6-3/m30/r(h1)'`) and parsed by the `@hhogg/antwerp` library via `toShapes()`.
- Always import `toShapes` from `src/antwerp.js`, never from the package. That wrapper patches antwerp's `Group` at load: `addShape` de-duplication, `addLineSegments` and `connectLineSegments` were quadratic in tile count (the default tiling took ~6.5 s to build at 1280×800, the triangular one ~160 s in Node) and now use 1 px centroid grids with the same comparisons, so output is byte-identical. It also mutes a leftover debug `console.log` inside `toShapes`.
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

**7-fold sub-grid** (`src/subgrid.js`, config `subgrid7`)
- After Bonner & Pelletier, *A 7-Fold System for Creating Islamic Geometric Patterns* (Bridges 2012): the 7-fold rhombus tiling is only a guide ("super tiles") for a finer sub-grid.
- A regular 14-gon (circumradius R) sits on every rhombus vertex with a **vertex** pointing along every rhombus edge direction, so a corner of angle k·π/7 holds exactly k of its edges.
- **Shield** tiles — heptagon vertices 1,2,4,5,7, same edge length a as the 14-gon (`shieldOnEdge`) — stand on 14-gon edges: base 4–5 on the edge, walls 2–4 / 5–7 (short diagonals, d = 2a·cos(π/7)) along the 14-gon's radial lines, so neighbouring shields share walls. In the narrowest rhombus the acute corner holds one 14-gon edge whose shield's walls run along both rhombus edges to the obtuse corners' 14-gon vertices, giving **S = 2R + d** and `rosetteRadius(S) = S / (2 + 4·sin(π/14)·cos(π/7)) ≈ 0.357·S`.
- Overlapping 14-gons (only across the narrow rhombus's short diagonal) merge into **union** tiles (the "8"); the shields nestle into their crooks.
- Shields are placed per rhombus, corners in order of increasing angle, each kept only if it stays inside its rhombus and overlaps no 14-gon or earlier shield. What remains of each rhombus is, in 7-fold, one of two shapes (all edges a, all angles multiples of π/7): an S-shaped 10-gon, kept as an **interstice** tile, or a 12-gon (angles 3,6,9,6,3,8,3,6,9,6,3,8 in π/7, recognised by `splitInterstice` from its angle signature). The 12-gon is split into two **bow ties** — each end v3…v7 (and v9…v1) closed by reflecting its notch vertex v5 (v11) across the line through the midpoints of v3v4 & v6v7 (v9v10 & v0v1) — plus a middle equilateral 8-gon interstice.
- Meta `{ subgrid: true, kind: 'rosette' | 'union' | 'shield' | 'bowtie' | 'interstice' }`. Tiles scale with min(W, H) only, so `getSubgrid` (src/subtile.js) generates once per symmetry at a reference size and rescales (~1 s cold).

**Subtilings** (`src/subtile.js`; graph node *Subtiling*, menu configs `subgrid5` / `subgrid8`)
- `subtile(guide, { fold, spacing, cut, variant })` lays a **vocabulary** over any tiling whose edges point in n directions (multiples of π/n apart; `fittingFolds`). Vocabularies (`VOCABULARIES`, n = 3…7) are named by the 2n-gon ("rosette") they put on every guide vertex: 6-, 8-, 10-, 12-, 14-gons. The menu's 5- and 8-fold sub-grids are the 10-gons over Penrose and the 8-gons over Ammann-Beenker.
- A 2n-gon has corners on the guide edges for odd n and sides facing them for even n, which keeps its own sides in the direction set. Spacing `edge`: neighbours one tile edge apart (even n gets a square bridge across each guide edge); `touch`: no gap. Overlapping rosettes merge into unions; more than 5 in one union is refused.
- **Leftovers** (guide tile minus rosettes and bridges) are cut into the vocabulary's pieces by `fillLeftover`: exhaustive search at the sharpest corner, placing whole orbits under the leftover's rotational symmetry, highest order first, with a step budget. Fills are ranked by symmetry, then fewest tiles; `variant` picks one. Results are cached by the leftover's turn sequence. Leftovers with uneven sides, or that can't be filled, stay whole (kind `interstice`).
- With equal guide edges nearly every uniform tiling comes out edge to edge with a single edge length. Girih guides leave some uneven leftovers (the bow tie's waist); duals with mixed edge lengths keep their leftovers whole and get `conformTiling`.
- The 14-gon vocabulary is `shieldSubgrid` (src/subgrid.js) and only takes rhombus guides.
- When nothing fits, the guide is returned with `problem`, which the canvas reports (`onStackNotes`) and the node shows.
- Kinds: `rosette`, `union`, `square`, `interstice`, and the pieces' names.

**Dual tilings** (`src/dual.js`)
- Menu groups *Dual 1-Uniform (Laves)*, *Dual 2-Uniform*, *Dual 3-Uniform* are generated in `App.jsx` from the uniform entries; config strings are `dual:<antwerp config>`.
- `dualShapes(shapes)` puts a vertex at each tile's centre and emits one face per fully surrounded vertex of the base tiling (centres of the tiles meeting there, in angular order). Boundary vertices give no face. Meta is `{ dual: true, degree }`.
- Duals of 3⁶ / 4⁴ / 6³ are already in the list and are left out. The trihexagonal and two 3-uniform base configs fail in antwerp (`ErrorTransformNoChange`, only the seed patch is produced): the rhombille (`dual:rhombille`) is built directly by splitting each hexagon of 6³ into three rhombi, and the two 3-uniform duals are omitted (`BROKEN_BASES`).
**Subdivision tilings** (`src/subdivide.js`)
- Self-similar substitution tilings with **mixed depth**: some tiles are replaced by smaller copies of the same tiling, others are left coarse. Config strings are `sub-<rule>-<mode>`.
- Rules: `penrose` (Robinson half-rhombs, λ = φ; two halves of the same kind and level sharing their BC side merge back into a P3 rhomb, unpaired halves stay as triangles), `square` (quadtree, λ = 2), `triangle` (equilateral into four, λ = 2).
- Modes decide how deep each tile goes: `uniform`, `centre` (finer towards the middle), `rim` (finer outward), `random` (seeded coin per tile and level). The App's **Depth** slider (`subDepth`, 0–4) is the number of extra levels above the base level, which is chosen so the coarsest tiles are about a quarter of the smaller canvas side. A minimum-edge guard stops subdivision below a few pixels. Penrose halves decide at their BC midpoint, which they share with their partner, so rhombs split whole.
- **Conforming pass** (`conformTiling`): mixed depths create T-junctions, and every motif assumes edge-to-edge tilings. Each vertex lying strictly inside another tile's edge is inserted into that tile's outline as a flat (180°) corner (meta gets `conformed: true`), so every edge is shared by exactly two tiles again. Motif code treats flat corners specially in two places: `buildPairMap` uses a length-relative reflex test and Density counts only real corners, and Edge arcs runs its curve-inside check on tiles with flat corners.
- Tile meta is `{ sub: true, kind, level }` with kind `thick` / `thin` / `thickHalf` / `thinHalf` / `square` / `triangle`, coloured from `SUB_COLORS`. Subdivision tilings open at Scale 100 %.

### 2. Hankin Motif (`src/hankin.js`)

The core algorithm. For every polygon in the tiling:

1. **Edge rays** — Each edge emits two rays angled inward at ±θ from the inward normal, offset along the edge by `delta·edgeLen/2`. The left ray of edge *i* pairs with the right ray of edge *i+1*.
2. **Star points** — `rayIntersect()` finds where the paired rays meet. If they are parallel or diverge, `rayExitPolygon()` clips each ray to the polygon boundary instead.
3. **Segments** — Each ray is drawn from its origin to its computed endpoint.

#### Edge pairing (`buildPairMap`)

Ray pairing is computed by `buildPairMap(vertices, skip)`. Convex tiles pair edge *i* with edge *i+1+skip* around a single cycle (skip only activates for cycles with strictly more than 6 edges, so hexagons and smaller polygons always pair adjacent edges). Tiles with **exactly two reflex vertices** — the girih bow tie — are split at the reflex vertices into two 3-edge chains, and each chain pairs as its own closed cycle: the chain-closing pair meets across the waist, so each lobe gets a self-contained motif instead of straps straddling the concave pinch. Only short chains (≤ 6 edges each) use this; any other non-convex tile — 2n-gon unions, the sub-grid's irregular interstices — **infers** its pairing (`inferPairMap`, after Kaplan & Salesin): every left/right ray pair that meets inside the tile with both legs inside it is a candidate, taken greedily shortest-combined-length first, never pairing the two edges either side of a reflex corner (their rays diverge into a spike), so waist rays run on across the tile. Before inference, any convex run of more than 6 full-length edges (cut at reflex corners and at partial, clipped edges) — e.g. each lobe of a 2n-gon union, which is consecutive edges of one regular polygon — pairs like a convex tile, *i* → *i+1+skip*, so the Density setting applies to unions too; only the run-end rays left unpaired go through inference. The detection is purely geometric (no tile metadata), so it works identically through the motif cache's canonical frame. Inward edge normals come from the polygon's winding, not a centroid test, so they are right for non-convex tiles too.

For the 7-fold sub-grid, the paper's 14-s*k* pattern families correspond to θ = 90° − k·(180°/14): 14-s2 = 64.29°, s3 = 51.43°, s4 = 38.57°, s5 = 25.71°.

#### Thick mode

When `thick=true`, `makeEdgeRays()` produces **two band variants** per polygon:
- `bplus` — outer band (`delta - bandWidth/cos(θ)`)
- `bminus` — inner band (`delta + bandWidth/cos(θ)`)

The band offsets are evaluated at each edge's **midpoint** (shared between adjacent tiles), so both tiles compute the same offset and the band lines are continuous across tile boundaries.

Band widths are measured in one **reference length** per tiling, `referenceEdgeLength(shapes)` (the mean edge length, memoised per shapes array), not in each edge's own length. On tilings with one edge length this is that length, so output is unchanged; on duals with mixed edge lengths it keeps a band the same width along its whole length. The band offset is capped at the edge length. Celtic ribbon width, gap and break inset, and Edge-arc ribbon width, weave gap and stub dots, use the same reference length (Edge arcs: `refLen/(k+1)` per point spacing, narrowed only where an edge is too short).

#### Painters algorithm / overlap (`getHankinSegments`)

With thick bands, each tile edge radiates a **+ band** (its left ray) and a **− band** (its right ray); each band is a ribbon bounded by its `bplus`/`bminus` boundary lines. Bands weave by alternating over/under at successive ribbon crossings, decided **per crossing** along each band's travel:

- Crossings between bands of different strands are found with `bandCrossParam()` and sorted along each band by a representative `t`. (The two bands of one strand join at the star point — a bend in the ribbon, not a crossing — so they are never woven against each other.)
- A **+ band** is *over* at its even-numbered crossings (0th, 2nd, …); since its first crossing is the − band of its own edge, + always occludes − at the shared edge. A **− band** is *over* at its odd-numbered crossings, so the two rules agree wherever the geometry alternates cleanly.
- When both bands at a crossing claim the same state, the + band wins over the − band; between same-sign bands the first wins.
- The under band at each crossing gets a gap cut over the span where it passes behind the other band's ribbon (entry to exit through both boundary lines, plus an `extraGap` margin), via `mergeIntervals()` + `pushWithGaps()`.

Segments that received gaps are returned in `underSegs` (drawn first); untouched segments in `overSegs`.

**Chorded pairs (thick):** when a pair's centre rays don't meet inside the tile (parallel, diverging, or crossing outside — common on dual triangles), the strand runs along the chord between the two ray origins. The centre decides for every band variant. In thick mode `chordBand()` draws each boundary line as: along its own ray from the edge to a mitre, then parallel to the chord at the band's half-width, so the band keeps one width. Where the neighbouring tile's strand through that edge is chorded too, both tiles mitre their offset lines against each other instead; `chordNeighbours()` finds those (a pre-pass keyed by edge + the vertex the ray leans toward), and a meeting-mode neighbour trims its boundary to the same mitre when the bend lies on its side. Neighbour chord directions are part of the motif cache key. Band segments carry `s0`/`s1` travel fractions so weave ordering works when a boundary has several segments.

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

### 5. Celtic knot motif (`src/celtic.js`)

Motif → Type → Celtic, available on **every** tiling. It is the medial-graph
construction (Mercat; Cromwell; Kaplan & Cohen, "Computer Generated Celtic
Design"):

- **Crossings** sit at the midpoint of every interior tile edge.
- **Pieces** — inside each tile, consecutive edge midpoints are joined around
  each corner by a cubic Bézier leaving midpoint *i* along the Hankin left-ray
  direction (θ from the inward normal, leaning toward the corner) and arriving
  at midpoint *i+1* along the reversed right-ray direction. The left ray of an
  edge continued through the midpoint *is* the neighbour tile's left ray of
  that edge, so pieces join smoothly into strands that cross at 2θ (90° at the
  default θ = 45°). Control arms are `tension` × the distance to where the two
  tangent lines meet (2/3 reproduces the quadratic); parallel or diverging
  tangents fall back to a third of the chord, so squares at 45° give straight
  pieces — the classic diagonal plait. θ follows the Style-tab Angle and
  parquet Variation like Hankin (sampled at each edge midpoint).
- **Pairing** reuses `buildPairMap(vertices, 0)`: convex tiles pair edge *i*
  with *i+1*; the girih bow tie is split into two lobes closed across the
  waist. Density (skip) is ignored — skipped pairings would cross inside tiles.
- **Weave** — all tiles are wound the same way (`ensureClockwise`) and every
  piece starts at one crossing and ends at another; the piece that *starts* at
  a crossing is over, the one that *ends* there is under. Following a strand
  this alternates over/under with no global search (the medial graph is
  4-regular). In ribbon mode each piece is drawn as its two offset boundary
  lines; an under piece's lines are trimmed (walk back from the end, then
  bisect) where they come within `width·L/2 + gap·L` of the over strand's
  centreline, i.e. the over ribbon plus a `gap` margin. Line mode trims the
  centreline at `gap·L` alone. Gap is its own control (0–0.2, default 0.04):
  at 0 the under outline ends exactly on the over outline in ribbon mode, and
  the lines run through each other in line mode.
- **Bulge cap** — at obtuse corners the tangents lean into the tile's middle
  and the piece bows inward; in narrow tiles (Penrose thin rhombs) the two
  obtuse-corner pieces would cross mid-tile, a crossing the weave cannot see.
  Each piece may bow at most halfway to the tile's nearest other chord (less
  half the ribbon), so arms are shortened just enough. With this, strand
  centrelines cross only at edge midpoints on every tiling tested.
- **Breaklines** — a broken edge has no crossing: the two pieces on each side
  end at a point inset from the midpoint along the inward normal with tangent
  parallel to the edge, so they join smoothly. The inset is
  `max(0.2, 0.85·width)·L`, capped so the point stays on its side of both
  corner bisectors (otherwise at 36° corners the two break points swap sides
  and their pieces cross). Edges with only one tile in the visible patch are
  always breaks, so every strand is a closed loop.
- **Edge identity** — `edgeKey(a, b)` is the edge midpoint quantised to a
  0.5 px grid with an odd offset; both tiles sharing an edge agree on it. User
  breaks are a `Set` of keys held in `AntwerpCanvas` (`celticBreaksRef`),
  cleared when the tiling changes; they survive Scale changes because keys are
  world coordinates.
- **Editing** — with Celtic active, clicking/tapping a tile edge
  (`nearestEdge`) toggles a break; user-set breaks are marked by a faint gold
  line. **Random** replaces the set with each interior edge broken with the
  Breaks probability; with **sym**, `detectSymmetry` finds the largest
  rotation order (12…2) and a mirror axis about the origin under which the edge
  midpoints are invariant, and each edge's coin flip is keyed on its orbit
  (radius + folded angle), so the breaks share the patch's symmetry. The seed
  starts at 1 and increments per press, so the first press after a page load is
  deterministic (the snapshot test relies on this).
- Pieces are rebuilt every draw (no motif cache): breaks vary per edge, and a
  full-canvas Penrose patch takes ~150 ms; the default 15 % scale is a few ms.
- **SVG export** writes one `<path>` polyline per boundary line / centreline
  (`getCelticPaths`).

### 6. Truchet (edge arcs) (`src/edgeTruchet.js`)

A second, generalised Truchet motif (Motif → Type → **Edge arcs**, shown as
"Truchet (edge arcs)" in its tooltip) that works on **every** tiling: Archimedean,
2-/3-uniform, quasi-periodic and girih. Instead of arcs around tile vertices it
joins points on tile edges, so strands flow from tile to tile.

- **Connection points** — `edgePoints(vertices, k)` places k points on each edge
  at `t = j/(k+1)`. The set is symmetric under `t → 1−t`, so the neighbouring tile
  (which walks the shared edge the other way) produces the identical points. Each
  point carries its edge's inward normal and its spacing `edgeLen/(k+1)`. Points
  are listed in boundary order around the tile (winding-independent: the normal
  is flipped by the sign of the tile's signed area).
- **Matching** — a seeded random perfect matching of the tile's points. Default
  (*Separate*) is a **non-crossing** matching, drawn uniformly at random by the
  recursive construction (pair point 0 with an odd offset j, weighted by Catalan
  numbers of the two sides, recurse). *Woven* uses an unrestricted matching and
  weaves the crossings (below).
- **Odd point counts** (k odd on an odd-sided tile, e.g. k = 1 on triangles or
  pentagons) — one seeded point becomes a **terminal stub**: a short straight run
  along its inward normal, halfway to the centroid, ending in a dot (a rounded cap
  for ribbons). The neighbour still meets the stub perpendicularly at the edge,
  so the strand ends cleanly instead of leaving a gap. Requiring even `k·n` was
  rejected because it would forbid k = 1 (the most legible setting) on every
  tiling with triangles.
- **Curves** — `arcBezier(a, b)`: a cubic whose control points sit along each
  endpoint's inward normal, so every curve meets its edge at 90° and continues
  G1-smoothly into the neighbouring tile's curve. Handle length is the
  circular-arc value for the chord `c` and turning angle φ between the two
  normals: `h = (4/3)·tan(φ/4)·c/(2 sin(φ/2))` — `c/3` (straight / gentle S) for
  opposite parallel edges, `2c/3` (semicircular U-turn) for two points on the
  same edge.
- **Non-convex tiles** (the girih bow tie) — matchings are re-drawn (seeded, up to
  80 tries) until no curve leaves the tile, so no strand cuts across the
  concave notch.
- **Ribbons** — with Band → Ribbon each curve is drawn as two offset lines at
  ±`hw(t)` along the curve normal, where the half-width is
  `width · spacing / 2` at each end (lerped in between). Both tiles sharing an
  edge compute the same width there, so ribbon edges also join exactly.
- **Weave** — crossings between curves within a tile are found on 40-sample
  polylines; along each strand a curve is *over* at its even-numbered crossings
  (ties go to the earlier curve). The under strand is cut wherever it passes
  through the over strand's footprint (ribbon half-width + a small margin),
  with gap ends refined by bisection (`visibleRuns`). Over/under is decided per
  tile, so it does not alternate globally along a strand that crosses several
  tiles.
- **Randomness & editing** — the per-tile RNG is seeded from the global seed, the
  tile's quantised centroid and its *variant*. Motif → Reshuffle changes the
  global seed (default 1, so first renders and snapshot tests are deterministic).
  Clicking/tapping a tile bumps its variant (re-randomising its matching);
  shift-click steps back. Variants live in a `WeakMap` keyed by the shape array
  (`bumpEdgeTruchetVariant`) — Antwerp shapes carry a frozen number in their meta
  slot, so nothing can be written there. They reset when the tiling changes.
- **Caching** — geometry is cached per shape (WeakMap) keyed on
  `k|seed|style|width|weave|variant`, so pan/zoom never recompute it.
- **Export** — `getEdgeTruchetSVG` emits plain Béziers as `C` path commands,
  ribbons / gapped strands as polylines and stub dots as `<circle>`s.

The canvas takes `motifType` (`'hankin'` | `'rosette'` | `'celtic'` | `'truchet'` | `'edge'` | `'kufic'` | `'knot'` | `'arabesque' | 'nouveau' | 'leaves' | 'flowers'`) and `edgePoints`,
`edgeSeed`, `edgeStyle` (`'line'` | `'ribbon'`), `edgeWidth`, `edgeWeave`. The
vertex Truchet (`truchet` / `squareTruchet` configs) is untouched; Hankin
output is unchanged (parquet handles are hidden while Edge arcs is active).

### 6b. Lee rosettes (`src/rosette.js`)

Motif → Type → **Rosette**: a central star ringed by parallel-sided petals
(A. J. Lee, "Islamic Star Patterns", Muqarnas 4; the Rosette figure in Kaplan's
Taprats), built from the Hankin edge rays so straps leave every edge midpoint at
θ and continue straight into the neighbouring tile's lines.

- **Where** — regular polygons with at least 7 sides (`wantsRosette`: equal
  edges and circumradii within 1 %), e.g. octagons, dodecagons, girih decagons.
  Every other tile keeps its Hankin star. Degenerate geometry (shoulder outside
  the tile, inner lines that miss their partner) falls back to Hankin per tile.
- **Construction** — each ray runs from its Hankin origin to the shoulder K on
  the bisector of the corner angle between the edge and the radial (Lee's
  shoulder), bends to run parallel to the inward radial through its edge
  midpoint, and ends where it meets the right ray of edge *i+s*. The petal's
  tip is the edge midpoint. Reach `s = floor((n−1)/3) + Density`, capped at
  `floor((n−1)/2)` (`rosetteReach`).
- **Petals (q)** — `rosetteQ` 0–1 blends the bend at K: 0 keeps the ray straight
  (a plain {n/s} star, identical to Hankin at Density s−1), 1 is the full rosette.
- **Classic angle** — picking Rosette, or the *Classic* button, sets θ to
  `90° − 180°/n` for the largest rosette tile (`leeClassicTheta`; 67.5° on 4.8.8,
  72° on girih decagons, 75° on dodecagons). Any θ still gives parallel petals.
- **Thick bands** — each boundary line is the centre polyline offset by the
  Hankin band half-width with mitred joins, starting at the Hankin band ray
  origins so bands join the neighbours. `weavePolylineBands` alternates
  over/under like the Hankin weave, but groups ribbon hits by centre-line
  crossing, since a bent strap can cross the same partner twice.
- **Plumbing** — `getHankinSegments`/`drawHankin` take `rosetteQ` in their
  `extra` options (`null` = plain Hankin); it is part of the motif-cache key, so rosettes are
  cached per congruent tile like Hankin. SVG export, per-side θ and the lacería
  centreline (gapped under crossings) go through the same path. Star fill
  follows Hankin geometry, so its control is hidden while Rosette is active.

### 6c. Kufic labyrinth (`src/kufic.js`)

Motif → Type → **Kufic**: a square-Kufic maze in every tile. Every tile is
filled with ink and ground-coloured corridors are carved into it. Corridor and
ink band are both half a cell wide, and the lattice is never warped, so widths
stay equal everywhere (BD rejected warped spoke/ring grids for this reason).

- **Cells** — one cell size per tiling, `s = referenceEdgeLength / k` (Cells
  slider, 2–12, default 5). Each tile packs undistorted squares: a cell is kept
  when its centre is inside the tile and at least `0.75 s` (Frame on) or
  `0.5 s` (Frame off) from every edge. Frame off makes the ink band across a
  shared edge `s/2`, like every other band. Corridors are clipped to a mitred
  inset of the tile (`0.5 s` / `0.25 s`).
- **Lattice choice** — per tile class (translates share a class: key is the
  sorted vertex list relative to the vertex centroid), every edge direction
  mod 90° × four half-cell offsets is tried; most cells wins. *Global* lattice
  instead uses one axis-aligned lattice through the origin so corridors line up
  across tiles.
- **Maze** — seeded DFS with a straightness bias (Straight, default 0.8).
  *Symmetric* prefers lattices whose cell set is invariant under the two
  mirrors (D2), a half turn or one mirror, and carves whole orbits. Quarter
  turns are deliberately excluded: a C4 maze on a small grid is a swastika. A
  union-find keeps the corridors a forest, so the ink is always one piece
  (cut paper depends on it). Edges are chained into polylines through
  degree-2 cells; lone cells draw as an `s/2` square.
- **Glyphs** — *Repeat* stamps one maze per class (cached); *Vary* (and Global)
  seed per tile from the centroid. Reshuffle changes the seed (default 1).
- **Ink** (Style) — gold or each tile's palette colour.
- **Outline** (Style) — None, Line (black, a twelfth of a cell) or Band (black,
  `kuficOutlineWidth` cells wide, centred on every tile edge; 0.5 matches a
  corridor). Drawn over the corridors; not part of the cut-paper region.
- **Cut paper** — the ink is the paper: tile outlines plus reversed corridor
  outlines from `buildCutRegion` (dead ends pushed out `s/4` to mimic square
  caps). Cut-paper Width / Frame controls are hidden for Kufic.
  `buildCutRegion` treats near-zero-area walks (a tree's down-and-back walk)
  as outer walks; before, they could be shrunk away as bounded faces.
- **SVG** — ink paths, then corridors in a `clip-path` group.
- **Layer engine** (`src/layers/kuficLayer.js`) — layer `kufic` (Tiles → Strands), a graph node and a Motif choice in the default stack. Both render paths draw the same `kuficPaint()` ops, so legacy and Layers are pixel-identical. Strands carry the corridor polylines (`halfWidth` s/4), tile outlines as `centrelines`, corridor spines as `bandSpines` (so the **Bands** output is the corridors, one band face per corridor run) and a `cutRegion()` override that cut paper uses as-is. Graph presets: *Kufic in Hankin gaps* (Hankin thick → Gaps → Kufic, frame off, 9 cells) and *Carved Kufic* (Kufic → Bands → gilt sunk bevel).

### 6d. Knotwork fill (`src/knotFill.js`)

Motif → Type → **Knotwork**: Kufic's sibling, a self-contained Celtic knot in
every tile. Each tile packs square cells (one size per tiling,
`referenceEdgeLength / k`, Cells slider 2–12, default 4) with kufic.js's
`chooseLattice`, given a `keep` predicate so only cells whose whole square is
inside the tile (Frame on: a quarter cell inside) are kept. The cells are run
through the Celtic medial construction (`getCelticPolylines`) at θ = 45° in a
normalised frame (cell side 20, so Celtic's 0.5 px edge keys never collide):
the patch boundary is all breaks, so the knot closes inside the tile.

- **Breaks** — each interior cell edge is broken with probability Breaks
  (default 0.2), keyed on its orbit under the lattice's symmetry group when
  Symmetric is on. Repeat stamps one knot per tile class (translates), Vary
  seeds per tile centroid; Reshuffle changes the seed (default 1).
- **Drawing** — ground fill per tile (dark navy or the tile's palette colour),
  optional gold border, then the gold ribbon: Celtic line-mode centrelines
  trimmed at `width/2 + GAP` (so under strands stop a gap short of the over
  ribbon), chained into runs (`chainRuns`) and stroked at the ribbon width;
  then the ribbon-mode boundary lines (trimmed at GAP) as a dark outline. An
  earlier version drew piece halves in two layers without trimming; it left
  anti-aliasing seams at every join. Widths above ~0.45 of a cell make the
  break U-turns' offset lines self-intersect, hence the slider cap.
- **Cut paper** — both ribbon boundary lines (zero gap) plus the tile outlines;
  the strand width is measured in **cells** (`knotCellSize`; Strands carry
  `cutUnit`, which the cut-paper layer uses for the half width). Frames work as
  usual. Knots don't touch the tile outline, so they float in the paper.
- **Layer engine** (`src/layers/knotLayer.js`) — layer `knot` (Tiles →
  Strands), a graph node and a Motif choice in the default stack; both paths
  draw the same `knotPaint()` ops. Bands = the trimmed ribbon runs; Gaps /
  Centres = only the spaces the knots enclose (`selfContained` strands: no tile
  or patch outlines, since the ring round a knot would become a face covering
  the whole tile). Fed another motif's Centres, whose faces run on under the
  bands, the knot packs into the open part only: `arrange` puts the band's
  half-width on the faces as `clear`, and it reaches the tiles' meta. In the graph its ops carry their own `z`: ground and border
  −2, ribbon −0.75, outlines 0, so fills and bevels read from it show; the
  default stack sets `z: 0` on the entry to match the legacy order over the
  guides. Graph presets: *Knotwork in Hankin gaps* and *Gilt knotwork*.

### 6e. Arabesque fill (`src/arabesque.js`)

Motif → Type → **Arabesque**: scrolling stems with rumi leaves, buds and
flowers packed into every tile, after Timurid / Ottoman rumi–hatayi panels
(blue-and-gold kites, colouring-book arabesques). BD disliked islimi's single
thin vine and the Organic wobble, so stems are solid filled shapes with
tapering width, not stroked lines.

- **Symmetry** — `symmetryGroup(local, mode)` finds the tile's rotations and
  mirrors about its vertex centroid (*Full*), one mirror (*Mirror*) or none.
  Everything is placed in whole orbits.
- **Scrolls** — greedy circle packing, largest first (Scrolls sets the
  largest radius). Each circle holds a scroll: a sweep near the rim, then a
  curl whose radius shrinks each turn (Curl). Circles on a mirror axis can't
  hold a chiral spiral and become flowers ("hubs"). Only stems block the
  packing, so smaller scrolls nest inside bigger ones' sweeps.
- **Forks** — a new scroll's stem forks off the nearest existing stem with a
  cubic tangent at both ends (smooth S or C joins). A tree's first scroll
  grows in from the nearest unused **edge midpoint** (anchors the ink for cut
  paper); after packing, every midpoint no root reached gets a stem that
  merges into the nearest stem. All of them leave along the inward normal at
  width `hwEdge`, so stems meet the neighbouring tile's and run straight on
  across every shared edge (edges shorter than 1.5 W get none). Floating
  flowers are tied to the nearest stem.
- **Interlace** — next to a mirror axis a scroll prefers forking off the far
  side, so it crosses its twin; circles may overlap their mirror image.
  `weave()` alternates over / under along each stem and cuts the under stem
  (skipping parent/child pairs and shallow crossings, which looked dashed).
  It reads as a knot but the stems are open trees.
- **Small tiles** — `fitDesign` steps the unit down inside a tile until it
  holds 6 stems per side, so triangles and squares fill at every Scale; stems
  still cross edges at the tiling's own width. Flowers sit on the tile centre
  only (tiles with a single mirror may have them along it).
- **Leaves** — placed on one stem per orbit and copied to its images; stem
  ends are a dot, a trefoil bud or a leaf.
- **Caching / perf** — designs are cached per congruent tile class, rotations
  included (`canonicalFrame` turns each tile so its smallest-key edge lies
  along +x; Penrose's 10 rhomb orientations share one design) and stamped
  with a rotation + translation; *Vary* picks one of `VARIANTS` (5) designs
  per class by hashing the centroid. Packing prunes candidates whose
  clearance fell under rhoMin (they can never be picked) and tests distances
  squared first; `Grid` uses numeric keys. Keeping candidates in one
  fundamental domain of the symmetry was tried and dropped: the full set
  re-picks near-images of placed orbits, which is where much of the density
  comes from, and without it the decagon's middle came out empty. W follows Scale exactly on
  normal patches; past `MAX_PIECES` (100 k leaves and stems, i.e. Radius near
  full) it grows in steps. Never floor W in canvas pixels: uniform tilings
  have 14–32 px edges, and a 3 px floor left triangles empty with a dead
  Scale slider. Outlines are simplified (`simplifyPolyline`,
  tolerance `W·0.03`), and `spines` / `centre` are placed
  lazily. Paint fills ink in batches of 120 paths: Chrome's closePath slows
  superlinearly with the subpaths in one path (~3 s for 650 k in one op).
  Adding the node at 4× CPU throttle: 2.5–3.5 s → 1.2–1.5 s (any node,
  Celtic included, costs ~1 s there, mostly compositor commit).
- **Look** (Style) — *Filled* (ink navy / gold / black / tile colour on a
  cream / dark / tile / no ground, flower eyes in the ground colour) or
  *Outline* (line art: stroke all ink black, fill with paper).
- **Cut paper** — `cutContours`: the union of the ink (built with a small
  negative weave gap so crossings join, and without simplification), via
  planarGraph edges with ink on exactly one side, loose ends joined, plus a
  border loop; ground faces become holes, except pinholes and slivers
  (area < 0.2 W² or mean width `2A/P` < 0.12 W), which can't be cut and stay
  paper. Tiles cut from another motif's Gaps don't touch: `arrange` records
  the gap inset on the faces (`inset`, carried to the tiles' meta by
  `facesToTiles`) and each sheet grows by 1.1 × that, so the bands between
  them are paper and the sheet stays one piece. Cuts are cached per grow,
  apart from the design. Cut-paper Width / Frame are hidden.
- **Layer engine** (`src/layers/arabesqueLayer.js`) — layer `arabesque`
  (Tiles → Strands), graph node and default-stack Motif choice (entry
  `z: 0`); ops carry `z` (ground −2, ink −0.75). Strands: `polylines` =
  stem spines, `centrelines` (thinned), `bandSpines` (Bands = stems),
  `cutRegion`, `selfContained`. Gaps / Centres are the spaces the stems
  enclose. Fed another motif's Gaps it respects `clear`. Presets:
  *Arabesque in Hankin gaps* and *Gilded arabesque* (gold on dark → gilt
  bevel from Bands).

### 6f. Art nouveau fill (`src/nouveau.js`, `src/potentialFlow.js`, `src/nouveauPlants.js`)

Motif → Type → **Nouveau**: whiplash curves that fill every tile, round
flowers and leaves drawn to fit theirs. BD rejected the first version (ring,
straight stems, one spiral per corner): it read as wrought iron. What makes it
read as art nouveau is either pointed bands that coil as triangles (BD's
raised-line tile reference, *Curves → Pointed*, the default) or bundles of
near-parallel strands that swell, thin and coil together (*Curves → Flowing*).

- **Pointed coils** (`src/nouveauCoils.js`) — each tile is cut into triangles
  from its centre to its edges, one coil in each. Corner *k* of the band is a
  triangle corner shrunk towards the incentre by S(k), which insets all three
  sides equally, so the band stays even through every sharp point; sides bow
  outwards, inner corners round off, and S falls faster than linearly so the
  band thins inwards. The band crosses its edge midpoint at a slant, symmetric
  under a half turn, so the coils on both sides form one S. `leans` picks each
  edge's direction (Mirrored alternates round every tile). Next to a plant or
  the patch outline a coil stands alone and starts from a point. Triangles
  flatter than `SLIVER` get none; tiles that can't be cut that way
  (`coilable`) use the flowing strands. `buildBuds` puts leaf petals in the
  ground round tiling vertices. `ties` close the open ground into Gaps faces.
  Coils and buds are computed once per congruent shape and stamped.

The rest of this list is the flowing kind, plants and shared plumbing.

- **Flow** — `potentialFlow` is the velocity field of an ideal fluid pouring
  in round every edge midpoint (raised cosine, `INLET`) and draining into a
  swirling sink near each corner. Method of fundamental solutions: point
  sources just outside the tile, least-squares fit to the wanted normal
  velocity. The normal velocity alone fixes the flow, so don't add firm
  constraints on the tangential part: the walls start to leak (tried).
- **Strands** — `strandPlan` splits each half edge's flux into unequal cells;
  a strand's half-width is share / speed, capped, and `separate` slims strands
  where slack water would make them touch. Odd ones run deep and end in a
  berry, even ones taper. Start points and widths depend on the edge only;
  `joinStrands` merges the two halves of each crossing into one curve and
  rounds the corner where streamlines fan out on both sides (`FILLET`).
- **Mirrored / Pinwheel** — neighbouring corners swirl opposite ways (needs an
  even number of corners, else one way), or all the same way (eased off above
  5 corners, or the strands press into a ring).
- **Plants** — `buildPlant`: Flower (petal per corner, rim, stamens), Tulip
  (a drawing in shares of the tile's own width at each height), Leaf (lobe per
  corner, sinuses, veins, stem), after BD's four "adaptation to various
  spaces" plates. Shapes, not tracings. `plantBase` finds the mirror axis and
  prefers upright. `plantTiles` picks the tiles for Fill → Both: one size of
  tile, no two sharing an edge, or with a single tile shape not even a corner,
  grown outwards from the middle so regular tilings get a regular pattern.
  Edges next to a plant are walls and the inflow is shared over all corners,
  so curves run round the plant.
- **Caching** — `tileDesign` per congruent tile (and wall pattern), in a frame
  picked by geometry, ties by which vertex is highest, so tiles standing the
  same way swirl the same way. Outlines with more than 16 vertices (faces of
  curved motifs) get sides between their real corners instead of edges.
- **Cut paper** — the ground is the paper and strands, petals and leaves are
  slots (`getNouveauCutContours`). Slots never touch, so it is one sheet; it
  grows a border past the patch, or over the bands when cut from Gaps. Veins,
  slits and stamens are left out (they would be loose islands). Cut-paper
  Width / Frame are hidden.
- **Layer engine** (`src/layers/nouveauLayer.js`) — layer `nouveau` (Tiles →
  Strands, `selfContained`), graph node and Motif choice (entry `z: 0`); ops
  carry `z` (ground −2, line −0.8, the rest −0.75). Bands come ready made
  (`bandSpines.faces`, varying width, petals and leaves as plain faces), Gaps
  go through `insetRegions` because coils pinch (`gapContours`). Presets:
  *Gilt whiplash*, *Glazed whiplash tile* (Bands → Bevel with the *Pillow*
  profile, which lights bands as rims over their own colour) and *Leaves in
  Hankin gaps*.

### 6g. Leaves fill (`src/leaves.js`)

Motif → Type → **Leaves**: leaves drawn to fit every tile, and nothing else.
The default layout is one leaf blown up to the tile's edges with narrow inlets
running far in, after BD's plates of leaves fitted to squares and pentagons
(BD on v1, many small leaves: "the leaf sorta inflates to fit the tile but has
little inlets"). Take the plates' principles, never trace them.

- **Inflated** (`src/leafBlade.js`, `growBlade`) — the outline is the inset
  tile, walked from the stem (`plantBase`'s axis) up both sides to the top. A
  lobe goes into every convex corner and the top (outlines with many corners
  share the length evenly), and between lobes the walk turns off into an inlet:
  a curved channel that tapers to a point, or ends round (`drops`). Two more
  either side of the stem make the foot notch when the stem sits on an edge.
  Inlets shorten until enough leaf is left round them; `sound()` then checks
  that no half crosses itself or leaves the tile, and inlets are narrowed or
  dropped until it holds. Details scale with the edge length, kept within
  0.3–0.68 of √area. `left` / `right` do not follow the midrib station by
  station (`blade: true`), so bevels get one facet per half (`face.halves` in
  `bandFacets`) and cut paper pushes each half off the midrib.
- **Other layouts, fit** — `growLeaf(base, tip, cell)` measures the distance from the
  base–tip line to the cell's outline at 41 stations per side, smooths it and
  tapers the ends; that is the half-width, so the two halves follow their own
  side. Teeth and lobes only take width away. Leaves keep `GAP` to the cell.
- **Layout** — *Rosette* (a leaf from the middle into every corner, cells split
  halfway along the outline), *Sprig* (stem on `plantBase`'s axis, slanted
  cuts make the cells), *Single*. *Mixed* (`auto`) is Single for long tiles (`stretch`
  > 1.25), Rosette for the rest; sprigs on Penrose rhombs looked thin.
- **Look** — Edge (smooth / toothed / lobed), Size, Sway (midrib leans),
  Inlets / Inlet width / Round ends (Inflated only), Veins, Berries, Two-tone (one half darker), Colours (three leaf colours by
  tile shape), Line, Ground (off = leaves lie over other layers).
- **Cut paper** — the ground is the paper. With veins on each leaf is two
  slots with a strip of paper as its midrib; side veins are not cut.
- **Layer engine** (`src/layers/leavesLayer.js`) — layer `leaves` (Tiles →
  Strands, `selfContained`), entry `z: 0`, ops ground −2, line −0.8, ink
  −0.75. Bands have the midrib as spine, so a bevel folds the leaf along it.
  Gaps / Centres are the leaves. Presets: *Leaves between Hankin bands*,
  *Gilded leaves*.
- Drawings are shared by tiles with the same outline and orientation.

### 6h. Flowers fill (`src/flowers.js`)

Motif → Type → **Flowers**: one off-centre flower per tile whose petals share
out the whole tile, with leading and a light rim like cloisonné, after a plate
BD sent ("Rhythms of lines within rectangles"). Look at the plate's principles,
never trace it.

- **Petals** — `petalShape` draws closed shapes from the eye: a big round one
  opposite the eye, one into every other corner (more in the widest gaps),
  hooking round the big one (`hook`). They are stacked like cards, nearest the
  big petal in front; `visible()` splits them into the pieces that show.
- **Open** — 0: what no petal covers goes to the petal next to it, split along
  curves between petals (backdrop shapes with the petal's id). Above that
  petals shorten, ground shows as pieces of its own, and a line from each tip
  to the outline holds the petal.
- **Pieces** — inset by half the Line and rounded (erode by d + r, grow by r).
  Noding leaves thorns and swallowtails: `despike` and `untangle` remove them.
- **Facing** — *Vary* turns and mirrors each tile's flower by a hash of its
  centroid and the seed, among the axes `plantBases` grades equally good.
  Congruent tiles share one drawing whichever way they face.
- **Tried and dropped** — partitioning by seams in polar coordinates round the
  eye: petals can't fold there, and it looked like crazy paving.
- **Cut paper** — the leading is the paper, every piece a slot.
- **Layer engine** (`src/layers/flowersLayer.js`) — layer `flowers` (Tiles →
  Strands, `selfContained`), entry `z: 0`, ops line −2, ink −0.75. Gaps /
  Centres are all pieces, Bands the petals and eyes as plain faces. Presets:
  *Glazed flower tiles* (Bands → Bevel, Pillow), *Flowers between Hankin bands*.

### 7. Cut-paper render (`src/cutPaper.js`)

Style → Render → **Cut paper** draws the motif as one solid region, for cutting
the pattern out of paper: every point within `cutWidth·refLen/2` of a motif
line (Hankin / Rosette as thin lines, Celtic and Edge arcs as un-gapped
centrelines, or the tile edges when the motif is off), with mitred corners.
Banded motifs — Hankin / Rosette with Band → Thick, Celtic ribbons, Edge-arc
ribbons — contribute **both** boundary lines of every band instead, woven
with zero gap (Hankin `overlapGap` 0, Celtic `gap` 0, Edge arcs `weaveGap: 0`):
an under band's lines stop exactly on the over band's outline (a T-junction
the planar graph splits at), so the occluded stretch is not cut and the
paper joins there.
Not offered for the vertex Truchet tilings.

**Frame** (`cutFrame` prop: `{ shape, width, ratio, portrait, size }`):
*None*, *Outline* (the patch outline, edges used by one tile), *Rect* or
*Circle*. Thickness is the total width of the frame band (fraction of refLen,
never thinner than a strand). The frame is a line in the network placed
`thickness − strand/2` inside the frame's outer edge; `buildCutRegion`'s
`outerHalfWidth` grows the outermost walk (the most negative area) by that
much, so the outline lands exactly on the outer edge, mitred. Rect and Circle
are centred on the origin and sized from `patchInradius` (distance to the
nearest boundary edge) × Size, so tiles cover the whole frame; motif lines are
clipped to the frame line (`clipToConvex`, Cyrus–Beck) and join it. Rect ratios
(`FRAME_RATIOS`) are standard print sizes (1:1, 4:5, 3:4, 5:7, 2:3, 11:14,
A-series 1:√2, 9:16), long side : short side, with a portrait/landscape toggle.

- `buildCutRegion(polylines, halfWidth, { eps })` nodes the centrelines into a
  planar graph (grid-bucketed pairwise splits at crossings, T-junctions and
  collinear overlaps; vertices snapped within `eps`), traces every face with
  the turn-left walk, and offsets each walk by `halfWidth` to its left:
  bounded faces (CCW) shrink into holes, each piece's outer walk (CW) grows
  into its outline.
- Joins are mitres (offset-line intersections). A mitre on the outside of a
  turn longer than 4 × halfWidth is bevelled (SVG's default miter limit); a
  dead-end strand gets a butt end. Offset edges that run backwards are dropped
  and the walk recomputed, so faces narrower than the strand close up.
- Holes stay CCW and outlines CW, so the contours fill with the **nonzero**
  rule, which stays correct where separate pieces' outlines overlap.
- Canvas preview fills the contours in a paper colour; SVG export writes one
  `<path id="cut-region" fill-rule="nonzero">`. The result is cached on the
  shapes array plus every input (`cutRevRef` covers edge-arc tile variants).
  A 90 k-segment network takes ~1.5 s, so large patches lag while sliding.

### 8. Motif extras (quick wins from the Dec 2026 motif research)

- **Bonner presets** (Style → Preset, Hankin only) — one click sets θ and Inset
  for Bonner's families, named by the angle two strands cross at an edge
  midpoint. That angle is 2θ with Starry's θ (from the inward normal): Acute
  θ = 18° (36°), Median 36° (72°), Obtuse 54° (108°), 2-point θ = 36° with
  Inset 0.4. A preset also turns off parquet and per-side θ.
- **Star-only fill** (Style → Fill → Stars) — `getStarPolygons()` in
  `hankin.js` follows each strand chain (left-ray origin → star point →
  partner's right-ray origin → that edge's left ray …), giving the star
  2n-gon at Density 0 and a {n/(1+skip)} star polygon (filled nonzero) at
  higher Density. Where two consecutive rays cross before the edge (Inset > 0)
  the outline is cut at the crossing. Filled with the tile's palette colour.
- **Lacería** (Style → Band Thick → Inlay) — `getHankinSegments(..., extra)`
  with `extra.center` also returns `centerSegs`: each band's thin-mode
  centreline, gapped where the band passes under (crossings with the over
  band's boundary lines; when the over ribbon covers the centreline's start,
  the gap runs to that end). Drawn last in gold.
- **Per-side θ** (Style → Per side, parquet off, tilings with ≥ 2 polygon
  classes) — `extra.thetaBySides` maps side count → θ; `tileThetaAt()`
  substitutes a constant per tile. Part of the motif-cache key. Adjacent tiles
  with different θ meet with a kink at the shared edge (as in Bonner's
  hand-built patterns).
- **Guides** (Style → Guides) — hide the faint tiling outlines (and the gold
  Celtic break marks with them); draw dashed
  midpoint-to-midpoint (ambo) polygons in every tile.
- **Edge arcs Points** is a 1–20 slider (Woven caps at 6: the weave's
  crossing search is quadratic in curves per tile).
- **Two-colour Celtic regions** (Motif → Regions) — the medial faces are
  tile-centre faces and vertex faces; strands always separate one kind from
  the other, and breaks only merge vertex faces, so colouring by kind is a
  proper 2-colouring. `getCelticRegions()` traces each tile's centre face
  along its piece centrelines (one loop per bow-tie lobe); the canvas fills
  every tile with the vertex colour, then the centre faces over it.

- **Two-colour Edge-arc regions** (Motif → Regions, shared `regionFill`
  state) — `getEdgeTruchetRegions()`: each curve plus the boundary stretch
  between its endpoints closes a loop, and the loops are filled even-odd over
  a base tile fill, so colour toggles across every curve (crossings in Woven
  mode included). The corner face at tiling vertex v gets colour g(v), with
  g(a) xor g(b) = k mod 2 along each edge (BFS over the vertex graph), which
  makes neighbouring tiles agree. Odd k on non-bipartite tilings and terminal
  stubs leave small seams.

SVG export writes star fills / Celtic / Edge-arc regions in a `<g id="fills">` group and
lacería centrelines in `<g id="centre">`.

Tests: `setSlider` in `canvas.spec.js` assigns `el.value` directly, which
React's value tracker swallows, so it does not change state (e.g.
`default-tiling-theta-30.png` equals `default-tiling.png`). New tests use
`setRange`, which goes through the native setter.

### 9. Rendering (`src/AntwerpCanvas.jsx`)

- `AntwerpCanvas` is a `forwardRef` component that owns the `<canvas>` element.
- The controls drawer (`.drawer` in `App.css`) is centred at the bottom on narrow screens and docked to the bottom-right at widths ≥ 900 px. Below 900 px, App measures the drawer (ResizeObserver) and passes `viewShiftY` = −½ drawer height to the canvas, which shifts the view centre up so the pattern stays centred in the uncovered area (screen only: pointer hit-tests include the shift, SVG export doesn't). The Layers tab widens the drawer (`drawer-wide`); at ≥ 900 px it spans the whole viewport with the node inspector in a column beside the graph, and the view shift applies there too.
- A `requestAnimationFrame` loop calls `drawHankin()` every frame when animated.
- All mutable props are mirrored into refs so the rAF callback always sees current values without re-subscribing.
- Polygon colours are looked up by side-count (triangles, squares, hexagons, etc.) from `PALETTE`; quasi-periodic rhombuses are coloured by the angular-step difference between the two multigrid families that produced them.
- **Tiling menu thumbnails** (`src/TilingThumbnail.jsx`) are drawn once per session into offscreen canvases and cached by config + size; the grid unmounts on every tab switch, so a reopen is just `drawImage`. Uncached thumbnails render one per `setTimeout` task, visible ones first (IntersectionObserver), so opening the menu never blocks.
- **Export SVG** calls `getHankinSegments()` to collect all segment data and serialises it directly to an SVG `<path>` string.

### 9a. Layer engine (`src/layers/`)

The draw path is being replaced by a stack of layers (plan: "Starry layer pipeline: engineering plan"). Style → **Engine** toggles between **Legacy** (the hand-wired `draw()` in `AntwerpCanvas`) and **Layers**; both must draw identical pixels. `?engine=layers` in the URL, or the saved choice (`localStorage['starry.engine']`), picks the start value, and the canvas sets `data-engine` to the path that drew the last frame.

- **Types** (`types.js`): `Tiles` (today's shapes array + `refLen`, `depth`, memoised `edges` / `boundary`), `Strands` (Hankin's `under` / `over` / `center` segment lists, Celtic polylines, edge-arc Béziers + dots, `halfWidth`, lazy un-gapped `centrelines` for the arrangement, and lazy `cutLines` for cut paper: the centrelines for thin strands, both band boundary lines woven with zero gap for banded ones, matching the legacy path since #69), `Faces` (`{ pts, area, cls }`, positive area; `cls` groups congruent faces by decreasing area), `Paint` (ops). `makeTiles(shapes, { refLen })` registers the length with `setReferenceEdgeLength`, so every motif measures widths in the root's unit at any depth.
- **Adapters** (`adapters.js`) wrap the motifs without touching them, with one options object instead of 20 positional arguments: `hankinSegments(shapes, o)`, `starPolygons`, `drawHankinMotif`, `celticOptions`; layer converters `hankinStrands`, `celticStrands`, `edgeArcStrands`, `tileEdgeStrands`, `arrange(strands, { mode: 'gap' | 'centre', margin, boundary })` and `facesToTiles(faces)` (recursion: faces → tiles, `cleanFace`d, depth + 1, root refLen).
- **Engine** (`engine.js`): a layer is `{ id, input, output, volatile?, key?, run, paint? }`; a stack is `[{ id, layer, params, visible, input? }]`. Each entry reads the nearest earlier output of its input type. Results are cached per entry under (input result id, layer id, `keyOf(params)`): pan/zoom re-run nothing, a param change re-runs that layer and its readers, a volatile layer (parquet `fn`) adds the frame time to its key. Hidden layers still feed the next one. `keyOf` hashes plain data by value, Sets sorted, arrays over 64 items (geometry) by identity.
- **Built-in layers** (`builtin.js`): `tiles` (paints the Tiling view), `guides`, `hankin` (also Rosette, star fill, lacería), `celtic` (regions, break marks), `edge`, `kufic`, `knot`, `arabesque`, `nouveau`, `leaves`, `flowers`, `tile-edges`, `arrange`, `faces-to-tiles`, `cut-paper`. Their paint reproduces the legacy calls one for one (Hankin strokes each segment separately, Celtic one round-capped path, …), which is what keeps the paths pixel-identical.
- **Default stack** (`defaultStack.js`) turns the drawer's props into a stack; it returns `null` for the vertex Truchet tilings and Hankin's debug overlay, which still draw on the legacy path.
- **Paint and renderers** (`paint.js`): ops are `{ kind: 'stroke' | 'fill' | 'fillStroke', paths, separate, style, group, screenOnly, svgSeparate }` with paths `{ pts, closed }` / `{ bez }` / `{ circle }`; widths in screen pixels. `renderCanvas(ctx, ops, scale)` and `renderSVG(ops, scale)` (one `<g id>` per group, screen-only guides left out, strokes in `exportColor`).
- **Graph editor** (Layers tab, `src/GraphPanel.jsx`; model in `src/layers/graph.js`; layer controls in `src/layers/catalogue.js` `LAYER_UI`): Draw → *Graph* renders a node graph instead of the Motif / Style controls (and switches the engine to Layers). A graph is `{ nodes: [{ id, layer, params, visible, x, y, from: { node, port } | null }] }`. Nodes have **named outputs** (`outputsOf`): the tiling and *Subtiling* have *Tiles* and *Edges* (tile outlines as strands), Hankin / Celtic / Edge arcs have *Strands*, *Gaps* and *Centres* (faces); fills, outlines and cut paper only paint. Each node has at most one input; *Shapes* (Gaps / Centres) plug straight into a motif's Tiles input and turn into tiles on the wire (`accepts`). Wiring: tap an output, then an input (incompatible inputs dim, cycles are refused); the pending bar also offers a new node already plugged in; tapping a wired input unplugs it. Drag a node by its header; Tidy = `autoLayout` (columns by depth). `compileGraph(graph)` → `{ stack, problems }`: one engine entry per node in dependency order (`entry.input` names its source), plus hidden helper entries shared per port (`<id>~edges` tile-edges, `<id>~gaps|centres` arrange with the motif's `gapMargin` param, `…~tiles` faces-to-tiles). Unplugged nodes and their readers are left out and flagged (red border, message in the inspector); the rest still draws. The canvas recompiles only when wiring or params change, not on node moves. `GRAPH_PRESETS` compile to exactly the old linear `PRESETS` (unit-tested), so their snapshots are unchanged. The Tiling node's inspector shows the Tiling tab's picker, and its `config` param and `tilingIndex` follow each other, so saved graphs and presets bring their base tiling (`config: null` = keep the current one). Subtiling widths are measured in the new tiles' edges, not the guide's. Saved in `localStorage['starry.graph']`; `?stack=1` starts in Graph mode. Type language (`src/TypeIcon.jsx`): Tiles blue hexagon / square plug, Strands gold crossing / round plug, Shapes teal star / diamond plug, Paint coral brush. The canvas injects the current tiling into the `tiles` layer (`customStack` prop). Extra layers: `face-fill` (faces by class, `z: -1` so it paints under strands; the engine sorts paint by `entry.z ?? op.z ?? def.z ?? 0`, stable) and `face-outline`; strand layers take `color` / `lineWidth`.
- **Band faces** (`src/bands.js`): `arrange(strands, { mode: 'band' })` returns the shapes *inside* the bands, one per band piece, as `Faces` with `kind: 'band'`; each face also carries `spine` (its centreline as drawn after the weave), `halfWidth`, and its `left` / `right` side lines. Strands expose them through a lazy `bandSpines` (`{ spines, stopAt }`) that each adapter supplies: Hankin / Rosette thick → the lacería centrelines merged into straight runs (`strapRuns`); Celtic ribbon → line-mode centrelines trimmed at `width/2 + gap`; Edge-arc ribbon → `getEdgeTruchetGeometry(…, { bandCentre: true })` (ribbon centrelines, still cut under). Thin strands have no bands. `bandFaces` thickens each spine: mitred bends, ends where two spines meet mitred along the bisector (squared where they run straight on), ends cut short under another band cut parallel to the over band (the over centreline found about `stopAt` away), else square. Graph motif nodes have a fourth output, **Bands**, next to Gaps / Centres; it can feed any Faces input or (via faces-to-tiles, meta `band: true`) a motif's Tiles input.
- **Embellishments** (`src/layers/embellish.js`, geometry in `src/ornaments.js` / `src/bandPattern.js`; rebuilt from the parked ornament PR #62 and band-pattern PR #54): Faces → Paint steps that work on Gaps, Centres or Bands alike.
  - `echo` — nested mitred insets (`echoRings`): zellij borders in gaps, inline lines in bands. Params count / spacing / start (refLen fractions) / tone.
  - `bevel` — stone or gilt lighting from the upper left, `z: −0.5` (under strands, over face fills at −1). Faces with a spine (bands) become a ridge: two half-strips per spine segment (`bandFacets`) in opaque `strapColor` (gilt facets are split along the spine so the sheen varies). Other faces get a rim (`faceRim`) of translucent `rimColor` quads over a ground fill (`base`): *Sunk* lights the inward slopes, *Raised* flips them (a pillow). *Pillow* does the same to bands as well, so they keep the colour under them (use it with `base` off). Profile *Auto* = ridge for bands, sunk otherwise.
  - `band-pattern` — rope twist, plait or inline (curved / angular, outlined or single line), laid in each band's arc-length frame (`spineFrame`) and clipped to the band face, so the weave carries over (the face already stops at the over band). Each band fits a whole number of repeats, so φ ≡ 0 at every end and strands meet up across bends; bands shorter than half a repeat carry the strands straight. Internal crossings follow #54's plait rule.
  - Presets: `bevel`, `gilt`, `rope`, `celtic-plait`. Guilloché and Greek-key / scroll frets from the ornament ideas doc were dropped in #62 for looks and are not ported.
  - `paint.js`: a `fillStroke` path without a `stroke` colour only fills.
  - `paint.js` also takes `style.width` (world units, overrides the screen width), `style.miterLimit`, and `op.clip` (closed paths, nonzero) on both renderers; SVG writes the clip as a `<clipPath>` and wraps the op in a clipped `<g>`.
- **Testing**: `npm run test:layers` runs the whole snapshot suite on the Layers path against the same baselines; the `layer engine` describe block covers the toggle. Engine and adapter unit tests are in `src/layers/*.test.js`.

### 10. UI (`src/App.jsx`)

All state lives in `App`. Key controls:

| Control | State | Effect |
|---|---|---|
| Pattern | `tilingIndex` | Selects Archimedean or quasi-periodic config |
| Depth | `subDepth` | Subdivision tilings: extra subdivision levels (0–4) |
| Radius | `radius` | Scales how much of the canvas the tiling fills |
| Motif | `showMotif` | Toggles Hankin overlay |
| Angle (θ) | `thetaDeg` | Ray angle in degrees (10–80°) |
| Parquet | `parquetDirection` | Spatial θ variation mode |
| Delta | `delta` | Along-edge offset of ray origins (0–0.9) |
| Thick | `thick` | Enables double-band mode; forces `overlap=true` |
| Width | `bandWidth` | Half-width of thick bands (0.01–0.5) |
| Type | `motifType` | Hankin, Rosette, Celtic knot, Truchet arcs (triangular / square tilings only) or Edge arcs (all tilings) |
| Petals / Classic | `rosetteQ`, `thetaDeg` | Rosette: star (0) to Lee rosette (1); Classic sets θ to Lee's angle |
| Arcs | `truchetSpiral` | Truchet arcs as rings (`0`) or spirals (`±1` for chirality) |
| Type → Celtic | `motifType = 'celtic'` | Celtic knot motif on any tiling |
| Strand | `celticRibbon` | Celtic outlined ribbon or single line |
| Width | `celticWidth` | Celtic ribbon width (fraction of edge length); ribbon mode only |
| Gap | `celticGap` | Celtic clearance where a strand passes under (fraction of edge length; 0 = touching) |
| Tension | `celticTension` | Celtic Bézier arm length (0.66 ≈ quadratic) |
| Breaks / Random / Clear / sym | `breakProb`, `breakSymmetric` | Random breaklines, optionally symmetric; click an edge to toggle one |
| Points | `edgePoints` | Edge arcs: connection points per edge (1–20; 6 when Woven) |
| Paths | `edgeWeave` | Edge arcs: non-crossing (*Separate*) or crossing + woven |
| Reshuffle | `edgeSeed` | Edge arcs: new global random seed |
| Band / Width | `edgeStyle` / `edgeWidth` | Edge arcs: single lines or outlined ribbons (width as fraction of point spacing) |
| Preset | `thetaDeg`, `delta` | Bonner acute / median / obtuse / two-point |
| Fill | `starFill` | Hankin: fill each tile's central star |
| Inlay | `laceria` | Hankin thick: gold lacería centreline |
| Per side | `perSideTheta`, `sideThetaDeg` | Separate θ per polygon class |
| Guides | `showTilingGuide`, `showAmbo` | Tiling outlines on/off; midpoint (ambo) lines |
| Regions | `regionFill` | Celtic and Edge arcs: two-colour faces |
| Cells / Straight / Frame / Symmetric / Glyphs / Lattice / Reshuffle / Ink | `kuficCells`, `kuficStraight`, `kuficFrame`, `kuficSymmetric`, `kuficVary`, `kuficGlobal`, `kuficSeed`, `kuficInk`, `kuficOutline`, `kuficOutlineWidth` | Kufic labyrinth controls |
| Cells / Width / Breaks / Frame / Symmetric / Glyphs / Reshuffle / Ground / Border | `knotOpts` (`k`, `width`, `breaks`, `frame`, `symmetric`, `vary`, `seed`, `ground`, `border`) | Knotwork fill controls |
| Scale / Stem / Scrolls / Curl / Spacing / Leaves / Interlace / Symmetry / Glyphs / Reshuffle / Look / Ink / Ground | `arabesqueOpts` (`width`, `stem`, `scrolls`, `curl`, `fill`, `leaves`, `interlace`, `symmetry`, `vary`, `seed`, `look`, `ink`, `ground`) | Arabesque fill controls |
| Fill / Plant / Plants in / Curves / Flow / Strands / Weight / Curl / Spiral / Berries / Centre / Colours / Line | `nouveauOpts` (`fill`, `plant`, `where`, `curve`, `flow`, `strands`, `weight`, `curl`, `reach`, `berries`, `bloom`, `scheme`, `style`) | Art nouveau fill controls |
| Layout / Edge / Size / Inlets / Inlet width / Round ends / Sway / Veins / Berries / Colours / Line / Two-tone / Ground | `leavesOpts` (`layout`, `edge`, `size`, `inlets`, `mouth`, `drops`, `sway`, `veins`, `berries`, `scheme`, `style`, `shade`, `ground`) | Leaves fill controls |
| Petals / Open / Big petal / Sway / Off centre / Ruffle / Eye / Facing / Reshuffle / Colours / Line / Light rim | `flowersOpts` (`petals`, `open`, `big`, `sway`, `offset`, `ruffle`, `eye`, `turn`, `seed`, `scheme`, `weight`, `rim`) | Flowers fill controls |
| Engine | `engine` | Legacy draw path or the layer engine (identical output) |
| Layers tab | `layerGraph`, `useStack` | Draw from a node graph of layers instead of the controls |
| Render | `cutPaper` | Lines, or the motif as one solid cut-paper region |
| Width | `cutWidth` | Cut-paper strand width (fraction of reference edge length) |
| Frame / Thickness / Ratio / Orient / Size | `cutFrameShape`, `cutFrameWidth`, `cutFrameRatio`, `cutFramePortrait`, `cutFrameSize` | Cut-paper frame: none, patch outline, rectangle (standard ratios) or circle |

`overlap` is always set equal to `thick` (`overlap={thick}` in JSX), so overlap rendering is inseparable from thick mode in the current UI.

---

## Testing

Screenshot tests use Playwright to render the app in a headless browser and compare the canvas bitmap against committed baseline images.

### Running tests

```bash
npm test               # run all tests against committed baselines
npm run test:update    # re-generate baselines after an intentional visual change
npm run test:unit      # Node unit tests (Vitest) for src/geom and src/layers
```

Each test builds the app (`vite build`) and serves it via `vite preview`, then takes a pixel-exact screenshot of the tiling canvas (composited on black). Tests take ~60 seconds due to the build step.

Baseline PNGs live in `tests/__snapshots__/`. Commit them whenever you run `test:update`.

### After implementing a feature

1. Check it against *Every feature ships as a layer graph node* above, then run `npm test` to confirm nothing regressed.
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
| `src/geom/` | Geometry kernel shared by every module: vectors, polygons (area, containment, inset, clip, face cleanup), planar arrangement (noding + face tracing), seeded RNG and hashing |
| `src/layers/` | Layer engine: geometry types, motif adapters, cached stack evaluator, built-in layers, canvas/SVG renderers, node graph model (`graph.js`) |
| `src/GraphPanel.jsx` | Layers tab node graph editor (ports, wires, inspector) |
| `src/bands.js` | Band faces: band spines thickened into mitred faces, ridge facets, spine frames |
| `src/ornaments.js` | Echo rings, face rims and the stone / gilt lighting colours |
| `src/bandPattern.js` | Rope / plait / inline patterns along band faces |
| `src/palette.js` | Tile and region colours shared by both render paths |
| `src/hankin.js` | All motif geometry: ray construction, intersection, thick bands, painters algorithm |
| `src/truchet.js` | Triangular Truchet tiling, arc drawing and tile editing |
| `src/squareTruchet.js` | Square Truchet tiling, arc drawing and tile editing |
| `src/spiral.js` | Spiral Truchet arcs: polyline sampling and spiral-boundary occlusion |
| `src/celtic.js` | Celtic knot motif: medial-graph pieces, weave trimming, breaklines, random/symmetric breaks |
| `src/rosette.js` | Lee rosettes in regular 7+-gons: shoulder/petal construction, offset bands, polyline weave |
| `src/kufic.js` | Kufic labyrinth: packed square cells per tile, symmetric maze carve, clipped corridors |
| `src/knotFill.js` | Knotwork fill: a Celtic knot on packed square cells in every tile |
| `src/arabesque.js` | Arabesque fill: packed scrolls, forked stems, rumi leaves, weave and cut-paper union per tile |
| `src/nouveau.js` | Art nouveau fill: whiplash strands along streamlines, joined across edges, and which tiles hold plants |
| `src/nouveauCoils.js` | Pointed three-cornered coils for the art nouveau fill, and the buds between them |
| `src/potentialFlow.js` | Ideal-fluid velocity field in a polygon, streamlines |
| `src/nouveauPlants.js` | Flowers, tulips and leaves drawn to fit a tile |
| `src/leaves.js` | Leaves fill: one inflated leaf per tile, or rosettes, sprigs and single leaves |
| `src/leafBlade.js` | The inflated leaf: tile outline with lobes, deep inlets, veins |
| `src/flowers.js` | Flowers fill: stacked petals from an off-centre eye that share out the tile, split into leaded pieces |
| `src/edgeTruchet.js` | Edge-arc Truchet for any tiling: edge points, matchings, Bézier arcs, ribbons, weave |
| `src/cutPaper.js` | Cut-paper render: centreline network → one mitred region (planar faces + offset) |
| `src/penrose.js` | Quasi-periodic tiling via de Bruijn multigrid |
| `src/girih.js` | Periodic girih tilings (decagon / hexagon / bow tie) |
| `src/subtile.js` | Subtilings: vocabularies of 6- to 14-gons over any tiling, leftover filling, menu sub-grids |
| `src/subgrid.js` | The 14-gon vocabulary: 14-gons, unions, shields, interstices over 7-fold rhombi |
| `src/subgridGeom.js` | Steps both share: vertex index, merged rosettes, boundary tracing |
| `src/dual.js` | Dual tilings of the uniform tilings (Laves and k-uniform duals) |
| `src/subdivide.js` | Self-similar subdivision tilings (Penrose, square, triangle) with mixed depth, plus the T-junction conforming pass |
| `src/AntwerpCanvas.jsx` | Canvas component, rAF loop, Antwerp tiling, SVG export |
| `src/antwerp.js` | `toShapes` wrapper: fixes antwerp's quadratic tile building, mutes its debug log |
| `src/TilingThumbnail.jsx` | Cached, lazily rendered tiling-menu thumbnails |
| `src/App.jsx` | Root component, all UI controls and state |
| `src/StarryCanvas.jsx` | Decorative starfield background canvas |

---

## Geometry Conventions

- **Shared helpers live in `src/geom/`** (import from `./geom/index.js`). Don't re-declare `signedArea`, `pointInPolygon`, `centroid`, a seeded RNG or a string hash in a module; add to the kernel instead. `vec.js` (the `*2D` helpers, `lineIntersect`, `distToSegment`), `polygon.js` (`signedArea`, `centroid` = vertex average, `pointInPolygon`, `ensureClockwise`, `insetConvex`, `insetPolygon` with edge dropping for concave faces, `cleanFace`, `clipToConvex`, `simplifyPolyline` Douglas–Peucker, `thinTogether` the same for matching lines), `arrangement.js` (`planarGraph`, `traceFaces`, `facesFromSegments`, `insetRegions` for insets of curved faces that pinch; cut paper is built on it) and `rng.js` (`hashString` FNV-1a, `hashString01`, `mulberry32`, `rngFor`). `hankin.js` re-exports its old vector helpers from the kernel, so existing imports still work.
- Kernel unit tests run in Node with Vitest: `npm run test:unit` (files `src/**/*.test.js`, no browser, under a second).

- **Canvas coordinates**: origin top-left, y increases downward.
- **Shapes**: arrays of `[x, y]` vertices. `ensureClockwise()` normalises winding order before ray construction.
- **Rays**: `{ origin: [x,y], dir: [dx,dy] }` where `dir` is a unit vector.
- **Segments**: `[[x1,y1], [x2,y2]]` pairs stored in `underSegs` / `overSegs`.
- **`t` parameter**: fractional position along a segment (0 = start, 1 = end). `bandCrossParam` returns an unclamped `t`; callers clamp it to `[0,1]`.
