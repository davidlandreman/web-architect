import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute, float, uniform } from 'three/tsl';
import {
  WebniteGeometry,
  WebniteMesh,
  type WebniteMaterialOptions,
} from 'webnite';
import { buildClusterDAG } from 'webnite/preprocess';
import {
  SeededRandom,
  type CatalogAssetManifest,
  type CompiledBuilding,
  type ProceduralShellMesh,
  type RGBTuple,
} from '@web-architect/core';
import {
  buildStylizedBuildingGeometry,
  createStylizedSolidMaterial,
  type BuildingRenderMode,
  type CatalogRegistryLike,
  type StylizedBuildingOptions,
} from './stylized.js';

/** Structural `WebniteSystem` subset so host apps with independent `webnite` installs stay type-compatible. */
export interface WebniteSystemLike {
  registerBatch(
    batchKey: string,
    geometry: any,
    materialOptions?: any,
    capacity?: number
  ): unknown;
  add(mesh: any): unknown;
  addMany?(meshes: any[]): unknown;
  remove(mesh: any): unknown;
  markStaticDirty?(batchKey?: string): unknown;
}

export type ShellMaterialBucket =
  | 'brick'
  | 'painted_brick'
  | 'limestone'
  | 'stucco'
  | 'concrete'
  | 'wood_cladding'
  | 'wood_shingle'
  | 'vertical_siding'
  | 'roof_shingle'
  | 'roof_slate'
  | 'roof_membrane'
  | 'trim'
  | 'metal'
  | 'interior'
  | 'emissive';

export interface WebArchitectCityManagerOptions {
  /** Optional shared `WebniteSystem` for GPU-virtualized catalog micro-meshes (null in headless/WebGL mode). */
  readonly webnite?: WebniteSystemLike | null;
  /** Shared `CatalogRegistry` providing manifests and procedural fallbacks. */
  readonly catalog: CatalogRegistryLike;
  /** Initial render mode (default `'realism'` when `webnite` is provided, else `'stylized'`). */
  readonly initialRenderMode?: BuildingRenderMode;
  /**
   * Optional base URL hosting pre-baked `.wnite` catalog DAGs (`${baseUrl}/${assetId}.wnite`).
   * When omitted or missing, falls back cleanly to on-demand `buildClusterDAG`.
   */
  readonly catalogWniteBaseUrl?: string;
  /** Default shared city-wide instance capacity per catalog Webnite batch (default 256). */
  readonly defaultCatalogBatchCapacity?: number;
  /** Optional stylized rendering configuration for Cartoon / low-poly mode. */
  readonly stylizedOptions?: StylizedBuildingOptions;
  /**
   * Optional hook invoked once per shared Realism shell material bucket (`brick`,
   * `painted_brick`, `limestone`, `stucco`, `concrete`, `wood_cladding`, `wood_shingle`,
   * `vertical_siding`, `roof_shingle`, `roof_slate`, `roof_membrane`, `trim`, `metal`,
   * `interior`, `emissive`) — e.g. to bind multi-LOD PBR textures & WebSubstrate weathering.
   */
  readonly customizeShellMaterial?: (
    bucket: ShellMaterialBucket,
    material: MeshStandardNodeMaterial
  ) => void;
  /**
   * Optional hook invoked once on the shared Realism window glass material, receiving
   * `uNightFactor` so host apps can attach custom multi-layer parallax interiors or weathering.
   */
  readonly customizeGlassMaterial?: (
    material: MeshStandardNodeMaterial,
    context?: { readonly uNightFactor: any }
  ) => void;
  /**
   * Optional hook invoked once per building after non-indexed window pane geometry (6 vertices/pane)
   * and `aWindowEmissive` are initialized — ideal for attaching per-pane parallax UVs & layer metadata.
   */
  readonly onWindowGeometryCreated?: (
    buildingId: string,
    compiled: CompiledBuilding,
    geometry: THREE.BufferGeometry,
    paneCount: number
  ) => void;
  /**
   * Optional hook invoked once per catalog asset before registering its shared Webnite batch,
   * allowing host apps to attach subtle PBR normal/roughness maps or WebSubstrate customizers
   * to catalog micro-meshes (windows, columns, cornices, doors, balconies, rooftop HVAC).
   */
  readonly customizeCatalogMaterial?: (
    manifest: CatalogAssetManifest,
    options: WebniteMaterialOptions
  ) => WebniteMaterialOptions | void;
  /**
   * Optional hook invoked on each merged per-building Realism shell geometry before mesh
   * creation — e.g. to run `applySnowEdgeTaper(geometry)` on roofs and walls.
   */
  readonly onShellGeometryCreated?: (
    bucket: ShellMaterialBucket,
    geometry: THREE.BufferGeometry
  ) => void;
  /** Optional custom material override for Stylized / Cartoon solid building meshes. */
  readonly stylizedSolidMaterial?: THREE.Material;
  /** Optional custom material override for Stylized / Cartoon window pane meshes. */
  readonly stylizedWindowMaterial?: THREE.Material;
}

