import {
  MeshBuilder,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../historicalParts.js';

// ============================================================================
// Shared Architectural Micro-Geometry Helpers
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

/** Point-in-triangle test for 2D ear clipping. */
function pointInTri2D(p: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  const c1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const c2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]);
  const c3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0]);
  return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
}

/** Triangulate a simple 2D polygon (handles concave S-curve and notched profiles). */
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
 * Extrude a closed 2D `[y, z]` cross-section along the X axis from `x0` to `x1` (`x1 > x0`).
 * Automatically normalizes profile winding so all side quads and ear-clipped end caps face outward.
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
 * Extrude a closed 2D `[x, y]` cross-section along the Z axis from `z0` to `z1` (`z1 > z0`).
 * Automatically normalizes winding so all side quads and end caps face outward.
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

/** Add a horizontal cylinder/frustum aligned with the X axis from `x0` to `x1` (`x1 > x0`). */
function addHorizontalCylinderX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  r0: number,
  r1 = r0,
  segments = 14,
  capEnds = true
): void {
  if (x1 <= x0 + 1e-6) return;
  const n = Math.max(3, segments);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const p00: Vec3 = [x0, cy + c1 * r0, cz + s1 * r0];
    const p10: Vec3 = [x1, cy + c1 * r1, cz + s1 * r1];
    const p11: Vec3 = [x1, cy + c0 * r1, cz + s0 * r1];
    const p01: Vec3 = [x0, cy + c0 * r0, cz + s0 * r0];
    b.addQuad(p00, p10, p11, p01);

    if (capEnds && r1 > 1e-6) {
      b.addFlatTri([x1, cy, cz], p11, p10);
    }
    if (capEnds && r0 > 1e-6) {
      b.addFlatTri([x0, cy, cz], p00, p01);
    }
  }
}

/** Add a horizontal cylinder/frustum aligned with the Z axis from `z0` to `z1` (`z1 > z0`). */
function addHorizontalCylinderZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  r0: number,
  r1 = r0,
  segments = 12,
  capEnds = true
): void {
  if (z1 <= z0 + 1e-6) return;
  const n = Math.max(3, segments);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const p00: Vec3 = [cx + c0 * r0, cy + s0 * r0, z0];
    const p10: Vec3 = [cx + c1 * r0, cy + s1 * r0, z0];
    const p11: Vec3 = [cx + c1 * r1, cy + s1 * r1, z1];
    const p01: Vec3 = [cx + c0 * r1, cy + s0 * r1, z1];
    b.addQuad(p00, p10, p11, p01);

    if (capEnds && r1 > 1e-6) {
      b.addFlatTri([cx, cy, z1], p01, p11);
    }
    if (capEnds && r0 > 1e-6) {
      b.addFlatTri([cx, cy, z0], p10, p00);
    }
  }
}

/**
 * Surface of revolution (lathe) around an X-parallel axis at `(cy, cz)`.
 * Profile is ordered along `+X` as `[radius, x]` pairs (for turned baluster volutes).
 */
function addHorizontalLatheX(
  b: MeshBuilder,
  cy: number,
  cz: number,
  profileRX: readonly Vec2[],
  segments = 12,
  capEnds = true
): void {
  if (profileRX.length < 2) return;
  const n = Math.max(3, segments);
  for (let p = 0; p < profileRX.length - 1; p++) {
    const [r0, x0] = profileRX[p];
    const [r1, x1] = profileRX[p + 1];
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);

      const v00: Vec3 = [x0, cy + c1 * r0, cz + s1 * r0];
      const v10: Vec3 = [x1, cy + c1 * r1, cz + s1 * r1];
      const v11: Vec3 = [x1, cy + c0 * r1, cz + s0 * r1];
      const v01: Vec3 = [x0, cy + c0 * r0, cz + s0 * r0];

      if (r0 > 1e-6 && r1 > 1e-6) {
        b.addQuad(v00, v10, v11, v01);
      } else if (r0 <= 1e-6 && r1 > 1e-6) {
        b.addFlatTri([x0, cy, cz], v10, v11);
      } else if (r0 > 1e-6 && r1 <= 1e-6) {
        b.addFlatTri(v00, [x1, cy, cz], v01);
      }
    }
  }
  if (capEnds) {
    const first = profileRX[0];
    const last = profileRX[profileRX.length - 1];
    if (first[0] > 1e-6) {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        b.addFlatTri(
          [first[1], cy, cz],
          [first[1], cy + Math.cos(a1) * first[0], cz + Math.sin(a1) * first[0]],
          [first[1], cy + Math.cos(a0) * first[0], cz + Math.sin(a0) * first[0]]
        );
      }
    }
    if (last[0] > 1e-6) {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        b.addFlatTri(
          [last[1], cy, cz],
          [last[1], cy + Math.cos(a0) * last[0], cz + Math.sin(a0) * last[0]],
          [last[1], cy + Math.cos(a1) * last[0], cz + Math.sin(a1) * last[0]]
        );
      }
    }
  }
}

/** Add a polygonal bar/strut connecting two 3D points `p0 -> p1`. */
function addStrut(
  b: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  radius: number,
  segments = 6,
  capEnds = true
): void {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6 || radius < 1e-6) return;

  const tx = dx / len;
  const ty = dy / len;
  const tz = dz / len;

  const refX = Math.abs(ty) < 0.9 ? 0 : 1;
  const refY = Math.abs(ty) < 0.9 ? 1 : 0;
  const refZ = 0;
  let ux = refY * tz - refZ * ty;
  let uy = refZ * tx - refX * tz;
  let uz = refX * ty - refY * tx;
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;

  const vx = ty * uz - tz * uy;
  const vy = tz * ux - tx * uz;
  const vz = tx * uy - ty * ux;

  const n = Math.max(3, segments);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const c0 = Math.cos(a0) * radius;
    const s0 = Math.sin(a0) * radius;
    const c1 = Math.cos(a1) * radius;
    const s1 = Math.sin(a1) * radius;

    const q00: Vec3 = [
      p0[0] + ux * c0 + vx * s0,
      p0[1] + uy * c0 + vy * s0,
      p0[2] + uz * c0 + vz * s0,
    ];
    const q10: Vec3 = [
      p0[0] + ux * c1 + vx * s1,
      p0[1] + uy * c1 + vy * s1,
      p0[2] + uz * c1 + vz * s1,
    ];
    const q11: Vec3 = [
      p1[0] + ux * c1 + vx * s1,
      p1[1] + uy * c1 + vy * s1,
      p1[2] + uz * c1 + vz * s1,
    ];
    const q01: Vec3 = [
      p1[0] + ux * c0 + vx * s0,
      p1[1] + uy * c0 + vy * s0,
      p1[2] + uz * c0 + vz * s0,
    ];
    b.addQuad(q00, q10, q11, q01);

    if (capEnds) {
      b.addFlatTri(p0, q10, q00);
      b.addFlatTri(p1, q01, q11);
    }
  }
}

/** Add a tapered rectangular frustum box from `y0` to `y1` (symmetric around `cx`). */
function addFrustumBoxY(
  b: MeshBuilder,
  cx: number,
  y0: number,
  y1: number,
  z0Min: number,
  z0Max: number,
  w0: number,
  z1Min: number,
  z1Max: number,
  w1: number
): void {
  if (y1 <= y0 + 1e-6) return;
  const hw0 = w0 * 0.5;
  const hw1 = w1 * 0.5;
  const bBL: Vec3 = [cx - hw0, y0, z0Max];
  const bBR: Vec3 = [cx + hw0, y0, z0Max];
  const bTR: Vec3 = [cx + hw0, y0, z0Min];
  const bTL: Vec3 = [cx - hw0, y0, z0Min];

  const tBL: Vec3 = [cx - hw1, y1, z1Max];
  const tBR: Vec3 = [cx + hw1, y1, z1Max];
  const tTR: Vec3 = [cx + hw1, y1, z1Min];
  const tTL: Vec3 = [cx - hw1, y1, z1Min];

  b.addQuad(bBL, bBR, tBR, tBL); // +Z front
  b.addQuad(bTR, bTL, tTL, tTR); // -Z back
  b.addQuad(bBR, bTR, tTR, tBR); // +X right
  b.addQuad(bTL, bBL, tBL, tTL); // -X left
  b.addQuad(tBL, tBR, tTR, tTL); // +Y top
  b.addQuad(bTL, bTR, bBR, bBL); // -Y bottom
}

