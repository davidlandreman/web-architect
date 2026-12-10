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
  Vec2,
  Vec3,
} from '../schema/index.js';

function blendRgb(a: RGBTuple, b: RGBTuple, t: number): RGBTuple {
  return [
    a[0] * (1 - t) + b[0] * t,
    a[1] * (1 - t) + b[1] * t,
    a[2] * (1 - t) + b[2] * t,
  ];
}

interface WallOpeningRect {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/**
 * Authentic 1900s Single-Family Queen Anne / Folk Victorian Compiler:
 * - Asymmetrical 2.5-story massing on a tall raised stone/brick foundation (+0.84m)
 * - Iconic projecting 8-sided octagonal corner turret tower topped by a steep 58° conical
 *   "witch-hat" spire roof, standing-seam hip ribs, dentil cornice, and copper roof finial
 * - Steeply pitched (43°) main side-gable roof with wrought-iron ridge cresting, paired with a
 *   projecting 2-story front Queen Anne gable wing featuring an arched attic gable window,
 *   jigsaw sunburst gingerbread peak crest, and horizontal pent-return eaves
 * - Wide wraparound covered Victorian front porch with turned gingerbread spindle columns,
 *   decorative spindle frieze valence, turned balusters, grand 5-step entry stairs with ball-finial
 *   newel posts, and a miniature pedimented entry gable over the front steps
 * - Tall slender Victorian windows, Eastlake carved entry door, corbeled multi-flue brick chimney,
 *   no front-loading modern garage, rear kitchen porch, and tall warm-lit domestic interiors
 */
export function compileVictorianSFRBuilding(
  program: BuildingProgram,
  grammar: StyleGrammar,
  catalog: readonly CatalogAssetManifest[],
  sf: SingleFamilyConfig
): CompiledBuilding {
  const rng = new SeededRandom(program.seed);
  const wealth = program.wealth;

  // 1. Seeded Material Palette & Sub-Style DNA roll ("Painted Lady" & Heritage Victorian colorways!)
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

  // Mesh Builders
  const extWallB = new MeshBuilder(); // Painted clapboard siding & fish-scale gable peaks
  const baseWallB = new MeshBuilder(); // Tall raised brick/stone basement foundation & corbeled chimney
  const intWallB = new MeshBuilder();
  const floorSlabB = new MeshBuilder();
  const ceilingB = new MeshBuilder();
  const roofB = new MeshBuilder(); // Steep Victorian slate / shingle roofs & octagonal turret spire
  const trimB = new MeshBuilder(); // Crisp Painted-Lady cream/green fascia, rakes, spindle frieze, porch trim
  const balcSlabB = new MeshBuilder(); // Porch decking & stone/wood entry steps
  const deckB = new MeshBuilder(); // Rear kitchen porch & steps
  const stairB = new MeshBuilder();
  const metalB = new MeshBuilder(); // Verdigris copper / wrought-iron roof cresting, spire ribs, chimney pots
  const litRoomB = new MeshBuilder();
  const glassB = new MeshBuilder();

  const instances: CatalogPlacement[] = [];
  const lights: RoomLightAnchor[] = [];
  const compiledFloors: CompiledFloorInfo[] = [];

  const harmonizeAssetColor = (asset: CatalogAssetManifest): RGBTuple | undefined => {
    const def = asset.defaultColor;
    if (!def) return undefined;
    const lum = 0.299 * def[0] + 0.587 * def[1] + 0.114 * def[2];
    if (asset.category === 'sconce') {
      return blendRgb(def, activePalette.metal, 0.55);
    }
    if (asset.category === 'rooftop_vent') {
      return blendRgb(def, activePalette.metal, 0.6);
    }
    if (
      asset.category === 'window' ||
      asset.category === 'porch_column' ||
      asset.category === 'facade_ornament'
    ) {
      return blendRgb(def, activePalette.trim, 0.55);
    }
    if (asset.category === 'door') {
      if (lum > 0.6) return blendRgb(def, activePalette.trim, 0.35);
      return def; // Keep rich stained Eastlake mahogany/walnut door wood!
    }
    return def;
  };

  const placeCatalogAsset = (
    asset: CatalogAssetManifest | null,
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    meta: CatalogPlacement['meta'],
    scaleX = 1,
    scaleY = 1,
    scaleZ = 1,
    color?: RGBTuple
  ) => {
    if (!asset) return;
    const rotY = rotationYFromOutwardNormal(nx, nz);
    instances.push({
      assetId: asset.id,
      matrix: makeTransformMatrix(x, y, z, rotY, scaleX, scaleY, scaleZ),
      color: color ?? harmonizeAssetColor(asset),
      meta,
    });
  };

  // Resolve 1900s Single-Family Victorian Catalog Assets
  const frontDoorAsset = matcher.resolve(
    'door_base',
    {
      category: 'door',
      requiredTags: ['victorian_1900s'],
      preferredTags: ['queen_anne', 'single_family', 'entrance', 'eastlake'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', mandatory: true, maxRemainingShare: 0.35 }
  );

  const tallWinAsset = matcher.resolve(
    'win_vic_tall',
    {
      category: 'window',
      requiredTags: ['victorian_1900s', 'tall_sash'],
      preferredTags: ['queen_anne', 'single_family', 'historical'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', mandatory: true, maxRemainingShare: 0.25 }
  );

  const parlorWinAsset = matcher.resolve(
    'win_vic_parlor',
    {
      category: 'window',
      requiredTags: ['victorian_1900s', 'parlor'],
      preferredTags: ['queen_anne', 'single_family', 'paired'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', maxRemainingShare: 0.24 }
  );

  const turretWinAsset = matcher.resolve(
    'win_vic_turret',
    {
      category: 'window',
      requiredTags: ['victorian_1900s', 'turret'],
      preferredTags: ['queen_anne', 'single_family'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', maxRemainingShare: 0.22 }
  );

  const gableAtticWinAsset = matcher.resolve(
    'win_vic_gable_attic',
    {
      category: 'window',
      requiredTags: ['victorian_1900s', 'gable_attic'],
      preferredTags: ['queen_anne', 'single_family', 'arched'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', maxRemainingShare: 0.2 }
  );

  const porchColAsset = matcher.resolve(
    'porch_col_vic',
    {
      category: 'porch_column',
      requiredTags: ['victorian_1900s'],
      preferredTags: ['queen_anne', 'gingerbread', 'porch'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'primary', maxRemainingShare: 0.2 }
  );

  const gableCrestAsset = matcher.resolve(
    'orn_vic_gable_crest',
    {
      category: 'facade_ornament',
      requiredTags: ['victorian_1900s', 'gable_crest'],
      preferredTags: ['queen_anne', 'gingerbread'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'centerpiece', maxRemainingShare: 0.24 }
  );

  const turretFinialAsset = matcher.resolve(
    'orn_vic_finial',
    {
      category: 'rooftop_vent',
      requiredTags: ['victorian_1900s', 'turret_finial'],
      preferredTags: ['queen_anne', 'spire'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'centerpiece', maxRemainingShare: 0.22 }
  );

  const sconceAsset = matcher.resolve(
    'sconce_vic',
    {
      category: 'sconce',
      requiredTags: [],
      preferredTags: ['historical', 'coach_lantern', 'single_family'],
    },
    { occupancy: 'single_family', eraRange: grammar.eraRange },
    { role: 'secondary', maxRemainingShare: 0.14 }
  );

  const curtainsAsset = matcher.resolveByTags(
    'interior_curtains',
    'interior_curtains',
    ['historical'],
    grammar,
    'residential',
    undefined,
    undefined,
    { role: 'utility', maxRemainingShare: 0.14 }
  );

  const lightFixtureAsset = matcher.resolveByTags(
    'interior_light',
    'interior_light',
    ['historical'],
    grammar,
    'residential',
    undefined,
    undefined,
    { role: 'utility', maxRemainingShare: 0.14 }
  );

  // =========================================================================
  // 2. QUEEN ANNE ASYMMETRICAL MASSING DIMENSIONS
  // =========================================================================
  const fpBounds = polygonBounds2D(program.footprint.outer);
  const mainW = Math.max(8.8, Math.min(11.6, fpBounds.width * 0.65));
  const mainD = Math.max(9.8, Math.min(12.4, fpBounds.depth * 1.12));
  const wallT = 0.28;

  const foundationH = Math.max(0.74, grammar.massing.raisedBaseHeight || 0.84);
  const floor0H = Math.min(3.35, Math.max(2.95, grammar.zones.base.floorHeight || 3.15));
  const floor1H = Math.min(3.1, Math.max(2.75, grammar.zones.shaft.floorHeight || 2.92));

  const f0Y0 = foundationH;
  const f0Y1 = foundationH + floor0H;
  const f1Y0 = f0Y1;
  const f1Y1 = f1Y0 + floor1H;
  const mainEaveY = f1Y1;

  // Left/right asymmetrical turret orientation (mirrors cleanly across neighbors!)
  const turretSideRoll =
    program.garageSideOverride && program.garageSideOverride !== 'auto'
      ? program.garageSideOverride
      : sf.garage?.side && sf.garage.side !== 'auto'
        ? sf.garage.side
        : rng.chance(0.5)
          ? 'right'
          : 'left';
  const turretOnRight = turretSideRoll === 'right';

  const mainX0 = -mainW * 0.5;
  const mainX1 = mainW * 0.5;
  const mainZ0 = -mainD * 0.5; // Rear yard wall
  const mainZ1 = mainD * 0.5; // Front main wall

  // Octagonal Corner Turret Tower (2.5 stories, proud of front corner!)
  const turretR = Math.max(1.7, Math.min(2.3, sf.turretRadius ?? 2.02));
  const turretCx = turretOnRight ? mainX1 - 0.12 : mainX0 + 0.12;
  const turretCz = mainZ1 - 0.12;
  const turretEaveY = mainEaveY + 0.52; // Proud half-story higher than main eave!

  // Projecting 2-Story Queen Anne Front Gable Wing (opposite the turret!)
  const wingW = Math.min(4.7, Math.max(3.9, mainW * 0.45));
  const wingProj = 1.38;
  const wingX0 = turretOnRight ? mainX0 : mainX1 - wingW;
  const wingX1 = wingX0 + wingW;
  const wingZ1 = mainZ1 + wingProj;

  // Entry bay between projecting front gable wing and octagonal turret!
  const entryBayX0 = turretOnRight ? wingX1 : turretCx + turretR * 0.72;
  const entryBayX1 = turretOnRight ? turretCx - turretR * 0.72 : wingX0;
  const entryCenterX = (entryBayX0 + entryBayX1) * 0.5;

  const pitchDeg = Math.max(38, Math.min(46, grammar.massing.roofPitchDeg || 43));
  const overhang = Math.max(0.38, Math.min(0.58, grammar.massing.eaveOverhang || 0.48));
  let windowCount = 0;

  // =========================================================================
  // 3. WALL, CLAPBOARD & STEEP GABLE ROOF HELPERS
  // =========================================================================
  const addGlassRect = (
    a: Vec2,
    b: Vec2,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    inwardDist: number
  ) => {
    const len = edgeLength2D(a, b);
    if (len < 1e-4) return;
    const dx = (b[0] - a[0]) / len;
    const dz = (b[1] - a[1]) / len;
    const nOut = edgeOutwardNormalXZ(a, b);
    const nIn: Vec2 = [-nOut[0], -nOut[1]];
    const p0x = a[0] + dx * u0 + nIn[0] * inwardDist;
    const p0z = a[1] + dz * u0 + nIn[1] * inwardDist;
    const p1x = a[0] + dx * u1 + nIn[0] * inwardDist;
    const p1z = a[1] + dz * u1 + nIn[1] * inwardDist;
    glassB.addQuad([p0x, y0, p0z], [p1x, y0, p1z], [p1x, y1, p1z], [p0x, y1, p0z]);
  };

  const buildVictorianWall = (
    a: Vec2,
    b: Vec2,
    y0: number,
    y1: number,
    openings: readonly WallOpeningRect[],
    clapboard = true
  ) => {
    const len = edgeLength2D(a, b);
    const bandH = y1 - y0;
    if (len < 0.05 || bandH < 0.05) return;
    const nOut = edgeOutwardNormalXZ(a, b);
    const nIn: Vec2 = [-nOut[0], -nOut[1]];
    const innerA: Vec2 = [a[0] + nIn[0] * wallT, a[1] + nIn[1] * wallT];
    const innerB: Vec2 = [b[0] + nIn[0] * wallT, b[1] + nIn[1] * wallT];

    const localOps = openings
      .filter((op) => op.v1 > y0 + 0.01 && op.v0 < y1 - 0.01)
      .map((op) => ({
        u0: op.u0,
        u1: op.u1,
        v0: Math.max(0, op.v0 - y0),
        v1: Math.min(bandH, op.v1 - y0),
      }));

    extWallB.addThickWallWithOpenings(a, b, innerA, innerB, y0, y1, localOps);

    // Fine 1900s narrow horizontal clapboard siding shadow courses!
    if (clapboard) {
      const courseH = 0.24;
      const dx = (b[0] - a[0]) / len;
      const dz = (b[1] - a[1]) / len;
      const lapProj = 0.015;
      const lapThick = 0.032;
      for (let cy = y0 + 0.14; cy < y1 - 0.12; cy += courseH) {
        const hits = openings
          .filter((op) => cy + lapThick > op.v0 - 0.05 && cy < op.v1 + 0.05)
          .sort((p, q) => p.u0 - q.u0);
        let u = 0.08;
        for (const op of hits) {
          const endU = Math.min(len - 0.08, op.u0 - 0.06);
          if (endU - u > 0.2) {
            const p0: Vec2 = [a[0] + dx * u, a[1] + dz * u];
            const p1: Vec2 = [a[0] + dx * endU, a[1] + dz * endU];
            const p2: Vec2 = [p1[0] + nOut[0] * lapProj, p1[1] + nOut[1] * lapProj];
            const p3: Vec2 = [p0[0] + nOut[0] * lapProj, p0[1] + nOut[1] * lapProj];
            extWallB.addPolygonSlab([p0, p3, p2, p1], cy, cy + lapThick);
          }
          u = Math.max(u, op.u1 + 0.06);
        }
        if (len - 0.08 - u > 0.2) {
          const p0: Vec2 = [a[0] + dx * u, a[1] + dz * u];
          const p1: Vec2 = [a[0] + dx * (len - 0.08), a[1] + dz * (len - 0.08)];
          const p2: Vec2 = [p1[0] + nOut[0] * lapProj, p1[1] + nOut[1] * lapProj];
          const p3: Vec2 = [p0[0] + nOut[0] * lapProj, p0[1] + nOut[1] * lapProj];
          extWallB.addPolygonSlab([p0, p3, p2, p1], cy, cy + lapThick);
        }
      }
    }
  };

  const addRoofSlope = (b: MeshBuilder, p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, dy: number) => {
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
  };

  const addSteepGableRoof = (
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    baseY: number,
    rPitchDeg: number,
    eaveOh: number,
    ridgeAxis: 'x' | 'z',
    opts: {
      extendBack?: number;
      placeGableCrest?: boolean;
      placeAtticWindow?: boolean;
      addRidgeCresting?: boolean;
    } = {}
  ): number => {
    const tanP = Math.tan((rPitchDeg * Math.PI) / 180);
    const rt = 0.14;
    const rakeW = 0.12;
    const extendBack = opts.extendBack ?? 0;

    if (ridgeAxis === 'x') {
      const halfSpan = (z1 - z0) * 0.5;
      const ridgeH = Math.min(4.6, halfSpan * tanP);
      const effTan = ridgeH / Math.max(0.5, halfSpan);
      const zMid = (z0 + z1) * 0.5;
      const peakY = baseY + ridgeH;
      const eaveYDrop = baseY - eaveOh * effTan;
      const rx0 = x0 - eaveOh;
      const rx1 = x1 + eaveOh;
      const rz0 = z0 - eaveOh;
      const rz1 = z1 + eaveOh;

      addRoofSlope(roofB, [rx0, peakY + rt, zMid], [rx0, eaveYDrop + rt, rz1], [rx1, eaveYDrop + rt, rz1], [rx1, peakY + rt, zMid], rt);
      addRoofSlope(roofB, [rx0, eaveYDrop + rt, rz0], [rx0, peakY + rt, zMid], [rx1, peakY + rt, zMid], [rx1, eaveYDrop + rt, rz0], rt);

      // Molded cornice fascia & soffits
      trimB.addBox(rx0, eaveYDrop - 0.05, rz1 - 0.05, rx1, eaveYDrop + 0.22, rz1 + 0.05);
      trimB.addBox(rx0, eaveYDrop - 0.05, rz0 - 0.05, rx1, eaveYDrop + 0.22, rz0 + 0.05);
      trimB.addBox(rx0, eaveYDrop - 0.05, z1 - 0.04, rx1, eaveYDrop + 0.03, rz1);
      trimB.addBox(rx0, eaveYDrop - 0.05, rz0, rx1, eaveYDrop + 0.03, z0 + 0.04);

      for (const gx of [rx0 + rakeW * 0.5, rx1 - rakeW * 0.5]) {
        addRoofSlope(trimB, [gx - rakeW * 0.5, peakY + 0.02, zMid], [gx - rakeW * 0.5, eaveYDrop + 0.02, rz1 + 0.02], [gx + rakeW * 0.5, eaveYDrop + 0.02, rz1 + 0.02], [gx + rakeW * 0.5, peakY + 0.02, zMid], 0.18);
        addRoofSlope(trimB, [gx - rakeW * 0.5, eaveYDrop + 0.02, rz0 - 0.02], [gx - rakeW * 0.5, peakY + 0.02, zMid], [gx + rakeW * 0.5, peakY + 0.02, zMid], [gx + rakeW * 0.5, eaveYDrop + 0.02, rz0 - 0.02], 0.18);
      }

      // Solid steep gable end walls + pent-return horizontal trim belt
      extWallB.addFlatTri([x0, baseY - 0.02, z0], [x0, baseY - 0.02, z1], [x0, peakY + 0.04, zMid]);
      extWallB.addFlatTri([x0 + wallT, baseY - 0.02, z1], [x0 + wallT, baseY - 0.02, z0], [x0 + wallT, peakY + 0.04, zMid]);
      extWallB.addFlatTri([x1, baseY - 0.02, z1], [x1, baseY - 0.02, z0], [x1, peakY + 0.04, zMid]);
      extWallB.addFlatTri([x1 - wallT, baseY - 0.02, z0], [x1 - wallT, baseY - 0.02, z1], [x1 - wallT, peakY + 0.04, zMid]);
      trimB.addBox(x0 - 0.09, baseY - 0.16, z0 - 0.06, x0 + 0.04, baseY + 0.04, z1 + 0.06);
      trimB.addBox(x1 - 0.04, baseY - 0.16, z0 - 0.06, x1 + 0.09, baseY + 0.04, z1 + 0.06);

      // Decorative Victorian side-gable attic arched window!
      if (gableAtticWinAsset && ridgeH >= 2.2) {
        for (const [sx, nx] of [
          [x0 - 0.01, -1],
          [x1 + 0.01, 1],
        ] as const) {
          placeCatalogAsset(gableAtticWinAsset, sx, baseY + 0.55, zMid, nx, 0, {
            floor: 2,
            role: 'gable_attic_window',
          });
          windowCount++;
        }
      }

      // Ridge cap + authentic 1900s Victorian wrought-iron roof ridge cresting!
      roofB.addBox(rx0 - 0.02, peakY + rt - 0.02, zMid - 0.12, rx1 + 0.02, peakY + rt + 0.09, zMid + 0.12);
      if (opts.addRidgeCresting) {
        const crestY0 = peakY + rt + 0.08;
        const crestY1 = crestY0 + 0.34;
        metalB.addBox(x0 + 0.25, crestY1 - 0.03, zMid - 0.02, x1 - 0.25, crestY1 + 0.02, zMid + 0.02);
        metalB.addBox(x0 + 0.25, crestY0 + 0.06, zMid - 0.018, x1 - 0.25, crestY0 + 0.1, zMid + 0.018);
        const spikes = Math.max(8, Math.floor((x1 - x0 - 0.5) / 0.28));
        for (let i = 0; i <= spikes; i++) {
          const sx = x0 + 0.25 + (i / spikes) * (x1 - x0 - 0.5);
          const isEnd = i === 0 || i === spikes;
          const topH = isEnd ? crestY1 + 0.28 : crestY1 + (i % 2 === 0 ? 0.14 : 0.06);
          metalB.addCylinder(sx, zMid, crestY0, topH, isEnd ? 0.026 : 0.014, 0.006, 6);
        }
      }

      return peakY + rt;
    } else {
      // ridgeAxis === 'z' -> Proud steep Queen Anne Front Gable!
      const halfSpan = (x1 - x0) * 0.5;
      const ridgeH = Math.min(3.5, halfSpan * tanP);
      const effTan = ridgeH / Math.max(0.5, halfSpan);
      const xMid = (x0 + x1) * 0.5;
      const peakY = baseY + ridgeH;
      const eaveYDrop = baseY - eaveOh * effTan;
      const rx0 = x0 - eaveOh;
      const rx1 = x1 + eaveOh;
      const rz0 = z0 - extendBack;
      const rz1 = z1 + eaveOh;

      addRoofSlope(roofB, [rx0, eaveYDrop + rt, rz0], [rx0, eaveYDrop + rt, rz1], [xMid, peakY + rt, rz1], [xMid, peakY + rt, rz0], rt);
      addRoofSlope(roofB, [xMid, peakY + rt, rz0], [xMid, peakY + rt, rz1], [rx1, eaveYDrop + rt, rz1], [rx1, eaveYDrop + rt, rz0], rt);

      // Side eaves fascia & soffits
      trimB.addBox(rx0 - 0.04, eaveYDrop - 0.04, rz0, rx0 + 0.04, eaveYDrop + 0.2, rz1);
      trimB.addBox(rx1 - 0.04, eaveYDrop - 0.04, rz0, rx1 + 0.04, eaveYDrop + 0.2, rz1);
      trimB.addBox(rx0, eaveYDrop - 0.04, rz0, x0 + 0.04, eaveYDrop + 0.03, rz1);
      trimB.addBox(x1 - 0.04, eaveYDrop - 0.04, rz0, rx1, eaveYDrop + 0.03, rz1);

      // Sloped front bargeboard rakes + horizontal Queen Anne pent-return cornice ledge!
      const fz0 = rz1 - rakeW;
      const fz1 = rz1 + 0.02;
      addRoofSlope(trimB, [rx0 - 0.02, eaveYDrop + 0.02, fz0], [rx0 - 0.02, eaveYDrop + 0.02, fz1], [xMid, peakY + 0.02, fz1], [xMid, peakY + 0.02, fz0], 0.18);
      addRoofSlope(trimB, [xMid, peakY + 0.02, fz0], [xMid, peakY + 0.02, fz1], [rx1 + 0.02, eaveYDrop + 0.02, fz1], [rx1 + 0.02, eaveYDrop + 0.02, fz0], 0.18);
      // Molded horizontal pent-return cornice across bottom of front gable triangle!
      trimB.addBox(x0 - 0.12, baseY - 0.16, z1 - 0.04, x1 + 0.12, baseY + 0.05, z1 + 0.22);

      // Solid front gable triangle wall at z1
      extWallB.addFlatTri([x0, baseY - 0.02, z1], [x1, baseY - 0.02, z1], [xMid, peakY + 0.04, z1]);
      extWallB.addFlatTri([x1, baseY - 0.02, z1 - wallT], [x0, baseY - 0.02, z1 - wallT], [xMid, peakY + 0.04, z1 - wallT]);

      // Subtle staggered fish-scale shingle relief bands across front gable face!
      for (let sy = baseY + 0.22; sy < peakY - 0.35; sy += 0.26) {
        const frac = 1 - (sy - baseY) / Math.max(0.2, ridgeH);
        const hw = Math.max(0.2, halfSpan * frac - 0.14);
        extWallB.addBox(xMid - hw, sy, z1, xMid + hw, sy + 0.045, z1 + 0.024);
      }

      // Arched Victorian Attic Gable Window in lower-center of gable triangle!
      if (opts.placeAtticWindow && gableAtticWinAsset && ridgeH >= 1.8) {
        const awH = Math.min(ridgeH * 0.46, 1.16, gableAtticWinAsset.bounds.height);
        const awScale = awH / gableAtticWinAsset.bounds.height;
        placeCatalogAsset(
          gableAtticWinAsset,
          xMid,
          baseY + 0.08,
          z1 + 0.01,
          0,
          1,
          { floor: 2, role: 'gable_attic_window' },
          awScale,
          awScale,
          1
        );
        windowCount++;
      }

      // Iconic Victorian Jigsaw Sunburst Gingerbread Gable Peak Crest tucked right under the apex!
      if (opts.placeGableCrest && gableCrestAsset && ridgeH >= 1.2) {
        const crestH = Math.min(ridgeH * 0.36, 0.96, gableCrestAsset.bounds.height);
        const scale = crestH / gableCrestAsset.bounds.height;
        placeCatalogAsset(
          gableCrestAsset,
          xMid,
          peakY - crestH - 0.04,
          z1 + eaveOh * 0.58,
          0,
          1,
          { floor: 2, role: 'gingerbread_gable_crest' },
          scale,
          scale,
          1
        );
      }

      roofB.addBox(xMid - 0.12, peakY + rt - 0.02, rz0, xMid + 0.12, peakY + rt + 0.08, rz1 + 0.02);
      return peakY + rt;
    }
  };

  // =========================================================================
  // 4. MAIN 2-STORY BODY: TALL FOUNDATION, FLOOR SLABS, EXTERIOR WALLS & ROOF
  // =========================================================================
  const mainRing: Vec2[] = [
    [mainX0, mainZ1],
    [mainX1, mainZ1],
    [mainX1, mainZ0],
    [mainX0, mainZ0],
  ];

  // Tall raised stone/brick Victorian basement foundation + water-table belt cap
  baseWallB.addPolygonSlab(mainRing, 0, foundationH);
  trimB.addBox(mainX0 - 0.06, foundationH - 0.08, mainZ0 - 0.06, mainX1 + 0.06, foundationH + 0.04, mainZ1 + 0.06);

  // Structural floor slabs & ceilings (8cm clearance invariant!)
  for (let f = 0; f < 2; f++) {
    const fY = f === 0 ? f0Y0 : f1Y0;
    const fH = f === 0 ? floor0H : floor1H;
    const fTop = fY + fH;
    const insetRing: Vec2[] = [
      [mainX0 + 0.05, mainZ1 - 0.05],
      [mainX1 - 0.05, mainZ1 - 0.05],
      [mainX1 - 0.05, mainZ0 + 0.05],
      [mainX0 + 0.05, mainZ0 + 0.05],
    ];
    floorSlabB.addPolygonSlab(insetRing, fY, fY + 0.18);
    ceilingB.addPolygonSlab(insetRing, fTop - 0.18, fTop - 0.08);
  }

  // Horizontal decorative Painted-Lady belt molding between 1st & 2nd stories
  trimB.addBox(mainX0 - 0.05, f0Y1 - 0.1, mainZ0 - 0.05, mainX1 + 0.05, f0Y1 + 0.06, mainZ1 + 0.05);

  // --- A. Main Front Entry Wall Segment (between front gable wing & corner turret!) ---
  const frontSegX0 = turretOnRight ? wingX1 : mainX0;
  const frontSegX1 = turretOnRight ? mainX1 : wingX0;
  const frontSegLen = frontSegX1 - frontSegX0;
  const doorW = Math.min(1.52, Math.max(1.36, frontDoorAsset?.bounds.width ?? 1.45));
  const doorH = Math.min(2.46, Math.max(2.28, frontDoorAsset?.bounds.height ?? 2.42));

  {
    const a: Vec2 = [frontSegX0, mainZ1];
    const b: Vec2 = [frontSegX1, mainZ1];
    const doorU = Math.max(doorW * 0.5 + 0.25, Math.min(frontSegLen - doorW * 0.5 - 0.25, entryCenterX - frontSegX0));
    const ops0: WallOpeningRect[] = [{ u0: doorU - doorW * 0.5, u1: doorU + doorW * 0.5, v0: f0Y0, v1: f0Y0 + doorH }];
    if (frontDoorAsset) {
      placeCatalogAsset(
        frontDoorAsset,
        frontSegX0 + doorU,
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
    addGlassRect(a, b, doorU - doorW * 0.42, doorU + doorW * 0.42, f0Y0 + 0.65, f0Y0 + doorH - 0.1, wallT * 0.55);
    if (sconceAsset) {
      for (const sx of [doorU - doorW * 0.5 - 0.24, doorU + doorW * 0.5 + 0.24]) {
        if (sx > 0.18 && sx < frontSegLen - 0.18) {
          placeCatalogAsset(sconceAsset, frontSegX0 + sx, f0Y0 + 1.65, mainZ1 + 0.01, 0, 1, { floor: 0, role: 'sconce' });
        }
      }
    }
    buildVictorianWall(a, b, f0Y0, f0Y1, ops0, true);

    // 2nd Floor over Entry Bay: tall Victorian sash centered above the entry door!
    const ops1: WallOpeningRect[] = [];
    if (tallWinAsset) {
      const ww = tallWinAsset.bounds.width;
      const wh = Math.min(floor1H - 0.82, tallWinAsset.bounds.height);
      const sill1 = f1Y0 + 0.58;
      ops1.push({ u0: doorU - ww * 0.5, u1: doorU + ww * 0.5, v0: sill1, v1: sill1 + wh });
      placeCatalogAsset(tallWinAsset, frontSegX0 + doorU, sill1, mainZ1, 0, 1, { floor: 1, role: 'window' });
      addGlassRect(a, b, doorU - ww * 0.44, doorU + ww * 0.44, sill1 + 0.05, sill1 + wh - 0.05, wallT * 0.52);
      windowCount++;
    }
    buildVictorianWall(a, b, f1Y0, f1Y1, ops1, true);
  }

  // --- B. Main Rear Wall (-Z at mainZ0, with centered Rear Deck Door whenever sf.rearDeck is enabled!) ---
  {
    const a: Vec2 = [mainX1, mainZ0];
    const b: Vec2 = [mainX0, mainZ0];
    const ops0: WallOpeningRect[] = [];
    const ops1: WallOpeningRect[] = [];
    if (sf.rearDeck && frontDoorAsset) {
      const rDoorW = Math.min(1.42, frontDoorAsset.bounds.width);
      const rDoorH = Math.min(floor0H - 0.5, frontDoorAsset.bounds.height);
      const doorU = mainW * 0.5;
      ops0.push({ u0: doorU - rDoorW * 0.5, u1: doorU + rDoorW * 0.5, v0: f0Y0, v1: f0Y0 + rDoorH });
      placeCatalogAsset(
        frontDoorAsset,
        0,
        f0Y0,
        mainZ0,
        0,
        -1,
        { floor: 0, role: 'rear_deck_door' },
        rDoorW / frontDoorAsset.bounds.width,
        rDoorH / frontDoorAsset.bounds.height,
        1
      );
      addGlassRect(a, b, doorU - rDoorW * 0.42, doorU + rDoorW * 0.42, f0Y0 + 0.65, f0Y0 + rDoorH - 0.1, wallT * 0.55);
      if (sconceAsset) {
        placeCatalogAsset(sconceAsset, rDoorW * 0.5 + 0.24, f0Y0 + 1.65, mainZ0 - 0.01, 0, -1, { floor: 0, role: 'sconce' });
      }
    }
    if (tallWinAsset) {
      const ww = tallWinAsset.bounds.width;
      const wh0 = Math.min(floor0H - 0.9, tallWinAsset.bounds.height);
      const wh1 = Math.min(floor1H - 0.82, tallWinAsset.bounds.height);
      const fracs0 = sf.rearDeck && frontDoorAsset ? [0.2, 0.8] : [0.2, 0.5, 0.8];
      for (const frac of fracs0) {
        const cxU = mainW * frac;
        ops0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.68, v1: f0Y0 + 0.68 + wh0 });
        placeCatalogAsset(tallWinAsset, mainX1 - cxU, f0Y0 + 0.68, mainZ0, 0, -1, { floor: 0, role: 'window' });
        addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f0Y0 + 0.72, f0Y0 + 0.64 + wh0, wallT * 0.52);
        windowCount++;
      }
      for (const frac of [0.2, 0.5, 0.8]) {
        const cxU = mainW * frac;
        ops1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.58, v1: f1Y0 + 0.58 + wh1 });
        placeCatalogAsset(tallWinAsset, mainX1 - cxU, f1Y0 + 0.58, mainZ0, 0, -1, { floor: 1, role: 'window' });
        addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f1Y0 + 0.62, f1Y0 + 0.54 + wh1, wallT * 0.52);
        windowCount++;
      }
    }
    buildVictorianWall(a, b, f0Y0, f0Y1, ops0, true);
    buildVictorianWall(a, b, f1Y0, f1Y1, ops1, true);
  }

  // --- C. Main Left & Right Side Walls ---
  for (const isRight of [false, true]) {
    const sx = isRight ? mainX1 : mainX0;
    const a: Vec2 = isRight ? [sx, mainZ1] : [sx, mainZ0];
    const b: Vec2 = isRight ? [sx, mainZ0] : [sx, mainZ1];
    const isTurretSide = isRight === turretOnRight;
    const ops0: WallOpeningRect[] = [];
    const ops1: WallOpeningRect[] = [];

    if (tallWinAsset) {
      const ww = tallWinAsset.bounds.width;
      const wh0 = Math.min(floor0H - 0.9, tallWinAsset.bounds.height);
      const wh1 = Math.min(floor1H - 0.82, tallWinAsset.bounds.height);
      // Avoid placing windows where the octagonal corner turret meets the front corner!
      const fracs = isTurretSide ? [0.62, 0.84] : [0.24, 0.76];
      for (const frac of fracs) {
        const uFromFront = mainD * frac;
        const cxU = isRight ? uFromFront : mainD - uFromFront;
        const cz = mainZ1 - uFromFront;
        ops0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.68, v1: f0Y0 + 0.68 + wh0 });
        placeCatalogAsset(tallWinAsset, sx, f0Y0 + 0.68, cz, isRight ? 1 : -1, 0, { floor: 0, role: 'window' });
        addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f0Y0 + 0.72, f0Y0 + 0.64 + wh0, wallT * 0.52);

        ops1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.58, v1: f1Y0 + 0.58 + wh1 });
        placeCatalogAsset(tallWinAsset, sx, f1Y0 + 0.58, cz, isRight ? 1 : -1, 0, { floor: 1, role: 'window' });
        addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f1Y0 + 0.62, f1Y0 + 0.54 + wh1, wallT * 0.52);
        windowCount += 2;
      }
    }
    buildVictorianWall(a, b, f0Y0, f0Y1, ops0, true);
    buildVictorianWall(a, b, f1Y0, f1Y1, ops1, true);
  }

  // Vertical corner trim boards on rear & exposed corners
  for (const [cx, cz] of [
    [mainX0, mainZ0],
    [mainX1, mainZ0],
  ]) {
    trimB.addBeveledBox(cx, (f0Y0 + mainEaveY) * 0.5, cz, 0.16, mainEaveY - f0Y0, 0.16, 0.015);
  }

  // Steep Main Side-Gable Roof with Wrought-Iron Roof Cresting!
  const mainPeakY = addSteepGableRoof(mainX0, mainX1, mainZ0, mainZ1, mainEaveY, pitchDeg, overhang, 'x', {
    addRidgeCresting: true,
  });

  // Tall Corbeled Victorian Brick Chimney on the non-turret gable side!
  const chimSideX = turretOnRight ? mainX0 : mainX1;
  const chimDir = turretOnRight ? -1 : 1;
  const chimZ = (mainZ0 + mainZ1) * 0.5;
  const chimTopY = mainPeakY + 0.95;
  const cx0 = chimDir < 0 ? chimSideX - 0.68 : chimSideX - 0.04;
  const cx1 = chimDir < 0 ? chimSideX + 0.04 : chimSideX + 0.68;
  baseWallB.addBox(cx0, 0, chimZ - 0.72, cx1, f0Y1 + 0.4, chimZ + 0.72);
  baseWallB.addBox(
    chimDir < 0 ? chimSideX - 0.56 : chimSideX - 0.04,
    f0Y1 + 0.4,
    chimZ - 0.54,
    chimDir < 0 ? chimSideX + 0.04 : chimSideX + 0.56,
    chimTopY,
    chimZ + 0.54
  );
  // Multi-tiered corbeled Victorian brick chimney crown + clay flue pots!
  baseWallB.addBeveledBox((cx0 + cx1) * 0.5, chimTopY + 0.08, chimZ, 0.74, 0.16, 1.24, 0.018);
  baseWallB.addBeveledBox((cx0 + cx1) * 0.5, chimTopY + 0.22, chimZ, 0.84, 0.14, 1.34, 0.018);
  trimB.addBeveledBox((cx0 + cx1) * 0.5, chimTopY + 0.34, chimZ, 0.88, 0.1, 1.38, 0.016);
  for (const dz of [-0.32, 0, 0.32]) {
    metalB.addCylinder((cx0 + cx1) * 0.5, chimZ + dz, chimTopY + 0.38, chimTopY + 0.74, 0.095, 0.08, 10);
  }

  // =========================================================================
  // 5. PROJECTING 2-STORY QUEEN ANNE FRONT GABLE WING (GINGERBREAD + ATTIC!)
  // =========================================================================
  {
    const wRing: Vec2[] = [
      [wingX0, wingZ1],
      [wingX1, wingZ1],
      [wingX1, mainZ1 - 0.2],
      [wingX0, mainZ1 - 0.2],
    ];
    baseWallB.addPolygonSlab(wRing, 0, foundationH);
    trimB.addBox(wingX0 - 0.06, foundationH - 0.08, mainZ1 - 0.1, wingX1 + 0.06, foundationH + 0.04, wingZ1 + 0.06);
    floorSlabB.addPolygonSlab(wRing, f0Y0, f0Y0 + 0.18);
    floorSlabB.addPolygonSlab(wRing, f1Y0, f1Y0 + 0.18);
    trimB.addBox(wingX0 - 0.05, f0Y1 - 0.1, mainZ1 - 0.1, wingX1 + 0.05, f0Y1 + 0.06, wingZ1 + 0.05);

    const wa: Vec2 = [wingX0, wingZ1];
    const wb: Vec2 = [wingX1, wingZ1];

    // 1st Floor: Wide Victorian Parlor Twin Transom Window!
    const wOps0: WallOpeningRect[] = [];
    const w0Asset = parlorWinAsset ?? tallWinAsset;
    if (w0Asset) {
      const ww = Math.min(wingW - 0.9, w0Asset.bounds.width);
      const wh = Math.min(floor0H - 0.9, w0Asset.bounds.height);
      const cxU = wingW * 0.5;
      wOps0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.66, v1: f0Y0 + 0.66 + wh });
      placeCatalogAsset(
        w0Asset,
        wingX0 + cxU,
        f0Y0 + 0.66,
        wingZ1,
        0,
        1,
        { floor: 0, role: 'parlor_window' },
        ww / w0Asset.bounds.width,
        wh / w0Asset.bounds.height,
        1
      );
      addGlassRect(wa, wb, cxU - ww * 0.45, cxU + ww * 0.45, f0Y0 + 0.7, f0Y0 + 0.62 + wh, wallT * 0.52);
      if (curtainsAsset) {
        placeCatalogAsset(
          curtainsAsset,
          wingX0 + cxU,
          f0Y0 + 0.66,
          wingZ1 - wallT - 0.05,
          0,
          1,
          { floor: 0, role: 'interior_curtains' },
          (ww * 0.92) / curtainsAsset.bounds.width,
          (wh * 0.9) / curtainsAsset.bounds.height,
          1
        );
      }
      windowCount++;
    }
    buildVictorianWall(wa, wb, f0Y0, f0Y1, wOps0, true);

    // 2nd Floor: Symmetrical pair of tall Victorian windows!
    const wOps1: WallOpeningRect[] = [];
    if (tallWinAsset) {
      const ww = tallWinAsset.bounds.width;
      const wh = Math.min(floor1H - 0.82, tallWinAsset.bounds.height);
      for (const frac of [0.28, 0.72]) {
        const cxU = wingW * frac;
        wOps1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.58, v1: f1Y0 + 0.58 + wh });
        placeCatalogAsset(tallWinAsset, wingX0 + cxU, f1Y0 + 0.58, wingZ1, 0, 1, { floor: 1, role: 'window' });
        addGlassRect(wa, wb, cxU - ww * 0.44, cxU + ww * 0.44, f1Y0 + 0.62, f1Y0 + 0.54 + wh, wallT * 0.52);
        windowCount++;
      }
    }
    buildVictorianWall(wa, wb, f1Y0, f1Y1, wOps1, true);

    // Wing side cheeks + corner trim boards
    buildVictorianWall([wingX0, mainZ1 - 0.15], [wingX0, wingZ1], f0Y0, mainEaveY, [], true);
    buildVictorianWall([wingX1, wingZ1], [wingX1, mainZ1 - 0.15], f0Y0, mainEaveY, [], true);
    trimB.addBeveledBox(wingX0, (f0Y0 + mainEaveY) * 0.5, wingZ1, 0.16, mainEaveY - f0Y0, 0.16, 0.015);
    trimB.addBeveledBox(wingX1, (f0Y0 + mainEaveY) * 0.5, wingZ1, 0.16, mainEaveY - f0Y0, 0.16, 0.015);

    // Steep Queen Anne Front Gable Roof + Arched Attic Window + Sunburst Gingerbread Peak Crest!
    // Compute exact roof-valley intersection depth so the cross-gable ridge dies flush into the main roof slope!
    const mainHalfD = (mainZ1 - mainZ0) * 0.5;
    const mainEffTan = Math.min(4.6, mainHalfD * Math.tan((pitchDeg * Math.PI) / 180)) / Math.max(0.5, mainHalfD);
    const wingRidgeH = Math.min(3.5, (wingW * 0.5) * Math.tan(((pitchDeg + 1) * Math.PI) / 180));
    const exactExtendBack = Math.min(mainHalfD - 0.15, Math.max(0.4, wingRidgeH / Math.max(0.35, mainEffTan)));
    addSteepGableRoof(wingX0, wingX1, mainZ1, wingZ1, mainEaveY, pitchDeg + 1, overhang * 0.9, 'z', {
      extendBack: exactExtendBack,
      placeAtticWindow: true,
      placeGableCrest: true,
    });
  }

