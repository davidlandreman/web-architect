import {
  MeshBuilder,
  makeTransformMatrix,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

// ============================================================================
// Shared Micro-Geometry Helpers (Watertight, Strictly Outward-Wound)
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
 * Extrude a closed 2D `[x, y]` cross-section along Z from `z0` to `z1` (`z1 > z0`).
 * Normalizes winding so all side quads and front/back caps face outward.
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

/** Add an angled 3D louver slat extruded along X (`x0..x1`), tilted downward toward `+Z`. */
function addAngledLouverSlatX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  zBack: number,
  zFront: number,
  heightDrop: number,
  thickness: number
): void {
  const halfT = thickness * 0.5;
  const dz = zFront - zBack;
  const dy = -heightDrop;
  const len = Math.hypot(dz, dy) || 1;
  // Perpendicular normal in (y, z) plane pointing roughly up-forward
  const ny = dz / len;
  const nz = -dy / len;

  const yTop = cy + heightDrop * 0.5;
  const yBot = cy - heightDrop * 0.5;

  const profileYZ: Vec2[] = [
    [yTop + ny * halfT, zBack + nz * halfT],
    [yBot + ny * halfT, zFront + nz * halfT],
    [yBot - ny * halfT, zFront - nz * halfT],
    [yTop - ny * halfT, zBack - nz * halfT],
  ];
  addExtrudedProfileX(b, x0, x1, profileYZ, true);
}

// ============================================================================
// Shared 1990s Suburban Window & Shutter Sub-Assemblies (NO Solid Glass Quads!)
// ============================================================================

/**
 * Recessed 1990s vinyl/wood double-hung sash assembly (`Z < 0`), supporting
 * 6-over-6 (`cols = 3, rows = 2`) or 4-over-4 (`cols = 2, rows = 2`) divided-light grilles.
 */
function addSub90sDoubleHungSashUnit(
  b: MeshBuilder,
  cx: number,
  yBot: number,
  unitW: number,
  unitH: number,
  opts: {
    cols: number;
    rows: number;
    embedDepth: number;
    bevelSash?: boolean;
    includeJambs?: boolean;
  }
): void {
  const hw = unitW * 0.5;
  const yTop = yBot + unitH;
  const zBack = -opts.embedDepth;
  const jambT = 0.032;

  if (opts.includeJambs !== false) {
    // Left, right, top, bottom recessed vinyl jamb liners
    b.addBox(cx - hw, yBot, zBack, cx - hw + jambT, yTop, -0.012);
    b.addBox(cx + hw - jambT, yBot, zBack, cx + hw, yTop, -0.012);
    b.addBox(cx - hw + jambT, yTop - jambT, zBack, cx + hw - jambT, yTop, -0.012);
    b.addBox(cx - hw + jambT, yBot, zBack, cx + hw - jambT, yBot + 0.026, -0.012);
    // Interior vinyl parting track stops
    for (const s of [-1, 1]) {
      const px = cx + s * (hw - jambT - 0.005);
      b.addBox(px - 0.005, yBot + 0.026, -0.105, px + 0.005, yTop - jambT, -0.088);
    }
  }

  const innerHW = hw - (opts.includeJambs !== false ? jambT : 0.004);
  const innerBot = yBot + (opts.includeJambs !== false ? 0.026 : 0.004);
  const innerTop = yTop - (opts.includeJambs !== false ? jambT : 0.004);
  const meetY = innerBot + (innerTop - innerBot) * 0.505;
  const stileW = 0.036;
  const railH = 0.038;
  const muntinW = 0.015;
  const muntinD = 0.016;

  const addBar = (bx: number, by: number, bz: number, bw: number, bh: number, bd: number) => {
    if (opts.bevelSash) {
      b.addBeveledBox(bx, by, bz, bw, bh, bd, 0.004);
    } else {
      b.addBox(bx - bw * 0.5, by - bh * 0.5, bz - bd * 0.5, bx + bw * 0.5, by + bh * 0.5, bz + bd * 0.5);
    }
  };

  // --- Upper sash (recessed further in: Z around -0.115) ---
  const uZ = -0.116;
  const uD = 0.034;
  const uBot = meetY - 0.018;
  const uTop = innerTop;
  const uH = uTop - uBot;
  const uMid = (uBot + uTop) * 0.5;

  addBar(cx - innerHW + stileW * 0.5, uMid, uZ, stileW, uH, uD);
  addBar(cx + innerHW - stileW * 0.5, uMid, uZ, stileW, uH, uD);
  addBar(cx, uTop - railH * 0.5, uZ, innerHW * 2 - 0.002, railH, uD);
  addBar(cx, uBot + 0.018, uZ, innerHW * 2 - 0.002, 0.036, uD + 0.006);

  const uClearW = innerHW * 2 - stileW * 2;
  const uClearBot = uBot + 0.034;
  const uClearTop = uTop - railH;
  for (let c = 1; c < opts.cols; c++) {
    const mx = cx - uClearW * 0.5 + (uClearW * c) / opts.cols;
    b.addBox(mx - muntinW * 0.5, uClearBot, uZ - muntinD * 0.5, mx + muntinW * 0.5, uClearTop, uZ + muntinD * 0.5);
  }
  for (let r = 1; r < opts.rows; r++) {
    const my = uClearBot + ((uClearTop - uClearBot) * r) / opts.rows;
    b.addBox(cx - uClearW * 0.5, my - muntinW * 0.5, uZ - muntinD * 0.5, cx + uClearW * 0.5, my + muntinW * 0.5, uZ + muntinD * 0.5);
  }

  // --- Lower sash (stepped forward for authentic double-hung reveal: Z around -0.074) ---
  const lZ = -0.074;
  const lD = 0.034;
  const lBot = innerBot;
  const lTop = meetY + 0.018;
  const lH = lTop - lBot;
  const lMid = (lBot + lTop) * 0.5;

  addBar(cx - innerHW + stileW * 0.5, lMid, lZ, stileW, lH, lD);
  addBar(cx + innerHW - stileW * 0.5, lMid, lZ, stileW, lH, lD);
  addBar(cx, lTop - 0.018, lZ, innerHW * 2 - 0.002, 0.036, lD + 0.006);
  addBar(cx, lBot + 0.024, lZ, innerHW * 2 - 0.002, 0.048, lD);

  const lClearBot = lBot + 0.046;
  const lClearTop = lTop - 0.034;
  for (let c = 1; c < opts.cols; c++) {
    const mx = cx - uClearW * 0.5 + (uClearW * c) / opts.cols;
    b.addBox(mx - muntinW * 0.5, lClearBot, lZ - muntinD * 0.5, mx + muntinW * 0.5, lClearTop, lZ + muntinD * 0.5);
  }
  for (let r = 1; r < opts.rows; r++) {
    const my = lClearBot + ((lClearTop - lClearBot) * r) / opts.rows;
    b.addBox(cx - uClearW * 0.5, my - muntinW * 0.5, lZ - muntinD * 0.5, cx + uClearW * 0.5, my + muntinW * 0.5, lZ + muntinD * 0.5);
  }

  // Meeting rail cam lock & sash lift bar
  b.addBeveledBox(cx, meetY + 0.022, -0.092, 0.048, 0.016, 0.032, 0.003);
}

/** Crisp 1990s suburban sloped vinyl/wood exterior sill + profiled apron. */
function addSub90sSillAndApron(
  b: MeshBuilder,
  W: number,
  ySill: number,
  protrusion = 0.132,
  overhangX = 0.075
): void {
  const xHalf = W * 0.5 + overhangX;
  const sillYZ: Vec2[] = [
    [ySill - 0.056, -0.04],
    [ySill - 0.056, protrusion - 0.028],
    [ySill - 0.046, protrusion - 0.028],
    [ySill - 0.046, protrusion - 0.016],
    [ySill - 0.056, protrusion - 0.016],
    [ySill - 0.056, protrusion - 0.006],
    [ySill - 0.044, protrusion],
    [ySill - 0.004, protrusion],
    [ySill + 0.006, protrusion - 0.012],
    [ySill + 0.022, -0.04],
  ];
  addExtrudedProfileX(b, -xHalf, xHalf, sillYZ, true);

  // Under-sill molded apron trim
  const apronYZ: Vec2[] = [
    [ySill - 0.122, 0.0],
    [ySill - 0.122, 0.026],
    [ySill - 0.106, 0.038],
    [ySill - 0.056, 0.038],
    [ySill - 0.056, 0.0],
  ];
  addExtrudedProfileX(b, -(W * 0.5 + overhangX * 0.65), W * 0.5 + overhangX * 0.65, apronYZ, true);
}

