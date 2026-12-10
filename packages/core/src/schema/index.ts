import { z } from 'zod';

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type RGBTuple = [number, number, number];

export const Vec2Schema = z.tuple([z.number(), z.number()]);
export const Vec3Schema = z.tuple([z.number(), z.number(), z.number()]);
export const RGBTupleSchema = z.tuple([
  z.number().min(0).max(1),
  z.number().min(0).max(1),
  z.number().min(0).max(1),
]);

export const EdgeExposureSchema = z.enum([
  'street_primary',
  'street_secondary',
  'alley',
  'party_wall',
  'courtyard',
]);
export type EdgeExposure = z.infer<typeof EdgeExposureSchema>;

export const FootprintPolygonSchema = z.object({
  /** Outer ring vertices in XZ meters (normalized to CCW viewed from +Y). */
  outer: z.array(Vec2Schema).min(3),
  /** Exposure classification per outer edge (length matches outer.length). */
  edgeExposures: z.array(EdgeExposureSchema).min(3),
  /** Optional interior courtyard hole rings. */
  holes: z.array(z.array(Vec2Schema).min(3)).optional(),
});
export type FootprintPolygon = z.infer<typeof FootprintPolygonSchema>;

export const RoofTypeSchema = z.enum([
  'flat_parapet',
  'rooftop_deck',
  'hip',
  'gable',
  'mansard',
]);
export type RoofType = z.infer<typeof RoofTypeSchema>;

export const WallSystemSchema = z.enum(['punched_masonry', 'curtain_wall']);
export type WallSystem = z.infer<typeof WallSystemSchema>;

export const BuildingOccupancySchema = z.enum([
  'residential',
  'commercial',
  'mixed_use',
  'single_family',
]);
export type BuildingOccupancy = z.infer<typeof BuildingOccupancySchema>;

export const RoomTypeSchema = z.enum([
  'lobby',
  'retail',
  'office',
  'apartment_living',
  'apartment_bedroom',
  'stairwell',
  'corridor',
  'mechanical',
]);
export type RoomType = z.infer<typeof RoomTypeSchema>;

export const BalconyModeSchema = z.enum([
  'none',
  'cantilevered',
  'recessed_loggia',
  'mixed',
]);
export type BalconyMode = z.infer<typeof BalconyModeSchema>;

export const BayTypeSchema = z.enum([
  'window',
  'balcony',
  'loggia',
  'bay_window',
  'storefront',
  'entrance',
  'solid',
  'louver',
  'curtain_glass',
]);
export type BayType = z.infer<typeof BayTypeSchema>;

export const SetbackRuleSchema = z.object({
  /** 0-indexed floor where this setback begins (e.g. floor 3 steps back above a 3-story podium). */
  startFloor: z.number().int().min(1),
  /** How the footprint contracts: uniform inset, street edges only, or extracting one wing. */
  mode: z.enum(['uniform', 'street_only', 'wing_extract']),
  /** Setback depth in meters. */
  depth: z.number().min(0.6).max(16),
  /** Turn the newly exposed lower roof shelf into an amenity rooftop deck with guardrails. */
  rooftopDeck: z.boolean().default(true),
});
export type SetbackRule = z.infer<typeof SetbackRuleSchema>;

export const AsymmetryMotifSchema = z.enum([
  'staggered_checkerboard',
  'golden_ratio_split',
  'clustered_ribbons',
  'expressed_stair_tower',
]);
export type AsymmetryMotif = z.infer<typeof AsymmetryMotifSchema>;

export const CenterAxisMotifSchema = z.enum([
  'none',
  'entrance_stack',
  'hero_balcony_column',
  'hero_bay_column',
]);
export type CenterAxisMotif = z.infer<typeof CenterAxisMotifSchema>;

export const FacadeRhythmModeSchema = z.enum([
  'punched_individual',
  'grouped_paired',
  'grouped_tripartite',
  'vertical_pier_spandrel',
]);
export type FacadeRhythmMode = z.infer<typeof FacadeRhythmModeSchema>;

