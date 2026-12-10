import {
  SeededRandom,
  StyleGrammarSchema,
  type BuildingOccupancy,
  type BuildingProgram,
  type FacadeArticulationMode,
  type FootprintPresetShape,
  type RoofType,
  type StyleGrammar,
  createFootprintPreset,
} from '@web-architect/core';
import {
  CIVIC_1920S_COURTHOUSE_BANK,
  CORRIDOR_1900S_GRAMMARS,
  CORRIDOR_1920S_THEATER,
  CORRIDOR_BRICK_LOFT,
  CORRIDOR_BRICK_TAXPAYER,
  CORRIDOR_BUFF_COMMERCIAL,
  CORRIDOR_ITALIANATE_ROW,
  CORRIDOR_STEPPED_BLOCK,
  CORRIDOR_TRIPARTITE_INFILL,
  CORRIDOR_VICTORIAN_MANSARD,
  generateCorridorBlockSpecs,
  resolveCorridorFrontSetbacks,
  type CorridorSlotSpec,
} from './corridor1900s.js';

import { SUBURBAN_1970S_BILEVEL } from './suburban1970s.js';
import { VICTORIAN_1900S_SFR } from './victorianSFR.js';
import {
  CRAFTSMAN_1910S_SFR,
  FOURSQUARE_1900S_SFR,
  SECOND_EMPIRE_1880S_SFR,
} from './heritage1900sSFR.js';
import {
  SUBURBAN_1990S_COLONIAL,
  SUBURBAN_1990S_GRAMMARS,
  SUBURBAN_1990S_NEO_ECLECTIC,
  SUBURBAN_1990S_RANCH,
} from './suburban1990s.js';

export {
  CIVIC_1920S_COURTHOUSE_BANK,
  CORRIDOR_1900S_GRAMMARS,
  CORRIDOR_1920S_THEATER,
  CORRIDOR_BRICK_LOFT,
  CORRIDOR_BRICK_TAXPAYER,
  CORRIDOR_BUFF_COMMERCIAL,
  CORRIDOR_ITALIANATE_ROW,
  CORRIDOR_STEPPED_BLOCK,
  CORRIDOR_TRIPARTITE_INFILL,
  CORRIDOR_VICTORIAN_MANSARD,
  CRAFTSMAN_1910S_SFR,
  FOURSQUARE_1900S_SFR,
  SECOND_EMPIRE_1880S_SFR,
  SUBURBAN_1970S_BILEVEL,
  SUBURBAN_1990S_COLONIAL,
  SUBURBAN_1990S_GRAMMARS,
  SUBURBAN_1990S_NEO_ECLECTIC,
  SUBURBAN_1990S_RANCH,
  VICTORIAN_1900S_SFR,
  generateCorridorBlockSpecs,
  type CorridorSlotSpec,
};

/**
 * 1. Historical Commercial / Mixed-Use (1900s Beaux-Arts / Brick Main Street & Chicago Commercial)
 */
