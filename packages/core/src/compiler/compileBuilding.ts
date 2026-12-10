import {
  BuildingPaletteMatcher,
  computeBuildingBudget,
} from '../catalog/matcher.js';
import {
  resolveBuildingComposition,
  resolveEdgeBayLayout,
} from '../facade/compositionSolver.js';
import { solveFloorplan } from '../floorplan/floorplanSolver.js';
import {
  MeshBuilder,
  computeMeshesBounds,
  makeTransformMatrix,
  rotationYFromOutwardNormal,
} from '../geometry/meshBuilder.js';
import { getArchitecturalProfile } from '../geometry/profiles.js';
import { solveBuildingMassing, type FloorBandSpec } from '../massing/massingSolver.js';
import {
  edgeInwardNormalXZ,
  edgeLength2D,
  edgeOutwardNormalXZ,
  isChamferCornerEdgeXZ,
  isConvexVertexXZ,
  offsetPolygonXZ,
  pointInPolygonWithHoles,
  polygonBounds2D,
  polygonCentroid2D,
} from '../math/polygon.js';
import { SeededRandom } from '../math/prng.js';
import { buildDeckRailing, solvePolygonRoof } from '../roof/roofSolver.js';
import { compileSingleFamilyBuilding } from './compileSingleFamily.js';
import {
  BuildingProgramSchema,
  StyleGrammarSchema,
  type BalconyMode,
  type BayType,
  type BuildingProgram,
  type CatalogAssetManifest,
  type CatalogPlacement,
  type CompiledBuilding,
  type CompiledFloorInfo,
  type FacadeZoneRule,
  type ProceduralShellMesh,
  type RGBTuple,
  type RoomLightAnchor,
  type StyleGrammar,
  type Vec2,
} from '../schema/index.js';

interface WallOpening {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/**
 * Compile a declarative `BuildingProgram` + `StyleGrammar` + `CatalogAssetManifest[]` into
 * a deterministic, renderer-agnostic `CompiledBuilding` containing watertight procedural tectonic
 * shells, physical window glass panes, hyper-detailed catalog component placements, floorplans,
 * terraces, and per-room interior light anchors.
 */
export function compileBuilding(
  programInput: BuildingProgram,
  grammarInput: StyleGrammar,
  catalogAssets: readonly CatalogAssetManifest[] = []
): CompiledBuilding {
  const program = BuildingProgramSchema.parse(programInput);
  const grammar = StyleGrammarSchema.parse(grammarInput);

  if (grammar.massing.singleFamily || program.occupancy === 'single_family') {
    return compileSingleFamilyBuilding(program, grammar, catalogAssets);
  }

  const rng = new SeededRandom(program.seed);
  const totalBudget = computeBuildingBudget(program.wealth);

  // Resolve Material Palette Variant (explicit override or wealth-appropriate deterministic seed roll)
  const paletteRng = rng.fork('material_palette');
  const allPalettes = [
    {
      id: 'default',
      name: 'Signature Palette',
      palette: grammar.palette,
      preferredTags: [] as string[],
      materialCost: 0,
    },
    ...grammar.paletteVariants,
  ];
  let chosenPaletteEntry = allPalettes[0];
  if (program.paletteVariantId && program.paletteVariantId !== 'auto') {
    chosenPaletteEntry =
      allPalettes.find((p) => p.id === program.paletteVariantId) ?? allPalettes[0];
  } else if (allPalettes.length > 1) {
    // Only auto-roll material palettes that fit within ~25% of the building's total budget
    const maxMatBudget = Math.floor(totalBudget * 0.25);
    const affordablePalettes = allPalettes.filter((p) => (p.materialCost ?? 0) <= maxMatBudget);
    const pool = affordablePalettes.length > 0 ? affordablePalettes : [allPalettes[0]];
    // Higher wealth favors richer palettes; lower wealth favors modest brick palettes
    const sorted = [...pool].sort((a, b) => (a.materialCost ?? 0) - (b.materialCost ?? 0));
    const targetIdx = Math.min(
      sorted.length - 1,
      Math.max(0, Math.round(program.wealth * (sorted.length - 1)))
    );
    const band = sorted.filter((_, i) => Math.abs(i - targetIdx) <= 2);
    chosenPaletteEntry = paletteRng.pick(band.length > 0 ? band : sorted);
  }

  // Apply subtle seeded kiln/stone tone shift so no two buildings share identical RGBs
  const shiftRgb = (rgb: RGBTuple, amt: number): RGBTuple => {
    const d = paletteRng.range(-amt, amt);
    return [
      Math.max(0.05, Math.min(0.98, rgb[0] + d)),
      Math.max(0.05, Math.min(0.98, rgb[1] + d * 0.85)),
      Math.max(0.05, Math.min(0.98, rgb[2] + d * 0.7)),
    ];
  };
  const activePalette = {
    ...chosenPaletteEntry.palette,
    exteriorWall: shiftRgb(chosenPaletteEntry.palette.exteriorWall, 0.028),
    baseWall: shiftRgb(chosenPaletteEntry.palette.baseWall, 0.022),
    trim: shiftRgb(chosenPaletteEntry.palette.trim, 0.018),
  };

  // Resolve Architectural Sub-Style DNA (Beaux-Arts, Chicago School, Brownstone, Romanesque, etc.)
  const subStyleRng = rng.fork('substyle');
  const chosenSubStyle =
    grammar.subStyleFamilies.length > 0
      ? subStyleRng.pick(grammar.subStyleFamilies)
      : { id: 'standard', name: grammar.name, tags: [] as string[] };
  const activeSubStyleTags = Array.from(
    new Set([...chosenSubStyle.tags, ...chosenPaletteEntry.preferredTags])
  );

  const matcher = new BuildingPaletteMatcher(
    catalogAssets,
    rng.fork('palette'),
    activeSubStyleTags,
    program.wealth,
    totalBudget
  );

  // Pay one-time material palette fee (if affordable; explicit overrides still charge up to remaining)
  if ((chosenPaletteEntry.materialCost ?? 0) > 0) {
    matcher.spendMaterial(chosenPaletteEntry.name, chosenPaletteEntry.materialCost ?? 0);
  }

  // Semantic shell geometry builders
  const baseWallB = new MeshBuilder();
  const extWallB = new MeshBuilder();
  const trimB = new MeshBuilder();
  const roofB = new MeshBuilder();
  const metalB = new MeshBuilder();
  const balconySlabB = new MeshBuilder();
  const deckB = new MeshBuilder();
  const intWallB = new MeshBuilder();
  const floorSlabB = new MeshBuilder();
  const ceilingB = new MeshBuilder();
  const stairCoreB = new MeshBuilder();
  const warmEmissiveB = new MeshBuilder();
  const coolEmissiveB = new MeshBuilder();
  const glassB = new MeshBuilder();

  const instances: CatalogPlacement[] = [];
  const compiledFloors: CompiledFloorInfo[] = [];
  const allLights: RoomLightAnchor[] = [];

  let windowCount = 0;
  let balconyCount = 0;

  const balconyMode: BalconyMode = program.balconyMode ?? grammar.massing.defaultBalconyMode;
  const roofType = program.roofType ?? grammar.massing.defaultRoofType;
  const composition = resolveBuildingComposition(
    grammar.composition,
    rng.fork('composition'),
    program.symmetryOverride,
    program.asymmetryMotifOverride
  );

  // 1. Solve Massing, Wall Articulation & Automatic Setback Terraces
  const massing = solveBuildingMassing(program, grammar, rng.fork('massing'));

  // Raised stone foundation / basement plinth
  if (grammar.massing.raisedBaseHeight > 0.05 && massing.floors.length > 0) {
    const f0 = massing.floors[0];
    baseWallB.addPolygonSlab(f0.outer, 0, grammar.massing.raisedBaseHeight, f0.holes);
  }

  // Helper to resolve zone rule for a floor
  const getZoneRule = (floor: FloorBandSpec): FacadeZoneRule => {
    if (floor.zone === 'base') return grammar.zones.base;
    if (floor.zone === 'mechanical' && grammar.zones.mechanical) return grammar.zones.mechanical;
    if (floor.zone === 'crown' && grammar.zones.crown) return grammar.zones.crown;
    return grammar.zones.shaft;
  };

  const blendRgb = (a: RGBTuple, b: RGBTuple, t: number): RGBTuple => [
    a[0] * (1 - t) + b[0] * t,
    a[1] * (1 - t) + b[1] * t,
    a[2] * (1 - t) + b[2] * t,
  ];

  // Harmonize catalog asset base color with the building's rolled material palette
  const harmonizeAssetColor = (asset: CatalogAssetManifest): RGBTuple | undefined => {
    const def = asset.defaultColor;
    if (!def) return undefined;
    const isDarkWindow =
      asset.category === 'window' &&
      ((def[0] + def[1] + def[2]) / 3 < 0.38 ||
        asset.tags.includes('industrial_sash') ||
        asset.tags.includes('loft') ||
        asset.tags.includes('minimal_trim'));
    if (isDarkWindow) {
      return blendRgb(def, activePalette.metal, 0.28);
    }
    if (
      asset.category === 'window' ||
      asset.category === 'cornice_bracket' ||
      asset.category === 'balcony_bracket' ||
      asset.category === 'dormer' ||
      asset.category === 'pilaster' ||
      asset.category === 'facade_ornament'
    ) {
      return blendRgb(def, activePalette.trim, 0.45);
    }
    if (
      asset.category === 'balcony_railing' ||
      asset.category === 'fire_escape' ||
      asset.category === 'sconce' ||
      asset.category === 'storefront' ||
      asset.category === 'awning'
    ) {
      return blendRgb(def, activePalette.metal, 0.3);
    }
    if (asset.category === 'rooftop_chimney' || asset.category === 'rooftop_bulkhead') {
      return blendRgb(def, activePalette.exteriorWall, 0.45);
    }
    return def;
  };

  // Helper to place a catalog asset at world (x, y, z) facing outward normal (nx, nz)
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
    color?: RGBTuple,
    customParam?: number
  ) => {
    if (!asset) return;
    const rotY = rotationYFromOutwardNormal(nx, nz);
    instances.push({
      assetId: asset.id,
      matrix: makeTransformMatrix(x, y, z, rotY, scaleX, scaleY, scaleZ),
      color: color ?? harmonizeAssetColor(asset),
      customParam,
      meta,
    });
  };

  // Helper to add a thin physical glass pane along an edge segment
  const addGlassPane = (
    a: Vec2,
    b: Vec2,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    inwardOffset: number
  ) => {
    const len = edgeLength2D(a, b);
    if (len < 1e-4) return;
    const dx = (b[0] - a[0]) / len;
    const dz = (b[1] - a[1]) / len;
    const nIn = edgeInwardNormalXZ(a, b);
    const p0x = a[0] + dx * u0 + nIn[0] * inwardOffset;
    const p0z = a[1] + dz * u0 + nIn[1] * inwardOffset;
    const p1x = a[0] + dx * u1 + nIn[0] * inwardOffset;
    const p1z = a[1] + dz * u1 + nIn[1] * inwardOffset;
    // Outward-facing glass quad
    glassB.addQuad([p0x, y0, p0z], [p1x, y0, p1z], [p1x, y1, p1z], [p0x, y1, p0z]);
  };

  // Resolve reusable interior/exterior assets via Centerpiece-First Budgeted Palette Lock
  const isHistorical = grammar.eraRange[1] <= 1955;
  const styleTag = isHistorical ? 'historical' : 'modern';
  const wealth = program.wealth;
  const motifRng = rng.fork('motifs');

  const baseCladdingMode = grammar.massing.baseCladdingMode ?? 'contrasting_base';
  const cornerTrimMode = grammar.massing.cornerTrimMode ?? 'auto';
  const awningSpanMode = grammar.massing.awningSpanMode ?? 'per_bay';
  const parapetStyle = grammar.massing.parapetStyle ?? 'flat_coping';
  const facadeRhythm = grammar.composition.facadeRhythm ?? 'punched_individual';
  const wantTallBladeSign = grammar.massing.tallBladeSign ?? false;
  const storefrontMode = grammar.massing.storefrontMode ?? 'punched_masonry';
  const corniceBracketPattern = grammar.massing.corniceBracketPattern ?? 'uniform';
  const wantAtticFriezeWindows = grammar.massing.atticFriezeWindows ?? false;
  const wantGraduatedWindowTaper = grammar.composition.graduatedWindowTaper ?? false;
  const isVernacularCorridor =
    baseCladdingMode === 'matching_brick_piers' ||
    cornerTrimMode === 'none' ||
    facadeRhythm === 'vertical_pier_spandrel';

  // --- PRIORITY 1: MANDATORY BASE ENVELOPE & GRAND CENTERPIECES (Highest Cost Items!) ---
  const heroDoorAsset = grammar.zones.base.doorQuery
    ? matcher.resolve(
        'door_base',
        grammar.zones.base.doorQuery,
        { occupancy: program.occupancy, eraRange: grammar.eraRange },
        {
          role: storefrontMode === 'continuous_cast_iron' ? 'primary' : 'centerpiece',
          mandatory: true,
          maxRemainingShare: 0.35,
        }
      )
    : matcher.resolveByTags(
        'door_base',
        'door',
        [styleTag, 'entrance'],
        grammar,
        program.occupancy,
        undefined,
        undefined,
        { role: 'centerpiece', mandatory: true, maxRemainingShare: 0.35 }
      );

