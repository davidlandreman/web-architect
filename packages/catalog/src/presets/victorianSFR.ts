import {
  StyleGrammarSchema,
  type NamedMaterialPalette,
  type StyleGrammar,
} from '@web-architect/core';

const VICTORIAN_1900S_SFR_PALETTE_VARIANTS: NamedMaterialPalette[] = [
  {
    id: 'vic_butter_ochre',
    name: 'Queen Anne Butter-Ochre & Forest Slate',
    preferredTags: ['victorian_1900s', 'queen_anne'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.8, 0.67, 0.39],
      baseWall: [0.51, 0.29, 0.22],
      trim: [0.95, 0.93, 0.85],
      roof: [0.22, 0.27, 0.24],
      metal: [0.2, 0.31, 0.27],
      balconySlab: [0.64, 0.56, 0.48],
      deckSurface: [0.54, 0.41, 0.28],
      interiorWall: [0.94, 0.91, 0.84],
      interiorFloor: [0.52, 0.39, 0.26],
      interiorCeiling: [0.96, 0.95, 0.91],
      glassTint: [0.68, 0.78, 0.86],
    },
  },
  {
    id: 'vic_slate_blue',
    name: 'Victorian Slate-Blue, Cream & Red Brick',
    preferredTags: ['victorian_1900s', 'queen_anne'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.39, 0.49, 0.59],
      baseWall: [0.55, 0.26, 0.2],
      trim: [0.95, 0.93, 0.87],
      roof: [0.25, 0.26, 0.29],
      metal: [0.21, 0.33, 0.3],
      balconySlab: [0.66, 0.64, 0.6],
      deckSurface: [0.52, 0.4, 0.28],
      interiorWall: [0.93, 0.91, 0.86],
      interiorFloor: [0.5, 0.38, 0.27],
      interiorCeiling: [0.96, 0.95, 0.92],
      glassTint: [0.66, 0.78, 0.86],
    },
  },
  {
    id: 'vic_dusty_plum',
    name: 'Painted Lady Dusty Plum & Putty Cream',
    preferredTags: ['victorian_1900s', 'queen_anne'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.49, 0.38, 0.46],
      baseWall: [0.58, 0.54, 0.48],
      trim: [0.93, 0.9, 0.82],
      roof: [0.24, 0.24, 0.27],
      metal: [0.22, 0.35, 0.31],
      balconySlab: [0.64, 0.61, 0.57],
      deckSurface: [0.52, 0.39, 0.27],
      interiorWall: [0.93, 0.9, 0.85],
      interiorFloor: [0.49, 0.37, 0.26],
      interiorCeiling: [0.96, 0.94, 0.91],
      glassTint: [0.67, 0.77, 0.85],
    },
  },
  {
    id: 'vic_terracotta_clapboard',
    name: '1900s Terracotta Clapboard & Verdigris',
    preferredTags: ['victorian_1900s', 'queen_anne'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.68, 0.36, 0.26],
      baseWall: [0.56, 0.51, 0.44],
      trim: [0.94, 0.91, 0.83],
      roof: [0.24, 0.34, 0.31],
      metal: [0.22, 0.39, 0.34],
      balconySlab: [0.65, 0.61, 0.55],
      deckSurface: [0.53, 0.4, 0.27],
      interiorWall: [0.94, 0.9, 0.84],
      interiorFloor: [0.51, 0.38, 0.26],
      interiorCeiling: [0.96, 0.94, 0.9],
      glassTint: [0.67, 0.78, 0.85],
    },
  },
  {
    id: 'vic_classic_ivory',
    name: 'Folk Victorian Ivory & Heritage Green Trim',
    preferredTags: ['victorian_1900s', 'queen_anne'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.91, 0.88, 0.8],
      baseWall: [0.62, 0.59, 0.53],
      trim: [0.26, 0.36, 0.29], // Classic deep forest-green Victorian trim!
      roof: [0.24, 0.25, 0.28],
      metal: [0.18, 0.24, 0.2],
      balconySlab: [0.66, 0.64, 0.59],
      deckSurface: [0.54, 0.42, 0.29],
      interiorWall: [0.94, 0.92, 0.86],
      interiorFloor: [0.52, 0.4, 0.28],
      interiorCeiling: [0.97, 0.96, 0.93],
      glassTint: [0.66, 0.77, 0.85],
    },
  },
  {
    id: 'vic_heritage_brick',
    name: '1900s Red Brick Queen Anne & Limestone',
    preferredTags: ['victorian_1900s', 'queen_anne'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.54, 0.24, 0.19],
      baseWall: [0.66, 0.62, 0.55],
      trim: [0.91, 0.88, 0.8],
      roof: [0.23, 0.25, 0.28],
      metal: [0.2, 0.33, 0.29],
      balconySlab: [0.66, 0.63, 0.58],
      deckSurface: [0.51, 0.39, 0.27],
      interiorWall: [0.93, 0.9, 0.84],
      interiorFloor: [0.5, 0.38, 0.26],
      interiorCeiling: [0.96, 0.94, 0.9],
      glassTint: [0.67, 0.77, 0.85],
    },
  },
];