  // =========================================================================
  // 6. ICONIC OCTAGONAL CORNER TURRET TOWER + CONICAL WITCH-HAT SPIRE + FINIAL!
  // =========================================================================
  {
    const octPts: Vec2[] = [];
    // CCW from +Y looking down (signedAreaXZ < 0): angle steps clockwise in (X, Z) so edge normal points outward!
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 + Math.PI / 8;
      // Positive cos/sin gives CCW in XZ when stepping +ang? Let's check:
      // a=(cos(0), sin(0))=(1,0), b=(cos(pi/4), sin(pi/4))=(0.7, 0.7):
      // edgeOutwardNormalXZ(a,b) = (-dz, dx) = (-0.7, -0.3) -> inward! So step -ang for outward!
      const theta = -ang;
      octPts.push([turretCx + Math.cos(theta) * turretR, turretCz + Math.sin(theta) * turretR]);
    }

    // Raised stone/brick octagonal foundation + structural floors + ceilings
    baseWallB.addPolygonSlab(octPts, 0, foundationH);
    const octTrimPts: Vec2[] = octPts.map(([px, pz]) => [
      turretCx + (px - turretCx) * 1.045,
      turretCz + (pz - turretCz) * 1.045,
    ]);
    trimB.addPolygonSlab(octTrimPts, foundationH - 0.08, foundationH + 0.04);
    trimB.addPolygonSlab(octTrimPts, f0Y1 - 0.1, f0Y1 + 0.07);
    trimB.addPolygonSlab(octTrimPts, turretEaveY - 0.24, turretEaveY + 0.02);

