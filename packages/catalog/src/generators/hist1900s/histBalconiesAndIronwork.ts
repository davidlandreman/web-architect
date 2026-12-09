import {
  MeshBuilder,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../historicalParts.js';

// ============================================================================
// Shared Architectural Micro-Geometry Helpers (Right-handed Y-up, outward normals)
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

/** Triangulate a simple 2D polygon (handles concave architectural profiles). */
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
 * Normalizes profile winding so all side quads and ear-clipped end caps face outward.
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
  segments = 12,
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
  segments = 10,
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

/** Add a decorative circular or elliptical torus ring lying in the XY plane (axis along Z). */
function addEllipticalRingZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  majorRX: number,
  majorRY: number,
  minorR: number,
  majorSegs = 12,
  minorSegs = 4
): void {
  const nU = Math.max(6, majorSegs);
  const nV = Math.max(3, minorSegs);
  const pt = (u: number, v: number): Vec3 => {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    // Outward 2D normal to ellipse (majorRX*cu, majorRY*su)
    const nxRaw = majorRY * cu;
    const nyRaw = majorRX * su;
    const nLen = Math.hypot(nxRaw, nyRaw) || 1;
    const nx = nxRaw / nLen;
    const ny = nyRaw / nLen;
    return [
      cx + majorRX * cu + nx * minorR * cv,
      cy + majorRY * su + ny * minorR * cv,
      cz + minorR * sv,
    ];
  };
  for (let i = 0; i < nU; i++) {
    const u0 = (i / nU) * Math.PI * 2;
    const u1 = ((i + 1) / nU) * Math.PI * 2;
    for (let j = 0; j < nV; j++) {
      const v0 = (j / nV) * Math.PI * 2;
      const v1 = ((j + 1) / nV) * Math.PI * 2;
      b.addQuad(pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1));
    }
  }
}

/** Add a decorative circular torus ring lying in the XY plane (axis along Z). */
function addTorusRingZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  majorR: number,
  minorR: number,
  majorSegs = 10,
  minorSegs = 4
): void {
  addEllipticalRingZ(b, cx, cy, cz, majorR, majorR, minorR, majorSegs, minorSegs);
}

/** Add a decorative circular torus ring lying in the YZ plane (axis along X). */
function addTorusRingX(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  majorR: number,
  minorR: number,
  majorSegs = 12,
  minorSegs = 4
): void {
  const nU = Math.max(6, majorSegs);
  const nV = Math.max(3, minorSegs);
  const pt = (u: number, v: number): Vec3 => {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    const rad = majorR + minorR * cv;
    return [cx + minorR * sv, cy + rad * cu, cz + rad * su];
  };
  for (let i = 0; i < nU; i++) {
    const u0 = (i / nU) * Math.PI * 2;
    const u1 = ((i + 1) / nU) * Math.PI * 2;
    for (let j = 0; j < nV; j++) {
      const v0 = (j / nV) * Math.PI * 2;
      const v1 = ((j + 1) / nV) * Math.PI * 2;
      b.addQuad(pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1));
    }
  }
}

/** Add an oriented rectangular/flat-bar strut between two 3D points `p0 -> p1` with explicit reference axis `refAxis`. */
function addRectStrut(
  b: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  halfU: number,
  halfV: number,
  refAxis: Vec3 = [0, 0, 1],
  capEnds = true
): void {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6 || halfU < 1e-6 || halfV < 1e-6) return;

  const tx = dx / len;
  const ty = dy / len;
  const tz = dz / len;

  // Pick a non-parallel reference axis
  let rx = refAxis[0];
  let ry = refAxis[1];
  let rz = refAxis[2];
  const dot = Math.abs(tx * rx + ty * ry + tz * rz);
  if (dot > 0.96) {
    rx = Math.abs(ty) < 0.9 ? 0 : 1;
    ry = Math.abs(ty) < 0.9 ? 1 : 0;
    rz = 0;
  }

  // u = normalize(ref x t)
  let ux = ry * tz - rz * ty;
  let uy = rz * tx - rx * tz;
  let uz = rx * ty - ry * tx;
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;
  // v = t x u => u x v = t
  const vx = ty * uz - tz * uy;
  const vy = tz * ux - tx * uz;
  const vz = tx * uy - ty * ux;

  // 4 corners in CCW order in (u, v) plane
  const corners: [number, number][] = [
    [halfU, -halfV],
    [halfU, halfV],
    [-halfU, halfV],
    [-halfU, -halfV],
  ];

  const r0: Vec3[] = corners.map(([cu, cv]) => [
    p0[0] + ux * cu + vx * cv,
    p0[1] + uy * cu + vy * cv,
    p0[2] + uz * cu + vz * cv,
  ]);
  const r1: Vec3[] = corners.map(([cu, cv]) => [
    p1[0] + ux * cu + vx * cv,
    p1[1] + uy * cu + vy * cv,
    p1[2] + uz * cu + vz * cv,
  ]);

  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.addQuad(r0[i], r0[j], r1[j], r1[i]);
  }
  if (capEnds) {
    // End cap (+t): r1[0], r1[1], r1[2], r1[3]
    b.addQuad(r1[0], r1[1], r1[2], r1[3]);
    // Start cap (-t): r0[0], r0[3], r0[2], r0[1]
    b.addQuad(r0[0], r0[3], r0[2], r0[1]);
  }
}

/**
 * Sweep a continuous mitered rectangular wrought-iron bar along a planar 3D polyline.
 * `planeNormal` is the normal to the plane containing the curve (e.g., `[0,0,1]` for XY scrolls
 * or `[1,0,0]` for YZ belly curves). `halfInPlane` is thickness within the plane; `halfNormal`
 * is thickness along `planeNormal`.
 */
function addSweptPlanarBar(
  b: MeshBuilder,
  pts: readonly Vec3[],
  halfInPlane: number,
  halfNormal: number,
  planeNormal: Vec3,
  capEnds = true
): void {
  if (pts.length < 2) return;
  const nLen = Math.hypot(planeNormal[0], planeNormal[1], planeNormal[2]) || 1;
  const vx = planeNormal[0] / nLen;
  const vy = planeNormal[1] / nLen;
  const vz = planeNormal[2] / nLen;

  // Build mitered cross-section rings at every vertex
  const rings: Vec3[][] = [];
  const count = pts.length;
  for (let i = 0; i < count; i++) {
    let tx = 0;
    let ty = 0;
    let tz = 0;
    if (i === 0) {
      tx = pts[1][0] - pts[0][0];
      ty = pts[1][1] - pts[0][1];
      tz = pts[1][2] - pts[0][2];
    } else if (i === count - 1) {
      tx = pts[i][0] - pts[i - 1][0];
      ty = pts[i][1] - pts[i - 1][1];
      tz = pts[i][2] - pts[i - 1][2];
    } else {
      const dx0 = pts[i][0] - pts[i - 1][0];
      const dy0 = pts[i][1] - pts[i - 1][1];
      const dz0 = pts[i][2] - pts[i - 1][2];
      const l0 = Math.hypot(dx0, dy0, dz0) || 1;
      const dx1 = pts[i + 1][0] - pts[i][0];
      const dy1 = pts[i + 1][1] - pts[i][1];
      const dz1 = pts[i + 1][2] - pts[i][2];
      const l1 = Math.hypot(dx1, dy1, dz1) || 1;
      tx = dx0 / l0 + dx1 / l1;
      ty = dy0 / l0 + dy1 / l1;
      tz = dz0 / l0 + dz1 / l1;
    }
    const tLen = Math.hypot(tx, ty, tz);
    if (tLen < 1e-6) continue;
    tx /= tLen;
    ty /= tLen;
    tz /= tLen;

    // u = normalize(v x t) so u x v = t (right-handed!)
    let ux = vy * tz - vz * ty;
    let uy = vz * tx - vx * tz;
    let uz = vx * ty - vy * tx;
    const uLen = Math.hypot(ux, uy, uz);
    if (uLen < 1e-6) continue;
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;

    const p = pts[i];
    const corners: [number, number][] = [
      [halfInPlane, -halfNormal],
      [halfInPlane, halfNormal],
      [-halfInPlane, halfNormal],
      [-halfInPlane, -halfNormal],
    ];
    rings.push(
      corners.map(([cu, cv]) => [
        p[0] + ux * cu + vx * cv,
        p[1] + uy * cu + vy * cv,
        p[2] + uz * cu + vz * cv,
      ])
    );
  }

  if (rings.length < 2) return;
  for (let s = 0; s < rings.length - 1; s++) {
    const r0 = rings[s];
    const r1 = rings[s + 1];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      b.addQuad(r0[i], r0[j], r1[j], r1[i]);
    }
  }
  if (capEnds) {
    const first = rings[0];
    const last = rings[rings.length - 1];
    b.addQuad(first[0], first[3], first[2], first[1]);
    b.addQuad(last[0], last[1], last[2], last[3]);
  }
}

// ============================================================================
// 1. Beaux-Arts French Belly Wrought-Iron Railing (`balc_rail_beaux_arts_belly`)
// ============================================================================

