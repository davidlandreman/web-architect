# Micro-Mesh Authoring Guide

This guide explains how to design, sculpt, tag, register, and validate **hyper-detailed architectural micro-meshes** for `web-architect`, whether you are:

1. **Authoring parametric TypeScript micro-meshes** with `MeshBuilder` (built-in / deterministic)
2. **Scaling catalog variety with parallel LLM subagents** (how we produced 100+ historical pieces cleanly)
3. **Importing external `.glb` assets** from Meshy, Blender, or photogrammetry pipelines

---

## 1. Philosophy: Geometry as Shading (Nanite-Native)

Because `web-architect` targets Nanite-style virtualized micro-polygon renderers (`webnite`) and treats **image textures as out of scope**, every shadow line, highlight, and silhouette must exist in **real 3D geometry**:

- **Never model flat boxes for architectural elements.** A window is not a 12-triangle box—it has a stepped sill with drip-groove under-cut, splayed jambs, outer brick-mold casing, recessed upper and lower sash rails, thin glazing muntin bars, a beveled lintel or pedimented hood with dentils/keystone, and a recessed glass plane pocket.
- **Break every sharp silhouette with bevels, chamfers, and stepped moldings.** Even a 1–2 cm bevel (`addBeveledBox`) catches specular light in WebGPU and reads as crisp stone, cast iron, or painted wood.
- **Let the compiler handle glazing & per-building palette tinting.** Do **not** include opaque solid glass quads inside window/door/storefront catalog meshes—`compileBuilding` automatically generates transparent physical glass panes (`glassPanes`) inside wall openings so real lit interiors shine through!

---

## 2. Strict Local-Space Geometry Contract

Every catalog mesh (procedural or `.glb`) **must** obey this exact local coordinate convention so `compileBuilding` can place, rotate, and scale it onto any polygon edge without offsets or floating gaps:

| Axis / Property | Requirement |
| :--- | :--- |
| **Units** | Meters (`1.0 = 1m`), real-world architectural proportions |
| **Up Axis** | `+Y` is Up |
| **Width Axis** | `X` centered symmetrically on `0`: `[-width / 2, +width / 2]` |
| **Vertical Pivot** | `Y = 0` is the **bottom** of the asset's structural opening or mounting base (`minY ≈ 0`, though overhanging sills/corbels may dip slightly below `0`, e.g., `-0.08m`) |
| **Facing Direction** | **`+Z` faces OUTWARD** from the building wall into the street |
| **Wall Plane (`Z = 0`)** | `Z = 0` is the **exterior wall face**: geometry at **`Z < 0`** embeds inside the wall reveal (up to `embedDepth`); geometry at **`Z > 0`** projects outward into the street (up to `protrusionDepth`) |
| **Winding Order** | Right-handed **CCW outward triangles** (front-face culled backfaces must never appear inside-out) |
| **Mesh Integrity** | Finite `positions`, unit-length `normals`, valid `uvs`, in-bounds `indices` (`length % 3 === 0`, `>= 1` triangle, 0 `NaN`s) |

### Special Pivot Notes by Category
- **`window`, `door`, `storefront`, `curtain_module`:** `X ∈ [-W/2, +W/2]`, `Y ∈ [0, H]` matches the punched masonry opening. Embed jamb liners/sashes to `Z ∈ [-0.28, -0.04]`, protrude sills/hoods/pediments to `Z ∈ [0, +0.26]`.
- **`balcony_railing`:** Spans `X ∈ [-W/2, +W/2]`, `Y ∈ [0, ~1.05]`, centered at `Z = 0` (the compiler places it along the balcony front and side edges, scaling along X).
- **`balcony_bracket`, `cornice_bracket`, `sconce`, `facade_ornament`, `pilaster`, `awning`, `signage`:** Mounted flush to the exterior wall at `Z = 0`, projecting into `+Z`.
- **`dormer`:** Bottom-front rests on the mansard slope at `Y = 0, Z = 0`, dormer cheeks extend backward into `-Z` so they embed cleanly into the pitched roof without gaps.
- **`rooftop_*` (`water_tower`, `hvac`, `chimney`, `skylight`, `bulkhead`, `cupola`, `pergola`, `planter`, `vent`):** Centered on `(X = 0, Z = 0)` with feet/base resting cleanly on `Y = 0`.
- **`interior_blinds`, `interior_curtains`:** Hung just inside the inner wall face (`X ∈ [-W/2, +W/2]`, `Y ∈ [0, H]`, facing `+Z` toward the exterior window).
- **`interior_light`:** Mounted so `Y = bounds.height` touches the ceiling (`clearTopY - bounds.height`).
- **`interior_column`, `interior_radiator`:** Base rests on `Y = 0` (interior floor slab).

