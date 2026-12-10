import { describe, expect, it } from 'vitest';
import {
  compileBuilding,
  validateBlueprint,
  validateCompiledBuilding,
} from '@web-architect/core';
import {
  DEMO_PRESETS,
  createDefaultCatalogRegistry,
  exportRawMeshToGlb,
  generateCorridorBlockSpecs,
  generateCustomCorridorSpecs,
  loadGlbRawMesh,
} from '../src/index.js';

describe('@web-architect/catalog', () => {
  it('generates all 239 hyper-detailed procedural catalog micro-meshes with valid geometry & normals', async () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();
    expect(manifests.length).toBeGreaterThanOrEqual(239);

    let totalCatalogTris = 0;
    let badPositions = 0;
    let badNormals = 0;
    for (const m of manifests) {
      const mesh = await registry.loadMesh(m.id);
      const triCount = mesh.indices.length / 3;
      expect(triCount, `Asset ${m.id} should have crisp micro-detail`).toBeGreaterThanOrEqual(60);
      totalCatalogTris += triCount;

      for (let i = 0; i < mesh.positions.length; i++) {
        if (!Number.isFinite(mesh.positions[i])) badPositions++;
      }
      for (let i = 0; i < mesh.normals.length; i += 3) {
        const len = Math.hypot(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]);
        if (!Number.isFinite(len) || len <= 0.9) badNormals++;
      }
    }

    expect(badPositions).toBe(0);
    expect(badNormals).toBe(0);
    expect(totalCatalogTris).toBeGreaterThan(150_000);
  }, 15_000);

  it('round-trips a catalog mesh through binary .glb export and @gltf-transform/core ingestion', async () => {
    const registry = createDefaultCatalogRegistry();
    const src = await registry.loadMesh('win_hist_double_hung');
    const glbBytes = await exportRawMeshToGlb(src, 'win_hist_double_hung');
    expect(glbBytes.byteLength).toBeGreaterThan(1000);

    const reloaded = await loadGlbRawMesh(glbBytes, { groundPivot: true });
    expect(reloaded.indices.length).toBe(src.indices.length);
    expect(reloaded.positions.length).toBe(src.positions.length);
  });

  it('compiles all 4 flagship architectural presets cleanly with catalog instances', () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();

    for (const preset of DEMO_PRESETS) {
      const vReport = validateBlueprint(preset.defaultProgram, preset.grammar);
      expect(vReport.valid, `Preset ${preset.id} blueprint errors: ${JSON.stringify(vReport.issues)}`).toBe(true);

      const compiled = compileBuilding(preset.defaultProgram, preset.grammar, manifests);
      const cReport = validateCompiledBuilding(compiled);
      expect(cReport.valid, `Preset ${preset.id} compiled errors: ${JSON.stringify(cReport.issues)}`).toBe(true);
      expect(compiled.stats.instanceCount).toBeGreaterThan(15);
      expect(compiled.stats.uniqueCatalogAssets).toBeGreaterThanOrEqual(3);
      expect(compiled.stats.roomCount).toBeGreaterThanOrEqual(4);
    }
  });

  it('produces wide material, sub-style, and architectural component diversity across 1900s seeds', () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();
    const histPreset = DEMO_PRESETS[0];

    const palettes = new Set<string>();
    const subStyles = new Set<string>();
    const assetIdsUsed = new Set<string>();

    for (let i = 0; i < 16; i++) {
      const compiled = compileBuilding(
        {
          ...histPreset.defaultProgram,
          seed: 3000 + i * 137,
          wealth: (i % 5) / 4,
        },
        histPreset.grammar,
        manifests
      );
      palettes.add(compiled.stats.materialPaletteName);
      subStyles.add(compiled.stats.subStyleName);
      for (const inst of compiled.instances) {
        assetIdsUsed.add(inst.assetId);
      }
    }

    expect(palettes.size).toBeGreaterThanOrEqual(5);
    expect(subStyles.size).toBeGreaterThanOrEqual(5);
    expect(assetIdsUsed.size).toBeGreaterThanOrEqual(40);
  });

  it('enforces one-time kit budget limits across wealth tiers and assigns higher-cost meshes to centerpieces', () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();
    const histPreset = DEMO_PRESETS[0];

    const wealthLevels = [0.0, 0.15, 0.5, 0.75, 1.0];
    const spentByWealth: number[] = [];

    for (const w of wealthLevels) {
      const compiled = compileBuilding(
        { ...histPreset.defaultProgram, wealth: w, seed: 4242, paletteVariantId: 'auto' },
        histPreset.grammar,
        manifests
      );

      // Strict budget adherence: spent <= totalBudget
      expect(compiled.budget.spent, `wealth=${w}`).toBeLessThanOrEqual(compiled.budget.totalBudget);
      expect(compiled.budget.remaining).toBe(compiled.budget.totalBudget - compiled.budget.spent);

      // Every catalog asset ID appears at most ONCE in lineItems (paid once per mesh!)
      const seenIds = new Set<string>();
      for (const item of compiled.budget.lineItems) {
        expect(seenIds.has(item.assetId), `Duplicate charge for ${item.assetId}`).toBe(false);
        seenIds.add(item.assetId);
      }

      spentByWealth.push(compiled.budget.spent);
    }

    // High wealth spends significantly more and unlocks richer centerpiece kits than low wealth
    expect(spentByWealth[4]).toBeGreaterThan(spentByWealth[0] * 2.5);

    const flagship = compileBuilding(
      { ...histPreset.defaultProgram, wealth: 0.98, seed: 4242, paletteVariantId: 'auto' },
      histPreset.grammar,
      manifests
    );
    const centerpieces = flagship.budget.lineItems.filter((i) => i.role === 'centerpiece');
    const secondaryOrUtility = flagship.budget.lineItems.filter(
      (i) => i.role === 'secondary' || i.role === 'utility'
    );
    expect(centerpieces.length).toBeGreaterThanOrEqual(3);
    const avgCenterCost =
      centerpieces.reduce((s, i) => s + i.cost, 0) / Math.max(1, centerpieces.length);
    const avgSecCost =
      secondaryOrUtility.reduce((s, i) => s + i.cost, 0) / Math.max(1, secondaryOrUtility.length);
    expect(avgCenterCost).toBeGreaterThan(avgSecCost);
  });

  it('compiles the full 6-building 1900s Main Street Corridor block cleanly with 170+ catalog assets', () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();
    expect(manifests.length).toBeGreaterThanOrEqual(170);

    const slots = generateCorridorBlockSpecs(1908);
    expect(slots).toHaveLength(6);

    let sawTallBladeSign = false;
    let sawTripartiteWin = false;
    let sawMansardDormer = false;

    for (const slot of slots) {
      const compiled = compileBuilding(slot.program, slot.grammar, manifests);
      const report = validateCompiledBuilding(compiled);
      expect(report.valid, `${slot.id}: ${JSON.stringify(report.issues)}`).toBe(true);
      expect(compiled.stats.balconyCount).toBe(0);

      if (compiled.instances.some((i) => i.meta.role === 'tall_blade_sign')) {
        sawTallBladeSign = true;
      }
      if (compiled.instances.some((i) => i.assetId === 'win_corridor_tripartite_arched_hood')) {
        sawTripartiteWin = true;
      }
      if (compiled.instances.some((i) => i.meta.role === 'mansard_dormer')) {
        sawMansardDormer = true;
      }
    }

    expect(sawTallBladeSign).toBe(true);
    expect(sawTripartiteWin).toBe(true);
    expect(sawMansardDormer).toBe(true);
  });

  it('builds custom single-style Beaux-Arts and Modern Downtown corridors with proper directional party walls', () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();

    // 1. All Beaux-Arts Grand Boulevard (5 buildings)
    const beauxSlots = generateCustomCorridorSpecs(1912, {
      presetIds: ['historical_mixed_commercial'],
      count: 5,
    });
    expect(beauxSlots).toHaveLength(5);
    // Left endcap has party_wall on right only; middle buildings have 2 party walls; right endcap has party_wall on left only
    expect(beauxSlots[0].program.footprint.edgeExposures.filter((e) => e === 'party_wall')).toHaveLength(1);
    expect(beauxSlots[1].program.footprint.edgeExposures.filter((e) => e === 'party_wall')).toHaveLength(2);
    expect(beauxSlots[2].program.footprint.edgeExposures.filter((e) => e === 'party_wall')).toHaveLength(2);
    expect(beauxSlots[4].program.footprint.edgeExposures.filter((e) => e === 'party_wall')).toHaveLength(1);

    const palettes = new Set<string>();
    for (const slot of beauxSlots) {
      const compiled = compileBuilding(slot.program, slot.grammar, manifests);
      expect(validateCompiledBuilding(compiled).valid).toBe(true);
      palettes.add(compiled.stats.materialPaletteName);
    }
    expect(palettes.size).toBeGreaterThanOrEqual(3);

    // 2. Modern Downtown Corridor (4 buildings)
    const modSlots = generateCustomCorridorSpecs(2028, {
      presetIds: ['modern_commercial_tower', 'modern_residential_midrise'],
      count: 4,
    });
    expect(modSlots).toHaveLength(4);
    for (const slot of modSlots) {
      const compiled = compileBuilding(slot.program, slot.grammar, manifests);
      expect(validateCompiledBuilding(compiled).valid).toBe(true);
    }
  });

  it('builds an authentic 1890s Italianate Painted-Brick Row corridor with varied cast-iron storefronts, doors, windows, and neighbor-aware front setbacks', () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();

    const italSlots = generateCustomCorridorSpecs(1888, {
      presetIds: ['corridor_italianate_row'],
      count: 6,
    });
    expect(italSlots).toHaveLength(6);

    // Verify neighbor-aware subtle front sidewalk setbacks (~2-3 ft, never two adjacent buildings!)
    const recessedCount = italSlots.filter((s) => s.frontSetback > 0).length;
    expect(recessedCount).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < italSlots.length; i++) {
      const sb = italSlots[i].frontSetback;
      if (sb > 0) {
        expect(sb).toBeGreaterThanOrEqual(0.55);
        expect(sb).toBeLessThanOrEqual(0.95);
        if (i > 0) {
          expect(italSlots[i - 1].frontSetback, 'Adjacent corridor buildings must not both be set back').toBe(0);
        }
      }
    }

    const palettes = new Set<string>();
    const storefrontsUsed = new Set<string>();
    const doorsUsed = new Set<string>();
    const windowsUsed = new Set<string>();
    let sawCastIronCol = false;
    let sawAtticFrieze = false;
    let sawPairedBracket = false;

    for (const slot of italSlots) {
      const compiled = compileBuilding(slot.program, slot.grammar, manifests);
      const report = validateCompiledBuilding(compiled);
      expect(report.valid, `${slot.id}: ${JSON.stringify(report.issues)}`).toBe(true);
      expect(compiled.stats.balconyCount).toBe(0);
      palettes.add(compiled.stats.materialPaletteName);

      for (const inst of compiled.instances) {
        if (inst.meta.role === 'cast_iron_column') sawCastIronCol = true;
        if (inst.meta.role === 'attic_frieze_window') sawAtticFrieze = true;
        if (inst.meta.role === 'cornice_bracket' && inst.assetId.includes('ital')) sawPairedBracket = true;
        if (inst.assetId.startsWith('sf_ital_')) storefrontsUsed.add(inst.assetId);
        if (inst.assetId.startsWith('door_ital_')) doorsUsed.add(inst.assetId);
        if (inst.assetId.startsWith('win_ital_')) windowsUsed.add(inst.assetId);
      }
    }

    expect(palettes.size).toBeGreaterThanOrEqual(5);
    expect(sawCastIronCol).toBe(true);
    expect(sawAtticFrieze).toBe(true);
    expect(sawPairedBracket).toBe(true);
    expect(storefrontsUsed.size).toBeGreaterThanOrEqual(3);
    expect(doorsUsed.size).toBeGreaterThanOrEqual(3);
    expect(windowsUsed.size).toBeGreaterThanOrEqual(3);
  });

  it('builds detached 1990s Suburban single-family homes and a 5-house subdivision street with garages, porches, and varied palettes', () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();

    const subSlots = generateCustomCorridorSpecs(1994, {
      presetIds: [
        'suburban_1990s_colonial',
        'suburban_1990s_neo_eclectic',
        'suburban_1990s_ranch',
      ],
      count: 5,
    });
    expect(subSlots).toHaveLength(5);

    const palettes = new Set<string>();
    let sawGarageDoor = false;
    let sawPorchCol = false;
    let sawGableVent = false;
    let sawPalladian = false;

    for (const slot of subSlots) {
      expect(slot.isSuburbanDetached).toBe(true);
      expect(slot.program.footprint.edgeExposures.every((e) => e !== 'party_wall')).toBe(true);

      const compiled = compileBuilding(slot.program, slot.grammar, manifests);
      const report = validateCompiledBuilding(compiled);
      expect(report.valid, `${slot.id}: ${JSON.stringify(report.issues)}`).toBe(true);
      expect(compiled.siteHint).toBeDefined();
      expect(compiled.stats.roomCount).toBeGreaterThanOrEqual(4);
      palettes.add(compiled.stats.materialPaletteName);

      if (compiled.instances.some((i) => i.meta.role === 'garage_door')) sawGarageDoor = true;
      if (compiled.instances.some((i) => i.meta.role === 'porch_column')) sawPorchCol = true;
      if (compiled.instances.some((i) => i.meta.role === 'gable_vent')) sawGableVent = true;
      if (compiled.instances.some((i) => i.meta.role === 'palladian_foyer_window')) sawPalladian = true;
    }

    expect(palettes.size).toBeGreaterThanOrEqual(4);
    expect(sawGarageDoor).toBe(true);
    expect(sawPorchCol).toBe(true);
    expect(sawGableVent).toBe(true);
    expect(sawPalladian).toBe(true);
  });

  it('builds a detached 1970s Bi-Level (Raised Ranch) neighborhood street with cantilevered uppers, tuck-under garages, and varied 70s palettes', () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();

    const biSlots = generateCustomCorridorSpecs(1974, {
      presetIds: ['suburban_1970s_bilevel'],
      count: 5,
    });
    expect(biSlots).toHaveLength(5);

    const palettes = new Set<string>();
    let sawPictureWin = false;
    let sawSliderWin = false;
    let sawBasementWin = false;
    let sawGarageDoor = false;

    for (const slot of biSlots) {
      expect(slot.isSuburbanDetached).toBe(true);
      const compiled = compileBuilding(slot.program, slot.grammar, manifests);
      const report = validateCompiledBuilding(compiled);
      expect(report.valid, `${slot.id}: ${JSON.stringify(report.issues)}`).toBe(true);
      expect(compiled.siteHint).toBeDefined();
      expect(compiled.stats.floorCount).toBe(2);
      palettes.add(compiled.stats.materialPaletteName);

      if (compiled.instances.some((i) => i.meta.role === 'living_picture_window')) sawPictureWin = true;
      if (compiled.instances.some((i) => i.meta.role === 'bedroom_slider_window')) sawSliderWin = true;
      if (compiled.instances.some((i) => i.meta.role === 'basement_window')) sawBasementWin = true;
      if (compiled.instances.some((i) => i.meta.role === 'garage_door')) sawGarageDoor = true;
    }

    expect(palettes.size).toBeGreaterThanOrEqual(4);
    expect(sawPictureWin).toBe(true);
    expect(sawSliderWin).toBe(true);
    expect(sawBasementWin).toBe(true);
    expect(sawGarageDoor).toBe(true);
  });

  it('builds detached 1900s Queen Anne Victorian homes with octagonal turrets, wraparound porches, gingerbread crests, and Painted Lady palettes', () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();

    const vicSlots = generateCustomCorridorSpecs(1898, {
      presetIds: ['victorian_1900s_sfr'],
      count: 5,
    });
    expect(vicSlots).toHaveLength(5);

    const palettes = new Set<string>();
    let sawTurretWin = false;
    let sawTurretFinial = false;
    let sawGableCrest = false;
    let sawPorchCol = false;
    let sawAtticWin = false;

    for (const slot of vicSlots) {
      expect(slot.isSuburbanDetached).toBe(true);
      const compiled = compileBuilding(slot.program, slot.grammar, manifests);
      const report = validateCompiledBuilding(compiled);
      expect(report.valid, `${slot.id}: ${JSON.stringify(report.issues)}`).toBe(true);
      expect(compiled.siteHint).toBeDefined();
      expect(compiled.siteHint?.garageWidth).toBe(0);
      // Every house with a rear deck MUST have a door opening onto that deck!
      if (slot.grammar.massing.singleFamily?.rearDeck) {
        expect(
          compiled.instances.some((i) => i.meta.role === 'rear_deck_door' || i.meta.role === 'patio_door'),
          `${slot.id} has a rear deck without a rear deck door!`
        ).toBe(true);
      }
      expect(compiled.stats.floorCount).toBe(2);
      palettes.add(compiled.stats.materialPaletteName);

      if (compiled.instances.some((i) => i.meta.role === 'turret_window')) sawTurretWin = true;
      if (compiled.instances.some((i) => i.meta.role === 'turret_finial')) sawTurretFinial = true;
      if (compiled.instances.some((i) => i.meta.role === 'gingerbread_gable_crest')) sawGableCrest = true;
      if (compiled.instances.some((i) => i.meta.role === 'porch_column')) sawPorchCol = true;
      if (compiled.instances.some((i) => i.meta.role === 'gable_attic_window')) sawAtticWin = true;
    }

    expect(palettes.size).toBeGreaterThanOrEqual(4);
    expect(sawTurretWin).toBe(true);
    expect(sawTurretFinial).toBe(true);
    expect(sawGableCrest).toBe(true);
    expect(sawPorchCol).toBe(true);
    expect(sawAtticWin).toBe(true);
  });

  it('builds a mixed 1900s Historic Street with American Foursquares, Craftsman Bungalows, Second Empire Mansard Houses, and Queen Anne Victorians', () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();

    const slots = generateCustomCorridorSpecs(1906, {
      presetIds: [
        'second_empire_1880s_sfr',
        'victorian_1900s_sfr',
        'foursquare_1900s_sfr',
        'craftsman_1910s_sfr',
      ],
      count: 6,
    });
    expect(slots).toHaveLength(6);

    let sawFoursquareDormer = false;
    let sawCraftsmanKneeBrace = false;
    let sawCraftsmanTripartite = false;
    let sawSecondEmpireDormer = false;
    let sawSecondEmpireBay = false;

    for (const slot of slots) {
      expect(slot.isSuburbanDetached).toBe(true);
      const compiled = compileBuilding(slot.program, slot.grammar, manifests);
      const report = validateCompiledBuilding(compiled);
      expect(report.valid, `${slot.id}: ${JSON.stringify(report.issues)}`).toBe(true);
      expect(compiled.siteHint).toBeDefined();
      expect(compiled.siteHint?.garageWidth).toBe(0);
      // Every house with a rear deck MUST have a door opening onto that deck!
      if (slot.grammar.massing.singleFamily?.rearDeck) {
        expect(
          compiled.instances.some((i) => i.meta.role === 'rear_deck_door' || i.meta.role === 'patio_door'),
          `${slot.id} has a rear deck without a rear deck door!`
        ).toBe(true);
      }

      if (compiled.instances.some((i) => i.meta.role === 'foursquare_dormer_window')) sawFoursquareDormer = true;
      if (compiled.instances.some((i) => i.meta.role === 'craftsman_knee_brace')) sawCraftsmanKneeBrace = true;
      if (compiled.instances.some((i) => i.meta.role === 'living_tripartite_window')) sawCraftsmanTripartite = true;
      if (compiled.instances.some((i) => i.meta.role === 'mansard_dormer')) sawSecondEmpireDormer = true;
      if (compiled.instances.some((i) => i.meta.role === 'bay_window')) sawSecondEmpireBay = true;
    }

    expect(sawFoursquareDormer).toBe(true);
    expect(sawCraftsmanKneeBrace).toBe(true);
    expect(sawCraftsmanTripartite).toBe(true);
    expect(sawSecondEmpireDormer).toBe(true);
    expect(sawSecondEmpireBay).toBe(true);

    // Explicitly verify the 1910s Brick Side-Gable Shed-Dormer Craftsman Foursquare variant
    const fsPreset = DEMO_PRESETS.find((p) => p.id === 'foursquare_1900s_sfr')!;
    const brickFs = compileBuilding(
      {
        ...fsPreset.defaultProgram,
        roofType: 'gable',
        paletteVariantId: 'fs_craftsman_dark_brick',
        seed: 1918,
      },
      fsPreset.grammar,
      manifests
    );
    expect(validateCompiledBuilding(brickFs).valid).toBe(true);
    expect(brickFs.instances.some((i) => i.meta.role === 'accent_square_window')).toBe(true);
    expect(brickFs.instances.some((i) => i.meta.role === 'tripartite_upper_window')).toBe(true);
    expect(brickFs.instances.some((i) => i.meta.role === 'foursquare_dormer_window')).toBe(true);
    expect(brickFs.instances.some((i) => i.meta.role === 'craftsman_knee_brace')).toBe(true);

    // Regression: porch steps must ALWAYS be either directly centered in front of the door OR 100% offset!
    let sawCenteredSteps = false;
    let sawFullyOffsetSteps = false;
    for (let s = 0; s < 16; s++) {
      const b = compileBuilding(
        {
          ...fsPreset.defaultProgram,
          roofType: 'gable',
          paletteVariantId: 'fs_craftsman_dark_brick',
          seed: 1900 + s * 17,
        },
        fsPreset.grammar,
        manifests
      );
      const doorInst = b.instances.find((i) => i.meta.role === 'entrance_door');
      expect(doorInst).toBeDefined();
      const doorX = doorInst!.matrix[12];
      const stairX = b.siteHint!.porchCenterX;
      const dist = Math.abs(stairX - doorX);
      const isDirectlyAligned = dist < 0.05;
      const isFullyOffset = dist > 2.2;
      expect(
        isDirectlyAligned || isFullyOffset,
        `Seed ${1900 + s * 17}: steps (x=${stairX.toFixed(2)}) must never sit half-way in front of door (x=${doorX.toFixed(2)})`
      ).toBe(true);
      if (isDirectlyAligned) sawCenteredSteps = true;
      if (isFullyOffset) sawFullyOffsetSteps = true;
    }
    expect(sawCenteredSteps).toBe(true);
    expect(sawFullyOffsetSteps).toBe(true);
  });
});
