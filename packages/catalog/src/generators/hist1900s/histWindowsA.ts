import {
  MeshBuilder,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../historicalParts.js';

// ============================================================================
// Shared Micro-Geometry Extrusion & Architectural Helpers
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
 * Normalizes winding so all side quads and caps have outward unit normals.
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
 * Normalizes winding so all side quads and end caps face outward.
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
 * Extrude a closed 2D `[x, z]` cross-section along Y from `y0` to `y1` (`y1 > y0`).
 * Normalizes winding so all side quads and top/bottom caps face outward.
 */
function addExtrudedProfileY(
  b: MeshBuilder,
  y0: number,
  y1: number,
  profileXZ: readonly Vec2[],
  capEnds = true
): void {
  if (y1 <= y0 + 1e-6 || profileXZ.length < 3) return;
  // Require signedArea2D < 0 in (x, z) so traversing i -> i+1 goes CCW when viewed from +Y
  const pts: Vec2[] =
    signedArea2D(profileXZ) < 0 ? [...profileXZ] : [...profileXZ].reverse();

  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % n];
    if (Math.hypot(x1 - x0, z1 - z0) < 1e-6) continue;
    b.addQuad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]);
  }

  if (capEnds) {
    // triangulateSimple2D returns CCW triangles in (x, z) -> in 3D, (p0, p2, p1) faces +Y
    const tris = triangulateSimple2D(pts);
    for (const [i0, i1, i2] of tris) {
      const [x0, z0] = pts[i0];
      const [x1, z1] = pts[i1];
      const [x2, z2] = pts[i2];
      b.addFlatTri([x0, y1, z0], [x2, y1, z2], [x1, y1, z1]);
      b.addFlatTri([x0, y0, z0], [x1, y0, z1], [x2, y0, z2]);
    }
  }
}

/** Add an oriented rectangular bar in the XY plane extruded across `[z0, z1]`. */
function addBarXY(
  b: MeshBuilder,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  z0: number,
  z1: number
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6 || thickness < 1e-6) return;
  const px = (-dy / len) * (thickness * 0.5);
  const py = (dx / len) * (thickness * 0.5);
  addExtrudedProfileZ(
    b,
    z0,
    z1,
    [
      [x0 - px, y0 - py],
      [x1 - px, y1 - py],
      [x1 + px, y1 + py],
      [x0 + px, y0 + py],
    ],
    true
  );
}

/** Add a horizontal cylinder aligned with X from `x0` to `x1`. */
function addHorizontalCylinderX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  radius: number,
  segments = 10
): void {
  if (x1 <= x0 + 1e-6 || radius <= 1e-6) return;
  const n = Math.max(4, segments);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    const p00: Vec3 = [x0, cy + c1 * radius, cz + s1 * radius];
    const p10: Vec3 = [x1, cy + c1 * radius, cz + s1 * radius];
    const p11: Vec3 = [x1, cy + c0 * radius, cz + s0 * radius];
    const p01: Vec3 = [x0, cy + c0 * radius, cz + s0 * radius];
    b.addQuad(p00, p10, p11, p01);
    b.addFlatTri([x1, cy, cz], p11, p10);
    b.addFlatTri([x0, cy, cz], p00, p01);
  }
}

/** Add a classical sloped-wash lug stone sill with front nosing and drip groove. */
function addMoldedLugSill(
  b: MeshBuilder,
  hw: number,
  yBottom: number,
  yTop: number,
  zBack: number,
  zFront: number
): void {
  const h = yTop - yBottom;
  const dripZ0 = Math.max(0.03, zFront - 0.068);
  const dripZ1 = Math.max(dripZ0 + 0.014, zFront - 0.044);
  const profile: Vec2[] = [
    [yBottom + h * 0.14, zBack],
    [yBottom + h * 0.14, dripZ0 - 0.008],
    [yBottom, dripZ0],
    [yBottom + h * 0.16, dripZ0 + 0.006],
    [yBottom + h * 0.16, dripZ1],
    [yBottom, dripZ1 + 0.006],
    [yBottom + h * 0.08, zFront - 0.006],
    [yBottom + h * 0.72, zFront],
    [yBottom + h * 0.84, zFront - 0.012],
    [yTop - h * 0.05, 0.015],
    [yTop, zBack],
  ];
  addExtrudedProfileX(b, -hw, hw, profile, true);
}

/** Add a carved classical S-scroll console bracket centered at `cx`. */
function addScrollConsoleBracket(
  b: MeshBuilder,
  cx: number,
  yBottom: number,
  yTop: number,
  zBack: number,
  zFront: number,
  width: number
): void {
  const h = yTop - yBottom;
  const d = zFront - zBack;
  const hw = width * 0.5;
  const scrollProfile: Vec2[] = [
    [yBottom, zBack],
    [yBottom + h * 0.05, zBack + d * 0.36],
    [yBottom + h * 0.18, zBack + d * 0.54],
    [yBottom + h * 0.34, zBack + d * 0.42],
    [yBottom + h * 0.54, zBack + d * 0.72],
    [yBottom + h * 0.74, zBack + d * 0.98],
    [yBottom + h * 0.90, zBack + d * 0.95],
    [yTop, zBack + d * 0.84],
    [yTop, zBack],
  ];
  addExtrudedProfileX(b, cx - hw * 0.82, cx + hw * 0.82, scrollProfile, true);

  // Sculpted side scroll cheek ribs
  for (const s of [-1, 1]) {
    b.addBox(
      cx + s * hw * 0.82 - (s > 0 ? 0 : hw * 0.22),
      yBottom + h * 0.14,
      zBack + d * 0.12,
      cx + s * hw * 0.82 + (s > 0 ? hw * 0.22 : 0),
      yTop - h * 0.08,
      zBack + d * 0.72
    );
  }
  // Upper & lower cylindrical scroll volutes
  addHorizontalCylinderX(
    b,
    cx - hw,
    cx + hw,
    yBottom + h * 0.78,
    zBack + d * 0.82,
    Math.min(h * 0.14, d * 0.24),
    8
  );
  addHorizontalCylinderX(
    b,
    cx - hw * 0.9,
    cx + hw * 0.9,
    yBottom + h * 0.16,
    zBack + d * 0.40,
    Math.min(h * 0.09, d * 0.17),
    8
  );
}

/** Add a continuous or segmented curved arch ring in the XY plane extruded across `[z0, z1]`. */
function addArchRingSegments(
  b: MeshBuilder,
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  aStart: number,
  aEnd: number,
  count: number,
  z0: number,
  z1: number,
  jointGapRad = 0
): void {
  const step = (aEnd - aStart) / count;
  for (let i = 0; i < count; i++) {
    const a0 = aStart + i * step + jointGapRad * 0.5;
    const a1 = aStart + (i + 1) * step - jointGapRad * 0.5;
    if (a1 <= a0 + 1e-4) continue;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    addExtrudedProfileZ(
      b,
      z0,
      z1,
      [
        [cx + c0 * rIn, cy + s0 * rIn],
        [cx + c0 * rOut, cy + s0 * rOut],
        [cx + c1 * rOut, cy + s1 * rOut],
        [cx + c1 * rIn, cy + s1 * rIn],
      ],
      true
    );
  }
}

/** Add a single continuous curved arch band in XY extruded across `[z0, z1]` (no internal segment caps). */
function addContinuousArchBand(
  b: MeshBuilder,
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  aStart: number,
  aEnd: number,
  segments: number,
  z0: number,
  z1: number
): void {
  const pts: Vec2[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = aStart + (i / segments) * (aEnd - aStart);
    pts.push([cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut]);
  }
  for (let i = segments; i >= 0; i--) {
    const a = aStart + (i / segments) * (aEnd - aStart);
    pts.push([cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn]);
  }
  addExtrudedProfileZ(b, z0, z1, pts, true);
}

interface DoubleHungSashOptions {
  cx: number;
  width: number;
  y0: number;
  y1: number;
  zUpper: number;
  zLower: number;
  upperCols: number;
  upperRows: number;
  lowerCols: number;
  lowerRows: number;
  stileW?: number;
  muntinW?: number;
  sashDepth?: number;
  includeHorns?: boolean;
  splitRatio?: number;
}

/** Build a crisp recessed offset double-hung sash (upper & lower frames + muntins). */
function addDoubleHungSash(b: MeshBuilder, opts: DoubleHungSashOptions): void {
  const {
    cx,
    width,
    y0,
    y1,
    zUpper,
    zLower,
    upperCols,
    upperRows,
    lowerCols,
    lowerRows,
  } = opts;
  const stileW = opts.stileW ?? 0.044;
  const muntinW = opts.muntinW ?? 0.016;
  const sashD = opts.sashDepth ?? 0.036;
  const halfD = sashD * 0.5;
  const hw = width * 0.5;
  const midY = y0 + (y1 - y0) * (opts.splitRatio ?? 0.5);

  // Upper sash frame (recessed further back at zUpper)
  const uY0 = midY - 0.018;
  const uY1 = y1;
  const uTopRail = stileW * 1.15;
  const uBotRail = 0.036;
  b.addBox(cx - hw, uY0, zUpper - halfD, cx - hw + stileW, uY1, zUpper + halfD);
  b.addBox(cx + hw - stileW, uY0, zUpper - halfD, cx + hw, uY1, zUpper + halfD);
  b.addBox(cx - hw + stileW, uY1 - uTopRail, zUpper - halfD, cx + hw - stileW, uY1, zUpper + halfD);
  b.addBox(cx - hw + stileW, uY0, zUpper - halfD, cx + hw - stileW, uY0 + uBotRail, zUpper + halfD);

  if (opts.includeHorns) {
    // Classic Victorian/Italianate timber sash horns hanging below upper stiles
    for (const s of [-1, 1]) {
      const sx = s > 0 ? cx + hw - stileW * 0.5 : cx - hw + stileW * 0.5;
      b.addBeveledBox(sx, uY0 - 0.028, zUpper, stileW * 0.9, 0.056, sashD * 0.9, 0.004);
    }
  }

  // Upper sash muntins
  const innerW = width - stileW * 2;
  const uInY0 = uY0 + uBotRail;
  const uInY1 = uY1 - uTopRail;
  const mHalfD = Math.min(0.012, halfD * 0.65);
  for (let c = 1; c < upperCols; c++) {
    const mx = cx - innerW * 0.5 + (innerW * c) / upperCols;
    b.addBox(mx - muntinW * 0.5, uInY0, zUpper - mHalfD, mx + muntinW * 0.5, uInY1, zUpper + mHalfD);
  }
  for (let r = 1; r < upperRows; r++) {
    const my = uInY0 + ((uInY1 - uInY0) * r) / upperRows;
    b.addBox(cx - innerW * 0.5, my - muntinW * 0.5, zUpper - mHalfD, cx + innerW * 0.5, my + muntinW * 0.5, zUpper + mHalfD);
  }

  // Lower sash frame (forward track at zLower)
  const lY0 = y0;
  const lY1 = midY + 0.018;
  const lBotRail = stileW * 1.35;
  const lTopRail = 0.036;
  b.addBox(cx - hw, lY0, zLower - halfD, cx - hw + stileW, lY1, zLower + halfD);
  b.addBox(cx + hw - stileW, lY0, zLower - halfD, cx + hw, lY1, zLower + halfD);
  b.addBox(cx - hw + stileW, lY0, zLower - halfD, cx + hw - stileW, lY0 + lBotRail, zLower + halfD);
  b.addBox(cx - hw + stileW, lY1 - lTopRail, zLower - halfD, cx + hw - stileW, lY1, zLower + halfD);

  // Lower sash muntins
  const lInY0 = lY0 + lBotRail;
  const lInY1 = lY1 - lTopRail;
  for (let c = 1; c < lowerCols; c++) {
    const mx = cx - innerW * 0.5 + (innerW * c) / lowerCols;
    b.addBox(mx - muntinW * 0.5, lInY0, zLower - mHalfD, mx + muntinW * 0.5, lInY1, zLower + mHalfD);
  }
  for (let r = 1; r < lowerRows; r++) {
    const my = lInY0 + ((lInY1 - lInY0) * r) / lowerRows;
    b.addBox(cx - innerW * 0.5, my - muntinW * 0.5, zLower - mHalfD, cx + innerW * 0.5, my + muntinW * 0.5, zLower + mHalfD);
  }

  // Bold beveled meeting check-rail spanning the offset step
  b.addBeveledBox(cx, midY, (zUpper + zLower) * 0.5, width - 0.01, 0.042, Math.abs(zLower - zUpper) + sashD * 0.7, 0.004);
}

