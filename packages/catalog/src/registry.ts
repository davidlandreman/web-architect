import {
  estimateAssetCostAndTier,
  type CatalogAssetManifest,
  type RawMeshData,
} from '@web-architect/core';
import { HISTORICAL_CATALOG_ENTRIES } from './generators/historicalParts.js';
import { HIST_1900S_EXPANSION_ENTRIES } from './generators/hist1900s/index.js';
import { MODERN_CATALOG_ENTRIES } from './generators/modernParts.js';
import { ROOFTOP_AND_INTERIOR_CATALOG_ENTRIES } from './generators/rooftopAndInteriorParts.js';
import { loadGlbRawMesh, validateCatalogManifest } from './glb/glbLoader.js';

export interface ProceduralCatalogEntry {
  manifest: CatalogAssetManifest;
  generate: (params?: Record<string, unknown>) => RawMeshData;
}

/**
 * Unified Catalog Registry supporting BOTH:
 * 1. Parametric hyper-detailed TS micro-mesh generators (built-in / LLM-subagent-authored)
 * 2. External `.glb` assets (Meshy, Blender, etc.) with sidecar `CatalogAssetManifest`
 */
export class CatalogRegistry {
  private readonly manifests = new Map<string, CatalogAssetManifest>();
  private readonly proceduralGenerators = new Map<
    string,
    (params?: Record<string, unknown>) => RawMeshData
  >();
  private readonly meshCache = new Map<string, RawMeshData>();
  private readonly externalGlbBytes = new Map<string, Uint8Array>();

  registerProcedural(entry: ProceduralCatalogEntry): this {
    const parsed = validateCatalogManifest(entry.manifest);
    const { cost, wealthTier } = estimateAssetCostAndTier(parsed);
    const manifest: CatalogAssetManifest = { ...parsed, cost, wealthTier };
    this.manifests.set(manifest.id, manifest);
    this.proceduralGenerators.set(manifest.id, entry.generate);
    return this;
  }

  registerGlbAsset(manifestInput: CatalogAssetManifest, glbBytes?: Uint8Array): this {
    const parsed = validateCatalogManifest(manifestInput);
    const { cost, wealthTier } = estimateAssetCostAndTier(parsed);
    const manifest: CatalogAssetManifest = { ...parsed, cost, wealthTier };
    this.manifests.set(manifest.id, manifest);
    if (glbBytes) {
      this.externalGlbBytes.set(manifest.id, glbBytes);
    }
    return this;
  }

  getManifest(id: string): CatalogAssetManifest | undefined {
    return this.manifests.get(id);
  }

  listManifests(): CatalogAssetManifest[] {
    return Array.from(this.manifests.values());
  }

  /** Resolve a catalog asset's `RawMeshData` (cached in memory). */
  async loadMesh(id: string): Promise<RawMeshData> {
    const cached = this.meshCache.get(id);
    if (cached) return cached;

    const manifest = this.manifests.get(id);
    if (!manifest) {
      throw new Error(`Catalog asset not found: ${id}`);
    }

    if (manifest.source.type === 'procedural') {
      const gen = this.proceduralGenerators.get(id);
      if (!gen) {
        throw new Error(`Procedural generator missing for catalog asset: ${id}`);
      }
      const mesh = gen(manifest.source.params);
      this.meshCache.set(id, mesh);
      return mesh;
    }

    const bytes = this.externalGlbBytes.get(id);
    const mesh = await loadGlbRawMesh(bytes ?? manifest.source.uri, {
      groundPivot: true,
      normalizeToBounds: manifest.bounds,
    });
    this.meshCache.set(id, mesh);
    return mesh;
  }

  /** Synchronously resolve a procedural catalog asset (throws if asset is async `.glb` and uncached). */
  getMeshSync(id: string): RawMeshData {
    const cached = this.meshCache.get(id);
    if (cached) return cached;
    const manifest = this.manifests.get(id);
    if (!manifest) throw new Error(`Catalog asset not found: ${id}`);
    if (manifest.source.type !== 'procedural') {
      throw new Error(`Catalog asset ${id} is external .glb; call async loadMesh() first.`);
    }
    const gen = this.proceduralGenerators.get(id);
    if (!gen) throw new Error(`Procedural generator missing for catalog asset: ${id}`);
    const mesh = gen(manifest.source.params);
    this.meshCache.set(id, mesh);
    return mesh;
  }
}

export function createDefaultCatalogRegistry(): CatalogRegistry {
  const reg = new CatalogRegistry();
  for (const entry of HISTORICAL_CATALOG_ENTRIES) reg.registerProcedural(entry);
  for (const entry of HIST_1900S_EXPANSION_ENTRIES) reg.registerProcedural(entry);
  for (const entry of MODERN_CATALOG_ENTRIES) reg.registerProcedural(entry);
  for (const entry of ROOFTOP_AND_INTERIOR_CATALOG_ENTRIES) reg.registerProcedural(entry);
  return reg;
}
