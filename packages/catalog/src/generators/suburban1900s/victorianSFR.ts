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

/** Connect a sequence of 3D points with slightly overlapping oriented rectangular bars. */
function addPolylineBars(
  b: MeshBuilder,
  pts: readonly Vec3[],
  hw: number,
  ht: number,
  upHint: Vec3 = [0, 0, 1]
): void {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const c = pts[i + 1];
    const dx = c[0] - a[0];
    const dy = c[1] - a[1];
    const dz = c[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-5) continue;
    const ext = Math.min(hw * 0.45, len * 0.2);
    const inv = ext / len;
    const p0: Vec3 = [a[0] - dx * inv, a[1] - dy * inv, a[2] - dz * inv];
    const p1: Vec3 = [c[0] + dx * inv, c[1] + dy * inv, c[2] + dz * inv];
    addOrientedBar(b, p0, p1, hw, ht, upHint);
  }
}

// ============================================================================
// Shared Victorian Queen Anne / Eastlake Trim & Sash Sub-Assemblies
// ============================================================================

/**
 * Victorian fluted/beaded vertical wood casing with top & bottom bullseye/Eastlake corner blocks.
 */
function addVictorianFlutedCasing(
  b: MeshBuilder,
  cx: number,
  yBot: number,
  yTop: number,
  casingW: number,
  zFront = 0.054,
  fluteCount = 3,
  includeCornerBlocks = true
): void {
  const blockH = includeCornerBlocks ? casingW * 1.15 : 0;
  const shaftBot = yBot + blockH;
  const shaftTop = yTop - blockH;
  const shaftH = shaftTop - shaftBot;
  const shaftCy = (shaftBot + shaftTop) * 0.5;

  // Backing plinth board spanning full height
  addFrontBeveledBlock(b, cx, shaftCy, -0.014, zFront - 0.012, casingW, shaftH, 0.006);

  // Raised vertical flutes/reeds catching raking sunlight
  const ribCount = fluteCount + 1;
  const usableW = casingW - 0.014;
  const ribW = Math.max(0.009, (usableW / (ribCount * 1.85)));
  for (let i = 0; i < ribCount; i++) {
    const t = ribCount === 1 ? 0.5 : i / (ribCount - 1);
    const rx = cx - usableW * 0.5 + ribW * 0.5 + t * (usableW - ribW);
    b.addBox(rx - ribW * 0.5, shaftBot + 0.006, zFront - 0.014, rx + ribW * 0.5, shaftTop - 0.006, zFront);
  }

  if (includeCornerBlocks) {
    // Bottom plinth block + incised face tablet
    addFrontBeveledBlock(b, cx, yBot + blockH * 0.5, -0.012, zFront + 0.008, casingW + 0.012, blockH, 0.007);
    // Top Victorian bullseye corner block (layered beveled octagon/square rosette)
    const topCy = yTop - blockH * 0.5;
    addFrontBeveledBlock(b, cx, topCy, -0.012, zFront + 0.01, casingW + 0.012, blockH, 0.007);
    addFrontBeveledBlock(b, cx, topCy, zFront + 0.004, zFront + 0.02, casingW * 0.62, blockH * 0.62, 0.008);
    addFrontBeveledBlock(b, cx, topCy, zFront + 0.014, zFront + 0.026, casingW * 0.28, blockH * 0.28, 0.005);
  }
}

/**
 * Victorian scrolled console bracket extruded along X at center `cx`, supporting a crown hood
 * or sill overhang. Mounted at `Z = 0`, projecting to `zProj` along `+Z`, spanning `Y ∈ [yBot, yTop]`.
 */
function addVictorianScrollBracket(
  b: MeshBuilder,
  cx: number,
  yBot: number,
  yTop: number,
  zProj: number,
  width = 0.056
): void {
  const h = yTop - yBot;
  const hw = width * 0.5;
  const profileYZ: Vec2[] = [
    [yBot, 0.0],
    [yBot, zProj * 0.24],
    [yBot + h * 0.14, zProj * 0.42],
    [yBot + h * 0.30, zProj * 0.34],
    [yBot + h * 0.48, zProj * 0.48],
    [yBot + h * 0.66, zProj * 0.78],
    [yBot + h * 0.80, zProj * 0.96],
    [yTop - h * 0.08, zProj],
    [yTop, zProj],
    [yTop, 0.0],
  ];
  addExtrudedProfileX(b, cx - hw, cx + hw, profileYZ, true);

  // Raised center scroll spine molding + twin side cheek volute beads
  const spineYZ: Vec2[] = [
    [yBot + h * 0.08, zProj * 0.22],
    [yBot + h * 0.26, zProj * 0.45],
    [yBot + h * 0.50, zProj * 0.56],
    [yBot + h * 0.74, zProj * 0.96],
    [yTop - h * 0.06, zProj + 0.012],
    [yTop - h * 0.02, zProj + 0.012],
    [yTop - h * 0.02, zProj * 0.65],
    [yBot + h * 0.08, zProj * 0.08],
  ];
  addExtrudedProfileX(b, cx - hw * 0.38, cx + hw * 0.38, spineYZ, true);

  // Subtle carved abacus cap atop the bracket
  b.addBeveledBox(cx, yTop - 0.011, zProj * 0.52, width + 0.014, 0.022, zProj + 0.012, 0.004);
}

/**
 * Victorian deep beveled wood sill with drip groove, molded under-apron, and apron corbel drops.
 */
function addVictorianBeveledSill(
  b: MeshBuilder,
  W: number,
  ySill: number,
  protrusion = 0.148,
  overhangX = 0.085,
  corbelXs?: readonly number[]
): void {
  const xHalf = W * 0.5 + overhangX;
  const sillYZ: Vec2[] = [
    [ySill - 0.064, -0.04],
    [ySill - 0.064, protrusion - 0.032],
    [ySill - 0.052, protrusion - 0.032],
    [ySill - 0.052, protrusion - 0.018],
    [ySill - 0.064, protrusion - 0.018],
    [ySill - 0.064, protrusion - 0.006],
    [ySill - 0.050, protrusion],
    [ySill - 0.008, protrusion],
    [ySill + 0.004, protrusion - 0.012],
    [ySill + 0.024, -0.04],
  ];
  addExtrudedProfileX(b, -xHalf, xHalf, sillYZ, true);

  // Molded Victorian ogee under-apron
  const apronHalf = W * 0.5 + overhangX * 0.58;
  const apronYZ: Vec2[] = [
    [ySill - 0.138, 0.0],
    [ySill - 0.138, 0.026],
    [ySill - 0.124, 0.042],
    [ySill - 0.106, 0.036],
    [ySill - 0.084, 0.052],
    [ySill - 0.064, 0.052],
    [ySill - 0.064, 0.0],
  ];
  addExtrudedProfileX(b, -apronHalf, apronHalf, apronYZ, true);

  // Under-sill corbel drop blocks
  const cxs = corbelXs ?? [-(W * 0.5 + 0.012), W * 0.5 + 0.012];
  for (const cx of cxs) {
    addFrontBeveledBlock(b, cx, ySill - 0.108, 0.0, 0.082, 0.062, 0.088, 0.008);
    addFrontBeveledBlock(b, cx, ySill - 0.162, 0.0, 0.062, 0.046, 0.032, 0.006);
  }
}

/**
 * Stepped projecting Victorian crown cornice hood with molded frieze, dentil row, and side brackets.
 */
function addVictorianCrownHood(
  b: MeshBuilder,
  W: number,
  yHead: number,
  opts: {
    overhangX: number;
    protrusionZ: number;
    hoodHeight: number;
    dentilCount: number;
    bracketXs: readonly number[];
    bracketHeight?: number;
  }
): void {
  const { overhangX, protrusionZ, hoodHeight, dentilCount, bracketXs } = opts;
  const xHalf = W * 0.5 + overhangX;
  const y0 = yHead - 0.028;
  const yFriezeTop = y0 + hoodHeight * 0.48;
  const yTop = y0 + hoodHeight;

  // Multi-stepped Victorian cornice crown profile extruded along X
  const crownYZ: Vec2[] = [
    [y0, -0.015],
    [y0, 0.056],
    [y0 + 0.018, 0.072],
    [yFriezeTop - 0.006, 0.072],
    [yFriezeTop + 0.012, 0.098],
    [yFriezeTop + 0.036, 0.132],
    [yTop - 0.032, protrusionZ - 0.012],
    [yTop - 0.010, protrusionZ],
    [yTop, protrusionZ - 0.008],
    [yTop + 0.010, 0.0],
    [yTop + 0.010, -0.015],
  ];
  addExtrudedProfileX(b, -xHalf, xHalf, crownYZ, true);

  // Carved recessed/raised Eastlake frieze tablet on front face
  addFrontBeveledBlock(
    b,
    0,
    (y0 + 0.018 + yFriezeTop) * 0.5,
    0.068,
    0.088,
    W - 0.06,
    (yFriezeTop - y0 - 0.028) * 0.72,
    0.007
  );

  // Crisp dentil molding row tucked beneath the projecting corona
  if (dentilCount > 0) {
    const dentilSpan = (xHalf - 0.045) * 2;
    const dentilY = yFriezeTop + 0.016;
    const dentilW = Math.min(0.032, (dentilSpan / dentilCount) * 0.48);
    const useSimpleDentil = dentilCount >= 12;
    for (let i = 0; i < dentilCount; i++) {
      const t = dentilCount === 1 ? 0.5 : i / (dentilCount - 1);
      const dx = -dentilSpan * 0.5 + t * dentilSpan;
      if (useSimpleDentil) {
        b.addBox(dx - dentilW * 0.5, dentilY - 0.017, 0.089, dx + dentilW * 0.5, dentilY + 0.017, 0.123);
      } else {
        b.addBeveledBox(dx, dentilY, 0.106, dentilW, 0.034, 0.034, 0.004);
      }
    }
  }

  // Supporting scrolled side/center brackets beneath the hood overhang
  const bh = opts.bracketHeight ?? 0.185;
  for (const bx of bracketXs) {
    addVictorianScrollBracket(b, bx, y0 - bh + 0.012, y0 + 0.018, protrusionZ * 0.74, 0.052);
  }
}