/** Add a 5-pointed star washer tie-plate in XY extruded across `[z0, z1]`. */
function addStarTiePlate(
  b: MeshBuilder,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  rOuter: number,
  rInner: number,
  points = 5
): void {
  const pts: Vec2[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = Math.PI * 0.5 + (i / (points * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? rOuter : rInner;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  addExtrudedProfileZ(b, z0, z1, pts, true);
}

// ============================================================================
// 1. win_hist_round_arch — Romanesque Round-Arch Voussoir Window
// Bounds: 1.40 x 2.05 x 0.44 (embed 0.28, protrusion 0.16)
// ============================================================================
function generateRoundArchWindow(): RawMeshData {
  const b = new MeshBuilder();
  const springY = 1.32;
  const openR = 0.50;

  // Heavy chamfered lug stone sill & twin under-sill corbel blocks
  addMoldedLugSill(b, 0.70, 0.015, 0.135, -0.28, 0.155);
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * 0.56, 0.025, 0.055, 0.14, 0.05, 0.12, 0.007);
  }

  // Deeply splayed stone jambs & inner sash track reveals (y: 0.13..1.30)
  for (const s of [-1, 1]) {
    const jambXZ: Vec2[] =
      s > 0
        ? [
            [openR, -0.28],
            [openR + 0.16, -0.28],
            [openR + 0.16, 0.06],
            [openR + 0.06, 0.06],
            [openR, -0.05],
          ]
        : [
            [-openR, -0.28],
            [-openR, -0.05],
            [-openR - 0.06, 0.06],
            [-openR - 0.16, 0.06],
            [-openR - 0.16, -0.28],
          ];
    addExtrudedProfileY(b, 0.13, springY - 0.03, jambXZ, true);
    // Molded springline impost capital block
    b.addBeveledBox(s * (openR + 0.095), springY - 0.005, 0.03, 0.21, 0.065, 0.17, 0.008);
    b.addBox(s > 0 ? openR - 0.02 : -openR, 0.135, -0.145, s > 0 ? openR : -openR + 0.02, springY - 0.02, -0.115);
  }

  // Deep recessed masonry arch soffit barrel backing (z: -0.28..+0.02)
  addArchRingSegments(b, 0, springY, openR, openR + 0.14, 0, Math.PI, 12, -0.28, 0.02, 0);

  // 11 Stepped alternating radial stone voussoir arch blocks
  const numV = 11;
  const vStep = Math.PI / numV;
  for (let i = 0; i < numV; i++) {
    if (i === 5) continue; // Center slot reserved for prominent keystone
    const a0 = i * vStep + 0.007;
    const a1 = (i + 1) * vStep - 0.007;
    const tall = i % 2 === 0;
    const rOut = tall ? 0.695 : 0.645;
    const zFront = tall ? 0.125 : 0.095;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    addExtrudedProfileZ(
      b,
      0.0,
      zFront,
      [
        [c0 * openR, springY + s0 * openR],
        [c0 * rOut, springY + s0 * rOut],
        [c1 * rOut, springY + s1 * rOut],
        [c1 * openR, springY + s1 * openR],
      ],
      true
    );
    // Crisp beveled rusticated front face boss
    const aMid0 = a0 + 0.022;
    const aMid1 = a1 - 0.022;
    addExtrudedProfileZ(
      b,
      zFront - 0.004,
      zFront + 0.016,
      [
        [Math.cos(aMid0) * (openR + 0.018), springY + Math.sin(aMid0) * (openR + 0.018)],
        [Math.cos(aMid0) * (rOut - 0.018), springY + Math.sin(aMid0) * (rOut - 0.018)],
        [Math.cos(aMid1) * (rOut - 0.018), springY + Math.sin(aMid1) * (rOut - 0.018)],
        [Math.cos(aMid1) * (openR + 0.018), springY + Math.sin(aMid1) * (openR + 0.018)],
      ],
      true
    );
  }

  // Outer stepped curved label hood molding wrapping the arch crown
  addArchRingSegments(b, 0, springY, 0.675, 0.70, 0.04, Math.PI - 0.04, 12, 0.04, 0.135, 0);

  // Prominent tall beveled keystone at the crown (rising to y = 2.05, z = +0.16)
  addExtrudedProfileZ(
    b,
    -0.02,
    0.145,
    [
      [-0.068, 1.79],
      [0.068, 1.79],
      [0.108, 2.03],
      [-0.108, 2.03],
    ],
    true
  );
  addExtrudedProfileZ(
    b,
    0.14,
    0.16,
    [
      [-0.05, 1.81],
      [0.05, 1.81],
      [0.082, 2.005],
      [-0.082, 2.005],
    ],
    true
  );
  b.addBeveledBox(0, 2.035, 0.095, 0.24, 0.03, 0.13, 0.005);

  // Recessed lower rectangular sash (y: 0.135..1.32, 4-pane double-hung style)
  addDoubleHungSash(b, {
    cx: 0,
    width: openR * 2 - 0.03,
    y0: 0.135,
    y1: springY,
    zUpper: -0.155,
    zLower: -0.095,
    upperCols: 2,
    upperRows: 1,
    lowerCols: 2,
    lowerRows: 2,
    stileW: 0.044,
    muntinW: 0.018,
  });

  // Heavy semicircular transom bar at springline
  b.addBeveledBox(0, springY, -0.125, openR * 2, 0.056, 0.075, 0.006);

  // Recessed arched fanlight sash ring + inner semi-hub + 5 radial fanlight mullions
  addArchRingSegments(b, 0, springY, openR - 0.052, openR - 0.005, 0, Math.PI, 12, -0.155, -0.105, 0);
  addArchRingSegments(b, 0, springY, 0.11, 0.145, 0, Math.PI, 8, -0.148, -0.112, 0);
  for (let i = 1; i <= 5; i++) {
    const a = (i / 6) * Math.PI;
    addBarXY(
      b,
      Math.cos(a) * 0.13,
      springY + Math.sin(a) * 0.13,
      Math.cos(a) * (openR - 0.042),
      springY + Math.sin(a) * (openR - 0.042),
      0.018,
      -0.142,
      -0.118
    );
  }

  return b.build();
}

// ============================================================================
// 2. win_hist_segmental_arch — Edwardian Segmental Brick-Arch Window
// Bounds: 1.35 x 1.92 x 0.42 (embed 0.28, protrusion 0.14)
// ============================================================================
function generateSegmentalArchWindow(): RawMeshData {
  const b = new MeshBuilder();
  const openHW = 0.54;
  // Segmental arch geometry: spring at (x = +-0.54, y = 1.60), center at (0, 0.62)
  const archCY = 0.62;
  const rIn = Math.hypot(openHW, 1.60 - archCY); // ~1.119
  const rOut = rIn + 0.17; // ~1.289 -> crown at 0.62 + 1.289 = 1.909
  const halfAng = Math.atan2(openHW, 1.60 - archCY); // ~0.503 rad (~28.8 deg)

  // Lug stone sill with sloped wash & drip groove
  addMoldedLugSill(b, 0.675, 0.0, 0.11, -0.28, 0.132);
  b.addBox(-openHW - 0.02, 0.105, -0.26, openHW + 0.02, 0.125, -0.17);

  // Recessed jamb liners & molded brickmold outer casings (y: 0.105..1.62)
  for (const s of [-1, 1]) {
    b.addBox(
      s > 0 ? openHW : -openHW - 0.06,
      0.105,
      -0.28,
      s > 0 ? openHW + 0.06 : -openHW,
      1.63,
      0.015
    );
    b.addBeveledBox(s * (openHW + 0.048), 0.865, 0.022, 0.088, 1.52, 0.046, 0.008);
    b.addBeveledBox(s * (openHW + 0.072), 0.865, 0.040, 0.036, 1.52, 0.024, 0.005);
    // Parting bead & stops inside jamb reveal
    b.addBox(s > 0 ? openHW - 0.014 : -openHW, 0.11, -0.135, s > 0 ? openHW : -openHW + 0.014, 1.62, -0.115);
  }

  // Twin angled stone corner skewback blocks at arch springings
  for (const s of [-1, 1]) {
    const aEdge = Math.PI * 0.5 - s * halfAng;
    const xIn = Math.cos(aEdge) * rIn;
    const yIn = archCY + Math.sin(aEdge) * rIn;
    const xOut = Math.cos(aEdge) * rOut;
    const yOut = archCY + Math.sin(aEdge) * rOut;
    const outerX = s * 0.675;
    addExtrudedProfileZ(
      b,
      -0.02,
      0.095,
      [
        [xIn, yIn - 0.04],
        [outerX, yIn - 0.04],
        [outerX, yOut + 0.01],
        [xOut, yOut],
        [xIn, yIn],
      ],
      true
    );
  }

  // Deep recessed segmental arch barrel liner (z: -0.28..0.02)
  addArchRingSegments(
    b,
    0,
    archCY,
    rIn,
    rOut - 0.02,
    Math.PI * 0.5 - halfAng,
    Math.PI * 0.5 + halfAng,
    10,
    -0.28,
    0.02,
    0
  );

  // 9 Segmental brick-arch wedge voussoirs with recessed mortar joints
  const numBricks = 9;
  const aStart = Math.PI * 0.5 - halfAng;
  const aEnd = Math.PI * 0.5 + halfAng;
  const step = (aEnd - aStart) / numBricks;
  for (let i = 0; i < numBricks; i++) {
    if (i === 4) continue; // Center reserved for projecting stone keystone
    const a0 = aStart + i * step + 0.005;
    const a1 = aStart + (i + 1) * step - 0.005;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    const zF = i % 2 === 0 ? 0.092 : 0.078;
    addExtrudedProfileZ(
      b,
      0.0,
      zF,
      [
        [c0 * rIn, archCY + s0 * rIn],
        [c0 * rOut, archCY + s0 * rOut],
        [c1 * rOut, archCY + s1 * rOut],
        [c1 * rIn, archCY + s1 * rIn],
      ],
      true
    );
  }

  // Projecting stepped stone keystone at crown (rising to y = 1.92, z = +0.14)
  addExtrudedProfileZ(
    b,
    -0.02,
    0.125,
    [
      [-0.068, 1.715],
      [0.068, 1.715],
      [0.098, 1.908],
      [-0.098, 1.908],
    ],
    true
  );
  addExtrudedProfileZ(
    b,
    0.12,
    0.14,
    [
      [-0.048, 1.735],
      [0.048, 1.735],
      [0.074, 1.888],
      [-0.074, 1.888],
    ],
    true
  );
  b.addBeveledBox(0, 1.908, 0.082, 0.22, 0.024, 0.115, 0.004);

  // Curved segmental top sash head rail following the arch intrados
  addArchRingSegments(
    b,
    0,
    archCY,
    rIn - 0.058,
    rIn - 0.004,
    aStart + 0.01,
    aEnd - 0.01,
    8,
    -0.174,
    -0.136,
    0
  );

  // 4-over-4 Double-hung sash (2 cols x 2 rows upper and lower)
  addDoubleHungSash(b, {
    cx: 0,
    width: openHW * 2 - 0.024,
    y0: 0.11,
    y1: 1.66,
    zUpper: -0.155,
    zLower: -0.095,
    upperCols: 2,
    upperRows: 2,
    lowerCols: 2,
    lowerRows: 2,
    stileW: 0.046,
    muntinW: 0.018,
    splitRatio: 0.49,
  });

  // Subtle curved upper vertical muntin extension into segmental arch crown
  b.addBox(-0.009, 1.62, -0.165, 0.009, 1.72, -0.145);

  return b.build();
}

// ============================================================================
// 3. win_hist_pediment_tri — Beaux-Arts Triangular Pediment Window
// Bounds: 1.48 x 2.25 x 0.48 (embed 0.28, protrusion 0.20)
// ============================================================================
function generateTriangularPedimentWindow(): RawMeshData {
  const b = new MeshBuilder();
  const openHW = 0.51;

  // Projecting molded stone sill + carved apron panel + twin under-sill corbels
  addMoldedLugSill(b, 0.71, 0.055, 0.145, -0.28, 0.16);
  b.addBeveledBox(0, 0.032, 0.025, 1.18, 0.058, 0.08, 0.006);
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * 0.57, 0.030, 0.068, 0.12, 0.060, 0.135, 0.007);
  }

  // Deep jamb liners & fluted classical side pilaster casings (y: 0.14..1.72)
  for (const s of [-1, 1]) {
    b.addBox(
      s > 0 ? openHW : -openHW - 0.06,
      0.14,
      -0.28,
      s > 0 ? openHW + 0.06 : -openHW,
      1.73,
      0.015
    );
    const px = s * 0.595;
    // Plinth base & capital
    b.addBeveledBox(px, 0.21, 0.042, 0.165, 0.14, 0.095, 0.007);
    b.addBeveledBox(px, 1.675, 0.048, 0.175, 0.10, 0.11, 0.007);
    // Pilaster backing body
    b.addBox(px - 0.072, 0.28, -0.01, px + 0.072, 1.625, 0.048);
    // 4 crisp vertical flutes/ribs creating 3 recessed classical flute channels
    for (let f = 0; f < 4; f++) {
      const rx = px - 0.058 + (f / 3) * 0.116;
      b.addBox(rx - 0.010, 0.285, 0.048, rx + 0.010, 1.62, 0.072);
    }
  }

  // Head jamb liner & entablature architrave + carved frieze (y: 1.72..1.90)
  b.addBox(-openHW - 0.06, 1.69, -0.28, openHW + 0.06, 1.75, 0.02);
  b.addBeveledBox(0, 1.745, 0.042, 1.38, 0.055, 0.11, 0.006);
  b.addBeveledBox(0, 1.825, 0.032, 1.30, 0.115, 0.095, 0.006);

  // Central carved frieze rosette medallion flanked by molded frieze panels
  b.addBeveledBox(0, 1.825, 0.088, 0.16, 0.085, 0.036, 0.008);
  b.addBeveledBox(0, 1.825, 0.106, 0.085, 0.048, 0.022, 0.006);
  for (const s of [-1, 1]) {
    b.addBox(s * 0.30 - 0.16, 1.795, 0.076, s * 0.30 + 0.16, 1.855, 0.092);
  }

  // Twin scrolled console brackets flanking frieze & supporting pediment returns
  for (const s of [-1, 1]) {
    addScrollConsoleBracket(b, s * 0.60, 1.54, 1.885, 0.01, 0.175, 0.13);
  }

  // Horizontal pediment geison bed-mold + dentil blocks (y: 1.88..1.945)
  addExtrudedProfileX(
    b,
    -0.74,
    0.74,
    [
      [1.88, -0.26],
      [1.88, 0.145],
      [1.905, 0.172],
      [1.942, 0.195],
      [1.950, 0.185],
      [1.950, -0.26],
    ],
    true
  );
  // Crisp dentil tooth row under geison overhang
  for (let i = -5; i <= 5; i++) {
    const dx = i * 0.115;
    b.addBox(dx - 0.026, 1.868, 0.085, dx + 0.026, 1.895, 0.132);
  }

  // Recessed triangular tympanum + central raised Beaux-Arts escutcheon shield
  addExtrudedProfileZ(
    b,
    -0.22,
    0.095,
    [
      [-0.64, 1.945],
      [0.64, 1.945],
      [0, 2.185],
    ],
    true
  );
  addExtrudedProfileZ(
    b,
    0.09,
    0.135,
    [
      [0, 1.968],
      [0.085, 2.005],
      [0.092, 2.09],
      [0, 2.12],
      [-0.092, 2.09],
      [-0.085, 2.005],
    ],
    true
  );

  // Projecting triangular classical raking cornice (2 stepped mitered tiers)
  addExtrudedProfileZ(
    b,
    -0.24,
    0.165,
    [
      [-0.73, 1.945],
      [-0.62, 1.945],
      [0, 2.175],
      [0.62, 1.945],
      [0.73, 1.945],
      [0, 2.222],
    ],
    true
  );
  addExtrudedProfileZ(
    b,
    0.11,
    0.20,
    [
      [-0.74, 1.948],
      [-0.665, 1.948],
      [0, 2.202],
      [0.665, 1.948],
      [0.74, 1.948],
      [0, 2.244],
    ],
    true
  );
  // Small apex acroterion plinth cap
  b.addBeveledBox(0, 2.238, 0.145, 0.11, 0.024, 0.11, 0.004);

  // Recessed 6-over-6 double-hung sash (3 cols x 2 rows upper and lower)
  addDoubleHungSash(b, {
    cx: 0,
    width: openHW * 2 - 0.024,
    y0: 0.145,
    y1: 1.695,
    zUpper: -0.155,
    zLower: -0.095,
    upperCols: 3,
    upperRows: 2,
    lowerCols: 3,
    lowerRows: 2,
    stileW: 0.044,
    muntinW: 0.015,
  });

  return b.build();
}