/**
 * 1990s colonial louvered exterior shutter mounted proud at `Z ∈ [0.0, 0.045]`.
 * Includes outer stiles, top/mid/bottom rails, backing shadow baffle, 16 angled 3D louver slats,
 * and subtle faux mounting hardware.
 */
function addLouveredColonialShutter(
  b: MeshBuilder,
  xMin: number,
  xMax: number,
  yBot: number,
  yTop: number,
  slatsTotal = 16,
  hingeSide: -1 | 1 = -1
): void {
  const w = xMax - xMin;
  const h = yTop - yBot;
  const cx = (xMin + xMax) * 0.5;
  const cy = (yBot + yTop) * 0.5;
  const stileW = 0.046;
  const topRailH = 0.068;
  const botRailH = 0.088;
  const midRailH = 0.064;
  const midRailY = yBot + h * 0.48;
  const zFront = 0.045;

  // Thin shadow backing plate flush to exterior wall so siding never bleeds between slats
  b.addBox(xMin + 0.014, yBot + 0.014, 0.0, xMax - 0.014, yTop - 0.014, 0.011);

  // Outer stiles (front-beveled for crisp 1990s molded vinyl/wood edge highlights)
  addFrontBeveledBlock(b, xMin + stileW * 0.5, cy, 0.0, zFront, stileW, h, 0.007);
  addFrontBeveledBlock(b, xMax - stileW * 0.5, cy, 0.0, zFront, stileW, h, 0.007);

  // Top, mid divider, and bottom rails
  const innerW = w - stileW * 2 + 0.004;
  addFrontBeveledBlock(b, cx, yTop - topRailH * 0.5, 0.0, zFront, innerW, topRailH, 0.006);
  addFrontBeveledBlock(b, cx, midRailY, 0.0, zFront, innerW, midRailH, 0.006);
  addFrontBeveledBlock(b, cx, yBot + botRailH * 0.5, 0.0, zFront, innerW, botRailH, 0.006);

  // 16 angled 3D louver slats (8 in lower bay, 8 in upper bay)
  const lowerCount = Math.floor(slatsTotal / 2);
  const upperCount = slatsTotal - lowerCount;
  const slatX0 = xMin + stileW - 0.002;
  const slatX1 = xMax - stileW + 0.002;

  const lowerBot = yBot + botRailH + 0.018;
  const lowerTop = midRailY - midRailH * 0.5 - 0.018;
  for (let i = 0; i < lowerCount; i++) {
    const sy = lowerBot + ((lowerTop - lowerBot) * (i + 0.5)) / lowerCount;
    addAngledLouverSlatX(b, slatX0, slatX1, sy, 0.01, 0.041, 0.034, 0.011);
  }

  const upperBot = midRailY + midRailH * 0.5 + 0.018;
  const upperTop = yTop - topRailH - 0.018;
  for (let i = 0; i < upperCount; i++) {
    const sy = upperBot + ((upperTop - upperBot) * (i + 0.5)) / upperCount;
    addAngledLouverSlatX(b, slatX0, slatX1, sy, 0.01, 0.041, 0.034, 0.011);
  }

  // Subtle decorative shutter hinge straps near top & bottom on outer edge
  const hingeX = hingeSide < 0 ? xMin + 0.055 : xMax - 0.055;
  for (const hy of [yBot + 0.14, yTop - 0.14]) {
    b.addBox(hingeX - 0.038, hy - 0.011, zFront - 0.002, hingeX + 0.038, hy + 0.011, zFront + 0.007);
  }
}

/**
 * 1990s colonial raised two-panel exterior shutter mounted proud at `Z ∈ [0.0, 0.048]`.
 * Features recessed inner frame moldings and prominent beveled raised central panels.
 */
function addRaisedPanelColonialShutter(
  b: MeshBuilder,
  xMin: number,
  xMax: number,
  yBot: number,
  yTop: number,
  hingeSide: -1 | 1 = -1
): void {
  const w = xMax - xMin;
  const h = yTop - yBot;
  const cx = (xMin + xMax) * 0.5;
  const cy = (yBot + yTop) * 0.5;
  const stileW = 0.052;
  const topRailH = 0.072;
  const botRailH = 0.095;
  const midRailH = 0.074;
  const midRailY = yBot + h * 0.45;
  const zFront = 0.044;

  // Solid recessed backing plate
  b.addBox(xMin + 0.01, yBot + 0.01, 0.0, xMax - 0.01, yTop - 0.01, 0.016);

  // Perimeter stiles & rails
  addFrontBeveledBlock(b, xMin + stileW * 0.5, cy, 0.0, zFront, stileW, h, 0.007);
  addFrontBeveledBlock(b, xMax - stileW * 0.5, cy, 0.0, zFront, stileW, h, 0.007);

  const innerW = w - stileW * 2 + 0.004;
  addFrontBeveledBlock(b, cx, yTop - topRailH * 0.5, 0.0, zFront, innerW, topRailH, 0.006);
  addFrontBeveledBlock(b, cx, midRailY, 0.0, zFront, innerW, midRailH, 0.006);
  addFrontBeveledBlock(b, cx, yBot + botRailH * 0.5, 0.0, zFront, innerW, botRailH, 0.006);

  // Two beveled raised panels (lower + upper) with recessed perimeter ovolo frames
  const bays: [number, number][] = [
    [yBot + botRailH + 0.008, midRailY - midRailH * 0.5 - 0.008],
    [midRailY + midRailH * 0.5 + 0.008, yTop - topRailH - 0.008],
  ];
  const bayW = w - stileW * 2 - 0.016;
  for (const [by0, by1] of bays) {
    const bh = by1 - by0;
    const bcy = (by0 + by1) * 0.5;
    // Inner stepped bead frame around recessed panel shadow groove
    b.addBox(cx - bayW * 0.5, by0, 0.014, cx + bayW * 0.5, by0 + 0.016, 0.032);
    b.addBox(cx - bayW * 0.5, by1 - 0.016, 0.014, cx + bayW * 0.5, by1, 0.032);
    b.addBox(cx - bayW * 0.5, by0 + 0.016, 0.014, cx - bayW * 0.5 + 0.016, by1 - 0.016, 0.032);
    b.addBox(cx + bayW * 0.5 - 0.016, by0 + 0.016, 0.014, cx + bayW * 0.5, by1 - 0.016, 0.032);
    // Bold raised beveled panel tablet catching raking light
    addFrontBeveledBlock(b, cx, bcy, 0.015, 0.048, bayW - 0.046, bh - 0.046, 0.022);
  }

  // Faux colonial shutter hinge straps + bottom S-scroll shutter dog accent
  const hingeX = hingeSide < 0 ? xMin + 0.056 : xMax - 0.056;
  for (const hy of [yBot + 0.13, yTop - 0.13]) {
    b.addBox(hingeX - 0.042, hy - 0.012, zFront - 0.002, hingeX + 0.042, hy + 0.012, zFront + 0.008);
  }
  const dogX = hingeSide < 0 ? xMax - 0.065 : xMin + 0.065;
  b.addBeveledBox(dogX, yBot + 0.045, zFront + 0.008, 0.022, 0.075, 0.014, 0.004);
}

// ============================================================================
// 1. win_sub90s_shuttered_6over6 (1.00 x 1.52 x 0.32)
// ============================================================================