/**
 * Recessed 1900s Queen Anne double-hung sash unit (NO glass quads!):
 * - Lower sash: classic 1-over-1 open clear pane with meeting rail lock & brass sash lifts
 * - Upper sash: iconic Queen Anne perimeter border-muntin stained-glass squares around open central pane
 */
function addQueenAnneSashUnit(
  b: MeshBuilder,
  cx: number,
  yBot: number,
  unitW: number,
  unitH: number,
  opts: {
    embedDepth: number;
    borderStyle: 'full_perimeter' | 'top_and_sides' | 'top_row';
    includeJambs?: boolean;
    bevelSash?: boolean;
  }
): void {
  const hw = unitW * 0.5;
  const yTop = yBot + unitH;
  const zBack = -opts.embedDepth;
  const jambT = 0.032;

  if (opts.includeJambs !== false) {
    b.addBox(cx - hw, yBot, zBack, cx - hw + jambT, yTop, -0.01);
    b.addBox(cx + hw - jambT, yBot, zBack, cx + hw, yTop, -0.01);
    b.addBox(cx - hw + jambT, yTop - jambT, zBack, cx + hw - jambT, yTop, -0.01);
    b.addBox(cx - hw + jambT, yBot, zBack, cx + hw - jambT, yBot + 0.026, -0.01);
    // Vertical parting beads inside jamb tracks
    for (const s of [-1, 1]) {
      const px = cx + s * (hw - jambT - 0.005);
      b.addBox(px - 0.005, yBot + 0.026, -0.102, px + 0.005, yTop - jambT, -0.086);
    }
  }

  const innerHW = hw - (opts.includeJambs !== false ? jambT : 0.004);
  const innerBot = yBot + (opts.includeJambs !== false ? 0.026 : 0.004);
  const innerTop = yTop - (opts.includeJambs !== false ? jambT : 0.004);
  // Queen Anne proportions often put meeting rail slightly below midpoint or at 49%
  const meetY = innerBot + (innerTop - innerBot) * 0.495;
  const stileW = 0.038;
  const railH = 0.04;
  const muntinW = 0.014;
  const muntinD = 0.016;

  const addBar = (bx: number, by: number, bz: number, bw: number, bh: number, bd: number) => {
    if (opts.bevelSash) {
      b.addBeveledBox(bx, by, bz, bw, bh, bd, 0.004);
    } else {
      b.addBox(bx - bw * 0.5, by - bh * 0.5, bz - bd * 0.5, bx + bw * 0.5, by + bh * 0.5, bz + bd * 0.5);
    }
  };

  // --- Upper sash (Z = -0.114): Queen Anne stained-glass border muntins (ALL OPEN CUTOUTS!) ---
  const uZ = -0.114;
  const uD = 0.034;
  const uBot = meetY - 0.018;
  const uTop = innerTop;
  const uH = uTop - uBot;
  const uMid = (uBot + uTop) * 0.5;

  addBar(cx - innerHW + stileW * 0.5, uMid, uZ, stileW, uH, uD);
  addBar(cx + innerHW - stileW * 0.5, uMid, uZ, stileW, uH, uD);
  addBar(cx, uTop - railH * 0.5, uZ, innerHW * 2 - 0.002, railH, uD);
  addBar(cx, uBot + 0.018, uZ, innerHW * 2 - 0.002, 0.036, uD + 0.006);

  const cX0 = cx - innerHW + stileW;
  const cX1 = cx + innerHW - stileW;
  const cY0 = uBot + 0.036;
  const cY1 = uTop - railH;
  const clearW = cX1 - cX0;
  const clearH = cY1 - cY0;
  const borderS = Math.min(0.105, clearW * 0.21, clearH * 0.21);

  // Horizontal upper border muntin bar
  const yTopBorder = cY1 - borderS;
  b.addBox(cX0, yTopBorder - muntinW * 0.5, uZ - muntinD * 0.5, cX1, yTopBorder + muntinW * 0.5, uZ + muntinD * 0.5);

  // Left & right vertical border muntin bars
  const xLeftBorder = cX0 + borderS;
  const xRightBorder = cX1 - borderS;
  if (opts.borderStyle === 'full_perimeter' || opts.borderStyle === 'top_and_sides') {
    b.addBox(xLeftBorder - muntinW * 0.5, cY0, uZ - muntinD * 0.5, xLeftBorder + muntinW * 0.5, cY1, uZ + muntinD * 0.5);
    b.addBox(xRightBorder - muntinW * 0.5, cY0, uZ - muntinD * 0.5, xRightBorder + muntinW * 0.5, cY1, uZ + muntinD * 0.5);
  } else {
    // Top-row corner border dividers
    b.addBox(xLeftBorder - muntinW * 0.5, yTopBorder, uZ - muntinD * 0.5, xLeftBorder + muntinW * 0.5, cY1, uZ + muntinD * 0.5);
    b.addBox(xRightBorder - muntinW * 0.5, yTopBorder, uZ - muntinD * 0.5, xRightBorder + muntinW * 0.5, cY1, uZ + muntinD * 0.5);
  }

  // Intermediate vertical dividers along the top border strip (creating crisp stained-glass squares)
  const topMidDivs = clearW > 0.65 ? 3 : 2;
  for (let i = 1; i < topMidDivs; i++) {
    const mx = xLeftBorder + ((xRightBorder - xLeftBorder) * i) / topMidDivs;
    b.addBox(mx - muntinW * 0.5, yTopBorder, uZ - muntinD * 0.5, mx + muntinW * 0.5, cY1, uZ + muntinD * 0.5);
  }

  if (opts.borderStyle === 'full_perimeter') {
    // Bottom horizontal border bar + bottom intermediate square dividers
    const yBotBorder = cY0 + borderS;
    b.addBox(cX0, yBotBorder - muntinW * 0.5, uZ - muntinD * 0.5, cX1, yBotBorder + muntinW * 0.5, uZ + muntinD * 0.5);
    for (let i = 1; i < topMidDivs; i++) {
      const mx = xLeftBorder + ((xRightBorder - xLeftBorder) * i) / topMidDivs;
      b.addBox(mx - muntinW * 0.5, cY0, uZ - muntinD * 0.5, mx + muntinW * 0.5, yBotBorder, uZ + muntinD * 0.5);
    }
    // Side horizontal square dividers along left and right border columns
    const sideDivs = clearH > 0.65 ? 3 : 2;
    for (let j = 1; j < sideDivs; j++) {
      const my = yBotBorder + ((yTopBorder - yBotBorder) * j) / sideDivs;
      b.addBox(cX0, my - muntinW * 0.5, uZ - muntinD * 0.5, xLeftBorder, my + muntinW * 0.5, uZ + muntinD * 0.5);
      b.addBox(xRightBorder, my - muntinW * 0.5, uZ - muntinD * 0.5, cX1, my + muntinW * 0.5, uZ + muntinD * 0.5);
    }
  } else if (opts.borderStyle === 'top_and_sides') {
    // 2 side dividers on left & right columns
    for (let j = 1; j <= 2; j++) {
      const my = cY0 + ((yTopBorder - cY0) * j) / 3;
      b.addBox(cX0, my - muntinW * 0.5, uZ - muntinD * 0.5, xLeftBorder, my + muntinW * 0.5, uZ + muntinD * 0.5);
      b.addBox(xRightBorder, my - muntinW * 0.5, uZ - muntinD * 0.5, cX1, my + muntinW * 0.5, uZ + muntinD * 0.5);
    }
  }

  // --- Lower sash (Z = -0.072): crisp open 1-over-1 clear pane ---
  const lZ = -0.072;
  const lD = 0.034;
  const lBot = innerBot;
  const lTop = meetY + 0.018;
  const lH = lTop - lBot;
  const lMid = (lBot + lTop) * 0.5;

  addBar(cx - innerHW + stileW * 0.5, lMid, lZ, stileW, lH, lD);
  addBar(cx + innerHW - stileW * 0.5, lMid, lZ, stileW, lH, lD);
  addBar(cx, lTop - 0.018, lZ, innerHW * 2 - 0.002, 0.036, lD + 0.006);
  addBar(cx, lBot + 0.026, lZ, innerHW * 2 - 0.002, 0.052, lD);

  // Brass meeting-rail cam lock & twin sash lift pulls on lower rail
  if (opts.bevelSash) {
    b.addBeveledBox(cx, meetY + 0.022, -0.09, 0.048, 0.016, 0.03, 0.003);
    for (const s of [-1, 1]) {
      b.addBeveledBox(cx + s * Math.min(0.18, clearW * 0.28), lBot + 0.028, lZ + 0.022, 0.042, 0.014, 0.016, 0.003);
    }
  } else {
    b.addBox(cx - 0.024, meetY + 0.014, -0.105, cx + 0.024, meetY + 0.03, -0.075);
    for (const s of [-1, 1]) {
      const lx = cx + s * Math.min(0.18, clearW * 0.28);
      b.addBox(lx - 0.021, lBot + 0.021, lZ + 0.014, lx + 0.021, lBot + 0.035, lZ + 0.03);
    }
  }
}

