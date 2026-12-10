import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { WebGPURenderer } from 'three/webgpu';
import { WebniteGeometry, WebniteSystem, type VisualizationMode } from 'webnite';
import {
  compileBuilding,
  createFootprintPreset,
  type AsymmetryMotif,
  type BalconyMode,
  type BuildingProgram,
  type FacadeArticulationMode,
  type FootprintPresetShape,
  type RoofType,
  type SetbackTiersMode,
  type StyleGrammar,
} from '@web-architect/core';
import {
  CORRIDOR_DISTRICT_PRESETS,
  DEMO_PRESETS,
  createDefaultCatalogRegistry,
  generateCustomCorridorSpecs,
} from '@web-architect/catalog';
import { validateLlmBlueprint } from '@web-architect/llm';
import {
  createWebniteBuilding,
  type WebniteBuildingInstance,
} from '@web-architect/webnite-adapter';
import './styles.css';

type LotSizeKey = 'narrow_row' | 'double_row' | 'compact' | 'standard' | 'grand' | 'monumental';
type SceneMode = 'single' | 'corridor';

const LOT_SIZES: Record<LotSizeKey, { width: number; depth: number }> = {
  narrow_row: { width: 8, depth: 16 },
  double_row: { width: 12, depth: 16 },
  compact: { width: 18, depth: 14 },
  standard: { width: 24, depth: 18 },
  grand: { width: 30, depth: 22 },
  monumental: { width: 36, depth: 26 },
};

interface DemoState {
  sceneMode: SceneMode;
  corridorPresetIds: string[];
  corridorCount: number;
  presetId: string;
  paletteVariantId: string;
  shape: FootprintPresetShape;
  lotSize: LotSizeKey;
  articulationMode: FacadeArticulationMode;
  partyWalls: boolean;
  setbackTiers: SetbackTiersMode;
  /** Backwards-compatible alias used by older automation callers */
  enableSetbacks?: boolean;
  floors: number;
  wealth: number;
  roofOverride: RoofType | 'default';
  balconyOverride: BalconyMode | 'default';
  compositionMode: string;
  seed: number;
  nightFactor: number;
  cutawayPercent: number;
  vizMode: VisualizationMode;
  triangleBudget: number;
  customGrammar: StyleGrammar | null;
}