function generateBeauxArtsBellyRailing(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 2.0 (x: -1.0..+1.0), height 1.08 (y: 0..1.08), z: 0..0.24
  const cz = 0.04;
  const postX = 0.955;

  // 1. Classical Corner Newels with Molded Plinths, Collars & Brass-Ball Urn Finials
  for (const side of [-1, 1]) {
    const px = side * postX;
    b.addBox(px - 0.042, 0.000, cz - 0.040, px + 0.042, 0.064, cz + 0.040);
    b.addBox(px - 0.036, 0.064, cz - 0.036, px + 0.036, 0.095, cz + 0.036);
    b.addBox(px - 0.031, 0.095, cz - 0.031, px + 0.031, 0.130, cz + 0.031);
    b.addBox(px - 0.025, 0.130, cz - 0.025, px + 0.025, 0.945, cz + 0.025);
    b.addBox(px - 0.033, 0.435, cz - 0.033, px + 0.033, 0.468, cz + 0.033);
    b.addBox(px - 0.033, 0.790, cz - 0.033, px + 0.033, 0.822, cz + 0.033);
    b.addBox(px - 0.038, 0.945, cz - 0.038, px + 0.038, 0.988, cz + 0.038);
    b.addLathe(
      px,
      cz,
      [
        [0.026, 0.988],
        [0.015, 1.006],
        [0.031, 1.036],
        [0.022, 1.064],
        [0.0, 1.080],
      ],
      8,
      false
    );
  }

  // 2. Molded Brass-Capped Top Handrail (extruded classical ogee + rounded brass crown)
  const handrailProfile: Vec2[] = [
    [0.922, cz - 0.022],
    [0.922, cz + 0.022],
    [0.942, cz + 0.036],
    [0.968, cz + 0.038],
    [0.990, cz + 0.024],
    [1.002, cz + 0.012],
    [1.002, cz - 0.012],
    [0.990, cz - 0.024],
    [0.968, cz - 0.038],
    [0.942, cz - 0.036],
  ];
  addExtrudedProfileX(b, -postX, postX, handrailProfile, true);

  // 3. Upper Frieze Rail & Bottom Shoe Rail + Deck Feet
  b.addBox(-postX, 0.795, cz - 0.020, postX, 0.822, cz + 0.020);
  b.addBox(-postX, 0.095, cz - 0.020, postX, 0.122, cz + 0.020);
  for (const fx of [-0.52, 0.0, 0.52]) {
    b.addBox(fx - 0.015, 0.020, cz - 0.020, fx + 0.015, 0.095, cz + 0.020);
    b.addBox(fx - 0.028, 0.000, cz - 0.032, fx + 0.028, 0.020, cz + 0.032);
  }

  // 4. Curved French "Belly" C-Scroll Vertical Bars bowing outward to z = 0.225
  const bellyCurveYZ = (t: number, bulge: number): [number, number] => {
    const y = 0.11 + t * 0.695;
    // Lower-weighted Haussmann/Beaux-Arts belly bow with graceful top/bottom reverse tuck
    const bow = Math.pow(Math.sin(t * Math.PI), 0.85) * (1.0 + 0.22 * Math.sin(t * Math.PI * 2));
    const z = cz + bulge * Math.max(0, bow);
    return [y, z];
  };

  // 8 flanking curved belly bars (leaving central medallion bay open at center)
  const barXs = [-0.80, -0.62, -0.44, -0.26, 0.26, 0.44, 0.62, 0.80];
  const bellySamples = 7;
  for (const bx of barXs) {
    // Gentle horizontal tapering of bulge toward the ends for authentic French belly elegance
    const endFactor = 1.0 - 0.12 * Math.pow(Math.abs(bx) / 0.85, 2);
    const bulge = 0.165 * endFactor;
    const pts: Vec3[] = [];
    for (let s = 0; s <= bellySamples; s++) {
      const t = s / bellySamples;
      const [y, z] = bellyCurveYZ(t, bulge);
      pts.push([bx, y, z]);
    }
    addSweptPlanarBar(b, pts, 0.010, 0.008, [1, 0, 0], false);

    // Forged C-scroll decorative collar at belly knee
    const [, zMid] = bellyCurveYZ(0.45, bulge);
    b.addBox(bx - 0.014, 0.405, zMid - 0.014, bx + 0.014, 0.440, zMid + 0.014);
  }

  // Horizontal outer belly binder bar curving gently in XZ plane linking all bowed balusters
  const binderPts: Vec3[] = [];
  const binderSegs = 6;
  for (let i = 0; i <= binderSegs; i++) {
    const u = -1 + (2 * i) / binderSegs;
    const x = u * 0.84;
    const ef = 1.0 - 0.12 * u * u;
    const [, zCrest] = bellyCurveYZ(0.45, 0.165 * ef);
    binderPts.push([x, 0.422, zCrest]);
  }
  addSweptPlanarBar(b, binderPts, 0.008, 0.011, [0, 1, 0], false);
  // End tie-backs connecting outer belly binder back to the end newels
  for (const side of [-1, 1]) {
    addRectStrut(
      b,
      [side * 0.84, 0.422, bellyCurveYZ(0.45, 0.165 * 0.88)[1]],
      [side * postX, 0.450, cz],
      0.008,
      0.010,
      [0, 1, 0],
      false
    );
  }

  // 5. Central Beaux-Arts Oval Medallion Ring on the Belly Crest (z ~ 0.215)
  const medCY = 0.455;
  const medCZ = 0.215;
  addEllipticalRingZ(b, 0, medCY, medCZ, 0.175, 0.245, 0.012, 14, 3);
  addEllipticalRingZ(b, 0, medCY, medCZ, 0.105, 0.155, 0.008, 10, 3);
  // Central sculpted medallion rosette boss
  addHorizontalCylinderZ(b, 0, medCY, medCZ - 0.018, medCZ + 0.022, 0.032, 0.022, 8, true);
  // Top & bottom curved belly stems anchoring the oval medallion to top/bottom rails
  const stemBottom: Vec3[] = [
    [0, 0.11, cz],
    [0, 0.15, cz + 0.09],
    [0, 0.21, medCZ],
  ];
  const stemTop: Vec3[] = [
    [0, 0.70, medCZ],
    [0, 0.76, cz + 0.10],
    [0, 0.81, cz],
  ];
  addSweptPlanarBar(b, stemBottom, 0.010, 0.009, [1, 0, 0], false);
  addSweptPlanarBar(b, stemTop, 0.010, 0.009, [1, 0, 0], false);
  // 4 radial forged spokes inside the oval medallion
  for (const [dx, dy] of [
    [0.165, 0],
    [-0.165, 0],
    [0, 0.235],
    [0, -0.235],
  ] as const) {
    addRectStrut(b, [0, medCY, medCZ], [dx, medCY + dy, medCZ], 0.007, 0.007, [0, 0, 1], false);
  }

  // 6. Upper Frieze Wrought-Iron Ring Band (y: 0.822..0.922, z = cz)
  const friezeRings = 7;
  const fSpan = 1.56;
  const fCY = 0.872;
  for (let i = 0; i < friezeRings; i++) {
    const rx = -fSpan * 0.5 + (i / (friezeRings - 1)) * fSpan;
    addTorusRingZ(b, rx, fCY, cz, 0.042, 0.008, 8, 3);
    if (i < friezeRings - 1) {
      const mx = rx + (fSpan / (friezeRings - 1)) * 0.5;
      b.addBox(mx - 0.013, fCY - 0.013, cz - 0.011, mx + 0.013, fCY + 0.013, cz + 0.011);
    }
  }

  return b.build();
}

// ============================================================================
// 2. Classical Carved Limestone Balustrade (`balc_rail_stone_balustrade`)
// ============================================================================

function generateStoneBalustrade(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 2.0 (x: -1.0..+1.0), height 1.06 (y: 0..1.06), z: 0..0.24
  const cz = 0.12;

  // 1. Molded Base Plinth (extruded classical base profile along X, y: 0..0.165)
  const plinthProfile: Vec2[] = [
    [0.000, 0.005],
    [0.000, 0.235],
    [0.090, 0.235],
    [0.105, 0.222],
    [0.128, 0.216],
    [0.150, 0.200],
    [0.165, 0.195],
    [0.165, 0.045],
    [0.150, 0.040],
    [0.128, 0.024],
    [0.105, 0.018],
    [0.090, 0.005],
  ];
  addExtrudedProfileX(b, -1.0, 1.0, plinthProfile, true);

  // 2. Heavy Classical End Piers with Recessed Stone Panel Frames (x = ±0.875)
  for (const side of [-1, 1]) {
    const px = side * 0.875;
    const pw = 0.232;
    // Main recessed die core
    b.addBox(px - pw * 0.44, 0.165, 0.028, px + pw * 0.44, 0.905, 0.212);
    // Proud carved frame stiles & rails creating crisp recessed front/back panels
    for (const faceZ of [0.018, 0.222]) {
      const z0 = faceZ - 0.012;
      const z1 = faceZ + 0.012;
      b.addBox(px - pw * 0.46, 0.165, z0, px + pw * 0.46, 0.245, z1);
      b.addBox(px - pw * 0.46, 0.825, z0, px + pw * 0.46, 0.905, z1);
      b.addBox(px - pw * 0.46, 0.245, z0, px - pw * 0.26, 0.825, z1);
      b.addBox(px + pw * 0.26, 0.245, z0, px + pw * 0.46, 0.825, z1);
    }
    // Outer beveled pier cap block (y: 0.905..1.06, strictly within ±1.0)
    b.addBeveledBox(px, 0.935, cz, pw + 0.010, 0.055, 0.225, 0.008);
    b.addBeveledBox(px, 1.008, cz, pw + 0.016, 0.098, 0.240, 0.012);
  }

  // 3. Seven Lathed Classical Vase-Profile Stone Balusters (y: 0.165..0.905)
  const balusterProfile: Vec2[] = [
    [0.050, 0.205], // base torus foot
    [0.036, 0.235], // lower scotia neck
    [0.058, 0.340], // classical pear/vase belly swell
    [0.056, 0.430], // upper belly
    [0.034, 0.560], // graceful waist taper
    [0.028, 0.690], // slender neck
    [0.044, 0.775], // astragal collar
    [0.052, 0.835], // echinus bell
    [0.046, 0.862], // top seating neck
  ];
  const balCount = 7;
  const balSpan = 1.29;
  for (let i = 0; i < balCount; i++) {
    const bx = -balSpan * 0.5 + (i / (balCount - 1)) * balSpan;
    // Square stone plinth block under baluster
    b.addBox(bx - 0.056, 0.165, cz - 0.056, bx + 0.056, 0.206, cz + 0.056);
    // Lathed classical vase shaft
    b.addLathe(bx, cz, balusterProfile, 8, false);
    // Square abacus capital block on top of baluster
    b.addBox(bx - 0.056, 0.862, cz - 0.056, bx + 0.056, 0.906, cz + 0.056);
  }

  // 4. Broad Beveled Classical Coping Rail (extruded along X, y: 0.905..1.06)
  const copingProfile: Vec2[] = [
    [0.905, 0.042],
    [0.905, 0.198],
    [0.930, 0.214],
    [0.955, 0.236],
    [1.015, 0.240],
    [1.045, 0.212],
    [1.060, 0.155],
    [1.060, 0.085],
    [1.045, 0.028],
    [1.015, 0.000],
    [0.955, 0.004],
    [0.930, 0.026],
  ];
  addExtrudedProfileX(b, -0.77, 0.77, copingProfile, true);

  return b.build();
}

// ============================================================================
// 3. 1920s Art Deco Geometric Railing (`balc_rail_art_deco_geo`)
// ============================================================================