// ============================================================================
// 1. win_vic_tall_1over1_hood (0.95 x 1.85 x 0.36)
// ============================================================================

function buildVicTall1Over1HoodWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 0.95;
  const H = 1.85;
  const hw = W * 0.5;

  // 1. Recessed Queen Anne 1-over-1 double-hung sash with full perimeter border-muntin squares
  addQueenAnneSashUnit(b, 0, 0.024, W - 0.06, H - 0.064, {
    embedDepth: 0.18,
    borderStyle: 'full_perimeter',
    includeJambs: true,
    bevelSash: true,
  });

  // 2. Fluted wood exterior side casings with bullseye corner blocks
  const casingW = 0.096;
  for (const s of [-1, 1]) {
    addVictorianFlutedCasing(b, s * (hw + 0.018), 0.02, H - 0.01, casingW, 0.056, 3, true);
  }

  // 3. Stepped projecting crown cornice hood supported on twin scroll brackets
  addVictorianCrownHood(b, W, H, {
    overhangX: 0.125,
    protrusionZ: 0.178,
    hoodHeight: 0.185,
    dentilCount: 9,
    bracketXs: [-(hw + 0.042), hw + 0.042],
    bracketHeight: 0.20,
  });

  // 4. Deep beveled sill with under-apron and twin apron drop blocks
  addVictorianBeveledSill(b, W, 0.024, 0.152, 0.098, [-(hw + 0.016), hw + 0.016]);

  return b.build();
}

// ============================================================================
// 2. win_vic_parlor_transom_pair (1.85 x 1.88 x 0.36)
// ============================================================================

function buildVicParlorTransomPairWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.85;
  const H = 1.88;
  const hw = W * 0.5;
  const yTransomBot = 1.38;
  const yTransomTop = 1.835;

  // 1. Twin tall parlor double-hung windows separated by a central fluted vertical mullion post
  const mullionW = 0.108;
  const outerInset = 0.036;
  const unitW = (W - outerInset * 2 - mullionW) * 0.5;
  const leftCx = -(mullionW * 0.5 + unitW * 0.5);
  const rightCx = mullionW * 0.5 + unitW * 0.5;

  addQueenAnneSashUnit(b, leftCx, 0.024, unitW, yTransomBot - 0.054, {
    embedDepth: 0.18,
    borderStyle: 'top_row',
    includeJambs: true,
    bevelSash: false,
  });
  addQueenAnneSashUnit(b, rightCx, 0.024, unitW, yTransomBot - 0.054, {
    embedDepth: 0.18,
    borderStyle: 'top_row',
    includeJambs: true,
    bevelSash: false,
  });

  // Central fluted vertical mullion post (structural core + exterior fluted cover + mini capital/plinth)
  b.addBox(-mullionW * 0.5, 0.024, -0.18, mullionW * 0.5, yTransomBot - 0.02, 0.024);
  addVictorianFlutedCasing(b, 0, 0.024, yTransomBot - 0.02, mullionW + 0.008, 0.062, 3, true);

  // 2. Continuous molded horizontal transom bar separating twin parlor windows from diamond transom
  const tBarYZ: Vec2[] = [
    [yTransomBot - 0.036, -0.18],
    [yTransomBot - 0.036, 0.068],
    [yTransomBot - 0.016, 0.096],
    [yTransomBot + 0.022, 0.096],
    [yTransomBot + 0.044, 0.066],
    [yTransomBot + 0.044, -0.18],
  ];
  addExtrudedProfileX(b, -(hw + 0.042), hw + 0.042, tBarYZ, true);

  // 3. Continuous leaded diamond-grille Victorian transom (ALL OPEN DIAMOND CUTOUTS!)
  const tInnerX0 = -(hw - outerInset - 0.032);
  const tInnerX1 = hw - outerInset - 0.032;
  const tInnerY0 = yTransomBot + 0.044;
  const tInnerY1 = yTransomTop - 0.026;
  const tZ = -0.096;

  // Recessed transom outer jambs & sash rails
  b.addBox(-(hw - outerInset), tInnerY0, -0.18, tInnerX0, yTransomTop, -0.01);
  b.addBox(tInnerX1, tInnerY0, -0.18, hw - outerInset, yTransomTop, -0.01);
  b.addBox(tInnerX0, yTransomTop - 0.026, -0.18, tInnerX1, yTransomTop, -0.01);

  const tSashW = 0.034;
  b.addBox(tInnerX0, tInnerY0, tZ - 0.018, tInnerX0 + tSashW, tInnerY1, tZ + 0.018);
  b.addBox(tInnerX1 - tSashW, tInnerY0, tZ - 0.018, tInnerX1, tInnerY1, tZ + 0.018);
  b.addBox(tInnerX0 + tSashW, tInnerY0, tZ - 0.018, tInnerX1 - tSashW, tInnerY0 + tSashW, tZ + 0.018);
  b.addBox(tInnerX0 + tSashW, tInnerY1 - tSashW, tZ - 0.018, tInnerX1 - tSashW, tInnerY1, tZ + 0.018);

  // Crisscrossing ±45° diamond leaded muntin bars across transom opening
  const dX0 = tInnerX0 + tSashW;
  const dX1 = tInnerX1 - tSashW;
  const dY0 = tInnerY0 + tSashW;
  const dY1 = tInnerY1 - tSashW;
  const dW = dX1 - dX0;
  const diamonds = 8;
  const stepX = dW / diamonds;

  // Inner horizontal trim rails framing the diamond band
  b.addBox(dX0, dY0 + 0.042, tZ - 0.008, dX1, dY0 + 0.054, tZ + 0.008);
  b.addBox(dX0, dY1 - 0.054, tZ - 0.008, dX1, dY1 - 0.042, tZ + 0.008);

  for (let i = 0; i < diamonds; i++) {
    const xL = dX0 + i * stepX;
    const xR = xL + stepX;
    const xMid = (xL + xR) * 0.5;
    const yMid = (dY0 + dY1) * 0.5;
    // Lower-left to top-mid, top-mid to lower-right (diamond chevron)
    addOrientedBar(b, [xL, yMid, tZ], [xMid, dY1, tZ], 0.006, 0.008, [0, 0, 1]);
    addOrientedBar(b, [xMid, dY1, tZ], [xR, yMid, tZ], 0.006, 0.008, [0, 0, 1]);
    // Lower-left to bottom-mid, bottom-mid to lower-right
    addOrientedBar(b, [xL, yMid, tZ], [xMid, dY0, tZ], 0.006, 0.008, [0, 0, 1]);
    addOrientedBar(b, [xMid, dY0, tZ], [xR, yMid, tZ], 0.006, 0.008, [0, 0, 1]);
  }
  // Subtle transom mid vertical muntin aligned over central mullion
  b.addBox(-0.012, dY0, tZ - 0.012, 0.012, dY1, tZ + 0.012);

  // 4. Outer fluted casings with corner rosette blocks
  for (const s of [-1, 1]) {
    addVictorianFlutedCasing(b, s * (hw + 0.016), 0.02, H - 0.01, 0.098, 0.056, 2, true);
  }

  // 5. Dentiled bracketed crown entablature hood (3 brackets: left, center, right!)
  addVictorianCrownHood(b, W, H, {
    overhangX: 0.13,
    protrusionZ: 0.178,
    hoodHeight: 0.195,
    dentilCount: 12,
    bracketXs: [-(hw + 0.04), 0, hw + 0.04],
    bracketHeight: 0.19,
  });

  // 6. Continuous deep molded sill & apron with 3 drop corbels
  addVictorianBeveledSill(b, W, 0.024, 0.152, 0.098, [-(hw + 0.015), 0, hw + 0.015]);

  return b.build();
}

// ============================================================================
// 3. win_vic_turret_narrow_sash (0.78 x 1.78 x 0.32)
// ============================================================================

function buildVicTurretNarrowSashWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 0.78;
  const H = 1.78;
  const hw = W * 0.5;

  // 1. Slim 1-over-1 recessed sashes with Queen Anne top-and-sides border lites (NO glass quads!)
  addQueenAnneSashUnit(b, 0, 0.024, W - 0.05, H - 0.062, {
    embedDepth: 0.16,
    borderStyle: 'top_and_sides',
    includeJambs: true,
    bevelSash: true,
  });

  // 2. Narrow beaded casing compact enough to sit cleanly on an octagonal turret facet
  const casingW = 0.068;
  for (const s of [-1, 1]) {
    const cx = s * (hw + 0.008);
    addVictorianFlutedCasing(b, cx, 0.02, H - 0.01, casingW, 0.048, 2, true);
  }

  // 3. Compact stepped Victorian hood molding with dentils and slim side brackets
  addVictorianCrownHood(b, W, H, {
    overhangX: 0.072,
    protrusionZ: 0.156,
    hoodHeight: 0.155,
    dentilCount: 7,
    bracketXs: [-(hw + 0.016), hw + 0.016],
    bracketHeight: 0.165,
  });

  // 4. Compact corbeled sill & molded under-apron with twin Victorian corbels
  addVictorianBeveledSill(b, W, 0.024, 0.142, 0.062, [-(hw - 0.005), hw - 0.005]);
  // Additional curved scroll corbels directly beneath sill ends for rich turret silhouette
  for (const s of [-1, 1]) {
    addVictorianScrollBracket(b, s * (hw - 0.06), -0.175, -0.036, 0.118, 0.044);
  }

  return b.build();
}

// ============================================================================
// 4. win_vic_gable_attic_arched (1.05 x 1.38 x 0.32)
// ============================================================================

function buildVicGableAtticArchedWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.05;
  const hw = W * 0.5;
  const ySpring = 0.84;
  const rInner = 0.435; // inner arch opening radius -> apex at 1.275
  const zBack = -0.16;

  // 1. Lower rectangular recessed jambs (Y in [0.024, ySpring]) + lower 2-over-2 open sash
  const jambT = 0.032;
  const openHW = rInner;
  b.addBox(-(openHW + jambT), 0.024, zBack, -openHW, ySpring, -0.01);
  b.addBox(openHW, 0.024, zBack, openHW + jambT, ySpring, -0.01);
  b.addBox(-openHW, 0.024, zBack, openHW, 0.05, -0.01);

  // Curved recessed arch jamb liner (Z in [-0.16, -0.01])
  const archJambRZ: Vec2[] = [
    [0.0, zBack],
    [jambT, zBack],
    [jambT, -0.01],
    [0.0, -0.01],
  ];
  addArchMoldingStrip(b, 0, ySpring, rInner, rInner, 0, Math.PI, 16, archJambRZ, true);

  // Lower sash frame (2-over-2 open cutouts: horizontal meeting bar + vertical center muntin)
  const sZ = -0.088;
  const stileW = 0.036;
  const ySashBot = 0.05;
  const yMeet = 0.445;

  // Lower sash perimeter rails & stiles
  b.addBeveledBox(-openHW + stileW * 0.5, (ySashBot + ySpring) * 0.5, sZ, stileW, ySpring - ySashBot, 0.034, 0.004);
  b.addBeveledBox(openHW - stileW * 0.5, (ySashBot + ySpring) * 0.5, sZ, stileW, ySpring - ySashBot, 0.034, 0.004);
  b.addBeveledBox(0, ySashBot + 0.024, sZ, openHW * 2 - 0.004, 0.048, 0.036, 0.004);
  // Springline transom meeting rail separating lower 2-over-2 from arched sunburst fanlight
  b.addBeveledBox(0, ySpring - 0.018, sZ, openHW * 2, 0.042, 0.046, 0.005);
  // Mid 2-over-2 horizontal meeting rail + vertical center muntin (4 open rectangular panes!)
  b.addBeveledBox(0, yMeet, sZ + 0.006, openHW * 2 - stileW * 2 + 0.008, 0.032, 0.036, 0.004);
  b.addBox(-0.011, ySashBot + 0.046, sZ - 0.01, 0.011, ySpring - 0.036, sZ + 0.01);
  // Subtle cam lock at center
  b.addBeveledBox(0, yMeet + 0.02, sZ + 0.016, 0.04, 0.014, 0.022, 0.003);

  // 2. Semicircular arched sunburst fanlight sash & radiating spoked muntins (ALL OPEN CUTOUTS!)
  const archSashRZ: Vec2[] = [
    [-0.036, sZ - 0.018],
    [0.002, sZ - 0.018],
    [0.002, sZ + 0.018],
    [-0.036, sZ + 0.018],
  ];
  addArchMoldingStrip(b, 0, ySpring, rInner, rInner, 0, Math.PI, 16, archSashRZ, true);

  // Inner concentric sunburst hub half-ring (r = 0.145)
  const hubR = 0.145;
  const hubRingRZ: Vec2[] = [
    [-0.016, sZ - 0.01],
    [0.016, sZ - 0.01],
    [0.016, sZ + 0.012],
    [-0.016, sZ + 0.012],
  ];
  addArchMoldingStrip(b, 0, ySpring, hubR, hubR, 0, Math.PI, 12, hubRingRZ, true);

  // 7 radiating spoked sunburst muntin bars from hub ring out to arched sash rim
  const spokeCount = 7;
  for (let i = 1; i <= spokeCount; i++) {
    const theta = (i / (spokeCount + 1)) * Math.PI;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    addOrientedBar(
      b,
      [ct * (hubR - 0.006), ySpring + st * (hubR - 0.006), sZ],
      [ct * (rInner - 0.028), ySpring + st * (rInner - 0.028), sZ],
      0.0075,
      0.0095,
      [0, 0, 1]
    );
  }

  // Carved semicircular wooden sunburst hub boss resting on springline rail
  const bossXY: Vec2[] = [[-0.072, ySpring - 0.006], [0.072, ySpring - 0.006]];
  for (let i = 0; i <= 8; i++) {
    const t = (i / 8) * Math.PI;
    bossXY.push([0.072 * Math.cos(t), ySpring + 0.072 * Math.sin(t)]);
  }
  addExtrudedProfileZ(b, sZ - 0.012, sZ + 0.026, bossXY, true);

  // 3. Flanking vertical beaded exterior casings + springline impost blocks
  const casingW = 0.094;
  for (const s of [-1, 1]) {
    addVictorianFlutedCasing(b, s * (rInner + casingW * 0.5), 0.024, ySpring - 0.018, casingW, 0.056, 2, false);
    // Base plinth block & springline impost capital block
    addFrontBeveledBlock(b, s * (rInner + casingW * 0.5), 0.068, -0.01, 0.068, casingW + 0.016, 0.088, 0.007);
    addFrontBeveledBlock(b, s * (rInner + casingW * 0.5 + 0.004), ySpring, -0.01, 0.088, casingW + 0.032, 0.048, 0.008);
  }

  // 4. Molded arched brick-mold hood surround (18 segments, stepped Victorian hood profile)
  const archHoodRZ: Vec2[] = [
    [-0.004, -0.01],
    [0.098, -0.01],
    [0.106, 0.036],
    [0.118, 0.068],
    [0.118, 0.104],
    [0.094, 0.126],
    [0.062, 0.102],
    [0.034, 0.078],
    [0.008, 0.066],
    [-0.004, 0.054],
  ];
  addArchMoldingStrip(b, 0, ySpring, rInner, rInner, 0, Math.PI, 18, archHoodRZ, true);

  // 5. Carved crown keystone at arch apex (projecting to Z = +0.158, top at Y = 1.385)
  const ksY0 = ySpring + rInner - 0.022;
  const ksY1 = ySpring + rInner + 0.112;
  const ksXY: Vec2[] = [
    [-0.052, ksY0],
    [0.052, ksY0],
    [0.082, ksY1],
    [-0.082, ksY1],
  ];
  addExtrudedProfileZ(b, -0.006, 0.136, ksXY, true);
  // Beveled front Eastlake shield tablet + stepped cornice cap on keystone
  addFrontBeveledBlock(b, 0, (ksY0 + ksY1) * 0.5, 0.132, 0.158, 0.094, (ksY1 - ksY0) * 0.62, 0.01);
  b.addBeveledBox(0, ksY1 + 0.012, 0.084, 0.184, 0.026, 0.168, 0.005);

  // 6. Deep beveled bracketed sill
  addVictorianBeveledSill(b, W, 0.024, 0.148, 0.085, [-(hw - 0.04), hw - 0.04]);
  for (const s of [-1, 1]) {
    addVictorianScrollBracket(b, s * (hw - 0.045), -0.185, -0.036, 0.124, 0.048);
  }

  return b.build();
}

// ============================================================================
// 5. door_vic_eastlake_carved (1.45 x 2.42 x 0.38)
// ============================================================================

