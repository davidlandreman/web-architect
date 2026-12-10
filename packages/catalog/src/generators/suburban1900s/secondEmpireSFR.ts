import {
  MeshBuilder,
  makeTransformMatrix,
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
 * Normalizes winding so all side quads and ear-clipped end caps face strictly outward.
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
 * Extrude a closed 2D `[x, y]` cross-section along Z from `z0` to `z1` (`z1 > z0`).
 * Normalizes winding so all side quads and front/back caps face strictly outward.
 */
function addExtrudedProfileZ(
  b: MeshBuilder,
  z0: number,
  z1: number,
  profileXY: readonly Vec2[],
  capEnds = true
): void {
  if (z1 <= z0 + 1e-6 || profileXY.length < 3) return;
  const pts: Vec2[] =
    signedArea2D(profileXY) > 0 ? [...profileXY] : [...profileXY].reverse();

  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % n];
    if (Math.hypot(x1 - x0, y1 - y0) < 1e-6) continue;
    b.addQuad([x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]);
  }

  if (capEnds) {
    const tris = triangulateSimple2D(pts);
    for (const [i0, i1, i2] of tris) {
      const [x0, y0] = pts[i0];
      const [x1, y1] = pts[i1];
      const [x2, y2] = pts[i2];
      b.addFlatTri([x0, y0, z1], [x1, y1, z1], [x2, y2, z1]);
      b.addFlatTri([x0, y0, z0], [x2, y2, z0], [x1, y1, z0]);
    }
  }
}

/**
 * Sweep a closed 2D cross-section `[radialOffset, z]` along an elliptical or circular arch
 * in the XY plane from `thetaStart` to `thetaEnd` (`thetaEnd > thetaStart`).
 */
function addArchMoldingStrip(
  b: MeshBuilder,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  thetaStart: number,
  thetaEnd: number,
  segments: number,
  profileRZ: readonly Vec2[],
  capEnds = true
): void {
  if (segments < 1 || profileRZ.length < 3 || thetaEnd <= thetaStart + 1e-6) return;
  const pts: Vec2[] =
    signedArea2D(profileRZ) > 0 ? [...profileRZ] : [...profileRZ].reverse();
  const m = pts.length;

  const evalRing = (theta: number): Vec3[] => {
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    const bx = cx + rx * ct;
    const by = cy + ry * st;
    let nx = ry * ct;
    let ny = rx * st;
    const nLen = Math.hypot(nx, ny) || 1;
    nx /= nLen;
    ny /= nLen;
    const ring: Vec3[] = [];
    for (let j = 0; j < m; j++) {
      const [rOff, zVal] = pts[j];
      ring.push([bx + nx * rOff, by + ny * rOff, zVal]);
    }
    return ring;
  };

  let prevRing = evalRing(thetaStart);
  const firstRing = prevRing;

  for (let s = 1; s <= segments; s++) {
    const t = thetaStart + ((thetaEnd - thetaStart) * s) / segments;
    const currRing = evalRing(t);
    for (let j = 0; j < m; j++) {
      const jNext = (j + 1) % m;
      b.addQuad(prevRing[j], currRing[j], currRing[jNext], prevRing[jNext]);
    }
    prevRing = currRing;
  }

  if (capEnds) {
    const tris = triangulateSimple2D(pts);
    for (const [i0, i1, i2] of tris) {
      b.addFlatTri(firstRing[i0], firstRing[i1], firstRing[i2]);
      b.addFlatTri(prevRing[i0], prevRing[i2], prevRing[i1]);
    }
  }
}

/**
 * Add an oriented rectangular bar between 3D points `p0` and `p1` with half-width `hw`
 * and half-thickness `ht`.
 */
function addOrientedBar(
  b: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  hw: number,
  ht: number,
  upHint: Vec3 = [0, 0, 1]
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

  const corner = (base: Vec3, su: number, sv: number): Vec3 => [
    base[0] + ux * (su * hw) + vx * (sv * ht),
    base[1] + uy * (su * hw) + vy * (sv * ht),
    base[2] + uz * (su * hw) + vz * (sv * ht),
  ];

  const a0 = corner(p0, -1, -1);
  const a1 = corner(p0, 1, -1);
  const a2 = corner(p0, 1, 1);
  const a3 = corner(p0, -1, 1);
  const b0 = corner(p1, -1, -1);
  const b1 = corner(p1, 1, -1);
  const b2 = corner(p1, 1, 1);
  const b3 = corner(p1, -1, 1);

  b.addQuad(a0, a1, b1, b0);
  b.addQuad(a1, a2, b2, b1);
  b.addQuad(a2, a3, b3, b2);
  b.addQuad(a3, a0, b0, b3);
  b.addQuad(a3, a2, a1, a0);
  b.addQuad(b0, b1, b2, b3);
}

/** Add a front-beveled rectangular block anchored at `zBack` and projecting to `zFront`. */
function addFrontBeveledBlock(
  b: MeshBuilder,
  cx: number,
  cy: number,
  zBack: number,
  zFront: number,
  w: number,
  h: number,
  bevel = 0.012
): void {
  const depth = zFront - zBack;
  if (depth <= 1e-5 || w <= 1e-5 || h <= 1e-5) return;
  const bv = Math.min(bevel, w * 0.28, h * 0.28, depth * 0.48);
  const hw = w * 0.5;
  const hh = h * 0.5;
  const iw = hw - bv;
  const ih = hh - bv;
  const zMid = zFront - bv;

  // Back face (-Z)
  b.addQuad(
    [cx + hw, cy - hh, zBack],
    [cx - hw, cy - hh, zBack],
    [cx - hw, cy + hh, zBack],
    [cx + hw, cy + hh, zBack]
  );
  // 4 straight sides
  b.addQuad([cx - hw, cy - hh, zBack], [cx + hw, cy - hh, zBack], [cx + hw, cy - hh, zMid], [cx - hw, cy - hh, zMid]);
  b.addQuad([cx + hw, cy - hh, zBack], [cx + hw, cy + hh, zBack], [cx + hw, cy + hh, zMid], [cx + hw, cy - hh, zMid]);
  b.addQuad([cx + hw, cy + hh, zBack], [cx - hw, cy + hh, zBack], [cx - hw, cy + hh, zMid], [cx + hw, cy + hh, zMid]);
  b.addQuad([cx - hw, cy + hh, zBack], [cx - hw, cy - hh, zBack], [cx - hw, cy - hh, zMid], [cx - hw, cy + hh, zMid]);
  // 4 beveled slopes
  b.addQuad([cx - hw, cy - hh, zMid], [cx + hw, cy - hh, zMid], [cx + iw, cy - ih, zFront], [cx - iw, cy - ih, zFront]);
  b.addQuad([cx + hw, cy - hh, zMid], [cx + hw, cy + hh, zMid], [cx + iw, cy + ih, zFront], [cx + iw, cy - ih, zFront]);
  b.addQuad([cx + hw, cy + hh, zMid], [cx - hw, cy + hh, zMid], [cx - iw, cy + ih, zFront], [cx + iw, cy + ih, zFront]);
  b.addQuad([cx - hw, cy + hh, zMid], [cx - hw, cy - hh, zMid], [cx - iw, cy - ih, zFront], [cx - iw, cy + ih, zFront]);
  // Front face (+Z)
  b.addQuad([cx - iw, cy - ih, zFront], [cx + iw, cy - ih, zFront], [cx + iw, cy + ih, zFront], [cx - iw, cy + ih, zFront]);
}

/** Add a horizontal cylinder/frustum aligned along the Z axis (outward-wound). */
function addHorizontalCylinderZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  rBack: number,
  rFront: number,
  segments = 10,
  capEnds = true
): void {
  if (z1 <= z0 + 1e-6 || segments < 3) return;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    const p00: Vec3 = [cx + c0 * rBack, cy + s0 * rBack, z0];
    const p10: Vec3 = [cx + c1 * rBack, cy + s1 * rBack, z0];
    const p11: Vec3 = [cx + c1 * rFront, cy + s1 * rFront, z1];
    const p01: Vec3 = [cx + c0 * rFront, cy + s0 * rFront, z1];
    b.addQuad(p00, p10, p11, p01);
    if (capEnds) {
      if (rFront > 1e-5) b.addFlatTri([cx, cy, z1], p01, p11);
      if (rBack > 1e-5) b.addFlatTri([cx, cy, z0], p10, p00);
    }
  }
}