function generateArtDecoGeoRailing(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 2.0 (x: -1.0..+1.0), height 1.08 (y: 0..1.08), z: 0..0.12
  const cz = 0.06;
  const postX = 0.955;

  // 1. Fluted Art Deco End Stanchions with Stepped Ziggurat Finials
  for (const side of [-1, 1]) {
    const px = side * postX;
    // Stepped ziggurat plinth base
    b.addBeveledBox(px, 0.032, cz, 0.088, 0.064, 0.116, 0.006);
    b.addBox(px - 0.036, 0.064, cz - 0.046, px + 0.036, 0.110, cz + 0.046);
    // Core stanchion shaft
    b.addBox(px - 0.028, 0.110, cz - 0.034, px + 0.028, 0.960, cz + 0.034);
    // 3 proud vertical Art Deco flutes on front & back of stanchion
    for (const fx of [-0.018, 0.0, 0.018]) {
      b.addBox(px + fx - 0.005, 0.120, cz - 0.044, px + fx + 0.005, 0.945, cz + 0.044);
    }
    // Stepped Art Deco ziggurat crown finial (y: 0.960..1.080)
    b.addBox(px - 0.038, 0.960, cz - 0.044, px + 0.038, 1.000, cz + 0.044);
    b.addBox(px - 0.027, 1.000, cz - 0.033, px + 0.027, 1.040, cz + 0.033);
    b.addBox(px - 0.016, 1.040, cz - 0.022, px + 0.016, 1.080, cz + 0.022);
  }

  // 2. Stepped Bronze Top Handrail, Frieze Rail & Bottom Rail
  const decoRailProfile: Vec2[] = [
    [0.935, cz - 0.024],
    [0.935, cz + 0.024],
    [0.955, cz + 0.046],
    [0.985, cz + 0.046],
    [0.995, cz + 0.032],
    [1.012, cz + 0.028],
    [1.012, cz - 0.028],
    [0.995, cz - 0.032],
    [0.985, cz - 0.046],
    [0.955, cz - 0.046],
  ];
  addExtrudedProfileX(b, -postX, postX, decoRailProfile, true);
  b.addBox(-postX, 0.818, cz - 0.022, postX, 0.846, cz + 0.022);
  b.addBox(-postX, 0.088, cz - 0.022, postX, 0.118, cz + 0.022);
  // Base deck feet
  for (const fx of [-0.62, -0.34, 0.34, 0.62]) {
    b.addBox(fx - 0.014, 0.018, cz - 0.022, fx + 0.014, 0.088, cz + 0.022);
    b.addBox(fx - 0.026, 0.000, cz - 0.034, fx + 0.026, 0.018, cz + 0.034);
  }

  // 3. Central Rising Sunburst Panel (x: -0.34..+0.34, y: 0.118..0.818)
  const sunHalfW = 0.34;
  // Twin vertical bronze framing posts around sunburst
  for (const side of [-1, 1]) {
    b.addBox(side * sunHalfW - 0.014, 0.118, cz - 0.018, side * sunHalfW + 0.014, 0.818, cz + 0.018);
  }
  // Stepped rising sun semi-disc core at bottom center (0, 0.118)
  const sunOriginY = 0.125;
  const buildSunArc = (r: number, segs: number, halfBar: number, halfD: number): void => {
    const pts: Vec3[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI;
      pts.push([Math.cos(a) * r, sunOriginY + Math.sin(a) * r, cz]);
    }
    addSweptPlanarBar(b, pts, halfBar, halfD, [0, 0, 1], true);
  };
  buildSunArc(0.085, 8, 0.012, 0.016);
  buildSunArc(0.165, 10, 0.010, 0.014);
  buildSunArc(0.255, 10, 0.009, 0.012);
  // Central bronze sun boss
  b.addBeveledBox(0, sunOriginY + 0.032, cz, 0.085, 0.056, 0.042, 0.006);

  // 9 Rising Sunburst Rays fanning from the sun core to the panel borders
  const rayCount = 9;
  for (let i = 0; i < rayCount; i++) {
    const angle = (0.12 + (i / (rayCount - 1)) * 0.76) * Math.PI;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    // Clip ray to panel box x in [-0.33, +0.33], y in [0.125, 0.815]
    const tX = Math.abs(dx) > 1e-4 ? (sunHalfW - 0.01) / Math.abs(dx) : 99;
    const tY = dy > 1e-4 ? (0.815 - sunOriginY) / dy : 99;
    const tEnd = Math.min(tX, tY);
    const p0: Vec3 = [dx * 0.075, sunOriginY + dy * 0.075, cz];
    const p1: Vec3 = [dx * tEnd, sunOriginY + dy * tEnd, cz];
    addRectStrut(b, p0, p1, 0.0085, 0.012, [0, 0, 1], false);
  }

  // 4. Flanking Stepped Chevron Panels (left & right bays: |x| in [0.354..0.92])
  for (const side of [-1, 1]) {
    const xInner = side * 0.36;
    const xOuter = side * 0.91;
    const xMid = (xInner + xOuter) * 0.5;
    const xMin = Math.min(xInner, xOuter);
    const xMax = Math.max(xInner, xOuter);

    // Central vertical spine & two flanking slender verticals
    b.addBox(xMid - 0.010, 0.118, cz - 0.013, xMid + 0.010, 0.818, cz + 0.013);
    for (const qx of [xMin + 0.13, xMax - 0.13]) {
      b.addBox(qx - 0.007, 0.118, cz - 0.010, qx + 0.007, 0.818, cz + 0.010);
    }

    // 3 stacked bold Art Deco upward chevrons spanning each side bay
    for (const baseY of [0.17, 0.38, 0.59]) {
      const peakY = baseY + 0.175;
      addSweptPlanarBar(
        b,
        [
          [xMin + 0.01, baseY, cz],
          [xMid, peakY, cz],
          [xMax - 0.01, baseY, cz],
        ],
        0.010,
        0.013,
        [0, 0, 1],
        true
      );
      // Small stepped diamond jewel on the chevron spine
      b.addBeveledBox(xMid, peakY - 0.055, cz, 0.036, 0.044, 0.032, 0.006);
    }
  }

  // 5. Top Frieze Band: Stepped Art Deco Ziggurat Lozenge Blocks (y: 0.846..0.935)
  const friezeCount = 9;
  const fSpan = 1.66;
  const fCY = 0.890;
  for (let i = 0; i < friezeCount; i++) {
    const fx = -fSpan * 0.5 + (i / (friezeCount - 1)) * fSpan;
    b.addBox(fx - 0.055, fCY - 0.016, cz - 0.014, fx + 0.055, fCY + 0.016, cz + 0.014);
    b.addBox(fx - 0.028, fCY - 0.034, cz - 0.018, fx + 0.028, fCY + 0.034, cz + 0.018);
  }

  return b.build();
}

// ============================================================================
// 4. Parisian / Edwardian Juliet Scroll Railing (`balc_rail_juliet_scroll`)
// ============================================================================

function generateJulietScrollRailing(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 1.85 (x: -0.925..+0.925), height 1.05 (y: 0..1.05), z: 0..0.14
  const cz = 0.085;
  const postX = 0.890;

  // 1. Slender End Newels with Wall-Mount Return Ears & Turned Acorn Finials
  for (const side of [-1, 1]) {
    const px = side * postX;
    b.addBox(px - 0.034, 0.000, cz - 0.034, px + 0.034, 0.055, cz + 0.034);
    b.addBox(px - 0.028, 0.055, cz - 0.028, px + 0.028, 0.080, cz + 0.028);
    b.addBox(px - 0.022, 0.080, cz - 0.022, px + 0.022, 0.945, cz + 0.022);
    b.addBox(px - 0.029, 0.215, cz - 0.029, px + 0.029, 0.242, cz + 0.029);
    b.addBox(px - 0.029, 0.840, cz - 0.029, px + 0.029, 0.866, cz + 0.029);
    b.addBox(px - 0.031, 0.945, cz - 0.031, px + 0.031, 0.975, cz + 0.031);
    // Turned acorn finial (y: 0.975..1.050)
    b.addLathe(
      px,
      cz,
      [
        [0.020, 0.975],
        [0.013, 0.990],
        [0.026, 1.015],
        [0.0, 1.050],
      ],
      8,
      false
    );
    // Wall-anchoring Juliet side return bars (z: 0.0..cz) at top and bottom
    for (const ry of [0.10, 0.855]) {
      b.addBox(px - 0.012, ry - 0.014, 0.000, px + 0.012, ry + 0.014, cz);
      // Wall escutcheon rosette plate at z = 0..0.016
      b.addBox(px - 0.024, ry - 0.028, 0.000, px + 0.024, ry + 0.028, 0.016);
    }
  }

  // 2. Molded Top Handrail, Upper Sub-Rail, Lower Frieze Rail & Bottom Rail
  const topProfile: Vec2[] = [
    [0.925, cz - 0.018],
    [0.925, cz + 0.018],
    [0.948, cz + 0.032],
    [0.972, cz + 0.028],
    [0.986, cz + 0.012],
    [0.986, cz - 0.012],
    [0.972, cz - 0.028],
    [0.948, cz - 0.032],
  ];
  addExtrudedProfileX(b, -postX, postX, topProfile, true);
  b.addBox(-postX, 0.842, cz - 0.016, postX, 0.866, cz + 0.016);
  b.addBox(-postX, 0.214, cz - 0.016, postX, 0.238, cz + 0.016);
  b.addBox(-postX, 0.068, cz - 0.016, postX, 0.092, cz + 0.016);

  // 3. Alternating Straight & Collared Vertical Pickets (Left & Right Wings)
  const wingXs = [-0.76, -0.63, -0.50, -0.37, 0.37, 0.50, 0.63, 0.76];
  for (let i = 0; i < wingXs.length; i++) {
    const bx = wingXs[i];
    b.addBox(bx - 0.008, 0.238, cz - 0.008, bx + 0.008, 0.842, cz + 0.008);
    // Alternating forged mid-height ring collar & upper collar
    if (i % 2 === 0) {
      b.addBox(bx - 0.015, 0.515, cz - 0.015, bx + 0.015, 0.565, cz + 0.015);
      addTorusRingZ(b, bx, 0.896, cz, 0.026, 0.006, 6, 3);
    } else {
      b.addBox(bx - 0.014, 0.360, cz - 0.014, bx + 0.014, 0.386, cz + 0.014);
      b.addBox(bx - 0.014, 0.695, cz - 0.014, bx + 0.014, 0.721, cz + 0.014);
    }
  }
  // Slender paired C-scroll rings tucked in each wing
  for (const side of [-1, 1]) {
    const cxWing = side * 0.565;
    addTorusRingZ(b, cxWing, 0.540, cz, 0.056, 0.008, 8, 3);
  }

  // 4. Central Parisian Lyre-Scroll Ornament (x: -0.28..+0.28, y: 0.238..0.842)
  // Framing slender posts at x = ±0.275
  for (const side of [-1, 1]) {
    b.addBox(side * 0.275 - 0.008, 0.238, cz - 0.008, side * 0.275 + 0.008, 0.842, cz + 0.008);
  }
  // Symmetrical lyre S-scroll arms sweeping outward and curling into top spiral volutes
  for (const side of [-1, 1]) {
    const lyrePts: Vec3[] = [
      [side * 0.020, 0.255, cz],
      [side * 0.115, 0.295, cz],
      [side * 0.205, 0.455, cz],
      [side * 0.230, 0.640, cz],
      [side * 0.185, 0.775, cz],
      [side * 0.105, 0.812, cz],
      [side * 0.082, 0.735, cz],
    ];
    addSweptPlanarBar(b, lyrePts, 0.010, 0.012, [0, 0, 1], true);

    // Lower counter-scroll heel bracket tying lyre to framing post
    const heelPts: Vec3[] = [
      [side * 0.268, 0.270, cz],
      [side * 0.200, 0.315, cz],
      [side * 0.155, 0.390, cz],
    ];
    addSweptPlanarBar(b, heelPts, 0.008, 0.010, [0, 0, 1], false);
  }
  // Chalice base & horizontal lyre crossbar + 3 slender harp strings + floral boss
  b.addBox(-0.041, 0.238, cz - 0.017, 0.041, 0.282, cz + 0.017);
  b.addBox(-0.150, 0.778, cz - 0.009, 0.150, 0.798, cz + 0.009);
  for (const sx of [-0.065, 0.0, 0.065]) {
    b.addBox(sx - 0.006, 0.275, cz - 0.007, sx + 0.006, 0.785, cz + 0.007);
  }
  addTorusRingZ(b, 0, 0.540, cz, 0.064, 0.009, 10, 3);
  addHorizontalCylinderZ(b, 0, 0.540, cz - 0.016, cz + 0.022, 0.026, 0.018, 8, true);

  // 5. Bottom Rosette Frieze (y: 0.092..0.214, 9 forged rosette rings with bosses)
  const rosetteCount = 9;
  const rSpan = 1.56;
  const rCY = 0.153;
  for (let i = 0; i < rosetteCount; i++) {
    const rx = -rSpan * 0.5 + (i / (rosetteCount - 1)) * rSpan;
    addTorusRingZ(b, rx, rCY, cz, 0.048, 0.008, 7, 3);
    b.addBox(rx - 0.015, rCY - 0.015, cz - 0.013, rx + 0.015, rCY + 0.015, cz + 0.017);
  }

  return b.build();
}