function buildVicEastlakeCarvedDoor(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.45;
  const H = 2.42;
  const hw = W * 0.5;
  const zBack = -0.20;

  // Layout inside opening X in [-0.67, +0.67], Y in [0.0, 2.35]:
  // - Main carved Eastlake door leaf: X in [-0.62, +0.30], Y in [0.038, 1.98]
  // - Vertical fluted mullion: X in [0.30, 0.37], Y in [0.038, 1.98]
  // - Stained-glass grid sidelight: X in [0.37, 0.63], Y in [0.038, 1.98]
  // - Horizontal 4-pane transom: X in [-0.62, +0.63], Y in [2.04, 2.34]
  const openX0 = -0.64;
  const openX1 = 0.64;
  const yTransomBot = 1.98;
  const yTransomTop = 2.34;
  const doorZ0 = -0.145;
  const doorZ1 = -0.085;
  const doorZMid = (doorZ0 + doorZ1) * 0.5;

  // 1. Deep recessed vestibule jamb liners + beveled hardwood/stone threshold sill
  b.addBox(openX0 - 0.042, 0.038, zBack, openX0, yTransomTop + 0.02, -0.01);
  b.addBox(openX1, 0.038, zBack, openX1 + 0.042, yTransomTop + 0.02, -0.01);
  b.addBox(openX0 - 0.042, yTransomTop, zBack, openX1 + 0.042, yTransomTop + 0.042, -0.01);

  // Beveled entry threshold sill (grounded at Y = 0)
  const threshYZ: Vec2[] = [
    [0.0, zBack],
    [0.0, 0.115],
    [0.026, 0.115],
    [0.042, 0.082],
    [0.042, zBack],
  ];
  addExtrudedProfileX(b, -(hw + 0.06), hw + 0.06, threshYZ, true);

  // 2. Main Eastlake Carved Wood Door Leaf (X in [-0.62, +0.30], Y in [0.042, 1.97])
  const dX0 = -0.62;
  const dX1 = 0.30;
  const dCx = (dX0 + dX1) * 0.5; // -0.16
  const dW = dX1 - dX0; // 0.92
  const stileW = 0.125;
  const gX0 = dX0 + stileW; // -0.495
  const gX1 = dX1 - stileW; // +0.175
  const gW = gX1 - gX0; // 0.67
  const yLockBot = 0.84;
  const yLockTop = 0.98;
  const yBotRailTop = 0.21;
  const yGlassSpring = 1.54;
  const archR = gW * 0.5; // 0.335 -> arch apex at 1.875

  // Outer door stiles & bottom/lock rails
  b.addBox(dX0, 0.042, doorZ0, gX0, 1.97, doorZ1);
  b.addBox(gX1, 0.042, doorZ0, dX1, 1.97, doorZ1);
  b.addBox(gX0, 0.042, doorZ0, gX1, yBotRailTop, doorZ1);
  b.addBox(gX0, yLockBot, doorZ0, gX1, yLockTop, doorZ1);

  // Door top arch spandrel header (solid wood ABOVE the arched open glass curve up to Y=1.97, leaving glass open!)
  const archSegs = 12;
  for (let i = 0; i < archSegs; i++) {
    const t0 = (i / archSegs) * Math.PI;
    const t1 = ((i + 1) / archSegs) * Math.PI;
    const xA = dCx + archR * Math.cos(t0);
    const yA = yGlassSpring + archR * Math.sin(t0);
    const xB = dCx + archR * Math.cos(t1);
    const yB = yGlassSpring + archR * Math.sin(t1);
    const spandrelXY: Vec2[] = [
      [xA, yA],
      [xA, 1.97],
      [xB, 1.97],
      [xB, yB],
    ];
    addExtrudedProfileZ(b, doorZ0, doorZ1, spandrelXY, true);
  }

  // Molded arched glass bezel frame & ornate corner spandrel beads around the open glass cutout
  const glassArchRZ: Vec2[] = [
    [-0.016, doorZ0 + 0.008],
    [0.022, doorZ0 + 0.008],
    [0.022, doorZ1 + 0.016],
    [-0.016, doorZ1 + 0.012],
  ];
  addArchMoldingStrip(b, dCx, yGlassSpring, archR, archR, 0, Math.PI, 14, glassArchRZ, true);
  // Straight vertical & bottom beveled glazing beads framing the open glass aperture
  b.addBox(gX0 - 0.014, yLockTop, doorZ1 - 0.004, gX0 + 0.014, yGlassSpring, doorZ1 + 0.014);
  b.addBox(gX1 - 0.014, yLockTop, doorZ1 - 0.004, gX1 + 0.014, yGlassSpring, doorZ1 + 0.014);
  addFrontBeveledBlock(b, dCx, yLockTop + 0.012, doorZ1 - 0.004, doorZ1 + 0.024, gW + 0.04, 0.028, 0.006);

  // Ornate Eastlake corner spandrel beads & carved bosses in the upper door spandrel corners
  for (const s of [-1, 1]) {
    const sx = dCx + s * (archR - 0.055);
    addFrontBeveledBlock(b, sx, 1.885, doorZ1 - 0.002, doorZ1 + 0.018, 0.072, 0.072, 0.008);
    addFrontBeveledBlock(b, sx, 1.885, doorZ1 + 0.012, doorZ1 + 0.026, 0.032, 0.032, 0.005);
  }

  // Incised Eastlake decorative rail & lower twin recessed carved wood panels (Y in [0.21, 0.84])
  // Solid recessed panel backing in lower door section ONLY (below yLockBot = 0.84; upper glass stays 100% open!)
  b.addBox(gX0, yBotRailTop, doorZ0 + 0.012, gX1, yLockBot, doorZ1 - 0.018);
  // Center vertical mullion dividing lower panels
  b.addBox(dCx - 0.036, yBotRailTop, doorZ0, dCx + 0.036, yLockBot, doorZ1);
  // Twin lower raised beveled panels with Eastlake incised cross-grooves & corner stops
  for (const s of [-1, 1]) {
    const px = dCx + s * (gW * 0.25 + 0.016);
    const pw = gW * 0.5 - 0.078;
    const py = (yBotRailTop + yLockBot) * 0.5;
    const ph = yLockBot - yBotRailTop - 0.072;
    addFrontBeveledBlock(b, px, py, doorZ1 - 0.018, doorZ1 + 0.014, pw, ph, 0.014);
    // Eastlake incised upper/lower horizontal bead strips across panel
    b.addBox(px - pw * 0.38, py + ph * 0.26, doorZ1 + 0.01, px + pw * 0.38, py + ph * 0.32, doorZ1 + 0.022);
    b.addBox(px - pw * 0.38, py - ph * 0.32, doorZ1 + 0.01, px + pw * 0.38, py - ph * 0.26, doorZ1 + 0.022);
    // Carved Eastlake central vertical medallion ridge
    addFrontBeveledBlock(b, px, py, doorZ1 + 0.01, doorZ1 + 0.024, pw * 0.42, ph * 0.34, 0.008);
  }
  // Incised Eastlake fluted dado frieze along lock rail (5 crisp decorative vertical flutes)
  for (let i = -2; i <= 2; i++) {
    const fx = dCx + i * 0.115;
    addFrontBeveledBlock(b, fx, (yLockBot + yLockTop) * 0.5, doorZ1 - 0.002, doorZ1 + 0.014, 0.056, 0.072, 0.006);
  }
  // Kickplate molding at bottom rail
  addFrontBeveledBlock(b, dCx, 0.125, doorZ1 - 0.002, doorZ1 + 0.014, dW - 0.06, 0.13, 0.006);

  // Brass mortise handle, escutcheon plate & thumb-latch on right stile (X ≈ +0.235)
  const hX = dX1 - 0.064;
  addFrontBeveledBlock(b, hX, 0.92, doorZ1 - 0.002, doorZ1 + 0.012, 0.048, 0.21, 0.005);
  // Mortise handle grip & shank
  addOrientedBar(b, [hX, 0.96, doorZ1 + 0.008], [hX, 0.96, doorZ1 + 0.052], 0.011, 0.011, [0, 1, 0]);
  b.addBeveledBox(hX, 0.96, doorZ1 + 0.058, 0.044, 0.044, 0.024, 0.009); // ornate brass knob
  addOrientedBar(b, [hX, 0.87, doorZ1 + 0.01], [hX, 0.87, doorZ1 + 0.044], 0.008, 0.008, [0, 1, 0]);
  b.addBeveledBox(hX, 0.855, doorZ1 + 0.044, 0.018, 0.058, 0.014, 0.004); // vertical latch pull

  // 3. Fluted Vertical Mullion & Narrow Stained-Glass Grid Sidelight (X in [0.30, 0.63])
  b.addBox(0.30, 0.042, zBack, 0.37, yTransomBot, 0.022);
  addVictorianFlutedCasing(b, 0.335, 0.042, yTransomBot, 0.074, 0.052, 2, false);

  const sX0 = 0.37;
  const sX1 = 0.63;
  const sCx = (sX0 + sX1) * 0.5;
  const sZ = -0.105;
  // Sidelight stiles & rails
  b.addBox(sX0, 0.042, sZ - 0.02, sX0 + 0.032, yTransomBot, sZ + 0.02);
  b.addBox(sX1 - 0.032, 0.042, sZ - 0.02, sX1, yTransomBot, sZ + 0.02);
  b.addBox(sX0, 0.042, sZ - 0.02, sX1, 0.64, sZ + 0.02); // lower solid wood kick panel
  addFrontBeveledBlock(b, sCx, 0.34, sZ + 0.016, sZ + 0.034, 0.165, 0.44, 0.012);
  b.addBox(sX0, yTransomBot - 0.036, sZ - 0.02, sX1, yTransomBot, sZ + 0.02);

  // Sidelight open stained-glass grid muntins (2 cols x 5 rows of open squares, NO glass quad!)
  const sgY0 = 0.64;
  const sgY1 = yTransomBot - 0.036;
  b.addBox(sCx - 0.007, sgY0, sZ - 0.008, sCx + 0.007, sgY1, sZ + 0.008);
  for (let r = 1; r <= 4; r++) {
    const ry = sgY0 + ((sgY1 - sgY0) * r) / 5;
    b.addBox(sX0 + 0.03, ry - 0.007, sZ - 0.008, sX1 - 0.03, ry + 0.007, sZ + 0.008);
  }

  // 4. Molded Transom Bar & Wide 4-Pane Horizontal Transom (Y in [2.04, 2.34], OPEN CUTOUTS!)
  const tBarYZ: Vec2[] = [
    [yTransomBot - 0.01, zBack],
    [yTransomBot - 0.01, 0.068],
    [yTransomBot + 0.018, 0.098],
    [yTransomBot + 0.048, 0.098],
    [yTransomBot + 0.064, 0.062],
    [yTransomBot + 0.064, zBack],
  ];
  addExtrudedProfileX(b, -(hw + 0.02), hw + 0.02, tBarYZ, true);

  const trY0 = yTransomBot + 0.064;
  const trY1 = yTransomTop;
  const trZ = -0.102;
  // Transom sash frame
  b.addBox(openX0, trY0, trZ - 0.018, openX0 + 0.034, trY1, trZ + 0.018);
  b.addBox(openX1 - 0.034, trY0, trZ - 0.018, openX1, trY1, trZ + 0.018);
  b.addBox(openX0 + 0.034, trY0, trZ - 0.018, openX1 - 0.034, trY0 + 0.028, trZ + 0.018);
  b.addBox(openX0 + 0.034, trY1 - 0.028, trZ - 0.018, openX1 - 0.034, trY1, trZ + 0.018);
  // 3 vertical muntins creating 4 crisp open panes + subtle Victorian corner border rails
  const trInnerX0 = openX0 + 0.034;
  const trInnerX1 = openX1 - 0.034;
  const trClearY0 = trY0 + 0.028;
  const trClearY1 = trY1 - 0.028;
  for (let c = 1; c <= 3; c++) {
    const mx = trInnerX0 + ((trInnerX1 - trInnerX0) * c) / 4;
    b.addBox(mx - 0.008, trClearY0, trZ - 0.009, mx + 0.008, trClearY1, trZ + 0.009);
  }
  // Subtle top stained-glass accent border bar inside transom
  b.addBox(trInnerX0, trClearY1 - 0.064, trZ - 0.007, trInnerX1, trClearY1 - 0.052, trZ + 0.007);

  // 5. Outer Fluted Victorian Pilaster Casings & Bracketed Entablature Crown
  for (const s of [-1, 1]) {
    addVictorianFlutedCasing(b, s * (hw - 0.018), 0.04, H - 0.04, 0.115, 0.064, 3, true);
  }

  addVictorianCrownHood(b, W, H, {
    overhangX: 0.135,
    protrusionZ: 0.178,
    hoodHeight: 0.21,
    dentilCount: 11,
    bracketXs: [-(hw + 0.02), hw + 0.02],
    bracketHeight: 0.22,
  });

  // Subtle exterior transom frieze rosette medallions
  for (const rx of [-0.42, 0.0, 0.42]) {
    addFrontBeveledBlock(b, rx, H + 0.045, 0.084, 0.102, 0.056, 0.056, 0.008);
  }

  // Silence unused local if any
  void doorZMid;

  return b.build();
}