/** Add a horizontal cylinder aligned along the X axis (outward-wound, great for rolled volute eyes). */
function addHorizontalCylinderX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  r: number,
  segments = 8,
  capEnds = true
): void {
  if (x1 <= x0 + 1e-6 || r <= 1e-5 || segments < 3) return;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    const p00: Vec3 = [x0, cy + c0 * r, cz + s0 * r];
    const p01: Vec3 = [x0, cy + c1 * r, cz + s1 * r];
    const p11: Vec3 = [x1, cy + c1 * r, cz + s1 * r];
    const p10: Vec3 = [x1, cy + c0 * r, cz + s0 * r];
    b.addQuad(p00, p01, p11, p10);
    if (capEnds) {
      b.addFlatTri([x1, cy, cz], p10, p11);
      b.addFlatTri([x0, cy, cz], p01, p00);
    }
  }
}

// ============================================================================
// Shared Second Empire Trim, Console, Pilaster & Arched Sash Sub-Assemblies
// ============================================================================

/**
 * Second Empire fluted vertical casing or pilaster with molded plinth base,
 * crisp proud vertical reeded ribs separating recessed flutes, and molded capital block.
 */
function addSecondEmpireFlutedPilaster(
  b: MeshBuilder,
  cx: number,
  yBot: number,
  yTop: number,
  width: number,
  zBack: number,
  zFront: number,
  fluteCount = 3,
  includeBase = true,
  includeCap = true
): void {
  const hw = width * 0.5;
  const baseH = includeBase ? Math.min(0.11, (yTop - yBot) * 0.14) : 0;
  const capH = includeCap ? Math.min(0.085, (yTop - yBot) * 0.12) : 0;
  const shaftBot = yBot + baseH;
  const shaftTop = yTop - capH;

  // Recessed shaft backing plate
  const zRecess = zFront - 0.016;
  b.addBox(cx - hw, shaftBot, zBack, cx + hw, shaftTop, zRecess);

  // Proud vertical reeded ribs creating crisp recessed flutes
  const ribCount = fluteCount + 1;
  const ribW = width / (fluteCount * 2.3 + 1.0);
  for (let i = 0; i < ribCount; i++) {
    const t = i / (ribCount - 1);
    const rx = cx - (hw - ribW * 0.5) + t * (width - ribW);
    b.addBox(rx - ribW * 0.5, shaftBot + 0.008, zRecess - 0.002, rx + ribW * 0.5, shaftTop - 0.008, zFront);
  }

  // Horizontal stop moldings framing flutes
  b.addBox(cx - hw - 0.005, shaftBot, zRecess - 0.002, cx + hw + 0.005, shaftBot + 0.016, zFront + 0.006);
  b.addBox(cx - hw - 0.005, shaftTop - 0.016, zRecess - 0.002, cx + hw + 0.005, shaftTop, zFront + 0.006);

  if (includeBase) {
    addFrontBeveledBlock(b, cx, yBot + baseH * 0.5, zBack, zFront + 0.014, width + 0.018, baseH, 0.007);
  }
  if (includeCap) {
    // Astragal neck + stepped overhanging impost capital
    b.addBox(cx - hw - 0.008, shaftTop, zBack, cx + hw + 0.008, shaftTop + capH * 0.38, zFront + 0.016);
    addFrontBeveledBlock(
      b,
      cx,
      shaftTop + capH * 0.72,
      zBack,
      zFront + 0.032,
      width + 0.034,
      capH * 0.58,
      0.008
    );
  }
}

/**
 * Carved Second Empire S-scroll drop console / corbel bracket with stepped cheeks,
 * central beaded spine rib, and rolled top & bottom volute eyes.
 */
function addSecondEmpireScrollConsole(
  b: MeshBuilder,
  cx: number,
  yBot: number,
  yTop: number,
  zBack: number,
  zFront: number,
  width: number,
  includeVoluteEyes = true
): void {
  const h = yTop - yBot;
  const d = zFront - zBack;
  const hw = width * 0.5;
  if (h <= 0.02 || d <= 0.02) return;

  // Classic S-curve Italianate / Second Empire console side profile in [y, z]
  const profileYZ: Vec2[] = [
    [yBot, zBack],
    [yBot, zBack + d * 0.34],
    [yBot + h * 0.14, zBack + d * 0.48],
    [yBot + h * 0.32, zBack + d * 0.40],
    [yBot + h * 0.54, zBack + d * 0.64],
    [yBot + h * 0.76, zBack + d * 0.94],
    [yBot + h * 0.92, zFront],
    [yTop, zFront],
    [yTop, zBack],
  ];
  addExtrudedProfileX(b, cx - hw, cx + hw, profileYZ, true);

  // Proud narrow central carved spine bead along front S-face
  const spineYZ: Vec2[] = [
    [yBot + h * 0.08, zBack + d * 0.34],
    [yBot + h * 0.16, zBack + d * 0.54],
    [yBot + h * 0.34, zBack + d * 0.47],
    [yBot + h * 0.56, zBack + d * 0.71],
    [yBot + h * 0.80, zBack + d * 1.01],
    [yBot + h * 0.94, zFront + 0.01],
    [yBot + h * 0.94, zBack + d * 0.65],
    [yBot + h * 0.08, zBack + d * 0.2],
  ];
  addExtrudedProfileX(b, cx - hw * 0.36, cx + hw * 0.36, spineYZ, true);

  // Rolled horizontal cylindrical volute eyes projecting slightly past cheeks
  if (includeVoluteEyes) {
    const rTop = Math.min(h * 0.14, d * 0.25);
    const rBot = rTop * 0.68;
    addHorizontalCylinderX(b, cx - hw - 0.008, cx + hw + 0.008, yTop - h * 0.16, zFront - d * 0.18, rTop, 6, true);
    addHorizontalCylinderX(b, cx - hw - 0.006, cx + hw + 0.006, yBot + h * 0.14, zBack + d * 0.32, rBot, 6, true);
  }
}

/**
 * Tall Second Empire arched-top 2-over-2 double-hung window sash unit.
 * CRITICAL: Glass pane apertures remain 100% OPEN (ZERO solid glass quads!).
 */
