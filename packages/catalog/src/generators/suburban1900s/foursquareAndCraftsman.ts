import {
  MeshBuilder,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

// ============================================================================
// Shared Watertight Outward-Wound Geometry Helpers
// ============================================================================

/** Signed area of a 2D polygon in `(u, v)` coordinates (> 0 if CCW). */
function signedArea2D(pts: readonly Vec2[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area * 0.5;
}

function pointInTri2D(p: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  const c1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const c2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]);
  const c3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0]);
  return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
}

/** Ear-clipping triangulation for simple (including concave) 2D polygons. */
function triangulateSimple2D(pts: readonly Vec2[]): [number, number, number][] {
  const n = pts.length;
  if (n < 3) return [];
  const ccw = signedArea2D(pts) >= 0;
  const idx = Array.from({ length: n }, (_, i) => i);
  if (!ccw) idx.reverse();

  const tris: [number, number, number][] = [];
  let guard = 0;
  while (idx.length > 3 && guard < n * n + 8) {
    guard++;
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const iPrev = idx[(i - 1 + idx.length) % idx.length];
      const iCurr = idx[i];
      const iNext = idx[(i + 1) % idx.length];
      const a = pts[iPrev];
      const b = pts[iCurr];
      const c = pts[iNext];
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cross <= 1e-9) continue;

      let containsAny = false;
      for (let j = 0; j < idx.length; j++) {
        const k = idx[j];
        if (k === iPrev || k === iCurr || k === iNext) continue;
        if (pointInTri2D(pts[k], a, b, c)) {
          containsAny = true;
          break;
        }
      }
      if (!containsAny) {
        tris.push([iPrev, iCurr, iNext]);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (idx.length === 3) {
    tris.push([idx[0], idx[1], idx[2]]);
  }
  return tris;
}

/**
 * Extrude a closed 2D `[y, z]` cross-section along X from `x0` to `x1` (`x1 > x0`).
 * Normalizes winding so all side quads and ear-clipped end caps face outward.
 */
function addExtrudedProfileX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  profileYZ: readonly Vec2[],
  capEnds = true
): void {
  if (x1 <= x0 + 1e-6 || profileYZ.length < 3) return;
  const pts: Vec2[] =
    signedArea2D(profileYZ) < 0 ? [...profileYZ] : [...profileYZ].reverse();

  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [y0, z0] = pts[i];
    const [y1, z1] = pts[(i + 1) % n];
    if (Math.hypot(y1 - y0, z1 - z0) < 1e-6) continue;
    b.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1]);
  }

  if (capEnds) {
    const ptsZY: Vec2[] = pts.map(([y, z]) => [z, y]);
    const tris = triangulateSimple2D(ptsZY);
    for (const [i0, i1, i2] of tris) {
      const [y0, z0] = pts[i0];
      const [y1, z1] = pts[i1];
      const [y2, z2] = pts[i2];
      b.addFlatTri([x1, y0, z0], [x1, y2, z2], [x1, y1, z1]);
      b.addFlatTri([x0, y0, z0], [x0, y1, z1], [x0, y2, z2]);
    }
  }
}

/**
 * Add a front-beveled rectangular block anchored at `zBack` and projecting to `zFront`.
 * All faces and chamfers are strictly outward-wound.
 */
function addFrontBeveledBlock(
  b: MeshBuilder,
  cx: number,
  cy: number,
  zBack: number,
  zFront: number,
  w: number,
  h: number,
  bevel = 0.01
): void {
  const depth = zFront - zBack;
  if (depth <= 1e-5 || w <= 1e-5 || h <= 1e-5) return;
  const bv = Math.min(bevel, w * 0.28, h * 0.28, depth * 0.48);
  const hw = w * 0.5;
  const hh = h * 0.5;
  const iw = hw - bv;
  const ih = hh - bv;
  const zMid = zFront - bv;

  // Back (-Z)
  b.addQuad(
    [cx + hw, cy - hh, zBack],
    [cx - hw, cy - hh, zBack],
    [cx - hw, cy + hh, zBack],
    [cx + hw, cy + hh, zBack]
  );
  // Front (+Z)
  b.addQuad(
    [cx - iw, cy - ih, zFront],
    [cx + iw, cy - ih, zFront],
    [cx + iw, cy + ih, zFront],
    [cx - iw, cy + ih, zFront]
  );
  // Outer sides (zBack -> zMid)
  b.addQuad(
    [cx - hw, cy - hh, zBack],
    [cx + hw, cy - hh, zBack],
    [cx + hw, cy - hh, zMid],
    [cx - hw, cy - hh, zMid]
  );
  b.addQuad(
    [cx - hw, cy + hh, zMid],
    [cx + hw, cy + hh, zMid],
    [cx + hw, cy + hh, zBack],
    [cx - hw, cy + hh, zBack]
  );
  b.addQuad(
    [cx + hw, cy - hh, zMid],
    [cx + hw, cy - hh, zBack],
    [cx + hw, cy + hh, zBack],
    [cx + hw, cy + hh, zMid]
  );
  b.addQuad(
    [cx - hw, cy - hh, zBack],
    [cx - hw, cy - hh, zMid],
    [cx - hw, cy + hh, zMid],
    [cx - hw, cy + hh, zBack]
  );
  // 4 Front bevel strips (zMid -> zFront)
  b.addQuad(
    [cx - hw, cy - hh, zMid],
    [cx + hw, cy - hh, zMid],
    [cx + iw, cy - ih, zFront],
    [cx - iw, cy - ih, zFront]
  );
  b.addQuad(
    [cx - iw, cy + ih, zFront],
    [cx + iw, cy + ih, zFront],
    [cx + hw, cy + hh, zMid],
    [cx - hw, cy + hh, zMid]
  );
  b.addQuad(
    [cx + iw, cy - ih, zFront],
    [cx + hw, cy - hh, zMid],
    [cx + hw, cy + hh, zMid],
    [cx + iw, cy + ih, zFront]
  );
  b.addQuad(
    [cx - hw, cy - hh, zMid],
    [cx - iw, cy - ih, zFront],
    [cx - iw, cy + ih, zFront],
    [cx - hw, cy + hh, zMid]
  );
}

/**
 * Add an oriented chamfered rectangular timber beam between 3D points `p0` and `p1`.
 * When `chamfer > 0`, produces a crisp 8-sided chamfered section catching raking light.
 */
function addOrientedChamferedBeam(
  b: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  hw: number,
  ht: number,
  chamfer = 0.012,
  upHint: Vec3 = [1, 0, 0]
): void {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return;
  const tx = dx / len;
  const ty = dy / len;
  const tz = dz / len;

  let ux = ty * upHint[2] - tz * upHint[1];
  let uy = tz * upHint[0] - tx * upHint[2];
  let uz = tx * upHint[1] - ty * upHint[0];
  let uLen = Math.hypot(ux, uy, uz);
  if (uLen < 1e-5) {
    const alt: Vec3 = Math.abs(ty) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    ux = ty * alt[2] - tz * alt[1];
    uy = tz * alt[0] - tx * alt[2];
    uz = tx * alt[1] - ty * alt[0];
    uLen = Math.hypot(ux, uy, uz) || 1;
  }
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;

  const vx = ty * uz - tz * uy;
  const vy = tz * ux - tx * uz;
  const vz = tx * uy - ty * ux;

  const ch = Math.min(chamfer, hw * 0.42, ht * 0.42);
  const ring2D: Vec2[] =
    ch > 1e-4
      ? [
          [-hw + ch, -ht],
          [hw - ch, -ht],
          [hw, -ht + ch],
          [hw, ht - ch],
          [hw - ch, ht],
          [-hw + ch, ht],
          [-hw, ht - ch],
          [-hw, -ht + ch],
        ]
      : [
          [-hw, -ht],
          [hw, -ht],
          [hw, ht],
          [-hw, ht],
        ];

  const evalPt = (base: Vec3, su: number, sv: number): Vec3 => [
    base[0] + ux * su + vx * sv,
    base[1] + uy * su + vy * sv,
    base[2] + uz * su + vz * sv,
  ];

  const aPts = ring2D.map(([su, sv]) => evalPt(p0, su, sv));
  const bPts = ring2D.map(([su, sv]) => evalPt(p1, su, sv));
  const n = ring2D.length;

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    b.addQuad(aPts[i], aPts[next], bPts[next], bPts[i]);
    b.addFlatTri(p0, aPts[next], aPts[i]);
    b.addFlatTri(p1, bPts[i], bPts[next]);
  }
}

/**
 * Vertical tapered square or chamfered-square prism centered at `(cx, cz)` from `y0` to `y1`.
 * Outward CCW normals on all side panels, corner chamfers, and optional caps.
 */
function addChamferedTaperedPrism(
  b: MeshBuilder,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  wBot: number,
  dBot: number,
  cBot: number,
  wTop: number,
  dTop: number,
  cTop: number,
  capBot = true,
  capTop = true
): void {
  if (y1 <= y0 + 1e-6) return;
  const makeRing = (y: number, w: number, d: number, cIn: number): Vec3[] => {
    const hx = w * 0.5;
    const hz = d * 0.5;
    const c = Math.max(0, Math.min(cIn, hx * 0.45, hz * 0.45));
    if (c > 1e-4) {
      return [
        [cx - hx + c, y, cz + hz],
        [cx + hx - c, y, cz + hz],
        [cx + hx, y, cz + hz - c],
        [cx + hx, y, cz - hz + c],
        [cx + hx - c, y, cz - hz],
        [cx - hx + c, y, cz - hz],
        [cx - hx, y, cz - hz + c],
        [cx - hx, y, cz + hz - c],
      ];
    }
    return [
      [cx - hx, y, cz + hz],
      [cx + hx, y, cz + hz],
      [cx + hx, y, cz - hz],
      [cx - hx, y, cz - hz],
    ];
  };

  const useChamfer = cBot > 1e-4 || cTop > 1e-4;
  const bot = makeRing(y0, wBot, dBot, useChamfer ? Math.max(1.5e-4, cBot) : 0);
  const top = makeRing(y1, wTop, dTop, useChamfer ? Math.max(1.5e-4, cTop) : 0);
  const n = bot.length;

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    b.addQuad(bot[i], bot[next], top[next], top[i]);
    if (capTop) b.addFlatTri([cx, y1, cz], top[i], top[next]);
    if (capBot) b.addFlatTri([cx, y0, cz], bot[next], bot[i]);
  }
}

// ============================================================================
// Shared Arts & Crafts / Craftsman Window & Door Architectural Primitives
// ============================================================================

/**
 * Bold Arts & Crafts flat-board side casing with raised outer backband trim,
 * crisp inner reveal edge, and optional mitered base plinth block.
 */
