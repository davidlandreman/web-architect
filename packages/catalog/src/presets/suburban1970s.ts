import {
  StyleGrammarSchema,
  type NamedMaterialPalette,
  type StyleGrammar,
} from '@web-architect/core';

const SUBURBAN_1970S_PALETTE_VARIANTS: NamedMaterialPalette[] = [
  {
    id: 'sub70s_cedar_autumn_brick',
    name: '1970s Cedar T1-11 & Autumn Tan Brick',
    preferredTags: ['suburban_1970s', 'bilevel', 'midcentury'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.54, 0.37, 0.25], // Stained vertical cedar siding
      baseWall: [0.64, 0.48, 0.36], // Autumn tan/buff brick lower level
      trim: [0.24, 0.19, 0.16], // Dark espresso/bronze 1970s trim!
      roof: [0.27, 0.23, 0.2],
      metal: [0.15, 0.14, 0.14],
      balconySlab: [0.75, 0.74, 0.71],
      deckSurface: [0.52, 0.37, 0.24],
      interiorWall: [0.92, 0.89, 0.82],
      interiorFloor: [0.55, 0.42, 0.29],
      interiorCeiling: [0.95, 0.94, 0.91],
      glassTint: [0.66, 0.76, 0.82],
    },
  },
  {
    id: 'sub70s_harvest_gold',
    name: '1970s Harvest Gold & Brownstone Brick',
    preferredTags: ['suburban_1970s', 'bilevel', 'traditional'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.78, 0.65, 0.38], // Iconic 1970s harvest gold siding
      baseWall: [0.46, 0.31, 0.24], // Deep brownstone brick lower level
      trim: [0.93, 0.91, 0.86],
      roof: [0.29, 0.26, 0.22],
      metal: [0.16, 0.16, 0.16],
      balconySlab: [0.76, 0.74, 0.7],
      deckSurface: [0.56, 0.43, 0.29],
      interiorWall: [0.93, 0.9, 0.83],
      interiorFloor: [0.56, 0.43, 0.3],
      interiorCeiling: [0.96, 0.95, 0.92],
      glassTint: [0.66, 0.76, 0.83],
    },
  },
  {
    id: 'sub70s_barn_red_stone',
    name: '1970s Barn-Red Vertical & Buff Stone',
    preferredTags: ['suburban_1970s', 'bilevel', 'midcentury'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.53, 0.24, 0.19], // Rustic 1970s barn-red board-and-batten
      baseWall: [0.69, 0.65, 0.57], // Split-face buff limestone lower level
      trim: [0.93, 0.92, 0.89],
      roof: [0.25, 0.25, 0.27],
      metal: [0.15, 0.16, 0.17],
      balconySlab: [0.76, 0.75, 0.72],
      deckSurface: [0.54, 0.41, 0.28],
      interiorWall: [0.93, 0.91, 0.86],
      interiorFloor: [0.55, 0.43, 0.31],
      interiorCeiling: [0.96, 0.95, 0.93],
      glassTint: [0.65, 0.76, 0.84],
    },
  },
  {
    id: 'sub70s_powder_blue_brick',
    name: '1970s Powder-Blue & Red Brick',
    preferredTags: ['suburban_1970s', 'bilevel', 'traditional'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.52, 0.62, 0.72], // Classic 1970s colonial blue aluminum siding
      baseWall: [0.55, 0.27, 0.21], // Red pressed brick lower level
      trim: [0.95, 0.95, 0.93],
      roof: [0.25, 0.26, 0.29],
      metal: [0.15, 0.16, 0.18],
      balconySlab: [0.77, 0.76, 0.74],
      deckSurface: [0.55, 0.42, 0.29],
      interiorWall: [0.93, 0.92, 0.89],
      interiorFloor: [0.56, 0.44, 0.32],
      interiorCeiling: [0.96, 0.96, 0.95],
      glassTint: [0.65, 0.76, 0.85],
    },
  },
  {
    id: 'sub70s_driftwood_fieldstone',
    name: '1970s Driftwood Gray & Fieldstone',
    preferredTags: ['suburban_1970s', 'bilevel', 'midcentury'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.63, 0.61, 0.56], // Weathered driftwood gray T1-11
      baseWall: [0.52, 0.5, 0.46], // Earth-tone fieldstone lower level
      trim: [0.26, 0.24, 0.22], // Dark charcoal-brown trim
      roof: [0.24, 0.24, 0.25],
      metal: [0.14, 0.14, 0.15],
      balconySlab: [0.75, 0.74, 0.71],
      deckSurface: [0.53, 0.41, 0.29],
      interiorWall: [0.92, 0.91, 0.87],
      interiorFloor: [0.54, 0.43, 0.31],
      interiorCeiling: [0.96, 0.95, 0.93],
      glassTint: [0.65, 0.76, 0.84],
    },
  },
  {
    id: 'sub70s_white_aluminum_brick',
    name: '1970s White Aluminum & Red Brick',
    preferredTags: ['suburban_1970s', 'bilevel', 'traditional'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.91, 0.9, 0.87], // Crisp 1970s white aluminum siding
      baseWall: [0.56, 0.26, 0.2], // Classic red brick lower level
      trim: [0.95, 0.95, 0.93],
      roof: [0.24, 0.25, 0.27],
      metal: [0.14, 0.15, 0.16],
      balconySlab: [0.77, 0.76, 0.74],
      deckSurface: [0.56, 0.43, 0.29],
      interiorWall: [0.94, 0.93, 0.9],
      interiorFloor: [0.56, 0.44, 0.32],
      interiorCeiling: [0.97, 0.97, 0.96],
      glassTint: [0.65, 0.76, 0.84],
    },
  },
];

