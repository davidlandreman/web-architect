/**
 * web-architect — Procedural Micro-Polygon Architecture Library for Three.js WebGPU & Webnite.
 *
 * Unified browser-safe entry exporting:
 * - Core schemas, footprint math, compilers & construction tier extractor (`@web-architect/core`)
 * - 194-piece procedural micro-mesh catalog & 18 architectural StyleGrammar presets (`@web-architect/catalog`)
 * - Webnite single-building adapter, Stylized/Cartoon low-poly renderer & city-scale `WebArchitectCityManager` (`@web-architect/webnite-adapter`)
 */
export * from '../../packages/core/src/index.js';
export {
  CatalogRegistry,
  createDefaultCatalogRegistry,
  type GlbRawMeshLoader,
  type ProceduralCatalogEntry,
} from '../../packages/catalog/src/registry.js';
export * from '../../packages/catalog/src/presets/index.js';
export { HISTORICAL_CATALOG_ENTRIES } from '../../packages/catalog/src/generators/historicalParts.js';
export { HIST_1900S_EXPANSION_ENTRIES } from '../../packages/catalog/src/generators/hist1900s/index.js';
export { MODERN_CATALOG_ENTRIES } from '../../packages/catalog/src/generators/modernParts.js';
export { ROOFTOP_AND_INTERIOR_CATALOG_ENTRIES } from '../../packages/catalog/src/generators/rooftopAndInteriorParts.js';
export * from '../../packages/webnite-adapter/src/index.js';
