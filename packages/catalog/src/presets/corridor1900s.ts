import {
  SeededRandom,
  StyleGrammarSchema,
  createFootprintPreset,
  type BuildingProgram,
  type StyleGrammar,
} from '@web-architect/core';

/**
 * 1. 1900s 2-Story Brick Taxpayer (Low-Rise Main Street Commercial)
 * Matching brick piers to sidewalk, plain deep-reveal dark windows, continuous dark sloped
 * canvas awning spanning the shopfront, and corbeled brick parapet (zero balconies, zero quoins).
 */
export const CORRIDOR_BRICK_TAXPAYER: StyleGrammar = StyleGrammarSchema.parse({
  id: 'corridor_taxpayer_2f',
  name: '1900s Brick Taxpayer (Low-Rise)',
  description:
    'Restrained 2-story American Main Street brick taxpayer with matching brick piers to the sidewalk, continuous dark sloped canvas storefront awning, plain deep-reveal punched windows, and stepped brick corbel parapet.',
  era: '1900s',
  eraRange: [1895, 1928],
  buildingTypes: ['commercial', 'mixed_use'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'flat_parapet',
    roofPitchDeg: 28,
    mansardLowerPitchDeg: 72,
    parapetHeight: 1.05,
    eaveOverhang: 0.12,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.4,
    defaultSetbacks: [],
    raisedBaseHeight: 0,
    defaultArticulation: 'none',
    articulationDepth: 1.0,
    parapetStyle: 'corbeled_brick_frieze',
    baseCladdingMode: 'matching_brick_piers',
    cornerTrimMode: 'none',
    awningSpanMode: 'continuous_storefront',
    tallBladeSign: false,
    rooftopProps: [
      {
        query: { category: 'rooftop_hvac', requiredTags: [], preferredTags: ['commercial'] },
        count: 1,
        placement: 'center',
      },
      {
        query: { category: 'rooftop_vent', requiredTags: [], preferredTags: ['historical'] },
        count: 2,
        placement: 'perimeter',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 4.3,
      wallThickness: 0.44,
      targetBayWidth: 3.3,
      bayPattern: ['storefront', 'storefront'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.45,
      openingHeight: 3.15,
      openingWidth: 2.75,
      minPierWidth: 0.48,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'vernacular', 'taxpayer', 'minimal_trim'],
      },
      doorQuery: {
        category: 'door',
        requiredTags: [],
        preferredTags: ['historical', 'vernacular', 'taxpayer', 'minimal_trim'],
      },
    },
    shaft: {
      floorHeight: 3.35,
      wallThickness: 0.4,
      targetBayWidth: 2.35,
      bayPattern: ['window', 'window', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.88,
      openingHeight: 1.72,
      openingWidth: 1.08,
      minPierWidth: 0.65,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'vernacular', 'taxpayer', 'minimal_trim'],
      },
    },
  },
  transitions: [{ seam: 'base_to_shaft', profileId: 'belt_course_simple' }],
  composition: {
    symmetryProbability: 0.95,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'none',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
    facadeRhythm: 'punched_individual',
  },
  interior: {
    perimeterDepth: 4.6,
    corridorWidth: 1.8,
    dropCeiling: false,
    blindsProbability: 0.45,
    curtainProbability: 0.15,
    litRoomProbability: 0.65,
    interiorColumnSpacing: 5.0,
    lightFixtureSpacing: 3.2,
    warmLightColor: [1.0, 0.8, 0.52],
    coolLightColor: [0.9, 0.92, 0.96],
  },
  palette: {
    exteriorWall: [0.46, 0.24, 0.19],
    baseWall: [0.44, 0.23, 0.18],
    trim: [0.68, 0.64, 0.57],
    roof: [0.27, 0.28, 0.3],
    metal: [0.16, 0.17, 0.18],
    balconySlab: [0.58, 0.56, 0.52],
    deckSurface: [0.45, 0.43, 0.4],
    interiorWall: [0.87, 0.85, 0.8],
    interiorFloor: [0.45, 0.35, 0.25],
    interiorCeiling: [0.9, 0.89, 0.86],
    glassTint: [0.64, 0.72, 0.78],
  },
  subStyleFamilies: [
    {
      id: 'taxpayer_dark_brick',
      name: 'Main St. Brick Taxpayer',
      tags: ['vernacular', 'taxpayer', 'brick', 'minimal_trim'],
    },
  ],
});

/**
 * 2. 1890s Victorian Second-Empire Narrow Mansard Row
 * Narrow 3-bay brick frontage, tall slender 2.4:1 dark sashes, painted oxblood storefront
 * fascia beam, steep dark slate mansard roof + slender dormers, exposed brick party walls.
 */
export const CORRIDOR_VICTORIAN_MANSARD: StyleGrammar = StyleGrammarSchema.parse({
  id: 'corridor_victorian_mansard',
  name: '1890s Victorian Mansard Row',
  description:
    'Narrow 3-story Second-Empire / Victorian brick row-commercial building with tall slender dark-framed windows, painted crimson wood storefront fascia beam, steep slate mansard roof with narrow dormers, and exposed brick party walls.',
  era: '1890s',
  eraRange: [1880, 1912],
  buildingTypes: ['mixed_use', 'commercial', 'residential'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'mansard',
    roofPitchDeg: 35,
    mansardLowerPitchDeg: 75,
    parapetHeight: 0.65,
    eaveOverhang: 0.34,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.4,
    defaultSetbacks: [],
    raisedBaseHeight: 0,
    defaultArticulation: 'none',
    articulationDepth: 1.0,
    parapetStyle: 'flat_coping',
    baseCladdingMode: 'matching_brick_piers',
    cornerTrimMode: 'none',
    awningSpanMode: 'none',
    tallBladeSign: false,
    rooftopProps: [
      {
        query: { category: 'rooftop_chimney', requiredTags: [], preferredTags: ['historical', 'brick'] },
        count: 1,
        placement: 'corner',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 4.15,
      wallThickness: 0.44,
      targetBayWidth: 3.1,
      bayPattern: ['storefront', 'storefront'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.4,
      openingHeight: 3.15,
      openingWidth: 2.55,
      minPierWidth: 0.45,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'victorian', 'painted_fascia', 'vernacular'],
      },
      doorQuery: {
        category: 'door',
        requiredTags: [],
        preferredTags: ['historical', 'victorian', 'vernacular', 'infill'],
      },
    },
    shaft: {
      floorHeight: 3.45,
      wallThickness: 0.4,
      targetBayWidth: 2.05,
      bayPattern: ['window', 'window', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.62,
      openingHeight: 2.18,
      openingWidth: 0.92,
      minPierWidth: 0.52,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'victorian', 'tall_slender', 'minimal_trim'],
      },
    },
  },
  transitions: [
    { seam: 'base_to_shaft', profileId: 'belt_course_molded' },
    { seam: 'roof_perimeter', profileId: 'belt_course_molded' },
  ],
  composition: {
    symmetryProbability: 0.96,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'none',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
    facadeRhythm: 'punched_individual',
  },
  interior: {
    perimeterDepth: 4.5,
    corridorWidth: 1.7,
    dropCeiling: false,
    blindsProbability: 0.5,
    curtainProbability: 0.4,
    litRoomProbability: 0.62,
    interiorColumnSpacing: 4.8,
    lightFixtureSpacing: 3.0,
    warmLightColor: [1.0, 0.78, 0.48],
    coolLightColor: [0.9, 0.92, 0.95],
  },
  palette: {
    exteriorWall: [0.62, 0.31, 0.21],
    baseWall: [0.58, 0.29, 0.2],
    trim: [0.71, 0.66, 0.58],
    roof: [0.27, 0.29, 0.31],
    metal: [0.44, 0.15, 0.14], // Signature deep oxblood painted fascia beam!
    balconySlab: [0.64, 0.6, 0.54],
    deckSurface: [0.46, 0.44, 0.41],
    interiorWall: [0.89, 0.86, 0.8],
    interiorFloor: [0.46, 0.34, 0.23],
    interiorCeiling: [0.92, 0.9, 0.86],
    glassTint: [0.66, 0.73, 0.78],
  },
  subStyleFamilies: [
    {
      id: 'victorian_mansard_row',
      name: 'Victorian Mansard Row',
      tags: ['victorian', 'mansard', 'tall_slender', 'vernacular', 'painted_fascia'],
    },
  ],
});

