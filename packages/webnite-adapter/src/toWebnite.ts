import * as THREE from 'three';
import { MeshPhysicalNodeMaterial } from 'three/webgpu';
import { float, positionWorld, select, uniform, vec3 } from 'three/tsl';
import {
  WebniteAssembly,
  WebniteAssemblyBlueprint,
  WebniteGeometry,
  type AssemblyPartPlacement,
  type WebniteAssemblyPartSpec,
  type WebniteMaterialOptions,
  type WebniteSystem,
} from 'webnite';
import { buildClusterDAG } from 'webnite/preprocess';
import type { CatalogRegistry } from '@web-architect/catalog';
import type { CompiledBuilding, RawMeshData } from '@web-architect/core';

export interface WebniteBuildingProgress {
  readonly stage: string;
  readonly completed: number;
  readonly total: number;
}

export interface WebniteBuildingBuildOptions {
  /** Shared cache of pre-clusterized catalog part WebniteGeometries (reused across buildings!). */
  catalogGeometryCache?: Map<string, WebniteGeometry>;
  /** Maximum dynamic interior Three.js point lights spawned per building (default 14). */
  maxDynamicInteriorLights?: number;
  /** Initial vertical cutaway plane Y height in meters (default 1e6 = disabled). */
  initialCutawayY?: number;
  /** Yield to the browser event loop between DAG builds so loading UI/animations stay smooth. */
  yieldBetweenSteps?: boolean;
  /** Optional progress callback invoked as shell and catalog Cluster DAGs are built. */
  onProgress?: (info: WebniteBuildingProgress) => void;
  /** Optional world-space [x, y, z] translation for placing multiple buildings along a city block/corridor. */
  worldPosition?: readonly [number, number, number];
}

export interface WebniteBuildingInstance {
  readonly building: CompiledBuilding;
  readonly blueprint: WebniteAssemblyBlueprint;
  readonly assembly: WebniteAssembly;
  /** Group holding physical translucent window glass & dynamic interior point lights. */
  readonly extrasGroup: THREE.Group;
  /** Shared TSL uniform controlling horizontal cutaway slicing across all opaque + glass parts. */
  readonly cutawayYUniform: ReturnType<typeof uniform>;
  /** Update cutaway elevation in meters (`Infinity` / `1e6` disables cutaway). */
  setCutawayY(y: number): void;
  /** Update dusk/night interior lighting intensity `[0..1]` (0 = daylight, 1 = night lit windows). */
  setNightFactor(factor: number): void;
  /** Cleanly detach from WebniteSystem and dispose unique building GPU buffers. */
  dispose(system: WebniteSystem): void;
}