export const HISTORICAL_MIXED_COMMERCIAL: StyleGrammar = StyleGrammarSchema.parse({
  id: 'historical_mixed_commercial',
  name: '1900s Mixed-Use Brick Commercial',
  description:
    'Early 20th-century masonry commercial & residential block with double-height cast-iron storefronts, rusticated limestone base, deep window reveals, molded belt courses, bracketed overhanging cornice, wrought-iron balconies, and rooftop wooden water tower.',
  era: '1900s',
  eraRange: [1885, 1930],
  buildingTypes: ['mixed_use', 'commercial'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'flat_parapet',
    roofPitchDeg: 34,
    mansardLowerPitchDeg: 72,
    parapetHeight: 1.05,
    eaveOverhang: 0.45,
    defaultBalconyMode: 'cantilevered',
    balconyDepth: 1.35,
    loggiaDepth: 1.6,
    defaultSetbacks: [
      { startFloor: 5, mode: 'uniform', depth: 2.2, rooftopDeck: true },
      { startFloor: 8, mode: 'uniform', depth: 1.9, rooftopDeck: true },
      { startFloor: 11, mode: 'street_only', depth: 2.0, rooftopDeck: true },
    ],
    raisedBaseHeight: 0.35,
    rooftopProps: [
      {
        query: { category: 'rooftop_water_tower', requiredTags: [], preferredTags: ['historical'] },
        count: 1,
        placement: 'corner',
      },
      {
        query: { category: 'rooftop_hvac', requiredTags: [], preferredTags: ['commercial'] },
        count: 2,
        placement: 'center',
      },
      {
        query: { category: 'rooftop_vent', requiredTags: [], preferredTags: ['historical'] },
        count: 3,
        placement: 'perimeter',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 4.5,
      wallThickness: 0.5,
      targetBayWidth: 3.6,
      bayPattern: ['storefront', 'storefront'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.42,
      openingHeight: 3.25,
      openingWidth: 2.85,
      minPierWidth: 0.55,
      doorQuery: { category: 'door', requiredTags: [], preferredTags: ['historical', 'ornate'] },
    },
    shaft: {
      floorHeight: 3.35,
      wallThickness: 0.44,
      targetBayWidth: 2.9,
      bayPattern: ['window', 'balcony', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.85,
      openingHeight: 1.92,
      openingWidth: 1.35,
      minPierWidth: 0.65,
      windowQuery: { category: 'window', requiredTags: [], preferredTags: ['historical', 'double_hung'] },
      balconyQuery: { category: 'balcony_railing', requiredTags: [], preferredTags: ['historical', 'wrought_iron'] },
    },
    crown: {
      floorHeight: 3.55,
      wallThickness: 0.44,
      targetBayWidth: 2.9,
      bayPattern: ['window', 'bay_window', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.82,
      openingHeight: 2.05,
      openingWidth: 1.38,
      minPierWidth: 0.62,
      windowQuery: { category: 'window', requiredTags: [], preferredTags: ['historical', 'ornate'] },
    },
  },
  transitions: [
    { seam: 'ground_to_base', profileId: 'plinth_stepped' },
    { seam: 'base_to_shaft', profileId: 'belt_course_molded' },
    { seam: 'shaft_to_crown', profileId: 'belt_course_simple' },
    {
      seam: 'roof_perimeter',
      profileId: 'cornice_dentil',
      ornamentQuery: { category: 'cornice_bracket', requiredTags: [], preferredTags: ['historical', 'corbel'] },
      ornamentSpacing: 0.95,
    },
    { seam: 'corner_convex', profileId: 'quoin_column' },
  ],
  composition: {
    symmetryProbability: 0.92,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'hero_balcony_column',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 4,
    pianoNobileEmphasis: true,
    restrictStairwellOffsetToAlley: true,
  },
  interior: {
    perimeterDepth: 5.0,
    corridorWidth: 2.0,
    dropCeiling: false,
    blindsProbability: 0.55,
    curtainProbability: 0.35,
    litRoomProbability: 0.62,
    interiorColumnSpacing: 5.4,
    lightFixtureSpacing: 3.4,
    warmLightColor: [1.0, 0.8, 0.52],
    coolLightColor: [0.92, 0.93, 0.96],
  },
  palette: {
    exteriorWall: [0.56, 0.27, 0.21],
    baseWall: [0.74, 0.71, 0.65],
    trim: [0.83, 0.79, 0.72],
    roof: [0.23, 0.25, 0.28],
    metal: [0.16, 0.17, 0.19],
    balconySlab: [0.73, 0.7, 0.64],
    deckSurface: [0.52, 0.4, 0.3],
    interiorWall: [0.87, 0.84, 0.78],
    interiorFloor: [0.5, 0.39, 0.29],
    interiorCeiling: [0.91, 0.89, 0.85],
    glassTint: [0.68, 0.8, 0.88],
  },
  paletteVariants: [
    {
      id: 'buff_ochre_brick',
      name: 'Buff Ochre Brick & Brownstone',
      preferredTags: ['chicago_school', 'edwardian'],
      materialCost: 55,
      palette: {
        exteriorWall: [0.72, 0.58, 0.39],
        baseWall: [0.44, 0.33, 0.27],
        trim: [0.85, 0.78, 0.66],
        roof: [0.26, 0.28, 0.3],
        metal: [0.18, 0.24, 0.22],
        balconySlab: [0.62, 0.54, 0.44],
        deckSurface: [0.5, 0.4, 0.31],
        interiorWall: [0.89, 0.85, 0.77],
        interiorFloor: [0.48, 0.37, 0.26],
        interiorCeiling: [0.92, 0.9, 0.86],
        glassTint: [0.66, 0.79, 0.86],
      },
    },
    {
      id: 'chocolate_brownstone',
      name: 'Chocolate Brownstone & Carved Stone',
      preferredTags: ['brownstone', 'italianate', 'romanesque'],
      materialCost: 85,
      palette: {
        exteriorWall: [0.39, 0.27, 0.22],
        baseWall: [0.31, 0.22, 0.18],
        trim: [0.54, 0.41, 0.34],
        roof: [0.21, 0.22, 0.25],
        metal: [0.13, 0.14, 0.15],
        balconySlab: [0.46, 0.35, 0.29],
        deckSurface: [0.45, 0.34, 0.25],
        interiorWall: [0.86, 0.81, 0.74],
        interiorFloor: [0.42, 0.31, 0.22],
        interiorCeiling: [0.9, 0.87, 0.82],
        glassTint: [0.68, 0.78, 0.84],
      },
    },
    {
      id: 'beaux_arts_limestone',
      name: 'Cream Beaux-Arts Limestone & Bronze',
      preferredTags: ['beaux_arts', 'second_empire', 'classical'],
      materialCost: 155,
      palette: {
        exteriorWall: [0.82, 0.78, 0.7],
        baseWall: [0.7, 0.67, 0.61],
        trim: [0.9, 0.87, 0.81],
        roof: [0.22, 0.27, 0.32],
        metal: [0.2, 0.19, 0.15],
        balconySlab: [0.84, 0.8, 0.73],
        deckSurface: [0.58, 0.49, 0.39],
        interiorWall: [0.91, 0.89, 0.84],
        interiorFloor: [0.54, 0.43, 0.31],
        interiorCeiling: [0.94, 0.93, 0.9],
        glassTint: [0.68, 0.8, 0.89],
      },
    },
    {
      id: 'charcoal_ironspot',
      name: 'Charcoal Ironspot Brick & Verdigris',
      preferredTags: ['cast_iron', 'commercial_loft', 'art_deco'],
      materialCost: 35,
      palette: {
        exteriorWall: [0.27, 0.26, 0.27],
        baseWall: [0.38, 0.37, 0.36],
        trim: [0.68, 0.65, 0.59],
        roof: [0.2, 0.22, 0.24],
        metal: [0.26, 0.42, 0.37],
        balconySlab: [0.52, 0.51, 0.49],
        deckSurface: [0.48, 0.4, 0.33],
        interiorWall: [0.85, 0.84, 0.81],
        interiorFloor: [0.46, 0.38, 0.3],
        interiorCeiling: [0.9, 0.89, 0.87],
        glassTint: [0.62, 0.76, 0.84],
      },
    },
    {
      id: 'white_glazed_terracotta',
      name: 'White Glazed Chicago Terracotta',
      preferredTags: ['chicago_school', 'beaux_arts', 'art_deco'],
      materialCost: 130,
      palette: {
        exteriorWall: [0.86, 0.85, 0.81],
        baseWall: [0.35, 0.37, 0.39],
        trim: [0.93, 0.92, 0.89],
        roof: [0.28, 0.3, 0.33],
        metal: [0.15, 0.19, 0.18],
        balconySlab: [0.83, 0.82, 0.79],
        deckSurface: [0.56, 0.47, 0.37],
        interiorWall: [0.91, 0.9, 0.87],
        interiorFloor: [0.52, 0.43, 0.33],
        interiorCeiling: [0.95, 0.94, 0.92],
        glassTint: [0.64, 0.79, 0.87],
      },
    },
    {
      id: 'oxblood_clinker_brick',
      name: 'Oxblood Clinker Brick & Bluestone',
      preferredTags: ['romanesque', 'cast_iron', 'commercial_loft'],
      materialCost: 15,
      palette: {
        exteriorWall: [0.42, 0.17, 0.15],
        baseWall: [0.37, 0.4, 0.44],
        trim: [0.67, 0.63, 0.57],
        roof: [0.22, 0.24, 0.28],
        metal: [0.14, 0.2, 0.17],
        balconySlab: [0.5, 0.52, 0.54],
        deckSurface: [0.48, 0.37, 0.28],
        interiorWall: [0.87, 0.83, 0.78],
        interiorFloor: [0.47, 0.36, 0.27],
        interiorCeiling: [0.91, 0.89, 0.85],
        glassTint: [0.66, 0.78, 0.86],
      },
    },
    {
      id: 'warm_sandstone_copper',
      name: 'Warm Sandstone & Patinated Copper',
      preferredTags: ['italianate', 'edwardian', 'second_empire'],
      materialCost: 100,
      palette: {
        exteriorWall: [0.74, 0.62, 0.49],
        baseWall: [0.58, 0.51, 0.43],
        trim: [0.86, 0.8, 0.71],
        roof: [0.28, 0.45, 0.4],
        metal: [0.24, 0.38, 0.34],
        balconySlab: [0.72, 0.64, 0.54],
        deckSurface: [0.54, 0.43, 0.32],
        interiorWall: [0.89, 0.85, 0.79],
        interiorFloor: [0.5, 0.39, 0.29],
        interiorCeiling: [0.92, 0.9, 0.86],
        glassTint: [0.67, 0.8, 0.87],
      },
    },
  ],
  subStyleFamilies: [
    { id: 'beaux_arts', name: 'Beaux-Arts Classical', tags: ['beaux_arts', 'pedimented', 'ornate', 'classical'] },
    { id: 'chicago_school', name: 'Chicago Commercial', tags: ['chicago_school', 'tripartite', 'terracotta', 'commercial'] },
    { id: 'italianate_brownstone', name: 'Italianate Brownstone', tags: ['italianate', 'brownstone', 'bracketed'] },
    { id: 'romanesque_revival', name: 'Romanesque Revival', tags: ['romanesque', 'arched', 'masonry'] },
    { id: 'cast_iron_soho', name: 'SoHo Cast-Iron Loft', tags: ['cast_iron', 'commercial_loft', 'industrial_sash'] },
    { id: 'second_empire', name: 'Second Empire', tags: ['second_empire', 'beaux_arts', 'french', 'mansard'] },
    { id: 'edwardian_main_st', name: 'Edwardian Main Street', tags: ['edwardian', 'shuttered', 'brick'] },
    { id: 'art_deco_1920s', name: '1920s Art Deco Transition', tags: ['art_deco', '1920s', 'commercial'] },
  ],
});

/**
 * 2. Historical Residential (Second Empire / Brownstone / Haussmann Mansard Apartment)
 */
export const HISTORICAL_RESIDENTIAL_MANSARD: StyleGrammar = StyleGrammarSchema.parse({
  id: 'historical_residential_mansard',
  name: '1890s Mansard Residential Block',
  description:
    'Classic limestone and warm sandstone urban apartment building featuring a raised basement stoop, projecting bay windows, wrought-iron balconies, corner quoins, and a steep slate mansard roof with dormers.',
  era: '1890s',
  eraRange: [1870, 1915],
  buildingTypes: ['residential', 'mixed_use'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'mansard',
    roofPitchDeg: 38,
    mansardLowerPitchDeg: 72,
    parapetHeight: 0.75,
    eaveOverhang: 0.42,
    defaultBalconyMode: 'cantilevered',
    balconyDepth: 1.25,
    loggiaDepth: 1.5,
    defaultSetbacks: [],
    raisedBaseHeight: 0.85,
    rooftopProps: [
      {
        query: { category: 'rooftop_vent', requiredTags: [], preferredTags: ['historical'] },
        count: 3,
        placement: 'perimeter',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 3.6,
      wallThickness: 0.5,
      targetBayWidth: 2.9,
      bayPattern: ['window', 'bay_window', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.85,
      openingHeight: 2.05,
      openingWidth: 1.32,
      minPierWidth: 0.65,
      windowQuery: { category: 'window', requiredTags: [], preferredTags: ['historical', 'double_hung'] },
      doorQuery: { category: 'door', requiredTags: [], preferredTags: ['historical', 'ornate'] },
    },
    shaft: {
      floorHeight: 3.3,
      wallThickness: 0.45,
      targetBayWidth: 2.9,
      bayPattern: ['window', 'balcony', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.82,
      openingHeight: 1.95,
      openingWidth: 1.32,
      minPierWidth: 0.65,
      windowQuery: { category: 'window', requiredTags: [], preferredTags: ['historical', 'double_hung'] },
      balconyQuery: { category: 'balcony_railing', requiredTags: [], preferredTags: ['historical', 'wrought_iron'] },
    },
  },
  transitions: [
    { seam: 'ground_to_base', profileId: 'plinth_stepped' },
    { seam: 'base_to_shaft', profileId: 'belt_course_molded' },
    { seam: 'floor_band', profileId: 'belt_course_simple' },
    {
      seam: 'roof_perimeter',
      profileId: 'cornice_dentil',
      ornamentQuery: { category: 'cornice_bracket', requiredTags: [], preferredTags: ['historical', 'corbel'] },
      ornamentSpacing: 0.88,
    },
    { seam: 'corner_convex', profileId: 'quoin_column' },
  ],
  composition: {
    symmetryProbability: 0.95,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'hero_balcony_column',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 4,
    pianoNobileEmphasis: true,
    restrictStairwellOffsetToAlley: true,
  },
  interior: {
    perimeterDepth: 4.8,
    corridorWidth: 1.9,
    dropCeiling: false,
    blindsProbability: 0.45,
    curtainProbability: 0.5,
    litRoomProbability: 0.65,
    interiorColumnSpacing: 6.0,
    lightFixtureSpacing: 3.5,
    warmLightColor: [1.0, 0.78, 0.48],
    coolLightColor: [0.95, 0.92, 0.86],
  },
  palette: {
    exteriorWall: [0.76, 0.7, 0.61],
    baseWall: [0.62, 0.58, 0.53],
    trim: [0.87, 0.84, 0.78],
    roof: [0.22, 0.26, 0.31],
    metal: [0.15, 0.17, 0.19],
    balconySlab: [0.78, 0.74, 0.67],
    deckSurface: [0.55, 0.44, 0.33],
    interiorWall: [0.89, 0.86, 0.8],
    interiorFloor: [0.46, 0.35, 0.25],
    interiorCeiling: [0.92, 0.9, 0.87],
    glassTint: [0.7, 0.81, 0.88],
  },
  paletteVariants: [
    {
      id: 'parisian_limestone',
      name: 'Parisian Cream Limestone',
      preferredTags: ['beaux_arts', 'second_empire'],
      palette: {
        exteriorWall: [0.85, 0.81, 0.73],
        baseWall: [0.74, 0.71, 0.65],
        trim: [0.92, 0.89, 0.83],
        roof: [0.24, 0.28, 0.34],
        metal: [0.15, 0.16, 0.18],
        balconySlab: [0.85, 0.82, 0.75],
        deckSurface: [0.56, 0.45, 0.34],
        interiorWall: [0.91, 0.88, 0.83],
        interiorFloor: [0.49, 0.38, 0.28],
        interiorCeiling: [0.94, 0.92, 0.89],
        glassTint: [0.68, 0.8, 0.88],
      },
    },
    {
      id: 'boston_brownstone',
      name: 'Boston Red Brick & Brownstone',
      preferredTags: ['brownstone', 'edwardian'],
      palette: {
        exteriorWall: [0.54, 0.25, 0.2],
        baseWall: [0.39, 0.28, 0.23],
        trim: [0.58, 0.45, 0.37],
        roof: [0.2, 0.23, 0.27],
        metal: [0.14, 0.15, 0.16],
        balconySlab: [0.52, 0.41, 0.34],
        deckSurface: [0.5, 0.39, 0.29],
        interiorWall: [0.88, 0.84, 0.78],
        interiorFloor: [0.46, 0.35, 0.26],
        interiorCeiling: [0.91, 0.89, 0.85],
        glassTint: [0.68, 0.8, 0.87],
      },
    },
  ],
  subStyleFamilies: [
    { id: 'second_empire', name: 'Second Empire Mansard', tags: ['second_empire', 'beaux_arts', 'french', 'mansard'] },
    { id: 'brownstone_italianate', name: 'Brownstone Italianate', tags: ['brownstone', 'italianate', 'shuttered'] },
    { id: 'edwardian_townhouse', name: 'Edwardian Apartment', tags: ['edwardian', 'ornate', 'beaux_arts'] },
  ],
});

/**
 * 3. Modern Commercial Curtain-Wall Tower (Contemporary Glass & Aluminum Office + Setback Podium)
 */
export const MODERN_COMMERCIAL_TOWER: StyleGrammar = StyleGrammarSchema.parse({
  id: 'modern_commercial_tower',
  name: 'Contemporary Curtain-Wall Office Tower',
  description:
    'Modern high-spec commercial office building with a double-height glazed lobby exposing structural columns, articulated aluminum curtain-wall mullions, spandrel slab bands, setback rooftop terrace, louvered mechanical floor, and rooftop HVAC plant.',
  era: '2020s',
  eraRange: [2005, 2035],
  buildingTypes: ['commercial', 'mixed_use'],
  wallSystem: 'curtain_wall',
  massing: {
    defaultRoofType: 'flat_parapet',
    roofPitchDeg: 18,
    mansardLowerPitchDeg: 70,
    parapetHeight: 1.45,
    eaveOverhang: 0.25,
    defaultBalconyMode: 'recessed_loggia',
    balconyDepth: 1.6,
    loggiaDepth: 1.85,
    defaultSetbacks: [
      { startFloor: 3, mode: 'street_only', depth: 2.8, rooftopDeck: true },
      { startFloor: 7, mode: 'uniform', depth: 2.0, rooftopDeck: true },
      { startFloor: 11, mode: 'street_only', depth: 2.0, rooftopDeck: true },
    ],
    raisedBaseHeight: 0,
    rooftopProps: [
      {
        query: { category: 'rooftop_hvac', requiredTags: [], preferredTags: ['modern', 'commercial'] },
        count: 3,
        placement: 'center',
      },
      {
        query: { category: 'rooftop_vent', requiredTags: [], preferredTags: ['modern'] },
        count: 2,
        placement: 'perimeter',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 5.2,
      wallThickness: 0.28,
      targetBayWidth: 3.4,
      bayPattern: ['curtain_glass', 'curtain_glass'],
      sillHeight: 0.1,
      openingHeight: 4.5,
      openingWidth: 3.1,
      minPierWidth: 0.25,
      doorQuery: { category: 'door', requiredTags: [], preferredTags: ['modern', 'commercial'] },
    },
    shaft: {
      floorHeight: 3.7,
      wallThickness: 0.24,
      targetBayWidth: 3.0,
      bayPattern: ['curtain_glass', 'curtain_glass', 'curtain_glass', 'loggia'],
      secondaryBayPattern: ['curtain_glass', 'curtain_glass'],
      sillHeight: 0.72,
      openingHeight: 2.68,
      openingWidth: 2.8,
      minPierWidth: 0.18,
    },
    mechanical: {
      floorHeight: 3.9,
      wallThickness: 0.34,
      targetBayWidth: 3.0,
      bayPattern: ['louver'],
      sillHeight: 0.45,
      openingHeight: 3.1,
      openingWidth: 2.7,
      minPierWidth: 0.28,
    },
    crown: {
      floorHeight: 4.1,
      wallThickness: 0.24,
      targetBayWidth: 3.0,
      bayPattern: ['curtain_glass', 'loggia', 'curtain_glass'],
      sillHeight: 0.65,
      openingHeight: 3.15,
      openingWidth: 2.8,
      minPierWidth: 0.18,
    },
  },
  transitions: [
    { seam: 'base_to_shaft', profileId: 'cornice_modern' },
    { seam: 'floor_band', profileId: 'spandrel_band' },
    {
      seam: 'roof_perimeter',
      profileId: 'cornice_modern',
      ornamentQuery: { category: 'cornice_bracket', requiredTags: [], preferredTags: ['modern', 'steel'] },
      ornamentSpacing: 1.5,
    },
  ],
  composition: {
    symmetryProbability: 0.68,
    asymmetryMotif: 'golden_ratio_split',
    centerAxisMotif: 'entrance_stack',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 4,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
  },
  interior: {
    perimeterDepth: 5.8,
    corridorWidth: 2.4,
    dropCeiling: true,
    blindsProbability: 0.72,
    curtainProbability: 0.0,
    litRoomProbability: 0.68,
    interiorColumnSpacing: 5.2,
    lightFixtureSpacing: 3.0,
    warmLightColor: [1.0, 0.88, 0.68],
    coolLightColor: [0.84, 0.93, 1.0],
  },
  palette: {
    exteriorWall: [0.28, 0.32, 0.37],
    baseWall: [0.22, 0.25, 0.29],
    trim: [0.68, 0.72, 0.76],
    roof: [0.34, 0.36, 0.39],
    metal: [0.2, 0.23, 0.27],
    balconySlab: [0.64, 0.67, 0.7],
    deckSurface: [0.58, 0.5, 0.41],
    interiorWall: [0.86, 0.88, 0.9],
    interiorFloor: [0.42, 0.44, 0.47],
    interiorCeiling: [0.9, 0.91, 0.93],
    glassTint: [0.55, 0.74, 0.86],
  },
});

/**
 * 4. Modern Residential Mid-Rise (Contemporary Precast/Timber Condo with Loggias & Rooftop Deck)
 */
export const MODERN_RESIDENTIAL_MIDRISE: StyleGrammar = StyleGrammarSchema.parse({
  id: 'modern_residential_midrise',
  name: 'Modern Residential Mid-Rise & Rooftop Deck',
  description:
    'Contemporary architectural residential block with crisp precast concrete cladding, staggered tall aluminum casement windows, alternating cantilevered glass balconies and recessed loggias, and a landscaped rooftop amenity deck with pergola and planters.',
  era: '2020s',
  eraRange: [2010, 2035],
  buildingTypes: ['residential', 'mixed_use'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'rooftop_deck',
    roofPitchDeg: 22,
    mansardLowerPitchDeg: 70,
    parapetHeight: 1.15,
    eaveOverhang: 0.3,
    defaultBalconyMode: 'mixed',
    balconyDepth: 1.7,
    loggiaDepth: 1.8,
    defaultSetbacks: [
      { startFloor: 4, mode: 'uniform', depth: 2.1, rooftopDeck: true },
      { startFloor: 7, mode: 'uniform', depth: 1.85, rooftopDeck: true },
      { startFloor: 10, mode: 'street_only', depth: 1.9, rooftopDeck: true },
    ],
    raisedBaseHeight: 0,
    rooftopProps: [
      {
        query: { category: 'rooftop_hvac', requiredTags: [], preferredTags: ['modern'] },
        count: 1,
        placement: 'perimeter',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 4.1,
      wallThickness: 0.36,
      targetBayWidth: 3.5,
      bayPattern: ['storefront', 'window', 'storefront'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.32,
      openingHeight: 3.1,
      openingWidth: 2.6,
      minPierWidth: 0.55,
      windowQuery: { category: 'window', requiredTags: [], preferredTags: ['modern', 'casement'] },
      doorQuery: { category: 'door', requiredTags: [], preferredTags: ['modern', 'residential'] },
    },
    shaft: {
      floorHeight: 3.25,
      wallThickness: 0.32,
      targetBayWidth: 3.2,
      bayPattern: ['window', 'balcony', 'loggia', 'window'],
      secondaryBayPattern: ['window', 'balcony', 'window'],
      sillHeight: 0.55,
      openingHeight: 2.22,
      openingWidth: 1.65,
      minPierWidth: 0.55,
      windowQuery: { category: 'window', requiredTags: [], preferredTags: ['modern', 'casement'] },
      balconyQuery: { category: 'balcony_railing', requiredTags: [], preferredTags: ['modern', 'glass'] },
    },
  },
  transitions: [
    { seam: 'base_to_shaft', profileId: 'cornice_modern' },
    { seam: 'floor_band', profileId: 'belt_course_simple' },
    { seam: 'roof_perimeter', profileId: 'cornice_modern' },
  ],
  composition: {
    symmetryProbability: 0.6,
    asymmetryMotif: 'staggered_checkerboard',
    centerAxisMotif: 'none',
    chamferCornerBehavior: 'mirrored_pair',
    verticalBreakInterval: 4,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
  },
  interior: {
    perimeterDepth: 5.2,
    corridorWidth: 2.0,
    dropCeiling: false,
    blindsProbability: 0.65,
    curtainProbability: 0.2,
    litRoomProbability: 0.64,
    interiorColumnSpacing: 5.8,
    lightFixtureSpacing: 3.4,
    warmLightColor: [1.0, 0.84, 0.58],
    coolLightColor: [0.88, 0.93, 0.98],
  },
  palette: {
    exteriorWall: [0.81, 0.8, 0.77],
    baseWall: [0.33, 0.34, 0.36],
    trim: [0.24, 0.26, 0.29],
    roof: [0.36, 0.37, 0.39],
    metal: [0.18, 0.2, 0.23],
    balconySlab: [0.74, 0.74, 0.73],
    deckSurface: [0.58, 0.43, 0.3],
    interiorWall: [0.9, 0.89, 0.87],
    interiorFloor: [0.6, 0.49, 0.38],
    interiorCeiling: [0.94, 0.94, 0.93],
    glassTint: [0.64, 0.79, 0.88],
  },
});

export const STYLE_GRAMMAR_PRESETS: Record<string, StyleGrammar> = {
  historical_mixed_commercial: HISTORICAL_MIXED_COMMERCIAL,
  corridor_italianate_row: CORRIDOR_ITALIANATE_ROW,
  suburban_1990s_colonial: SUBURBAN_1990S_COLONIAL,
  suburban_1990s_neo_eclectic: SUBURBAN_1990S_NEO_ECLECTIC,
  suburban_1990s_ranch: SUBURBAN_1990S_RANCH,
  suburban_1970s_bilevel: SUBURBAN_1970S_BILEVEL,
  victorian_1900s_sfr: VICTORIAN_1900S_SFR,
  foursquare_1900s_sfr: FOURSQUARE_1900S_SFR,
  craftsman_1910s_sfr: CRAFTSMAN_1910S_SFR,
  second_empire_1880s_sfr: SECOND_EMPIRE_1880S_SFR,
  corridor_brick_loft: CORRIDOR_BRICK_LOFT,
  corridor_victorian_mansard: CORRIDOR_VICTORIAN_MANSARD,
  corridor_taxpayer_2f: CORRIDOR_BRICK_TAXPAYER,
  corridor_tripartite_infill: CORRIDOR_TRIPARTITE_INFILL,
  corridor_buff_commercial: CORRIDOR_BUFF_COMMERCIAL,
  corridor_stepped_block: CORRIDOR_STEPPED_BLOCK,
  historical_residential_mansard: HISTORICAL_RESIDENTIAL_MANSARD,
  modern_commercial_tower: MODERN_COMMERCIAL_TOWER,
  modern_residential_midrise: MODERN_RESIDENTIAL_MIDRISE,
};

export interface DemoPresetBundle {
  id: string;
  label: string;
  grammar: StyleGrammar;
  defaultShape: FootprintPresetShape;
  defaultProgram: BuildingProgram;
}

export const DEMO_PRESETS: DemoPresetBundle[] = [
  {
    id: 'historical_mixed_commercial',
    label: '1900s Beaux-Arts Mixed-Use Commercial',
    grammar: HISTORICAL_MIXED_COMMERCIAL,
    defaultShape: 'chamfered_corner',
    defaultProgram: {
      id: 'bldg_hist_comm',
      seed: 1908,
      footprint: createFootprintPreset('chamfered_corner', { width: 24, depth: 18 }),
      occupancy: 'mixed_use',
      totalFloors: 6,
      era: '1900s',
      wealth: 0.8,
      age: 0.35,
      generateInteriors: true,
    },
  },
  {
    id: 'corridor_italianate_row',
    label: '1890s Italianate Painted-Brick Row',
    grammar: CORRIDOR_ITALIANATE_ROW,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_corr_italianate',
      seed: 1888,
      footprint: createFootprintPreset('rectangle', { width: 9.8, depth: 16, midBlockPartyWalls: true }),
      occupancy: 'mixed_use',
      totalFloors: 4,
      era: '1890s',
      wealth: 0.74,
      age: 0.32,
      generateInteriors: true,
    },
  },
  {
    id: 'suburban_1990s_colonial',
    label: '1990s 2-Story Suburban Colonial',
    grammar: SUBURBAN_1990S_COLONIAL,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_sub90s_colonial',
      seed: 1994,
      footprint: createFootprintPreset('rectangle', { width: 15.6, depth: 9.6 }),
      occupancy: 'single_family',
      totalFloors: 2,
      era: '1990s',
      wealth: 0.64,
      age: 0.2,
      generateInteriors: true,
      garageSideOverride: 'right',
    },
  },
  {
    id: 'suburban_1990s_neo_eclectic',
    label: '1990s Neo-Eclectic Cross-Gable',
    grammar: SUBURBAN_1990S_NEO_ECLECTIC,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_sub90s_neo',
      seed: 1997,
      footprint: createFootprintPreset('rectangle', { width: 16.8, depth: 10.2 }),
      occupancy: 'single_family',
      totalFloors: 2,
      era: '1990s',
      wealth: 0.78,
      age: 0.16,
      generateInteriors: true,
      garageSideOverride: 'right',
    },
  },
  {
    id: 'suburban_1990s_ranch',
    label: '1990s 1-Story Suburban Ranch',
    grammar: SUBURBAN_1990S_RANCH,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_sub90s_ranch',
      seed: 1992,
      footprint: createFootprintPreset('rectangle', { width: 16.0, depth: 9.6 }),
      occupancy: 'single_family',
      totalFloors: 1,
      era: '1990s',
      wealth: 0.58,
      age: 0.22,
      generateInteriors: true,
      garageSideOverride: 'left',
    },
  },
  {
    id: 'suburban_1970s_bilevel',
    label: '1970s Bi-Level (Raised Ranch)',
    grammar: SUBURBAN_1970S_BILEVEL,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_sub70s_bilevel',
      seed: 1974,
      footprint: createFootprintPreset('rectangle', { width: 15.2, depth: 8.8 }),
      occupancy: 'single_family',
      totalFloors: 2,
      era: '1970s',
      wealth: 0.56,
      age: 0.36,
      generateInteriors: true,
      garageSideOverride: 'right',
    },
  },
  {
    id: 'victorian_1900s_sfr',
    label: '1900s Queen Anne Victorian House',
    grammar: VICTORIAN_1900S_SFR,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_vic1900s_sfr',
      seed: 1898,
      footprint: createFootprintPreset('rectangle', { width: 15.0, depth: 10.2 }),
      occupancy: 'single_family',
      totalFloors: 2,
      era: '1900s',
      wealth: 0.78,
      age: 0.35,
      generateInteriors: true,
      garageSideOverride: 'right',
    },
  },
  {
    id: 'foursquare_1900s_sfr',
    label: '1900s American Foursquare',
    grammar: FOURSQUARE_1900S_SFR,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_fs1900s_sfr',
      seed: 1906,
      footprint: createFootprintPreset('rectangle', { width: 13.8, depth: 9.8 }),
      occupancy: 'single_family',
      totalFloors: 2,
      era: '1900s',
      wealth: 0.68,
      age: 0.3,
      generateInteriors: true,
      garageSideOverride: 'left',
    },
  },
  {
    id: 'craftsman_1910s_sfr',
    label: '1910s Craftsman Bungalow',
    grammar: CRAFTSMAN_1910S_SFR,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_cr1910s_sfr',
      seed: 1914,
      footprint: createFootprintPreset('rectangle', { width: 14.4, depth: 10.6 }),
      occupancy: 'single_family',
      totalFloors: 1,
      era: '1910s',
      wealth: 0.66,
      age: 0.28,
      generateInteriors: true,
      garageSideOverride: 'right',
    },
  },
  {
    id: 'second_empire_1880s_sfr',
    label: '1880s Second Empire Mansard House',
    grammar: SECOND_EMPIRE_1880S_SFR,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_se1880s_sfr',
      seed: 1882,
      footprint: createFootprintPreset('rectangle', { width: 14.2, depth: 10.4 }),
      occupancy: 'single_family',
      totalFloors: 3,
      era: '1880s',
      wealth: 0.84,
      age: 0.4,
      generateInteriors: true,
      garageSideOverride: 'left',
    },
  },
  {
    id: 'corridor_brick_loft',
    label: '1910s Pier-and-Spandrel Brick Loft',
    grammar: CORRIDOR_BRICK_LOFT,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_corr_loft',
      seed: 1918,
      footprint: createFootprintPreset('rectangle', { width: 12, depth: 17, midBlockPartyWalls: true }),
      occupancy: 'commercial',
      totalFloors: 4,
      era: '1910s',
      wealth: 0.68,
      age: 0.3,
      generateInteriors: true,
    },
  },
  {
    id: 'corridor_victorian_mansard',
    label: '1890s Victorian Narrow Mansard Row',
    grammar: CORRIDOR_VICTORIAN_MANSARD,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_corr_mansard',
      seed: 1896,
      footprint: createFootprintPreset('rectangle', { width: 8, depth: 16, midBlockPartyWalls: true }),
      occupancy: 'mixed_use',
      totalFloors: 3,
      era: '1890s',
      wealth: 0.64,
      age: 0.35,
      generateInteriors: true,
    },
  },
  {
    id: 'corridor_taxpayer_2f',
    label: '1900s 2-Story Brick Taxpayer',
    grammar: CORRIDOR_BRICK_TAXPAYER,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_corr_taxpayer',
      seed: 1904,
      footprint: createFootprintPreset('rectangle', { width: 10, depth: 16, midBlockPartyWalls: true }),
      occupancy: 'commercial',
      totalFloors: 2,
      era: '1900s',
      wealth: 0.42,
      age: 0.4,
      generateInteriors: true,
    },
  },
  {
    id: 'corridor_tripartite_infill',
    label: '1900s Tripartite Arched Infill',
    grammar: CORRIDOR_TRIPARTITE_INFILL,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_corr_tripartite',
      seed: 1902,
      footprint: createFootprintPreset('rectangle', { width: 7, depth: 15, midBlockPartyWalls: true }),
      occupancy: 'commercial',
      totalFloors: 2,
      era: '1900s',
      wealth: 0.58,
      age: 0.38,
      generateInteriors: true,
    },
  },
  {
    id: 'corridor_buff_commercial',
    label: '1920s Buff-Brick Commercial Block',
    grammar: CORRIDOR_BUFF_COMMERCIAL,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_corr_buff',
      seed: 1924,
      footprint: createFootprintPreset('rectangle', { width: 12, depth: 16, midBlockPartyWalls: true }),
      occupancy: 'commercial',
      totalFloors: 3,
      era: '1920s',
      wealth: 0.56,
      age: 0.3,
      generateInteriors: true,
    },
  },
  {
    id: 'corridor_stepped_block',
    label: '1920s Stepped-Parapet Brick Block',
    grammar: CORRIDOR_STEPPED_BLOCK,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_corr_stepped',
      seed: 1926,
      footprint: createFootprintPreset('rectangle', { width: 14, depth: 17, midBlockPartyWalls: 'right' }),
      occupancy: 'commercial',
      totalFloors: 5,
      era: '1920s',
      wealth: 0.62,
      age: 0.3,
      generateInteriors: true,
    },
  },
  {
    id: 'modern_commercial_tower',
    label: 'Modern Curtain-Wall Office Tower',
    grammar: MODERN_COMMERCIAL_TOWER,
    defaultShape: 'l_shape',
    defaultProgram: {
      id: 'bldg_mod_tower',
      seed: 2026,
      footprint: createFootprintPreset('l_shape', { width: 26, depth: 20 }),
      occupancy: 'commercial',
      totalFloors: 9,
      era: '2020s',
      wealth: 0.9,
      age: 0.05,
      includeMechanicalFloor: true,
      generateInteriors: true,
    },
  },
  {
    id: 'historical_residential_mansard',
    label: '1890s Mansard Residential Block',
    grammar: HISTORICAL_RESIDENTIAL_MANSARD,
    defaultShape: 'u_courtyard',
    defaultProgram: {
      id: 'bldg_hist_res',
      seed: 1894,
      footprint: createFootprintPreset('u_courtyard', { width: 24, depth: 18 }),
      occupancy: 'residential',
      totalFloors: 5,
      era: '1890s',
      wealth: 0.85,
      age: 0.3,
      generateInteriors: true,
    },
  },
  {
    id: 'modern_residential_midrise',
    label: 'Modern Residential Mid-Rise & Deck',
    grammar: MODERN_RESIDENTIAL_MIDRISE,
    defaultShape: 'rectangle',
    defaultProgram: {
      id: 'bldg_mod_res',
      seed: 2024,
      footprint: createFootprintPreset('rectangle', { width: 22, depth: 16 }),
      occupancy: 'residential',
      totalFloors: 6,
      era: '2020s',
      wealth: 0.78,
      age: 0.08,
      generateInteriors: true,
    },
  },
];