function addCraftsmanFlatCasing(
  b: MeshBuilder,
  cx: number,
  y0: number,
  y1: number,
  casingW: number,
  protrusionZ: number,
  sideSign: -1 | 1,
  includeBasePlinth = false
): void {
  const h = y1 - y0;
  const midY = (y0 + y1) * 0.5;
  const boardH = includeBasePlinth ? h - 0.14 : h;
  const boardMidY = includeBasePlinth ? y0 + 0.14 + boardH * 0.5 : midY;

  // Main wide flat-board casing face
  addFrontBeveledBlock(b, cx, boardMidY, -0.012, protrusionZ, casingW, boardH, 0.005);

  // Raised outer Arts & Crafts backband strip along exterior edge of casing
  const bbW = 0.024;
  const bbX = cx + sideSign * (casingW * 0.5 - bbW * 0.5 + 0.008);
  addFrontBeveledBlock(
    b,
    bbX,
    boardMidY,
    -0.012,
    protrusionZ + 0.014,
    bbW,
    boardH,
    0.004
  );

  // Crisp inner parting stop shadow lip framing the recessed jamb opening
  const stopX = cx - sideSign * (casingW * 0.5 + 0.007);
  b.addBox(stopX - 0.009, y0, -0.028, stopX + 0.009, y1, protrusionZ * 0.52);

  if (includeBasePlinth) {
    // Chunky square Arts & Crafts base plinth block grounded at y0
    addFrontBeveledBlock(
      b,
      cx + sideSign * 0.004,
      y0 + 0.072,
      -0.012,
      protrusionZ + 0.022,
      casingW + 0.022,
      0.144,
      0.007
    );
  }
}

/**
 * Signature stepped / "eared" overhanging Arts & Crafts head lintel cap:
 * - Wide flat-board frieze extending past side casings (extended ears)
 * - Crisp horizontal bed-molding fillet
 * - Overhanging beveled drip-cap crown with rainwater wash slope
 * - Subtle square Arts & Crafts decorative fascia blocks over casings/mullions
 */
function addCraftsmanTabbedHeadCap(
  b: MeshBuilder,
  openW: number,
  yHeadBase: number,
  opts: {
    overhangX: number;
    protrusionZ: number;
    friezeH: number;
    capH: number;
    blockXs?: readonly number[];
  }
): void {
  const hw = openW * 0.5;
  const friezeHalf = hw + opts.overhangX;
  const capHalf = friezeHalf + 0.036;
  const y0 = yHeadBase;
  const yFriezeTop = y0 + opts.friezeH;
  const yCapTop = yFriezeTop + opts.capH;
  const pZ = opts.protrusionZ;

  // 1. Wide flat-board Craftsman header frieze with extended "eared" ends
  const friezeYZ: Vec2[] = [
    [y0, -0.014],
    [y0, 0.056],
    [y0 + 0.012, 0.064],
    [yFriezeTop - 0.012, 0.064],
    [yFriezeTop, 0.056],
    [yFriezeTop, -0.014],
  ];
  addExtrudedProfileX(b, -friezeHalf, friezeHalf, friezeYZ, true);

  // Subtle recessed lower shadow-line fillet tucked beneath frieze board
  b.addBox(-(hw + 0.04), y0 - 0.014, -0.024, hw + 0.04, y0 + 0.002, 0.048);

  // 2. Stepped overhanging Craftsman drip-cap crown molding (wider than frieze ears)
  const crownYZ: Vec2[] = [
    [yFriezeTop - 0.016, -0.014],
    [yFriezeTop - 0.016, 0.088], // bed-molding soffit step
    [yFriezeTop + 0.002, 0.096],
    [yFriezeTop + 0.006, pZ - 0.024], // deep drip undercut
    [yFriezeTop + 0.012, pZ - 0.018],
    [yFriezeTop + 0.014, pZ], // crisp square fascia nose
    [yCapTop - 0.022, pZ],
    [yCapTop - 0.014, pZ - 0.008],
    [yCapTop, 0.018], // sloped water-shedding top wash
    [yCapTop, -0.014],
  ];
  addExtrudedProfileX(b, -capHalf, capHalf, crownYZ, true);

  // 3. Stepped ear tab corner accent blocks beneath overhanging frieze ears
  const earX = friezeHalf - 0.036;
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(
      b,
      s * earX,
      y0 + opts.friezeH * 0.5,
      0.058,
      0.082,
      0.058,
      opts.friezeH * 0.72,
      0.006
    );
  }

  // Optional Craftsman decorative square boss blocks aligned over mullions / casings
  if (opts.blockXs) {
    for (const bx of opts.blockXs) {
      addFrontBeveledBlock(
        b,
        bx,
        yFriezeTop - 0.006,
        0.06,
        pZ - 0.028,
        0.068,
        0.034,
        0.005
      );
    }
  }
}

/**
 * Deep beveled Arts & Crafts sloped sill with rainwater drip kerf, wide flat-board apron,
 * and chunky square Craftsman corbel blocks tucked underneath.
 */
function addCraftsmanSillAndApron(
  b: MeshBuilder,
  openW: number,
  ySillTop: number,
  opts: {
    embedDepth: number;
    protrusionZ: number;
    overhangX: number;
    corbelXs: readonly number[];
  }
): void {
  const hw = openW * 0.5;
  const sillHalf = hw + opts.overhangX;
  const pZ = opts.protrusionZ;

  // 1. Sloped beveled stone/timber Craftsman sill with drip undercut groove
  const sillYZ: Vec2[] = [
    [ySillTop - 0.064, -opts.embedDepth],
    [ySillTop - 0.064, pZ - 0.036],
    [ySillTop - 0.056, pZ - 0.028], // crisp drip groove kerf
    [ySillTop - 0.064, pZ - 0.018],
    [ySillTop - 0.062, pZ],
    [ySillTop - 0.022, pZ],
    [ySillTop - 0.014, pZ - 0.008],
    [ySillTop + 0.004, 0.0], // positive rainwater wash slope
    [ySillTop + 0.004, -opts.embedDepth],
  ];
  addExtrudedProfileX(b, -sillHalf, sillHalf, sillYZ, true);

  // 2. Wide flat-board Arts & Crafts under-sill apron
  const apronHalf = hw + opts.overhangX * 0.78;
  const apronYZ: Vec2[] = [
    [ySillTop - 0.148, -0.012],
    [ySillTop - 0.148, 0.044],
    [ySillTop - 0.138, 0.054],
    [ySillTop - 0.062, 0.054],
    [ySillTop - 0.062, -0.012],
  ];
  addExtrudedProfileX(b, -apronHalf, apronHalf, apronYZ, true);

  // 3. Chunky multi-stepped square Craftsman corbel blocks under sill overhang
  for (const cx of opts.corbelXs) {
    // Upper square corbel block supporting the sill nose
    b.addBeveledBox(cx, ySillTop - 0.098, 0.072, 0.088, 0.074, 0.118, 0.007);
    // Stepped lower Craftsman corbel foot block
    b.addBeveledBox(cx, ySillTop - 0.156, 0.054, 0.074, 0.052, 0.082, 0.006);
  }
}

/**
 * Recessed 1910s Craftsman / Foursquare double-hung sash unit with vertical upper muntins.
 * CRITICAL: ALL glass pane apertures are left 100% OPEN (ZERO solid glass quads!).
 */
function addCraftsmanDoubleHungSash(
  b: MeshBuilder,
  cx: number,
  yBot: number,
  unitW: number,
  unitH: number,
  opts: {
    embedDepth: number;
    upperLites: number; // e.g., 3 for 3-over-1, 4 for 4-over-1
    meetingRatio?: number;
    bevelSash?: boolean;
  }
): void {
  const hw = unitW * 0.5;
  const yTop = yBot + unitH;
  const zBack = -opts.embedDepth;
  const jambT = 0.03;

  // Recessed outer jamb liners (left, right, head, sub-sill)
  b.addBox(cx - hw, yBot, zBack, cx - hw + jambT, yTop, -0.01);
  b.addBox(cx + hw - jambT, yBot, zBack, cx + hw, yTop, -0.01);
  b.addBox(cx - hw + jambT, yTop - jambT, zBack, cx + hw - jambT, yTop, -0.01);
  b.addBox(cx - hw + jambT, yBot, zBack, cx + hw - jambT, yBot + 0.024, -0.01);

  // Vertical parting beads inside sash tracks
  for (const s of [-1, 1]) {
    const px = cx + s * (hw - jambT - 0.004);
    b.addBox(px - 0.004, yBot + 0.024, -0.094, px + 0.004, yTop - jambT, -0.08);
  }

  const innerHW = hw - jambT;
  const innerBot = yBot + 0.024;
  const innerTop = yTop - jambT;
  const meetRatio = opts.meetingRatio ?? 0.51;
  const meetY = innerBot + (innerTop - innerBot) * meetRatio;
  const stileW = 0.038;
  const railH = 0.04;

  const addBar = (bx: number, by: number, bz: number, bw: number, bh: number, bd: number) => {
    if (opts.bevelSash) {
      b.addBeveledBox(bx, by, bz, bw, bh, bd, 0.004);
    } else {
      b.addBox(
        bx - bw * 0.5,
        by - bh * 0.5,
        bz - bd * 0.5,
        bx + bw * 0.5,
        by + bh * 0.5,
        bz + bd * 0.5
      );
    }
  };

  // --- Upper Sash (Z = -0.106): Crisp vertical Craftsman muntin bars (ALL OPEN PANES!) ---
  const uZ = -0.106;
  const uD = 0.034;
  const uBot = meetY - 0.017;
  const uTop = innerTop;
  const uH = uTop - uBot;
  const uMid = (uBot + uTop) * 0.5;

  addBar(cx - innerHW + stileW * 0.5, uMid, uZ, stileW, uH, uD);
  addBar(cx + innerHW - stileW * 0.5, uMid, uZ, stileW, uH, uD);
  addBar(cx, uTop - railH * 0.5, uZ, innerHW * 2 - 0.002, railH, uD);
  addBar(cx, uBot + 0.018, uZ, innerHW * 2 - 0.002, 0.036, uD + 0.006);

  // Authentic 1910s Craftsman upper-sash corner joinery horns (joggles) below meeting rail
  for (const s of [-1, 1]) {
    const hx = cx + s * (innerHW - stileW * 0.5);
    b.addBox(hx - stileW * 0.45, uBot - 0.028, uZ - 0.015, hx + stileW * 0.45, uBot + 0.002, uZ + 0.015);
  }

  const cX0 = cx - innerHW + stileW;
  const cX1 = cx + innerHW - stileW;
  const cY0 = uBot + 0.034;
  const cY1 = uTop - railH;
  const clearW = cX1 - cX0;
  const muntinW = 0.016;
  const muntinD = 0.022;

  for (let i = 1; i < opts.upperLites; i++) {
    const mx = cX0 + (clearW * i) / opts.upperLites;
    // Profiled Craftsman vertical muntin bar with slight front ridge
    b.addBox(mx - muntinW * 0.5, cY0, uZ - muntinD * 0.5, mx + muntinW * 0.5, cY1, uZ + muntinD * 0.5);
    b.addBox(mx - 0.005, cY0, uZ + muntinD * 0.5, mx + 0.005, cY1, uZ + muntinD * 0.5 + 0.005);
  }

  // --- Lower Sash (Z = -0.066): Open 1-pane clear sash ---
  const lZ = -0.066;
  const lD = 0.034;
  const lBot = innerBot;
  const lTop = meetY + 0.017;
  const lH = lTop - lBot;
  const lMid = (lBot + lTop) * 0.5;

  addBar(cx - innerHW + stileW * 0.5, lMid, lZ, stileW, lH, lD);
  addBar(cx + innerHW - stileW * 0.5, lMid, lZ, stileW, lH, lD);
  addBar(cx, lTop - 0.018, lZ, innerHW * 2 - 0.002, 0.036, lD + 0.006);
  addBar(cx, lBot + 0.026, lZ, innerHW * 2 - 0.002, 0.052, lD);

  // Bronze Craftsman cam sash lock & rectangular sash lifts on lower rail
  if (opts.bevelSash) {
    b.addBeveledBox(cx, meetY + 0.021, -0.084, 0.046, 0.016, 0.028, 0.003);
    for (const s of [-1, 1]) {
      const lx = cx + s * Math.min(0.16, clearW * 0.28);
      b.addBeveledBox(lx, lBot + 0.026, lZ + 0.022, 0.044, 0.014, 0.016, 0.003);
    }
  } else {
    b.addBox(cx - 0.023, meetY + 0.013, -0.098, cx + 0.023, meetY + 0.029, -0.07);
    const lxOff = Math.min(0.14, clearW * 0.26);
    for (const s of [-1, 1]) {
      const lx = cx + s * lxOff;
      b.addBox(lx - 0.02, lBot + 0.019, lZ + 0.014, lx + 0.02, lBot + 0.033, lZ + 0.03);
    }
  }
}