/**
 * Add a front-chamfered (semi-octagonal) vertical prism from `y0` to `y1` spanning
 * `x: [-hw..+hw]` and `z: [zMin..zMax]`, with front corners chamfered by `chamfer`.
 */
function addChamferedFrontPrismY(
  b: MeshBuilder,
  y0: number,
  y1: number,
  hw: number,
  zMin: number,
  zMax: number,
  chamfer: number
): void {
  const c = Math.min(chamfer, hw * 0.65, (zMax - zMin) * 0.48);
  const ring: Vec2[] = [
    [-hw, zMin],
    [hw, zMin],
    [hw, zMax - c],
    [hw - c, zMax],
    [-(hw - c), zMax],
    [-hw, zMax - c],
  ];
  b.addPolygonSlab(ring, y0, y1, [], true, true);
}

/**
 * Sweep a rectangular ribbon along a 2D `[y, z]` polyline with width `x0..x1` and in-plane
 * thickness `halfThick` (used for pierced Victorian cast-iron scrolls & rings).
 */
function addRibbonAlongYZ(
  b: MeshBuilder,
  x0: number,
  x1: number,
  ptsYZ: readonly Vec2[],
  halfThick: number,
  closed = false
): void {
  const n = ptsYZ.length;
  if (n < 2 || x1 <= x0 + 1e-6) return;

  const normals: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = ptsYZ[(i - 1 + n) % n];
    const curr = ptsYZ[i];
    const next = ptsYZ[(i + 1) % n];
    let dy = 0;
    let dz = 0;
    if (!closed && i === 0) {
      dy = next[0] - curr[0];
      dz = next[1] - curr[1];
    } else if (!closed && i === n - 1) {
      dy = curr[0] - prev[0];
      dz = curr[1] - prev[1];
    } else {
      const dy1 = curr[0] - prev[0];
      const dz1 = curr[1] - prev[1];
      const l1 = Math.hypot(dy1, dz1) || 1;
      const dy2 = next[0] - curr[0];
      const dz2 = next[1] - curr[1];
      const l2 = Math.hypot(dy2, dz2) || 1;
      dy = dy1 / l1 + dy2 / l2;
      dz = dz1 / l1 + dz2 / l2;
    }
    const len = Math.hypot(dy, dz) || 1;
    // Perpendicular in YZ plane
    normals.push([-dz / len, dy / len]);
  }

  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const j = (i + 1) % n;
    const [yA, zA] = ptsYZ[i];
    const [yB, zB] = ptsYZ[j];
    const [nyA, nzA] = normals[i];
    const [nyB, nzB] = normals[j];

    const aOutY = yA + nyA * halfThick;
    const aOutZ = zA + nzA * halfThick;
    const aInY = yA - nyA * halfThick;
    const aInZ = zA - nzA * halfThick;

    const bOutY = yB + nyB * halfThick;
    const bOutZ = zB + nzB * halfThick;
    const bInY = yB - nyB * halfThick;
    const bInZ = zB - nzB * halfThick;

    const quadProfile: Vec2[] = [
      [aInY, aInZ],
      [aOutY, aOutZ],
      [bOutY, bOutZ],
      [bInY, bInZ],
    ];
    addExtrudedProfileX(b, x0, x1, quadProfile, true);
  }
}

/** Add an open pierced polygonal ring centered at `(cy, cz)` along X from `x0` to `x1`. */
function addPiercedRingX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  innerR: number,
  outerR: number,
  segments = 10
): void {
  const n = Math.max(6, segments);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const o0: Vec2 = [cy + c0 * outerR, cz + s0 * outerR];
    const o1: Vec2 = [cy + c1 * outerR, cz + s1 * outerR];
    const i1: Vec2 = [cy + c1 * innerR, cz + s1 * innerR];
    const i0: Vec2 = [cy + c0 * innerR, cz + s0 * innerR];

    // Outer face
    b.addQuad([x0, o1[0], o1[1]], [x1, o1[0], o1[1]], [x1, o0[0], o0[1]], [x0, o0[0], o0[1]]);
    // Inner face
    b.addQuad([x0, i0[0], i0[1]], [x1, i0[0], i0[1]], [x1, i1[0], i1[1]], [x0, i1[0], i1[1]]);
    // +X cap
    b.addQuad([x1, i0[0], i0[1]], [x1, o0[0], o0[1]], [x1, o1[0], o1[1]], [x1, i1[0], i1[1]]);
    // -X cap
    b.addQuad([x0, o0[0], o0[1]], [x0, i0[0], i0[1]], [x0, i1[0], i1[1]], [x0, o1[0], o1[1]]);
  }
}

// ============================================================================
// 1. Horizontal Acanthus Modillion Bracket (`cb_hist_modillion_acanthus`)
// ============================================================================

function generateModillionAcanthus(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.24 x 0.48 x 0.60, embed 0.04, protrusion 0.56
  // x: [-0.12..+0.12], y: [0.00..0.48], z: [-0.04..+0.56]

  // 1. Embedded wall mounting backplate
  b.addBeveledBox(0, 0.225, -0.01, 0.20, 0.39, 0.06, 0.006);

  // 2. Molded 3-tier classical abacus cap spanning full top width & projection
  b.addBox(-0.102, 0.402, -0.04, 0.102, 0.424, 0.528);
  b.addBeveledBox(0, 0.438, 0.252, 0.222, 0.028, 0.584, 0.006);
  b.addBeveledBox(0, 0.466, 0.26, 0.24, 0.028, 0.60, 0.006);

  // 3. Horizontal classical S-curve modillion body (extruded along X)
  const modProfile: Vec2[] = [
    [0.404, 0.015],
    [0.065, 0.015],
  ];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = 0.075 + t * 0.45;
    // Horizontal S-scroll belly: deep near wall, sweeping cleanly upward toward front nose
    const s = t * t * (3 - 2 * t);
    const y = 0.045 + s * 0.225 - Math.sin(t * Math.PI * 2) * 0.022;
    modProfile.push([y, z]);
  }
  modProfile.push([0.404, 0.535]);
  addExtrudedProfileX(b, -0.086, 0.086, modProfile, true);

  // Proud stepped cheek framing moldings flanking the modillion sides
  const cheekProfile: Vec2[] = [
    [0.396, 0.03],
    [0.095, 0.03],
  ];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const z = 0.095 + t * 0.41;
    const s = t * t * (3 - 2 * t);
    const y = 0.072 + s * 0.215 - Math.sin(t * Math.PI * 2) * 0.018;
    cheekProfile.push([y, z]);
  }
  cheekProfile.push([0.396, 0.51]);
  addExtrudedProfileX(b, -0.102, -0.085, cheekProfile, true);
  addExtrudedProfileX(b, 0.085, 0.102, cheekProfile, true);

  // 4. Twin turned classical volute rolls (rear large roll + forward nose roll)
  const rearVoluteProfile: Vec2[] = [
    [0.032, -0.118],
    [0.062, -0.110],
    [0.078, -0.098],
    [0.078, -0.074],
    [0.064, -0.038],
    [0.074, 0.0],
    [0.064, 0.038],
    [0.078, 0.074],
    [0.078, 0.098],
    [0.062, 0.110],
    [0.032, 0.118],
  ];
  addHorizontalLatheX(b, 0.122, 0.135, rearVoluteProfile, 10, true);

  const frontVoluteProfile: Vec2[] = [
    [0.022, -0.114],
    [0.044, -0.106],
    [0.058, -0.096],
    [0.058, -0.070],
    [0.048, -0.034],
    [0.055, 0.0],
    [0.048, 0.034],
    [0.058, 0.070],
    [0.058, 0.096],
    [0.044, 0.106],
    [0.022, 0.114],
  ];
  addHorizontalLatheX(b, 0.312, 0.482, frontVoluteProfile, 10, true);

  // 5. Stepped acanthus underside flutes (5 carved leaf ribs hugging the S-soffit)
  const fluteSpecs: Array<{ x: number; r: number; drop: number; tStart: number; tEnd: number }> = [
    { x: 0.0, r: 0.017, drop: 0.016, tStart: 0.04, tEnd: 0.92 },
    { x: -0.034, r: 0.013, drop: 0.011, tStart: 0.10, tEnd: 0.88 },
    { x: 0.034, r: 0.013, drop: 0.011, tStart: 0.10, tEnd: 0.88 },
    { x: -0.064, r: 0.010, drop: 0.007, tStart: 0.18, tEnd: 0.82 },
    { x: 0.064, r: 0.010, drop: 0.007, tStart: 0.18, tEnd: 0.82 },
  ];
  for (const fl of fluteSpecs) {
    const segs = 5;
    for (let i = 0; i < segs; i++) {
      const t0 = fl.tStart + (i / segs) * (fl.tEnd - fl.tStart);
      const t1 = fl.tStart + ((i + 1) / segs) * (fl.tEnd - fl.tStart);
      const z0 = 0.075 + t0 * 0.45;
      const z1 = 0.075 + t1 * 0.45;
      const s0 = t0 * t0 * (3 - 2 * t0);
      const s1 = t1 * t1 * (3 - 2 * t1);
      const y0 = 0.045 + s0 * 0.225 - Math.sin(t0 * Math.PI * 2) * 0.022 - fl.drop;
      const y1 = 0.045 + s1 * 0.225 - Math.sin(t1 * Math.PI * 2) * 0.022 - fl.drop;
      addStrut(b, [fl.x, y0, z0], [fl.x, y1, z1], fl.r, 4, true);
    }
  }

  // Carved bottom acanthus drop bud resting cleanly at y = 0.00
  b.addLathe(
    0,
    0.118,
    [
      [0.0, 0.0],
      [0.024, 0.016],
      [0.036, 0.038],
      [0.028, 0.056],
    ],
    10,
    true
  );

  return b.build();
}