  const entranceAwningAsset =
    isHistorical && wealth >= 0.28
      ? matcher.resolveByTags(
          'entrance_awning',
          'awning',
          ['historical', 'entrance'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'centerpiece', maxRemainingShare: 0.32 }
        )
      : null;

  // Centerpiece hero window (used on contrasting-base Beaux-Arts / traditional facades; skipped on restrained vernacular/loft facades!)
  const heroWindowAsset =
    isHistorical && !isVernacularCorridor && wealth >= 0.38
      ? matcher.resolveByTags(
          'win_hero_centerpiece',
          'window',
          ['historical', 'ornate', 'pedimented', 'beaux_arts'],
          grammar,
          program.occupancy,
          grammar.zones.shaft.openingWidth,
          grammar.zones.shaft.openingHeight,
          { role: 'centerpiece', maxRemainingShare: 0.32 }
        )
      : null;

  // Primary street field window (mandatory baseline window kit)
  const fieldWindowAsset = grammar.zones.shaft.windowQuery
    ? matcher.resolve(
        'win_shaft_field',
        grammar.zones.shaft.windowQuery,
        {
          occupancy: program.occupancy,
          eraRange: grammar.eraRange,
          targetWidth: grammar.zones.shaft.openingWidth,
          targetHeight: grammar.zones.shaft.openingHeight,
        },
        { role: 'primary', mandatory: true, maxRemainingShare: 0.28 }
      )
    : matcher.resolveByTags(
        'win_shaft_field',
        'window',
        [styleTag],
        grammar,
        program.occupancy,
        grammar.zones.shaft.openingWidth,
        grammar.zones.shaft.openingHeight,
        { role: 'primary', mandatory: true, maxRemainingShare: 0.28 }
      );

  // Secondary/alley window (value-engineered: economical kit or free reuse of fieldWindowAsset!)
  const alleyWindowAsset = matcher.resolveByTags(
    'win_alley_secondary',
    'window',
    [styleTag, isHistorical ? 'industrial_sash' : 'modern'],
    grammar,
    program.occupancy,
    grammar.zones.shaft.openingWidth,
    grammar.zones.shaft.openingHeight,
    { role: 'secondary', mandatory: true, maxRemainingShare: 0.14 }
  );

  // Crown centerpiece cartouche / date plaque centered above the entrance axis!
  const crownCartoucheAsset =
    isHistorical && !isVernacularCorridor && wealth >= 0.52
      ? matcher.resolveByTags(
          'crown_cartouche',
          'facade_ornament',
          ['historical', 'ornate', 'beaux_arts'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'centerpiece', maxRemainingShare: 0.24 }
        )
      : null;

  // Rooftop centerpiece cupola/belvedere (luxury landmark focal point on grand blocks!)
  const rooftopCupolaAsset =
    isHistorical && !isVernacularCorridor && wealth >= 0.62 && motifRng.chance(0.45 + wealth * 0.45)
      ? matcher.resolveByTags(
          'roof_cupola_centerpiece',
          'rooftop_cupola',
          ['historical', 'ornate'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'centerpiece', maxRemainingShare: 0.35 }
        )
      : null;

  // --- PRIORITY 2: PRIMARY STREET STOREFRONTS, BALCONIES, SIGNAGE & ARCHITECTURAL TRIM ---
  const primaryStorefrontAsset =
    storefrontMode === 'continuous_cast_iron'
      ? matcher.resolve(
          'storefront_base',
          {
            category: 'storefront',
            requiredTags: ['italianate'],
            preferredTags: ['historical', 'italianate', 'cast_iron'],
          },
          { occupancy: program.occupancy, eraRange: grammar.eraRange },
          { role: 'primary', mandatory: true, maxRemainingShare: 0.28 }
        )
      : grammar.zones.base.windowQuery && isVernacularCorridor
        ? matcher.resolveByTags(
            'storefront_base',
            'storefront',
            [styleTag, ...grammar.zones.base.windowQuery.preferredTags],
            grammar,
            program.occupancy,
            undefined,
            undefined,
            { role: 'primary', mandatory: true, maxRemainingShare: 0.28 }
          )
        : matcher.resolveByTags(
            'storefront_base',
            'storefront',
            [styleTag],
            grammar,
            program.occupancy,
            undefined,
            undefined,
            { role: 'primary', mandatory: true, maxRemainingShare: 0.28 }
          );

  const tallBladeSignAsset =
    isHistorical && wantTallBladeSign && program.totalFloors >= 3
      ? matcher.resolveByTags(
          'tall_blade_sign',
          'signage',
          ['historical', 'commercial', 'tall_blade'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'centerpiece', maxRemainingShare: 0.28 }
        )
      : null;

  const castIronColAsset =
    isHistorical && storefrontMode === 'continuous_cast_iron'
      ? matcher.resolveByTags(
          'cast_iron_storefront_col',
          'pilaster',
          ['historical', 'italianate', 'cast_iron', 'storefront_column'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'primary', maxRemainingShare: 0.22 }
        )
      : null;

  const atticFriezeWinAsset =
    isHistorical && wantAtticFriezeWindows
      ? matcher.resolveByTags(
          'attic_frieze_win',
          'facade_ornament',
          ['historical', 'italianate', 'attic_frieze', 'eyebrow_window'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'primary', maxRemainingShare: 0.22 }
        )
      : null;

  const friezePanelAsset =
    isHistorical && corniceBracketPattern === 'paired_clusters'
      ? matcher.resolveByTags(
          'cornice_frieze_panel',
          'facade_ornament',
          ['historical', 'italianate', 'frieze_panel', 'cornice'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'secondary', maxRemainingShare: 0.18 }
        )
      : null;

  const topStoryTaperWinAsset =
    isHistorical && wantGraduatedWindowTaper && program.totalFloors >= 3
      ? matcher.resolve(
          'win_top_taper',
          {
            category: 'window',
            requiredTags: ['italianate', 'top_story'],
            preferredTags: ['historical', 'italianate', 'top_story', 'hood_only'],
          },
          {
            occupancy: program.occupancy,
            eraRange: grammar.eraRange,
            targetWidth: grammar.zones.shaft.openingWidth,
            targetHeight: grammar.zones.shaft.openingHeight * 0.78,
          },
          { role: 'primary', maxRemainingShare: 0.22 }
        )
      : null;