// ============================================================================
// 1. win_craftsman_tripartite_6over1 (2.15 x 1.52 x 0.34)
// ============================================================================

function buildCraftsmanTripartite6Over1Window(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.15;
  const H = 1.52;
  const hw = W * 0.5;
  const embedDepth = 0.17;
  const yBase = 0.024;
  const sashH = H - 0.054;

  // Layout inside [-1.03, +1.03]:
  // Center wide picture bay (0.96m) + two chunky flat mullions (0.11m each) + two flanking 3-over-1 sidelights (0.44m each)
  const centerW = 0.96;
  const mullionW = 0.11;
  const sideW = 0.44;
  const mullionCx = centerW * 0.5 + mullionW * 0.5; // 0.535
  const sideCx = centerW * 0.5 + mullionW + sideW * 0.5; // 0.81

  // 1. Center Picture Sash with 4-Pane Vertical Craftsman Upper Muntin Band (OPEN PANES!)
  {
    const cHW = centerW * 0.5;
    const yTop = yBase + sashH;
    const zBack = -embedDepth;
    const jambT = 0.03;

    // Recessed jamb liners for center picture bay
    b.addBox(-cHW, yBase, zBack, -cHW + jambT, yTop, -0.01);
    b.addBox(cHW - jambT, yBase, zBack, cHW, yTop, -0.01);
    b.addBox(-cHW + jambT, yTop - jambT, zBack, cHW - jambT, yTop, -0.01);
    b.addBox(-cHW + jambT, yBase, zBack, cHW - jambT, yBase + 0.024, -0.01);

    // Recessed heavy fixed picture sash perimeter frame (Z = -0.092)
    const pZ = -0.092;
    const pD = 0.044;
    const inHW = cHW - jambT;
    const inBot = yBase + 0.024;
    const inTop = yTop - jambT;
    const stileW = 0.044;
    const topRailH = 0.046;
    const botRailH = 0.056;

    b.addBeveledBox(-inHW + stileW * 0.5, (inBot + inTop) * 0.5, pZ, stileW, inTop - inBot, pD, 0.004);
    b.addBeveledBox(inHW - stileW * 0.5, (inBot + inTop) * 0.5, pZ, stileW, inTop - inBot, pD, 0.004);
    b.addBeveledBox(0, inTop - topRailH * 0.5, pZ, inHW * 2 - 0.002, topRailH, pD, 0.004);
    b.addBeveledBox(0, inBot + botRailH * 0.5, pZ, inHW * 2 - 0.002, botRailH, pD, 0.004);

    // Signature Arts & Crafts horizontal transom muntin bar dividing 4-pane vertical upper band from open picture pane
    const clearX0 = -inHW + stileW;
    const clearX1 = inHW - stileW;
    const clearW = clearX1 - clearX0;
    const clearY0 = inBot + botRailH;
    const clearY1 = inTop - topRailH;
    const bandY = clearY0 + (clearY1 - clearY0) * 0.70;

    // Horizontal beveled Craftsman muntin rail
    b.addBeveledBox(0, bandY, pZ, clearW + 0.006, 0.028, 0.032, 0.004);

    // 3 crisp vertical Craftsman muntins across the upper band -> 4 open vertical lites!
    const upperLites = 4;
    for (let i = 1; i < upperLites; i++) {
      const mx = clearX0 + (clearW * i) / upperLites;
      b.addBox(mx - 0.009, bandY + 0.012, pZ - 0.013, mx + 0.009, clearY1 + 0.004, pZ + 0.013);
      b.addBox(mx - 0.005, bandY + 0.012, pZ + 0.013, mx + 0.005, clearY1 + 0.004, pZ + 0.018);
    }

    // Subtle interior/exterior beveled glazing beads along lower open picture perimeter
    b.addBox(clearX0 - 0.006, clearY0, pZ + 0.016, clearX0 + 0.008, bandY - 0.014, pZ + 0.026);
    b.addBox(clearX1 - 0.008, clearY0, pZ + 0.016, clearX1 + 0.006, bandY - 0.014, pZ + 0.026);
  }

  // 2. Flanking Narrow 3-over-1 Double-Hung Sidelight Sashes (OPEN PANES!)
  for (const s of [-1, 1]) {
    addCraftsmanDoubleHungSash(b, s * sideCx, yBase, sideW, sashH, {
      embedDepth,
      upperLites: 3,
      meetingRatio: 0.56,
      bevelSash: false,
    });
  }

  // 3. Two Chunky Flat Arts & Crafts Structural Mullions
  for (const s of [-1, 1]) {
    const mx = s * mullionCx;
    // Structural core embedded into wall reveal
    b.addBox(mx - mullionW * 0.5, yBase, -embedDepth, mx + mullionW * 0.5, yBase + sashH, 0.012);
    // Bold flat-board Craftsman exterior mullion cover with twin side stops
    addFrontBeveledBlock(b, mx, yBase + sashH * 0.5, -0.01, 0.056, mullionW + 0.014, sashH + 0.008, 0.006);
    // Raised central mullion batten bead for Arts & Crafts shadow line
    addFrontBeveledBlock(b, mx, yBase + sashH * 0.5, 0.052, 0.068, 0.036, sashH - 0.03, 0.005);
  }

  // 4. Bold Arts & Crafts Flat-Board Side Casings
  const casingW = 0.115;
  for (const s of [-1, 1] as const) {
    addCraftsmanFlatCasing(b, s * (hw + 0.014), yBase - 0.004, H - 0.01, casingW, 0.054, s, false);
  }

  // 5. Signature Stepped / Tabbed Overhanging Craftsman Head Cap
  addCraftsmanTabbedHeadCap(b, W, H - 0.018, {
    overhangX: 0.145,
    protrusionZ: 0.168,
    friezeH: 0.112,
    capH: 0.072,
    blockXs: [-mullionCx, mullionCx],
  });

  // 6. Deep Beveled Sill with Flat Apron & 3 Chunky Square Craftsman Corbel Blocks
  addCraftsmanSillAndApron(b, W, yBase, {
    embedDepth,
    protrusionZ: 0.156,
    overhangX: 0.115,
    corbelXs: [-(hw - 0.03), 0, hw - 0.03],
  });

  return b.build();
}

// ============================================================================
// 2. win_craftsman_single_4over1 (0.98 x 1.56 x 0.32)
// ============================================================================

function buildCraftsmanSingle4Over1Window(): RawMeshData {
  const b = new MeshBuilder();
  const W = 0.98;
  const H = 1.56;
  const hw = W * 0.5;
  const embedDepth = 0.16;
  const yBase = 0.024;

  // 1. Recessed 4-over-1 Double-Hung Craftsman Sash (3 vertical upper muntins -> 4 open lites, lower 1-pane open!)
  addCraftsmanDoubleHungSash(b, 0, yBase, W - 0.056, H - 0.056, {
    embedDepth,
    upperLites: 4,
    meetingRatio: 0.52,
    bevelSash: true,
  });

  // 2. Bold Flat-Board Arts & Crafts Side Casings with Outer Backband
  const casingW = 0.106;
  for (const s of [-1, 1] as const) {
    addCraftsmanFlatCasing(b, s * (hw + 0.016), yBase - 0.004, H - 0.01, casingW, 0.052, s, false);
    // Decorative Craftsman square casing corner peg/block near upper head transition
    addFrontBeveledBlock(b, s * (hw + 0.016), H - 0.095, 0.048, 0.068, 0.044, 0.044, 0.006);
  }

  // 3. Extended "Eared" Craftsman Head Lintel Cap
  addCraftsmanTabbedHeadCap(b, W, H - 0.016, {
    overhangX: 0.132,
    protrusionZ: 0.158,
    friezeH: 0.108,
    capH: 0.068,
    blockXs: [-(hw + 0.016), hw + 0.016],
  });

  // 4. Deep Beveled Sill with Flat Apron & Twin Chunky Square Craftsman Blocks
  addCraftsmanSillAndApron(b, W, yBase, {
    embedDepth,
    protrusionZ: 0.146,
    overhangX: 0.104,
    corbelXs: [-(hw + 0.012), hw + 0.012],
  });

  return b.build();
}

// ============================================================================
// 3. win_foursquare_dormer_triple (2.10 x 1.12 x 0.30)
// ============================================================================

function buildFoursquareDormerTripleWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.1;
  const H = 1.12;
  const hw = W * 0.5;
  const embedDepth = 0.15;
  const yBase = 0.024;
  const sashH = H - 0.052;

  // 3 equal bays inside [-1.01, +1.01] separated by 2 thick vertical mullions
  const mullionW = 0.105;
  const innerSpan = W - 0.08; // 2.02
  const bayW = (innerSpan - mullionW * 2) / 3; // ~0.6033
  const bayStep = bayW + mullionW; // ~0.7083
  const mullionX = (bayW + mullionW) * 0.5; // ~0.354

  // 1. Three Equal 3-over-1 Double-Hung Dormer Bays (ALL OPEN PANES!)
  for (const idx of [-1, 0, 1]) {
    addCraftsmanDoubleHungSash(b, idx * bayStep, yBase, bayW, sashH, {
      embedDepth,
      upperLites: 3,
      meetingRatio: 0.50,
      bevelSash: false,
    });
  }

  // 2. Two Thick Vertical Craftsman Mullions Separating the 3 Dormer Bays
  for (const s of [-1, 1]) {
    const mx = s * mullionX;
    b.addBox(mx - mullionW * 0.5, yBase, -embedDepth, mx + mullionW * 0.5, yBase + sashH, 0.01);
    addFrontBeveledBlock(b, mx, yBase + sashH * 0.5, -0.01, 0.052, mullionW + 0.012, sashH + 0.006, 0.006);
    addFrontBeveledBlock(b, mx, yBase + sashH * 0.5, 0.048, 0.064, 0.032, sashH - 0.024, 0.004);
  }

  // 3. Bold Outer Flat-Board Dormer Side Casings
  const casingW = 0.096;
  for (const s of [-1, 1] as const) {
    addCraftsmanFlatCasing(b, s * (hw + 0.008), yBase - 0.004, H - 0.01, casingW, 0.048, s, false);
  }

  // 4. Continuous Bold Flat Craftsman Head Lintel with Drip Bevel
  addCraftsmanTabbedHeadCap(b, W, H - 0.014, {
    overhangX: 0.115,
    protrusionZ: 0.148,
    friezeH: 0.094,
    capH: 0.062,
    blockXs: [-mullionX, mullionX],
  });

  // 5. Continuous Beveled Sill & Apron with 4 Compact Square Craftsman Sill Blocks
  addCraftsmanSillAndApron(b, W, yBase, {
    embedDepth,
    protrusionZ: 0.138,
    overhangX: 0.098,
    corbelXs: [-(hw - 0.02), -mullionX, mullionX, hw - 0.02],
  });

  return b.build();
}