---

## 3. Target LOD-0 Triangle Density Budgets

Webnite automatically builds a hierarchical Cluster DAG (meshlets + LOD levels) from your LOD-0 mesh, so you should sculpt rich real geometry without wasting triangles on invisible back-faces:

| Category Group | Target LOD-0 Tris / Asset | Visual Detail Checklist |
| :--- | :---: | :--- |
| **Windows (`window`)** | `800 – 2,400` | Molded sill + apron/corbels, outer casing, recessed jambs, upper/lower sash frames, divided-light muntins, arched/segmental/pedimented hood, keystone, dentils or louvered shutters |
| **Doors (`door`)** | `1,200 – 2,800` | Recessed vestibule jambs, paneled double leaves, kickplates, pull handles, mullioned transom / radial fanlight, pilasters, entablature or stone surround |
| **Storefronts (`storefront`)** | `1,400 – 3,000` | Cast-iron bulkhead base panels, fluted columns/pilasters with capitals, display mullions, transom grille / prism glass mullions, fascia signboard cornice |
| **Awnings & Canopies (`awning`)** | `900 – 2,200` | Sloped fabric ribs / glass-and-iron marquee roof, scalloped valance or cresting, tension tie-rods with wall rosettes, scrolled side brackets |
| **Balconies & Fire Escapes (`balcony_railing`, `balcony_bracket`, `fire_escape`)** | `1,000 – 2,600` | Top/bottom rails, corner newel posts + finials, turned balusters or wrought-iron C/S-scroll rings, slatted steel deck + diagonal ladder stairs |
| **Cornice Brackets & Pilasters (`cornice_bracket`, `pilaster`)** | `600 – 1,800` | Stepped acanthus/volute scroll profile, side cheek moldings, fluted shafts, molded plinth base, Ionic/Corinthian/Doric capital |
| **Facade Ornaments & Signage (`facade_ornament`, `signage`)** | `700 – 2,200` | Layered cartouche frame, laurel/rosette bosses, projecting iron scroll hanger, double-sided clock/blade bezel + hands |
| **Rooftop Structures (`rooftop_*`)** | `1,000 – 3,500` | Planked water-tower staves + iron hoops + cross-braced trestle, louvered HVAC housings + spinning fan shrouds, multi-flue corbeled brick chimneys, mullioned skylights, ribbed dome cupolas |
| **Interiors (`interior_*`)** | `400 – 1,400` | Individual angled blind slats + valance, pleated curtain folds + rod/finials, cast-iron finned radiator ribs + valve, fluted column, tiered chandelier / schoolhouse pendant |

---

## 4. `MeshBuilder` Primitives & Sculpting Recipes

Import `MeshBuilder` from `@web-architect/core` (`packages/core/src/geometry/meshBuilder.ts`):

### Core Primitives
- `b.addBox(minX, minY, minZ, maxX, maxY, maxZ)` — crisp hard-edged rectangular solid.
- `b.addBeveledBox(cx, cy, cz, w, h, d, bevel = 0.015)` — centered box with chamfered edges (great for stone blocks, moldings, door panels, lintels, capitals).
- `b.addCylinder(cx, cz, y0, y1, rBottom, rTop, segments = 12, capBottom = true, capTop = true)` — vertical columns, pipes, finials, bolts, balusters.
- `b.addLathe(cx, cz, profile: [radius, y][], segments = 16)` — turned rotational profiles (urns, lamp globes, classical balusters, domed cupola roofs, pendant shades, finials).
- `b.addPolygonSlab(outerXZ, y0, y1, holesXZ?, capTop?, capBottom?)` — arbitrary extruded horizontal slabs (balcony floors, hexagonal bases, stepped plinths).
- `b.addQuad(a, b, c, d)` / `b.addFlatTri(a, b, c)` — custom faceted geometry with auto-computed outward unit normals.
- `b.sweepProfileAlongSegment(a, b, yBase, profile)` — sweep a 2D molding profile along a line segment.
- `b.appendMesh(mesh, matrix?)` — compose reusable sub-meshes with an optional 4×4 transform (`makeTransformMatrix`).
- `b.build()` — returns Webnite-ready `RawMeshData` (`positions`, `normals`, `uvs`, `indices`).