export interface CorridorDistrictPreset {
  id: string;
  label: string;
  presetIds: readonly string[];
  defaultCount: number;
}

export const CORRIDOR_DISTRICT_PRESETS: readonly CorridorDistrictPreset[] = [
  {
    id: 'main_st_1900s',
    label: '1900s Main St.',
    presetIds: [
      'corridor_stepped_block',
      'corridor_buff_commercial',
      'corridor_brick_loft',
      'corridor_tripartite_infill',
      'corridor_victorian_mansard',
      'corridor_taxpayer_2f',
    ],
    defaultCount: 6,
  },
  {
    id: 'suburban_1990s',
    label: '1990s Suburbia',
    presetIds: [
      'suburban_1990s_colonial',
      'suburban_1990s_neo_eclectic',
      'suburban_1990s_ranch',
    ],
    defaultCount: 5,
  },
  {
    id: 'suburban_1970s_bilevels',
    label: '1970s Bi-Levels',
    presetIds: ['suburban_1970s_bilevel'],
    defaultCount: 5,
  },
  {
    id: 'victorian_1900s_houses',
    label: '1900s Victorians',
    presetIds: ['victorian_1900s_sfr'],
    defaultCount: 5,
  },
  {
    id: 'historic_1900s_homes',
    label: '1900s Historic St.',
    presetIds: [
      'second_empire_1880s_sfr',
      'victorian_1900s_sfr',
      'foursquare_1900s_sfr',
      'craftsman_1910s_sfr',
    ],
    defaultCount: 6,
  },
  {
    id: 'italianate_row',
    label: 'Italianate Row',
    presetIds: ['corridor_italianate_row'],
    defaultCount: 6,
  },
  {
    id: 'beaux_arts_boulevard',
    label: 'Beaux-Arts Ave.',
    presetIds: ['historical_mixed_commercial'],
    defaultCount: 5,
  },
  {
    id: 'victorian_row',
    label: 'Victorian Row',
    presetIds: ['historical_residential_mansard', 'corridor_victorian_mansard'],
    defaultCount: 6,
  },
  {
    id: 'modern_downtown',
    label: 'Modern Downtown',
    presetIds: ['modern_commercial_tower', 'modern_residential_midrise'],
    defaultCount: 5,
  },
  {
    id: 'mixed_city_block',
    label: 'Mixed City Block',
    presetIds: [
      'historical_mixed_commercial',
      'corridor_italianate_row',
      'corridor_brick_loft',
      'corridor_victorian_mansard',
      'corridor_buff_commercial',
      'modern_residential_midrise',
    ],
    defaultCount: 6,
  },
];