// ============================================================================
// 4. door_craftsman_dentil_3lite (1.42 x 2.34 x 0.36)
// ============================================================================

function buildCraftsmanDentil3LiteDoor(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.42;
  const H = 2.34;
  const hw = W * 0.5;
  const zBack = -0.18;

  // Layout inside [-0.65, +0.65], Y in [0.0, 2.26]:
  // - Main Arts & Crafts Door Leaf: X in [-0.63, +0.29] (width 0.92m), Y in [0.042, 2.24]
  // - Vertical Flat Mullion: X in [0.29, 0.37]
  // - Narrow 4-Pane Stained-Glass Sidelight: X in [0.37, 0.63] (width 0.26m)
  const openX0 = -0.65;
  const openX1 = 0.65;
  const yDoorTop = 2.24;
  const doorZ0 = -0.142;
  const doorZ1 = -0.084;

  // 1. Deep Recessed Vestibule Jamb Liners + Beveled Entry Threshold (grounded at Y = 0)
  b.addBox(openX0 - 0.036, 0.04, zBack, openX0, yDoorTop + 0.03, -0.01);
  b.addBox(openX1, 0.04, zBack, openX1 + 0.036, yDoorTop + 0.03, -0.01);
  b.addBox(openX0 - 0.036, yDoorTop, zBack, openX1 + 0.036, yDoorTop + 0.038, -0.01);

  const threshYZ: Vec2[] = [
    [0.0, zBack],
    [0.0, 0.125],
    [0.024, 0.125],
    [0.042, 0.088],
    [0.042, zBack],
  ];
  addExtrudedProfileX(b, -(hw + 0.075), hw + 0.075, threshYZ, true);

  // 2. Main Arts & Crafts Front Door Leaf (X in [-0.63, +0.29], Y in [0.042, 2.24])
  const dX0 = -0.63;
  const dX1 = 0.29;
  const dCx = (dX0 + dX1) * 0.5; // -0.17
  const dW = dX1 - dX0; // 0.92
  const stileW = 0.12;
  const gX0 = dX0 + stileW; // -0.51
  const gX1 = dX1 - stileW; // +0.17
  const gW = gX1 - gX0; // 0.68

  const yBotRailTop = 0.24;
  const yLockBot = 1.48;
  const yLockTop = 1.66;
  const yTopRailBot = 2.08;

  // Outer door stiles + bottom rail + lock rail + top rail
  b.addBox(dX0, 0.042, doorZ0, gX0, yDoorTop, doorZ1);
  b.addBox(gX1, 0.042, doorZ0, dX1, yDoorTop, doorZ1);
  b.addBox(gX0, 0.042, doorZ0, gX1, yBotRailTop, doorZ1);
  b.addBox(gX0, yLockBot, doorZ0, gX1, yLockTop, doorZ1);
  b.addBox(gX0, yTopRailBot, doorZ0, gX1, yDoorTop, doorZ1);

  // Solid recessed oak backing ONLY in lower panel zone [0.24, 1.48] (upper 3 glass lites stay 100% OPEN!)
  b.addBox(gX0, yBotRailTop, doorZ0 + 0.012, gX1, yLockBot, doorZ1 - 0.018);

  // 3 Tall Vertical Recessed Wood Lower Panels (Y in [0.24, 1.48])
  const lowerMullionW = 0.056;
  const panelW = (gW - lowerMullionW * 2) / 3; // ~0.1893
  // Two vertical stiles dividing the 3 tall panels
  for (let m = 0; m < 2; m++) {
    const mx0 = gX0 + panelW * (m + 1) + lowerMullionW * m;
    b.addBox(mx0, yBotRailTop, doorZ0, mx0 + lowerMullionW, yLockBot, doorZ1);
  }
  // Sculpted raised beveled wood panels with crisp inner shadow frames
  const pH = yLockBot - yBotRailTop - 0.064;
  const pMidY = (yBotRailTop + yLockBot) * 0.5;
  for (let i = 0; i < 3; i++) {
    const px0 = gX0 + i * (panelW + lowerMullionW);
    const pCx = px0 + panelW * 0.5;
    // Recessed mitered frame bead around each tall vertical panel
    addFrontBeveledBlock(b, pCx, pMidY, doorZ1 - 0.02, doorZ1 - 0.002, panelW - 0.022, pH + 0.022, 0.007);
    // Proud chamfered tall vertical Arts & Crafts panel tablet
    addFrontBeveledBlock(b, pCx, pMidY, doorZ1 - 0.004, doorZ1 + 0.012, panelW - 0.058, pH - 0.022, 0.012);
  }

  // Heavy bronze/oak kickplate bevel at bottom rail
  addFrontBeveledBlock(b, dCx, 0.135, doorZ1 - 0.002, doorZ1 + 0.012, dW - 0.06, 0.145, 0.006);

  // 3. Signature Projecting Dentil-Block Window Shelf (6 Chunky Dentils!) beneath the 3 upper lites
  const shelfX0 = gX0 - 0.022;
  const shelfX1 = gX1 + 0.022;
  const shelfY0 = yLockTop - 0.048;
  const shelfY1 = yLockTop + 0.014;
  // Backplate ledger strip behind the dentils
  b.addBox(shelfX0, yLockBot + 0.018, doorZ1 - 0.002, shelfX1, shelfY0 + 0.004, doorZ1 + 0.018);

  // Heavy overhanging beveled Craftsman oak window ledge shelf
  const shelfYZ: Vec2[] = [
    [shelfY0, doorZ1 - 0.004],
    [shelfY0, doorZ1 + 0.096], // bold projection proud of door!
    [shelfY0 + 0.044, doorZ1 + 0.096],
    [shelfY1, doorZ1 + 0.072], // beveled water-shedding top edge
    [shelfY1, doorZ1 - 0.004],
  ];
  addExtrudedProfileX(b, shelfX0 - 0.014, shelfX1 + 0.014, shelfYZ, true);

  // 6 Chunky Square Craftsman Dentil Blocks evenly spaced beneath the projecting shelf!
  const dentilCount = 6;
  const dSpan = shelfX1 - shelfX0 - 0.088;
  for (let i = 0; i < dentilCount; i++) {
    const t = i / (dentilCount - 1);
    const dx = shelfX0 + 0.044 + t * dSpan;
    b.addBeveledBox(dx, shelfY0 - 0.036, doorZ1 + 0.048, 0.052, 0.068, 0.072, 0.006);
  }

  // 4. Three Open Square Upper Glass Lites (Y in [1.66, 2.08], 100% OPEN CUTOUTS!)
  const liteMuntinW = 0.034;
  const liteW = (gW - liteMuntinW * 2) / 3; // ~0.204m
  for (let m = 0; m < 2; m++) {
    const mx = gX0 + liteW * (m + 1) + liteMuntinW * (m + 0.5);
    b.addBeveledBox(mx, (yLockTop + yTopRailBot) * 0.5, (doorZ0 + doorZ1) * 0.5, liteMuntinW, yTopRailBot - yLockTop + 0.006, 0.046, 0.004);
  }
  // Crisp exterior glazing stops framing the 3-lite opening (without blocking any lite!)
  b.addBox(gX0 - 0.012, yLockTop, doorZ1 - 0.004, gX0 + 0.01, yTopRailBot, doorZ1 + 0.014);
  b.addBox(gX1 - 0.01, yLockTop, doorZ1 - 0.004, gX1 + 0.012, yTopRailBot, doorZ1 + 0.014);
  b.addBox(gX0 - 0.012, yTopRailBot - 0.012, doorZ1 - 0.004, gX1 + 0.012, yTopRailBot + 0.012, doorZ1 + 0.016);

  // 5. Hammered-Iron Craftsman Entry Hardware (Escutcheon, Thumb-Latch Handle, Deadbolt, Mail Slot)
  const hX = dX1 - 0.062;
  // Tall hammered-iron escutcheon backplate with beveled edges
  addFrontBeveledBlock(b, hX, 0.96, doorZ1 - 0.002, doorZ1 + 0.012, 0.054, 0.25, 0.005);
  // 4 corner pyramid iron rivets on escutcheon
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      b.addBox(
        hX + sx * 0.018 - 0.004,
        0.96 + sy * 0.105 - 0.004,
        doorZ1 + 0.01,
        hX + sx * 0.018 + 0.004,
        0.96 + sy * 0.105 + 0.004,
        doorZ1 + 0.019
      );
    }
  }
  // Craftsman rectangular bar grip handle + upper/lower standoffs + thumb-latch
  b.addBox(hX - 0.011, 0.87, doorZ1 + 0.01, hX + 0.011, 0.892, doorZ1 + 0.052);
  b.addBox(hX - 0.011, 1.008, doorZ1 + 0.01, hX + 0.011, 1.03, doorZ1 + 0.052);
  b.addBeveledBox(hX, 0.95, doorZ1 + 0.054, 0.022, 0.168, 0.018, 0.004);
  // Thumb-latch paddle & square deadbolt rosette above escutcheon
  b.addBeveledBox(hX, 1.036, doorZ1 + 0.028, 0.02, 0.026, 0.024, 0.004);
  addFrontBeveledBlock(b, hX, 1.135, doorZ1 - 0.002, doorZ1 + 0.018, 0.044, 0.044, 0.006);

  // Horizontal hammered-iron Craftsman mail slot centered in upper lock rail area
  addFrontBeveledBlock(b, dCx, 1.52, doorZ1 - 0.002, doorZ1 + 0.018, 0.21, 0.058, 0.006);
  addFrontBeveledBlock(b, dCx, 1.52, doorZ1 + 0.014, doorZ1 + 0.028, 0.165, 0.026, 0.004);

  // 6. Vertical Flat Mullion & Narrow 4-Pane Stained-Glass Sidelight (X in [0.29, 0.63], OPEN PANES!)
  b.addBox(0.29, 0.042, zBack, 0.37, yDoorTop, 0.012);
  addFrontBeveledBlock(b, 0.33, (0.042 + yDoorTop) * 0.5, -0.01, 0.054, 0.088, yDoorTop - 0.042, 0.006);

  const sX0 = 0.37;
  const sX1 = 0.63;
  const sCx = (sX0 + sX1) * 0.5;
  const sZ = -0.106;
  const ySidePanelTop = 0.78;
  // Sidelight perimeter stiles, top rail, and solid lower wood kick panel
  b.addBox(sX0, 0.042, sZ - 0.022, sX0 + 0.034, yDoorTop, sZ + 0.022);
  b.addBox(sX1 - 0.034, 0.042, sZ - 0.022, sX1, yDoorTop, sZ + 0.022);
  b.addBox(sX0, yDoorTop - 0.042, sZ - 0.022, sX1, yDoorTop, sZ + 0.022);
  b.addBox(sX0, 0.042, sZ - 0.022, sX1, ySidePanelTop, sZ + 0.022);
  // Raised beveled Craftsman lower panel on sidelight + small cap ledge
  addFrontBeveledBlock(b, sCx, 0.41, sZ + 0.018, sZ + 0.034, 0.16, 0.54, 0.01);
  b.addBeveledBox(sCx, ySidePanelTop - 0.01, sZ + 0.032, 0.21, 0.032, 0.044, 0.005);

  // 3 crisp horizontal Craftsman muntins dividing the open sidelight into 4 stacked open panes!
  const sgY0 = ySidePanelTop;
  const sgY1 = yDoorTop - 0.042;
  for (let r = 1; r <= 3; r++) {
    const ry = sgY0 + ((sgY1 - sgY0) * r) / 4;
    b.addBox(sX0 + 0.032, ry - 0.01, sZ - 0.012, sX1 - 0.032, ry + 0.01, sZ + 0.012);
    b.addBox(sX0 + 0.032, ry - 0.005, sZ + 0.012, sX1 - 0.032, ry + 0.005, sZ + 0.017);
  }

  // 7. Bold Flat-Board Exterior Casings with Plinth Blocks & Tabbed Craftsman Head Entablature
  const casingW = 0.114;
  for (const s of [-1, 1] as const) {
    addCraftsmanFlatCasing(b, s * (hw + 0.006), 0.0, yDoorTop + 0.022, casingW, 0.058, s, true);
  }
  addCraftsmanTabbedHeadCap(b, W, yDoorTop + 0.016, {
    overhangX: 0.138,
    protrusionZ: 0.176,
    friezeH: 0.118,
    capH: 0.078,
    blockXs: [-(hw + 0.006), 0.33, hw + 0.006],
  });

  return b.build();
}