// ============================================================================
// 4. win_hist_pediment_curved — Second Empire Curved Pediment Window
// Bounds: 1.48 x 2.22 x 0.48 (embed 0.28, protrusion 0.20)
// ============================================================================
function generateCurvedPedimentWindow(): RawMeshData {
  const b = new MeshBuilder();
  const openHW = 0.51;

  // Molded stone sill & sculpted under-sill apron panel
  addMoldedLugSill(b, 0.70, 0.048, 0.135, -0.28, 0.158);
  b.addBeveledBox(0, 0.026, 0.032, 1.12, 0.052, 0.09, 0.006);
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * 0.56, 0.028, 0.062, 0.11, 0.056, 0.12, 0.006);
  }

  // Stepped classical molded architrave jamb casings with eared upper corners
  for (const s of [-1, 1]) {
    b.addBox(
      s > 0 ? openHW : -openHW - 0.06,
      0.13,
      -0.28,
      s > 0 ? openHW + 0.06 : -openHW,
      1.73,
      0.015
    );
    b.addBeveledBox(s * (openHW + 0.055), 0.93, 0.028, 0.11, 1.60, 0.068, 0.008);
    b.addBeveledBox(s * (openHW + 0.088), 0.93, 0.048, 0.048, 1.60, 0.034, 0.006);
  }

  // Carved frieze band with fluted end triglyph blocks & central beaded cartouche
  b.addBox(-openHW - 0.06, 1.69, -0.28, openHW + 0.06, 1.75, 0.02);
  b.addBeveledBox(0, 1.745, 0.045, 1.36, 0.052, 0.105, 0.006);
  b.addBeveledBox(0, 1.825, 0.035, 1.32, 0.112, 0.098, 0.006);
  for (const s of [-1, 1]) {
    for (let k = -1; k <= 1; k++) {
      b.addBox(s * 0.44 + k * 0.026 - 0.008, 1.775, 0.08, s * 0.44 + k * 0.026 + 0.008, 1.875, 0.10);
    }
    addScrollConsoleBracket(b, s * 0.60, 1.58, 1.885, 0.01, 0.175, 0.125);
  }
  b.addBeveledBox(0, 1.825, 0.092, 0.48, 0.068, 0.028, 0.007);

  // Horizontal cornice shelf base of curved pediment (y: 1.88..1.935)
  addExtrudedProfileX(
    b,
    -0.74,
    0.74,
    [
      [1.88, -0.26],
      [1.88, 0.145],
      [1.908, 0.175],
      [1.936, 0.188],
      [1.94, -0.26],
    ],
    true
  );

  // Curved segmental arched pediment hood (center at y = 0.85, spanning x: -0.74..+0.74)
  const pedCY = 0.86;
  const rTymp = 1.24; // crown at 0.86 + 1.24 = 2.10
  const rMid = 1.295;
  const rCrown = 1.345; // crown at 0.86 + 1.345 = 2.205
  const halfAng = Math.asin(0.73 / rCrown); // ~0.574 rad (~33 deg)
  const a0 = Math.PI * 0.5 - halfAng;
  const a1 = Math.PI * 0.5 + halfAng;

  // Recessed curved tympanum lunette
  const tympPts: Vec2[] = [];
  const segs = 12;
  for (let i = 0; i <= segs; i++) {
    const a = a0 + (i / segs) * (a1 - a0);
    const x = Math.cos(a) * rTymp;
    const y = Math.max(1.935, pedCY + Math.sin(a) * rTymp);
    tympPts.push([x, y]);
  }
  addExtrudedProfileZ(b, -0.22, 0.095, tympPts, true);

  // Stepped curved raking cornice (2 overhanging arch tiers projecting to z = +0.20)
  addArchRingSegments(b, 0, pedCY, rTymp - 0.015, rMid, a0, a1, 10, -0.24, 0.162, 0);
  addArchRingSegments(b, 0, pedCY, rMid - 0.012, rCrown, a0 - 0.01, a1 + 0.01, 10, 0.09, 0.20, 0);

  // Scalloped keystone crest at the pediment crown (y: 1.97..2.22, radiating ribs)
  addExtrudedProfileZ(
    b,
    0.08,
    0.185,
    [
      [-0.085, 1.97],
      [0.085, 1.97],
      [0.145, 2.165],
      [0.08, 2.215],
      [0, 2.22],
      [-0.08, 2.215],
      [-0.145, 2.165],
    ],
    true
  );
  // 5 radiating scallop shell ribs across the crest face
  for (let i = -2; i <= 2; i++) {
    const ang = Math.PI * 0.5 + i * 0.24;
    addBarXY(
      b,
      0,
      2.00,
      Math.cos(ang) * 0.165,
      2.00 + Math.sin(ang) * 0.19,
      0.018,
      0.175,
      0.20
    );
  }

  // Tall recessed 2-over-2 double-hung sash
  addDoubleHungSash(b, {
    cx: 0,
    width: openHW * 2 - 0.024,
    y0: 0.135,
    y1: 1.695,
    zUpper: -0.155,
    zLower: -0.095,
    upperCols: 2,
    upperRows: 1,
    lowerCols: 2,
    lowerRows: 1,
    stileW: 0.048,
    muntinW: 0.020,
  });

  return b.build();
}