### High-Detail Sculpting Recipes (Proven Patterns from `hist1900s/`)
1. **Extruded 2D Molding Profiles:** Define a 2D cross-section `[y, z][]` (cyma recta, ovolo, scotia, fillet) and extrude along `X` (for lintels, sills, cornices) or `Y` (for jambs, pilasters), with triangulated end caps. See `addExtrudedProfileX` in [histWindowsA.ts](../packages/catalog/src/generators/hist1900s/histWindowsA.ts).
2. **Segmented Arches, Fanlights & Keystones:** Step `theta` across `10–16` angular segments (`0 -> Math.PI`) to build arched brick voussoirs, radially radiating fanlight muntins, and a proud beveled keystone at `theta = Math.PI / 2` projecting `+2–3 cm` further in `+Z`.
3. **Wrought-Iron Scrollwork & Volutes:** Sample parametric spirals or S-curves (`t ∈ [0, 1]`) and connect consecutive 3D points with oriented rectangular bar segments (or small rotated boxes) to create authentic Beaux-Arts/Victorian balcony railings, marquee brackets, and blade-sign hangers.
4. **Fluted Columns & Pilasters:** Build a main shaft (`addBox` or `addCylinder`) plus narrow proud ribs separating recessed vertical flutes, capped by a multi-tier plinth base and stepped capital.
5. **Louvered Shutters & Slatted Vents:** Place outer stiles/rails, then loop `i = 0..N` adding angled/tilted louver slats with `addQuad` or rotated prisms—catches raking sunlight dramatically!

---

## 5. Manifest, Tagging & Automatic Costing Rules

