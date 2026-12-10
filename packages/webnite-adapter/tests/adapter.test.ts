import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WebniteSystem, type WebniteGeometry } from 'webnite';
import { compileBuilding, extractBuildingConstructionTiers } from '@web-architect/core';
import {
  DEMO_PRESETS,
  SUBURBAN_1990S_COLONIAL,
  createDefaultCatalogRegistry,
} from '@web-architect/catalog';
import {
  WebArchitectCityManager,
  buildStylizedBuildingGeometry,
  createWebniteBuilding,
} from '../src/index.js';

describe('@web-architect/webnite-adapter', () => {
  it('converts a CompiledBuilding into a WebniteAssembly with shared catalog DAG caching and glass/lights', async () => {
    const registry = createDefaultCatalogRegistry();
    const cache = new Map<string, WebniteGeometry>();

    const preset = DEMO_PRESETS[0];
    const compiled = compileBuilding(
      preset.defaultProgram,
      preset.grammar,
      registry.listManifests()
    );

    const webniteBuilding = await createWebniteBuilding(compiled, registry, {
      catalogGeometryCache: cache,
      maxDynamicInteriorLights: 12,
    });

    expect(webniteBuilding.blueprint.parts.length).toBeGreaterThan(5);
    expect(webniteBuilding.blueprint.placements.length).toBeGreaterThan(20);
    expect(webniteBuilding.blueprint.lod0TriangleCount).toBeGreaterThan(5000);
    expect(cache.size).toBeGreaterThanOrEqual(3);
    expect(webniteBuilding.extrasGroup.children.length).toBeGreaterThan(1);

    // Attach to a headless Three.js scene + WebniteSystem and verify clean lifecycle
    const scene = new THREE.Scene();
    const system = new WebniteSystem(scene);
    system.addAssembly(webniteBuilding.assembly);

    webniteBuilding.setCutawayY(10);
    webniteBuilding.setNightFactor(1.0);

    webniteBuilding.dispose(system);
    system.dispose();
  });

  it('builds zero-Webnite stylized/cartoon meshes, construction tiers, and city-wide shared Webnite batches with live Realism <-> Stylized toggling', async () => {
    const registry = createDefaultCatalogRegistry();
    const manifests = registry.listManifests();

    const commercial = compileBuilding(
      { ...DEMO_PRESETS[0].defaultProgram, id: 'city_c1', generateInteriors: false },
      DEMO_PRESETS[0].grammar,
      manifests
    );
    const sfrPreset = DEMO_PRESETS.find((p) => p.grammar.id === SUBURBAN_1990S_COLONIAL.id);
    const home = compileBuilding(
      {
        ...(sfrPreset?.defaultProgram ?? DEMO_PRESETS[0].defaultProgram),
        id: 'city_r1',
        occupancy: 'single_family',
        totalFloors: 2,
        generateInteriors: false,
      },
      SUBURBAN_1990S_COLONIAL,
      manifests
    );

    // 1. Construction tiers
    const tiers = extractBuildingConstructionTiers(commercial);
    expect(tiers.length).toBeGreaterThanOrEqual(1);
    expect(tiers[0].topY).toBeGreaterThan(tiers[0].baseY);

    // 2. Stylized / Cartoon geometry (zero Webnite!)
    const stylized = buildStylizedBuildingGeometry(commercial, registry);
    expect(stylized.solidTriangles).toBeGreaterThan(100);
    expect(stylized.windowPaneCount).toBeGreaterThan(4);
    const pos = stylized.solidGeometry.getAttribute('position');
    const col = stylized.solidGeometry.getAttribute('color');
    expect(pos.count).toBe(col.count);
    for (let i = 0; i < pos.array.length; i++) {
      expect(Number.isFinite(pos.array[i])).toBe(true);
    }
    stylized.solidGeometry.dispose();
    stylized.windowGeometry?.dispose();

    // 3. City-scale shared-batch manager (Realism <-> Stylized toggle + shell material/geometry hooks)
    const scene = new THREE.Scene();
    const system = new WebniteSystem(scene);
    const customizedBuckets = new Set<string>();
    const geometryBuckets = new Set<string>();

    const city = new WebArchitectCityManager({
      webnite: system,
      catalog: registry,
      initialRenderMode: 'realism',
      customizeShellMaterial: (bucket) => customizedBuckets.add(bucket),
      onShellGeometryCreated: (bucket) => geometryBuckets.add(bucket),
    });
    scene.add(city.group);

    const h1 = city.addBuilding('b1', commercial, { position: [0, 0, 0], rotationY: 0.4 });
    const h2 = city.addBuilding('b2', home, { position: [24, 0, -8], rotationY: -0.5 });

    await city.preloadCatalogAssets();
    expect(city.getLoadedCatalogCount()).toBeGreaterThanOrEqual(4);
    expect(city.getActiveWebniteInstanceCount()).toBeGreaterThan(10);
    expect(customizedBuckets.has('brick')).toBe(true);
    expect(customizedBuckets.has('painted_brick')).toBe(true);
    expect(customizedBuckets.has('roof_shingle')).toBe(true);
    expect(customizedBuckets.has('roof_membrane')).toBe(true);
    expect(geometryBuckets.has('wood_cladding') || geometryBuckets.has('brick')).toBe(true);
    expect(geometryBuckets.has('roof_shingle') || geometryBuckets.has('roof_membrane')).toBe(true);

    // Stylized (Cartoon) mode hides all Webnite instances & shows flat-shaded meshes
    city.setRenderMode('stylized');
    expect(city.getRenderMode()).toBe('stylized');
    expect(city.getActiveWebniteInstanceCount()).toBe(0);
    expect(h1.stylizedGroup.visible).toBe(true);
    expect(h1.realismGroup.visible).toBe(false);

    // Realism mode restores Webnite instances cleanly
    city.setRenderMode('realism');
    expect(city.getActiveWebniteInstanceCount()).toBeGreaterThan(10);
    expect(h1.realismGroup.visible).toBe(true);
    expect(h1.stylizedGroup.visible).toBe(false);

    // Per-building visibility & night twinkling
    h2.setVisible(false);
    expect(h2.realismGroup.visible).toBe(false);
    city.updateNightLighting(0.95, 60);

    city.removeBuilding('b1');
    expect(city.getBuildingCount()).toBe(1);
    city.dispose();
    system.dispose();
  });
});