  const signageAsset =
    isHistorical &&
    !tallBladeSignAsset &&
    storefrontMode !== 'continuous_cast_iron' &&
    program.occupancy !== 'residential' &&
    wealth >= 0.34 &&
    motifRng.chance(0.38 + wealth * 0.18)
      ? matcher.resolveByTags(
          'signage',
          'signage',
          [
            'historical',
            'commercial',
            ...(wealth >= 0.68 && !isVernacularCorridor && motifRng.chance(0.28)
              ? ['clock', 'beaux_arts']
              : []),
          ],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'primary', maxRemainingShare: 0.24 }
        )
      : null;

  const storefrontAwningAsset =
    isHistorical &&
    awningSpanMode === 'per_bay' &&
    wealth >= 0.36 &&
    motifRng.chance(0.45 + wealth * 0.35)
      ? matcher.resolveByTags(
          'storefront_awning',
          'awning',
          ['historical', 'storefront'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'primary', maxRemainingShare: 0.24 }
        )
      : null;

  const pilasterAsset =
    isHistorical &&
    cornerTrimMode !== 'none' &&
    cornerTrimMode !== 'quoins' &&
    wealth >= 0.48 &&
    motifRng.chance(0.45 + wealth * 0.4)
      ? matcher.resolveByTags(
          'pilaster',
          'pilaster',
          ['historical'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'primary', maxRemainingShare: 0.26 }
        )
      : null;

  const spandrelOrnAsset =
    isHistorical && !isVernacularCorridor && wealth >= 0.5 && motifRng.chance(0.4 + wealth * 0.45)
      ? matcher.resolveByTags(
          'spandrel_orn',
          'facade_ornament',
          ['historical'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'secondary', maxRemainingShare: 0.22 }
        )
      : null;

  const sconceAsset =
    wealth >= 0.24
      ? matcher.resolveByTags(
          'sconce',
          'sconce',
          [styleTag],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'primary', maxRemainingShare: 0.16 }
        )
      : null;

  // --- PRIORITY 3: UTILITY, SECONDARY ACCESSORIES & INTERIOR SILHOUETTES ---
  const flowerboxAsset =
    isHistorical && !isVernacularCorridor && wealth >= 0.46 && motifRng.chance(0.35 + wealth * 0.45)
      ? matcher.resolveByTags(
          'win_flowerbox',
          'window_accessory',
          ['historical', 'residential'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'secondary', maxRemainingShare: 0.18 }
        )
      : null;

  // Lower-wealth / older buildings favor retrofitted window ACs & exterior iron fire escapes!
  const windowAcAsset =
    isHistorical && wealth <= 0.58 && motifRng.chance(0.75 - wealth * 0.85)
      ? matcher.resolveByTags(
          'win_ac',
          'window_accessory',
          ['retrofitted'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'utility', maxRemainingShare: 0.18 }
        )
      : null;

  const secGrilleAsset =
    isHistorical && wealth <= 0.65 && motifRng.chance(0.55)
      ? matcher.resolveByTags(
          'win_sec_grille',
          'window_accessory',
          ['ground_floor'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'utility', maxRemainingShare: 0.18 }
        )
      : null;

  const useFireEscape =
    isHistorical && program.totalFloors >= 3 && wealth <= 0.72 && motifRng.chance(0.72 - wealth * 0.55);
  const fireEscapeLandingAsset = useFireEscape
    ? matcher.resolveByTags(
        'fire_escape_landing',
        'fire_escape',
        ['historical', 'cast_iron'],
        grammar,
        program.occupancy,
        undefined,
        undefined,
        { role: 'utility', maxRemainingShare: 0.25 }
      )
    : null;
  const fireEscapeDropAsset = useFireEscape
    ? matcher.resolve(
        'fire_escape_drop',
        { category: 'fire_escape', requiredTags: [], preferredTags: ['historical'] },
        { occupancy: program.occupancy, eraRange: grammar.eraRange, targetHeight: 2.9 },
        { role: 'utility', maxRemainingShare: 0.2 }
      )
    : null;

  const blindsAsset = matcher.resolveByTags(
    'interior_blinds',
    'interior_blinds',
    [styleTag, 'blinds'],
    grammar,
    program.occupancy,
    undefined,
    undefined,
    { role: 'utility', maxRemainingShare: 0.15 }
  );
  const curtainsAsset =
    wealth >= 0.35
      ? matcher.resolveByTags(
          'interior_curtains',
          'interior_curtains',
          [styleTag, 'curtains'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'secondary', maxRemainingShare: 0.18 }
        )
      : null;
  const intColumnAsset = matcher.resolveByTags(
    'interior_column',
    'interior_column',
    [styleTag],
    grammar,
    program.occupancy,
    undefined,
    undefined,
    { role: 'secondary', maxRemainingShare: 0.2 }
  );
  const intLightAsset = matcher.resolveByTags(
    'interior_light',
    'interior_light',
    [
      grammar.interior.dropCeiling ? 'troffer' : 'pendant',
      styleTag,
      ...(wealth >= 0.72 ? ['beaux_arts', 'ornate'] : []),
    ],
    grammar,
    program.occupancy,
    undefined,
    undefined,
    { role: wealth >= 0.7 ? 'primary' : 'utility', maxRemainingShare: 0.2 }
  );
  const radiatorAsset =
    wealth >= 0.25
      ? matcher.resolveByTags(
          'interior_radiator',
          'interior_radiator',
          ['historical'],
          grammar,
          program.occupancy,
          undefined,
          undefined,
          { role: 'utility', maxRemainingShare: 0.14 }
        )
      : null;

  const fireEscapeEdgeIdx =
    useFireEscape && massing.floors.length > 0
      ? (() => {
          const exps = massing.floors[0].edgeExposures;
          const roles = massing.floors[0].edgeRoles;
          const idx = exps.findIndex(
            (e, i) => roles[i] !== 'cheek' && (e === 'street_secondary' || e === 'alley')
          );
          return idx >= 0
            ? idx
            : exps.findIndex((e, i) => roles[i] !== 'cheek' && e === 'street_primary');
        })()
      : -1;
  // Switch between rusticated quoins and corner pilasters based on cornerTrimMode, wealth & seed!
  const usePilasterCorners =
    cornerTrimMode === 'pilasters'
      ? Boolean(pilasterAsset)
      : cornerTrimMode === 'auto' && isHistorical && Boolean(pilasterAsset) && motifRng.chance(0.55);
  // Low-wealth buildings value-engineer away balconies unless explicitly overridden by program.balconyMode!
  const effectiveBalconyMode: BalconyMode =
    program.balconyMode !== undefined
      ? program.balconyMode
      : wealth < 0.25
        ? 'none'
        : grammar.massing.defaultBalconyMode;

  let placedTallBladeSign = false;

  // 2. Compile Each Floor (Slabs, Floorplan, Interiors, Facades, Balconies, Loggias)
  for (const floor of massing.floors) {
    const zoneRule = getZoneRule(floor);
    const floorRng = rng.fork(`floor_${floor.floorIndex}`);
    const wallThick = zoneRule.wallThickness;
    const innerRing = offsetPolygonXZ(floor.outer, wallThick) ?? floor.outer;
    const slabH = 0.22;
    const ceilingH = 0.12;
    const ceilingGap = 0.08;
    const floorY = floor.elevation;
    const ceilingTopY = floor.elevation + floor.height - ceilingGap;
    const ceilingY = ceilingTopY - ceilingH;
    const clearTopY = ceilingY;
    const clearBottomY = floorY + slabH;

    // Structural floor slab (inset slightly inside exterior cladding) & ceiling slab (strictly below next slab/roof)
    const floorSlabOuter = offsetPolygonXZ(floor.outer, 0.035) ?? floor.outer;
    floorSlabB.addPolygonSlab(floorSlabOuter, floorY, floorY + slabH, floor.holes);
    if (program.generateInteriors) {
      ceilingB.addPolygonSlab(innerRing, ceilingY, ceilingTopY, floor.holes, true, false);
    }

    // Solve bay-aligned interior floorplan
    const fp = solveFloorplan(
      floor,
      program,
      grammar,
      wallThick,
      zoneRule.targetBayWidth,
      floorRng.fork('fp')
    );

    compiledFloors.push({
      floorIndex: floor.floorIndex,
      elevation: floor.elevation,
      height: floor.height,
      zone: floor.zone,
      outer: floor.outer,
      holes: floor.holes,
      rooms: fp.rooms,
    });
    allLights.push(...fp.lights);

    // Build interior partition walls, stair core, structural columns & lit ceiling fixtures
    if (program.generateInteriors) {
      for (const seg of fp.partitions) {
        intWallB.addPartitionWall(seg.a, seg.b, clearBottomY, clearTopY, 0.14);
      }

      if (fp.corePolygon) {
        // Core perimeter walls
        for (let i = 0; i < fp.corePolygon.length; i++) {
          const a = fp.corePolygon[i];
          const b = fp.corePolygon[(i + 1) % fp.corePolygon.length];
          stairCoreB.addPartitionWall(a, b, clearBottomY, clearTopY, 0.24);
        }
        // Physical interior stair flight inside core (visible in cutaway!)
        const cb = polygonBounds2D(fp.corePolygon);
        const steps = 10;
        const stepH = (floor.height - slabH) / steps;
        const stepD = Math.max(0.24, (cb.depth - 0.8) / steps);
        for (let s = 0; s < steps; s++) {
          const sy0 = clearBottomY + s * stepH;
          const sz0 = cb.minZ + 0.4 + s * stepD;
          stairCoreB.addBox(cb.minX + 0.35, sy0, sz0, cb.cx - 0.1, sy0 + stepH, sz0 + stepD);
        }
      }

      // Structural interior columns (highly visible behind commercial glass & double-height lobbies!)
      const colH = clearTopY - clearBottomY;
      for (const colPt of fp.interiorColumns) {
        if (intColumnAsset) {
          placeCatalogAsset(
            intColumnAsset,
            colPt[0],
            clearBottomY,
            colPt[1],
            0,
            1,
            { floor: floor.floorIndex, role: 'interior_column' },
            1,
            colH / intColumnAsset.bounds.height,
            1
          );
        } else {
          intWallB.addCylinder(colPt[0], colPt[1], clearBottomY, clearTopY, 0.22, 0.22, 12);
        }
      }

      // Interior room ceiling lights & glowing ceiling panels (makes dusk/night windows pop!)
      for (const light of fp.lights) {
        if (intLightAsset) {
          placeCatalogAsset(
            intLightAsset,
            light.position[0],
            clearTopY - intLightAsset.bounds.height,
            light.position[2],
            0,
            1,
            { floor: floor.floorIndex, roomId: light.roomId, role: 'interior_light' },
            1,
            1,
            1,
            light.isLit ? light.color : [0.45, 0.45, 0.48],
            light.isLit ? 1.0 : 0.0
          );
        }
        if (light.isLit) {
          const isWarm =
            light.roomType === 'apartment_living' ||
            light.roomType === 'apartment_bedroom' ||
            light.roomType === 'lobby' ||
            light.roomType === 'retail';
          const emB = isWarm ? warmEmissiveB : coolEmissiveB;
          const panelW = grammar.interior.dropCeiling ? 1.4 : 0.75;
          emB.addBox(
            light.position[0] - panelW * 0.5,
            clearTopY - 0.06,
            light.position[2] - panelW * 0.5,
            light.position[0] + panelW * 0.5,
            clearTopY - 0.01,
            light.position[2] + panelW * 0.5
          );
        }
      }
    }

    // Build exterior wall edges & bays
    const activeWallB =
      floor.zone === 'base' && baseCladdingMode === 'contrasting_base' ? baseWallB : extWallB;
    const useCurtainWall =
      grammar.wallSystem === 'curtain_wall' &&
      floor.zone !== 'mechanical';

    // Identify designated secondary/side edge for expressed_stair_tower motif
    const stairTowerEdgeIdx = floor.edgeExposures.findIndex(
      (e) => e === 'street_secondary' || e === 'courtyard' || e === 'alley'
    );

    for (let eIdx = 0; eIdx < floor.outer.length; eIdx++) {
      const outerA = floor.outer[eIdx];
      const outerB = floor.outer[(eIdx + 1) % floor.outer.length];
      const innerA = innerRing[eIdx];
      const innerB = innerRing[(eIdx + 1) % floor.outer.length];
      const exposure = floor.edgeExposures[eIdx] ?? 'street_primary';
      const edgeRole = floor.edgeRoles[eIdx] ?? 'standard';
      const edgeLen = edgeLength2D(outerA, outerB);
      const bays = fp.baysByEdge[eIdx] ?? [];
      const isChamferEdge = isChamferCornerEdgeXZ(floor.outer, eIdx);
      const isPrimaryEntranceEdge = eIdx === floor.primaryEntranceEdgeIndex;
      const isRecessedCenter =
        edgeRole === 'center_focal' &&
        (massing.appliedArticulation === 'center_inset' ||
          massing.appliedArticulation === 'flanking_pavilions');

      if (exposure === 'party_wall' || bays.length === 0) {
        // Blind party wall or solid cheek return wall (zero openings!)
        activeWallB.addThickWallWithOpenings(outerA, outerB, innerA, innerB, floorY, floorY + floor.height, []);
        continue;
      }

      // Floors opening directly onto a setback terrace deck never spawn cantilevered balconies or loggias!
      const floorBalconyMode: BalconyMode = floor.isSetbackStart ? 'none' : effectiveBalconyMode;
      const bayDecisions = resolveEdgeBayLayout({
        bayCount: bays.length,
        floorIndex: floor.floorIndex,
        totalFloors: program.totalFloors,
        zone: floor.zone,
        exposure,
        zoneRule,
        balconyMode: floorBalconyMode,
        composition,
        wallSystem: grammar.wallSystem,
        isChamferCornerEdge: isChamferEdge,
        isPrimaryEntranceEdge,
        isStairTowerEdge: eIdx === stairTowerEdgeIdx,
        edgeRole,
      });

      const dirX = (outerB[0] - outerA[0]) / edgeLen;
      const dirZ = (outerB[1] - outerA[1]) / edgeLen;
      const nOut = edgeOutwardNormalXZ(outerA, outerB);
      const nIn = edgeInwardNormalXZ(outerA, outerB);
      const wallPointAt = (u: number, inward = 0): Vec2 => [
        outerA[0] + dirX * u + nIn[0] * inward,
        outerA[1] + dirZ * u + nIn[1] * inward,
      ];

      // --- MECHANICAL FLOOR: Full-perimeter louvered ventilation wall ---
      if (floor.zone === 'mechanical') {
        const spandrelH = 0.45;
        const openings: WallOpening[] = bays.map((b) => ({
          u0: b.u0 + 0.14,
          u1: b.u1 - 0.14,
          v0: spandrelH,
          v1: floor.height - 0.32,
        }));
        activeWallB.addThickWallWithOpenings(
          outerA,
          outerB,
          innerA,
          innerB,
          floorY,
          floorY + floor.height,
          openings
        );
        // Horizontal architectural louver blades inside each mechanical bay
        for (const op of openings) {
          const slatCount = Math.max(4, Math.floor((op.v1 - op.v0) / 0.16));
          for (let s = 0; s < slatCount; s++) {
            const sy = floorY + op.v0 + (s + 0.5) * ((op.v1 - op.v0) / slatCount);
            const p0 = wallPointAt(op.u0, 0.08);
            const p1 = wallPointAt(op.u1, 0.08);
            metalB.addPartitionWall(p0, p1, sy - 0.035, sy + 0.035, 0.12);
          }
          // Vertical louver support mullions
          const pL = wallPointAt(op.u0, 0.12);
          const pR = wallPointAt(op.u1, 0.12);
          metalB.addBox(pL[0] - 0.04, floorY + op.v0, pL[1] - 0.04, pL[0] + 0.04, floorY + op.v1, pL[1] + 0.04);
          metalB.addBox(pR[0] - 0.04, floorY + op.v0, pR[1] - 0.04, pR[0] + 0.04, floorY + op.v1, pR[1] + 0.04);
        }
        continue;
      }

      // --- CURTAIN WALL SYSTEM ---
      if (useCurtainWall) {
        // Spandrel band hiding the floor slab edge (crucial architectural realism!)
        const spandrelTop = floor.zone === 'base' ? 0.25 : 0.72;
        const headerBand = 0.28;
        const glassY0 = floorY + spandrelTop;
        const glassY1 = floorY + floor.height - headerBand;

        // Solid opaque spandrel beam at floor slab level + thin top lintel beam
        if (spandrelTop > 0.26) {
          activeWallB.addThickWallWithOpenings(
            outerA,
            outerB,
            innerA,
            innerB,
            floorY,
            glassY0,
            []
          );
        }
        activeWallB.addThickWallWithOpenings(
          outerA,
          outerB,
          innerA,
          innerB,
          glassY1,
          floorY + floor.height,
          []
        );

        // Corner solid pilasters
        const firstU = bays[0].u0;
        const lastU = bays[bays.length - 1].u1;
        if (firstU > 0.05) {
          activeWallB.addThickWallWithOpenings(
            outerA,
            wallPointAt(firstU),
            innerA,
            wallPointAt(firstU, wallThick),
            glassY0,
            glassY1,
            []
          );
        }
        if (edgeLen - lastU > 0.05) {
          activeWallB.addThickWallWithOpenings(
            wallPointAt(lastU),
            outerB,
            wallPointAt(lastU, wallThick),
            innerB,
            glassY0,
            glassY1,
            []
          );
        }

        const curtainAsset = matcher.resolveByTags(
          `curtain_${floor.zone}`,
          'curtain_module',
          ['modern', floor.zone === 'base' ? 'lobby' : 'office'],
          grammar,
          program.occupancy,
          zoneRule.targetBayWidth,
          glassY1 - glassY0
        );
        const balcRailAsset = matcher.resolveByTags(
          `balc_rail_${floor.zone}`,
          'balcony_railing',
          ['modern', 'glass'],
          grammar,
          program.occupancy
        );

        for (let bi = 0; bi < bays.length; bi++) {
          const bay = bays[bi];
          const decision = bayDecisions[bi];
          const bayType: BayType = decision.bayType;

          // Vertical curtain mullion fin at left & right of bay
          const mL = wallPointAt(bay.u0, 0.04);
          const mR = wallPointAt(bay.u1, 0.04);
          metalB.addPartitionWall(
            [mL[0] + nOut[0] * 0.14, mL[1] + nOut[1] * 0.14],
            [mL[0] - nOut[0] * 0.12, mL[1] - nOut[1] * 0.12],
            floorY,
            floorY + floor.height,
            0.09
          );
          if (bi === bays.length - 1) {
            metalB.addPartitionWall(
              [mR[0] + nOut[0] * 0.14, mR[1] + nOut[1] * 0.14],
              [mR[0] - nOut[0] * 0.12, mR[1] - nOut[1] * 0.12],
              floorY,
              floorY + floor.height,
              0.09
            );
          }

          // Intermediate transom bar
          const transomY = glassY0 + (glassY1 - glassY0) * 0.72;
          metalB.addPartitionWall(
            wallPointAt(bay.u0, 0.02),
            wallPointAt(bay.u1, 0.02),
            transomY - 0.035,
            transomY + 0.035,
            0.12
          );

          if (bayType === 'loggia' && floor.zone !== 'base' && !floor.isSetbackStart && edgeLen > 5) {
            // Recessed modern loggia carved inward!
            const loggiaD = grammar.massing.loggiaDepth;
            const p0 = wallPointAt(bay.u0 + 0.06, 0);
            const p1 = wallPointAt(bay.u1 - 0.06, 0);
            const b0 = wallPointAt(bay.u0 + 0.06, loggiaD);
            const b1 = wallPointAt(bay.u1 - 0.06, loggiaD);
            // Side reveal walls of loggia
            activeWallB.addPartitionWall(p0, b0, clearBottomY, clearTopY, 0.18);
            activeWallB.addPartitionWall(p1, b1, clearBottomY, clearTopY, 0.18);
            // Recessed sliding glass door at back of loggia
            addGlassPane(outerA, outerB, bay.u0 + 0.1, bay.u1 - 0.1, clearBottomY, clearTopY, loggiaD);
            // Flush outer glass/metal guardrail
            metalB.addPartitionWall(p0, p1, clearBottomY + 1.04, clearBottomY + 1.1, 0.06);
            addGlassPane(outerA, outerB, bay.u0 + 0.1, bay.u1 - 0.1, clearBottomY + 0.06, clearBottomY + 1.04, 0.04);
            balconyCount++;
            windowCount++;
          } else {
            // Standard curtain wall glass + optional catalog mullion detail
            addGlassPane(outerA, outerB, bay.u0 + 0.05, bay.u1 - 0.05, glassY0, glassY1, 0.09);
            windowCount++;

            if (curtainAsset) {
              const cx = wallPointAt(bay.centerU, 0.04);
              const sx = (bay.width - 0.08) / curtainAsset.bounds.width;
              const sy = (glassY1 - glassY0) / curtainAsset.bounds.height;
              placeCatalogAsset(
                curtainAsset,
                cx[0],
                glassY0,
                cx[1],
                nOut[0],
                nOut[1],
                { floor: floor.floorIndex, roomId: bay.roomId, role: 'curtain_module', edgeIndex: eIdx },
                sx,
                sy,
                1
              );
            }

            // Optional cantilevered modern balcony (never on a setback terrace deck floor!)
            if (bayType === 'balcony' && floor.zone !== 'base' && !floor.isSetbackStart && exposure !== 'alley') {
              const balcDepth = isRecessedCenter
                ? Math.min(grammar.massing.balconyDepth, Math.max(0.82, massing.articulationDepth - 0.24))
                : grammar.massing.balconyDepth;
              const balcU0 = isRecessedCenter ? Math.max(0.24, bay.u0 + 0.12) : bay.u0 + 0.12;
              const balcU1 = isRecessedCenter ? Math.min(edgeLen - 0.24, bay.u1 - 0.12) : bay.u1 - 0.12;
              buildCantileveredBalcony({
                outerA,
                outerB,
                u0: balcU0,
                u1: balcU1,
                floorY,
                depth: balcDepth,
                isHistorical: false,
                balconySlabB,
                metalB,
                glassB,
                balcRailAsset,
                bracketAsset: null,
                placeCatalogAsset,
                floorIndex: floor.floorIndex,
                edgeIndex: eIdx,
              });
              balconyCount++;
            }

            // Interior office roller blinds / residential blinds behind curtain glass
            if (program.generateInteriors && floor.zone !== 'base') {
              placeInteriorWindowTreatment({
                wallPointAt,
                centerU: bay.centerU,
                openW: bay.width - 0.25,
                openY0: glassY0,
                openY1: glassY1,
                wallThick,
                nOut,
                grammar,
                rng: floorRng,
                blindsAsset,
                curtainsAsset,
                placeCatalogAsset,
                floorIndex: floor.floorIndex,
                roomId: bay.roomId,
                edgeIndex: eIdx,
              });
            }
          }
        }
        continue;
      }

      // --- PUNCHED MASONRY WALL SYSTEM (Historical Residential/Commercial & Modern Mid-Rise) ---
      const storefrontAsset = primaryStorefrontAsset;
      const doorAsset = heroDoorAsset;
      const balcRailAsset =
        effectiveBalconyMode !== 'none'
          ? zoneRule.balconyQuery
            ? matcher.resolve(
                'balc_railing',
                zoneRule.balconyQuery,
                { occupancy: program.occupancy, eraRange: grammar.eraRange },
                { role: wealth >= 0.7 ? 'centerpiece' : 'primary', maxRemainingShare: 0.35 }
              )
            : matcher.resolveByTags(
                'balc_railing',
                'balcony_railing',
                [styleTag],
                grammar,
                program.occupancy,
                undefined,
                undefined,
                { role: wealth >= 0.7 ? 'centerpiece' : 'primary', maxRemainingShare: 0.35 }
              )
          : null;
      const balcBracketAsset =
        isHistorical && balcRailAsset
          ? matcher.resolveByTags(
              'balc_bracket',
              'balcony_bracket',
              ['historical'],
              grammar,
              program.occupancy,
              undefined,
              undefined,
              { role: 'primary', maxRemainingShare: 0.25 }
            )
          : null;

      const openings: WallOpening[] = [];
      const isPianoNobileFloor =
        composition.rules.pianoNobileEmphasis && floor.floorIndex === 1 && floor.zone !== 'base';
      const isTopStory = floor.floorIndex === massing.floors.length - 1;
      const isContinuousCastIronEdge =
        storefrontMode === 'continuous_cast_iron' &&
        floor.zone === 'base' &&
        exposure === 'street_primary' &&
        bays.length >= 2;

      for (let bi = 0; bi < bays.length; bi++) {
        const bay = bays[bi];
        const decision = bayDecisions[bi];
        const bayType: BayType = decision.bayType;

        if (bayType === 'solid') continue;

        const maxOpenW = Math.max(0.65, bay.width - zoneRule.minPierWidth);
        // Lock standard window widths consistently across all street edges; only intentional hero/storefront/loggia bays widen
        const standardW = Math.min(zoneRule.openingWidth, maxOpenW);
        const heroW = Math.min(zoneRule.openingWidth * 1.32, maxOpenW);
        let v0 = zoneRule.sillHeight;
        let v1 = Math.min(
          floor.height - 0.28,
          zoneRule.sillHeight + zoneRule.openingHeight + (isPianoNobileFloor ? 0.14 : 0)
        );

        // Graduated Italianate upper-story window height taper (tall 2nd floor -> shorter top story under cornice!)
        if (
          wantGraduatedWindowTaper &&
          floor.zone !== 'base' &&
          program.totalFloors >= 3 &&
          bayType === 'window'
        ) {
          const progress = (floor.floorIndex - 1) / Math.max(1, program.totalFloors - 2);
          const taperMult = 1.08 - progress * 0.28;
          const extraSill = progress * 0.16;
          const topClear = isTopStory && wantAtticFriezeWindows ? 0.92 : isTopStory ? 0.62 : 0.34;
          v0 = Math.min(floor.height - 1.25, zoneRule.sillHeight + extraSill);
          v1 = Math.min(floor.height - topClear, v0 + zoneRule.openingHeight * taperMult);
        }

        if (bayType === 'entrance') {
          v0 = 0.0;
          v1 = Math.min(floor.height - 0.35, Math.max(2.6, zoneRule.openingHeight + 0.5));
        } else if (bayType === 'storefront') {
          v0 = 0.42;
          v1 = Math.min(floor.height - 0.32, Math.max(2.8, zoneRule.openingHeight + 0.4));
        } else if (bayType === 'balcony' || bayType === 'loggia') {
          v0 = slabH;
          v1 = Math.min(floor.height - 0.28, Math.max(2.35, zoneRule.sillHeight + zoneRule.openingHeight));
        } else if (decision.isStairTowerRibbon) {
          // Deliberate floor-to-ceiling expressed stairwell glazing ribbon!
          v0 = slabH + 0.05;
          v1 = floor.height - 0.22;
        } else if (
          bay.roomType === 'stairwell' &&
          (!composition.rules.restrictStairwellOffsetToAlley ||
            exposure === 'alley' ||
            exposure === 'courtyard')
        ) {
          // Alley/courtyard stairwell offset window (never breaks primary street symmetry!)
          v0 = Math.max(0.35, zoneRule.sillHeight - 0.3);
          v1 = Math.min(floor.height - 0.22, v0 + Math.min(2.2, zoneRule.openingHeight + 0.25));
        }

        const effectiveW =
          bayType === 'storefront' || bayType === 'loggia'
            ? Math.max(standardW, bay.width - Math.min(0.45, zoneRule.minPierWidth))
            : bayType === 'entrance' && edgeRole === 'center_focal'
              ? Math.min(Math.max(standardW, 1.58), Math.max(1.22, bay.width - 0.28))
              : decision.isHeroBay && isChamferEdge && bays.length === 1
                ? heroW
                : standardW;

        // Hard proportion guard: never squash a window mesh horizontally into a narrow sliver wall!
        const minAcceptableW =
          bayType === 'entrance' || bayType === 'storefront'
            ? 0.95
            : Math.min(1.05, zoneRule.openingWidth * 0.78);
        if (!isChamferEdge && effectiveW < minAcceptableW) {
          continue;
        }

        const u0 = bay.centerU - effectiveW * 0.5;
        const u1 = bay.centerU + effectiveW * 0.5;
        openings.push({ u0, u1, v0, v1 });
        windowCount++;

        const centerPt = wallPointAt(bay.centerU, 0);

        // Place catalog opening assembly & glass pane
        if (bayType === 'entrance') {
          if (doorAsset) {
            placeCatalogAsset(
              doorAsset,
              centerPt[0],
              floorY + v0,
              centerPt[1],
              nOut[0],
              nOut[1],
              { floor: floor.floorIndex, roomId: bay.roomId, role: 'entrance_door', edgeIndex: eIdx },
              effectiveW / doorAsset.bounds.width,
              (v1 - v0) / doorAsset.bounds.height,
              1
            );
          }
          addGlassPane(outerA, outerB, u0 + 0.14, u1 - 0.14, floorY + 0.9, floorY + v1 - 0.12, wallThick * 0.55);

          // Entry marquee / canopy hood (skip when a continuous storefront awning spans over the shop & door, or on continuous cast-iron storefronts!)
          const hoodY = floorY + v1 + 0.04;
          const maxHoodDepth = isRecessedCenter ? Math.max(0.7, massing.articulationDepth - 0.15) : 1.5;
          if (
            awningSpanMode !== 'continuous_storefront' &&
            awningSpanMode !== 'none' &&
            storefrontMode !== 'continuous_cast_iron'
          ) {
            if (entranceAwningAsset) {
              const rawSx = Math.min(1.35, Math.max(0.85, (effectiveW + 0.7) / entranceAwningAsset.bounds.width));
              const maxSx = isRecessedCenter
                ? Math.max(0.65, (edgeLen - 0.6) / entranceAwningAsset.bounds.width)
                : rawSx;
              const awningSz = isRecessedCenter
                ? Math.min(1, Math.max(0.55, maxHoodDepth / Math.max(0.4, entranceAwningAsset.bounds.depth)))
                : 1;
              placeCatalogAsset(
                entranceAwningAsset,
                centerPt[0],
                hoodY - 0.12,
                centerPt[1],
                nOut[0],
                nOut[1],
                { floor: floor.floorIndex, role: 'entrance_marquee', edgeIndex: eIdx },
                Math.min(rawSx, maxSx),
                1,
                awningSz
              );
            } else {
              const hU0 = isRecessedCenter ? Math.max(0.24, u0 - 0.22) : u0 - 0.25;
              const hU1 = isRecessedCenter ? Math.min(edgeLen - 0.24, u1 + 0.22) : u1 + 0.25;
              const hoodProj = Math.min(0.85, maxHoodDepth);
              const hA = wallPointAt(hU0, -hoodProj);
              const hB = wallPointAt(hU1, -hoodProj);
              const hC = wallPointAt(hU1, 0.05);
              const hD = wallPointAt(hU0, 0.05);
              metalB.addPolygonSlab([hD, hA, hB, hC], hoodY + 0.04, hoodY + 0.18);
            }
          }

          if (sconceAsset) {
            const sL = wallPointAt(Math.max(0.18, u0 - 0.2), -0.02);
            const sR = wallPointAt(Math.min(edgeLen - 0.18, u1 + 0.2), -0.02);
            placeCatalogAsset(sconceAsset, sL[0], floorY + 2.1, sL[1], nOut[0], nOut[1], {
              floor: floor.floorIndex,
              role: 'sconce',
              edgeIndex: eIdx,
            });
            placeCatalogAsset(sconceAsset, sR[0], floorY + 2.1, sR[1], nOut[0], nOut[1], {
              floor: floor.floorIndex,
              role: 'sconce',
              edgeIndex: eIdx,
            });
          }

          // Raised base stoop steps if building has a raised foundation
          if (grammar.massing.raisedBaseHeight > 0.15) {
            const stepCount = Math.max(2, Math.ceil(grammar.massing.raisedBaseHeight / 0.18));
            const sH = grammar.massing.raisedBaseHeight / stepCount;
            const maxStoopRun = isRecessedCenter ? Math.max(0.65, massing.articulationDepth - 0.12) : stepCount * 0.34;
            const stepRun = Math.min(0.34, maxStoopRun / stepCount);
            const stU0 = isRecessedCenter ? Math.max(0.22, u0 - 0.25) : u0 - 0.35;
            const stU1 = isRecessedCenter ? Math.min(edgeLen - 0.22, u1 + 0.25) : u1 + 0.35;
            for (let st = 0; st < stepCount; st++) {
              const runOut = (stepCount - st) * stepRun;
              const p0 = wallPointAt(stU0, 0);
              const p1 = wallPointAt(stU0, -runOut);
              const p2 = wallPointAt(stU1, -runOut);
              const p3 = wallPointAt(stU1, 0);
              trimB.addPolygonSlab([p0, p1, p2, p3], st * sH, (st + 1) * sH);
            }
          }
        } else if (bayType === 'storefront') {
          if (storefrontAsset) {
            placeCatalogAsset(
              storefrontAsset,
              centerPt[0],
              floorY + v0,
              centerPt[1],
              nOut[0],
              nOut[1],
              { floor: floor.floorIndex, roomId: bay.roomId, role: 'storefront', edgeIndex: eIdx },
              effectiveW / storefrontAsset.bounds.width,
              (v1 - v0) / storefrontAsset.bounds.height,
              1
            );
          }
          addGlassPane(outerA, outerB, u0 + 0.08, u1 - 0.08, floorY + v0 + 0.08, floorY + v1 - 0.08, wallThick * 0.45);
          // Optional classic fabric/retractable storefront awning over ground-floor commercial bays!
          if (storefrontAwningAsset && (exposure === 'street_primary' || exposure === 'street_secondary')) {
            placeCatalogAsset(
              storefrontAwningAsset,
              centerPt[0],
              floorY + v1 - 0.58,
              centerPt[1],
              nOut[0],
              nOut[1],
              { floor: floor.floorIndex, role: 'storefront_awning', edgeIndex: eIdx },
              effectiveW / storefrontAwningAsset.bounds.width,
              1,
              1
            );
          }
        } else if (bayType === 'loggia') {
          const loggiaD = grammar.massing.loggiaDepth;
          const p0 = wallPointAt(u0, 0);
          const p1 = wallPointAt(u1, 0);
          const b0 = wallPointAt(u0, loggiaD);
          const b1 = wallPointAt(u1, loggiaD);
          activeWallB.addPartitionWall(p0, b0, floorY + v0, floorY + v1, 0.18);
          activeWallB.addPartitionWall(p1, b1, floorY + v0, floorY + v1, 0.18);
          addGlassPane(outerA, outerB, u0 + 0.08, u1 - 0.08, floorY + v0, floorY + v1, loggiaD);
          // Recessed vertical door mullion
          const midBack = wallPointAt(bay.centerU, loggiaD);
          metalB.addBox(midBack[0] - 0.035, floorY + v0, midBack[1] - 0.035, midBack[0] + 0.035, floorY + v1, midBack[1] + 0.035);
          // Flush outer guardrail
          buildRailingSegment(p0, p1, floorY + v0, 1.08, metalB);
          balconyCount++;
        } else if (bayType === 'bay_window') {
          // Projecting 3-sided architectural bay window (oriel)
          const proj = 0.68;
          const pL = wallPointAt(u0, 0);
          const pR = wallPointAt(u1, 0);
          const fL = wallPointAt(u0 + 0.22, -proj);
          const fR = wallPointAt(u1 - 0.22, -proj);
          // Base corbel & cap slab
          trimB.addPolygonSlab([pL, fL, fR, pR], floorY + v0 - 0.22, floorY + v0);
          metalB.addPolygonSlab([pL, fL, fR, pR], floorY + v1, floorY + v1 + 0.2);
          // Corner vertical posts & glass on all 3 projecting faces
          for (const post of [fL, fR]) {
            trimB.addBox(post[0] - 0.07, floorY + v0, post[1] - 0.07, post[0] + 0.07, floorY + v1, post[1] + 0.07);
          }
          glassB.addQuad([fL[0], floorY + v0, fL[1]], [fR[0], floorY + v0, fR[1]], [fR[0], floorY + v1, fR[1]], [fL[0], floorY + v1, fL[1]]);
          glassB.addQuad([pL[0], floorY + v0, pL[1]], [fL[0], floorY + v0, fL[1]], [fL[0], floorY + v1, fL[1]], [pL[0], floorY + v1, pL[1]]);
          glassB.addQuad([fR[0], floorY + v0, fR[1]], [pR[0], floorY + v0, pR[1]], [pR[0], floorY + v1, pR[1]], [fR[0], floorY + v1, fR[1]]);
        } else {
          // Centerpiece-first window selection:
          // - Center/hero axis & chamfered corner bays get the ornate centerpiece `heroWindowAsset`!
          // - Flanking primary street bays get `fieldWindowAsset`.
          // - Secondary/alley bays value-engineer to economical `alleyWindowAsset` when budget is tight/moderate!
          const isCenterOrHero =
            decision.isHeroBay ||
            isChamferEdge ||
            (isPrimaryEntranceEdge &&
              (edgeRole === 'center_focal' || bi === Math.floor(bays.length / 2)));
          const chosenWinAsset =
            isTopStory && wantGraduatedWindowTaper && topStoryTaperWinAsset && exposure !== 'alley'
              ? topStoryTaperWinAsset
              : isCenterOrHero && heroWindowAsset
                ? heroWindowAsset
                : exposure === 'alley' || (exposure === 'street_secondary' && wealth < 0.55)
                  ? alleyWindowAsset ?? fieldWindowAsset
                  : fieldWindowAsset;

          if (chosenWinAsset) {
            placeCatalogAsset(
              chosenWinAsset,
              centerPt[0],
              floorY + v0,
              centerPt[1],
              nOut[0],
              nOut[1],
              { floor: floor.floorIndex, roomId: bay.roomId, role: isCenterOrHero ? 'hero_window' : 'window', edgeIndex: eIdx },
              effectiveW / chosenWinAsset.bounds.width,
              (v1 - v0) / chosenWinAsset.bounds.height,
              1
            );
          }

          // Crown centerpiece heraldic cartouche / date plaque centered right above the top street hero window!
          if (
            crownCartoucheAsset &&
            floor.floorIndex === massing.floors.length - 1 &&
            isCenterOrHero &&
            (exposure === 'street_primary' || isChamferEdge)
          ) {
            placeCatalogAsset(
              crownCartoucheAsset,
              centerPt[0],
              floorY + v1 + 0.08,
              centerPt[1],
              nOut[0],
              nOut[1],
              { floor: floor.floorIndex, role: 'crown_cartouche', edgeIndex: eIdx },
              0.78,
              0.78,
              1
            );
          }
          addGlassPane(outerA, outerB, u0 + 0.07, u1 - 0.07, floorY + v0 + 0.06, floorY + v1 - 0.06, wallThick * 0.42);

          // Optional exterior NYC fire escape stack on designated bay (floors 1..N-1)
          const isFireEscapeSlot =
            useFireEscape &&
            eIdx === fireEscapeEdgeIdx &&
            floor.floorIndex >= 1 &&
            bayType === 'window' &&
            bi === Math.floor(bays.length / 2);
          if (isFireEscapeSlot && fireEscapeLandingAsset) {
            const feAsset =
              floor.floorIndex === 1 && fireEscapeDropAsset
                ? fireEscapeDropAsset
                : fireEscapeLandingAsset;
            placeCatalogAsset(
              feAsset,
              centerPt[0],
              floorY,
              centerPt[1],
              nOut[0],
              nOut[1],
              { floor: floor.floorIndex, role: 'fire_escape', edgeIndex: eIdx }
            );
          }

          // Optional window sill flowerbox, retrofitted AC unit, or ground-floor security grille
          if (bayType === 'window' && !isFireEscapeSlot) {
            if (floor.floorIndex === 0 && secGrilleAsset && exposure !== 'street_primary') {
              placeCatalogAsset(
                secGrilleAsset,
                centerPt[0],
                floorY + v0 + 0.04,
                centerPt[1],
                nOut[0],
                nOut[1],
                { floor: floor.floorIndex, role: 'window_security_grille', edgeIndex: eIdx },
                effectiveW / secGrilleAsset.bounds.width,
                Math.min(1, (v1 - v0 - 0.1) / secGrilleAsset.bounds.height),
                1
              );
            } else if (floor.floorIndex >= 1 && exposure !== 'alley') {
              if (flowerboxAsset && floorRng.chance(0.42)) {
                placeCatalogAsset(
                  flowerboxAsset,
                  centerPt[0],
                  floorY + v0 - 0.14,
                  centerPt[1],
                  nOut[0],
                  nOut[1],
                  { floor: floor.floorIndex, role: 'window_flowerbox', edgeIndex: eIdx }
                );
              } else if (windowAcAsset && floorRng.chance(0.16)) {
                placeCatalogAsset(
                  windowAcAsset,
                  centerPt[0],
                  floorY + v0 + 0.04,
                  centerPt[1],
                  nOut[0],
                  nOut[1],
                  { floor: floor.floorIndex, role: 'window_ac', edgeIndex: eIdx }
                );
              }
            }
          }

          // Decorative terracotta/cast-iron spandrel medallion or panel below upper shaft windows!
          if (
            spandrelOrnAsset &&
            floor.floorIndex >= 2 &&
            bayType === 'window' &&
            exposure !== 'alley' &&
            v0 >= 0.72
          ) {
            placeCatalogAsset(
              spandrelOrnAsset,
              centerPt[0],
              floorY + 0.12,
              centerPt[1],
              nOut[0],
              nOut[1],
              { floor: floor.floorIndex, role: 'spandrel_ornament', edgeIndex: eIdx },
              Math.min(1.1, effectiveW / spandrelOrnAsset.bounds.width),
              Math.min(1.0, (v0 - 0.2) / spandrelOrnAsset.bounds.height),
              1
            );
          }

          if (bayType === 'balcony' && !floor.isSetbackStart && exposure !== 'alley') {
            const balcDepth = isRecessedCenter
              ? Math.min(grammar.massing.balconyDepth, Math.max(0.82, massing.articulationDepth - 0.24))
              : grammar.massing.balconyDepth;
            const balcU0 = isRecessedCenter ? Math.max(0.24, u0 - 0.14) : u0 - 0.2;
            const balcU1 = isRecessedCenter ? Math.min(edgeLen - 0.24, u1 + 0.14) : u1 + 0.2;
            buildCantileveredBalcony({
              outerA,
              outerB,
              u0: balcU0,
              u1: balcU1,
              floorY,
              depth: balcDepth,
              isHistorical,
              balconySlabB,
              metalB,
              glassB,
              balcRailAsset,
              bracketAsset: balcBracketAsset,
              placeCatalogAsset,
              floorIndex: floor.floorIndex,
              edgeIndex: eIdx,
            });
            balconyCount++;
          }

          // Interior blinds / curtains & radiator behind masonry window
          if (program.generateInteriors) {
            placeInteriorWindowTreatment({
              wallPointAt,
              centerU: bay.centerU,
              openW: effectiveW,
              openY0: floorY + v0,
              openY1: floorY + v1,
              wallThick,
              nOut,
              grammar,
              rng: floorRng,
              blindsAsset,
              curtainsAsset,
              placeCatalogAsset,
              floorIndex: floor.floorIndex,
              roomId: bay.roomId,
              edgeIndex: eIdx,
            });

            if (isHistorical && radiatorAsset && bayType === 'window' && v0 >= 0.72) {
              const radPt = wallPointAt(bay.centerU, wallThick + 0.16);
              placeCatalogAsset(
                radiatorAsset,
                radPt[0],
                clearBottomY,
                radPt[1],
                -nOut[0],
                -nOut[1],
                { floor: floor.floorIndex, roomId: bay.roomId, role: 'interior_radiator', edgeIndex: eIdx }
              );
            }
          }
        }
      }

      // Build watertight thick masonry wall with all punched openings & recessed reveals!
      // For continuous cast-iron storefronts, merge ground-floor street openings into ONE continuous
      // wall-to-wall shopfront bay divided by slender fluted cast-iron columns & crowned by an entablature!
      const wallOpenings: WallOpening[] =
        isContinuousCastIronEdge && openings.length >= 2
          ? [
              {
                u0: Math.max(0.32, bays[0].u0 - 0.08),
                u1: Math.min(edgeLen - 0.32, bays[bays.length - 1].u1 + 0.08),
                v0: 0.0,
                v1: Math.min(floor.height - 0.52, Math.max(3.15, zoneRule.openingHeight + 0.3)),
              },
            ]
          : openings;

      activeWallB.addThickWallWithOpenings(
        outerA,
        outerB,
        innerA,
        innerB,
        floorY,
        floorY + floor.height,
        wallOpenings
      );

      if (isContinuousCastIronEdge && wallOpenings.length === 1) {
        const ciOpen = wallOpenings[0];
        const colH = ciOpen.v1;
        const colUs: number[] = [ciOpen.u0 + 0.08];
        for (let bi = 0; bi < bays.length - 1; bi++) {
          colUs.push((bays[bi].u1 + bays[bi + 1].u0) * 0.5);
        }
        colUs.push(ciOpen.u1 - 0.08);

        for (const cu of colUs) {
          const cPt = wallPointAt(cu, 0.02);
          if (castIronColAsset) {
            placeCatalogAsset(
              castIronColAsset,
              cPt[0],
              floorY,
              cPt[1],
              nOut[0],
              nOut[1],
              { floor: floor.floorIndex, role: 'cast_iron_column', edgeIndex: eIdx },
              1,
              colH / castIronColAsset.bounds.height,
              1
            );
          } else {
            trimB.addCylinder(cPt[0], cPt[1], floorY, floorY + colH, 0.11, 0.1, 12);
          }
        }
        // Projecting classical storefront entablature beam + end consoles spanning full street facade!
        const entY0 = floorY + ciOpen.v1 - 0.04;
        const entY1 = floorY + floor.height + 0.02;
        const e0 = wallPointAt(0.08, 0.02);
        const e1 = wallPointAt(edgeLen - 0.08, 0.02);
        const e2 = wallPointAt(edgeLen - 0.08, -0.26);
        const e3 = wallPointAt(0.08, -0.26);
        trimB.addPolygonSlab([e0, e3, e2, e1], entY0, entY1, [], true, true);
        // Projecting crown lip on top of storefront entablature
        const c0 = wallPointAt(0.04, 0.02);
        const c1 = wallPointAt(edgeLen - 0.04, 0.02);
        const c2 = wallPointAt(edgeLen - 0.04, -0.38);
        const c3 = wallPointAt(0.04, -0.38);
        trimB.addPolygonSlab([c0, c3, c2, c1], entY1 - 0.14, entY1 + 0.04, [], true, true);
      }

      // --- ITALIANATE ATTIC FRIEZE EYEBROW WINDOWS (mounted in the tall frieze band directly below the overhanging cornice!) ---
      if (
        atticFriezeWinAsset &&
        isTopStory &&
        (exposure === 'street_primary' || exposure === 'street_secondary') &&
        bays.length >= 2
      ) {
        // When paired Italianate brackets lift the crowning cornice to the top of the parapet frieze,
        // mount the paired arched eyebrow windows right in the sunlit frieze band [floorTop + 0.12 .. floorTop + 0.68]!
        const useTallFriezeBand =
          corniceBracketPattern === 'paired_clusters' &&
          roofType === 'flat_parapet' &&
          grammar.massing.parapetHeight >= 0.75;
        const friezeY = useTallFriezeBand
          ? floorY + floor.height + 0.12
          : floorY + floor.height - 0.68;
        for (const bay of bays) {
          const fPt = wallPointAt(bay.centerU, 0);
          placeCatalogAsset(
            atticFriezeWinAsset,
            fPt[0],
            friezeY,
            fPt[1],
            nOut[0],
            nOut[1],
            { floor: floor.floorIndex, role: 'attic_frieze_window', edgeIndex: eIdx },
            Math.min(1.12, Math.max(0.78, (bay.width * 0.62) / atticFriezeWinAsset.bounds.width)),
            1,
            1
          );
        }
      }

      // --- VERTICAL PIER-AND-SPANDREL FACADE RHYTHM (1910s Brick Loft / IMMUTA style!) ---
      if (
        facadeRhythm === 'vertical_pier_spandrel' &&
        (exposure === 'street_primary' || exposure === 'street_secondary') &&
        bays.length >= 2
      ) {
        const pierProj = 0.2;
        const pierHalfW = 0.16;
        const pierUs: number[] = [bays[0].u0];
        for (let bi = 0; bi < bays.length; bi++) {
          pierUs.push(bays[bi].u1);
        }
        for (const pu of pierUs) {
          const p0 = wallPointAt(Math.max(0.08, pu - pierHalfW), 0);
          const p1 = wallPointAt(Math.min(edgeLen - 0.08, pu + pierHalfW), 0);
          const p2 = wallPointAt(Math.min(edgeLen - 0.08, pu + pierHalfW), -pierProj);
          const p3 = wallPointAt(Math.max(0.08, pu - pierHalfW), -pierProj);
          extWallB.addPolygonSlab([p0, p3, p2, p1], floorY, floorY + floor.height, [], true, true);
        }
        // Recessed dark metal spandrel panel between projecting brick piers on upper floors
        if (floor.zone !== 'base') {
          for (const op of openings) {
            const s0 = wallPointAt(op.u0 - 0.04, 0.02);
            const s1 = wallPointAt(op.u1 + 0.04, 0.02);
            const s2 = wallPointAt(op.u1 + 0.04, -0.05);
            const s3 = wallPointAt(op.u0 - 0.04, -0.05);
            if (op.v0 > 0.15) {
              metalB.addPolygonSlab([s0, s3, s2, s1], floorY + 0.02, floorY + op.v0 - 0.02, [], true, true);
            }
          }
        }
      }

      // --- CONTINUOUS MULTI-BAY SLOPED STOREFRONT AWNING (1900s Taxpayer / Main Street!) ---
      if (
        awningSpanMode === 'continuous_storefront' &&
        floor.floorIndex === 0 &&
        (exposure === 'street_primary' || exposure === 'street_secondary') &&
        bays.length >= 1
      ) {
        let runStart = -1;
        for (let bi = 0; bi <= bays.length; bi++) {
          const isShopBay =
            bi < bays.length &&
            (bayDecisions[bi].bayType === 'storefront' || bayDecisions[bi].bayType === 'entrance');
          if (isShopBay && runStart < 0) {
            runStart = bi;
          } else if (!isShopBay && runStart >= 0) {
            const uStart = Math.max(0.2, bays[runStart].u0 - 0.12);
            const uEnd = Math.min(edgeLen - 0.2, bays[bi - 1].u1 + 0.12);
            if (uEnd - uStart >= 1.8) {
              const awnTopY = floorY + Math.min(floor.height - 0.45, 3.45);
              const awnDrop = 0.78;
              const awnProj = 1.25;
              const valH = 0.24;
              const bL = wallPointAt(uStart, 0);
              const bR = wallPointAt(uEnd, 0);
              const fL = wallPointAt(uStart, -awnProj);
              const fR = wallPointAt(uEnd, -awnProj);
              // Top sloped canopy face (outward-upward CCW)
              metalB.addQuad(
                [fL[0], awnTopY - awnDrop, fL[1]],
                [fR[0], awnTopY - awnDrop, fR[1]],
                [bR[0], awnTopY, bR[1]],
                [bL[0], awnTopY, bL[1]]
              );
              // Underside canopy face so looking up from street is solid
              metalB.addQuad(
                [bL[0], awnTopY - 0.05, bL[1]],
                [bR[0], awnTopY - 0.05, bR[1]],
                [fR[0], awnTopY - awnDrop - 0.05, fR[1]],
                [fL[0], awnTopY - awnDrop - 0.05, fL[1]]
              );
              // Front vertical valance apron (front & back faces)
              metalB.addPartitionWall(fL, fR, awnTopY - awnDrop - valH, awnTopY - awnDrop, 0.05);
              // Closed triangular side cheek panels
              metalB.addFlatTri(
                [bL[0], awnTopY, bL[1]],
                [bL[0], awnTopY - awnDrop, bL[1]],
                [fL[0], awnTopY - awnDrop, fL[1]]
              );
              metalB.addFlatTri(
                [bR[0], awnTopY, bR[1]],
                [fR[0], awnTopY - awnDrop, fR[1]],
                [bR[0], awnTopY - awnDrop, bR[1]]
              );
              // Wall mounting bar
              metalB.addPartitionWall(bL, bR, awnTopY - 0.08, awnTopY + 0.04, 0.09);
            }
            runStart = -1;
          }
        }
      }

      // --- TALL 2-STORY VERTICAL CORNER BLADE SIGN (IMMUTA / Main Street Loft Landmark!) ---
      if (
        tallBladeSignAsset &&
        !placedTallBladeSign &&
        floor.floorIndex === Math.min(1, massing.floors.length - 2) &&
        exposure === 'street_primary' &&
        edgeRole !== 'cheek' &&
        edgeLen >= 5.5 &&
        (eIdx === floor.primaryEntranceEdgeIndex || edgeRole === 'wing')
      ) {
        placedTallBladeSign = true;
        const signPt = wallPointAt(0.45, 0);
        placeCatalogAsset(
          tallBladeSignAsset,
          signPt[0],
          floorY + 0.35,
          signPt[1],
          nOut[0],
          nOut[1],
          { floor: floor.floorIndex, role: 'tall_blade_sign', edgeIndex: eIdx }
        );
      }

      // Projecting commercial vintage blade sign / street clock mounted on ground-floor street pier!
      if (
        signageAsset &&
        floor.floorIndex === 0 &&
        edgeRole !== 'center_focal' &&
        edgeRole !== 'cheek' &&
        (exposure === 'street_primary' || exposure === 'street_secondary') &&
        edgeLen >= 5.5
      ) {
        const signPt = wallPointAt(Math.min(1.45, bays[0].u0 * 0.6 + 0.35), 0);
        placeCatalogAsset(
          signageAsset,
          signPt[0],
          floorY + Math.min(floor.height - 1.0, 3.35),
          signPt[1],
          nOut[0],
          nOut[1],
          { floor: 0, role: 'commercial_signage', edgeIndex: eIdx }
        );
      }

      // Classical vertical pilasters flanking bay piers on pilaster-driven historical sub-styles!
      if (
        pilasterAsset &&
        usePilasterCorners &&
        floor.floorIndex >= 1 &&
        (exposure === 'street_primary' || exposure === 'street_secondary') &&
        bays.length >= 3
      ) {
        for (let bi = 0; bi < bays.length - 1; bi++) {
          // Place slender pier pilasters at rhythmic intervals (every 2 bays)
          if (bi % 2 !== 0) continue;
          const pierU = (bays[bi].u1 + bays[bi + 1].u0) * 0.5;
          const pPt = wallPointAt(pierU, 0);
          placeCatalogAsset(
            pilasterAsset,
            pPt[0],
            floorY + 0.06,
            pPt[1],
            nOut[0],
            nOut[1],
            { floor: floor.floorIndex, role: 'facade_pilaster', edgeIndex: eIdx },
            0.82,
            (floor.height - 0.16) / pilasterAsset.bounds.height,
            1
          );
        }
      }
    }

    // 3. Apply Seam & Transition Rules on this floor
    const nonPartyMask = floor.edgeExposures.map((e) => e !== 'party_wall');
    for (const tr of grammar.transitions) {
      const profile = getArchitecturalProfile(tr.profileId);

      if (tr.seam === 'ground_to_base' && floor.floorIndex === 0) {
        trimB.sweepProfileAlongRing(floor.outer, 0, profile, nonPartyMask);
      } else if (tr.seam === 'base_to_shaft' && floor.floorIndex === 0) {
        if (storefrontMode === 'continuous_cast_iron') {
          // Handled cleanly by the continuous projecting cast-iron storefront entablature!
        } else if (baseCladdingMode === 'matching_brick_piers') {
          // Dark painted steel/iron commercial storefront lintel fascia beam instead of bright limestone belt!
          metalB.sweepProfileAlongRing(
            floor.outer,
            floor.elevation + floor.height - 0.14,
            getArchitecturalProfile('belt_course_simple'),
            nonPartyMask
          );
        } else {
          trimB.sweepProfileAlongRing(floor.outer, floor.elevation + floor.height, profile, nonPartyMask);
        }
      } else if (tr.seam === 'floor_band' && floor.floorIndex > 0 && floor.floorIndex < massing.floors.length - 1) {
        trimB.sweepProfileAlongRing(floor.outer, floor.elevation + floor.height - 0.12, profile, nonPartyMask);
      } else if (tr.seam === 'shaft_to_crown' && floor.zone === 'crown') {
        trimB.sweepProfileAlongRing(floor.outer, floor.elevation, profile, nonPartyMask);
      } else if (tr.seam === 'roof_perimeter' && floor.floorIndex === massing.floors.length - 1) {
        const roofY = floor.elevation + floor.height;
        const useTallItalianateFrieze =
          corniceBracketPattern === 'paired_clusters' &&
          roofType === 'flat_parapet' &&
          grammar.massing.parapetHeight >= 0.75;
        if (useTallItalianateFrieze) {
          // Sweep a crisp frieze base molding below the brackets + lift the bold crowning overhang cornice
          // to the top of the parapet frieze so paired S-scroll brackets & attic eyebrow windows sit in bright daylight!
          trimB.sweepProfileAlongRing(
            floor.outer,
            roofY - 0.14,
            getArchitecturalProfile('belt_course_simple'),
            nonPartyMask
          );
          trimB.sweepProfileAlongRing(
            floor.outer,
            roofY + grammar.massing.parapetHeight + 0.04,
            profile,
            nonPartyMask
          );
        } else {
          trimB.sweepProfileAlongRing(floor.outer, roofY, profile, nonPartyMask);
        }

        // Rhythmic cornice brackets / corbels along exposed top edges (value-engineered on low wealth!)
        if (tr.ornamentQuery && wealth >= 0.25) {
          const bracketAsset = matcher.resolve(
            'cornice_bracket',
            tr.ornamentQuery,
            { occupancy: program.occupancy, eraRange: grammar.eraRange },
            { role: 'primary', maxRemainingShare: 0.3 }
          );
          if (bracketAsset) {
            const spacing = tr.ornamentSpacing ?? 0.95;
            for (let eIdx = 0; eIdx < floor.outer.length; eIdx++) {
              if (!nonPartyMask[eIdx]) continue;
              // Skip short concave cheek returns so cornice corbels never crowd inside stepped corners
              if (floor.edgeRoles[eIdx] === 'cheek') continue;
              // On moderate budgets, keep cornice brackets on street faces only!
              const exp = floor.edgeExposures[eIdx];
              if (wealth < 0.55 && exp !== 'street_primary' && exp !== 'street_secondary') continue;
              const a = floor.outer[eIdx];
              const b = floor.outer[(eIdx + 1) % floor.outer.length];
              const len = edgeLength2D(a, b);
              const nOut = edgeOutwardNormalXZ(a, b);

              if (corniceBracketPattern === 'paired_clusters' && len >= 3.2) {
                // Italianate paired/clustered console brackets at corners & bay piers + frieze panels between!
                const clusterCount = Math.max(3, Math.round(len / 3.0) + 1);
                const ts: number[] = [];
                for (let k = 0; k < clusterCount; k++) {
                  const t =
                    clusterCount === 1
                      ? 0.5
                      : 0.055 + (k / (clusterCount - 1)) * 0.89;
                  ts.push(t);
                }
                const bracketBaseY = useTallItalianateFrieze
                  ? roofY + 0.02
                  : roofY - 0.68;
                const panelBaseY = useTallItalianateFrieze
                  ? roofY + 0.16
                  : roofY - 0.56;
                for (const t of ts) {
                  const px = a[0] + (b[0] - a[0]) * t;
                  const pz = a[1] + (b[1] - a[1]) * t;
                  placeCatalogAsset(
                    bracketAsset,
                    px,
                    bracketBaseY,
                    pz,
                    nOut[0],
                    nOut[1],
                    { floor: floor.floorIndex, role: 'cornice_bracket', edgeIndex: eIdx }
                  );
                }
                if (friezePanelAsset && !wantAtticFriezeWindows) {
                  for (let k = 0; k < ts.length - 1; k++) {
                    const midT = (ts[k] + ts[k + 1]) * 0.5;
                    const px = a[0] + (b[0] - a[0]) * midT;
                    const pz = a[1] + (b[1] - a[1]) * midT;
                    placeCatalogAsset(
                      friezePanelAsset,
                      px,
                      panelBaseY,
                      pz,
                      nOut[0],
                      nOut[1],
                      { floor: floor.floorIndex, role: 'cornice_frieze_panel', edgeIndex: eIdx }
                    );
                  }
                }
              } else {
                const count = Math.max(2, Math.floor(len / spacing));
                for (let k = 0; k <= count; k++) {
                  const t = (k + 0.0) / count;
                  const px = a[0] + (b[0] - a[0]) * Math.min(0.96, Math.max(0.04, t));
                  const pz = a[1] + (b[1] - a[1]) * Math.min(0.96, Math.max(0.04, t));
                  placeCatalogAsset(
                    bracketAsset,
                    px,
                    roofY - 0.56,
                    pz,
                    nOut[0],
                    nOut[1],
                    { floor: floor.floorIndex, role: 'cornice_bracket', edgeIndex: eIdx }
                  );
                }
              }
            }
          }
        }
      } else if (tr.seam === 'corner_convex' && cornerTrimMode !== 'none' && wealth >= 0.22) {
        // Alternate between rusticated stone quoins and fluted classical corner pilasters!
        const nVerts = floor.outer.length;
        for (let v = 0; v < nVerts; v++) {
          const prevExp = floor.edgeExposures[(v - 1 + nVerts) % nVerts];
          const currExp = floor.edgeExposures[v];
          if (prevExp === 'party_wall' || currExp === 'party_wall') continue;
          if (!isConvexVertexXZ(floor.outer, v)) continue;

          const corner = floor.outer[v];
          if (usePilasterCorners && pilasterAsset) {
            const nextPt = floor.outer[(v + 1) % nVerts];
            const nOut = edgeOutwardNormalXZ(corner, nextPt);
            placeCatalogAsset(
              pilasterAsset,
              corner[0],
              floor.elevation + 0.04,
              corner[1],
              nOut[0],
              nOut[1],
              { floor: floor.floorIndex, role: 'corner_pilaster' },
              1.05,
              (floor.height - 0.08) / pilasterAsset.bounds.height,
              1.05
            );
          } else {
            const courseH = 0.42;
            const courses = Math.max(2, Math.floor(floor.height / courseH));
            for (let c = 0; c < courses; c++) {
              const qSize = c % 2 === 0 ? 0.34 : 0.24;
              const cy0 = floor.elevation + c * courseH + 0.02;
              const cy1 = Math.min(floor.elevation + floor.height - 0.02, cy0 + courseH - 0.04);
              trimB.addBeveledBox(corner[0], (cy0 + cy1) * 0.5, corner[1], qSize, cy1 - cy0, qSize, 0.02);
            }
          }
        }
      }
    }

    // Automatic tall-building horizontal belt-course rhythm break every N floors
    const vBreak = composition.rules.verticalBreakInterval;
    if (
      vBreak > 0 &&
      program.totalFloors >= vBreak + 2 &&
      floor.floorIndex > 0 &&
      floor.floorIndex < massing.floors.length - 1 &&
      floor.floorIndex % vBreak === 0
    ) {
      trimB.sweepProfileAlongRing(
        floor.outer,
        floor.elevation + floor.height - 0.08,
        getArchitecturalProfile(isHistorical ? 'belt_course_molded' : 'cornice_modern'),
        nonPartyMask
      );
    }
  }

  // 4. Exterior Corner Rain Downspouts (Subtle Hyper-Detail Realism!)
  if (massing.floors.length > 0) {
    const f0 = massing.floors[0];
    const nVerts = f0.outer.length;
    for (let v = 0; v < nVerts; v++) {
      const prevExp = f0.edgeExposures[(v - 1 + nVerts) % nVerts];
      const currExp = f0.edgeExposures[v];
      if (prevExp === 'alley' || currExp === 'alley' || prevExp === 'courtyard') {
        if (!isConvexVertexXZ(f0.outer, v)) continue;
        const p = f0.outer[v];
        const next = f0.outer[(v + 1) % nVerts];
        const nOut = edgeOutwardNormalXZ(p, next);
        const dx = p[0] + nOut[0] * 0.08;
        const dz = p[1] + nOut[1] * 0.08;
        // Run downspout up to the top of the base/podium or full roof
        const topY = massing.floors[0].elevation + massing.floors[0].height;
        metalB.addCylinder(dx, dz, 0.05, topY, 0.055, 0.055, 10);
        // Pipe straps every 1.6m
        for (let sy = 1.0; sy < topY; sy += 1.6) {
          metalB.addCylinder(dx, dz, sy - 0.025, sy + 0.025, 0.072, 0.072, 10);
        }
        break; // 1-2 downspouts per building keeps silhouette crisp
      }
    }
  }

  // 5. Compile Automatic Setback Rooftop Terraces & Amenity Decks
  const planterAsset = matcher.resolveByTags('rooftop_planter', 'rooftop_planter', [styleTag], grammar, program.occupancy);
  const pergolaAsset = matcher.resolveByTags('rooftop_pergola', 'rooftop_pergola', [styleTag], grammar, program.occupancy);

  for (const terrace of massing.terraces) {
    const matchingLower = massing.floors[Math.max(0, terrace.floor - 1)];
    const exposures = matchingLower?.edgeExposures ?? terrace.outer.map(() => 'street_primary' as const);
    // Deck surface pavers (inset slightly inside coping trim so perimeter faces never Z-fight)
    const deckOuter = offsetPolygonXZ(terrace.outer, 0.04) ?? terrace.outer;
    deckB.addPolygonSlab(deckOuter, terrace.elevation, terrace.elevation + 0.09, terrace.holes, false, true);
    // Perimeter curb + guardrail along terrace edges
    trimB.sweepProfileAlongRing(terrace.outer, terrace.elevation + 0.04, getArchitecturalProfile('coping_flat'));
    buildDeckRailing(terrace.outer, exposures, terrace.elevation + 0.14, 1.12, metalB, extWallB);

    // Scatter planters near outer convex terrace corners safely outside the upper tower hole,
    // enforcing minimum spacing so urns/planters never bunch up on stepped corners
    if (planterAsset) {
      const inset = offsetPolygonXZ(terrace.outer, 0.85);
      if (inset) {
        const placedPlanters: Vec2[] = [];
        for (let i = 0; i < inset.length; i++) {
          if (!isConvexVertexXZ(terrace.outer, i)) continue;
          const pt = inset[i];
          if (!pointInPolygonWithHoles(pt, terrace.outer, terrace.holes)) continue;
          if (placedPlanters.some((p) => edgeLength2D(p, pt) < 2.6)) continue;
          placedPlanters.push(pt);
          const nOut = edgeOutwardNormalXZ(terrace.outer[i], terrace.outer[(i + 1) % terrace.outer.length]);
          placeCatalogAsset(planterAsset, pt[0], terrace.elevation + 0.09, pt[1], nOut[0], nOut[1], {
            floor: terrace.floor,
            role: 'terrace_planter',
          });
        }
      }
    }
  }

  // 6. Compile Top Roof (Flat Parapet, Rooftop Deck, Hip, Gable, Mansard + Dormers)
  const topFloor = massing.floors[massing.floors.length - 1];
  const topZone = getZoneRule(topFloor);
  const roofResult = solvePolygonRoof(topFloor.outer, topFloor.holes, {
    roofType,
    baseY: massing.topElevation,
    pitchDeg: grammar.massing.roofPitchDeg,
    mansardLowerPitchDeg: grammar.massing.mansardLowerPitchDeg,
    parapetHeight: grammar.massing.parapetHeight,
    eaveOverhang: grammar.massing.eaveOverhang,
    wallThickness: topZone.wallThickness,
    edgeExposures: topFloor.edgeExposures,
    parapetStyle,
  });

  roofB.appendMesh(roofResult.roofBuilder.build());
  trimB.appendMesh(roofResult.trimBuilder.build());
  deckB.appendMesh(roofResult.deckBuilder.build());
  metalB.appendMesh(roofResult.metalBuilder.build());
  extWallB.appendMesh(roofResult.wallFillBuilder.build());

  // Place Mansard Dormers
  if (roofResult.dormerSockets.length > 0) {
    const dormerAsset = matcher.resolveByTags('dormer', 'dormer', ['historical'], grammar, program.occupancy);
    for (const sock of roofResult.dormerSockets) {
      if (dormerAsset) {
        placeCatalogAsset(
          dormerAsset,
          sock.position[0],
          sock.position[1],
          sock.position[2],
          sock.outwardNormal[0],
          sock.outwardNormal[1],
          { floor: topFloor.floorIndex, role: 'mansard_dormer' }
        );
        windowCount++;
      }
    }
  }

  // Place Rooftop Equipment & Amenity Props on Flat Caps / Rooftop Decks
  if (roofResult.flatCapPolygon) {
    const capPoly = roofResult.flatCapPolygon;
    const capY = roofResult.flatCapElevation;
    const capCenter = polygonCentroid2D(capPoly);
    const capBounds = polygonBounds2D(capPoly);
    const placedPropPts: Vec2[] = [];

    const tryPickRoofSpot = (placement: 'center' | 'perimeter' | 'deck' | 'corner'): Vec2 | null => {
      for (let attempt = 0; attempt < 24; attempt++) {
        let cand: Vec2;
        if (placement === 'center' && attempt === 0) {
          cand = capCenter;
        } else if (placement === 'corner' && attempt < capPoly.length) {
          const v = capPoly[attempt];
          cand = [v[0] + (capCenter[0] - v[0]) * 0.25, v[1] + (capCenter[1] - v[1]) * 0.25];
        } else {
          cand = [
            rng.range(capBounds.minX + 0.9, capBounds.maxX - 0.9),
            rng.range(capBounds.minZ + 0.9, capBounds.maxZ - 0.9),
          ];
        }
        if (!pointInPolygonWithHoles(cand, capPoly, topFloor.holes)) continue;
        if (placedPropPts.some((p) => edgeLength2D(p, cand) < 2.4)) continue;
        placedPropPts.push(cand);
        return cand;
      }
      return null;
    };

    // Rooftop amenity deck gets automatic pergola + perimeter planters!
    if (roofType === 'rooftop_deck') {
      if (pergolaAsset) {
        const spot = tryPickRoofSpot('center');
        if (spot) {
          placeCatalogAsset(pergolaAsset, spot[0], capY, spot[1], 0, 1, {
            floor: topFloor.floorIndex,
            role: 'rooftop_pergola',
          });
        }
      }
      if (planterAsset) {
        for (let i = 0; i < Math.min(4, capPoly.length); i++) {
          const spot = tryPickRoofSpot('corner');
          if (spot) {
            placeCatalogAsset(planterAsset, spot[0], capY, spot[1], 0, 1, {
              floor: topFloor.floorIndex,
              role: 'rooftop_planter',
            });
          }
        }
      }
    }

    // Grammar-specified rooftop props (water towers, HVAC chillers, vents, etc.)
    for (const propRule of grammar.massing.rooftopProps) {
      const asset = matcher.resolve(`roof_${propRule.query.category}`, propRule.query, {
        occupancy: program.occupancy,
        eraRange: grammar.eraRange,
      });
      if (!asset) continue;
      for (let i = 0; i < propRule.count; i++) {
        const spot = tryPickRoofSpot(propRule.placement);
        if (!spot) break;
        const rotAngle = rng.pick([0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]);
        placeCatalogAsset(
          asset,
          spot[0],
          capY,
          spot[1],
          Math.sin(rotAngle),
          Math.cos(rotAngle),
          { floor: topFloor.floorIndex, role: `rooftop_${propRule.query.category}` }
        );
      }
    }

    // Additional rich 1900s rooftop skyline structures (centerpiece cupola + budget-checked bulkheads/skylights/chimneys!)
    if (isHistorical) {
      const hasExplicitBulkhead = grammar.massing.rooftopProps.some(
        (p) => p.query.category === 'rooftop_bulkhead'
      );
      const bulkheadAsset =
        roofType !== 'mansard' &&
        !hasExplicitBulkhead &&
        storefrontMode !== 'continuous_cast_iron' &&
        capBounds.width >= 11.5
          ? matcher.resolveByTags(
              'roof_bulkhead',
              'rooftop_bulkhead',
              ['historical'],
              grammar,
              program.occupancy,
              undefined,
              undefined,
              { role: 'utility', maxRemainingShare: 0.35 }
            )
          : null;
      const skylightAsset =
        wealth >= 0.35
          ? matcher.resolveByTags(
              'roof_skylight',
              'rooftop_skylight',
              ['historical'],
              grammar,
              program.occupancy,
              undefined,
              undefined,
              { role: 'secondary', maxRemainingShare: 0.35 }
            )
          : null;
      const chimneyAsset = matcher.resolveByTags(
        'roof_chimney',
        'rooftop_chimney',
        ['historical'],
        grammar,
        program.occupancy,
        undefined,
        undefined,
        { role: 'utility', maxRemainingShare: 0.3 }
      );

      if (rooftopCupolaAsset) {
        const spot = tryPickRoofSpot('center');
        if (spot) {
          placeCatalogAsset(rooftopCupolaAsset, spot[0], capY, spot[1], 0, 1, {
            floor: topFloor.floorIndex,
            role: 'rooftop_cupola',
          });
        }
      }
      if (bulkheadAsset) {
        const spot = tryPickRoofSpot('perimeter');
        if (spot) {
          placeCatalogAsset(bulkheadAsset, spot[0], capY, spot[1], 0, 1, {
            floor: topFloor.floorIndex,
            role: 'rooftop_bulkhead',
          });
        }
      }
      if (skylightAsset && rng.chance(0.75)) {
        const spot = tryPickRoofSpot('center');
        if (spot) {
          placeCatalogAsset(skylightAsset, spot[0], capY, spot[1], 0, 1, {
            floor: topFloor.floorIndex,
            role: 'rooftop_skylight',
          });
        }
      }
      if (chimneyAsset) {
        const chimCount = rng.int(1, 2);
        for (let c = 0; c < chimCount; c++) {
          const spot = tryPickRoofSpot('corner');
          if (!spot) break;
          placeCatalogAsset(chimneyAsset, spot[0], capY, spot[1], 0, 1, {
            floor: topFloor.floorIndex,
            role: 'rooftop_chimney',
          });
        }
      }
    }
  }

  // 7. Pack Non-Empty Procedural Shells & Compute Overall Bounds
  const pal = activePalette;
  const shellSpecs: Array<{
    key: string;
    role: ProceduralShellMesh['role'];
    builder: MeshBuilder;
    color: RGBTuple;
    roughness: number;
    metalness: number;
    emissive?: RGBTuple;
    emissiveIntensity?: number;
  }> = [
    { key: 'base_wall', role: 'base_wall', builder: baseWallB, color: pal.baseWall, roughness: 0.85, metalness: 0.0 },
    { key: 'exterior_wall', role: 'exterior_wall', builder: extWallB, color: pal.exteriorWall, roughness: 0.82, metalness: 0.0 },
    { key: 'trim_sweep', role: 'trim_sweep', builder: trimB, color: pal.trim, roughness: 0.72, metalness: 0.0 },
    { key: 'roof', role: 'roof', builder: roofB, color: pal.roof, roughness: 0.78, metalness: 0.08 },
    { key: 'metal_trim', role: 'metal_trim', builder: metalB, color: pal.metal, roughness: 0.36, metalness: 0.78 },
    { key: 'balcony_slab', role: 'balcony_slab', builder: balconySlabB, color: pal.balconySlab, roughness: 0.78, metalness: 0.0 },
    { key: 'deck_surface', role: 'deck_surface', builder: deckB, color: pal.deckSurface, roughness: 0.84, metalness: 0.0 },
    { key: 'interior_wall', role: 'interior_wall', builder: intWallB, color: pal.interiorWall, roughness: 0.9, metalness: 0.0 },
    { key: 'floor_slab', role: 'floor_slab', builder: floorSlabB, color: pal.interiorFloor, roughness: 0.82, metalness: 0.0 },
    { key: 'ceiling', role: 'ceiling', builder: ceilingB, color: pal.interiorCeiling, roughness: 0.92, metalness: 0.0 },
    { key: 'stair_core', role: 'stair_core', builder: stairCoreB, color: pal.interiorFloor, roughness: 0.86, metalness: 0.0 },
    {
      key: 'lit_interior_warm',
      role: 'lit_interior_emissive',
      builder: warmEmissiveB,
      color: grammar.interior.warmLightColor,
      roughness: 0.4,
      metalness: 0.0,
      emissive: grammar.interior.warmLightColor,
      emissiveIntensity: 3.2,
    },
    {
      key: 'lit_interior_cool',
      role: 'lit_interior_emissive',
      builder: coolEmissiveB,
      color: grammar.interior.coolLightColor,
      roughness: 0.4,
      metalness: 0.0,
      emissive: grammar.interior.coolLightColor,
      emissiveIntensity: 2.8,
    },
  ];

  const shells: ProceduralShellMesh[] = [];
  let shellTriangles = 0;
  for (const s of shellSpecs) {
    if (s.builder.triangleCount === 0) continue;
    const mesh = s.builder.build();
    shellTriangles += mesh.indices.length / 3;
    shells.push({
      key: s.key,
      role: s.role,
      color: s.color,
      roughness: s.roughness,
      metalness: s.metalness,
      emissive: s.emissive,
      emissiveIntensity: s.emissiveIntensity,
      mesh,
    });
  }

  const glassPanes = glassB.build();
  const bounds = computeMeshesBounds([...shells.map((s) => s.mesh), glassPanes]);
  const uniqueAssets = new Set(instances.map((i) => i.assetId));

  return {
    id: program.id,
    seed: program.seed,
    program,
    grammar,
    bounds,
    shells,
    glassPanes,
    instances,
    floors: compiledFloors,
    terraces: massing.terraces,
    lights: allLights,
    budget: matcher.getBudgetLedger(),
    stats: {
      shellTriangles,
      glassTriangles: glassPanes.indices.length / 3,
      instanceCount: instances.length,
      uniqueCatalogAssets: uniqueAssets.size,
      floorCount: compiledFloors.length,
      roomCount: compiledFloors.reduce((acc, f) => acc + f.rooms.length, 0),
      windowCount,
      balconyCount,
      terraceCount: massing.terraces.length,
      isSymmetric: composition.isSymmetric,
      compositionLabel: composition.label,
      materialPaletteName: chosenPaletteEntry.name,
      subStyleName: chosenSubStyle.name,
      appliedArticulation: massing.appliedArticulation,
    },
  };
}