function rawMeshToBufferGeometry(raw: RawMeshData): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(raw.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(raw.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(raw.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(raw.indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Compile a renderer-agnostic `CompiledBuilding` into a live `WebniteAssembly` + physical window
 * glass + per-room interior lights ready for `WebniteSystem`.
 */
export async function createWebniteBuilding(
  building: CompiledBuilding,
  catalog: CatalogRegistry,
  options: WebniteBuildingBuildOptions = {}
): Promise<WebniteBuildingInstance> {
  const cache = options.catalogGeometryCache ?? new Map<string, WebniteGeometry>();
  const cutawayYUniform = uniform(options.initialCutawayY ?? 1e6);
  const nightUniform = uniform(0.25);

  const installCutawayHook = (
    isEmissiveInterior = false,
    baseEmissiveColor?: readonly [number, number, number],
    baseEmissiveIntensity = 1.0
  ): WebniteMaterialOptions['customizeMaterial'] => {
    return (material, ctx) => {
      const mat = material as any;
      mat.alphaTest = 0.5;
      mat.opacityNode = select(
        ctx.vWorldPosition.y.greaterThan(cutawayYUniform),
        float(0.0),
        float(1.0)
      );
      if (isEmissiveInterior && baseEmissiveColor) {
        mat.emissiveIntensity = baseEmissiveIntensity;
        // Scale interior glow smoothly between daylight (subtle) and night (vivid)
        mat.emissiveNode = vec3(
          baseEmissiveColor[0],
          baseEmissiveColor[1],
          baseEmissiveColor[2]
        ).mul(float(baseEmissiveIntensity).mul(float(0.25).add(nightUniform.mul(1.85))));
      }
    };
  };

  const parts: WebniteAssemblyPartSpec[] = [];
  const placements: AssemblyPartPlacement[] = [];
  const identityMat = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const buildStamp = `${building.id}_${building.seed}_${Math.random().toString(36).slice(2, 7)}`;

  const yieldStep = async (): Promise<void> => {
    if (!options.yieldBetweenSteps) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  };

  // Pre-count total DAG construction steps for smooth progress reporting
  const validShells = building.shells.filter((s) => s.mesh.indices.length >= 3);
  const assetCounts = new Map<string, number>();
  for (const inst of building.instances) {
    assetCounts.set(inst.assetId, (assetCounts.get(inst.assetId) ?? 0) + 1);
  }
  let uncachedCatalogCount = 0;
  for (const assetId of assetCounts.keys()) {
    if (!cache.has(assetId) && catalog.getManifest(assetId)) {
      uncachedCatalogCount++;
    }
  }
  const totalSteps = Math.max(1, validShells.length + uncachedCatalogCount);
  let completedSteps = 0;

  // 1. Clusterize each unique procedural shell mesh into a Webnite Cluster DAG
  for (const shell of validShells) {
    options.onProgress?.({
      stage: `Building Cluster DAG: ${shell.key.replace(/_/g, ' ')}`,
      completed: completedSteps,
      total: totalSteps,
    });
    await yieldStep();

    const shellTris = shell.mesh.indices.length / 3;
    const isExactSilhouetteShell =
      shellTris <= 2500 ||
      shell.role === 'roof' ||
      shell.role === 'trim_sweep' ||
      shell.role === 'deck_surface' ||
      shell.role === 'balcony_slab' ||
      shell.role === 'floor_slab' ||
      shell.role === 'ceiling' ||
      shell.role === 'stair_core' ||
      shell.role === 'lit_interior_emissive';

    const dag = await buildClusterDAG(shell.mesh, {
      normalWeight: 0.35,
      uvWeight: 0.02,
      // Keep minimal non-convex structural shells (roofs, coping rings, slabs, ceilings) at exact
      // LOD-0 so lossy simplification never bridges across hollow U/L/T courtyards!
      maxLevels: isExactSilhouetteShell ? 1 : 16,
      // Keep interior surfaces visible cleanly when inspecting cutaway views
      disableBackfaceCulling: shell.role === 'interior_wall' || shell.role === 'ceiling',
    });
    const geo = new WebniteGeometry(dag);
    const isEmissive = shell.role === 'lit_interior_emissive';

    const partIndex = parts.length;
    parts.push({
      batchKey: `bldg:${buildStamp}:shell:${shell.key}`,
      geometry: geo,
      materialOptions: {
        color: 0xffffff,
        useInstanceColor: true,
        roughness: shell.roughness,
        metalness: shell.metalness,
        doubleSided: shell.role === 'interior_wall' || shell.role === 'ceiling',
        castShadow: !isEmissive,
        receiveShadow: !isEmissive,
        customizeMaterial: installCutawayHook(
          isEmissive,
          shell.emissive,
          shell.emissiveIntensity ?? 1.0
        ),
      },
      capacity: 1,
    });

    placements.push({
      partIndex,
      matrix: identityMat,
      keepPriority: 1.0,
      color: [shell.color[0], shell.color[1], shell.color[2]],
    });
    completedSteps++;
  }

  // 2. Group catalog component instances by assetId so identical parts share 1 GPU indirect draw call!
  const assetIdToPartIndex = new Map<string, number>();

  for (const [assetId, count] of assetCounts) {
    const manifest = catalog.getManifest(assetId);
    if (!manifest) continue;

    let geo = cache.get(assetId);
    if (!geo) {
      options.onProgress?.({
        stage: `Clusterizing catalog mesh: ${manifest.name}`,
        completed: completedSteps,
        total: totalSteps,
      });
      await yieldStep();

      const raw = await catalog.loadMesh(assetId);
      const dag = await buildClusterDAG(raw, {
        normalWeight: 0.35,
        uvWeight: 0.02,
      });
      geo = new WebniteGeometry(dag);
      cache.set(assetId, geo);
      completedSteps++;
    }

    const partIndex = parts.length;
    assetIdToPartIndex.set(assetId, partIndex);

    const defCol = manifest.defaultColor ?? [0.78, 0.77, 0.74];
    parts.push({
      batchKey: `bldg:${buildStamp}:cat:${assetId}`,
      geometry: geo,
      materialOptions: {
        color: 0xffffff,
        useInstanceColor: true,
        roughness: manifest.roughness,
        metalness: manifest.metalness,
        castShadow: true,
        receiveShadow: true,
        customizeMaterial: installCutawayHook(false),
      },
      capacity: Math.max(4, count),
    });
  }

  for (const inst of building.instances) {
    const partIndex = assetIdToPartIndex.get(inst.assetId);
    if (partIndex === undefined) continue;
    const manifest = catalog.getManifest(inst.assetId);
    const col = inst.color ?? manifest?.defaultColor ?? [0.78, 0.77, 0.74];
    placements.push({
      partIndex,
      matrix: inst.matrix,
      keepPriority: 1.0,
      partParam: inst.customParam,
      color: [col[0], col[1], col[2]],
    });
  }

  const blueprint = new WebniteAssemblyBlueprint({
    id: buildStamp,
    parts,
    placements,
    bounds: {
      cx: building.bounds.center[0],
      cy: building.bounds.center[1],
      cz: building.bounds.center[2],
      radius: building.bounds.radius,
    },
  });

  const assembly = new WebniteAssembly(blueprint, {
    color: 0xffffff,
    importance: 1.5,
  });

  // 3. Build translucent physical window glass & dynamic interior room point lights
  const extrasGroup = new THREE.Group();
  extrasGroup.name = `BuildingExtras[${building.id}]`;

  if (options.worldPosition) {
    const [wx, wy, wz] = options.worldPosition;
    assembly.position.set(wx, wy, wz);
    assembly.updateMatrixWorld(true);
    extrasGroup.position.set(wx, wy, wz);
  }

  let glassGeo: THREE.BufferGeometry | null = null;
  let glassMat: MeshPhysicalNodeMaterial | null = null;
  if (building.glassPanes.indices.length >= 3) {
    glassGeo = rawMeshToBufferGeometry(building.glassPanes);
    const gt = building.grammar.palette.glassTint;
    glassMat = new MeshPhysicalNodeMaterial({
      color: new THREE.Color().setRGB(gt[0], gt[1], gt[2]),
      roughness: 0.08,
      metalness: 0.12,
      ior: 1.5,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    glassMat.opacityNode = select(
      positionWorld.y.greaterThan(cutawayYUniform),
      float(0.0),
      float(0.34)
    );
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.name = 'WindowGlassPanes';
    glassMesh.renderOrder = 2;
    extrasGroup.add(glassMesh);
  }

  // Spawn a well-distributed budget of real Three.js PointLights inside lit rooms so interior
  // walls, ceilings, columns, and venetian blinds illuminate authentically through the glass!
  const maxLights = options.maxDynamicInteriorLights ?? 14;
  const litAnchors = building.lights.filter((l) => l.isLit);
  const stride = Math.max(1, Math.ceil(litAnchors.length / maxLights));
  const interiorPointLights: Array<{ light: THREE.PointLight; baseIntensity: number; y: number }> = [];

  for (let i = 0; i < litAnchors.length && interiorPointLights.length < maxLights; i += stride) {
    const anchor = litAnchors[i];
    const pl = new THREE.PointLight(
      new THREE.Color().setRGB(anchor.color[0], anchor.color[1], anchor.color[2]),
      anchor.intensity * 4.5,
      anchor.radius * 2.1,
      1.6
    );
    pl.position.set(anchor.position[0], anchor.position[1] - 0.25, anchor.position[2]);
    extrasGroup.add(pl);
    interiorPointLights.push({
      light: pl,
      baseIntensity: anchor.intensity * 9.0,
      y: anchor.position[1],
    });
  }

  let currentCutawayY = options.initialCutawayY ?? 1e6;
  let currentNight = 0.25;

  const syncLightStates = () => {
    nightUniform.value = currentNight;
    for (const entry of interiorPointLights) {
      const belowCut = entry.y <= currentCutawayY;
      entry.light.intensity = belowCut ? entry.baseIntensity * (0.15 + currentNight * 1.65) : 0;
    }
  };
  syncLightStates();

  return {
    building,
    blueprint,
    assembly,
    extrasGroup,
    cutawayYUniform,
    setCutawayY(y: number) {
      currentCutawayY = y;
      cutawayYUniform.value = y;
      syncLightStates();
    },
    setNightFactor(factor: number) {
      currentNight = Math.max(0, Math.min(1, factor));
      syncLightStates();
    },
    dispose(system: WebniteSystem) {
      system.removeAssembly(assembly);
      if (glassGeo) glassGeo.dispose();
      if (glassMat) glassMat.dispose();
    },
  };
}
