import { BuildingPaletteMatcher } from '../catalog/matcher.js';
import { MeshBuilder, makeTransformMatrix, rotationYFromOutwardNormal } from '../geometry/meshBuilder.js';
import { edgeLength2D, edgeOutwardNormalXZ, polygonBounds2D } from '../math/polygon.js';
import { SeededRandom } from '../math/prng.js';
import type {
  ArchitecturalPalette,
  BuildingProgram,
  CatalogAssetManifest,
  CatalogPlacement,
  CompiledBuilding,
  CompiledFloorInfo,
  ProceduralShellMesh,
  RGBTuple,
  RoomInfo,
  RoomLightAnchor,
  SingleFamilyConfig,
  StyleGrammar,
  TagQuery,
  Vec2,
  Vec3,
} from '../schema/index.js';

interface WallOpeningRect {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export type HeritageSFRStyle = 'foursquare' | 'craftsman_bungalow' | 'second_empire_house';

interface HeritageBuildContext {
  program: BuildingProgram;
  grammar: StyleGrammar;
  sf: SingleFamilyConfig;
  rng: SeededRandom;
  matcher: BuildingPaletteMatcher;
  activePalette: ArchitecturalPalette;
  materialPaletteName: string;
  subStyleName: string;
  extWallB: MeshBuilder;
  baseWallB: MeshBuilder;
  trimB: MeshBuilder;
  roofB: MeshBuilder;
  metalB: MeshBuilder;
  balcSlabB: MeshBuilder;
  deckB: MeshBuilder;
  floorSlabB: MeshBuilder;
  ceilingB: MeshBuilder;
  intWallB: MeshBuilder;
  stairB: MeshBuilder;
  emissiveB: MeshBuilder;
  glassB: MeshBuilder;
  instances: CatalogPlacement[];
  lights: RoomLightAnchor[];
  compiledFloors: CompiledFloorInfo[];
  allRooms: RoomInfo[];
  wallT: number;
  windowCount: number;
  pickAsset: (
    slotKey: string,
    query: TagQuery,
    role: 'centerpiece' | 'primary' | 'secondary' | 'utility',
    mandatory?: boolean
  ) => CatalogAssetManifest | null;
  placeCatalogAsset: (
    asset: CatalogAssetManifest | null,
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    meta: CatalogPlacement['meta'],
    scaleX?: number,
    scaleY?: number,
    scaleZ?: number,
    colorOverride?: RGBTuple
  ) => void;
  addGlassRect: (
    a: Vec2,
    b: Vec2,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    recessDepth?: number
  ) => void;
  buildWall: (
    a: Vec2,
    b: Vec2,
    y0: number,
    y1: number,
    openings: WallOpeningRect[],
    clapboard?: boolean,
    useBaseWall?: boolean
  ) => void;
  addRoofSlope: (b: MeshBuilder, p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, dy: number) => void;
  addRoofTri: (b: MeshBuilder, p0: Vec3, p1: Vec3, p2: Vec3, dy: number) => void;
  addHipRoof: (
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    baseY: number,
    pitchDeg: number,
    overhang: number,
    opts?: { addFascia?: boolean; maxRise?: number }
  ) => { peakY: number; eaveY: number; effTan: number };
  addGableRoof: (
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    baseY: number,
    pitchDeg: number,
    overhang: number,
    ridgeAxis: 'x' | 'z',
    opts?: {
      extendBack?: number;
      shingleGable?: boolean;
      rafterTails?: boolean;
      kneeBraceAsset?: CatalogAssetManifest | null;
      gableWindowAsset?: CatalogAssetManifest | null;
      gableWindowYOffset?: number;
      capBackGable?: boolean;
    }
  ) => { peakY: number; eaveY: number; ridgeH: number; effTan: number };
  addBrickChimney: (
    sideX: number,
    dirX: 1 | -1,
    cz: number,
    topY: number,
    opts?: { taperedStone?: boolean; widthZ?: number }
  ) => void;
  addRearPorch: (mainZ0: number, foundationH: number, width?: number, depth?: number) => void;
  addStandardInteriors: (
    mainX0: number,
    mainX1: number,
    mainZ0: number,
    mainZ1: number,
    floors: Array<{ y0: number; h: number }>,
    entryCenterX: number,
    extraSpots?: Array<{ id: string; cx: number; cz: number; y: number; h: number; floor: number }>
  ) => void;
}

/**
 * Watertight Late-1800s / Early-1900s Single-Family Residential Compiler:
 * Builds 3 iconic historic American detached house archetypes:
 * 1. `foursquare` — 1900s American Foursquare (pyramidal hip roof, large centered hip attic dormer,
 *    full-width porch on tapered piers, side dining bay window, classic 2.5-story boxy proportions)
 * 2. `craftsman_bungalow` — 1910s Craftsman Bungalow (low-pitched front gable with deep overhanging
 *    eaves, exposed rafter tails, timber knee braces, nested porch gable on battered stone piers,
 *    side shed dormer, tapered river-stone fireplace chimney, tripartite 6-over-1 window)
 * 3. `second_empire_house` — 1880s Second Empire Mansard House (steep 72° slate mansard 3rd story
 *    with arched mansard dormers & wrought-iron roof cresting, projecting 2-story polygonal bay
 *    window, bracketed double-door portico, corner quoins, twin corbeled brick chimneys)
 */
export function compileHeritageSFRBuilding(
  program: BuildingProgram,
  grammar: StyleGrammar,
  catalog: readonly CatalogAssetManifest[],
  sf: SingleFamilyConfig,
  style: HeritageSFRStyle
): CompiledBuilding {
  const rng = new SeededRandom(program.seed);
  const wealth = program.wealth;

  // 1. Material Palette & Sub-Style DNA roll
  const palRng = rng.fork('material_dna');
  let activePalette: ArchitecturalPalette = grammar.palette;
  let materialPaletteName = 'Signature Palette';
  let chosenPalettePreferredTags: string[] = [];
  let chosenMaterialCost = 0;

  if (grammar.paletteVariants.length > 0) {
    if (program.paletteVariantId && program.paletteVariantId !== 'auto') {
      if (program.paletteVariantId !== 'default') {
        const found = grammar.paletteVariants.find((v) => v.id === program.paletteVariantId);
        if (found) {
          activePalette = found.palette;
          materialPaletteName = found.name;
          chosenPalettePreferredTags = [...found.preferredTags];
          chosenMaterialCost = found.materialCost ?? 0;
        }
      }
    } else {
      const idx = palRng.int(0, grammar.paletteVariants.length);
      if (idx > 0) {
        const v = grammar.paletteVariants[idx - 1];
        activePalette = v.palette;
        materialPaletteName = v.name;
        chosenPalettePreferredTags = [...v.preferredTags];
        chosenMaterialCost = v.materialCost ?? 0;
      }
    }
  }

  let subStyleName = grammar.name;
  let activeSubStyleTags: string[] = [...chosenPalettePreferredTags];
  if (grammar.subStyleFamilies.length > 0) {
    const chosenSub = palRng.pick(grammar.subStyleFamilies);
    subStyleName = chosenSub.name;
    activeSubStyleTags = [...new Set([...chosenSub.tags, ...chosenPalettePreferredTags])];
  }

  const matcher = new BuildingPaletteMatcher(catalog, rng.fork('catalog'), activeSubStyleTags, wealth);
  if (chosenMaterialCost > 0) {
    matcher.spendMaterial(materialPaletteName, chosenMaterialCost);
  }

  // Builders
  const extWallB = new MeshBuilder();
  const baseWallB = new MeshBuilder();
  const trimB = new MeshBuilder();
  const roofB = new MeshBuilder();
  const metalB = new MeshBuilder();
  const balcSlabB = new MeshBuilder();
  const deckB = new MeshBuilder();
  const floorSlabB = new MeshBuilder();
  const ceilingB = new MeshBuilder();
  const intWallB = new MeshBuilder();
  const stairB = new MeshBuilder();
  const emissiveB = new MeshBuilder();
  const glassB = new MeshBuilder();

  const instances: CatalogPlacement[] = [];
  const lights: RoomLightAnchor[] = [];
  const compiledFloors: CompiledFloorInfo[] = [];
  const allRooms: RoomInfo[] = [];
  const wallT = Math.max(0.24, Math.min(0.36, grammar.zones.base.wallThickness));

  const ctx: HeritageBuildContext = {
    program,
    grammar,
    sf,
    rng,
    matcher,
    activePalette,
    materialPaletteName,
    subStyleName,
    extWallB,
    baseWallB,
    trimB,
    roofB,
    metalB,
    balcSlabB,
    deckB,
    floorSlabB,
    ceilingB,
    intWallB,
    stairB,
    emissiveB,
    glassB,
    instances,
    lights,
    compiledFloors,
    allRooms,
    wallT,
    windowCount: 0,
    pickAsset(slotKey, query, role, mandatory = false) {
      return matcher.resolve(
        slotKey,
        query,
        { occupancy: 'single_family', eraRange: grammar.eraRange },
        { role, mandatory, maxRemainingShare: role === 'centerpiece' ? 0.35 : 0.25 }
      );
    },
    placeCatalogAsset(asset, x, y, z, nx, nz, meta, scaleX = 1, scaleY = 1, scaleZ = 1, colorOverride) {
      if (!asset) return;
      const yaw = rotationYFromOutwardNormal(nx, nz);
      const color: RGBTuple =
        colorOverride ??
        (asset.category === 'window' ||
        asset.category === 'porch_column' ||
        asset.category === 'cornice_bracket' ||
        asset.category === 'facade_ornament' ||
        asset.category === 'dormer'
          ? activePalette.trim
          : asset.category === 'rooftop_vent'
            ? activePalette.metal
            : asset.defaultColor ?? activePalette.trim);
      instances.push({
        assetId: asset.id,
        matrix: makeTransformMatrix(x, y, z, yaw, scaleX, scaleY, scaleZ),
        color,
        meta,
      });
    },
    addGlassRect(a, b, u0, u1, y0, y1, recessDepth = 0.14) {
      const len = edgeLength2D(a, b);
      if (len < 1e-4) return;
      const dx = (b[0] - a[0]) / len;
      const dz = (b[1] - a[1]) / len;
      const nOut = edgeOutwardNormalXZ(a, b);
      const gx0 = a[0] + dx * u0 - nOut[0] * recessDepth;
      const gz0 = a[1] + dz * u0 - nOut[1] * recessDepth;
      const gx1 = a[0] + dx * u1 - nOut[0] * recessDepth;
      const gz1 = a[1] + dz * u1 - nOut[1] * recessDepth;
      glassB.addQuad([gx0, y0, gz0], [gx1, y0, gz1], [gx1, y1, gz1], [gx0, y1, gz0]);
    },
    buildWall(a, b, y0, y1, openings, clapboard = true, useBaseWall = false) {
      const len = edgeLength2D(a, b);
      const bandH = y1 - y0;
      if (len < 0.06 || bandH < 0.05) return;
      const nOut = edgeOutwardNormalXZ(a, b);
      const nIn: Vec2 = [-nOut[0], -nOut[1]];
      const innerA: Vec2 = [a[0] + nIn[0] * wallT, a[1] + nIn[1] * wallT];
      const innerB: Vec2 = [b[0] + nIn[0] * wallT, b[1] + nIn[1] * wallT];
      const targetB = useBaseWall ? baseWallB : extWallB;
      const localOps: WallOpeningRect[] = openings
        .filter((op) => op.v1 > y0 + 0.01 && op.v0 < y1 - 0.01)
        .map((op) => ({
          u0: op.u0,
          u1: op.u1,
          v0: Math.max(0, op.v0 - y0),
          v1: Math.min(bandH, op.v1 - y0),
        }));
      targetB.addThickWallWithOpenings(a, b, innerA, innerB, y0, y1, localOps);

      if (clapboard && !useBaseWall) {
        const courseH = 0.24;
        const dx = (b[0] - a[0]) / len;
        const dz = (b[1] - a[1]) / len;
        const lapProj = 0.014;
        const lapThick = 0.03;
        for (let cy = y0 + 0.14; cy < y1 - 0.12; cy += courseH) {
          const hits = openings
            .filter((op) => cy + lapThick > op.v0 - 0.05 && cy < op.v1 + 0.05)
            .sort((p, q) => p.u0 - q.u0);
          let u = 0.08;
          for (const op of hits) {
            const endU = Math.min(len - 0.08, op.u0 - 0.06);
            if (endU - u > 0.22) {
              const p0: Vec2 = [a[0] + dx * u, a[1] + dz * u];
              const p1: Vec2 = [a[0] + dx * endU, a[1] + dz * endU];
              const p2: Vec2 = [p1[0] + nOut[0] * lapProj, p1[1] + nOut[1] * lapProj];
              const p3: Vec2 = [p0[0] + nOut[0] * lapProj, p0[1] + nOut[1] * lapProj];
              extWallB.addPolygonSlab([p0, p3, p2, p1], cy, cy + lapThick);
            }
            u = Math.max(u, op.u1 + 0.06);
          }
          if (len - 0.08 - u > 0.22) {
            const p0: Vec2 = [a[0] + dx * u, a[1] + dz * u];
            const p1: Vec2 = [a[0] + dx * (len - 0.08), a[1] + dz * (len - 0.08)];
            const p2: Vec2 = [p1[0] + nOut[0] * lapProj, p1[1] + nOut[1] * lapProj];
            const p3: Vec2 = [p0[0] + nOut[0] * lapProj, p0[1] + nOut[1] * lapProj];
            extWallB.addPolygonSlab([p0, p3, p2, p1], cy, cy + lapThick);
          }
        }
      }
    },
    addRoofSlope(b, p0, p1, p2, p3, dy) {
      b.addQuad(p0, p1, p2, p3);
      const b0: Vec3 = [p0[0], p0[1] - dy, p0[2]];
      const b1: Vec3 = [p1[0], p1[1] - dy, p1[2]];
      const b2: Vec3 = [p2[0], p2[1] - dy, p2[2]];
      const b3: Vec3 = [p3[0], p3[1] - dy, p3[2]];
      b.addQuad(b3, b2, b1, b0);
      b.addQuad(b0, b1, p1, p0);
      b.addQuad(b1, b2, p2, p1);
      b.addQuad(b2, b3, p3, p2);
      b.addQuad(b3, b0, p0, p3);
    },
    addRoofTri(b, p0, p1, p2, dy) {
      b.addFlatTri(p0, p1, p2);
      const b0: Vec3 = [p0[0], p0[1] - dy, p0[2]];
      const b1: Vec3 = [p1[0], p1[1] - dy, p1[2]];
      const b2: Vec3 = [p2[0], p2[1] - dy, p2[2]];
      b.addFlatTri(b2, b1, b0);
      b.addQuad(b0, b1, p1, p0);
      b.addQuad(b1, b2, p2, p1);
      b.addQuad(b2, b0, p0, p2);
    },
    addHipRoof(x0, x1, z0, z1, baseY, pitchDeg, overhang, opts = {}) {
      const w = x1 - x0;
      const d = z1 - z0;
      const halfSpan = Math.min(w, d) * 0.5;
      const tanP = Math.tan((pitchDeg * Math.PI) / 180);
      const ridgeH = Math.min(opts.maxRise ?? 4.2, halfSpan * tanP);
      const effTan = ridgeH / Math.max(0.4, halfSpan);
      const peakY = baseY + ridgeH;
      const eaveY = baseY - overhang * effTan;
      const rt = 0.14;
      const rx0 = x0 - overhang;
      const rx1 = x1 + overhang;
      const rz0 = z0 - overhang;
      const rz1 = z1 + overhang;

      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      if (w >= d) {
        const halfRidge = Math.max(0.08, (w - d) * 0.5);
        const mx0 = cx - halfRidge;
        const mx1 = cx + halfRidge;
        // Front & Back trapezoids (4 distinct corners) + Left & Right hip triangles (3 distinct corners!)
        ctx.addRoofSlope(roofB, [mx0, peakY + rt, cz], [rx0, eaveY + rt, rz1], [rx1, eaveY + rt, rz1], [mx1, peakY + rt, cz], rt);
        ctx.addRoofSlope(roofB, [mx1, peakY + rt, cz], [rx1, eaveY + rt, rz0], [rx0, eaveY + rt, rz0], [mx0, peakY + rt, cz], rt);
        ctx.addRoofTri(roofB, [mx0, peakY + rt, cz], [rx0, eaveY + rt, rz0], [rx0, eaveY + rt, rz1], rt);
        ctx.addRoofTri(roofB, [mx1, peakY + rt, cz], [rx1, eaveY + rt, rz1], [rx1, eaveY + rt, rz0], rt);
        roofB.addBox(mx0 - 0.11, peakY + rt - 0.02, cz - 0.11, mx1 + 0.11, peakY + rt + 0.08, cz + 0.11);
      } else {
        const halfRidge = Math.max(0.08, (d - w) * 0.5);
        const mz0 = cz - halfRidge;
        const mz1 = cz + halfRidge;
        // Left & Right trapezoids + Front & Back hip triangles!
        ctx.addRoofSlope(roofB, [cx, peakY + rt, mz0], [rx0, eaveY + rt, rz0], [rx0, eaveY + rt, rz1], [cx, peakY + rt, mz1], rt);
        ctx.addRoofSlope(roofB, [cx, peakY + rt, mz1], [rx1, eaveY + rt, rz1], [rx1, eaveY + rt, rz0], [cx, peakY + rt, mz0], rt);
        ctx.addRoofTri(roofB, [cx, peakY + rt, mz1], [rx0, eaveY + rt, rz1], [rx1, eaveY + rt, rz1], rt);
        ctx.addRoofTri(roofB, [cx, peakY + rt, mz0], [rx1, eaveY + rt, rz0], [rx0, eaveY + rt, rz0], rt);
        roofB.addBox(cx - 0.11, peakY + rt - 0.02, mz0 - 0.11, cx + 0.11, peakY + rt + 0.08, mz1 + 0.11);
      }

      if (opts.addFascia !== false) {
        // Perimeter boxed eaves fascia & soffit
        trimB.addBox(rx0 - 0.04, eaveY - 0.05, rz1 - 0.04, rx1 + 0.04, eaveY + 0.22, rz1 + 0.04);
        trimB.addBox(rx0 - 0.04, eaveY - 0.05, rz0 - 0.04, rx1 + 0.04, eaveY + 0.22, rz0 + 0.04);
        trimB.addBox(rx0 - 0.04, eaveY - 0.05, rz0 - 0.04, rx0 + 0.04, eaveY + 0.22, rz1 + 0.04);
        trimB.addBox(rx1 - 0.04, eaveY - 0.05, rz0 - 0.04, rx1 + 0.04, eaveY + 0.22, rz1 + 0.04);
        trimB.addBox(rx0, eaveY - 0.05, rz0, rx1, eaveY + 0.02, z0 + 0.06);
        trimB.addBox(rx0, eaveY - 0.05, z1 - 0.06, rx1, eaveY + 0.02, rz1);
        trimB.addBox(rx0, eaveY - 0.05, z0, x0 + 0.06, eaveY + 0.02, z1);
        trimB.addBox(x1 - 0.06, eaveY - 0.05, z0, rx1, eaveY + 0.02, z1);
      }

      return { peakY: peakY + rt, eaveY, effTan };
    },
    addGableRoof(x0, x1, z0, z1, baseY, pitchDeg, overhang, ridgeAxis, opts = {}) {
      const tanP = Math.tan((pitchDeg * Math.PI) / 180);
      const rt = 0.14;
      const rakeW = 0.13;
      const extendBack = opts.extendBack ?? 0;

      if (ridgeAxis === 'z') {
        const halfSpan = (x1 - x0) * 0.5;
        const ridgeH = Math.min(3.8, halfSpan * tanP);
        const effTan = ridgeH / Math.max(0.4, halfSpan);
        const xMid = (x0 + x1) * 0.5;
        const peakY = baseY + ridgeH;
        const eaveY = baseY - overhang * effTan;
        const rx0 = x0 - overhang;
        const rx1 = x1 + overhang;
        const rz0 = z0 - (extendBack > 0 ? extendBack : overhang);
        const rz1 = z1 + overhang;

        ctx.addRoofSlope(roofB, [rx0, eaveY + rt, rz0], [rx0, eaveY + rt, rz1], [xMid, peakY + rt, rz1], [xMid, peakY + rt, rz0], rt);
        ctx.addRoofSlope(roofB, [xMid, peakY + rt, rz0], [xMid, peakY + rt, rz1], [rx1, eaveY + rt, rz1], [rx1, eaveY + rt, rz0], rt);

        // Side eaves fascia & soffits
        trimB.addBox(rx0 - 0.04, eaveY - 0.04, rz0, rx0 + 0.04, eaveY + 0.2, rz1);
        trimB.addBox(rx1 - 0.04, eaveY - 0.04, rz0, rx1 + 0.04, eaveY + 0.2, rz1);
        trimB.addBox(rx0, eaveY - 0.04, rz0, x0 + 0.05, eaveY + 0.03, rz1);
        trimB.addBox(x1 - 0.05, eaveY - 0.04, rz0, rx1, eaveY + 0.03, rz1);

        // Exposed Craftsman rafter tails protruding neatly along both side eaves!
        if (opts.rafterTails) {
          const tailCount = Math.max(6, Math.floor((rz1 - rz0 - 0.4) / 0.68));
          for (let i = 0; i <= tailCount; i++) {
            const tz = rz0 + 0.25 + (i / tailCount) * (rz1 - rz0 - 0.5);
            trimB.addBox(rx0 - 0.08, eaveY - 0.14, tz - 0.045, x0 + 0.04, eaveY + 0.02, tz + 0.045);
            trimB.addBox(x1 - 0.04, eaveY - 0.14, tz - 0.045, rx1 + 0.08, eaveY + 0.02, tz + 0.045);
          }
        }

        // Front (and optionally back) bargeboard rakes
        const rakeZs = opts.capBackGable !== false && extendBack === 0 ? [rz1 - rakeW, rz0] : [rz1 - rakeW];
        for (const fz0 of rakeZs) {
          const fz1 = fz0 + rakeW + 0.02;
          ctx.addRoofSlope(trimB, [rx0 - 0.02, eaveY + 0.02, fz0], [rx0 - 0.02, eaveY + 0.02, fz1], [xMid, peakY + 0.02, fz1], [xMid, peakY + 0.02, fz0], 0.2);
          ctx.addRoofSlope(trimB, [xMid, peakY + 0.02, fz0], [xMid, peakY + 0.02, fz1], [rx1 + 0.02, eaveY + 0.02, fz1], [rx1 + 0.02, eaveY + 0.02, fz0], 0.2);
        }

        // Horizontal gable belt molding
        trimB.addBox(x0 - 0.1, baseY - 0.14, z1 - 0.04, x1 + 0.1, baseY + 0.04, z1 + 0.16);
        if (opts.capBackGable !== false && extendBack === 0) {
          trimB.addBox(x0 - 0.1, baseY - 0.14, z0 - 0.16, x1 + 0.1, baseY + 0.04, z0 + 0.04);
        }

        // Solid front gable triangle wall at z1
        extWallB.addFlatTri([x0, baseY - 0.02, z1], [x1, baseY - 0.02, z1], [xMid, peakY + 0.04, z1]);
        extWallB.addFlatTri([x1, baseY - 0.02, z1 - wallT], [x0, baseY - 0.02, z1 - wallT], [xMid, peakY + 0.04, z1 - wallT]);
        if (opts.capBackGable !== false && extendBack === 0) {
          extWallB.addFlatTri([x1, baseY - 0.02, z0], [x0, baseY - 0.02, z0], [xMid, peakY + 0.04, z0]);
          extWallB.addFlatTri([x0, baseY - 0.02, z0 + wallT], [x1, baseY - 0.02, z0 + wallT], [xMid, peakY + 0.04, z0 + wallT]);
        }

        // Cedar shingle horizontal bands across front gable triangle!
        if (opts.shingleGable) {
          for (let sy = baseY + 0.2; sy < peakY - 0.24; sy += 0.22) {
            const frac = 1 - (sy - baseY) / Math.max(0.2, ridgeH);
            const hw = Math.max(0.18, halfSpan * frac - 0.12);
            extWallB.addBox(xMid - hw, sy, z1, xMid + hw, sy + 0.04, z1 + 0.02);
          }
        }

        // Sculpted Craftsman Timber Knee-Brace Brackets under front gable bargeboard!
        if (opts.kneeBraceAsset) {
          const kb = opts.kneeBraceAsset;
          const kbScale = Math.min(1.0, (overhang + 0.08) / kb.bounds.depth);
          const kbH = kb.bounds.height * kbScale;
          // 3 knee braces: left slope mid, right slope mid, and peak!
          const placements = [
            { x: x0 + halfSpan * 0.16, y: baseY + ridgeH * 0.16 - kbH + 0.08 },
            { x: x1 - halfSpan * 0.16, y: baseY + ridgeH * 0.16 - kbH + 0.08 },
            { x: xMid, y: peakY - kbH - 0.04 },
          ];
          for (const p of placements) {
            ctx.placeCatalogAsset(
              kb,
              p.x,
              p.y,
              z1,
              0,
              1,
              { floor: 1, role: 'craftsman_knee_brace' },
              kbScale,
              kbScale,
              kbScale
            );
          }
        }

        // Optional attic gable window
        if (opts.gableWindowAsset && ridgeH >= 1.35) {
          const gw = opts.gableWindowAsset;
          const maxH = Math.min(ridgeH * 0.56, gw.bounds.height);
          const s = maxH / gw.bounds.height;
          ctx.placeCatalogAsset(
            gw,
            xMid,
            baseY + (opts.gableWindowYOffset ?? 0.14),
            z1 + 0.01,
            0,
            1,
            { floor: 1, role: 'gable_attic_window' },
            s,
            s,
            1
          );
          ctx.windowCount++;
        }

        roofB.addBox(xMid - 0.12, peakY + rt - 0.02, rz0, xMid + 0.12, peakY + rt + 0.08, rz1 + 0.02);
        return { peakY: peakY + rt, eaveY, ridgeH, effTan };
      } else {
        const halfSpan = (z1 - z0) * 0.5;
        const ridgeH = Math.min(3.8, halfSpan * tanP);
        const effTan = ridgeH / Math.max(0.4, halfSpan);
        const zMid = (z0 + z1) * 0.5;
        const peakY = baseY + ridgeH;
        const eaveY = baseY - overhang * effTan;
        const rx0 = x0 - overhang;
        const rx1 = x1 + overhang;
        const rz0 = z0 - overhang;
        const rz1 = z1 + overhang;

        ctx.addRoofSlope(roofB, [rx0, peakY + rt, zMid], [rx0, eaveY + rt, rz1], [rx1, eaveY + rt, rz1], [rx1, peakY + rt, zMid], rt);
        ctx.addRoofSlope(roofB, [rx0, eaveY + rt, rz0], [rx0, peakY + rt, zMid], [rx1, peakY + rt, zMid], [rx1, eaveY + rt, rz0], rt);
        trimB.addBox(rx0, eaveY - 0.05, rz1 - 0.05, rx1, eaveY + 0.22, rz1 + 0.05);
        trimB.addBox(rx0, eaveY - 0.05, rz0 - 0.05, rx1, eaveY + 0.22, rz0 + 0.05);
        extWallB.addFlatTri([x0, baseY - 0.02, z0], [x0, baseY - 0.02, z1], [x0, peakY + 0.04, zMid]);
        extWallB.addFlatTri([x1, baseY - 0.02, z1], [x1, baseY - 0.02, z0], [x1, peakY + 0.04, zMid]);
        roofB.addBox(rx0 - 0.02, peakY + rt - 0.02, zMid - 0.12, rx1 + 0.02, peakY + rt + 0.08, zMid + 0.12);
        return { peakY: peakY + rt, eaveY, ridgeH, effTan };
      }
    },
    addBrickChimney(sideX, dirX, cz, topY, opts = {}) {
      const wZ = opts.widthZ ?? 1.25;
      const halfZ = wZ * 0.5;
      const baseDepth = opts.taperedStone ? 0.88 : 0.64;
      const midDepth = opts.taperedStone ? 0.66 : 0.52;
      const topDepth = opts.taperedStone ? 0.54 : 0.48;
      const shoulderY = opts.taperedStone ? 3.2 : 3.9;

      const x0Base = dirX < 0 ? sideX - baseDepth : sideX - 0.05;
      const x1Base = dirX < 0 ? sideX + 0.05 : sideX + baseDepth;
      baseWallB.addBox(x0Base, 0, cz - halfZ, x1Base, shoulderY, cz + halfZ);

      // Sloped stone shoulder cap
      trimB.addBeveledBox((x0Base + x1Base) * 0.5, shoulderY + 0.06, cz, baseDepth + 0.08, 0.12, wZ + 0.08, 0.016);

      const x0Mid = dirX < 0 ? sideX - midDepth : sideX - 0.05;
      const x1Mid = dirX < 0 ? sideX + 0.05 : sideX + midDepth;
      baseWallB.addBox(x0Mid, shoulderY + 0.1, cz - halfZ * 0.78, x1Mid, topY - 0.6, cz + halfZ * 0.78);

      const x0Top = dirX < 0 ? sideX - topDepth : sideX - 0.05;
      const x1Top = dirX < 0 ? sideX + 0.05 : sideX + topDepth;
      baseWallB.addBox(x0Top, topY - 0.6, cz - halfZ * 0.72, x1Top, topY, cz + halfZ * 0.72);

      // Corbeled crown + cap + clay flue pots
      const cxM = (x0Top + x1Top) * 0.5;
      baseWallB.addBeveledBox(cxM, topY + 0.08, cz, topDepth + 0.14, 0.15, wZ * 0.72 + 0.14, 0.015);
      trimB.addBeveledBox(cxM, topY + 0.2, cz, topDepth + 0.2, 0.1, wZ * 0.72 + 0.2, 0.014);
      for (const dz of [-0.24, 0.24]) {
        metalB.addCylinder(cxM, cz + dz, topY + 0.24, topY + 0.56, 0.09, 0.075, 10);
      }
    },
    addRearPorch(mainZ0, foundationH, width = 4.0, depth = 1.9) {
      if (!sf.rearDeck) return;
      const rx0 = -width * 0.5;
      const rx1 = width * 0.5;
      const rz0 = mainZ0 - depth;
      const deckTopY = foundationH + 0.02;
      deckB.addBox(rx0, foundationH - 0.16, rz0, rx1, deckTopY, mainZ0 + 0.04);
      // Corner support posts down to grade + railing newel posts up to rail height!
      const railTopY = deckTopY + 0.92;
      const railBotY = deckTopY + 0.12;
      const stairHalfW = 0.72;
      for (const px of [rx0 + 0.12, rx1 - 0.12]) {
        deckB.addBox(px - 0.06, 0, rz0 + 0.06, px + 0.06, railTopY + 0.04, rz0 + 0.18);
        deckB.addBox(px - 0.06, deckTopY, mainZ0 - 0.12, px + 0.06, railTopY + 0.04, mainZ0);
      }
      for (const sx of [-stairHalfW - 0.06, stairHalfW + 0.06]) {
        deckB.addBox(sx - 0.055, deckTopY, rz0 + 0.06, sx + 0.055, railTopY + 0.04, rz0 + 0.17);
      }
      // Perimeter wood deck railings (skipping center stair opening [-stairHalfW .. +stairHalfW])
      const addDeckRailX = (xA: number, xB: number, zPos: number) => {
        if (xB - xA < 0.25) return;
        deckB.addBox(xA, railTopY - 0.05, zPos - 0.04, xB, railTopY + 0.02, zPos + 0.04);
        deckB.addBox(xA, railBotY, zPos - 0.035, xB, railBotY + 0.045, zPos + 0.035);
        const cnt = Math.max(2, Math.floor((xB - xA) / 0.15));
        for (let k = 1; k < cnt; k++) {
          const bx = xA + (k / cnt) * (xB - xA);
          deckB.addBox(bx - 0.018, railBotY + 0.04, zPos - 0.018, bx + 0.018, railTopY - 0.04, zPos + 0.018);
        }
      };
      const addDeckRailZ = (xPos: number, zA: number, zB: number) => {
        if (zB - zA < 0.25) return;
        deckB.addBox(xPos - 0.04, railTopY - 0.05, zA, xPos + 0.04, railTopY + 0.02, zB);
        deckB.addBox(xPos - 0.035, railBotY, zA, xPos + 0.035, railBotY + 0.045, zB);
        const cnt = Math.max(2, Math.floor((zB - zA) / 0.15));
        for (let k = 1; k < cnt; k++) {
          const bz = zA + (k / cnt) * (zB - zA);
          deckB.addBox(xPos - 0.018, railBotY + 0.04, bz - 0.018, xPos + 0.018, railTopY - 0.04, bz + 0.018);
        }
      };
      addDeckRailX(rx0 + 0.12, -stairHalfW - 0.06, rz0 + 0.12);
      addDeckRailX(stairHalfW + 0.06, rx1 - 0.12, rz0 + 0.12);
      addDeckRailZ(rx0 + 0.12, rz0 + 0.12, mainZ0 - 0.06);
      addDeckRailZ(rx1 - 0.12, rz0 + 0.12, mainZ0 - 0.06);
      // Centered backyard deck steps aligned directly with the rear deck door at x = 0!
      for (let st = 0; st < 4; st++) {
        const sh = deckTopY / 4;
        deckB.addBox(-stairHalfW, st * sh, rz0 - (4 - st) * 0.3, stairHalfW, (st + 1) * sh, rz0);
      }
    },
    addStandardInteriors(mainX0, mainX1, mainZ0, mainZ1, floors, entryCenterX, extraSpots = []) {
      if (!program.generateInteriors) return;
      const midX = (mainX0 + mainX1) * 0.5;
      const midZ = (mainZ0 + mainZ1) * 0.5;
      const mainRing: Vec2[] = [
        [mainX0, mainZ1],
        [mainX1, mainZ1],
        [mainX1, mainZ0],
        [mainX0, mainZ0],
      ];
      for (let f = 0; f < floors.length; f++) {
        const { y0, h } = floors[f];
        const clearTop = y0 + h - 0.18;
        intWallB.addPartitionWall([mainX0 + wallT, midZ], [mainX1 - wallT, midZ], y0 + 0.18, clearTop, 0.14);
        intWallB.addPartitionWall([midX, mainZ0 + wallT], [midX, mainZ1 - wallT], y0 + 0.18, clearTop, 0.14);
        if (f === 0 && floors.length >= 2) {
          const sx = Math.max(mainX0 + 1.2, Math.min(mainX1 - 1.2, entryCenterX));
          for (let st = 0; st < 11; st++) {
            const sy = y0 + 0.18 + (st / 11) * (h - 0.18);
            const sz = 1.4 - st * 0.25;
            stairB.addBox(sx - 0.52, sy, sz - 0.24, sx + 0.52, sy + 0.13, sz);
          }
        }
        const floorRooms: RoomInfo[] = [];
        const spots = [
          { id: `f${f}_fl`, cx: (mainX0 + midX) * 0.5, cz: mainZ1 - 1.8 },
          { id: `f${f}_fr`, cx: (midX + mainX1) * 0.5, cz: mainZ1 - 1.8 },
          { id: `f${f}_rl`, cx: (mainX0 + midX) * 0.5, cz: mainZ0 + 1.8 },
          { id: `f${f}_rr`, cx: (midX + mainX1) * 0.5, cz: mainZ0 + 1.8 },
        ];
        for (const sp of spots) {
          const isLit = rng.chance(Math.min(0.95, grammar.interior.litRoomProbability + 0.15));
          const rType: RoomInfo['type'] = f === 0 ? 'apartment_living' : 'apartment_bedroom';
          const room: RoomInfo = {
            id: sp.id,
            floor: f,
            type: rType,
            polygon: [
              [sp.cx - 1.4, sp.cz - 1.4],
              [sp.cx + 1.4, sp.cz - 1.4],
              [sp.cx + 1.4, sp.cz + 1.4],
              [sp.cx - 1.4, sp.cz + 1.4],
            ],
            center: [sp.cx, sp.cz],
            isLit,
            edgeIndex: 0,
          };
          floorRooms.push(room);
          allRooms.push(room);
          if (isLit) {
            const lightY = y0 + h - 0.26;
            emissiveB.addBox(sp.cx - 0.72, lightY - 0.04, sp.cz - 0.72, sp.cx + 0.72, lightY + 0.02, sp.cz + 0.72);
            lights.push({
              roomId: sp.id,
              floor: f,
              roomType: rType,
              position: [sp.cx, lightY - 0.12, sp.cz],
              color: grammar.interior.warmLightColor,
              intensity: 2.5,
              radius: 6.4,
              isLit: true,
            });
          }
        }
        compiledFloors.push({
          floorIndex: f,
          elevation: y0,
          height: h,
          zone: f === 0 ? 'base' : 'shaft',
          outer: mainRing,
          holes: [],
          rooms: floorRooms,
        });
      }
      for (const es of extraSpots) {
        allRooms.push({
          id: es.id,
          floor: es.floor,
          type: 'apartment_bedroom',
          polygon: [
            [es.cx - 1.2, es.cz - 1.2],
            [es.cx + 1.2, es.cz - 1.2],
            [es.cx + 1.2, es.cz + 1.2],
            [es.cx - 1.2, es.cz + 1.2],
          ],
          center: [es.cx, es.cz],
          isLit: true,
          edgeIndex: 0,
        });
        const lightY = es.y + es.h - 0.24;
        emissiveB.addBox(es.cx - 0.55, lightY - 0.03, es.cz - 0.55, es.cx + 0.55, lightY + 0.02, es.cz + 0.55);
        lights.push({
          roomId: es.id,
          floor: es.floor,
          roomType: 'apartment_bedroom',
          position: [es.cx, lightY - 0.1, es.cz],
          color: grammar.interior.warmLightColor,
          intensity: 2.4,
          radius: 5.8,
          isLit: true,
        });
      }
    },
  };

  let siteHint: NonNullable<CompiledBuilding['siteHint']>;
  let compositionLabel = grammar.name;
  let floorCount = 2;
  let maxY = 11.0;

  if (style === 'foursquare') {
    const res = buildAmericanFoursquare(ctx);
    siteHint = res.siteHint;
    compositionLabel = res.compositionLabel;
    floorCount = res.floorCount;
    maxY = res.maxY;
  } else if (style === 'craftsman_bungalow') {
    const res = buildCraftsmanBungalow(ctx);
    siteHint = res.siteHint;
    compositionLabel = res.compositionLabel;
    floorCount = res.floorCount;
    maxY = res.maxY;
  } else {
    const res = buildSecondEmpireHouse(ctx);
    siteHint = res.siteHint;
    compositionLabel = res.compositionLabel;
    floorCount = res.floorCount;
    maxY = res.maxY;
  }

  // Assemble renderer-agnostic procedural shell parts
  const shells: ProceduralShellMesh[] = [];
  const pushShell = (
    key: string,
    role: ProceduralShellMesh['role'],
    builder: MeshBuilder,
    color: RGBTuple,
    roughness: number,
    metalness: number,
    emissive?: RGBTuple,
    emissiveIntensity?: number
  ) => {
    if (builder.triangleCount === 0) return;
    shells.push({
      key,
      role,
      color,
      roughness,
      metalness,
      emissive,
      emissiveIntensity,
      mesh: builder.build(),
    });
  };

  pushShell('exterior_wall', 'exterior_wall', extWallB, activePalette.exteriorWall, 0.84, 0.02);
  pushShell('base_wall', 'base_wall', baseWallB, activePalette.baseWall, 0.9, 0.02);
  pushShell('trim_sweep', 'trim_sweep', trimB, activePalette.trim, 0.62, 0.03);
  pushShell('roof', 'roof', roofB, activePalette.roof, 0.85, 0.05);
  pushShell('metal_trim', 'metal_trim', metalB, activePalette.metal, 0.4, 0.66);
  pushShell('balcony_slab', 'balcony_slab', balcSlabB, activePalette.balconySlab, 0.85, 0.02);
  pushShell('deck_surface', 'deck_surface', deckB, activePalette.deckSurface, 0.82, 0.02);
  pushShell('floor_slab', 'floor_slab', floorSlabB, activePalette.interiorFloor, 0.76, 0.02);
  pushShell('ceiling', 'ceiling', ceilingB, activePalette.interiorCeiling, 0.92, 0.0);
  pushShell('interior_wall', 'interior_wall', intWallB, activePalette.interiorWall, 0.9, 0.0);
  pushShell('stair_core', 'stair_core', stairB, activePalette.interiorFloor, 0.76, 0.02);
  pushShell(
    'lit_interior_emissive',
    'lit_interior_emissive',
    emissiveB,
    grammar.interior.warmLightColor,
    0.4,
    0.0,
    grammar.interior.warmLightColor,
    2.5
  );

  const shellTriangles = shells.reduce((acc, p) => acc + p.mesh.indices.length / 3, 0);
  const glassPanes = glassB.build();
  const glassTriangles = glassPanes.indices.length / 3;

  const { houseMinX, houseMaxX, houseMinZ, houseMaxZ } = siteHint;
  const center: Vec3 = [(houseMinX + houseMaxX) * 0.5, maxY * 0.5, (houseMinZ + houseMaxZ) * 0.5];
  const radius = Math.hypot((houseMaxX - houseMinX) * 0.5, maxY * 0.5, (houseMaxZ - houseMinZ) * 0.5);

  return {
    id: program.id,
    seed: program.seed,
    program,
    grammar,
    bounds: {
      min: [houseMinX, 0, houseMinZ],
      max: [houseMaxX, maxY, houseMaxZ],
      center,
      radius,
    },
    shells,
    glassPanes,
    instances,
    floors: compiledFloors,
    terraces: [],
    lights,
    budget: matcher.getBudgetLedger(),
    siteHint,
    stats: {
      shellTriangles,
      glassTriangles,
      instanceCount: instances.length,
      uniqueCatalogAssets: new Set(instances.map((i) => i.assetId)).size,
      floorCount,
      roomCount: allRooms.length,
      windowCount: ctx.windowCount,
      balconyCount: 0,
      terraceCount: 0,
      isSymmetric: style === 'foursquare',
      compositionLabel,
      materialPaletteName,
      subStyleName,
      appliedArticulation: 'none',
    },
  };
}

// ============================================================================
// 1. 1900s AMERICAN FOURSQUARE
//    - Classic Pyramidal-Hip Foursquare (hip roof + centered hip dormer + tapered porch piers)
//    - 1910s Side-Gable Brick Craftsman Foursquare (steep side-gable roof + exposed gable knee braces +
//      wide full-span shed attic dormer with 3 paired window banks & bracketed eaves + massive full-height
//      brick porch piers + solid brick parapet knee-walls with limestone coping + 2nd-floor triple/twin-accent rhythm)
// ============================================================================
function buildAmericanFoursquare(ctx: HeritageBuildContext) {
  const { program, grammar, sf, rng, extWallB, baseWallB, trimB, roofB, balcSlabB, floorSlabB, ceilingB, wallT } = ctx;
  const bounds = polygonBounds2D(program.footprint.outer);

  const isBrickMasonry = ctx.materialPaletteName.toLowerCase().includes('brick');
  const isSideGableCraftsman =
    program.roofType === 'gable'
      ? true
      : program.roofType === 'hip'
        ? false
        : isBrickMasonry || rng.chance(0.45);
  const useBrickPorch = isSideGableCraftsman || isBrickMasonry;
  const useClapboard = !isBrickMasonry;

  const mainW = isSideGableCraftsman
    ? Math.max(10.4, Math.min(12.2, bounds.width * 0.8))
    : Math.max(8.8, Math.min(11.4, bounds.width * 0.72));
  const mainD = isSideGableCraftsman
    ? Math.max(8.8, Math.min(10.4, bounds.depth * 0.94))
    : Math.max(8.8, Math.min(11.2, bounds.depth));
  const mainX0 = -mainW * 0.5;
  const mainX1 = mainW * 0.5;
  const mainZ0 = -mainD * 0.5;
  const mainZ1 = mainD * 0.5;

  const foundationH = isSideGableCraftsman
    ? Math.max(0.76, grammar.massing.raisedBaseHeight || 0.86)
    : Math.max(0.75, grammar.massing.raisedBaseHeight || 0.88);
  const floor0H = Math.max(2.9, grammar.zones.base.floorHeight);
  const floor1H = Math.max(2.75, grammar.zones.shaft.floorHeight);
  const f0Y0 = foundationH;
  const f0Y1 = f0Y0 + floor0H;
  const f1Y0 = f0Y1;
  const f1Y1 = f1Y0 + floor1H;
  const mainEaveY = f1Y1;
  const pitchDeg = isSideGableCraftsman
    ? 37
    : Math.max(30, Math.min(38, grammar.massing.roofPitchDeg || 34));
  const overhang = isSideGableCraftsman ? 0.68 : Math.max(0.5, grammar.massing.eaveOverhang || 0.58);

  // Alternate door / stair orientation left vs right for rich streetscape variation
  const doorOnLeft =
    program.garageSideOverride === 'left'
      ? true
      : program.garageSideOverride === 'right'
        ? false
        : rng.chance(0.5);
  const doorSideSign = doorOnLeft ? -1 : 1;
  // On Side-Gable Craftsman Foursquare, center the front door cleanly between the left & right windows;
  // steps will then be EITHER 100% directly in front of the door OR 100% offset into the far corner bay!
  const stepsFullyOffset = isSideGableCraftsman && rng.chance(0.45);
  const entryCenterX = isSideGableCraftsman ? 0 : doorSideSign * (mainW * 0.25);
  const parlorCenterX = -doorSideSign * (mainW * 0.22);

  // Resolve Foursquare & Craftsman Brick Foursquare catalog assets
  const frontDoorAsset = ctx.pickAsset(
    'foursquare_door',
    { category: 'door', requiredTags: [], preferredTags: ['foursquare_1900s', 'craftsman_1910s', 'craftsman_door'] },
    'centerpiece',
    true
  );
  const parlorWinAsset = ctx.pickAsset(
    'foursquare_parlor',
    { category: 'window', requiredTags: [], preferredTags: ['foursquare_1900s', 'craftsman_1910s', 'tripartite', 'living_room'] },
    'centerpiece'
  );
  const pairedWinAsset = ctx.pickAsset(
    'foursquare_paired_win',
    { category: 'window', requiredTags: [], preferredTags: ['foursquare_1900s', 'paired_sash', 'craftsman_1910s'] },
    'primary'
  );
  const accentSqWinAsset = ctx.pickAsset(
    'foursquare_accent_sq',
    { category: 'window', requiredTags: [], preferredTags: ['foursquare_1900s', 'accent_square', 'craftsman_1910s'] },
    'primary'
  );
  const dormerWinAsset = ctx.pickAsset(
    'foursquare_dormer_win',
    { category: 'window', requiredTags: [], preferredTags: ['foursquare_1900s', 'dormer'] },
    'centerpiece'
  );
  const singleWinAsset = ctx.pickAsset(
    'foursquare_single_win',
    { category: 'window', requiredTags: ['double_hung'], preferredTags: ['foursquare_1900s', 'craftsman_1910s'], maxWidth: 1.25 },
    'primary',
    true
  );
  const porchColAsset = ctx.pickAsset(
    'foursquare_porch_col',
    { category: 'porch_column', requiredTags: [], preferredTags: ['foursquare_1900s', 'craftsman_1910s', 'tapered_pier'] },
    'primary'
  );
  const kneeBraceAsset = ctx.pickAsset(
    'foursquare_knee_brace',
    { category: 'cornice_bracket', requiredTags: [], preferredTags: ['craftsman_1910s', 'knee_brace'] },
    'primary'
  );
  const sconceAsset = ctx.pickAsset(
    'foursquare_sconce',
    { category: 'sconce', requiredTags: [], preferredTags: ['suburban_1990s', 'historical'] },
    'utility'
  );

  // Raised rusticated stone/brick foundation + subtle water table + corner boards (clapboard only!)
  const mainRing: Vec2[] = [
    [mainX0, mainZ1],
    [mainX1, mainZ1],
    [mainX1, mainZ0],
    [mainX0, mainZ0],
  ];
  baseWallB.addPolygonSlab(mainRing, 0, foundationH);
  if (!isBrickMasonry) {
    trimB.addBox(mainX0 - 0.06, foundationH - 0.08, mainZ0 - 0.06, mainX1 + 0.06, foundationH + 0.04, mainZ1 + 0.06);
    trimB.addBox(mainX0 - 0.05, f0Y1 - 0.08, mainZ0 - 0.05, mainX1 + 0.05, f0Y1 + 0.05, mainZ1 + 0.05);
    for (const [cx, cz] of mainRing) {
      trimB.addBeveledBox(cx, (f0Y0 + mainEaveY) * 0.5, cz, 0.16, mainEaveY - f0Y0, 0.16, 0.014);
    }
  } else {
    // Crisp projecting brick soldier-course water table belt on masonry brick Foursquare!
    baseWallB.addBox(mainX0 - 0.04, foundationH - 0.07, mainZ0 - 0.04, mainX1 + 0.04, foundationH + 0.04, mainZ1 + 0.04);
  }

  // Structural floor slabs & ceilings (8cm clearance invariant!)
  const insetRing: Vec2[] = [
    [mainX0 + 0.05, mainZ1 - 0.05],
    [mainX1 - 0.05, mainZ1 - 0.05],
    [mainX1 - 0.05, mainZ0 + 0.05],
    [mainX0 + 0.05, mainZ0 + 0.05],
  ];
  floorSlabB.addPolygonSlab(insetRing, f0Y0, f0Y0 + 0.18);
  ceilingB.addPolygonSlab(insetRing, f0Y1 - 0.18, f0Y1 - 0.08);
  floorSlabB.addPolygonSlab(insetRing, f1Y0, f1Y0 + 0.18);
  ceilingB.addPolygonSlab(insetRing, f1Y1 - 0.18, f1Y1 - 0.08);

  // --- Front Wall (+Z) ---
  {
    const a: Vec2 = [mainX0, mainZ1];
    const b: Vec2 = [mainX1, mainZ1];
    const ops0: WallOpeningRect[] = [];
    const doorW = Math.min(1.5, frontDoorAsset?.bounds.width ?? 1.42);
    const doorH = Math.min(2.38, frontDoorAsset?.bounds.height ?? 2.34);
    const doorU = entryCenterX - mainX0;
    ops0.push({ u0: doorU - doorW * 0.5, u1: doorU + doorW * 0.5, v0: f0Y0, v1: f0Y0 + doorH });
    if (frontDoorAsset) {
      ctx.placeCatalogAsset(
        frontDoorAsset,
        entryCenterX,
        f0Y0,
        mainZ1,
        0,
        1,
        { floor: 0, role: 'entrance_door' },
        doorW / frontDoorAsset.bounds.width,
        doorH / frontDoorAsset.bounds.height,
        1
      );
    }
    ctx.addGlassRect(a, b, doorU - doorW * 0.42, doorU + doorW * 0.42, f0Y0 + 1.1, f0Y0 + doorH - 0.1, wallT * 0.52);
    if (sconceAsset) {
      ctx.placeCatalogAsset(
        sconceAsset,
        entryCenterX + (doorOnLeft ? doorW * 0.5 + 0.25 : -doorW * 0.5 - 0.25),
        f0Y0 + 1.65,
        mainZ1 + 0.01,
        0,
        1,
        { floor: 0, role: 'sconce' }
      );
    }

    if (isSideGableCraftsman) {
      // Exact Brick Craftsman Foursquare 1st-floor rhythm: Left paired window + Center recessed door + Right wide tripartite window!
      const leftWinX = mainX0 + mainW * 0.19;
      const rightWinX = mainX0 + mainW * 0.79;
      const lwAsset = pairedWinAsset ?? singleWinAsset;
      const rwAsset = parlorWinAsset ?? pairedWinAsset ?? singleWinAsset;
      const sill0 = f0Y0 + 0.68;

      if (lwAsset && Math.abs(leftWinX - entryCenterX) > 1.75) {
        const lw = Math.min(1.68, lwAsset.bounds.width);
        const lh = Math.min(floor0H - 0.9, lwAsset.bounds.height);
        const lU = leftWinX - mainX0;
        ops0.push({ u0: lU - lw * 0.5, u1: lU + lw * 0.5, v0: sill0, v1: sill0 + lh });
        ctx.placeCatalogAsset(lwAsset, leftWinX, sill0, mainZ1, 0, 1, { floor: 0, role: 'paired_window' }, lw / lwAsset.bounds.width, lh / lwAsset.bounds.height, 1);
        ctx.addGlassRect(a, b, lU - lw * 0.45, lU + lw * 0.45, sill0 + 0.05, sill0 + lh - 0.05, wallT * 0.52);
        ctx.windowCount++;
      }
      if (rwAsset && Math.abs(rightWinX - entryCenterX) > 2.05) {
        const rw = Math.min(2.2, rwAsset.bounds.width);
        const rh = Math.min(floor0H - 0.9, rwAsset.bounds.height);
        const rU = rightWinX - mainX0;
        ops0.push({ u0: rU - rw * 0.5, u1: rU + rw * 0.5, v0: sill0, v1: sill0 + rh });
        ctx.placeCatalogAsset(rwAsset, rightWinX, sill0, mainZ1, 0, 1, { floor: 0, role: 'parlor_window' }, rw / rwAsset.bounds.width, rh / rwAsset.bounds.height, 1);
        ctx.addGlassRect(a, b, rU - rw * 0.45, rU + rw * 0.45, sill0 + 0.05, sill0 + rh - 0.05, wallT * 0.52);
        ctx.windowCount++;
      }
    } else {
      const pWin = parlorWinAsset ?? singleWinAsset;
      if (pWin) {
        const pw = Math.min(2.25, pWin.bounds.width);
        const ph = Math.min(floor0H - 0.95, pWin.bounds.height);
        const pU = parlorCenterX - mainX0;
        const sill0 = f0Y0 + 0.72;
        ops0.push({ u0: pU - pw * 0.5, u1: pU + pw * 0.5, v0: sill0, v1: sill0 + ph });
        ctx.placeCatalogAsset(pWin, parlorCenterX, sill0, mainZ1, 0, 1, { floor: 0, role: 'parlor_window' }, pw / pWin.bounds.width, ph / pWin.bounds.height, 1);
        ctx.addGlassRect(a, b, pU - pw * 0.45, pU + pw * 0.45, sill0 + 0.05, sill0 + ph - 0.05, wallT * 0.52);
        ctx.windowCount++;
      }
    }
    ctx.buildWall(a, b, f0Y0, f0Y1, ops0, useClapboard);

    // 2nd Floor Front:
    const ops1: WallOpeningRect[] = [];
    if (isSideGableCraftsman) {
      // Iconic Brick Craftsman Foursquare 2nd-floor rhythm:
      // Wide Triple window left + Twin compact square stairwell accent windows center + Wide Triple window right!
      const sideTriAsset = parlorWinAsset ?? pairedWinAsset ?? singleWinAsset;
      const sillTri = f1Y0 + 0.72;
      if (sideTriAsset) {
        const tw = Math.min(2.25, mainW * 0.22, sideTriAsset.bounds.width);
        const th = Math.min(floor1H - 0.95, sideTriAsset.bounds.height);
        for (const frac of [0.2, 0.8]) {
          const cxU = mainW * frac;
          ops1.push({ u0: cxU - tw * 0.5, u1: cxU + tw * 0.5, v0: sillTri, v1: sillTri + th });
          ctx.placeCatalogAsset(sideTriAsset, mainX0 + cxU, sillTri, mainZ1, 0, 1, { floor: 1, role: 'tripartite_upper_window' }, tw / sideTriAsset.bounds.width, th / sideTriAsset.bounds.height, 1);
          ctx.addGlassRect(a, b, cxU - tw * 0.45, cxU + tw * 0.45, sillTri + 0.05, sillTri + th - 0.05, wallT * 0.52);
          ctx.windowCount++;
        }
      }
      const sqAsset = accentSqWinAsset ?? singleWinAsset;
      if (sqAsset) {
        const sw = Math.min(0.8, sqAsset.bounds.width);
        const sh = Math.min(0.92, sqAsset.bounds.height);
        const sillSq = f1Y0 + 1.06; // Set slightly higher just like the reference house!
        for (const frac of [0.435, 0.565]) {
          const cxU = mainW * frac;
          ops1.push({ u0: cxU - sw * 0.5, u1: cxU + sw * 0.5, v0: sillSq, v1: sillSq + sh });
          ctx.placeCatalogAsset(sqAsset, mainX0 + cxU, sillSq, mainZ1, 0, 1, { floor: 1, role: 'accent_square_window' }, sw / sqAsset.bounds.width, sh / sqAsset.bounds.height, 1);
          ctx.addGlassRect(a, b, cxU - sw * 0.44, cxU + sw * 0.44, sillSq + 0.04, sillSq + sh - 0.04, wallT * 0.52);
          ctx.windowCount++;
        }
      }
    } else if (singleWinAsset) {
      // Classic Pyramidal-Hip Foursquare symmetrical trio (or pair) of tall 4-over-1 windows!
      const ww = singleWinAsset.bounds.width;
      const wh = Math.min(floor1H - 0.85, singleWinAsset.bounds.height);
      const fracs = mainW >= 9.4 ? [0.21, 0.5, 0.79] : [0.28, 0.72];
      const sill1 = f1Y0 + 0.66;
      for (const frac of fracs) {
        const cxU = mainW * frac;
        ops1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: sill1, v1: sill1 + wh });
        ctx.placeCatalogAsset(singleWinAsset, mainX0 + cxU, sill1, mainZ1, 0, 1, { floor: 1, role: 'window' });
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, sill1 + 0.05, sill1 + wh - 0.05, wallT * 0.52);
        ctx.windowCount++;
      }
    }
    ctx.buildWall(a, b, f1Y0, f1Y1, ops1, useClapboard);
  }

  // --- Rear Wall (-Z, with centered Rear Deck Door whenever sf.rearDeck is enabled!) ---
  {
    const a: Vec2 = [mainX1, mainZ0];
    const b: Vec2 = [mainX0, mainZ0];
    const ops0: WallOpeningRect[] = [];
    const ops1: WallOpeningRect[] = [];
    const rearDoorW = Math.min(1.42, frontDoorAsset?.bounds.width ?? 1.38);
    const rearDoorH = Math.min(floor0H - 0.45, frontDoorAsset?.bounds.height ?? 2.3);
    if (sf.rearDeck && frontDoorAsset) {
      const doorU = mainW * 0.5;
      ops0.push({ u0: doorU - rearDoorW * 0.5, u1: doorU + rearDoorW * 0.5, v0: f0Y0, v1: f0Y0 + rearDoorH });
      ctx.placeCatalogAsset(
        frontDoorAsset,
        0,
        f0Y0,
        mainZ0,
        0,
        -1,
        { floor: 0, role: 'rear_deck_door' },
        rearDoorW / frontDoorAsset.bounds.width,
        rearDoorH / frontDoorAsset.bounds.height,
        1
      );
      ctx.addGlassRect(a, b, doorU - rearDoorW * 0.42, doorU + rearDoorW * 0.42, f0Y0 + 1.1, f0Y0 + rearDoorH - 0.1, wallT * 0.52);
      if (sconceAsset) {
        ctx.placeCatalogAsset(sconceAsset, rearDoorW * 0.5 + 0.24, f0Y0 + 1.65, mainZ0 - 0.01, 0, -1, { floor: 0, role: 'sconce' });
      }
    }
    if (singleWinAsset) {
      const ww = singleWinAsset.bounds.width;
      const wh0 = Math.min(floor0H - 0.95, singleWinAsset.bounds.height);
      const wh1 = Math.min(floor1H - 0.85, singleWinAsset.bounds.height);
      const fracs0 = sf.rearDeck && frontDoorAsset ? [0.22, 0.78] : [0.24, 0.5, 0.76];
      for (const frac of fracs0) {
        const cxU = mainW * frac;
        ops0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.74, v1: f0Y0 + 0.74 + wh0 });
        ctx.placeCatalogAsset(singleWinAsset, mainX1 - cxU, f0Y0 + 0.74, mainZ0, 0, -1, { floor: 0, role: 'window' });
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f0Y0 + 0.78, f0Y0 + 0.7 + wh0, wallT * 0.52);
        ctx.windowCount++;
      }
      for (const frac of [0.24, 0.5, 0.76]) {
        const cxU = mainW * frac;
        ops1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.66, v1: f1Y0 + 0.66 + wh1 });
        ctx.placeCatalogAsset(singleWinAsset, mainX1 - cxU, f1Y0 + 0.66, mainZ0, 0, -1, { floor: 1, role: 'window' });
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f1Y0 + 0.7, f1Y0 + 0.62 + wh1, wallT * 0.52);
        ctx.windowCount++;
      }
    }
    ctx.buildWall(a, b, f0Y0, f0Y1, ops0, useClapboard);
    ctx.buildWall(a, b, f1Y0, f1Y1, ops1, useClapboard);
  }

  // --- Side Walls ---
  const bayOnRight = doorOnLeft;
  for (const isRight of [false, true]) {
    const sx = isRight ? mainX1 : mainX0;
    const a: Vec2 = isRight ? [sx, mainZ1] : [sx, mainZ0];
    const b: Vec2 = isRight ? [sx, mainZ0] : [sx, mainZ1];
    const ops0: WallOpeningRect[] = [];
    const ops1: WallOpeningRect[] = [];
    const isBaySide = !isSideGableCraftsman && isRight === bayOnRight;

    if (singleWinAsset) {
      const ww = singleWinAsset.bounds.width;
      const wh0 = Math.min(floor0H - 0.95, singleWinAsset.bounds.height);
      const wh1 = Math.min(floor1H - 0.85, singleWinAsset.bounds.height);
      const fracs0 = isBaySide ? [0.78] : [0.26, 0.74];
      for (const frac of fracs0) {
        const uFromFront = mainD * frac;
        const cxU = isRight ? uFromFront : mainD - uFromFront;
        const cz = mainZ1 - uFromFront;
        ops0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.74, v1: f0Y0 + 0.74 + wh0 });
        ctx.placeCatalogAsset(singleWinAsset, sx, f0Y0 + 0.74, cz, isRight ? 1 : -1, 0, { floor: 0, role: 'window' });
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f0Y0 + 0.78, f0Y0 + 0.7 + wh0, wallT * 0.52);
        ctx.windowCount++;
      }
      for (const frac of [0.26, 0.74]) {
        const uFromFront = mainD * frac;
        const cxU = isRight ? uFromFront : mainD - uFromFront;
        const cz = mainZ1 - uFromFront;
        ops1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.66, v1: f1Y0 + 0.66 + wh1 });
        ctx.placeCatalogAsset(singleWinAsset, sx, f1Y0 + 0.66, cz, isRight ? 1 : -1, 0, { floor: 1, role: 'window' });
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f1Y0 + 0.7, f1Y0 + 0.62 + wh1, wallT * 0.52);
        ctx.windowCount++;
      }
    }
    ctx.buildWall(a, b, f0Y0, f0Y1, ops0, useClapboard);
    ctx.buildWall(a, b, f1Y0, f1Y1, ops1, useClapboard);

    // Classic Hip Foursquare projecting 1st-floor Dining-Room Bay Window!
    if (isBaySide) {
      const bayCz = mainZ1 - mainD * 0.34;
      const bayProj = 0.85;
      const bayW = 2.6;
      const dir = isRight ? 1 : -1;
      const bx0 = isRight ? sx - 0.05 : sx - bayProj;
      const bx1 = isRight ? sx + bayProj : sx + 0.05;
      const bz0 = bayCz - bayW * 0.5;
      const bz1 = bayCz + bayW * 0.5;
      baseWallB.addBox(bx0, 0, bz0, bx1, foundationH, bz1);
      extWallB.addBox(bx0, f0Y0, bz0, bx1, f0Y1 - 0.14, bz1);
      trimB.addBox(bx0 - 0.04, foundationH - 0.06, bz0 - 0.04, bx1 + 0.04, foundationH + 0.04, bz1 + 0.04);
      ctx.addHipRoof(bx0, bx1, bz0, bz1, f0Y1 - 0.14, 28, 0.16, { addFascia: true, maxRise: 0.55 });
      if (singleWinAsset) {
        const outerX = isRight ? bx1 : bx0;
        ctx.placeCatalogAsset(singleWinAsset, outerX + dir * 0.01, f0Y0 + 0.74, bayCz, dir, 0, { floor: 0, role: 'bay_window' });
        ctx.windowCount++;
      }
    }
  }

  // --- ROOF & ATTIC DORMER (Side-Gable + Wide Bracketed Shed Dormer OR Pyramidal Hip + Hip Dormer!) ---
  let roofPeakY = mainEaveY + 3.4;

  if (isSideGableCraftsman) {
    // 1. Steep Side-Gable Roof (ridge along X) with deep 0.72m side rake overhang & cream purlin knee-braces!
    const sideOh = 0.72;
    const frontBackOh = 0.52;
    const halfD = (mainZ1 - mainZ0) * 0.5;
    const tanP = Math.tan((pitchDeg * Math.PI) / 180);
    const ridgeH = Math.min(4.0, halfD * tanP);
    const effTan = ridgeH / Math.max(0.5, halfD);
    const zMid = (mainZ0 + mainZ1) * 0.5;
    const peakY = mainEaveY + ridgeH;
    const eaveYDrop = mainEaveY - frontBackOh * effTan;
    const rt = 0.15;
    const rx0 = mainX0 - sideOh;
    const rx1 = mainX1 + sideOh;
    const rz0 = mainZ0 - frontBackOh;
    const rz1 = mainZ1 + frontBackOh;
    roofPeakY = peakY + rt;

    ctx.addRoofSlope(roofB, [rx0, peakY + rt, zMid], [rx0, eaveYDrop + rt, rz1], [rx1, eaveYDrop + rt, rz1], [rx1, peakY + rt, zMid], rt);
    ctx.addRoofSlope(roofB, [rx0, eaveYDrop + rt, rz0], [rx0, peakY + rt, zMid], [rx1, peakY + rt, zMid], [rx1, eaveYDrop + rt, rz0], rt);
    roofB.addBox(rx0 - 0.02, peakY + rt - 0.02, zMid - 0.12, rx1 + 0.02, peakY + rt + 0.08, zMid + 0.12);

    // Warm butter-cream front/back cornice fascia & soffits
    trimB.addBox(rx0, eaveYDrop - 0.06, rz1 - 0.05, rx1, eaveYDrop + 0.22, rz1 + 0.05);
    trimB.addBox(rx0, eaveYDrop - 0.06, rz0 - 0.05, rx1, eaveYDrop + 0.22, rz0 + 0.05);
    trimB.addBox(rx0, eaveYDrop - 0.06, mainZ1 - 0.04, rx1, eaveYDrop + 0.03, rz1);
    trimB.addBox(rx0, eaveYDrop - 0.06, rz0, rx1, eaveYDrop + 0.03, mainZ0 + 0.04);

    // Cream sloped side-gable rake bargeboards + underside soffit panels on left (-X) and right (+X)!
    for (const isRight of [false, true]) {
      const gxOuter = isRight ? rx1 : rx0;
      const gxInner = isRight ? mainX1 : mainX0;
      const gXMin = Math.min(gxOuter, gxInner);
      const gXMax = Math.max(gxOuter, gxInner);
      // Sloped cream underside soffit under deep side-gable rake
      ctx.addRoofSlope(trimB, [gXMin, peakY + 0.02, zMid], [gXMin, eaveYDrop + 0.02, rz1 + 0.02], [gXMax, eaveYDrop + 0.02, rz1 + 0.02], [gXMax, peakY + 0.02, zMid], 0.14);
      ctx.addRoofSlope(trimB, [gXMin, eaveYDrop + 0.02, rz0 - 0.02], [gXMin, peakY + 0.02, zMid], [gXMax, peakY + 0.02, zMid], [gXMax, eaveYDrop + 0.02, rz0 - 0.02], 0.14);

      // Solid brick/exterior gable triangle wall + narrow attic gable window!
      const sx = isRight ? mainX1 : mainX0;
      if (isRight) {
        extWallB.addFlatTri([sx, mainEaveY - 0.02, mainZ1], [sx, mainEaveY - 0.02, mainZ0], [sx, peakY + 0.04, zMid]);
        extWallB.addFlatTri([sx - wallT, mainEaveY - 0.02, mainZ0], [sx - wallT, mainEaveY - 0.02, mainZ1], [sx - wallT, peakY + 0.04, zMid]);
      } else {
        extWallB.addFlatTri([sx, mainEaveY - 0.02, mainZ0], [sx, mainEaveY - 0.02, mainZ1], [sx, peakY + 0.04, zMid]);
        extWallB.addFlatTri([sx + wallT, mainEaveY - 0.02, mainZ1], [sx + wallT, mainEaveY - 0.02, mainZ0], [sx + wallT, peakY + 0.04, zMid]);
      }

      // Exposed Craftsman cream triangular purlin knee-brace brackets tucked under the steep side-gable rakes!
      if (kneeBraceAsset) {
        const kbScale = Math.min(0.86, (sideOh + 0.05) / kneeBraceAsset.bounds.depth);
        const kbH = kneeBraceAsset.bounds.height * kbScale;
        const dirX = isRight ? 1 : -1;
        for (const frac of [0.22, 0.56]) {
          const zOff = halfD * (1 - frac);
          const yBrace = mainEaveY + ridgeH * frac - kbH + 0.04;
          ctx.placeCatalogAsset(kneeBraceAsset, sx, yBrace, zMid + zOff, dirX, 0, { floor: 2, role: 'craftsman_knee_brace' }, kbScale, kbScale, kbScale);
          ctx.placeCatalogAsset(kneeBraceAsset, sx, yBrace, zMid - zOff, dirX, 0, { floor: 2, role: 'craftsman_knee_brace' }, kbScale, kbScale, kbScale);
        }
        // Ridge peak apex purlin bracket
        ctx.placeCatalogAsset(kneeBraceAsset, sx, peakY - kbH - 0.04, zMid, dirX, 0, { floor: 2, role: 'craftsman_knee_brace' }, kbScale, kbScale, kbScale);
      }

      // Tall narrow attic gable window centered on brick gable face
      if (singleWinAsset && ridgeH >= 2.2) {
        ctx.placeCatalogAsset(singleWinAsset, sx + (isRight ? 0.01 : -0.01), mainEaveY + 0.65, zMid, isRight ? 1 : -1, 0, { floor: 2, role: 'gable_attic_window' }, 0.78, 0.86, 1);
        ctx.windowCount++;
      }
    }

    // 2. ICONIC WIDE FULL-SPAN CRAFTSMAN SHED ATTIC DORMER (3 Paired Window Banks + 8 Exposed Cream Brackets!)
    {
      const dW = Math.min(6.4, mainW * 0.58);
      const dH = 1.56;
      const dFrontZ = mainZ1 - 0.95;
      const slopeYAtFront = mainEaveY + (mainZ1 - dFrontZ) * effTan;
      const dY0 = slopeYAtFront - 0.14;
      const dY1 = dY0 + dH;
      const dBackZ = Math.max(zMid - 0.15, mainZ1 - (dY1 + 0.58 - mainEaveY) / Math.max(0.35, effTan));
      const dx0 = -dW * 0.5;
      const dx1 = dW * 0.5;
      const dRoofOh = 0.52;

      // Dormer front wall (painted warm butter-cream trim/stucco just like the Zillow reference!)
      const da: Vec2 = [dx0, dFrontZ];
      const db: Vec2 = [dx1, dFrontZ];
      const dOps: WallOpeningRect[] = [];
      const bankWinAsset = pairedWinAsset ?? dormerWinAsset ?? singleWinAsset;
      const bankCount = 3;
      const slotSpan = (dW - 0.54) / bankCount;
      const winW = Math.min(slotSpan - 0.22, bankWinAsset?.bounds.width ?? 1.52);
      const winH = Math.min(dH - 0.36, 1.08);
      const sill = dY0 + 0.2;

      if (bankWinAsset) {
        for (let i = 0; i < bankCount; i++) {
          const cxU = 0.27 + (i + 0.5) * slotSpan;
          dOps.push({ u0: cxU - winW * 0.5, u1: cxU + winW * 0.5, v0: sill, v1: sill + winH });
          ctx.placeCatalogAsset(
            bankWinAsset,
            dx0 + cxU,
            sill,
            dFrontZ,
            0,
            1,
            { floor: 2, role: 'foursquare_dormer_window' },
            winW / bankWinAsset.bounds.width,
            winH / bankWinAsset.bounds.height,
            1
          );
          ctx.addGlassRect(da, db, cxU - winW * 0.45, cxU + winW * 0.45, sill + 0.04, sill + winH - 0.04, wallT * 0.5);
          ctx.windowCount++;
        }
      }
      // Build cream-painted dormer front fascia wall & slate/dark cheek walls!
      {
        const nIn: Vec2 = [0, -1];
        const innerA: Vec2 = [da[0], da[1] - wallT];
        const innerB: Vec2 = [db[0], db[1] - wallT];
        const localOps = dOps.map((op) => ({ u0: op.u0, u1: op.u1, v0: Math.max(0, op.v0 - dY0), v1: Math.min(dH, op.v1 - dY0) }));
        trimB.addThickWallWithOpenings(da, db, innerA, innerB, dY0, dY1, localOps);
        // Dark cheek walls returning cleanly into main roof slope
        roofB.addBox(dx0, dY0 - 0.25, dBackZ, dx0 + 0.22, dY1 + 0.1, dFrontZ);
        roofB.addBox(dx1 - 0.22, dY0 - 0.25, dBackZ, dx1, dY1 + 0.1, dFrontZ);
        floorSlabB.addBox(dx0 + 0.1, dY0, dBackZ, dx1 - 0.1, dY0 + 0.14, dFrontZ - 0.06);
      }

      // Low-pitched wide overhanging Shed Dormer Roof + 8 Exposed Cream Rafter-Tail Brackets underneath!
      const drFrontY = dY1 + 0.06;
      const drBackY = Math.min(peakY - 0.05, dY1 + 0.62);
      const drX0 = dx0 - dRoofOh;
      const drX1 = dx1 + dRoofOh;
      const drZ1 = dFrontZ + dRoofOh;
      const drZ0 = dBackZ - 0.2;
      ctx.addRoofSlope(roofB, [drX0, drBackY + 0.12, drZ0], [drX0, drFrontY + 0.12, drZ1], [drX1, drFrontY + 0.12, drZ1], [drX1, drBackY + 0.12, drZ0], 0.12);
      // Cream dormer eaves fascia & soffit
      trimB.addBox(drX0 - 0.03, drFrontY - 0.04, drZ1 - 0.04, drX1 + 0.03, drFrontY + 0.16, drZ1 + 0.04);
      trimB.addBox(drX0, drFrontY - 0.04, dFrontZ - 0.04, drX1, drFrontY + 0.02, drZ1);
      // 8 Crisp Exposed Cream Craftsman Dormer Brackets under the deep shed dormer eave!
      const brCount = 8;
      for (let k = 0; k < brCount; k++) {
        const bx = dx0 + 0.12 + (k / (brCount - 1)) * (dW - 0.24);
        trimB.addBeveledBox(bx, drFrontY - 0.14, dFrontZ + dRoofOh * 0.48, 0.085, 0.22, dRoofOh * 0.92, 0.01);
      }
    }

    // Brick chimney emerging cleanly near the right (or left) side-gable ridge peak!
    const chimSideX = doorOnLeft ? mainX1 - 0.72 : mainX0 + 0.72;
    baseWallB.addBox(chimSideX - 0.36, peakY - 1.2, zMid - 0.42, chimSideX + 0.36, peakY + 1.05, zMid + 0.42);
    trimB.addBeveledBox(chimSideX, peakY + 1.1, zMid, 0.84, 0.1, 0.96, 0.014);
    ctx.metalB.addCylinder(chimSideX, zMid - 0.16, peakY + 1.14, peakY + 1.42, 0.08, 0.07, 8);
    ctx.metalB.addCylinder(chimSideX, zMid + 0.16, peakY + 1.14, peakY + 1.42, 0.08, 0.07, 8);
  } else {
    // Classic Pyramidal Hip Roof + Large Centered Front Hip Attic Dormer!
    const hipRes = ctx.addHipRoof(mainX0, mainX1, mainZ0, mainZ1, mainEaveY, pitchDeg, overhang, { maxRise: 3.9 });
    roofPeakY = hipRes.peakY;

    const dW = Math.min(3.35, mainW * 0.36);
    const dH = 1.62;
    const dFrontZ = mainZ1 - 0.85;
    const slopeYAtFront = mainEaveY + (mainZ1 - dFrontZ) * hipRes.effTan;
    const dY0 = slopeYAtFront - 0.15;
    const dY1 = dY0 + dH;
    const dBackZ = Math.max(0.1, mainZ1 - (dY1 - mainEaveY + 0.45) / Math.max(0.35, hipRes.effTan));
    const dx0 = -dW * 0.5;
    const dx1 = dW * 0.5;

    const da: Vec2 = [dx0, dFrontZ];
    const db: Vec2 = [dx1, dFrontZ];
    const dOps: WallOpeningRect[] = [];
    const dwAsset = dormerWinAsset ?? singleWinAsset;
    if (dwAsset) {
      const dw = Math.min(dW - 0.65, dwAsset.bounds.width);
      const dh = Math.min(dH - 0.38, dwAsset.bounds.height);
      const sill = dY0 + 0.22;
      dOps.push({ u0: dW * 0.5 - dw * 0.5, u1: dW * 0.5 + dw * 0.5, v0: sill, v1: sill + dh });
      ctx.placeCatalogAsset(dwAsset, 0, sill, dFrontZ, 0, 1, { floor: 2, role: 'foursquare_dormer_window' }, dw / dwAsset.bounds.width, dh / dwAsset.bounds.height, 1);
      ctx.addGlassRect(da, db, dW * 0.5 - dw * 0.46, dW * 0.5 + dw * 0.46, sill + 0.04, sill + dh - 0.04, wallT * 0.5);
      ctx.windowCount++;
    }
    ctx.buildWall(da, db, dY0, dY1, dOps, useClapboard);
    ctx.buildWall([dx0, dBackZ], [dx0, dFrontZ], dY0, dY1, [], useClapboard);
    ctx.buildWall([dx1, dFrontZ], [dx1, dBackZ], dY0, dY1, [], useClapboard);
    floorSlabB.addBox(dx0 + 0.05, dY0, dBackZ, dx1 - 0.05, dY0 + 0.14, dFrontZ - 0.05);
    ctx.addHipRoof(dx0, dx1, dBackZ - 0.3, dFrontZ, dY1, 28, 0.28, { addFascia: true, maxRise: 0.95 });

    // Tall Corbeled Brick Chimney on non-bay side!
    ctx.addBrickChimney(bayOnRight ? mainX0 : mainX1, bayOnRight ? -1 : 1, 0.15, hipRes.peakY + 0.65);
  }

  // --- Full-Width Covered Foursquare Front Porch (Massive Full-Height Brick Piers & Brick Parapet OR Tapered Craftsman Piers!) ---
  const porchD = isSideGableCraftsman ? 2.65 : Math.max(2.25, sf.porch?.depth ?? 2.45);
  const px0 = mainX0 - 0.02;
  const px1 = mainX1 + 0.02;
  const pz0 = mainZ1 - 0.05;
  const pz1 = mainZ1 + porchD;
  baseWallB.addBox(px0 + 0.04, 0, pz0, px1 - 0.04, foundationH - 0.1, pz1 - 0.04);
  balcSlabB.addBox(px0 - 0.04, foundationH - 0.12, pz0, px1 + 0.04, foundationH + 0.02, pz1 + 0.04);

  // Entry stairs: strictly EITHER 100% directly in front of the door (stairCenterX === entryCenterX)
  // OR 100% offset into the far outer porch bay (zero overlap with door span!).
  const pierHW = 0.29;
  const stepW = isSideGableCraftsman ? (stepsFullyOffset ? 1.76 : 1.96) : 2.05;
  const stairCenterX =
    isSideGableCraftsman && stepsFullyOffset
      ? doorOnLeft
        ? px0 + 0.32 + pierHW + stepW * 0.5
        : px1 - (0.32 + pierHW + stepW * 0.5)
      : entryCenterX;
  const stepCount = isSideGableCraftsman ? 4 : 5;
  const stepRun = 0.33;
  const stepH = (foundationH + 0.02) / stepCount;
  for (let st = 0; st < stepCount; st++) {
    balcSlabB.addBox(
      stairCenterX - stepW * 0.5,
      st * stepH,
      pz1,
      stairCenterX + stepW * 0.5,
      (st + 1) * stepH,
      pz1 + 0.04 + (stepCount - st) * stepRun
    );
  }
  const porchFrontZ = pz1 + 0.04 + stepCount * stepRun;
  for (const cx of [stairCenterX - stepW * 0.5 - 0.18, stairCenterX + stepW * 0.5 + 0.18]) {
    baseWallB.addBox(cx - 0.18, 0, pz1 - 0.04, cx + 0.18, foundationH + 0.34, porchFrontZ + 0.04);
    balcSlabB.addBeveledBox(cx, foundationH + 0.39, (pz1 + porchFrontZ) * 0.5, 0.42, 0.09, porchFrontZ - pz1 + 0.14, 0.014);
  }

  const beamBotY = isSideGableCraftsman ? f0Y1 - 0.46 : f0Y1 - 0.28;
  const beamTopY = f0Y1 - 0.02;
  const colY0 = foundationH + 0.02;
  const colH = beamBotY - colY0;

  if (useBrickPorch) {
    // 4 MASSIVE FULL-HEIGHT Square Brick Porch Piers (0.58m x 0.58m) + Bold Limestone/Cream Capital Collars!
    // Never place a pier in front of the door opening!
    const rawPierXs =
      isSideGableCraftsman && stepsFullyOffset
        ? doorOnLeft
          ? [
              px0 + 0.32,
              stairCenterX + stepW * 0.5 + pierHW,
              mainX0 + mainW * 0.64,
              px1 - 0.32,
            ]
          : [
              px0 + 0.32,
              mainX0 + mainW * 0.36,
              stairCenterX - stepW * 0.5 - pierHW,
              px1 - 0.32,
            ]
        : [
            px0 + 0.32,
            stairCenterX - stepW * 0.5 - pierHW,
            stairCenterX + stepW * 0.5 + pierHW,
            px1 - 0.32,
          ];
    const brickPierXs = rawPierXs
      .sort((a, b) => a - b)
      .filter((x, i, arr) => i === 0 || Math.abs(x - arr[i - 1]) > 0.72);

    const pierZ = pz1 - 0.32;
    for (const cx of brickPierXs) {
      baseWallB.addBox(cx - pierHW, 0, pierZ - pierHW, cx + pierHW, beamBotY - 0.14, pierZ + pierHW);
      // Crisp cream-painted / limestone capital collar directly under the heavy cream porch beam!
      trimB.addBeveledBox(cx, beamBotY - 0.07, pierZ, pierHW * 2 + 0.14, 0.14, pierHW * 2 + 0.14, 0.014);
      balcSlabB.addBeveledBox(cx, foundationH + 0.02, pierZ, pierHW * 2 + 0.06, 0.07, pierHW * 2 + 0.06, 0.01);
    }

    // Solid Brick Porch Parapet Knee-Walls with Overhanging Limestone Coping Slabs!
    const kneeH = colY0 + 0.94;
    for (let i = 0; i < brickPierXs.length - 1; i++) {
      const mid = (brickPierXs[i] + brickPierXs[i + 1]) * 0.5;
      if (Math.abs(mid - stairCenterX) > stepW * 0.45) {
        const xA = brickPierXs[i] + pierHW - 0.02;
        const xB = brickPierXs[i + 1] - pierHW + 0.02;
        baseWallB.addBox(xA, 0, pierZ - 0.17, xB, kneeH - 0.08, pierZ + 0.17);
        balcSlabB.addBeveledBox((xA + xB) * 0.5, kneeH - 0.03, pierZ, xB - xA + 0.04, 0.1, 0.44, 0.014);
      }
    }
    // Side brick porch return parapet knee-walls (left & right ends)
    for (const sx of [px0 + 0.32, px1 - 0.32]) {
      baseWallB.addBox(sx - 0.17, 0, pz0, sx + 0.17, kneeH - 0.08, pierZ - pierHW + 0.02);
      balcSlabB.addBeveledBox(sx, kneeH - 0.03, (pz0 + pierZ - pierHW) * 0.5, 0.44, 0.1, pierZ - pierHW - pz0 + 0.06, 0.014);
    }
    // Warm hanging brass/lantern light under the porch ceiling right in front of the entry door!
    ctx.emissiveB.addBox(entryCenterX - 0.12, beamBotY - 0.24, mainZ1 + 0.85, entryCenterX + 0.12, beamBotY - 0.04, mainZ1 + 1.09);
  } else {
    // Classic 4 Tapered Craftsman/Foursquare Porch Piers + Turned Wood Baluster Railings!
    const colXs = [px0 + 0.32, stairCenterX - stepW * 0.5 - 0.24, stairCenterX + stepW * 0.5 + 0.24, px1 - 0.32]
      .filter((x, i, arr) => i === 0 || Math.abs(x - arr[i - 1]) > 0.7)
      .sort((a, b) => a - b);
    for (const cx of colXs) {
      if (porchColAsset) {
        ctx.placeCatalogAsset(porchColAsset, cx, colY0, pz1 - 0.3, 0, 1, { floor: 0, role: 'porch_column' }, 0.92, colH / porchColAsset.bounds.height, 0.92);
      } else {
        baseWallB.addBox(cx - 0.24, colY0, pz1 - 0.52, cx + 0.24, colY0 + 1.15, pz1 - 0.06);
        trimB.addBox(cx - 0.14, colY0 + 1.15, pz1 - 0.42, cx + 0.14, beamBotY, pz1 - 0.16);
      }
    }

    const addFoursquareRail = (xA: number, zA: number, xB: number, zB: number) => {
      const span = Math.hypot(xB - xA, zB - zA);
      if (span < 0.3) return;
      const isX = Math.abs(xB - xA) >= Math.abs(zB - zA);
      const rTop = colY0 + 0.92;
      const rBot = colY0 + 0.12;
      if (isX) {
        trimB.addBox(Math.min(xA, xB), rTop - 0.05, zA - 0.05, Math.max(xA, xB), rTop + 0.03, zA + 0.05);
        trimB.addBox(Math.min(xA, xB), rBot, zA - 0.04, Math.max(xA, xB), rBot + 0.05, zA + 0.04);
        const cnt = Math.max(3, Math.floor(span / 0.16));
        for (let k = 1; k < cnt; k++) {
          const bx = Math.min(xA, xB) + (k / cnt) * span;
          trimB.addBox(bx - 0.022, rBot + 0.04, zA - 0.022, bx + 0.022, rTop - 0.04, zA + 0.022);
        }
      } else {
        trimB.addBox(xA - 0.05, rTop - 0.05, Math.min(zA, zB), xA + 0.05, rTop + 0.03, Math.max(zA, zB));
        trimB.addBox(xA - 0.04, rBot, Math.min(zA, zB), xA + 0.04, rBot + 0.05, Math.max(zA, zB));
        const cnt = Math.max(3, Math.floor(span / 0.16));
        for (let k = 1; k < cnt; k++) {
          const bz = Math.min(zA, zB) + (k / cnt) * span;
          trimB.addBox(xA - 0.022, rBot + 0.04, bz - 0.022, xA + 0.022, rTop - 0.04, bz + 0.022);
        }
      }
    };
    for (let i = 0; i < colXs.length - 1; i++) {
      const mid = (colXs[i] + colXs[i + 1]) * 0.5;
      if (Math.abs(mid - stairCenterX) > stepW * 0.45) {
        addFoursquareRail(colXs[i] + 0.24, pz1 - 0.3, colXs[i + 1] - 0.24, pz1 - 0.3);
      }
    }
    addFoursquareRail(px0 + 0.3, pz0 + 0.1, px0 + 0.3, pz1 - 0.52);
    addFoursquareRail(px1 - 0.3, pz0 + 0.1, px1 - 0.3, pz1 - 0.52);
  }

  // Bold Full-Width Porch Entablature Beam & Overhanging 3-Sided Hipped Porch Roof!
  trimB.addBox(px0 - 0.04, beamBotY, pz1 - 0.54, px1 + 0.04, beamTopY, pz1 - 0.06);
  // Side entablature beam returns
  trimB.addBox(px0 - 0.04, beamBotY, pz0, px0 + 0.52, beamTopY, pz1 - 0.06);
  trimB.addBox(px1 - 0.52, beamBotY, pz0, px1 + 0.04, beamTopY, pz1 - 0.06);
  trimB.addBox(px0, beamTopY - 0.08, mainZ1 - 0.04, px1, beamTopY + 0.02, pz1);
  {
    const pOh = isSideGableCraftsman ? 0.38 : 0.32;
    const prRise = isSideGableCraftsman ? 0.54 : 0.62;
    const rt = 0.12;
    const rfY = beamTopY;
    const rbY = beamTopY + prRise;
    const frx0 = px0 - pOh;
    const frx1 = px1 + pOh;
    const frz1 = pz1 + pOh;
    const hipInX0 = px0 + 1.35;
    const hipInX1 = px1 - 1.35;
    ctx.addRoofSlope(roofB, [hipInX0, rbY + rt, mainZ1 - 0.05], [frx0, rfY + rt, frz1], [frx1, rfY + rt, frz1], [hipInX1, rbY + rt, mainZ1 - 0.05], rt);
    ctx.addRoofTri(roofB, [hipInX0, rbY + rt, mainZ1 - 0.05], [frx0, rfY + rt, mainZ1 - 0.05], [frx0, rfY + rt, frz1], rt);
    ctx.addRoofTri(roofB, [hipInX1, rbY + rt, mainZ1 - 0.05], [frx1, rfY + rt, frz1], [frx1, rfY + rt, mainZ1 - 0.05], rt);
    // Molded butter-cream cornice fascia & stepped crown cap all around porch roof eaves!
    trimB.addBox(frx0 - 0.05, rfY - 0.06, frz1 - 0.05, frx1 + 0.05, rfY + rt + 0.06, frz1 + 0.05);
    trimB.addBox(frx0 - 0.05, rfY - 0.06, mainZ1 - 0.05, frx0 + 0.05, rfY + rt + 0.06, frz1 + 0.05);
    trimB.addBox(frx1 - 0.05, rfY - 0.06, mainZ1 - 0.05, frx1 + 0.05, rfY + rt + 0.06, frz1 + 0.05);
  }

  ctx.addRearPorch(mainZ0, foundationH, 3.8, 1.85);
  ctx.addStandardInteriors(
    mainX0,
    mainX1,
    mainZ0,
    mainZ1,
    [
      { y0: f0Y0, h: floor0H },
      { y0: f1Y0, h: floor1H },
    ],
    entryCenterX,
    [
      { id: 'attic_dormer_c', cx: 0, cz: mainZ1 - 1.5, y: mainEaveY + 0.5, h: 1.5, floor: 2 },
      ...(isSideGableCraftsman
        ? [
            { id: 'attic_dormer_l', cx: -2.0, cz: mainZ1 - 1.5, y: mainEaveY + 0.5, h: 1.5, floor: 2 },
            { id: 'attic_dormer_r', cx: 2.0, cz: mainZ1 - 1.5, y: mainEaveY + 0.5, h: 1.5, floor: 2 },
          ]
        : []),
    ]
  );

  const houseMinX = mainX0 - Math.max(overhang, 0.95);
  const houseMaxX = mainX1 + Math.max(overhang, 0.95);
  const houseMinZ = mainZ0 - (sf.rearDeck ? 3.2 : overhang);
  const houseMaxZ = porchFrontZ + 0.2;

  return {
    siteHint: {
      garageCenterX: stairCenterX,
      garageWidth: 0,
      garageFrontZ: porchFrontZ,
      porchCenterX: stairCenterX,
      porchFrontZ,
      houseMinX,
      houseMaxX,
      houseMinZ,
      houseMaxZ,
    },
    compositionLabel: isSideGableCraftsman
      ? `1910s Side-Gable Brick Craftsman Foursquare (${doorOnLeft ? 'L' : 'R'} Steps)`
      : `1900s American Foursquare (${doorOnLeft ? 'L' : 'R'} Entry)`,
    floorCount: 2,
    maxY: roofPeakY + 1.4,
  };
}