// ============================================================================
// 5. Neoclassical Cast-Iron Greek-Key Railing (`balc_rail_greek_key`)
// ============================================================================

function generateGreekKeyRailing(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 2.0 (x: -1.0..+1.0), height 1.08 (y: 0..1.08), z: 0..0.12
  const cz = 0.06;
  const postX = 0.955;

  // 1. Classical Square Cast-Iron End Newels with Molded Plinth & Pyramidal Cap
  for (const side of [-1, 1]) {
    const px = side * postX;
    b.addBeveledBox(px, 0.045, cz, 0.088, 0.090, 0.104, 0.007);
    b.addBox(px - 0.036, 0.090, cz - 0.040, px + 0.036, 0.130, cz + 0.040);
    b.addBox(px - 0.028, 0.130, cz - 0.030, px + 0.028, 0.960, cz + 0.030);
    // Classical astragal collars
    b.addBox(px - 0.035, 0.695, cz - 0.038, px + 0.035, 0.728, cz + 0.038);
    b.addBeveledBox(px, 0.985, cz, 0.084, 0.046, 0.098, 0.006);
    // Low classical pyramidal cap (y: 1.008..1.080)
    b.addLathe(
      px,
      cz,
      [
        [0.044, 1.008],
        [0.032, 1.036],
        [0.0, 1.080],
      ],
      4,
      false
    );
  }

  // 2. Heavy Molded Top Handrail, Meander Framing Rails & Bottom Shoe Rail
  const railProfile: Vec2[] = [
    [0.928, cz - 0.024],
    [0.928, cz + 0.024],
    [0.950, cz + 0.044],
    [0.988, cz + 0.044],
    [1.006, cz + 0.022],
    [1.006, cz - 0.022],
    [0.988, cz - 0.044],
    [0.950, cz - 0.044],
  ];
  addExtrudedProfileX(b, -postX, postX, railProfile, true);
  b.addBox(-postX, 0.700, cz - 0.022, postX, 0.728, cz + 0.022);
  b.addBox(-postX, 0.092, cz - 0.022, postX, 0.122, cz + 0.022);
  // Deck anchor feet
  for (const fx of [-0.54, 0.0, 0.54]) {
    b.addBox(fx - 0.015, 0.018, cz - 0.022, fx + 0.015, 0.092, cz + 0.022);
    b.addBox(fx - 0.028, 0.000, cz - 0.034, fx + 0.028, 0.018, cz + 0.034);
  }

  // 3. Bold Repeating Geometric Greek-Key Meander Top Frieze Band (y: 0.728..0.928)
  const unitCount = 8;
  const totalSpan = 1.76; // x: -0.88..+0.88
  const uW = totalSpan / unitCount; // 0.22 m per meander repeat
  const yBot = 0.742;
  const yTop = 0.914;
  const yMidLo = 0.794;
  const yMidHi = 0.862;
  const barT = 0.018;
  const z0 = cz - 0.016;
  const z1 = cz + 0.016;

  for (let i = 0; i < unitCount; i++) {
    const x0 = -totalSpan * 0.5 + i * uW;
    const xA = x0;
    const xB = x0 + uW * 0.24;
    const xC = x0 + uW * 0.52;
    const xD = x0 + uW * 0.76;
    const xE = x0 + uW;

    // Authentic interlocking Greek-key meander fret segments:
    // Left vertical riser (xA, yBot..yTop)
    b.addBox(xA, yBot, z0, xA + barT, yTop, z1);
    // Top horizontal crown (xA..xD, yTop)
    b.addBox(xA, yTop - barT, z0, xD + barT, yTop, z1);
    // Right-inner vertical drop (xD, yMidLo..yTop)
    b.addBox(xD, yMidLo, z0, xD + barT, yTop, z1);
    // Inner-lower return bar left (xB..xD, yMidLo)
    b.addBox(xB, yMidLo, z0, xD + barT, yMidLo + barT, z1);
    // Inner-left short hook up (xB, yMidLo..yMidHi)
    b.addBox(xB, yMidLo, z0, xB + barT, yMidHi, z1);
    // Inner-top stub right (xB..xC, yMidHi)
    b.addBox(xB, yMidHi - barT, z0, xC + barT, yMidHi, z1);
    // Bottom connecting runner right to next meander unit (xB..xE, yBot)
    b.addBox(xB, yBot, z0, xE + barT * 0.5, yBot + barT, z1);
  }
  // Closing vertical end bar on far right
  b.addBox(totalSpan * 0.5 - barT * 0.5, yBot, z0, totalSpan * 0.5 + barT * 0.5, yTop, z1);

  // 4. Collared Vertical Cast-Iron Bars (13 evenly spaced neoclassical pickets)
  const barCount = 13;
  const barSpan = 1.72;
  for (let i = 0; i < barCount; i++) {
    const bx = -barSpan * 0.5 + (i / (barCount - 1)) * barSpan;
    b.addBox(bx - 0.009, 0.122, cz - 0.009, bx + 0.009, 0.700, cz + 0.009);
    // Bottom & top classical square collars
    b.addBox(bx - 0.015, 0.148, cz - 0.015, bx + 0.015, 0.172, cz + 0.015);
    b.addBox(bx - 0.015, 0.650, cz - 0.015, bx + 0.015, 0.674, cz + 0.015);
    // Triple-stepped central astragal collar boss
    b.addBox(bx - 0.017, 0.395, cz - 0.017, bx + 0.017, 0.427, cz + 0.017);
    b.addBox(bx - 0.013, 0.382, cz - 0.013, bx + 0.013, 0.440, cz + 0.013);
  }

  return b.build();
}

// ============================================================================
// 6. Gothic / Victorian Spear-Tip Iron Railing (`balc_rail_victorian_spear`)
// ============================================================================

function generateVictorianSpearRailing(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 2.0 (x: -1.0..+1.0), height 1.12 (y: 0..1.12), z: 0..0.12
  const cz = 0.06;
  const postX = 0.955;

  // 1. Spiked Gothic/Victorian Corner Newels (y: 0..1.12)
  for (const side of [-1, 1]) {
    const px = side * postX;
    b.addBox(px - 0.044, 0.000, cz - 0.050, px + 0.044, 0.080, cz + 0.050);
    b.addBox(px - 0.038, 0.080, cz - 0.042, px + 0.038, 0.115, cz + 0.042);
    b.addBox(px - 0.034, 0.115, cz - 0.036, px + 0.034, 0.160, cz + 0.036);
    b.addBox(px - 0.026, 0.160, cz - 0.028, px + 0.026, 0.925, cz + 0.028);
    // Gothic horizontal band collars
    b.addBox(px - 0.034, 0.440, cz - 0.036, px + 0.034, 0.468, cz + 0.036);
    b.addBox(px - 0.034, 0.732, cz - 0.036, px + 0.034, 0.760, cz + 0.036);
    b.addBox(px - 0.040, 0.925, cz - 0.043, px + 0.040, 0.965, cz + 0.043);
    // Tall faceted Gothic lance spike finial (y: 0.965..1.120)
    b.addLathe(
      px,
      cz,
      [
        [0.026, 0.965],
        [0.034, 1.015],
        [0.018, 1.062],
        [0.0, 1.120],
      ],
      4,
      false
    );
  }

  // 2. Pierced Top Rail, Frieze Rail & Bottom Rail + Deck Anchor Feet
  b.addBox(-postX, 0.892, cz - 0.022, postX, 0.924, cz + 0.022);
  b.addBox(-postX, 0.728, cz - 0.020, postX, 0.754, cz + 0.020);
  b.addBox(-postX, 0.095, cz - 0.020, postX, 0.122, cz + 0.020);
  for (const fx of [-0.52, 0.0, 0.52]) {
    b.addBox(fx - 0.015, 0.018, cz - 0.022, fx + 0.015, 0.095, cz + 0.022);
    b.addBox(fx - 0.028, 0.000, cz - 0.034, fx + 0.028, 0.018, cz + 0.034);
  }

  // 3. Eleven Pointed Spear-Tip Balusters (alternating tall & secondary lance heads)
  const balCount = 11;
  const balSpan = 1.66;
  for (let i = 0; i < balCount; i++) {
    const bx = -balSpan * 0.5 + (i / (balCount - 1)) * balSpan;
    const isTall = i % 2 === 0;
    const tipY = isTall ? 1.095 : 1.045;
    // Vertical picket shaft piercing up through top rail
    b.addBox(bx - 0.009, 0.122, cz - 0.009, bx + 0.009, 0.935, cz + 0.009);
    // Forged base & mid collars
    b.addBox(bx - 0.015, 0.440, cz - 0.015, bx + 0.015, 0.466, cz + 0.015);

    // Pointed faceted Victorian spearhead finial above top rail
    b.addLathe(
      bx,
      cz,
      [
        [0.014, 0.935],
        [0.026, 0.985],
        [0.015, 1.028],
        [0.0, tipY],
      ],
      4,
      false
    );
    // Side fleur-de-lis spear barbs on tall alternating balusters
    if (isTall) {
      for (const s of [-1, 1]) {
        addRectStrut(
          b,
          [bx, 0.958, cz],
          [bx + s * 0.032, 0.992, cz],
          0.007,
          0.008,
          [0, 0, 1],
          false
        );
      }
    }
  }

  // 4. Quatrefoil Ring Frieze (y: 0.754..0.892, 6 Gothic tracery bays)
  const qCount = 6;
  const qSpan = 1.48;
  const qCY = 0.823;
  for (let i = 0; i < qCount; i++) {
    const qx = -qSpan * 0.5 + (i / (qCount - 1)) * qSpan;
    // Outer Gothic circle ring
    addTorusRingZ(b, qx, qCY, cz, 0.056, 0.008, 8, 3);
    // 4 inward quatrefoil cusp lugs & central diamond cross stud
    for (const [dx, dy] of [
      [0.034, 0],
      [-0.034, 0],
      [0, 0.034],
      [0, -0.034],
    ] as const) {
      b.addBox(qx + dx - 0.010, qCY + dy - 0.010, cz - 0.011, qx + dx + 0.010, qCY + dy + 0.010, cz + 0.011);
    }
    b.addBox(qx - 0.013, qCY - 0.013, cz - 0.012, qx + 0.013, qCY + 0.013, cz + 0.012);
  }

  // 5. Lower Pointed Gothic Arch Tracery spanning paired baluster bays
  const stepX = balSpan / (balCount - 1);
  for (let i = 0; i < balCount - 1; i += 2) {
    const x0 = -balSpan * 0.5 + i * stepX;
    const x1 = x0 + stepX * 2;
    const xm = (x0 + x1) * 0.5;
    addSweptPlanarBar(
      b,
      [
        [x0, 0.145, cz],
        [xm, 0.295, cz],
        [x1, 0.145, cz],
      ],
      0.008,
      0.009,
      [0, 0, 1],
      false
    );
  }

  return b.build();
}

