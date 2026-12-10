import {
  StyleGrammarSchema,
  type NamedMaterialPalette,
  type StyleGrammar,
} from '@web-architect/core';

const SUBURBAN_1990S_PALETTE_VARIANTS: NamedMaterialPalette[] = [
  {
    id: 'sub90s_sage_tan_brick',
    name: 'Muted Sage Siding & Tan Brick',
    preferredTags: ['suburban_1990s', 'colonial', 'shuttered'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.58, 0.65, 0.58],
      baseWall: [0.68, 0.56, 0.44],
      trim: [0.95, 0.94, 0.9],
      roof: [0.3, 0.29, 0.27],
      metal: [0.18, 0.2, 0.19],
      balconySlab: [0.76, 0.75, 0.72],
      deckSurface: [0.56, 0.43, 0.29],
      interiorWall: [0.92, 0.91, 0.87],
      interiorFloor: [0.58, 0.46, 0.34],
      interiorCeiling: [0.96, 0.96, 0.94],
      glassTint: [0.66, 0.77, 0.85],
    },
  },
  {
    id: 'sub90s_slate_blue',
    name: 'Colonial Slate-Blue & Red Brick',
    preferredTags: ['suburban_1990s', 'colonial', 'fanlight'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.5, 0.59, 0.68],
      baseWall: [0.54, 0.26, 0.21],
      trim: [0.96, 0.95, 0.93],
      roof: [0.25, 0.26, 0.29],
      metal: [0.16, 0.17, 0.2],
      balconySlab: [0.78, 0.77, 0.75],
      deckSurface: [0.55, 0.42, 0.28],
      interiorWall: [0.93, 0.92, 0.89],
      interiorFloor: [0.56, 0.44, 0.32],
      interiorCeiling: [0.96, 0.96, 0.95],
      glassTint: [0.65, 0.76, 0.85],
    },
  },
  {
    id: 'sub90s_putty_gray',
    name: 'Warm Putty-Gray & Cultured Stone',
    preferredTags: ['suburban_1990s', 'neo_eclectic', 'traditional'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.71, 0.7, 0.67],
      baseWall: [0.56, 0.54, 0.5],
      trim: [0.95, 0.95, 0.93],
      roof: [0.24, 0.24, 0.26],
      metal: [0.16, 0.16, 0.18],
      balconySlab: [0.77, 0.76, 0.74],
      deckSurface: [0.54, 0.42, 0.3],
      interiorWall: [0.93, 0.92, 0.9],
      interiorFloor: [0.55, 0.44, 0.33],
      interiorCeiling: [0.96, 0.96, 0.95],
      glassTint: [0.64, 0.76, 0.84],
    },
  },
  {
    id: 'sub90s_butter_cream',
    name: 'Buttercream Colonial & Pressed Brick',
    preferredTags: ['suburban_1990s', 'colonial', 'sunburst'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.88, 0.82, 0.63],
      baseWall: [0.58, 0.3, 0.22],
      trim: [0.96, 0.95, 0.91],
      roof: [0.32, 0.29, 0.25],
      metal: [0.18, 0.21, 0.18],
      balconySlab: [0.78, 0.76, 0.72],
      deckSurface: [0.58, 0.44, 0.29],
      interiorWall: [0.94, 0.92, 0.87],
      interiorFloor: [0.57, 0.45, 0.32],
      interiorCeiling: [0.96, 0.95, 0.93],
      glassTint: [0.66, 0.77, 0.84],
    },
  },
  {
    id: 'sub90s_warm_taupe',
    name: '1990s Khaki Taupe & Brownstone Brick',
    preferredTags: ['suburban_1990s', 'ranch', 'craftsman'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.73, 0.67, 0.58],
      baseWall: [0.47, 0.34, 0.27],
      trim: [0.94, 0.93, 0.89],
      roof: [0.28, 0.25, 0.23],
      metal: [0.2, 0.18, 0.16],
      balconySlab: [0.76, 0.74, 0.7],
      deckSurface: [0.56, 0.42, 0.28],
      interiorWall: [0.93, 0.91, 0.86],
      interiorFloor: [0.56, 0.44, 0.31],
      interiorCeiling: [0.96, 0.95, 0.93],
      glassTint: [0.66, 0.76, 0.83],
    },
  },
  {
    id: 'sub90s_classic_all_brick',
    name: 'Traditional Red Brick & Cream Trim',
    preferredTags: ['suburban_1990s', 'neo_eclectic', 'colonial'],
    materialCost: 0,
    palette: {
      exteriorWall: [0.57, 0.29, 0.22],
      baseWall: [0.51, 0.25, 0.19],
      trim: [0.94, 0.92, 0.87],
      roof: [0.26, 0.27, 0.28],
      metal: [0.16, 0.17, 0.18],
      balconySlab: [0.76, 0.74, 0.71],
      deckSurface: [0.55, 0.42, 0.28],
      interiorWall: [0.93, 0.91, 0.87],
      interiorFloor: [0.55, 0.43, 0.31],
      interiorCeiling: [0.96, 0.95, 0.93],
      glassTint: [0.65, 0.76, 0.84],
    },
  },
];