// ============================================================================
// 5. porch_col_craftsman_tapered_pier (0.62 x 2.75 x 0.62)
// ============================================================================

/**
 * Helper to add a battered beveled ashlar stone block seated into one face (`faceIdx = 0..3`)
 * of the tapered lower masonry pier. Rotates cleanly around Y so all 4 faces match identically.
 */
function addPierAshlarStoneBlock(
  b: MeshBuilder,
  faceIdx: number,
  uCenter: number,
  yBot: number,
  yTop: number,
  blockW: number,
  halfBot: number,
  halfTop: number,
  yPierBot: number,
  yPierTop: number,
  reliefD: number,
  bevel: number
): void {
  const tBot = (yBot - yPierBot) / (yPierTop - yPierBot);
  const tTop = (yTop - yPierBot) / (yPierTop - yPierBot);
  const zSurfBot = halfBot + (halfTop - halfBot) * tBot;
  const zSurfTop = halfBot + (halfTop - halfBot) * tTop;

  const hu = blockW * 0.5;
  const bv = Math.min(bevel, hu * 0.32, (yTop - yBot) * 0.32, reliefD * 0.55);

  const zBackBot = zSurfBot - 0.012;
  const zBackTop = zSurfTop - 0.012;
  const zMidBot = zSurfBot + reliefD - bv;
  const zMidTop = zSurfTop + reliefD - bv;
  const zFrontBot = zSurfBot + reliefD;
  const zFrontTop = zSurfTop + reliefD;

  // Rotate local (+Z face: x=u, y=y, z=z) by faceIdx * 90 deg around Y
  const rot = (u: number, y: number, z: number): Vec3 => {
    switch (faceIdx & 3) {
      case 0:
        return [u, y, z]; // +Z face
      case 1:
        return [z, y, -u]; // +X face
      case 2:
        return [-u, y, -z]; // -Z face
      default:
        return [-z, y, u]; // -X face
    }
  };

  // Back ring (seated inside pier)
  const kBL = rot(uCenter - hu, yBot, zBackBot);
  const kBR = rot(uCenter + hu, yBot, zBackBot);
  const kTR = rot(uCenter + hu, yTop, zBackTop);
  const kTL = rot(uCenter - hu, yTop, zBackTop);

  // Mid outer shoulder ring
  const mBL = rot(uCenter - hu, yBot, zMidBot);
  const mBR = rot(uCenter + hu, yBot, zMidBot);
  const mTR = rot(uCenter + hu, yTop, zMidTop);
  const mTL = rot(uCenter - hu, yTop, zMidTop);

  // Front beveled stone face ring
  const fBL = rot(uCenter - hu + bv, yBot + bv, zFrontBot);
  const fBR = rot(uCenter + hu - bv, yBot + bv, zFrontBot);
  const fTR = rot(uCenter + hu - bv, yTop - bv, zFrontTop);
  const fTL = rot(uCenter - hu + bv, yTop - bv, zFrontTop);

  // Front face
  b.addQuad(fBL, fBR, fTR, fTL);
  // 4 Bevel facets
  b.addQuad(mBL, mBR, fBR, fBL); // bottom bevel
  b.addQuad(fTL, fTR, mTR, mTL); // top bevel
  b.addQuad(fBR, mBR, mTR, fTR); // right bevel
  b.addQuad(mBL, fBL, fTL, mTL); // left bevel
  // 4 Side returns into pier core
  b.addQuad(kBL, kBR, mBR, mBL); // bottom side
  b.addQuad(mTL, mTR, kTR, kTL); // top side
  b.addQuad(mBR, kBR, kTR, mTR); // right side
  b.addQuad(kBL, mBL, mTL, kTL); // left side
}

/**
 * Helper to add a recessed Arts & Crafts wood panel trim frame on one sloped face (`faceIdx = 0..3`)
 * of the tapered square upper post.
 */
function addTaperedPostRecessedPanelFrame(
  b: MeshBuilder,
  faceIdx: number,
  yBot: number,
  yTop: number,
  wBot: number,
  wTop: number
): void {
  const rot = (u: number, y: number, z: number): Vec3 => {
    switch (faceIdx & 3) {
      case 0:
        return [u, y, z];
      case 1:
        return [z, y, -u];
      case 2:
        return [-u, y, -z];
      default:
        return [-z, y, u];
    }
  };

  const evalHalf = (y: number): number => {
    const t = (y - yBot) / (yTop - yBot);
    return (wBot + (wTop - wBot) * t) * 0.5;
  };

  const stileW = 0.044;
  const railBotH = 0.075;
  const railTopH = 0.075;
  const proj = 0.018; // raised stile/rail thickness proud of recessed panel core
  const bv = 0.008;

  // Build 4 framing strips (left stile, right stile, bottom rail, top rail) proud of the tapered panel core
  const y0 = yBot;
  const y1 = yBot + railBotH;
  const y2 = yTop - railTopH;
  const y3 = yTop;

  const addSlopedStrip = (
    ya: number,
    yb: number,
    uL0: number,
    uR0: number,
    uL1: number,
    uR1: number
  ) => {
    const z0 = evalHalf(ya);
    const z1 = evalHalf(yb);
    const zIn0 = z0 - 0.006;
    const zIn1 = z1 - 0.006;
    const zOut0 = z0 + proj;
    const zOut1 = z1 + proj;

    const aL = rot(uL0, ya, zOut0);
    const aR = rot(uR0, ya, zOut0);
    const bR = rot(uR1, yb, zOut1);
    const bL = rot(uL1, yb, zOut1);

    const iAL = rot(uL0, ya, zIn0);
    const iAR = rot(uR0, ya, zIn0);
    const iBR = rot(uR1, yb, zIn1);
    const iBL = rot(uL1, yb, zIn1);

    b.addQuad(aL, aR, bR, bL); // front
    b.addQuad(iAL, iAR, aR, aL); // bottom
    b.addQuad(bL, bR, iBR, iBL); // top
    b.addQuad(aR, iAR, iBR, bR); // right
    b.addQuad(iAL, aL, bL, iBL); // left
  };

  const h0 = evalHalf(y0);
  const h1 = evalHalf(y1);
  const h2 = evalHalf(y2);
  const h3 = evalHalf(y3);

  // Bottom rail across full face width
  addSlopedStrip(y0, y1, -h0, h0, -h1, h1);
  // Top rail across full face width
  addSlopedStrip(y2, y3, -h2, h2, -h3, h3);
  // Left battered stile
  addSlopedStrip(y1, y2, -h1, -h1 + stileW, -h2, -h2 + stileW);
  // Right battered stile
  addSlopedStrip(y1, y2, h1 - stileW, h1, h2 - stileW, h2);

  // Inner angled chamfer molding beads framing the recessed trapezoidal Craftsman panel
  const zIn1 = evalHalf(y1) + 0.001;
  const zIn2 = evalHalf(y2) + 0.001;
  const zLip1 = evalHalf(y1) + proj * 0.85;
  const zLip2 = evalHalf(y2) + proj * 0.85;

  const pBL = rot(-h1 + stileW + bv, y1 + bv, zIn1);
  const pBR = rot(h1 - stileW - bv, y1 + bv, zIn1);
  const pTR = rot(h2 - stileW - bv, y2 - bv, zIn2);
  const pTL = rot(-h2 + stileW + bv, y2 - bv, zIn2);

  const oBL = rot(-h1 + stileW, y1, zLip1);
  const oBR = rot(h1 - stileW, y1, zLip1);
  const oTR = rot(h2 - stileW, y2, zLip2);
  const oTL = rot(-h2 + stileW, y2, zLip2);

  // 4 inward-facing beveled panel molding chamfers catching crisp shadow
  b.addQuad(oBL, oBR, pBR, pBL); // bottom chamfer (faces +Y/+Z)
  b.addQuad(pTL, pTR, oTR, oTL); // top chamfer (faces -Y/+Z)
  b.addQuad(oTL, oBL, pBL, pTL); // left chamfer (faces +X/+Z)
  b.addQuad(pTR, pBR, oBR, oTR); // right chamfer (faces -X/+Z)
}