Every catalog asset is described by a Zod-validated `CatalogAssetManifest` ([schema/index.ts](../packages/core/src/schema/index.ts#L337-L415)).

### Available Categories (30)
`window`, `door`, `storefront`, `awning`, `balcony_railing`, `balcony_bracket`, `cornice_bracket`, `dormer`, `curtain_module`, `pilaster`, `facade_ornament`, `signage`, `window_accessory`, `rooftop_hvac`, `rooftop_water_tower`, `rooftop_chimney`, `rooftop_skylight`, `rooftop_bulkhead`, `rooftop_cupola`, `rooftop_pergola`, `rooftop_planter`, `rooftop_vent`, `fire_escape`, `sconce`, `interior_blinds`, `interior_curtains`, `interior_light`, `interior_column`, `interior_radiator`, `quoin`.

### Tagging Best Practices (Sub-Style DNA & Budget Matching)
`BuildingPaletteMatcher` scores candidates by `requiredTags`, `preferredTags`, active `subStyleFamilies` tags, `eraRange`, physical dimensions (`targetWidth` / `targetHeight`), and the building's **wealth budget**. Include rich, accurate tags from these tiers:

- **Era / Style Family:** `historical`, `modern`, `beaux_arts`, `second_empire`, `chicago_school`, `brownstone`, `italianate`, `edwardian`, `romanesque`, `art_deco`, `commercial_loft`, `industrial_sash`
- **Material / Craft:** `stone`, `limestone`, `brick`, `terracotta`, `cast_iron`, `wrought_iron`, `copper`, `wood`, `glass`, `aluminum`
- **Ornament & Form:** `ornate`, `pedimented`, `arched`, `double_hung`, `palladian`, `shuttered`, `corbel`, `dentil`, `clock`, `parapet_finial`, `retrofitted`, `ground_floor`, `entrance`, `storefront`

### Automatic Costing & Wealth Tier
When you register an asset via `CatalogRegistry.registerProcedural` or `registerGlbAsset`, `estimateAssetCostAndTier(manifest)` ([matcher.ts](../packages/core/src/catalog/matcher.ts#L106-L165)) automatically computes its one-time mold/kit `cost` and `wealthTier` (`modest | standard | upscale | flagship`) from its category base cost, craft tags (`LOW_COST_TAGS` / `MID_COST_TAGS` / `HIGH_COST_TAGS`), and bounding volume—unless you explicitly set `cost` and `wealthTier` on the manifest.
- **High-cost / `flagship` kits** (e.g., `beaux_arts`, `ornate`, `pedimented`, `rooftop_cupola`) are automatically prioritized for **centerpiece slots** (main entrance, center-axis hero windows, crown cartouche, rooftop cupola).
- **Low-cost / `modest` kits** (e.g., `industrial_sash`, `commercial_loft`, `retrofitted`) are selected for modest-wealth buildings and secondary/alley/utility slots.

### Automatic Palette Color Harmonization
Set `defaultColor` as linear-ish `[r, g, b]` in `0..1` representing the asset's natural material (e.g., limestone `[0.84, 0.81, 0.75]`, dark iron `[0.16, 0.17, 0.19]`, copper `[0.34, 0.50, 0.44]`). At compile time, `compileBuilding` subtly blends `defaultColor` toward the active building's `trim`, `metal`, or `exteriorWall` palette so every kit feels cohesive across all 8+ material variants.

---

## 6. Workflow A: Authoring a Parametric TypeScript Micro-Mesh

### Step 1 — Create or Add to a Generator File
Place new generators under `packages/catalog/src/generators/` (e.g., `packages/catalog/src/generators/modern2020s/modernWindows.ts` or inside `hist1900s/`).

```ts
import { MeshBuilder, type RawMeshData } from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../registry.js';

function buildExampleArchedWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.38;
  const H = 2.0;

  // 1. Projecting stone sill + under-sill apron
  b.addBeveledBox(0, -0.04, 0.06, W + 0.24, 0.1, 0.24, 0.015);
  b.addBeveledBox(0, -0.12, 0.04, W + 0.14, 0.07, 0.14, 0.012);

  // 2. Outer stone jamb casings (flush at Z = 0, recessed into -Z, proud into +Z)
  b.addBeveledBox(-W * 0.5 - 0.055, H * 0.5, -0.04, 0.11, H, 0.22, 0.014);
  b.addBeveledBox(W * 0.5 + 0.055, H * 0.5, -0.04, 0.11, H, 0.22, 0.014);

  // 3. Recessed upper & lower wooden sash frames + muntins (Z < 0 inside reveal)
  const sashZ = -0.14;
  b.addBox(-W * 0.46, 0.02, sashZ - 0.03, W * 0.46, 0.09, sashZ + 0.03); // bottom rail
  b.addBox(-W * 0.46, H * 0.48, sashZ - 0.04, W * 0.46, H * 0.54, sashZ + 0.04); // meeting rail
  b.addBox(-W * 0.46, H - 0.09, sashZ - 0.03, W * 0.46, H - 0.02, sashZ + 0.03); // top rail
  b.addBox(-0.018, 0.08, sashZ - 0.02, 0.018, H - 0.08, sashZ + 0.02); // center vertical muntin

  // 4. Stepped cornice lintel + central keystone
  b.addBeveledBox(0, H + 0.09, 0.07, W + 0.26, 0.18, 0.24, 0.018);
  b.addBeveledBox(0, H + 0.11, 0.13, 0.22, 0.24, 0.16, 0.016);

  return b.build();
}

export const EXAMPLE_ENTRIES: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'win_hist_example_keystone',
      name: 'Keystone Double-Hung Limestone Window',
      category: 'window',
      tags: ['historical', 'double_hung', 'stone', 'beaux_arts', 'ornate'],
      eraRange: [1885, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'win_hist_example_keystone', params: {} },
      bounds: { width: 1.38, height: 2.0, depth: 0.42 },
      embedDepth: 0.22,
      protrusionDepth: 0.2,
      sockets: [],
      defaultColor: [0.85, 0.82, 0.76],
      roughness: 0.72,
      metalness: 0.0,
    },
    generate: buildExampleArchedWindow,
  },
];
```

### Step 2 — Register in `CatalogRegistry`
Register the entries in `createDefaultCatalogRegistry()` inside [packages/catalog/src/registry.ts](../packages/catalog/src/registry.ts#L105-L112) (or aggregate them into an index module like `packages/catalog/src/generators/hist1900s/index.ts`).

### Step 3 — Validate Automatically
Run the catalog integrity test suite:
```bash
npx vitest run packages/catalog/tests/catalog.test.ts
```
This automatically generates **every** registered asset and verifies:
- Unique IDs and valid `CatalogAssetManifestSchema`
- Non-zero triangles, valid `indices.length % 3 === 0`, all indices in range
- Zero `NaN` / `Infinity` in `positions`, `normals`, or `uvs`
- Auto-estimated `cost` and `wealthTier`

---

## 7. Workflow B: Scaling with Parallel LLM Sculptor Subagents

Small, self-contained architectural parts (1–3m objects with clear symmetry and real-world dimensions) are an ideal fit for LLM-generated procedural TypeScript geometry. We used this exact workflow to expand the catalog to **194 micro-meshes** (~314k LOD-0 triangles) across historical Beaux-Arts, 1890s Italianate painted-brick rows, 1900s–1920s Main Street commercial corridors, and modern typologies:

### Recommended Sharding Strategy
- **Assign 8–12 cohesive assets per subagent**, each writing to its own dedicated file (e.g., `artDecoWindows.ts`, `artDecoDoors.ts`, `artDecoCornices.ts`, `artDecoSignage.ts`) so parallel subagents have **zero merge conflicts**.
- **Give each subagent an explicit brief containing:**
  1. The exact output file path and exported array name (`export const ...: ProceduralCatalogEntry[]`).
  2. The **Local-Space Coordinate Contract** (Section 2 above: Y-up, bottom-center `(0, 0, 0)`, `+Z` outward, `Z < 0` embedded, no solid glass quads!).
  3. The exact list of asset IDs, categories, target dimensions (`width × height × depth`), architectural references (e.g., *Palladian triple-arched window*, *cast-iron prism-transom storefront*, *S-scroll Beaux-Arts Juliet balcony*), and desired tags (`subStyleFamilies` + `LOW/MID/HIGH_COST_TAGS`).
  4. Target LOD-0 triangle density (`800–2,600` tris/piece) and instruction to sculpt **real multi-step profiles, bevels, arches, flutes, balusters, and hardware** using `MeshBuilder`.
  5. Requirement to run `tsc --noEmit` on `@web-architect/catalog` before reporting done.
- **Aggregate & Verify in Parent:** Once all subagents finish, wire their exported arrays into `index.ts` and `registry.ts`, run `npx vitest run packages/catalog`, run `npm run build`, and visually inspect multiple seeds across low/high wealth in Chrome WebGPU!

---

## 8. Workflow C: External `.glb` Assets (Meshy, Blender, etc.)

`CatalogRegistry` treats `.glb` meshes as first-class citizens alongside parametric TypeScript generators.

### 1. Prepare Your `.glb`
- Export a triangulated `.glb` (textures/materials optional—geometry + normals are extracted by `@gltf-transform/core`).
- Face the front of the asset toward **`+Z`** with **`+Y` up**.
- Remove opaque glass panes from windows/doors so `web-architect`'s physical glass + lit interiors remain visible.

### 2. Register with a Sidecar `CatalogAssetManifest`
```ts
import { CatalogRegistry } from '@web-architect/catalog';

const registry = createDefaultCatalogRegistry();

registry.registerGlbAsset({
  id: 'door_meshy_beaux_arts_bronze',
  name: 'Meshy Beaux-Arts Bronze Double Door',
  category: 'door',
  tags: ['historical', 'entrance', 'beaux_arts', 'ornate', 'bronze'],
  eraRange: [1885, 1930],
  buildingTypes: ['commercial', 'mixed_use', 'residential'],
  source: {
    type: 'glb',
    uri: '/assets/catalog/door_meshy_beaux_arts_bronze.glb',
  },
  bounds: { width: 1.9, height: 2.95, depth: 0.45 },
  embedDepth: 0.25,
  protrusionDepth: 0.2,
  sockets: [],
  defaultColor: [0.28, 0.22, 0.16],
  roughness: 0.38,
  metalness: 0.72,
});
```

When `registry.loadMesh(id)` runs, `loadGlbRawMesh` ([glbLoader.ts](../packages/catalog/src/glb/glbLoader.ts)) automatically:
1. Flattens all glTF scene node transforms into a single indexed `RawMeshData`.
2. Recomputes missing vertex normals if absent.
3. Grounds the pivot (`minY = 0`, centered `X/Z`) and normalizes scale to match `manifest.bounds`.
4. Feeds the resulting `RawMeshData` straight into Webnite's `buildClusterDAG`—completely transparently!

### 3. Baking Catalog Assets Offline
Run `npm run bake:catalog` (`packages/catalog/scripts/bake-catalog.ts`) to export all registered procedural micro-meshes to `.glb` files alongside a manifest index for offline pipelines or external 3D review.