// ============================================================================
// 6. porch_col_vic_turned_gingerbread (0.32 x 2.85 x 0.32, centered X=0, Z=0)
// ============================================================================

/**
 * Reusable single projecting pierced scroll/gingerbread bracket in `+X` plane (`Z` thickness),
 * to be rotated 4 ways (`0, π/2, π, 3π/2`) around the upper capital block.
 */
function buildSinglePorchGingerbreadBracket(): RawMeshData {
  const b = new MeshBuilder();
  const rStart = 0.072; // seats slightly inside square capital block (half-width 0.078)
  const rOut = 0.275; // projects boldly beneath porch beam
  const yBot = 2.34;
  const yTop = 2.75;
  const halfT = 0.015; // 30mm thick fret-sawn wood gingerbread

  // 1. Vertical back rail against column capital & horizontal top brace under porch beam
  b.addBox(rStart, yBot, -halfT * 1.05, rStart + 0.032, yTop, halfT * 1.05);
  b.addBox(rStart, yTop - 0.036, -halfT * 1.1, rOut, yTop, halfT * 1.1);
  // Decorative outer tip drop pendant on top arm
  b.addBox(rOut - 0.028, yTop - 0.066, -halfT * 0.95, rOut, yTop - 0.034, halfT * 0.95);

  // 2. Graceful Victorian S-curved outer diagonal scroll rib (5 segments)
  const outerCurve: Vec3[] = [
    [rStart + 0.008, yBot + 0.012, 0],
    [rStart + 0.052, yBot + 0.058, 0],
    [rStart + 0.092, yBot + 0.165, 0],
    [rStart + 0.128, yBot + 0.285, 0],
    [rStart + 0.175, yBot + 0.362, 0],
    [rOut - 0.014, yTop - 0.022, 0],
  ];
  addPolylineBars(b, outerCurve, 0.013, halfT * 0.92, [0, 0, 1]);

  // 3. Pierced internal Victorian gingerbread scrollwork:
  // Circular open spoked ring inside the spandrel + 3 radial fretwork spindles
  const ringCx = rStart + 0.068;
  const ringCy = yBot + 0.285;
  const ringR = 0.046;
  const ringPts: Vec3[] = [];
  const segs = 8;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    ringPts.push([ringCx + Math.cos(a) * ringR, ringCy + Math.sin(a) * ringR, 0]);
  }
  addPolylineBars(b, ringPts, 0.008, halfT * 0.78, [0, 0, 1]);

  // Small turned center rosette boss in ring + connecting spokes to frame
  b.addBox(ringCx - 0.012, ringCy - 0.012, -halfT * 1.1, ringCx + 0.012, ringCy + 0.012, halfT * 1.1);
  addOrientedBar(b, [rStart + 0.016, yTop - 0.02, 0], [ringCx - 0.02, ringCy + 0.02, 0], 0.008, halfT * 0.72, [0, 0, 1]);
  addOrientedBar(b, [rStart + 0.016, yBot + 0.15, 0], [rStart + 0.088, yBot + 0.145, 0], 0.009, halfT * 0.75, [0, 0, 1]);
  addOrientedBar(b, [ringCx + 0.032, ringCy - 0.028, 0], [rStart + 0.125, yBot + 0.255, 0], 0.008, halfT * 0.72, [0, 0, 1]);

  return b.build();
}

function buildVicTurnedGingerbreadPorchColumn(): RawMeshData {
  const b = new MeshBuilder();

  // 1. Chamfered square lower pedestal block (Y in [0.0, 0.78]) with incised Eastlake corner stops
  // Stepped beveled plinth base
  b.addBeveledBox(0, 0.038, 0, 0.242, 0.076, 0.242, 0.009);
  b.addBeveledBox(0, 0.102, 0, 0.204, 0.056, 0.204, 0.008);

  // Lower square shaft (0.156 x 0.156) with chamfered corner stops & recessed beveled panel faces
  b.addBeveledBox(0, 0.432, 0, 0.158, 0.608, 0.158, 0.018);
  // Crisp square collars at bottom & top of chamfered zone (authentic Eastlake lamb's-tongue stops)
  b.addBox(-0.084, 0.129, -0.084, 0.084, 0.198, 0.084);
  b.addBox(-0.084, 0.668, -0.084, 0.084, 0.736, 0.084);
  // Raised beveled Eastlake vertical tablets on all 4 faces of lower pedestal
  for (let k = 0; k < 4; k++) {
    const face = new MeshBuilder();
    addFrontBeveledBlock(face, 0, 0.435, 0.076, 0.092, 0.088, 0.41, 0.008);
    // Horizontal incised Eastlake grooves near top/bottom of tablet
    face.addBox(-0.032, 0.585, 0.088, 0.032, 0.60, 0.098);
    face.addBox(-0.032, 0.27, 0.088, 0.032, 0.285, 0.098);
    b.appendMesh(face.build(), makeTransformMatrix(0, 0, 0, (k * Math.PI) / 2));
  }
  // Pedestal transition neck cap (Y in [0.735, 0.785])
  b.addBeveledBox(0, 0.76, 0, 0.194, 0.052, 0.194, 0.008);

  // 2. Richly lathed turned ring-and-baluster Victorian shaft (Y in [0.78, 2.32], 14 segments)
  const shaftProfile: Vec2[] = [
    // Lower pedestal transition scotia + bold base torus ring
    [0.082, 0.782],
    [0.086, 0.80],
    [0.062, 0.84],
    // Lower Victorian urn baluster swell
    [0.082, 0.905],
    [0.088, 0.962],
    [0.074, 1.018],
    [0.056, 1.064],
    // Lower crisp astragal ring
    [0.076, 1.084],
    [0.055, 1.108],
    // Central tapered shaft with clustered Victorian center rings
    [0.066, 1.28],
    [0.069, 1.48],
    [0.083, 1.516], // bold center torus ring
    [0.083, 1.546],
    [0.062, 1.572],
    [0.074, 1.592], // twin accent bead
    [0.060, 1.614],
    // Upper gently tapering spindle shaft
    [0.064, 1.84],
    [0.054, 2.11],
    // Upper double astragal collar & flared baluster neck into capital block
    [0.074, 2.134],
    [0.054, 2.164],
    [0.072, 2.225],
    [0.085, 2.295],
    [0.082, 2.324],
  ];
  b.addLathe(0, 0, shaftProfile, 14, true);

  // 3. Square upper capital block (Y in [2.32, 2.85]) with chamfered stops & stepped abacus
  b.addBox(-0.092, 2.319, -0.092, 0.092, 2.361, 0.092);
  b.addBeveledBox(0, 2.55, 0, 0.156, 0.39, 0.156, 0.014);
  // Overhanging stepped Victorian porch capital abacus (top at Y = 2.85)
  b.addBeveledBox(0, 2.768, 0, 0.214, 0.048, 0.214, 0.008);
  b.addBeveledBox(0, 2.822, 0, 0.256, 0.056, 0.256, 0.009);

  // 4. Four projecting pierced scroll/gingerbread corner brackets flaring outward at 0°, 90°, 180°, 270°
  const singleBracket = buildSinglePorchGingerbreadBracket();
  for (let k = 0; k < 4; k++) {
    b.appendMesh(singleBracket, makeTransformMatrix(0, 0, 0, (k * Math.PI) / 2));
  }

  return b.build();
}

// ============================================================================
// 7. orn_vic_gingerbread_gable_crest (2.60 x 1.35 x 0.20)
// ============================================================================