// ============================================================================
// 5. win_hist_hooded_italianate — Italianate Bracketed Brownstone Hood Window
// Bounds: 1.38 x 2.12 x 0.50 (embed 0.26, protrusion 0.24)
// ============================================================================
function generateItalianateHoodedWindow(): RawMeshData {
  const b = new MeshBuilder();
  const openHW = 0.47; // tall, slender Italianate proportion

  // Deeply bracketed brownstone sill apron & twin carved sill corbels (y: 0.0..0.18)
  addMoldedLugSill(b, 0.65, 0.085, 0.185, -0.26, 0.18);
  // Recessed beveled apron panel under sill
  b.addBeveledBox(0, 0.048, 0.032, 0.96, 0.072, 0.082, 0.008);
  b.addBox(-0.41, 0.026, 0.065, 0.41, 0.070, 0.084);
  for (const s of [-1, 1]) {
    addScrollConsoleBracket(b, s * 0.535, 0.0, 0.092, 0.0, 0.15, 0.12);
  }

  // Tall slender brownstone jamb casing & deep reveal (y: 0.18..1.84)
  for (const s of [-1, 1]) {
    b.addBox(
      s > 0 ? openHW : -openHW - 0.06,
      0.18,
      -0.26,
      s > 0 ? openHW + 0.06 : -openHW,
      1.85,
      0.02
    );
    b.addBeveledBox(s * (openHW + 0.058), 1.01, 0.032, 0.115, 1.66, 0.072, 0.010);
    // Inner bead molding lining the slender opening
    b.addBox(s > 0 ? openHW - 0.012 : -openHW - 0.016, 0.185, 0.01, s > 0 ? openHW + 0.016 : -openHW + 0.012, 1.84, 0.052);
  }
  b.addBox(-openHW - 0.06, 1.805, -0.26, openHW + 0.06, 1.86, 0.02);

  // Twin heavy carved Italianate S-scroll hood brackets (projecting out to z = +0.22)
  for (const s of [-1, 1]) {
    addScrollConsoleBracket(b, s * 0.565, 1.44, 1.88, 0.0, 0.215, 0.15);
    // Carved acorn/teardrop pendant beneath each bracket
    b.addBeveledBox(s * 0.565, 1.41, 0.06, 0.075, 0.065, 0.075, 0.012);
  }

  // Deep projecting brownstone Italianate brow-molding hood (y: 1.84..2.12, z up to +0.24)
  const hoodProfile: Vec2[] = [
    [1.84, -0.26],
    [1.84, 0.08],
    [1.868, 0.125],
    [1.892, 0.135],
    [1.925, 0.175], // lower cove & bed mold
    [1.965, 0.185],
    [1.995, 0.225], // deep overhanging corona soffit
    [2.055, 0.24],  // bold front corona face
    [2.085, 0.222], // cyma upper bevel
    [2.098, 0.06],  // sloped wash back to wall
    [2.10, -0.26],
  ];
  addExtrudedProfileX(b, -0.69, 0.69, hoodProfile, true);

  // Recessed frieze band & carved central foliate crest block crowning the brow hood
  b.addBeveledBox(0, 1.895, 0.105, 0.94, 0.09, 0.075, 0.008);
  for (let i = -4; i <= 4; i++) {
    b.addBox(i * 0.115 - 0.025, 1.945, 0.145, i * 0.115 + 0.025, 1.988, 0.195);
  }
  // Subtle Italianate central hood crest cap (reaching y = 2.12)
  addExtrudedProfileZ(
    b,
    0.04,
    0.235,
    [
      [-0.22, 2.04],
      [0.22, 2.04],
      [0.14, 2.115],
      [0, 2.12],
      [-0.14, 2.115],
    ],
    true
  );

  // Tall slender 2-over-2 double-hung sash with heavy center vertical muntin
  addDoubleHungSash(b, {
    cx: 0,
    width: openHW * 2 - 0.02,
    y0: 0.185,
    y1: 1.81,
    zUpper: -0.15,
    zLower: -0.09,
    upperCols: 2,
    upperRows: 1,
    lowerCols: 2,
    lowerRows: 1,
    stileW: 0.046,
    muntinW: 0.022,
    includeHorns: true,
  });

  return b.build();
}

// ============================================================================
// 6. win_hist_tripartite_chicago — Chicago School Tripartite Commercial Window
// Bounds: 1.85 x 1.95 x 0.42 (embed 0.28, protrusion 0.14)
// ============================================================================
function generateChicagoTripartiteWindow(): RawMeshData {
  const b = new MeshBuilder();
  const hw = 0.925;
  const openHW = 0.83;
  const mullionX = 0.46; // Center fixed bay: -0.42..+0.42 (0.84m), side bays: 0.33m each

  // Continuous heavy terracotta/stone lug sill with crisp drip edge
  addMoldedLugSill(b, hw, 0.0, 0.11, -0.28, 0.132);
  for (const sx of [-0.84, -mullionX, mullionX, 0.84]) {
    b.addBox(sx - 0.045, 0.0, 0.02, sx + 0.045, 0.022, 0.105);
  }

  // Outer masonry/terracotta jamb casings & deep wall reveals (y: 0.11..1.66)
  for (const s of [-1, 1]) {
    b.addBox(
      s > 0 ? openHW : -openHW - 0.07,
      0.11,
      -0.28,
      s > 0 ? openHW + 0.07 : -openHW,
      1.66,
      0.015
    );
    b.addBeveledBox(s * (openHW + 0.048), 0.885, 0.025, 0.095, 1.55, 0.062, 0.008);
  }

  // Twin iconic cast-iron vertical mullions separating central plate bay & operable side sashes
  for (const s of [-1, 1]) {
    const mx = s * mullionX;
    // Deep structural mullion web back into cavity
    b.addBox(mx - 0.032, 0.11, -0.26, mx + 0.032, 1.66, 0.015);
    // Chamfered cast-iron front mullion colonnette shaft
    const shaftXZ: Vec2[] = [
      [mx - 0.038, 0.0],
      [mx - 0.024, 0.068],
      [mx + 0.024, 0.068],
      [mx + 0.038, 0.0],
    ];
    addExtrudedProfileY(b, 0.21, 1.55, shaftXZ, true);
    // Cast-iron plinth base, mid collar, and molded capital
    b.addBeveledBox(mx, 0.16, 0.038, 0.105, 0.10, 0.095, 0.007);
    b.addBeveledBox(mx, 0.885, 0.042, 0.095, 0.045, 0.088, 0.006);
    b.addBeveledBox(mx, 1.605, 0.044, 0.112, 0.11, 0.105, 0.008);
  }

  // Central broad fixed plate-glass Chicago bay (x: -0.428..+0.428) with transom bar
  const cHW = mullionX - 0.034;
  const cZ = -0.125;
  b.addBox(-cHW, 0.11, cZ - 0.025, -cHW + 0.042, 1.65, cZ + 0.025);
  b.addBox(cHW - 0.042, 0.11, cZ - 0.025, cHW, 1.65, cZ + 0.025);
  b.addBox(-cHW + 0.042, 0.11, cZ - 0.025, cHW - 0.042, 0.168, cZ + 0.025);
  b.addBox(-cHW + 0.042, 1.595, cZ - 0.025, cHW - 0.042, 1.65, cZ + 0.025);
  // Crisp molded transom bar separating huge lower plate glass from upper ventilation transom
  b.addBeveledBox(0, 1.34, cZ + 0.01, cHW * 2, 0.056, 0.072, 0.006);
  // Subtle transom vertical dividers (3-light transom above wide clear plate glass)
  for (const tx of [-0.14, 0.14]) {
    b.addBox(tx - 0.01, 1.365, cZ - 0.014, tx + 0.01, 1.60, cZ + 0.014);
  }

  // Flanking narrow operable 1-over-1 double-hung side sashes
  for (const s of [-1, 1]) {
    const sideCX = s * ((mullionX + 0.034 + openHW) * 0.5);
    const sideW = openHW - (mullionX + 0.034);
    addDoubleHungSash(b, {
      cx: sideCX,
      width: sideW - 0.012,
      y0: 0.11,
      y1: 1.65,
      zUpper: -0.15,
      zLower: -0.095,
      upperCols: 1,
      upperRows: 1,
      lowerCols: 1,
      lowerRows: 1,
      stileW: 0.038,
      muntinW: 0.014,
    });
  }

  // Deep ornamental Chicago terracotta spandrel lintel (y: 1.65..1.95, z up to +0.14)
  b.addBox(-openHW - 0.07, 1.64, -0.28, openHW + 0.07, 1.69, 0.03);
  const spandrelProfile: Vec2[] = [
    [1.66, -0.28],
    [1.66, 0.075],
    [1.695, 0.095],
    [1.715, 0.068], // recessed frieze channel
    [1.865, 0.068],
    [1.885, 0.115], // cornice overhang
    [1.935, 0.14],
    [1.95, 0.125],
    [1.95, -0.28],
  ];
  addExtrudedProfileX(b, -hw, hw, spandrelProfile, true);

  // Coffered Sullivanesque terracotta panels & raised geometric diamond bosses in spandrel frieze
  const panelCenters = [-0.66, -0.22, 0.22, 0.66];
  for (const px of panelCenters) {
    // Raised rectangular panel frame stiles
    b.addBox(px - 0.18, 1.72, 0.065, px - 0.155, 1.86, 0.098);
    b.addBox(px + 0.155, 1.72, 0.065, px + 0.18, 1.86, 0.098);
    // Raised geometric diamond rosette relief
    addExtrudedProfileZ(
      b,
      0.065,
      0.105,
      [
        [px, 1.732],
        [px + 0.11, 1.79],
        [px, 1.848],
        [px - 0.11, 1.79],
      ],
      true
    );
  }

  return b.build();
}