// ============================================================================
// 2. Tall Deeply Carved Italianate Eaves Bracket (`cb_hist_italianate_deep`)
// ============================================================================

function generateItalianateDeep(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.20 x 0.72 x 0.52, embed 0.04, protrusion 0.48
  // x: [-0.10..+0.10], y: [0.00..0.72], z: [-0.04..+0.48]

  // 1. Tall embedded wall backplate
  b.addBeveledBox(0, 0.385, -0.01, 0.168, 0.53, 0.06, 0.006);

  // 2. Stepped Italianate crown abacus & bed molding
  b.addBox(-0.086, 0.635, -0.04, 0.086, 0.662, 0.452);
  b.addBeveledBox(0, 0.678, 0.215, 0.188, 0.030, 0.506, 0.006);
  b.addBeveledBox(0, 0.706, 0.22, 0.20, 0.028, 0.52, 0.006);

  // 3. Recessed central S-curve silhouette core (narrower X to create deep side panels!)
  const coreProfile: Vec2[] = [
    [0.64, 0.015],
    [0.135, 0.015],
    [0.135, 0.135],
    [0.19, 0.145],
    [0.24, 0.175],
    [0.28, 0.165],
    [0.34, 0.205],
    [0.40, 0.265],
    [0.44, 0.29],
    [0.49, 0.365],
    [0.54, 0.425],
    [0.59, 0.445],
    [0.64, 0.435],
  ];
  addExtrudedProfileX(b, -0.052, 0.052, coreProfile, true);

  // 4. Outer raised perimeter cheek frame ribs creating deep recessed side panels
  const outerSpine: Vec2[] = [
    [0.635, 0.018],
    [0.145, 0.018],
    [0.145, 0.055],
    [0.635, 0.055],
  ];
  const outerTopBar: Vec2[] = [
    [0.635, 0.05],
    [0.598, 0.05],
    [0.598, 0.425],
    [0.635, 0.425],
  ];
  const curveRibPts: Vec2[] = [
    [0.16, 0.118],
    [0.225, 0.145],
    [0.29, 0.158],
    [0.36, 0.205],
    [0.43, 0.275],
    [0.50, 0.362],
    [0.57, 0.415],
    [0.625, 0.412],
  ];
  for (const side of [-1, 1]) {
    const xIn = side > 0 ? 0.052 : -0.082;
    const xOut = side > 0 ? 0.082 : -0.052;
    addExtrudedProfileX(b, xIn, xOut, outerSpine, true);
    addExtrudedProfileX(b, xIn, xOut, outerTopBar, true);
    addRibbonAlongYZ(b, xIn, xOut, curveRibPts, 0.016, false);

    // Carved sunken panel teardrop/diamond boss inside each recessed side cheek
    const bossProfile: Vec2[] = [
      [0.49, 0.16],
      [0.43, 0.22],
      [0.31, 0.14],
      [0.37, 0.10],
    ];
    const bx0 = side > 0 ? 0.052 : -0.068;
    const bx1 = side > 0 ? 0.068 : -0.052;
    addExtrudedProfileX(b, bx0, bx1, bossProfile, true);
  }

  // 5. Stepped front fascia notches & twin eaves scroll drums
  b.addBeveledBox(0, 0.56, 0.412, 0.142, 0.095, 0.085, 0.008);
  addHorizontalCylinderX(b, -0.092, 0.092, 0.555, 0.395, 0.058, 0.058, 14, true);
  addHorizontalCylinderX(b, -0.099, 0.099, 0.555, 0.395, 0.032, 0.032, 12, true);

  addHorizontalCylinderX(b, -0.086, 0.086, 0.215, 0.145, 0.042, 0.042, 12, true);
  addHorizontalCylinderX(b, -0.094, 0.094, 0.215, 0.145, 0.022, 0.022, 10, true);

  // Carved front stepped molding cleats along the Italianate S-curve face
  b.addBeveledBox(0, 0.43, 0.31, 0.082, 0.045, 0.046, 0.006);
  b.addBeveledBox(0, 0.33, 0.215, 0.076, 0.042, 0.044, 0.006);

  // 6. Molded pendant base block & lathed acorn drop finial (y: 0.00..0.145)
  b.addBeveledBox(0, 0.148, 0.088, 0.136, 0.032, 0.136, 0.006);
  b.addLathe(
    0,
    0.088,
    [
      [0.0, 0.0],
      [0.015, 0.014],
      [0.036, 0.042],
      [0.044, 0.072],
      [0.038, 0.095],
      [0.048, 0.104],
      [0.048, 0.118],
      [0.034, 0.128],
      [0.042, 0.136],
    ],
    14,
    true
  );

  return b.build();
}

// ============================================================================
// 3. Heavy Richardsonian Romanesque Stepped Corbel (`cb_hist_romanesque_corbel`)
// ============================================================================

