import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WebniteSystem, type WebniteGeometry } from 'webnite';
import { compileBuilding } from '@web-architect/core';
import { DEMO_PRESETS, createDefaultCatalogRegistry } from '@web-architect/catalog';
import { createWebniteBuilding } from '../src/index.js';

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
});