// ============================================================================
// 7. win_hist_paired_mullion — Twin Window with Central Turned Stone Colonnette
// Bounds: 1.68 x 1.96 x 0.44 (embed 0.28, protrusion 0.16)
// ============================================================================
function generatePairedMullionWindow(): RawMeshData {
  const b = new MeshBuilder();
  const hw = 0.84;
  const openOuter = 0.72;
  const centerHalf = 0.095;

  // Continuous lug stone sill + 3 carved sill corbel blocks (left, center, right)
  addMoldedLugSill(b, hw, 0.018, 0.12, -0.28, 0.148);
  for (const cx of [-0.68, 0, 0.68]) {
    b.addBeveledBox(cx, 0.025, 0.055, 0.13, 0.05, 0.115, 0.007);
  }

  // Outer molded jamb casings & deep recessed reveals (y: 0.12..1.68)
  for (const s of [-1, 1]) {
    b.addBox(
      s > 0 ? openOuter : -openOuter - 0.065,
      0.12,
      -0.28,
      s > 0 ? openOuter + 0.065 : -openOuter,
      1.68,
      0.015
    );
    b.addBeveledBox(s * (openOuter + 0.052), 0.90, 0.032, 0.108, 1.56, 0.072, 0.008);
    b.addBox(s > 0 ? openOuter + 0.088 : -openOuter - 0.112, 0.125, 0.035, s > 0 ? openOuter + 0.112 : -openOuter - 0.088, 1.675, 0.075);
  }

  // Structural recessed central pier behind the turned colonnette
  b.addBox(-centerHalf, 0.12, -0.28, centerHalf, 1.68, -0.025);

  // Hero central turned Romanesque/Italianate stone colonnette (x = 0, z = +0.035)
  // Square stepped pedestal plinth & top abacus block
  b.addBeveledBox(0, 0.165, 0.035, 0.175, 0.09, 0.16, 0.007);
  b.addBeveledBox(0, 1.645, 0.035, 0.195, 0.07, 0.175, 0.007);
  // Turned stone base, entasis shaft with central astragal band, and cushion capital
  const colonnetteProfile: Vec2[] = [
    [0.078, 0.21],
    [0.082, 0.235], // lower torus
    [0.064, 0.26],  // scotia neck
    [0.072, 0.285], // upper torus
    [0.058, 0.305], // shaft bottom
    [0.056, 0.86],
    [0.068, 0.895], // central astragal ring
    [0.054, 0.93],
    [0.049, 1.46],  // entasis taper
    [0.062, 1.485], // necking ring
    [0.052, 1.505],
    [0.074, 1.555], // Romanesque bell/cushion capital
    [0.088, 1.61],
  ];
  b.addLathe(0, 0.035, colonnetteProfile, 12, true);

  // Heavy unified molded hood lintel with returned drop-ears & central keystone boss (y: 1.68..1.96)
  b.addBox(-openOuter - 0.065, 1.66, -0.28, openOuter + 0.065, 1.71, 0.025);
  const hoodProfile: Vec2[] = [
    [1.68, -0.28],
    [1.68, 0.068],
    [1.72, 0.085],
    [1.815, 0.085],
    [1.845, 0.118],
    [1.895, 0.152],
    [1.942, 0.16],
    [1.958, 0.145],
    [1.96, -0.28],
  ];
  addExtrudedProfileX(b, -hw, hw, hoodProfile, true);

  // Returned drop-ear hood stops flanking the upper jambs
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (hw - 0.048), 1.63, 0.075, 0.096, 0.16, 0.135, 0.008);
    // Relieved rectangular lintel panel centered over each window bay
    b.addBox(s * 0.41 - 0.24, 1.73, 0.082, s * 0.41 + 0.24, 1.81, 0.106);
  }
  // Central keystone boss directly above the colonnette
  addExtrudedProfileZ(
    b,
    0.04,
    0.155,
    [
      [-0.075, 1.675],
      [0.075, 1.675],
      [0.105, 1.945],
      [-0.105, 1.945],
    ],
    true
  );

  // Twin tall recessed 2-over-2 double-hung sashes in left and right bays
  const bayW = openOuter - centerHalf - 0.015;
  const bayCX = (openOuter + centerHalf) * 0.5;
  for (const s of [-1, 1]) {
    addDoubleHungSash(b, {
      cx: s * bayCX,
      width: bayW,
      y0: 0.12,
      y1: 1.665,
      zUpper: -0.155,
      zLower: -0.095,
      upperCols: 2,
      upperRows: 1,
      lowerCols: 2,
      lowerRows: 1,
      stileW: 0.042,
      muntinW: 0.016,
    });
  }

  return b.build();
}

// ============================================================================
// 8. win_hist_palladian — Beaux-Arts Palladian / Venetian Triad Window
// Bounds: 1.90 x 2.15 x 0.46 (embed 0.28, protrusion 0.18)
// ============================================================================
function generatePalladianWindow(): RawMeshData {
  const b = new MeshBuilder();
  const hw = 0.95;
  const sillTopY = 0.33;
  const sideTopY = 1.50;
  const centerR = 0.35; // center opening x: -0.35..+0.35, springY = 1.56 -> arch out to 2.05, keystone to 2.15
  const springY = 1.56;

  // 1. Continuous Balustraded Sill Apron (y: 0.0..0.33, x: -0.95..+0.95)
  b.addBeveledBox(0, 0.032, -0.04, hw * 2, 0.064, 0.42, 0.007); // bottom plinth rail
  b.addBox(-0.88, 0.06, -0.28, 0.88, 0.27, -0.02); // recessed stone balustrade backing wall
  addMoldedLugSill(b, hw, 0.255, sillTopY, -0.28, 0.165); // upper continuous sill rail

  // Pedestal dies beneath pilasters & outer jambs
  for (const dx of [-0.88, -0.41, 0.41, 0.88]) {
    b.addBox(dx - 0.068, 0.062, -0.022, dx + 0.068, 0.258, 0.132);
    b.addBox(dx - 0.052, 0.088, 0.130, dx + 0.052, 0.232, 0.145);
  }

  // 7 Turned classical stone balusters (3 in center bay, 2 in each sidelight apron)
  const balusterProfile: Vec2[] = [
    [0.034, 0.062],
    [0.042, 0.135], // urn belly
    [0.019, 0.205], // slender neck
    [0.036, 0.260],
  ];
  for (const bx of [-0.71, -0.57, -0.20, 0, 0.20, 0.57, 0.71]) {
    b.addLathe(bx, 0.065, balusterProfile, 6, false);
  }

  // 2. Flanking Outer Pilaster Jambs & Twin Hero Inner Fluted Pilasters (x = +-0.41, +-0.88)
  for (const s of [-1, 1]) {
    // Outer jamb liner & outer pilaster
    b.addBox(s > 0 ? 0.82 : -0.90, sillTopY, -0.28, s > 0 ? 0.90 : -0.82, sideTopY + 0.02, 0.02);
    const ox = s * 0.875;
    b.addBox(ox - 0.065, sillTopY, -0.005, ox + 0.065, sillTopY + 0.10, 0.095);
    b.addBox(ox - 0.052, sillTopY + 0.10, -0.01, ox + 0.052, sideTopY - 0.09, 0.068);
    b.addBox(ox - 0.072, sideTopY - 0.09, -0.005, ox + 0.072, sideTopY, 0.108);

    // Inner fluted pilaster dividing center arched bay from flanking sidelight
    const ix = s * 0.41;
    b.addBox(ix - 0.06, sillTopY, -0.28, ix + 0.06, sideTopY + 0.06, 0.01);
    b.addBox(ix - 0.072, sillTopY, -0.005, ix + 0.072, sillTopY + 0.11, 0.108);
    b.addBox(ix - 0.055, sillTopY + 0.11, 0.0, ix + 0.055, sideTopY - 0.09, 0.062);
    // 3 proud vertical flute ribs on inner pilaster face
    for (let f = -1; f <= 1; f++) {
      b.addBox(ix + f * 0.034 - 0.008, sillTopY + 0.115, 0.062, ix + f * 0.034 + 0.008, sideTopY - 0.095, 0.085);
    }
    // Ionic-style capital + abacus step
    b.addBox(ix - 0.070, sideTopY - 0.090, -0.005, ix + 0.070, sideTopY - 0.035, 0.105);
    b.addBox(ix - 0.082, sideTopY - 0.035, -0.005, ix + 0.082, sideTopY + 0.005, 0.125);

    // Entablature block crowning each flat-topped sidelight (y: 1.50..1.72, x: +-0.35..+-0.95)
    const entX0 = s > 0 ? 0.35 : -0.95;
    const entX1 = s > 0 ? 0.95 : -0.35;
    addExtrudedProfileX(
      b,
      entX0,
      entX1,
      [
        [1.50, -0.28],
        [1.50, 0.085],
        [1.54, 0.105],
        [1.625, 0.105],
        [1.655, 0.148],
        [1.705, 0.168],
        [1.72, 0.155],
        [1.72, -0.28],
      ],
      true
    );

    // Narrow flat-topped sidelight recessed 2-over-2 sash (x: +-0.47..+-0.82)
    addDoubleHungSash(b, {
      cx: s * 0.645,
      width: 0.33,
      y0: sillTopY,
      y1: sideTopY,
      zUpper: -0.15,
      zLower: -0.095,
      upperCols: 1,
      upperRows: 2,
      lowerCols: 1,
      lowerRows: 2,
      stileW: 0.036,
      muntinW: 0.014,
    });
  }

  // 3. Central Semicircular Arched Palladian Bay (x: -0.35..+0.35, springY = 1.56)
  // Deep masonry arch barrel liner + stepped classical molded archivolt ring
  addContinuousArchBand(b, 0, springY, centerR, centerR + 0.10, 0, Math.PI, 10, -0.28, 0.11);
  addContinuousArchBand(b, 0, springY, centerR + 0.085, centerR + 0.145, 0, Math.PI, 10, 0.02, 0.148);

  // Prominent classical keystone crowning the central arch (to y = 2.15, z = +0.18)
  addExtrudedProfileZ(
    b,
    0.0,
    0.165,
    [
      [-0.06, 1.89],
      [0.06, 1.89],
      [0.098, 2.13],
      [-0.098, 2.13],
    ],
    true
  );
  b.addBeveledBox(0, 2.135, 0.115, 0.225, 0.03, 0.13, 0.005);

  // Central lower double-hung sash (y: 0.33..1.56) + transom bar
  addDoubleHungSash(b, {
    cx: 0,
    width: centerR * 2 - 0.024,
    y0: sillTopY,
    y1: springY,
    zUpper: -0.15,
    zLower: -0.095,
    upperCols: 2,
    upperRows: 2,
    lowerCols: 2,
    lowerRows: 2,
    stileW: 0.040,
    muntinW: 0.015,
  });
  b.addBox(-centerR, springY - 0.024, -0.155, centerR, springY + 0.024, -0.085);

  // Semicircular fanlight sash & 5 radial sunburst mullions
  addContinuousArchBand(b, 0, springY, centerR - 0.045, centerR - 0.004, 0, Math.PI, 8, -0.15, -0.105);
  addContinuousArchBand(b, 0, springY, 0.085, 0.115, 0, Math.PI, 6, -0.142, -0.112);
  for (let i = 1; i <= 5; i++) {
    const a = (i / 6) * Math.PI;
    addBarXY(
      b,
      Math.cos(a) * 0.10,
      springY + Math.sin(a) * 0.10,
      Math.cos(a) * (centerR - 0.038),
      springY + Math.sin(a) * (centerR - 0.038),
      0.016,
      -0.138,
      -0.116
    );
  }

  return b.build();
}