// ============================================================================
// 7. Heavy Double-Volute Limestone Console (`balc_bracket_scroll_heavy`)
// ============================================================================

function generateHeavyScrollBracket(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 0.28 (x: -0.14..+0.14), height 0.68 (y: 0..0.68), z: -0.06..+1.22

  // 1. Embedded Wall Anchor Block (z: -0.06..+0.10)
  b.addBeveledBox(0, 0.33, 0.02, 0.24, 0.64, 0.16, 0.008);

  // 2. Stepped Classical Beveled Top Abacus (y: 0.56..0.68, z: -0.06..+1.22)
  b.addBeveledBox(0, 0.578, 0.575, 0.236, 0.036, 1.24, 0.007);
  b.addBeveledBox(0, 0.616, 0.580, 0.258, 0.040, 1.26, 0.008);
  b.addBeveledBox(0, 0.658, 0.580, 0.280, 0.044, 1.28, 0.009);

  // 3. Deep S-Curve Double-Volute Console Body extruded along X
  const sCurvePoints = (t: number): [number, number] => {
    // Smooth classical ogee/S-scroll soffit from inner volute (y=0.06, z=0.22) to outer volute (y=0.45, z=1.12)
    const z = 0.20 + t * 0.92;
    const smooth = t * t * (3 - 2 * t);
    const sRipple = Math.sin(t * Math.PI * 2) * 0.028;
    const y = 0.065 + smooth * 0.385 + sRipple;
    return [y, z];
  };

  const bodyProfile: Vec2[] = [
    [0.562, 0.02],
    [0.025, 0.02],
    [0.025, 0.19],
  ];
  const sSteps = 10;
  for (let i = 0; i <= sSteps; i++) {
    bodyProfile.push(sCurvePoints(i / sSteps));
  }
  bodyProfile.push([0.520, 1.155], [0.562, 1.175]);
  addExtrudedProfileX(b, -0.104, 0.104, bodyProfile, true);

  // Raised beveled side cheek scrolls framing recessed side panels
  const cheekProfile: Vec2[] = [
    [0.550, 0.06],
    [0.090, 0.06],
    [0.090, 0.22],
  ];
  for (let i = 1; i < sSteps; i += 2) {
    const [sy, sz] = sCurvePoints(i / sSteps);
    cheekProfile.push([sy + 0.038, sz - 0.02]);
  }
  cheekProfile.push([0.510, 1.09], [0.550, 1.12]);
  addExtrudedProfileX(b, -0.120, -0.102, cheekProfile, true);
  addExtrudedProfileX(b, 0.102, 0.120, cheekProfile, true);

  // 4. Cylindrical Spiral Volute Rolls (Outer Grand Volute & Inner Wall Base Volute)
  // Outer cantilevered spiral volute at (y = 0.458, z = 1.110)
  addHorizontalCylinderX(b, -0.122, 0.122, 0.458, 1.110, 0.100, 0.100, 16, true);
  addHorizontalCylinderX(b, -0.132, 0.132, 0.458, 1.110, 0.068, 0.068, 14, true);
  addHorizontalCylinderX(b, -0.140, 0.140, 0.458, 1.110, 0.036, 0.036, 12, true);

  // Inner wall-base spiral volute at (y = 0.092, z = 0.195)
  addHorizontalCylinderX(b, -0.118, 0.118, 0.092, 0.195, 0.086, 0.086, 14, true);
  addHorizontalCylinderX(b, -0.128, 0.128, 0.092, 0.195, 0.056, 0.056, 12, true);
  addHorizontalCylinderX(b, -0.136, 0.136, 0.092, 0.195, 0.028, 0.028, 10, true);

  // 5. Fluted Soffit Ribs following the S-Curve Underside (3 parallel carved stone ribs)
  for (const rx of [-0.066, 0.0, 0.066]) {
    const ribPts: Vec3[] = [];
    for (let i = 0; i <= 7; i++) {
      const [sy, sz] = sCurvePoints(i / 7);
      ribPts.push([rx, sy - 0.006, sz + 0.008]);
    }
    addSweptPlanarBar(b, ribPts, 0.016, 0.018, [1, 0, 0], true);
  }

  // Carved central acanthus/bead medallions along the underside belly
  for (const t of [0.22, 0.44, 0.66, 0.85]) {
    const [sy, sz] = sCurvePoints(t);
    b.addBeveledBox(0, sy - 0.018, sz + 0.012, 0.052, 0.024, 0.062, 0.006);
  }

  return b.build();
}

// ============================================================================
// 8. Pierced Cast-Iron Triangular Truss Bracket (`balc_bracket_iron_truss`)
// ============================================================================

function generateIronTrussBracket(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 0.16 (x: -0.08..+0.08), height 0.64 (y: 0..0.64), z: -0.05..+1.20

  // 1. Bolted Cast-Iron Wall Mounting Flange Plate (z: -0.05..+0.03)
  b.addBeveledBox(0, 0.32, -0.010, 0.160, 0.640, 0.080, 0.008);
  // Central vertical flange spine rib
  b.addBox(-0.020, 0.020, 0.026, 0.020, 0.610, 0.052);
  // 8 proud hexagonal wall-anchor bolt heads on front of flange ears
  for (const by of [0.08, 0.24, 0.42, 0.56]) {
    for (const side of [-1, 1]) {
      addHorizontalCylinderZ(b, side * 0.052, by, 0.026, 0.048, 0.014, 0.014, 6, true);
    }
  }

  // 2. Top Horizontal Flanged T-Beam Chord (y: 0.565..0.640, z: 0.0..+1.20)
  b.addBeveledBox(0, 0.622, 0.595, 0.152, 0.036, 1.21, 0.006);
  b.addBox(-0.022, 0.565, 0.025, 0.022, 0.606, 1.185);
  // Outer cantilevered nose scroll boss at z = 1.17
  addHorizontalCylinderX(b, -0.056, 0.056, 0.568, 1.158, 0.036, 0.036, 10, true);

  // 3. Heavy Flanged Diagonal Lower Truss Chord (wall root -> outer tip)
  addRectStrut(b, [0, 0.048, 0.030], [0, 0.568, 1.155], 0.018, 0.058, [1, 0, 0], true);
  // Inner vertical stiffening flange web along diagonal chord
  addRectStrut(b, [0, 0.075, 0.042], [0, 0.578, 1.140], 0.026, 0.018, [1, 0, 0], true);

  // 4. Five Mathematically Tangent Cast-Iron Decorative Rings Filling the Triangular Web
  // Exact tangent circle chain inside the wedge bounded by y_top=0.565, z_wall=0.04, and diagonal
  const rings: Array<{ cy: number; cz: number; r: number; minor: number; segs: number }> = [
    { cy: 0.369, cz: 0.236, r: 0.186, minor: 0.014, segs: 16 },
    { cy: 0.438, cz: 0.553, r: 0.120, minor: 0.013, segs: 14 },
    { cy: 0.482, cz: 0.756, r: 0.078, minor: 0.012, segs: 12 },
    { cy: 0.511, cz: 0.890, r: 0.050, minor: 0.010, segs: 10 },
    { cy: 0.530, cz: 0.980, r: 0.032, minor: 0.009, segs: 8 },
  ];
  for (const ring of rings) {
    addTorusRingX(b, 0, ring.cy, ring.cz, ring.r, ring.minor, ring.segs, 4);
  }

  // Ornate inner concentric ring + 4 forged spokes + rosette hub inside the largest ring
  addTorusRingX(b, 0, 0.369, 0.236, 0.088, 0.010, 12, 4);
  addHorizontalCylinderX(b, -0.028, 0.028, 0.369, 0.236, 0.032, 0.024, 8, true);
  for (const [dy, dz] of [
    [0.180, 0],
    [-0.180, 0],
    [0, 0.180],
    [0, -0.180],
  ] as const) {
    addRectStrut(
      b,
      [0, 0.369, 0.236],
      [0, 0.369 + dy, 0.236 + dz],
      0.009,
      0.009,
      [1, 0, 0],
      false
    );
  }

  // Secondary rosette hub inside Ring 2
  addHorizontalCylinderX(b, -0.024, 0.024, 0.438, 0.553, 0.024, 0.018, 8, true);
  addRectStrut(b, [0, 0.320, 0.553], [0, 0.556, 0.553], 0.008, 0.009, [1, 0, 0], false);
  addRectStrut(b, [0, 0.438, 0.435], [0, 0.438, 0.671], 0.008, 0.009, [1, 0, 0], false);

  // Decorative cast-iron clamping collars at tangent junctions between rings
  for (const [ty, tz] of [
    [0.410, 0.425],
    [0.464, 0.672],
    [0.498, 0.835],
  ] as const) {
    b.addBeveledBox(0, ty, tz, 0.044, 0.032, 0.032, 0.005);
  }

  return b.build();
}

// ============================================================================
// 9. Art Deco Stepped Ziggurat Limestone Corbel (`balc_bracket_stepped_deco`)
// ============================================================================

