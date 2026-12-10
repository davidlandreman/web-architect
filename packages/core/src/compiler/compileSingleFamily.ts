import { BuildingPaletteMatcher } from '../catalog/matcher.js';
import { compileBiLevelBuilding } from './compileBiLevel.js';
import { compileHeritageSFRBuilding } from './compileHeritageSFR.js';
import { compileVictorianSFRBuilding } from './compileVictorianSFR.js';
import { MeshBuilder, makeTransformMatrix, rotationYFromOutwardNormal } from '../geometry/meshBuilder.js';
import {
  edgeLength2D,
  edgeOutwardNormalXZ,
  polygonBounds2D,
} from '../math/polygon.js';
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
 * Watertight Multi-Volume Single-Family Residential Compiler:
 * Builds realistic detached single-family homes (1990s Suburban Colonial, Neo-Eclectic
 * Cross-Gable, 1-Story Ranch, and future Craftsman/Farmhouse/Split-Level eras) with:
 * - Raised house crawlspace foundation (+0.55m) + grade-level attached garage slab (+0.08m)
 * - Side-gable, cross-gable (nested intersecting valleys), or hip pitched roofs with boxed eaves & rakes
 * - Covered front entry porch (full shed or pedimented gable portico) with columns, railings & steps
 * - Front brick/stone wainscot + subtle 3D clapboard horizontal siding relief + white corner trim boards
 * - Shuttered windows, Palladian foyer centerpiece, sectional garage doors, coach lanterns, gable vents
 * - Exterior fireplace chimney chase, rear wooden backyard deck with sliding patio door & interior rooms
 */