function addArched2Over2SashUnit(
  b: MeshBuilder,
  cx: number,
  yBot: number,
  openW: number,
  ySpring: number,
  zBack: number,
  zFrontJamb: number,
  opts: {
    zUpperSash: number;
    zLowerSash: number;
    archSegs?: number;
    bevelRails?: boolean;
  }
): void {
  const hw = openW * 0.5;
  const rArch = hw;
  const jambT = 0.028;
  const archSegs = opts.archSegs ?? 14;

  // 1. Recessed masonry/wood jamb liners (left, right, sill base, and curved arched head)
  b.addBox(cx - hw - jambT, yBot, zBack, cx - hw, ySpring, zFrontJamb);
  b.addBox(cx + hw, yBot, zBack, cx + hw + jambT, ySpring, zFrontJamb);
  b.addBox(cx - hw, yBot, zBack, cx + hw, yBot + 0.026, zFrontJamb);

  const archJambRZ: Vec2[] = [
    [0.0, zBack],
    [jambT, zBack],
    [jambT, zFrontJamb],
    [0.0, zFrontJamb],
  ];
  addArchMoldingStrip(b, cx, ySpring, rArch, rArch, 0, Math.PI, archSegs, archJambRZ, true);

  // 2. Sash vertical geometry: meeting rail near midpoint of total height
  const ySashBot = yBot + 0.026;
  const yApex = ySpring + rArch;
  const yMeet = ySashBot + (yApex - ySashBot) * 0.49;
  const stileW = 0.036;
  const muntinHW = 0.011;
  const uZ = opts.zUpperSash;
  const lZ = opts.zLowerSash;
  const sashD = 0.032;

  const addRail = (rx: number, ry: number, rz: number, rw: number, rh: number, rd: number): void => {
    if (opts.bevelRails) {
      b.addBeveledBox(rx, ry, rz, rw, rh, rd, 0.004);
    } else {
      b.addBox(rx - rw * 0.5, ry - rh * 0.5, rz - rd * 0.5, rx + rw * 0.5, ry + rh * 0.5, rz + rd * 0.5);
    }
  };

  // --- Upper Arched 2-over-2 Sash (2 tall arched open glass panes!) ---
  const uBot = yMeet - 0.016;
  const uStileH = Math.max(0.05, ySpring - uBot);
  addRail(cx - hw + stileW * 0.5, uBot + uStileH * 0.5, uZ, stileW, uStileH, sashD);
  addRail(cx + hw - stileW * 0.5, uBot + uStileH * 0.5, uZ, stileW, uStileH, sashD);
  // Upper meeting rail
  addRail(cx, yMeet, uZ, openW - 0.004, 0.034, sashD + 0.004);

  // Curved arched upper sash rail following semicircular top
  const archSashRZ: Vec2[] = [
    [-stileW, uZ - sashD * 0.5],
    [0.001, uZ - sashD * 0.5],
    [0.001, uZ + sashD * 0.5],
    [-stileW, uZ + sashD * 0.5],
  ];
  addArchMoldingStrip(b, cx, ySpring, rArch, rArch, 0, Math.PI, archSegs, archSashRZ, true);

  // Central vertical 2-over-2 muntin bar running cleanly up into the arched upper rail
  b.addBox(cx - muntinHW, yMeet + 0.016, uZ - 0.012, cx + muntinHW, yApex - stileW + 0.004, uZ + 0.012);

  // --- Lower Rectangular 2-over-2 Sash (2 tall open glass panes!) ---
  const lTop = yMeet + 0.016;
  const lH = lTop - ySashBot;
  addRail(cx - hw + stileW * 0.5, ySashBot + lH * 0.5, lZ, stileW, lH, sashD);
  addRail(cx + hw - stileW * 0.5, ySashBot + lH * 0.5, lZ, stileW, lH, sashD);
  addRail(cx, ySashBot + 0.026, lZ, openW - 0.004, 0.052, sashD);
  addRail(cx, yMeet, lZ, openW - 0.004, 0.034, sashD + 0.004);
  // Central vertical 2-over-2 lower muntin bar
  b.addBox(cx - muntinHW, ySashBot + 0.05, lZ - 0.012, cx + muntinHW, yMeet - 0.015, lZ + 0.012);

  // Brass cam lock at meeting rail & twin bottom-rail sash lifts
  b.addBox(cx - 0.022, yMeet + 0.015, uZ + 0.008, cx + 0.022, yMeet + 0.029, lZ + 0.008);
  const liftOff = Math.min(0.18, hw * 0.52);
  for (const s of [-1, 1]) {
    b.addBox(cx + s * liftOff - 0.02, ySashBot + 0.02, lZ + 0.014, cx + s * liftOff + 0.02, ySashBot + 0.034, lZ + 0.028);
  }
}

/**
 * Molded Second Empire beveled stone/wood window sill with weathered slope,
 * drip undercut, and recessed apron band.
 */
function addSecondEmpireBeveledSill(
  b: MeshBuilder,
  totalWidth: number,
  ySillTop: number,
  zBack: number,
  zFront: number,
  corbelXs: readonly number[]
): void {
  const hw = totalWidth * 0.5;
  const sillYZ: Vec2[] = [
    [ySillTop - 0.088, zBack],
    [ySillTop - 0.088, zFront - 0.032],
    [ySillTop - 0.068, zFront - 0.012],
    [ySillTop - 0.022, zFront],
    [ySillTop - 0.004, zFront - 0.012],
    [ySillTop + 0.016, 0.0],
    [ySillTop + 0.016, zBack],
  ];
  addExtrudedProfileX(b, -hw, hw, sillYZ, true);

  // Recessed molded under-sill apron band
  const apronHW = hw - 0.065;
  addFrontBeveledBlock(b, 0, ySillTop - 0.125, -0.01, zFront - 0.068, apronHW * 2, 0.078, 0.008);

  // Twin or triple shaped scroll corbels beneath the sill
  for (const cx of corbelXs) {
    addSecondEmpireScrollConsole(b, cx, ySillTop - 0.265, ySillTop - 0.082, -0.01, zFront - 0.022, 0.086, false);
  }
}

// ============================================================================
// 1. win_se_arched_hood_2over2 (1.04 x 2.02 x 0.38)
// ============================================================================

function buildSEArchedHood2Over2Window(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.04;
  const zBack = -0.18;
  const openW = 0.82;
  const rArch = openW * 0.5; // 0.41
  const yBot = 0.026;
  const ySpring = 1.44; // arch opening apex at Y = 1.85; hood crown reaches ~2.02

  // 1. Tall arched-top 2-over-2 double-hung sash (100% OPEN glass panes!)
  addArched2Over2SashUnit(b, 0, yBot, openW, ySpring, zBack, -0.01, {
    zUpperSash: -0.115,
    zLowerSash: -0.074,
    archSegs: 14,
    bevelRails: true,
  });

  // 2. Fluted side casings with plinth bases & springline impost capitals
  const casingW = 0.105;
  const casingCx = rArch + casingW * 0.5 + 0.004; // 0.4665 -> outer edge 0.519 (width = 1.038)
  for (const s of [-1, 1]) {
    addSecondEmpireFlutedPilaster(b, s * casingCx, yBot, ySpring, casingW, -0.01, 0.066, 3, true, true);
  }

  // 3. Stepped arched inner architrave molding following window head (0..PI)
  const architraveRZ: Vec2[] = [
    [-0.004, -0.01],
    [0.104, -0.01],
    [0.104, 0.052],
    [0.086, 0.068],
    [0.052, 0.068],
    [0.036, 0.056],
    [-0.004, 0.052],
  ];
  addArchMoldingStrip(b, 0, ySpring, rArch, rArch, 0, Math.PI, 16, architraveRZ, true);

  // 4. Dramatic projecting curved Second Empire eyebrow hood molding (0..PI, Z out to +0.188)
  const eyebrowHoodRZ: Vec2[] = [
    [0.098, -0.01],
    [0.164, -0.01],
    [0.172, 0.055],
    [0.194, 0.125],
    [0.205, 0.174],
    [0.184, 0.188],
    [0.146, 0.165],
    [0.122, 0.142],
    [0.098, 0.118],
    [0.098, 0.052],
  ];
  addArchMoldingStrip(b, 0, ySpring, rArch, rArch, 0, Math.PI, 16, eyebrowHoodRZ, true);

  // Small decorative soffit dentil beads tucked beneath eyebrow arch hood (7 radial blocks)
  const dentilR = rArch + 0.122;
  for (let i = 1; i <= 7; i++) {
    const theta = (i / 8) * Math.PI;
    if (Math.abs(theta - Math.PI * 0.5) < 0.22) continue; // clear central keystone
    const dx = Math.cos(theta) * dentilR;
    const dy = ySpring + Math.sin(theta) * dentilR;
    const tx = -Math.sin(theta) * 0.018;
    const ty = Math.cos(theta) * 0.018;
    addOrientedBar(b, [dx - tx, dy - ty, 0.118], [dx + tx, dy + ty, 0.118], 0.016, 0.024, [0, 0, 1]);
  }

  // 5. Carved tapered central keystone crowning the eyebrow hood (Z out to +0.20, Y up to 2.04)
  const ksY0 = ySpring + rArch - 0.018;
  const ksY1 = ySpring + rArch + 0.198;
  const ksXY: Vec2[] = [
    [-0.058, ksY0],
    [0.058, ksY0],
    [0.094, ksY1],
    [-0.094, ksY1],
  ];
  addExtrudedProfileZ(b, -0.008, 0.178, ksXY, true);
  // Beveled front carved shield tablet & overhanging stepped keystone cap
  addFrontBeveledBlock(b, 0, (ksY0 + ksY1) * 0.5 - 0.005, 0.172, 0.20, 0.105, (ksY1 - ksY0) * 0.64, 0.012);
  b.addBeveledBox(0, ksY1 + 0.014, 0.102, 0.215, 0.03, 0.204, 0.006);

  // 6. Twin scrolled drop consoles supporting eyebrow hood springline ends
  for (const s of [-1, 1]) {
    addSecondEmpireScrollConsole(b, s * (rArch + 0.132), ySpring - 0.34, ySpring + 0.04, -0.01, 0.158, 0.096, true);
  }

  // 7. Deep beveled stone sill on twin shaped corbels
  addSecondEmpireBeveledSill(b, W + 0.12, yBot, zBack, 0.165, [-(rArch + 0.02), rArch + 0.02]);

  return b.build();
}

// ============================================================================
// 2. win_se_paired_arched_parlor (1.92 x 2.04 x 0.38)
// ============================================================================

function buildSEPairedArchedParlorWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.92;
  const zBack = -0.18;
  const mullionW = 0.14;
  const openW = 0.72; // each arched parlor light
  const rArch = openW * 0.5; // 0.36
  const cxOff = mullionW * 0.5 + rArch; // 0.43 -> inner edges ±0.07, outer edges ±0.79
  const yBot = 0.026;
  const ySpring = 1.50; // arch opening apex at 1.86, hood crown reaches ~2.04

  // 1. Twin tall arched 2-over-2 parlor window sashes (100% OPEN glass panes!)
  for (const s of [-1, 1]) {
    addArched2Over2SashUnit(b, s * cxOff, yBot, openW, ySpring, zBack, -0.01, {
      zUpperSash: -0.115,
      zLowerSash: -0.074,
      archSegs: 8,
      bevelRails: false,
    });
  }

  // 2. Fluted central colonnette mullion with Corinthian-inspired block cap
  // Solid recessed mullion core
  b.addBox(-mullionW * 0.5, yBot, zBack, mullionW * 0.5, ySpring + 0.06, 0.022);
  // Molded Attic plinth base on central colonnette
  b.addBeveledBox(0, yBot + 0.048, 0.056, 0.152, 0.096, 0.122, 0.008);
  b.addBox(-0.066, yBot + 0.094, 0.002, 0.066, yBot + 0.138, 0.114);
  // Half-engaged fluted colonnette shaft (Y in [0.164, 1.35])
  const colY0 = yBot + 0.138;
  const colY1 = ySpring - 0.15;
  b.addCylinder(0, 0.048, colY0, colY1, 0.056, 0.052, 8, true, true);
  // 5 proud fluted reeding ribs around front half of colonnette
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI * 0.44 + (i / 4) * Math.PI * 0.88;
    const rx = Math.sin(a) * 0.056;
    const rz = 0.048 + Math.cos(a) * 0.056;
    b.addBox(rx - 0.008, colY0 + 0.015, rz - 0.008, rx + 0.008, colY1 - 0.015, rz + 0.009);
  }
  // Astragal necking ring + Corinthian-inspired carved block capital (Y in [1.35, 1.54])
  b.addCylinder(0, 0.05, colY1, colY1 + 0.026, 0.066, 0.066, 8, true, true);
  // Flared Corinthian bell core
  b.addCylinder(0, 0.052, colY1 + 0.026, ySpring - 0.028, 0.054, 0.082, 8, true, true);
  // Sculpted corner acanthus/volute leaf lobes projecting diagonally forward
  for (const s of [-1, 1]) {
    addOrientedBar(
      b,
      [s * 0.036, colY1 + 0.035, 0.068],
      [s * 0.082, ySpring - 0.032, 0.122],
      0.018,
      0.016,
      [0, 1, 0]
    );
    addFrontBeveledBlock(b, s * 0.042, colY1 + 0.062, 0.072, 0.118, 0.042, 0.065, 0.008);
  }
  // Central acanthus calyx boss + overhanging molded capital abacus slab
  addFrontBeveledBlock(b, 0, colY1 + 0.082, 0.082, 0.132, 0.046, 0.076, 0.008);
  b.addBox(-0.094, ySpring - 0.03, -0.004, 0.094, ySpring + 0.004, 0.152);
  b.addBeveledBox(0, ySpring + 0.018, 0.078, 0.214, 0.032, 0.168, 0.006);

  // 3. Outer fluted casings
  const outerCasingW = 0.102;
  const outerCasingCx = cxOff + rArch + outerCasingW * 0.5 + 0.004; // 0.845
  for (const s of [-1, 1]) {
    addSecondEmpireFlutedPilaster(b, s * outerCasingCx, yBot, ySpring, outerCasingW, -0.01, 0.064, 2, true, true);
  }

  // 4. Twin arched eyebrow hoods joined at center with carved boss medallion
  const architraveRZ: Vec2[] = [
    [-0.004, -0.01],
    [0.084, -0.01],
    [0.084, 0.058],
    [-0.004, 0.052],
  ];
  const eyebrowHoodRZ: Vec2[] = [
    [0.078, -0.01],
    [0.145, -0.01],
    [0.184, 0.174],
    [0.164, 0.19],
    [0.116, 0.145],
    [0.078, 0.052],
  ];

  for (const s of [-1, 1]) {
    const cx = s * cxOff;
    addArchMoldingStrip(b, cx, ySpring, rArch, rArch, 0, Math.PI, 9, architraveRZ, true);
    addArchMoldingStrip(b, cx, ySpring, rArch, rArch, 0, Math.PI, 9, eyebrowHoodRZ, true);

    // Tapered carved crown keystone on each paired arch
    const ksY0 = ySpring + rArch - 0.014;
    const ksY1 = ySpring + rArch + 0.172;
    addExtrudedProfileZ(
      b,
      -0.008,
      0.175,
      [
        [cx - 0.048, ksY0],
        [cx + 0.048, ksY0],
        [cx + 0.076, ksY1],
        [cx - 0.076, ksY1],
      ],
      true
    );
    addFrontBeveledBlock(b, cx, (ksY0 + ksY1) * 0.5, 0.168, 0.196, 0.084, (ksY1 - ksY0) * 0.6, 0.01);
    b.addBox(cx - 0.088, ksY1 - 0.001, 0.002, cx + 0.088, ksY1 + 0.025, 0.194);
  }

  // Central saddle spandrel & carved boss medallion joining the twin eyebrow hoods above the colonnette
  const medY = ySpring + 0.175;
  addExtrudedProfileZ(
    b,
    -0.01,
    0.115,
    [
      [-0.088, ySpring + 0.02],
      [0.088, ySpring + 0.02],
      [0.115, medY + 0.13],
      [0.0, medY + 0.165],
      [-0.115, medY + 0.13],
    ],
    true
  );
  // Concentric stepped carved rosette boss medallion projecting to Z = +0.198
  addHorizontalCylinderZ(b, 0, medY, 0.112, 0.156, 0.096, 0.086, 8, true);
  addHorizontalCylinderZ(b, 0, medY, 0.154, 0.184, 0.062, 0.050, 8, true);
  addHorizontalCylinderZ(b, 0, medY, 0.182, 0.198, 0.032, 0.018, 6, true);
  // 4 cardinal rosette petals around boss
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const px = Math.cos(a) * 0.068;
    const py = medY + Math.sin(a) * 0.068;
    b.addBox(px - 0.014, py - 0.014, 0.15, px + 0.014, py + 0.014, 0.174);
  }

  // 5. Twin scrolled outer consoles flanking the paired eyebrow hoods (X = ±0.905 -> total width ~1.92)
  for (const s of [-1, 1]) {
    addSecondEmpireScrollConsole(b, s * (cxOff + rArch + 0.118), ySpring - 0.34, ySpring + 0.04, -0.01, 0.158, 0.092, true);
  }

  // 6. Continuous triple-corbeled stone sill (left, center, right corbels)
  addSecondEmpireBeveledSill(b, W + 0.08, yBot, zBack, 0.165, [-0.82, 0.0, 0.82]);

  return b.build();
}

// ============================================================================
// 3. dormer_se_mansard_arched (1.38 x 1.88 x 1.15, Z in [-0.75 .. +0.40])
// ============================================================================