function buildSub90sShuttered6Over6Window(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.0;
  const H = 1.52;
  const hw = W * 0.5;

  // 1. Recessed 6-over-6 double-hung vinyl/wood window (NO glass quads!)
  addSub90sDoubleHungSashUnit(b, 0, 0.02, W - 0.06, H - 0.07, {
    cols: 3,
    rows: 2,
    embedDepth: 0.18,
    bevelSash: true,
    includeJambs: true,
  });

  // 2. Crisp white exterior brick-mold casing + profiled header drip cap + beveled sill & apron
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * (hw - 0.01), H * 0.5, -0.015, 0.042, 0.074, H - 0.02, 0.008);
    // Subtle outer backband fillet molding along casing edge
    b.addBox(
      s < 0 ? -hw - 0.048 : hw + 0.024,
      0.0,
      0.0,
      s < 0 ? -hw - 0.024 : hw + 0.048,
      H + 0.01,
      0.048
    );
  }

  // Profiled colonial header trim with sloped metal drip cap flashing
  const headYZ: Vec2[] = [
    [H - 0.036, -0.015],
    [H - 0.036, 0.046],
    [H + 0.028, 0.046],
    [H + 0.044, 0.068],
    [H + 0.064, 0.088],
    [H + 0.074, 0.088],
    [H + 0.082, 0.0],
    [H + 0.082, -0.015],
  ];
  addExtrudedProfileX(b, -(hw + 0.065), hw + 0.065, headYZ, true);

  addSub90sSillAndApron(b, W, 0.02, 0.132, 0.068);

  // 3. Pair of detailed 3D louvered colonial shutters (X in [-0.88, -0.52] and [+0.52, +0.88], 16 slats each!)
  addLouveredColonialShutter(b, -0.88, -0.52, -0.01, H + 0.01, 16, -1);
  addLouveredColonialShutter(b, 0.52, 0.88, -0.01, H + 0.01, 16, 1);

  return b.build();
}

// ============================================================================
// 2. win_sub90s_shuttered_panel_4over4 (1.00 x 1.52 x 0.32)
// ============================================================================

function buildSub90sShutteredPanel4Over4Window(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.0;
  const H = 1.52;
  const hw = W * 0.5;

  // 1. Recessed 4-over-4 double-hung window (NO glass quads!)
  addSub90sDoubleHungSashUnit(b, 0, 0.02, W - 0.06, H - 0.07, {
    cols: 2,
    rows: 2,
    embedDepth: 0.18,
    bevelSash: true,
    includeJambs: true,
  });

  // 2. Stepped exterior casing with bottom plinth blocks + profiled flat-pediment crown head trim
  for (const s of [-1, 1]) {
    const cx = s * (hw - 0.008);
    addFrontBeveledBlock(b, cx, H * 0.5 + 0.01, -0.015, 0.044, 0.076, H - 0.06, 0.008);
    // Decorative molded casing bead strip
    b.addBox(cx - 0.012, 0.05, 0.04, cx + 0.012, H - 0.04, 0.05);
    // Base casing plinth block
    addFrontBeveledBlock(b, cx, 0.052, 0.0, 0.052, 0.084, 0.072, 0.007);
  }

  // Slightly profiled flat-pediment colonial crown entablature header
  const crownYZ: Vec2[] = [
    [H - 0.034, -0.015],
    [H - 0.034, 0.052],
    [H - 0.012, 0.064],
    [H + 0.042, 0.064],
    [H + 0.062, 0.094],
    [H + 0.088, 0.128],
    [H + 0.114, 0.136],
    [H + 0.124, 0.122],
    [H + 0.132, 0.0],
    [H + 0.132, -0.015],
  ];
  addExtrudedProfileX(b, -(hw + 0.088), hw + 0.088, crownYZ, true);

  // Recessed tablet panel across crown frieze face
  addFrontBeveledBlock(b, 0, H + 0.018, 0.058, 0.076, W - 0.04, 0.046, 0.006);

  // Beveled sill + apron
  addSub90sSillAndApron(b, W, 0.02, 0.136, 0.078);

  // 3. Pair of raised two-panel colonial shutters (beveled raised panels instead of louvers!)
  addRaisedPanelColonialShutter(b, -0.88, -0.52, -0.01, H + 0.01, -1);
  addRaisedPanelColonialShutter(b, 0.52, 0.88, -0.01, H + 0.01, 1);

  return b.build();
}

// ============================================================================
// 3. win_sub90s_paired_mulled_shuttered (1.95 x 1.54 x 0.32)
// ============================================================================

function buildSub90sPairedMulledShutteredWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.95;
  const H = 1.54;
  const hw = W * 0.5;

  // 1. Twin mulled 6-over-6 double-hung units separated by a trim vertical mullion post
  const mullionW = 0.088;
  const unitW = (W - 0.08 - mullionW) * 0.5; // ~0.891m each
  const leftCx = -(mullionW * 0.5 + unitW * 0.5);
  const rightCx = mullionW * 0.5 + unitW * 0.5;

  addSub90sDoubleHungSashUnit(b, leftCx, 0.02, unitW, H - 0.07, {
    cols: 3,
    rows: 2,
    embedDepth: 0.18,
    bevelSash: false,
    includeJambs: true,
  });
  addSub90sDoubleHungSashUnit(b, rightCx, 0.02, unitW, H - 0.07, {
    cols: 3,
    rows: 2,
    embedDepth: 0.18,
    bevelSash: false,
    includeJambs: true,
  });

  // Central trim vertical mullion post (embedded + exterior fluted cover strip)
  b.addBox(-mullionW * 0.5, 0.02, -0.18, mullionW * 0.5, H - 0.04, 0.032);
  addFrontBeveledBlock(b, 0, H * 0.5, 0.01, 0.052, mullionW + 0.014, H - 0.03, 0.008);
  // Subtle paired vertical fluting beads on exterior mullion post
  b.addBox(-0.022, 0.06, 0.048, -0.01, H - 0.06, 0.058);
  b.addBox(0.01, 0.06, 0.048, 0.022, H - 0.06, 0.058);

  // 2. Outer brick-mold side casings + continuous crown head + continuous beveled sill & apron
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * (hw - 0.008), H * 0.5, -0.015, 0.044, 0.076, H - 0.02, 0.008);
  }

  const continuousHeadYZ: Vec2[] = [
    [H - 0.036, -0.015],
    [H - 0.036, 0.05],
    [H - 0.012, 0.062],
    [H + 0.042, 0.062],
    [H + 0.068, 0.098],
    [H + 0.096, 0.132],
    [H + 0.114, 0.136],
    [H + 0.126, 0.0],
    [H + 0.126, -0.015],
  ];
  addExtrudedProfileX(b, -(hw + 0.082), hw + 0.082, continuousHeadYZ, true);

  addSub90sSillAndApron(b, W, 0.02, 0.136, 0.074);

  // 3. Flanking outer louvered colonial shutters (16 angled slats each!)
  addLouveredColonialShutter(b, -(hw + 0.405), -(hw + 0.045), -0.01, H + 0.01, 16, -1);
  addLouveredColonialShutter(b, hw + 0.045, hw + 0.405, -0.01, H + 0.01, 16, 1);

  return b.build();
}

// ============================================================================
// 4. win_sub90s_palladian_foyer (2.15 x 2.08 x 0.36)
// ============================================================================

