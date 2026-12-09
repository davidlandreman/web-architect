# AGENTS.md — Repository Guide for Coding Agents

This file captures the project goals, architecture, hard geometric/rendering invariants, and verification workflows for AI coding agents working in `web-architect`.

---

## 1. Mission & Scope Boundaries

- **What this repo is:** A deterministic TypeScript procedural architecture compiler (`@web-architect/core`), hyper-detailed micro-mesh catalog (`@web-architect/catalog`), LLM grammar toolkit (`@web-architect/llm`), Webnite Nanite adapter (`@web-architect/webnite-adapter`), and interactive WebGPU demo (`apps/demo`) for generating endless city-simulator buildings.
- **Textures / Image Materials are OUT OF SCOPE:** Do not introduce image textures, UV atlases, or external texture assets. Visual fidelity comes from **true 3D micro-geometry** (cornices, moldings, mullions, dentils, balusters, quoins, deep reveals) paired with cohesive **architectural color/material palettes** (`NamedMaterialPalette`) and rough/metallic clay shading.
- **Target Typologies:** Realistic historical and modern **residential**, **commercial**, and **mixed-use** buildings (industrial is deferred).
- **Sibling `webnite` Dependency (`../webnite`):** Linked via `"file:../../../webnite"`. Keep any changes made in `webnite` strictly minimal and general-purpose (never hardcode architecture-specific logic inside `webnite`).
- **Keep the Live Demo Healthy:** Any change to geometry, massing, facade composition, roofs, catalog meshes, or the demo UI should be verified both by `npm test && npm run build` and by inspecting rendered Chrome WebGPU screenshots when visual output changes.

---

## 2. Workspace Architecture & Data Flow

```text
BuildingProgram + StyleGrammar + CatalogAssetManifest[]
        │
        ▼
  @web-architect/core (compileBuilding.ts)
    ├── 1. Material Palette & Sub-Style DNA roll (seeded + wealth-weighted)
    ├── 2. BuildingPaletteMatcher (one-time kit budget, centerpiece-first)
    ├── 3. solveBuildingMassing + articulateFootprintPolygon (insets/outsets/setbacks)
    ├── 4. solveFloorplan (bay-aligned rooms, pier-aligned partitions, core, lights)
    ├── 5. resolveEdgeBayLayout (bilateral symmetry OR 4 asymmetry motifs)
    ├── 6. Procedural shells (MeshBuilder) + catalog placements + glass panes
    ├── 7. solvePolygonRoof (2D weighted straight skeleton + dormers + props)
    └── 8. CompiledBuilding (renderer-agnostic meshes + 4x4 placement matrices)
        │
        ▼
  @web-architect/webnite-adapter (createWebniteBuilding)
    ├── Builds Webnite Cluster DAGs (shared catalogGeometryCache across rebuilds)
    ├── Packs procedural shells + catalog placements into WebniteAssembly
    └── Attaches transparent physical glass + interior lights + TSL cutaway uniform
        │
        ▼
  apps/demo (Three.js WebGPURenderer + WebniteSystem)
```

Key files to know before editing:
- Schemas & types: `packages/core/src/schema/index.ts`
- Polygon math & presets: `packages/core/src/math/polygon.ts`, `packages/core/src/math/articulateFootprint.ts`
- Mesh construction & 2D sweep profiles: `packages/core/src/geometry/meshBuilder.ts`, `packages/core/src/geometry/profiles.ts`
- Massing & setbacks: `packages/core/src/massing/massingSolver.ts`
- Floorplan & room lights: `packages/core/src/floorplan/floorplanSolver.ts`
- Facade symmetry & asymmetry: `packages/core/src/facade/compositionSolver.ts`
- Straight-skeleton roof engine: `packages/core/src/roof/straightSkeleton.ts`, `packages/core/src/roof/roofSolver.ts`
- Budget & centerpiece catalog matcher: `packages/core/src/catalog/matcher.ts`
- Master compiler: `packages/core/src/compiler/compileBuilding.ts`
- Catalog registry & 194 generators: `packages/catalog/src/registry.ts`, `packages/catalog/src/generators/` (including `hist1900s/histCorridor*.ts`, `histItalianate.ts`, `histItalianateVariety.ts`)
- Architectural presets & corridor generators: `packages/catalog/src/presets/index.ts`, `packages/catalog/src/presets/corridor1900s.ts`
- Webnite adapter: `packages/webnite-adapter/src/toWebnite.ts`
- Demo UI & automation hook: `apps/demo/index.html`, `apps/demo/src/main.ts`