export const ParapetStyleSchema = z.enum([
  'flat_coping',
  'corbeled_brick_frieze',
  'stepped_center_tablet',
  'crenellated_piers',
]);
export type ParapetStyle = z.infer<typeof ParapetStyleSchema>;

export const BaseCladdingModeSchema = z.enum([
  'contrasting_base',
  'matching_brick_piers',
]);
export type BaseCladdingMode = z.infer<typeof BaseCladdingModeSchema>;

export const CornerTrimModeSchema = z.enum([
  'auto',
  'none',
  'quoins',
  'pilasters',
]);
export type CornerTrimMode = z.infer<typeof CornerTrimModeSchema>;

export const AwningSpanModeSchema = z.enum([
  'per_bay',
  'continuous_storefront',
  'none',
]);
export type AwningSpanMode = z.infer<typeof AwningSpanModeSchema>;

export const FacadeCompositionRulesSchema = z.object({
  /** Probability [0..1] that a generated building uses strict bilateral facade symmetry (default 0.85). */
  symmetryProbability: z.number().min(0).max(1).default(0.85),
  /** Intentional architectural asymmetry strategy used when the symmetry roll selects asymmetry. */
  asymmetryMotif: AsymmetryMotifSchema.default('staggered_checkerboard'),
  /** Vertical focal axis aligned directly above the ground-floor main entrance. */
  centerAxisMotif: CenterAxisMotifSchema.default('entrance_stack'),
  /** How short chamfered corner faces compose above a corner entrance. */
  chamferCornerBehavior: z.enum(['single_hero', 'mirrored_pair']).default('single_hero'),
  /** Insert a horizontal belt course / subtle motif break every N floors on tall buildings (0 = off). */
  verticalBreakInterval: z.number().int().min(0).max(12).default(4),
  /** Emphasize the 2nd story (floor index 1, piano nobile) on historical facades. */
  pianoNobileEmphasis: z.boolean().default(false),
  /** Keep offset stairwell windows restricted to alley/courtyard faces so street symmetry stays intact. */
  restrictStairwellOffsetToAlley: z.boolean().default(true),
  /** Structural facade bay rhythm (individual punched, paired/tripartite groups, or continuous vertical brick piers + recessed spandrels). */
  facadeRhythm: FacadeRhythmModeSchema.optional(),
  /** Graduate upper-story window heights downward from tall 2nd floor to shorter top story (classic Italianate rows). */
  graduatedWindowTaper: z.boolean().optional(),
});
export type FacadeCompositionRules = z.infer<typeof FacadeCompositionRulesSchema>;

export const FacadeArticulationModeSchema = z.enum([
  'auto',
  'none',
  'center_inset',
  'center_outset',
  'flanking_pavilions',
]);
export type FacadeArticulationMode = z.infer<typeof FacadeArticulationModeSchema>;