// ============================================================================
// 2. 1910s CRAFTSMAN BUNGALOW (Low-Pitch Front Gable + Exposed Rafters + Knee Braces + Battered Piers)
// ============================================================================
function buildCraftsmanBungalow(ctx: HeritageBuildContext) {
  const { program, grammar, sf, rng, extWallB, baseWallB, trimB, balcSlabB, floorSlabB, ceilingB, wallT } = ctx;
  const bounds = polygonBounds2D(program.footprint.outer);
  const mainW = Math.max(9.6, Math.min(12.2, bounds.width * 0.78));
  const mainD = Math.max(9.6, Math.min(12.4, bounds.depth * 1.06));
  const mainX0 = -mainW * 0.5;
  const mainX1 = mainW * 0.5;
  const mainZ0 = -mainD * 0.5;
  const mainZ1 = mainD * 0.5;

  const foundationH = Math.max(0.68, grammar.massing.raisedBaseHeight || 0.78);
  const floor0H = Math.max(2.9, grammar.zones.base.floorHeight);
  const f0Y0 = foundationH;
  const f0Y1 = f0Y0 + floor0H;
  const mainEaveY = f0Y1;
  const pitchDeg = Math.max(22, Math.min(28, grammar.massing.roofPitchDeg || 25));
  const overhang = Math.max(0.68, grammar.massing.eaveOverhang || 0.78);

  const porchOnRight =
    program.garageSideOverride === 'left'
      ? false
      : program.garageSideOverride === 'right'
        ? true
        : rng.chance(0.5);
  const porchSign = porchOnRight ? 1 : -1;

  // Resolve Craftsman catalog assets
  const frontDoorAsset = ctx.pickAsset(
    'craftsman_door',
    { category: 'door', requiredTags: [], preferredTags: ['craftsman_1910s', 'craftsman_door'] },
    'centerpiece',
    true
  );
  const tripartiteWinAsset = ctx.pickAsset(
    'craftsman_tripartite',
    { category: 'window', requiredTags: [], preferredTags: ['craftsman_1910s', 'tripartite', 'living_room'] },
    'centerpiece'
  );
  const singleWinAsset = ctx.pickAsset(
    'craftsman_single',
    { category: 'window', requiredTags: ['double_hung'], preferredTags: ['craftsman_1910s'], maxWidth: 1.25 },
    'primary',
    true
  );
  const dormerWinAsset = ctx.pickAsset(
    'craftsman_attic',
    { category: 'window', requiredTags: [], preferredTags: ['craftsman_1910s', 'foursquare_1900s', 'dormer'] },
    'primary'
  );
  const taperedPierAsset = ctx.pickAsset(
    'craftsman_pier',
    { category: 'porch_column', requiredTags: [], preferredTags: ['craftsman_1910s', 'tapered_pier'] },
    'centerpiece'
  );
  const kneeBraceAsset = ctx.pickAsset(
    'craftsman_knee_brace',
    { category: 'cornice_bracket', requiredTags: [], preferredTags: ['craftsman_1910s', 'knee_brace'] },
    'centerpiece'
  );
  const sconceAsset = ctx.pickAsset(
    'craftsman_sconce',
    { category: 'sconce', requiredTags: [], preferredTags: ['suburban_1990s', 'historical'] },
    'utility'
  );

  // River-stone / clinker-brick raised foundation + water table + corner boards
  const mainRing: Vec2[] = [
    [mainX0, mainZ1],
    [mainX1, mainZ1],
    [mainX1, mainZ0],
    [mainX0, mainZ0],
  ];
  baseWallB.addPolygonSlab(mainRing, 0, foundationH);
  trimB.addBox(mainX0 - 0.06, foundationH - 0.08, mainZ0 - 0.06, mainX1 + 0.06, foundationH + 0.04, mainZ1 + 0.06);
  for (const [cx, cz] of mainRing) {
    trimB.addBeveledBox(cx, (f0Y0 + mainEaveY) * 0.5, cz, 0.16, mainEaveY - f0Y0, 0.16, 0.014);
  }
  const insetRing: Vec2[] = [
    [mainX0 + 0.05, mainZ1 - 0.05],
    [mainX1 - 0.05, mainZ1 - 0.05],
    [mainX1 - 0.05, mainZ0 + 0.05],
    [mainX0 + 0.05, mainZ0 + 0.05],
  ];
  floorSlabB.addPolygonSlab(insetRing, f0Y0, f0Y0 + 0.18);
  ceilingB.addPolygonSlab(insetRing, f0Y1 - 0.18, f0Y1 - 0.08);

  // Entry door under offset nested porch gable + wide Tripartite Living-Room Window beside it!
  const porchW = Math.min(mainW * 0.62, 6.2);
  const px0 = porchOnRight ? mainX1 - porchW : mainX0;
  const px1 = porchOnRight ? mainX1 : mainX0 + porchW;
  const porchMidX = (px0 + px1) * 0.5;
  const entryCenterX = porchMidX - porchSign * 0.75;
  const livingWinX = porchOnRight ? (mainX0 + px0) * 0.5 + 0.25 : (px1 + mainX1) * 0.5 - 0.25;

  // --- Front Wall (+Z) ---
  {
    const a: Vec2 = [mainX0, mainZ1];
    const b: Vec2 = [mainX1, mainZ1];
    const ops0: WallOpeningRect[] = [];
    const doorW = Math.min(1.48, frontDoorAsset?.bounds.width ?? 1.42);
    const doorH = Math.min(2.36, frontDoorAsset?.bounds.height ?? 2.34);
    const doorU = entryCenterX - mainX0;
    ops0.push({ u0: doorU - doorW * 0.5, u1: doorU + doorW * 0.5, v0: f0Y0, v1: f0Y0 + doorH });
    if (frontDoorAsset) {
      ctx.placeCatalogAsset(frontDoorAsset, entryCenterX, f0Y0, mainZ1, 0, 1, { floor: 0, role: 'entrance_door' }, doorW / frontDoorAsset.bounds.width, doorH / frontDoorAsset.bounds.height, 1);
    }
    ctx.addGlassRect(a, b, doorU - doorW * 0.42, doorU + doorW * 0.42, f0Y0 + 1.25, f0Y0 + doorH - 0.1, wallT * 0.52);
    if (sconceAsset) {
      ctx.placeCatalogAsset(sconceAsset, entryCenterX + porchSign * (doorW * 0.5 + 0.28), f0Y0 + 1.65, mainZ1 + 0.01, 0, 1, { floor: 0, role: 'sconce' });
    }

    // Wide Craftsman Tripartite Living-Room Window on open non-porch side!
    const tWin = tripartiteWinAsset ?? singleWinAsset;
    if (tWin) {
      const maxAvail = Math.max(1.8, (porchOnRight ? px0 - mainX0 : mainX1 - px1) - 0.7);
      const tw = Math.min(maxAvail, tWin.bounds.width);
      const th = Math.min(floor0H - 0.9, tWin.bounds.height);
      const tU = livingWinX - mainX0;
      const sill = f0Y0 + 0.74;
      ops0.push({ u0: tU - tw * 0.5, u1: tU + tw * 0.5, v0: sill, v1: sill + th });
      ctx.placeCatalogAsset(tWin, livingWinX, sill, mainZ1, 0, 1, { floor: 0, role: 'living_tripartite_window' }, tw / tWin.bounds.width, th / tWin.bounds.height, 1);
      ctx.addGlassRect(a, b, tU - tw * 0.46, tU + tw * 0.46, sill + 0.05, sill + th - 0.05, wallT * 0.52);
      ctx.windowCount++;
    }

    // Secondary single window tucked inside porch bay opposite entry door if room!
    const porchWinX = porchMidX + porchSign * (porchW * 0.24);
    if (singleWinAsset && Math.abs(porchWinX - entryCenterX) > 1.75) {
      const ww = singleWinAsset.bounds.width;
      const wh = Math.min(floor0H - 0.9, singleWinAsset.bounds.height);
      const wU = porchWinX - mainX0;
      const sill = f0Y0 + 0.74;
      ops0.push({ u0: wU - ww * 0.5, u1: wU + ww * 0.5, v0: sill, v1: sill + wh });
      ctx.placeCatalogAsset(singleWinAsset, porchWinX, sill, mainZ1, 0, 1, { floor: 0, role: 'window' });
      ctx.addGlassRect(a, b, wU - ww * 0.44, wU + ww * 0.44, sill + 0.05, sill + wh - 0.05, wallT * 0.52);
      ctx.windowCount++;
    }
    ctx.buildWall(a, b, f0Y0, f0Y1, ops0, true);
  }

  // --- Rear Wall (-Z, with centered Rear Deck Door whenever sf.rearDeck is enabled!) ---
  {
    const a: Vec2 = [mainX1, mainZ0];
    const b: Vec2 = [mainX0, mainZ0];
    const ops0: WallOpeningRect[] = [];
    if (sf.rearDeck && frontDoorAsset) {
      const rearDoorW = Math.min(1.42, frontDoorAsset.bounds.width);
      const rearDoorH = Math.min(floor0H - 0.45, frontDoorAsset.bounds.height);
      const doorU = mainW * 0.5;
      ops0.push({ u0: doorU - rearDoorW * 0.5, u1: doorU + rearDoorW * 0.5, v0: f0Y0, v1: f0Y0 + rearDoorH });
      ctx.placeCatalogAsset(
        frontDoorAsset,
        0,
        f0Y0,
        mainZ0,
        0,
        -1,
        { floor: 0, role: 'rear_deck_door' },
        rearDoorW / frontDoorAsset.bounds.width,
        rearDoorH / frontDoorAsset.bounds.height,
        1
      );
      ctx.addGlassRect(a, b, doorU - rearDoorW * 0.42, doorU + rearDoorW * 0.42, f0Y0 + 1.15, f0Y0 + rearDoorH - 0.1, wallT * 0.52);
      if (sconceAsset) {
        ctx.placeCatalogAsset(sconceAsset, rearDoorW * 0.5 + 0.24, f0Y0 + 1.65, mainZ0 - 0.01, 0, -1, { floor: 0, role: 'sconce' });
      }
    }
    if (singleWinAsset) {
      const ww = singleWinAsset.bounds.width;
      const wh = Math.min(floor0H - 0.9, singleWinAsset.bounds.height);
      const fracs = sf.rearDeck && frontDoorAsset ? [0.2, 0.8] : [0.22, 0.5, 0.78];
      for (const frac of fracs) {
        const cxU = mainW * frac;
        ops0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.76, v1: f0Y0 + 0.76 + wh });
        ctx.placeCatalogAsset(singleWinAsset, mainX1 - cxU, f0Y0 + 0.76, mainZ0, 0, -1, { floor: 0, role: 'window' });
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f0Y0 + 0.8, f0Y0 + 0.72 + wh, wallT * 0.52);
        ctx.windowCount++;
      }
    }
    ctx.buildWall(a, b, f0Y0, f0Y1, ops0, true);
  }

  // --- Side Walls (with Tapered River-Stone Fireplace Chimney on non-porch side!) ---
  const chimOnRight = !porchOnRight;
  for (const isRight of [false, true]) {
    const sx = isRight ? mainX1 : mainX0;
    const a: Vec2 = isRight ? [sx, mainZ1] : [sx, mainZ0];
    const b: Vec2 = isRight ? [sx, mainZ0] : [sx, mainZ1];
    const ops0: WallOpeningRect[] = [];
    const isChimSide = isRight === chimOnRight;
    if (singleWinAsset) {
      const ww = singleWinAsset.bounds.width;
      const wh = Math.min(floor0H - 0.9, singleWinAsset.bounds.height);
      const fracs = isChimSide ? [0.2, 0.78] : [0.24, 0.52, 0.8];
      for (const frac of fracs) {
        const uFromFront = mainD * frac;
        const cxU = isRight ? uFromFront : mainD - uFromFront;
        const cz = mainZ1 - uFromFront;
        ops0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.76, v1: f0Y0 + 0.76 + wh });
        ctx.placeCatalogAsset(singleWinAsset, sx, f0Y0 + 0.76, cz, isRight ? 1 : -1, 0, { floor: 0, role: 'window' });
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f0Y0 + 0.8, f0Y0 + 0.72 + wh, wallT * 0.52);
        ctx.windowCount++;
      }
    }
    ctx.buildWall(a, b, f0Y0, f0Y1, ops0, true);
  }

  // --- Broad Low-Pitched Craftsman Front Gable Main Roof + Exposed Rafter Tails + Knee Braces! ---
  const mainRoof = ctx.addGableRoof(mainX0, mainX1, mainZ0, mainZ1, mainEaveY, pitchDeg, overhang, 'z', {
    shingleGable: true,
    rafterTails: true,
    kneeBraceAsset,
    gableWindowAsset: dormerWinAsset ?? singleWinAsset,
    gableWindowYOffset: 0.2,
  });

  // Tapered River-Stone Arts & Crafts Fireplace Chimney!
  ctx.addBrickChimney(chimOnRight ? mainX1 : mainX0, chimOnRight ? 1 : -1, 0.2, mainRoof.peakY + 0.35, {
    taperedStone: true,
    widthZ: 1.65,
  });

  // --- Side Shed Dormer on the roof slope opposite the chimney! ---
  {
    const dOnRight = !chimOnRight;
    const dSign = dOnRight ? 1 : -1;
    const dW = 3.4;
    const dZ0 = -dW * 0.5;
    const dZ1 = dW * 0.5;
    const dOuterX = dSign * (mainW * 0.36);
    const dInnerX = dSign * 0.25;
    const slopeAtOuter = mainEaveY + (mainW * 0.5 - Math.abs(dOuterX)) * mainRoof.effTan;
    const dY0 = slopeAtOuter - 0.12;
    const dY1 = mainRoof.peakY - 0.38;
    if (dY1 - dY0 > 1.15) {
      const da: Vec2 = dOnRight ? [dOuterX, dZ1] : [dOuterX, dZ0];
      const db: Vec2 = dOnRight ? [dOuterX, dZ0] : [dOuterX, dZ1];
      const dOps: WallOpeningRect[] = [];
      const dwAsset = dormerWinAsset ?? singleWinAsset;
      if (dwAsset) {
        const dw = Math.min(dW - 0.65, dwAsset.bounds.width);
        const dh = Math.min(dY1 - dY0 - 0.35, dwAsset.bounds.height);
        const sill = dY0 + 0.18;
        dOps.push({ u0: dW * 0.5 - dw * 0.5, u1: dW * 0.5 + dw * 0.5, v0: sill, v1: sill + dh });
        ctx.placeCatalogAsset(dwAsset, dOuterX, sill, 0, dSign, 0, { floor: 1, role: 'shed_dormer_window' }, dw / dwAsset.bounds.width, dh / dwAsset.bounds.height, 1);
        ctx.addGlassRect(da, db, dW * 0.5 - dw * 0.45, dW * 0.5 + dw * 0.45, sill + 0.04, sill + dh - 0.04, wallT * 0.5);
        ctx.windowCount++;
      }
      ctx.buildWall(da, db, dY0, dY1, dOps, true);
      // Dormer side cheeks
      const xMin = Math.min(dInnerX, dOuterX);
      const xMax = Math.max(dInnerX, dOuterX);
      extWallB.addBox(xMin, dY0, dZ0, xMax, dY1, dZ0 + 0.16);
      extWallB.addBox(xMin, dY0, dZ1 - 0.16, xMax, dY1, dZ1);
      // Low shed roof over side dormer
      const rOh = 0.28;
      const rHighY = dY1 + 0.22;
      const rLowY = dY1 - 0.05;
      if (dOnRight) {
        ctx.addRoofSlope(ctx.roofB, [dInnerX, rHighY + 0.12, dZ0 - rOh], [dInnerX, rHighY + 0.12, dZ1 + rOh], [dOuterX + rOh, rLowY + 0.12, dZ1 + rOh], [dOuterX + rOh, rLowY + 0.12, dZ0 - rOh], 0.12);
      } else {
        ctx.addRoofSlope(ctx.roofB, [dOuterX - rOh, rLowY + 0.12, dZ0 - rOh], [dOuterX - rOh, rLowY + 0.12, dZ1 + rOh], [dInnerX, rHighY + 0.12, dZ1 + rOh], [dInnerX, rHighY + 0.12, dZ0 - rOh], 0.12);
      }
    }
  }

  // --- Nested Front-Gable Craftsman Porch on Massive Battered River-Stone Piers! ---
  const porchD = Math.max(2.35, sf.porch?.depth ?? 2.6);
  const pz0 = mainZ1 - 0.05;
  const pz1 = mainZ1 + porchD;
  baseWallB.addBox(px0 + 0.06, 0, pz0, px1 - 0.06, foundationH - 0.12, pz1 - 0.06);
  balcSlabB.addBox(px0 - 0.04, foundationH - 0.14, pz0, px1 + 0.04, foundationH + 0.02, pz1 + 0.04);

  const stepW = 2.0;
  const stepCount = 4;
  const stepRun = 0.34;
  const stepH = (foundationH + 0.02) / stepCount;
  for (let st = 0; st < stepCount; st++) {
    balcSlabB.addBox(entryCenterX - stepW * 0.5, st * stepH, pz1, entryCenterX + stepW * 0.5, (st + 1) * stepH, pz1 + 0.04 + (stepCount - st) * stepRun);
  }
  const porchFrontZ = pz1 + 0.04 + stepCount * stepRun;
  // Heavy stone/brick Arts & Crafts wing cheek walls flanking the porch steps!
  for (const cx of [entryCenterX - stepW * 0.5 - 0.2, entryCenterX + stepW * 0.5 + 0.2]) {
    baseWallB.addBox(cx - 0.2, 0, pz1 - 0.04, cx + 0.2, foundationH + 0.36, porchFrontZ + 0.04);
    trimB.addBeveledBox(cx, foundationH + 0.42, (pz1 + porchFrontZ) * 0.5, 0.46, 0.11, porchFrontZ - pz1 + 0.14, 0.015);
  }

  // Battered Stone Piers + Tapered Square Craftsman Wood Columns!
  const beamBotY = f0Y1 - 0.34;
  const beamTopY = f0Y1 - 0.06;
  const colY0 = foundationH + 0.02;
  const colH = beamBotY - colY0;
  const pierXs = [px0 + 0.34, px1 - 0.34];
  const stL = entryCenterX - stepW * 0.5 - 0.28;
  const stR = entryCenterX + stepW * 0.5 + 0.28;
  if (stL - pierXs[0] > 0.72) pierXs.push(stL);
  if (pierXs[1] - stR > 0.72) pierXs.push(stR);
  pierXs.sort((u, v) => u - v);

  for (const cx of pierXs) {
    if (taperedPierAsset) {
      ctx.placeCatalogAsset(taperedPierAsset, cx, colY0, pz1 - 0.34, 0, 1, { floor: 0, role: 'porch_column' }, 1.0, colH / taperedPierAsset.bounds.height, 1.0);
    } else {
      baseWallB.addBox(cx - 0.28, colY0, pz1 - 0.62, cx + 0.28, colY0 + 1.2, pz1 - 0.06);
      trimB.addBox(cx - 0.15, colY0 + 1.2, pz1 - 0.48, cx + 0.15, beamBotY, pz1 - 0.2);
    }
  }

  // Low stone/siding Craftsman solid parapet knee walls between piers (skipping entry steps!)
  const wallRailTop = colY0 + 0.92;
  for (let i = 0; i < pierXs.length - 1; i++) {
    const mid = (pierXs[i] + pierXs[i + 1]) * 0.5;
    if (Math.abs(mid - entryCenterX) > stepW * 0.45) {
      baseWallB.addBox(pierXs[i] + 0.28, colY0, pz1 - 0.46, pierXs[i + 1] - 0.28, wallRailTop - 0.08, pz1 - 0.22);
      trimB.addBox(pierXs[i] + 0.24, wallRailTop - 0.08, pz1 - 0.5, pierXs[i + 1] - 0.24, wallRailTop + 0.03, pz1 - 0.18);
    }
  }
  // Outer side solid porch knee wall
  const outerSideX = porchOnRight ? px1 - 0.34 : px0 + 0.34;
  baseWallB.addBox(outerSideX - 0.12, colY0, pz0 + 0.05, outerSideX + 0.12, wallRailTop - 0.08, pz1 - 0.6);
  trimB.addBox(outerSideX - 0.16, wallRailTop - 0.08, pz0 + 0.05, outerSideX + 0.16, wallRailTop + 0.03, pz1 - 0.56);

  // Heavy Craftsman Porch Beam + Proud Nested Front Porch Gable with Timber Knee Braces & Exposed Rafters!
  trimB.addBox(px0 - 0.05, beamBotY, pz1 - 0.52, px1 + 0.05, beamTopY, pz1 - 0.14);
  trimB.addBox(px0, beamTopY - 0.06, mainZ1 - 0.04, px1, beamTopY + 0.02, pz1);
  ctx.addGableRoof(px0, px1, mainZ1, pz1, beamTopY, pitchDeg, 0.54, 'z', {
    extendBack: 0.45,
    shingleGable: true,
    rafterTails: true,
    kneeBraceAsset,
    capBackGable: false,
  });

  ctx.addRearPorch(mainZ0, foundationH, 4.2, 1.9);
  ctx.addStandardInteriors(
    mainX0,
    mainX1,
    mainZ0,
    mainZ1,
    [{ y0: f0Y0, h: floor0H }],
    entryCenterX,
    [{ id: 'bungalow_attic', cx: 0, cz: mainZ1 - 1.8, y: mainEaveY + 0.2, h: 1.8, floor: 1 }]
  );

  const houseMinX = mainX0 - Math.max(overhang, 1.0);
  const houseMaxX = mainX1 + Math.max(overhang, 1.0);
  const houseMinZ = mainZ0 - (sf.rearDeck ? 3.2 : overhang);
  const houseMaxZ = porchFrontZ + 0.2;

  return {
    siteHint: {
      garageCenterX: entryCenterX,
      garageWidth: 0,
      garageFrontZ: porchFrontZ,
      porchCenterX: entryCenterX,
      porchFrontZ,
      houseMinX,
      houseMaxX,
      houseMinZ,
      houseMaxZ,
    },
    compositionLabel: `1910s Craftsman Bungalow (${porchOnRight ? 'R' : 'L'} Porch)`,
    floorCount: 1,
    maxY: mainRoof.peakY + 0.9,
  };
}