function buildRailingSegment(a: Vec2, b: Vec2, baseY: number, height: number, metalB: MeshBuilder): void {
  const len = edgeLength2D(a, b);
  if (len < 0.15) return;
  metalB.addPartitionWall(a, b, baseY + height - 0.05, baseY + height, 0.055);
  metalB.addPartitionWall(a, b, baseY + 0.06, baseY + 0.09, 0.03);
  const count = Math.max(2, Math.floor(len / 0.18));
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const px = a[0] + (b[0] - a[0]) * t;
    const pz = a[1] + (b[1] - a[1]) * t;
    const half = i === 0 || i === count ? 0.025 : 0.011;
    metalB.addBox(px - half, baseY, pz - half, px + half, baseY + height - 0.04, pz + half);
  }
}

function buildCantileveredBalcony(args: {
  outerA: Vec2;
  outerB: Vec2;
  u0: number;
  u1: number;
  floorY: number;
  depth: number;
  isHistorical: boolean;
  balconySlabB: MeshBuilder;
  metalB: MeshBuilder;
  glassB: MeshBuilder;
  balcRailAsset: CatalogAssetManifest | null;
  bracketAsset: CatalogAssetManifest | null;
  placeCatalogAsset: (
    asset: CatalogAssetManifest | null,
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    meta: CatalogPlacement['meta'],
    sx?: number,
    sy?: number,
    sz?: number
  ) => void;
  floorIndex: number;
  edgeIndex: number;
}): void {
  const {
    outerA,
    outerB,
    u0,
    u1,
    floorY,
    depth,
    isHistorical,
    balconySlabB,
    metalB,
    glassB,
    balcRailAsset,
    bracketAsset,
    placeCatalogAsset,
    floorIndex,
    edgeIndex,
  } = args;

  const len = edgeLength2D(outerA, outerB);
  const dx = (outerB[0] - outerA[0]) / len;
  const dz = (outerB[1] - outerA[1]) / len;
  const nOut = edgeOutwardNormalXZ(outerA, outerB);

  const w0: Vec2 = [outerA[0] + dx * u0, outerA[1] + dz * u0];
  const w1: Vec2 = [outerA[0] + dx * u1, outerA[1] + dz * u1];
  const f0: Vec2 = [w0[0] + nOut[0] * depth, w0[1] + nOut[1] * depth];
  const f1: Vec2 = [w1[0] + nOut[0] * depth, w1[1] + nOut[1] * depth];

  // Cantilevered structural balcony slab (CCW from +Y: w0 -> f0 -> f1 -> w1)
  balconySlabB.addPolygonSlab([w0, f0, f1, w1], floorY - 0.04, floorY + 0.18);

  const railY = floorY + 0.18;
  const railH = 1.08;
  const balcW = u1 - u0;

  if (balcRailAsset) {
    // Front railing panel from catalog
    const frontMidX = (f0[0] + f1[0]) * 0.5;
    const frontMidZ = (f0[1] + f1[1]) * 0.5;
    placeCatalogAsset(
      balcRailAsset,
      frontMidX,
      railY,
      frontMidZ,
      nOut[0],
      nOut[1],
      { floor: floorIndex, role: 'balcony_railing', edgeIndex },
      balcW / balcRailAsset.bounds.width,
      1,
      1
    );
    // Side returns
    buildRailingSegment(w0, f0, railY, railH, metalB);
    buildRailingSegment(f1, w1, railY, railH, metalB);
  } else {
    buildRailingSegment(w0, f0, railY, railH, metalB);
    buildRailingSegment(f0, f1, railY, railH, metalB);
    buildRailingSegment(f1, w1, railY, railH, metalB);
    if (!isHistorical) {
      // Sleek frameless glass balustrade panels on modern balconies
      glassB.addQuad([f0[0], railY + 0.08, f0[1]], [f1[0], railY + 0.08, f1[1]], [f1[0], railY + railH - 0.06, f1[1]], [f0[0], railY + railH - 0.06, f0[1]]);
    }
  }

  // Supporting carved stone/iron corbel brackets beneath historical balconies
  if (bracketAsset) {
    const bCount = Math.max(2, Math.round(balcW / 1.2));
    for (let i = 0; i < bCount; i++) {
      const t = bCount === 1 ? 0.5 : i / (bCount - 1);
      const u = u0 + 0.22 + (balcW - 0.44) * t;
      const bx = outerA[0] + dx * u;
      const bz = outerA[1] + dz * u;
      placeCatalogAsset(
        bracketAsset,
        bx,
        floorY - bracketAsset.bounds.height - 0.02,
        bz,
        nOut[0],
        nOut[1],
        { floor: floorIndex, role: 'balcony_bracket', edgeIndex }
      );
    }
  }
}