export interface CityBuildingPlacement {
  /** World-space origin `(x, y, z)` in meters where local `(0, 0, 0)` of the building sits. */
  readonly position: readonly [number, number, number];
  /** World Y rotation in radians aligning local `+Z` (`street_primary`) toward the street. */
  readonly rotationY?: number;
  /** Optional uniform scale multiplier (default `1.0`) to fit fixed-minimum heritage archetypes cleanly onto narrower parcels. */
  readonly scale?: number;
  /** Initial visibility (e.g. `false` while an external construction rig is animating). */
  readonly visible?: boolean;
  /** Optional Webnite complexity importance weight (default 1.0). */
  readonly importance?: number;
}

interface BuildingWindowTwinkle {
  readonly paneCount: number;
  readonly paneLit: Uint8Array;
  readonly paneColorIdx: Uint8Array;
  readonly paneTimer: Float32Array;
  readonly emissiveAttr: THREE.BufferAttribute;
  readonly rng: SeededRandom;
  readonly occupancy: string;
}

export interface CityBuildingHandle {
  readonly id: string;
  readonly compiled: CompiledBuilding;
  /** Root Three.js group containing Realism shells/glass and Stylized meshes (positioned in world space). */
  readonly rootGroup: THREE.Group;
  readonly realismGroup: THREE.Group;
  readonly stylizedGroup: THREE.Group;
  /** Toggle visibility of this building (both Three.js meshes and its shared Webnite catalog instances). */
  setVisible(visible: boolean): void;
  /** Uniform or vertical scale helper (e.g., quick rise animations). */
  setScaleY(scaleY: number): void;
  /** Number of active Webnite catalog micro-mesh instances attached to this building. */
  getWebniteInstanceCount(): number;
}

interface InternalBuildingRecord {
  readonly id: string;
  readonly compiled: CompiledBuilding;
  readonly rootGroup: THREE.Group;
  readonly realismGroup: THREE.Group;
  readonly stylizedGroup: THREE.Group;
  readonly worldMatrix: THREE.Matrix4;
  readonly baseScale: number;
  readonly importance: number;
  readonly geometries: THREE.BufferGeometry[];
  readonly windowTwinkle: BuildingWindowTwinkle | null;
  readonly webniteMeshes: WebniteMesh[];
  visible: boolean;
  scaleY: number;
  webniteAttached: boolean;
}

interface LoadedCatalogBatch {
  readonly assetId: string;
  readonly batchKey: string;
  readonly geometry: WebniteGeometry;
  readonly materialOptions: WebniteMaterialOptions;
  readonly manifest: CatalogAssetManifest;
}

const NIGHT_WINDOW_TINTS: readonly [number, number, number][] = [
  [1.0, 0.796, 0.478], // warm cozy amber
  [1.0, 0.71, 0.36], // golden lamp
  [1.0, 0.91, 0.714], // soft warm cream
  [0.957, 0.949, 0.882], // crisp office ivory
  [0.643, 0.831, 1.0], // occasional cool monitor glow
];

/**
 * Classify a procedural building shell into a semantic architectural surface bucket
 * using the building's `StyleGrammar`, chosen `materialPaletteName`, and `shell.role`.
 */
export function classifyShellBucket(
  compiled: CompiledBuilding,
  shell: ProceduralShellMesh
): ShellMaterialBucket {
  const g = compiled.grammar;
  const gId = g.id.toLowerCase();
  const pal = (compiled.stats.materialPaletteName ?? '').toLowerCase();
  const sub = (compiled.stats.subStyleName ?? '').toLowerCase();
  const sf = g.massing.singleFamily;
  const isSingleFamily = compiled.program.occupancy === 'single_family' || Boolean(sf);

  switch (shell.role) {
    case 'metal_trim':
      return 'metal';
    case 'lit_interior_emissive':
      return 'emissive';
    case 'trim_sweep':
      return 'trim';
    case 'balcony_slab':
      return 'concrete';
    case 'deck_surface':
      return isSingleFamily ? 'wood_cladding' : 'concrete';
    case 'roof': {
      const roofType = g.massing.defaultRoofType;
      if (roofType === 'flat_parapet' || roofType === 'rooftop_deck') {
        return 'roof_membrane';
      }
      if (
        roofType === 'mansard' ||
        sf?.massingStyle === 'second_empire_house' ||
        sf?.massingStyle === 'victorian_turret' ||
        pal.includes('slate')
      ) {
        return 'roof_slate';
      }
      return 'roof_shingle';
    }
    case 'base_wall': {
      if (isSingleFamily) {
        if (pal.includes('stone') || pal.includes('fieldstone') || pal.includes('granite')) {
          return 'limestone';
        }
        if (sf?.massingStyle === 'craftsman_bungalow' || sf?.massingStyle === 'victorian_turret') {
          return 'limestone';
        }
        return 'brick';
      }
      if (g.wallSystem === 'curtain_wall' || g.era === 'modern') {
        return 'concrete';
      }
      if (g.massing.baseCladdingMode === 'matching_brick_piers') {
        if (gId.includes('italianate') && !pal.includes('raw')) {
          return 'painted_brick';
        }
        return 'brick';
      }
      if (gId.includes('italianate') && !pal.includes('raw')) {
        return 'painted_brick';
      }
      if (pal.includes('brick') && !pal.includes('limestone') && !pal.includes('stone')) {
        return 'brick';
      }
      return 'limestone';
    }
    case 'exterior_wall': {
      if (isSingleFamily) {
        if (sf?.massingStyle === 'bilevel' || sf?.verticalSidingRelief) {
          if (pal.includes('aluminum') || pal.includes('clapboard')) {
            return 'wood_cladding';
          }
          return 'vertical_siding';
        }
        if (
          pal.includes('all brick') ||
          pal.includes('traditional red brick') ||
          pal.includes('pressed brick facade') ||
          pal.includes('dark brick') ||
          pal.includes('red brick foursquare')
        ) {
          return 'brick';
        }
        if (pal.includes('stucco') || pal.includes('plaster')) {
          return 'stucco';
        }
        if (
          sf?.massingStyle === 'craftsman_bungalow' ||
          sf?.massingStyle === 'victorian_turret' ||
          pal.includes('shingle') ||
          pal.includes('shake') ||
          pal.includes('cedar')
        ) {
          return 'wood_shingle';
        }
        return 'wood_cladding';
      }

      if (g.wallSystem === 'curtain_wall' || g.era === 'modern') {
        if (pal.includes('stucco') || pal.includes('plaster') || pal.includes('warm white')) {
          return 'stucco';
        }
        return 'concrete';
      }

      if (gId.includes('italianate') || pal.includes('painted brick')) {
        return pal.includes('raw') ? 'brick' : 'painted_brick';
      }

      if (
        gId.includes('civic_1920s') ||
        pal.includes('limestone') ||
        pal.includes('brownstone') ||
        pal.includes('sandstone') ||
        pal.includes('terracotta') ||
        sub.includes('beaux')
      ) {
        if (pal.includes('brick') && !pal.includes('limestone') && !pal.includes('sandstone')) {
          return 'brick';
        }
        return 'limestone';
      }

      if (pal.includes('stucco') || pal.includes('plaster')) {
        return 'stucco';
      }

      return 'brick';
    }
    default:
      return 'interior';
  }
}

