import { BuildingPaletteMatcher } from '../catalog/matcher.js';
import { MeshBuilder, makeTransformMatrix, rotationYFromOutwardNormal } from '../geometry/meshBuilder.js';
import { edgeLength2D, edgeOutwardNormalXZ, polygonBounds2D } from '../math/polygon.js';
import { SeededRandom } from '../math/prng.js';
import { solvePolygonRoof } from '../roof/roofSolver.js';
import type {
  ArchitecturalPalette,
  BuildingProgram,
  CatalogAssetManifest,
  CatalogPlacement,
  CompiledBuilding,
  CompiledFloorInfo,
  ProceduralShellMesh,
  RGBTuple,
  RoomInfo,
  RoomLightAnchor,
  SingleFamilyConfig,
  StyleGrammar,
  Vec2,
  Vec3,
} from '../schema/index.js';

function blendRgb(a: RGBTuple, b: RGBTuple, t: number): RGBTuple {
  return [
    a[0] * (1 - t) + b[0] * t,
    a[1] * (1 - t) + b[1] * t,
    a[2] * (1 - t) + b[2] * t,
  ];
}

interface WallOpeningRect {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/**
 * Authentic 1970s American Bi-Level (Raised Ranch / Split-Foyer) Single-Family Compiler:
 * - Single cohesive wide rectangular volume under a low-pitched side-gable or hip roof (20–24°)
 * - Lower daylight-basement level at driveway grade (+0.08m) clad in brick/stone with a tucked-under
 *   built-in garage on one half and high-sill daylight basement slider windows on the other half
 * - Signature cantilevered upper living floor projecting ~0.52m forward over the lower level with
 *   continuous soffit & decorative corbels, vertical board-and-batten or horizontal siding relief,
 *   wide 1970s tripartite picture/bay living window, and horizontal sliding bedroom windows
 * - Mid-landing raised split-foyer front entry (+0.68m, 4 concrete steps, black wrought-iron railings,
 *   vertical entry surround & overhanging canopy) straddling the lower/upper floor seam
 * - High elevated 2nd-story rear wooden backyard deck (+2.52m) on tall timber posts with a full
 *   12-step exterior stair down to the backyard lawn and upper sliding glass patio door
 */
export function compileBiLevelBuilding(
  program: BuildingProgram,
  grammar: StyleGrammar,
  catalog: readonly CatalogAssetManifest[],
  sf: SingleFamilyConfig
): CompiledBuilding {
  const rng = new SeededRandom(program.seed);
  const wealth = program.wealth;

  // 1. Seeded Material Palette & Sub-Style DNA roll
  const palRng = rng.fork('material_dna');
  let activePalette: ArchitecturalPalette = grammar.palette;
  let materialPaletteName = 'Signature Palette';
  let chosenPalettePreferredTags: string[] = [];
  let chosenMaterialCost = 0;

  if (grammar.paletteVariants.length > 0) {
    if (program.paletteVariantId && program.paletteVariantId !== 'auto') {
      if (program.paletteVariantId !== 'default') {
        const found = grammar.paletteVariants.find((v) => v.id === program.paletteVariantId);
        if (found) {
          activePalette = found.palette;
          materialPaletteName = found.name;
          chosenPalettePreferredTags = [...found.preferredTags];
          chosenMaterialCost = found.materialCost ?? 0;
        }
      }
    } else {
      const idx = palRng.int(0, grammar.paletteVariants.length);
      if (idx > 0) {
        const v = grammar.paletteVariants[idx - 1];
        activePalette = v.palette;
        materialPaletteName = v.name;
        chosenPalettePreferredTags = [...v.preferredTags];
        chosenMaterialCost = v.materialCost ?? 0;
      }
    }
  }

  let subStyleName = grammar.name;
  let activeSubStyleTags: string[] = [...chosenPalettePreferredTags];
  if (grammar.subStyleFamilies.length > 0) {
    const chosenSub = palRng.pick(grammar.subStyleFamilies);
    subStyleName = chosenSub.name;
    activeSubStyleTags = [...new Set([...chosenSub.tags, ...chosenPalettePreferredTags])];
  }

  const matcher = new BuildingPaletteMatcher(catalog, rng.fork('catalog'), activeSubStyleTags, wealth);
  if (chosenMaterialCost > 0) {
    matcher.spendMaterial(materialPaletteName, chosenMaterialCost);
  }

  // Mesh Builders
  const extWallB = new MeshBuilder(); // Upper siding (vertical T1-11 / board-and-batten or horizontal)
  const baseWallB = new MeshBuilder(); // Lower brick/fieldstone daylight basement level & chimney
  const intWallB = new MeshBuilder();
  const floorSlabB = new MeshBuilder();
  const ceilingB = new MeshBuilder();
  const roofB = new MeshBuilder();
  const trimB = new MeshBuilder(); // Fascia, soffit, rakes, cantilever corbels, corner boards
  const balcSlabB = new MeshBuilder(); // Concrete stoop, steps & garage slab
  const deckB = new MeshBuilder(); // Elevated upper-floor rear cedar deck & stairs
  const stairB = new MeshBuilder();
  const metalB = new MeshBuilder(); // Black wrought-iron stoop railings, slender canopy posts, chimney flues
  const litRoomB = new MeshBuilder();
  const glassB = new MeshBuilder();

  const instances: CatalogPlacement[] = [];
  const lights: RoomLightAnchor[] = [];
  const compiledFloors: CompiledFloorInfo[] = [];

  const harmonizeAssetColor = (asset: CatalogAssetManifest): RGBTuple | undefined => {
    const def = asset.defaultColor;
    if (!def) return undefined;
    const lum = 0.299 * def[0] + 0.587 * def[1] + 0.114 * def[2];
    if (asset.category === 'sconce') {
      return blendRgb(def, activePalette.metal, 0.55);
    }
    if (asset.category === 'window' || asset.category === 'garage_door') {
      // Preserve light window/garage readability even on dark-bronze trim palettes
      const trimLum = 0.299 * activePalette.trim[0] + 0.587 * activePalette.trim[1] + 0.114 * activePalette.trim[2];
      return trimLum > 0.55 ? blendRgb(def, activePalette.trim, 0.45) : blendRgb(def, [0.9, 0.89, 0.85], 0.35);
    }
    if (asset.category === 'door') {
      if (lum > 0.65) return blendRgb(def, activePalette.trim, 0.3);
      return def;
    }
    return def;
  };

  const placeCatalogAsset = (
    asset: CatalogAssetManifest | null,
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    meta: CatalogPlacement['meta'],
    scaleX = 1,
    scaleY = 1,
    scaleZ = 1,
    color?: RGBTuple
  ) => {
    if (!asset) return;
    const rotY = rotationYFromOutwardNormal(nx, nz);
    instances.push({
      assetId: asset.id,
      matrix: makeTransformMatrix(x, y, z, rotY, scaleX, scaleY, scaleZ),
      color: color ?? harmonizeAssetColor(asset),
      meta,
    });
  };

  // Resolve 1970s Bi-Level Catalog Assets
  const frontDoorAsset = matcher.resolve(
    'door_base',
    {
      category: 'door',
      requiredTags: ['suburban_1970s'],
      preferredTags: ['bilevel', 'single_family', 'entrance'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', mandatory: true, maxRemainingShare: 0.35 }
  );

  const patioDoorAsset = matcher.resolve(
    'door_patio',
    {
      category: 'door',
      requiredTags: ['patio_door'],
      preferredTags: ['single_family', 'sliding'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'secondary', maxRemainingShare: 0.2 }
  );

  const doubleGarageAsset = matcher.resolve(
    'garage_double',
    {
      category: 'garage_door',
      requiredTags: ['double_garage'],
      preferredTags: ['suburban_1970s', 'bilevel', 'flush'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', mandatory: true, maxRemainingShare: 0.32 }
  );

  const singleGarageAsset = matcher.resolve(
    'garage_single',
    {
      category: 'garage_door',
      requiredTags: ['single_garage'],
      preferredTags: ['suburban_1970s', 'single_family'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', maxRemainingShare: 0.22 }
  );

  const pictureWinAsset = matcher.resolve(
    'win_70s_picture',
    {
      category: 'window',
      requiredTags: ['suburban_1970s', 'picture_window'],
      preferredTags: ['bilevel', 'single_family'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', mandatory: true, maxRemainingShare: 0.28 }
  );

  const sliderWinAsset = matcher.resolve(
    'win_70s_slider',
    {
      category: 'window',
      requiredTags: ['suburban_1970s', 'slider'],
      preferredTags: ['bilevel', 'single_family', 'shuttered'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', mandatory: true, maxRemainingShare: 0.24 }
  );

  const basementWinAsset = matcher.resolve(
    'win_70s_basement',
    {
      category: 'window',
      requiredTags: ['suburban_1970s', 'basement_window'],
      preferredTags: ['bilevel', 'single_family'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'secondary', maxRemainingShare: 0.18 }
  );

  const sconceAsset = matcher.resolve(
    'sconce_70s',
    {
      category: 'sconce',
      requiredTags: ['suburban_1970s'],
      preferredTags: ['bilevel', 'single_family', 'garage'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'secondary', maxRemainingShare: 0.14 }
  );

  const blindsAsset = matcher.resolveByTags(
    'interior_blinds',
    'interior_blinds',
    ['modern'],
    grammar,
    'residential',
    undefined,
    undefined,
    { role: 'utility', maxRemainingShare: 0.15 }
  );

  const lightFixtureAsset = matcher.resolveByTags(
    'interior_light',
    'interior_light',
    ['modern'],
    grammar,
    'residential',
    undefined,
    undefined,
    { role: 'utility', maxRemainingShare: 0.15 }
  );

  // =========================================================================
  // 2. BI-LEVEL MASSING GEOMETRY (TUCK-UNDER LOWER + CANTILEVERED UPPER)
  // =========================================================================
  const fpBounds = polygonBounds2D(program.footprint.outer);
  const houseW = Math.max(13.2, Math.min(17.8, fpBounds.width));
  const houseD = Math.max(7.8, Math.min(9.8, fpBounds.depth));
  const wallT = 0.26;

  const lowerFloorY = 0.08; // Grade-level concrete slab for built-in garage & daylight basement
  const lowerH = Math.min(2.6, Math.max(2.38, grammar.zones.base.floorHeight || 2.48));
  const upperFloorY = lowerFloorY + lowerH; // ~2.56m
  const upperH = Math.min(2.85, Math.max(2.55, grammar.zones.shaft.floorHeight || 2.66));
  const eaveY = upperFloorY + upperH; // ~5.22m

  // Iconic 1970s Bi-Level front cantilever overhang!
  const cantileverZ = Math.max(0.32, Math.min(0.75, sf.bilevelOverhang ?? 0.54));

  const x0 = -houseW * 0.5;
  const x1 = houseW * 0.5;
  const zBack = -houseD * 0.5;
  const lowerZFront = houseD * 0.5;
  const upperZFront = lowerZFront + cantileverZ;

  // Garage side (left or right half of the lower level!)
  const garSideRoll =
    program.garageSideOverride && program.garageSideOverride !== 'auto'
      ? program.garageSideOverride
      : sf.garage?.side && sf.garage.side !== 'auto'
        ? sf.garage.side
        : rng.chance(0.5)
          ? 'right'
          : 'left';
  const garageOnRight = garSideRoll === 'right';
  const use1Car = sf.garage?.bays === '1_car' || houseW < 13.8;

  // Horizontal layout along front X:
  // [Rec Room Wing (~40%)] — [Split-Foyer Entry (~2.3m)] — [Tuck-Under Garage (~6.1m)]
  const garZoneW = use1Car ? 3.9 : Math.min(6.3, Math.max(5.7, houseW * 0.41));
  const entryZoneW = 2.35;
  const recZoneW = houseW - garZoneW - entryZoneW;

  const garX0 = garageOnRight ? x1 - garZoneW : x0;
  const garX1 = garageOnRight ? x1 : x0 + garZoneW;
  const garCenterX = (garX0 + garX1) * 0.5;

  const entryX0 = garageOnRight ? garX0 - entryZoneW : garX1;
  const entryX1 = entryX0 + entryZoneW;
  const entryCenterX = (entryX0 + entryX1) * 0.5;

  const recX0 = garageOnRight ? x0 : entryX1;
  const recX1 = garageOnRight ? entryX0 : x1;
  const recCenterX = (recX0 + recX1) * 0.5;

  const pitchDeg = Math.max(18, Math.min(27, grammar.massing.roofPitchDeg || 22));
  const overhang = Math.max(0.42, Math.min(0.65, grammar.massing.eaveOverhang || 0.54));
  const useHipRoof = (program.roofType ?? grammar.massing.defaultRoofType) === 'hip';
  const useVerticalSiding =
    sf.verticalSidingRelief !== undefined ? sf.verticalSidingRelief : rng.chance(0.55);

  let windowCount = 0;

  // =========================================================================
  // 3. WALL & GLASS HELPERS (LOCAL OPENING Y OFFSETS!)
  // =========================================================================
  const addGlassRect = (
    a: Vec2,
    b: Vec2,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    inwardDist: number
  ) => {
    const len = edgeLength2D(a, b);
    if (len < 1e-4) return;
    const dx = (b[0] - a[0]) / len;
    const dz = (b[1] - a[1]) / len;
    const nOut = edgeOutwardNormalXZ(a, b);
    const nIn: Vec2 = [-nOut[0], -nOut[1]];
    const p0x = a[0] + dx * u0 + nIn[0] * inwardDist;
    const p0z = a[1] + dz * u0 + nIn[1] * inwardDist;
    const p1x = a[0] + dx * u1 + nIn[0] * inwardDist;
    const p1z = a[1] + dz * u1 + nIn[1] * inwardDist;
    glassB.addQuad([p0x, y0, p0z], [p1x, y0, p1z], [p1x, y1, p1z], [p0x, y1, p0z]);
  };

  const buildBiLevelWall = (
    builder: MeshBuilder,
    a: Vec2,
    b: Vec2,
    y0: number,
    y1: number,
    openings: readonly WallOpeningRect[],
    sidingMode: 'none' | 'horizontal' | 'vertical'
  ) => {
    const len = edgeLength2D(a, b);
    const bandH = y1 - y0;
    if (len < 0.05 || bandH < 0.05) return;
    const nOut = edgeOutwardNormalXZ(a, b);
    const nIn: Vec2 = [-nOut[0], -nOut[1]];
    const innerA: Vec2 = [a[0] + nIn[0] * wallT, a[1] + nIn[1] * wallT];
    const innerB: Vec2 = [b[0] + nIn[0] * wallT, b[1] + nIn[1] * wallT];

    // Convert world-Y openings cleanly to local [0 .. bandH] coordinates!
    const localOps = openings
      .filter((op) => op.v1 > y0 + 0.01 && op.v0 < y1 - 0.01)
      .map((op) => ({
        u0: op.u0,
        u1: op.u1,
        v0: Math.max(0, op.v0 - y0),
        v1: Math.min(bandH, op.v1 - y0),
      }));

    builder.addThickWallWithOpenings(a, b, innerA, innerB, y0, y1, localOps);

    if (sidingMode === 'none') return;
    const dx = (b[0] - a[0]) / len;
    const dz = (b[1] - a[1]) / len;

    if (sidingMode === 'vertical') {
      // Classic 1970s vertical board-and-batten / T1-11 wood batten ribs every 0.34m!
      const battenW = 0.04;
      const battenProj = 0.022;
      for (let u = 0.28; u < len - 0.24; u += 0.34) {
        const hits = openings
          .filter((op) => u + battenW > op.u0 - 0.06 && u - battenW < op.u1 + 0.06)
          .sort((p, q) => p.v0 - q.v0);
        let cy = y0 + 0.06;
        for (const op of hits) {
          const endY = Math.min(y1 - 0.06, op.v0 - 0.05);
          if (endY - cy > 0.14) {
            const p0: Vec2 = [a[0] + dx * (u - battenW * 0.5), a[1] + dz * (u - battenW * 0.5)];
            const p1: Vec2 = [a[0] + dx * (u + battenW * 0.5), a[1] + dz * (u + battenW * 0.5)];
            const p2: Vec2 = [p1[0] + nOut[0] * battenProj, p1[1] + nOut[1] * battenProj];
            const p3: Vec2 = [p0[0] + nOut[0] * battenProj, p0[1] + nOut[1] * battenProj];
            builder.addPolygonSlab([p0, p3, p2, p1], cy, endY);
          }
          cy = Math.max(cy, op.v1 + 0.05);
        }
        if (y1 - 0.06 - cy > 0.14) {
          const p0: Vec2 = [a[0] + dx * (u - battenW * 0.5), a[1] + dz * (u - battenW * 0.5)];
          const p1: Vec2 = [a[0] + dx * (u + battenW * 0.5), a[1] + dz * (u + battenW * 0.5)];
          const p2: Vec2 = [p1[0] + nOut[0] * battenProj, p1[1] + nOut[1] * battenProj];
          const p3: Vec2 = [p0[0] + nOut[0] * battenProj, p0[1] + nOut[1] * battenProj];
          builder.addPolygonSlab([p0, p3, p2, p1], cy, y1 - 0.06);
        }
      }
    } else if (sidingMode === 'horizontal') {
      const courseH = 0.28;
      const lapProj = 0.016;
      const lapThick = 0.036;
      for (let cy = y0 + 0.16; cy < y1 - 0.14; cy += courseH) {
        const hits = openings
          .filter((op) => cy + lapThick > op.v0 - 0.05 && cy < op.v1 + 0.05)
          .sort((p, q) => p.u0 - q.u0);
        let u = 0.08;
        for (const op of hits) {
          const endU = Math.min(len - 0.08, op.u0 - 0.06);
          if (endU - u > 0.22) {
            const p0: Vec2 = [a[0] + dx * u, a[1] + dz * u];
            const p1: Vec2 = [a[0] + dx * endU, a[1] + dz * endU];
            const p2: Vec2 = [p1[0] + nOut[0] * lapProj, p1[1] + nOut[1] * lapProj];
            const p3: Vec2 = [p0[0] + nOut[0] * lapProj, p0[1] + nOut[1] * lapProj];
            builder.addPolygonSlab([p0, p3, p2, p1], cy, cy + lapThick);
          }
          u = Math.max(u, op.u1 + 0.06);
        }
        if (len - 0.08 - u > 0.22) {
          const p0: Vec2 = [a[0] + dx * u, a[1] + dz * u];
          const p1: Vec2 = [a[0] + dx * (len - 0.08), a[1] + dz * (len - 0.08)];
          const p2: Vec2 = [p1[0] + nOut[0] * lapProj, p1[1] + nOut[1] * lapProj];
          const p3: Vec2 = [p0[0] + nOut[0] * lapProj, p0[1] + nOut[1] * lapProj];
          builder.addPolygonSlab([p0, p3, p2, p1], cy, cy + lapThick);
        }
      }
    }
  };

  // =========================================================================
  // 4. STRUCTURAL SLABS & CEILINGS (8cm CLEARANCE INVARIANT!)
  // =========================================================================
  const lowerRing: Vec2[] = [
    [x0, lowerZFront],
    [x1, lowerZFront],
    [x1, zBack],
    [x0, zBack],
  ];
  const upperRing: Vec2[] = [
    [x0, upperZFront],
    [x1, upperZFront],
    [x1, zBack],
    [x0, zBack],
  ];

  // Lower grade-level concrete slab & ceiling
  balcSlabB.addPolygonSlab(lowerRing, 0, lowerFloorY);
  ceilingB.addPolygonSlab(
    [
      [x0 + 0.05, lowerZFront - 0.05],
      [x1 - 0.05, lowerZFront - 0.05],
      [x1 - 0.05, zBack + 0.05],
      [x0 + 0.05, zBack + 0.05],
    ],
    upperFloorY - 0.18,
    upperFloorY - 0.08
  );
  // Upper cantilevered living floor slab & ceiling
  floorSlabB.addPolygonSlab(
    [
      [x0 + 0.04, upperZFront - 0.04],
      [x1 - 0.04, upperZFront - 0.04],
      [x1 - 0.04, zBack + 0.04],
      [x0 + 0.04, zBack + 0.04],
    ],
    upperFloorY,
    upperFloorY + 0.18
  );
  ceilingB.addPolygonSlab(
    [
      [x0 + 0.05, upperZFront - 0.05],
      [x1 - 0.05, upperZFront - 0.05],
      [x1 - 0.05, zBack + 0.05],
      [x0 + 0.05, zBack + 0.05],
    ],
    eaveY - 0.18,
    eaveY - 0.08
  );

  // =========================================================================
  // 5. LOWER LEVEL (BRICK/STONE DAYLIGHT BASEMENT + TUCK-UNDER GARAGE!)
  // =========================================================================
  const stoopElevY = 0.68; // Mid-landing raised split-foyer threshold!
  const doorW = Math.min(1.65, Math.max(1.48, frontDoorAsset?.bounds.width ?? 1.56));
  const doorH = Math.min(2.22, Math.max(2.08, frontDoorAsset?.bounds.height ?? 2.2));
  const doorTopY = stoopElevY + doorH; // ~2.88m (rises ~32cm into the cantilevered upper overhang — classic split-foyer!)

  // --- A. Lower Front Wall (+Z at lowerZFront, Brick/Stone!) ---
  {
    const a: Vec2 = [x0, lowerZFront];
    const b: Vec2 = [x1, lowerZFront];
    const ops0: WallOpeningRect[] = [];

    // 1. Tucked-under Garage Door opening!
    const garDoorH = 2.15;
    const garCenterU = garCenterX - x0;
    if (use1Car && singleGarageAsset) {
      const sw = singleGarageAsset.bounds.width;
      ops0.push({ u0: garCenterU - sw * 0.5, u1: garCenterU + sw * 0.5, v0: lowerFloorY, v1: lowerFloorY + garDoorH });
      placeCatalogAsset(singleGarageAsset, garCenterX, lowerFloorY, lowerZFront, 0, 1, { floor: 0, role: 'garage_door' });
      addGlassRect(a, b, garCenterU - sw * 0.42, garCenterU + sw * 0.42, lowerFloorY + 1.55, lowerFloorY + garDoorH - 0.12, wallT * 0.55);
      if (sconceAsset) {
        for (const sx of [garCenterX - sw * 0.5 - 0.28, garCenterX + sw * 0.5 + 0.28]) {
          placeCatalogAsset(sconceAsset, sx, lowerFloorY + 1.72, lowerZFront + 0.01, 0, 1, { floor: 0, role: 'sconce' });
        }
      }
    } else if (doubleGarageAsset) {
      const dw = Math.min(garZoneW - 0.72, doubleGarageAsset.bounds.width);
      ops0.push({ u0: garCenterU - dw * 0.5, u1: garCenterU + dw * 0.5, v0: lowerFloorY, v1: lowerFloorY + garDoorH });
      placeCatalogAsset(
        doubleGarageAsset,
        garCenterX,
        lowerFloorY,
        lowerZFront,
        0,
        1,
        { floor: 0, role: 'garage_door' },
        dw / doubleGarageAsset.bounds.width,
        1,
        1
      );
      addGlassRect(a, b, garCenterU - dw * 0.45, garCenterU + dw * 0.45, lowerFloorY + 1.55, lowerFloorY + garDoorH - 0.12, wallT * 0.55);
      if (sconceAsset) {
        for (const sx of [garCenterX - dw * 0.5 - 0.26, garCenterX + dw * 0.5 + 0.26]) {
          if (sx > x0 + 0.16 && sx < x1 - 0.16) {
            placeCatalogAsset(sconceAsset, sx, lowerFloorY + 1.72, lowerZFront + 0.01, 0, 1, { floor: 0, role: 'sconce' });
          }
        }
      }
    }

    // 2. Split-Foyer Raised Front Door opening (straddling lower/upper floor seam!)
    const entryU = entryCenterX - x0;
    ops0.push({ u0: entryU - doorW * 0.5, u1: entryU + doorW * 0.5, v0: stoopElevY, v1: upperFloorY });
    if (frontDoorAsset) {
      placeCatalogAsset(
        frontDoorAsset,
        entryCenterX,
        stoopElevY,
        lowerZFront,
        0,
        1,
        { floor: 0, role: 'entrance_door' },
        doorW / frontDoorAsset.bounds.width,
        doorH / frontDoorAsset.bounds.height,
        1
      );
    }
    addGlassRect(a, b, entryU - doorW * 0.44, entryU + doorW * 0.44, stoopElevY + 0.35, doorTopY - 0.1, wallT * 0.55);
    if (sconceAsset) {
      placeCatalogAsset(sconceAsset, entryCenterX + (garageOnRight ? -1 : 1) * (doorW * 0.5 + 0.24), stoopElevY + 1.48, lowerZFront + 0.01, 0, 1, {
        floor: 0,
        role: 'sconce',
      });
    }

    // 3. Lower Daylight Basement Rec-Room Slider Windows (tucked high under the cantilever!)
    if (basementWinAsset && recZoneW >= 2.2) {
      const bw = basementWinAsset.bounds.width;
      const bh = basementWinAsset.bounds.height;
      const bSill = upperFloorY - bh - 0.28; // ~1.56m above grade (high daylight basement sill!)
      const bCount = recZoneW >= 5.2 ? 2 : 1;
      for (let i = 0; i < bCount; i++) {
        const cx = recX0 + ((i + 0.5) / bCount) * recZoneW;
        const cxU = cx - x0;
        ops0.push({ u0: cxU - bw * 0.5, u1: cxU + bw * 0.5, v0: bSill, v1: bSill + bh });
        placeCatalogAsset(basementWinAsset, cx, bSill, lowerZFront, 0, 1, { floor: 0, role: 'basement_window' });
        addGlassRect(a, b, cxU - bw * 0.45, cxU + bw * 0.45, bSill + 0.05, bSill + bh - 0.05, wallT * 0.52);
        windowCount++;
      }
    }

    buildBiLevelWall(baseWallB, a, b, lowerFloorY, upperFloorY, ops0, 'none');
  }

  // Lower Sides & Lower Rear Wall (Brick/Stone with rear daylight basement windows!)
  buildBiLevelWall(baseWallB, [x0, zBack], [x0, lowerZFront], lowerFloorY, upperFloorY, [], 'none');
  buildBiLevelWall(baseWallB, [x1, lowerZFront], [x1, zBack], lowerFloorY, upperFloorY, [], 'none');
  {
    const a: Vec2 = [x1, zBack];
    const b: Vec2 = [x0, zBack];
    const rearOps0: WallOpeningRect[] = [];
    if (basementWinAsset) {
      const bw = basementWinAsset.bounds.width;
      const bh = basementWinAsset.bounds.height;
      const bSill = upperFloorY - bh - 0.28;
      for (const frac of [0.22, 0.52, 0.8]) {
        const cxU = houseW * frac;
        rearOps0.push({ u0: cxU - bw * 0.5, u1: cxU + bw * 0.5, v0: bSill, v1: bSill + bh });
        placeCatalogAsset(basementWinAsset, x1 - cxU, bSill, zBack, 0, -1, { floor: 0, role: 'basement_window' });
        addGlassRect(a, b, cxU - bw * 0.45, cxU + bw * 0.45, bSill + 0.05, bSill + bh - 0.05, wallT * 0.52);
        windowCount++;
      }
    }
    buildBiLevelWall(baseWallB, a, b, lowerFloorY, upperFloorY, rearOps0, 'none');
  }

  // =========================================================================
  // 6. CANTILEVERED UPPER MAIN LIVING LEVEL (+0.54m FORWARD OVERHANG!)
  // =========================================================================
  const upperSidingMode = useVerticalSiding ? 'vertical' : 'horizontal';

  // Cantilever soffit box, horizontal fascia trim & rhythmic 1970s decorative wood overhang corbels!
  // (Notched cleanly around the split-foyer entry door top so the entry frame rises seamlessly!)
  const entryTrimL = entryCenterX - doorW * 0.5 - 0.14;
  const entryTrimR = entryCenterX + doorW * 0.5 + 0.14;
  if (entryTrimL > x0 + 0.1) {
    trimB.addBox(x0 - 0.03, upperFloorY - 0.14, lowerZFront - 0.02, entryTrimL, upperFloorY + 0.06, upperZFront + 0.03);
  }
  if (x1 - 0.1 > entryTrimR) {
    trimB.addBox(entryTrimR, upperFloorY - 0.14, lowerZFront - 0.02, x1 + 0.03, upperFloorY + 0.06, upperZFront + 0.03);
  }
  // Decorative 1970s overhang corbel brackets spaced beneath the cantilever soffit!
  const corbelCount = Math.max(5, Math.round(houseW / 2.2));
  for (let k = 0; k <= corbelCount; k++) {
    const cx = x0 + 0.35 + (k / corbelCount) * (houseW - 0.7);
    if (cx > entryTrimL - 0.12 && cx < entryTrimR + 0.12) continue;
    trimB.addBeveledBox(cx, upperFloorY - 0.22, lowerZFront + cantileverZ * 0.48, 0.11, 0.18, cantileverZ * 0.82, 0.012);
  }

  // --- A. Upper Cantilevered Front Wall (+Z at upperZFront) ---
  {
    const a: Vec2 = [x0, upperZFront];
    const b: Vec2 = [x1, upperZFront];
    const ops1: WallOpeningRect[] = [];
    const upperSill = upperFloorY + 0.72;

    // 1. Wide 1970s Living-Room Tripartite Picture or Bay Window centered over the lower rec-room wing!
    if (pictureWinAsset && recZoneW >= 2.8) {
      const pw = Math.min(recZoneW - 0.7, pictureWinAsset.bounds.width);
      const ph = Math.min(upperH - 0.9, pictureWinAsset.bounds.height);
      const cxU = recCenterX - x0;
      ops1.push({ u0: cxU - pw * 0.5, u1: cxU + pw * 0.5, v0: upperSill, v1: upperSill + ph });
      placeCatalogAsset(
        pictureWinAsset,
        recCenterX,
        upperSill,
        upperZFront,
        0,
        1,
        { floor: 1, role: 'living_picture_window' },
        pw / pictureWinAsset.bounds.width,
        ph / pictureWinAsset.bounds.height,
        1
      );
      addGlassRect(a, b, cxU - pw * 0.46, cxU + pw * 0.46, upperSill + 0.06, upperSill + ph - 0.06, wallT * 0.52);
      if (blindsAsset && rng.chance(0.5)) {
        placeCatalogAsset(
          blindsAsset,
          recCenterX,
          upperSill + 0.05,
          upperZFront - wallT - 0.04,
          0,
          1,
          { floor: 1, role: 'interior_blinds' },
          (pw * 0.9) / blindsAsset.bounds.width,
          (ph * 0.88) / blindsAsset.bounds.height,
          1
        );
      }
      windowCount++;
    }

    // 2. Pair of 1970s Horizontal Sliding Bedroom Windows centered above the tucked-under garage!
    if (sliderWinAsset) {
      const sw = sliderWinAsset.bounds.width;
      const sh = Math.min(upperH - 0.95, sliderWinAsset.bounds.height);
      const sSill = upperFloorY + 0.92; // Slightly higher bedroom sill!
      const sCount = use1Car ? 1 : 2;
      for (let i = 0; i < sCount; i++) {
        const cx = garX0 + ((i + 0.5) / sCount) * garZoneW;
        const cxU = cx - x0;
        ops1.push({ u0: cxU - sw * 0.5, u1: cxU + sw * 0.5, v0: sSill, v1: sSill + sh });
        placeCatalogAsset(sliderWinAsset, cx, sSill, upperZFront, 0, 1, { floor: 1, role: 'bedroom_slider_window' });
        addGlassRect(a, b, cxU - sw * 0.45, cxU + sw * 0.45, sSill + 0.05, sSill + sh - 0.05, wallT * 0.52);
        windowCount++;
      }
    }

    // 3. Recessed Split-Foyer Entry Pocket + Upper Foyer Window directly above the front door!
    const entryU = entryCenterX - x0;
    const pocketHalfW = doorW * 0.5 + 0.1;
    // Cut open the lower part of the cantilevered front wall for the recessed split-foyer entry pocket [upperFloorY .. doorTopY + 0.14]
    ops1.push({ u0: entryU - pocketHalfW, u1: entryU + pocketHalfW, v0: upperFloorY, v1: doorTopY + 0.16 });
    // Trim frame casing wrapping the recessed split-foyer pocket cheeks from lowerZFront out to upperZFront!
    trimB.addBox(entryCenterX - pocketHalfW - 0.08, stoopElevY, lowerZFront - 0.02, entryCenterX - pocketHalfW + 0.04, doorTopY + 0.18, upperZFront + 0.05);
    trimB.addBox(entryCenterX + pocketHalfW - 0.04, stoopElevY, lowerZFront - 0.02, entryCenterX + pocketHalfW + 0.08, doorTopY + 0.18, upperZFront + 0.05);
    trimB.addBox(entryCenterX - pocketHalfW - 0.1, doorTopY + 0.1, lowerZFront - 0.02, entryCenterX + pocketHalfW + 0.1, doorTopY + 0.24, upperZFront + 0.06);

    buildBiLevelWall(extWallB, a, b, upperFloorY, eaveY, ops1, upperSidingMode);
  }

  // --- B. Upper Rear Wall (-Z at zBack, with sliding glass patio door onto elevated deck!) ---
  {
    const a: Vec2 = [x1, zBack];
    const b: Vec2 = [x0, zBack];
    const ops1: WallOpeningRect[] = [];
    const patioCenterX = recCenterX;
    const patioU = x1 - patioCenterX;
    if (sf.rearDeck && patioDoorAsset) {
      const pw = patioDoorAsset.bounds.width;
      const ph = Math.min(upperH - 0.35, patioDoorAsset.bounds.height);
      ops1.push({ u0: patioU - pw * 0.5, u1: patioU + pw * 0.5, v0: upperFloorY, v1: upperFloorY + ph });
      placeCatalogAsset(
        patioDoorAsset,
        patioCenterX,
        upperFloorY,
        zBack,
        0,
        -1,
        { floor: 1, role: 'patio_door' },
        1,
        ph / patioDoorAsset.bounds.height,
        1
      );
      addGlassRect(a, b, patioU - pw * 0.46, patioU + pw * 0.46, upperFloorY + 0.08, upperFloorY + ph - 0.08, wallT * 0.52);
      windowCount++;
    }
    if (sliderWinAsset) {
      const sw = sliderWinAsset.bounds.width;
      const sh = Math.min(upperH - 0.95, sliderWinAsset.bounds.height);
      const sSill = upperFloorY + 0.88;
      for (const frac of [0.16, 0.52, 0.84]) {
        const cxU = houseW * frac;
        if (Math.abs(cxU - patioU) < 2.2) continue;
        ops1.push({ u0: cxU - sw * 0.5, u1: cxU + sw * 0.5, v0: sSill, v1: sSill + sh });
        placeCatalogAsset(sliderWinAsset, x1 - cxU, sSill, zBack, 0, -1, { floor: 1, role: 'window' });
        addGlassRect(a, b, cxU - sw * 0.45, cxU + sw * 0.45, sSill + 0.05, sSill + sh - 0.05, wallT * 0.52);
        windowCount++;
      }
    }
    buildBiLevelWall(extWallB, a, b, upperFloorY, eaveY, ops1, upperSidingMode);
  }

  // --- C. Upper Left & Right Side Walls (spanning full depth zBack .. upperZFront!) ---
  for (const isRight of [false, true]) {
    const sx = isRight ? x1 : x0;
    const a: Vec2 = isRight ? [sx, upperZFront] : [sx, zBack];
    const b: Vec2 = isRight ? [sx, zBack] : [sx, upperZFront];
    const len = upperZFront - zBack;
    const ops1: WallOpeningRect[] = [];
    if (sliderWinAsset) {
      const sw = sliderWinAsset.bounds.width;
      const sh = Math.min(upperH - 0.95, sliderWinAsset.bounds.height);
      const sSill = upperFloorY + 0.9;
      for (const frac of [0.26, 0.74]) {
        const cxU = len * frac;
        const cz = isRight ? upperZFront - cxU : zBack + cxU;
        ops1.push({ u0: cxU - sw * 0.5, u1: cxU + sw * 0.5, v0: sSill, v1: sSill + sh });
        placeCatalogAsset(sliderWinAsset, sx, sSill, cz, isRight ? 1 : -1, 0, { floor: 1, role: 'window' });
        addGlassRect(a, b, cxU - sw * 0.45, cxU + sw * 0.45, sSill + 0.05, sSill + sh - 0.05, wallT * 0.52);
        windowCount++;
      }
    }
    buildBiLevelWall(extWallB, a, b, upperFloorY, eaveY, ops1, upperSidingMode);
  }

  // Crisp vertical corner boards on upper level
  if (sf.cornerBoards) {
    for (const [cx, cz] of [
      [x0, upperZFront],
      [x1, upperZFront],
      [x0, zBack],
      [x1, zBack],
    ]) {
      trimB.addBeveledBox(cx, (upperFloorY + eaveY) * 0.5, cz, 0.14, upperH, 0.14, 0.012);
    }
  }

  // =========================================================================
  // 7. RAISED SPLIT-FOYER ENTRY STOOP, 4 STEPS, WROUGHT-IRON RAILINGS & CANOPY
  // =========================================================================
  const stoopW = Math.min(entryZoneW + 0.35, 2.55);
  const stoopD = 1.65;
  const stX0 = entryCenterX - stoopW * 0.5;
  const stX1 = entryCenterX + stoopW * 0.5;
  const stZ0 = lowerZFront - 0.05;
  const stZ1 = lowerZFront + stoopD;

  // Concrete stoop base & landing slab at stoopElevY (+0.68m)
  baseWallB.addBox(stX0 + 0.04, 0, stZ0, stX1 - 0.04, stoopElevY - 0.14, stZ1 - 0.04);
  balcSlabB.addBox(stX0 - 0.03, stoopElevY - 0.14, stZ0, stX1 + 0.03, stoopElevY + 0.02, stZ1 + 0.04);

  // 4 concrete steps descending down to the front walkway
  const stepW = Math.min(stoopW - 0.45, 1.68);
  const stepCount = 4;
  const stepH = (stoopElevY + 0.02) / stepCount;
  const stepRun = 0.32;
  for (let st = 0; st < stepCount; st++) {
    balcSlabB.addBox(
      entryCenterX - stepW * 0.5,
      st * stepH,
      stZ1,
      entryCenterX + stepW * 0.5,
      (st + 1) * stepH,
      stZ1 + 0.04 + (stepCount - st) * stepRun
    );
  }
  const porchFrontZ = stZ1 + 0.04 + stepCount * stepRun;

  // Classic 1970s black wrought-iron stoop railings & slender twin front canopy posts!
  const railTopY = stoopElevY + 0.9;
  const addIronRail = (ax: number, az: number, bx: number, bz: number, yStart: number, yEnd: number) => {
    const segLen = Math.hypot(bx - ax, bz - az);
    const posts = Math.max(2, Math.floor(segLen / 0.18));
    // Sloped or flat top & bottom rails
    const dx = (bx - ax) / posts;
    const dz = (bz - az) / posts;
    const dy = (yEnd - yStart) / posts;
    for (let i = 0; i < posts; i++) {
      const mx = ax + dx * (i + 0.5);
      const mz = az + dz * (i + 0.5);
      const my = yStart + dy * (i + 0.5);
      metalB.addBox(mx - Math.abs(dx) * 0.52 - 0.02, my - 0.02, mz - Math.abs(dz) * 0.52 - 0.02, mx + Math.abs(dx) * 0.52 + 0.02, my + 0.02, mz + Math.abs(dz) * 0.52 + 0.02);
      // Vertical iron pickets
      const px = ax + dx * i;
      const pz = az + dz * i;
      const py = yStart + dy * i;
      metalB.addBox(px - 0.012, py - 0.78, pz - 0.012, px + 0.012, py, pz + 0.012);
    }
    // End newel post
    metalB.addBox(bx - 0.024, yEnd - 0.88, bz - 0.024, bx + 0.024, yEnd + 0.04, bz + 0.024);
  };
  // Side stoop iron rails + sloped stair handrails
  addIronRail(stX0 + 0.08, stZ0 + 0.15, stX0 + 0.08, stZ1 - 0.06, railTopY, railTopY);
  addIronRail(stX1 - 0.08, stZ0 + 0.15, stX1 - 0.08, stZ1 - 0.06, railTopY, railTopY);
  addIronRail(entryCenterX - stepW * 0.5 - 0.03, stZ1, entryCenterX - stepW * 0.5 - 0.03, porchFrontZ - 0.06, railTopY, 0.88);
  addIronRail(entryCenterX + stepW * 0.5 + 0.03, stZ1, entryCenterX + stepW * 0.5 + 0.03, porchFrontZ - 0.06, railTopY, 0.88);

  // Sleek 1970s flat-canopy entry shelter carried by twin slender black wrought-iron lattice columns!
  const canopyY = doorTopY + 0.24;
  for (const colX of [stX0 + 0.12, stX1 - 0.12]) {
    // Twin vertical iron column bars with decorative 1970s cross-rungs
    metalB.addBox(colX - 0.025, stoopElevY, stZ1 - 0.16, colX + 0.025, canopyY, stZ1 - 0.11);
    metalB.addBox(colX - 0.025, stoopElevY, stZ1 - 0.34, colX + 0.025, canopyY, stZ1 - 0.29);
    for (let cy = stoopElevY + 0.35; cy < canopyY - 0.2; cy += 0.42) {
      metalB.addBox(colX - 0.02, cy - 0.015, stZ1 - 0.32, colX + 0.02, cy + 0.015, stZ1 - 0.12);
    }
  }
  trimB.addBox(stX0 - 0.16, canopyY - 0.06, upperZFront - 0.04, stX1 + 0.16, canopyY + 0.14, stZ1 + 0.24);
  roofB.addBox(stX0 - 0.18, canopyY + 0.14, upperZFront - 0.04, stX1 + 0.18, canopyY + 0.22, stZ1 + 0.26);

  // =========================================================================
  // 8. LOW-PITCHED 1970s ROOF (SIDE-GABLE OR HIP) + BRICK CHIMNEY
  // =========================================================================
  let peakY = eaveY + 2.0;
  if (useHipRoof) {
    const hipRes = solvePolygonRoof(upperRing, [], {
      roofType: 'hip',
      baseY: eaveY,
      pitchDeg,
      parapetHeight: 0.3,
      eaveOverhang: overhang,
      wallThickness: wallT,
      edgeExposures: ['street_primary', 'street_secondary', 'alley', 'street_secondary'],
    });
    roofB.appendMesh(hipRes.roofBuilder.build());
    trimB.appendMesh(hipRes.trimBuilder.build());
    peakY = hipRes.peakY;
  } else {
    // Low-pitched 1970s side-gable roof with wide overhanging boxed eaves!
    const halfSpan = (upperZFront - zBack) * 0.5;
    const ridgeH = Math.min(2.6, halfSpan * Math.tan((pitchDeg * Math.PI) / 180));
    const effTan = ridgeH / Math.max(0.5, halfSpan);
    const zMid = (zBack + upperZFront) * 0.5;
    peakY = eaveY + ridgeH;
    const eaveYDrop = eaveY - overhang * effTan;
    const rx0 = x0 - overhang;
    const rx1 = x1 + overhang;
    const rz0 = zBack - overhang;
    const rz1 = upperZFront + overhang;
    const rt = 0.14;

    const addRoofSlope = (b: MeshBuilder, p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, dy: number) => {
      b.addQuad(p0, p1, p2, p3);
      const b0: Vec3 = [p0[0], p0[1] - dy, p0[2]];
      const b1: Vec3 = [p1[0], p1[1] - dy, p1[2]];
      const b2: Vec3 = [p2[0], p2[1] - dy, p2[2]];
      const b3: Vec3 = [p3[0], p3[1] - dy, p3[2]];
      b.addQuad(b3, b2, b1, b0);
      b.addQuad(b0, b1, p1, p0);
      b.addQuad(b1, b2, p2, p1);
      b.addQuad(b2, b3, p3, p2);
      b.addQuad(b3, b0, p0, p3);
    };

    // Front & rear roof slopes
    addRoofSlope(roofB, [rx0, peakY + rt, zMid], [rx0, eaveYDrop + rt, rz1], [rx1, eaveYDrop + rt, rz1], [rx1, peakY + rt, zMid], rt);
    addRoofSlope(roofB, [rx0, eaveYDrop + rt, rz0], [rx0, peakY + rt, zMid], [rx1, peakY + rt, zMid], [rx1, eaveYDrop + rt, rz0], rt);
    // Horizontal eaves fascia & deep boxed soffits
    trimB.addBox(rx0, eaveYDrop - 0.04, rz1 - 0.04, rx1, eaveYDrop + 0.19, rz1 + 0.04);
    trimB.addBox(rx0, eaveYDrop - 0.04, rz0 - 0.04, rx1, eaveYDrop + 0.19, rz0 + 0.04);
    trimB.addBox(rx0, eaveYDrop - 0.04, upperZFront - 0.04, rx1, eaveYDrop + 0.03, rz1);
    trimB.addBox(rx0, eaveYDrop - 0.04, rz0, rx1, eaveYDrop + 0.03, zBack + 0.04);
    // Sloped end rakes
    for (const gx of [rx0 + 0.055, rx1 - 0.055]) {
      addRoofSlope(trimB, [gx - 0.055, peakY + 0.02, zMid], [gx - 0.055, eaveYDrop + 0.02, rz1 + 0.02], [gx + 0.055, eaveYDrop + 0.02, rz1 + 0.02], [gx + 0.055, peakY + 0.02, zMid], 0.16);
      addRoofSlope(trimB, [gx - 0.055, eaveYDrop + 0.02, rz0 - 0.02], [gx - 0.055, peakY + 0.02, zMid], [gx + 0.055, peakY + 0.02, zMid], [gx + 0.055, eaveYDrop + 0.02, rz0 - 0.02], 0.16);
    }
    // Solid gable end triangles
    extWallB.addFlatTri([x0, eaveY - 0.02, zBack], [x0, eaveY - 0.02, upperZFront], [x0, peakY + 0.04, zMid]);
    extWallB.addFlatTri([x0 + wallT, eaveY - 0.02, upperZFront], [x0 + wallT, eaveY - 0.02, zBack], [x0 + wallT, peakY + 0.04, zMid]);
    extWallB.addFlatTri([x1, eaveY - 0.02, upperZFront], [x1, eaveY - 0.02, zBack], [x1, peakY + 0.04, zMid]);
    extWallB.addFlatTri([x1 - wallT, eaveY - 0.02, zBack], [x1 - wallT, eaveY - 0.02, upperZFront], [x1 - wallT, peakY + 0.04, zMid]);
    roofB.addBox(rx0 - 0.02, peakY + rt - 0.02, zMid - 0.12, rx1 + 0.02, peakY + rt + 0.08, zMid + 0.12);
    peakY += rt;
  }

  // Exterior Brick Chimney Chase on living-room end wall
  const chimSideX = garageOnRight ? x0 : x1;
  const chimDir = garageOnRight ? -1 : 1;
  const chimZ = (zBack + upperZFront) * 0.5;
  const chimTopY = peakY + 0.55;
  const cx0 = chimDir < 0 ? chimSideX - 0.65 : chimSideX - 0.04;
  const cx1 = chimDir < 0 ? chimSideX + 0.04 : chimSideX + 0.65;
  baseWallB.addBox(cx0, 0, chimZ - 0.68, cx1, upperFloorY + 0.4, chimZ + 0.68);
  baseWallB.addBox(
    chimDir < 0 ? chimSideX - 0.54 : chimSideX - 0.04,
    upperFloorY + 0.4,
    chimZ - 0.5,
    chimDir < 0 ? chimSideX + 0.04 : chimSideX + 0.54,
    chimTopY,
    chimZ + 0.5
  );
  trimB.addBeveledBox((cx0 + cx1) * 0.5, chimTopY + 0.07, chimZ, 0.72, 0.14, 1.18, 0.02);
  metalB.addCylinder((cx0 + cx1) * 0.5, chimZ - 0.22, chimTopY + 0.12, chimTopY + 0.42, 0.1, 0.1, 10);
  metalB.addCylinder((cx0 + cx1) * 0.5, chimZ + 0.22, chimTopY + 0.12, chimTopY + 0.42, 0.1, 0.1, 10);

  // =========================================================================
  // 9. HIGH ELEVATED 2ND-STORY REAR WOODEN BACKYARD DECK + FULL STAIRCASE!
  // =========================================================================
  if (sf.rearDeck) {
    const deckW = Math.min(recZoneW + 1.2, 5.0);
    const deckD = 2.85;
    const dx0 = Math.max(x0 + 0.4, recCenterX - deckW * 0.5);
    const dx1 = Math.min(x1 - 0.4, dx0 + deckW);
    const dz1 = zBack + 0.04;
    const dz0 = zBack - deckD;

    // Elevated deck platform at upperFloorY (+2.56m!)
    deckB.addBox(dx0, upperFloorY - 0.22, dz0, dx1, upperFloorY + 0.02, dz1);
    // Supporting horizontal beam + 3 tall 4x4 timber posts down to backyard grass!
    deckB.addBox(dx0 + 0.08, upperFloorY - 0.42, dz0 + 0.14, dx1 - 0.08, upperFloorY - 0.22, dz0 + 0.34);
    for (const px of [dx0 + 0.22, (dx0 + dx1) * 0.5, dx1 - 0.22]) {
      deckB.addBox(px - 0.075, 0, dz0 + 0.16, px + 0.075, upperFloorY - 0.22, dz0 + 0.31);
    }

    // Perimeter deck wood railings (with stair opening on one side)
    const rY0 = upperFloorY + 0.14;
    const rY1 = upperFloorY + 0.96;
    const stairW = 1.25;
    const stairX0 = dx1 - stairW - 0.25;
    const stairX1 = dx1 - 0.25;

    const addDeckRailX = (xA: number, xB: number, z: number) => {
      if (xB - xA < 0.25) return;
      deckB.addBox(xA, rY1 - 0.05, z - 0.04, xB, rY1 + 0.02, z + 0.04);
      deckB.addBox(xA, rY0, z - 0.03, xB, rY0 + 0.04, z + 0.03);
      const n = Math.max(2, Math.floor((xB - xA) / 0.18));
      for (let k = 1; k < n; k++) {
        const bx = xA + (k / n) * (xB - xA);
        deckB.addBox(bx - 0.016, rY0 + 0.04, z - 0.016, bx + 0.016, rY1 - 0.04, z + 0.016);
      }
    };
    const addDeckRailZ = (zA: number, zB: number, x: number) => {
      deckB.addBox(x - 0.04, rY1 - 0.05, zA, x + 0.04, rY1 + 0.02, zB);
      deckB.addBox(x - 0.03, rY0, zA, x + 0.03, rY0 + 0.04, zB);
      const n = Math.max(2, Math.floor((zB - zA) / 0.18));
      for (let k = 1; k < n; k++) {
        const bz = zA + (k / n) * (zB - zA);
        deckB.addBox(x - 0.016, rY0 + 0.04, bz - 0.016, x + 0.016, rY1 - 0.04, bz + 0.016);
      }
    };

    addDeckRailX(dx0 + 0.06, stairX0, dz0 + 0.08);
    addDeckRailZ(dz0 + 0.08, dz1 - 0.06, dx0 + 0.08);
    addDeckRailZ(dz0 + 0.08, dz1 - 0.06, dx1 - 0.08);

    // Full 11-step exterior wooden staircase descending from the high 2nd-story deck down to the yard + handrails!
    const steps = 11;
    const stepRise = upperFloorY / steps;
    const stepTread = 0.28;
    for (let st = 0; st < steps; st++) {
      const sy = upperFloorY - (st + 1) * stepRise;
      const sz = dz0 - (st + 1) * stepTread;
      deckB.addBox(stairX0, sy, sz, stairX1, sy + 0.06, sz + stepTread + 0.04);
      // Sloped stair stringer blocks underneath
      deckB.addBox(stairX0, Math.max(0, sy - 0.16), sz + 0.02, stairX0 + 0.08, sy, sz + stepTread);
      deckB.addBox(stairX1 - 0.08, Math.max(0, sy - 0.16), sz + 0.02, stairX1, sy, sz + stepTread);
      // Vertical stair handrail pickets & stepped top rail cap along both sides of stairs
      const railY = sy + 0.94;
      for (const rx of [stairX0 + 0.04, stairX1 - 0.04]) {
        deckB.addBox(rx - 0.018, sy + 0.05, sz + stepTread * 0.5 - 0.018, rx + 0.018, railY, sz + stepTread * 0.5 + 0.018);
        deckB.addBox(rx - 0.032, railY - 0.03, sz - 0.02, rx + 0.032, railY + 0.03, sz + stepTread + 0.03);
      }
    }
    // Bottom stair landing posts
    const stairBotZ = dz0 - steps * stepTread;
    deckB.addBox(stairX0 - 0.02, 0, stairBotZ - 0.04, stairX0 + 0.07, 1.0, stairBotZ + 0.06);
    deckB.addBox(stairX1 - 0.07, 0, stairBotZ - 0.04, stairX1 + 0.02, 1.0, stairBotZ + 0.06);
  }

  // =========================================================================
  // 10. DOMESTIC INTERIORS, SPLIT-FOYER STAIRS & WARM DUSK/NIGHT LIGHTS
  // =========================================================================
  const allRooms: RoomInfo[] = [];
  if (program.generateInteriors) {
    const midX = entryCenterX;
    const midZ = (zBack + lowerZFront) * 0.5;
    for (let f = 0; f < 2; f++) {
      const fY = f === 0 ? lowerFloorY : upperFloorY;
      const fH = f === 0 ? lowerH : upperH;
      const clearTop = fY + fH - 0.18;
      const zFront = f === 0 ? lowerZFront : upperZFront;
      intWallB.addPartitionWall([x0 + wallT, midZ], [x1 - wallT, midZ], fY + 0.18, clearTop, 0.14);
      intWallB.addPartitionWall([midX, zBack + wallT], [midX, zFront - wallT], fY + 0.18, clearTop, 0.14);

      if (f === 0) {
        // Split-foyer half-flight stairs going UP from mid-landing to upper living room
        for (let st = 0; st < 7; st++) {
          const sy = stoopElevY + ((st + 1) / 7) * (upperFloorY - stoopElevY);
          const sz = lowerZFront - 1.1 - st * 0.26;
          stairB.addBox(entryCenterX - 0.55, sy - 0.1, sz - 0.24, entryCenterX + 0.55, sy, sz);
        }
      }

      const floorRooms: RoomInfo[] = [];
      const quads: Array<{ id: string; cx: number; cz: number; type: RoomInfo['type'] }> = [
        { id: `f${f}_rec_front`, cx: recCenterX, cz: (midZ + zFront) * 0.5, type: 'apartment_living' },
        { id: `f${f}_gar_front`, cx: garCenterX, cz: (midZ + zFront) * 0.5, type: f === 0 ? 'lobby' : 'apartment_bedroom' },
        { id: `f${f}_rec_back`, cx: recCenterX, cz: (zBack + midZ) * 0.5, type: 'apartment_living' },
        { id: `f${f}_gar_back`, cx: garCenterX, cz: (zBack + midZ) * 0.5, type: 'apartment_bedroom' },
      ];
      for (const q of quads) {
        const isLit = rng.chance(grammar.interior.litRoomProbability);
        const room: RoomInfo = {
          id: q.id,
          floor: f,
          type: q.type,
          polygon: [
            [q.cx - 1.8, q.cz - 1.4],
            [q.cx + 1.8, q.cz - 1.4],
            [q.cx + 1.8, q.cz + 1.4],
            [q.cx - 1.8, q.cz + 1.4],
          ],
          center: [q.cx, q.cz],
          isLit,
          edgeIndex: 0,
        };
        floorRooms.push(room);
        allRooms.push(room);
        if (lightFixtureAsset) {
          placeCatalogAsset(lightFixtureAsset, q.cx, clearTop - lightFixtureAsset.bounds.height, q.cz, 0, 1, {
            floor: f,
            roomId: q.id,
            role: 'interior_light',
          });
        }
        if (isLit) {
          const lc = grammar.interior.warmLightColor;
          lights.push({
            roomId: q.id,
            floor: f,
            roomType: q.type,
            position: [q.cx, clearTop - 0.32, q.cz],
            color: lc,
            intensity: 2.1,
            radius: 5.5,
            isLit: true,
          });
          litRoomB.addBox(q.cx - 0.8, clearTop - 0.08, q.cz - 0.8, q.cx + 0.8, clearTop - 0.02, q.cz + 0.8);
        }
      }
      compiledFloors.push({
        floorIndex: f,
        elevation: fY,
        height: fH,
        zone: f === 0 ? 'base' : 'shaft',
        outer: f === 0 ? lowerRing : upperRing,
        holes: [],
        rooms: floorRooms,
      });
    }
  }

  // =========================================================================
  // 11. PACK SHELLS & BOUNDS
  // =========================================================================
  const shells: ProceduralShellMesh[] = [];
  const pushShell = (
    key: string,
    role: ProceduralShellMesh['role'],
    builder: MeshBuilder,
    color: RGBTuple,
    roughness: number,
    metalness: number,
    emissive?: RGBTuple,
    emissiveIntensity?: number
  ) => {
    if (builder.triangleCount === 0) return;
    shells.push({
      key,
      role,
      color,
      roughness,
      metalness,
      emissive,
      emissiveIntensity,
      mesh: builder.build(),
    });
  };

  pushShell('exterior_wall', 'exterior_wall', extWallB, activePalette.exteriorWall, 0.82, 0.02);
  pushShell('base_wall', 'base_wall', baseWallB, activePalette.baseWall, 0.88, 0.02);
  pushShell('interior_wall', 'interior_wall', intWallB, activePalette.interiorWall, 0.9, 0.0);
  pushShell('floor_slab', 'floor_slab', floorSlabB, activePalette.interiorFloor, 0.8, 0.02);
  pushShell('ceiling', 'ceiling', ceilingB, activePalette.interiorCeiling, 0.92, 0.0);
  pushShell('roof', 'roof', roofB, activePalette.roof, 0.86, 0.04);
  pushShell('trim_sweep', 'trim_sweep', trimB, activePalette.trim, 0.68, 0.04);
  pushShell('balcony_slab', 'balcony_slab', balcSlabB, activePalette.balconySlab, 0.86, 0.02);
  pushShell('deck_surface', 'deck_surface', deckB, activePalette.deckSurface, 0.82, 0.02);
  pushShell('stair_core', 'stair_core', stairB, activePalette.interiorFloor, 0.78, 0.02);
  pushShell('metal_trim', 'metal_trim', metalB, activePalette.metal, 0.4, 0.68);
  pushShell(
    'lit_interior_emissive',
    'lit_interior_emissive',
    litRoomB,
    grammar.interior.warmLightColor,
    0.4,
    0.0,
    grammar.interior.warmLightColor,
    2.4
  );

  const glassPanes = glassB.build();
  const shellTriangles = shells.reduce((s, sh) => s + sh.mesh.indices.length / 3, 0);
  const glassTriangles = glassPanes.indices.length / 3;
  const uniqueAssets = new Set(instances.map((i) => i.assetId));

  const houseMinX = x0 - overhang - 0.65;
  const houseMaxX = x1 + overhang + 0.65;
  const houseMinZ = zBack - (sf.rearDeck ? 5.8 : overhang);
  const houseMaxZ = Math.max(upperZFront + overhang, porchFrontZ);
  const maxY = chimTopY + 0.5;
  const center: Vec3 = [(houseMinX + houseMaxX) * 0.5, maxY * 0.5, (houseMinZ + houseMaxZ) * 0.5];
  const radius = Math.hypot((houseMaxX - houseMinX) * 0.5, maxY * 0.5, (houseMaxZ - houseMinZ) * 0.5);

  return {
    id: program.id,
    seed: program.seed,
    program,
    grammar,
    bounds: {
      min: [houseMinX, 0, houseMinZ],
      max: [houseMaxX, maxY, houseMaxZ],
      center,
      radius,
    },
    shells,
    glassPanes,
    instances,
    floors: compiledFloors,
    terraces: [],
    lights,
    budget: matcher.getBudgetLedger(),
    siteHint: {
      garageCenterX: garCenterX,
      garageFrontZ: lowerZFront,
      garageWidth: garZoneW,
      porchCenterX: entryCenterX,
      porchFrontZ,
      houseMinX,
      houseMaxX,
      houseMinZ,
      houseMaxZ,
    },
    stats: {
      shellTriangles,
      glassTriangles,
      instanceCount: instances.length,
      uniqueCatalogAssets: uniqueAssets.size,
      floorCount: 2,
      roomCount: allRooms.length,
      windowCount,
      balconyCount: 0,
      terraceCount: 0,
      isSymmetric: false,
      compositionLabel: `1970s Bi-Level (${use1Car ? '1-car' : '2-car'} ${garageOnRight ? 'R' : 'L'} Tuck-Under)`,
      materialPaletteName,
      subStyleName,
      appliedArticulation: 'none',
    },
  };
}