// ============================================================================
// 9. win_hist_french_tall — Tall Parisian French Casement Window w/ Juliet Rail
// Bounds: 1.35 x 2.25 x 0.44 (embed 0.26, protrusion 0.18)
// ============================================================================
function generateTallFrenchCasementWindow(): RawMeshData {
  const b = new MeshBuilder();
  const hw = 0.675;
  const openHW = 0.54;

  // Low Parisian threshold stone sill (y: 0.0..0.095)
  addMoldedLugSill(b, hw, 0.0, 0.095, -0.26, 0.152);

  // Tall molded Parisian jamb casings & deep wall reveals (y: 0.09..1.94)
  for (const s of [-1, 1]) {
    b.addBox(
      s > 0 ? openHW : -openHW - 0.06,
      0.09,
      -0.26,
      s > 0 ? openHW + 0.06 : -openHW,
      1.95,
      0.015
    );
    b.addBeveledBox(s * (openHW + 0.052), 1.02, 0.028, 0.105, 1.86, 0.066, 0.008);
    b.addBox(s > 0 ? openHW + 0.088 : -openHW - 0.114, 0.095, 0.03, s > 0 ? openHW + 0.114 : -openHW - 0.088, 1.945, 0.068);
  }

  // Ornate arched entablature header (y: 1.94..2.25, z up to +0.18)
  b.addBox(-openHW - 0.06, 1.915, -0.26, openHW + 0.06, 1.96, 0.02);
  addExtrudedProfileX(
    b,
    -hw,
    hw,
    [
      [1.94, -0.26],
      [1.94, 0.075],
      [1.98, 0.095],
      [2.075, 0.095],
      [2.105, 0.145],
      [2.155, 0.175],
      [2.178, 0.16],
      [2.18, -0.26],
    ],
    true
  );
  // Gently arched Second Empire cartouche crest rising above cornice to y = 2.25
  addExtrudedProfileZ(
    b,
    0.04,
    0.168,
    [
      [-0.36, 2.15],
      [0.36, 2.15],
      [0.28, 2.205],
      [0.14, 2.242],
      [0, 2.25],
      [-0.14, 2.242],
      [-0.28, 2.205],
    ],
    true
  );
  // Central sculpted keystone shield on entablature frieze
  addExtrudedProfileZ(
    b,
    0.085,
    0.18,
    [
      [-0.07, 1.95],
      [0.07, 1.95],
      [0.105, 2.165],
      [0, 2.215],
      [-0.105, 2.165],
    ],
    true
  );
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * 0.59, 1.92, 0.09, 0.11, 0.14, 0.125, 0.007);
  }

  // Tall Double French Casement Leaves (y: 0.095..1.915, recessed at z = -0.105)
  const cz = -0.105;
  const leafHW = openHW - 0.014;
  // Outer stiles, top rail, lower kick rail & kick panels
  for (const s of [-1, 1]) {
    const outerX = s * leafHW;
    const innerX = s * 0.022;
    const minX = Math.min(outerX, innerX);
    const maxX = Math.max(outerX, innerX);
    // Outer stile
    b.addBox(s > 0 ? outerX - 0.048 : outerX, 0.095, cz - 0.024, s > 0 ? outerX : outerX + 0.048, 1.915, cz + 0.024);
    // Meeting stile
    b.addBox(s > 0 ? innerX : innerX - 0.042, 0.095, cz - 0.024, s > 0 ? innerX + 0.042 : innerX, 1.915, cz + 0.024);
    // Top rail & mid transom rail
    b.addBox(minX, 1.855, cz - 0.024, maxX, 1.915, cz + 0.024);
    // Solid Parisian lower wooden kick panel (y: 0.095..0.38)
    b.addBox(minX, 0.095, cz - 0.024, maxX, 0.165, cz + 0.024);
    b.addBox(minX, 0.34, cz - 0.024, maxX, 0.395, cz + 0.024);
    b.addBeveledBox((minX + maxX) * 0.5, 0.252, cz + 0.004, maxX - minX - 0.09, 0.155, 0.028, 0.005);

    // 4 crisp horizontal French casement muntins per leaf (5 tall panes high)
    for (let k = 1; k <= 4; k++) {
      const my = 0.395 + ((1.855 - 0.395) * k) / 5;
      b.addBox(minX + 0.042, my - 0.010, cz - 0.014, maxX - 0.042, my + 0.010, cz + 0.014);
    }
  }

  // Prominent beaded central astragal stile + espagnolette cremone lever handle & lock rod
  b.addBeveledBox(0, 1.005, cz + 0.016, 0.046, 1.82, 0.048, 0.006);
  // Vertical cremone lock rod & escutcheon plate
  b.addCylinder(0.012, cz + 0.046, 0.16, 1.84, 0.007, 0.007, 6);
  b.addBeveledBox(0.012, 0.96, cz + 0.046, 0.032, 0.11, 0.022, 0.004);
  // Sculpted French lever handle
  b.addBox(0.010, 0.952, cz + 0.052, 0.026, 0.968, cz + 0.088);
  b.addBeveledBox(0.068, 0.96, cz + 0.082, 0.105, 0.018, 0.018, 0.003);

  // Integrated Low Wrought-Iron Juliet Guard Rail (y: 0.10..0.80, projecting to z = +0.145)
  const railZ = 0.125;
  const railHW = openHW + 0.05;
  // Top handrail & bottom bar with wall-anchor return brackets
  b.addBeveledBox(0, 0.78, railZ, railHW * 2, 0.030, 0.042, 0.005);
  b.addBox(-railHW, 0.68, railZ - 0.010, railHW, 0.70, railZ + 0.010);
  b.addBox(-railHW, 0.14, railZ - 0.012, railHW, 0.165, railZ + 0.012);
  for (const s of [-1, 1]) {
    b.addBox(s * railHW - 0.012, 0.765, 0.02, s * railHW + 0.012, 0.795, railZ + 0.018);
    b.addBox(s * railHW - 0.012, 0.14, 0.02, s * railHW + 0.012, 0.165, railZ + 0.018);
  }
  // Vertical wrought-iron pickets
  for (const px of [-0.50, -0.38, -0.26, 0.26, 0.38, 0.50]) {
    b.addBox(px - 0.008, 0.16, railZ - 0.008, px + 0.008, 0.77, railZ + 0.008);
  }
  // Ornate central wrought-iron medallion ring & flanking scroll diagonal bars
  addArchRingSegments(b, 0, 0.42, 0.145, 0.172, 0, Math.PI * 2, 12, railZ - 0.010, railZ + 0.010, 0);
  addArchRingSegments(b, 0, 0.42, 0.055, 0.078, 0, Math.PI * 2, 8, railZ - 0.010, railZ + 0.010, 0);
  for (const s of [-1, 1]) {
    addBarXY(b, s * 0.16, 0.42, s * 0.26, 0.68, 0.014, railZ - 0.009, railZ + 0.009);
    addBarXY(b, s * 0.16, 0.42, s * 0.26, 0.16, 0.014, railZ - 0.009, railZ + 0.009);
    // Top frieze scrollwork rings between y=0.68 and y=0.77
    addArchRingSegments(b, s * 0.32, 0.73, 0.026, 0.038, 0, Math.PI * 2, 6, railZ - 0.008, railZ + 0.008, 0);
  }

  return b.build();
}