/**
 * 1970s Bi-Level (Raised Ranch / Split-Foyer) Single-Family Home:
 * Classic 1970s North American suburban split-foyer featuring a grade-level brick lower floor
 * with tucked-under built-in 2-car garage and high-sill daylight basement windows, a signature
 * cantilevered upper living floor projecting ~0.54m forward with soffit corbels, vertical
 * board-and-batten siding relief, wide living-room picture/bay window, raised split-foyer entry
 * stoop with wrought-iron railings, low-pitched side-gable/hip roof, and an elevated 2nd-story
 * backyard timber deck with full exterior staircase.
 */
export const SUBURBAN_1970S_BILEVEL: StyleGrammar = StyleGrammarSchema.parse({
  id: 'suburban_1970s_bilevel',
  name: '1970s Bi-Level (Raised Ranch)',
  description:
    'Iconic 1970s suburban bi-level / split-foyer home featuring a brick lower daylight-basement level with tucked-under 2-car garage, cantilevered upper living floor overhang with soffit corbels, vertical board-and-batten siding, tripartite picture window, raised split-foyer entry stoop with wrought-iron railings, and elevated 2nd-story rear wood deck.',
  era: '1970s',
  eraRange: [1966, 1983],
  buildingTypes: ['single_family', 'residential'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'gable',
    roofPitchDeg: 22,
    mansardLowerPitchDeg: 72,
    parapetHeight: 0.35,
    eaveOverhang: 0.54,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.4,
    defaultSetbacks: [],
    raisedBaseHeight: 0.08,
    defaultArticulation: 'none',
    articulationDepth: 1.0,
    singleFamily: {
      massingStyle: 'bilevel',
      bilevelOverhang: 0.54,
      verticalSidingRelief: true,
      garage: {
        enabled: true,
        side: 'auto',
        bays: '2_car',
        projectionDepth: 0,
        width: 6.1,
        depth: 6.5,
        bonusRoomAbove: true,
        roofType: 'front_gable',
      },
      porch: {
        enabled: true,
        style: 'full_shed',
        depth: 1.65,
        railings: true,
      },
      frontGableWing: {
        enabled: false,
        width: 4.0,
        projectionDepth: 1.0,
        stories: 2,
      },
      rearDeck: true,
      frontWainscotHeight: 2.5,
      horizontalSidingRelief: false,
      cornerBoards: true,
      palladianFoyerWindow: false,
    },
    rooftopProps: [],
  },
  zones: {
    base: {
      floorHeight: 2.48,
      wallThickness: 0.26,
      targetBayWidth: 2.8,
      bayPattern: ['window', 'window'],
      sillHeight: 1.35,
      openingHeight: 0.85,
      openingWidth: 1.35,
      minPierWidth: 0.5,
      doorQuery: {
        category: 'door',
        requiredTags: ['suburban_1970s'],
        preferredTags: ['bilevel', 'single_family', 'entrance'],
      },
      windowQuery: {
        category: 'window',
        requiredTags: ['suburban_1970s', 'basement_window'],
        preferredTags: ['bilevel', 'single_family'],
      },
    },
    shaft: {
      floorHeight: 2.66,
      wallThickness: 0.26,
      targetBayWidth: 2.8,
      bayPattern: ['window', 'window', 'window'],
      sillHeight: 0.82,
      openingHeight: 1.35,
      openingWidth: 1.45,
      minPierWidth: 0.5,
      windowQuery: {
        category: 'window',
        requiredTags: ['suburban_1970s'],
        preferredTags: ['bilevel', 'single_family', 'slider', 'picture_window'],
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
    perimeterDepth: 4.0,
    corridorWidth: 1.5,
    dropCeiling: false,
    blindsProbability: 0.62,
    curtainProbability: 0.35,
    litRoomProbability: 0.74,
    interiorColumnSpacing: 5.0,
    lightFixtureSpacing: 3.2,
    warmLightColor: [1.0, 0.79, 0.48],
    coolLightColor: [0.92, 0.94, 0.98],
  },
  palette: {
    exteriorWall: [0.51, 0.55, 0.41], // Iconic 1970s Avocado-Olive Vertical Siding
    baseWall: [0.55, 0.28, 0.21], // Warm Red-Brown Brick Lower Level
    trim: [0.93, 0.92, 0.87], // Warm Off-White Fascia, Corbels & Trim
    roof: [0.27, 0.25, 0.23], // Weathered Bark-Brown 3-Tab Shingles
    metal: [0.15, 0.15, 0.16], // Black Wrought-Iron Stoop Railings & Cylinder Lanterns
    balconySlab: [0.76, 0.75, 0.72], // Concrete Stoop & Steps
    deckSurface: [0.55, 0.41, 0.27], // Pressure-Treated Elevated Rear Wood Deck
    interiorWall: [0.92, 0.89, 0.83],
    interiorFloor: [0.55, 0.42, 0.29],
    interiorCeiling: [0.95, 0.94, 0.91],
    glassTint: [0.66, 0.76, 0.83],
  },
  paletteVariants: SUBURBAN_1970S_PALETTE_VARIANTS,
  subStyleFamilies: [
    { id: 'sub70s_bilevel_midcentury', name: '1970s Mid-Century Split-Foyer', tags: ['bilevel', 'midcentury', 'diamond', 'picture_window', 'flush'] },
    { id: 'sub70s_bilevel_bay', name: '1970s Bay-Window Raised Ranch', tags: ['bilevel', 'bay_window', 'traditional', 'flush'] },
  ],
});