export function compileSingleFamilyBuilding(
  program: BuildingProgram,
  grammar: StyleGrammar,
  catalog: readonly CatalogAssetManifest[]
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

  // Resolve Single-Family configuration defaults
  const sf: SingleFamilyConfig = grammar.massing.singleFamily ?? {
    garage: {
      enabled: true,
      side: 'auto',
      bays: '2_car',
      projectionDepth: 2.3,
      width: 6.3,
      depth: 6.7,
      bonusRoomAbove: false,
      roofType: 'front_gable',
    },
    porch: {
      enabled: true,
      style: 'full_shed',
      depth: 2.0,
      railings: true,
    },
    frontGableWing: {
      enabled: false,
      width: 4.3,
      projectionDepth: 1.25,
      stories: 2,
    },
    rearDeck: true,
    frontWainscotHeight: 1.05,
    horizontalSidingRelief: true,
    cornerBoards: true,
    palladianFoyerWindow: false,
  };

  if (sf.massingStyle === 'bilevel') {
    return compileBiLevelBuilding(program, grammar, catalog, sf);
  }
  if (sf.massingStyle === 'victorian_turret') {
    return compileVictorianSFRBuilding(program, grammar, catalog, sf);
  }
  if (
    sf.massingStyle === 'foursquare' ||
    sf.massingStyle === 'craftsman_bungalow' ||
    sf.massingStyle === 'second_empire_house'
  ) {
    return compileHeritageSFRBuilding(program, grammar, catalog, sf, sf.massingStyle);
  }

  // Mesh Builders by architectural shell material role
  const extWallB = new MeshBuilder(); // Painted horizontal siding / main house exterior
  const baseWallB = new MeshBuilder(); // Brick / stone foundation & front wainscot
  const intWallB = new MeshBuilder();
  const floorSlabB = new MeshBuilder();
  const ceilingB = new MeshBuilder();
  const roofB = new MeshBuilder(); // Architectural roof shingles
  const trimB = new MeshBuilder(); // Crisp white fascia, soffit, rakes, corner boards, porch trim
  const balcSlabB = new MeshBuilder(); // Concrete porch & entry steps
  const deckB = new MeshBuilder(); // Rear wooden backyard deck
  const stairB = new MeshBuilder();
  const metalB = new MeshBuilder(); // Dark gutters, garage threshold, chimney cap, hardware
  const litRoomB = new MeshBuilder();
  const glassB = new MeshBuilder();

  const instances: CatalogPlacement[] = [];
  const lights: RoomLightAnchor[] = [];
  const compiledFloors: CompiledFloorInfo[] = [];

  // Harmonize catalog asset colors subtly toward active suburban trim / metal / roof palette
  const harmonizeAssetColor = (asset: CatalogAssetManifest): RGBTuple | undefined => {
    const def = asset.defaultColor;
    if (!def) return undefined;
    const lum = 0.299 * def[0] + 0.587 * def[1] + 0.114 * def[2];
    if (asset.category === 'sconce') {
      return blendRgb(def, activePalette.metal, 0.5);
    }
    if (
      asset.category === 'window' ||
      asset.category === 'porch_column' ||
      asset.category === 'gable_vent' ||
      asset.category === 'garage_door'
    ) {
      return blendRgb(def, activePalette.trim, 0.55);
    }
    if (asset.category === 'door') {
      if (lum > 0.65) return blendRgb(def, activePalette.trim, 0.4);
      return blendRgb(def, activePalette.metal, 0.25);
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

  // Resolve 1990s Suburban Catalog Assets
  const frontDoorAsset = matcher.resolve(
    'door_base',
    grammar.zones.base.doorQuery ?? {
      category: 'door',
      requiredTags: ['suburban_1990s'],
      preferredTags: ['single_family', 'entrance', 'colonial'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', mandatory: true, maxRemainingShare: 0.35 }
  );

  const patioDoorAsset = matcher.resolve(
    'door_patio',
    {
      category: 'door',
      requiredTags: ['patio_door'],
      preferredTags: ['suburban_1990s', 'single_family', 'sliding'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'secondary', maxRemainingShare: 0.2 }
  );

  const doubleGarageAsset = matcher.resolve(
    'garage_double',
    {
      category: 'garage_door',
      requiredTags: ['double_garage'],
      preferredTags: ['suburban_1990s', 'single_family', 'colonial'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', mandatory: true, maxRemainingShare: 0.32 }
  );

  const singleGarageAsset = matcher.resolve(
    'garage_single',
    {
      category: 'garage_door',
      requiredTags: ['single_garage'],
      preferredTags: ['suburban_1990s', 'single_family', 'colonial'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', maxRemainingShare: 0.22 }
  );

  const primaryWinAsset = matcher.resolve(
    'win_sub_primary',
    grammar.zones.shaft.windowQuery ?? {
      category: 'window',
      requiredTags: ['suburban_1990s', 'shuttered'],
      preferredTags: ['single_family', 'colonial', 'double_hung'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange, targetWidth: 1.0, targetHeight: 1.52 },
    { role: 'primary', mandatory: true, maxRemainingShare: 0.28 }
  );

  const pairedWinAsset = matcher.resolve(
    'win_sub_paired',
    {
      category: 'window',
      requiredTags: ['suburban_1990s', 'paired'],
      preferredTags: ['single_family', 'shuttered', 'colonial'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange, targetWidth: 1.95, targetHeight: 1.54 },
    { role: 'primary', maxRemainingShare: 0.22 }
  );

  const bayWinAsset = matcher.resolve(
    'win_sub_bay',
    {
      category: 'window',
      requiredTags: ['suburban_1990s', 'bay_window'],
      preferredTags: ['single_family', 'ranch', 'colonial'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'centerpiece', maxRemainingShare: 0.28 }
  );

  const palladianWinAsset = sf.palladianFoyerWindow
    ? matcher.resolve(
        'win_sub_palladian',
        {
          category: 'window',
          requiredTags: ['suburban_1990s', 'palladian'],
          preferredTags: ['single_family', 'foyer', 'neo_eclectic'],
        },
        { occupancy: 'single_family', eraRange: grammar.eraRange },
        { role: 'centerpiece', maxRemainingShare: 0.3 }
      )
    : null;

  const porchColAsset = matcher.resolve(
    'porch_col',
    {
      category: 'porch_column',
      requiredTags: ['suburban_1990s'],
      preferredTags: ['single_family', 'colonial', 'porch'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', maxRemainingShare: 0.18 }
  );

  const gableVentAsset = matcher.resolve(
    'gable_vent',
    {
      category: 'gable_vent',
      requiredTags: ['suburban_1990s'],
      preferredTags: ['single_family', 'colonial', 'louver'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'secondary', maxRemainingShare: 0.15 }
  );

  const coachSconceAsset = matcher.resolve(
    'sconce_coach',
    {
      category: 'sconce',
      requiredTags: ['suburban_1990s'],
      preferredTags: ['single_family', 'coach_lantern', 'garage'],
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

  const curtainsAsset = matcher.resolveByTags(
    'interior_curtains',
    'interior_curtains',
    ['historical'],
    grammar,
    'residential',
    undefined,
    undefined,
    { role: 'utility', maxRemainingShare: 0.15 }
  );

  const lightFixtureAsset = matcher.resolveByTags(
    'interior_light',
    'interior_light',
    ['historical'],
    grammar,
    'residential',
    undefined,
    undefined,
    { role: 'utility', maxRemainingShare: 0.15 }
  );

  // =========================================================================
  // 2. COMPUTE MULTI-VOLUME SUBURBAN MASSING DIMENSIONS
  // =========================================================================
  const fpBounds = polygonBounds2D(program.footprint.outer);
  const stories = Math.max(1, Math.min(2, program.totalFloors));
  const foundationH = Math.max(0.45, grammar.massing.raisedBaseHeight || 0.56);
  const floor0H = Math.min(3.15, Math.max(2.65, grammar.zones.base.floorHeight));
  const floor1H = Math.min(2.95, Math.max(2.55, grammar.zones.shaft.floorHeight));
  const wallT = Math.min(0.32, Math.max(0.22, grammar.zones.base.wallThickness));

  const garCfg = sf.garage;
  const hasGarage = garCfg?.enabled ?? true;
  const garageSideRoll =
    program.garageSideOverride && program.garageSideOverride !== 'auto'
      ? program.garageSideOverride
      : garCfg?.side && garCfg.side !== 'auto'
        ? garCfg.side
        : rng.chance(0.5)
          ? 'right'
          : 'left';
  const garageOnRight = garageSideRoll === 'right';

  // Choose garage bays: allow 3-car on wide high-wealth homes!
  const effectiveBays: '1_car' | '2_car' | '3_car' =
    garCfg?.bays === '3_car' || (wealth >= 0.86 && fpBounds.width >= 17.5 && garCfg?.bays === '2_car')
      ? '3_car'
      : garCfg?.bays ?? '2_car';

  const garageW = hasGarage
    ? effectiveBays === '3_car'
      ? 9.0
      : effectiveBays === '1_car'
        ? 3.85
        : Math.max(6.1, Math.min(6.7, garCfg?.width ?? 6.35))
    : 0;
  const garageD = hasGarage ? Math.max(6.2, Math.min(7.8, garCfg?.depth ?? 6.8)) : 0;
  const garageProj = hasGarage ? Math.max(0.6, Math.min(3.2, garCfg?.projectionDepth ?? 2.35)) : 0;

  const totalW = Math.max(hasGarage ? garageW + 7.2 : 10.5, Math.min(21.5, fpBounds.width));
  const mainD = Math.max(8.2, Math.min(11.4, fpBounds.depth));
  const overlapX = hasGarage ? 0.35 : 0;
  const mainW = hasGarage ? totalW - garageW + overlapX : totalW;

  let mainX0: number;
  let mainX1: number;
  let garX0 = 0;
  let garX1 = 0;

  if (hasGarage) {
    if (garageOnRight) {
      mainX0 = -totalW * 0.5;
      mainX1 = mainX0 + mainW;
      garX0 = mainX1 - overlapX;
      garX1 = garX0 + garageW;
    } else {
      garX0 = -totalW * 0.5;
      garX1 = garX0 + garageW;
      mainX0 = garX1 - overlapX;
      mainX1 = mainX0 + mainW;
    }
  } else {
    mainX0 = -mainW * 0.5;
    mainX1 = mainW * 0.5;
  }

  const mainZ0 = -mainD * 0.5; // Rear backyard wall
  const mainZ1 = mainD * 0.5; // Front main wall
  const garZ1 = mainZ1 + garageProj;
  const garZ0 = Math.max(mainZ0 + 0.3, garZ1 - garageD);

  // Optional projecting front living-room gable wing (on the side of `main` opposite the garage!)
  const wingCfg = sf.frontGableWing;
  const hasFrontWing = Boolean(wingCfg?.enabled && mainW >= 8.0);
  const wingW = hasFrontWing ? Math.min(wingCfg!.width, mainW * 0.48) : 0;
  const wingProj = hasFrontWing ? Math.min(2.2, Math.max(0.85, wingCfg!.projectionDepth)) : 0;
  const wingStories = hasFrontWing ? Math.min(stories, wingCfg!.stories) : 0;
  const wingX0 = garageOnRight ? mainX0 : mainX1 - wingW;
  const wingX1 = wingX0 + wingW;
  const wingZ1 = mainZ1 + wingProj;

  // Exposed front facade segment between front wing (if any) and garage
  const foyerX0 = hasFrontWing ? (garageOnRight ? wingX1 : mainX0) : mainX0;
  const foyerX1 = hasFrontWing ? (garageOnRight ? mainX1 : wingX0) : mainX1;
  const foyerW = foyerX1 - foyerX0;

  const mainEaveY = foundationH + floor0H + (stories >= 2 ? floor1H : 0);
  const garFloorY = 0.08;
  const garHasBonus = Boolean(hasGarage && stories >= 2 && garCfg?.bonusRoomAbove);
  const garEaveY = garHasBonus ? mainEaveY - 0.18 : garFloorY + 3.05;

  const pitchDeg = Math.max(22, Math.min(38, grammar.massing.roofPitchDeg || 30));
  const overhang = Math.max(0.32, Math.min(0.6, grammar.massing.eaveOverhang || 0.45));
  const roofChoice = program.roofType ?? grammar.massing.defaultRoofType;
  const useHipMainRoof = roofChoice === 'hip';

  // =========================================================================
  // 3. GEOMETRY HELPER: SIDED WALL SEGMENT + WAINSCOT + OPENINGS + GLASS
  // =========================================================================
  let windowCount = 0;

  const addGlassRectOnFace = (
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

  /**
   * Build an exterior wall segment from `a -> b` (outward normal to right of a->b in XZ)
   * with optional front brick wainscot split, 3D horizontal clapboard siding shadow strips,
   * and clean punched window/door openings.
   */
  const buildResidentialWall = (
    a: Vec2,
    b: Vec2,
    y0: number,
    y1: number,
    thickness: number,
    openings: readonly WallOpeningRect[],
    opts: {
      wainscotTopY?: number;
      sidingRelief?: boolean;
      useBrickAll?: boolean;
    } = {}
  ) => {
    const len = edgeLength2D(a, b);
    if (len < 0.05 || y1 <= y0 + 0.02) return;
    const nOut = edgeOutwardNormalXZ(a, b);
    const nIn: Vec2 = [-nOut[0], -nOut[1]];
    const innerA: Vec2 = [a[0] + nIn[0] * thickness, a[1] + nIn[1] * thickness];
    const innerB: Vec2 = [b[0] + nIn[0] * thickness, b[1] + nIn[1] * thickness];

    const wainscotTop = opts.wainscotTopY ?? 0;
    const hasSplitWainscot = !opts.useBrickAll && wainscotTop > y0 + 0.15 && wainscotTop < y1 - 0.15;

    if (hasSplitWainscot) {
      // Lower masonry wainscot band [y0 .. wainscotTop] (openings are LOCAL offsets from band bottom!)
      const lowerOps: WallOpeningRect[] = [];
      const upperOps: WallOpeningRect[] = [];
      const lowerH = wainscotTop - y0;
      const upperH = y1 - wainscotTop;
      for (const op of openings) {
        if (op.v0 < wainscotTop && op.v1 > y0) {
          lowerOps.push({
            u0: op.u0,
            u1: op.u1,
            v0: Math.max(0, op.v0 - y0),
            v1: Math.min(lowerH, op.v1 - y0),
          });
        }
        if (op.v1 > wainscotTop && op.v0 < y1) {
          upperOps.push({
            u0: op.u0,
            u1: op.u1,
            v0: Math.max(0, op.v0 - wainscotTop),
            v1: Math.min(upperH, op.v1 - wainscotTop),
          });
        }
      }
      baseWallB.addThickWallWithOpenings(a, b, innerA, innerB, y0, wainscotTop, lowerOps);
      extWallB.addThickWallWithOpenings(a, b, innerA, innerB, wainscotTop, y1, upperOps);

      // Beveled limestone water-table sill ledge along top of brick wainscot (skipping openings!)
      const dx = (b[0] - a[0]) / len;
      const dz = (b[1] - a[1]) / len;
      const blocked = lowerOps
        .filter((op) => op.v1 >= lowerH - 0.02)
        .sort((p, q) => p.u0 - q.u0);
      let cursor = 0;
      const spans: [number, number][] = [];
      for (const op of blocked) {
        if (op.u0 - cursor > 0.12) spans.push([cursor, op.u0]);
        cursor = Math.max(cursor, op.u1);
      }
      if (len - cursor > 0.12) spans.push([cursor, len]);
      for (const [s0, s1] of spans) {
        const p0: Vec2 = [a[0] + dx * s0, a[1] + dz * s0];
        const p1: Vec2 = [a[0] + dx * s1, a[1] + dz * s1];
        const p2: Vec2 = [p1[0] + nOut[0] * 0.055, p1[1] + nOut[1] * 0.055];
        const p3: Vec2 = [p0[0] + nOut[0] * 0.055, p0[1] + nOut[1] * 0.055];
        trimB.addPolygonSlab([p0, p3, p2, p1], wainscotTop - 0.04, wainscotTop + 0.035);
      }
    } else {
      const bandH = y1 - y0;
      const localOps: WallOpeningRect[] = openings
        .filter((op) => op.v1 > y0 && op.v0 < y1)
        .map((op) => ({
          u0: op.u0,
          u1: op.u1,
          v0: Math.max(0, op.v0 - y0),
          v1: Math.min(bandH, op.v1 - y0),
        }));
      const targetB = opts.useBrickAll ? baseWallB : extWallB;
      targetB.addThickWallWithOpenings(a, b, innerA, innerB, y0, y1, localOps);
    }

    // Subtle 3D Horizontal Clapboard Siding Shadow Courses (on painted siding zones!)
    if (opts.sidingRelief && !opts.useBrickAll) {
      const startY = hasSplitWainscot ? wainscotTop + 0.18 : y0 + 0.18;
      const courseH = 0.28;
      const dx = (b[0] - a[0]) / len;
      const dz = (b[1] - a[1]) / len;
      const lapProj = 0.016;
      const lapThick = 0.036;
      for (let cy = startY; cy < y1 - 0.16; cy += courseH) {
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
            extWallB.addPolygonSlab([p0, p3, p2, p1], cy, cy + lapThick);
          }
          u = Math.max(u, op.u1 + 0.06);
        }
        if (len - 0.08 - u > 0.22) {
          const p0: Vec2 = [a[0] + dx * u, a[1] + dz * u];
          const p1: Vec2 = [a[0] + dx * (len - 0.08), a[1] + dz * (len - 0.08)];
          const p2: Vec2 = [p1[0] + nOut[0] * lapProj, p1[1] + nOut[1] * lapProj];
          const p3: Vec2 = [p0[0] + nOut[0] * lapProj, p0[1] + nOut[1] * lapProj];
          extWallB.addPolygonSlab([p0, p3, p2, p1], cy, cy + lapThick);
        }
      }
    }
  };

  /** Add crisp white vertical corner trim boards at a convex exterior corner `(cx, cz)`. */
  const addCornerBoard = (cx: number, cz: number, y0: number, y1: number) => {
    if (!sf.cornerBoards) return;
    trimB.addBeveledBox(cx, (y0 + y1) * 0.5, cz, 0.15, y1 - y0, 0.15, 0.012);
  };

  /**
   * Build a watertight pitched gable roof over rectangle `[x0, x1] × [z0, z1]` at `baseY`.
   * - `ridgeAxis: 'x'` = side-gable (ridge parallel to street, gables on left & right)
   * - `ridgeAxis: 'z'` = front-gable (ridge perpendicular to street, gable facing front `+Z`!)
   * - `extendBack` extends the rear roof slopes backward into an adjoining main roof for a clean watertight valley!
   */
  const addGableRoofBox = (
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    baseY: number,
    roofPitchDeg: number,
    eaveOh: number,
    ridgeAxis: 'x' | 'z',
    opts: {
      extendBack?: number;
      capBackGable?: boolean;
      capFrontGable?: boolean;
      placeFrontGableVent?: boolean;
      useTrimGableFace?: boolean;
    } = {}
  ): number => {
    const tanP = Math.tan((roofPitchDeg * Math.PI) / 180);
    const roofThick = 0.14;
    const rakeW = 0.11;
    const fasciaH = 0.19;
    const extendBack = opts.extendBack ?? 0;

    const addSlopedRoofQuad = (
      builder: MeshBuilder,
      p0: Vec3,
      p1: Vec3,
      p2: Vec3,
      p3: Vec3,
      dy: number
    ) => {
      // Top surface (CCW looking down from +Y)
      builder.addQuad(p0, p1, p2, p3);
      // Underside soffit
      const b0: Vec3 = [p0[0], p0[1] - dy, p0[2]];
      const b1: Vec3 = [p1[0], p1[1] - dy, p1[2]];
      const b2: Vec3 = [p2[0], p2[1] - dy, p2[2]];
      const b3: Vec3 = [p3[0], p3[1] - dy, p3[2]];
      builder.addQuad(b3, b2, b1, b0);
      // 4 perimeter edge skirts
      builder.addQuad(b0, b1, p1, p0);
      builder.addQuad(b1, b2, p2, p1);
      builder.addQuad(b2, b3, p3, p2);
      builder.addQuad(b3, b0, p0, p3);
    };

    if (ridgeAxis === 'x') {
      const halfSpan = (z1 - z0) * 0.5;
      const ridgeH = Math.min(3.4, halfSpan * tanP);
      const effTan = ridgeH / Math.max(0.5, halfSpan);
      const zMid = (z0 + z1) * 0.5;
      const peakY = baseY + ridgeH;
      const eaveDrop = eaveOh * effTan;
      const eaveY = baseY - eaveDrop;
      const rx0 = x0 - eaveOh;
      const rx1 = x1 + eaveOh;
      const rz0 = z0 - eaveOh;
      const rz1 = z1 + eaveOh;

      // Front slope (+Z): ridge -> front eave
      addSlopedRoofQuad(
        roofB,
        [rx0, peakY + roofThick, zMid],
        [rx0, eaveY + roofThick, rz1],
        [rx1, eaveY + roofThick, rz1],
        [rx1, peakY + roofThick, zMid],
        roofThick
      );
      // Rear slope (-Z): back eave -> ridge
      addSlopedRoofQuad(
        roofB,
        [rx0, eaveY + roofThick, rz0],
        [rx0, peakY + roofThick, zMid],
        [rx1, peakY + roofThick, zMid],
        [rx1, eaveY + roofThick, rz0],
        roofThick
      );

      // Crisp horizontal white fascia boards along front & rear eaves
      trimB.addBox(rx0, eaveY - 0.04, rz1 - 0.04, rx1, eaveY + fasciaH, rz1 + 0.04);
      trimB.addBox(rx0, eaveY - 0.04, rz0 - 0.04, rx1, eaveY + fasciaH, rz0 + 0.04);
      // Boxed soffits closing eave overhangs cleanly to wall faces
      trimB.addBox(rx0, eaveY - 0.04, z1 - 0.04, rx1, eaveY + 0.03, rz1);
      trimB.addBox(rx0, eaveY - 0.04, rz0, rx1, eaveY + 0.03, z0 + 0.04);

      // Sloped white rake trim boards on left & right gable ends
      for (const gx of [rx0 + rakeW * 0.5, rx1 - rakeW * 0.5]) {
        const r0 = gx - rakeW * 0.5;
        const r1 = gx + rakeW * 0.5;
        addSlopedRoofQuad(
          trimB,
          [r0, peakY + 0.02, zMid],
          [r0, eaveY + 0.02, rz1 + 0.02],
          [r1, eaveY + 0.02, rz1 + 0.02],
          [r1, peakY + 0.02, zMid],
          0.16
        );
        addSlopedRoofQuad(
          trimB,
          [r0, eaveY + 0.02, rz0 - 0.02],
          [r0, peakY + 0.02, zMid],
          [r1, peakY + 0.02, zMid],
          [r1, eaveY + 0.02, rz0 - 0.02],
          0.16
        );
      }

      // Solid triangular gable end walls at x0 (-X) and x1 (+X)
      const gTarget = opts.useTrimGableFace ? trimB : extWallB;
      // Left gable (outward -X)
      gTarget.addFlatTri([x0, baseY - 0.02, z0], [x0, baseY - 0.02, z1], [x0, peakY + 0.04, zMid]);
      gTarget.addFlatTri([x0 + wallT, baseY - 0.02, z1], [x0 + wallT, baseY - 0.02, z0], [x0 + wallT, peakY + 0.04, zMid]);
      // Right gable (outward +X)
      gTarget.addFlatTri([x1, baseY - 0.02, z1], [x1, baseY - 0.02, z0], [x1, peakY + 0.04, zMid]);
      gTarget.addFlatTri([x1 - wallT, baseY - 0.02, z0], [x1 - wallT, baseY - 0.02, z1], [x1 - wallT, peakY + 0.04, zMid]);

      // Decorative attic gable louver vents on exposed side gables!
      if (gableVentAsset && ridgeH >= 1.4) {
        const vy = baseY + ridgeH * 0.34;
        placeCatalogAsset(gableVentAsset, x0 - 0.01, vy, zMid, -1, 0, {
          floor: stories,
          role: 'gable_vent',
        });
        placeCatalogAsset(gableVentAsset, x1 + 0.01, vy, zMid, 1, 0, {
          floor: stories,
          role: 'gable_vent',
        });
      }

      // Ridge cap molding
      roofB.addBox(rx0 - 0.02, peakY + roofThick - 0.02, zMid - 0.12, rx1 + 0.02, peakY + roofThick + 0.09, zMid + 0.12);
      return peakY + roofThick;
    } else {
      // ridgeAxis === 'z' -> Front-facing gable!
      const halfSpan = (x1 - x0) * 0.5;
      const ridgeH = Math.min(3.1, halfSpan * tanP);
      const effTan = ridgeH / Math.max(0.5, halfSpan);
      const xMid = (x0 + x1) * 0.5;
      const peakY = baseY + ridgeH;
      const eaveDrop = eaveOh * effTan;
      const eaveY = baseY - eaveDrop;
      const rx0 = x0 - eaveOh;
      const rx1 = x1 + eaveOh;
      const rz0 = z0 - extendBack;
      const rz1 = z1 + eaveOh;

      // Left slope (-X): ridge -> left eave
      addSlopedRoofQuad(
        roofB,
        [rx0, eaveY + roofThick, rz0],
        [rx0, eaveY + roofThick, rz1],
        [xMid, peakY + roofThick, rz1],
        [xMid, peakY + roofThick, rz0],
        roofThick
      );
      // Right slope (+X): ridge -> right eave
      addSlopedRoofQuad(
        roofB,
        [xMid, peakY + roofThick, rz0],
        [xMid, peakY + roofThick, rz1],
        [rx1, eaveY + roofThick, rz1],
        [rx1, eaveY + roofThick, rz0],
        roofThick
      );

      // Side horizontal white fascia & boxed soffits
      trimB.addBox(rx0 - 0.04, eaveY - 0.04, rz0, rx0 + 0.04, eaveY + fasciaH, rz1);
      trimB.addBox(rx1 - 0.04, eaveY - 0.04, rz0, rx1 + 0.04, eaveY + fasciaH, rz1);
      trimB.addBox(rx0, eaveY - 0.04, rz0, x0 + 0.04, eaveY + 0.03, rz1);
      trimB.addBox(x1 - 0.04, eaveY - 0.04, rz0, rx1, eaveY + 0.03, rz1);

      // Front sloped white rake trim boards + horizontal pent-return freeze band
      const fz0 = rz1 - rakeW;
      const fz1 = rz1 + 0.02;
      addSlopedRoofQuad(
        trimB,
        [rx0 - 0.02, eaveY + 0.02, fz0],
        [rx0 - 0.02, eaveY + 0.02, fz1],
        [xMid, peakY + 0.02, fz1],
        [xMid, peakY + 0.02, fz0],
        0.16
      );
      addSlopedRoofQuad(
        trimB,
        [xMid, peakY + 0.02, fz0],
        [xMid, peakY + 0.02, fz1],
        [rx1 + 0.02, eaveY + 0.02, fz1],
        [rx1 + 0.02, eaveY + 0.02, fz0],
        0.16
      );
      // Classic 1990s horizontal gable frieze belt board across bottom of front gable triangle
      trimB.addBox(x0 - 0.06, baseY - 0.14, z1 - 0.04, x1 + 0.06, baseY + 0.04, z1 + 0.08);

      // Front triangular gable face at z1 (+Z outward)
      const gTarget = opts.useTrimGableFace ? trimB : extWallB;
      if (opts.capFrontGable !== false) {
        gTarget.addFlatTri([x0, baseY - 0.02, z1], [x1, baseY - 0.02, z1], [xMid, peakY + 0.04, z1]);
        gTarget.addFlatTri([x1, baseY - 0.02, z1 - wallT], [x0, baseY - 0.02, z1 - wallT], [xMid, peakY + 0.04, z1 - wallT]);
      }
      if (opts.capBackGable) {
        gTarget.addFlatTri([x1, baseY - 0.02, z0], [x0, baseY - 0.02, z0], [xMid, peakY + 0.04, z0]);
        gTarget.addFlatTri([x0, baseY - 0.02, z0 + wallT], [x1, baseY - 0.02, z0 + wallT], [xMid, peakY + 0.04, z0 + wallT]);
        // Matching rear sloped white rake trim boards at rz0
        const bz0 = rz0 - 0.02;
        const bz1 = rz0 + rakeW;
        addSlopedRoofQuad(
          trimB,
          [rx0 - 0.02, eaveY + 0.02, bz0],
          [rx0 - 0.02, eaveY + 0.02, bz1],
          [xMid, peakY + 0.02, bz1],
          [xMid, peakY + 0.02, bz0],
          0.16
        );
        addSlopedRoofQuad(
          trimB,
          [xMid, peakY + 0.02, bz0],
          [xMid, peakY + 0.02, bz1],
          [rx1 + 0.02, eaveY + 0.02, bz1],
          [rx1 + 0.02, eaveY + 0.02, bz0],
          0.16
        );
      }

      // Decorative attic gable louver vent centered in the front gable triangle!
      if (opts.placeFrontGableVent && gableVentAsset && ridgeH >= 1.15) {
        const vy = baseY + ridgeH * 0.28;
        const s = Math.min(1.05, Math.max(0.72, (ridgeH * 0.45) / gableVentAsset.bounds.height));
        placeCatalogAsset(
          gableVentAsset,
          xMid,
          vy,
          z1 + 0.01,
          0,
          1,
          { floor: stories, role: 'gable_vent' },
          s,
          s,
          1
        );
      }

      // Ridge cap molding
      roofB.addBox(xMid - 0.12, peakY + roofThick - 0.02, rz0, xMid + 0.12, peakY + roofThick + 0.09, rz1 + 0.02);
      return peakY + roofThick;
    }
  };

  // =========================================================================
  // 4. MAIN LIVING HOUSE: FOUNDATION, FLOOR SLABS, EXTERIOR WALLS & WINDOWS
  // =========================================================================
  const mainRing: Vec2[] = [
    [mainX0, mainZ1], // Front-left
    [mainX1, mainZ1], // Front-right
    [mainX1, mainZ0], // Back-right
    [mainX0, mainZ0], // Back-left
  ];

  // Solid masonry crawlspace foundation plinth [0 .. foundationH]
  baseWallB.addPolygonSlab(mainRing, 0, foundationH);
  // Subtle foundation water-table trim cap around house base
  trimB.addBox(mainX0 - 0.04, foundationH - 0.06, mainZ0 - 0.04, mainX1 + 0.04, foundationH + 0.02, mainZ1 + 0.04);

  // Structural floor slabs & ceilings (8cm clearance below floorTop per zero-Z-fight invariant!)
  for (let f = 0; f < stories; f++) {
    const fY = foundationH + (f === 0 ? 0 : floor0H);
    const fH = f === 0 ? floor0H : floor1H;
    const fTop = fY + fH;
    const insetRing: Vec2[] = [
      [mainX0 + 0.05, mainZ1 - 0.05],
      [mainX1 - 0.05, mainZ1 - 0.05],
      [mainX1 - 0.05, mainZ0 + 0.05],
      [mainX0 + 0.05, mainZ0 + 0.05],
    ];
    floorSlabB.addPolygonSlab(insetRing, fY, fY + 0.18);
    ceilingB.addPolygonSlab(insetRing, fTop - 0.18, fTop - 0.08);
  }

  // Front entry door position (centered in the foyer/porch zone!)
  const doorW = Math.min(1.95, Math.max(1.65, frontDoorAsset?.bounds.width ?? 1.85));
  const doorH = Math.min(2.42, Math.max(2.15, frontDoorAsset?.bounds.height ?? 2.32));
  const porchCenterX =
    hasFrontWing
      ? (foyerX0 + foyerX1) * 0.5
      : garageOnRight
        ? mainX0 + mainW * 0.55
        : mainX0 + mainW * 0.45;

  // Build Main House Ground-Floor Walls (Front, Back, Left, Right)
  const f0Y0 = foundationH;
  const f0Y1 = foundationH + floor0H;
  const f1Y0 = f0Y1;
  const f1Y1 = f1Y0 + floor1H;
  const wainscotAbsY = sf.frontWainscotHeight > 0.05 ? foundationH + sf.frontWainscotHeight : 0;

  // --- A. Main House Front Wall (+Z at mainZ1) ---
  // Note: If hasFrontWing, skip the portion behind the projecting front gable wing so interior flows openly!
  const frontWallSegX0 = hasFrontWing && garageOnRight ? wingX1 : mainX0;
  const frontWallSegX1 = hasFrontWing && !garageOnRight ? wingX0 : mainX1;
  const frontSegLen = frontWallSegX1 - frontWallSegX0;

  {
    const a: Vec2 = [frontWallSegX0, mainZ1];
    const b: Vec2 = [frontWallSegX1, mainZ1];
    const ops0: WallOpeningRect[] = [];
    const doorU = Math.max(doorW * 0.5 + 0.45, Math.min(frontSegLen - doorW * 0.5 - 0.45, porchCenterX - frontWallSegX0));
    const du0 = doorU - doorW * 0.5;
    const du1 = doorU + doorW * 0.5;
    ops0.push({ u0: du0, u1: du1, v0: f0Y0, v1: f0Y0 + doorH });

    if (frontDoorAsset) {
      placeCatalogAsset(
        frontDoorAsset,
        frontWallSegX0 + doorU,
        f0Y0,
        mainZ1,
        0,
        1,
        { floor: 0, role: 'entrance_door', edgeIndex: 0 },
        doorW / frontDoorAsset.bounds.width,
        doorH / frontDoorAsset.bounds.height,
        1
      );
    }
    addGlassRectOnFace(a, b, du0 + 0.14, du1 - 0.14, f0Y0 + 0.65, f0Y0 + doorH - 0.12, wallT * 0.55);

    // Coach lanterns flanking the front entry door!
    if (coachSconceAsset) {
      for (const sx of [du0 - 0.28, du1 + 0.28]) {
        if (sx > 0.25 && sx < frontSegLen - 0.25) {
          placeCatalogAsset(coachSconceAsset, frontWallSegX0 + sx, f0Y0 + 1.55, mainZ1 + 0.01, 0, 1, {
            floor: 0,
            role: 'sconce',
          });
        }
      }
    }

    // Add front living-room window(s) beside the front door if there is ample room on the main front!
    const leftSpace = du0 - 0.35;
    const rightSpace = frontSegLen - du1 - 0.35;
    const sill0 = f0Y0 + 0.72;
    const addFrontMainWin = (cxU: number, availW: number, preferBay: boolean) => {
      const useBay = preferBay && bayWinAsset && availW >= 2.85;
      const usePaired = !useBay && pairedWinAsset && availW >= 2.55;
      const asset = useBay ? bayWinAsset : usePaired ? pairedWinAsset : primaryWinAsset;
      if (!asset) return;
      const w = asset.bounds.width;
      const h = Math.min(floor0H - 0.95, asset.bounds.height);
      const u0 = cxU - w * 0.5;
      const u1 = cxU + w * 0.5;
      ops0.push({ u0, u1, v0: sill0, v1: sill0 + h });
      placeCatalogAsset(
        asset,
        frontWallSegX0 + cxU,
        sill0,
        mainZ1,
        0,
        1,
        { floor: 0, role: useBay ? 'bay_window' : 'window', edgeIndex: 0 },
        1,
        h / asset.bounds.height,
        1
      );
      addGlassRectOnFace(a, b, u0 + 0.06, u1 - 0.06, sill0 + 0.06, sill0 + h - 0.06, wallT * 0.52);
      if (blindsAsset && rng.chance(0.6)) {
        placeCatalogAsset(
          blindsAsset,
          frontWallSegX0 + cxU,
          sill0 + 0.05,
          mainZ1 - wallT - 0.04,
          0,
          1,
          { floor: 0, role: 'interior_blinds' },
          (w * 0.9) / blindsAsset.bounds.width,
          (h * 0.9) / blindsAsset.bounds.height,
          1
        );
      }
      windowCount++;
    };

    if (leftSpace >= 1.75) {
      addFrontMainWin(leftSpace * 0.5 + 0.15, leftSpace, stories === 1 || !hasFrontWing);
    }
    if (rightSpace >= 1.75) {
      addFrontMainWin(du1 + 0.2 + rightSpace * 0.5, rightSpace, stories === 1 && leftSpace < 2.8);
    }

    buildResidentialWall(a, b, f0Y0, f0Y1, wallT, ops0, {
      wainscotTopY: wainscotAbsY,
      sidingRelief: sf.horizontalSidingRelief,
      useBrickAll: sf.frontWainscotHeight >= floor0H - 0.1,
    });

    // 2nd Floor Front Wall on `frontWallSeg`
    if (stories >= 2) {
      const ops1: WallOpeningRect[] = [];
      const sill1 = f1Y0 + 0.68;

      if (palladianWinAsset && sf.palladianFoyerWindow && frontSegLen >= 2.8) {
        // Iconic 1990s Palladian Arched Foyer Centerpiece directly over the front entry door!
        const pw = Math.min(frontSegLen - 0.8, palladianWinAsset.bounds.width);
        const ph = Math.min(floor1H - 0.55, palladianWinAsset.bounds.height);
        const u0 = doorU - pw * 0.5;
        const u1 = doorU + pw * 0.5;
        const pSill = f1Y0 + Math.max(0.42, floor1H - ph - 0.16);
        ops1.push({ u0, u1, v0: pSill, v1: pSill + ph });
        placeCatalogAsset(
          palladianWinAsset,
          frontWallSegX0 + doorU,
          pSill,
          mainZ1,
          0,
          1,
          { floor: 1, role: 'palladian_foyer_window', edgeIndex: 0 },
          pw / palladianWinAsset.bounds.width,
          ph / palladianWinAsset.bounds.height,
          1
        );
        addGlassRectOnFace(a, b, u0 + 0.08, u1 - 0.08, pSill + 0.08, pSill + ph - 0.12, wallT * 0.52);
        windowCount++;

        // Flanking upper bedroom windows if the main front is wide enough
        for (const sideSpace of [
          { avail: u0 - 0.3, cx: (u0 - 0.15) * 0.5 },
          { avail: frontSegLen - u1 - 0.3, cx: u1 + (frontSegLen - u1 + 0.15) * 0.5 },
        ]) {
          if (sideSpace.avail >= 1.85 && primaryWinAsset) {
            const ww = primaryWinAsset.bounds.width;
            const wh = Math.min(floor1H - 0.9, primaryWinAsset.bounds.height);
            ops1.push({ u0: sideSpace.cx - ww * 0.5, u1: sideSpace.cx + ww * 0.5, v0: sill1, v1: sill1 + wh });
            placeCatalogAsset(primaryWinAsset, frontWallSegX0 + sideSpace.cx, sill1, mainZ1, 0, 1, {
              floor: 1,
              role: 'window',
              edgeIndex: 0,
            });
            addGlassRectOnFace(
              a,
              b,
              sideSpace.cx - ww * 0.46,
              sideSpace.cx + ww * 0.46,
              sill1 + 0.05,
              sill1 + wh - 0.05,
              wallT * 0.52
            );
            windowCount++;
          }
        }
      } else if (primaryWinAsset) {
        // Classic symmetrical 1990s Colonial upper-floor shuttered window rhythm!
        const winCount = Math.max(2, Math.min(4, Math.round(frontSegLen / 2.75)));
        const ww = primaryWinAsset.bounds.width;
        const wh = Math.min(floor1H - 0.9, primaryWinAsset.bounds.height);
        for (let i = 0; i < winCount; i++) {
          const cxU = ((i + 0.5) / winCount) * frontSegLen;
          ops1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: sill1, v1: sill1 + wh });
          placeCatalogAsset(primaryWinAsset, frontWallSegX0 + cxU, sill1, mainZ1, 0, 1, {
            floor: 1,
            role: 'window',
            edgeIndex: 0,
          });
          addGlassRectOnFace(a, b, cxU - ww * 0.46, cxU + ww * 0.46, sill1 + 0.05, sill1 + wh - 0.05, wallT * 0.52);
          if (curtainsAsset && rng.chance(0.45)) {
            placeCatalogAsset(
              curtainsAsset,
              frontWallSegX0 + cxU,
              sill1,
              mainZ1 - wallT - 0.05,
              0,
              1,
              { floor: 1, role: 'interior_curtains' },
              (ww * 0.95) / curtainsAsset.bounds.width,
              (wh * 0.92) / curtainsAsset.bounds.height,
              1
            );
          }
          windowCount++;
        }
      }

      buildResidentialWall(a, b, f1Y0, f1Y1, wallT, ops1, {
        sidingRelief: sf.horizontalSidingRelief,
      });
    }
  }

  // --- B. Main House Rear Wall (-Z at mainZ0, facing backyard!) ---
  {
    const a: Vec2 = [mainX1, mainZ0];
    const b: Vec2 = [mainX0, mainZ0];
    const len = mainW;
    const ops0: WallOpeningRect[] = [];
    const ops1: WallOpeningRect[] = [];

    // Ground floor: sliding glass patio door opening onto rear deck + kitchen/family windows!
    const patioU = len * 0.5;
    if (sf.rearDeck && patioDoorAsset) {
      const pw = patioDoorAsset.bounds.width;
      const ph = Math.min(floor0H - 0.45, patioDoorAsset.bounds.height);
      ops0.push({ u0: patioU - pw * 0.5, u1: patioU + pw * 0.5, v0: f0Y0, v1: f0Y0 + ph });
      placeCatalogAsset(
        patioDoorAsset,
        mainX1 - patioU,
        f0Y0,
        mainZ0,
        0,
        -1,
        { floor: 0, role: 'patio_door', edgeIndex: 2 },
        1,
        ph / patioDoorAsset.bounds.height,
        1
      );
      addGlassRectOnFace(a, b, patioU - pw * 0.46, patioU + pw * 0.46, f0Y0 + 0.08, f0Y0 + ph - 0.08, wallT * 0.52);
      windowCount++;
    }

    if (primaryWinAsset) {
      const ww = primaryWinAsset.bounds.width;
      const wh = Math.min(floor0H - 0.95, primaryWinAsset.bounds.height);
      for (const uFrac of [0.18, 0.82]) {
        const cxU = len * uFrac;
        if (Math.abs(cxU - patioU) < 1.8) continue;
        ops0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.78, v1: f0Y0 + 0.78 + wh });
        placeCatalogAsset(primaryWinAsset, mainX1 - cxU, f0Y0 + 0.78, mainZ0, 0, -1, {
          floor: 0,
          role: 'window',
          edgeIndex: 2,
        });
        addGlassRectOnFace(a, b, cxU - ww * 0.46, cxU + ww * 0.46, f0Y0 + 0.82, f0Y0 + 0.74 + wh, wallT * 0.52);
        windowCount++;
      }

      if (stories >= 2) {
        const backCount = Math.max(2, Math.min(4, Math.round(len / 3.1)));
        const wh1 = Math.min(floor1H - 0.9, primaryWinAsset.bounds.height);
        for (let i = 0; i < backCount; i++) {
          const cxU = ((i + 0.5) / backCount) * len;
          ops1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.68, v1: f1Y0 + 0.68 + wh1 });
          placeCatalogAsset(primaryWinAsset, mainX1 - cxU, f1Y0 + 0.68, mainZ0, 0, -1, {
            floor: 1,
            role: 'window',
            edgeIndex: 2,
          });
          addGlassRectOnFace(a, b, cxU - ww * 0.46, cxU + ww * 0.46, f1Y0 + 0.72, f1Y0 + 0.64 + wh1, wallT * 0.52);
          windowCount++;
        }
      }
    }

    buildResidentialWall(a, b, f0Y0, f0Y1, wallT, ops0, { sidingRelief: sf.horizontalSidingRelief });
    if (stories >= 2) {
      buildResidentialWall(a, b, f1Y0, f1Y1, wallT, ops1, { sidingRelief: sf.horizontalSidingRelief });
    }
  }

  // --- C. Main House Left & Right Side Walls (-X and +X) ---
  const buildMainSideWall = (isRight: boolean) => {
    const x = isRight ? mainX1 : mainX0;
    const a: Vec2 = isRight ? [x, mainZ1] : [x, mainZ0];
    const b: Vec2 = isRight ? [x, mainZ0] : [x, mainZ1];
    const nx = isRight ? 1 : -1;
    const isGarageSide = hasGarage && isRight === garageOnRight;
    const ops0: WallOpeningRect[] = [];
    const ops1: WallOpeningRect[] = [];

    // Put 1-2 clean residential side windows on exposed (non-garage) side wall, avoiding chimney center!
    if (!isGarageSide && primaryWinAsset) {
      const ww = primaryWinAsset.bounds.width;
      const wh0 = Math.min(floor0H - 0.95, primaryWinAsset.bounds.height);
      for (const uFrac of [0.24, 0.76]) {
        const cxU = mainD * uFrac;
        const cz = isRight ? mainZ1 - cxU : mainZ0 + cxU;
        ops0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.78, v1: f0Y0 + 0.78 + wh0 });
        placeCatalogAsset(primaryWinAsset, x, f0Y0 + 0.78, cz, nx, 0, { floor: 0, role: 'window' });
        addGlassRectOnFace(a, b, cxU - ww * 0.46, cxU + ww * 0.46, f0Y0 + 0.82, f0Y0 + 0.74 + wh0, wallT * 0.52);
        windowCount++;
      }
      if (stories >= 2) {
        const wh1 = Math.min(floor1H - 0.9, primaryWinAsset.bounds.height);
        for (const uFrac of [0.24, 0.76]) {
          const cxU = mainD * uFrac;
          const cz = isRight ? mainZ1 - cxU : mainZ0 + cxU;
          ops1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.68, v1: f1Y0 + 0.68 + wh1 });
          placeCatalogAsset(primaryWinAsset, x, f1Y0 + 0.68, cz, nx, 0, { floor: 1, role: 'window' });
          addGlassRectOnFace(a, b, cxU - ww * 0.46, cxU + ww * 0.46, f1Y0 + 0.72, f1Y0 + 0.64 + wh1, wallT * 0.52);
          windowCount++;
        }
      }
    }

    buildResidentialWall(a, b, f0Y0, f0Y1, wallT, ops0, { sidingRelief: !isGarageSide && sf.horizontalSidingRelief });
    if (stories >= 2) {
      buildResidentialWall(a, b, f1Y0, f1Y1, wallT, ops1, { sidingRelief: sf.horizontalSidingRelief });
    }
  };
  buildMainSideWall(false);
  buildMainSideWall(true);

  // Corner boards on Main House corners
  addCornerBoard(mainX0, mainZ0, foundationH, mainEaveY);
  addCornerBoard(mainX1, mainZ0, foundationH, mainEaveY);
  if (!hasFrontWing || !garageOnRight) addCornerBoard(mainX0, mainZ1, foundationH, mainEaveY);
  if (!hasFrontWing || garageOnRight) addCornerBoard(mainX1, mainZ1, foundationH, mainEaveY);

  // Main House Roof (Side-Gable OR Hip!)
  let peakY = mainEaveY + 2.5;
  if (useHipMainRoof) {
    const hipRes = solvePolygonRoof(mainRing, [], {
      roofType: 'hip',
      baseY: mainEaveY,
      pitchDeg,
      parapetHeight: 0.4,
      eaveOverhang: overhang,
      wallThickness: wallT,
      edgeExposures: ['street_primary', 'street_secondary', 'alley', 'street_secondary'],
    });
    roofB.appendMesh(hipRes.roofBuilder.build());
    trimB.appendMesh(hipRes.trimBuilder.build());
    peakY = hipRes.peakY;
  } else {
    peakY = addGableRoofBox(mainX0, mainX1, mainZ0, mainZ1, mainEaveY, pitchDeg, overhang, 'x');
  }

  // Exterior Fireplace Brick Chimney Chase on the non-garage gable wall!
  const chimSideX = garageOnRight ? mainX0 : mainX1;
  const chimDir = garageOnRight ? -1 : 1;
  const chimZ = (mainZ0 + mainZ1) * 0.5;
  const chimTopY = peakY + 0.55;
  const cx0 = chimDir < 0 ? chimSideX - 0.68 : chimSideX - 0.05;
  const cx1 = chimDir < 0 ? chimSideX + 0.05 : chimSideX + 0.68;
  // Lower wide firebox base -> slightly tapered upper shaft -> stepped concrete cap & twin clay flues
  baseWallB.addBox(cx0, 0, chimZ - 0.72, cx1, foundationH + floor0H + 0.25, chimZ + 0.72);
  baseWallB.addBox(
    chimDir < 0 ? chimSideX - 0.56 : chimSideX - 0.04,
    foundationH + floor0H + 0.25,
    chimZ - 0.52,
    chimDir < 0 ? chimSideX + 0.04 : chimSideX + 0.56,
    chimTopY,
    chimZ + 0.52
  );
  trimB.addBeveledBox(
    (cx0 + cx1) * 0.5,
    chimTopY + 0.07,
    chimZ,
    0.76,
    0.14,
    1.22,
    0.02
  );
  metalB.addCylinder((cx0 + cx1) * 0.5, chimZ - 0.24, chimTopY + 0.12, chimTopY + 0.44, 0.11, 0.1, 10);
  metalB.addCylinder((cx0 + cx1) * 0.5, chimZ + 0.24, chimTopY + 0.12, chimTopY + 0.44, 0.11, 0.1, 10);

  // =========================================================================
  // 5. OPTIONAL PROJECTING FRONT LIVING-ROOM GABLE WING (Neo-Eclectic Cross-Gable!)
  // =========================================================================
  if (hasFrontWing) {
    const wRing: Vec2[] = [
      [wingX0, wingZ1],
      [wingX1, wingZ1],
      [wingX1, mainZ1 - 0.2],
      [wingX0, mainZ1 - 0.2],
    ];
    baseWallB.addPolygonSlab(wRing, 0, foundationH);
    floorSlabB.addPolygonSlab(wRing, foundationH, foundationH + 0.18);
    if (wingStories >= 2) {
      floorSlabB.addPolygonSlab(wRing, f1Y0, f1Y0 + 0.18);
    }

    const wingTopY = wingStories >= 2 ? mainEaveY : f0Y1;

    // Front wall of wing (+Z at wingZ1)
    const wa: Vec2 = [wingX0, wingZ1];
    const wb: Vec2 = [wingX1, wingZ1];
    const wOps0: WallOpeningRect[] = [];
    const wAsset0 = pairedWinAsset && wingW >= 3.2 ? pairedWinAsset : primaryWinAsset;
    if (wAsset0) {
      const ww = wAsset0.bounds.width;
      const wh = Math.min(floor0H - 0.92, wAsset0.bounds.height);
      const cxU = wingW * 0.5;
      wOps0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.72, v1: f0Y0 + 0.72 + wh });
      placeCatalogAsset(wAsset0, wingX0 + cxU, f0Y0 + 0.72, wingZ1, 0, 1, {
        floor: 0,
        role: 'living_front_window',
      });
      addGlassRectOnFace(wa, wb, cxU - ww * 0.46, cxU + ww * 0.46, f0Y0 + 0.76, f0Y0 + 0.68 + wh, wallT * 0.52);
      windowCount++;
    }
    buildResidentialWall(wa, wb, f0Y0, f0Y1, wallT, wOps0, {
      wainscotTopY: wainscotAbsY,
      sidingRelief: sf.horizontalSidingRelief,
      useBrickAll: sf.frontWainscotHeight >= floor0H - 0.1,
    });

    if (wingStories >= 2) {
      const wOps1: WallOpeningRect[] = [];
      const wAsset1 = pairedWinAsset && wingW >= 3.3 ? pairedWinAsset : primaryWinAsset;
      if (wAsset1) {
        const ww = wAsset1.bounds.width;
        const wh = Math.min(floor1H - 0.9, wAsset1.bounds.height);
        const cxU = wingW * 0.5;
        wOps1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.68, v1: f1Y0 + 0.68 + wh });
        placeCatalogAsset(wAsset1, wingX0 + cxU, f1Y0 + 0.68, wingZ1, 0, 1, {
          floor: 1,
          role: 'window',
        });
        addGlassRectOnFace(wa, wb, cxU - ww * 0.46, cxU + ww * 0.46, f1Y0 + 0.72, f1Y0 + 0.64 + wh, wallT * 0.52);
        windowCount++;
      }
      buildResidentialWall(wa, wb, f1Y0, f1Y1, wallT, wOps1, { sidingRelief: sf.horizontalSidingRelief });
    }

    // Side cheeks of projecting front wing
    buildResidentialWall([wingX0, mainZ1 - 0.15], [wingX0, wingZ1], f0Y0, wingTopY, wallT, [], {
      wainscotTopY: wainscotAbsY,
      sidingRelief: sf.horizontalSidingRelief,
    });
    buildResidentialWall([wingX1, wingZ1], [wingX1, mainZ1 - 0.15], f0Y0, wingTopY, wallT, [], {
      wainscotTopY: wainscotAbsY,
      sidingRelief: sf.horizontalSidingRelief,
    });

    addCornerBoard(wingX0, wingZ1, foundationH, wingTopY);
    addCornerBoard(wingX1, wingZ1, foundationH, wingTopY);

    // Proud front-facing nested gable roof tying cleanly back into main house roof!
    addGableRoofBox(wingX0, wingX1, mainZ1, wingZ1, wingTopY, pitchDeg + 3, overhang * 0.85, 'z', {
      extendBack: Math.min(mainD * 0.48, 3.6),
      placeFrontGableVent: true,
    });
  }

  // =========================================================================
  // 6. ATTACHED GARAGE WING (AT GRADE +0.08m, PROJECTING FORWARD + FRONT GABLE!)
  // =========================================================================
  const garageCenterX = hasGarage ? (garX0 + garX1) * 0.5 : porchCenterX;
  const garageFrontZ = hasGarage ? garZ1 : mainZ1;

  if (hasGarage) {
    const garRing: Vec2[] = [
      [garX0, garZ1],
      [garX1, garZ1],
      [garX1, garZ0],
      [garX0, garZ0],
    ];
    // Grade-level concrete garage slab [0 .. 0.08]
    balcSlabB.addPolygonSlab(garRing, 0, garFloorY);
    ceilingB.addPolygonSlab(
      [
        [garX0 + 0.06, garZ1 - 0.06],
        [garX1 - 0.06, garZ1 - 0.06],
        [garX1 - 0.06, garZ0 + 0.06],
        [garX0 + 0.06, garZ0 + 0.06],
      ],
      garEaveY - 0.18,
      garEaveY - 0.08
    );

    // Front garage wall (+Z at garZ1) with 1-car, 2-car, twin-single, or 3-car sectional garage door(s)!
    const ga: Vec2 = [garX0, garZ1];
    const gb: Vec2 = [garX1, garZ1];
    const garOps: WallOpeningRect[] = [];
    const garDoorH = 2.15;

    if (effectiveBays === '3_car' && doubleGarageAsset && singleGarageAsset) {
      const dw = doubleGarageAsset.bounds.width;
      const sw = singleGarageAsset.bounds.width;
      const totalDoorSpan = dw + 0.55 + sw;
      const startU = (garageW - totalDoorSpan) * 0.5;
      const dCx = startU + dw * 0.5;
      const sCx = startU + dw + 0.55 + sw * 0.5;
      garOps.push({ u0: dCx - dw * 0.5, u1: dCx + dw * 0.5, v0: garFloorY, v1: garFloorY + garDoorH });
      garOps.push({ u0: sCx - sw * 0.5, u1: sCx + sw * 0.5, v0: garFloorY, v1: garFloorY + garDoorH });
      placeCatalogAsset(doubleGarageAsset, garX0 + dCx, garFloorY, garZ1, 0, 1, { floor: 0, role: 'garage_door' });
      placeCatalogAsset(singleGarageAsset, garX0 + sCx, garFloorY, garZ1, 0, 1, { floor: 0, role: 'garage_door' });
      // Glass backing behind top row of garage lites
      addGlassRectOnFace(ga, gb, dCx - dw * 0.45, dCx + dw * 0.45, garFloorY + 1.55, garFloorY + garDoorH - 0.12, wallT * 0.55);
      addGlassRectOnFace(ga, gb, sCx - sw * 0.42, sCx + sw * 0.42, garFloorY + 1.55, garFloorY + garDoorH - 0.12, wallT * 0.55);
      if (coachSconceAsset) {
        for (const sx of [startU - 0.28, startU + dw + 0.275, startU + totalDoorSpan + 0.28]) {
          placeCatalogAsset(coachSconceAsset, garX0 + sx, garFloorY + 1.75, garZ1 + 0.01, 0, 1, { floor: 0, role: 'sconce' });
        }
      }
    } else if (effectiveBays === '1_car' && singleGarageAsset) {
      const sw = singleGarageAsset.bounds.width;
      const cxU = garageW * 0.5;
      garOps.push({ u0: cxU - sw * 0.5, u1: cxU + sw * 0.5, v0: garFloorY, v1: garFloorY + garDoorH });
      placeCatalogAsset(singleGarageAsset, garX0 + cxU, garFloorY, garZ1, 0, 1, { floor: 0, role: 'garage_door' });
      addGlassRectOnFace(ga, gb, cxU - sw * 0.42, cxU + sw * 0.42, garFloorY + 1.55, garFloorY + garDoorH - 0.12, wallT * 0.55);
      if (coachSconceAsset) {
        for (const sx of [cxU - sw * 0.5 - 0.28, cxU + sw * 0.5 + 0.28]) {
          placeCatalogAsset(coachSconceAsset, garX0 + sx, garFloorY + 1.75, garZ1 + 0.01, 0, 1, { floor: 0, role: 'sconce' });
        }
      }
    } else {
      // 2-car garage: alternate between 1 wide 16ft double door and upscale twin 8ft single doors!
      const useTwinSingles = Boolean(singleGarageAsset && wealth >= 0.72 && rng.chance(0.38) && garageW >= 6.2);
      if (useTwinSingles && singleGarageAsset) {
        const sw = singleGarageAsset.bounds.width;
        const pier = 0.46;
        const leftCx = garageW * 0.5 - pier * 0.5 - sw * 0.5;
        const rightCx = garageW * 0.5 + pier * 0.5 + sw * 0.5;
        for (const cxU of [leftCx, rightCx]) {
          garOps.push({ u0: cxU - sw * 0.5, u1: cxU + sw * 0.5, v0: garFloorY, v1: garFloorY + garDoorH });
          placeCatalogAsset(singleGarageAsset, garX0 + cxU, garFloorY, garZ1, 0, 1, { floor: 0, role: 'garage_door' });
          addGlassRectOnFace(ga, gb, cxU - sw * 0.42, cxU + sw * 0.42, garFloorY + 1.55, garFloorY + garDoorH - 0.12, wallT * 0.55);
        }
        if (coachSconceAsset) {
          for (const sx of [leftCx - sw * 0.5 - 0.26, garageW * 0.5, rightCx + sw * 0.5 + 0.26]) {
            placeCatalogAsset(coachSconceAsset, garX0 + sx, garFloorY + 1.75, garZ1 + 0.01, 0, 1, { floor: 0, role: 'sconce' });
          }
        }
      } else if (doubleGarageAsset) {
        const dw = Math.min(garageW - 0.85, doubleGarageAsset.bounds.width);
        const cxU = garageW * 0.5;
        garOps.push({ u0: cxU - dw * 0.5, u1: cxU + dw * 0.5, v0: garFloorY, v1: garFloorY + garDoorH });
        placeCatalogAsset(
          doubleGarageAsset,
          garX0 + cxU,
          garFloorY,
          garZ1,
          0,
          1,
          { floor: 0, role: 'garage_door' },
          dw / doubleGarageAsset.bounds.width,
          1,
          1
        );
        addGlassRectOnFace(ga, gb, cxU - dw * 0.45, cxU + dw * 0.45, garFloorY + 1.55, garFloorY + garDoorH - 0.12, wallT * 0.55);
        if (coachSconceAsset) {
          for (const sx of [cxU - dw * 0.5 - 0.28, cxU + dw * 0.5 + 0.28]) {
            if (sx > 0.18 && sx < garageW - 0.18) {
              placeCatalogAsset(coachSconceAsset, garX0 + sx, garFloorY + 1.75, garZ1 + 0.01, 0, 1, { floor: 0, role: 'sconce' });
            }
          }
        }
      }
    }

    // Garage front wall (brick wainscot matching main house!)
    buildResidentialWall(ga, gb, garFloorY, garHasBonus ? f0Y1 : garEaveY, wallT, garOps, {
      wainscotTopY: wainscotAbsY,
      sidingRelief: sf.horizontalSidingRelief,
      useBrickAll: sf.frontWainscotHeight >= floor0H - 0.1,
    });

    // Optional 2nd-story bonus room windows above the garage!
    if (garHasBonus && primaryWinAsset) {
      const bOps: WallOpeningRect[] = [];
      const ww = primaryWinAsset.bounds.width;
      const wh = Math.min(floor1H - 0.9, primaryWinAsset.bounds.height);
      const bCount = effectiveBays === '3_car' ? 3 : 2;
      for (let i = 0; i < bCount; i++) {
        const cxU = ((i + 0.5) / bCount) * garageW;
        bOps.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.68, v1: f1Y0 + 0.68 + wh });
        placeCatalogAsset(primaryWinAsset, garX0 + cxU, f1Y0 + 0.68, garZ1, 0, 1, { floor: 1, role: 'window' });
        addGlassRectOnFace(ga, gb, cxU - ww * 0.46, cxU + ww * 0.46, f1Y0 + 0.72, f1Y0 + 0.64 + wh, wallT * 0.52);
        windowCount++;
      }
      buildResidentialWall(ga, gb, f0Y1, garEaveY, wallT, bOps, { sidingRelief: sf.horizontalSidingRelief });
    }

    // Garage outer side wall, rear wall, and exposed inner porch-facing cheek wall!
    const outerGarX = garageOnRight ? garX1 : garX0;
    const innerGarX = garageOnRight ? garX0 : garX1;
    // Outer side wall of garage
    buildResidentialWall(
      garageOnRight ? [outerGarX, garZ1] : [outerGarX, garZ0],
      garageOnRight ? [outerGarX, garZ0] : [outerGarX, garZ1],
      garFloorY,
      garEaveY,
      wallT,
      [],
      { wainscotTopY: wainscotAbsY, sidingRelief: sf.horizontalSidingRelief }
    );
    // Inner cheek wall facing the front porch (from mainZ1 to garZ1)
    if (garageProj > 0.2) {
      buildResidentialWall(
        garageOnRight ? [innerGarX, mainZ1 - 0.1] : [innerGarX, garZ1],
        garageOnRight ? [innerGarX, garZ1] : [innerGarX, mainZ1 - 0.1],
        garFloorY,
        garEaveY,
        wallT,
        [],
        { wainscotTopY: wainscotAbsY, sidingRelief: sf.horizontalSidingRelief }
      );
    }
    // Rear garage wall
    buildResidentialWall([garX1, garZ0], [garX0, garZ0], garFloorY, garEaveY, wallT, [], {
      sidingRelief: sf.horizontalSidingRelief,
    });

    addCornerBoard(garX0, garZ1, garFloorY, garEaveY);
    addCornerBoard(garX1, garZ1, garFloorY, garEaveY);
    addCornerBoard(outerGarX, garZ0, garFloorY, garEaveY);

    // Garage Roof: crisp front-facing gable (or hip) tying back into main house roof!
    if (garCfg?.roofType === 'hip') {
      const garHip = solvePolygonRoof(
        [
          [garX0, garZ1],
          [garX1, garZ1],
          [garX1, garZ0 - 0.8],
          [garX0, garZ0 - 0.8],
        ],
        [],
        {
          roofType: 'hip',
          baseY: garEaveY,
          pitchDeg,
          parapetHeight: 0.35,
          eaveOverhang: overhang * 0.9,
          wallThickness: wallT,
        }
      );
      roofB.appendMesh(garHip.roofBuilder.build());
      trimB.appendMesh(garHip.trimBuilder.build());
    } else {
      addGableRoofBox(garX0, garX1, garZ0, garZ1, garEaveY, pitchDeg, overhang * 0.9, 'z', {
        extendBack: overhang * 0.9,
        capBackGable: true,
        placeFrontGableVent: true,
      });
    }
  }

  // =========================================================================
  // 7. COVERED FRONT ENTRY PORCH / PEDIMENTED PORTICO + COLUMNS + STEPS
  // =========================================================================
  const porchCfg = sf.porch;
  const hasPorch = porchCfg?.enabled ?? true;
  let porchFrontZ = mainZ1;

  if (hasPorch && frontSegLen >= 2.8) {
    const porchD = Math.min(2.6, Math.max(1.5, porchCfg?.depth ?? 2.0));
    const porchStyle = porchCfg?.style ?? 'full_shed';
    const isPortico = porchStyle === 'gable_portico' || porchStyle === 'hip_portico';

    const px0 = isPortico
      ? Math.max(frontWallSegX0 + 0.15, porchCenterX - Math.min(2.25, frontSegLen * 0.44))
      : frontWallSegX0 + (hasFrontWing && garageOnRight ? 0.05 : 0.18);
    const px1 = isPortico
      ? Math.min(frontWallSegX1 - 0.15, porchCenterX + Math.min(2.25, frontSegLen * 0.44))
      : frontWallSegX1 - (hasFrontWing && !garageOnRight ? 0.05 : hasGarage && garageOnRight ? 0.42 : 0.18);
    const porchW = px1 - px0;
    const pz0 = mainZ1 - 0.05;
    const pz1 = mainZ1 + porchD;
    porchFrontZ = pz1;

    if (porchW >= 2.2) {
      // Porch foundation skirt + concrete top deck slab at foundationH
      baseWallB.addBox(px0 + 0.04, 0, pz0, px1 - 0.04, foundationH - 0.12, pz1 - 0.04);
      balcSlabB.addBox(px0 - 0.04, foundationH - 0.14, pz0, px1 + 0.04, foundationH + 0.02, pz1 + 0.04);

      // 3 crisp front entry steps descending from porch deck down to grade (y = 0) centered on door!
      const stepW = Math.min(porchW - 0.6, Math.max(1.65, doorW + 0.25));
      const stepCx = Math.max(px0 + stepW * 0.5 + 0.25, Math.min(px1 - stepW * 0.5 - 0.25, porchCenterX));
      const stepCount = 3;
      const stepH = (foundationH + 0.02) / stepCount;
      const stepRun = 0.34;
      for (let st = 0; st < stepCount; st++) {
        const zFront = pz1 + 0.04 + (stepCount - st) * stepRun;
        balcSlabB.addBox(
          stepCx - stepW * 0.5,
          st * stepH,
          pz1,
          stepCx + stepW * 0.5,
          (st + 1) * stepH,
          zFront
        );
      }
      porchFrontZ = pz1 + 0.04 + stepCount * stepRun;

      // Porch ceiling beam elevation (tucked cleanly under 2nd-floor sills!)
      const beamBottomY = f0Y1 - 0.24;
      const beamTopY = f0Y1 - 0.04;
      const colY0 = foundationH + 0.02;
      const colH = beamBottomY - colY0;

      // Porch columns: outer corners + flanking the entry steps!
      const colXs: number[] = [px0 + 0.16, px1 - 0.16];
      const leftStepCol = stepCx - stepW * 0.5 - 0.08;
      const rightStepCol = stepCx + stepW * 0.5 + 0.08;
      if (leftStepCol - colXs[0] > 0.75) colXs.push(leftStepCol);
      if (colXs[1] - rightStepCol > 0.75) colXs.push(rightStepCol);
      colXs.sort((u, v) => u - v);

      for (const cx of colXs) {
        if (porchColAsset) {
          placeCatalogAsset(
            porchColAsset,
            cx,
            colY0,
            pz1 - 0.16,
            0,
            1,
            { floor: 0, role: 'porch_column' },
            1,
            colH / porchColAsset.bounds.height,
            1
          );
        } else {
          trimB.addBox(cx - 0.12, colY0, pz1 - 0.28, cx + 0.12, colY0 + 0.16, pz1 - 0.04);
          trimB.addCylinder(cx, pz1 - 0.16, colY0 + 0.16, beamBottomY - 0.12, 0.095, 0.08, 14);
          trimB.addBox(cx - 0.13, beamBottomY - 0.12, pz1 - 0.29, cx + 0.13, beamBottomY, pz1 - 0.03);
        }
      }

      // Horizontal porch header entablature beam
      trimB.addBox(px0 - 0.04, beamBottomY, pz1 - 0.30, px1 + 0.04, beamTopY, pz1 - 0.02);
      trimB.addBox(px0 - 0.04, beamBottomY, pz0, px0 + 0.18, beamTopY, pz1 - 0.02);
      trimB.addBox(px1 - 0.18, beamBottomY, pz0, px1 + 0.04, beamTopY, pz1 - 0.02);

      // Optional crisp white Colonial porch railings + vertical balusters (leaving front steps open!)
      if (porchCfg?.railings !== false) {
        const railBotY = colY0 + 0.12;
        const railTopY = colY0 + 0.88;
        const addPorchRailSpan = (rx0: number, rz0: number, rx1: number, rz1: number) => {
          const spanLen = Math.hypot(rx1 - rx0, rz1 - rz0);
          if (spanLen < 0.35) return;
          const isHorizX = Math.abs(rx1 - rx0) >= Math.abs(rz1 - rz0);
          if (isHorizX) {
            const minX = Math.min(rx0, rx1);
            const maxX = Math.max(rx0, rx1);
            trimB.addBox(minX, railTopY - 0.045, rz0 - 0.04, maxX, railTopY + 0.02, rz0 + 0.04);
            trimB.addBox(minX, railBotY, rz0 - 0.03, maxX, railBotY + 0.045, rz0 + 0.03);
            const count = Math.max(2, Math.floor(spanLen / 0.16));
            for (let k = 1; k < count; k++) {
              const bx = minX + (k / count) * spanLen;
              trimB.addBox(bx - 0.018, railBotY + 0.04, rz0 - 0.018, bx + 0.018, railTopY - 0.04, rz0 + 0.018);
            }
          } else {
            const minZ = Math.min(rz0, rz1);
            const maxZ = Math.max(rz0, rz1);
            trimB.addBox(rx0 - 0.04, railTopY - 0.045, minZ, rx0 + 0.04, railTopY + 0.02, maxZ);
            trimB.addBox(rx0 - 0.03, railBotY, minZ, rx0 + 0.03, railBotY + 0.045, maxZ);
            const count = Math.max(2, Math.floor(spanLen / 0.16));
            for (let k = 1; k < count; k++) {
              const bz = minZ + (k / count) * spanLen;
              trimB.addBox(rx0 - 0.018, railBotY + 0.04, bz - 0.018, rx0 + 0.018, railTopY - 0.04, bz + 0.018);
            }
          }
        };

        // Front rail segments between columns (skipping the step opening!)
        for (let i = 0; i < colXs.length - 1; i++) {
          const midX = (colXs[i] + colXs[i + 1]) * 0.5;
          if (midX > stepCx - stepW * 0.45 && midX < stepCx + stepW * 0.45) continue;
          addPorchRailSpan(colXs[i] + 0.1, pz1 - 0.16, colXs[i + 1] - 0.1, pz1 - 0.16);
        }
        // Exposed side porch returns
        if (!(hasFrontWing && garageOnRight)) {
          addPorchRailSpan(px0 + 0.16, pz0 + 0.1, px0 + 0.16, pz1 - 0.24);
        }
        if (!(hasFrontWing && !garageOnRight) && !(hasGarage && garageOnRight)) {
          addPorchRailSpan(px1 - 0.16, pz0 + 0.1, px1 - 0.16, pz1 - 0.24);
        }
      }

      // Porch Roof: either Pedimented Front-Gable Portico OR Clean Full-Width Shed Porch Roof!
      if (porchStyle === 'gable_portico') {
        addGableRoofBox(px0, px1, mainZ1 - 0.1, pz1, beamTopY, 19, 0.24, 'z', {
          extendBack: 0.3,
          useTrimGableFace: true,
        });
      } else {
        // Lean-to shed porch roof sloping smoothly up to main facade (tucked cleanly below main eave on 1-story!)
        const pOh = 0.26;
        const rawRise = Math.min(0.68, (porchD + pOh) * Math.tan((16 * Math.PI) / 180));
        const roofFrontY = stories === 1 ? beamTopY - 0.12 : beamTopY;
        const roofBackY =
          stories === 1
            ? Math.min(mainEaveY - 0.16, roofFrontY + rawRise)
            : beamTopY + rawRise;
        const rt = 0.12;
        const rx0 = px0 - pOh * 0.7;
        const rx1 = px1 + pOh * 0.7;
        const rz1 = pz1 + pOh;
        // Top shingle plane
        roofB.addQuad(
          [rx0, roofBackY + rt, mainZ1 - 0.04],
          [rx0, roofFrontY + rt, rz1],
          [rx1, roofFrontY + rt, rz1],
          [rx1, roofBackY + rt, mainZ1 - 0.04]
        );
        // Soffit underside + front fascia
        trimB.addQuad(
          [rx1, roofBackY, mainZ1 - 0.04],
          [rx1, roofFrontY, rz1],
          [rx0, roofFrontY, rz1],
          [rx0, roofBackY, mainZ1 - 0.04]
        );
        trimB.addBox(rx0, roofFrontY - 0.04, rz1 - 0.04, rx1, roofFrontY + rt + 0.03, rz1 + 0.03);
        // Side gable wedge returns on porch ends
        for (const sx of [rx0, rx1]) {
          const isR = sx === rx1;
          if (isR) {
            trimB.addFlatTri([sx, roofFrontY, rz1], [sx, roofFrontY, mainZ1], [sx, roofBackY + rt, mainZ1]);
            trimB.addQuad([sx, roofFrontY, rz1], [sx, roofFrontY + rt, rz1], [sx, roofBackY + rt, mainZ1], [sx, roofBackY, mainZ1]);
          } else {
            trimB.addFlatTri([sx, roofFrontY, mainZ1], [sx, roofFrontY, rz1], [sx, roofBackY + rt, mainZ1]);
            trimB.addQuad([sx, roofBackY, mainZ1], [sx, roofBackY + rt, mainZ1], [sx, roofFrontY + rt, rz1], [sx, roofFrontY, rz1]);
          }
        }
      }
    }
  }

  // =========================================================================
  // 8. REAR WOODEN BACKYARD DECK WITH STEPS
  // =========================================================================
  if (sf.rearDeck) {
    const deckW = Math.min(mainW - 1.2, 5.2);
    const deckD = 2.8;
    const dx0 = (mainX0 + mainX1) * 0.5 - deckW * 0.5;
    const dx1 = dx0 + deckW;
    const dz1 = mainZ0 + 0.04;
    const dz0 = mainZ0 - deckD;

    // Timber deck platform at foundationH + 4 corner wood support posts
    deckB.addBox(dx0, foundationH - 0.16, dz0, dx1, foundationH + 0.02, dz1);
    for (const px of [dx0 + 0.12, dx1 - 0.12]) {
      deckB.addBox(px - 0.06, 0, dz0 + 0.12, px + 0.06, foundationH - 0.16, dz0 + 0.24);
    }
    // Wood perimeter guardrails along rear & sides (leaving 1.3m stair opening at center rear)
    const rY0 = foundationH + 0.14;
    const rY1 = foundationH + 0.94;
    const stairHalf = 0.68;
    const midX = (dx0 + dx1) * 0.5;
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
    addDeckRailX(dx0 + 0.06, midX - stairHalf, dz0 + 0.08);
    addDeckRailX(midX + stairHalf, dx1 - 0.06, dz0 + 0.08);
    addDeckRailZ(dz0 + 0.08, dz1 - 0.06, dx0 + 0.08);
    addDeckRailZ(dz0 + 0.08, dz1 - 0.06, dx1 - 0.08);
    // 3 backyard steps down to grass
    for (let st = 0; st < 3; st++) {
      const sh = (foundationH + 0.02) / 3;
      deckB.addBox(
        midX - stairHalf,
        st * sh,
        dz0 - (3 - st) * 0.32,
        midX + stairHalf,
        (st + 1) * sh,
        dz0
      );
    }
  }

  // =========================================================================
  // 9. REAL DOMESTIC INTERIOR ROOMS, PARTITIONS, STAIRCASE & WARM NIGHT LIGHTS
  // =========================================================================
  const totalRoomsList: RoomInfo[] = [];
  if (program.generateInteriors) {
    const midX = (mainX0 + mainX1) * 0.5;
    const midZ = (mainZ0 + mainZ1) * 0.5;

    for (let f = 0; f < stories; f++) {
      const fY = foundationH + (f === 0 ? 0 : floor0H);
      const fH = f === 0 ? floor0H : floor1H;
      const clearTop = fY + fH - 0.18;

      // Cross interior partition walls splitting the house into 4 cozy domestic rooms per floor!
      intWallB.addPartitionWall([mainX0 + wallT, midZ], [mainX1 - wallT, midZ], fY + 0.18, clearTop, 0.14);
      intWallB.addPartitionWall([midX, mainZ0 + wallT], [midX, mainZ1 - wallT], fY + 0.18, clearTop, 0.14);

      if (stories >= 2 && f === 0) {
        // Domestic interior wooden staircase flight near foyer center
        const stairX = Math.max(mainX0 + 1.4, Math.min(mainX1 - 1.4, porchCenterX));
        for (let st = 0; st < 11; st++) {
          const sy = fY + 0.18 + (st / 11) * (floor0H - 0.18);
          const sz = midZ + 1.2 - st * 0.24;
          stairB.addBox(stairX - 0.55, sy, sz - 0.26, stairX + 0.55, sy + 0.14, sz);
        }
      }

      const floorRooms: RoomInfo[] = [];
      const quads: Array<{ id: string; cx: number; cz: number; type: RoomInfo['type'] }> = [
        { id: `f${f}_front_left`, cx: (mainX0 + midX) * 0.5, cz: (midZ + mainZ1) * 0.5, type: f === 0 ? 'apartment_living' : 'apartment_bedroom' },
        { id: `f${f}_front_right`, cx: (midX + mainX1) * 0.5, cz: (midZ + mainZ1) * 0.5, type: f === 0 ? 'lobby' : 'apartment_bedroom' },
        { id: `f${f}_back_left`, cx: (mainX0 + midX) * 0.5, cz: (mainZ0 + midZ) * 0.5, type: f === 0 ? 'apartment_living' : 'apartment_bedroom' },
        { id: `f${f}_back_right`, cx: (midX + mainX1) * 0.5, cz: (mainZ0 + midZ) * 0.5, type: f === 0 ? 'apartment_living' : 'apartment_bedroom' },
      ];

      for (const q of quads) {
        const isLit = rng.chance(grammar.interior.litRoomProbability);
        const room: RoomInfo = {
          id: q.id,
          floor: f,
          type: q.type,
          polygon: [
            [q.cx - 1.8, q.cz - 1.5],
            [q.cx + 1.8, q.cz - 1.5],
            [q.cx + 1.8, q.cz + 1.5],
            [q.cx - 1.8, q.cz + 1.5],
          ],
          center: [q.cx, q.cz],
          isLit,
          edgeIndex: 0,
        };
        floorRooms.push(room);
        totalRoomsList.push(room);

        if (lightFixtureAsset) {
          placeCatalogAsset(
            lightFixtureAsset,
            q.cx,
            clearTop - lightFixtureAsset.bounds.height,
            q.cz,
            0,
            1,
            { floor: f, roomId: q.id, role: 'interior_light' }
          );
        }

        if (isLit) {
          const lightColor = grammar.interior.warmLightColor;
          lights.push({
            roomId: q.id,
            floor: f,
            roomType: q.type,
            position: [q.cx, clearTop - 0.35, q.cz],
            color: lightColor,
            intensity: 2.2,
            radius: 5.5,
            isLit: true,
          });
          // Soft warm interior ceiling light panel visible through shuttered windows at dusk/night!
          litRoomB.addBox(q.cx - 0.85, clearTop - 0.08, q.cz - 0.85, q.cx + 0.85, clearTop - 0.02, q.cz + 0.85);
        }
      }

      compiledFloors.push({
        floorIndex: f,
        elevation: fY,
        height: fH,
        zone: f === 0 ? 'base' : 'shaft',
        outer: mainRing,
        holes: [],
        rooms: floorRooms,
      });
    }
  } else {
    compiledFloors.push({
      floorIndex: 0,
      elevation: foundationH,
      height: floor0H,
      zone: 'base',
      outer: mainRing,
      holes: [],
      rooms: [],
    });
  }

  // =========================================================================
  // 10. PACK PROCEDURAL SHELLS & BOUNDS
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
  pushShell('trim_sweep', 'trim_sweep', trimB, activePalette.trim, 0.65, 0.04);
  pushShell('balcony_slab', 'balcony_slab', balcSlabB, activePalette.balconySlab, 0.86, 0.02);
  pushShell('deck_surface', 'deck_surface', deckB, activePalette.deckSurface, 0.82, 0.02);
  pushShell('stair_core', 'stair_core', stairB, activePalette.interiorFloor, 0.78, 0.02);
  pushShell('metal_trim', 'metal_trim', metalB, activePalette.metal, 0.42, 0.65);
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

  const houseMinX = Math.min(mainX0, hasGarage ? garX0 : mainX0) - overhang;
  const houseMaxX = Math.max(mainX1, hasGarage ? garX1 : mainX1) + overhang;
  const houseMinZ = mainZ0 - (sf.rearDeck ? 3.2 : overhang);
  const houseMaxZ = Math.max(mainZ1, hasGarage ? garZ1 : mainZ1, hasFrontWing ? wingZ1 : mainZ1, porchFrontZ) + overhang;
  const maxY = chimTopY + 0.5;
  const center: Vec3 = [(houseMinX + houseMaxX) * 0.5, maxY * 0.5, (houseMinZ + houseMaxZ) * 0.5];
  const radius = Math.hypot(
    (houseMaxX - houseMinX) * 0.5,
    maxY * 0.5,
    (houseMaxZ - houseMinZ) * 0.5
  );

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
      garageCenterX,
      garageFrontZ,
      garageWidth: hasGarage ? garageW : 0,
      porchCenterX,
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
      floorCount: stories,
      roomCount: totalRoomsList.length,
      windowCount,
      balconyCount: 0,
      terraceCount: 0,
      isSymmetric: true,
      compositionLabel: hasGarage
        ? `Suburban SFR (${effectiveBays.replace('_', '-')} ${garageOnRight ? 'R' : 'L'} Garage)`
        : 'Suburban SFR',
      materialPaletteName,
      subStyleName,
      appliedArticulation: 'none',
    },
  };
}