function buildCraftsmanTaperedPierPorchColumn(): RawMeshData {
  const b = new MeshBuilder();

  // 1. Grounded Water-Table Stone Plinth Base (Y in [0.0, 0.14], 0.62m -> 0.59m)
  addChamferedTaperedPrism(b, 0, 0, 0.0, 0.11, 0.62, 0.62, 0.016, 0.62, 0.62, 0.016, true, false);
  addChamferedTaperedPrism(b, 0, 0, 0.11, 0.145, 0.62, 0.62, 0.016, 0.592, 0.592, 0.014, false, true);

  // 2. Battered Masonry / Stone-Course Lower Pier Core (0.585m at Y=0.145 -> 0.465m at Y=1.22)
  const yPierBot = 0.145;
  const yPierTop = 1.22;
  const pierBotW = 0.582;
  const pierTopW = 0.462;
  addChamferedTaperedPrism(
    b,
    0,
    0,
    yPierBot,
    yPierTop,
    pierBotW,
    pierBotW,
    0.012,
    pierTopW,
    pierTopW,
    0.01,
    false,
    true
  );

  // 5 Horizontal Staggered Courses of Relief Ashlar / Dressed Stone Blocks on all 4 battered faces!
  const courses = 5;
  const courseSpan = (yPierTop - yPierBot - 0.03) / courses;
  const halfBot = pierBotW * 0.5;
  const halfTop = pierTopW * 0.5;

  for (let c = 0; c < courses; c++) {
    const cy0 = yPierBot + 0.016 + c * courseSpan;
    const cy1 = cy0 + courseSpan - 0.014;
    const tMid = ((cy0 + cy1) * 0.5 - yPierBot) / (yPierTop - yPierBot);
    const faceSpan = pierBotW + (pierTopW - pierBotW) * tMid - 0.022;
    const mortarGap = 0.014;

    for (let f = 0; f < 4; f++) {
      // Alternate running-bond 2-stone and 3-stone ashlar courses
      const pattern = (c + f) % 2;
      if (pattern === 0) {
        // 2 asymmetric dressed ashlar blocks (long quoin + shorter stone)
        const wA = faceSpan * 0.58 - mortarGap * 0.5;
        const wB = faceSpan * 0.42 - mortarGap * 0.5;
        const uA = -faceSpan * 0.5 + wA * 0.5;
        const uB = faceSpan * 0.5 - wB * 0.5;
        addPierAshlarStoneBlock(b, f, uA, cy0, cy1, wA, halfBot, halfTop, yPierBot, yPierTop, 0.022, 0.008);
        addPierAshlarStoneBlock(b, f, uB, cy0, cy1, wB, halfBot, halfTop, yPierBot, yPierTop, 0.018, 0.007);
      } else {
        // 3 coursed ashlar stones (left quoin, center header, right quoin)
        const wL = faceSpan * 0.34 - mortarGap * 0.66;
        const wM = faceSpan * 0.32 - mortarGap * 0.66;
        const wR = faceSpan * 0.34 - mortarGap * 0.66;
        const uL = -faceSpan * 0.5 + wL * 0.5;
        const uR = faceSpan * 0.5 - wR * 0.5;
        addPierAshlarStoneBlock(b, f, uL, cy0, cy1, wL, halfBot, halfTop, yPierBot, yPierTop, 0.021, 0.008);
        addPierAshlarStoneBlock(b, f, 0, cy0, cy1, wM, halfBot, halfTop, yPierBot, yPierTop, 0.017, 0.007);
        addPierAshlarStoneBlock(b, f, uR, cy0, cy1, wR, halfBot, halfTop, yPierBot, yPierTop, 0.023, 0.008);
      }
    }
  }

  // 3. Thick Overhanging Beveled Stone Cap Slab (Y in [1.22, 1.34])
  // Under-drip shadow bed fillet
  addChamferedTaperedPrism(b, 0, 0, 1.22, 1.242, 0.50, 0.50, 0.01, 0.515, 0.515, 0.01, true, false);
  // Thick overhanging square stone cap fascia (0.60m x 0.60m)
  addChamferedTaperedPrism(b, 0, 0, 1.242, 1.308, 0.60, 0.60, 0.018, 0.60, 0.60, 0.018, true, false);
  // Beveled water-shedding top cap wash tapering cleanly to the wood post plinth
  addChamferedTaperedPrism(b, 0, 0, 1.308, 1.342, 0.60, 0.60, 0.018, 0.43, 0.43, 0.014, false, true);

  // 4. Chunky Tapered Square Wood Craftsman Upper Post (Y in [1.342, 2.52])
  // Stepped molded wood plinth shoe resting on stone cap
  addChamferedTaperedPrism(b, 0, 0, 1.342, 1.396, 0.415, 0.415, 0.012, 0.415, 0.415, 0.012, true, false);
  addChamferedTaperedPrism(b, 0, 0, 1.396, 1.432, 0.415, 0.415, 0.012, 0.355, 0.355, 0.01, false, true);

  // Tapered wood core shaft (0.312m -> 0.232m, inset behind the 0.018m proud panel stiles -> outer face 0.348m -> 0.268m!)
  const yShaftBot = 1.425;
  const yShaftTop = 2.49;
  const coreBotW = 0.308;
  const coreTopW = 0.228;
  addChamferedTaperedPrism(b, 0, 0, yShaftBot, yShaftTop, coreBotW, coreBotW, 0.008, coreTopW, coreTopW, 0.006, false, false);

  // Recessed Arts & Crafts wood panel faces on all 4 tapered sides!
  for (let f = 0; f < 4; f++) {
    addTaperedPostRecessedPanelFrame(b, f, yShaftBot, yShaftTop, coreBotW, coreTopW);
  }

  // 5. Molded Neck Collar (Astragal Band + Craftsman Peg Dentils, Y in [2.49, 2.565])
  addChamferedTaperedPrism(b, 0, 0, 2.482, 2.502, 0.275, 0.275, 0.008, 0.314, 0.314, 0.01, true, false);
  addChamferedTaperedPrism(b, 0, 0, 2.502, 2.536, 0.314, 0.314, 0.01, 0.314, 0.314, 0.01, false, false);
  addChamferedTaperedPrism(b, 0, 0, 2.536, 2.564, 0.314, 0.314, 0.01, 0.272, 0.272, 0.008, false, true);

  // Subtle square Craftsman decorative neck blocks centered on each face below the capital
  for (const s of [-1, 1]) {
    b.addBeveledBox(0, 2.45, s * 0.144, 0.056, 0.042, 0.024, 0.005);
    b.addBeveledBox(s * 0.144, 2.45, 0, 0.024, 0.042, 0.056, 0.005);
  }

  // 6. Layered Square Abacus Capital (Y in [2.564, 2.75])
  // Stepped Arts & Crafts echinus flare
  addChamferedTaperedPrism(b, 0, 0, 2.564, 2.612, 0.278, 0.278, 0.008, 0.356, 0.356, 0.012, true, false);
  // Mid beveled cushion molding
  addChamferedTaperedPrism(b, 0, 0, 2.612, 2.648, 0.372, 0.372, 0.014, 0.388, 0.388, 0.014, true, false);
  // Wide square Craftsman abacus block
  addChamferedTaperedPrism(b, 0, 0, 2.648, 2.716, 0.432, 0.432, 0.016, 0.432, 0.432, 0.016, true, false);
  // Top porch-beam bearing plate finishing flush at Y = 2.75
  addChamferedTaperedPrism(b, 0, 0, 2.716, 2.75, 0.456, 0.456, 0.014, 0.456, 0.456, 0.014, true, true);

  return b.build();
}

// ============================================================================
// 6. orn_craftsman_knee_brace (0.22 x 0.85 x 0.88)
// ============================================================================

function buildCraftsmanKneeBrace(): RawMeshData {
  const b = new MeshBuilder();

  // Contract: X in [-0.11, +0.11], Y in [0, 0.85], wall mount at Z = 0, projecting to Z = +0.88.

  // 1. Molded Wall Mounting Ledger Backplate (Z in [-0.016, 0.026], Y in [0.05, 0.85])
  addFrontBeveledBlock(b, 0, 0.45, -0.016, 0.026, 0.21, 0.79, 0.008);

  // 2. Vertical Chamfered Timber Wall Post (Z in [0.0, 0.14], Y in [0.0, 0.85])
  // Main stop-chamfered timber shaft (Y in [0.11, 0.73])
  addOrientedChamferedBeam(b, [0, 0.105, 0.07], [0, 0.735, 0.07], 0.072, 0.072, 0.016, [1, 0, 0]);
  // Square mortise block at upper corner intersection (Y in [0.71, 0.85], Z in [0, 0.16])
  b.addBeveledBox(0, 0.78, 0.08, 0.162, 0.14, 0.16, 0.009);
  // Sculpted Arts & Crafts tapered timber pendant foot at base (Y in [0.0, 0.115])
  const footYZ: Vec2[] = [
    [0.0, 0.024],
    [0.0, 0.078],
    [0.024, 0.108],
    [0.052, 0.124],
    [0.088, 0.14],
    [0.12, 0.14],
    [0.12, 0.0],
    [0.02, 0.0],
  ];
  addExtrudedProfileX(b, -0.068, 0.068, footYZ, true);
  // Decorative side beveled cheek blocks on the pendant foot
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * 0.072, 0.085, 0.064, 0.024, 0.078, 0.092, 0.006);
  }

  // 3. Horizontal Top Lookout Beam (Y in [0.71, 0.85], Z in [0.0, 0.88]) with Beveled Scrolled Nose Tip!
  // Main chamfered horizontal beam body (Z in [0.12, 0.67])
  addOrientedChamferedBeam(b, [0, 0.78, 0.12], [0, 0.78, 0.67], 0.072, 0.07, 0.016, [0, 1, 0]);

  // Top eave bearing flange cleat (Y in [0.818, 0.85], Z in [0.0, 0.78])
  b.addBeveledBox(0, 0.834, 0.39, 0.194, 0.032, 0.78, 0.007);

  // Sculpted Arts & Crafts Scrolled Rafter-Tail Nose Tip (Z in [0.65, 0.88])
  // Smooth ogee-curved cutout underside finishing in a crisp Craftsman nose at Z = 0.88
  const noseYZ: Vec2[] = [
    [0.71, 0.65],
    [0.714, 0.688],
    [0.728, 0.722],
    [0.748, 0.752],
    [0.754, 0.788],
    [0.748, 0.822],
    [0.762, 0.854],
    [0.792, 0.876],
    [0.832, 0.88],
    [0.85, 0.866],
    [0.85, 0.65],
  ];
  addExtrudedProfileX(b, -0.056, 0.056, noseYZ, true);

  // Slightly inset beveled outer side cheeks along the scrolled nose for true 3D chamfer silhouette
  const noseCheekYZ: Vec2[] = [
    [0.722, 0.655],
    [0.736, 0.718],
    [0.762, 0.765],
    [0.766, 0.832],
    [0.796, 0.862],
    [0.838, 0.862],
    [0.838, 0.655],
  ];
  addExtrudedProfileX(b, -0.072, -0.054, noseCheekYZ, true);
  addExtrudedProfileX(b, 0.054, 0.072, noseCheekYZ, true);

  // 4. Stout 45° Diagonal Mortised Timber Brace Strut with Chamfered Edges & Curved Inner Haunches
  // Main heavy 45-degree chamfered timber strut spanning from lower wall post to lookout beam
  addOrientedChamferedBeam(b, [0, 0.175, 0.095], [0, 0.745, 0.665], 0.064, 0.064, 0.017, [1, 0, 0]);

  // Stepped Craftsman mortise haunch collars where diagonal strut seats into vertical post & top beam
  b.addBeveledBox(0, 0.215, 0.135, 0.156, 0.118, 0.115, 0.01);
  b.addBeveledBox(0, 0.715, 0.61, 0.156, 0.102, 0.145, 0.01);

  // Inner sculpted arched haunch fillet tucked neatly into the top inner acute joint (Z=0.14..0.28, Y=0.58..0.72)
  const cornerHaunchYZ: Vec2[] = [
    [0.57, 0.132],
    [0.61, 0.142],
    [0.648, 0.164],
    [0.682, 0.198],
    [0.706, 0.238],
    [0.718, 0.28],
    [0.718, 0.132],
  ];
  addExtrudedProfileX(b, -0.05, 0.05, cornerHaunchYZ, true);

  // Outer carved stepped Craftsman shoulder blocks at the diagonal brace ends
  b.addBeveledBox(0, 0.16, 0.165, 0.118, 0.058, 0.068, 0.008);
  b.addBeveledBox(0, 0.685, 0.685, 0.118, 0.068, 0.058, 0.008);

  // 5. Protruding Oak Dowel Peg Bosses (12 Chamfered Timber Pegs protruding symmetrically on ±X!)
  // Authentic pinned Arts & Crafts mortise-and-tenon joinery pegs
  const pegLocations: readonly Vec2[] = [
    // Upper corner post-to-beam mortise joint (2 pegs)
    [0.758, 0.062],
    [0.802, 0.104],
    // Lower wall-post to diagonal-brace mortise joint (2 pegs)
    [0.192, 0.108],
    [0.242, 0.158],
    // Upper beam to diagonal-brace mortise joint (2 pegs)
    [0.742, 0.592],
    [0.778, 0.642],
  ];
  for (const [py, pz] of pegLocations) {
    // Full through-dowel rod protruding cleanly out both -X and +X timber faces
    addOrientedChamferedBeam(b, [-0.104, py, pz], [0.104, py, pz], 0.015, 0.015, 0.005, [0, 1, 0]);
    // Chamfered oak peg end-caps catching crisp highlights
    for (const s of [-1, 1]) {
      b.addBeveledBox(s * 0.103, py, pz, 0.014, 0.026, 0.026, 0.005);
    }
  }

  // 6. Subtle Wrought-Iron Craftsman Gusset Tie-Plates & Pyramid Bolt Heads on Both Sides
  for (const s of [-1, 1]) {
    // Vertical iron tie strap near top corner post-beam joint
    b.addBeveledBox(s * 0.079, 0.78, 0.215, 0.012, 0.054, 0.145, 0.003);
    // Twin forged square bolt heads on each strap
    b.addBeveledBox(s * 0.088, 0.78, 0.175, 0.014, 0.022, 0.022, 0.004);
    b.addBeveledBox(s * 0.088, 0.78, 0.255, 0.014, 0.022, 0.022, 0.004);

    // Lower wall-anchor iron strap & bolt heads
    b.addBeveledBox(s * 0.079, 0.34, 0.068, 0.012, 0.118, 0.052, 0.003);
    b.addBeveledBox(s * 0.088, 0.312, 0.068, 0.014, 0.022, 0.022, 0.004);
    b.addBeveledBox(s * 0.088, 0.368, 0.068, 0.014, 0.022, 0.022, 0.004);
  }

  return b.build();
}