/**
 * 1. 1990s 2-Story Suburban Colonial
 * Classic North American 1990s subdivision home: 2-story side-gable main volume, projecting
 * 2-car front-gable attached garage at driveway grade, covered front porch with turned colonial
 * columns & white railings, brick wainscot base, horizontal siding relief, shuttered 6-over-6
 * windows, exterior brick chimney chase, and rear wooden backyard deck.
 */
export const SUBURBAN_1990S_COLONIAL: StyleGrammar = StyleGrammarSchema.parse({
  id: 'suburban_1990s_colonial',
  name: '1990s 2-Story Suburban Colonial',
  description:
    'Classic 1990s suburban 2-story colonial residence with projecting 2-car front-gable garage, full covered shed front porch, turned colonial columns, brick wainscot base, horizontal clapboard siding relief, shuttered 6-over-6 windows, and rear timber deck.',
  era: '1990s',
  eraRange: [1988, 2004],
  buildingTypes: ['single_family', 'residential'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'gable',
    roofPitchDeg: 30,
    mansardLowerPitchDeg: 72,
    parapetHeight: 0.4,
    eaveOverhang: 0.46,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.4,
    defaultSetbacks: [],
    raisedBaseHeight: 0.56,
    defaultArticulation: 'none',
    articulationDepth: 1.0,
    singleFamily: {
      garage: {
        enabled: true,
        side: 'auto',
        bays: '2_car',
        projectionDepth: 2.35,
        width: 6.35,
        depth: 6.8,
        bonusRoomAbove: false,
        roofType: 'front_gable',
      },
      porch: {
        enabled: true,
        style: 'full_shed',
        depth: 2.05,
        railings: true,
      },
      frontGableWing: {
        enabled: false,
        width: 4.2,
        projectionDepth: 1.2,
        stories: 2,
      },
      rearDeck: true,
      frontWainscotHeight: 1.05,
      horizontalSidingRelief: true,
      cornerBoards: true,
      palladianFoyerWindow: false,
    },
    rooftopProps: [],
  },
  zones: {
    base: {
      floorHeight: 2.85,
      wallThickness: 0.26,
      targetBayWidth: 2.6,
      bayPattern: ['window', 'window'],
      sillHeight: 0.72,
      openingHeight: 1.52,
      openingWidth: 1.0,
      minPierWidth: 0.55,
      doorQuery: {
        category: 'door',
        requiredTags: ['suburban_1990s'],
        preferredTags: ['single_family', 'entrance', 'colonial', 'oval_glass'],
      },
      windowQuery: {
        category: 'window',
        requiredTags: ['suburban_1990s', 'shuttered'],
        preferredTags: ['single_family', 'colonial', 'double_hung'],
      },
    },
    shaft: {
      floorHeight: 2.7,
      wallThickness: 0.24,
      targetBayWidth: 2.6,
      bayPattern: ['window', 'window', 'window'],
      sillHeight: 0.68,
      openingHeight: 1.52,
      openingWidth: 1.0,
      minPierWidth: 0.55,
      windowQuery: {
        category: 'window',
        requiredTags: ['suburban_1990s', 'shuttered'],
        preferredTags: ['single_family', 'colonial', 'double_hung'],
      },
    },
  },
  transitions: [],
  composition: {
    symmetryProbability: 1.0,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'entrance_stack',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
  },
  interior: {
    perimeterDepth: 4.0,
    corridorWidth: 1.5,
    dropCeiling: false,
    blindsProbability: 0.65,
    curtainProbability: 0.45,
    litRoomProbability: 0.72,
    interiorColumnSpacing: 5.0,
    lightFixtureSpacing: 3.2,
    warmLightColor: [1.0, 0.81, 0.52],
    coolLightColor: [0.92, 0.94, 0.98],
  },
  palette: {
    exteriorWall: [0.85, 0.81, 0.73], // Classic 1990s Almond Vinyl Siding
    baseWall: [0.56, 0.27, 0.21], // Warm Red Brick Wainscot & Chimney
    trim: [0.95, 0.94, 0.91], // Crisp White Fascia, Corner Boards & Columns
    roof: [0.27, 0.27, 0.28], // Charcoal Architectural Shingles
    metal: [0.16, 0.17, 0.18], // Black Coach Lanterns & Chimney Flues
    balconySlab: [0.77, 0.76, 0.73], // Poured Concrete Porch & Steps
    deckSurface: [0.58, 0.44, 0.3], // Cedar Backyard Deck
    interiorWall: [0.93, 0.91, 0.87],
    interiorFloor: [0.57, 0.45, 0.33],
    interiorCeiling: [0.96, 0.96, 0.94],
    glassTint: [0.66, 0.77, 0.85],
  },
  paletteVariants: SUBURBAN_1990S_PALETTE_VARIANTS,
  subStyleFamilies: [
    { id: 'sub90s_colonial_sunburst', name: '1990s Colonial Sunburst', tags: ['colonial', 'sunburst', 'oval_glass'] },
    { id: 'sub90s_colonial_traditional', name: '1990s Traditional Shuttered', tags: ['colonial', 'colonial_lites', 'traditional'] },
    { id: 'sub90s_colonial_craftsman', name: '1990s Transitional Porch', tags: ['craftsman', 'solid_panel', 'traditional'] },
  ],
});