// ============================================================================
// 10. win_hist_shuttered_louver — Double-Hung 6/6 Window w/ Open Louvered Shutters
// Bounds: 1.95 x 1.92 x 0.42 (embed 0.26, protrusion 0.16)
// ============================================================================
function generateShutteredLouverWindow(): RawMeshData {
  const b = new MeshBuilder();
  const openHW = 0.46; // central window opening width 0.92m, outer trim +-0.525m, shutters out to +-0.975m

  // Stone lug sill (under central window)
  addMoldedLugSill(b, 0.58, 0.0, 0.105, -0.26, 0.155);

  // Recessed central window jambs & brickmold trim (y: 0.105..1.72)
  for (const s of [-1, 1]) {
    b.addBox(
      s > 0 ? openHW : -openHW - 0.055,
      0.105,
      -0.26,
      s > 0 ? openHW + 0.055 : -openHW,
      1.73,
      0.015
    );
    b.addBeveledBox(s * (openHW + 0.036), 0.915, 0.02, 0.072, 1.62, 0.044, 0.006);
  }

  // Molded stone header lintel with beveled crown cap (y: 1.72..1.92)
  b.addBox(-openHW - 0.055, 1.69, -0.26, openHW + 0.055, 1.74, 0.02);
  addExtrudedProfileX(
    b,
    -0.59,
    0.59,
    [
      [1.72, -0.26],
      [1.72, 0.075],
      [1.76, 0.095],
      [1.85, 0.095],
      [1.885, 0.148],
      [1.915, 0.16],
      [1.92, -0.26],
    ],
    true
  );

  // Central 6-over-6 double-hung sash (3 cols x 2 rows upper & lower)
  addDoubleHungSash(b, {
    cx: 0,
    width: openHW * 2 - 0.02,
    y0: 0.105,
    y1: 1.695,
    zUpper: -0.145,
    zLower: -0.090,
    upperCols: 3,
    upperRows: 2,
    lowerCols: 3,
    lowerRows: 2,
    stileW: 0.040,
    muntinW: 0.014,
  });

  // Flanking Hinged Open Louvered Wooden Shutters (left: -0.975..-0.525, right: +0.525..+0.975)
  const shY0 = 0.11;
  const shY1 = 1.72;
  const shMidY = 0.915;
  const shZ0 = 0.018;
  const shZ1 = 0.068;
  const stileW = 0.056;

  for (const s of [-1, 1]) {
    const xInner = s * 0.525;
    const xOuter = s * 0.975;
    const xMin = Math.min(xInner, xOuter);
    const xMax = Math.max(xInner, xOuter);
    const shCX = (xMin + xMax) * 0.5;
    const shW = xMax - xMin;

    // Shutter stiles (inner & outer)
    b.addBox(xMin, shY0, shZ0, xMin + stileW, shY1, shZ1);
    b.addBox(xMax - stileW, shY0, shZ0, xMax, shY1, shZ1);
    // Top rail, center lock rail, bottom rail
    b.addBox(xMin + stileW, shY1 - 0.068, shZ0, xMax - stileW, shY1, shZ1);
    b.addBox(xMin + stileW, shMidY - 0.036, shZ0, xMax - stileW, shMidY + 0.036, shZ1);
    b.addBox(xMin + stileW, shY0, shZ0, xMax - stileW, shY0 + 0.088, shZ1);

    // Angled 3D wooden louver slats (8 upper + 8 lower blades per shutter)
    const slatX0 = xMin + stileW;
    const slatX1 = xMax - stileW;
    const addLouverBay = (yStart: number, yEnd: number, count: number): void => {
      const span = yEnd - yStart;
      const pitch = span / (count + 0.5);
      for (let i = 0; i < count; i++) {
        const cy = yStart + (i + 0.75) * pitch;
        // Downward-outward angled louver blade profile in (y, z)
        const slatProfile: Vec2[] = [
          [cy + 0.022, shZ0 + 0.008],
          [cy + 0.014, shZ0 + 0.002],
          [cy - 0.022, shZ1 - 0.006],
          [cy - 0.014, shZ1],
        ];
        addExtrudedProfileX(b, slatX0, slatX1, slatProfile, true);
      }
    };
    addLouverBay(shMidY + 0.04, shY1 - 0.072, 8);
    addLouverBay(shY0 + 0.092, shMidY - 0.04, 8);

    // Vertical tilt-rod spine centered on each louver bank
    b.addBox(shCX - 0.008, shY0 + 0.09, shZ1 - 0.004, shCX + 0.008, shMidY - 0.035, shZ1 + 0.008);
    b.addBox(shCX - 0.008, shMidY + 0.035, shZ1 - 0.004, shCX + 0.008, shY1 - 0.068, shZ1 + 0.008);

    // Pair of wrought-iron strap hinges anchoring shutter to jamb
    for (const hy of [0.30, 1.52]) {
      const hX0 = s > 0 ? xInner - 0.035 : xInner - 0.14;
      const hX1 = s > 0 ? xInner + 0.14 : xInner + 0.035;
      b.addBox(hX0, hy - 0.016, shZ1 - 0.002, hX1, hy + 0.016, shZ1 + 0.012);
      b.addCylinder(xInner, shZ1 + 0.008, hy - 0.026, hy + 0.026, 0.010, 0.010, 6);
    }

    // Classic cast-iron S-scroll shutter dog tie-back at outer lower corner
    const dogX = s * (0.975 - 0.075);
    const dogY = 0.145;
    addBarXY(b, dogX - 0.035, dogY - 0.075, dogX + 0.035, dogY + 0.075, 0.022, shZ1 + 0.004, shZ1 + 0.024);
    addBarXY(b, dogX - 0.055, dogY - 0.065, dogX - 0.025, dogY - 0.082, 0.020, shZ1 + 0.004, shZ1 + 0.024);
    addBarXY(b, dogX + 0.025, dogY + 0.082, dogX + 0.055, dogY + 0.065, 0.020, shZ1 + 0.004, shZ1 + 0.024);
    b.addCylinder(dogX, shZ1 + 0.018, dogY - 0.012, dogY + 0.012, 0.016, 0.016, 6);
    // Subtle outer bevel highlight on shutter frame
    b.addBox(shCX - shW * 0.48, shY1 - 0.015, shZ0, shCX + shW * 0.48, shY1 + 0.008, shZ1 + 0.008);
  }

  return b.build();
}

// ============================================================================
// 11. win_hist_loft_industrial — SoHo Commercial Loft 12-over-12 Iron Window
// Bounds: 1.65 x 2.05 x 0.40 (embed 0.28, protrusion 0.12)
// ============================================================================
function generateLoftIndustrialWindow(): RawMeshData {
  const b = new MeshBuilder();
  const hw = 0.825;
  const openHW = 0.71;

  // Heavy cast-iron sill with chamfered drip nose & bolted end lugs
  addMoldedLugSill(b, hw, 0.0, 0.098, -0.28, 0.115);
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * 0.76, 0.048, 0.068, 0.11, 0.092, 0.095, 0.006);
  }

  // Deep masonry/cast-iron reveal jambs with riveted iron angle plates (y: 0.098..1.83)
  for (const s of [-1, 1]) {
    b.addBox(
      s > 0 ? openHW : -openHW - 0.065,
      0.098,
      -0.28,
      s > 0 ? openHW + 0.065 : -openHW,
      1.83,
      0.02
    );
    // Riveted cast-iron side flange plate
    b.addBox(
      s > 0 ? openHW : -openHW - 0.088,
      0.10,
      0.015,
      s > 0 ? openHW + 0.088 : -openHW,
      1.82,
      0.052
    );
    // 5 crisp iron rivet studs down each jamb plate
    for (let r = 0; r < 5; r++) {
      const ry = 0.26 + r * 0.35;
      b.addBox(
        s * (openHW + 0.046) - 0.012,
        ry - 0.012,
        0.050,
        s * (openHW + 0.046) + 0.012,
        ry + 0.012,
        0.068
      );
    }
  }

  // Prominent Riveted Steel/Iron I-Beam Lintel Plate (y: 1.82..2.05, z up to +0.12)
  b.addBox(-openHW - 0.065, 1.80, -0.28, openHW + 0.065, 1.845, 0.025);
  const ibeamProfile: Vec2[] = [
    [1.825, -0.28],
    [1.825, 0.105], // bottom I-beam flange
    [1.858, 0.105],
    [1.864, 0.062], // recessed steel web plate
    [2.008, 0.062],
    [2.015, 0.112], // top I-beam flange
    [2.05, 0.112],
    [2.05, -0.28],
  ];
  addExtrudedProfileX(b, -hw, hw, ibeamProfile, true);

  // Vertical web stiffener ribs flanking the central web span
  for (const sx of [-0.58, 0, 0.58]) {
    b.addBox(sx - 0.016, 1.858, 0.062, sx + 0.016, 2.012, 0.102);
  }

  // Row of 9 protruding steel rivet heads along the I-beam web plate
  for (let i = -4; i <= 4; i++) {
    if (i === 0) continue;
    const rx = i * 0.132;
    b.addBox(rx - 0.014, 1.922, 0.060, rx + 0.014, 1.950, 0.086);
  }

  // Twin iconic 5-pointed cast-iron star washer tie-plates at outer lintel ends
  for (const s of [-1, 1]) {
    const sx = s * 0.715;
    const sy = 1.936;
    addStarTiePlate(b, sx, sy, 0.062, 0.104, 0.072, 0.030, 5);
    // Central hex tie-rod nut protruding to z = +0.12
    b.addBox(sx - 0.018, sy - 0.018, 0.100, sx + 0.018, sy + 0.018, 0.12);
  }

  // Crisp 12-over-12 Commercial Loft Multi-Pane Industrial Steel Sash (4 cols x 3 rows each!)
  addDoubleHungSash(b, {
    cx: 0,
    width: openHW * 2 - 0.02,
    y0: 0.10,
    y1: 1.81,
    zUpper: -0.155,
    zLower: -0.102,
    upperCols: 4,
    upperRows: 3,
    lowerCols: 4,
    lowerRows: 3,
    stileW: 0.036,
    muntinW: 0.014,
    sashDepth: 0.032,
  });

  return b.build();
}