---

## 3. Hard Geometry & Rendering Invariants (Do Not Break!)

### A. Coordinate System & Canonical Polygon Winding
- **Right-handed Y-up** (`+X` right, `+Y` up, `+Z` forward/outward). Units are **meters**.
- **Outer footprint rings:** `signedAreaXZ(ring) < 0` (CCW when viewed from `+Y` looking down). Always normalize via `ensureOuterWinding`.
- **Courtyard holes:** `signedAreaXZ(hole) > 0` (opposite of outer). Always normalize via `ensureHoleWinding`.
- Under this convention, for edge `a -> b`:
  - `edgeOutwardNormalXZ(a, b) = (-dz, dx) / len` points **outward** from the building exterior.
  - `edgeInwardNormalXZ(a, b) = (dz, -dx) / len` points **into** the building interior for **both** outer rings and holes.
  - Vertical exterior quads `(a, y0) -> (b, y0) -> (b, y1) -> (a, y1)` have outward normals.

### B. Zero-Coplanar Slab Layering (Prevents Roof & Floor Z-Fighting)
Webnite + WebGPU depth precision will flash/Z-fight if horizontal slabs share exact Y elevations:
- Floor structural slabs: `[floorY, floorY + 0.22]`, inset `0.035m` inside `floor.outer`.
- Interior ceilings: `[floorTop - 0.20, floorTop - 0.08]` — **strictly 8cm below `floorTop`**. Never put ceiling top at `floor.elevation + floor.height`.
- Flat/deck roof slabs: `[baseY - 0.05, baseY + 0.03]`, inset `0.04m` inside `outer`.
- Setback terrace deck slabs: inset `0.04m` inside `terrace.outer`.

### C. Straight-Skeleton Roof Containment & Height Cap
- All pitched roofs (`hip`, `gable`, `mansard`) use the analytical 2D weighted straight skeleton in `packages/core/src/roof/straightSkeleton.ts`. Never fall back to bounding-box ridge roofs (which bridge across L/U/T notches).
- Roof height is bounded by span-aware pitch scaling and a hard **`maxRoofHeight = 3.2m`** truncated deck-on-hip cap so wide footprints never produce oversized barn roofs.
- Regression tests in `packages/core/tests/core.test.ts` assert strict triangle-centroid containment inside the footprint and `peakY - baseY <= 3.5m`.

### D. Wall Articulation, Non-Convex Containment & Single Primary Entrance Invariants
- Articulating a `street_primary` edge splits it into 5 edges with roles `['wing', 'cheek', 'center_focal', 'cheek', 'wing']`.
- **Only `eIdx === floor.primaryEntranceEdgeIndex`** is `isPrimaryEntranceEdge` (never `exposure === 'street_primary'`, which would spawn duplicate entrance doors on flanking wings).
- `cheek` edges always get **0 bays** (solid masonry return walls) and skip cornice corbels/blade signage.
- On recessed `center_focal` walls (`center_inset`, `flanking_pavilions`), clamp cantilevered balconies, entry marquees, and raised stoops to stay strictly inside `articulationDepth` and clear of side cheek walls.
- **Setback Deck Floors:** Never spawn balconies or recessed loggias on `floor.isSetbackStart` (the floor directly fronting a setback terrace deck), drop narrow articulated outsets cleanly when setback widths fall below minimum thresholds (`center_focal < 4.4m` / `wing < 3.6m`), and keep terrace planters on convex corners spaced `>= 2.6m`.
- **Non-Convex Interior Containment:** `solveFloorplan` checks `segmentStrictlyInside` against a `16cm`-inset polygon so interior partitions, stair cores, and ceiling lights never poke outside concave T/L/U/courtyard corners.
- **Corridor Party Walls & Front Setbacks:** Directional `midBlockPartyWalls: 'left' | 'right' | 'both'` keeps party-wall roof eaves flush and suppresses openings/trim on shared walls. Subtle corridor front sidewalk setbacks (`resolveCorridorFrontSetbacks`, `0.55–0.90m`) never recess two adjacent buildings.