/**
 * 2. 1990s Neo-Eclectic Cross-Gable (Move-Up Suburban Two-Story)
 * Signature 1990s move-up subdivision design: nested multi-gable front elevation with projecting
 * 2-car (or 3-car) garage wing, projecting 2-story living-room front gable wing, pedimented
 * front-gable entry portico, iconic 2nd-story Palladian arched foyer window, and full 1st-story
 * brick/stone front facade.
 */
export const SUBURBAN_1990S_NEO_ECLECTIC: StyleGrammar = StyleGrammarSchema.parse({
  id: 'suburban_1990s_neo_eclectic',
  name: '1990s Neo-Eclectic Cross-Gable',
  description:
    'Move-up 1990s suburban 2-story home featuring nested cross-gables, projecting 2- or 3-car attached garage, 2-story front living gable wing, pedimented entry portico, 2nd-story Palladian arched foyer window, and full first-floor brick front.',
  era: '1990s',
  eraRange: [1990, 2006],
  buildingTypes: ['single_family', 'residential'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'gable',
    roofPitchDeg: 33,
    mansardLowerPitchDeg: 72,
    parapetHeight: 0.4,
    eaveOverhang: 0.48,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.4,
    defaultSetbacks: [],
    raisedBaseHeight: 0.58,
    defaultArticulation: 'none',
    articulationDepth: 1.0,
    singleFamily: {
      garage: {
        enabled: true,
        side: 'auto',
        bays: '2_car',
        projectionDepth: 2.55,
        width: 6.5,
        depth: 7.0,
        bonusRoomAbove: false,
        roofType: 'front_gable',
      },
      porch: {
        enabled: true,
        style: 'gable_portico',
        depth: 1.95,
        railings: false,
      },
      frontGableWing: {
        enabled: true,
        width: 4.35,
        projectionDepth: 1.35,
        stories: 2,
      },
      rearDeck: true,
      frontWainscotHeight: 2.85, // Full 1st-story brick/stone front!
      horizontalSidingRelief: true,
      cornerBoards: true,
      palladianFoyerWindow: true,
    },
    rooftopProps: [],
  },
  zones: {
    base: {
      floorHeight: 2.95,
      wallThickness: 0.28,
      targetBayWidth: 2.7,
      bayPattern: ['window', 'window'],
      sillHeight: 0.72,
      openingHeight: 1.54,
      openingWidth: 1.0,
      minPierWidth: 0.55,
      doorQuery: {
        category: 'door',
        requiredTags: ['suburban_1990s'],
        preferredTags: ['single_family', 'entrance', 'neo_eclectic', 'fanlight', 'ornate'],
      },
      windowQuery: {
        category: 'window',
        requiredTags: ['suburban_1990s', 'shuttered'],
        preferredTags: ['single_family', 'neo_eclectic', 'colonial', 'double_hung'],
      },
    },
    shaft: {
      floorHeight: 2.75,
      wallThickness: 0.26,
      targetBayWidth: 2.7,
      bayPattern: ['window', 'window', 'window'],
      sillHeight: 0.68,
      openingHeight: 1.54,
      openingWidth: 1.0,
      minPierWidth: 0.55,
      windowQuery: {
        category: 'window',
        requiredTags: ['suburban_1990s', 'shuttered'],
        preferredTags: ['single_family', 'neo_eclectic', 'colonial'],
      },
    },
  },
  transitions: [],
  composition: {
    symmetryProbability: 1.0,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'entrance_stack',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
  },
  interior: {
    perimeterDepth: 4.2,
    corridorWidth: 1.6,
    dropCeiling: false,
    blindsProbability: 0.6,
    curtainProbability: 0.5,
    litRoomProbability: 0.75,
    interiorColumnSpacing: 5.2,
    lightFixtureSpacing: 3.2,
    warmLightColor: [1.0, 0.82, 0.54],
    coolLightColor: [0.92, 0.94, 0.98],
  },
  palette: {
    exteriorWall: [0.71, 0.7, 0.67], // Putty-Gray Siding
    baseWall: [0.56, 0.28, 0.22], // Classic Red Brick First-Floor Front
    trim: [0.96, 0.95, 0.92], // Crisp White Trim & Portico Pediment
    roof: [0.24, 0.25, 0.27], // Deep Charcoal Architectural Shingles
    metal: [0.15, 0.16, 0.18],
    balconySlab: [0.78, 0.77, 0.74],
    deckSurface: [0.55, 0.42, 0.29],
    interiorWall: [0.94, 0.92, 0.89],
    interiorFloor: [0.55, 0.43, 0.31],
    interiorCeiling: [0.96, 0.96, 0.95],
    glassTint: [0.65, 0.76, 0.85],
  },
  paletteVariants: SUBURBAN_1990S_PALETTE_VARIANTS,
  subStyleFamilies: [
    { id: 'sub90s_neo_palladian', name: '1990s Palladian Neo-Eclectic', tags: ['neo_eclectic', 'palladian', 'sunburst', 'ornate'] },
    { id: 'sub90s_neo_colonial', name: '1990s Brick-Front Move-Up', tags: ['neo_eclectic', 'colonial_lites', 'oval_glass'] },
  ],
});