function buildSub90sPalladianFoyerWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.15;
  const hw = W * 0.5;
  const springY = 1.48;
  const centerW = 0.88;
  const archR = 0.435;
  const sideW = 0.42;
  const sideCx = 0.775;

  // 1. Tall central 6-over-6 double-hung window (Y in [0.02, 1.46], NO glass quads!)
  addSub90sDoubleHungSashUnit(b, 0, 0.02, centerW, springY - 0.04, {
    cols: 3,
    rows: 2,
    embedDepth: 0.2,
    bevelSash: false,
    includeJambs: true,
  });

  // Molded horizontal impost transom bar separating central sash from semicircular fanlight
  const impostYZ: Vec2[] = [
    [springY - 0.036, -0.2],
    [springY - 0.036, 0.056],
    [springY - 0.012, 0.082],
    [springY + 0.024, 0.082],
    [springY + 0.036, 0.056],
    [springY + 0.036, -0.2],
  ];
  addExtrudedProfileX(b, -(centerW * 0.5 + 0.06), centerW * 0.5 + 0.06, impostYZ, true);

  // 2. Iconic semicircular spoked fanlight arch (springing at Y = 1.50, radius 0.435, NO glass quads!)
  const archCy = springY + 0.02;
  // Recessed curved arch jamb liner inside wall reveal (Z in [-0.20, 0.0])
  const archJambRZ: Vec2[] = [
    [-0.026, -0.2],
    [0.018, -0.2],
    [0.018, 0.005],
    [-0.026, 0.005],
  ];
  addArchMoldingStrip(b, 0, archCy, archR, archR, 0, Math.PI, 16, archJambRZ, true);

  // Molded exterior curved archivolt frame (Z in [0.0, +0.118])
  const archivoltRZ: Vec2[] = [
    [-0.022, 0.0],
    [0.108, 0.0],
    [0.108, 0.068],
    [0.088, 0.114],
    [0.064, 0.118],
    [0.048, 0.086],
    [0.012, 0.082],
    [-0.012, 0.058],
    [-0.022, 0.058],
  ];
  addArchMoldingStrip(b, 0, archCy, archR, archR, 0, Math.PI, 16, archivoltRZ, true);

  // Inner curved half-ring fanlight muntin + central hub semicircle (Z around -0.095)
  const fanZ = -0.095;
  const innerRingRZ: Vec2[] = [
    [-0.009, fanZ - 0.01],
    [0.009, fanZ - 0.01],
    [0.009, fanZ + 0.01],
    [-0.009, fanZ + 0.01],
  ];
  addArchMoldingStrip(b, 0, archCy, 0.165, 0.165, 0, Math.PI, 10, innerRingRZ, true);

  // Semicircular fanlight center hub medallion
  const hubPts: Vec2[] = [[-0.062, archCy], [0.062, archCy]];
  for (let i = 1; i <= 7; i++) {
    const t = (i / 8) * Math.PI;
    hubPts.push([0.062 * Math.cos(t), archCy + 0.062 * Math.sin(t)]);
  }
  addExtrudedProfileZ(b, fanZ - 0.014, fanZ + 0.016, hubPts, true);

  // 5 radially radiating fanlight muntin spokes
  for (let i = 1; i <= 5; i++) {
    const t = (i / 6) * Math.PI;
    const ct = Math.cos(t);
    const st = Math.sin(t);
    addOrientedBar(
      b,
      [ct * 0.055, archCy + st * 0.055, fanZ],
      [ct * (archR - 0.018), archCy + st * (archR - 0.018), fanZ],
      0.009,
      0.011,
      [0, 0, 1]
    );
  }

  // Proud trapezoidal beveled keystone crowning the semicircular arch (Z up to +0.16)
  const ksY0 = archCy + archR - 0.032;
  const ksY1 = archCy + archR + 0.145;
  const keystoneXY: Vec2[] = [
    [-0.058, ksY0],
    [0.058, ksY0],
    [0.092, ksY1],
    [-0.092, ksY1],
  ];
  addExtrudedProfileZ(b, -0.01, 0.132, keystoneXY, true);
  const keystoneFaceXY: Vec2[] = [
    [-0.044, ksY0 + 0.016],
    [0.044, ksY0 + 0.016],
    [0.072, ksY1 - 0.016],
    [-0.072, ksY1 - 0.016],
  ];
  addExtrudedProfileZ(b, 0.128, 0.158, keystoneFaceXY, true);

  // 3. Flanking shorter 4-over-4 sidelight windows + horizontal cornice caps
  for (const s of [-1, 1]) {
    const sx = s * sideCx;
    addSub90sDoubleHungSashUnit(b, sx, 0.02, sideW, springY - 0.06, {
      cols: 2,
      rows: 2,
      embedDepth: 0.2,
      bevelSash: false,
      includeJambs: true,
    });

    // Molded horizontal entablature cornice cap over each sidelight aligned with arch springing
    const sideCapYZ: Vec2[] = [
      [springY - 0.05, -0.02],
      [springY - 0.05, 0.062],
      [springY - 0.018, 0.074],
      [springY + 0.022, 0.106],
      [springY + 0.052, 0.128],
      [springY + 0.068, 0.118],
      [springY + 0.072, -0.02],
    ];
    const x0 = s < 0 ? -(hw + 0.04) : centerW * 0.5 + 0.055;
    const x1 = s < 0 ? -(centerW * 0.5 + 0.055) : hw + 0.04;
    addExtrudedProfileX(b, x0, x1, sideCapYZ, true);

    // Solid curved spandrel trim infill above sidelight cornice to seal rectangular cutout cleanly around arch
    const spandrelXY: Vec2[] = [];
    const outerX = s * 1.035;
    const topY = 1.98;
    const rOuter = archR + 0.07;
    if (s < 0) {
      spandrelXY.push([outerX, springY + 0.068]);
      for (let i = 0; i <= 7; i++) {
        const theta = Math.PI - (i / 7) * (Math.PI * 0.44);
        const ax = Math.cos(theta) * rOuter;
        const ay = Math.min(topY, archCy + Math.sin(theta) * rOuter);
        spandrelXY.push([ax, ay]);
      }
      spandrelXY.push([outerX, topY]);
    } else {
      spandrelXY.push([outerX, topY]);
      for (let i = 7; i >= 0; i--) {
        const theta = (i / 7) * (Math.PI * 0.44);
        const ax = Math.cos(theta) * rOuter;
        const ay = Math.min(topY, archCy + Math.sin(theta) * rOuter);
        spandrelXY.push([ax, ay]);
      }
      spandrelXY.push([outerX, springY + 0.068]);
    }
    addExtrudedProfileZ(b, -0.18, 0.012, spandrelXY, true);
  }

  // 4. Four slender fluted pilasters separating center/sidelights and framing outer edges
  const pilasterXs = [-1.028, -0.502, 0.502, 1.028];
  for (const px of pilasterXs) {
    // Structural core + base plinth
    b.addBox(px - 0.046, 0.02, -0.18, px + 0.046, springY - 0.02, 0.048);
    addFrontBeveledBlock(b, px, 0.09, 0.0, 0.072, 0.106, 0.14, 0.008);
    // 3 proud vertical ribs creating 2 crisp classical flutes
    for (const rx of [-0.032, 0, 0.032]) {
      b.addBox(px + rx - 0.009, 0.16, 0.045, px + rx + 0.009, springY - 0.12, 0.066);
    }
    // Molded Doric pilaster necking & capital abacus
    addFrontBeveledBlock(b, px, springY - 0.095, 0.0, 0.074, 0.104, 0.046, 0.006);
    addFrontBeveledBlock(b, px, springY - 0.048, 0.0, 0.088, 0.118, 0.048, 0.007);
  }

  // 5. Continuous projecting beveled sill + apron + 4 mini bracket blocks beneath pilasters
  addSub90sSillAndApron(b, W, 0.02, 0.155, 0.06);
  for (const px of pilasterXs) {
    addFrontBeveledBlock(b, px, -0.095, 0.0, 0.082, 0.086, 0.088, 0.008);
  }

  return b.build();
}

// ============================================================================
// 5. win_sub90s_bay_living_rooflet (2.35 x 1.68 x 0.76)
// ============================================================================