export const SetbackTiersModeSchema = z.union([
  z.literal('auto'),
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);
export type SetbackTiersMode = z.infer<typeof SetbackTiersModeSchema>;

export const EdgeRoleSchema = z.enum([
  'standard',
  'center_focal',
  'wing',
  'cheek',
]);
export type EdgeRole = z.infer<typeof EdgeRoleSchema>;

export const SingleFamilyConfigSchema = z.object({
  /** Single-family structural massing typology: projecting attached garage wing, 1970s Bi-Level, 1900s Queen Anne Victorian, 1900s American Foursquare, 1910s Craftsman Bungalow, or 1880s Second Empire Mansard House. */
  massingStyle: z
    .enum([
      'attached_wing',
      'bilevel',
      'victorian_turret',
      'foursquare',
      'craftsman_bungalow',
      'second_empire_house',
    ])
    .optional(),
  /** Forward cantilever overhang of the upper living floor over the lower masonry/garage level on Bi-Level homes (meters, e.g. 0.52m). */
  bilevelOverhang: z.number().min(0).max(1.1).optional(),
  /** Subtle 3D vertical board-and-batten / T1-11 wood siding relief strips (authentic 1970s upper siding!). */
  verticalSidingRelief: z.boolean().optional(),
  /** Optional octagonal corner turret radius (meters) on 1900s Queen Anne Victorian homes. */
  turretRadius: z.number().min(1.4).max(2.6).optional(),
  /** Attached garage wing massing & door configuration */
  garage: z
    .object({
      enabled: z.boolean().default(true),
      side: z.enum(['left', 'right', 'auto']).default('auto'),
      bays: z.enum(['1_car', '2_car', '3_car']).default('2_car'),
      /** Forward projection of the garage wing in front of the main living body (meters) */
      projectionDepth: z.number().min(0).max(5.0).default(2.4),
      /** Width of the attached garage wing (meters) */
      width: z.number().min(3.4).max(10.2).default(6.4),
      /** Total front-to-back depth of the garage wing (meters) */
      depth: z.number().min(5.5).max(9.0).default(6.8),
      /** Place a 2nd-story bonus room above the garage on 2-story homes */
      bonusRoomAbove: z.boolean().default(false),
      /** Garage roof silhouette tying back into the main house roof */
      roofType: z.enum(['front_gable', 'hip']).default('front_gable'),
    })
    .optional(),
  /** Covered front entry porch or pedimented portico */
  porch: z
    .object({
      enabled: z.boolean().default(true),
      style: z.enum(['full_shed', 'gable_portico', 'hip_portico']).default('full_shed'),
      depth: z.number().min(1.4).max(3.2).default(2.0),
      railings: z.boolean().default(true),
    })
    .optional(),
  /** Optional projecting front living-room gable wing (nested cross-gable massing) */
  frontGableWing: z
    .object({
      enabled: z.boolean().default(false),
      width: z.number().min(3.2).max(5.8).default(4.3),
      projectionDepth: z.number().min(0.6).max(2.6).default(1.25),
      stories: z.number().int().min(1).max(2).default(2),
    })
    .optional(),
  /** Rear wooden backyard deck with steps down to grade */
  rearDeck: z.boolean().default(true),
  /** Front masonry wainscot height in meters (0 = full siding, ~1.05m = wainscot, ~2.9m = full 1st-story brick front) */
  frontWainscotHeight: z.number().min(0).max(3.6).default(1.05),
  /** Subtle 3D horizontal clapboard / vinyl siding shadow relief courses */
  horizontalSidingRelief: z.boolean().default(true),
  /** Crisp vertical trim corner boards on convex exterior corners */
  cornerBoards: z.boolean().default(true),
  /** Centered arched Palladian foyer window above the front porch on 2-story homes */
  palladianFoyerWindow: z.boolean().default(false),
});
export type SingleFamilyConfig = z.infer<typeof SingleFamilyConfigSchema>;

export const BuildingProgramSchema = z.object({
  id: z.string().min(1).default('building_01'),
  seed: z.number().int().default(1042),
  footprint: FootprintPolygonSchema,
  occupancy: BuildingOccupancySchema,
  totalFloors: z.number().int().min(1).max(32),
  era: z.string().min(1).default('1900s'),
  /** 0 = modest/utilitarian, 1 = ornate/flagship */
  wealth: z.number().min(0).max(1).default(0.65),
  /** 0 = brand new, 1 = heavily aged/weathered */
  age: z.number().min(0).max(1).default(0.3),
  /** Optional explicit overrides on top of the StyleGrammar defaults */
  roofType: RoofTypeSchema.optional(),
  balconyMode: BalconyModeSchema.optional(),
  setbacks: z.array(SetbackRuleSchema).optional(),
  /** Optional mechanical penthouse or floor */
  includeMechanicalFloor: z.boolean().optional(),
  /** Enable/disable interior rooms & window dressing (default true) */
  generateInteriors: z.boolean().default(true),
  /** Override the grammar's symmetryProbability roll ('auto' uses probability). */
  symmetryOverride: z.enum(['auto', 'symmetric', 'asymmetric']).optional(),
  /** Override the intentional asymmetry motif when asymmetric. */
  asymmetryMotifOverride: AsymmetryMotifSchema.optional(),
  /** Optional explicit material palette variant ID (overrides seeded palette roll). */
  paletteVariantId: z.string().optional(),
  /** Break up long flat street walls with stepped floorplan insets/outsets (default 'auto'). */
  articulationMode: FacadeArticulationModeSchema.optional(),
  /** Number of stepped setback terrace tiers ('auto' scales dynamically with height & footprint size). */
  setbackTiers: SetbackTiersModeSchema.optional(),
  /** Optional override for single-family attached garage side ('left' | 'right' | 'auto'). */
  garageSideOverride: z.enum(['left', 'right', 'auto']).optional(),
});
export type BuildingProgram = z.infer<typeof BuildingProgramSchema>;

export const TagQuerySchema = z.object({
  category: z.string().min(1),
  requiredTags: z.array(z.string()).default([]),
  preferredTags: z.array(z.string()).default([]),
  minWidth: z.number().positive().optional(),
  maxWidth: z.number().positive().optional(),
  minHeight: z.number().positive().optional(),
  maxHeight: z.number().positive().optional(),
});
export type TagQuery = z.infer<typeof TagQuerySchema>;

export const FacadeZoneRuleSchema = z.object({
  floorHeight: z.number().min(2.4).max(7.0),
  wallThickness: z.number().min(0.14).max(0.8),
  targetBayWidth: z.number().min(1.6).max(6.5),
  /** Repeating horizontal bay sequence along street-facing facades */
  bayPattern: z.array(BayTypeSchema).min(1),
  /** Pattern for alley/secondary facades */
  secondaryBayPattern: z.array(BayTypeSchema).optional(),
  /** Window sill height above floor slab */
  sillHeight: z.number().min(0).max(2.0).default(0.85),
  /** Window opening height */
  openingHeight: z.number().min(0.8).max(5.5).default(1.9),
  /** Window opening width (clamped to bay width - minPierWidth) */
  openingWidth: z.number().min(0.6).max(5.5).default(1.35),
  /** Minimum solid pier width between adjacent openings */
  minPierWidth: z.number().min(0.1).max(2.0).default(0.55),
  /** Primary window/bay component query */
  windowQuery: TagQuerySchema.optional(),
  /** Optional door/storefront component query */
  doorQuery: TagQuerySchema.optional(),
  /** Optional balcony component query */
  balconyQuery: TagQuerySchema.optional(),
});
export type FacadeZoneRule = z.infer<typeof FacadeZoneRuleSchema>;

export const TransitionRuleSchema = z.object({
  seam: z.enum([
    'ground_to_base',
    'base_to_shaft',
    'shaft_to_crown',
    'floor_band',
    'roof_perimeter',
    'corner_convex',
  ]),
  profileId: z.enum([
    'plinth_stepped',
    'belt_course_simple',
    'belt_course_molded',
    'cornice_dentil',
    'cornice_modern',
    'coping_flat',
    'spandrel_band',
    'quoin_column',
  ]),
  /** Optional repeated instanced ornament along the seam (e.g. cornice brackets/corbels) */
  ornamentQuery: TagQuerySchema.optional(),
  ornamentSpacing: z.number().min(0.3).max(6.0).optional(),
});
export type TransitionRule = z.infer<typeof TransitionRuleSchema>;

export const InteriorDressingRulesSchema = z.object({
  perimeterDepth: z.number().min(3.0).max(9.0).default(5.2),
  corridorWidth: z.number().min(1.4).max(3.5).default(2.1),
  dropCeiling: z.boolean().default(false),
  blindsProbability: z.number().min(0).max(1).default(0.65),
  curtainProbability: z.number().min(0).max(1).default(0.25),
  litRoomProbability: z.number().min(0).max(1).default(0.55),
  interiorColumnSpacing: z.number().min(3.0).max(10.0).default(5.5),
  lightFixtureSpacing: z.number().min(2.2).max(6.0).default(3.4),
  warmLightColor: RGBTupleSchema.default([1.0, 0.82, 0.56]),
  coolLightColor: RGBTupleSchema.default([0.85, 0.92, 1.0]),
});
export type InteriorDressingRules = z.infer<typeof InteriorDressingRulesSchema>;

export const ArchitecturalPaletteSchema = z.object({
  exteriorWall: RGBTupleSchema,
  baseWall: RGBTupleSchema,
  trim: RGBTupleSchema,
  roof: RGBTupleSchema,
  metal: RGBTupleSchema,
  balconySlab: RGBTupleSchema,
  deckSurface: RGBTupleSchema,
  interiorWall: RGBTupleSchema,
  interiorFloor: RGBTupleSchema,
  interiorCeiling: RGBTupleSchema,
  glassTint: RGBTupleSchema,
});
export type ArchitecturalPalette = z.infer<typeof ArchitecturalPaletteSchema>;

export const WealthTierSchema = z.enum(['modest', 'standard', 'upscale', 'luxury']);
export type WealthTier = z.infer<typeof WealthTierSchema>;

export const NamedMaterialPaletteSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  palette: ArchitecturalPaletteSchema,
  /** Optional architectural sub-style tags favored with this material (e.g. ['brownstone', 'italianate']). */
  preferredTags: z.array(z.string()).default([]),
  /** One-time material tier cost deducted from the building's construction budget (default 0). */
  materialCost: z.number().min(0).default(0),
});
export type NamedMaterialPalette = z.infer<typeof NamedMaterialPaletteSchema>;