/**
 * 3. 1990s 1-Story Suburban Ranch
 * Wide single-story suburban residence with projecting 2-car front-gable garage, full covered
 * front porch, projecting living-room bay window with miniature hipped rooflet, brick wainscot,
 * low-pitched cross-gable/hip roof, and rear backyard deck.
 */
export const SUBURBAN_1990S_RANCH: StyleGrammar = StyleGrammarSchema.parse({
  id: 'suburban_1990s_ranch',
  name: '1990s 1-Story Suburban Ranch',
  description:
    'Wide 1990s single-story suburban ranch home featuring an attached 2-car front-gable garage, full covered front entry porch, projecting living-room bay window, brick wainscot base, low-pitched roof, and backyard wood deck.',
  era: '1990s',
  eraRange: [1986, 2002],
  buildingTypes: ['single_family', 'residential'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'gable',
    roofPitchDeg: 26,
    mansardLowerPitchDeg: 72,
    parapetHeight: 0.4,
    eaveOverhang: 0.5,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.4,
    defaultSetbacks: [],
    raisedBaseHeight: 0.52,
    defaultArticulation: 'none',
    articulationDepth: 1.0,
    singleFamily: {
      garage: {
        enabled: true,
        side: 'auto',
        bays: '2_car',
        projectionDepth: 2.05,
        width: 6.3,
        depth: 6.7,
        bonusRoomAbove: false,
        roofType: 'front_gable',
      },
      porch: {
        enabled: true,
        style: 'full_shed',
        depth: 1.95,
        railings: true,
      },
      frontGableWing: {
        enabled: false,
        width: 4.2,
        projectionDepth: 1.0,
        stories: 1,
      },
      rearDeck: true,
      frontWainscotHeight: 1.05,
      horizontalSidingRelief: true,
      cornerBoards: true,
      palladianFoyerWindow: false,
    },
    rooftopProps: [],
  },
  zones: {
    base: {
      floorHeight: 2.9,
      wallThickness: 0.26,
      targetBayWidth: 2.8,
      bayPattern: ['bay_window', 'window'],
      sillHeight: 0.7,
      openingHeight: 1.54,
      openingWidth: 1.0,
      minPierWidth: 0.55,
      doorQuery: {
        category: 'door',
        requiredTags: ['suburban_1990s'],
        preferredTags: ['single_family', 'entrance', 'ranch', 'craftsman', 'traditional'],
      },
      windowQuery: {
        category: 'window',
        requiredTags: ['suburban_1990s', 'shuttered'],
        preferredTags: ['single_family', 'ranch', 'traditional'],
      },
    },
    shaft: {
      floorHeight: 2.75,
      wallThickness: 0.24,
      targetBayWidth: 2.8,
      bayPattern: ['window', 'window'],
      sillHeight: 0.7,
      openingHeight: 1.52,
      openingWidth: 1.0,
      minPierWidth: 0.55,
      windowQuery: {
        category: 'window',
        requiredTags: ['suburban_1990s', 'shuttered'],
        preferredTags: ['single_family', 'ranch', 'traditional'],
      },
    },
  },
  transitions: [],
  composition: {
    symmetryProbability: 1.0,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'entrance_stack',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
  },
  interior: {
    perimeterDepth: 4.2,
    corridorWidth: 1.5,
    dropCeiling: false,
    blindsProbability: 0.65,
    curtainProbability: 0.45,
    litRoomProbability: 0.74,
    interiorColumnSpacing: 5.0,
    lightFixtureSpacing: 3.2,
    warmLightColor: [1.0, 0.81, 0.52],
    coolLightColor: [0.92, 0.94, 0.98],
  },
  palette: {
    exteriorWall: [0.58, 0.65, 0.58], // Classic 1990s Muted Sage Siding
    baseWall: [0.68, 0.56, 0.44], // Warm Tan/Buff Brick Wainscot
    trim: [0.95, 0.94, 0.9],
    roof: [0.3, 0.29, 0.27], // Weathered-Wood Shingles
    metal: [0.18, 0.2, 0.19],
    balconySlab: [0.76, 0.75, 0.72],
    deckSurface: [0.56, 0.43, 0.29],
    interiorWall: [0.93, 0.91, 0.87],
    interiorFloor: [0.58, 0.46, 0.34],
    interiorCeiling: [0.96, 0.96, 0.94],
    glassTint: [0.66, 0.77, 0.85],
  },
  paletteVariants: SUBURBAN_1990S_PALETTE_VARIANTS,
  subStyleFamilies: [
    { id: 'sub90s_ranch_bay', name: '1990s Bay-Window Ranch', tags: ['ranch', 'bay_window', 'craftsman', 'colonial_lites'] },
    { id: 'sub90s_ranch_colonial', name: '1990s Traditional Ranch', tags: ['ranch', 'traditional', 'sunburst', 'oval_glass'] },
  ],
});

export const SUBURBAN_1990S_GRAMMARS: readonly StyleGrammar[] = [
  SUBURBAN_1990S_COLONIAL,
  SUBURBAN_1990S_NEO_ECLECTIC,
  SUBURBAN_1990S_RANCH,
];