// ============================================================================
// 12. win_hist_brownstone_recessed — Deeply Chamfered Recessed Brownstone Window
// Bounds: 1.36 x 2.00 x 0.46 (embed 0.30, protrusion 0.16)
// ============================================================================
function generateBrownstoneRecessedWindow(): RawMeshData {
  const b = new MeshBuilder();
  const hw = 0.68;
  const openHW = 0.48;

  // Chunky beveled brownstone lug sill (y: 0.0..0.145, embed -0.30, protrude +0.16)
  addMoldedLugSill(b, hw, 0.0, 0.145, -0.30, 0.16);
  // Heavy chunky rectangular lug end-blocks
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * 0.59, 0.072, 0.088, 0.17, 0.135, 0.142, 0.010);
  }

  // Deeply chamfered 45-degree splayed brownstone jamb casings (z: -0.30..+0.095)
  for (const s of [-1, 1]) {
    const splayXZ: Vec2[] =
      s > 0
        ? [
            [openHW, -0.30],
            [openHW + 0.18, -0.30],
            [openHW + 0.18, 0.082],
            [openHW + 0.095, 0.082],
            [openHW, -0.045], // deep 45-degree chamfered reveal
          ]
        : [
            [-openHW, -0.30],
            [-openHW, -0.045],
            [-openHW - 0.095, 0.082],
            [-openHW - 0.18, 0.082],
            [-openHW - 0.18, -0.30],
          ];
    addExtrudedProfileY(b, 0.14, 1.74, splayXZ, true);

    // 3 proud rusticated brownstone quoin/ashlar block joints along each jamb cheek
    for (const qy of [0.42, 0.94, 1.44]) {
      b.addBeveledBox(s * (openHW + 0.135), qy, 0.068, 0.115, 0.24, 0.072, 0.010);
    }
  }

  // Deeply chamfered top masonry reveal soffit (y: 1.72..1.77)
  addExtrudedProfileX(
    b,
    -openHW - 0.08,
    openHW + 0.08,
    [
      [1.72, -0.30],
      [1.72, -0.04],
      [1.76, 0.075],
      [1.79, 0.075],
      [1.79, -0.30],
    ],
    true
  );

  // Stepped Drip-Mold Brownstone Hood with Classic Eared / Shouldered Returns (y: 1.74..2.00)
  const dripHoodProfile: Vec2[] = [
    [1.755, -0.30],
    [1.755, 0.092],
    [1.825, 0.092],
    [1.855, 0.132], // drip soffit lip
    [1.872, 0.125], // recessed drip undercut
    [1.885, 0.155], // bold front brow fascia
    [1.955, 0.16],
    [1.988, 0.135], // chamfered stone weather bevel
    [2.00, 0.01],
    [2.00, -0.30],
  ];
  addExtrudedProfileX(b, -hw, hw, dripHoodProfile, true);

  // Stepped hood drop-ears returning vertically down the upper jambs (y: 1.56..1.87)
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (hw - 0.048), 1.735, 0.098, 0.096, 0.30, 0.118, 0.010);
    b.addBeveledBox(s * (hw - 0.056), 1.575, 0.082, 0.112, 0.048, 0.102, 0.007);
  }

  // Recessed beveled lintel frieze tablet + raised central brownstone boss
  b.addBeveledBox(0, 1.80, 0.102, 0.92, 0.095, 0.042, 0.008);
  b.addBeveledBox(0, 1.80, 0.126, 0.22, 0.072, 0.032, 0.008);

  // Deeply Recessed 1-over-1 Heavy Timber Double-Hung Sash with Sash Horns
  addDoubleHungSash(b, {
    cx: 0,
    width: openHW * 2 - 0.02,
    y0: 0.145,
    y1: 1.72,
    zUpper: -0.215,
    zLower: -0.145,
    upperCols: 1,
    upperRows: 1,
    lowerCols: 1,
    lowerRows: 1,
    stileW: 0.056,
    sashDepth: 0.046,
    includeHorns: true,
  });

  return b.build();
}

// ============================================================================
// Exported Procedural Catalog Entries (12 Classical & Arched 1900s Windows)
// ============================================================================

export const HIST_WINDOWS_A: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'win_hist_round_arch',
      name: 'Romanesque Round-Arch Voussoir Window',
      category: 'window',
      tags: ['historical', '1900s', 'romanesque', 'arched', 'masonry'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_round_arch',
        params: {},
      },
      bounds: { width: 1.4, height: 2.05, depth: 0.44 },
      embedDepth: 0.28,
      protrusionDepth: 0.16,
      cutout: { width: 1.12, height: 1.82, offsetY: 0.10 },
      sockets: [],
      defaultColor: [0.76, 0.69, 0.59],
      roughness: 0.82,
      metalness: 0.02,
    },
    generate: () => generateRoundArchWindow(),
  },
  {
    manifest: {
      id: 'win_hist_segmental_arch',
      name: 'Edwardian Segmental Brick-Arch Window',
      category: 'window',
      tags: ['historical', '1900s', 'edwardian', 'brick', 'arched'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_segmental_arch',
        params: {},
      },
      bounds: { width: 1.35, height: 1.92, depth: 0.42 },
      embedDepth: 0.28,
      protrusionDepth: 0.14,
      cutout: { width: 1.14, height: 1.72, offsetY: 0.09 },
      sockets: [],
      defaultColor: [0.81, 0.76, 0.68],
      roughness: 0.80,
      metalness: 0.02,
    },
    generate: () => generateSegmentalArchWindow(),
  },
  {
    manifest: {
      id: 'win_hist_pediment_tri',
      name: 'Beaux-Arts Triangular Pediment Window',
      category: 'window',
      tags: ['historical', '1900s', 'beaux_arts', 'pedimented', 'ornate'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_pediment_tri',
        params: {},
      },
      bounds: { width: 1.48, height: 2.25, depth: 0.48 },
      embedDepth: 0.28,
      protrusionDepth: 0.20,
      cutout: { width: 1.12, height: 1.66, offsetY: 0.10 },
      sockets: [],
      defaultColor: [0.86, 0.83, 0.76],
      roughness: 0.74,
      metalness: 0.02,
    },
    generate: () => generateTriangularPedimentWindow(),
  },
  {
    manifest: {
      id: 'win_hist_pediment_curved',
      name: 'Second Empire Curved Pediment Window',
      category: 'window',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'pedimented'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_pediment_curved',
        params: {},
      },
      bounds: { width: 1.48, height: 2.22, depth: 0.48 },
      embedDepth: 0.28,
      protrusionDepth: 0.20,
      cutout: { width: 1.12, height: 1.66, offsetY: 0.10 },
      sockets: [],
      defaultColor: [0.85, 0.81, 0.74],
      roughness: 0.74,
      metalness: 0.02,
    },
    generate: () => generateCurvedPedimentWindow(),
  },
  {
    manifest: {
      id: 'win_hist_hooded_italianate',
      name: 'Italianate Bracketed Brownstone Hood Window',
      category: 'window',
      tags: ['historical', '1900s', 'italianate', 'brownstone', 'bracketed'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_hooded_italianate',
        params: {},
      },
      bounds: { width: 1.38, height: 2.12, depth: 0.50 },
      embedDepth: 0.26,
      protrusionDepth: 0.24,
      cutout: { width: 1.04, height: 1.70, offsetY: 0.12 },
      sockets: [],
      defaultColor: [0.42, 0.31, 0.25],
      roughness: 0.85,
      metalness: 0.0,
    },
    generate: () => generateItalianateHoodedWindow(),
  },
  {
    manifest: {
      id: 'win_hist_tripartite_chicago',
      name: 'Chicago School Tripartite Commercial Window',
      category: 'window',
      tags: ['historical', '1900s', 'chicago_school', 'tripartite', 'commercial'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_tripartite_chicago',
        params: {},
      },
      bounds: { width: 1.85, height: 1.95, depth: 0.42 },
      embedDepth: 0.28,
      protrusionDepth: 0.14,
      cutout: { width: 1.66, height: 1.66, offsetY: 0.10 },
      sockets: [],
      defaultColor: [0.56, 0.34, 0.26],
      roughness: 0.72,
      metalness: 0.12,
    },
    generate: () => generateChicagoTripartiteWindow(),
  },
  {
    manifest: {
      id: 'win_hist_paired_mullion',
      name: 'Paired Twin Window with Stone Colonnette Mullion',
      category: 'window',
      tags: ['historical', '1900s', 'romanesque', 'italianate', 'paired'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_paired_mullion',
        params: {},
      },
      bounds: { width: 1.68, height: 1.96, depth: 0.44 },
      embedDepth: 0.28,
      protrusionDepth: 0.16,
      cutout: { width: 1.48, height: 1.66, offsetY: 0.10 },
      sockets: [],
      defaultColor: [0.75, 0.68, 0.58],
      roughness: 0.80,
      metalness: 0.02,
    },
    generate: () => generatePairedMullionWindow(),
  },
  {
    manifest: {
      id: 'win_hist_palladian',
      name: 'Beaux-Arts Palladian Venetian Triad Window',
      category: 'window',
      tags: ['historical', '1900s', 'beaux_arts', 'classical', 'ornate'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_palladian',
        params: {},
      },
      bounds: { width: 1.9, height: 2.15, depth: 0.46 },
      embedDepth: 0.28,
      protrusionDepth: 0.18,
      cutout: { width: 1.66, height: 1.72, offsetY: 0.26 },
      sockets: [],
      defaultColor: [0.87, 0.84, 0.78],
      roughness: 0.75,
      metalness: 0.02,
    },
    generate: () => generatePalladianWindow(),
  },
  {
    manifest: {
      id: 'win_hist_french_tall',
      name: 'Second Empire Tall French Casement Window with Juliet Rail',
      category: 'window',
      tags: ['historical', '1900s', 'second_empire', 'beaux_arts', 'french'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_french_tall',
        params: {},
      },
      bounds: { width: 1.35, height: 2.25, depth: 0.44 },
      embedDepth: 0.26,
      protrusionDepth: 0.18,
      cutout: { width: 1.12, height: 1.98, offsetY: 0.06 },
      sockets: [],
      defaultColor: [0.84, 0.80, 0.73],
      roughness: 0.72,
      metalness: 0.08,
    },
    generate: () => generateTallFrenchCasementWindow(),
  },
  {
    manifest: {
      id: 'win_hist_shuttered_louver',
      name: 'Edwardian Double-Hung Window with Open Louvered Shutters',
      category: 'window',
      tags: ['historical', '1900s', 'edwardian', 'brownstone', 'shuttered'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_shuttered_louver',
        params: {},
      },
      bounds: { width: 1.95, height: 1.92, depth: 0.42 },
      embedDepth: 0.26,
      protrusionDepth: 0.16,
      cutout: { width: 1.06, height: 1.66, offsetY: 0.10 },
      sockets: [],
      defaultColor: [0.46, 0.50, 0.44],
      roughness: 0.70,
      metalness: 0.04,
    },
    generate: () => generateShutteredLouverWindow(),
  },
  {
    manifest: {
      id: 'win_hist_loft_industrial',
      name: 'SoHo Cast-Iron Commercial Loft Multi-Pane Window',
      category: 'window',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'industrial_sash'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_loft_industrial',
        params: {},
      },
      bounds: { width: 1.65, height: 2.05, depth: 0.40 },
      embedDepth: 0.28,
      protrusionDepth: 0.12,
      cutout: { width: 1.44, height: 1.76, offsetY: 0.09 },
      sockets: [],
      defaultColor: [0.22, 0.24, 0.25],
      roughness: 0.44,
      metalness: 0.72,
    },
    generate: () => generateLoftIndustrialWindow(),
  },
  {
    manifest: {
      id: 'win_hist_brownstone_recessed',
      name: 'Deeply Chamfered Recessed Brownstone Window',
      category: 'window',
      tags: ['historical', '1900s', 'brownstone', 'italianate', 'masonry'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_brownstone_recessed',
        params: {},
      },
      bounds: { width: 1.36, height: 2.0, depth: 0.46 },
      embedDepth: 0.30,
      protrusionDepth: 0.16,
      cutout: { width: 1.06, height: 1.66, offsetY: 0.12 },
      sockets: [],
      defaultColor: [0.45, 0.33, 0.26],
      roughness: 0.86,
      metalness: 0.0,
    },
    generate: () => generateBrownstoneRecessedWindow(),
  },
];