function placeInteriorWindowTreatment(args: {
  wallPointAt: (u: number, inward?: number) => Vec2;
  centerU: number;
  openW: number;
  openY0: number;
  openY1: number;
  wallThick: number;
  nOut: Vec2;
  grammar: StyleGrammar;
  rng: SeededRandom;
  blindsAsset: CatalogAssetManifest | null;
  curtainsAsset: CatalogAssetManifest | null;
  placeCatalogAsset: (
    asset: CatalogAssetManifest | null,
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    meta: CatalogPlacement['meta'],
    sx?: number,
    sy?: number,
    sz?: number
  ) => void;
  floorIndex: number;
  roomId: string;
  edgeIndex: number;
}): void {
  const {
    wallPointAt,
    centerU,
    openW,
    openY0,
    openY1,
    wallThick,
    nOut,
    grammar,
    rng,
    blindsAsset,
    curtainsAsset,
    placeCatalogAsset,
    floorIndex,
    roomId,
    edgeIndex,
  } = args;

  const openH = openY1 - openY0;
  const pt = wallPointAt(centerU, wallThick + 0.08);

  if (curtainsAsset && rng.chance(grammar.interior.curtainProbability)) {
    placeCatalogAsset(
      curtainsAsset,
      pt[0],
      openY0,
      pt[1],
      nOut[0],
      nOut[1],
      { floor: floorIndex, roomId, role: 'interior_curtains', edgeIndex },
      (openW + 0.2) / curtainsAsset.bounds.width,
      (openH + 0.12) / curtainsAsset.bounds.height,
      1
    );
  } else if (blindsAsset && rng.chance(grammar.interior.blindsProbability)) {
    // Randomize how far down each room's venetian blinds are lowered (0.25..0.95)!
    const dropFraction = rng.range(0.28, 0.92);
    const blindH = openH * dropFraction;
    placeCatalogAsset(
      blindsAsset,
      pt[0],
      openY1 - blindH,
      pt[1],
      nOut[0],
      nOut[1],
      { floor: floorIndex, roomId, role: 'interior_blinds', edgeIndex },
      (openW - 0.08) / blindsAsset.bounds.width,
      blindH / blindsAsset.bounds.height,
      1
    );
  }
}