/**
 * Projects stretch-free architectural meter-scale UVs onto a building shell geometry in local
 * building space using an analytic tangent frame matching world-space architectural shaders:
 * - Vertical walls & sloped roofs (`|ny| < 0.99`): `T = (-nz, 0, nx) / hypot(nx, nz)`,
 *   `B = normalize(cross(T, N))` (flipped upward when `ny < 0`), `u = dot(P, T)`, `v = dot(P, B)`.
 * - Flat horizontal slabs/roofs (`|ny| >= 0.99`): `u = x`, `v = z`.
 */
export function projectArchitecturalMeterUvs(geometry: THREE.BufferGeometry): void {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  const normAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!posAttr || !normAttr) return;

  const count = posAttr.count;
  const uvArr = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);
    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);
    const hLen = Math.hypot(nx, nz);

    if (Math.abs(ny) >= 0.99 || hLen < 1e-4) {
      uvArr[i * 2] = px;
      uvArr[i * 2 + 1] = pz;
    } else {
      const tx = -nz / hLen;
      const tz = nx / hLen;
      // B = cross(T, N) = (-tz * ny, hLen, tx * ny); already unit length if N is unit length
      let bx = -tz * ny;
      let by = hLen;
      let bz = tx * ny;
      if (ny < 0) {
        bx = -bx;
        by = -by;
        bz = -bz;
      }
      const bLen = Math.hypot(bx, by, bz) || 1;
      bx /= bLen;
      by /= bLen;
      bz /= bLen;
      uvArr[i * 2] = px * tx + pz * tz;
      uvArr[i * 2 + 1] = px * bx + py * by + pz * bz;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
}

function mergeBucketShells(
  shells: CompiledBuilding['shells']
): THREE.BufferGeometry | null {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const s of shells) {
    if (s.mesh.indices.length < 3) continue;
    totalVerts += s.mesh.positions.length / 3;
    totalIndices += s.mesh.indices.length;
  }
  if (totalVerts === 0 || totalIndices === 0) return null;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const s of shells) {
    const m = s.mesh;
    if (m.indices.length < 3) continue;
    const vCount = m.positions.length / 3;
    positions.set(m.positions, vOffset * 3);
    normals.set(m.normals, vOffset * 3);
    const [r, g, b] = s.color;
    for (let k = 0; k < vCount; k++) {
      const ci = (vOffset + k) * 3;
      colors[ci] = r;
      colors[ci + 1] = g;
      colors[ci + 2] = b;
    }
    for (let k = 0; k < m.indices.length; k++) {
      indices[iOffset + k] = m.indices[k] + vOffset;
    }
    vOffset += vCount;
    iOffset += m.indices.length;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  projectArchitecturalMeterUvs(geo);
  geo.computeBoundingSphere();
  return geo;
}

function writePaneEmissive(
  arr: Float32Array,
  paneIdx: number,
  lit: boolean,
  colorIdx: number
): void {
  const c = NIGHT_WINDOW_TINTS[colorIdx % NIGHT_WINDOW_TINTS.length];
  const r = lit ? c[0] : 0;
  const g = lit ? c[1] : 0;
  const b = lit ? c[2] : 0;
  const base = paneIdx * 6 * 3;
  for (let v = 0; v < 6; v++) {
    arr[base + v * 3] = r;
    arr[base + v * 3 + 1] = g;
    arr[base + v * 3 + 2] = b;
  }
}