interface CorridorTypeProfile {
  minW: number;
  maxW: number;
  minD: number;
  maxD: number;
  minFloors: number;
  maxFloors: number;
  minWealth: number;
  maxWealth: number;
  occupancy: BuildingOccupancy;
  roofChoices: readonly (RoofType | undefined)[];
  allowArticulation: boolean;
  allowCornerChamfer: boolean;
  allowSetbacks: boolean;
}

const CORRIDOR_TYPE_PROFILES: Record<string, CorridorTypeProfile> = {
  historical_mixed_commercial: {
    minW: 15.5,
    maxW: 20.0,
    minD: 16.5,
    maxD: 18.5,
    minFloors: 4,
    maxFloors: 7,
    minWealth: 0.62,
    maxWealth: 0.96,
    occupancy: 'mixed_use',
    roofChoices: ['flat_parapet', 'mansard', 'flat_parapet', 'rooftop_deck'],
    allowArticulation: true,
    allowCornerChamfer: true,
    allowSetbacks: true,
  },
  historical_residential_mansard: {
    minW: 12.5,
    maxW: 16.5,
    minD: 15.5,
    maxD: 17.5,
    minFloors: 4,
    maxFloors: 6,
    minWealth: 0.65,
    maxWealth: 0.92,
    occupancy: 'residential',
    roofChoices: ['mansard', 'mansard', 'flat_parapet'],
    allowArticulation: true,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  modern_commercial_tower: {
    minW: 17.5,
    maxW: 22.5,
    minD: 18.0,
    maxD: 21.0,
    minFloors: 7,
    maxFloors: 11,
    minWealth: 0.72,
    maxWealth: 0.96,
    occupancy: 'commercial',
    roofChoices: ['flat_parapet', 'rooftop_deck'],
    allowArticulation: true,
    allowCornerChamfer: false,
    allowSetbacks: true,
  },
  modern_residential_midrise: {
    minW: 15.0,
    maxW: 19.5,
    minD: 16.0,
    maxD: 18.0,
    minFloors: 5,
    maxFloors: 8,
    minWealth: 0.65,
    maxWealth: 0.9,
    occupancy: 'residential',
    roofChoices: ['rooftop_deck', 'flat_parapet'],
    allowArticulation: true,
    allowCornerChamfer: false,
    allowSetbacks: true,
  },
  suburban_1990s_colonial: {
    minW: 14.8,
    maxW: 16.6,
    minD: 9.0,
    maxD: 10.2,
    minFloors: 2,
    maxFloors: 2,
    minWealth: 0.52,
    maxWealth: 0.78,
    occupancy: 'single_family',
    roofChoices: ['gable', 'gable', 'hip'],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  suburban_1990s_neo_eclectic: {
    minW: 16.0,
    maxW: 18.4,
    minD: 9.6,
    maxD: 10.8,
    minFloors: 2,
    maxFloors: 2,
    minWealth: 0.68,
    maxWealth: 0.94,
    occupancy: 'single_family',
    roofChoices: ['gable', 'gable', 'hip'],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  suburban_1990s_ranch: {
    minW: 15.2,
    maxW: 17.2,
    minD: 9.0,
    maxD: 10.2,
    minFloors: 1,
    maxFloors: 1,
    minWealth: 0.45,
    maxWealth: 0.74,
    occupancy: 'single_family',
    roofChoices: ['gable', 'hip'],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  suburban_1970s_bilevel: {
    minW: 14.0,
    maxW: 16.4,
    minD: 8.2,
    maxD: 9.2,
    minFloors: 2,
    maxFloors: 2,
    minWealth: 0.44,
    maxWealth: 0.72,
    occupancy: 'single_family',
    roofChoices: ['gable', 'gable', 'hip'],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  victorian_1900s_sfr: {
    minW: 13.8,
    maxW: 16.0,
    minD: 9.8,
    maxD: 11.2,
    minFloors: 2,
    maxFloors: 2,
    minWealth: 0.65,
    maxWealth: 0.92,
    occupancy: 'single_family',
    roofChoices: ['gable'],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  foursquare_1900s_sfr: {
    minW: 12.8,
    maxW: 14.8,
    minD: 9.2,
    maxD: 10.4,
    minFloors: 2,
    maxFloors: 2,
    minWealth: 0.56,
    maxWealth: 0.82,
    occupancy: 'single_family',
    roofChoices: ['hip', 'gable'],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  craftsman_1910s_sfr: {
    minW: 13.4,
    maxW: 15.2,
    minD: 9.8,
    maxD: 11.4,
    minFloors: 1,
    maxFloors: 1,
    minWealth: 0.54,
    maxWealth: 0.8,
    occupancy: 'single_family',
    roofChoices: ['gable'],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  second_empire_1880s_sfr: {
    minW: 13.2,
    maxW: 15.2,
    minD: 9.8,
    maxD: 11.0,
    minFloors: 3,
    maxFloors: 3,
    minWealth: 0.72,
    maxWealth: 0.94,
    occupancy: 'single_family',
    roofChoices: ['mansard'],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  corridor_italianate_row: {
    minW: 8.8,
    maxW: 10.6,
    minD: 15.0,
    maxD: 16.5,
    minFloors: 3,
    maxFloors: 4,
    minWealth: 0.62,
    maxWealth: 0.86,
    occupancy: 'mixed_use',
    roofChoices: ['flat_parapet'],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  corridor_stepped_block: {
    minW: 13.5,
    maxW: 15.5,
    minD: 16.5,
    maxD: 18.0,
    minFloors: 4,
    maxFloors: 6,
    minWealth: 0.5,
    maxWealth: 0.72,
    occupancy: 'commercial',
    roofChoices: [undefined],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  corridor_buff_commercial: {
    minW: 11.5,
    maxW: 13.5,
    minD: 15.5,
    maxD: 17.0,
    minFloors: 3,
    maxFloors: 4,
    minWealth: 0.48,
    maxWealth: 0.68,
    occupancy: 'commercial',
    roofChoices: [undefined],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  corridor_brick_loft: {
    minW: 11.5,
    maxW: 13.5,
    minD: 16.5,
    maxD: 18.0,
    minFloors: 4,
    maxFloors: 5,
    minWealth: 0.58,
    maxWealth: 0.78,
    occupancy: 'commercial',
    roofChoices: [undefined],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  corridor_tripartite_infill: {
    minW: 6.4,
    maxW: 7.4,
    minD: 14.5,
    maxD: 16.0,
    minFloors: 2,
    maxFloors: 3,
    minWealth: 0.48,
    maxWealth: 0.66,
    occupancy: 'commercial',
    roofChoices: [undefined],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  corridor_victorian_mansard: {
    minW: 7.2,
    maxW: 8.6,
    minD: 15.0,
    maxD: 16.5,
    minFloors: 3,
    maxFloors: 4,
    minWealth: 0.54,
    maxWealth: 0.74,
    occupancy: 'mixed_use',
    roofChoices: ['mansard'],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
  corridor_taxpayer_2f: {
    minW: 9.2,
    maxW: 11.0,
    minD: 15.0,
    maxD: 16.5,
    minFloors: 2,
    maxFloors: 2,
    minWealth: 0.34,
    maxWealth: 0.52,
    occupancy: 'commercial',
    roofChoices: [undefined],
    allowArticulation: false,
    allowCornerChamfer: false,
    allowSetbacks: false,
  },
};

export interface CustomCorridorOptions {
  /** Selected preset IDs from `STYLE_GRAMMAR_PRESETS` to compose the corridor from. */
  presetIds: readonly string[];
  /** Number of stitched buildings along the block (default 6). */
  count?: number;
}

/**
 * Generate a stitched city-street corridor from ANY user-selected set of building style presets
 * (e.g., an all-Beaux-Arts Grand Boulevard, Victorian Mansard Row, Modern Downtown, or mixed
 * Main Street)—automatically handling directional mid-block party walls (`'right'`, `'both'`,
 * `'left'`), aligned sidewalk frontages, varied palettes, setbacks, and corner chamfers!
 */
export function generateCustomCorridorSpecs(
  seed: number,
  options: CustomCorridorOptions
): CorridorSlotSpec[] {
  const validIds = options.presetIds.filter((id) => Boolean(STYLE_GRAMMAR_PRESETS[id]));
  const poolIds = validIds.length > 0 ? validIds : ['historical_mixed_commercial'];
  const count = Math.max(2, Math.min(8, options.count ?? 6));

  // If the user selected the exact 6-archetype 1900s Main St. set with count=6 and signature seed,
  // use the iconic ordered Short North corridor layout!
  const mainStIds = CORRIDOR_DISTRICT_PRESETS[0].presetIds;
  if (
    count === 6 &&
    poolIds.length === mainStIds.length &&
    mainStIds.every((id) => poolIds.includes(id))
  ) {
    return generateCorridorBlockSpecs(seed);
  }

  const rng = new SeededRandom(seed);

  // Build slot sequence cycling evenly through the selected styles, then shuffle lightly when > 1 style
  const chosenIds: string[] = [];
  for (let i = 0; i < count; i++) {
    chosenIds.push(poolIds[i % poolIds.length]);
  }
  if (poolIds.length > 1) {
    for (let i = chosenIds.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [chosenIds[i], chosenIds[j]] = [chosenIds[j], chosenIds[i]];
    }
  }

  const paletteOrderByPreset = new Map<string, string[]>();
  const paletteCursorByPreset = new Map<string, number>();

  const slotsMeta = chosenIds.map((presetId, idx) => {
    const baseGrammar = STYLE_GRAMMAR_PRESETS[presetId] ?? HISTORICAL_MIXED_COMMERCIAL;
    // On Italianate painted-brick rows, alternate attic eyebrow frieze windows across neighboring
    // buildings so some show recessed frieze panels and neighbors show miniature paired arched
    // attic windows tucked beneath the heavy paired cornice brackets!
    const grammar: StyleGrammar =
      presetId === 'corridor_italianate_row' && idx % 2 === 1
        ? {
            ...baseGrammar,
            massing: {
              ...baseGrammar.massing,
              atticFriezeWindows: true,
            },
          }
        : baseGrammar;
    const prof = CORRIDOR_TYPE_PROFILES[presetId] ?? CORRIDOR_TYPE_PROFILES.historical_mixed_commercial;
    const width = Number(rng.range(prof.minW, prof.maxW).toFixed(2));
    const depth = Number(rng.range(prof.minD, prof.maxD).toFixed(2));
    // Ensure adjacent buildings vary subtly in story height for an organic street roofline!
    const totalFloors = rng.int(prof.minFloors, prof.maxFloors);
    const wealth = Number(rng.range(prof.minWealth, prof.maxWealth).toFixed(2));
    const roofType = rng.pick(prof.roofChoices);

    // Cycle through a shuffled palette permutation per preset so adjacent buildings NEVER repeat colors!
    let paletteVariantId: string | undefined = 'auto';
    if (grammar.paletteVariants.length > 0) {
      let palOrder = paletteOrderByPreset.get(presetId);
      if (!palOrder) {
        palOrder = ['default', ...grammar.paletteVariants.map((v) => v.id)];
        // Keep iconic Cincinnati terracotta -> lavender -> ochre progression for signature seed 1908/1888
        if (seed !== 1908 && seed !== 1888) {
          for (let i = palOrder.length - 1; i > 0; i--) {
            const j = rng.int(0, i);
            [palOrder[i], palOrder[j]] = [palOrder[j], palOrder[i]];
          }
        }
        paletteOrderByPreset.set(presetId, palOrder);
        paletteCursorByPreset.set(presetId, 0);
      }
      const palCursor = paletteCursorByPreset.get(presetId) ?? 0;
      paletteVariantId = palOrder[palCursor % palOrder.length];
      paletteCursorByPreset.set(presetId, palCursor + 1);
    }

    const articulationMode: FacadeArticulationMode =
      prof.allowArticulation && width >= 15.5
        ? rng.pick(['none', 'center_inset', 'center_outset', 'flanking_pavilions'])
        : 'none';

    return {
      presetId,
      grammar,
      prof,
      width,
      depth,
      totalFloors,
      wealth,
      roofType,
      paletteVariantId,
      articulationMode,
    };
  });

  // Avoid flat monotonous height runs when building a homogeneous corridor (e.g. all Beaux-Arts)
  for (let i = 1; i < slotsMeta.length; i++) {
    if (
      slotsMeta[i].totalFloors === slotsMeta[i - 1].totalFloors &&
      slotsMeta[i].prof.maxFloors > slotsMeta[i].prof.minFloors
    ) {
      const alt =
        slotsMeta[i].totalFloors + 1 <= slotsMeta[i].prof.maxFloors
          ? slotsMeta[i].totalFloors + 1
          : slotsMeta[i].totalFloors - 1;
      if (alt >= slotsMeta[i].prof.minFloors) {
        slotsMeta[i].totalFloors = alt;
      }
    }
  }

  const isSuburbanStreet = slotsMeta.every((s) => s.prof.occupancy === 'single_family');

  if (isSuburbanStreet) {
    // Detached suburban residential subdivision street: generous side-yard grass spacing (5–6.5m),
    // deep front lawns behind the sidewalk, alternating left/right garage orientation, zero party walls!
    const sideYards = slotsMeta.map(() => Number(rng.range(4.8, 6.4).toFixed(2)));
    const totalSpan =
      slotsMeta.reduce((acc, s) => acc + s.width, 0) +
      sideYards.slice(0, Math.max(0, slotsMeta.length - 1)).reduce((acc, g) => acc + g, 0);
    const frontLawnLineZ = 1.6; // ~9m front grass yard back from sidewalk!
    let cursorX = -totalSpan * 0.5;

    return slotsMeta.map((s, idx) => {
      const gap = sideYards[idx] ?? 5.4;
      const offsetX = cursorX + s.width * 0.5;
      cursorX += s.width + gap;
      const frontSetback = Number(rng.range(0.0, 1.45).toFixed(2));
      const offsetZ = frontLawnLineZ - frontSetback - s.depth * 0.5;

      const footprint = createFootprintPreset('rectangle', {
        width: s.width,
        depth: s.depth,
        midBlockPartyWalls: false,
      });

      const program: BuildingProgram = {
        id: `suburban_${idx}_${s.presetId}`,
        seed: seed + idx * 193,
        footprint,
        occupancy: 'single_family',
        totalFloors: s.totalFloors,
        era: s.grammar.era,
        wealth: s.wealth,
        age: 0.18,
        roofType: s.roofType,
        setbacks: [],
        setbackTiers: 0,
        generateInteriors: true,
        articulationMode: 'none',
        paletteVariantId: s.paletteVariantId,
        symmetryOverride: 'symmetric',
        garageSideOverride: idx % 2 === 0 ? 'right' : 'left',
      };

      return {
        id: program.id,
        label: s.grammar.name,
        offsetX,
        offsetZ,
        frontSetback,
        isSuburbanDetached: true,
        lotWidth: s.width + gap,
        width: s.width,
        depth: s.depth,
        grammar: s.grammar,
        program,
      };
    });
  }

  const totalWidth = slotsMeta.reduce((acc, s) => acc + s.width, 0);
  const frontLineZ = 9.5;
  const frontSetbacks = resolveCorridorFrontSetbacks(slotsMeta.length, rng);
  let cursorX = -totalWidth * 0.5;

  return slotsMeta.map((s, idx) => {
    const offsetX = cursorX + s.width * 0.5;
    cursorX += s.width;
    const frontSetback = frontSetbacks[idx] ?? 0;
    const offsetZ = frontLineZ - frontSetback - s.depth * 0.5;

    const partyMode =
      idx === 0
        ? ('right' as const)
        : idx === slotsMeta.length - 1
          ? ('left' as const)
          : ('both' as const);

    // Wide Beaux-Arts left street-corner end-cap gets a classic 45° chamfered avenue corner!
    const useLeftCornerChamfer =
      idx === 0 && s.prof.allowCornerChamfer && s.width >= 16.5;

    const footprint = createFootprintPreset(
      useLeftCornerChamfer ? 'chamfered_corner' : 'rectangle',
      {
        width: s.width,
        depth: s.depth,
        midBlockPartyWalls: partyMode,
      }
    );

    // Use street_only setbacks on mid-block corridor buildings so party walls stay flush with neighbors!
    const setbackRules =
      s.prof.allowSetbacks && s.totalFloors >= 6
        ? [{ startFloor: Math.max(4, s.totalFloors - 2), mode: 'street_only' as const, depth: 2.3, rooftopDeck: true }]
        : [];

    const program: BuildingProgram = {
      id: `corridor_${idx}_${s.presetId}`,
      seed: seed + idx * 173,
      footprint,
      occupancy: s.prof.occupancy,
      totalFloors: s.totalFloors,
      era: s.grammar.era,
      wealth: s.wealth,
      age: 0.3,
      roofType: s.roofType,
      setbacks: setbackRules,
      setbackTiers: setbackRules.length > 0 ? 'auto' : 0,
      includeMechanicalFloor: s.presetId === 'modern_commercial_tower' && s.totalFloors >= 8,
      generateInteriors: true,
      articulationMode: useLeftCornerChamfer ? 'none' : s.articulationMode,
      paletteVariantId: s.paletteVariantId,
      symmetryOverride: 'symmetric',
    };

    return {
      id: program.id,
      label: s.grammar.name,
      offsetX,
      offsetZ,
      frontSetback,
      width: s.width,
      depth: s.depth,
      grammar: s.grammar,
      program,
    };
  });
}