function generateSteppedDecoBracket(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 0.24 (x: -0.12..+0.12), height 0.56 (y: 0..0.56), z: -0.06..+1.16

  // 1. Five Terraced Ziggurat Limestone Courses stepping boldly outward in Z and wider in X
  const courses: Array<{
    y0: number;
    y1: number;
    zEnd: number;
    width: number;
    flutes: number;
  }> = [
    { y0: 0.00, y1: 0.10, zEnd: 0.28, width: 0.128, flutes: 3 },
    { y0: 0.10, y1: 0.20, zEnd: 0.50, width: 0.152, flutes: 3 },
    { y0: 0.20, y1: 0.31, zEnd: 0.72, width: 0.176, flutes: 3 },
    { y0: 0.31, y1: 0.43, zEnd: 0.94, width: 0.198, flutes: 3 },
    { y0: 0.43, y1: 0.56, zEnd: 1.148, width: 0.220, flutes: 3 },
  ];

  for (let i = 0; i < courses.length; i++) {
    const c = courses[i];
    const h = c.y1 - c.y0;
    const cy = (c.y0 + c.y1) * 0.5;
    const zStart = -0.06;
    const d = c.zEnd - zStart;
    const cz = (zStart + c.zEnd) * 0.5;

    // Main terraced ziggurat block with razor-crisp chamfered edges
    b.addBeveledBox(0, cy, cz, c.width, h, d, 0.007);

    // 3 sharp Art Deco vertical flutes / reeds on the front nose riser face
    const reedSpacing = (c.width * 0.56) / (c.flutes - 1);
    for (let f = 0; f < c.flutes; f++) {
      const fx = -c.width * 0.28 + f * reedSpacing;
      b.addBox(fx - 0.009, c.y0 + 0.008, c.zEnd - 0.004, fx + 0.009, c.y1 - 0.008, c.zEnd + 0.012);
    }

    // Underside longitudinal fluted soffit ribs on cantilevered step overhangs (courses 2..5)
    if (i >= 1) {
      const prevZ = courses[i - 1].zEnd;
      const overhangLen = c.zEnd - prevZ;
      const oz = (prevZ + c.zEnd) * 0.5;
      for (const side of [-1, 0, 1]) {
        const rx = side * (c.width * 0.28);
        b.addBeveledBox(rx, c.y0 - 0.006, oz, 0.024, 0.016, overhangLen - 0.02, 0.004);
      }

      // Crisp Art Deco stepped speed-line side relief fins on both flanks (strictly within ±0.12)
      const finLen = d * 0.72;
      const finCZ = c.zEnd - finLen * 0.5 - 0.03;
      for (const side of [-1, 1]) {
        b.addBox(
          side * (c.width * 0.5) - (side > 0 ? 0.004 : 0.010),
          cy - h * 0.20,
          finCZ - finLen * 0.5,
          side * (c.width * 0.5) + (side > 0 ? 0.010 : 0.004),
          cy + h * 0.20,
          finCZ + finLen * 0.5
        );
      }
    }
  }

  // 2. Top Bearing Cap Molding with Recessed Art Deco Reveal
  b.addBeveledBox(0, 0.546, 0.550, 0.240, 0.028, 1.22, 0.005);

  return b.build();
}

// ============================================================================
// 10. Romanesque / Brownstone Lion Block Console (`balc_bracket_lion_console`)
// ============================================================================

function generateLionConsoleBracket(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 0.30 (x: -0.15..+0.15), height 0.65 (y: 0..0.65), z: -0.06..+1.18

  // 1. Heavy Romanesque Stepped & Deep-Chamfered Corbel Block Profile (extruded along X)
  const blockProfile: Vec2[] = [
    [0.540, -0.06],
    [0.000, -0.06],
    [0.000, 0.22], // course 1 base
    [0.085, 0.32], // deep 45-deg Romanesque chamfer
    [0.145, 0.32],
    [0.145, 0.50], // course 2 step
    [0.240, 0.62], // deep chamfer 2
    [0.305, 0.62],
    [0.305, 0.82], // course 3 step
    [0.395, 0.94], // deep chamfer 3
    [0.440, 0.94],
    [0.440, 1.09], // front nose pedestal
    [0.540, 1.15],
  ];
  addExtrudedProfileX(b, -0.126, 0.126, blockProfile, true);

  // 2. Heavy Overhanging Molded Brownstone Top Abacus (y: 0.525..0.650)
  b.addBeveledBox(0, 0.545, 0.555, 0.268, 0.042, 1.21, 0.008);
  b.addBeveledBox(0, 0.592, 0.560, 0.292, 0.052, 1.23, 0.009);
  b.addBeveledBox(0, 0.634, 0.560, 0.300, 0.032, 1.24, 0.007);

  // 3. Rusticated Side Ashlar Cheek Bosses & Carved Romanesque Side Rosettes
  for (const side of [-1, 1]) {
    const sx = side * 0.134;
    // Stepped rusticated side blocks
    b.addBeveledBox(sx, 0.445, 0.56, 0.022, 0.120, 0.94, 0.006);
    b.addBeveledBox(sx, 0.285, 0.34, 0.022, 0.115, 0.56, 0.006);
    // Carved circular Romanesque rosette boss on each side cheek
    const rx0 = side > 0 ? 0.126 : -0.150;
    const rx1 = side > 0 ? 0.150 : -0.126;
    addHorizontalCylinderX(b, rx0, rx1, 0.445, 0.64, 0.052, 0.042, 8, true);
  }

  // 4. Underside Guttae / Corbel Drop Lugs under the Stepped Courses
  for (const [uy, uz] of [
    [0.145, 0.41],
    [0.305, 0.72],
    [0.440, 1.01],
  ] as const) {
    for (const gx of [-0.072, 0.0, 0.072]) {
      b.addBeveledBox(gx, uy - 0.012, uz, 0.044, 0.026, 0.088, 0.006);
    }
  }

  // 5. Carved Geometric Romanesque Lion-Mask / Heraldic Boss Relief on Front Nose (z: 1.08..1.18)
  const fCY = 0.455;
  const fCZ = 1.112;
  // Framed escutcheon relief backing plate
  b.addBeveledBox(0, fCY, fCZ, 0.215, 0.165, 0.055, 0.009);
  // Radial stylized carved lion-mane stone wedges (8 bold geometric mane locks)
  const maneCount = 8;
  for (let i = 0; i < maneCount; i++) {
    const a = (i / maneCount) * Math.PI * 2 + Math.PI / 8;
    const mx = Math.cos(a) * 0.068;
    const my = fCY + Math.sin(a) * 0.056;
    b.addBeveledBox(mx, my, fCZ + 0.028, 0.036, 0.036, 0.034, 0.007);
  }
  // Sculpted lion brow ridge, nose keystone, cheeks & chin boss
  b.addBeveledBox(0, fCY + 0.030, fCZ + 0.042, 0.095, 0.028, 0.036, 0.006); // brow
  b.addBeveledBox(0, fCY + 0.002, fCZ + 0.048, 0.034, 0.052, 0.038, 0.006); // nose bridge
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.036, fCY - 0.018, fCZ + 0.042, 0.038, 0.034, 0.034, 0.006); // cheeks
  }
  b.addBeveledBox(0, fCY - 0.048, fCZ + 0.038, 0.058, 0.026, 0.032, 0.006); // jaw/chin

  return b.build();
}

// ============================================================================
// 11. Iconic NYC Exterior Iron Fire Escape Landing + Full-Story Stair (`fire_escape_nyc_landing`)
// ============================================================================