/**
 * 1900s Single-Family Queen Anne Victorian ("Painted Lady"):
 * Asymmetrical 2.5-story Queen Anne Victorian featuring a projecting 8-sided octagonal corner
 * turret with a steep conical witch-hat spire & copper finial, projecting front gable wing with
 * sunburst gingerbread crest & arched attic window, wide wraparound covered porch with turned
 * spindle balustrades & frieze valence, tall slender Victorian windows, Eastlake carved entry
 * door, corbeled multi-flue brick chimney, and rich Painted Lady color palettes.
 */
export const VICTORIAN_1900S_SFR: StyleGrammar = StyleGrammarSchema.parse({
  id: 'victorian_1900s_sfr',
  name: '1900s Queen Anne Victorian House',
  description:
    'Turn-of-the-century 2.5-story Queen Anne Victorian single-family home featuring an octagonal corner turret with steep conical spire and copper finial, wraparound gingerbread spindle porch, steep gabled roof with wrought-iron ridge cresting, arched attic gable windows, Eastlake carved front door, and Painted Lady palettes.',
  era: '1900s',
  eraRange: [1882, 1912],
  buildingTypes: ['single_family', 'residential'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'gable',
    roofPitchDeg: 43,
    mansardLowerPitchDeg: 72,
    parapetHeight: 0.4,
    eaveOverhang: 0.48,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.4,
    defaultSetbacks: [],
    raisedBaseHeight: 0.84,
    defaultArticulation: 'none',
    articulationDepth: 1.0,
    singleFamily: {
      massingStyle: 'victorian_turret',
      turretRadius: 2.02,
      garage: {
        enabled: false,
        side: 'auto',
        bays: '1_car',
        projectionDepth: 0,
        width: 3.8,
        depth: 6.0,
        bonusRoomAbove: false,
        roofType: 'front_gable',
      },
      porch: {
        enabled: true,
        style: 'full_shed',
        depth: 2.25,
        railings: true,
      },
      frontGableWing: {
        enabled: true,
        width: 4.5,
        projectionDepth: 1.38,
        stories: 2,
      },
      rearDeck: true,
      frontWainscotHeight: 0,
      horizontalSidingRelief: true,
      cornerBoards: true,
      palladianFoyerWindow: false,
    },
    rooftopProps: [],
  },
  zones: {
    base: {
      floorHeight: 3.15,
      wallThickness: 0.28,
      targetBayWidth: 2.4,
      bayPattern: ['window', 'window'],
      sillHeight: 0.68,
      openingHeight: 1.85,
      openingWidth: 0.95,
      minPierWidth: 0.45,
      doorQuery: {
        category: 'door',
        requiredTags: ['victorian_1900s'],
        preferredTags: ['queen_anne', 'eastlake', 'single_family'],
      },
      windowQuery: {
        category: 'window',
        requiredTags: ['victorian_1900s'],
        preferredTags: ['queen_anne', 'tall_sash', 'parlor'],
      },
    },
    shaft: {
      floorHeight: 2.92,
      wallThickness: 0.26,
      targetBayWidth: 2.4,
      bayPattern: ['window', 'window'],
      sillHeight: 0.58,
      openingHeight: 1.85,
      openingWidth: 0.95,
      minPierWidth: 0.45,
      windowQuery: {
        category: 'window',
        requiredTags: ['victorian_1900s'],
        preferredTags: ['queen_anne', 'tall_sash'],
      },
    },
  },
  transitions: [],
  composition: {
    symmetryProbability: 0.0,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'none',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
  },
  interior: {
    perimeterDepth: 4.2,
    corridorWidth: 1.6,
    dropCeiling: false,
    blindsProbability: 0.35,
    curtainProbability: 0.72,
    litRoomProbability: 0.78,
    interiorColumnSpacing: 4.8,
    lightFixtureSpacing: 3.2,
    warmLightColor: [1.0, 0.78, 0.44],
    coolLightColor: [0.92, 0.92, 0.96],
  },
  palette: {
    exteriorWall: [0.43, 0.53, 0.45], // Painted Lady Heritage Sage Green
    baseWall: [0.54, 0.25, 0.21], // Classic 1900s Red Brick Foundation & Chimney
    trim: [0.94, 0.91, 0.82], // Warm Victorian Cream Trim, Spindles & Gingerbread
    roof: [0.24, 0.26, 0.29], // Charcoal Slate Shingles
    metal: [0.22, 0.36, 0.32], // Patinated Verdigris Copper Finial, Spire Ribs & Cresting
    balconySlab: [0.56, 0.5, 0.44], // Painted Porch Deck & Steps
    deckSurface: [0.53, 0.4, 0.27], // Rear Wooden Porch
    interiorWall: [0.93, 0.9, 0.83],
    interiorFloor: [0.5, 0.38, 0.26],
    interiorCeiling: [0.96, 0.94, 0.9],
    glassTint: [0.68, 0.78, 0.86],
  },
  paletteVariants: VICTORIAN_1900S_SFR_PALETTE_VARIANTS,
  subStyleFamilies: [
    { id: 'vic_queen_anne_gingerbread', name: 'Queen Anne Painted Lady', tags: ['victorian_1900s', 'queen_anne', 'gingerbread', 'eastlake'] },
    { id: 'vic_folk_turret', name: '1900s Turret & Spindle Victorian', tags: ['victorian_1900s', 'queen_anne', 'turret', 'parlor'] },
  ],
});