function generateRomanesqueCorbel(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.28 x 0.56 x 0.46, embed 0.04, protrusion 0.42
  // x: [-0.14..+0.14], y: [0.00..0.56], z: [-0.04..+0.42]

  // 1. Massive masonry embed tail
  b.addBox(-0.112, 0.02, -0.04, 0.112, 0.54, 0.04);

  // 2. Course 1 (Bottom machicolation course, y: 0.00..0.185, z: -0.04..0.215)
  // Deep 45-degree chamfered lower soffit with arched underside notch carved into front!
  const lowerSideProfile: Vec2[] = [
    [0.182, -0.04],
    [0.0, -0.04],
    [0.0, 0.085],
    [0.075, 0.18],
    [0.145, 0.21],
    [0.182, 0.21],
  ];
  // Left & right haunches flanking the recessed Romanesque semicircular underside arch
  addExtrudedProfileX(b, -0.108, -0.058, lowerSideProfile, true);
  addExtrudedProfileX(b, 0.058, 0.108, lowerSideProfile, true);

  // Recessed central arched underside vault notch (spandrel above semicircular arch cut)
  const archProfileXY: Vec2[] = [
    [-0.062, 0.182],
    [0.062, 0.182],
    [0.062, 0.055],
  ];
  const archSegs = 8;
  for (let i = 0; i <= archSegs; i++) {
    const ang = (i / archSegs) * Math.PI;
    const ax = Math.cos(ang) * 0.058;
    const ay = 0.078 + Math.sin(ang) * 0.058;
    archProfileXY.push([ax, ay]);
  }
  archProfileXY.push([-0.062, 0.055]);
  addExtrudedProfileZ(b, 0.02, 0.202, archProfileXY, true);
  // Solid masonry backing behind the arched notch
  b.addBox(-0.062, 0.0, -0.04, 0.062, 0.182, 0.065);

  // 3. Recessed shadow mortar reveal + Course 2 (Middle stepped block, y: 0.182..0.362)
  b.addBox(-0.104, 0.182, -0.04, 0.104, 0.198, 0.205);
  // Bold chamfered underside corbel transition into course 2
  addFrustumBoxY(b, 0, 0.198, 0.252, -0.04, 0.21, 0.218, -0.04, 0.308, 0.244);
  b.addBeveledBox(0, 0.305, 0.136, 0.244, 0.112, 0.352, 0.011);
  // Romanesque roll billet molding tucked under course 2 lip
  addHorizontalCylinderX(b, -0.106, 0.106, 0.208, 0.228, 0.022, 0.022, 10, true);

  // 4. Recessed mortar joint + Course 3 (Upper heavy machicolation head, y: 0.360..0.498)
  b.addBox(-0.118, 0.360, -0.04, 0.118, 0.376, 0.298);
  addFrustumBoxY(b, 0, 0.376, 0.422, -0.04, 0.305, 0.248, -0.04, 0.386, 0.268);
  b.addBeveledBox(0, 0.458, 0.175, 0.268, 0.078, 0.430, 0.011);

  // Twin mini Romanesque arched billet corbel blocks under Course 3 nose
  for (const bx of [-0.068, 0.068]) {
    b.addBeveledBox(bx, 0.398, 0.348, 0.068, 0.046, 0.062, 0.007);
  }
  // Center carved Romanesque circular rosette boss on the middle course front face
  addHorizontalCylinderZ(b, 0, 0.305, 0.308, 0.326, 0.036, 0.030, 10, true);
  addHorizontalCylinderZ(b, 0, 0.305, 0.324, 0.336, 0.018, 0.012, 8, true);

  // 5. Heavy cornice bearing cap course (y: 0.495..0.560, full width 0.28 & depth 0.46)
  b.addBeveledBox(0, 0.528, 0.19, 0.28, 0.064, 0.46, 0.010);

  return b.build();
}

// ============================================================================
// 4. Pierced Victorian Cast-Iron S-Scroll Bracket (`cb_hist_cast_iron_scroll`)
// ============================================================================

function generateCastIronScroll(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.18 x 0.60 x 0.56, embed 0.04, protrusion 0.52
  // x: [-0.09..+0.09], y: [0.00..0.60], z: [-0.04..+0.52]

  // 1. Vertical riveted mounting flange plate (z: -0.04..0.022)
  b.addBeveledBox(0, 0.30, -0.01, 0.18, 0.60, 0.06, 0.006);
  // Central vertical stiffening web on mounting plate
  b.addBox(-0.024, 0.02, 0.018, 0.024, 0.57, 0.048);

  // 6 domed iron rivets along left & right mounting ears
  for (const ry of [0.08, 0.30, 0.50]) {
    for (const rx of [-0.066, 0.066]) {
      addHorizontalCylinderZ(b, rx, ry, 0.018, 0.032, 0.013, 0.009, 6, true);
    }
  }

  // 2. Top horizontal cast-iron T-flange arm (y: 0.556..0.60, z: -0.04..0.52)
  b.addBeveledBox(0, 0.582, 0.24, 0.18, 0.036, 0.56, 0.005);
  // Underside central T-rib web
  b.addBox(-0.022, 0.532, 0.02, 0.022, 0.568, 0.495);
  // Top flange rivets
  for (const rz of [0.16, 0.32, 0.46]) {
    for (const rx of [-0.064, 0.064]) {
      b.addCylinder(rx, rz, 0.552, 0.566, 0.011, 0.008, 6, true, true);
    }
  }

  // 3. Pierced main S-scroll cast-iron structural strap (central web + proud outer flanges)
  const mainScrollPts: Vec2[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const y = 0.048 + t * 0.495;
    const s = t * t * (3 - 2 * t);
    const z = 0.035 + s * 0.445 + Math.sin(t * Math.PI * 2) * 0.028;
    mainScrollPts.push([y, z]);
  }
  // Web of the S-scroll
  addRibbonAlongYZ(b, -0.020, 0.020, mainScrollPts, 0.016, false);
  // Proud outer cast-iron lip rails along both sides of the S-scroll
  addRibbonAlongYZ(b, -0.044, 0.044, mainScrollPts, 0.008, false);

  // 4. Upper-front nose volute curl & lower-foot scroll curl
  addPiercedRingX(b, -0.046, 0.046, 0.492, 0.462, 0.022, 0.046, 8);
  addHorizontalCylinderX(b, -0.056, 0.056, 0.492, 0.462, 0.018, 0.018, 8, true);

  addPiercedRingX(b, -0.046, 0.046, 0.068, 0.068, 0.018, 0.040, 8);
  addHorizontalCylinderX(b, -0.054, 0.054, 0.068, 0.068, 0.014, 0.014, 8, true);

  // 5. Pierced circular rosette boss cutouts nested in the open cast-iron spandrel!
  // Upper large rosette cutout ring at (y = 0.428, z = 0.225)
  addPiercedRingX(b, -0.032, 0.032, 0.428, 0.225, 0.066, 0.092, 10);
  // Raised decorative collar beads on both sides of the rosette ring
  addPiercedRingX(b, -0.044, -0.031, 0.428, 0.225, 0.072, 0.088, 10);
  addPiercedRingX(b, 0.031, 0.044, 0.428, 0.225, 0.072, 0.088, 10);
  // 4 radial cast-iron quatrefoil rosette spokes + central boss inside the large ring
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const p0: Vec3 = [0, 0.428 + Math.cos(a) * 0.022, 0.225 + Math.sin(a) * 0.022];
    const p1: Vec3 = [0, 0.428 + Math.cos(a) * 0.074, 0.225 + Math.sin(a) * 0.074];
    addStrut(b, p0, p1, 0.012, 4, true);
  }
  addHorizontalCylinderX(b, -0.048, 0.048, 0.428, 0.225, 0.026, 0.026, 8, true);

  // Lower secondary pierced ring at (y = 0.245, z = 0.118)
  addPiercedRingX(b, -0.030, 0.030, 0.245, 0.118, 0.038, 0.060, 8);
  addHorizontalCylinderX(b, -0.042, 0.042, 0.245, 0.118, 0.018, 0.018, 8, true);

  // Secondary top-rear spandrel scroll C-brace connecting wall plate to large rosette
  const bracePts: Vec2[] = [
    [0.535, 0.04],
    [0.505, 0.095],
    [0.455, 0.135],
    [0.375, 0.135],
    [0.335, 0.075],
    [0.325, 0.03],
  ];
  addRibbonAlongYZ(b, -0.022, 0.022, bracePts, 0.011, false);

  return b.build();
}

// ============================================================================
// 5. Fluted Vertical Beaux-Arts Console (`cb_hist_beaux_arts_console`)
// ============================================================================