function generateNycFireEscapeLanding(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 2.6 (x: -1.30..+1.30), height 3.35 (y: 0..3.35), z: -0.06..+1.15
  const halfW = 1.30;
  const deckY0 = 0.34;
  const deckY1 = 0.39;
  const zBack = 0.02;
  const zFront = 1.14;
  const railTopY = 1.36;

  // 1. Three Heavy Iron Wall Cantilever Support Beams & Diagonal Under-Braces (y: 0..0.34)
  for (const bx of [-1.22, 0.0, 1.22]) {
    // Wall anchor flange plate extending into embed zone z = -0.06..+0.025
    b.addBox(bx - 0.045, 0.000, -0.060, bx + 0.045, 0.380, 0.025);
    // Horizontal cantilever I-beam support arm
    b.addBox(bx - 0.024, 0.285, 0.015, bx + 0.024, deckY0, zFront);
    b.addBox(bx - 0.038, 0.315, 0.015, bx + 0.038, deckY0, zFront);
    // Diagonal iron knee-brace strut
    addRectStrut(b, [bx, 0.035, 0.020], [bx, 0.300, 0.980], 0.018, 0.018, [1, 0, 0], true);
  }

  // 2. Slatted Iron Grate Landing Platform (y: 0.34..0.39)
  // Perimeter angle-iron frame rim
  b.addBox(-halfW, deckY0, zFront - 0.045, halfW, deckY1 + 0.015, zFront);
  b.addBox(-halfW, deckY0, zBack, halfW, deckY1 + 0.015, zBack + 0.045);
  b.addBox(-halfW, deckY0, zBack, -halfW + 0.045, deckY1 + 0.015, zFront);
  b.addBox(halfW - 0.045, deckY0, zBack, halfW, deckY1 + 0.015, zFront);

  // 8 longitudinal open iron grate slats along X
  const slatCount = 8;
  for (let i = 0; i < slatCount; i++) {
    const sz = zBack + 0.09 + (i / (slatCount - 1)) * (zFront - zBack - 0.18);
    b.addBox(-halfW + 0.04, deckY0 + 0.006, sz - 0.012, halfW - 0.04, deckY1, sz + 0.012);
  }
  // 4 transverse under-grate iron cross-bearers
  for (const cx of [-0.78, -0.26, 0.26, 0.78]) {
    b.addBox(cx - 0.012, deckY0, zBack + 0.04, cx + 0.012, deckY0 + 0.032, zFront - 0.04);
  }

  // 3. Perimeter Picket Railing with Iconic NYC X-Braces (y: 0.39..1.36)
  // Corner & intermediate square stanchion posts
  const frontPosts = [-1.275, -0.425, 0.425, 1.275];
  for (const px of frontPosts) {
    b.addBox(px - 0.020, deckY1, zFront - 0.040, px + 0.020, railTopY + 0.025, zFront);
  }
  for (const side of [-1, 1]) {
    const px = side * 1.275;
    b.addBox(px - 0.020, deckY1, zBack, px + 0.020, railTopY + 0.025, zBack + 0.040);
  }
  // Top handrail & lower horizontal rail (front + left/right returns)
  for (const ry of [0.48, railTopY]) {
    b.addBox(-halfW, ry - 0.018, zFront - 0.038, halfW, ry + 0.018, zFront);
    b.addBox(-halfW, ry - 0.018, zBack, -halfW + 0.038, ry + 0.018, zFront);
    b.addBox(halfW - 0.038, ry - 0.018, zBack, halfW, ry + 0.018, zFront);
  }
  // Front vertical iron pickets (11 pickets)
  const frontPicketCount = 11;
  for (let i = 0; i < frontPicketCount; i++) {
    const px = -1.14 + (i / (frontPicketCount - 1)) * 2.28;
    b.addBox(px - 0.008, 0.48, zFront - 0.026, px + 0.008, railTopY, zFront - 0.010);
  }
  // Side return vertical pickets (3 per side)
  for (const side of [-1, 1]) {
    const rx = side * (halfW - 0.019);
    for (let i = 0; i < 3; i++) {
      const pz = zBack + 0.25 + i * 0.30;
      b.addBox(rx - 0.008, 0.48, pz - 0.008, rx + 0.008, railTopY, pz + 0.008);
    }
    // Side return X-brace flat iron straps
    addRectStrut(b, [rx, 0.50, zBack + 0.04], [rx, railTopY - 0.02, zFront - 0.04], 0.009, 0.008, [1, 0, 0], false);
    addRectStrut(b, [rx, railTopY - 0.02, zBack + 0.04], [rx, 0.50, zFront - 0.04], 0.009, 0.008, [1, 0, 0], false);
  }
  // Front 3 bays X-brace diagonal iron straps
  for (let bay = 0; bay < 3; bay++) {
    const x0 = frontPosts[bay] + 0.02;
    const x1 = frontPosts[bay + 1] - 0.02;
    const rz = zFront - 0.019;
    addRectStrut(b, [x0, 0.50, rz], [x1, railTopY - 0.02, rz], 0.010, 0.008, [0, 0, 1], false);
    addRectStrut(b, [x0, railTopY - 0.02, rz], [x1, 0.50, rz], 0.010, 0.008, [0, 0, 1], false);
  }

  // 4. Diagonal Open-Tread Iron Staircase Rising One Full Story (y: 0.38 -> 3.35)
  const stairX0 = -1.06;
  const stairX1 = 1.16;
  const stairY0 = 0.38;
  const stairY1 = 3.29;
  const stairZInner = 0.56;
  const stairZOuter = 1.04;

  // Twin flat-bar iron stair stringers (inner & outer)
  for (const sz of [stairZInner, stairZOuter]) {
    addRectStrut(b, [stairX0, stairY0, sz], [stairX1, stairY1, sz], 0.052, 0.012, [0, 0, 1], true);
  }

  // 11 Open-Tread Slatted Iron Stair Steps evenly spaced up the full story
  const treadCount = 11;
  for (let i = 1; i <= treadCount; i++) {
    const t = i / (treadCount + 0.5);
    const tx = stairX0 + t * (stairX1 - stairX0);
    const ty = stairY0 + t * (stairY1 - stairY0);
    // Double open-grate iron tread slats per step
    b.addBox(tx - 0.080, ty - 0.014, stairZInner + 0.01, tx - 0.008, ty + 0.010, stairZOuter - 0.01);
    b.addBox(tx + 0.008, ty - 0.014, stairZInner + 0.01, tx + 0.080, ty + 0.010, stairZOuter - 0.01);
  }

  // Angled Iron Stair Handrails + Diagonal Mid-Guard Rail + Vertical Stanchions
  const handOffsetY = 0.84;
  for (const sz of [stairZInner, stairZOuter]) {
    // Clamp top handrail y cleanly below 3.35 so asset stays within declared bounds
    const topEndT = Math.min(1.0, (3.32 - (stairY0 + handOffsetY)) / (stairY1 - stairY0));
    const hx1 = stairX0 + topEndT * (stairX1 - stairX0);
    const hy1 = stairY0 + handOffsetY + topEndT * (stairY1 - stairY0);
    addRectStrut(b, [stairX0, stairY0 + handOffsetY, sz], [hx1, hy1, sz], 0.015, 0.015, [0, 0, 1], true);
    // Mid-height parallel safety rail along stair
    const midEndT = Math.min(1.0, (3.32 - (stairY0 + handOffsetY * 0.52)) / (stairY1 - stairY0));
    addRectStrut(
      b,
      [stairX0, stairY0 + handOffsetY * 0.52, sz],
      [stairX0 + midEndT * (stairX1 - stairX0), stairY0 + handOffsetY * 0.52 + midEndT * (stairY1 - stairY0), sz],
      0.010,
      0.010,
      [0, 0, 1],
      true
    );
    // 4 vertical handrail stanchion posts connecting stringer to angled handrail
    for (const frac of [0.04, 0.34, 0.64, topEndT]) {
      const px = stairX0 + frac * (stairX1 - stairX0);
      const py0 = stairY0 + frac * (stairY1 - stairY0);
      const py1 = Math.min(3.32, py0 + handOffsetY);
      b.addBox(px - 0.012, py0, sz - 0.012, px + 0.012, py1, sz + 0.012);
    }
  }

  // Top stair anchor header bar bridging stringers at y = 3.28..3.345
  b.addBox(stairX1 - 0.035, 3.28, stairZInner - 0.015, stairX1 + 0.035, 3.345, stairZOuter + 0.015);

  return b.build();
}

// ============================================================================
// 12. Lower-Story NYC Fire Escape + Counterbalance Drop Ladder (`fire_escape_drop_ladder`)
// ============================================================================

function generateFireEscapeDropLadder(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width 2.5 (x: -1.25..+1.25), height 2.9 (y: 0..2.90), z: -0.06..+1.10
  const halfW = 1.25;
  const deckY0 = 0.34;
  const deckY1 = 0.39;
  const zBack = 0.02;
  const zFront = 1.00;
  const railTopY = 1.35;

  // 1. Three Heavy Iron Wall Cantilever Support Beams & Diagonal Under-Braces
  for (const bx of [-1.17, 0.0, 1.17]) {
    b.addBox(bx - 0.045, 0.020, -0.060, bx + 0.045, 0.380, 0.025);
    b.addBox(bx - 0.024, 0.285, 0.015, bx + 0.024, deckY0, zFront);
    b.addBox(bx - 0.038, 0.315, 0.015, bx + 0.038, deckY0, zFront);
    addRectStrut(b, [bx, 0.050, 0.020], [bx, 0.300, 0.880], 0.018, 0.018, [1, 0, 0], true);
  }

  // 2. Slatted Iron Grate Landing Platform (y: 0.34..0.39)
  b.addBox(-halfW, deckY0, zFront - 0.045, halfW, deckY1 + 0.015, zFront);
  b.addBox(-halfW, deckY0, zBack, halfW, deckY1 + 0.015, zBack + 0.045);
  b.addBox(-halfW, deckY0, zBack, -halfW + 0.045, deckY1 + 0.015, zFront);
  b.addBox(halfW - 0.045, deckY0, zBack, halfW, deckY1 + 0.015, zFront);

  // 7 longitudinal iron grate slats
  const slatCount = 7;
  for (let i = 0; i < slatCount; i++) {
    const sz = zBack + 0.09 + (i / (slatCount - 1)) * (zFront - zBack - 0.18);
    b.addBox(-halfW + 0.04, deckY0 + 0.006, sz - 0.012, halfW - 0.04, deckY1, sz + 0.012);
  }
  // 4 transverse under-grate cross-bearers
  for (const cx of [-0.74, -0.25, 0.25, 0.74]) {
    b.addBox(cx - 0.012, deckY0, zBack + 0.04, cx + 0.012, deckY0 + 0.032, zFront - 0.04);
  }

  // 3. Perimeter Picket Railing with X-Braces (y: 0.39..1.35)
  const frontPosts = [-1.225, -0.41, 0.41, 1.225];
  for (const px of frontPosts) {
    b.addBox(px - 0.020, deckY1, zFront - 0.040, px + 0.020, railTopY + 0.025, zFront);
  }
  for (const side of [-1, 1]) {
    const px = side * 1.225;
    b.addBox(px - 0.020, deckY1, zBack, px + 0.020, railTopY + 0.025, zBack + 0.040);
  }
  for (const ry of [0.48, railTopY]) {
    b.addBox(-halfW, ry - 0.018, zFront - 0.038, halfW, ry + 0.018, zFront);
    b.addBox(-halfW, ry - 0.018, zBack, -halfW + 0.038, ry + 0.018, zFront);
    b.addBox(halfW - 0.038, ry - 0.018, zBack, halfW, ry + 0.018, zFront);
  }
  // Front vertical iron pickets (10 pickets)
  const frontPicketCount = 10;
  for (let i = 0; i < frontPicketCount; i++) {
    const px = -1.08 + (i / (frontPicketCount - 1)) * 2.16;
    b.addBox(px - 0.008, 0.48, zFront - 0.026, px + 0.008, railTopY, zFront - 0.010);
  }
  // Side return vertical pickets (3 per side) + X-braces
  for (const side of [-1, 1]) {
    const rx = side * (halfW - 0.019);
    for (let i = 0; i < 3; i++) {
      const pz = zBack + 0.22 + i * 0.26;
      b.addBox(rx - 0.008, 0.48, pz - 0.008, rx + 0.008, railTopY, pz + 0.008);
    }
    addRectStrut(b, [rx, 0.50, zBack + 0.04], [rx, railTopY - 0.02, zFront - 0.04], 0.009, 0.008, [1, 0, 0], false);
    addRectStrut(b, [rx, railTopY - 0.02, zBack + 0.04], [rx, 0.50, zFront - 0.04], 0.009, 0.008, [1, 0, 0], false);
  }
  // Front 3 bays X-braces
  for (let bay = 0; bay < 3; bay++) {
    const x0 = frontPosts[bay] + 0.02;
    const x1 = frontPosts[bay + 1] - 0.02;
    const rz = zFront - 0.019;
    addRectStrut(b, [x0, 0.50, rz], [x1, railTopY - 0.02, rz], 0.010, 0.008, [0, 0, 1], false);
    addRectStrut(b, [x0, railTopY - 0.02, rz], [x1, 0.50, rz], 0.010, 0.008, [0, 0, 1], false);
  }

  // 4. Vertical Counterbalance Iron Drop Ladder with 10 Rungs (x: +0.54..+1.02, y: 0.0..2.90, z: 1.01..1.10)
  const ladX0 = 0.56;
  const ladX1 = 1.02;
  const ladZ = 1.055;

  // Twin vertical flat-bar ladder stiles (y: 0.0..2.90)
  for (const lx of [ladX0, ladX1]) {
    b.addBox(lx - 0.014, 0.000, ladZ - 0.032, lx + 0.014, 2.900, ladZ + 0.032);
    // Bottom flared iron stop-shoes
    b.addBox(lx - 0.022, 0.000, ladZ - 0.044, lx + 0.022, 0.036, ladZ + 0.044);
  }
  // Top ladder crossbar cap at y = 2.86..2.90
  b.addBox(ladX0 - 0.016, 2.860, ladZ - 0.024, ladX1 + 0.016, 2.900, ladZ + 0.024);

  // Exactly 10 horizontal round iron ladder rungs evenly spaced from y = 0.16 to y = 2.68
  const rungCount = 10;
  for (let i = 0; i < rungCount; i++) {
    const ry = 0.16 + (i / (rungCount - 1)) * 2.52;
    addHorizontalCylinderX(b, ladX0, ladX1, ry, ladZ, 0.014, 0.014, 6, false);
  }

  // 5. Side Guide Brackets, Vertical Guide Mast & Counterbalance Mechanism
  // Twin vertical guide rail channels clamping the drop ladder at deck & rail levels
  for (const gy of [0.38, 1.32, 2.15]) {
    // Wrap-around U-yoke guide brackets around left & right ladder stiles
    for (const lx of [ladX0, ladX1]) {
      const sideSign = lx === ladX0 ? -1 : 1;
      // Standoff bracket arm from railing front (z=0.98) to ladder outer face (z=1.10)
      b.addBox(
        lx + sideSign * 0.014,
        gy - 0.024,
        zFront - 0.025,
        lx + sideSign * 0.044,
        gy + 0.024,
        1.100
      );
      // Outer guide keeper strap across front of ladder stile
      b.addBox(lx - 0.024, gy - 0.022, 1.084, lx + 0.024, gy + 0.022, 1.100);
    }
  }
  // Upper vertical guide frame posts extending above railing to hold upper guide yoke & pulley (y: 1.35..2.38)
  for (const lx of [ladX0 - 0.030, ladX1 + 0.030]) {
    b.addBox(lx - 0.014, railTopY, zFront - 0.036, lx + 0.014, 2.380, zFront);
  }
  // Diagonal brace stabilizing the tall upper guide mast back to the wall-return rail
  addRectStrut(b, [ladX1 + 0.030, 2.32, zFront - 0.018], [halfW - 0.02, railTopY, zBack + 0.12], 0.012, 0.012, [1, 0, 0], true);
  // Top guide crossbar connecting the two guide mast uprights
  b.addBox(ladX0 - 0.044, 2.340, zFront - 0.036, ladX1 + 0.044, 2.380, zFront);

  // Counterbalance Pivot Arm, Sheave Pulley Wheel & Cast-Iron Counterweight Drum
  const pivotX = ladX0 - 0.030;
  const pivotY = 2.350;
  const pivotZ = zFront - 0.018;
  // Guide sheave pulley wheel at top of left guide mast
  addHorizontalCylinderZ(b, pivotX, pivotY, pivotZ - 0.026, pivotZ + 0.026, 0.068, 0.068, 10, true);
  // Counterbalance cable/lever arm extending left to heavy cast-iron counterweight block
  addRectStrut(b, [pivotX, pivotY, pivotZ], [0.16, 2.52, 0.84], 0.012, 0.014, [0, 0, 1], true);
  // Hanging counterweight rod + heavy beveled cast-iron counterweight cylinder
  b.addBox(0.150, 1.720, 0.830, 0.170, 2.520, 0.850);
  b.addCylinder(0.160, 0.840, 1.460, 1.820, 0.078, 0.078, 10, true, true);

  return b.build();
}