function buildSEMansardArchedDormer(): RawMeshData {
  const b = new MeshBuilder();
  // Local contract: Z in [-0.75 .. +0.40] so back cheeks & barrel roof embed deeply
  // into a steep 72° mansard roof slope without floating gaps.
  const zBack = -0.75;
  const zFace = 0.24; // front face of dormer wall box
  const cheekX = 0.43; // outer cheek center
  const cheekT = 0.076;
  const openW = 0.72; // clear window opening [-0.36, +0.36]
  const rArch = openW * 0.5; // 0.36
  const yWinBot = 0.10;
  const ySpring = 0.94; // arched window opening apex at Y = 1.30

  // 1. Boxed side cheek walls, floor/ceiling decks & deep recessed interior chamber (behind Z = -0.66)
  for (const s of [-1, 1]) {
    b.addBox(s * cheekX - cheekT * 0.5, 0.02, zBack, s * cheekX + cheekT * 0.5, 1.06, zFace);
    // 3 raised standing-seam zinc/wood cheek ribs along each side cheek
    for (const rz of [-0.52, -0.26, 0.0]) {
      const rx = s * (cheekX + cheekT * 0.5 + 0.008);
      b.addBox(rx - 0.008, 0.08, rz - 0.014, rx + 0.008, 1.04, rz + 0.014);
    }
    // Exterior cheek base skirt trim
    const bx = s * (cheekX + cheekT * 0.5 + 0.01);
    b.addBox(bx - 0.012, 0.02, zBack, bx + 0.012, 0.11, zFace + 0.02);
  }
  // Dormer bottom floor deck (Z: -0.75..+0.26)
  b.addBox(-cheekX - cheekT * 0.5, 0.0, zBack, cheekX + cheekT * 0.5, yWinBot, zFace + 0.02);
  // Recessed interior chamber back wall (far behind Z = -0.30, at Z = [-0.75, -0.68])
  // Provides real shadowed interior chamber depth when embedded in a solid mansard roof slope
  b.addBox(-cheekX + cheekT * 0.5, yWinBot, zBack, cheekX - cheekT * 0.5, 1.38, zBack + 0.07);

  // 2. Open arched 2-over-2 dormer window in front face (100% OPEN glass panes in front face!)
  addArched2Over2SashUnit(b, 0, yWinBot, openW, ySpring, 0.08, zFace, {
    zUpperSash: 0.152,
    zLowerSash: 0.186,
    archSegs: 12,
    bevelRails: false,
  });

  // 3. Molded front dormer sill ledge with twin small corbel blocks
  const sillYZ: Vec2[] = [
    [0.015, 0.12],
    [0.015, 0.315],
    [0.042, 0.352],
    [0.088, 0.362],
    [0.106, 0.34],
    [0.108, 0.12],
  ];
  addExtrudedProfileX(b, -0.56, 0.56, sillYZ, true);
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * 0.43, 0.014, 0.18, 0.325, 0.095, 0.045, 0.007);
  }

  // 4. Fluted side pilasters with twin decorative volute scroll side-wings
  for (const s of [-1, 1]) {
    addSecondEmpireFlutedPilaster(b, s * 0.435, 0.105, ySpring + 0.02, 0.112, 0.20, 0.305, 2, true, true);

    // Decorative S-curved Second Empire volute scroll side-wing flanking each pilaster (reaches X = ±0.685)
    const xInner = s * 0.485;
    const xOuter = s * 0.685;
    const wingXY: Vec2[] = [
      [xInner, 0.11],
      [xOuter, 0.11],
      [xOuter, 0.24],
      [s * 0.645, 0.38],
      [s * 0.575, 0.56],
      [s * 0.595, 0.74],
      [s * 0.555, 0.90],
      [xInner, 0.98],
    ];
    addExtrudedProfileZ(b, 0.12, 0.285, wingXY, true);

    // Proud front scroll ribbon bead along outer curve of side-wing
    const ribXY: Vec2[] = [
      [s * 0.625, 0.14],
      [s * 0.675, 0.14],
      [s * 0.675, 0.24],
      [s * 0.635, 0.38],
      [s * 0.565, 0.56],
      [s * 0.585, 0.74],
      [s * 0.545, 0.89],
      [s * 0.505, 0.89],
      [s * 0.545, 0.73],
      [s * 0.525, 0.55],
      [s * 0.595, 0.37],
    ];
    addExtrudedProfileZ(b, 0.275, 0.312, ribXY, true);

    // Lower & upper curled cylindrical volute eye bosses facing +Z on side-wings
    addHorizontalCylinderZ(b, s * 0.625, 0.20, 0.26, 0.325, 0.048, 0.036, 8, true);
    addHorizontalCylinderZ(b, s * 0.545, 0.81, 0.26, 0.322, 0.036, 0.026, 8, true);
  }

  // 5. Front arched spandrel tympanum wall between window arch (r=0.36) and barrel roof (r=0.47)
  // Built as an open ring segment so the arched window below stays 100% OPEN!
  const spandrelRZ: Vec2[] = [
    [-0.002, 0.16],
    [0.118, 0.16],
    [0.118, zFace + 0.02],
    [-0.002, zFace + 0.02],
  ];
  addArchMoldingStrip(b, 0, ySpring, rArch, rArch, 0, Math.PI, 14, spandrelRZ, true);

  // Horizontal springline impost return moldings connecting pilasters to roof hood
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * 0.505, ySpring + 0.025, 0.26, 0.22, 0.056, 0.22, 0.008);
  }

  // 6. Deep arched barrel roof hood embedding back to Z = -0.75 + standing-seam ribs
  const barrelRZ: Vec2[] = [
    [0.105, zBack],
    [0.188, zBack],
    [0.188, 0.34],
    [0.105, 0.34],
  ];
  addArchMoldingStrip(b, 0, ySpring, rArch, rArch, 0, Math.PI, 14, barrelRZ, true);

  // Raised standing-seam metal ribs sweeping longitudinally along the curved barrel roof
  const ribR = rArch + 0.192;
  for (let i = 1; i <= 5; i++) {
    const theta = (i / 6) * Math.PI;
    const rx = Math.cos(theta) * ribR;
    const ry = ySpring + Math.sin(theta) * ribR;
    addOrientedBar(b, [rx, ry, zBack + 0.02], [rx, ry, 0.32], 0.011, 0.012, [Math.cos(theta), Math.sin(theta), 0]);
  }

  // 7. Projecting dentiled curved arch cornice hood (Z out to +0.40)
  const corniceHoodRZ: Vec2[] = [
    [0.115, 0.24],
    [0.192, 0.24],
    [0.215, 0.31],
    [0.238, 0.375],
    [0.222, 0.40],
    [0.182, 0.392],
    [0.152, 0.355],
    [0.115, 0.315],
  ];
  addArchMoldingStrip(b, 0, ySpring, rArch, rArch, 0, Math.PI, 14, corniceHoodRZ, true);

  // 9 crisp radial dentil blocks tucked beneath the curved arch cornice soffit
  const dentilR = rArch + 0.132;
  for (let i = 1; i <= 9; i++) {
    const theta = 0.12 * Math.PI + ((i - 1) / 8) * (0.76 * Math.PI);
    const dx = Math.cos(theta) * dentilR;
    const dy = ySpring + Math.sin(theta) * dentilR;
    const tx = -Math.sin(theta) * 0.016;
    const ty = Math.cos(theta) * 0.016;
    addOrientedBar(b, [dx - tx, dy - ty, 0.318], [dx + tx, dy + ty, 0.318], 0.016, 0.024, [0, 0, 1]);
  }

  // Small carved keystone crest at arch apex
  const ksY0 = ySpring + rArch + 0.04;
  const ksY1 = ySpring + rArch + 0.23;
  addExtrudedProfileZ(
    b,
    0.25,
    0.40,
    [
      [-0.046, ksY0],
      [0.046, ksY0],
      [0.068, ksY1],
      [-0.068, ksY1],
    ],
    true
  );

  // 8. Small carved turned apex finial atop the arched dormer crown (Y up to 1.88)
  const finBaseY = ySpring + rArch + 0.215; // ~1.515
  const finZ = 0.31;
  b.addBeveledBox(0, finBaseY + 0.025, finZ, 0.125, 0.052, 0.125, 0.007);
  b.addLathe(
    0,
    finZ,
    [
      [0.048, finBaseY + 0.05],
      [0.030, finBaseY + 0.075],
      [0.022, finBaseY + 0.105],
      [0.052, finBaseY + 0.155],
      [0.056, finBaseY + 0.195],
      [0.036, finBaseY + 0.235],
      [0.020, finBaseY + 0.26],
      [0.030, finBaseY + 0.282],
      [0.016, finBaseY + 0.318],
      [0.0, 1.88],
    ],
    10,
    false
  );

  return b.build();
}

// ============================================================================
// 4. door_se_double_arched_portico (1.64 x 2.52 x 0.40)
// ============================================================================

