# web-architect

**Procedural Hyper-Detailed Architecture Library & Interactive WebGPU Demo powered by [Webnite](https://github.com/davidlandreman/webnite)**

`web-architect` is a modular, deterministic TypeScript library for generating endless, architecturally coherent, hyper-detailed 3D buildings and stitched city street corridors for city simulators and real-time Nanite-style virtualized micro-polygon renderers.

Instead of authoring static whole-building models or relying on image textures and normal maps, `web-architect` compiles **declarative, LLM-friendly architectural rules** (`BuildingProgram` + `StyleGrammar`) and a **tagged catalog of 194 hyper-detailed micro-meshes** into watertight procedural building shells, real interior floorplans, and instanced micro-polygon assemblies.

---

## WebGPU Demo Showcase

![1890s Italianate Painted-Brick Row Street Corridor](docs/images/01-italianate-row-corridor.png)
*Stitched 6-building **1890s Italianate Painted-Brick Row** (1.28M virtualized LOD-0 triangles rendered in real time via Webnite) featuring hood-and-sill-only brick windows, paired cornice brackets, attic frieze eyebrow windows, continuous cast-iron storefronts, and neighbor-aware sidewalk setbacks.*

| Cast-Iron Storefronts & Hood Detail | 1900s Main Street Commercial Corridor |
| :---: | :---: |
| ![Italianate Storefronts Close-Up](docs/images/02-italianate-storefronts-closeup.png) | ![1900s Main Street Corridor](docs/images/03-1900s-main-street-corridor.png) |
| *Varied arched-arcade & canted cast-iron shopfronts, fanlight/vestibule doors, and sculpted hoods* | *6-archetype American Main Street block (1.10M virtualized tris): stepped parapet, brick loft, mansard row & taxpayer* |

| Interactive Floorplan Cutaway & Real Interiors |
| :---: |
| ![Interactive Floorplan Cutaway](docs/images/04-interior-floor-cutaway.png) |
| *Bay-aligned rooms, pier-aligned partitions, central stair core, structural columns, window treatments & interior lighting* |

---

## Core Design Goals

1. **Hyper-Detailed Geometry First (Nanite-Native):** Complex 3D profiles—molded cornices, paired S-scroll brackets, dentils, keystones, stone quoins, fluted cast-iron storefront columns, turned balusters, wrought-iron filigree, window sashes, hood-and-sill-only brick moldings, and rooftop machinery—are modeled as real micro-polygon geometry rather than faked with normal maps. Image textures and PBR texture maps are intentionally out of scope; visual richness comes from geometric relief, shadow-catching profiles, and cohesive architectural color/material palettes.
2. **Floorplan-First & Real Interiors:** Every building starts from an arbitrary 2D footprint polygon (rectangular, single or dual chamfered corners, L/U/T-shape, hollow courtyard block, or articulated stepped walls) and builds up floor-by-floor with bay-aligned interior rooms, partition walls strictly contained within non-convex footprints and aligned to facade piers, stair cores, structural columns, window treatments (blinds/curtains/radiators), and per-room ceiling light anchors for realistic dusk/night lit windows and interactive floor cutaways.
3. **Realistic Historical & Modern Typologies:** Supports historical and modern **residential**, **commercial**, and **mixed-use** buildings (with industrial planned later) via **11 swappable declarative `StyleGrammar` presets** spanning Beaux-Arts commercial blocks, 1890s Italianate painted-brick rows, 1900s–1920s Main Street brick taxpayers/lofts/infills, Victorian mansards, and modern curtain-wall towers.
4. **Stitched City Street Corridors:** Composes multi-building city blocks (`3–8` stitched buildings) from any user-selected mix of building styles with **6 District Presets** (`1900s Main St.`, `Italianate Row`, `Beaux-Arts Ave.`, `Victorian Row`, `Modern Downtown`, `Mixed City Block`), automatic directional mid-block party walls (`'left' | 'right' | 'both'`), party-wall-flush roof eaves, non-repeating neighbor material palettes, and subtle neighbor-aware front sidewalk setbacks (~2–3 ft).
5. **LLM-Friendly Rules Engine:** Every schema (`BuildingProgram`, `StyleGrammar`, `CatalogAssetManifest`) is Zod-validated, JSON-Schema exportable, and paired with an architectural validator and LLM repair loop (`@web-architect/llm`).
6. **Offline-First TypeScript Library with Online Capability:** Pure TypeScript/ES modules capable of offline baking (`.glb` / `.wnite` catalog assets) or live browser compilation.
7. **General-Purpose Webnite Integration:** Ships with an interactive WebGPU demo app (`apps/demo`) pulling the sibling `webnite` library as a dependency to virtualize and render over **1.3M+ micro-triangles** across full street blocks at interactive frame rates.

---

## Architectural Capabilities

- **Non-Rectangular Footprints, Dual Chamfers & Wall Articulation:** Supports `rectangle`, `chamfered_corner`, `dual_chamfer`, `l_shape`, `u_courtyard`, `t_shape`, and `courtyard_block` footprints across multiple lot sizes (`narrow_row` through `monumental`), directional blind party walls, and automatic **Wall Articulation** (`center_inset`, `center_outset`, `flanking_pavilions`) that splits long flat street walls with stepped entry courts and projecting pavilions.
- **Multi-Tier Setback Terraces & Analytical Straight-Skeleton Roofs:** Supports 1–3 ziggurat setback terrace tiers with automatic deck guardrails and convex-corner planters (while cleanly suppressing overhanging balconies on deck floors), plus an exact event-driven 2D weighted straight-skeleton roof solver supporting `flat_parapet` (including shaped parapets: `corbeled_brick_frieze`, `stepped_center_tablet`, `crenellated_piers`), `rooftop_deck`, `hip`, `gable`, and `mansard` (with dormers) across arbitrary non-convex polygons and courtyard holes, with span-aware pitch scaling and truncated deck-on-hip height capping.
- **1890s Italianate Painted-Brick & 1900s Main Street Vernacular:** Native compiler support for continuous fluted cast-iron columnar storefronts (`continuous_cast_iron`), hood-and-sill-only upper windows with raw painted-brick reveals, graduated top-story window height taper, lifted parapet frieze bands with paired S-scroll cornice brackets and miniature paired arched attic eyebrow windows, vertical pier-and-spandrel brick loft rhythms, continuous sloped storefront awnings, and tall corner blade signs.
- **Bilateral Symmetry & Intentional Asymmetry:** Defaults to strict bilateral palindrome symmetry (`symmetryProbability`) with centered hero axes, piano nobile emphasis, and vertical belt-course rhythm breaks, plus 4 intentional architectural asymmetry motifs (`staggered_checkerboard`, `golden_ratio_split`, `clustered_ribbons`, `expressed_stair_tower`).
- **Wealth & One-Time Kit Construction Budget:** A `wealth` parameter (`0.0–1.0`) allocates a deterministic construction budget. Each chosen catalog mesh pays its mold/kit cost **once** when unlocked for a building and can then be instanced across the facade; higher-cost ornate kits are allocated **centerpiece-first** (main entrance, hero center axis windows, crown cartouche, rooftop cupola) while lower-cost kits populate secondary/alley/utility slots.
- **194-Piece Micro-Mesh Catalog + `.glb` Ingestion:** Ships with **194 parametric hyper-detailed micro-meshes** (~314,400 LOD-0 triangles across 29 architectural categories) alongside a unified `.glb` loader (for Meshy, Blender, or external kits) and offline baker.

---

## Monorepo Structure

```text
web-architect/
├── packages/
│   ├── core/             # @web-architect/core — schemas, polygon math, wall articulation,
│   │                     #   multi-tier massing, floorplan, symmetry composer, straight-skeleton
│   │                     #   roofs, budgeted catalog matcher, MeshBuilder, compiler & validator
│   ├── catalog/          # @web-architect/catalog — 194 parametric micro-mesh generators,
│   │                     #   11 StyleGrammar presets, 6 Street Corridor district generators,
│   │                     #   .glb loader & offline baker
│   ├── llm/              # @web-architect/llm — JSON Schema export, grounded prompts,
│   │                     #   and validation-driven repair loop for LLM-authored grammars
│   └── webnite-adapter/  # @web-architect/webnite-adapter — compiles CompiledBuilding into
│                         #   WebniteAssembly + cached Cluster DAGs, TSL floor cutaway,
│                         #   transparent physical glass, and dynamic interior lighting
├── apps/
│   └── demo/             # @web-architect/demo — interactive WebGPU Vite viewer with Single
│                         #   Building & Street Corridor modes, live JSON grammar editor,
│                         #   lighting, cutaway slicer, and Webnite LOD/cluster visualizers
├── docs/
│   └── MICROMESH_AUTHORING.md  # Deep-dive guide to sculpting micro-meshes & LLM subagents
├── scripts/
│   └── verify-browser.ts       # Playwright Chrome WebGPU screenshot verification runner
├── AGENTS.md             # Engineering & geometry invariants handbook for AI coding agents
├── LICENSE               # MIT License
└── package.json
```

---

## Getting Started

### Prerequisites

- **Node.js** 20+
- A **WebGPU-capable browser** (Chrome 113+, Edge 113+, or Safari Technology Preview) for the interactive demo
- The sibling **[`webnite`](https://github.com/davidlandreman/webnite)** repository checked out at `../webnite` (linked via `"file:../../../webnite"` in `packages/webnite-adapter` and `apps/demo`) and built (`npm run build:lib` inside `../webnite`).

### Install & Run

```bash
# Install workspace dependencies
npm install

# Run all unit & Webnite adapter tests
npm test

# Typecheck & build all packages + demo bundle
npm run build

# Start the interactive WebGPU demo app
npm run dev
```

### Offline Catalog Baking (`.glb` + Manifests)

Export the parametric micro-mesh catalog to binary `.glb` files and JSON manifests (for offline game pipelines or external inspection):

```bash
npm run bake:catalog
```

---

## Programmatic Usage

### Single Building Compilation

```ts
import { compileBuilding, createFootprintPreset } from '@web-architect/core';
import {
  HISTORICAL_MIXED_COMMERCIAL,
  createDefaultCatalogRegistry,
} from '@web-architect/catalog';

const catalog = createDefaultCatalogRegistry();

const building = compileBuilding(
  {
    id: 'main_st_block_01',
    seed: 1908,
    footprint: createFootprintPreset('dual_chamfer', { width: 24, depth: 18 }),
    occupancy: 'mixed_use',
    totalFloors: 6,
    era: '1900s',
    wealth: 0.82,
    age: 0.25,
    articulationMode: 'center_outset',
    setbackTiers: 2,
    roofType: 'mansard',
    balconyMode: 'cantilevered',
    generateInteriors: true,
  },
  HISTORICAL_MIXED_COMMERCIAL,
  catalog.listManifests()
);

console.log(building.stats);
// -> shellTriangles, glassTriangles, instanceCount, uniqueCatalogAssets,
//    roomCount, windowCount, balconyCount, terraceCount, appliedArticulation, ...
console.log(building.budget);
// -> wealth, totalBudget, spent, remaining, itemized one-time kit lineItems
```

### Stitched Street Corridor Compilation

```ts
import { compileBuilding } from '@web-architect/core';
import {
  createDefaultCatalogRegistry,
  generateCustomCorridorSpecs,
} from '@web-architect/catalog';

const catalog = createDefaultCatalogRegistry();
const manifests = catalog.listManifests();

// Generate a 6-building 1890s Italianate Painted-Brick Row with directional party walls
// and subtle neighbor-aware front sidewalk setbacks (~0.55–0.90m)
const slots = generateCustomCorridorSpecs(1888, {
  presetIds: ['corridor_italianate_row'],
  count: 6,
});

const buildings = slots.map((slot) => ({
  slot,
  compiled: compileBuilding(slot.program, slot.grammar, manifests),
}));
```

### Rendering with Webnite (Three.js WebGPU)

```ts
import { createWebniteBuilding } from '@web-architect/webnite-adapter';

const instance = await createWebniteBuilding(building, catalog, {
  catalogGeometryCache, // Map<string, WebniteGeometry> reused across buildings
  worldPosition: [slot.offsetX, 0, slot.offsetZ],
  yieldBetweenSteps: true,
});

webnite.addAssembly(instance.assembly);
scene.add(instance.extrasGroup);
instance.setNightFactor(0.65); // Day (0) -> Dusk (0.62) -> Night (1.0)
instance.setCutawayY(12.5);    // Interactive floor-plan cutaway height
```

---

## Documentation

- **[Micro-Mesh Authoring Guide](docs/MICROMESH_AUTHORING.md):** Complete specification for sculpting hyper-detailed micro-meshes, local-space coordinate & pivot conventions, `MeshBuilder` recipes, tagging & auto-costing rules, `.glb` / Meshy ingestion, and scaling catalog production with parallel LLM subagents.
- **[AGENTS.md](AGENTS.md):** Architecture map, hard geometric & winding invariants, rendering constraints, and verification workflows for AI agents and contributors.

---

## WebGPU Ecosystem

Part of a suite of modular Three.js WebGPU (`three/webgpu` + `three/tsl`) libraries designed to compose together for high-fidelity browser worlds and city simulators:

| Library | Role |
| :--- | :--- |
| **[`webnite`](https://github.com/davidlandreman/webnite)** | Nanite-style virtualized micro-polygon Cluster-DAG geometry, GPU frustum/backface culling & exact runtime triangle-budget solver |
| **[`weblumen`](https://github.com/davidlandreman/weblumen)** | Lumen-style real-time 3D Radiance Cascades Global Illumination, hybrid reflections & tiled many-light direct lighting |
| **[`websubstrate`](https://github.com/davidlandreman/websubstrate)** | Substrate-style composable PBR material layering, 3D snow accumulation & drift deformation, rain puddles & procedural road wear |
| **[`web-architect`](https://github.com/davidlandreman/web-architect)** *(this repo)* | Deterministic procedural micro-polygon architecture compiler, 194-piece architectural catalog & stitched city street corridors |

## License

[MIT](LICENSE)