function buildVicGingerbreadGableCrest(): RawMeshData {
  const b = new MeshBuilder();
  const halfW = 1.28; // total width ~2.58m inside 2.60m bounds
  const yTie = 0.21; // horizontal cross-tie beam centerline
  const yApex = 1.32; // triangular apex matching ~41° gable pitch (atan2(1.11, 1.28) = 40.9°)
  const zBack = -0.02;
  const zMid = 0.068;

  // Helper: roof slope Y height at horizontal offset `|x|` along the gable triangle
  const gableYAtX = (ax: number): number => yApex - (ax / halfW) * (yApex - yTie);

  // 1. Sloped outer gable bargeboard chevron rails (left & right slopes meeting at apex)
  for (const s of [-1, 1]) {
    addOrientedBar(
      b,
      [s * halfW, yTie + 0.015, zMid],
      [0, yApex, zMid],
      0.036,
      0.044,
      [0, 0, 1]
    );
    // Inner stepped trim bead parallel to bargeboard
    addOrientedBar(
      b,
      [s * (halfW - 0.11), yTie + 0.045, zMid + 0.018],
      [0, yApex - 0.085, zMid + 0.018],
      0.014,
      0.016,
      [0, 0, 1]
    );
  }

  // 2. Horizontal decorative cross-tie collar beam (Y in [0.16, 0.27], Z in [-0.02, +0.13])
  const tieYZ: Vec2[] = [
    [yTie - 0.052, zBack],
    [yTie - 0.052, 0.105],
    [yTie - 0.036, 0.124],
    [yTie + 0.028, 0.124],
    [yTie + 0.052, 0.138],
    [yTie + 0.064, 0.138],
    [yTie + 0.064, zBack],
  ];
  addExtrudedProfileX(b, -(halfW + 0.01), halfW + 0.01, tieYZ, true);

  // Row of 10 turned drop-spindles & scalloped fringe hanging beneath cross-tie beam (Y in [0.02, 0.16])
  const dropSpindleProfile: Vec2[] = [
    [0.0, 0.032],
    [0.012, 0.048],
    [0.020, 0.072],
    [0.011, 0.095],
    [0.019, 0.116],
    [0.012, 0.134],
    [0.016, 0.162],
  ];
  const spindleXs = [-1.06, -0.86, -0.66, -0.46, -0.26, 0.26, 0.46, 0.66, 0.86, 1.06];
  for (const sx of spindleXs) {
    b.addLathe(sx, 0.078, dropSpindleProfile, 8, true);
  }
  // Open pierced horizontal stretcher bar linking the drop spindles midway
  b.addBox(-1.14, 0.112, 0.066, -0.14, 0.13, 0.09);
  b.addBox(0.14, 0.112, 0.066, 1.14, 0.13, 0.09);

  // 3. Central carved Victorian sunburst boss (centered at X = 0, Y = 0.275)
  const hubY = 0.275;
  const hubOuterR = 0.21;
  // Stepped semicircular carved sunburst medallion
  const bossXY: Vec2[] = [[-hubOuterR, hubY - 0.01], [hubOuterR, hubY - 0.01]];
  for (let i = 0; i <= 14; i++) {
    const t = (i / 14) * Math.PI;
    bossXY.push([hubOuterR * Math.cos(t), hubY + hubOuterR * Math.sin(t)]);
  }
  addExtrudedProfileZ(b, zBack, 0.132, bossXY, true);

  // Raised concentric semicircular sunburst molding rings
  const innerRingRZ: Vec2[] = [
    [-0.018, 0.115],
    [0.022, 0.115],
    [0.018, 0.154],
    [-0.014, 0.154],
  ];
  addArchMoldingStrip(b, 0, hubY, 0.145, 0.145, 0, Math.PI, 12, innerRingRZ, true);
  // Central proud sunburst button rosette
  addFrontBeveledBlock(b, 0, hubY + 0.045, 0.125, 0.175, 0.11, 0.095, 0.016);

  // 4. Radiating sunburst spokes & concentric mid-arc spindle ring rising into the gable apex
  const midRingR = 0.56;
  const midRingRZ: Vec2[] = [
    [-0.018, zMid - 0.024],
    [0.018, zMid - 0.024],
    [0.018, zMid + 0.032],
    [-0.018, zMid + 0.032],
  ];
  // Mid-arc ring spans theta in [0.16*PI, 0.84*PI] so it stays cleanly inside the 41° gable chevron
  addArchMoldingStrip(b, 0, hubY, midRingR, midRingR, 0.16 * Math.PI, 0.84 * Math.PI, 16, midRingRZ, true);

  // 9 radiating sunburst spokes fanning from the carved boss out to the sloped bargeboards
  const spokeAnglesDeg = [16, 32, 48, 65, 90, 115, 132, 148, 164];
  for (const deg of spokeAnglesDeg) {
    const rad = (deg * Math.PI) / 180;
    const ct = Math.cos(rad);
    const st = Math.sin(rad);

    // Solve ray (r*ct, hubY + r*st) intersecting gable line y = yApex - (|x|/halfW)*(yApex - yTie)
    const slope = (yApex - yTie) / halfW;
    const denom = st + Math.abs(ct) * slope;
    const rMax = Math.max(hubOuterR + 0.05, (yApex - hubY - 0.03) / Math.max(denom, 0.01));

    const p0: Vec3 = [ct * (hubOuterR - 0.02), hubY + st * (hubOuterR - 0.02), zMid + 0.008];
    const p1: Vec3 = [ct * rMax, hubY + st * rMax, zMid + 0.008];
    addOrientedBar(b, p0, p1, 0.014, 0.02, [0, 0, 1]);

    // Decorative turned bead boss where spoke crosses the mid-arc ring
    if (rMax > midRingR + 0.04) {
      b.addBeveledBox(ct * midRingR, hubY + st * midRingR, zMid + 0.02, 0.044, 0.044, 0.046, 0.008);
    }
  }

  // Flanking outer vertical gingerbread spindles near left & right corners of triangle
  for (const s of [-1, 1]) {
    for (const ax of [0.76, 0.94, 1.10]) {
      const topY = gableYAtX(ax) - 0.045;
      if (topY > yTie + 0.12) {
        b.addBeveledBox(s * ax, (yTie + 0.05 + topY) * 0.5, zMid + 0.006, 0.026, topY - (yTie + 0.05), 0.032, 0.005);
      }
    }
  }

  // 5. Turned vertical king-post, apex pinnacle & central acorn drop finial (X = 0, Y in [0.0, 1.35])
  const kingDropProfile: Vec2[] = [
    [0.0, 0.0],
    [0.016, 0.024],
    [0.034, 0.058],
    [0.036, 0.088],
    [0.020, 0.118],
    [0.032, 0.140],
    [0.024, 0.162],
    [0.038, 0.188],
    [0.038, 0.215],
  ];
  b.addLathe(0, 0.086, kingDropProfile, 12, true);

  // Apex collar cap & turned pinnacle finial sitting right at the gable crest (top at Y = 1.35)
  b.addBeveledBox(0, yApex - 0.018, zMid + 0.012, 0.105, 0.092, 0.095, 0.01);
  const apexCapProfile: Vec2[] = [
    [0.036, yApex + 0.01],
    [0.022, yApex + 0.02],
    [0.0, 1.35],
  ];
  b.addLathe(0, zMid + 0.012, apexCapProfile, 10, true);

  return b.build();
}

// ============================================================================
// 8. orn_vic_turret_spire_finial (0.48 x 1.55 x 0.48, centered X=0, Z=0)
// ============================================================================

/**
 * Reusable single pierced wrought-iron Victorian scroll vane in `+X` plane (`Z` thickness),
 * instanced 4 times around the turret spire finial (`0°, 90°, 180°, 270°`).
 */
function buildSingleFinialScrollVane(): RawMeshData {
  const b = new MeshBuilder();
  const ht = 0.008;

  // Lower graceful S-scroll sweeping outward from lower orb collar (Y=0.28) to crest (Y=0.60)
  const lowerScroll: Vec3[] = [
    [0.068, 0.275, 0],
    [0.145, 0.305, 0],
    [0.218, 0.365, 0],
    [0.232, 0.435, 0],
    [0.196, 0.488, 0],
    [0.145, 0.478, 0],
    [0.132, 0.432, 0],
    [0.162, 0.405, 0],
  ];
  addPolylineBars(b, lowerScroll, 0.0085, ht, [0, 0, 1]);

  // Upper reverse C-scroll cresting from lower orb top (Y=0.49) to upper collar (Y=0.86)
  const upperScroll: Vec3[] = [
    [0.066, 0.495, 0],
    [0.138, 0.545, 0],
    [0.188, 0.625, 0],
    [0.178, 0.715, 0],
    [0.134, 0.775, 0],
    [0.088, 0.768, 0],
    [0.056, 0.845, 0],
  ];
  addPolylineBars(b, upperScroll, 0.0075, ht, [0, 0, 1]);

  // Diagonal wrought-iron tie brace & ornamental forged volute finial bud
  addOrientedBar(b, [0.082, 0.395, 0], [0.185, 0.395, 0], 0.007, ht * 0.9, [0, 0, 1]);
  addOrientedBar(b, [0.065, 0.665, 0], [0.168, 0.665, 0], 0.0065, ht * 0.85, [0, 0, 1]);
  b.addBeveledBox(0.228, 0.415, 0, 0.024, 0.024, 0.022, 0.005);

  return b.build();
}