function buildSEDoubleArchedPorticoDoor(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.64;
  const hw = W * 0.5; // 0.82
  const zBack = -0.20;
  const openHW = 0.65; // clear door & transom opening X in [-0.65, +0.65]
  const yThreshTop = 0.046;
  const yDoorTop = 1.88;
  const yTransomTopBar = 1.955;
  const yHeaderBot = 2.35;
  const doorZ0 = -0.145;
  const doorZ1 = -0.085;

  // 1. Beveled stone threshold sill (grounded at Y = 0) & recessed vestibule jamb liners
  const threshYZ: Vec2[] = [
    [0.0, zBack],
    [0.0, 0.135],
    [0.028, 0.135],
    [yThreshTop, 0.095],
    [yThreshTop, zBack],
  ];
  addExtrudedProfileX(b, -(hw + 0.05), hw + 0.05, threshYZ, true);

  b.addBox(-openHW - 0.042, yThreshTop, zBack, -openHW, yHeaderBot + 0.02, -0.01);
  b.addBox(openHW, yThreshTop, zBack, openHW + 0.042, yHeaderBot + 0.02, -0.01);
  b.addBox(-openHW - 0.042, yHeaderBot, zBack, openHW + 0.042, yHeaderBot + 0.045, -0.01);

  // 2. Twin solid-wood double-leaf entry doors (X in [-0.64, -0.008] and [+0.008, +0.64])
  const leafStileW = 0.105;
  const yBotRailTop = 0.22;
  const yLockBot = 0.84;
  const yLockTop = 0.96;
  const yLeafSpring = 1.54;

  for (const s of [-1, 1]) {
    const lX0 = s < 0 ? -0.642 : 0.008;
    const lX1 = s < 0 ? -0.008 : 0.642;
    const lCx = (lX0 + lX1) * 0.5;
    const gX0 = lX0 + leafStileW;
    const gX1 = lX1 - leafStileW;
    const gW = gX1 - gX0; // 0.424
    const gR = gW * 0.5; // 0.212 -> glass arch apex at 1.752

    // Outer & inner stiles, bottom rail, lock rail
    b.addBox(lX0, yThreshTop, doorZ0, gX0, yDoorTop, doorZ1);
    b.addBox(gX1, yThreshTop, doorZ0, lX1, yDoorTop, doorZ1);
    b.addBox(gX0, yThreshTop, doorZ0, gX1, yBotRailTop, doorZ1);
    b.addBox(gX0, yLockBot, doorZ0, gX1, yLockTop, doorZ1);

    // Solid wood arched top spandrel header ABOVE the open round-arched glass cutout
    const spandrelSegs = 8;
    for (let i = 0; i < spandrelSegs; i++) {
      const t0 = (i / spandrelSegs) * Math.PI;
      const t1 = ((i + 1) / spandrelSegs) * Math.PI;
      const xA = lCx + gR * Math.cos(t0);
      const yA = yLeafSpring + gR * Math.sin(t0);
      const xB = lCx + gR * Math.cos(t1);
      const yB = yLeafSpring + gR * Math.sin(t1);
      addExtrudedProfileZ(
        b,
        doorZ0,
        doorZ1,
        [
          [xA, yA],
          [xA, yDoorTop],
          [xB, yDoorTop],
          [xB, yB],
        ],
        true
      );
    }

    // Beaded frame surrounding the OPEN round-arched upper glass cutout (NO glass quad!)
    const beadArchRZ: Vec2[] = [
      [-0.012, doorZ0 + 0.008],
      [0.02, doorZ0 + 0.008],
      [0.02, doorZ1 + 0.015],
      [-0.012, doorZ1 + 0.011],
    ];
    addArchMoldingStrip(b, lCx, yLeafSpring, gR, gR, 0, Math.PI, 8, beadArchRZ, true);
    b.addBox(gX0 - 0.012, yLockTop, doorZ1 - 0.004, gX0 + 0.012, yLeafSpring, doorZ1 + 0.014);
    b.addBox(gX1 - 0.012, yLockTop, doorZ1 - 0.004, gX1 + 0.012, yLeafSpring, doorZ1 + 0.014);
    addFrontBeveledBlock(b, lCx, yLockTop + 0.012, doorZ1 - 0.004, doorZ1 + 0.02, gW + 0.032, 0.026, 0.005);

    // Deeply beveled raised lower wood panel (Y in [0.22, 0.84], solid backing ONLY in lower panel!)
    b.addBox(gX0, yBotRailTop, doorZ0 + 0.012, gX1, yLockBot, doorZ1 - 0.018);
    // Outer bolection surround frame
    const panCy = (yBotRailTop + yLockBot) * 0.5;
    const panH = yLockBot - yBotRailTop;
    b.addBox(gX0, yBotRailTop, doorZ1 - 0.018, gX0 + 0.028, yLockBot, doorZ1 + 0.01);
    b.addBox(gX1 - 0.028, yBotRailTop, doorZ1 - 0.018, gX1, yLockBot, doorZ1 + 0.01);
    b.addBox(gX0 + 0.028, yBotRailTop, doorZ1 - 0.018, gX1 - 0.028, yBotRailTop + 0.028, doorZ1 + 0.01);
    b.addBox(gX0 + 0.028, yLockBot - 0.028, doorZ1 - 0.018, gX1 - 0.028, yLockBot, doorZ1 + 0.01);
    // Deeply beveled raised fielded central panel + inner carved diamond lozenge boss
    addFrontBeveledBlock(b, lCx, panCy, doorZ1 - 0.018, doorZ1 + 0.018, gW - 0.068, panH - 0.072, 0.024);
    addFrontBeveledBlock(b, lCx, panCy, doorZ1 + 0.014, doorZ1 + 0.028, gW * 0.42, panH * 0.34, 0.009);

    // Kickplate beveled trim at bottom rail
    addFrontBeveledBlock(b, lCx, 0.132, doorZ1 - 0.002, doorZ1 + 0.012, gW + 0.08, 0.125, 0.006);

    // Brass handle, escutcheon plate & pull hardware on meeting stile
    const hX = s < 0 ? lX1 - 0.052 : lX0 + 0.052;
    addFrontBeveledBlock(b, hX, 0.90, doorZ1 - 0.002, doorZ1 + 0.012, 0.044, 0.215, 0.005);
    // Upper knob/pull boss & lower mortise thumb-latch
    addHorizontalCylinderZ(b, hX, 0.945, doorZ1 + 0.01, doorZ1 + 0.046, 0.011, 0.011, 6, true);
    b.addBox(hX - 0.018, 0.927, doorZ1 + 0.044, hX + 0.018, 0.963, doorZ1 + 0.065);
    addHorizontalCylinderZ(b, hX, 0.855, doorZ1 + 0.01, doorZ1 + 0.042, 0.009, 0.009, 6, true);
    addOrientedBar(b, [hX, 0.855, doorZ1 + 0.042], [hX, 0.945, doorZ1 + 0.042], 0.009, 0.009, [0, 0, 1]);
  }

  // Molded central astragal cover strip closing the meeting seam between the twin leaves
  addFrontBeveledBlock(b, 0, (yThreshTop + yDoorTop) * 0.5, doorZ1 - 0.005, doorZ1 + 0.018, 0.034, yDoorTop - yThreshTop, 0.006);

  // 3. Molded horizontal transom bar & semicircular/elliptical radiating-spoke fanlight (100% OPEN panes!)
  const tBarYZ: Vec2[] = [
    [yDoorTop - 0.005, zBack],
    [yDoorTop - 0.005, 0.068],
    [yDoorTop + 0.022, 0.098],
    [yTransomTopBar - 0.012, 0.098],
    [yTransomTopBar + 0.004, 0.062],
    [yTransomTopBar + 0.004, zBack],
  ];
  addExtrudedProfileX(b, -(hw - 0.02), hw - 0.02, tBarYZ, true);

  const fanZ = -0.105;
  const fanRx = 0.61;
  const fanRy = 0.375; // apex at 1.955 + 0.375 = 2.33
  const fanSegs = 12;

  // Solid transom corner spandrels ABOVE the fanlight arch up to yHeaderBot (leaving arch 100% OPEN!)
  for (let i = 0; i < fanSegs; i++) {
    const t0 = (i / fanSegs) * Math.PI;
    const t1 = ((i + 1) / fanSegs) * Math.PI;
    const xA = fanRx * Math.cos(t0);
    const yA = yTransomTopBar + fanRy * Math.sin(t0);
    const xB = fanRx * Math.cos(t1);
    const yB = yTransomTopBar + fanRy * Math.sin(t1);
    addExtrudedProfileZ(
      b,
      zBack + 0.04,
      -0.01,
      [
        [xA, yA],
        [xA, yHeaderBot],
        [xB, yHeaderBot],
        [xB, yB],
      ],
      true
    );
  }
  // Fill slim side vertical cheek fillets between ±fanRx and ±openHW
  for (const s of [-1, 1]) {
    b.addBox(
      s < 0 ? -openHW : fanRx,
      yTransomTopBar,
      zBack + 0.04,
      s < 0 ? -fanRx : openHW,
      yHeaderBot,
      -0.01
    );
    // Carved corner spandrel rosette bosses flanking the fanlight arch
    addHorizontalCylinderZ(b, s * 0.54, yHeaderBot - 0.075, -0.015, 0.026, 0.044, 0.032, 6, true);
  }

  // Molded arched fanlight sash rim & inner concentric hub half-ring
  const fanRimRZ: Vec2[] = [
    [-0.028, fanZ - 0.018],
    [0.004, fanZ - 0.018],
    [0.004, fanZ + 0.022],
    [-0.028, fanZ + 0.022],
  ];
  addArchMoldingStrip(b, 0, yTransomTopBar, fanRx, fanRy, 0, Math.PI, fanSegs, fanRimRZ, true);

  const hubRx = 0.175;
  const hubRy = 0.125;
  const hubRingRZ: Vec2[] = [
    [-0.012, fanZ - 0.01],
    [0.012, fanZ - 0.01],
    [0.012, fanZ + 0.012],
    [-0.012, fanZ + 0.012],
  ];
  addArchMoldingStrip(b, 0, yTransomTopBar, hubRx, hubRy, 0, Math.PI, 8, hubRingRZ, true);

  // Carved sunburst hub medallion resting on center of transom bar
  const hubPts: Vec2[] = [[-0.088, yTransomTopBar], [0.088, yTransomTopBar]];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    hubPts.push([Math.cos(a) * 0.088, yTransomTopBar + Math.sin(a) * 0.068]);
  }
  addExtrudedProfileZ(b, fanZ - 0.012, fanZ + 0.026, hubPts, true);

  // 7 radiating spoked fanlight muntin bars (ALL OPEN CUTOUTS!)
  for (let i = 1; i <= 7; i++) {
    const theta = (i / 8) * Math.PI;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    addOrientedBar(
      b,
      [ct * (hubRx - 0.005), yTransomTopBar + st * (hubRy - 0.005), fanZ],
      [ct * (fanRx - 0.024), yTransomTopBar + st * (fanRy - 0.024), fanZ],
      0.0075,
      0.01,
      [0, 0, 1]
    );
  }

  // 4. Tall fluted side pilasters flanking the double-door surround
  const pilW = 0.145;
  const pilCx = openHW + pilW * 0.5 + 0.018; // 0.74 -> outer edge 0.813 (width ~1.63)
  for (const s of [-1, 1]) {
    addSecondEmpireFlutedPilaster(b, s * pilCx, yThreshTop, yHeaderBot, pilW, -0.01, 0.082, 3, true, true);
  }

  // 5. Heavy bracketed Second Empire entablature hood (Y in [2.34, 2.54], Z out to +0.20)
  const entHW = hw + 0.08;
  const entYZ: Vec2[] = [
    [yHeaderBot - 0.01, -0.01],
    [yHeaderBot - 0.01, 0.085],
    [yHeaderBot + 0.022, 0.105],
    [yHeaderBot + 0.085, 0.105], // frieze face
    [yHeaderBot + 0.115, 0.148],
    [yHeaderBot + 0.145, 0.192],
    [yHeaderBot + 0.175, 0.20], // overhanging crown cornice
    [yHeaderBot + 0.192, 0.185],
    [yHeaderBot + 0.192, -0.01],
  ];
  addExtrudedProfileX(b, -entHW, entHW, entYZ, true);

  // 3 raised beveled frieze tablets along entablature
  for (const tx of [-0.46, 0.0, 0.46]) {
    addFrontBeveledBlock(b, tx, yHeaderBot + 0.054, 0.102, 0.124, 0.28, 0.048, 0.007);
  }

  // Row of 11 crisp dentil blocks beneath entablature crown overhang
  for (let i = 0; i < 11; i++) {
    const dx = -0.68 + (i / 10) * 1.36;
    b.addBox(dx - 0.022, yHeaderBot + 0.095, 0.105, dx + 0.022, yHeaderBot + 0.126, 0.156);
  }

  // Twin heavy carved scroll console brackets supporting the entablature hood ends
  for (const s of [-1, 1]) {
    addSecondEmpireScrollConsole(b, s * pilCx, yHeaderBot - 0.34, yHeaderBot + 0.02, 0.02, 0.182, 0.122, true);
  }

  return b.build();
}