// ============================================================================
// 3. 1880s SECOND EMPIRE MANSARD HOUSE (Steep Slate Mansard + Arched Dormers + 2-Story Bay + Portico)
// ============================================================================
function buildSecondEmpireHouse(ctx: HeritageBuildContext) {
  const { program, grammar, sf, rng, extWallB, baseWallB, trimB, roofB, metalB, balcSlabB, floorSlabB, ceilingB, wallT } = ctx;
  const bounds = polygonBounds2D(program.footprint.outer);
  const mainW = Math.max(9.4, Math.min(11.8, bounds.width * 0.75));
  const mainD = Math.max(9.6, Math.min(11.6, bounds.depth * 1.02));
  const mainX0 = -mainW * 0.5;
  const mainX1 = mainW * 0.5;
  const mainZ0 = -mainD * 0.5;
  const mainZ1 = mainD * 0.5;

  const foundationH = Math.max(0.84, grammar.massing.raisedBaseHeight || 0.94);
  const floor0H = Math.max(3.2, grammar.zones.base.floorHeight);
  const floor1H = Math.max(3.0, grammar.zones.shaft.floorHeight);
  const mansardH = 2.65;
  const f0Y0 = foundationH;
  const f0Y1 = f0Y0 + floor0H;
  const f1Y0 = f0Y1;
  const f1Y1 = f1Y0 + floor1H;
  const mainEaveY = f1Y1;
  const mansardTopY = mainEaveY + mansardH;

  // Alternate 2-story polygonal bay window left vs right!
  const bayOnLeft =
    program.garageSideOverride === 'left'
      ? true
      : program.garageSideOverride === 'right'
        ? false
        : rng.chance(0.5);
  const baySign = bayOnLeft ? -1 : 1;
  const bayCx = baySign * (mainW * 0.24);
  const entryCenterX = -baySign * (mainW * 0.24);

  // Resolve Second Empire catalog assets
  const frontDoorAsset = ctx.pickAsset(
    'se_double_door',
    { category: 'door', requiredTags: [], preferredTags: ['second_empire_1880s', 'double_door'] },
    'centerpiece',
    true
  );
  const archedWinAsset = ctx.pickAsset(
    'se_arched_win',
    { category: 'window', requiredTags: [], preferredTags: ['second_empire_1880s', 'arched_hood'] },
    'centerpiece',
    true
  );
  const pairedWinAsset = ctx.pickAsset(
    'se_paired_parlor',
    { category: 'window', requiredTags: [], preferredTags: ['second_empire_1880s', 'parlor'] },
    'primary'
  );
  const mansardDormerAsset = ctx.pickAsset(
    'se_mansard_dormer',
    { category: 'dormer', requiredTags: [], preferredTags: ['second_empire_1880s', 'mansard_dormer'] },
    'centerpiece'
  );
  const porticoColAsset = ctx.pickAsset(
    'se_portico_col',
    { category: 'porch_column', requiredTags: [], preferredTags: ['second_empire_1880s', 'fluted_column'] },
    'primary'
  );
  const sconceAsset = ctx.pickAsset(
    'se_sconce',
    { category: 'sconce', requiredTags: [], preferredTags: ['suburban_1990s', 'historical'] },
    'utility'
  );

  // Tall dressed-ashlar foundation + water table + belt molding + corner quoins!
  const mainRing: Vec2[] = [
    [mainX0, mainZ1],
    [mainX1, mainZ1],
    [mainX1, mainZ0],
    [mainX0, mainZ0],
  ];
  baseWallB.addPolygonSlab(mainRing, 0, foundationH);
  trimB.addBox(mainX0 - 0.08, foundationH - 0.1, mainZ0 - 0.08, mainX1 + 0.08, foundationH + 0.05, mainZ1 + 0.08);
  trimB.addBox(mainX0 - 0.06, f0Y1 - 0.1, mainZ0 - 0.06, mainX1 + 0.06, f0Y1 + 0.06, mainZ1 + 0.06);

  // Corner rusticated quoins climbing all 4 corners!
  for (const [cx, cz] of mainRing) {
    const sx = cx > 0 ? 1 : -1;
    const sz = cz > 0 ? 1 : -1;
    for (let qy = f0Y0 + 0.12; qy < mainEaveY - 0.25; qy += 0.44) {
      const idx = Math.round((qy - f0Y0) / 0.44);
      const qx = idx % 2 === 0 ? 0.34 : 0.22;
      const qz = idx % 2 === 0 ? 0.22 : 0.34;
      trimB.addBeveledBox(cx - sx * (qx * 0.5 - 0.04), qy + 0.16, cz - sz * (qz * 0.5 - 0.04), qx, 0.34, qz, 0.015);
    }
  }

  // Structural floor slabs & ceilings (8cm clearance invariant!)
  const insetRing: Vec2[] = [
    [mainX0 + 0.05, mainZ1 - 0.05],
    [mainX1 - 0.05, mainZ1 - 0.05],
    [mainX1 - 0.05, mainZ0 + 0.05],
    [mainX0 + 0.05, mainZ0 + 0.05],
  ];
  floorSlabB.addPolygonSlab(insetRing, f0Y0, f0Y0 + 0.18);
  ceilingB.addPolygonSlab(insetRing, f0Y1 - 0.18, f0Y1 - 0.08);
  floorSlabB.addPolygonSlab(insetRing, f1Y0, f1Y0 + 0.18);
  ceilingB.addPolygonSlab(insetRing, f1Y1 - 0.18, f1Y1 - 0.08);
  floorSlabB.addPolygonSlab(insetRing, mainEaveY, mainEaveY + 0.18);

  // --- Front Wall (+Z): Entry Portico half + solid wall behind 2-story Polygonal Bay half ---
  {
    const a: Vec2 = [mainX0, mainZ1];
    const b: Vec2 = [mainX1, mainZ1];
    const ops0: WallOpeningRect[] = [];
    const doorW = Math.min(1.68, frontDoorAsset?.bounds.width ?? 1.64);
    const doorH = Math.min(2.58, frontDoorAsset?.bounds.height ?? 2.52);
    const doorU = entryCenterX - mainX0;
    ops0.push({ u0: doorU - doorW * 0.5, u1: doorU + doorW * 0.5, v0: f0Y0, v1: f0Y0 + doorH });
    if (frontDoorAsset) {
      ctx.placeCatalogAsset(frontDoorAsset, entryCenterX, f0Y0, mainZ1, 0, 1, { floor: 0, role: 'entrance_door' }, doorW / frontDoorAsset.bounds.width, doorH / frontDoorAsset.bounds.height, 1);
    }
    ctx.addGlassRect(a, b, doorU - doorW * 0.44, doorU + doorW * 0.44, f0Y0 + 0.8, f0Y0 + doorH - 0.1, wallT * 0.52);
    if (sconceAsset) {
      for (const sx of [entryCenterX - doorW * 0.5 - 0.26, entryCenterX + doorW * 0.5 + 0.26]) {
        ctx.placeCatalogAsset(sconceAsset, sx, f0Y0 + 1.75, mainZ1 + 0.01, 0, 1, { floor: 0, role: 'sconce' });
      }
    }
    ctx.buildWall(a, b, f0Y0, f0Y1, ops0, false);

    // 2nd Floor over Entry Portico: grand paired arched Second Empire window (or single tall arched)!
    const ops1: WallOpeningRect[] = [];
    const wOverDoor = pairedWinAsset ?? archedWinAsset;
    if (wOverDoor) {
      const ww = Math.min(2.05, wOverDoor.bounds.width);
      const wh = Math.min(floor1H - 0.85, wOverDoor.bounds.height);
      const sill1 = f1Y0 + 0.54;
      ops1.push({ u0: doorU - ww * 0.5, u1: doorU + ww * 0.5, v0: sill1, v1: sill1 + wh });
      ctx.placeCatalogAsset(wOverDoor, entryCenterX, sill1, mainZ1, 0, 1, { floor: 1, role: 'parlor_window' }, ww / wOverDoor.bounds.width, wh / wOverDoor.bounds.height, 1);
      ctx.addGlassRect(a, b, doorU - ww * 0.45, doorU + ww * 0.45, sill1 + 0.05, sill1 + wh - 0.05, wallT * 0.52);
      ctx.windowCount++;
    }
    ctx.buildWall(a, b, f1Y0, f1Y1, ops1, false);
  }

  // --- Projecting 2-Story 3-Sided Polygonal Bay Window on Front Facade! ---
  {
    const bayW = Math.min(3.5, mainW * 0.35);
    const bayProj = 1.25;
    const bevel = 0.82;
    const bx0 = bayCx - bayW * 0.5;
    const bx1 = bayCx + bayW * 0.5;
    const bzFront = mainZ1 + bayProj;
    const bayRing: Vec2[] = [
      [bx0, mainZ1 - 0.08],
      [bx0 + bevel, bzFront],
      [bx1 - bevel, bzFront],
      [bx1, mainZ1 - 0.08],
    ];
    // Canonical outward winding in XZ (signedAreaXZ < 0):
    // Check: p0=[bx0, mainZ1] -> p1=[bx0+bevel, bzFront] -> p2=[bx1-bevel, bzFront] -> p3=[bx1, mainZ1]
    // edge p1->p2 is +X, dz=0 -> edgeOutwardNormalXZ = (0, +1) = +Z (OUTWARD!) ✅
    baseWallB.addPolygonSlab(bayRing, 0, foundationH);
    floorSlabB.addPolygonSlab(bayRing, f0Y0, f0Y0 + 0.18);
    floorSlabB.addPolygonSlab(bayRing, f1Y0, f1Y0 + 0.18);
    // Warm interior parlor plaster backing wall inside the 2-story polygonal bay
    ctx.intWallB.addBox(bx0 + 0.26, f0Y0 + 0.18, mainZ1 + 0.01, bx1 - 0.26, mainEaveY - 0.18, mainZ1 + 0.08);
    ceilingB.addPolygonSlab(bayRing, f0Y1 - 0.18, f0Y1 - 0.08);
    ceilingB.addPolygonSlab(bayRing, mainEaveY - 0.18, mainEaveY - 0.08);
    const bayTrimRing: Vec2[] = [
      [bx0 - 0.08, mainZ1 - 0.05],
      [bx0 + bevel - 0.05, bzFront + 0.08],
      [bx1 - bevel + 0.05, bzFront + 0.08],
      [bx1 + 0.08, mainZ1 - 0.05],
    ];
    trimB.addPolygonSlab(bayTrimRing, foundationH - 0.08, foundationH + 0.05);
    trimB.addPolygonSlab(bayTrimRing, f0Y1 - 0.1, f0Y1 + 0.07);
    trimB.addPolygonSlab(bayTrimRing, mainEaveY - 0.24, mainEaveY + 0.02);

    // 3 exterior bay faces (left chamfer, front flat, right chamfer) with tall arched windows on BOTH floors!
    for (let i = 0; i < 3; i++) {
      const a = bayRing[i];
      const b = bayRing[i + 1];
      const fLen = edgeLength2D(a, b);
      const nOut = edgeOutwardNormalXZ(a, b);
      const midX = (a[0] + b[0]) * 0.5;
      const midZ = (a[1] + b[1]) * 0.5;
      const bOps0: WallOpeningRect[] = [];
      const bOps1: WallOpeningRect[] = [];

      if (archedWinAsset && fLen >= 1.05) {
        const ww = Math.min(fLen - 0.34, archedWinAsset.bounds.width);
        const wh0 = Math.min(floor0H - 0.95, archedWinAsset.bounds.height);
        const wh1 = Math.min(floor1H - 0.85, archedWinAsset.bounds.height);
        const cxU = fLen * 0.5;
        bOps0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.62, v1: f0Y0 + 0.62 + wh0 });
        ctx.placeCatalogAsset(archedWinAsset, midX, f0Y0 + 0.62, midZ, nOut[0], nOut[1], { floor: 0, role: 'bay_window' }, ww / archedWinAsset.bounds.width, wh0 / archedWinAsset.bounds.height, 1);
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f0Y0 + 0.66, f0Y0 + 0.58 + wh0, wallT * 0.5);

        bOps1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.54, v1: f1Y0 + 0.54 + wh1 });
        ctx.placeCatalogAsset(archedWinAsset, midX, f1Y0 + 0.54, midZ, nOut[0], nOut[1], { floor: 1, role: 'bay_window' }, ww / archedWinAsset.bounds.width, wh1 / archedWinAsset.bounds.height, 1);
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f1Y0 + 0.58, f1Y0 + 0.5 + wh1, wallT * 0.5);
        ctx.windowCount += 2;
      }
      ctx.buildWall(a, b, f0Y0, f0Y1, bOps0, false);
      ctx.buildWall(a, b, f1Y0, f1Y1, bOps1, false);
    }

    // Sloped slate hipped cap roof over the 2-story polygonal bay!
    const capBotY = mainEaveY + 0.02;
    const capTopY = mainEaveY + 0.46;
    const cP0: Vec3 = [bx0 - 0.12, capBotY, mainZ1];
    const cP1: Vec3 = [bx0 + bevel - 0.08, capBotY, bzFront + 0.14];
    const cP2: Vec3 = [bx1 - bevel + 0.08, capBotY, bzFront + 0.14];
    const cP3: Vec3 = [bx1 + 0.12, capBotY, mainZ1];
    const cTop0: Vec3 = [bx0 + 0.45, capTopY, mainZ1 - 0.05];
    const cTop1: Vec3 = [bx1 - 0.45, capTopY, mainZ1 - 0.05];
    ctx.addRoofSlope(roofB, cTop0, cP1, cP2, cTop1, 0.12);
    ctx.addRoofTri(roofB, cTop0, cP0, cP1, 0.12);
    ctx.addRoofTri(roofB, cTop1, cP2, cP3, 0.12);
  }

  // --- Side & Rear Walls with Tall Arched Second Empire Windows ---
  for (const isRight of [false, true]) {
    const sx = isRight ? mainX1 : mainX0;
    const a: Vec2 = isRight ? [sx, mainZ1] : [sx, mainZ0];
    const b: Vec2 = isRight ? [sx, mainZ0] : [sx, mainZ1];
    const ops0: WallOpeningRect[] = [];
    const ops1: WallOpeningRect[] = [];
    if (archedWinAsset) {
      const ww = archedWinAsset.bounds.width;
      const wh0 = Math.min(floor0H - 0.95, archedWinAsset.bounds.height);
      const wh1 = Math.min(floor1H - 0.85, archedWinAsset.bounds.height);
      for (const frac of [0.22, 0.5, 0.78]) {
        const uFromFront = mainD * frac;
        const cxU = isRight ? uFromFront : mainD - uFromFront;
        const cz = mainZ1 - uFromFront;
        ops0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.62, v1: f0Y0 + 0.62 + wh0 });
        ctx.placeCatalogAsset(archedWinAsset, sx, f0Y0 + 0.62, cz, isRight ? 1 : -1, 0, { floor: 0, role: 'window' });
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f0Y0 + 0.66, f0Y0 + 0.58 + wh0, wallT * 0.52);

        ops1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.54, v1: f1Y0 + 0.54 + wh1 });
        ctx.placeCatalogAsset(archedWinAsset, sx, f1Y0 + 0.54, cz, isRight ? 1 : -1, 0, { floor: 1, role: 'window' });
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f1Y0 + 0.58, f1Y0 + 0.5 + wh1, wallT * 0.52);
        ctx.windowCount += 2;
      }
    }
    ctx.buildWall(a, b, f0Y0, f0Y1, ops0, false);
    ctx.buildWall(a, b, f1Y0, f1Y1, ops1, false);
  }

  // Rear Wall (-Z, with centered Rear Deck Door whenever sf.rearDeck is enabled!)
  {
    const a: Vec2 = [mainX1, mainZ0];
    const b: Vec2 = [mainX0, mainZ0];
    const ops0: WallOpeningRect[] = [];
    const ops1: WallOpeningRect[] = [];
    if (sf.rearDeck && frontDoorAsset) {
      const rearDoorW = Math.min(1.62, frontDoorAsset.bounds.width);
      const rearDoorH = Math.min(floor0H - 0.5, frontDoorAsset.bounds.height);
      const doorU = mainW * 0.5;
      ops0.push({ u0: doorU - rearDoorW * 0.5, u1: doorU + rearDoorW * 0.5, v0: f0Y0, v1: f0Y0 + rearDoorH });
      ctx.placeCatalogAsset(
        frontDoorAsset,
        0,
        f0Y0,
        mainZ0,
        0,
        -1,
        { floor: 0, role: 'rear_deck_door' },
        rearDoorW / frontDoorAsset.bounds.width,
        rearDoorH / frontDoorAsset.bounds.height,
        1
      );
      ctx.addGlassRect(a, b, doorU - rearDoorW * 0.44, doorU + rearDoorW * 0.44, f0Y0 + 0.8, f0Y0 + rearDoorH - 0.1, wallT * 0.52);
      if (sconceAsset) {
        ctx.placeCatalogAsset(sconceAsset, rearDoorW * 0.5 + 0.24, f0Y0 + 1.7, mainZ0 - 0.01, 0, -1, { floor: 0, role: 'sconce' });
      }
    }
    if (archedWinAsset) {
      const ww = archedWinAsset.bounds.width;
      const wh0 = Math.min(floor0H - 0.95, archedWinAsset.bounds.height);
      const wh1 = Math.min(floor1H - 0.85, archedWinAsset.bounds.height);
      const fracs0 = sf.rearDeck && frontDoorAsset ? [0.22, 0.78] : [0.22, 0.5, 0.78];
      for (const frac of fracs0) {
        const cxU = mainW * frac;
        ops0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.62, v1: f0Y0 + 0.62 + wh0 });
        ctx.placeCatalogAsset(archedWinAsset, mainX1 - cxU, f0Y0 + 0.62, mainZ0, 0, -1, { floor: 0, role: 'window' });
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f0Y0 + 0.66, f0Y0 + 0.58 + wh0, wallT * 0.52);
        ctx.windowCount++;
      }
      for (const frac of [0.22, 0.5, 0.78]) {
        const cxU = mainW * frac;
        ops1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.54, v1: f1Y0 + 0.54 + wh1 });
        ctx.placeCatalogAsset(archedWinAsset, mainX1 - cxU, f1Y0 + 0.54, mainZ0, 0, -1, { floor: 1, role: 'window' });
        ctx.addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f1Y0 + 0.58, f1Y0 + 0.5 + wh1, wallT * 0.52);
        ctx.windowCount++;
      }
    }
    ctx.buildWall(a, b, f0Y0, f0Y1, ops0, false);
    ctx.buildWall(a, b, f1Y0, f1Y1, ops1, false);
  }

  // --- Heavy Bracketed Second Empire Perimeter Eaves Cornice + Steep 72° Mansard Roof + Arched Dormers + Iron Cresting! ---
  {
    const cOh = 0.46;
    const rx0 = mainX0 - cOh;
    const rx1 = mainX1 + cOh;
    const rz0 = mainZ0 - cOh;
    const rz1 = mainZ1 + cOh;

    // Deep molded cornice crown & frieze band all around eaves
    trimB.addBox(rx0, mainEaveY - 0.14, rz0, rx1, mainEaveY + 0.1, rz1);
    trimB.addBox(mainX0 - 0.16, mainEaveY - 0.48, mainZ0 - 0.16, mainX1 + 0.16, mainEaveY - 0.14, mainZ1 + 0.16);
    // Paired cornice brackets around all 4 eaves!
    const placeBracketsX = (zPos: number, dirZ: 1 | -1) => {
      const cnt = Math.max(6, Math.floor(mainW / 1.15));
      for (let i = 0; i <= cnt; i++) {
        const bx = mainX0 + 0.35 + (i / cnt) * (mainW - 0.7);
        trimB.addBeveledBox(bx, mainEaveY - 0.3, zPos + dirZ * 0.24, 0.12, 0.34, 0.3, 0.012);
      }
    };
    const placeBracketsZ = (xPos: number, dirX: 1 | -1) => {
      const cnt = Math.max(6, Math.floor(mainD / 1.15));
      for (let i = 0; i <= cnt; i++) {
        const bz = mainZ0 + 0.35 + (i / cnt) * (mainD - 0.7);
        trimB.addBeveledBox(xPos + dirX * 0.24, mainEaveY - 0.3, bz, 0.3, 0.34, 0.12, 0.012);
      }
    };
    placeBracketsX(mainZ1, 1);
    placeBracketsX(mainZ0, -1);
    placeBracketsZ(mainX1, 1);
    placeBracketsZ(mainX0, -1);

    // Steep 72° Mansard Roof Skirt (4 outward-wound sloped trapezoids!)
    const inset = mansardH / Math.tan((72 * Math.PI) / 180); // ~0.86m inset at top!
    const mBotX0 = mainX0 - 0.22;
    const mBotX1 = mainX1 + 0.22;
    const mBotZ0 = mainZ0 - 0.22;
    const mBotZ1 = mainZ1 + 0.22;
    const mTopX0 = mBotX0 + inset;
    const mTopX1 = mBotX1 - inset;
    const mTopZ0 = mBotZ0 + inset;
    const mTopZ1 = mBotZ1 - inset;
    const mY0 = mainEaveY + 0.08;
    const mY1 = mansardTopY;
    const rt = 0.16;

    ctx.addRoofSlope(roofB, [mTopX0, mY1, mTopZ1], [mBotX0, mY0, mBotZ1], [mBotX1, mY0, mBotZ1], [mTopX1, mY1, mTopZ1], rt);
    ctx.addRoofSlope(roofB, [mTopX1, mY1, mTopZ0], [mBotX1, mY0, mBotZ0], [mBotX0, mY0, mBotZ0], [mTopX0, mY1, mTopZ0], rt);
    ctx.addRoofSlope(roofB, [mTopX0, mY1, mTopZ0], [mBotX0, mY0, mBotZ0], [mBotX0, mY0, mBotZ1], [mTopX0, mY1, mTopZ1], rt);
    ctx.addRoofSlope(roofB, [mTopX1, mY1, mTopZ1], [mBotX1, mY0, mBotZ1], [mBotX1, mY0, mBotZ0], [mTopX1, mY1, mTopZ0], rt);

    // Upper curb molding + flat upper slate deck slab
    trimB.addBox(mTopX0 - 0.14, mY1 - 0.08, mTopZ0 - 0.14, mTopX1 + 0.14, mY1 + 0.1, mTopZ1 + 0.14);
    roofB.addBox(mTopX0, mY1 - 0.04, mTopZ0, mTopX1, mY1 + 0.06, mTopZ1);

    // Ornate Wrought-Iron Second Empire Roof Cresting around the upper mansard deck perimeter!
    const crestY0 = mY1 + 0.1;
    const crestY1 = crestY0 + 0.42;
    const addIronCrestRun = (ax: number, az: number, bx: number, bz: number) => {
      const span = Math.hypot(bx - ax, bz - az);
      const isX = Math.abs(bx - ax) >= Math.abs(bz - az);
      if (isX) {
        metalB.addBox(Math.min(ax, bx), crestY1 - 0.03, az - 0.02, Math.max(ax, bx), crestY1 + 0.02, az + 0.02);
        metalB.addBox(Math.min(ax, bx), crestY0 + 0.07, az - 0.018, Math.max(ax, bx), crestY0 + 0.11, az + 0.018);
      } else {
        metalB.addBox(ax - 0.02, crestY1 - 0.03, Math.min(az, bz), ax + 0.02, crestY1 + 0.02, Math.max(az, bz));
        metalB.addBox(ax - 0.018, crestY0 + 0.07, Math.min(az, bz), ax + 0.018, crestY0 + 0.11, Math.max(az, bz));
      }
      const spikes = Math.max(6, Math.floor(span / 0.3));
      for (let i = 0; i <= spikes; i++) {
        const t = i / spikes;
        const sx = ax + (bx - ax) * t;
        const sz = az + (bz - az) * t;
        const isEnd = i === 0 || i === spikes;
        metalB.addCylinder(sx, sz, crestY0, isEnd ? crestY1 + 0.34 : crestY1 + (i % 2 === 0 ? 0.16 : 0.07), isEnd ? 0.032 : 0.014, 0.006, 6);
      }
    };
    const crIn = 0.08;
    addIronCrestRun(mTopX0 + crIn, mTopZ1 - crIn, mTopX1 - crIn, mTopZ1 - crIn);
    addIronCrestRun(mTopX0 + crIn, mTopZ0 + crIn, mTopX1 - crIn, mTopZ0 + crIn);
    addIronCrestRun(mTopX0 + crIn, mTopZ0 + crIn, mTopX0 + crIn, mTopZ1 - crIn);
    addIronCrestRun(mTopX1 - crIn, mTopZ0 + crIn, mTopX1 - crIn, mTopZ1 - crIn);

    // Projecting Arched Second Empire Mansard Dormers on Front (3), Left (2), Right (2), and Rear (2)!
    if (mansardDormerAsset) {
      const dmY = mainEaveY + 0.36;
      const dmZFront = mBotZ1 - 0.34;
      const dmZBack = mBotZ0 + 0.34;
      const dmXLeft = mBotX0 + 0.34;
      const dmXRight = mBotX1 - 0.34;
      for (const fx of [-0.31, 0, 0.31]) {
        ctx.placeCatalogAsset(mansardDormerAsset, mainW * fx, dmY, dmZFront, 0, 1, { floor: 2, role: 'mansard_dormer' });
        ctx.windowCount++;
      }
      for (const fx of [-0.26, 0.26]) {
        ctx.placeCatalogAsset(mansardDormerAsset, mainW * fx, dmY, dmZBack, 0, -1, { floor: 2, role: 'mansard_dormer' });
        ctx.windowCount++;
      }
      for (const fz of [-0.24, 0.24]) {
        ctx.placeCatalogAsset(mansardDormerAsset, dmXLeft, dmY, mainD * fz, -1, 0, { floor: 2, role: 'mansard_dormer' });
        ctx.placeCatalogAsset(mansardDormerAsset, dmXRight, dmY, mainD * fz, 1, 0, { floor: 2, role: 'mansard_dormer' });
        ctx.windowCount += 2;
      }
    }
  }

  // Twin Symmetrical Corbeled Brick Chimneys rising proudly above the mansard deck!
  ctx.addBrickChimney(mainX0, -1, -0.4, mansardTopY + 1.05, { widthZ: 1.2 });
  ctx.addBrickChimney(mainX1, 1, -0.4, mansardTopY + 1.05, { widthZ: 1.2 });

  // --- Formal Bracketed Second Empire Entry Portico (with Fluted Bracketed Columns & Roof Balustrade!) ---
  const portW = Math.min(3.5, mainW * 0.36);
  const portD = 2.05;
  const px0 = entryCenterX - portW * 0.5;
  const px1 = entryCenterX + portW * 0.5;
  const pz0 = mainZ1 - 0.05;
  const pz1 = mainZ1 + portD;

  baseWallB.addBox(px0 + 0.05, 0, pz0, px1 - 0.05, foundationH - 0.12, pz1 - 0.05);
  balcSlabB.addBox(px0 - 0.06, foundationH - 0.14, pz0, px1 + 0.06, foundationH + 0.03, pz1 + 0.06);

  const stepW = 2.05;
  const stepCount = 5;
  const stepRun = 0.32;
  const stepH = (foundationH + 0.03) / stepCount;
  for (let st = 0; st < stepCount; st++) {
    balcSlabB.addBox(entryCenterX - stepW * 0.5, st * stepH, pz1, entryCenterX + stepW * 0.5, (st + 1) * stepH, pz1 + 0.04 + (stepCount - st) * stepRun);
  }
  const porchFrontZ = pz1 + 0.04 + stepCount * stepRun;
  for (const cx of [entryCenterX - stepW * 0.5 - 0.14, entryCenterX + stepW * 0.5 + 0.14]) {
    baseWallB.addBox(cx - 0.14, 0, pz1 - 0.04, cx + 0.14, foundationH + 0.4, porchFrontZ + 0.04);
    trimB.addBeveledBox(cx, foundationH + 0.46, (pz1 + porchFrontZ) * 0.5, 0.34, 0.1, porchFrontZ - pz1 + 0.12, 0.014);
  }

  // Twin Fluted Bracketed Second Empire Portico Columns + Side Railings + Heavy Dentiled Portico Roof!
  const beamBotY = f0Y1 - 0.3;
  const beamTopY = f0Y1 + 0.08;
  const colY0 = foundationH + 0.03;
  const colH = beamBotY - colY0;
  for (const cx of [px0 + 0.22, px1 - 0.22]) {
    if (porticoColAsset) {
      ctx.placeCatalogAsset(porticoColAsset, cx, colY0, pz1 - 0.22, 0, 1, { floor: 0, role: 'porch_column' }, 1.0, colH / porticoColAsset.bounds.height, 1.0);
    } else {
      trimB.addBox(cx - 0.16, colY0, pz1 - 0.38, cx + 0.16, beamBotY, pz1 - 0.06);
    }
    // Side portico railing
    trimB.addBox(cx - 0.04, colY0 + 0.88, pz0 + 0.08, cx + 0.04, colY0 + 0.95, pz1 - 0.38);
    trimB.addBox(cx - 0.035, colY0 + 0.12, pz0 + 0.08, cx + 0.035, colY0 + 0.17, pz1 - 0.38);
    for (let k = 1; k < 10; k++) {
      const bz = pz0 + 0.08 + (k / 10) * (pz1 - 0.46 - pz0);
      trimB.addCylinder(cx, bz, colY0 + 0.16, colY0 + 0.89, 0.02, 0.017, 6);
    }
  }
  // Heavy dentiled Second Empire Portico Entablature + Flat Cornice Cap + Decorative Roof Balustrade!
  trimB.addBox(px0 - 0.1, beamBotY, pz0, px1 + 0.1, beamTopY - 0.12, pz1 + 0.1);
  trimB.addBox(px0 - 0.22, beamTopY - 0.12, pz0, px1 + 0.22, beamTopY + 0.06, pz1 + 0.22);
  roofB.addBox(px0 - 0.16, beamTopY + 0.04, pz0, px1 + 0.16, beamTopY + 0.1, pz1 + 0.16);
  // Decorative wrought-iron balustrade crowning the portico roof!
  const bY0 = beamTopY + 0.1;
  const bY1 = bY0 + 0.52;
  metalB.addBox(px0 - 0.06, bY1 - 0.03, pz1 + 0.04, px1 + 0.06, bY1 + 0.02, pz1 + 0.08);
  metalB.addBox(px0 - 0.06, bY1 - 0.03, pz0 + 0.08, px0 - 0.02, bY1 + 0.02, pz1 + 0.08);
  metalB.addBox(px1 + 0.02, bY1 - 0.03, pz0 + 0.08, px1 + 0.06, bY1 + 0.02, pz1 + 0.08);
  for (let k = 0; k <= 14; k++) {
    const bx = px0 - 0.04 + (k / 14) * (portW + 0.08);
    metalB.addCylinder(bx, pz1 + 0.06, bY0, bY1, 0.015, 0.015, 6);
  }

  ctx.addRearPorch(mainZ0, foundationH, 4.0, 1.9);
  ctx.addStandardInteriors(
    mainX0,
    mainX1,
    mainZ0,
    mainZ1,
    [
      { y0: f0Y0, h: floor0H },
      { y0: f1Y0, h: floor1H },
    ],
    entryCenterX,
    [
      { id: 'bay_f0', cx: bayCx, cz: mainZ1 + 0.5, y: f0Y0, h: floor0H, floor: 0 },
      { id: 'bay_f1', cx: bayCx, cz: mainZ1 + 0.5, y: f1Y0, h: floor1H, floor: 1 },
      { id: 'mansard_attic', cx: 0, cz: mainZ1 - 1.5, y: mainEaveY, h: mansardH, floor: 2 },
    ]
  );

  const houseMinX = mainX0 - 0.85;
  const houseMaxX = mainX1 + 0.85;
  const houseMinZ = mainZ0 - (sf.rearDeck ? 3.2 : 0.6);
  const houseMaxZ = porchFrontZ + 0.2;

  return {
    siteHint: {
      garageCenterX: entryCenterX,
      garageWidth: 0,
      garageFrontZ: porchFrontZ,
      porchCenterX: entryCenterX,
      porchFrontZ,
      houseMinX,
      houseMaxX,
      houseMinZ,
      houseMaxZ,
    },
    compositionLabel: `1880s Second Empire Mansard (${bayOnLeft ? 'L' : 'R'} Bay)`,
    floorCount: 3,
    maxY: mansardTopY + 1.6,
  };
}