/** Build a local 2x3 casement sash frame (centered on X=0, Y in [0..h], Z in [-0.04..+0.02], NO glass quads). */
function buildBayCasementSashMesh(w: number, h: number, cols: number, rows: number): RawMeshData {
  const sb = new MeshBuilder();
  const hw = w * 0.5;
  const frameW = 0.042;
  const sashW = 0.034;

  // Outer perimeter casing frame
  sb.addBox(-hw, 0, -0.045, -hw + frameW, h, 0.025);
  sb.addBox(hw - frameW, 0, -0.045, hw, h, 0.025);
  sb.addBox(-hw + frameW, 0, -0.045, hw - frameW, frameW, 0.025);
  sb.addBox(-hw + frameW, h - frameW, -0.045, hw - frameW, h, 0.025);

  // Recessed inner casement sash frame
  const sw = hw - frameW;
  const sZ0 = -0.034;
  const sZ1 = 0.006;
  sb.addBox(-sw, frameW, sZ0, -sw + sashW, h - frameW, sZ1);
  sb.addBox(sw - sashW, frameW, sZ0, sw, h - frameW, sZ1);
  sb.addBox(-sw + sashW, frameW, sZ0, sw - sashW, frameW + sashW, sZ1);
  sb.addBox(-sw + sashW, h - frameW - sashW, sZ0, sw - sashW, h - frameW, sZ1);

  // Divided-light muntin bars
  const cw = (sw - sashW) * 2;
  const cy0 = frameW + sashW;
  const cy1 = h - frameW - sashW;
  const mw = 0.015;
  for (let c = 1; c < cols; c++) {
    const mx = -cw * 0.5 + (cw * c) / cols;
    sb.addBox(mx - mw * 0.5, cy0, -0.022, mx + mw * 0.5, cy1, -0.004);
  }
  for (let r = 1; r < rows; r++) {
    const my = cy0 + ((cy1 - cy0) * r) / rows;
    sb.addBox(-cw * 0.5, my - mw * 0.5, -0.022, cw * 0.5, my + mw * 0.5, -0.004);
  }

  // Subtle exterior sash drip molding lip along bottom & top
  sb.addBeveledBox(0, frameW * 0.5, 0.012, w - 0.02, 0.024, 0.026, 0.004);
  sb.addBeveledBox(0, h - frameW * 0.5, 0.012, w - 0.02, 0.024, 0.026, 0.004);

  return sb.build();
}

/** Build a raised beveled apron panel centered at (0, 0, 0) facing +Z for the bay under-sill skirt. */
function buildBayApronPanelMesh(w: number, h: number): RawMeshData {
  const sb = new MeshBuilder();
  addFrontBeveledBlock(sb, 0, 0, -0.01, 0.026, w - 0.08, h - 0.06, 0.014);
  return sb.build();
}

function buildSub90sBayLivingRoofletWindow(): RawMeshData {
  const b = new MeshBuilder();

  // Exact 45-degree 3-sided bay footprint:
  // Wall corners at (-1.14, 0) & (+1.14, 0); front corners at (-0.62, +0.52) & (+0.62, +0.52)
  const wallHW = 1.14;
  const frontHW = 0.62;
  const projZ = 0.52;
  const winY0 = 0.04;
  const winH = 1.44;
  const winY1 = winY0 + winH; // 1.48

  // 1. Base sill/seat platform + beveled sill overhang + paneled under-sill apron + 2 corbel brackets
  const sillPolyXZ: Vec2[] = [
    [-wallHW - 0.04, -0.18],
    [wallHW + 0.04, -0.18],
    [wallHW + 0.04, 0.0],
    [frontHW + 0.03, projZ + 0.045],
    [-frontHW - 0.03, projZ + 0.045],
    [-wallHW - 0.04, 0.0],
  ];
  b.addPolygonSlab(sillPolyXZ, -0.04, 0.042);

  // Under-sill paneled skirt body (inset 3cm from sill edge)
  const apronPolyXZ: Vec2[] = [
    [-wallHW + 0.02, -0.04],
    [wallHW - 0.02, -0.04],
    [wallHW - 0.02, 0.0],
    [frontHW - 0.01, projZ - 0.01],
    [-frontHW + 0.01, projZ - 0.01],
    [-wallHW + 0.02, 0.0],
  ];
  b.addPolygonSlab(apronPolyXZ, -0.22, -0.04);

  // Raised decorative panels on all 3 faces of the under-sill apron
  const apronCenterY = -0.13;
  b.appendMesh(
    buildBayApronPanelMesh(frontHW * 2 - 0.04, 0.16),
    makeTransformMatrix(0, apronCenterY, projZ - 0.01, 0)
  );
  const sideApronMesh = buildBayApronPanelMesh(0.68, 0.16);
  b.appendMesh(sideApronMesh, makeTransformMatrix(-0.875, apronCenterY, 0.255, -Math.PI * 0.25));
  b.appendMesh(sideApronMesh, makeTransformMatrix(0.875, apronCenterY, 0.255, Math.PI * 0.25));

  // Two sculpted wood corbel brackets supporting the cantilevered front bay corners
  const bayCorbelYZ: Vec2[] = [
    [-0.34, 0.0],
    [-0.34, 0.08],
    [-0.29, 0.16],
    [-0.24, 0.22],
    [-0.22, 0.36],
    [-0.2, 0.38],
    [-0.2, 0.0],
  ];
  for (const s of [-1, 1]) {
    const cx = s * (frontHW - 0.04);
    addExtrudedProfileX(b, cx - 0.042, cx + 0.042, bayCorbelYZ, true);
  }

  // 2. Recessed wall return liners + 4 vertical corner mullion posts
  for (const s of [-1, 1]) {
    // Wall reveal side jambs (Z in [-0.18, +0.02])
    b.addBox(s < 0 ? -wallHW - 0.02 : wallHW - 0.045, 0.02, -0.18, s < 0 ? -wallHW + 0.045 : wallHW + 0.02, winY1 + 0.04, 0.025);
    // Front 45-degree corner chamfered mullion posts
    b.addCylinder(s * frontHW, projZ, winY0 - 0.01, winY1 + 0.02, 0.048, 0.048, 8, true, true);
    // Subtle decorative base & cap rings on front bay posts
    b.addCylinder(s * frontHW, projZ, winY0, winY0 + 0.055, 0.056, 0.056, 8, true, true);
    b.addCylinder(s * frontHW, projZ, winY1 - 0.055, winY1, 0.056, 0.056, 8, true, true);
  }
  // Wall reveal top lintel liner
  b.addBox(-wallHW, winY1, -0.18, wallHW, winY1 + 0.06, 0.02);

  // 3. Center wide picture window sash (4x3 muntin grid, NO glass quads!)
  const centerSash = buildBayCasementSashMesh(frontHW * 2 - 0.04, winH, 4, 3);
  b.appendMesh(centerSash, makeTransformMatrix(0, winY0, projZ, 0));

  // 4. Left & right 45-degree angled casement window sashes (2x3 muntin grid, NO glass quads!)
  const sideLen = Math.hypot(wallHW - frontHW, projZ) - 0.04; // ~0.695m
  const sideSash = buildBayCasementSashMesh(sideLen, winH, 2, 3);
  const sideMidX = (wallHW + frontHW) * 0.5;
  const sideMidZ = projZ * 0.5;
  b.appendMesh(sideSash, makeTransformMatrix(-sideMidX, winY0, sideMidZ, -Math.PI * 0.25));
  b.appendMesh(sideSash, makeTransformMatrix(sideMidX, winY0, sideMidZ, Math.PI * 0.25));

  // 5. Bay head soffit, stepped fascia cornice & miniature hipped standing-seam rooflet
  const soffitPolyXZ: Vec2[] = [
    [-wallHW - 0.04, -0.18],
    [wallHW + 0.04, -0.18],
    [wallHW + 0.04, 0.0],
    [frontHW + 0.02, projZ + 0.04],
    [-frontHW - 0.02, projZ + 0.04],
    [-wallHW - 0.04, 0.0],
  ];
  b.addPolygonSlab(soffitPolyXZ, winY1, winY1 + 0.055);

  // Stepped overhanging fascia cornice ring around rooflet eaves
  const fasciaPolyXZ: Vec2[] = [
    [-wallHW - 0.06, -0.02],
    [wallHW + 0.06, -0.02],
    [wallHW + 0.06, 0.0],
    [frontHW + 0.04, projZ + 0.052],
    [-frontHW - 0.04, projZ + 0.052],
    [-wallHW - 0.06, 0.0],
  ];
  b.addPolygonSlab(fasciaPolyXZ, winY1 + 0.055, winY1 + 0.115);

  // Miniature hipped rooflet body (strictly watertight outward-wound 5-face solid!)
  const yEave = winY1 + 0.115; // 1.595
  const yPeak = yEave + 0.305; // 1.90
  const eaveWallX = wallHW + 0.06; // 1.20
  const eaveFrontX = frontHW + 0.04; // 0.66
  const eaveProjZ = projZ + 0.052; // 0.572

  const L0: Vec3 = [-eaveWallX, yEave, 0.0];
  const L1: Vec3 = [-eaveFrontX, yEave, eaveProjZ];
  const R1: Vec3 = [eaveFrontX, yEave, eaveProjZ];
  const R0: Vec3 = [eaveWallX, yEave, 0.0];
  const RL: Vec3 = [-eaveFrontX, yPeak, 0.0];
  const RR: Vec3 = [eaveFrontX, yPeak, 0.0];

  // Front sloped plane (+Y, +Z)
  b.addQuad(L1, R1, RR, RL);
  // Left & right hip triangles
  b.addFlatTri(L0, L1, RL);
  b.addFlatTri(R1, R0, RR);
  // Back wall vertical face (-Z)
  b.addQuad(R0, L0, RL, RR);
  // Bottom closure face (-Y)
  b.addQuad(L0, R0, R1, L1);

  // Standing-seam metal roof ribs along the front slope (7 crisp raised seams)
  const frontSeamCount = 7;
  for (let i = 0; i < frontSeamCount; i++) {
    const t = (i + 0.5) / frontSeamCount;
    const sx = -eaveFrontX + 0.06 + t * (eaveFrontX * 2 - 0.12);
    addOrientedBar(
      b,
      [sx, yEave + 0.008, eaveProjZ - 0.012],
      [sx, yPeak + 0.01, 0.008],
      0.01,
      0.014,
      [0, 1, 0]
    );
  }

  // Exact planar standing-seam ribs on left & right angled hip triangles (2 per hip)
  // Every start & end lies strictly on the edges of the hip triangle (L0, L1, RL) / (R0, R1, RR).
  for (const s of [-1, 1]) {
    const pWall: Vec3 = [s * eaveWallX, yEave, 0.0];
    const pFront: Vec3 = [s * eaveFrontX, yEave, eaveProjZ];
    const pPeak: Vec3 = [s * eaveFrontX, yPeak, 0.0];
    const lerp3 = (a: Vec3, c: Vec3, t: number): Vec3 => [
      a[0] + (c[0] - a[0]) * t,
      a[1] + (c[1] - a[1]) * t,
      a[2] + (c[2] - a[2]) * t,
    ];
    // Lower hip seam: from eave t=0.33 up to back wall edge t=0.66
    const s0 = lerp3(pWall, pFront, 0.33);
    const e0 = lerp3(pWall, pPeak, 0.66);
    addOrientedBar(
      b,
      [s0[0], s0[1] + 0.009, s0[2]],
      [e0[0], e0[1] + 0.009, e0[2] + 0.006],
      0.009,
      0.012,
      [0, 1, 0]
    );
    // Upper hip seam: from eave t=0.66 up to hip ridge edge t=0.66
    const s1 = lerp3(pWall, pFront, 0.66);
    const e1 = lerp3(pFront, pPeak, 0.66);
    addOrientedBar(
      b,
      [s1[0], s1[1] + 0.009, s1[2]],
      [e1[0], e1[1] + 0.009, e1[2]],
      0.009,
      0.012,
      [0, 1, 0]
    );
  }

  // Prominent hip ridge caps & top wall counter-flashing bar
  addOrientedBar(b, [L1[0], L1[1] + 0.012, L1[2] - 0.008], [RL[0], RL[1] + 0.014, RL[2]], 0.017, 0.015, [0, 1, 0]);
  addOrientedBar(b, [R1[0], R1[1] + 0.012, R1[2] - 0.008], [RR[0], RR[1] + 0.014, RR[2]], 0.017, 0.015, [0, 1, 0]);
  b.addBeveledBox(0, yPeak + 0.016, 0.018, eaveFrontX * 2 + 0.06, 0.042, 0.036, 0.006);

  return b.build();
}