// ============================================================================
// Exported 1900s Balconies, Corbel Brackets & NYC Fire Escapes Catalog Entries
// ============================================================================

export const HIST_BALCONIES_AND_IRONWORK: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'balc_rail_beaux_arts_belly',
      name: 'Beaux-Arts Curved French Belly Wrought-Iron Railing',
      category: 'balcony_railing',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'wrought_iron'],
      eraRange: [1865, 1925],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_rail_beaux_arts_belly',
        params: {},
      },
      bounds: { width: 2.0, height: 1.08, depth: 0.24 },
      embedDepth: 0,
      protrusionDepth: 0.24,
      sockets: [],
      defaultColor: [0.11, 0.12, 0.13],
      roughness: 0.36,
      metalness: 0.86,
    },
    generate: () => generateBeauxArtsBellyRailing(),
  },
  {
    manifest: {
      id: 'balc_rail_stone_balustrade',
      name: 'Classical Carved Limestone Vase Balustrade',
      category: 'balcony_railing',
      tags: ['historical', '1900s', 'beaux_arts', 'italianate', 'stone'],
      eraRange: [1860, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_rail_stone_balustrade',
        params: {},
      },
      bounds: { width: 2.0, height: 1.06, depth: 0.24 },
      embedDepth: 0,
      protrusionDepth: 0.24,
      sockets: [],
      defaultColor: [0.80, 0.76, 0.69],
      roughness: 0.82,
      metalness: 0.0,
    },
    generate: () => generateStoneBalustrade(),
  },
  {
    manifest: {
      id: 'balc_rail_art_deco_geo',
      name: '1920s Art Deco Chevron & Sunburst Wrought-Iron Railing',
      category: 'balcony_railing',
      tags: ['historical', '1920s', 'art_deco', 'wrought_iron'],
      eraRange: [1920, 1942],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_rail_art_deco_geo',
        params: {},
      },
      bounds: { width: 2.0, height: 1.08, depth: 0.12 },
      embedDepth: 0,
      protrusionDepth: 0.12,
      sockets: [],
      defaultColor: [0.16, 0.14, 0.11],
      roughness: 0.34,
      metalness: 0.84,
    },
    generate: () => generateArtDecoGeoRailing(),
  },
  {
    manifest: {
      id: 'balc_rail_juliet_scroll',
      name: 'Parisian Edwardian Lyre-Scroll Juliet Railing',
      category: 'balcony_railing',
      tags: ['historical', '1900s', 'edwardian', 'brownstone', 'wrought_iron'],
      eraRange: [1870, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_rail_juliet_scroll',
        params: {},
      },
      bounds: { width: 1.85, height: 1.05, depth: 0.14 },
      embedDepth: 0,
      protrusionDepth: 0.14,
      sockets: [],
      defaultColor: [0.10, 0.11, 0.12],
      roughness: 0.40,
      metalness: 0.85,
    },
    generate: () => generateJulietScrollRailing(),
  },
  {
    manifest: {
      id: 'balc_rail_greek_key',
      name: 'Neoclassical Cast-Iron Greek-Key Meander Railing',
      category: 'balcony_railing',
      tags: ['historical', '1900s', 'chicago_school', 'classical', 'cast_iron'],
      eraRange: [1880, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_rail_greek_key',
        params: {},
      },
      bounds: { width: 2.0, height: 1.08, depth: 0.12 },
      embedDepth: 0,
      protrusionDepth: 0.12,
      sockets: [],
      defaultColor: [0.13, 0.14, 0.14],
      roughness: 0.42,
      metalness: 0.82,
    },
    generate: () => generateGreekKeyRailing(),
  },
  {
    manifest: {
      id: 'balc_rail_victorian_spear',
      name: 'Gothic Victorian Spear-Tip & Quatrefoil Iron Railing',
      category: 'balcony_railing',
      tags: ['historical', '1900s', 'romanesque', 'italianate', 'wrought_iron'],
      eraRange: [1865, 1920],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_rail_victorian_spear',
        params: {},
      },
      bounds: { width: 2.0, height: 1.12, depth: 0.12 },
      embedDepth: 0,
      protrusionDepth: 0.12,
      sockets: [],
      defaultColor: [0.11, 0.11, 0.12],
      roughness: 0.44,
      metalness: 0.84,
    },
    generate: () => generateVictorianSpearRailing(),
  },
  {
    manifest: {
      id: 'balc_bracket_scroll_heavy',
      name: 'Beaux-Arts Double-Volute Scrolled Limestone Balcony Console',
      category: 'balcony_bracket',
      tags: ['historical', '1900s', 'beaux_arts', 'italianate', 'stone'],
      eraRange: [1865, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_bracket_scroll_heavy',
        params: {},
      },
      bounds: { width: 0.28, height: 0.68, depth: 1.28 },
      embedDepth: 0.06,
      protrusionDepth: 1.22,
      sockets: [],
      defaultColor: [0.79, 0.75, 0.68],
      roughness: 0.80,
      metalness: 0.0,
    },
    generate: () => generateHeavyScrollBracket(),
  },
  {
    manifest: {
      id: 'balc_bracket_iron_truss',
      name: 'Pierced Victorian Cast-Iron Tangent-Ring Truss Bracket',
      category: 'balcony_bracket',
      tags: ['historical', '1900s', 'cast_iron', 'edwardian', 'wrought_iron'],
      eraRange: [1870, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_bracket_iron_truss',
        params: {},
      },
      bounds: { width: 0.16, height: 0.64, depth: 1.25 },
      embedDepth: 0.05,
      protrusionDepth: 1.20,
      sockets: [],
      defaultColor: [0.13, 0.14, 0.15],
      roughness: 0.42,
      metalness: 0.85,
    },
    generate: () => generateIronTrussBracket(),
  },
  {
    manifest: {
      id: 'balc_bracket_stepped_deco',
      name: '1920s Art Deco Fluted Ziggurat Limestone Cantilever Corbel',
      category: 'balcony_bracket',
      tags: ['historical', '1920s', 'art_deco', 'chicago_school', 'stone'],
      eraRange: [1920, 1942],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_bracket_stepped_deco',
        params: {},
      },
      bounds: { width: 0.24, height: 0.56, depth: 1.22 },
      embedDepth: 0.06,
      protrusionDepth: 1.16,
      sockets: [],
      defaultColor: [0.82, 0.78, 0.71],
      roughness: 0.78,
      metalness: 0.0,
    },
    generate: () => generateSteppedDecoBracket(),
  },
  {
    manifest: {
      id: 'balc_bracket_lion_console',
      name: 'Romanesque Brownstone Stepped Lion-Relief Console',
      category: 'balcony_bracket',
      tags: ['historical', '1900s', 'romanesque', 'brownstone', 'stone'],
      eraRange: [1860, 1920],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_bracket_lion_console',
        params: {},
      },
      bounds: { width: 0.30, height: 0.65, depth: 1.24 },
      embedDepth: 0.06,
      protrusionDepth: 1.18,
      sockets: [],
      defaultColor: [0.46, 0.33, 0.27],
      roughness: 0.86,
      metalness: 0.0,
    },
    generate: () => generateLionConsoleBracket(),
  },
  {
    manifest: {
      id: 'fire_escape_nyc_landing',
      name: 'NYC Cast-Iron Fire Escape Landing & Full-Story Staircase',
      category: 'fire_escape',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'edwardian', 'chicago_school'],
      eraRange: [1875, 1935],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'fire_escape_nyc_landing',
        params: {},
      },
      bounds: { width: 2.6, height: 3.35, depth: 1.15 },
      embedDepth: 0.06,
      protrusionDepth: 1.15,
      sockets: [],
      defaultColor: [0.10, 0.11, 0.12],
      roughness: 0.48,
      metalness: 0.80,
    },
    generate: () => generateNycFireEscapeLanding(),
  },
  {
    manifest: {
      id: 'fire_escape_drop_ladder',
      name: 'NYC Lower-Story Fire Escape Landing & Counterbalance Drop Ladder',
      category: 'fire_escape',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'edwardian'],
      eraRange: [1875, 1935],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'fire_escape_drop_ladder',
        params: {},
      },
      bounds: { width: 2.5, height: 2.9, depth: 1.10 },
      embedDepth: 0.06,
      protrusionDepth: 1.10,
      sockets: [],
      defaultColor: [0.10, 0.11, 0.12],
      roughness: 0.48,
      metalness: 0.80,
    },
    generate: () => generateFireEscapeDropLadder(),
  },
];