/**
 * 3. 1900s Narrow Tripartite Arched Infill
 * Ultra-narrow 2-story infill parcel featuring a grouped 3-arched carved limestone hood
 * window set into dark brick below a stepped corbeled brick parapet.
 */
export const CORRIDOR_TRIPARTITE_INFILL: StyleGrammar = StyleGrammarSchema.parse({
  id: 'corridor_tripartite_infill',
  name: '1900s Tripartite Arched Infill',
  description:
    'Narrow 2–3 story brick commercial infill centered around a sculpted tripartite 3-arched limestone window hood, dark recessed storefront, and corbeled brick parapet.',
  era: '1900s',
  eraRange: [1890, 1925],
  buildingTypes: ['commercial', 'mixed_use'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'flat_parapet',
    roofPitchDeg: 30,
    mansardLowerPitchDeg: 72,
    parapetHeight: 1.15,
    eaveOverhang: 0.15,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.4,
    defaultSetbacks: [],
    raisedBaseHeight: 0,
    defaultArticulation: 'none',
    articulationDepth: 1.0,
    parapetStyle: 'corbeled_brick_frieze',
    baseCladdingMode: 'matching_brick_piers',
    cornerTrimMode: 'none',
    awningSpanMode: 'none',
    tallBladeSign: false,
    rooftopProps: [
      {
        query: { category: 'rooftop_vent', requiredTags: [], preferredTags: ['historical'] },
        count: 2,
        placement: 'center',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 4.25,
      wallThickness: 0.44,
      targetBayWidth: 2.9,
      bayPattern: ['storefront', 'storefront'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.42,
      openingHeight: 3.15,
      openingWidth: 2.35,
      minPierWidth: 0.42,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'infill', 'vernacular', 'tripartite'],
      },
      doorQuery: {
        category: 'door',
        requiredTags: [],
        preferredTags: ['historical', 'infill', 'vernacular'],
      },
    },
    shaft: {
      floorHeight: 3.4,
      wallThickness: 0.42,
      targetBayWidth: 4.2,
      bayPattern: ['window'],
      secondaryBayPattern: ['window'],
      sillHeight: 0.72,
      openingHeight: 2.08,
      openingWidth: 2.55,
      minPierWidth: 0.55,
      windowQuery: {
        category: 'window',
        requiredTags: ['tripartite'],
        preferredTags: ['historical', 'tripartite', 'arched', 'stone', 'infill'],
      },
    },
  },
  transitions: [{ seam: 'base_to_shaft', profileId: 'belt_course_simple' }],
  composition: {
    symmetryProbability: 1.0,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'none',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
    facadeRhythm: 'grouped_tripartite',
  },
  interior: {
    perimeterDepth: 4.4,
    corridorWidth: 1.7,
    dropCeiling: false,
    blindsProbability: 0.45,
    curtainProbability: 0.2,
    litRoomProbability: 0.65,
    interiorColumnSpacing: 4.8,
    lightFixtureSpacing: 3.0,
    warmLightColor: [1.0, 0.8, 0.52],
    coolLightColor: [0.9, 0.92, 0.96],
  },
  palette: {
    exteriorWall: [0.43, 0.25, 0.21],
    baseWall: [0.41, 0.24, 0.2],
    trim: [0.82, 0.79, 0.73],
    roof: [0.28, 0.29, 0.31],
    metal: [0.18, 0.18, 0.19],
    balconySlab: [0.6, 0.58, 0.54],
    deckSurface: [0.46, 0.44, 0.4],
    interiorWall: [0.88, 0.86, 0.81],
    interiorFloor: [0.44, 0.34, 0.25],
    interiorCeiling: [0.91, 0.9, 0.87],
    glassTint: [0.65, 0.72, 0.78],
  },
  subStyleFamilies: [
    {
      id: 'tripartite_infill',
      name: 'Tripartite Arched Infill',
      tags: ['vernacular', 'tripartite', 'arched', 'infill', 'stone'],
    },
  ],
});

/**
 * 4. 1910s Pier-and-Spandrel Brick Loft (IMMUTA-style Adapted Commercial Loft)
 * Unbroken vertical brick piers running ground-to-parapet framing deep recessed dark steel
 * loft windows + dark spandrels, tall 2-story vertical corner blade sign, rooftop penthouse monitor.
 */