export const StyleGrammarSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  era: z.string().min(1),
  eraRange: z.tuple([z.number().int(), z.number().int()]),
  buildingTypes: z.array(BuildingOccupancySchema).min(1),
  wallSystem: WallSystemSchema,
  massing: z.object({
    defaultRoofType: RoofTypeSchema,
    roofPitchDeg: z.number().min(10).max(70).default(34),
    mansardLowerPitchDeg: z.number().min(55).max(82).default(72),
    parapetHeight: z.number().min(0.2).max(2.0).default(1.05),
    eaveOverhang: z.number().min(0).max(1.4).default(0.45),
    defaultBalconyMode: BalconyModeSchema.default('none'),
    balconyDepth: z.number().min(0.8).max(3.0).default(1.55),
    loggiaDepth: z.number().min(1.0).max(3.0).default(1.75),
    defaultSetbacks: z.array(SetbackRuleSchema).default([]),
    raisedBaseHeight: z.number().min(0).max(1.8).default(0),
    /** Default floorplan articulation strategy for breaking up wide street walls. */
    defaultArticulation: FacadeArticulationModeSchema.default('auto'),
    /** Depth in meters of floorplan wall insets/outsets when articulating long facades. */
    articulationDepth: z.number().min(0.6).max(2.6).default(1.45),
    /** Parapet silhouette style on flat-roofed buildings (corbeled brick frieze, stepped tablet, crenellated piers). */
    parapetStyle: ParapetStyleSchema.optional(),
    /** Ground-floor base cladding: contrasting stone base vs matching brick piers down to sidewalk. */
    baseCladdingMode: BaseCladdingModeSchema.optional(),
    /** Corner trim treatment: auto, none (crisp raw brick corners), quoins, or classical pilasters. */
    cornerTrimMode: CornerTrimModeSchema.optional(),
    /** Storefront awning coverage: per-bay, one continuous sloped awning across shopfront bays, or none. */
    awningSpanMode: AwningSpanModeSchema.optional(),
    /** Enable a tall 2-story vertical projecting corner blade sign on commercial loft/corridor facades. */
    tallBladeSign: z.boolean().optional(),
    /** Ground-floor storefront structure: punched masonry openings vs continuous cast-iron columnar shopfront with full entablature. */
    storefrontMode: z.enum(['punched_masonry', 'continuous_cast_iron']).optional(),
    /** Cornice bracket arrangement: evenly spaced vs paired/clustered Italianate console brackets with frieze panels. */
    corniceBracketPattern: z.enum(['uniform', 'paired_clusters']).optional(),
    /** Place miniature paired arched Italianate attic/frieze eyebrow windows directly beneath the overhanging cornice. */
    atticFriezeWindows: z.boolean().optional(),
    /** Optional single-family detached residential massing configuration (garage wing, front porch, cross-gables, siding). */
    singleFamily: SingleFamilyConfigSchema.optional(),
    rooftopProps: z
      .array(
        z.object({
          query: TagQuerySchema,
          count: z.number().int().min(1).max(12).default(1),
          placement: z.enum(['center', 'perimeter', 'deck', 'corner']).default('center'),
        })
      )
      .default([]),
  }),
  zones: z.object({
    base: FacadeZoneRuleSchema,
    shaft: FacadeZoneRuleSchema,
    crown: FacadeZoneRuleSchema.optional(),
    mechanical: FacadeZoneRuleSchema.optional(),
  }),
  transitions: z.array(TransitionRuleSchema).default([]),
  composition: FacadeCompositionRulesSchema.default({}),
  interior: InteriorDressingRulesSchema.default({}),
  palette: ArchitecturalPaletteSchema,
  /** Additional material/color palette variants rolled per seed for city-wide architectural diversity. */
  paletteVariants: z.array(NamedMaterialPaletteSchema).default([]),
  /** Distinct historical/modern sub-style tag families rolled per seed (e.g. Beaux-Arts, Chicago School, Brownstone). */
  subStyleFamilies: z.array(z.object({ id: z.string(), name: z.string(), tags: z.array(z.string()) })).default([]),
});
export type StyleGrammar = z.infer<typeof StyleGrammarSchema>;