// ============================================================================
// 6. porch_col_sub90s_colonial_turned (0.28 x 2.65 x 0.28, centered X=0, Z=0)
// ============================================================================

function buildSub90sColonialTurnedPorchColumn(): RawMeshData {
  const b = new MeshBuilder();

  // 1. Square chamfered pedestal base plinth (Y in [0.0, 0.138])
  b.addBeveledBox(0, 0.036, 0, 0.278, 0.072, 0.278, 0.008);
  b.addBeveledBox(0, 0.104, 0, 0.246, 0.064, 0.246, 0.007);

  // 2. Continuous classical turned lathe: Tuscan base moldings + entasis shaft + astragal + Doric echinus
  // Strictly monotonic non-decreasing Y from 0.132 to 2.552
  const profile: Vec2[] = [
    // Tuscan base: lower torus + fillet + concave scotia + upper astragal + apophyge
    [0.118, 0.132],
    [0.124, 0.148],
    [0.123, 0.168],
    [0.112, 0.184],
    [0.104, 0.194],
    [0.109, 0.208],
    [0.105, 0.222],
    [0.097, 0.242],
    [0.095, 0.268],
    // Gently entasis-tapered colonial round shaft (Y in [0.268, 2.28])
    [0.095, 0.52],
    [0.0945, 0.82],
    [0.093, 1.12],
    [0.0905, 1.42],
    [0.0875, 1.72],
    [0.084, 1.98],
    [0.0805, 2.22],
    [0.0785, 2.285],
    // Astragal necking ring (crisp projecting torus + twin fillets)
    [0.084, 2.295],
    [0.090, 2.312],
    [0.089, 2.326],
    [0.081, 2.338],
    // Hypotrachelium neck
    [0.078, 2.352],
    [0.0785, 2.41],
    // Annulet rings + bold molded Doric echinus ovolo flare
    [0.086, 2.42],
    [0.083, 2.432],
    [0.092, 2.444],
    [0.108, 2.468],
    [0.122, 2.498],
    [0.129, 2.526],
    [0.131, 2.552],
  ];
  b.addLathe(0, 0, profile, 24, true);

  // 3. Square chamfered Doric abacus + top cymatium cap plate (Y in [2.548, 2.650])
  b.addBeveledBox(0, 2.584, 0, 0.274, 0.068, 0.274, 0.008);
  b.addBeveledBox(0, 2.633, 0, 0.28, 0.034, 0.28, 0.006);

  return b.build();
}

// ============================================================================
// 7. gable_vent_sub90s_arched_louver (0.86 x 0.82 x 0.16)
// ============================================================================