### E. One-Time Kit Budget & Centerpiece-First Resolution
- `BuildingPaletteMatcher` pays each catalog asset's `cost` **once** per building when first unlocked; subsequent placements of that asset are free.
- Resolve **centerpieces first** (`door_base`, `entrance_awning`, `win_hero_centerpiece`, `crown_cartouche`, `roof_cupola_centerpiece`), then primary street kits, then secondary/alley/utility kits.
- Keep `budget.spent <= budget.totalBudget` (except mandatory base envelope minimums on ultra-low wealth).

### F. TypeScript, Zod, Three.js & Webnite Compatibility
- Keep `Vec2`, `Vec3`, and `RGBTuple` in `packages/core/src/schema/index.ts` as **mutable** tuples (`[number, number]`) to stay compatible with Zod inferred types.
- `web-architect` and sibling `webnite` must stay aligned on `three@^0.187.0` and `@types/three@^0.187.0`, with `resolve.dedupe: ['three']` and `optimizeDeps.exclude: ['meshoptimizer']` in `apps/demo/vite.config.ts`.
- In `packages/webnite-adapter/src/toWebnite.ts`, use `color: 0xffffff` + `useInstanceColor: true` on Webnite assemblies so per-instance tints aren't multiplied against a dark base color.
- In `packages/webnite-adapter/src/toWebnite.ts`, pass `maxLevels: 1` into `buildClusterDAG` for low-poly structural silhouette shells (`roof`, `trim_sweep`, `deck_surface`, `balcony_slab`, `floor_slab`, `ceiling`, `stair_core`, `lit_interior_emissive`, or `<= 2500` tris) so coarse LOD simplification never bridges across hollow U/L/T courtyards.
- Three.js WebGPU `MeshPhysicalNodeMaterial` uses `ior` (not `reflectivity`).

---

## 4. Commands & Verification

```bash
# Core/Catalog/LLM tests (fast, no sibling webnite needed)
npx vitest run packages/core packages/catalog packages/llm

# Full test suite (includes webnite-adapter, requires access to ../webnite)
npm test

# Full TypeScript + Vite production build (requires access to ../webnite)
npm run build

# Interactive WebGPU demo server
npm --workspace=@web-architect/demo run dev -- --host 127.0.0.1 --port 5174
```

### Sandboxed Environments Note
Commands that import `webnite` (`packages/webnite-adapter`, `npm run build`, Vite dev server, Playwright visual checks) access the sibling directory `../webnite`. Run `packages/core`, `packages/catalog`, and `packages/llm` unit tests inside the sandbox first, and only elevate commands that must resolve `../webnite` or launch Chrome.

### Automated WebGPU Visual Verification
`apps/demo/src/main.ts` exposes `window.__WEB_ARCHITECT_DEMO__` for Playwright verification:
- `await window.__WEB_ARCHITECT_DEMO__.setConfig(partialState, reframeCamera)`
- `window.__WEB_ARCHITECT_DEMO__.setCamera([x, y, z], [tx, ty, tz])`
- `window.__WEB_ARCHITECT_DEMO__.getStats()`
- `window.__WEB_ARCHITECT_DEMO__.isReady()`

Always verify **0 console errors** and **0 page errors**, and visually inspect rendered PNGs after geometry or shader changes.

---

## 5. Expanding the Micro-Mesh Catalog

See **[docs/MICROMESH_AUTHORING.md](docs/MICROMESH_AUTHORING.md)** for the full local-space contract, `MeshBuilder` recipes, tagging & auto-costing rules, `.glb` ingestion, and the parallel LLM subagent workflow for generating 10–100+ new architectural micro-meshes cleanly.
