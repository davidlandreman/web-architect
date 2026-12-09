import { describe, expect, it } from 'vitest';
import {
  SeededRandom,
  articulateFootprintPolygon,
  compileBuilding,
  createFootprintPreset,
  isChamferCornerEdgeXZ,
  offsetPolygonXZ,
  pointInPolygonWithHoles,
  polygonArea,
  resolveBuildingComposition,
  resolveEdgeBayLayout,
  signedAreaXZ,
  solveBuildingMassing,
  solveFloorplan,
  solvePolygonRoof,
  triangulatePolygonXZ,
  validateBlueprint,
  validateCompiledBuilding,
  type AsymmetryMotif,
  type BuildingProgram,
  type FacadeArticulationMode,
  type FootprintPresetShape,
  type RoofType,
  type StyleGrammar,
} from '../src/index.js';

const TEST_GRAMMAR: StyleGrammar = {
  id: 'test_historical',
  name: 'Test 1900s Brick',
  description: 'Unit test style grammar',
  era: '1900s',
  eraRange: [1885, 1930],
  buildingTypes: ['mixed_use', 'residential', 'commercial'],
  wallSystem: 'punched_masonry',
  massing: {
    defaultRoofType: 'flat_parapet',
    roofPitchDeg: 35,
    mansardLowerPitchDeg: 72,
    parapetHeight: 1.0,
    eaveOverhang: 0.4,
    defaultBalconyMode: 'mixed',
    balconyDepth: 1.4,
    loggiaDepth: 1.6,
    defaultSetbacks: [{ startFloor: 4, mode: 'uniform', depth: 2.2, rooftopDeck: true }],
    raisedBaseHeight: 0.4,
    defaultArticulation: 'none',
    articulationDepth: 1.45,
    rooftopProps: [],
  },
  zones: {
    base: {
      floorHeight: 4.4,
      wallThickness: 0.48,
      targetBayWidth: 3.6,
      bayPattern: ['storefront', 'storefront'],
      sillHeight: 0.45,
      openingHeight: 3.1,
      openingWidth: 2.7,
      minPierWidth: 0.5,
    },
    shaft: {
      floorHeight: 3.3,
      wallThickness: 0.42,
      targetBayWidth: 3.0,
      bayPattern: ['window', 'balcony', 'window'],
      sillHeight: 0.85,
      openingHeight: 1.9,
      openingWidth: 1.35,
      minPierWidth: 0.55,
    },
    crown: {
      floorHeight: 3.4,
      wallThickness: 0.42,
      targetBayWidth: 3.0,
      bayPattern: ['window', 'bay_window', 'window'],
      sillHeight: 0.85,
      openingHeight: 1.95,
      openingWidth: 1.35,
      minPierWidth: 0.55,
    },
  },
  transitions: [
    { seam: 'ground_to_base', profileId: 'plinth_stepped' },
    { seam: 'base_to_shaft', profileId: 'belt_course_molded' },
    { seam: 'roof_perimeter', profileId: 'cornice_dentil' },
    { seam: 'corner_convex', profileId: 'quoin_column' },
  ],
  composition: {
    symmetryProbability: 0.9,
    asymmetryMotif: 'staggered_checkerboard',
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
    blindsProbability: 0.6,
    curtainProbability: 0.25,
    litRoomProbability: 0.6,
    interiorColumnSpacing: 5.5,
    lightFixtureSpacing: 3.4,
    warmLightColor: [1.0, 0.82, 0.56],
    coolLightColor: [0.85, 0.92, 1.0],
  },
  palette: {
    exteriorWall: [0.58, 0.29, 0.23],
    baseWall: [0.74, 0.71, 0.65],
    trim: [0.82, 0.79, 0.72],
    roof: [0.24, 0.26, 0.29],
    metal: [0.16, 0.17, 0.19],
    balconySlab: [0.68, 0.66, 0.62],
    deckSurface: [0.54, 0.42, 0.31],
    interiorWall: [0.86, 0.84, 0.79],
    interiorFloor: [0.56, 0.45, 0.34],
    interiorCeiling: [0.9, 0.89, 0.86],
    glassTint: [0.72, 0.84, 0.92],
  },
  paletteVariants: [],
  subStyleFamilies: [],
};