function generateBeauxArtsConsole(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.24 x 0.66 x 0.54, embed 0.04, protrusion 0.50
  // x: [-0.12..+0.12], y: [0.00..0.66], z: [-0.04..+0.50]

  // 1. Embedded wall anchor plate
  b.addBeveledBox(0, 0.315, -0.01, 0.198, 0.53, 0.06, 0.006);

  // 2. Molded classical Beaux-Arts entablature abacus cap (y: 0.576..0.660)
  b.addBox(-0.104, 0.576, -0.04, 0.104, 0.60, 0.468);
  b.addBeveledBox(0, 0.616, 0.222, 0.224, 0.032, 0.524, 0.006);
  b.addBeveledBox(0, 0.646, 0.23, 0.24, 0.028, 0.54, 0.006);

  // 3. Classical guttae regula bar & 5 crisp guttae drops under the front abacus lip
  b.addBox(-0.095, 0.560, 0.415, 0.095, 0.578, 0.482);
  for (let i = -2; i <= 2; i++) {
    b.addCylinder(i * 0.038, 0.454, 0.534, 0.562, 0.013, 0.009, 6, true, true);
  }

  // 4. Vertical Beaux-Arts console core body (extruded along X)
  const consoleProfile: Vec2[] = [
    [0.578, 0.015],
    [0.052, 0.015],
  ];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = 0.052 + t * 0.515;
    const s = t * t * (3 - 2 * t);
    const z = 0.105 + s * 0.345 + Math.sin(t * Math.PI * 2) * 0.024;
    consoleProfile.push([y, z]);
  }
  consoleProfile.push([0.578, 0.455]);
  addExtrudedProfileX(b, -0.086, 0.086, consoleProfile, true);

  // 5. Twin turned baluster volutes via `addHorizontalLatheX`
  const upperVolute: Vec2[] = [
    [0.028, -0.118],
    [0.058, -0.108],
    [0.072, -0.094],
    [0.072, -0.072],
    [0.056, -0.038],
    [0.068, 0.0],
    [0.056, 0.038],
    [0.072, 0.072],
    [0.072, 0.094],
    [0.058, 0.108],
    [0.028, 0.118],
  ];
  addHorizontalLatheX(b, 0.492, 0.405, upperVolute, 10, true);

  const lowerVolute: Vec2[] = [
    [0.018, -0.108],
    [0.038, -0.100],
    [0.050, -0.088],
    [0.050, -0.064],
    [0.038, -0.032],
    [0.046, 0.0],
    [0.038, 0.032],
    [0.050, 0.064],
    [0.050, 0.088],
    [0.038, 0.100],
    [0.018, 0.108],
  ];
  addHorizontalLatheX(b, 0.102, 0.138, lowerVolute, 10, true);

  // 6. Fluted vertical front reeds (4 outer flutes framing the carved central bellflower rib)
  for (const fx of [-0.072, -0.044, 0.044, 0.072]) {
    const segs = 4;
    for (let i = 0; i < segs; i++) {
      const t0 = 0.12 + (i / segs) * 0.72;
      const t1 = 0.12 + ((i + 1) / segs) * 0.72;
      const y0 = 0.052 + t0 * 0.515;
      const y1 = 0.052 + t1 * 0.515;
      const s0 = t0 * t0 * (3 - 2 * t0);
      const s1 = t1 * t1 * (3 - 2 * t1);
      const z0 = 0.105 + s0 * 0.345 + Math.sin(t0 * Math.PI * 2) * 0.024 + 0.008;
      const z1 = 0.105 + s1 * 0.345 + Math.sin(t1 * Math.PI * 2) * 0.024 + 0.008;
      addStrut(b, [fx, y0, z0], [fx, y1, z1], 0.009, 4, true);
    }
  }

  // 7. Carved proud central front garland rib (4 graduated Beaux-Arts bellflower nodes)
  for (let i = 0; i < 4; i++) {
    const t = 0.22 + i * 0.18;
    const y = 0.052 + t * 0.515;
    const s = t * t * (3 - 2 * t);
    const z = 0.105 + s * 0.345 + Math.sin(t * Math.PI * 2) * 0.024 + 0.016;
    const w = 0.036 + i * 0.006;
    const h = 0.054 + i * 0.006;
    b.addBeveledBox(0, y, z, w, h, 0.028, 0.007);
  }

  // 8. Lower console plinth bar with 3 classical guttae pendant drops touching y = 0.00
  b.addBeveledBox(0, 0.046, 0.088, 0.168, 0.028, 0.132, 0.005);
  for (const gx of [-0.052, 0.0, 0.052]) {
    b.addCylinder(gx, 0.095, 0.0, 0.034, 0.016, 0.011, 6, true, true);
  }

  return b.build();
}

// ============================================================================
// 6. 1920s Art Deco Stepped Terracotta Fin (`cb_hist_art_deco_fin`)
// ============================================================================

function generateArtDecoFin(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.22 x 0.58 x 0.48, embed 0.04, protrusion 0.44
  // x: [-0.11..+0.11], y: [0.00..0.58], z: [-0.04..+0.44]

  // 1. Embedded wall mounting backplate
  b.addBox(-0.098, 0.06, -0.04, 0.098, 0.58, 0.022);

  // 2. Stepped geometric ziggurat cornice crown (y: 0.505..0.580)
  addChamferedFrontPrismY(b, 0.505, 0.542, 0.102, -0.04, 0.422, 0.024);
  addChamferedFrontPrismY(b, 0.542, 0.580, 0.110, -0.04, 0.440, 0.026);

  // 3. Geometric ziggurat taper body: 5 bold ascending stepped setbacks with chamfered Deco corners
  const tiers: Array<{ y0: number; y1: number; hw: number; zMax: number; ch: number }> = [
    { y0: 0.00, y1: 0.105, hw: 0.046, zMax: 0.145, ch: 0.016 },
    { y0: 0.105, y1: 0.215, hw: 0.064, zMax: 0.225, ch: 0.020 },
    { y0: 0.215, y1: 0.325, hw: 0.080, zMax: 0.305, ch: 0.024 },
    { y0: 0.325, y1: 0.425, hw: 0.094, zMax: 0.372, ch: 0.026 },
    { y0: 0.425, y1: 0.508, hw: 0.102, zMax: 0.412, ch: 0.026 },
  ];
  for (const t of tiers) {
    addChamferedFrontPrismY(b, t.y0, t.y1, t.hw, 0.015, t.zMax, t.ch);
  }

  // Crisp 45-degree stepped Deco chevron bevel brackets transitioning between ziggurat tiers
  addFrustumBoxY(b, 0, 0.095, 0.120, 0.02, 0.140, 0.072, 0.02, 0.215, 0.108);
  addFrustumBoxY(b, 0, 0.205, 0.230, 0.02, 0.220, 0.108, 0.02, 0.295, 0.142);
  addFrustumBoxY(b, 0, 0.315, 0.340, 0.02, 0.300, 0.142, 0.02, 0.362, 0.170);

  // 4. Vertical Art Deco speed-line ribs (bold center keel fin + paired flanking speed flutes)
  // Center vertical knife-edge speed-line prow stepping down the front
  const centerKeel: Vec2[] = [
    [0.545, 0.405],
    [0.545, 0.438],
    [0.425, 0.432],
    [0.425, 0.392],
    [0.325, 0.388],
    [0.325, 0.325],
    [0.215, 0.320],
    [0.215, 0.244],
    [0.105, 0.238],
    [0.105, 0.165],
    [0.012, 0.155],
    [0.012, 0.115],
  ];
  addExtrudedProfileX(b, -0.013, 0.013, centerKeel, true);

  // Flanking inner speed-line ribs on left & right of center keel
  const sideFlute: Vec2[] = [
    [0.525, 0.365],
    [0.525, 0.404],
    [0.340, 0.398],
    [0.340, 0.315],
    [0.220, 0.308],
    [0.220, 0.225],
    [0.125, 0.218],
    [0.125, 0.175],
  ];
  addExtrudedProfileX(b, -0.044, -0.026, sideFlute, true);
  addExtrudedProfileX(b, 0.026, 0.044, sideFlute, true);

  // 5. Geometric Deco side speed-line bars & stepped sunburst chevron strips on cheeks
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? 0.092 : -0.108;
    const x1 = side > 0 ? 0.108 : -0.092;
    b.addBox(x0, 0.355, 0.055, x1, 0.505, 0.112);
    b.addBox(x0, 0.395, 0.145, x1, 0.505, 0.205);
    b.addBox(x0, 0.435, 0.238, x1, 0.505, 0.300);

    // Lower cheek stepped accent bars
    const lx0 = side > 0 ? 0.078 : -0.092;
    const lx1 = side > 0 ? 0.092 : -0.078;
    b.addBox(lx0, 0.235, 0.065, lx1, 0.335, 0.125);
    b.addBox(lx0, 0.270, 0.155, lx1, 0.335, 0.215);
  }

  return b.build();
}

// ============================================================================
// 7. Paired Twin Modillion & Dentil Block (`cb_hist_paired_dentil`)
// ============================================================================