function buildSub90sArchedLouverGableVent(): RawMeshData {
  const b = new MeshBuilder();
  const archCy = 0.4;
  const innerR = 0.295;
  const outerR = 0.4;

  // 1. Solid arched shadow baffle backing plate (Z in [-0.04, +0.014])
  const backXY: Vec2[] = [
    [-0.36, 0.035],
    [0.36, 0.035],
  ];
  for (let i = 0; i <= 16; i++) {
    const t = (i / 16) * Math.PI;
    backXY.push([0.36 * Math.cos(t), archCy + 0.36 * Math.sin(t)]);
  }
  addExtrudedProfileZ(b, -0.04, 0.014, backXY, true);

  // 2. Wide molded outer vertical jamb casings + springline impost blocks
  for (const s of [-1, 1]) {
    const jx = s * 0.348;
    addFrontBeveledBlock(b, jx, 0.228, 0.0, 0.084, 0.106, 0.345, 0.01);
    // Inner stepped trim bead along jamb opening
    b.addBox(
      s < 0 ? -innerR - 0.022 : innerR,
      0.056,
      0.012,
      s < 0 ? -innerR : innerR + 0.022,
      archCy + 0.004,
      0.068
    );
    // Decorative springline impost block
    addFrontBeveledBlock(b, s * 0.352, archCy, 0.0, 0.094, 0.122, 0.042, 0.007);
  }

  // 3. Bold molded semicircular arch casing frame (20 segments, stepped colonial brick-mold profile)
  const archFrameRZ: Vec2[] = [
    [-0.004, 0.0],
    [0.108, 0.0],
    [0.108, 0.056],
    [0.09, 0.086],
    [0.064, 0.094],
    [0.042, 0.08],
    [0.016, 0.074],
    [-0.004, 0.058],
  ];
  addArchMoldingStrip(b, 0, archCy, innerR, innerR, 0, Math.PI, 20, archFrameRZ, true);

  // Inner curved louver-pocket bead ring
  const innerBeadRZ: Vec2[] = [
    [-0.016, 0.012],
    [0.004, 0.012],
    [0.004, 0.062],
    [-0.016, 0.062],
  ];
  addArchMoldingStrip(b, 0, archCy, innerR, innerR, 0, Math.PI, 16, innerBeadRZ, true);

  // 4. Proud beveled trapezoidal keystone crown at arch apex (top at Y = 0.82, Z up to +0.118)
  const ksY0 = archCy + innerR - 0.022;
  const ksY1 = archCy + outerR + 0.02; // 0.82
  const ksXY: Vec2[] = [
    [-0.048, ksY0],
    [0.048, ksY0],
    [0.074, ksY1],
    [-0.074, ksY1],
  ];
  addExtrudedProfileZ(b, 0.0, 0.102, ksXY, true);
  const ksFaceXY: Vec2[] = [
    [-0.036, ksY0 + 0.014],
    [0.036, ksY0 + 0.014],
    [0.056, ksY1 - 0.014],
    [-0.056, ksY1 - 0.014],
  ];
  addExtrudedProfileZ(b, 0.098, 0.118, ksFaceXY, true);

  // 5. Projecting bottom sill & under-sill apron (Y in [0.0, 0.066])
  const sillYZ: Vec2[] = [
    [0.018, -0.02],
    [0.018, 0.096],
    [0.028, 0.114],
    [0.054, 0.114],
    [0.064, 0.096],
    [0.066, -0.02],
  ];
  addExtrudedProfileX(b, -0.43, 0.43, sillYZ, true);
  addFrontBeveledBlock(b, 0, 0.012, 0.0, 0.054, 0.78, 0.024, 0.005);

  // 6. 11 angled horizontal 3D louver blades filling both vertical & arched openings + center mullion
  const bladeCount = 11;
  const yStart = 0.092;
  const yEnd = 0.652;
  for (let i = 0; i < bladeCount; i++) {
    const by = yStart + ((yEnd - yStart) * i) / (bladeCount - 1);
    let halfSpan = innerR - 0.008;
    if (by > archCy) {
      const dy = by - archCy;
      const chordSq = Math.max(0.0025, (innerR - 0.006) * (innerR - 0.006) - dy * dy);
      halfSpan = Math.sqrt(chordSq);
    }
    addAngledLouverSlatX(b, -halfSpan, halfSpan, by, 0.012, 0.066, 0.038, 0.012);
  }

  // Central vertical louver stiffener mullion
  b.addBeveledBox(0, 0.372, 0.044, 0.026, 0.612, 0.048, 0.005);

  return b.build();
}

// ============================================================================
// 8. sconce_sub90s_coach_lantern (0.22 x 0.46 x 0.28)
// ============================================================================

function buildSub90sCoachLanternSconce(): RawMeshData {
  const b = new MeshBuilder();
  const lanZ = 0.156;

  // 1. Beveled octagonal colonial wall backplate (Z in [-0.02, +0.026], Y in [0.145, 0.335])
  const plateOuterXY: Vec2[] = [
    [-0.036, 0.145],
    [0.036, 0.145],
    [0.058, 0.175],
    [0.058, 0.305],
    [0.036, 0.335],
    [-0.036, 0.335],
    [-0.058, 0.305],
    [-0.058, 0.175],
  ];
  addExtrudedProfileZ(b, -0.02, 0.015, plateOuterXY, true);

  const plateInnerXY: Vec2[] = [
    [-0.028, 0.16],
    [0.028, 0.16],
    [0.045, 0.184],
    [0.045, 0.296],
    [0.028, 0.32],
    [-0.028, 0.32],
    [-0.045, 0.296],
    [-0.045, 0.184],
  ];
  addExtrudedProfileZ(b, 0.014, 0.026, plateInnerXY, true);

  // Decorative brass mounting cap nuts + central arm boss on backplate
  b.addBeveledBox(0, 0.275, 0.032, 0.034, 0.036, 0.022, 0.005);
  for (const ny of [0.185, 0.305]) {
    b.addBeveledBox(0, ny, 0.031, 0.014, 0.014, 0.014, 0.003);
  }

  // 2. Graceful curved wrought-iron scroll arm + lower support scroll bracket
  const upperArmPts: Vec3[] = [
    [0, 0.275, 0.028],
    [0, 0.298, 0.054],
    [0, 0.326, 0.086],
    [0, 0.342, 0.118],
    [0, 0.344, 0.146],
    [0, 0.336, lanZ],
  ];
  for (let i = 0; i < upperArmPts.length - 1; i++) {
    addOrientedBar(b, upperArmPts[i], upperArmPts[i + 1], 0.007, 0.0085, [1, 0, 0]);
  }

  // Decorative lower S-scroll strut tying backplate to lower lantern cage
  const lowerBracePts: Vec3[] = [
    [0, 0.195, 0.024],
    [0, 0.178, 0.054],
    [0, 0.152, 0.074],
    [0, 0.132, 0.095],
    [0, 0.122, lanZ - 0.052],
  ];
  for (let i = 0; i < lowerBracePts.length - 1; i++) {
    addOrientedBar(b, lowerBracePts[i], lowerBracePts[i + 1], 0.0055, 0.0065, [1, 0, 0]);
  }

  // Petite upper decorative scroll curl beneath arm
  const curlPts: Vec3[] = [
    [0, 0.296, 0.056],
    [0, 0.274, 0.072],
    [0, 0.258, 0.062],
    [0, 0.264, 0.044],
  ];
  for (let i = 0; i < curlPts.length - 1; i++) {
    addOrientedBar(b, curlPts[i], curlPts[i + 1], 0.0045, 0.005, [1, 0, 0]);
  }

  // 3. Open hexagonal ribbed lantern cage (NO opaque glass quads — interior candle shows cleanly!)
  const yCageBot = 0.118;
  const yCageTop = 0.294;
  const rBot = 0.066;
  const rTop = 0.094;
  const hexVert = (i: number, r: number, y: number): Vec3 => {
    const a = (i / 6) * Math.PI * 2;
    return [Math.cos(a) * r, y, lanZ + Math.sin(a) * r];
  };

  for (let i = 0; i < 6; i++) {
    const iNext = (i + 1) % 6;
    const vb0 = hexVert(i, rBot, yCageBot);
    const vb1 = hexVert(iNext, rBot, yCageBot);
    const vt0 = hexVert(i, rTop, yCageTop);
    const vt1 = hexVert(iNext, rTop, yCageTop);

    // 6 tapered hexagonal corner mullion ribs
    addOrientedBar(b, vb0, vt0, 0.0065, 0.0065, [0, 0, 1]);
    // Bottom & top hexagonal perimeter frame rails
    addOrientedBar(b, vb0, vb1, 0.007, 0.009, [0, 1, 0]);
    addOrientedBar(b, vt0, vt1, 0.008, 0.01, [0, 1, 0]);

    // Colonial upper arched corner filigree bars on each hexagonal window face
    const midTop: Vec3 = [
      (vt0[0] + vt1[0]) * 0.5,
      yCageTop - 0.006,
      (vt0[2] + vt1[2]) * 0.5,
    ];
    const sideDrop0: Vec3 = [
      vb0[0] * 0.16 + vt0[0] * 0.84,
      yCageTop - 0.032,
      vb0[2] * 0.16 + vt0[2] * 0.84,
    ];
    const sideDrop1: Vec3 = [
      vb1[0] * 0.16 + vt1[0] * 0.84,
      yCageTop - 0.032,
      vb1[2] * 0.16 + vt1[2] * 0.84,
    ];
    addOrientedBar(b, sideDrop0, midTop, 0.0038, 0.0042, [0, 1, 0]);
    addOrientedBar(b, midTop, sideDrop1, 0.0038, 0.0042, [0, 1, 0]);
  }

  // 4. Tiered hexagonal pagoda roof cap + 6 corner hip ribs + turned top ball-and-spire finial
  const pagodaProfile: Vec2[] = [
    [0.095, 0.292],
    [0.108, 0.296],
    [0.107, 0.304],
    [0.084, 0.326],
    [0.056, 0.354],
    [0.046, 0.358],
    [0.046, 0.376],
    [0.056, 0.382],
    [0.036, 0.398],
    [0.018, 0.408],
  ];
  b.addLathe(0, lanZ, pagodaProfile, 6, true);

  // 6 projecting corner hip roof ribs along pagoda slope
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addOrientedBar(
      b,
      [ca * 0.108, 0.302, lanZ + sa * 0.108],
      [ca * 0.054, 0.356, lanZ + sa * 0.054],
      0.0055,
      0.0055,
      [0, 1, 0]
    );
  }

  // Turned top finial spire (Y in [0.405, 0.460])
  const topFinialProfile: Vec2[] = [
    [0.019, 0.405],
    [0.011, 0.414],
    [0.018, 0.425],
    [0.017, 0.434],
    [0.009, 0.444],
    [0.004, 0.454],
    [0.0, 0.46],
  ];
  b.addLathe(0, lanZ, topFinialProfile, 12, true);

  // 5. Interior brass candle socket, drip bobeche dish & teardrop candelabra bulb (Y in [0.118, 0.258])
  const candleProfile: Vec2[] = [
    [0.018, 0.118],
    [0.014, 0.128],
    [0.028, 0.136], // drip bobeche rim
    [0.013, 0.142],
    [0.013, 0.202], // tall candle sleeve
    [0.016, 0.208], // brass bulb collar
    [0.011, 0.214],
    [0.018, 0.228], // teardrop flame bulb swell
    [0.014, 0.242],
    [0.006, 0.252],
    [0.0, 0.258],
  ];
  b.addLathe(0, lanZ, candleProfile, 12, true);

  // 6. Inverted hexagonal bottom pan + turned acorn pendant finial (Y in [0.0, 0.118])
  const bottomBasinProfile: Vec2[] = [
    [0.022, 0.068],
    [0.044, 0.088],
    [0.069, 0.112],
    [0.069, 0.118],
  ];
  b.addLathe(0, lanZ, bottomBasinProfile, 6, true);

  const dropFinialProfile: Vec2[] = [
    [0.0, 0.0],
    [0.006, 0.012],
    [0.016, 0.028],
    [0.017, 0.04],
    [0.011, 0.052],
    [0.021, 0.062],
    [0.022, 0.07],
  ];
  b.addLathe(0, lanZ, dropFinialProfile, 12, true);

  return b.build();
}