export const AssetSocketSchema = z.object({
  name: z.string().min(1),
  role: z.string().min(1),
  offset: Vec3Schema,
  rotationY: z.number().default(0),
});
export type AssetSocket = z.infer<typeof AssetSocketSchema>;

export const CatalogAssetManifestSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum([
    'window',
    'door',
    'storefront',
    'awning',
    'balcony_railing',
    'balcony_bracket',
    'cornice_bracket',
    'dormer',
    'curtain_module',
    'pilaster',
    'facade_ornament',
    'signage',
    'window_accessory',
    'rooftop_hvac',
    'rooftop_water_tower',
    'rooftop_chimney',
    'rooftop_skylight',
    'rooftop_bulkhead',
    'rooftop_cupola',
    'rooftop_pergola',
    'rooftop_planter',
    'rooftop_vent',
    'fire_escape',
    'sconce',
    'interior_blinds',
    'interior_curtains',
    'interior_light',
    'interior_column',
    'interior_radiator',
    'quoin',
    'garage_door',
    'porch_column',
    'gable_vent',
  ]),
  tags: z.array(z.string()).default([]),
  eraRange: z.tuple([z.number().int(), z.number().int()]).optional(),
  buildingTypes: z.array(BuildingOccupancySchema).default(['residential', 'commercial', 'mixed_use']),
  source: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('glb'),
      uri: z.string().min(1),
      wniteUri: z.string().optional(),
    }),
    z.object({
      type: z.literal('procedural'),
      generatorId: z.string().min(1),
      params: z.record(z.unknown()).default({}),
    }),
  ]),
  /** Canonical bounds in meters: Y-up, origin bottom-center on wall plane, facing +Z. */
  bounds: z.object({
    width: z.number().positive(),
    height: z.number().positive(),
    depth: z.number().positive(),
  }),
  embedDepth: z.number().min(0).default(0),
  protrusionDepth: z.number().min(0).default(0),
  cutout: z
    .object({
      width: z.number().positive(),
      height: z.number().positive(),
      offsetY: z.number().default(0),
    })
    .optional(),
  sockets: z.array(AssetSocketSchema).default([]),
  defaultColor: RGBTupleSchema.optional(),
  roughness: z.number().min(0).max(1).default(0.75),
  metalness: z.number().min(0).max(1).default(0.0),
  /** One-time kit/mold budget cost when selected for a building (auto-estimated if omitted). */
  cost: z.number().min(0).optional(),
  /** Architectural wealth tier for budget & centerpiece prioritization. */
  wealthTier: WealthTierSchema.optional(),
});
export type CatalogAssetManifest = z.infer<typeof CatalogAssetManifestSchema>;