function generatePairedDentil(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.38 x 0.44 x 0.48, embed 0.04, protrusion 0.44
  // x: [-0.19..+0.19], y: [0.00..0.44], z: [-0.04..+0.44]

  // 1. Wide shared molded wall backplate (x: -0.19..+0.19, z: -0.04..0.04)
  b.addBox(-0.19, 0.025, -0.04, 0.19, 0.385, 0.036);
  // Lower bed molding bar spanning full width at y = 0.00..0.038
  b.addBeveledBox(0, 0.019, 0.015, 0.38, 0.038, 0.11, 0.006);
  // Mid frieze band molding between brackets
  b.addBeveledBox(0, 0.215, 0.056, 0.165, 0.028, 0.058, 0.005);

  // 2. Wide shared molded top cornice abacus soffit plate (y: 0.372..0.440)
  b.addBeveledBox(0, 0.390, 0.195, 0.368, 0.032, 0.466, 0.006);
  b.addBeveledBox(0, 0.422, 0.20, 0.38, 0.036, 0.48, 0.006);

  // Recessed coffer framing moldings on the underside between the twin brackets
  b.addBox(-0.072, 0.354, 0.18, 0.072, 0.376, 0.21);
  b.addBox(-0.072, 0.354, 0.37, 0.072, 0.376, 0.40);
  // Central coffer ceiling rosette button
  b.addCylinder(0, 0.29, 0.352, 0.374, 0.034, 0.042, 10, true, true);

  // 3. Paired twin classical modillion brackets centered at x = -0.125 and x = +0.125
  const twinProfile: Vec2[] = [
    [0.374, 0.03],
    [0.048, 0.03],
  ];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const z = 0.075 + t * 0.335;
    const s = t * t * (3 - 2 * t);
    const y = 0.048 + s * 0.195 - Math.sin(t * Math.PI * 2) * 0.018;
    twinProfile.push([y, z]);
  }
  twinProfile.push([0.374, 0.42]);

  for (const cx of [-0.124, 0.124]) {
    // Modillion body
    addExtrudedProfileX(b, cx - 0.046, cx + 0.046, twinProfile, true);
    // Proud cheek moldings
    b.addBeveledBox(cx, 0.352, 0.228, 0.114, 0.042, 0.392, 0.005);

    // Rear lower volute roll
    addHorizontalCylinderX(b, cx - 0.058, cx + 0.058, 0.108, 0.112, 0.050, 0.050, 12, true);
    addHorizontalCylinderX(b, cx - 0.064, cx + 0.064, 0.108, 0.112, 0.026, 0.026, 10, true);

    // Front upper volute roll
    addHorizontalCylinderX(b, cx - 0.056, cx + 0.056, 0.294, 0.382, 0.046, 0.046, 12, true);
    addHorizontalCylinderX(b, cx - 0.062, cx + 0.062, 0.294, 0.382, 0.024, 0.024, 10, true);

    // Underside spine bead rib
    addStrut(b, [cx, 0.055, 0.145], [cx, 0.150, 0.245], 0.012, 5, true);
    addStrut(b, [cx, 0.150, 0.245], [cx, 0.242, 0.355], 0.012, 5, true);
  }

  // 4. Intermediate classical dentil teeth row between the twin brackets (x: -0.064..+0.064)
  // Upper dentil backing frieze strip
  b.addBox(-0.076, 0.245, 0.032, 0.076, 0.372, 0.088);
  // 3 crisp beveled dentil teeth with deep shadow intervals
  for (const dx of [-0.044, 0.0, 0.044]) {
    b.addBeveledBox(dx, 0.304, 0.118, 0.026, 0.106, 0.072, 0.004);
  }
  // Intermediate miniature rosette medallion on lower backplate between twin brackets
  addHorizontalCylinderZ(b, 0, 0.122, 0.034, 0.058, 0.036, 0.032, 10, true);
  addHorizontalCylinderZ(b, 0, 0.122, 0.056, 0.068, 0.018, 0.012, 8, true);

  return b.build();
}

// ============================================================================
// 8. Pointed Gothic Revival Quatrefoil Stone Corbel (`cb_hist_gothic_quatrefoil`)
// ============================================================================

function generateGothicQuatrefoil(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.24 x 0.62 x 0.48, embed 0.04, protrusion 0.44
  // x: [-0.12..+0.12], y: [0.00..0.62], z: [-0.04..+0.44]

  // 1. Embedded masonry back tail
  b.addBox(-0.098, 0.10, -0.04, 0.098, 0.56, 0.025);

  // 2. Semi-octagonal molded Gothic abacus capital (y: 0.535..0.620)
  addChamferedFrontPrismY(b, 0.535, 0.562, 0.102, -0.04, 0.405, 0.034);
  addChamferedFrontPrismY(b, 0.562, 0.588, 0.112, -0.04, 0.425, 0.038);
  addChamferedFrontPrismY(b, 0.588, 0.620, 0.120, -0.04, 0.440, 0.042);

  // 3. Upper recessed geometric tracery block (y: 0.285..0.535)
  // Recessed inner stone core
  addChamferedFrontPrismY(b, 0.285, 0.535, 0.088, 0.015, 0.365, 0.024);

  // Raised chamfered perimeter framing stiles around front recessed tracery panel
  b.addBox(-0.096, 0.285, 0.362, 0.096, 0.312, 0.406); // bottom sill
  b.addBox(-0.096, 0.506, 0.362, 0.096, 0.535, 0.406); // top rail
  b.addBox(-0.096, 0.310, 0.362, -0.068, 0.508, 0.406); // left stile
  b.addBox(0.068, 0.310, 0.362, 0.096, 0.508, 0.406); // right stile

  // Carved Gothic quatrefoil tracery relief inside the front recessed panel (z: 0.364..0.398)
  const qCy = 0.409;
  const lobeDist = 0.038;
  const lobeR = 0.028;
  const lobeOffsets: Vec2[] = [
    [0, lobeDist],
    [0, -lobeDist],
    [lobeDist, 0],
    [-lobeDist, 0],
  ];
  for (const [lx, ly] of lobeOffsets) {
    addHorizontalCylinderZ(b, lx, qCy + ly, 0.362, 0.392, lobeR, lobeR * 0.88, 8, true);
  }
  // Central diamond cusp boss unifying the 4 quatrefoil lobes
  b.addBeveledBox(0, qCy, 0.386, 0.044, 0.044, 0.028, 0.008);
  // Pointed Gothic hood arch over the top of the front quatrefoil
  addStrut(b, [-0.068, 0.455, 0.396], [0.0, 0.505, 0.396], 0.011, 5, true);
  addStrut(b, [0.068, 0.455, 0.396], [0.0, 0.505, 0.396], 0.011, 5, true);

  // Recessed side tracery panel frames & pointed lancet tracery bars on both cheeks
  for (const side of [-1, 1]) {
    const xIn = side > 0 ? 0.088 : -0.106;
    const xOut = side > 0 ? 0.106 : -0.088;
    b.addBox(xIn, 0.285, 0.04, xOut, 0.310, 0.362);
    b.addBox(xIn, 0.508, 0.04, xOut, 0.535, 0.362);
    b.addBox(xIn, 0.310, 0.04, xOut, 0.508, 0.068);
    b.addBox(xIn, 0.310, 0.330, xOut, 0.508, 0.362);
    // Pointed lancet tracery mullion & arch inside each side cheek
    const mx = side > 0 ? 0.095 : -0.095;
    addStrut(b, [mx, 0.312, 0.20], [mx, 0.455, 0.20], 0.010, 5, true);
    addStrut(b, [mx, 0.435, 0.075], [mx, 0.502, 0.20], 0.010, 5, true);
    addStrut(b, [mx, 0.435, 0.325], [mx, 0.502, 0.20], 0.010, 5, true);
  }

  // 4. Stepped chamfered Gothic lower tapering corbel tiers descending to pointed finial tip
  // Molded Gothic drip band below tracery block
  addChamferedFrontPrismY(b, 0.258, 0.286, 0.104, -0.02, 0.395, 0.036);
  // Faceted tapering lower tiers
  addFrustumBoxY(b, 0, 0.175, 0.258, 0.0, 0.255, 0.148, -0.01, 0.365, 0.188);
  addChamferedFrontPrismY(b, 0.152, 0.178, 0.082, 0.0, 0.278, 0.028);
  addFrustumBoxY(b, 0, 0.078, 0.152, 0.0, 0.155, 0.096, 0.0, 0.248, 0.146);
  // Pointed Gothic keel nose rib running down the front facets
  addStrut(b, [0, 0.045, 0.135], [0, 0.275, 0.388], 0.018, 4, true);

  // Pointed Gothic pendant drop finial touching y = 0.00
  b.addLathe(
    0,
    0.092,
    [
      [0.0, 0.0],
      [0.026, 0.032],
      [0.048, 0.068],
      [0.042, 0.084],
    ],
    8,
    true
  );

  return b.build();
}