// ============================================================================
// 5. porch_col_se_fluted_bracket (0.36 x 2.95 x 0.36, centered X=0, Z=0)
// ============================================================================

/**
 * Single ornate twin-scroll carved Second Empire / Italianate capital bracket in +X plane,
 * rotated 4 ways (0°, 90°, 180°, 270°) around the upper column capital (Y in [2.42, 2.90]).
 */
function buildSingleSECapitalScrollBracket(): RawMeshData {
  const b = new MeshBuilder();
  const xStart = 0.078; // seats cleanly into square capital core block (half-width 0.084)
  const xOut = 0.285; // projects boldly beneath portico cornice
  const yBot = 2.42;
  const yTop = 2.86;
  const halfT = 0.024; // 48mm thick carved timber bracket

  // 1. Sculpted twin-scroll S-curve Second Empire bracket profile in XY extruded along Z
  const bracketXY: Vec2[] = [
    [xStart, yBot],
    [xStart + 0.048, yBot + 0.015],
    [xStart + 0.072, yBot + 0.068], // lower volute swell
    [xStart + 0.056, yBot + 0.135], // waist indent
    [xStart + 0.095, yBot + 0.215], // middle reverse curve
    [xStart + 0.148, yBot + 0.295], // upper shoulder sweep
    [xStart + 0.195, yBot + 0.355],
    [xOut, yTop - 0.055], // outer scroll nose
    [xOut, yTop],
    [xStart, yTop],
  ];
  addExtrudedProfileZ(b, -halfT, halfT, bracketXY, true);

  // 2. Stepped recessed side cheek decorative bead molding on both ±Z faces of bracket
  const cheekXY: Vec2[] = [
    [xStart + 0.016, yBot + 0.042],
    [xStart + 0.052, yBot + 0.072],
    [xStart + 0.042, yBot + 0.135],
    [xStart + 0.082, yBot + 0.22],
    [xStart + 0.165, yTop - 0.062],
    [xOut - 0.025, yTop - 0.032],
    [xStart + 0.016, yTop - 0.032],
  ];
  addExtrudedProfileZ(b, -halfT - 0.008, halfT + 0.008, cheekXY, true);

  // 3. Twin carved volute scroll eyes (lower curl & upper outer curl) protruding slightly past cheeks
  addHorizontalCylinderZ(b, xStart + 0.042, yBot + 0.065, -halfT - 0.013, halfT + 0.013, 0.026, 0.026, 8, true);
  addHorizontalCylinderZ(b, xOut - 0.034, yTop - 0.058, -halfT - 0.014, halfT + 0.014, 0.032, 0.032, 8, true);

  // 4. Stepped upper cornice cushion block crowning the bracket tip
  b.addBeveledBox((xStart + xOut) * 0.5, yTop - 0.016, 0, xOut - xStart + 0.016, 0.034, halfT * 2.5, 0.006);

  // 5. Bottom carved acorn drop finial pendant beneath lower bracket heel
  b.addBeveledBox(xStart + 0.032, yBot - 0.018, 0, 0.042, 0.038, halfT * 1.9, 0.007);

  return b.build();
}