describe('@web-architect/core', () => {
  it('generates and triangulates all non-rectangular footprint presets with canonical winding', () => {
    const shapes: FootprintPresetShape[] = [
      'rectangle',
      'l_shape',
      'u_courtyard',
      't_shape',
      'chamfered_corner',
      'dual_chamfer',
      'courtyard_block',
    ];

    for (const shape of shapes) {
      const fp = createFootprintPreset(shape, { width: 24, depth: 18 });
      expect(signedAreaXZ(fp.outer)).toBeLessThan(0);
      expect(fp.edgeExposures.length).toBe(fp.outer.length);

      const inset = offsetPolygonXZ(fp.outer, 0.45);
      expect(inset).not.toBeNull();
      expect(polygonArea(inset!)).toBeLessThan(polygonArea(fp.outer));

      const tri = triangulatePolygonXZ(fp.outer, fp.holes ?? []);
      expect(tri.indices.length).toBeGreaterThanOrEqual(6);
      expect(tri.indices.length % 3).toBe(0);
    }
  });

  it('solves all 5 roof types cleanly across all 6 footprint shapes with zero roof faces crossing concave notches', () => {
    const roofTypes: RoofType[] = ['flat_parapet', 'rooftop_deck', 'hip', 'gable', 'mansard'];
    const shapes: FootprintPresetShape[] = [
      'rectangle',
      'l_shape',
      'u_courtyard',
      't_shape',
      'chamfered_corner',
      'dual_chamfer',
      'courtyard_block',
    ];

    for (const shape of shapes) {
      const fp = createFootprintPreset(shape, { width: 24, depth: 18 });
      // Slightly generous eave envelope for point-in-polygon containment verification
      const eaveOuter = offsetPolygonXZ(fp.outer, -0.55) ?? fp.outer;
      const eaveHoles = (fp.holes ?? []).map((h) => offsetPolygonXZ(h, -0.5) ?? h);

      for (const roofType of roofTypes) {
        const res = solvePolygonRoof(fp.outer, fp.holes ?? [], {
          roofType,
          baseY: 16,
          pitchDeg: 34,
          mansardLowerPitchDeg: 72,
          parapetHeight: 1.0,
          eaveOverhang: 0.4,
          wallThickness: 0.42,
          edgeExposures: fp.edgeExposures,
        });
        expect(res.peakY, `${shape}/${roofType}`).toBeGreaterThan(16.2);
        expect(res.peakY - 16, `${shape}/${roofType} roof height cap`).toBeLessThanOrEqual(3.35);
        expect(res.roofBuilder.triangleCount, `${shape}/${roofType}`).toBeGreaterThan(0);

        if (roofType === 'hip' || roofType === 'gable') {
          const mesh = res.roofBuilder.build();
          for (let i = 0; i < mesh.indices.length; i += 3) {
            const i0 = mesh.indices[i] * 3;
            const i1 = mesh.indices[i + 1] * 3;
            const i2 = mesh.indices[i + 2] * 3;
            const cy = (mesh.positions[i0 + 1] + mesh.positions[i1 + 1] + mesh.positions[i2 + 1]) / 3;
            // Check every elevated roof slope triangle strictly lies inside the eave footprint!
            if (cy > 16.05) {
              const cx = (mesh.positions[i0] + mesh.positions[i1] + mesh.positions[i2]) / 3;
              const cz = (mesh.positions[i0 + 2] + mesh.positions[i1 + 2] + mesh.positions[i2 + 2]) / 3;
              expect(
                pointInPolygonWithHoles([cx, cz], eaveOuter, eaveHoles),
                `${shape}/${roofType} escaped roof triangle centroid (${cx.toFixed(2)}, ${cz.toFixed(2)})`
              ).toBe(true);
            }
          }
        }
        if (roofType === 'mansard') {
          expect(res.dormerSockets.length).toBeGreaterThan(0);
        }
        if (roofType === 'rooftop_deck') {
          expect(res.deckBuilder.triangleCount).toBeGreaterThan(0);
          expect(res.metalBuilder.triangleCount).toBeGreaterThan(0);
        }
      }
    }
  });

  it('compiles deterministic buildings with setback terraces, balconies, and real interiors', () => {
    const program: BuildingProgram = {
      id: 'test_bldg',
      seed: 9001,
      footprint: createFootprintPreset('l_shape', { width: 24, depth: 18 }),
      occupancy: 'mixed_use',
      totalFloors: 6,
      era: '1900s',
      wealth: 0.75,
      age: 0.25,
      generateInteriors: true,
    };

    const report = validateBlueprint(program, TEST_GRAMMAR);
    expect(report.valid).toBe(true);

    const a = compileBuilding(program, TEST_GRAMMAR, []);
    const b = compileBuilding(program, TEST_GRAMMAR, []);

    const compiledReport = validateCompiledBuilding(a);
    expect(compiledReport.valid).toBe(true);
    expect(a.stats.shellTriangles).toBeGreaterThan(500);
    expect(a.stats.glassTriangles).toBeGreaterThan(20);
    expect(a.stats.roomCount).toBeGreaterThan(10);
    expect(a.stats.balconyCount).toBeGreaterThan(0);
    expect(a.stats.terraceCount).toBe(1);
    expect(a.lights.length).toBeGreaterThan(10);

    // Ensure top-floor ceiling never shares a coplanar Y elevation with the roof slab (no Z-fighting!)
    const ceilingShell = a.shells.find((s) => s.key === 'ceiling')!;
    const roofShell = a.shells.find((s) => s.key === 'roof')!;
    let maxCeilingY = -Infinity;
    for (let i = 1; i < ceilingShell.mesh.positions.length; i += 3) {
      if (ceilingShell.mesh.positions[i] > maxCeilingY) maxCeilingY = ceilingShell.mesh.positions[i];
    }
    let minRoofY = Infinity;
    for (let i = 1; i < roofShell.mesh.positions.length; i += 3) {
      if (roofShell.mesh.positions[i] < minRoofY) minRoofY = roofShell.mesh.positions[i];
    }
    expect(minRoofY - maxCeilingY).toBeGreaterThan(0.01);

    // Bit-for-bit deterministic output for identical seed
    expect(a.stats).toEqual(b.stats);
    expect(a.shells.length).toBe(b.shells.length);
    expect(Array.from(a.shells[0].mesh.positions.slice(0, 30))).toEqual(
      Array.from(b.shells[0].mesh.positions.slice(0, 30))
    );
  });

  it('reports actionable architectural errors for invalid LLM-authored grammars', () => {
    const badGrammar: StyleGrammar = {
      ...TEST_GRAMMAR,
      zones: {
        ...TEST_GRAMMAR.zones,
        shaft: {
          ...TEST_GRAMMAR.zones.shaft,
          floorHeight: 2.6,
          sillHeight: 1.0,
          openingHeight: 2.2, // Exceeds floorHeight!
        },
      },
    };
    const program: BuildingProgram = {
      id: 'bad_test',
      seed: 1,
      footprint: createFootprintPreset('rectangle'),
      occupancy: 'residential',
      totalFloors: 3,
      era: '1900s',
      wealth: 0.5,
      age: 0.2,
      generateInteriors: true,
    };
    const report = validateBlueprint(program, badGrammar);
    expect(report.valid).toBe(false);
    expect(report.issues.some((i) => i.code === 'OPENING_EXCEEDS_FLOOR_HEIGHT')).toBe(true);
  });

  it('produces exact bilateral palindrome symmetry across N=1..10 bays and honors symmetryProbability', () => {
    const symComp = resolveBuildingComposition(TEST_GRAMMAR.composition, new SeededRandom(1), 'symmetric');
    expect(symComp.isSymmetric).toBe(true);

    for (let n = 1; n <= 10; n++) {
      for (const zone of ['shaft', 'crown'] as const) {
        const zRule = zone === 'crown' ? TEST_GRAMMAR.zones.crown! : TEST_GRAMMAR.zones.shaft;
        const slots = resolveEdgeBayLayout({
          bayCount: n,
          floorIndex: zone === 'crown' ? 5 : 2,
          totalFloors: 6,
          zone,
          exposure: 'street_primary',
          zoneRule: zRule,
          balconyMode: 'cantilevered',
          composition: symComp,
          wallSystem: 'punched_masonry',
          isChamferCornerEdge: n <= 2,
          isPrimaryEntranceEdge: true,
          isStairTowerEdge: false,
        });
        expect(slots).toHaveLength(n);
        for (let i = 0; i < n; i++) {
          expect(slots[i].bayType, `N=${n} zone=${zone} idx=${i}`).toBe(slots[n - 1 - i].bayType);
        }
      }
    }

    // Verify chamfer corner detection on chamfered_corner & dual_chamfer lots
    const chamferFp = createFootprintPreset('chamfered_corner', { width: 24, depth: 18 });
    const chamferEdges = chamferFp.outer.map((_, idx) => isChamferCornerEdgeXZ(chamferFp.outer, idx));
    expect(chamferEdges.filter(Boolean)).toHaveLength(1);

    const dualChamferFp = createFootprintPreset('dual_chamfer', { width: 24, depth: 18 });
    const dualChamferEdges = dualChamferFp.outer.map((_, idx) =>
      isChamferCornerEdgeXZ(dualChamferFp.outer, idx)
    );
    expect(dualChamferEdges.filter(Boolean)).toHaveLength(2);
    // Flat dual_chamfer places primary entrance on the central front wall (edge index 2), not a side chamfer
    const flatDual = articulateFootprintPolygon(dualChamferFp, 'none', 1.45, new SeededRandom(1));
    expect(flatDual.primaryEntranceEdgeIndex).toBe(2);
    // Articulated dual_chamfer + center_outset splits the central front wall cleanly between both chamfers!
    const outsetDual = articulateFootprintPolygon(
      dualChamferFp,
      'center_outset',
      1.45,
      new SeededRandom(1)
    );
    expect(outsetDual.appliedMode).toBe('center_outset');
    expect(outsetDual.footprint.outer).toHaveLength(10);
    expect(outsetDual.edgeRoles[outsetDual.primaryEntranceEdgeIndex]).toBe('center_focal');

    // Verify probability roll respects high vs low symmetryProbability
    let symCountHigh = 0;
    let symCountLow = 0;
    for (let s = 1; s <= 100; s++) {
      if (resolveBuildingComposition({ ...TEST_GRAMMAR.composition, symmetryProbability: 0.9 }, new SeededRandom(s)).isSymmetric) {
        symCountHigh++;
      }
      if (resolveBuildingComposition({ ...TEST_GRAMMAR.composition, symmetryProbability: 0.2 }, new SeededRandom(s)).isSymmetric) {
        symCountLow++;
      }
    }
    expect(symCountHigh).toBeGreaterThan(75);
    expect(symCountLow).toBeLessThan(35);

    // Verify all 4 intentional asymmetry motifs compile cleanly
    const motifs: AsymmetryMotif[] = [
      'staggered_checkerboard',
      'golden_ratio_split',
      'clustered_ribbons',
      'expressed_stair_tower',
    ];
    for (const motif of motifs) {
      const asymComp = resolveBuildingComposition(
        TEST_GRAMMAR.composition,
        new SeededRandom(42),
        'asymmetric',
        motif
      );
      expect(asymComp.isSymmetric).toBe(false);
      const slots = resolveEdgeBayLayout({
        bayCount: 7,
        floorIndex: 2,
        totalFloors: 6,
        zone: 'shaft',
        exposure: 'street_primary',
        zoneRule: TEST_GRAMMAR.zones.shaft,
        balconyMode: 'cantilevered',
        composition: asymComp,
        wallSystem: 'punched_masonry',
        isChamferCornerEdge: false,
        isPrimaryEntranceEdge: true,
        isStairTowerEdge: true,
      });
      expect(slots).toHaveLength(7);
    }
  });

  it('articulates wide street walls with stepped insets/outsets, single centered door, 2-bay focal upper floors, and clean roofs', () => {
    const rectFp = createFootprintPreset('rectangle', { width: 24, depth: 18 });
    const modes: Array<Exclude<FacadeArticulationMode, 'auto' | 'none'>> = [
      'center_inset',
      'center_outset',
      'flanking_pavilions',
    ];

    for (const mode of modes) {
      const art = articulateFootprintPolygon(rectFp, mode, 1.45, new SeededRandom(77));
      expect(art.appliedMode).toBe(mode);
      expect(art.footprint.outer).toHaveLength(8);
      expect(art.edgeRoles.filter((r) => r === 'center_focal')).toHaveLength(1);
      expect(art.edgeRoles.filter((r) => r === 'cheek')).toHaveLength(2);
      expect(art.edgeRoles.filter((r) => r === 'wing')).toHaveLength(2);
      expect(art.edgeRoles[art.primaryEntranceEdgeIndex]).toBe('center_focal');

      const program: BuildingProgram = {
        id: `art_${mode}`,
        seed: 2026,
        footprint: rectFp,
        occupancy: 'mixed_use',
        totalFloors: 6,
        era: '1900s',
        wealth: 0.78,
        age: 0.25,
        generateInteriors: true,
        articulationMode: mode,
        symmetryOverride: 'symmetric',
      };

      const massing = solveBuildingMassing(program, TEST_GRAMMAR, new SeededRandom(2026));
      expect(massing.appliedArticulation).toBe(mode);
      expect(massing.terraces.length).toBeGreaterThan(0);

      // Verify ground floor & upper floor bay counts and roles
      const baseFloor = massing.floors[0];
      const baseFp = solveFloorplan(
        baseFloor,
        program,
        TEST_GRAMMAR,
        TEST_GRAMMAR.zones.base.wallThickness,
        TEST_GRAMMAR.zones.base.targetBayWidth,
        new SeededRandom(100)
      );
      const shaftFloor = massing.floors[2];
      const shaftFp = solveFloorplan(
        shaftFloor,
        program,
        TEST_GRAMMAR,
        TEST_GRAMMAR.zones.shaft.wallThickness,
        TEST_GRAMMAR.zones.shaft.targetBayWidth,
        new SeededRandom(101)
      );

      const symComp = resolveBuildingComposition(
        TEST_GRAMMAR.composition,
        new SeededRandom(1),
        'symmetric'
      );

      let groundEntranceCount = 0;
      for (let eIdx = 0; eIdx < baseFloor.outer.length; eIdx++) {
        const role = baseFloor.edgeRoles[eIdx];
        if (role === 'cheek') {
          expect(baseFp.baysByEdge[eIdx]).toHaveLength(0);
          expect(shaftFp.baysByEdge[eIdx]).toHaveLength(0);
          continue;
        }
        const baseBays = baseFp.baysByEdge[eIdx];
        const baseDecisions = resolveEdgeBayLayout({
          bayCount: baseBays.length,
          floorIndex: 0,
          totalFloors: 6,
          zone: 'base',
          exposure: baseFloor.edgeExposures[eIdx],
          zoneRule: TEST_GRAMMAR.zones.base,
          balconyMode: 'cantilevered',
          composition: symComp,
          wallSystem: 'punched_masonry',
          isChamferCornerEdge: false,
          isPrimaryEntranceEdge: eIdx === baseFloor.primaryEntranceEdgeIndex,
          isStairTowerEdge: false,
          edgeRole: role,
        });
        groundEntranceCount += baseDecisions.filter((d) => d.bayType === 'entrance').length;

        if (role === 'center_focal') {
          // Ground floor focal inset/outset has centered entrance flanked by windows (not storefronts!)
          expect(baseDecisions[Math.floor(baseDecisions.length / 2)].bayType).toBe('entrance');
          expect(baseDecisions.every((d) => d.bayType !== 'storefront')).toBe(true);
          if (mode === 'center_inset' || mode === 'center_outset') {
            expect(baseBays).toHaveLength(3);
            expect(shaftFp.baysByEdge[eIdx]).toHaveLength(2);
          }
        }
      }
      expect(groundEntranceCount).toBe(1);

      // Verify full compilation + pitched roof containment & height bounds on articulated footprints
      for (const roofType of ['flat_parapet', 'hip', 'gable', 'mansard'] as const) {
        const compiled = compileBuilding({ ...program, roofType }, TEST_GRAMMAR, []);
        expect(compiled.stats.appliedArticulation).toBe(mode);
        const report = validateCompiledBuilding(compiled);
        expect(report.valid, `${mode} ${roofType}: ${JSON.stringify(report.issues)}`).toBe(true);
        const topF = compiled.floors[compiled.floors.length - 1];
        const topWallY = topF.elevation + topF.height;
        expect(compiled.bounds.max[1] - topWallY).toBeLessThanOrEqual(3.5);
      }
    }
  });

  it('drops overly narrow articulated outsets on setback floors, forbids balconies on deck floors, and never squashes windows', () => {
    const rectFp = createFootprintPreset('rectangle', { width: 24, depth: 18 });
    const program: BuildingProgram = {
      id: 'setback_outset_guard',
      seed: 2042,
      footprint: rectFp,
      occupancy: 'mixed_use',
      totalFloors: 6,
      era: '1900s',
      wealth: 0.8,
      age: 0.2,
      balconyMode: 'cantilevered',
      articulationMode: 'center_outset',
      setbacks: [{ startFloor: 4, mode: 'uniform', depth: 2.3, rooftopDeck: true }],
      generateInteriors: true,
      symmetryOverride: 'symmetric',
    };

    const massing = solveBuildingMassing(program, TEST_GRAMMAR, new SeededRandom(2042));
    // Lower podium keeps the 8-vertex center_outset pavilion
    expect(massing.floors[0].outer).toHaveLength(8);
    expect(massing.floors[3].outer).toHaveLength(8);
    // Upper setback floor drops the skinny (<4.4m) outset stub cleanly to a 4-vertex rectangle!
    expect(massing.floors[4].isSetbackStart).toBe(true);
    expect(massing.floors[4].outer).toHaveLength(4);
    expect(massing.floors[4].edgeRoles.every((r) => r === 'standard')).toBe(true);

    // Provide minimal mock window + balcony railing assets to verify zero balconies on deck floor & no smashed windows
    const mockAssets = [
      {
        id: 'mock_win',
        name: 'Mock Window',
        category: 'window' as const,
        tags: ['historical', 'double_hung'],
        buildingTypes: ['mixed_use' as const, 'residential' as const, 'commercial' as const],
        source: { type: 'procedural' as const, generatorId: 'mock_win', params: {} },
        bounds: { width: 1.35, height: 1.9, depth: 0.35 },
        embedDepth: 0.2,
        protrusionDepth: 0.15,
        sockets: [],
        roughness: 0.7,
        metalness: 0,
      },
      {
        id: 'mock_rail',
        name: 'Mock Balcony Railing',
        category: 'balcony_railing' as const,
        tags: ['historical', 'wrought_iron'],
        buildingTypes: ['mixed_use' as const, 'residential' as const, 'commercial' as const],
        source: { type: 'procedural' as const, generatorId: 'mock_rail', params: {} },
        bounds: { width: 1.6, height: 1.05, depth: 0.12 },
        embedDepth: 0,
        protrusionDepth: 0.12,
        sockets: [],
        roughness: 0.4,
        metalness: 0.8,
      },
    ];

    const compiled = compileBuilding(program, TEST_GRAMMAR, mockAssets);
    // Zero balcony railings on the setback terrace deck floor (floor 4)!
    const deckFloorBalconies = compiled.instances.filter(
      (inst) => inst.meta.floor === 4 && inst.meta.role === 'balcony_railing'
    );
    expect(deckFloorBalconies).toHaveLength(0);

    // Lower non-deck shaft floors still get balconies normally
    const shaftBalconies = compiled.instances.filter(
      (inst) => inst.meta.floor === 2 && inst.meta.role === 'balcony_railing'
    );
    expect(shaftBalconies.length).toBeGreaterThan(0);

    // Verify no window instance is horizontally squashed (column 0 vector length = scaleX >= 0.72)
    const winInstances = compiled.instances.filter(
      (inst) => inst.meta.role === 'window' || inst.meta.role === 'hero_window'
    );
    expect(winInstances.length).toBeGreaterThan(20);
    for (const inst of winInstances) {
      const m = inst.matrix;
      const sx = Math.hypot(m[0], m[1], m[2]);
      expect(sx).toBeGreaterThanOrEqual(0.72);
    }
  });

  it('automatically generates multiple stepped setback terraces on taller buildings and larger footprints', () => {
    // 1. Tall 12-story building on a Grand 30x22m dual-chamfer lot in 'auto' mode -> 3 stepped terraces!
    const grandFp = createFootprintPreset('dual_chamfer', { width: 30, depth: 22 });
    const tallProgram: BuildingProgram = {
      id: 'ziggurat_12f',
      seed: 1929,
      footprint: grandFp,
      occupancy: 'mixed_use',
      totalFloors: 12,
      era: '1900s',
      wealth: 0.85,
      age: 0.2,
      articulationMode: 'center_outset',
      setbackTiers: 'auto',
      generateInteriors: true,
    };

    const tallCompiled = compileBuilding(tallProgram, TEST_GRAMMAR, []);
    expect(tallCompiled.terraces.length).toBe(3);
    expect(tallCompiled.stats.terraceCount).toBe(3);
    // Each successive terrace sits at a strictly higher elevation and shrinks footprint area cleanly
    expect(tallCompiled.terraces[1].elevation).toBeGreaterThan(tallCompiled.terraces[0].elevation);
    expect(tallCompiled.terraces[2].elevation).toBeGreaterThan(tallCompiled.terraces[1].elevation);
    expect(polygonArea(tallCompiled.terraces[1].outer)).toBeLessThan(
      polygonArea(tallCompiled.terraces[0].outer)
    );
    expect(polygonArea(tallCompiled.terraces[2].outer)).toBeLessThan(
      polygonArea(tallCompiled.terraces[1].outer)
    );
    const tallReport = validateCompiledBuilding(tallCompiled);
    expect(tallReport.valid, JSON.stringify(tallReport.issues)).toBe(true);

    // 2. Large footprint (30x22m = 660 m^2) even at 6 stories automatically steps into 2 terraces
    const wideProgram: BuildingProgram = {
      id: 'wide_6f',
      seed: 1914,
      footprint: createFootprintPreset('rectangle', { width: 30, depth: 22 }),
      occupancy: 'mixed_use',
      totalFloors: 6,
      era: '1900s',
      wealth: 0.75,
      age: 0.2,
      setbackTiers: 'auto',
      generateInteriors: true,
    };
    const wideCompiled = compileBuilding(wideProgram, TEST_GRAMMAR, []);
    expect(wideCompiled.terraces.length).toBe(2);
    expect(validateCompiledBuilding(wideCompiled).valid).toBe(true);

    // 3. Explicit setbackTiers: 0 disables all terraces
    const flatCompiled = compileBuilding({ ...tallProgram, setbackTiers: 0 }, TEST_GRAMMAR, []);
    expect(flatCompiled.terraces.length).toBe(0);
  });

  it('keeps all interior partitions, stair cores, and ceilings strictly inside non-convex footprints on setback floors', () => {
    const concaveShapes: FootprintPresetShape[] = [
      't_shape',
      'l_shape',
      'u_courtyard',
      'courtyard_block',
    ];
    for (const shape of concaveShapes) {
      const compiled = compileBuilding(
        {
          id: `interior_clip_${shape}`,
          seed: 88840,
          footprint: createFootprintPreset(shape, { width: 24, depth: 18 }),
          occupancy: 'mixed_use',
          totalFloors: 6,
          era: '1900s',
          wealth: 0.45,
          age: 0.25,
          articulationMode: 'flanking_pavilions',
          setbackTiers: 2,
          balconyMode: 'mixed',
          generateInteriors: true,
        },
        TEST_GRAMMAR,
        []
      );

      for (const s of compiled.shells) {
        if (!['interior_wall', 'stair_core', 'ceiling', 'floor_slab'].includes(s.role)) continue;
        const pos = s.mesh.positions;
        let outsideCount = 0;
        for (let i = 0; i < pos.length; i += 3) {
          const x = pos[i];
          const y = pos[i + 1];
          const z = pos[i + 2];
          const fl =
            compiled.floors.find((f) => y >= f.elevation - 0.05 && y <= f.elevation + f.height + 0.05) ??
            compiled.floors[compiled.floors.length - 1];
          const env = offsetPolygonXZ(fl.outer, -0.02) ?? fl.outer;
          if (!pointInPolygonWithHoles([x, z], env, fl.holes)) outsideCount++;
        }
        expect(outsideCount, `${shape} shell ${s.key} poked outside footprint`).toBe(0);
      }
    }
  });
});