// ============================================================================
// 9. Sullivan-Inspired Chicago Terracotta Console (`cb_hist_chicago_terracotta`)
// ============================================================================

function generateChicagoTerracotta(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.26 x 0.54 x 0.54, embed 0.04, protrusion 0.50
  // x: [-0.13..+0.13], y: [0.00..0.54], z: [-0.04..+0.50]

  // 1. Embedded terracotta anchor block
  b.addBeveledBox(0, 0.255, -0.01, 0.224, 0.45, 0.06, 0.006);

  // 2. Crisp triple-stepped Sullivan geometric abacus crown (y: 0.458..0.540)
  addChamferedFrontPrismY(b, 0.458, 0.484, 0.114, -0.04, 0.465, 0.022);
  addChamferedFrontPrismY(b, 0.484, 0.512, 0.122, -0.04, 0.484, 0.024);
  addChamferedFrontPrismY(b, 0.512, 0.540, 0.130, -0.04, 0.500, 0.026);

  // 3. Geometric stepped console core body with crisp Sullivanesque swoop
  const coreProfile: Vec2[] = [
    [0.460, 0.015],
    [0.032, 0.015],
    [0.032, 0.115],
    [0.095, 0.155],
    [0.165, 0.225],
    [0.245, 0.305],
    [0.330, 0.388],
    [0.405, 0.448],
    [0.460, 0.458],
  ];
  addExtrudedProfileX(b, -0.096, 0.096, coreProfile, true);

  // Crisp stepped cheek bevel frames on left and right
  const cheekStepProfile: Vec2[] = [
    [0.454, 0.035],
    [0.075, 0.035],
    [0.075, 0.125],
    [0.180, 0.220],
    [0.300, 0.335],
    [0.415, 0.422],
    [0.454, 0.428],
  ];
  addExtrudedProfileX(b, -0.112, -0.095, cheekStepProfile, true);
  addExtrudedProfileX(b, 0.095, 0.112, cheekStepProfile, true);

  // 4. Sullivan radiating foliate fan ribs on BOTH side cheeks
  const hubY = 0.355;
  const hubZ = 0.135;
  // Side hub medallions
  addHorizontalCylinderX(b, -0.124, 0.124, hubY, hubZ, 0.044, 0.044, 10, true);
  addHorizontalCylinderX(b, -0.129, 0.129, hubY, hubZ, 0.022, 0.022, 8, true);

  // 6 radiating geometric fan rays per side cheek fanning cleanly toward the sloped front
  const rayAngles = [-1.45, -1.12, -0.78, -0.45, -0.12, 0.20];
  const rayLengths = [0.22, 0.21, 0.20, 0.22, 0.24, 0.24];
  for (const side of [-1, 1]) {
    const rx = side * 0.114;
    for (let i = 0; i < rayAngles.length; i++) {
      const a = rayAngles[i];
      const len = rayLengths[i];
      const p0: Vec3 = [rx, hubY + Math.sin(a) * 0.038, hubZ + Math.cos(a) * 0.038];
      const p1: Vec3 = [rx, hubY + Math.sin(a) * len, hubZ + Math.cos(a) * len];
      addStrut(b, p0, p1, 0.0085, 5, true);
    }
  }

  // 5. Front Sullivan geometric palmette fan (5 radiating ribs rising from bottom seed-pod hub!)
  // Bottom geometric plinth touching y = 0.00
  addChamferedFrontPrismY(b, 0.0, 0.038, 0.088, 0.0, 0.155, 0.024);
  // Faceted hexagonal seed-pod hub at lower front base
  addHorizontalCylinderZ(b, 0, 0.082, 0.115, 0.165, 0.046, 0.036, 6, true);
  addHorizontalCylinderZ(b, 0, 0.082, 0.162, 0.180, 0.022, 0.015, 6, true);

  // 5 radiating front fan ribs sweeping upward and outward to the cornice nose
  const frontFanX = [-0.072, -0.036, 0.0, 0.036, 0.072];
  for (const fx of frontFanX) {
    const isCenter = fx === 0;
    const rad = isCenter ? 0.015 : 0.011;
    const pStart: Vec3 = [fx * 0.35, 0.105, 0.165];
    const pMid: Vec3 = [fx * 0.78, 0.275, 0.335 + (isCenter ? 0.014 : 0.005)];
    const pTop: Vec3 = [fx, 0.435, 0.468 + (isCenter ? 0.012 : 0.004)];
    addStrut(b, pStart, pMid, rad, 5, true);
    addStrut(b, pMid, pTop, rad, 5, true);
    // Crisp terracotta terminal bead bud at top of each fan rib
    b.addBeveledBox(fx, 0.442, 0.468, 0.024, 0.024, 0.024, 0.005);
  }

  return b.build();
}

// ============================================================================
// 10. Classical Parapet Stone Urn Finial (`cb_hist_parapet_urn`)
// ============================================================================

function generateParapetUrn(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.42 x 0.92 x 0.42, embed 0.02, protrusion 0.40
  // x: [-0.21..+0.21], y: [0.00..0.92], z: [-0.02..+0.40] => center cz = 0.19
  const cz = 0.19;

  // 1. Stepped square classical stone pedestal (y: 0.00..0.28)
  // Grounded base plinth slab (0.42 x 0.056 x 0.42)
  b.addBeveledBox(0, 0.028, cz, 0.42, 0.056, 0.42, 0.007);
  // Base torus/cyma transition step
  b.addBeveledBox(0, 0.074, cz, 0.356, 0.036, 0.356, 0.007);
  // Square pedestal die shaft
  b.addBox(-0.145, 0.092, cz - 0.145, 0.145, 0.222, cz + 0.145);
  // Raised decorative recessed-look classical panel tablets on all 4 pedestal faces
  b.addBox(-0.096, 0.114, cz + 0.145, 0.096, 0.200, cz + 0.158); // +Z
  b.addBox(-0.096, 0.114, cz - 0.158, 0.096, 0.200, cz - 0.145); // -Z
  b.addBox(0.145, 0.114, cz - 0.096, 0.158, 0.200, cz + 0.096); // +X
  b.addBox(-0.158, 0.114, cz - 0.096, -0.145, 0.200, cz + 0.096); // -X
  // Pedestal cornice necking & cap (y: 0.222..0.280)
  b.addBox(-0.165, 0.222, cz - 0.165, 0.165, 0.244, cz + 0.165);
  b.addBeveledBox(0, 0.262, cz, 0.38, 0.036, 0.38, 0.007);

  // 2. Crisp lathed classical stone vase/urn body (y: 0.280..0.775, 16 radial segments)
  const urnProfile: Vec2[] = [
    [0.132, 0.280], // molded circular plinth base
    [0.128, 0.298],
    [0.096, 0.312], // scotia foot
    [0.060, 0.342], // narrow turned stem waist
    [0.082, 0.365], // stem bead collar
    [0.066, 0.382],
    [0.106, 0.420], // gadrooned lower bowl flare
    [0.146, 0.478], // lower amphora belly
    [0.158, 0.535], // maximum urn swell
    [0.146, 0.585], // upper shoulder
    [0.116, 0.618], // shoulder molding ring
    [0.094, 0.652], // concave urn neck
    [0.122, 0.686], // flaring neck
    [0.146, 0.706], // classical projecting lip rim
    [0.144, 0.722],
    [0.118, 0.735], // recessed lid seat
    [0.092, 0.758], // domed classical lid
    [0.048, 0.775], // lid finial base
  ];
  b.addLathe(0, cz, urnProfile, 14, true);

  // 3. Turned flame / acorn finial crowning the urn lid (y: 0.775..0.920)
  const finialProfile: Vec2[] = [
    [0.048, 0.775],
    [0.032, 0.790],
    [0.056, 0.812], // acorn cupule collar
    [0.058, 0.832], // flame/acorn belly
    [0.044, 0.862],
    [0.024, 0.892],
    [0.0, 0.920], // sharp classical apex at exact height 0.92
  ];
  b.addLathe(0, cz, finialProfile, 12, false);

  // 4. Paired classical S-scroll stone handles on left and right (±X, within ±0.21)
  const handleCurveXY: Vec2[] = [
    [0.140, 0.472],
    [0.178, 0.495],
    [0.194, 0.545],
    [0.192, 0.605],
    [0.172, 0.655],
    [0.138, 0.684],
    [0.112, 0.672],
  ];
  for (const side of [-1, 1]) {
    for (let i = 0; i < handleCurveXY.length - 1; i++) {
      const [r0, y0] = handleCurveXY[i];
      const [r1, y1] = handleCurveXY[i + 1];
      const rad = i === 0 || i === handleCurveXY.length - 2 ? 0.018 : 0.015;
      addStrut(b, [side * r0, y0, cz], [side * r1, y1, cz], rad, 6, true);
    }
    // Carved handle attachment rosettes at belly and upper rim
    addHorizontalCylinderZ(b, side * 0.142, 0.472, cz - 0.026, cz + 0.026, 0.022, 0.022, 8, true);
    addHorizontalCylinderZ(b, side * 0.128, 0.682, cz - 0.024, cz + 0.024, 0.020, 0.020, 8, true);
  }

  return b.build();
}