// ============================================================================
// Exported 1990s Suburban Windows, Porch Columns, Gable Vents & Coach Lanterns
// ============================================================================

export const SUBURBAN_1990S_WINDOWS_AND_TRIM: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'win_sub90s_shuttered_6over6',
      name: '1990s Suburban 6-over-6 Shuttered Double-Hung Window',
      category: 'window',
      tags: ['suburban_1990s', 'single_family', 'colonial', 'shuttered', 'double_hung'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_sub90s_shuttered_6over6',
        params: {},
      },
      bounds: { width: 1.0, height: 1.52, depth: 0.32 },
      embedDepth: 0.18,
      protrusionDepth: 0.14,
      cutout: { width: 0.94, height: 1.44, offsetY: 0 },
      sockets: [],
      defaultColor: [0.91, 0.91, 0.89],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildSub90sShuttered6Over6Window(),
  },
  {
    manifest: {
      id: 'win_sub90s_shuttered_panel_4over4',
      name: '1990s Suburban 4-over-4 Raised-Panel Shuttered Window',
      category: 'window',
      tags: ['suburban_1990s', 'single_family', 'ranch', 'shuttered', 'double_hung', 'traditional'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_sub90s_shuttered_panel_4over4',
        params: {},
      },
      bounds: { width: 1.0, height: 1.52, depth: 0.32 },
      embedDepth: 0.18,
      protrusionDepth: 0.14,
      cutout: { width: 0.94, height: 1.44, offsetY: 0 },
      sockets: [],
      defaultColor: [0.9, 0.9, 0.87],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildSub90sShutteredPanel4Over4Window(),
  },
  {
    manifest: {
      id: 'win_sub90s_paired_mulled_shuttered',
      name: '1990s Suburban Paired Mulled Shuttered Living Window',
      category: 'window',
      tags: ['suburban_1990s', 'single_family', 'colonial', 'neo_eclectic', 'paired', 'shuttered'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_sub90s_paired_mulled_shuttered',
        params: {},
      },
      bounds: { width: 1.95, height: 1.54, depth: 0.32 },
      embedDepth: 0.18,
      protrusionDepth: 0.14,
      cutout: { width: 1.88, height: 1.46, offsetY: 0 },
      sockets: [],
      defaultColor: [0.92, 0.91, 0.88],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildSub90sPairedMulledShutteredWindow(),
  },
  {
    manifest: {
      id: 'win_sub90s_palladian_foyer',
      name: '1990s Suburban Palladian Foyer Centerpiece Window',
      category: 'window',
      tags: ['suburban_1990s', 'single_family', 'palladian', 'foyer', 'neo_eclectic', 'ornate'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_sub90s_palladian_foyer',
        params: {},
      },
      bounds: { width: 2.15, height: 2.08, depth: 0.36 },
      embedDepth: 0.2,
      protrusionDepth: 0.16,
      cutout: { width: 2.02, height: 1.96, offsetY: 0 },
      sockets: [],
      defaultColor: [0.93, 0.92, 0.89],
      roughness: 0.54,
      metalness: 0.02,
    },
    generate: () => buildSub90sPalladianFoyerWindow(),
  },
  {
    manifest: {
      id: 'win_sub90s_bay_living_rooflet',
      name: '1990s Suburban 3-Sided Living Bay Window with Hipped Rooflet',
      category: 'window',
      tags: ['suburban_1990s', 'single_family', 'bay_window', 'ranch', 'colonial', 'ornate'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_sub90s_bay_living_rooflet',
        params: {},
      },
      bounds: { width: 2.35, height: 1.68, depth: 0.76 },
      embedDepth: 0.18,
      protrusionDepth: 0.58,
      cutout: { width: 2.2, height: 1.56, offsetY: 0 },
      sockets: [],
      defaultColor: [0.91, 0.9, 0.87],
      roughness: 0.56,
      metalness: 0.04,
    },
    generate: () => buildSub90sBayLivingRoofletWindow(),
  },
  {
    manifest: {
      id: 'porch_col_sub90s_colonial_turned',
      name: '1990s Suburban Colonial Turned Tapered Porch Column',
      category: 'porch_column',
      tags: ['suburban_1990s', 'single_family', 'colonial', 'porch', 'column'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'porch_col_sub90s_colonial_turned',
        params: {},
      },
      bounds: { width: 0.28, height: 2.65, depth: 0.28 },
      embedDepth: 0.0,
      protrusionDepth: 0.28,
      sockets: [],
      defaultColor: [0.94, 0.94, 0.92],
      roughness: 0.52,
      metalness: 0.02,
    },
    generate: () => buildSub90sColonialTurnedPorchColumn(),
  },
  {
    manifest: {
      id: 'gable_vent_sub90s_arched_louver',
      name: '1990s Suburban Arched Louvered Attic Gable Vent',
      category: 'gable_vent',
      tags: ['suburban_1990s', 'single_family', 'gable_vent', 'colonial', 'louver'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'gable_vent_sub90s_arched_louver',
        params: {},
      },
      bounds: { width: 0.86, height: 0.82, depth: 0.16 },
      embedDepth: 0.04,
      protrusionDepth: 0.12,
      sockets: [],
      defaultColor: [0.93, 0.93, 0.91],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildSub90sArchedLouverGableVent(),
  },
  {
    manifest: {
      id: 'sconce_sub90s_coach_lantern',
      name: '1990s Suburban Hexagonal Coach Lantern Wall Sconce',
      category: 'sconce',
      tags: ['suburban_1990s', 'single_family', 'coach_lantern', 'garage', 'porch'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'sconce_sub90s_coach_lantern',
        params: {},
      },
      bounds: { width: 0.22, height: 0.46, depth: 0.28 },
      embedDepth: 0.02,
      protrusionDepth: 0.26,
      sockets: [],
      defaultColor: [0.16, 0.17, 0.18],
      roughness: 0.42,
      metalness: 0.68,
    },
    generate: () => buildSub90sCoachLanternSconce(),
  },
];