export const CORRIDOR_BRICK_LOFT: StyleGrammar = StyleGrammarSchema.parse({
  id: 'corridor_brick_loft',
  name: '1910s Pier-and-Spandrel Brick Loft',
  description:
    'Early-20th-century industrial/commercial brick loft with continuous vertical projecting brick piers, tall recessed dark steel multi-pane windows, dark recessed spandrels, tall 2-story vertical corner blade sign, and setback rooftop studio monitor.',
  era: '1910s',
  eraRange: [1905, 1935],
  buildingTypes: ['commercial', 'mixed_use'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'flat_parapet',
    roofPitchDeg: 22,
    mansardLowerPitchDeg: 70,
    parapetHeight: 0.95,
    eaveOverhang: 0.1,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.5,
    defaultSetbacks: [],
    raisedBaseHeight: 0,
    defaultArticulation: 'none',
    articulationDepth: 1.2,
    parapetStyle: 'flat_coping',
    baseCladdingMode: 'matching_brick_piers',
    cornerTrimMode: 'none',
    awningSpanMode: 'none',
    tallBladeSign: true,
    rooftopProps: [
      {
        query: {
          category: 'rooftop_bulkhead',
          requiredTags: [],
          preferredTags: ['historical', 'loft', 'adapted_modern'],
        },
        count: 1,
        placement: 'center',
      },
      {
        query: { category: 'rooftop_hvac', requiredTags: [], preferredTags: ['commercial'] },
        count: 1,
        placement: 'perimeter',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 4.5,
      wallThickness: 0.46,
      targetBayWidth: 2.3,
      bayPattern: ['storefront', 'storefront'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.35,
      openingHeight: 3.45,
      openingWidth: 1.78,
      minPierWidth: 0.42,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'loft', 'pier_spandrel', 'industrial_sash'],
      },
      doorQuery: {
        category: 'door',
        requiredTags: [],
        preferredTags: ['historical', 'loft', 'pier_spandrel', 'industrial_sash'],
      },
    },
    shaft: {
      floorHeight: 3.55,
      wallThickness: 0.44,
      targetBayWidth: 2.15,
      bayPattern: ['window', 'window', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.45,
      openingHeight: 2.55,
      openingWidth: 1.38,
      minPierWidth: 0.46,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'loft', 'pier_spandrel', 'industrial_sash'],
      },
    },
  },
  transitions: [],
  composition: {
    symmetryProbability: 0.96,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'none',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
    facadeRhythm: 'vertical_pier_spandrel',
  },
  interior: {
    perimeterDepth: 5.2,
    corridorWidth: 2.0,
    dropCeiling: false,
    blindsProbability: 0.65,
    curtainProbability: 0.05,
    litRoomProbability: 0.72,
    interiorColumnSpacing: 5.2,
    lightFixtureSpacing: 3.4,
    warmLightColor: [1.0, 0.86, 0.64],
    coolLightColor: [0.9, 0.94, 1.0],
  },
  palette: {
    exteriorWall: [0.44, 0.26, 0.2], // Deep ironspot brown-red brick!
    baseWall: [0.42, 0.25, 0.19],
    trim: [0.46, 0.44, 0.42],
    roof: [0.25, 0.26, 0.28],
    metal: [0.16, 0.17, 0.18],
    balconySlab: [0.48, 0.47, 0.45],
    deckSurface: [0.42, 0.42, 0.4],
    interiorWall: [0.87, 0.86, 0.84],
    interiorFloor: [0.46, 0.37, 0.28],
    interiorCeiling: [0.88, 0.88, 0.86],
    glassTint: [0.58, 0.67, 0.74],
  },
  subStyleFamilies: [
    {
      id: 'pier_spandrel_loft',
      name: 'Brick Loft (Pier & Spandrel)',
      tags: ['loft', 'pier_spandrel', 'industrial_sash', 'tall_blade', 'steel'],
    },
  ],
});

/**
 * 5. 1920s Buff-Brick Commercial Block
 * Warm cream/buff glazed brick, paired dark-mullion Chicago/industrial windows, recessed
 * brick parapet frieze panels below stone coping, clean flat commercial facade.
 */
export const CORRIDOR_BUFF_COMMERCIAL: StyleGrammar = StyleGrammarSchema.parse({
  id: 'corridor_buff_commercial',
  name: '1920s Buff-Brick Commercial Block',
  description:
    'Cream/buff-brick 1920s Main Street commercial block with paired multi-pane dark steel windows, recessed rectangular brick parapet frieze panels, stone coping, and crisp raw masonry piers.',
  era: '1920s',
  eraRange: [1915, 1935],
  buildingTypes: ['commercial', 'mixed_use'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'flat_parapet',
    roofPitchDeg: 24,
    mansardLowerPitchDeg: 70,
    parapetHeight: 1.18,
    eaveOverhang: 0.12,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.4,
    defaultSetbacks: [],
    raisedBaseHeight: 0,
    defaultArticulation: 'none',
    articulationDepth: 1.1,
    parapetStyle: 'corbeled_brick_frieze',
    baseCladdingMode: 'matching_brick_piers',
    cornerTrimMode: 'none',
    awningSpanMode: 'none',
    tallBladeSign: false,
    rooftopProps: [
      {
        query: { category: 'rooftop_hvac', requiredTags: [], preferredTags: ['commercial'] },
        count: 2,
        placement: 'center',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 4.35,
      wallThickness: 0.44,
      targetBayWidth: 3.4,
      bayPattern: ['storefront', 'storefront'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.4,
      openingHeight: 3.25,
      openingWidth: 2.75,
      minPierWidth: 0.5,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'buff_brick', 'chicago_school', 'commercial'],
      },
      doorQuery: {
        category: 'door',
        requiredTags: [],
        preferredTags: ['historical', 'vernacular', 'commercial', 'minimal_trim'],
      },
    },
    shaft: {
      floorHeight: 3.5,
      wallThickness: 0.42,
      targetBayWidth: 3.15,
      bayPattern: ['window', 'window', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.72,
      openingHeight: 2.02,
      openingWidth: 2.12,
      minPierWidth: 0.62,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'chicago_school', 'grouped_paired', 'buff_brick'],
      },
    },
  },
  transitions: [{ seam: 'base_to_shaft', profileId: 'belt_course_simple' }],
  composition: {
    symmetryProbability: 0.96,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'none',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
    facadeRhythm: 'grouped_paired',
  },
  interior: {
    perimeterDepth: 5.0,
    corridorWidth: 2.0,
    dropCeiling: false,
    blindsProbability: 0.6,
    curtainProbability: 0.1,
    litRoomProbability: 0.66,
    interiorColumnSpacing: 5.2,
    lightFixtureSpacing: 3.4,
    warmLightColor: [1.0, 0.84, 0.6],
    coolLightColor: [0.9, 0.93, 0.98],
  },
  palette: {
    exteriorWall: [0.78, 0.75, 0.67], // Signature warm cream/buff glazed brick!
    baseWall: [0.74, 0.71, 0.63],
    trim: [0.85, 0.83, 0.77],
    roof: [0.3, 0.31, 0.33],
    metal: [0.18, 0.19, 0.2],
    balconySlab: [0.72, 0.7, 0.65],
    deckSurface: [0.55, 0.53, 0.48],
    interiorWall: [0.91, 0.89, 0.85],
    interiorFloor: [0.5, 0.43, 0.34],
    interiorCeiling: [0.93, 0.92, 0.89],
    glassTint: [0.6, 0.68, 0.75],
  },
  subStyleFamilies: [
    {
      id: 'buff_brick_1920s',
      name: '1920s Buff-Brick Commercial',
      tags: ['buff_brick', 'chicago_school', 'grouped_paired', 'commercial', 'industrial_sash'],
    },
  ],
});

/**
 * 6. 1920s Stepped-Parapet Commercial Block (5-Story Tan-Brick Anchor)
 * Warm ochre/tan pressed brick, raised stepped center-tablet parapet with limestone coping,
 * clean light-stone ground retail base, restrained rhythmic punched windows.
 */