function getTargetLitChance(occupancy: string, nightFactor: number): number {
  const n = Math.max(0, Math.min(1, nightFactor));
  if (n <= 0.02) return 0;
  if (occupancy === 'commercial') return 0.25 + n * 0.35;
  if (occupancy === 'mixed_use') return 0.32 + n * 0.38;
  return 0.36 + n * 0.42;
}

/**
 * City-scale dual-mode building manager for `web-architect`:
 * - Shares ONE GPU Webnite indirect batch per catalog `assetId` across all buildings in the city
 *   (no per-building batch explosion, instant add/remove/upgrade).
 * - Renders Realism architectural shells using 6 shared vertex-colored materials with optional
 *   material/geometry hooks (e.g. WebSubstrate snow/rain & WebLumen GI).
 * - Renders Stylized / Cartoon mode with zero Webnite usage (1 flat-shaded mesh + twinkling
 *   window mesh per building), toggling instantaneously at runtime with identical footprints/roofs!
 */
export class WebArchitectCityManager {
  readonly group = new THREE.Group();
  private readonly webnite: WebniteSystemLike | null;
  private readonly catalog: CatalogRegistryLike;
  private readonly catalogWniteBaseUrl?: string;
  private readonly defaultBatchCapacity: number;
  private readonly stylizedOptions: StylizedBuildingOptions;
  private readonly onShellGeometryCreated?: (
    bucket: ShellMaterialBucket,
    geometry: THREE.BufferGeometry
  ) => void;
  private readonly onWindowGeometryCreated?: (
    buildingId: string,
    compiled: CompiledBuilding,
    geometry: THREE.BufferGeometry,
    paneCount: number
  ) => void;
  private readonly customizeCatalogMaterial?: (
    manifest: CatalogAssetManifest,
    options: WebniteMaterialOptions
  ) => WebniteMaterialOptions | void;

  private readonly uNightFactor = uniform(0.0);
  private readonly shellMaterials: Record<ShellMaterialBucket, MeshStandardNodeMaterial>;
  private readonly realismWindowMat: MeshStandardNodeMaterial;
  private readonly stylizedSolidMat: THREE.Material;
  private readonly stylizedWindowMat: THREE.Material;
  private readonly ownsStylizedSolidMat: boolean;
  private readonly ownsStylizedWindowMat: boolean;

  private readonly catalogBatches = new Map<string, LoadedCatalogBatch>();
  private readonly buildings = new Map<string, InternalBuildingRecord>();
  private renderMode: BuildingRenderMode;
  private nightFactor = 0;
  private prewarmVisible = false;