function buildVicTurretSpireFinial(): RawMeshData {
  const b = new MeshBuilder();

  // 1. Flared octagonal witch-hat skirt collar seated cleanly at Y = 0 (Y in [0.0, 0.26])
  const skirtProfile: Vec2[] = [
    [0.236, 0.0],
    [0.236, 0.022],
    [0.222, 0.032],
    [0.205, 0.065],
    [0.168, 0.118],
    [0.125, 0.175],
    [0.092, 0.225],
    [0.076, 0.258],
  ];
  b.addLathe(0, 0, skirtProfile, 8, true);

  // 8 raised octagonal copper standing-seam ribs along the flared witch-hat skirt
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addOrientedBar(
      b,
      [ca * 0.232, 0.022, sa * 0.232],
      [ca * 0.082, 0.252, sa * 0.082],
      0.008,
      0.009,
      [0, 1, 0]
    );
  }

  // 2. Tiered lathed copper orbs, scotia waistings & astragal neckings (Y in [0.25, 0.94])
  const orbsProfile: Vec2[] = [
    [0.078, 0.252],
    [0.094, 0.268], // base collar bead
    [0.072, 0.286],
    [0.056, 0.308],
    // Primary large copper Victorian orb (centered at Y = 0.405, radius 0.098m)
    [0.078, 0.338],
    [0.095, 0.376],
    [0.099, 0.408],
    [0.093, 0.442],
    [0.074, 0.474],
    [0.048, 0.498],
    // Waisted necking with twin crisp torus rings
    [0.064, 0.514],
    [0.044, 0.532],
    [0.042, 0.582],
    [0.058, 0.598],
    // Secondary medium copper orb (centered at Y = 0.665, radius 0.068m)
    [0.067, 0.642],
    [0.068, 0.672],
    [0.058, 0.706],
    [0.040, 0.734],
    // Fluted calyx cup & upper collar molding
    [0.048, 0.768],
    [0.062, 0.818],
    [0.054, 0.848],
    [0.036, 0.872],
    [0.048, 0.896],
    [0.032, 0.922],
  ];
  b.addLathe(0, 0, orbsProfile, 14, true);

  // 3. Four radiating pierced wrought-iron scroll vanes at 0°, 90°, 180°, 270°
  const vane = buildSingleFinialScrollVane();
  for (let k = 0; k < 4; k++) {
    b.appendMesh(vane, makeTransformMatrix(0, 0, 0, (k * Math.PI) / 2));
  }

  // 4. Slender tapered copper/iron spire rod (Y in [0.92, 1.38]) with decorative accent rings
  const rodProfile: Vec2[] = [
    [0.032, 0.918],
    [0.025, 0.96],
    [0.022, 1.06],
    [0.034, 1.078], // lower spire ring
    [0.021, 1.096],
    [0.018, 1.24],
    [0.029, 1.258], // upper spire ring
    [0.016, 1.276],
    [0.014, 1.355],
    [0.026, 1.372], // fleur-de-lis binding collar
    [0.026, 1.388],
    [0.015, 1.398],
  ];
  b.addLathe(0, 0, rodProfile, 10, true);

  // 5. Fleur-de-lis spear tip (Y in [1.36, 1.55]):
  // Central 4-sided diamond spearhead tapering to a crisp point at Y = 1.55
  const spearProfile: Vec2[] = [
    [0.016, 1.388],
    [0.032, 1.432],
    [0.024, 1.478],
    [0.011, 1.52],
    [0.0, 1.55],
  ];
  b.addLathe(0, 0, spearProfile, 4, true);

  // 4 gracefully curving fleur-de-lis side petals (around +X, -X, +Z, -Z)
  const petal = new MeshBuilder();
  const petalPts: Vec3[] = [
    [0.014, 1.382, 0],
    [0.044, 1.418, 0],
    [0.068, 1.452, 0],
    [0.084, 1.448, 0],
    [0.088, 1.418, 0],
    [0.072, 1.395, 0],
  ];
  addPolylineBars(petal, petalPts, 0.0075, 0.0075, [0, 0, 1]);
  // Lower small fleur-de-lis barb curling downward beneath the binding collar
  addOrientedBar(petal, [0.016, 1.375, 0], [0.046, 1.342, 0], 0.006, 0.006, [0, 0, 1]);
  const petalMesh = petal.build();
  for (let k = 0; k < 4; k++) {
    b.appendMesh(petalMesh, makeTransformMatrix(0, 0, 0, (k * Math.PI) / 2));
  }

  return b.build();
}

// ============================================================================
// Exported 1900s Single-Family Queen Anne / Folk Victorian Catalog Entries
// ============================================================================

export const VICTORIAN_1900S_SFR_ENTRIES: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'win_vic_tall_1over1_hood',
      name: '1900s Queen Anne Tall 1-over-1 Border-Muntin Hooded Window',
      category: 'window',
      tags: ['victorian_1900s', 'queen_anne', 'single_family', 'historical', 'tall_sash'],
      eraRange: [1880, 1915],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_vic_tall_1over1_hood',
        params: {},
      },
      bounds: { width: 0.95, height: 1.85, depth: 0.36 },
      embedDepth: 0.18,
      protrusionDepth: 0.18,
      cutout: { width: 0.88, height: 1.76, offsetY: 0 },
      sockets: [],
      defaultColor: [0.93, 0.9, 0.82],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildVicTall1Over1HoodWindow(),
  },
  {
    manifest: {
      id: 'win_vic_parlor_transom_pair',
      name: '1900s Queen Anne Parlor Paired Window with Diamond Transom',
      category: 'window',
      tags: ['victorian_1900s', 'queen_anne', 'single_family', 'historical', 'paired', 'parlor'],
      eraRange: [1880, 1915],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_vic_parlor_transom_pair',
        params: {},
      },
      bounds: { width: 1.85, height: 1.88, depth: 0.36 },
      embedDepth: 0.18,
      protrusionDepth: 0.18,
      cutout: { width: 1.76, height: 1.8, offsetY: 0 },
      sockets: [],
      defaultColor: [0.93, 0.9, 0.82],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildVicParlorTransomPairWindow(),
  },
  {
    manifest: {
      id: 'win_vic_turret_narrow_sash',
      name: '1900s Queen Anne Narrow Octagonal-Turret Sash Window',
      category: 'window',
      tags: ['victorian_1900s', 'queen_anne', 'single_family', 'historical', 'turret'],
      eraRange: [1880, 1915],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_vic_turret_narrow_sash',
        params: {},
      },
      bounds: { width: 0.78, height: 1.78, depth: 0.32 },
      embedDepth: 0.16,
      protrusionDepth: 0.16,
      cutout: { width: 0.72, height: 1.7, offsetY: 0 },
      sockets: [],
      defaultColor: [0.94, 0.91, 0.83],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildVicTurretNarrowSashWindow(),
  },
  {
    manifest: {
      id: 'win_vic_gable_attic_arched',
      name: '1900s Queen Anne Arched Attic Gable Sunburst Window',
      category: 'window',
      tags: ['victorian_1900s', 'queen_anne', 'single_family', 'historical', 'gable_attic', 'arched'],
      eraRange: [1880, 1915],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_vic_gable_attic_arched',
        params: {},
      },
      bounds: { width: 1.05, height: 1.38, depth: 0.32 },
      embedDepth: 0.16,
      protrusionDepth: 0.16,
      cutout: { width: 0.96, height: 1.3, offsetY: 0 },
      sockets: [],
      defaultColor: [0.93, 0.9, 0.82],
      roughness: 0.56,
      metalness: 0.02,
    },
    generate: () => buildVicGableAtticArchedWindow(),
  },
  {
    manifest: {
      id: 'door_vic_eastlake_carved',
      name: '1900s Eastlake Carved Wood Entry Door with Sidelight & Transom',
      category: 'door',
      tags: ['victorian_1900s', 'queen_anne', 'single_family', 'historical', 'entrance', 'eastlake'],
      eraRange: [1880, 1915],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_vic_eastlake_carved',
        params: {},
      },
      bounds: { width: 1.45, height: 2.42, depth: 0.38 },
      embedDepth: 0.2,
      protrusionDepth: 0.18,
      cutout: { width: 1.34, height: 2.32, offsetY: 0 },
      sockets: [],
      defaultColor: [0.42, 0.25, 0.17],
      roughness: 0.58,
      metalness: 0.06,
    },
    generate: () => buildVicEastlakeCarvedDoor(),
  },
  {
    manifest: {
      id: 'porch_col_vic_turned_gingerbread',
      name: '1900s Queen Anne Turned Victorian Porch Post with Gingerbread Brackets',
      category: 'porch_column',
      tags: ['victorian_1900s', 'queen_anne', 'single_family', 'historical', 'porch', 'gingerbread'],
      eraRange: [1880, 1915],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'porch_col_vic_turned_gingerbread',
        params: {},
      },
      bounds: { width: 0.32, height: 2.85, depth: 0.32 },
      embedDepth: 0.0,
      protrusionDepth: 0.32,
      sockets: [],
      defaultColor: [0.94, 0.91, 0.83],
      roughness: 0.54,
      metalness: 0.02,
    },
    generate: () => buildVicTurnedGingerbreadPorchColumn(),
  },
  {
    manifest: {
      id: 'orn_vic_gingerbread_gable_crest',
      name: '1900s Victorian Jigsaw Sunburst & Spindlework Gable Crest',
      category: 'facade_ornament',
      tags: ['victorian_1900s', 'queen_anne', 'single_family', 'historical', 'gable_crest', 'gingerbread'],
      eraRange: [1880, 1915],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'orn_vic_gingerbread_gable_crest',
        params: {},
      },
      bounds: { width: 2.6, height: 1.35, depth: 0.2 },
      embedDepth: 0.02,
      protrusionDepth: 0.18,
      sockets: [],
      defaultColor: [0.94, 0.91, 0.83],
      roughness: 0.54,
      metalness: 0.02,
    },
    generate: () => buildVicGingerbreadGableCrest(),
  },
  {
    manifest: {
      id: 'orn_vic_turret_spire_finial',
      name: '1900s Victorian Copper Witch-Hat Turret Spire Finial',
      category: 'rooftop_vent',
      tags: ['victorian_1900s', 'queen_anne', 'single_family', 'historical', 'turret_finial', 'spire'],
      eraRange: [1880, 1915],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'orn_vic_turret_spire_finial',
        params: {},
      },
      bounds: { width: 0.48, height: 1.55, depth: 0.48 },
      embedDepth: 0.0,
      protrusionDepth: 0.48,
      sockets: [],
      defaultColor: [0.24, 0.38, 0.34],
      roughness: 0.44,
      metalness: 0.62,
    },
    generate: () => buildVicTurretSpireFinial(),
  },
];