/** Raw indexed triangle mesh compatible with webnite's RawMeshData. */
export interface RawMeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  tangents?: Float32Array;
  indices: Uint32Array;
}

export type ShellRole =
  | 'exterior_wall'
  | 'base_wall'
  | 'interior_wall'
  | 'floor_slab'
  | 'ceiling'
  | 'roof'
  | 'trim_sweep'
  | 'balcony_slab'
  | 'deck_surface'
  | 'stair_core'
  | 'metal_trim'
  | 'lit_interior_emissive';

export interface ProceduralShellMesh {
  key: string;
  role: ShellRole;
  color: RGBTuple;
  roughness: number;
  metalness: number;
  emissive?: RGBTuple;
  emissiveIntensity?: number;
  mesh: RawMeshData;
}

export interface CatalogPlacement {
  assetId: string;
  /** Column-major 4x4 transform matrix (Three.js Matrix4.elements layout). */
  matrix: Float32Array;
  /** Optional linear RGB tint override. */
  color?: RGBTuple;
  /** Optional per-instance custom scalar (e.g. lit state [0..1] or cutaway floor index). */
  customParam?: number;
  meta: {
    floor: number;
    roomId?: string;
    role: string;
    edgeIndex?: number;
  };
}

export interface RoomInfo {
  id: string;
  floor: number;
  type: RoomType;
  polygon: Vec2[];
  center: Vec2;
  isLit: boolean;
  edgeIndex: number;
}