export const CORRIDOR_STEPPED_BLOCK: StyleGrammar = StyleGrammarSchema.parse({
  id: 'corridor_stepped_block',
  name: '1920s Stepped-Parapet Brick Block',
  description:
    'Mid-rise 4–6 story 1920s tan-brick commercial corner block with contrasting limestone retail base, restrained rhythmic punched windows, and stepped center-tablet parapet roofline.',
  era: '1920s',
  eraRange: [1912, 1932],
  buildingTypes: ['commercial', 'mixed_use'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'flat_parapet',
    roofPitchDeg: 26,
    mansardLowerPitchDeg: 70,
    parapetHeight: 1.1,
    eaveOverhang: 0.16,
    defaultBalconyMode: 'none',
    balconyDepth: 1.3,
    loggiaDepth: 1.5,
    defaultSetbacks: [],
    raisedBaseHeight: 0,
    defaultArticulation: 'none',
    articulationDepth: 1.2,
    parapetStyle: 'stepped_center_tablet',
    baseCladdingMode: 'contrasting_base',
    cornerTrimMode: 'none',
    awningSpanMode: 'per_bay',
    tallBladeSign: false,
    rooftopProps: [
      {
        query: { category: 'rooftop_bulkhead', requiredTags: [], preferredTags: ['historical', 'brick'] },
        count: 1,
        placement: 'corner',
      },
      {
        query: { category: 'rooftop_hvac', requiredTags: [], preferredTags: ['commercial'] },
        count: 2,
        placement: 'center',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 4.5,
      wallThickness: 0.48,
      targetBayWidth: 3.4,
      bayPattern: ['storefront', 'storefront'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.42,
      openingHeight: 3.25,
      openingWidth: 2.75,
      minPierWidth: 0.52,
      doorQuery: {
        category: 'door',
        requiredTags: [],
        preferredTags: ['historical', 'vernacular', 'commercial', 'minimal_trim'],
      },
    },
    shaft: {
      floorHeight: 3.3,
      wallThickness: 0.42,
      targetBayWidth: 2.6,
      bayPattern: ['window', 'window', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.82,
      openingHeight: 1.92,
      openingWidth: 1.32,
      minPierWidth: 0.62,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'stepped_parapet', 'commercial', 'minimal_trim'],
      },
    },
  },
  transitions: [
    { seam: 'ground_to_base', profileId: 'plinth_stepped' },
    { seam: 'base_to_shaft', profileId: 'belt_course_simple' },
  ],
  composition: {
    symmetryProbability: 0.95,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'none',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
    facadeRhythm: 'punched_individual',
  },
  interior: {
    perimeterDepth: 5.0,
    corridorWidth: 2.0,
    dropCeiling: false,
    blindsProbability: 0.58,
    curtainProbability: 0.18,
    litRoomProbability: 0.65,
    interiorColumnSpacing: 5.2,
    lightFixtureSpacing: 3.4,
    warmLightColor: [1.0, 0.82, 0.56],
    coolLightColor: [0.9, 0.93, 0.97],
  },
  palette: {
    exteriorWall: [0.68, 0.5, 0.34], // Warm tan/ochre 1920s brick!
    baseWall: [0.8, 0.76, 0.68],
    trim: [0.83, 0.8, 0.73],
    roof: [0.29, 0.3, 0.32],
    metal: [0.2, 0.21, 0.22],
    balconySlab: [0.7, 0.67, 0.62],
    deckSurface: [0.5, 0.48, 0.45],
    interiorWall: [0.9, 0.88, 0.83],
    interiorFloor: [0.48, 0.38, 0.28],
    interiorCeiling: [0.92, 0.91, 0.88],
    glassTint: [0.63, 0.71, 0.77],
  },
  subStyleFamilies: [
    {
      id: 'stepped_brick_1920s',
      name: '1920s Stepped-Parapet Block',
      tags: ['stepped_parapet', 'commercial', 'brick', 'minimal_trim'],
    },
  ],
});

/**
 * 7. 1890s Italianate Painted-Brick Row (Over-the-Rhine / Midwest Main Street)
 * Narrow 3-4 story painted-brick row commercial building with continuous cast-iron columnar
 * storefronts, hood-and-sill-only upper windows (no exterior side casings), graduated
 * upper-story window height taper, heavy paired bracketed overhanging cornice, and optional
 * miniature paired arched attic frieze eyebrow windows.
 */
export const CORRIDOR_ITALIANATE_ROW: StyleGrammar = StyleGrammarSchema.parse({
  id: 'corridor_italianate_row',
  name: '1890s Italianate Painted-Brick Row',
  description:
    'Classic 1880s-1900s American Italianate painted-brick commercial rowhouse featuring continuous fluted cast-iron columnar storefronts, projecting eared & eyebrow limestone window hoods with raw brick reveals, graduated top-story window heights, and heavy paired cornice brackets.',
  era: '1890s',
  eraRange: [1875, 1905],
  buildingTypes: ['mixed_use', 'commercial', 'residential'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'flat_parapet',
    roofPitchDeg: 26,
    mansardLowerPitchDeg: 72,
    parapetHeight: 0.92,
    eaveOverhang: 0.25,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.4,
    defaultSetbacks: [],
    raisedBaseHeight: 0,
    defaultArticulation: 'none',
    articulationDepth: 1.0,
    parapetStyle: 'flat_coping',
    baseCladdingMode: 'matching_brick_piers',
    cornerTrimMode: 'none',
    awningSpanMode: 'none',
    tallBladeSign: false,
    storefrontMode: 'continuous_cast_iron',
    corniceBracketPattern: 'paired_clusters',
    atticFriezeWindows: false,
    rooftopProps: [
      {
        query: { category: 'rooftop_chimney', requiredTags: [], preferredTags: ['historical', 'brick'] },
        count: 1,
        placement: 'corner',
      },
      {
        query: { category: 'rooftop_vent', requiredTags: [], preferredTags: ['historical'] },
        count: 2,
        placement: 'perimeter',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 4.25,
      wallThickness: 0.44,
      targetBayWidth: 2.35,
      bayPattern: ['storefront', 'storefront'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.35,
      openingHeight: 3.35,
      openingWidth: 2.05,
      minPierWidth: 0.42,
      windowQuery: {
        category: 'window',
        requiredTags: ['italianate'],
        preferredTags: ['historical', 'italianate', 'cast_iron'],
      },
      doorQuery: {
        category: 'door',
        requiredTags: ['italianate'],
        preferredTags: ['historical', 'italianate', 'cast_iron'],
      },
    },
    shaft: {
      floorHeight: 3.45,
      wallThickness: 0.4,
      targetBayWidth: 2.25,
      bayPattern: ['window', 'window', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.65,
      openingHeight: 2.05,
      openingWidth: 1.05,
      minPierWidth: 0.48,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'italianate', 'hood_only'],
      },
    },
  },
  transitions: [
    {
      seam: 'roof_perimeter',
      profileId: 'cornice_dentil',
      ornamentQuery: {
        category: 'cornice_bracket',
        requiredTags: ['italianate'],
        preferredTags: ['historical', 'italianate', 'paired_bracket', 'clustered'],
      },
      ornamentSpacing: 2.8,
    },
  ],
  composition: {
    symmetryProbability: 1.0,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'none',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: false,
    restrictStairwellOffsetToAlley: true,
    facadeRhythm: 'punched_individual',
    graduatedWindowTaper: true,
  },
  interior: {
    perimeterDepth: 4.6,
    corridorWidth: 1.8,
    dropCeiling: false,
    blindsProbability: 0.55,
    curtainProbability: 0.38,
    litRoomProbability: 0.68,
    interiorColumnSpacing: 4.8,
    lightFixtureSpacing: 3.0,
    warmLightColor: [1.0, 0.79, 0.48],
    coolLightColor: [0.9, 0.92, 0.96],
  },
  palette: {
    exteriorWall: [0.76, 0.34, 0.25], // Terracotta-Vermilion painted brick
    baseWall: [0.74, 0.33, 0.24],
    trim: [0.89, 0.86, 0.78], // Crisp warm cream limestone hoods & cast-iron fascia
    roof: [0.27, 0.28, 0.3],
    metal: [0.21, 0.25, 0.21], // Heritage dark olive storefront trim
    balconySlab: [0.75, 0.72, 0.66],
    deckSurface: [0.48, 0.46, 0.43],
    interiorWall: [0.9, 0.87, 0.81],
    interiorFloor: [0.47, 0.36, 0.26],
    interiorCeiling: [0.93, 0.91, 0.87],
    glassTint: [0.64, 0.74, 0.8],
  },
  paletteVariants: [
    {
      id: 'ital_slate_lavender',
      name: 'Dusty Slate-Lavender Painted Brick',
      preferredTags: ['italianate', 'eyebrow'],
      materialCost: 0,
      palette: {
        exteriorWall: [0.53, 0.51, 0.61],
        baseWall: [0.51, 0.49, 0.59],
        trim: [0.88, 0.86, 0.81],
        roof: [0.26, 0.27, 0.3],
        metal: [0.22, 0.23, 0.26],
        balconySlab: [0.74, 0.72, 0.68],
        deckSurface: [0.46, 0.45, 0.43],
        interiorWall: [0.89, 0.87, 0.82],
        interiorFloor: [0.46, 0.36, 0.27],
        interiorCeiling: [0.92, 0.91, 0.88],
        glassTint: [0.64, 0.74, 0.81],
      },
    },
    {
      id: 'ital_butter_ochre',
      name: 'Warm Butter-Ochre Painted Brick',
      preferredTags: ['italianate', 'pedimented'],
      materialCost: 0,
      palette: {
        exteriorWall: [0.79, 0.66, 0.44],
        baseWall: [0.76, 0.63, 0.42],
        trim: [0.92, 0.89, 0.82],
        roof: [0.28, 0.28, 0.3],
        metal: [0.23, 0.21, 0.17],
        balconySlab: [0.78, 0.74, 0.66],
        deckSurface: [0.49, 0.46, 0.41],
        interiorWall: [0.91, 0.88, 0.81],
        interiorFloor: [0.48, 0.37, 0.26],
        interiorCeiling: [0.94, 0.92, 0.88],
        glassTint: [0.65, 0.74, 0.8],
      },
    },
    {
      id: 'ital_charcoal_slate',
      name: 'Charcoal-Slate Painted Brick',
      preferredTags: ['italianate', 'segmental'],
      materialCost: 0,
      palette: {
        exteriorWall: [0.29, 0.31, 0.35],
        baseWall: [0.27, 0.29, 0.33],
        trim: [0.86, 0.84, 0.78],
        roof: [0.23, 0.24, 0.27],
        metal: [0.16, 0.17, 0.19],
        balconySlab: [0.7, 0.69, 0.65],
        deckSurface: [0.44, 0.43, 0.41],
        interiorWall: [0.88, 0.86, 0.82],
        interiorFloor: [0.45, 0.35, 0.26],
        interiorCeiling: [0.92, 0.91, 0.88],
        glassTint: [0.62, 0.73, 0.8],
      },
    },
    {
      id: 'ital_heritage_sage',
      name: 'Heritage Sage-Green Painted Brick',
      preferredTags: ['italianate', 'eyebrow'],
      materialCost: 0,
      palette: {
        exteriorWall: [0.46, 0.54, 0.46],
        baseWall: [0.44, 0.52, 0.44],
        trim: [0.9, 0.88, 0.81],
        roof: [0.26, 0.28, 0.29],
        metal: [0.18, 0.23, 0.19],
        balconySlab: [0.74, 0.73, 0.67],
        deckSurface: [0.47, 0.46, 0.42],
        interiorWall: [0.9, 0.88, 0.82],
        interiorFloor: [0.47, 0.37, 0.27],
        interiorCeiling: [0.93, 0.92, 0.88],
        glassTint: [0.64, 0.75, 0.8],
      },
    },
    {
      id: 'ital_powder_blue',
      name: 'Historic Powder-Blue Painted Brick',
      preferredTags: ['italianate', 'pedimented'],
      materialCost: 0,
      palette: {
        exteriorWall: [0.46, 0.56, 0.66],
        baseWall: [0.44, 0.54, 0.64],
        trim: [0.91, 0.89, 0.84],
        roof: [0.25, 0.27, 0.31],
        metal: [0.19, 0.23, 0.27],
        balconySlab: [0.75, 0.74, 0.7],
        deckSurface: [0.46, 0.46, 0.44],
        interiorWall: [0.9, 0.88, 0.84],
        interiorFloor: [0.47, 0.37, 0.28],
        interiorCeiling: [0.93, 0.92, 0.89],
        glassTint: [0.63, 0.74, 0.82],
      },
    },
    {
      id: 'ital_raw_pressed_brick',
      name: 'Raw Pressed Red Brick & Limestone',
      preferredTags: ['italianate', 'segmental'],
      materialCost: 0,
      palette: {
        exteriorWall: [0.55, 0.26, 0.2],
        baseWall: [0.52, 0.25, 0.19],
        trim: [0.85, 0.81, 0.73],
        roof: [0.27, 0.28, 0.3],
        metal: [0.19, 0.2, 0.21],
        balconySlab: [0.72, 0.69, 0.63],
        deckSurface: [0.47, 0.45, 0.42],
        interiorWall: [0.89, 0.86, 0.8],
        interiorFloor: [0.46, 0.35, 0.25],
        interiorCeiling: [0.92, 0.9, 0.86],
        glassTint: [0.64, 0.73, 0.79],
      },
    },
  ],
  subStyleFamilies: [
    {
      id: 'italianate_pediment_hood',
      name: 'Italianate Pedimented Hood',
      tags: ['italianate', 'hood_only', 'pedimented', 'eared', 'vestibule'],
    },
    {
      id: 'italianate_eyebrow_hood',
      name: 'Italianate Curved Eyebrow Hood',
      tags: ['italianate', 'hood_only', 'eyebrow', 'curved_hood', 'arcade'],
    },
    {
      id: 'italianate_segmental_hood',
      name: 'Italianate Segmental Keystone Hood',
      tags: ['italianate', 'hood_only', 'segmental', 'keystone', 'transom'],
    },
    {
      id: 'italianate_corbeled_entablature',
      name: 'Italianate Corbeled Entablature',
      tags: ['italianate', 'hood_only', 'entablature', 'pedimented', 'canted'],
    },
    {
      id: 'italianate_ogee_arcade',
      name: 'Italianate Ogee & Arched Arcade',
      tags: ['italianate', 'hood_only', 'ogee', 'arched', 'fanlight'],
    },
  ],
});

/**
 * 8. 1920s Main Street Picture Palace / Lyric Theater
 * Ornate 2–3 story Art Deco / 1920s tapestry-brick & cream terracotta movie theater with
 * stepped center parapet tablet, vertical vintage marquee blade sign, theater canopy,
 * and classical pilasters.
 */
export const CORRIDOR_1920S_THEATER: StyleGrammar = StyleGrammarSchema.parse({
  id: 'corridor_1920s_theater',
  name: '1920s Main Street Picture Palace',
  description:
    'Classic 1920s American small-town movie theater and opera house featuring tapestry-brick and glazed cream terracotta facades, stepped center-tablet parapet, vintage vertical blade marquee sign, and grand canopy entrance.',
  era: '1920s',
  eraRange: [1918, 1930],
  buildingTypes: ['commercial', 'mixed_use'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'flat_parapet',
    roofPitchDeg: 24,
    mansardLowerPitchDeg: 70,
    parapetHeight: 1.35,
    eaveOverhang: 0.22,
    defaultBalconyMode: 'none',
    balconyDepth: 1.2,
    loggiaDepth: 1.4,
    defaultSetbacks: [],
    raisedBaseHeight: 0,
    defaultArticulation: 'none',
    articulationDepth: 1.0,
    parapetStyle: 'stepped_center_tablet',
    baseCladdingMode: 'contrasting_base',
    cornerTrimMode: 'pilasters',
    awningSpanMode: 'per_bay',
    tallBladeSign: true,
    rooftopProps: [
      {
        query: { category: 'rooftop_bulkhead', requiredTags: [], preferredTags: ['historical', 'brick'] },
        count: 1,
        placement: 'corner',
      },
      {
        query: { category: 'rooftop_vent', requiredTags: [], preferredTags: ['historical'] },
        count: 2,
        placement: 'perimeter',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 4.8,
      wallThickness: 0.48,
      targetBayWidth: 3.5,
      bayPattern: ['storefront', 'entrance', 'storefront'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.4,
      openingHeight: 3.45,
      openingWidth: 2.85,
      minPierWidth: 0.52,
      doorQuery: {
        category: 'door',
        requiredTags: [],
        preferredTags: ['historical', 'ornate', '1920s', 'art_deco'],
      },
    },
    shaft: {
      floorHeight: 3.5,
      wallThickness: 0.42,
      targetBayWidth: 2.7,
      bayPattern: ['window', 'window', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.85,
      openingHeight: 2.05,
      openingWidth: 1.28,
      minPierWidth: 0.65,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'chicago_school', 'beaux_arts', 'commercial'],
      },
    },
  },
  transitions: [
    { seam: 'ground_to_base', profileId: 'plinth_stepped' },
    { seam: 'base_to_shaft', profileId: 'belt_course_molded' },
    { seam: 'shaft_to_crown', profileId: 'cornice_dentil' },
  ],
  composition: {
    symmetryProbability: 1.0,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'entrance_stack',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: true,
    restrictStairwellOffsetToAlley: true,
    facadeRhythm: 'grouped_tripartite',
  },
  interior: {
    perimeterDepth: 5.2,
    corridorWidth: 2.2,
    dropCeiling: false,
    blindsProbability: 0.25,
    curtainProbability: 0.45,
    litRoomProbability: 0.85,
    interiorColumnSpacing: 5.2,
    lightFixtureSpacing: 3.2,
    warmLightColor: [1.0, 0.78, 0.44],
    coolLightColor: [0.95, 0.92, 0.84],
  },
  palette: {
    exteriorWall: [0.58, 0.27, 0.21], // Warm tapestry red-brick
    baseWall: [0.85, 0.81, 0.72], // Glazed cream terracotta lobby base
    trim: [0.91, 0.87, 0.77], // Cream terracotta pilasters & stepped crest
    roof: [0.27, 0.27, 0.29],
    metal: [0.24, 0.2, 0.14], // Aged theater bronze
    balconySlab: [0.78, 0.74, 0.66],
    deckSurface: [0.46, 0.44, 0.41],
    interiorWall: [0.9, 0.84, 0.72],
    interiorFloor: [0.48, 0.24, 0.22],
    interiorCeiling: [0.94, 0.9, 0.82],
    glassTint: [0.64, 0.72, 0.78],
  },
  paletteVariants: [
    {
      id: 'theater_cream_terracotta',
      name: '1920s Glazed Cream Terracotta & Bronze Theater',
      preferredTags: ['1920s', 'art_deco', 'terracotta', 'vintage', 'tall_blade'],
      materialCost: 0,
      palette: {
        exteriorWall: [0.87, 0.83, 0.73],
        baseWall: [0.76, 0.71, 0.62],
        trim: [0.94, 0.91, 0.83],
        roof: [0.27, 0.28, 0.3],
        metal: [0.26, 0.21, 0.14],
        balconySlab: [0.76, 0.72, 0.65],
        deckSurface: [0.46, 0.44, 0.41],
        interiorWall: [0.91, 0.86, 0.76],
        interiorFloor: [0.5, 0.22, 0.2],
        interiorCeiling: [0.94, 0.91, 0.84],
        glassTint: [0.64, 0.72, 0.78],
      },
    },
  ],
  subStyleFamilies: [
    {
      id: 'lyric_picture_palace',
      name: '1920s Lyric Picture Palace',
      tags: ['1920s', 'art_deco', 'vintage', 'tall_blade', 'stepped_parapet', 'commercial'],
    },
  ],
});

/**
 * 9. 1900s–1920s Beaux-Arts Limestone Civic Bank / Town Hall
 * Dignified 2–3 story dressed Indiana limestone corner landmark with fluted classical pilasters,
 * tall arched windows, dentil cornice, and a crowning clock belvedere cupola.
 */
export const CIVIC_1920S_COURTHOUSE_BANK: StyleGrammar = StyleGrammarSchema.parse({
  id: 'civic_1920s_courthouse_bank',
  name: '1920s Beaux-Arts Limestone Civic Bank',
  description:
    'Dignified early-20th-century dressed Indiana limestone First National Bank / Town Hall featuring a rusticated stone plinth, fluted classical pilasters, tall arched windows, dentil cornice, and a crowning clock belvedere cupola.',
  era: '1900s',
  eraRange: [1895, 1930],
  buildingTypes: ['commercial', 'mixed_use'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'flat_parapet',
    roofPitchDeg: 26,
    mansardLowerPitchDeg: 70,
    parapetHeight: 1.25,
    eaveOverhang: 0.38,
    defaultBalconyMode: 'none',
    balconyDepth: 1.3,
    loggiaDepth: 1.5,
    defaultSetbacks: [],
    raisedBaseHeight: 0.45,
    defaultArticulation: 'none',
    articulationDepth: 1.0,
    parapetStyle: 'stepped_center_tablet',
    baseCladdingMode: 'contrasting_base',
    cornerTrimMode: 'pilasters',
    awningSpanMode: 'none',
    tallBladeSign: false,
    rooftopProps: [
      {
        query: { category: 'rooftop_cupola', requiredTags: [], preferredTags: ['historical', 'italianate', 'edwardian', 'beaux_arts'] },
        count: 1,
        placement: 'center',
      },
      {
        query: { category: 'rooftop_chimney', requiredTags: [], preferredTags: ['historical'] },
        count: 2,
        placement: 'perimeter',
      },
    ],
  },
  zones: {
    base: {
      floorHeight: 4.9,
      wallThickness: 0.56,
      targetBayWidth: 3.6,
      bayPattern: ['storefront', 'entrance', 'storefront'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.55,
      openingHeight: 3.4,
      openingWidth: 2.45,
      minPierWidth: 0.72,
      doorQuery: {
        category: 'door',
        requiredTags: [],
        preferredTags: ['historical', 'beaux_arts', 'ornate'],
      },
    },
    shaft: {
      floorHeight: 3.85,
      wallThickness: 0.48,
      targetBayWidth: 3.0,
      bayPattern: ['window', 'window', 'window'],
      secondaryBayPattern: ['window', 'window'],
      sillHeight: 0.78,
      openingHeight: 2.35,
      openingWidth: 1.42,
      minPierWidth: 0.78,
      windowQuery: {
        category: 'window',
        requiredTags: [],
        preferredTags: ['historical', 'beaux_arts', 'arched', 'ornate'],
      },
    },
  },
  transitions: [
    { seam: 'ground_to_base', profileId: 'plinth_stepped' },
    { seam: 'base_to_shaft', profileId: 'belt_course_molded' },
    { seam: 'shaft_to_crown', profileId: 'cornice_dentil' },
  ],
  composition: {
    symmetryProbability: 1.0,
    asymmetryMotif: 'expressed_stair_tower',
    centerAxisMotif: 'entrance_stack',
    chamferCornerBehavior: 'single_hero',
    verticalBreakInterval: 0,
    pianoNobileEmphasis: true,
    restrictStairwellOffsetToAlley: true,
    facadeRhythm: 'punched_individual',
  },
  interior: {
    perimeterDepth: 5.4,
    corridorWidth: 2.4,
    dropCeiling: false,
    blindsProbability: 0.3,
    curtainProbability: 0.25,
    litRoomProbability: 0.72,
    interiorColumnSpacing: 5.5,
    lightFixtureSpacing: 3.4,
    warmLightColor: [1.0, 0.84, 0.58],
    coolLightColor: [0.92, 0.93, 0.95],
  },
  palette: {
    exteriorWall: [0.82, 0.79, 0.72], // Dressed Indiana cream limestone
    baseWall: [0.73, 0.7, 0.63], // Rusticated limestone plinth
    trim: [0.89, 0.86, 0.8], // Carved limestone pilasters & cornice
    roof: [0.27, 0.32, 0.3], // Patinated copper/slate roof cap
    metal: [0.24, 0.29, 0.25], // Aged bronze & verdigris cupola accents
    balconySlab: [0.76, 0.73, 0.67],
    deckSurface: [0.54, 0.52, 0.48],
    interiorWall: [0.93, 0.9, 0.84],
    interiorFloor: [0.58, 0.54, 0.48],
    interiorCeiling: [0.95, 0.94, 0.9],
    glassTint: [0.64, 0.73, 0.8],
  },
  paletteVariants: [
    {
      id: 'civic_indiana_limestone',
      name: 'Indiana Cream Limestone & Bronze Civic Bank',
      preferredTags: ['beaux_arts', 'ornate', 'clock', 'limestone'],
      materialCost: 0,
      palette: {
        exteriorWall: [0.82, 0.79, 0.72],
        baseWall: [0.73, 0.7, 0.63],
        trim: [0.89, 0.86, 0.8],
        roof: [0.27, 0.32, 0.3],
        metal: [0.24, 0.29, 0.25],
        balconySlab: [0.76, 0.73, 0.67],
        deckSurface: [0.54, 0.52, 0.48],
        interiorWall: [0.93, 0.9, 0.84],
        interiorFloor: [0.58, 0.54, 0.48],
        interiorCeiling: [0.95, 0.94, 0.9],
        glassTint: [0.64, 0.73, 0.8],
      },
    },
    {
      id: 'civic_sandstone_courthouse',
      name: 'Warm Sandstone & Patinated Copper Courthouse',
      preferredTags: ['beaux_arts', 'edwardian', 'ornate', 'sandstone'],
      materialCost: 0,
      palette: {
        exteriorWall: [0.76, 0.69, 0.59],
        baseWall: [0.66, 0.59, 0.5],
        trim: [0.85, 0.79, 0.7],
        roof: [0.25, 0.34, 0.3],
        metal: [0.22, 0.34, 0.29],
        balconySlab: [0.72, 0.66, 0.58],
        deckSurface: [0.5, 0.47, 0.43],
        interiorWall: [0.92, 0.89, 0.83],
        interiorFloor: [0.52, 0.46, 0.38],
        interiorCeiling: [0.95, 0.93, 0.89],
        glassTint: [0.65, 0.73, 0.79],
      },
    },
  ],
  subStyleFamilies: [
    {
      id: 'beaux_arts_civic_bank',
      name: 'Beaux-Arts Limestone Civic Landmark',
      tags: ['beaux_arts', 'ornate', 'clock', 'edwardian', 'commercial'],
    },
  ],
});

export const CORRIDOR_1900S_GRAMMARS: readonly StyleGrammar[] = [
  CORRIDOR_STEPPED_BLOCK,
  CORRIDOR_BUFF_COMMERCIAL,
  CORRIDOR_BRICK_LOFT,
  CORRIDOR_TRIPARTITE_INFILL,
  CORRIDOR_VICTORIAN_MANSARD,
  CORRIDOR_BRICK_TAXPAYER,
  CORRIDOR_ITALIANATE_ROW,
];

export interface CorridorSlotSpec {
  id: string;
  label: string;
  /** World X center along the street frontage (packed edge-to-edge on urban corridors, or spaced with grass yards on suburban streets!). */
  offsetX: number;
  /** World Z offset so front street facades align (or subtly recess by 0.55-0.90m!) along the sidewalk line. */
  offsetZ: number;
  /** Subtle street-line front setback in meters (0 if flush on sidewalk, ~0.55-0.90m if recessed between forward neighbors). */
  frontSetback: number;
  /** True when this slot is a detached single-family suburban lot with grass yards, driveway & walkway. */
  isSuburbanDetached?: boolean;
  /** Total residential lot width including side yards (when detached). */
  lotWidth?: number;
  width: number;
  depth: number;
  grammar: StyleGrammar;
  program: BuildingProgram;
}

/**
 * Compute subtle neighbor-aware front sidewalk setbacks (~0.55-0.90m / ~2-3 ft):
 * - A building may ONLY step back if neither of its immediate neighbors is set back.
 * - Produces authentic historic Main Street micro-jogs framed by exposed brick party-wall cheeks.
 */
export function resolveCorridorFrontSetbacks(count: number, rng: SeededRandom): number[] {
  const setbacks = new Array<number>(count).fill(0);
  if (count < 3) return setbacks;

  let hasAnySetback = false;
  for (let i = 0; i < count; i++) {
    // Never recess two adjacent buildings!
    if (i > 0 && setbacks[i - 1] > 0) continue;
    const isEndcap = i === 0 || i === count - 1;
    const prob = isEndcap ? 0.22 : 0.36;
    if (rng.chance(prob)) {
      setbacks[i] = Number(rng.range(0.55, 0.9).toFixed(2));
      hasAnySetback = true;
    }
  }

  // On blocks of 4+ buildings, guarantee at least 1 subtle recessed building for street-wall realism
  if (count >= 4 && !hasAnySetback) {
    const pickIdx = rng.int(1, count - 2);
    setbacks[pickIdx] = Number(rng.range(0.6, 0.88).toFixed(2));
  }

  return setbacks;
}

/**
 * Generate a complete stitched 6-building 1900s American Main Street Commercial Corridor block
 * with aligned front sidewalk facades, shared mid-block blank brick party walls, varied heights
 * (2–5 stories), varied lot widths (6.5–15m), and authentic architectural archetype diversity.
 */
export function generateCorridorBlockSpecs(seed: number): CorridorSlotSpec[] {
  const rng = new SeededRandom(seed);
  const isSignatureSeed = seed === 1908;

  interface ArchetypeSlotTemplate {
    grammar: StyleGrammar;
    minW: number;
    maxW: number;
    minD: number;
    maxD: number;
    minFloors: number;
    maxFloors: number;
    wealth: number;
  }

  const signatureOrder: ArchetypeSlotTemplate[] = [
    { grammar: CORRIDOR_STEPPED_BLOCK, minW: 13.5, maxW: 15.0, minD: 16.5, maxD: 18.0, minFloors: 5, maxFloors: 5, wealth: 0.62 },
    { grammar: CORRIDOR_BUFF_COMMERCIAL, minW: 11.5, maxW: 13.0, minD: 15.5, maxD: 17.0, minFloors: 3, maxFloors: 4, wealth: 0.56 },
    { grammar: CORRIDOR_BRICK_LOFT, minW: 11.5, maxW: 13.0, minD: 16.5, maxD: 18.0, minFloors: 4, maxFloors: 5, wealth: 0.68 },
    { grammar: CORRIDOR_TRIPARTITE_INFILL, minW: 6.4, maxW: 7.4, minD: 14.5, maxD: 16.0, minFloors: 2, maxFloors: 2, wealth: 0.58 },
    { grammar: CORRIDOR_VICTORIAN_MANSARD, minW: 7.2, maxW: 8.2, minD: 15.0, maxD: 16.5, minFloors: 3, maxFloors: 3, wealth: 0.64 },
    { grammar: CORRIDOR_BRICK_TAXPAYER, minW: 9.2, maxW: 10.6, minD: 15.0, maxD: 16.5, minFloors: 2, maxFloors: 2, wealth: 0.42 },
  ];

  // For non-signature seeds, shuffle middle infill archetypes & vary widths/heights while keeping taller anchors!
  const slotsTemplate: ArchetypeSlotTemplate[] = isSignatureSeed
    ? signatureOrder
    : (() => {
        const pool = [...signatureOrder];
        for (let i = pool.length - 1; i > 0; i--) {
          const j = rng.int(0, i);
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        return pool;
      })();

  const resolved = slotsTemplate.map((tpl, idx) => {
    const width = isSignatureSeed
      ? Number(((tpl.minW + tpl.maxW) * 0.5).toFixed(2))
      : Number(rng.range(tpl.minW, tpl.maxW).toFixed(2));
    const depth = isSignatureSeed
      ? Number(((tpl.minD + tpl.maxD) * 0.5).toFixed(2))
      : Number(rng.range(tpl.minD, tpl.maxD).toFixed(2));
    const totalFloors = isSignatureSeed
      ? tpl.minFloors
      : rng.int(tpl.minFloors, tpl.maxFloors);
    const wealth = isSignatureSeed
      ? tpl.wealth
      : Number(Math.max(0.25, Math.min(0.88, tpl.wealth + rng.range(-0.15, 0.15))).toFixed(2));
    return { tpl, idx, width, depth, totalFloors, wealth };
  });

  const totalWidth = resolved.reduce((acc, s) => acc + s.width, 0);
  const frontLineZ = 9.0; // Shared sidewalk frontage line!
  const frontSetbacks = resolveCorridorFrontSetbacks(resolved.length, rng);
  let cursorX = -totalWidth * 0.5;

  return resolved.map((s, idx) => {
    const offsetX = cursorX + s.width * 0.5;
    cursorX += s.width;
    const frontSetback = frontSetbacks[idx] ?? 0;
    const offsetZ = frontLineZ - frontSetback - s.depth * 0.5;

    const partyMode =
      idx === 0
        ? ('right' as const)
        : idx === resolved.length - 1
          ? ('left' as const)
          : ('both' as const);

    const footprint = createFootprintPreset('rectangle', {
      width: s.width,
      depth: s.depth,
      midBlockPartyWalls: partyMode,
    });

    const program: BuildingProgram = {
      id: `corridor_${idx}_${s.tpl.grammar.id}`,
      seed: seed + idx * 137,
      footprint,
      occupancy: 'commercial',
      totalFloors: s.totalFloors,
      era: s.tpl.grammar.era,
      wealth: s.wealth,
      age: 0.35,
      generateInteriors: true,
      articulationMode: 'none',
      setbackTiers: 0,
      symmetryOverride: 'symmetric',
    };

    return {
      id: program.id,
      label: s.tpl.grammar.name,
      offsetX,
      offsetZ,
      frontSetback,
      width: s.width,
      depth: s.depth,
      grammar: s.tpl.grammar,
      program,
    };
  });
}