async function main(): Promise<void> {
  const statusBanner = document.getElementById('status-banner')!;
  const container = document.getElementById('canvas-root')!;
  const loadingOverlay = document.getElementById('loading-overlay')!;
  const loadingStage = document.getElementById('loading-stage')!;
  const loadingBarFill = document.getElementById('loading-bar-fill') as HTMLDivElement;

  const setLoadingState = (visible: boolean, stage?: string, progress?: number) => {
    if (stage !== undefined) loadingStage.textContent = stage;
    if (progress !== undefined) {
      const pct = Math.max(4, Math.min(100, Math.round(progress * 100)));
      loadingBarFill.style.width = `${pct}%`;
    }
    loadingOverlay.classList.toggle('visible', visible);
    loadingOverlay.setAttribute('aria-busy', visible ? 'true' : 'false');
  };

  const waitForPaint = (frames = 2): Promise<void> =>
    new Promise((resolve) => {
      let left = frames;
      const step = () => {
        if (--left <= 0) resolve();
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });

  setLoadingState(true, 'Initializing WebGPU renderer…', 0.08);

  const renderer = new WebGPURenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  try {
    await renderer.init();
  } catch (err) {
    statusBanner.textContent = `WebGPU unavailable: ${err instanceof Error ? err.message : String(err)}`;
    console.error(err);
    return;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#c8d8e8');
  scene.fog = new THREE.Fog('#c8d8e8', 75, 240);

  const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.2, 500);
  camera.position.set(28, 22, 34);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.target.set(0, 10, 0);

  // Lighting rig (dynamically interpolates Day <-> Dusk <-> Night)
  const hemiLight = new THREE.HemisphereLight('#d9ebff', '#544e46', 1.05);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#fff4df', 2.8);
  sunLight.position.set(34, 48, 28);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 160;
  sunLight.shadow.camera.left = -35;
  sunLight.shadow.camera.right = 35;
  sunLight.shadow.camera.top = 45;
  sunLight.shadow.camera.bottom = -25;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  const fillLight = new THREE.DirectionalLight('#9ec5ff', 0.65);
  fillLight.position.set(-30, 20, -24);
  scene.add(fillLight);

  // Architectural ground plinth & sidewalk pad
  const groundMat = new THREE.MeshStandardMaterial({
    color: '#3c4149',
    roughness: 0.92,
    metalness: 0.04,
  });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(140, 64), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);

  const grid = new THREE.GridHelper(120, 48, '#556171', '#2c333d');
  grid.position.y = 0.0;
  scene.add(grid);

  // Urban Main Street sidewalk & asphalt corridor plinth (dynamically scaled to block width!)
  const streetGroup = new THREE.Group();
  streetGroup.visible = false;
  const sidewalkGeo = new THREE.BoxGeometry(1, 0.14, 7.0);
  const sidewalkMat = new THREE.MeshStandardMaterial({ color: '#9c9992', roughness: 0.9, metalness: 0.02 });
  const sidewalkMesh = new THREE.Mesh(sidewalkGeo, sidewalkMat);
  sidewalkMesh.position.set(0, -0.05, 11.0);
  sidewalkMesh.receiveShadow = true;
  streetGroup.add(sidewalkMesh);
  const curbMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 0.16, 0.22),
    new THREE.MeshStandardMaterial({ color: '#b5b1a8', roughness: 0.85, metalness: 0.02 })
  );
  curbMesh.position.set(0, -0.04, 14.5);
  curbMesh.receiveShadow = true;
  streetGroup.add(curbMesh);
  const roadMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 0.06, 15.0),
    new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.94, metalness: 0.04 })
  );
  roadMesh.position.set(0, -0.04, 22.1);
  roadMesh.receiveShadow = true;
  streetGroup.add(roadMesh);
  // Subtle double yellow avenue center stripe
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#d4a63a', roughness: 0.8 });
  const stripeMeshes: THREE.Mesh[] = [];
  for (const dz of [-0.14, 0.14]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1, 0.02, 0.11), stripeMat);
    stripe.position.set(0, -0.005, 22.1 + dz);
    streetGroup.add(stripe);
    stripeMeshes.push(stripe);
  }
  const resizeStreetPlinth = (blockWidth: number) => {
    const span = Math.max(76, blockWidth + 28);
    sidewalkMesh.scale.x = span;
    curbMesh.scale.x = span;
    roadMesh.scale.x = span + 6;
    for (const s of stripeMeshes) s.scale.x = span + 2;
  };
  resizeStreetPlinth(64);
  scene.add(streetGroup);

  // Detached Suburban Neighborhood Site (lush grass lawns, concrete driveways, porch walkways, curb & street!)
  const suburbanSiteGroup = new THREE.Group();
  suburbanSiteGroup.visible = false;
  scene.add(suburbanSiteGroup);

  const lawnMat = new THREE.MeshStandardMaterial({ color: '#587846', roughness: 0.96, metalness: 0.0 });
  const parkwayMat = new THREE.MeshStandardMaterial({ color: '#527041', roughness: 0.96, metalness: 0.0 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: '#bab6ad', roughness: 0.88, metalness: 0.02 });
  const subCurbMat = new THREE.MeshStandardMaterial({ color: '#cbc7be', roughness: 0.85, metalness: 0.02 });
  const subRoadMat = new THREE.MeshStandardMaterial({ color: '#33363b', roughness: 0.94, metalness: 0.03 });

  const rebuildSuburbanSite = (
    entries: Array<{ offsetX: number; offsetZ: number; siteHint: NonNullable<WebniteBuildingInstance['building']['siteHint']> }>,
    isStreetMode: boolean
  ) => {
    while (suburbanSiteGroup.children.length > 0) {
      const child = suburbanSiteGroup.children.pop()!;
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    }
    if (entries.length === 0) {
      suburbanSiteGroup.visible = false;
      return;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const e of entries) {
      minX = Math.min(minX, e.offsetX + e.siteHint.houseMinX);
      maxX = Math.max(maxX, e.offsetX + e.siteHint.houseMaxX);
      minZ = Math.min(minZ, e.offsetZ + e.siteHint.houseMinZ);
      maxZ = Math.max(maxZ, e.offsetZ + e.siteHint.houseMaxZ);
    }

    const padX = isStreetMode ? 14 : 9;
    const spanX = Math.max(34, maxX - minX + padX * 2);
    const midX = (minX + maxX) * 0.5;
    const backZ = minZ - (isStreetMode ? 12 : 8);
    const sidewalkZ0 = isStreetMode ? 11.2 : maxZ + 6.8;
    const sidewalkZ1 = sidewalkZ0 + 1.5;
    const curbZ = sidewalkZ1 + 1.8;

    // 1. Main green residential lawn extending from backyards to front sidewalk
    const mainLawnD = sidewalkZ0 - backZ;
    const mainLawn = new THREE.Mesh(new THREE.BoxGeometry(spanX, 0.08, mainLawnD), lawnMat);
    mainLawn.position.set(midX, -0.04, backZ + mainLawnD * 0.5);
    mainLawn.receiveShadow = true;
    suburbanSiteGroup.add(mainLawn);

    // 2. Concrete sidewalk, grass parkway strip, curb, and cozy residential street
    const swMesh = new THREE.Mesh(new THREE.BoxGeometry(spanX, 0.09, sidewalkZ1 - sidewalkZ0), concreteMat);
    swMesh.position.set(midX, -0.03, (sidewalkZ0 + sidewalkZ1) * 0.5);
    swMesh.receiveShadow = true;
    suburbanSiteGroup.add(swMesh);

    const parkwayD = curbZ - sidewalkZ1;
    const parkway = new THREE.Mesh(new THREE.BoxGeometry(spanX, 0.08, parkwayD), parkwayMat);
    parkway.position.set(midX, -0.04, sidewalkZ1 + parkwayD * 0.5);
    parkway.receiveShadow = true;
    suburbanSiteGroup.add(parkway);

    const sCurb = new THREE.Mesh(new THREE.BoxGeometry(spanX, 0.14, 0.22), subCurbMat);
    sCurb.position.set(midX, -0.03, curbZ);
    sCurb.receiveShadow = true;
    suburbanSiteGroup.add(sCurb);

    const roadD = isStreetMode ? 11.5 : 8.5;
    const sRoad = new THREE.Mesh(new THREE.BoxGeometry(spanX + 4, 0.06, roadD), subRoadMat);
    sRoad.position.set(midX, -0.05, curbZ + 0.11 + roadD * 0.5);
    sRoad.receiveShadow = true;
    suburbanSiteGroup.add(sRoad);

    // 3. Per-house concrete driveways aligned cleanly to each garage + front entry walkways to porch steps!
    for (const e of entries) {
      const h = e.siteHint;
      const garX = e.offsetX + h.garageCenterX;
      const garZ = e.offsetZ + h.garageFrontZ;
      const porchX = e.offsetX + h.porchCenterX;
      const porchZ = e.offsetZ + h.porchFrontZ;

      if (h.garageWidth > 1.0) {
        const driveW = Math.min(5.6, Math.max(3.2, h.garageWidth - 0.7));
        const driveEndZ = curbZ + 0.1;
        const driveLen = Math.max(2.0, driveEndZ - (garZ - 0.12));
        const drive = new THREE.Mesh(new THREE.BoxGeometry(driveW, 0.05, driveLen), concreteMat);
        drive.position.set(garX, -0.005, garZ - 0.12 + driveLen * 0.5);
        drive.receiveShadow = true;
        suburbanSiteGroup.add(drive);
      }

      // Front walkway connecting porch steps to the front sidewalk (and bridging to driveway!)
      const walkLen = Math.max(1.5, sidewalkZ0 + 0.1 - (porchZ - 0.1));
      const walk = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.045, walkLen), concreteMat);
      walk.position.set(porchX, -0.004, porchZ - 0.1 + walkLen * 0.5);
      walk.receiveShadow = true;
      suburbanSiteGroup.add(walk);
    }

    suburbanSiteGroup.visible = true;
  };

  const webnite = new WebniteSystem(scene, {
    budget: { mode: 'triangle-budget', triangleBudget: 400_000 },
    visualizationMode: 'pbr',
    statsReadbackInterval: 8,
  });

  const catalog = createDefaultCatalogRegistry();
  const catalogGeoCache = new Map<string, WebniteGeometry>();

  const initialPreset = DEMO_PRESETS[0];
  const state: DemoState = {
    sceneMode: 'single',
    corridorPresetIds: [...CORRIDOR_DISTRICT_PRESETS[0].presetIds],
    corridorCount: CORRIDOR_DISTRICT_PRESETS[0].defaultCount,
    presetId: initialPreset.id,
    paletteVariantId: 'auto',
    shape: initialPreset.defaultShape,
    lotSize: 'standard',
    articulationMode: 'auto',
    partyWalls: false,
    setbackTiers: 'auto',
    floors: initialPreset.defaultProgram.totalFloors,
    wealth: initialPreset.defaultProgram.wealth,
    roofOverride: 'default',
    balconyOverride: 'default',
    compositionMode: 'auto',
    seed: initialPreset.defaultProgram.seed,
    nightFactor: 0.0,
    cutawayPercent: 100,
    vizMode: 'pbr',
    triangleBudget: 400_000,
    customGrammar: null,
  };

  let activeBuildings: WebniteBuildingInstance[] = [];
  let buildingTopY = 24;
  let buildCounter = 0;
  let isBuilding = false;

  // DOM References
  const sceneModeButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#scene-modes button')
  );
  const corridorControlsEl = document.getElementById('corridor-controls')!;
  const singleControlsTopEl = document.getElementById('single-controls-top')!;
  const singleControlsMidEl = document.getElementById('single-controls-mid')!;
  const btnRandCorridor = document.getElementById('btn-rand-corridor')!;
  const corridorDistrictChipsEl = document.getElementById('corridor-district-chips')!;
  const rngCorridorCount = document.getElementById('rng-corridor-count') as HTMLInputElement;
  const valCorridorCount = document.getElementById('val-corridor-count')!;
  const corridorTypeListEl = document.getElementById('corridor-type-list')!;
  const selPreset = document.getElementById('sel-preset') as HTMLSelectElement;
  const btnRandAll = document.getElementById('btn-rand-all')!;
  const selPalette = document.getElementById('sel-palette') as HTMLSelectElement;
  const selShape = document.getElementById('sel-shape') as HTMLSelectElement;
  const selLotSize = document.getElementById('sel-lot-size') as HTMLSelectElement;
  const selArticulation = document.getElementById('sel-articulation') as HTMLSelectElement;
  const selSetbackTiers = document.getElementById('sel-setback-tiers') as HTMLSelectElement;
  const chkParty = document.getElementById('chk-party-walls') as HTMLInputElement;
  const rngFloors = document.getElementById('rng-floors') as HTMLInputElement;
  const valFloors = document.getElementById('val-floors')!;
  const rngWealth = document.getElementById('rng-wealth') as HTMLInputElement;
  const valWealth = document.getElementById('val-wealth')!;
  const selRoof = document.getElementById('sel-roof') as HTMLSelectElement;
  const selBalcony = document.getElementById('sel-balcony') as HTMLSelectElement;
  const selComposition = document.getElementById('sel-composition') as HTMLSelectElement;
  const inpSeed = document.getElementById('inp-seed') as HTMLInputElement;
  const btnRandSeed = document.getElementById('btn-rand-seed')!;
  const lightingButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#lighting-modes button')
  );
  const rngCutaway = document.getElementById('rng-cutaway') as HTMLInputElement;
  const valCutaway = document.getElementById('val-cutaway')!;
  const selViz = document.getElementById('sel-viz') as HTMLSelectElement;
  const rngBudget = document.getElementById('rng-budget') as HTMLInputElement;
  const valBudget = document.getElementById('val-budget')!;

  const jsonDrawer = document.getElementById('json-drawer')!;
  const txtGrammar = document.getElementById('txt-grammar') as HTMLTextAreaElement;
  const jsonFeedback = document.getElementById('json-feedback')!;
  const btnToggleJson = document.getElementById('btn-toggle-json')!;
  const btnCloseJson = document.getElementById('btn-close-json')!;
  const btnApplyJson = document.getElementById('btn-apply-json')!;

  const stVirt = document.getElementById('st-virt')!;
  const stRend = document.getElementById('st-rend')!;
  const stClust = document.getElementById('st-clust')!;
  const stFps = document.getElementById('st-fps')!;
  const stRooms = document.getElementById('st-rooms')!;
  const stBalc = document.getElementById('st-balc')!;
  const stInst = document.getElementById('st-inst')!;
  const stBudget = document.getElementById('st-budget')!;
  const stTime = document.getElementById('st-time')!;
  const budgetItemsEl = document.getElementById('budget-items')!;

  function formatWealthLabel(w: number): string {
    const pct = Math.round(w * 100);
    const tier =
      w < 0.25 ? 'Modest' : w < 0.5 ? 'Standard' : w < 0.78 ? 'Upscale' : 'Flagship';
    return `${pct}% (${tier})`;
  }

  // Populate preset dropdown & corridor multi-select checklist + district chips
  const corridorTypeCheckboxes = new Map<string, HTMLInputElement>();
  for (const p of DEMO_PRESETS) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    selPreset.appendChild(opt);

    const lbl = document.createElement('label');
    lbl.className = 'checkbox-label';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = p.id;
    cb.addEventListener('change', () => {
      const selected = Array.from(corridorTypeCheckboxes.entries())
        .filter(([, el]) => el.checked)
        .map(([id]) => id);
      if (selected.length === 0) {
        // Keep at least one building type selected
        cb.checked = true;
        return;
      }
      state.corridorPresetIds = selected;
      syncDistrictChipHighlights();
      void rebuildBuilding(true);
    });
    lbl.appendChild(cb);
    lbl.appendChild(document.createTextNode(` ${p.label}`));
    corridorTypeListEl.appendChild(lbl);
    corridorTypeCheckboxes.set(p.id, cb);
  }

  const districtButtons: Array<{ id: string; presetIds: readonly string[]; btn: HTMLButtonElement }> = [];
  for (const dp of CORRIDOR_DISTRICT_PRESETS) {
    const btn = document.createElement('button');
    btn.className = 'district-chip';
    btn.textContent = dp.label;
    btn.addEventListener('click', () => {
      state.corridorPresetIds = [...dp.presetIds];
      state.corridorCount = dp.defaultCount;
      syncUiFromState();
      void rebuildBuilding(true);
    });
    corridorDistrictChipsEl.appendChild(btn);
    districtButtons.push({ id: dp.id, presetIds: dp.presetIds, btn });
  }

  function syncDistrictChipHighlights(): void {
    const activeSet = new Set(state.corridorPresetIds);
    for (const d of districtButtons) {
      const exact =
        d.presetIds.length === activeSet.size && d.presetIds.every((id) => activeSet.has(id));
      d.btn.classList.toggle('active', exact);
    }
  }

  function applyAtmosphere(night: number): void {
    const daySky = new THREE.Color('#c8d9ea');
    const duskSky = new THREE.Color('#2c243b');
    const nightSky = new THREE.Color('#0f1728');
    const sky =
      night <= 0.6
        ? daySky.clone().lerp(duskSky, night / 0.6)
        : duskSky.clone().lerp(nightSky, (night - 0.6) / 0.4);

    scene.background = sky;
    if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(sky);

    if (night <= 0.6) {
      const t = night / 0.6;
      sunLight.color.set('#fff3db').lerp(new THREE.Color('#ff8e47'), t);
      sunLight.intensity = THREE.MathUtils.lerp(2.8, 1.0, t);
      sunLight.position.set(34, THREE.MathUtils.lerp(48, 14, t), 28);
      hemiLight.intensity = THREE.MathUtils.lerp(1.05, 0.42, t);
      fillLight.intensity = THREE.MathUtils.lerp(0.65, 0.34, t);
    } else {
      const t = (night - 0.6) / 0.4;
      sunLight.color.set('#ff8e47').lerp(new THREE.Color('#7aa4e0'), t);
      sunLight.intensity = THREE.MathUtils.lerp(1.0, 0.55, t);
      sunLight.position.set(26, 36, 24);
      hemiLight.intensity = THREE.MathUtils.lerp(0.42, 0.28, t);
      fillLight.intensity = THREE.MathUtils.lerp(0.34, 0.24, t);
    }

    for (const inst of activeBuildings) {
      inst.setNightFactor(night);
    }
  }

  function applyCutaway(): void {
    if (activeBuildings.length === 0) return;
    if (state.cutawayPercent >= 99) {
      valCutaway.textContent = 'Full';
      for (const inst of activeBuildings) inst.setCutawayY(1e6);
    } else {
      const cutY = Math.max(1.2, (state.cutawayPercent / 100) * buildingTopY);
      valCutaway.textContent = `${cutY.toFixed(1)}m`;
      for (const inst of activeBuildings) inst.setCutawayY(cutY);
    }
  }

  function getActiveGrammar(): StyleGrammar {
    if (state.customGrammar) return state.customGrammar;
    return (
      DEMO_PRESETS.find((p) => p.id === state.presetId)?.grammar ?? DEMO_PRESETS[0].grammar
    );
  }

  function populatePaletteOptions(): void {
    const grammar = getActiveGrammar();
    selPalette.innerHTML = '';
    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = 'Auto (Seeded Material Variant)';
    selPalette.appendChild(autoOpt);

    const defOpt = document.createElement('option');
    defOpt.value = 'default';
    defOpt.textContent = 'Signature Style Material';
    selPalette.appendChild(defOpt);

    for (const v of grammar.paletteVariants) {
      const opt = document.createElement('option');
      opt.value = v.id;
      opt.textContent = v.name;
      selPalette.appendChild(opt);
    }
    selPalette.value = state.paletteVariantId;
  }

  function buildCurrentProgram(): BuildingProgram {
    const preset = DEMO_PRESETS.find((p) => p.id === state.presetId) ?? DEMO_PRESETS[0];
    const grammar = getActiveGrammar();
    let symmetryOverride: 'auto' | 'symmetric' | 'asymmetric' = 'auto';
    let asymmetryMotifOverride: AsymmetryMotif | undefined;
    if (state.compositionMode === 'symmetric') {
      symmetryOverride = 'symmetric';
    } else if (state.compositionMode.startsWith('asym:')) {
      symmetryOverride = 'asymmetric';
      asymmetryMotifOverride = state.compositionMode.slice(5) as AsymmetryMotif;
    }

    const dims = LOT_SIZES[state.lotSize] ?? LOT_SIZES.standard;
    const resolvedTiers: SetbackTiersMode =
      state.enableSetbacks === false ? 0 : state.setbackTiers;

    const isSingleFamily = preset.defaultProgram.occupancy === 'single_family';
    const fpDims = isSingleFamily
      ? {
          width:
            state.lotSize === 'grand' || state.lotSize === 'monumental'
              ? 18.6
              : state.lotSize === 'compact' || state.lotSize === 'narrow_row'
                ? 13.8
                : 16.0,
          depth:
            state.lotSize === 'grand' || state.lotSize === 'monumental'
              ? 10.6
              : state.lotSize === 'compact'
                ? 8.8
                : 9.8,
        }
      : dims;

    return {
      id: `${preset.id}_${state.shape}`,
      seed: state.seed,
      footprint: createFootprintPreset(isSingleFamily ? 'rectangle' : state.shape, {
        width: fpDims.width,
        depth: fpDims.depth,
        midBlockPartyWalls: isSingleFamily ? false : state.partyWalls,
      }),
      occupancy: preset.defaultProgram.occupancy,
      totalFloors: state.floors,
      era: grammar.era,
      wealth: state.wealth,
      age: preset.defaultProgram.age,
      roofType: state.roofOverride === 'default' ? undefined : state.roofOverride,
      balconyMode: state.balconyOverride === 'default' ? undefined : state.balconyOverride,
      setbacks: resolvedTiers === 0 ? [] : undefined,
      setbackTiers: resolvedTiers,
      includeMechanicalFloor:
        preset.defaultProgram.includeMechanicalFloor && state.floors >= 6,
      generateInteriors: true,
      symmetryOverride,
      asymmetryMotifOverride,
      paletteVariantId: state.paletteVariantId,
      articulationMode: state.articulationMode,
    };
  }

  async function rebuildBuilding(reframeCamera = false): Promise<void> {
    const myBuild = ++buildCounter;
    isBuilding = true;
    const t0 = performance.now();
    const isCorridor = state.sceneMode === 'corridor';
    streetGroup.visible = isCorridor;
    grid.visible = !isCorridor;

    statusBanner.textContent = isCorridor
      ? 'Compiling 6-building 1900s Street Corridor & Webnite Cluster DAGs...'
      : 'Compiling building & building Webnite Cluster DAGs...';
    setLoadingState(
      true,
      isCorridor
        ? 'Compiling 6-building 1900s corridor streetwall…'
        : 'Compiling floorplan & facade grammar…',
      0.08
    );

    // Yield two paint frames so the blur backdrop + spinner render immediately before CPU/WASM work
    await waitForPaint(2);
    if (myBuild !== buildCounter) return;

    const nextInstances: WebniteBuildingInstance[] = [];
    const manifests = catalog.listManifests();
    let totalRooms = 0;
    let totalWindows = 0;
    let totalBalconies = 0;
    let totalTerraces = 0;
    let totalCatalogInst = 0;
    let totalSpent = 0;
    let totalBudget = 0;
    const allUniqueKits = new Set<string>();
    let maxTopY = 8;

    let corridorTotalWidth = 64;
    let isSuburbanStreet = false;
    const suburbanSiteEntries: Array<{
      offsetX: number;
      offsetZ: number;
      siteHint: NonNullable<WebniteBuildingInstance['building']['siteHint']>;
    }> = [];

    if (isCorridor) {
      const slots = generateCustomCorridorSpecs(state.seed, {
        presetIds: state.corridorPresetIds,
        count: state.corridorCount,
      });
      isSuburbanStreet = slots.every((s) => s.isSuburbanDetached);
      corridorTotalWidth = slots.reduce((acc, s) => acc + (s.lotWidth ?? s.width), 0);
      streetGroup.visible = !isSuburbanStreet;
      grid.visible = !isSuburbanStreet;
      if (!isSuburbanStreet) resizeStreetPlinth(corridorTotalWidth);
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        setLoadingState(
          true,
          `Building ${i + 1}/${slots.length}: ${slot.label}…`,
          0.12 + (i / slots.length) * 0.74
        );
        await waitForPaint(1);
        if (myBuild !== buildCounter) {
          for (const inst of nextInstances) inst.dispose(webnite);
          return;
        }
        const compiled = compileBuilding(slot.program, slot.grammar, manifests);
        if (compiled.siteHint) {
          suburbanSiteEntries.push({
            offsetX: slot.offsetX,
            offsetZ: slot.offsetZ,
            siteHint: compiled.siteHint,
          });
        }
        const built = await createWebniteBuilding(compiled, catalog, {
          catalogGeometryCache: catalogGeoCache,
          maxDynamicInteriorLights: 4,
          yieldBetweenSteps: true,
          worldPosition: [slot.offsetX, 0, slot.offsetZ],
        });
        if (myBuild !== buildCounter) {
          built.dispose(webnite);
          for (const inst of nextInstances) inst.dispose(webnite);
          return;
        }
        nextInstances.push(built);
        totalRooms += compiled.stats.roomCount;
        totalWindows += compiled.stats.windowCount;
        totalBalconies += compiled.stats.balconyCount;
        totalTerraces += compiled.stats.terraceCount;
        totalCatalogInst += compiled.stats.instanceCount;
        totalSpent += compiled.budget.spent;
        totalBudget += compiled.budget.totalBudget;
        for (const cInst of compiled.instances) allUniqueKits.add(cInst.assetId);
        maxTopY = Math.max(maxTopY, compiled.bounds.max[1] + 0.5);
      }
      if (isSuburbanStreet) {
        rebuildSuburbanSite(suburbanSiteEntries, true);
      } else {
        suburbanSiteGroup.visible = false;
      }
    } else {
      const grammar = getActiveGrammar();
      const program = buildCurrentProgram();
      const compiled = compileBuilding(program, grammar, manifests);
      if (myBuild !== buildCounter) return;
      const isSingleSuburban = Boolean(compiled.siteHint);
      grid.visible = !isSingleSuburban;
      streetGroup.visible = false;
      if (compiled.siteHint) {
        rebuildSuburbanSite([{ offsetX: 0, offsetZ: 0, siteHint: compiled.siteHint }], false);
      } else {
        suburbanSiteGroup.visible = false;
      }

      setLoadingState(true, 'Building Webnite Cluster DAGs…', 0.24);
      await waitForPaint(1);
      if (myBuild !== buildCounter) return;

      const built = await createWebniteBuilding(compiled, catalog, {
        catalogGeometryCache: catalogGeoCache,
        maxDynamicInteriorLights: 16,
        yieldBetweenSteps: true,
        onProgress({ stage, completed, total }) {
          if (myBuild !== buildCounter) return;
          const frac = 0.24 + (completed / Math.max(1, total)) * 0.62;
          setLoadingState(true, `${stage} (${completed + 1}/${total})`, frac);
        },
      });
      if (myBuild !== buildCounter) {
        built.dispose(webnite);
        return;
      }
      nextInstances.push(built);
      totalRooms = compiled.stats.roomCount;
      totalWindows = compiled.stats.windowCount;
      totalBalconies = compiled.stats.balconyCount;
      totalTerraces = compiled.stats.terraceCount;
      totalCatalogInst = compiled.stats.instanceCount;
      totalSpent = compiled.budget.spent;
      totalBudget = compiled.budget.totalBudget;
      for (const cInst of compiled.instances) allUniqueKits.add(cInst.assetId);
      maxTopY = Math.max(8, compiled.bounds.max[1] + 0.5);
    }

    setLoadingState(true, 'Uploading WebGPU buffers & warming pipelines…', 0.9);
    await waitForPaint(1);
    if (myBuild !== buildCounter) {
      for (const inst of nextInstances) inst.dispose(webnite);
      return;
    }

    for (const prev of activeBuildings) {
      scene.remove(prev.extrasGroup);
      prev.dispose(webnite);
    }

    activeBuildings = nextInstances;
    buildingTopY = maxTopY;
    for (const inst of activeBuildings) {
      webnite.addAssembly(inst.assembly);
      scene.add(inst.extrasGroup);
    }
    webnite.setVisualizationMode(state.vizMode);

    applyAtmosphere(state.nightFactor);
    applyCutaway();

    const elapsedMs = performance.now() - t0;
    stRooms.textContent = `${totalRooms} / ${totalWindows}`;
    stBalc.textContent = `${totalBalconies} / ${totalTerraces}`;
    stInst.textContent = `${totalCatalogInst} (${allUniqueKits.size} kits)`;
    const bPct = Math.round((totalSpent / Math.max(1, totalBudget)) * 100);
    stBudget.textContent = `${totalSpent} / ${totalBudget} (${bPct}%)`;
    stTime.textContent = `${elapsedMs.toFixed(0)} ms`;

    const primaryCompiled = activeBuildings[0].building;
    if (isCorridor) {
      const uniqueTypeCount = new Set(activeBuildings.map((b) => b.building.grammar.id)).size;
      const typeLabel =
        uniqueTypeCount === 1
          ? activeBuildings[0].building.grammar.name
          : `${uniqueTypeCount} Mixed Styles`;
      statusBanner.textContent = `Street Corridor • ${activeBuildings.length} Buildings (${typeLabel}) • Seed ${state.seed}`;
      budgetItemsEl.innerHTML = activeBuildings
        .map(
          (b, i) =>
            `<div class="budget-item role-primary"><span>${i + 1}. ${b.building.grammar.name} (${b.building.stats.floorCount}F)</span><span class="cost">${b.building.budget.spent} pts</span></div>`
        )
        .join('');
    } else {
      const artLabelMap: Record<string, string> = {
        none: '',
        center_inset: ' • Center Inset',
        center_outset: ' • Center Outset',
        flanking_pavilions: ' • Flanking Pavilions',
      };
      const artTag = artLabelMap[primaryCompiled.stats.appliedArticulation] ?? '';
      statusBanner.textContent = `${primaryCompiled.stats.materialPaletteName} • ${primaryCompiled.stats.subStyleName}${artTag} • ${primaryCompiled.stats.compositionLabel}`;

      const roleOrder = { centerpiece: 0, primary: 1, secondary: 2, utility: 3 };
      const sortedItems = [...primaryCompiled.budget.lineItems].sort(
        (a, b) => roleOrder[a.role] - roleOrder[b.role] || b.cost - a.cost
      );
      budgetItemsEl.innerHTML = sortedItems
        .map((item) => {
          const prefix = item.role === 'centerpiece' ? '★ ' : '';
          return `<div class="budget-item role-${item.role}"><span>${prefix}${item.name}</span><span class="cost">${item.cost} pts</span></div>`;
        })
        .join('');
    }

    // Sync JSON editor unless user is actively typing
    if (document.activeElement !== txtGrammar) {
      txtGrammar.value = JSON.stringify(getActiveGrammar(), null, 2);
      jsonFeedback.className = 'json-feedback';
      jsonFeedback.textContent = 'Valid StyleGrammar schema.';
    }

    if (reframeCamera) {
      if (isCorridor) {
        // Dynamically frame the 3/4 street-level boulevard angle based on total block width & height!
        const halfW = corridorTotalWidth * 0.5;
        if (isSuburbanStreet) {
          controls.target.set(-halfW * 0.05, 4.2, 1.5);
          camera.position.set(halfW * 0.78 + 10, 12.5, Math.max(28, halfW * 0.75 + 16));
        } else {
          const camDist = Math.max(30, halfW * 1.12);
          const targetY = Math.max(7.0, maxTopY * 0.36);
          controls.target.set(-halfW * 0.08, targetY, 4.5);
          camera.position.set(halfW * 0.95 + 8, Math.max(11, targetY * 1.35), camDist + 10);
        }
        controls.update();
      } else {
        const c = primaryCompiled.bounds.center;
        const r = Math.max(12, primaryCompiled.bounds.radius);
        controls.target.set(c[0], c[1] * 0.92, c[2]);
        camera.position.set(c[0] + r * 1.45, c[1] + r * 0.82, c[2] + r * 1.58);
        controls.update();
      }
    }

    // Let WebGPU render at least 2 frames of the new building behind the blur before smoothly fading it out
    setLoadingState(true, 'Finalizing WebGPU render…', 1.0);
    await waitForPaint(3);
    if (myBuild !== buildCounter) return;
    isBuilding = false;
    setLoadingState(false);
  }

  function syncUiFromState(): void {
    const isCorr = state.sceneMode === 'corridor';
    for (const btn of sceneModeButtons) {
      btn.classList.toggle('active', btn.dataset.mode === state.sceneMode);
    }
    corridorControlsEl.classList.toggle('hidden', !isCorr);
    singleControlsTopEl.classList.toggle('hidden', isCorr);
    singleControlsMidEl.classList.toggle('hidden', isCorr);
    rngCorridorCount.value = String(state.corridorCount);
    valCorridorCount.textContent = String(state.corridorCount);
    const activeCorrSet = new Set(state.corridorPresetIds);
    for (const [id, cb] of corridorTypeCheckboxes) {
      cb.checked = activeCorrSet.has(id);
    }
    syncDistrictChipHighlights();
    selPreset.value = state.presetId;
    populatePaletteOptions();
    selPalette.value = state.paletteVariantId;
    selShape.value = state.shape;
    selLotSize.value = state.lotSize;
    selArticulation.value = state.articulationMode;
    selSetbackTiers.value = String(state.enableSetbacks === false ? 0 : state.setbackTiers);
    chkParty.checked = state.partyWalls;
    rngFloors.value = String(state.floors);
    valFloors.textContent = String(state.floors);
    rngWealth.value = String(Math.round(state.wealth * 100));
    valWealth.textContent = formatWealthLabel(state.wealth);
    selRoof.value = state.roofOverride;
    selBalcony.value = state.balconyOverride;
    selComposition.value = state.compositionMode;
    inpSeed.value = String(state.seed);
    rngCutaway.value = String(state.cutawayPercent);
    selViz.value = state.vizMode;
    rngBudget.value = String(state.triangleBudget);
    valBudget.textContent = `${Math.round(state.triangleBudget / 1000)}k`;
    let bestBtn = lightingButtons[0];
    let bestDiff = Infinity;
    for (const b of lightingButtons) {
      b.classList.remove('active');
      const diff = Math.abs(Number(b.dataset.night ?? '0') - state.nightFactor);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestBtn = b;
      }
    }
    bestBtn?.classList.add('active');
  }

  // UI Event Wiring
  for (const btn of sceneModeButtons) {
    btn.addEventListener('click', () => {
      const nextMode = (btn.dataset.mode === 'corridor' ? 'corridor' : 'single') as SceneMode;
      if (state.sceneMode === nextMode) return;
      state.sceneMode = nextMode;
      syncUiFromState();
      void rebuildBuilding(true);
    });
  }

  btnRandCorridor.addEventListener('click', () => {
    state.seed = Math.floor(Math.random() * 90000) + 1000;
    syncUiFromState();
    void rebuildBuilding(false);
  });

  rngCorridorCount.addEventListener('input', () => {
    state.corridorCount = Number(rngCorridorCount.value);
    valCorridorCount.textContent = String(state.corridorCount);
  });
  rngCorridorCount.addEventListener('change', () => void rebuildBuilding(true));

  selPreset.addEventListener('change', () => {
    const preset = DEMO_PRESETS.find((p) => p.id === selPreset.value) ?? DEMO_PRESETS[0];
    state.sceneMode = 'single';
    state.presetId = preset.id;
    state.paletteVariantId = 'auto';
    state.shape = preset.defaultShape;
    // Choose a natural lot size matching the preset's intended building width
    const isNarrowPreset = preset.id === 'corridor_victorian_mansard' || preset.id === 'corridor_tripartite_infill';
    const isDoubleRowPreset =
      preset.id === 'corridor_italianate_row' ||
      preset.id === 'corridor_brick_loft' ||
      preset.id === 'corridor_taxpayer_2f' ||
      preset.id === 'corridor_buff_commercial';
    const isSingleFamilyPreset = preset.defaultProgram.occupancy === 'single_family';
    state.lotSize = isNarrowPreset ? 'narrow_row' : isDoubleRowPreset ? 'double_row' : 'standard';
    state.partyWalls = isNarrowPreset || isDoubleRowPreset;
    state.articulationMode = isNarrowPreset || isDoubleRowPreset || isSingleFamilyPreset ? 'none' : 'auto';
    state.setbackTiers = isSingleFamilyPreset ? 0 : 'auto';
    state.enableSetbacks = undefined;
    state.floors = preset.defaultProgram.totalFloors;
    state.wealth = preset.defaultProgram.wealth;
    state.seed = preset.defaultProgram.seed;
    state.roofOverride = 'default';
    state.balconyOverride = 'default';
    state.compositionMode = 'auto';
    state.customGrammar = null;
    syncUiFromState();
    void rebuildBuilding(true);
  });

  btnRandAll.addEventListener('click', () => {
    if (state.sceneMode === 'corridor') {
      state.seed = Math.floor(Math.random() * 90000) + 1000;
      syncUiFromState();
      void rebuildBuilding(false);
      return;
    }
    const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const grammar = getActiveGrammar();
    const isCurtain = grammar.wallSystem === 'curtain_wall';

    const shapes: FootprintPresetShape[] = [
      'rectangle',
      'chamfered_corner',
      'dual_chamfer',
      'l_shape',
      'u_courtyard',
      't_shape',
      'courtyard_block',
    ];
    const roofChoices: Array<RoofType | 'default'> = isCurtain
      ? ['default', 'flat_parapet', 'rooftop_deck', 'flat_parapet', 'rooftop_deck']
      : ['default', 'flat_parapet', 'rooftop_deck', 'mansard', 'hip', 'gable'];
    const balconyChoices: Array<BalconyMode | 'default'> = [
      'default',
      'none',
      'cantilevered',
      'recessed_loggia',
      'mixed',
    ];
    const asymMotifs = [
      'asym:staggered_checkerboard',
      'asym:golden_ratio_split',
      'asym:clustered_ribbons',
      'asym:expressed_stair_tower',
    ];

    const artChoices: FacadeArticulationMode[] = [
      'auto',
      'none',
      'center_inset',
      'center_outset',
      'flanking_pavilions',
    ];

    const lotSizes: LotSizeKey[] = ['compact', 'standard', 'standard', 'grand', 'monumental'];
    const tierChoices: SetbackTiersMode[] = ['auto', 'auto', 0, 1, 2, 3];

    state.shape = pick(shapes);
    state.lotSize = pick(lotSizes);
    state.articulationMode = pick(artChoices);
    state.partyWalls = Math.random() < 0.25;
    const minF = isCurtain ? 6 : 3;
    const maxF = isCurtain ? 16 : 13;
    state.floors = minF + Math.floor(Math.random() * (maxF - minF + 1));
    state.wealth = Math.round((0.06 + Math.random() * 0.94) * 50) / 50;
    state.setbackTiers = state.floors >= 5 ? pick(tierChoices) : 0;
    state.enableSetbacks = undefined;
    state.roofOverride = pick(roofChoices);
    state.balconyOverride = pick(balconyChoices);
    state.compositionMode =
      Math.random() < grammar.composition.symmetryProbability
        ? Math.random() < 0.5
          ? 'auto'
          : 'symmetric'
        : pick(asymMotifs);
    state.seed = Math.floor(Math.random() * 90000) + 1000;
    state.paletteVariantId = 'auto';
    state.customGrammar = null;

    syncUiFromState();
    void rebuildBuilding(true);
  });

  selPalette.addEventListener('change', () => {
    state.paletteVariantId = selPalette.value;
    void rebuildBuilding(false);
  });

  selShape.addEventListener('change', () => {
    state.shape = selShape.value as FootprintPresetShape;
    void rebuildBuilding(true);
  });

  selLotSize.addEventListener('change', () => {
    state.lotSize = selLotSize.value as LotSizeKey;
    void rebuildBuilding(true);
  });

  selArticulation.addEventListener('change', () => {
    state.articulationMode = selArticulation.value as FacadeArticulationMode;
    void rebuildBuilding(false);
  });

  selSetbackTiers.addEventListener('change', () => {
    const raw = selSetbackTiers.value;
    state.setbackTiers = raw === 'auto' ? 'auto' : (Number(raw) as 0 | 1 | 2 | 3);
    state.enableSetbacks = undefined;
    void rebuildBuilding(false);
  });

  chkParty.addEventListener('change', () => {
    state.partyWalls = chkParty.checked;
    void rebuildBuilding(false);
  });

  rngFloors.addEventListener('input', () => {
    state.floors = Number(rngFloors.value);
    valFloors.textContent = String(state.floors);
  });
  rngFloors.addEventListener('change', () => void rebuildBuilding(false));

  rngWealth.addEventListener('input', () => {
    state.wealth = Number(rngWealth.value) / 100;
    valWealth.textContent = formatWealthLabel(state.wealth);
  });
  rngWealth.addEventListener('change', () => void rebuildBuilding(false));

  selRoof.addEventListener('change', () => {
    state.roofOverride = selRoof.value as RoofType | 'default';
    void rebuildBuilding(false);
  });

  selBalcony.addEventListener('change', () => {
    state.balconyOverride = selBalcony.value as BalconyMode | 'default';
    void rebuildBuilding(false);
  });

  selComposition.addEventListener('change', () => {
    state.compositionMode = selComposition.value;
    void rebuildBuilding(false);
  });

  inpSeed.addEventListener('change', () => {
    state.seed = Math.floor(Number(inpSeed.value) || 1);
    void rebuildBuilding(false);
  });

  btnRandSeed.addEventListener('click', () => {
    state.seed = Math.floor(Math.random() * 90000) + 1000;
    inpSeed.value = String(state.seed);
    void rebuildBuilding(false);
  });

  for (const btn of lightingButtons) {
    btn.addEventListener('click', () => {
      for (const b of lightingButtons) b.classList.remove('active');
      btn.classList.add('active');
      state.nightFactor = Number(btn.dataset.night ?? '0');
      applyAtmosphere(state.nightFactor);
    });
  }

  rngCutaway.addEventListener('input', () => {
    state.cutawayPercent = Number(rngCutaway.value);
    applyCutaway();
  });

  selViz.addEventListener('change', () => {
    state.vizMode = selViz.value as VisualizationMode;
    webnite.setVisualizationMode(state.vizMode);
  });

  rngBudget.addEventListener('input', () => {
    state.triangleBudget = Number(rngBudget.value);
    valBudget.textContent = `${Math.round(state.triangleBudget / 1000)}k`;
    webnite.budget.triangleBudget = state.triangleBudget;
  });

  btnToggleJson.addEventListener('click', () => jsonDrawer.classList.toggle('hidden'));
  btnCloseJson.addEventListener('click', () => jsonDrawer.classList.add('hidden'));
  btnApplyJson.addEventListener('click', () => {
    const res = validateLlmBlueprint(buildCurrentProgram(), txtGrammar.value);
    if (!res.ok || !res.grammar) {
      jsonFeedback.className = 'json-feedback error';
      jsonFeedback.textContent = res.repairPrompt ?? 'Validation failed.';
      return;
    }
    jsonFeedback.className = 'json-feedback';
    jsonFeedback.textContent = 'Valid StyleGrammar! Recompiling building...';
    state.customGrammar = res.grammar;
    void rebuildBuilding(false);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Expose automation hook for Playwright WebGPU visual verification
  (window as any).__WEB_ARCHITECT_DEMO__ = {
    async setConfig(partial: Partial<DemoState>, reframe = true) {
      if (partial.setbackTiers !== undefined && partial.enableSetbacks === undefined) {
        state.enableSetbacks = undefined;
      }
      Object.assign(state, partial);
      if (partial.presetId && partial.customGrammar === undefined) {
        const p = DEMO_PRESETS.find((x) => x.id === partial.presetId);
        if (p) {
          if (partial.shape === undefined) state.shape = p.defaultShape;
          if (partial.floors === undefined) state.floors = p.defaultProgram.totalFloors;
          if (partial.seed === undefined) state.seed = p.defaultProgram.seed;
        }
        state.customGrammar = null;
      }
      syncUiFromState();
      await rebuildBuilding(reframe);
      webnite.setVisualizationMode(state.vizMode);
      applyAtmosphere(state.nightFactor);
      applyCutaway();
    },
    setCamera(pos: [number, number, number], target: [number, number, number]) {
      camera.position.set(pos[0], pos[1], pos[2]);
      controls.target.set(target[0], target[1], target[2]);
      controls.update();
    },
    getStats() {
      return {
        webnite: webnite.getStats(),
        building: activeBuildings[0]?.building.stats ?? null,
        buildingCount: activeBuildings.length,
      };
    },
    isReady: () => activeBuildings.length > 0 && !isBuilding,
  };

  // Start the animation loop immediately so requestAnimationFrame paints the blur & new WebGPU frames cleanly
  let lastTime = performance.now();
  let fpsFrames = 0;
  let fpsAccum = 0;
  let currentFps = 60;

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = (now - lastTime) / 1000;
    lastTime = now;
    fpsFrames++;
    fpsAccum += dt;
    if (fpsAccum >= 0.4) {
      currentFps = fpsFrames / fpsAccum;
      fpsFrames = 0;
      fpsAccum = 0;
      const stats = webnite.getStats();
      stVirt.textContent = stats.virtualizedTriangles.toLocaleString();
      stRend.textContent = stats.renderedTriangles.toLocaleString();
      stClust.textContent = stats.renderedClusters.toLocaleString();
      stFps.textContent = `${stats.drawCalls} dc / ${currentFps.toFixed(0)} fps`;
    }

    controls.update();
    webnite.update(renderer, camera);
    renderer.render(scene, camera);
  });

  syncUiFromState();
  await rebuildBuilding(true);
}

main();