export interface TerraceDeckInfo {
  floor: number;
  elevation: number;
  outer: Vec2[];
  holes: Vec2[][];
}

export interface CompiledFloorInfo {
  floorIndex: number;
  elevation: number;
  height: number;
  zone: 'base' | 'shaft' | 'crown' | 'mechanical';
  outer: Vec2[];
  holes: Vec2[][];
  rooms: RoomInfo[];
}

export interface RoomLightAnchor {
  roomId: string;
  floor: number;
  roomType: RoomType;
  position: Vec3;
  color: RGBTuple;
  intensity: number;
  radius: number;
  isLit: boolean;
}

export interface BuildingBounds {
  min: Vec3;
  max: Vec3;
  center: Vec3;
  radius: number;
}

export type BudgetSlotRole = 'centerpiece' | 'primary' | 'secondary' | 'utility';

export interface BudgetLineItem {
  slot: string;
  assetId: string;
  name: string;
  cost: number;
  role: BudgetSlotRole;
}

export interface BuildingBudgetLedger {
  wealth: number;
  totalBudget: number;
  spent: number;
  remaining: number;
  materialCost: number;
  lineItems: BudgetLineItem[];
}

export interface SingleFamilySiteHint {
  garageCenterX: number;
  garageFrontZ: number;
  garageWidth: number;
  porchCenterX: number;
  porchFrontZ: number;
  houseMinX: number;
  houseMaxX: number;
  houseMinZ: number;
  houseMaxZ: number;
}

export interface CompiledBuilding {
  id: string;
  seed: number;
  program: BuildingProgram;
  grammar: StyleGrammar;
  bounds: BuildingBounds;
  shells: ProceduralShellMesh[];
  glassPanes: RawMeshData;
  instances: CatalogPlacement[];
  floors: CompiledFloorInfo[];
  terraces: TerraceDeckInfo[];
  lights: RoomLightAnchor[];
  budget: BuildingBudgetLedger;
  /** Optional site layout hints for detached single-family homes (driveway & front walkway alignment). */
  siteHint?: SingleFamilySiteHint;
  stats: {
    shellTriangles: number;
    glassTriangles: number;
    instanceCount: number;
    uniqueCatalogAssets: number;
    floorCount: number;
    roomCount: number;
    windowCount: number;
    balconyCount: number;
    terraceCount: number;
    isSymmetric: boolean;
    compositionLabel: string;
    materialPaletteName: string;
    subStyleName: string;
    appliedArticulation: Exclude<FacadeArticulationMode, 'auto'>;
  };
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  path: string;
  message: string;
  suggestion?: string;
}

export interface ValidationReport {
  valid: boolean;
  issues: ValidationIssue[];
}