// ============================================================================
// 7. win_foursquare_paired_craftsman (1.58 x 1.54 x 0.32)
// ============================================================================

function buildFoursquarePairedCraftsmanWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.58;
  const H = 1.54;
  const hw = W * 0.5;
  const embedDepth = 0.16;
  const yBase = 0.024;
  const sashH = H - 0.056;

  // Twin equal Craftsman double-hung bays inside [-0.75, +0.75] separated by a crisp flat vertical mullion
  const innerSpan = W - 0.08; // 1.50
  const mullionW = 0.11;
  const bayW = (innerSpan - mullionW) * 0.5; // 0.695
  const bayCx = (mullionW + bayW) * 0.5; // 0.4025

  // 1. Twin Side-by-Side 3-Lite-Over-1 Craftsman Double-Hung Sashes (ALL OPEN PANES!)
  // Upper sashes each divided by 2 vertical muntins (3 open vertical lites); lower sashes open 1-pane with cam locks
  for (const s of [-1, 1]) {
    addCraftsmanDoubleHungSash(b, s * bayCx, yBase, bayW, sashH, {
      embedDepth,
      upperLites: 3,
      meetingRatio: 0.52,
      bevelSash: false,
    });
  }

  // 2. Crisp Flat Vertical Central Mullion Post Separating the Twin Sashes
  b.addBox(-mullionW * 0.5, yBase, -embedDepth, mullionW * 0.5, yBase + sashH, 0.012);
  // Bold flat-board Craftsman exterior mullion cover with subtle front chamfer
  addFrontBeveledBlock(
    b,
    0,
    yBase + sashH * 0.5,
    -0.01,
    0.056,
    mullionW + 0.014,
    sashH + 0.008,
    0.006
  );
  // Twin side shadow stops flanking the central mullion reveal
  for (const s of [-1, 1]) {
    const sx = s * (mullionW * 0.5 + 0.006);
    b.addBox(sx - 0.007, yBase, -0.026, sx + 0.007, yBase + sashH, 0.028);
  }
  // Raised vertical Arts & Crafts center batten bead + head/base mullion cap blocks
  addFrontBeveledBlock(b, 0, yBase + sashH * 0.5, 0.052, 0.068, 0.034, sashH - 0.032, 0.005);
  addFrontBeveledBlock(b, 0, yBase + sashH - 0.068, 0.052, 0.074, 0.062, 0.052, 0.006);
  addFrontBeveledBlock(b, 0, yBase + 0.052, 0.052, 0.074, 0.062, 0.048, 0.006);

  // 3. Bold Flat-Board Craftsman Side Casings with Outer Backband & Upper Corner Peg Blocks
  const casingW = 0.108;
  for (const s of [-1, 1] as const) {
    addCraftsmanFlatCasing(b, s * (hw + 0.014), yBase - 0.004, H - 0.01, casingW, 0.054, s, false);
    addFrontBeveledBlock(b, s * (hw + 0.014), H - 0.092, 0.048, 0.07, 0.046, 0.046, 0.006);
  }

  // 4. Tabbed / "Eared" Craftsman Head Lintel Cap with Overhanging Drip Crown
  addCraftsmanTabbedHeadCap(b, W, H - 0.016, {
    overhangX: 0.132,
    protrusionZ: 0.158,
    friezeH: 0.106,
    capH: 0.068,
    blockXs: [-(hw + 0.014), 0, hw + 0.014],
  });

  // 5. Continuous Deep Beveled Cream Limestone Sill & Apron with 3 Chunky Craftsman Corbel Blocks
  addCraftsmanSillAndApron(b, W, yBase, {
    embedDepth,
    protrusionZ: 0.156,
    overhangX: 0.112,
    corbelXs: [-(hw - 0.02), 0, hw - 0.02],
  });

  // Continuous proud limestone lug-sill under-drip ledge accentuating Foursquare stone masonry
  const lugHalf = hw + 0.12;
  const lugYZ: Vec2[] = [
    [yBase - 0.074, -0.014],
    [yBase - 0.074, 0.132],
    [yBase - 0.064, 0.144],
    [yBase - 0.058, 0.144],
    [yBase - 0.058, -0.014],
  ];
  addExtrudedProfileX(b, -lugHalf, lugHalf, lugYZ, true);

  return b.build();
}

// ============================================================================
// 8. win_foursquare_accent_square (0.76 x 0.86 x 0.30)
// ============================================================================

function buildFoursquareAccentSquareWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 0.76;
  const H = 0.86;
  const hw = W * 0.5;
  const embedDepth = 0.15;
  const yBase = 0.024;
  const openW = W - 0.08; // 0.68
  const openHW = openW * 0.5; // 0.34
  const sashH = H - 0.056; // 0.804
  const yTop = yBase + sashH;
  const zBack = -embedDepth;
  const jambT = 0.03;

  // 1. Recessed Outer Jamb Box & Perimeter Casement Stops
  b.addBox(-openHW, yBase, zBack, -openHW + jambT, yTop, -0.01);
  b.addBox(openHW - jambT, yBase, zBack, openHW, yTop, -0.01);
  b.addBox(-openHW + jambT, yTop - jambT, zBack, openHW - jambT, yTop, -0.01);
  b.addBox(-openHW + jambT, yBase, zBack, openHW - jambT, yBase + 0.024, -0.01);

  // Subtle recessed wood casement stops along jamb reveal
  for (const s of [-1, 1]) {
    const sx = s * (openHW - jambT - 0.005);
    b.addBox(sx - 0.005, yBase + 0.024, -0.066, sx + 0.005, yTop - jambT, -0.052);
  }
  b.addBox(
    -openHW + jambT,
    yTop - jambT - 0.01,
    -0.066,
    openHW - jambT,
    yTop - jambT,
    -0.052
  );

  // 2. Recessed Craftsman Casement Sash with 3-over-1 Upper Muntin Grid (100% OPEN PANES!)
  const sZ = -0.092;
  const sD = 0.04;
  const inHW = openHW - jambT; // 0.31
  const inBot = yBase + 0.024;
  const inTop = yTop - jambT;
  const inMidY = (inBot + inTop) * 0.5;
  const stileW = 0.042;
  const topRailH = 0.044;
  const botRailH = 0.052;

  // Beveled perimeter casement stiles & rails
  b.addBeveledBox(-inHW + stileW * 0.5, inMidY, sZ, stileW, inTop - inBot, sD, 0.004);
  b.addBeveledBox(inHW - stileW * 0.5, inMidY, sZ, stileW, inTop - inBot, sD, 0.004);
  b.addBeveledBox(0, inTop - topRailH * 0.5, sZ, inHW * 2 - 0.002, topRailH, sD, 0.004);
  b.addBeveledBox(0, inBot + botRailH * 0.5, sZ, inHW * 2 - 0.002, botRailH, sD, 0.004);

  // Sloped casement bottom weather-drip bar along exterior of bottom rail
  const dripYZ: Vec2[] = [
    [inBot + 0.006, sZ + sD * 0.5 - 0.002],
    [inBot + 0.006, sZ + sD * 0.5 + 0.022],
    [inBot + 0.016, sZ + sD * 0.5 + 0.022],
    [inBot + 0.028, sZ + sD * 0.5 - 0.002],
  ];
  addExtrudedProfileX(b, -inHW + 0.008, inHW - 0.008, dripYZ, true);

  // Signature 3-over-1 Craftsman casement muntin grid (1 horizontal transom bar + 2 upper vertical muntins -> 3 open upper lites + 1 open lower lite!)
  const clearX0 = -inHW + stileW;
  const clearX1 = inHW - stileW;
  const clearW = clearX1 - clearX0;
  const clearY0 = inBot + botRailH;
  const clearY1 = inTop - topRailH;
  const transomY = clearY0 + (clearY1 - clearY0) * 0.64;

  // Beveled horizontal Craftsman transom muntin bar
  b.addBeveledBox(0, transomY, sZ, clearW + 0.008, 0.024, 0.028, 0.004);

  // 2 crisp profiled vertical Craftsman muntins across upper band -> 3 open upper panes!
  for (let i = 1; i <= 2; i++) {
    const mx = clearX0 + (clearW * i) / 3;
    b.addBox(mx - 0.008, transomY + 0.01, sZ - 0.012, mx + 0.008, clearY1 + 0.004, sZ + 0.012);
    b.addBox(mx - 0.004, transomY + 0.01, sZ + 0.012, mx + 0.004, clearY1 + 0.004, sZ + 0.017);
  }

  // Subtle exterior glazing bead stops strictly on perimeter stiles (0 occlusion in open glass!)
  b.addBox(clearX0 - 0.008, clearY0, sZ + 0.016, clearX0 + 0.004, clearY1, sZ + 0.024);
  b.addBox(clearX1 - 0.004, clearY0, sZ + 0.016, clearX1 + 0.008, clearY1, sZ + 0.024);

  // Compact Craftsman bronze casement hinges (left stile) & latch/turn-handle (right stile)
  const hingeX = -inHW + 0.016;
  for (const hy of [inBot + 0.14, inTop - 0.14]) {
    b.addBeveledBox(hingeX, hy, sZ + sD * 0.5 + 0.008, 0.018, 0.056, 0.016, 0.003);
  }
  const latchX = inHW - stileW * 0.5;
  b.addBeveledBox(latchX, inMidY - 0.04, sZ + sD * 0.5 + 0.008, 0.024, 0.078, 0.014, 0.003);
  b.addBeveledBox(latchX, inMidY - 0.06, sZ + sD * 0.5 + 0.022, 0.014, 0.046, 0.018, 0.003);

  // 3. Crisp Flat-Board Craftsman Side Casings with Outer Backband & Shoulder Peg Blocks
  const casingW = 0.092;
  for (const s of [-1, 1] as const) {
    addCraftsmanFlatCasing(b, s * (hw + 0.008), yBase - 0.004, H - 0.012, casingW, 0.048, s, false);
    addFrontBeveledBlock(b, s * (hw + 0.008), H - 0.076, 0.044, 0.064, 0.038, 0.038, 0.005);
  }

  // 4. Flat-Board Header Frieze & Overhanging Beveled Drip-Cap Crown
  addCraftsmanTabbedHeadCap(b, W, H - 0.016, {
    overhangX: 0.106,
    protrusionZ: 0.146,
    friezeH: 0.088,
    capH: 0.058,
    blockXs: [-(hw + 0.008), hw + 0.008],
  });

  // 5. Proud Thick Beveled Limestone Sill Block (Brick Foursquare Lug-Sill Signature!)
  const sillHalf = hw + 0.108;
  const sillPZ = 0.15;
  const stoneSillYZ: Vec2[] = [
    [yBase - 0.096, -embedDepth],
    [yBase - 0.096, sillPZ - 0.038],
    [yBase - 0.086, sillPZ - 0.028], // crisp rainwater drip groove kerf
    [yBase - 0.096, sillPZ - 0.016],
    [yBase - 0.092, sillPZ - 0.006], // lower front bevel
    [yBase - 0.082, sillPZ],
    [yBase - 0.026, sillPZ], // thick proud limestone vertical face
    [yBase - 0.016, sillPZ - 0.01], // upper chamfered arris
    [yBase + 0.004, 0.0], // positive water-shedding wash slope
    [yBase + 0.004, -embedDepth],
  ];
  addExtrudedProfileX(b, -sillHalf, sillHalf, stoneSillYZ, true);

  // Subtle side limestone lug-sill stool shoulders framing the brick reveal
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(
      b,
      s * (hw + 0.056),
      yBase - 0.046,
      0.01,
      sillPZ - 0.008,
      0.088,
      0.082,
      0.007
    );
  }

  // Compact Arts & Crafts under-sill bed apron & twin stepped stone/trim corbel blocks
  const apronHalf = hw + 0.084;
  const apronYZ: Vec2[] = [
    [yBase - 0.152, -0.012],
    [yBase - 0.152, 0.044],
    [yBase - 0.142, 0.054],
    [yBase - 0.094, 0.054],
    [yBase - 0.094, -0.012],
  ];
  addExtrudedProfileX(b, -apronHalf, apronHalf, apronYZ, true);

  for (const s of [-1, 1]) {
    const cx = s * (hw + 0.006);
    b.addBeveledBox(cx, yBase - 0.122, 0.068, 0.076, 0.058, 0.104, 0.006);
    b.addBeveledBox(cx, yBase - 0.168, 0.05, 0.062, 0.04, 0.072, 0.005);
  }

  return b.build();
}

// ============================================================================
// Exported 1900s American Foursquare & 1910s Craftsman Bungalow Catalog Entries
// ============================================================================

export const FOURSQUARE_CRAFTSMAN_ENTRIES: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'win_craftsman_tripartite_6over1',
      name: '1910s Craftsman Tripartite Picture Window with 3-over-1 Sidelights',
      category: 'window',
      tags: ['craftsman_1910s', 'foursquare_1900s', 'single_family', 'historical', 'tripartite', 'living_room'],
      eraRange: [1900, 1930],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_craftsman_tripartite_6over1',
        params: {},
      },
      bounds: { width: 2.15, height: 1.52, depth: 0.34 },
      embedDepth: 0.17,
      protrusionDepth: 0.17,
      cutout: { width: 2.06, height: 1.46, offsetY: 0 },
      sockets: [],
      defaultColor: [0.93, 0.9, 0.83],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildCraftsmanTripartite6Over1Window(),
  },
  {
    manifest: {
      id: 'win_craftsman_single_4over1',
      name: '1910s Craftsman & Foursquare 4-over-1 Double-Hung Window',
      category: 'window',
      tags: ['craftsman_1910s', 'foursquare_1900s', 'single_family', 'historical', 'double_hung'],
      eraRange: [1900, 1930],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_craftsman_single_4over1',
        params: {},
      },
      bounds: { width: 0.98, height: 1.56, depth: 0.32 },
      embedDepth: 0.16,
      protrusionDepth: 0.16,
      cutout: { width: 0.9, height: 1.48, offsetY: 0 },
      sockets: [],
      defaultColor: [0.93, 0.9, 0.83],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildCraftsmanSingle4Over1Window(),
  },
  {
    manifest: {
      id: 'win_foursquare_dormer_triple',
      name: '1900s American Foursquare Triple-Ganged Attic Hip-Dormer Window',
      category: 'window',
      tags: ['foursquare_1900s', 'craftsman_1910s', 'single_family', 'historical', 'dormer'],
      eraRange: [1900, 1930],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_foursquare_dormer_triple',
        params: {},
      },
      bounds: { width: 2.1, height: 1.12, depth: 0.3 },
      embedDepth: 0.15,
      protrusionDepth: 0.15,
      cutout: { width: 2.02, height: 1.06, offsetY: 0 },
      sockets: [],
      defaultColor: [0.93, 0.9, 0.83],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildFoursquareDormerTripleWindow(),
  },
  {
    manifest: {
      id: 'door_craftsman_dentil_3lite',
      name: '1910s Arts & Crafts 3-Lite Dentil-Shelf Front Door with 4-Pane Sidelight',
      category: 'door',
      tags: ['craftsman_1910s', 'foursquare_1900s', 'single_family', 'historical', 'craftsman_door'],
      eraRange: [1900, 1930],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_craftsman_dentil_3lite',
        params: {},
      },
      bounds: { width: 1.42, height: 2.34, depth: 0.36 },
      embedDepth: 0.18,
      protrusionDepth: 0.18,
      cutout: { width: 1.32, height: 2.26, offsetY: 0 },
      sockets: [],
      defaultColor: [0.42, 0.28, 0.18],
      roughness: 0.58,
      metalness: 0.06,
    },
    generate: () => buildCraftsmanDentil3LiteDoor(),
  },
  {
    manifest: {
      id: 'porch_col_craftsman_tapered_pier',
      name: '1910s Craftsman Battered Masonry Pier & Tapered Wood Porch Column',
      category: 'porch_column',
      tags: ['craftsman_1910s', 'foursquare_1900s', 'single_family', 'historical', 'tapered_pier'],
      eraRange: [1900, 1930],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'porch_col_craftsman_tapered_pier',
        params: {},
      },
      bounds: { width: 0.62, height: 2.75, depth: 0.62 },
      embedDepth: 0.0,
      protrusionDepth: 0.62,
      sockets: [],
      defaultColor: [0.91, 0.88, 0.81],
      roughness: 0.62,
      metalness: 0.02,
    },
    generate: () => buildCraftsmanTaperedPierPorchColumn(),
  },
  {
    manifest: {
      id: 'orn_craftsman_knee_brace',
      name: '1910s Craftsman Timber Gable Knee-Brace Bracket with Pegged Mortise',
      category: 'cornice_bracket',
      tags: ['craftsman_1910s', 'single_family', 'historical', 'knee_brace'],
      eraRange: [1900, 1930],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'orn_craftsman_knee_brace',
        params: {},
      },
      bounds: { width: 0.22, height: 0.85, depth: 0.88 },
      embedDepth: 0.02,
      protrusionDepth: 0.88,
      sockets: [],
      defaultColor: [0.91, 0.88, 0.81],
      roughness: 0.6,
      metalness: 0.04,
    },
    generate: () => buildCraftsmanKneeBrace(),
  },
  {
    manifest: {
      id: 'win_foursquare_paired_craftsman',
      name: '1910s Foursquare Paired Craftsman 3-over-1 Double-Hung Window',
      category: 'window',
      tags: ['foursquare_1900s', 'craftsman_1910s', 'single_family', 'historical', 'paired_sash'],
      eraRange: [1900, 1930],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_foursquare_paired_craftsman',
        params: {},
      },
      bounds: { width: 1.58, height: 1.54, depth: 0.32 },
      embedDepth: 0.16,
      protrusionDepth: 0.16,
      cutout: { width: 1.5, height: 1.46, offsetY: 0 },
      sockets: [],
      defaultColor: [0.95, 0.92, 0.8],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildFoursquarePairedCraftsmanWindow(),
  },
  {
    manifest: {
      id: 'win_foursquare_accent_square',
      name: '1910s Brick Foursquare Square Craftsman Stairwell Accent Window',
      category: 'window',
      tags: ['foursquare_1900s', 'craftsman_1910s', 'single_family', 'historical', 'accent_square'],
      eraRange: [1900, 1930],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_foursquare_accent_square',
        params: {},
      },
      bounds: { width: 0.76, height: 0.86, depth: 0.3 },
      embedDepth: 0.15,
      protrusionDepth: 0.15,
      cutout: { width: 0.68, height: 0.78, offsetY: 0 },
      sockets: [],
      defaultColor: [0.95, 0.92, 0.8],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildFoursquareAccentSquareWindow(),
  },
];