  constructor(options: WebArchitectCityManagerOptions) {
    this.group.name = 'WebArchitectCityManager';
    this.webnite = options.webnite ?? null;
    this.catalog = options.catalog;
    this.catalogWniteBaseUrl = options.catalogWniteBaseUrl?.replace(/\/+$/, '');
    this.defaultBatchCapacity = Math.max(32, options.defaultCatalogBatchCapacity ?? 256);
    this.stylizedOptions = options.stylizedOptions ?? {};
    this.onShellGeometryCreated = options.onShellGeometryCreated;
    this.onWindowGeometryCreated = options.onWindowGeometryCreated;
    this.customizeCatalogMaterial = options.customizeCatalogMaterial;
    this.renderMode = options.initialRenderMode ?? (this.webnite ? 'realism' : 'stylized');

    const makeShellMat = (
      roughness: number,
      metalness: number,
      side: THREE.Side = THREE.FrontSide
    ) =>
      new MeshStandardNodeMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness,
        metalness,
        side,
      });

    const emissiveMat = makeShellMat(0.8, 0.0);
    emissiveMat.emissiveNode = attribute('color', 'vec3').mul(
      float(0.15).add(this.uNightFactor.mul(1.75))
    );

    this.shellMaterials = {
      brick: makeShellMat(0.86, 0.02),
      painted_brick: makeShellMat(0.76, 0.03),
      limestone: makeShellMat(0.84, 0.02),
      stucco: makeShellMat(0.88, 0.01),
      concrete: makeShellMat(0.82, 0.04),
      wood_cladding: makeShellMat(0.80, 0.02),
      wood_shingle: makeShellMat(0.85, 0.02),
      vertical_siding: makeShellMat(0.82, 0.02),
      roof_shingle: makeShellMat(0.86, 0.03),
      roof_slate: makeShellMat(0.74, 0.06),
      roof_membrane: makeShellMat(0.84, 0.03),
      trim: makeShellMat(0.74, 0.04),
      metal: makeShellMat(0.36, 0.72),
      interior: makeShellMat(0.9, 0.0, THREE.DoubleSide),
      emissive: emissiveMat,
    };

    if (options.customizeShellMaterial) {
      for (const bucket of Object.keys(this.shellMaterials) as ShellMaterialBucket[]) {
        options.customizeShellMaterial(bucket, this.shellMaterials[bucket]);
      }
    }

    this.realismWindowMat = new MeshStandardNodeMaterial({
      color: '#26384b',
      roughness: 0.14,
      metalness: 0.44,
      side: THREE.DoubleSide,
    });
    this.realismWindowMat.emissiveNode = attribute('aWindowEmissive', 'vec3').mul(
      this.uNightFactor.mul(1.85)
    );
    options.customizeGlassMaterial?.(this.realismWindowMat, {
      uNightFactor: this.uNightFactor,
    });

    if (options.stylizedSolidMaterial) {
      this.stylizedSolidMat = options.stylizedSolidMaterial;
      this.ownsStylizedSolidMat = false;
    } else {
      this.stylizedSolidMat = createStylizedSolidMaterial();
      this.ownsStylizedSolidMat = true;
    }

    if (options.stylizedWindowMaterial) {
      this.stylizedWindowMat = options.stylizedWindowMaterial;
      this.ownsStylizedWindowMat = false;
    } else {
      const mat = new MeshStandardNodeMaterial({
        color: '#4a607a',
        roughness: 0.22,
        metalness: 0.15,
        side: THREE.DoubleSide,
      });
      mat.emissiveNode = attribute('aWindowEmissive', 'vec3').mul(
        this.uNightFactor.mul(1.65)
      );
      this.stylizedWindowMat = mat;
      this.ownsStylizedWindowMat = true;
    }
  }

  getRenderMode(): BuildingRenderMode {
    return this.renderMode;
  }

  setRenderMode(mode: BuildingRenderMode): void {
    const resolved: BuildingRenderMode = mode === 'realism' && this.webnite ? 'realism' : 'stylized';
    if (this.renderMode === resolved) {
      // Still sync visibility in case buildings were added before mode init
      this.syncAllVisibility();
      return;
    }
    this.renderMode = resolved;
    this.syncAllVisibility();
  }

  /** Number of unique catalog micro-mesh Webnite batches currently loaded & registered. */
  getLoadedCatalogCount(): number {
    return this.catalogBatches.size;
  }

  getTotalCatalogCount(): number {
    return this.catalog.listManifests().length;
  }

  getBuildingCount(): number {
    return this.buildings.size;
  }

  getActiveWebniteInstanceCount(): number {
    let total = 0;
    for (const rec of this.buildings.values()) {
      for (const m of rec.webniteMeshes) {
        if (m.visible) total++;
      }
    }
    return total;
  }

  /**
   * Collect all unique catalog `assetId`s currently referenced by registered buildings.
   */
  getReferencedCatalogAssetIds(): string[] {
    const ids = new Set<string>();
    for (const rec of this.buildings.values()) {
      for (const inst of rec.compiled.instances) {
        if (this.catalog.getManifest(inst.assetId)) {
          ids.add(inst.assetId);
        }
      }
    }
    return [...ids];
  }

  /**
   * Pre-fetch (from `.wnite` URLs when configured, else build via `buildClusterDAG`) and
   * pre-register shared city-wide Webnite batches for the given catalog assets (defaults to
   * all catalog assets referenced by current buildings, or the full catalog if `all = true`).
   */
  async preloadCatalogAssets(
    options: {
      readonly assetIds?: readonly string[];
      readonly all?: boolean;
      readonly concurrency?: number;
      readonly onProgress?: (loaded: number, total: number) => void;
    } = {}
  ): Promise<void> {
    if (!this.webnite) return;

    const targetIds = options.assetIds
      ? [...new Set(options.assetIds)]
      : options.all
        ? this.catalog.listManifests().map((m) => m.id)
        : this.getReferencedCatalogAssetIds();

    const toLoad = targetIds.filter(
      (id) => !this.catalogBatches.has(id) && this.catalog.getManifest(id) !== undefined
    );
    const total = toLoad.length;
    if (total === 0) {
      options.onProgress?.(0, 0);
      this.syncAllPendingWebniteInstances();
      return;
    }

    let loaded = 0;
    const concurrency = Math.max(1, Math.min(12, options.concurrency ?? 8));
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < toLoad.length) {
        const assetId = toLoad[cursor++];
        try {
          await this.ensureCatalogBatch(assetId);
        } catch (err) {
          console.warn(`[WebArchitectCityManager] Failed to load catalog asset '${assetId}':`, err);
        } finally {
          loaded++;
          options.onProgress?.(loaded, total);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
    this.syncAllPendingWebniteInstances();
  }

  private async ensureCatalogBatch(assetId: string): Promise<LoadedCatalogBatch | null> {
    const existing = this.catalogBatches.get(assetId);
    if (existing) return existing;
    if (!this.webnite) return null;

    const manifest = this.catalog.getManifest(assetId);
    if (!manifest) return null;

    let geometry: WebniteGeometry | null = null;

    if (this.catalogWniteBaseUrl && typeof fetch !== 'undefined') {
      const url = `${this.catalogWniteBaseUrl}/${assetId}.wnite`;
      try {
        geometry = await WebniteGeometry.load(url);
      } catch {
        geometry = null;
      }
    }

    if (!geometry) {
      const raw = await this.catalog.loadMesh(assetId);
      const dag = await buildClusterDAG(raw, {
        normalWeight: 0.35,
        uvWeight: 0.02,
      });
      geometry = new WebniteGeometry(dag);
    }

    const batchKey = `webarch:cat:${assetId}`;
    // Flush wall ornaments/windows/doors sit directly on shadow-casting building shells and don't
    // need duplicate directional shadow-map passes; projecting masses keep full shadow casting.
    const cat = manifest.category;
    const castsShadow =
      cat === 'awning' ||
      cat === 'balcony_railing' ||
      cat === 'balcony_bracket' ||
      cat === 'fire_escape' ||
      cat === 'rooftop_water_tower' ||
      cat === 'rooftop_pergola' ||
      cat === 'rooftop_hvac' ||
      cat === 'rooftop_chimney' ||
      cat === 'dormer';
    let materialOptions: WebniteMaterialOptions = {
      color: 0xffffff,
      useInstanceColor: true,
      roughness: manifest.roughness,
      metalness: manifest.metalness,
      castShadow: castsShadow,
      receiveShadow: true,
    };
    if (this.customizeCatalogMaterial) {
      const next = this.customizeCatalogMaterial(manifest, materialOptions);
      if (next) {
        materialOptions = next;
      }
    }

    this.webnite.registerBatch(batchKey, geometry, materialOptions, this.defaultBatchCapacity);

    const entry: LoadedCatalogBatch = {
      assetId,
      batchKey,
      geometry,
      materialOptions,
      manifest,
    };
    this.catalogBatches.set(assetId, entry);
    return entry;
  }

  /**
   * Register a compiled `web-architect` building into the city at the given world position
   * and street-aligned Y rotation, generating both its Realism shell/Webnite representation
   * and its zero-Webnite Stylized / Cartoon representation.
   */
  addBuilding(
    id: string,
    compiled: CompiledBuilding,
    placement: CityBuildingPlacement
  ): CityBuildingHandle {
    if (this.buildings.has(id)) {
      this.removeBuilding(id);
    }

    const [px, py, pz] = placement.position;
    const rotY = placement.rotationY ?? 0;
    const baseScale =
      placement.scale !== undefined && Number.isFinite(placement.scale) && placement.scale > 0.1
        ? placement.scale
        : 1.0;
    const visible = placement.visible ?? true;
    const importance = placement.importance ?? 1.0;

    const rootGroup = new THREE.Group();
    rootGroup.name = `WebArchBuilding_${id}`;
    rootGroup.position.set(px, py, pz);
    rootGroup.rotation.set(0, rotY, 0);
    rootGroup.scale.set(baseScale, baseScale, baseScale);

    const realismGroup = new THREE.Group();
    realismGroup.name = 'RealismShells';
    const stylizedGroup = new THREE.Group();
    stylizedGroup.name = 'StylizedMeshes';
    rootGroup.add(realismGroup, stylizedGroup);

    const geometries: THREE.BufferGeometry[] = [];

    // 1. Build Realism shell meshes grouped into shared semantic material buckets
    const shellsByBucket = new Map<ShellMaterialBucket, CompiledBuilding['shells']>();
    for (const shell of compiled.shells) {
      if (shell.mesh.indices.length < 3) continue;
      const bucket = classifyShellBucket(compiled, shell);
      let list = shellsByBucket.get(bucket);
      if (!list) {
        list = [];
        shellsByBucket.set(bucket, list);
      }
      list.push(shell);
    }

    for (const [bucket, bucketShells] of shellsByBucket) {
      const geo = mergeBucketShells(bucketShells);
      if (!geo) continue;
      this.onShellGeometryCreated?.(bucket, geo);
      geometries.push(geo);
      const mesh = new THREE.Mesh(geo, this.shellMaterials[bucket]);
      mesh.castShadow = bucket !== 'emissive' && bucket !== 'interior';
      mesh.receiveShadow = bucket !== 'emissive';
      realismGroup.add(mesh);
    }

    // 2. Build Stylized / Cartoon flat-shaded solid mesh + shared non-indexed window panes
    const stylized = buildStylizedBuildingGeometry(compiled, this.catalog, this.stylizedOptions);
    geometries.push(stylized.solidGeometry);
    const stylizedSolidMesh = new THREE.Mesh(stylized.solidGeometry, this.stylizedSolidMat);
    stylizedSolidMesh.castShadow = true;
    stylizedSolidMesh.receiveShadow = true;
    stylizedGroup.add(stylizedSolidMesh);

    let windowTwinkle: BuildingWindowTwinkle | null = null;
    if (stylized.windowGeometry) {
      const winGeo = stylized.windowGeometry;
      geometries.push(winGeo);
      windowTwinkle = this.initWindowTwinkle(
        winGeo,
        stylized.windowPaneCount,
        compiled.program.occupancy,
        compiled.program.seed
      );
      this.onWindowGeometryCreated?.(id, compiled, winGeo, stylized.windowPaneCount);
      const realismWinMesh = new THREE.Mesh(winGeo, this.realismWindowMat);
      realismWinMesh.castShadow = false;
      realismWinMesh.receiveShadow = true;
      realismGroup.add(realismWinMesh);

      const stylizedWinMesh = new THREE.Mesh(winGeo, this.stylizedWindowMat);
      stylizedWinMesh.castShadow = false;
      stylizedWinMesh.receiveShadow = true;
      stylizedGroup.add(stylizedWinMesh);
    }

    const worldMatrix = new THREE.Matrix4().compose(
      new THREE.Vector3(px, py, pz),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
      new THREE.Vector3(baseScale, baseScale, baseScale)
    );

    const record: InternalBuildingRecord = {
      id,
      compiled,
      rootGroup,
      realismGroup,
      stylizedGroup,
      worldMatrix,
      baseScale,
      importance,
      geometries,
      windowTwinkle,
      webniteMeshes: [],
      visible,
      scaleY: 1,
      webniteAttached: false,
    };

    this.buildings.set(id, record);
    this.group.add(rootGroup);

    // Attach Webnite catalog instances immediately for any already-loaded batches (and kick off
    // lazy async loading for any newly encountered mid-session asset!)
    this.attachWebniteInstances(record);
    this.syncRecordVisibility(record);

    if (this.webnite && !record.webniteAttached) {
      const missing: string[] = [];
      for (const inst of compiled.instances) {
        if (!this.catalogBatches.has(inst.assetId) && this.catalog.getManifest(inst.assetId)) {
          missing.push(inst.assetId);
        }
      }
      if (missing.length > 0 && this.catalogBatches.size > 0) {
        // After initial preload, lazily load any new asset needed by a newly upgraded building
        void this.preloadCatalogAssets({ assetIds: missing });
      }
    }

    return {
      id,
      compiled,
      rootGroup,
      realismGroup,
      stylizedGroup,
      setVisible: (nextVisible: boolean) => {
        if (record.visible === nextVisible) return;
        record.visible = nextVisible;
        this.syncRecordVisibility(record);
      },
      setScaleY: (scaleY: number) => {
        if (Math.abs(record.scaleY - scaleY) < 1e-4) return;
        record.scaleY = scaleY;
        record.rootGroup.scale.set(
          record.baseScale,
          record.baseScale * scaleY,
          record.baseScale
        );
        this.updateWebniteInstanceMatrices(record);
      },
      getWebniteInstanceCount: () => record.webniteMeshes.length,
    };
  }

  private initWindowTwinkle(
    geo: THREE.BufferGeometry,
    paneCount: number,
    occupancy: string,
    seed: number
  ): BuildingWindowTwinkle {
    const vertCount = geo.getAttribute('position').count;
    const emissiveArr = new Float32Array(vertCount * 3);
    const emissiveAttr = new THREE.BufferAttribute(emissiveArr, 3);
    geo.setAttribute('aWindowEmissive', emissiveAttr);

    const rng = new SeededRandom(seed * 31 + 17);
    const paneLit = new Uint8Array(paneCount);
    const paneColorIdx = new Uint8Array(paneCount);
    const paneTimer = new Float32Array(paneCount);
    const initialChance = getTargetLitChance(occupancy, Math.max(0.55, this.nightFactor));

    for (let p = 0; p < paneCount; p++) {
      const r = rng.next();
      let colorIdx = 0;
      if (occupancy === 'commercial') {
        colorIdx = r < 0.34 ? 3 : r < 0.68 ? 2 : r < 0.88 ? 0 : 4;
      } else {
        colorIdx = r < 0.42 ? 0 : r < 0.72 ? 1 : r < 0.9 ? 2 : 4;
      }
      paneColorIdx[p] = colorIdx;
      paneLit[p] = rng.next() < initialChance ? 1 : 0;
      paneTimer[p] = rng.range(40, 220);
      writePaneEmissive(emissiveArr, p, paneLit[p] === 1, colorIdx);
    }

    emissiveAttr.needsUpdate = true;
    return {
      paneCount,
      paneLit,
      paneColorIdx,
      paneTimer,
      emissiveAttr,
      rng,
      occupancy,
    };
  }

  private attachWebniteInstances(record: InternalBuildingRecord): void {
    if (!this.webnite || record.webniteAttached) return;

    const instances = record.compiled.instances;
    if (instances.length === 0) {
      record.webniteAttached = true;
      return;
    }

    // Wait until every referenced valid catalog asset is loaded so we attach once cleanly
    for (const inst of instances) {
      if (this.catalog.getManifest(inst.assetId) && !this.catalogBatches.has(inst.assetId)) {
        return;
      }
    }

    const localMat = new THREE.Matrix4();
    const composed = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();

    const newlyCreated: WebniteMesh[] = [];
    for (const inst of instances) {
      const batch = this.catalogBatches.get(inst.assetId);
      if (!batch) continue;

      const mesh = new WebniteMesh(batch.geometry, batch.materialOptions, batch.batchKey);
      const col: RGBTuple = inst.color ?? batch.manifest.defaultColor ?? [0.78, 0.77, 0.74];
      mesh.color.setRGB(col[0], col[1], col[2]);
      // Secondary small ornaments shed first at aerial distance while staying crisp up close
      const mCat = batch.manifest.category;
      const catWeight =
        mCat === 'cornice_bracket' ||
        mCat === 'sconce' ||
        mCat === 'window_accessory' ||
        mCat === 'facade_ornament' ||
        mCat === 'gable_vent' ||
        mCat === 'rooftop_vent'
          ? 0.55
          : 1.0;
      mesh.importance = record.importance * catWeight;
      if (inst.customParam !== undefined) {
        mesh.customParam = inst.customParam;
      }

      localMat.fromArray(inst.matrix);
      composed.multiplyMatrices(record.worldMatrix, localMat);
      composed.decompose(pos, quat, scl);
      mesh.position.copy(pos);
      mesh.quaternion.copy(quat);
      mesh.scale.copy(scl);
      mesh.updateMatrixWorld(true);
      mesh.matrixAutoUpdate = false;
      (mesh as { staticTransform?: boolean }).staticTransform = true;
      mesh.visible = record.visible && this.renderMode === 'realism';

      newlyCreated.push(mesh);
      record.webniteMeshes.push(mesh);
    }

    if (newlyCreated.length > 0) {
      if (typeof this.webnite.addMany === 'function') {
        this.webnite.addMany(newlyCreated);
      } else {
        for (const m of newlyCreated) {
          this.webnite.add(m);
        }
      }
    }

    record.webniteAttached = true;
  }

  private updateWebniteInstanceMatrices(record: InternalBuildingRecord): void {
    if (record.webniteMeshes.length === 0) return;
    const scaleMat = new THREE.Matrix4().makeScale(1, record.scaleY, 1);
    const scaledWorld = new THREE.Matrix4().multiplyMatrices(record.worldMatrix, scaleMat);
    const localMat = new THREE.Matrix4();
    const composed = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();

    let meshIdx = 0;
    const dirtyKeys = new Set<string>();
    for (const inst of record.compiled.instances) {
      if (!this.catalogBatches.has(inst.assetId)) continue;
      const mesh = record.webniteMeshes[meshIdx++];
      if (!mesh) break;
      localMat.fromArray(inst.matrix);
      composed.multiplyMatrices(scaledWorld, localMat);
      composed.decompose(pos, quat, scl);
      mesh.position.copy(pos);
      mesh.quaternion.copy(quat);
      mesh.scale.copy(scl);
      mesh.updateMatrix();
      mesh.updateMatrixWorld(true);
      dirtyKeys.add(mesh.batchKey);
    }
    const markDirty = (this.webnite as { markStaticDirty?: (k?: string) => void } | null)
      ?.markStaticDirty;
    if (markDirty) {
      for (const k of dirtyKeys) markDirty.call(this.webnite, k);
    }
  }

  private syncAllPendingWebniteInstances(): void {
    for (const rec of this.buildings.values()) {
      if (!rec.webniteAttached) {
        this.attachWebniteInstances(rec);
        this.syncRecordVisibility(rec);
      }
    }
  }

  /** Temporarily reveal both Realism and Stylized meshes during async WebGPU shader prewarming. */
  setPrewarmVisible(forceVisible: boolean): void {
    this.prewarmVisible = forceVisible;
    this.syncAllVisibility();
  }

  private syncRecordVisibility(record: InternalBuildingRecord): void {
    const showRealism = this.prewarmVisible || (record.visible && this.renderMode === 'realism');
    const showStylized = this.prewarmVisible || (record.visible && this.renderMode === 'stylized');
    record.realismGroup.visible = showRealism;
    record.stylizedGroup.visible = showStylized;
    const showWebnite = record.visible && this.renderMode === 'realism';
    let anyChanged = false;
    for (const m of record.webniteMeshes) {
      if (m.visible !== showWebnite) {
        m.visible = showWebnite;
        anyChanged = true;
      }
    }
    if (anyChanged) {
      (this.webnite as { markStaticDirty?: () => void } | null)?.markStaticDirty?.();
    }
  }

  private syncAllVisibility(): void {
    for (const rec of this.buildings.values()) {
      this.syncRecordVisibility(rec);
    }
  }

  /**
   * Update dusk/night window lighting intensity `[0..1]` and gently twinkle individual windows.
   */
  updateNightLighting(nightFactor: number, dtSeconds = 0): void {
    this.nightFactor = Math.max(0, Math.min(1, nightFactor));
    this.uNightFactor.value = this.nightFactor;

    if (dtSeconds <= 0 || this.nightFactor < 0.05) return;

    for (const rec of this.buildings.values()) {
      if (!rec.visible || !rec.windowTwinkle) continue;
      const tw = rec.windowTwinkle;
      const targetChance = getTargetLitChance(tw.occupancy, this.nightFactor);
      const arr = tw.emissiveAttr.array as Float32Array;
      let dirty = false;
      for (let p = 0; p < tw.paneCount; p++) {
        tw.paneTimer[p] -= dtSeconds;
        if (tw.paneTimer[p] <= 0) {
          tw.paneTimer[p] = tw.rng.range(45, 220);
          const nextLit = tw.rng.next() < targetChance ? 1 : 0;
          if (nextLit !== tw.paneLit[p]) {
            tw.paneLit[p] = nextLit;
            writePaneEmissive(arr, p, nextLit === 1, tw.paneColorIdx[p]);
            dirty = true;
          }
        }
      }
      if (dirty) {
        tw.emissiveAttr.needsUpdate = true;
      }
    }
  }

  removeBuilding(id: string): void {
    const rec = this.buildings.get(id);
    if (!rec) return;
    this.group.remove(rec.rootGroup);
    if (this.webnite) {
      for (const m of rec.webniteMeshes) {
        this.webnite.remove(m);
      }
    }
    for (const geo of rec.geometries) {
      geo.dispose();
    }
    this.buildings.delete(id);
  }

  dispose(): void {
    for (const id of [...this.buildings.keys()]) {
      this.removeBuilding(id);
    }
    for (const mat of Object.values(this.shellMaterials)) {
      mat.dispose();
    }
    this.realismWindowMat.dispose();
    if (this.ownsStylizedSolidMat) this.stylizedSolidMat.dispose();
    if (this.ownsStylizedWindowMat) this.stylizedWindowMat.dispose();
    this.catalogBatches.clear();
  }
}