// ============================================================================
// Exported Procedural Catalog Entries
// ============================================================================

export const HIST_CORNICES_AND_BRACKETS: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'cb_hist_modillion_acanthus',
      name: 'Historical Acanthus Modillion Cornice Bracket',
      category: 'cornice_bracket',
      tags: ['historical', '1900s', 'beaux_arts', 'classical', 'ornate'],
      eraRange: [1870, 1932],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'cb_hist_modillion_acanthus',
        params: {},
      },
      bounds: { width: 0.24, height: 0.48, depth: 0.6 },
      embedDepth: 0.04,
      protrusionDepth: 0.56,
      sockets: [],
      defaultColor: [0.8, 0.77, 0.71],
      roughness: 0.74,
      metalness: 0.04,
    },
    generate: () => generateModillionAcanthus(),
  },
  {
    manifest: {
      id: 'cb_hist_italianate_deep',
      name: 'Historical Deep Italianate Eaves Bracket',
      category: 'cornice_bracket',
      tags: ['historical', '1900s', 'italianate', 'brownstone', 'bracketed'],
      eraRange: [1870, 1932],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'cb_hist_italianate_deep',
        params: {},
      },
      bounds: { width: 0.2, height: 0.72, depth: 0.52 },
      embedDepth: 0.04,
      protrusionDepth: 0.48,
      sockets: [],
      defaultColor: [0.56, 0.42, 0.34],
      roughness: 0.76,
      metalness: 0.04,
    },
    generate: () => generateItalianateDeep(),
  },
  {
    manifest: {
      id: 'cb_hist_romanesque_corbel',
      name: 'Historical Richardsonian Romanesque Stepped Corbel',
      category: 'cornice_bracket',
      tags: ['historical', '1900s', 'romanesque', 'brownstone', 'masonry'],
      eraRange: [1870, 1932],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'cb_hist_romanesque_corbel',
        params: {},
      },
      bounds: { width: 0.28, height: 0.56, depth: 0.46 },
      embedDepth: 0.04,
      protrusionDepth: 0.42,
      sockets: [],
      defaultColor: [0.52, 0.36, 0.29],
      roughness: 0.84,
      metalness: 0.03,
    },
    generate: () => generateRomanesqueCorbel(),
  },
  {
    manifest: {
      id: 'cb_hist_cast_iron_scroll',
      name: 'Historical Cast-Iron Pierced Scroll Bracket',
      category: 'cornice_bracket',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'edwardian'],
      eraRange: [1870, 1932],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'cb_hist_cast_iron_scroll',
        params: {},
      },
      bounds: { width: 0.18, height: 0.6, depth: 0.56 },
      embedDepth: 0.04,
      protrusionDepth: 0.52,
      sockets: [],
      defaultColor: [0.16, 0.17, 0.19],
      roughness: 0.42,
      metalness: 0.82,
    },
    generate: () => generateCastIronScroll(),
  },
  {
    manifest: {
      id: 'cb_hist_beaux_arts_console',
      name: 'Historical Beaux-Arts Fluted Console Bracket',
      category: 'cornice_bracket',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'ornate'],
      eraRange: [1870, 1932],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'cb_hist_beaux_arts_console',
        params: {},
      },
      bounds: { width: 0.24, height: 0.66, depth: 0.54 },
      embedDepth: 0.04,
      protrusionDepth: 0.5,
      sockets: [],
      defaultColor: [0.83, 0.8, 0.74],
      roughness: 0.72,
      metalness: 0.04,
    },
    generate: () => generateBeauxArtsConsole(),
  },
  {
    manifest: {
      id: 'cb_hist_art_deco_fin',
      name: 'Historical 1920s Art Deco Stepped Terracotta Fin',
      category: 'cornice_bracket',
      tags: ['historical', '1920s', 'art_deco', 'chicago_school', 'terracotta'],
      eraRange: [1870, 1932],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'cb_hist_art_deco_fin',
        params: {},
      },
      bounds: { width: 0.22, height: 0.58, depth: 0.48 },
      embedDepth: 0.04,
      protrusionDepth: 0.44,
      sockets: [],
      defaultColor: [0.84, 0.79, 0.7],
      roughness: 0.5,
      metalness: 0.08,
    },
    generate: () => generateArtDecoFin(),
  },
  {
    manifest: {
      id: 'cb_hist_paired_dentil',
      name: 'Historical Paired Modillion & Dentil Cornice Block',
      category: 'cornice_bracket',
      tags: ['historical', '1900s', 'chicago_school', 'classical', 'edwardian'],
      eraRange: [1870, 1932],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'cb_hist_paired_dentil',
        params: {},
      },
      bounds: { width: 0.38, height: 0.44, depth: 0.48 },
      embedDepth: 0.04,
      protrusionDepth: 0.44,
      sockets: [],
      defaultColor: [0.79, 0.76, 0.7],
      roughness: 0.75,
      metalness: 0.04,
    },
    generate: () => generatePairedDentil(),
  },
  {
    manifest: {
      id: 'cb_hist_gothic_quatrefoil',
      name: 'Historical Gothic Revival Quatrefoil Stone Corbel',
      category: 'cornice_bracket',
      tags: ['historical', '1900s', 'romanesque', 'gothic', 'stone'],
      eraRange: [1870, 1932],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'cb_hist_gothic_quatrefoil',
        params: {},
      },
      bounds: { width: 0.24, height: 0.62, depth: 0.48 },
      embedDepth: 0.04,
      protrusionDepth: 0.44,
      sockets: [],
      defaultColor: [0.73, 0.72, 0.69],
      roughness: 0.8,
      metalness: 0.03,
    },
    generate: () => generateGothicQuatrefoil(),
  },
  {
    manifest: {
      id: 'cb_hist_chicago_terracotta',
      name: 'Historical Chicago School Foliate Terracotta Console',
      category: 'cornice_bracket',
      tags: ['historical', '1900s', 'chicago_school', 'commercial', 'terracotta'],
      eraRange: [1870, 1932],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'cb_hist_chicago_terracotta',
        params: {},
      },
      bounds: { width: 0.26, height: 0.54, depth: 0.54 },
      embedDepth: 0.04,
      protrusionDepth: 0.5,
      sockets: [],
      defaultColor: [0.74, 0.48, 0.36],
      roughness: 0.58,
      metalness: 0.06,
    },
    generate: () => generateChicagoTerracotta(),
  },
  {
    manifest: {
      id: 'cb_hist_parapet_urn',
      name: 'Historical Classical Parapet Stone Urn Finial',
      category: 'cornice_bracket',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'parapet_finial'],
      eraRange: [1870, 1932],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'cb_hist_parapet_urn',
        params: {},
      },
      bounds: { width: 0.42, height: 0.92, depth: 0.42 },
      embedDepth: 0.02,
      protrusionDepth: 0.4,
      sockets: [],
      defaultColor: [0.82, 0.79, 0.73],
      roughness: 0.74,
      metalness: 0.04,
    },
    generate: () => generateParapetUrn(),
  },
];