function buildSEFlutedBracketPorchColumn(): RawMeshData {
  const b = new MeshBuilder();

  // 1. Paneled chamfered lower pedestal (Y in [0.00, 0.85]) with molded base plinth & cap
  // Stepped beveled plinth base
  b.addBeveledBox(0, 0.038, 0, 0.292, 0.076, 0.292, 0.009);
  b.addBeveledBox(0, 0.102, 0, 0.246, 0.056, 0.246, 0.008);
  b.addBeveledBox(0, 0.148, 0, 0.214, 0.038, 0.214, 0.007);

  // Chamfered lower square pedestal die (0.194 x 0.194) + crisp square lamb's-tongue corner stops
  b.addBeveledBox(0, 0.468, 0, 0.194, 0.608, 0.194, 0.02);
  b.addBox(-0.10, 0.166, -0.10, 0.10, 0.222, 0.10);
  b.addBox(-0.10, 0.714, -0.10, 0.10, 0.77, 0.10);

  // Raised beveled Second Empire panels + horizontal bead stops on all 4 pedestal faces
  const singlePedestalFace = new MeshBuilder();
  addFrontBeveledBlock(singlePedestalFace, 0, 0.468, 0.094, 0.114, 0.108, 0.415, 0.012);
  // Inner carved relief tablet & upper/lower incised bars
  addFrontBeveledBlock(singlePedestalFace, 0, 0.468, 0.11, 0.122, 0.056, 0.23, 0.007);
  singlePedestalFace.addBox(-0.044, 0.635, 0.108, 0.044, 0.652, 0.12);
  singlePedestalFace.addBox(-0.044, 0.284, 0.108, 0.044, 0.301, 0.12);
  const pedestalFaceMesh = singlePedestalFace.build();
  for (let k = 0; k < 4; k++) {
    b.appendMesh(pedestalFaceMesh, makeTransformMatrix(0, 0, 0, (k * Math.PI) / 2));
  }

  // Molded projecting pedestal cap (Y in [0.77, 0.85])
  b.addBeveledBox(0, 0.79, 0, 0.236, 0.042, 0.236, 0.008);
  b.addBeveledBox(0, 0.83, 0, 0.258, 0.042, 0.258, 0.008);

  // 2. Tall chamfered fluted Victorian shaft (Y in [0.85, 2.42])
  // Molded shaft base plinth transition
  b.addBeveledBox(0, 0.878, 0, 0.204, 0.058, 0.204, 0.008);
  b.addBox(-0.088, 0.906, -0.088, 0.088, 0.962, 0.088);

  // Tall chamfered square shaft core (0.156 x 0.156 with 0.022 chamfer -> crisp octagonal-chamfered profile)
  b.addBeveledBox(0, 1.648, 0, 0.156, 1.38, 0.156, 0.022);

  // 4 proud fluted vertical reeding ribs per face (creating 3 deep crisp flutes on all 4 sides!)
  const singleShaftFlutes = new MeshBuilder();
  const fluteY0 = 0.975;
  const fluteY1 = 2.315;
  const ribPositions = [-0.048, -0.016, 0.016, 0.048];
  for (const rx of ribPositions) {
    singleShaftFlutes.addBox(rx - 0.007, fluteY0, 0.074, rx + 0.007, fluteY1, 0.088);
  }
  // Crisp horizontal flute-stop caps at bottom & top of fluted zone
  singleShaftFlutes.addBox(-0.056, fluteY0 - 0.016, 0.074, 0.056, fluteY0, 0.091);
  singleShaftFlutes.addBox(-0.056, fluteY1, 0.074, 0.056, fluteY1 + 0.016, 0.091);
  // Subtle decorative mid-shaft incised band ring
  singleShaftFlutes.addBox(-0.06, 1.625, 0.074, 0.06, 1.655, 0.092);
  const shaftFlutesMesh = singleShaftFlutes.build();
  for (let k = 0; k < 4; k++) {
    b.appendMesh(shaftFlutesMesh, makeTransformMatrix(0, 0, 0, (k * Math.PI) / 2));
  }

  // Upper lamb's-tongue square transition collar
  b.addBox(-0.086, 2.33, -0.086, 0.086, 2.382, 0.086);

  // 3. Molded astragal necking collar (Y in [2.38, 2.46])
  b.addLathe(
    0,
    0,
    [
      [0.094, 2.382],
      [0.108, 2.40],
      [0.112, 2.416],
      [0.096, 2.432],
      [0.104, 2.444],
      [0.094, 2.46],
    ],
    12,
    true
  );

  // 4. Square capital core block + overhanging classical abacus + 4 ornate twin-scroll brackets (Y in [2.42, 2.95])
  b.addBeveledBox(0, 2.66, 0, 0.168, 0.41, 0.168, 0.012);
  // Stepped classical capital abacus crowning at exact Y = 2.95
  b.addBeveledBox(0, 2.882, 0, 0.242, 0.044, 0.242, 0.008);
  b.addBeveledBox(0, 2.926, 0, 0.296, 0.048, 0.296, 0.008);

  const singleBracket = buildSingleSECapitalScrollBracket();
  for (let k = 0; k < 4; k++) {
    b.appendMesh(singleBracket, makeTransformMatrix(0, 0, 0, (k * Math.PI) / 2));
  }

  return b.build();
}

// ============================================================================
// Exported Late-1800s Second Empire Detached Mansard House Catalog Entries
// ============================================================================

export const SECOND_EMPIRE_SFR_ENTRIES: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'win_se_arched_hood_2over2',
      name: '1880s Second Empire Tall Arched 2-over-2 Eyebrow-Hood Window',
      category: 'window',
      tags: ['second_empire_1880s', 'victorian_1900s', 'single_family', 'historical', 'arched_hood'],
      eraRange: [1865, 1905],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_se_arched_hood_2over2',
        params: {},
      },
      bounds: { width: 1.04, height: 2.02, depth: 0.38 },
      embedDepth: 0.18,
      protrusionDepth: 0.2,
      cutout: { width: 0.96, height: 1.94, offsetY: 0 },
      sockets: [],
      defaultColor: [0.93, 0.9, 0.83],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildSEArchedHood2Over2Window(),
  },
  {
    manifest: {
      id: 'win_se_paired_arched_parlor',
      name: '1880s Second Empire Paired Arched Parlor Window with Colonnette Mullion',
      category: 'window',
      tags: ['second_empire_1880s', 'single_family', 'historical', 'parlor'],
      eraRange: [1865, 1905],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_se_paired_arched_parlor',
        params: {},
      },
      bounds: { width: 1.92, height: 2.04, depth: 0.38 },
      embedDepth: 0.18,
      protrusionDepth: 0.2,
      cutout: { width: 1.82, height: 1.96, offsetY: 0 },
      sockets: [],
      defaultColor: [0.93, 0.9, 0.83],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildSEPairedArchedParlorWindow(),
  },
  {
    manifest: {
      id: 'dormer_se_mansard_arched',
      name: '1880s Second Empire Arched Mansard Dormer with Volute Side-Wings & Finial',
      category: 'dormer',
      tags: ['second_empire_1880s', 'single_family', 'historical', 'mansard_dormer'],
      eraRange: [1865, 1905],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'dormer_se_mansard_arched',
        params: {},
      },
      bounds: { width: 1.38, height: 1.88, depth: 1.15 },
      embedDepth: 0.75,
      protrusionDepth: 0.4,
      sockets: [],
      defaultColor: [0.92, 0.89, 0.82],
      roughness: 0.58,
      metalness: 0.04,
    },
    generate: () => buildSEMansardArchedDormer(),
  },
  {
    manifest: {
      id: 'door_se_double_arched_portico',
      name: '1880s Second Empire Double Arched-Glass Portico Entry Door with Fanlight',
      category: 'door',
      tags: ['second_empire_1880s', 'single_family', 'historical', 'double_door'],
      eraRange: [1865, 1905],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_se_double_arched_portico',
        params: {},
      },
      bounds: { width: 1.64, height: 2.52, depth: 0.4 },
      embedDepth: 0.2,
      protrusionDepth: 0.2,
      cutout: { width: 1.52, height: 2.42, offsetY: 0 },
      sockets: [],
      defaultColor: [0.34, 0.21, 0.15],
      roughness: 0.55,
      metalness: 0.06,
    },
    generate: () => buildSEDoubleArchedPorticoDoor(),
  },
  {
    manifest: {
      id: 'porch_col_se_fluted_bracket',
      name: '1880s Second Empire Chamfered Fluted Porch Column with Twin-Scroll Brackets',
      category: 'porch_column',
      tags: ['second_empire_1880s', 'foursquare_1900s', 'single_family', 'historical', 'fluted_column'],
      eraRange: [1865, 1915],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'porch_col_se_fluted_bracket',
        params: {},
      },
      bounds: { width: 0.36, height: 2.95, depth: 0.36 },
      embedDepth: 0.0,
      protrusionDepth: 0.36,
      sockets: [],
      defaultColor: [0.93, 0.9, 0.83],
      roughness: 0.54,
      metalness: 0.02,
    },
    generate: () => buildSEFlutedBracketPorchColumn(),
  },
];