    floorSlabB.addPolygonSlab(octPts, f0Y0, f0Y0 + 0.18);
    floorSlabB.addPolygonSlab(octPts, f1Y0, f1Y0 + 0.18);
    ceilingB.addPolygonSlab(octPts, f0Y1 - 0.18, f0Y1 - 0.08);
    ceilingB.addPolygonSlab(octPts, turretEaveY - 0.2, turretEaveY - 0.1);

    // Build all 8 octagonal facets with tall narrow turret windows on the exterior front/corner/side faces!
    for (let i = 0; i < 8; i++) {
      const a = octPts[i];
      const b = octPts[(i + 1) % 8];
      const nOut = edgeOutwardNormalXZ(a, b);
      const fLen = edgeLength2D(a, b);
      const midX = (a[0] + b[0]) * 0.5;
      const midZ = (a[1] + b[1]) * 0.5;

      // Determine if this facet faces outward into the street/side yard (not buried inside main house!)
      const facesOutward =
        nOut[1] > 0.25 || (turretOnRight ? nOut[0] > 0.25 : nOut[0] < -0.25);

      const tOps0: WallOpeningRect[] = [];
      const tOps1: WallOpeningRect[] = [];

      if (facesOutward && turretWinAsset) {
        const ww = Math.min(fLen - 0.34, turretWinAsset.bounds.width);
        const wh0 = Math.min(floor0H - 0.9, turretWinAsset.bounds.height);
        const wh1 = Math.min(turretEaveY - f1Y0 - 0.95, turretWinAsset.bounds.height);
        const cxU = fLen * 0.5;

        tOps0.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f0Y0 + 0.66, v1: f0Y0 + 0.66 + wh0 });
        placeCatalogAsset(
          turretWinAsset,
          midX,
          f0Y0 + 0.66,
          midZ,
          nOut[0],
          nOut[1],
          { floor: 0, role: 'turret_window' },
          ww / turretWinAsset.bounds.width,
          wh0 / turretWinAsset.bounds.height,
          1
        );
        addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f0Y0 + 0.7, f0Y0 + 0.62 + wh0, wallT * 0.5);

        tOps1.push({ u0: cxU - ww * 0.5, u1: cxU + ww * 0.5, v0: f1Y0 + 0.62, v1: f1Y0 + 0.62 + wh1 });
        placeCatalogAsset(
          turretWinAsset,
          midX,
          f1Y0 + 0.62,
          midZ,
          nOut[0],
          nOut[1],
          { floor: 1, role: 'turret_window' },
          ww / turretWinAsset.bounds.width,
          wh1 / turretWinAsset.bounds.height,
          1
        );
        addGlassRect(a, b, cxU - ww * 0.44, cxU + ww * 0.44, f1Y0 + 0.66, f1Y0 + 0.58 + wh1, wallT * 0.5);
        windowCount += 2;
      }

      buildVictorianWall(a, b, f0Y0, f0Y1, tOps0, facesOutward);
      buildVictorianWall(a, b, f1Y0, turretEaveY, tOps1, facesOutward);

      // Vertical corner bead strip on each octagon vertex + dentil corbel blocks beneath turret eaves!
      trimB.addCylinder(a[0], a[1], f0Y0, turretEaveY, 0.055, 0.055, 8);
      for (const df of [0.22, 0.5, 0.78]) {
        const dx = a[0] + (b[0] - a[0]) * df + nOut[0] * 0.14;
        const dz = a[1] + (b[1] - a[1]) * df + nOut[1] * 0.14;
        trimB.addBeveledBox(dx, turretEaveY - 0.16, dz, 0.11, 0.22, 0.11, 0.01);
      }
    }

    // Steep 8-Sided Conical "Witch-Hat" Spire Roof + Standing-Seam Hip Ribs + Copper Finial!
    const spireOh = 0.42;
    const spireR = turretR + spireOh;
    const spireH = 3.95;
    const spireBaseY = turretEaveY - 0.1;
    const spirePeakY = spireBaseY + spireH;
    const spireRing: Vec2[] = [];
    for (let i = 0; i < 8; i++) {
      const theta = -((i * Math.PI) / 4 + Math.PI / 8);
      spireRing.push([turretCx + Math.cos(theta) * spireR, turretCz + Math.sin(theta) * spireR]);
    }
    // Boxed octagonal eaves soffit & fascia ring
    trimB.addPolygonSlab(spireRing, spireBaseY - 0.08, spireBaseY + 0.12);

    const apex: Vec3 = [turretCx, spirePeakY, turretCz];
    for (let i = 0; i < 8; i++) {
      const pA = spireRing[i];
      const pB = spireRing[(i + 1) % 8];
      // Outer faceted roof triangle (CCW from outside -> outward & upward normal)
      roofB.addFlatTri([pA[0], spireBaseY + 0.12, pA[1]], [pB[0], spireBaseY + 0.12, pB[1]], apex);

      // Sleek continuous sloped verdigris-copper standing-seam hip rib running smoothly from eave to finial!
      const rx = pA[0] - turretCx;
      const rz = pA[1] - turretCz;
      const rLen = Math.hypot(rx, rz) || 1;
      const ux = rx / rLen;
      const uz = rz / rLen;
      // Tangent perpendicular to radial direction in XZ
      const tx = -uz;
      const tz = ux;
      const hw = 0.032; // half-width of hip rib
      const hOut = 0.045; // proud height above spire hip seam
      const yBase = spireBaseY + 0.11;
      const bL: Vec3 = [pA[0] - tx * hw, yBase, pA[1] - tz * hw];
      const bR: Vec3 = [pA[0] + tx * hw, yBase, pA[1] + tz * hw];
      const bTop: Vec3 = [pA[0] + ux * hOut, yBase + hOut * 0.8, pA[1] + uz * hOut];
      const tL: Vec3 = [turretCx - tx * (hw * 0.4), spirePeakY + 0.01, turretCz - tz * (hw * 0.4)];
      const tR: Vec3 = [turretCx + tx * (hw * 0.4), spirePeakY + 0.01, turretCz + tz * (hw * 0.4)];
      const tTop: Vec3 = [turretCx + ux * (hOut * 0.4), spirePeakY + 0.04, turretCz + uz * (hOut * 0.4)];
      // Two crisp outward-wound sloped faces forming a raised V-ridge copper seam along the hip
      metalB.addQuad(bTop, bL, tL, tTop);
      metalB.addQuad(bR, bTop, tTop, tR);
    }

    // Crown the witch-hat spire apex with our sculpted Victorian copper finial!
    if (turretFinialAsset) {
      placeCatalogAsset(turretFinialAsset, turretCx, spirePeakY - 0.12, turretCz, 0, 1, {
        floor: 2,
        role: 'turret_finial',
      });
    } else {
      metalB.addCylinder(turretCx, turretCz, spirePeakY - 0.1, spirePeakY + 1.25, 0.05, 0.012, 10);
    }
  }

  // =========================================================================
  // 7. WIDE WRAPAROUND VICTORIAN FRONT PORCH (TURNED SPINDLES + GINGERBREAD!)
  // =========================================================================
  const porchD = 2.25;
  const porchWrapW = 1.95; // Side wrap depth along the turret's outer side!
  const pz0 = mainZ1 - 0.05;
  const pz1 = mainZ1 + porchD;

  // Front porch spans from the inner edge of the front gable wing past the corner turret!
  const px0 = turretOnRight ? wingX1 - 0.06 : mainX0 - porchWrapW;
  const px1 = turretOnRight ? mainX1 + porchWrapW : wingX0 + 0.06;

  // Main front porch platform + side wrap wing extending back along the turret side!
  const sideWrapZ0 = mainZ1 - 3.6;
  const swX0 = turretOnRight ? mainX1 - 0.05 : mainX0 - porchWrapW;
  const swX1 = turretOnRight ? mainX1 + porchWrapW : mainX0 + 0.05;

  // Porch masonry/lattice skirt & concrete/wood porch deck at foundationH
  baseWallB.addBox(px0 + 0.06, 0, pz0, px1 - 0.06, foundationH - 0.12, pz1 - 0.06);
  balcSlabB.addBox(px0 - 0.04, foundationH - 0.14, pz0, px1 + 0.04, foundationH + 0.02, pz1 + 0.04);
  baseWallB.addBox(swX0 + 0.06, 0, sideWrapZ0 + 0.06, swX1 - 0.06, foundationH - 0.12, pz0);
  balcSlabB.addBox(swX0 - 0.04, foundationH - 0.14, sideWrapZ0 - 0.04, swX1 + 0.04, foundationH + 0.02, pz0 + 0.04);

  // Grand 5-step Victorian front entry stairs centered on entry door, flanked by ball-finial newel posts!
  const stepW = 2.05;
  const stepCount = 5;
  const stepH = (foundationH + 0.02) / stepCount;
  const stepRun = 0.32;
  for (let st = 0; st < stepCount; st++) {
    balcSlabB.addBox(
      entryCenterX - stepW * 0.5,
      st * stepH,
      pz1,
      entryCenterX + stepW * 0.5,
      (st + 1) * stepH,
      pz1 + 0.04 + (stepCount - st) * stepRun
    );
  }
  const porchFrontZ = pz1 + 0.04 + stepCount * stepRun;
  // Flanking stair newel posts with turned ball finials at foot of steps!
  for (const nx of [entryCenterX - stepW * 0.5 - 0.08, entryCenterX + stepW * 0.5 + 0.08]) {
    trimB.addBeveledBox(nx, 0.52, porchFrontZ - 0.08, 0.18, 1.04, 0.18, 0.015);
    trimB.addCylinder(nx, porchFrontZ - 0.08, 1.04, 1.18, 0.085, 0.075, 10);
  }

  // Porch beam elevation & turned gingerbread porch columns!
  const beamBotY = f0Y1 - 0.28;
  const beamTopY = f0Y1 - 0.06;
  const colY0 = foundationH + 0.02;
  const colH = beamBotY - colY0;

  // Front column X positions: ends + flanking the grand entry steps + turret corner post!
  const frontColXs: number[] = [px0 + 0.16, px1 - 0.16];
  const stColL = entryCenterX - stepW * 0.5 - 0.1;
  const stColR = entryCenterX + stepW * 0.5 + 0.1;
  if (stColL - frontColXs[0] > 0.65) frontColXs.push(stColL);
  if (frontColXs[1] - stColR > 0.65) frontColXs.push(stColR);
  // Add intermediate post if span beside turret is wide
  frontColXs.sort((u, v) => u - v);
  for (let i = 0; i < frontColXs.length - 1; i++) {
    const gap = frontColXs[i + 1] - frontColXs[i];
    const mid = (frontColXs[i] + frontColXs[i + 1]) * 0.5;
    if (gap > 3.1 && Math.abs(mid - entryCenterX) > stepW * 0.55) {
      frontColXs.push(mid);
    }
  }
  frontColXs.sort((u, v) => u - v);

  const placePorchPost = (px: number, pz: number) => {
    if (porchColAsset) {
      placeCatalogAsset(
        porchColAsset,
        px,
        colY0,
        pz,
        0,
        1,
        { floor: 0, role: 'porch_column' },
        1,
        colH / porchColAsset.bounds.height,
        1
      );
    } else {
      trimB.addBox(px - 0.12, colY0, pz - 0.12, px + 0.12, colY0 + 0.72, pz + 0.12);
      trimB.addCylinder(px, pz, colY0 + 0.72, beamBotY, 0.09, 0.075, 12);
    }
  };

  for (const cx of frontColXs) placePorchPost(cx, pz1 - 0.16);
  // Side-wrap porch posts along turret outer side
  const sideOuterX = turretOnRight ? px1 - 0.16 : px0 + 0.16;
  const sideColZs = [pz1 - 0.16, (pz1 + sideWrapZ0) * 0.5, sideWrapZ0 + 0.16];
  for (let i = 1; i < sideColZs.length; i++) placePorchPost(sideOuterX, sideColZs[i]);

  // Porch header entablature beams
  trimB.addBox(px0 - 0.04, beamBotY, pz1 - 0.3, px1 + 0.04, beamTopY, pz1 - 0.02);
  trimB.addBox(sideOuterX - 0.14, beamBotY, sideWrapZ0 - 0.04, sideOuterX + 0.14, beamTopY, pz1 - 0.02);
  trimB.addBox(swX0, beamBotY, sideWrapZ0 - 0.04, swX1, beamTopY, sideWrapZ0 + 0.22);

  // Iconic Victorian Turned Spindle Frieze Valence + Spindle Porch Railings!
  const addVictorianBalustradeAndFrieze = (ax: number, az: number, bx: number, bz: number, skipRail = false) => {
    const span = Math.hypot(bx - ax, bz - az);
    if (span < 0.35) return;
    const isX = Math.abs(bx - ax) >= Math.abs(bz - az);
    const minX = Math.min(ax, bx);
    const maxX = Math.max(ax, bx);
    const minZ = Math.min(az, bz);
    const maxZ = Math.max(az, bz);

    // 1. Delicate Queen Anne Spindle Frieze Valence tucked directly under the porch beam!
    const frTopY = beamBotY;
    const frBotY = beamBotY - 0.34;
    if (isX) {
      trimB.addBox(minX, frBotY, az - 0.03, maxX, frBotY + 0.045, az + 0.03);
      const count = Math.max(3, Math.floor(span / 0.14));
      for (let k = 1; k < count; k++) {
        const sx = minX + (k / count) * span;
        trimB.addCylinder(sx, az, frBotY + 0.04, frTopY, 0.015, 0.015, 6);
      }
    } else {
      trimB.addBox(ax - 0.03, frBotY, minZ, ax + 0.03, frBotY + 0.045, maxZ);
      const count = Math.max(3, Math.floor(span / 0.14));
      for (let k = 1; k < count; k++) {
        const sz = minZ + (k / count) * span;
        trimB.addCylinder(ax, sz, frBotY + 0.04, frTopY, 0.015, 0.015, 6);
      }
    }

    if (skipRail) return;
    // 2. Lower Turned Spindle Porch Railing
    const rBot = colY0 + 0.12;
    const rTop = colY0 + 0.9;
    if (isX) {
      trimB.addBox(minX, rTop - 0.045, az - 0.045, maxX, rTop + 0.025, az + 0.045);
      trimB.addBox(minX, rBot, az - 0.035, maxX, rBot + 0.045, az + 0.035);
      const count = Math.max(3, Math.floor(span / 0.14));
      for (let k = 1; k < count; k++) {
        const sx = minX + (k / count) * span;
        trimB.addCylinder(sx, az, rBot + 0.04, rTop - 0.04, 0.019, 0.016, 6);
      }
    } else {
      trimB.addBox(ax - 0.045, rTop - 0.045, minZ, ax + 0.045, rTop + 0.025, maxZ);
      trimB.addBox(ax - 0.035, rBot, minZ, ax + 0.035, rBot + 0.045, maxZ);
      const count = Math.max(3, Math.floor(span / 0.14));
      for (let k = 1; k < count; k++) {
        const sz = minZ + (k / count) * span;
        trimB.addCylinder(ax, sz, rBot + 0.04, rTop - 0.04, 0.019, 0.016, 6);
      }
    }
  };

  for (let i = 0; i < frontColXs.length - 1; i++) {
    const mid = (frontColXs[i] + frontColXs[i + 1]) * 0.5;
    const isStairGap = Math.abs(mid - entryCenterX) < stepW * 0.45;
    addVictorianBalustradeAndFrieze(frontColXs[i] + 0.12, pz1 - 0.16, frontColXs[i + 1] - 0.12, pz1 - 0.16, isStairGap);
  }
  for (let i = 0; i < sideColZs.length - 1; i++) {
    addVictorianBalustradeAndFrieze(sideOuterX, sideColZs[i] - 0.12, sideOuterX, sideColZs[i + 1] + 0.12, false);
  }
  // Back end rail of side-wrap porch
  addVictorianBalustradeAndFrieze(swX0 + 0.16, sideWrapZ0 + 0.16, swX1 - 0.16, sideWrapZ0 + 0.16, false);

  // Wraparound Porch Roof (Mitered 45° Hipped Corner!) + Miniature Pedimented Entry Gable
  {
    const pOh = 0.28;
    const porchRise = 0.64;
    const rt = 0.12;
    const rfY = beamTopY;
    const rbY = beamTopY + porchRise;
    const frx0 = px0 - pOh;
    const frx1 = px1 + pOh;
    const frz1 = pz1 + pOh;
    const sBackZ = sideWrapZ0 - pOh;
    const sInnerX = turretOnRight ? mainX1 - 0.05 : mainX0 + 0.05;

    if (turretOnRight) {
      // Front mitered trapezoid slope meeting the 45° corner hip at (sInnerX, mainZ1) -> (frx1, frz1)
      addRoofSlope(
        roofB,
        [frx0, rbY + rt, mainZ1 - 0.05],
        [frx0, rfY + rt, frz1],
        [frx1, rfY + rt, frz1],
        [sInnerX, rbY + rt, mainZ1 - 0.05],
        rt
      );
      // Side-wrap mitered trapezoid slope sharing the exact hip diagonal!
      addRoofSlope(
        roofB,
        [sInnerX, rbY + rt, sBackZ],
        [sInnerX, rbY + rt, mainZ1 - 0.05],
        [frx1, rfY + rt, frz1],
        [frx1, rfY + rt, sBackZ],
        rt
      );
      trimB.addBox(frx0, rfY - 0.05, frz1 - 0.04, frx1 + 0.04, rfY + rt + 0.04, frz1 + 0.04);
      trimB.addBox(frx1 - 0.04, rfY - 0.05, sBackZ, frx1 + 0.04, rfY + rt + 0.04, frz1 + 0.04);
      trimB.addBox(sInnerX, rfY - 0.05, sBackZ - 0.04, frx1 + 0.04, rfY + rt + 0.04, sBackZ + 0.04);
    } else {
      addRoofSlope(
        roofB,
        [sInnerX, rbY + rt, mainZ1 - 0.05],
        [frx0, rfY + rt, frz1],
        [frx1, rfY + rt, frz1],
        [frx1, rbY + rt, mainZ1 - 0.05],
        rt
      );
      addRoofSlope(
        roofB,
        [frx0, rfY + rt, sBackZ],
        [frx0, rfY + rt, frz1],
        [sInnerX, rbY + rt, mainZ1 - 0.05],
        [sInnerX, rbY + rt, sBackZ],
        rt
      );
      trimB.addBox(frx0 - 0.04, rfY - 0.05, frz1 - 0.04, frx1, rfY + rt + 0.04, frz1 + 0.04);
      trimB.addBox(frx0 - 0.04, rfY - 0.05, sBackZ, frx0 + 0.04, rfY + rt + 0.04, frz1 + 0.04);
      trimB.addBox(frx0 - 0.04, rfY - 0.05, sBackZ - 0.04, sInnerX, rfY + rt + 0.04, sBackZ + 0.04);
    }
    // Flat white beadboard porch ceiling soffit tucked right behind the entablature beams
    trimB.addBox(px0, beamTopY - 0.06, mainZ1 - 0.04, px1, beamTopY + 0.02, pz1);
    trimB.addBox(swX0, beamTopY - 0.06, sideWrapZ0, swX1, beamTopY + 0.02, mainZ1);

    // Miniature Pedimented Entry Gable centered directly over the front stairs!
    addSteepGableRoof(entryCenterX - 1.28, entryCenterX + 1.28, mainZ1, pz1, beamTopY + 0.08, 35, 0.24, 'z', {
      extendBack: 0.15,
      placeGableCrest: true,
    });
  }

  // =========================================================================
  // 8. REAR KITCHEN PORCH, RAILINGS & BACKYARD STEPS
  // =========================================================================
  if (sf.rearDeck) {
    const rW = 4.2;
    const rD = 2.1;
    const rx0 = -rW * 0.5;
    const rx1 = rW * 0.5;
    const rz0 = mainZ0 - rD;
    const deckTopY = foundationH + 0.02;
    const railTopY = deckTopY + 0.92;
    const railBotY = deckTopY + 0.12;
    const stairHalfW = 0.72;
    deckB.addBox(rx0, foundationH - 0.16, rz0, rx1, deckTopY, mainZ0 + 0.04);
    for (const px of [rx0 + 0.12, rx1 - 0.12]) {
      deckB.addBox(px - 0.06, 0, rz0 + 0.06, px + 0.06, railTopY + 0.04, rz0 + 0.18);
      deckB.addBox(px - 0.06, deckTopY, mainZ0 - 0.12, px + 0.06, railTopY + 0.04, mainZ0);
    }
    for (const sx of [-stairHalfW - 0.06, stairHalfW + 0.06]) {
      deckB.addBox(sx - 0.055, deckTopY, rz0 + 0.06, sx + 0.055, railTopY + 0.04, rz0 + 0.17);
    }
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
    for (let st = 0; st < 4; st++) {
      const sh = deckTopY / 4;
      deckB.addBox(-stairHalfW, st * sh, rz0 - (4 - st) * 0.3, stairHalfW, (st + 1) * sh, rz0);
    }
  }

  // =========================================================================
  // 9. TALL VICTORIAN INTERIOR ROOMS, STAIRCASE & WARM AMBER NIGHT GLOW
  // =========================================================================
  const allRooms: RoomInfo[] = [];
  if (program.generateInteriors) {
    const midX = 0;
    const midZ = 0;
    for (let f = 0; f < 2; f++) {
      const fY = f === 0 ? f0Y0 : f1Y0;
      const fH = f === 0 ? floor0H : floor1H;
      const clearTop = fY + fH - 0.18;

      intWallB.addPartitionWall([mainX0 + wallT, midZ], [mainX1 - wallT, midZ], fY + 0.18, clearTop, 0.14);
      intWallB.addPartitionWall([midX, mainZ0 + wallT], [midX, mainZ1 - wallT], fY + 0.18, clearTop, 0.14);

      if (f === 0) {
        // Grand Victorian interior staircase flight
        const sx = Math.max(mainX0 + 1.2, Math.min(mainX1 - 1.2, entryCenterX));
        for (let st = 0; st < 12; st++) {
          const sy = fY + 0.18 + (st / 12) * (floor0H - 0.18);
          const sz = 1.6 - st * 0.26;
          stairB.addBox(sx - 0.55, sy, sz - 0.25, sx + 0.55, sy + 0.14, sz);
        }
      }

      const floorRooms: RoomInfo[] = [];
      const spots: Array<{ id: string; cx: number; cz: number; type: RoomInfo['type'] }> = [
        { id: `f${f}_parlor`, cx: (wingX0 + wingX1) * 0.5, cz: mainZ1 - 2.0, type: 'apartment_living' },
        { id: `f${f}_turret`, cx: turretCx, cz: turretCz, type: f === 0 ? 'lobby' : 'apartment_bedroom' },
        { id: `f${f}_rear_l`, cx: mainX0 + mainW * 0.25, cz: mainZ0 + mainD * 0.25, type: f === 0 ? 'apartment_living' : 'apartment_bedroom' },
        { id: `f${f}_rear_r`, cx: mainX0 + mainW * 0.75, cz: mainZ0 + mainD * 0.25, type: f === 0 ? 'apartment_living' : 'apartment_bedroom' },
      ];
      for (const s of spots) {
        const isLit = rng.chance(grammar.interior.litRoomProbability);
        const room: RoomInfo = {
          id: s.id,
          floor: f,
          type: s.type,
          polygon: [
            [s.cx - 1.5, s.cz - 1.5],
            [s.cx + 1.5, s.cz - 1.5],
            [s.cx + 1.5, s.cz + 1.5],
            [s.cx - 1.5, s.cz + 1.5],
          ],
          center: [s.cx, s.cz],
          isLit,
          edgeIndex: 0,
        };
        floorRooms.push(room);
        allRooms.push(room);

        if (lightFixtureAsset) {
          placeCatalogAsset(lightFixtureAsset, s.cx, clearTop - lightFixtureAsset.bounds.height, s.cz, 0, 1, {
            floor: f,
            roomId: s.id,
            role: 'interior_light',
          });
        }
        if (isLit) {
          const lc = grammar.interior.warmLightColor;
          lights.push({
            roomId: s.id,
            floor: f,
            roomType: s.type,
            position: [s.cx, clearTop - 0.35, s.cz],
            color: lc,
            intensity: 2.4,
            radius: 6.0,
            isLit: true,
          });
          litRoomB.addBox(s.cx - 0.75, clearTop - 0.08, s.cz - 0.75, s.cx + 0.75, clearTop - 0.02, s.cz + 0.75);
        }
      }
      compiledFloors.push({
        floorIndex: f,
        elevation: fY,
        height: fH,
        zone: f === 0 ? 'base' : 'shaft',
        outer: mainRing,
        holes: [],
        rooms: floorRooms,
      });
    }
  }

  // =========================================================================
  // 10. PACK SHELLS & BOUNDS
  // =========================================================================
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

  pushShell('exterior_wall', 'exterior_wall', extWallB, activePalette.exteriorWall, 0.8, 0.02);
  pushShell('base_wall', 'base_wall', baseWallB, activePalette.baseWall, 0.88, 0.02);
  pushShell('interior_wall', 'interior_wall', intWallB, activePalette.interiorWall, 0.9, 0.0);
  pushShell('floor_slab', 'floor_slab', floorSlabB, activePalette.interiorFloor, 0.78, 0.02);
  pushShell('ceiling', 'ceiling', ceilingB, activePalette.interiorCeiling, 0.92, 0.0);
  pushShell('roof', 'roof', roofB, activePalette.roof, 0.84, 0.06);
  pushShell('trim_sweep', 'trim_sweep', trimB, activePalette.trim, 0.64, 0.04);
  pushShell('balcony_slab', 'balcony_slab', balcSlabB, activePalette.balconySlab, 0.84, 0.02);
  pushShell('deck_surface', 'deck_surface', deckB, activePalette.deckSurface, 0.82, 0.02);
  pushShell('stair_core', 'stair_core', stairB, activePalette.interiorFloor, 0.78, 0.02);
  pushShell('metal_trim', 'metal_trim', metalB, activePalette.metal, 0.38, 0.65);
  pushShell(
    'lit_interior_emissive',
    'lit_interior_emissive',
    litRoomB,
    grammar.interior.warmLightColor,
    0.4,
    0.0,
    grammar.interior.warmLightColor,
    2.5
  );

  const glassPanes = glassB.build();
  const shellTriangles = shells.reduce((s, sh) => s + sh.mesh.indices.length / 3, 0);
  const glassTriangles = glassPanes.indices.length / 3;
  const uniqueAssets = new Set(instances.map((i) => i.assetId));

  const houseMinX = Math.min(mainX0 - overhang, px0 - 0.3, turretCx - turretR - 0.5);
  const houseMaxX = Math.max(mainX1 + overhang, px1 + 0.3, turretCx + turretR + 0.5);
  const houseMinZ = mainZ0 - (sf.rearDeck ? 3.5 : overhang);
  const houseMaxZ = Math.max(porchFrontZ, turretCz + turretR + 0.5, wingZ1 + overhang);
  const maxY = Math.max(chimTopY + 0.7, turretEaveY + 5.4);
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
    siteHint: {
      garageCenterX: entryCenterX,
      garageFrontZ: porchFrontZ,
      garageWidth: 0, // Historic 1900s pre-garage street frontage (front walkway only!)
      porchCenterX: entryCenterX,
      porchFrontZ,
      houseMinX,
      houseMaxX,
      houseMinZ,
      houseMaxZ,
    },
    stats: {
      shellTriangles,
      glassTriangles,
      instanceCount: instances.length,
      uniqueCatalogAssets: uniqueAssets.size,
      floorCount: 2,
      roomCount: allRooms.length,
      windowCount,
      balconyCount: 0,
      terraceCount: 0,
      isSymmetric: false,
      compositionLabel: `1900s Queen Anne Victorian (${turretOnRight ? 'R' : 'L'} Turret)`,
      materialPaletteName,
      subStyleName,
      appliedArticulation: 'none',
    },
  };
}
