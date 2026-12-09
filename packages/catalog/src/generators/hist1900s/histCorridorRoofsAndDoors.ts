import {
  MeshBuilder,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

// ============================================================================
// Shared Architectural Micro-Geometry Helpers (Right-Handed Y-Up, CCW Outward)
// ============================================================================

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

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale3(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-9) return [0, 1, 0];
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * Extrude a closed 2D `[y, z]` cross-section along X from `x0` to `x1` (`x1 > x0`).
 * Automatically normalizes profile winding so all side quads and end caps face outward.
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

/** Emit a solid oriented box given center, right-handed orthonormal frame, and half-extents. */
function addOrientedBox(
  b: MeshBuilder,
  center: Vec3,
  axisX: Vec3,
  axisY: Vec3,
  axisZ: Vec3,
  hx: number,
  hy: number,
  hz: number
): void {
  if (hx <= 1e-6 || hy <= 1e-6 || hz <= 1e-6) return;
  const pt = (sx: number, sy: number, sz: number): Vec3 => [
    center[0] + sx * hx * axisX[0] + sy * hy * axisY[0] + sz * hz * axisZ[0],
    center[1] + sx * hx * axisX[1] + sy * hy * axisY[1] + sz * hz * axisZ[1],
    center[2] + sx * hx * axisX[2] + sy * hy * axisY[2] + sz * hz * axisZ[2],
  ];

  // +Z, -Z, +X, -X, +Y, -Y
  b.addQuad(pt(-1, -1, 1), pt(1, -1, 1), pt(1, 1, 1), pt(-1, 1, 1));
  b.addQuad(pt(1, -1, -1), pt(-1, -1, -1), pt(-1, 1, -1), pt(1, 1, -1));
  b.addQuad(pt(1, -1, 1), pt(1, -1, -1), pt(1, 1, -1), pt(1, 1, 1));
  b.addQuad(pt(-1, -1, -1), pt(-1, -1, 1), pt(-1, 1, 1), pt(-1, 1, -1));
  b.addQuad(pt(-1, 1, 1), pt(1, 1, 1), pt(1, 1, -1), pt(-1, 1, -1));
  b.addQuad(pt(-1, -1, -1), pt(1, -1, -1), pt(1, -1, 1), pt(-1, -1, 1));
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
  segments = 14,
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

/** Add a curved arch ring extruded along Z from `z0` to `z1` (`z1 > z0`). */
function addArchRingZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  z0: number,
  z1: number,
  startAngle: number,
  endAngle: number,
  segments = 14,
  capEnds = true
): void {
  if (z1 <= z0 + 1e-6 || rOuter <= rInner + 1e-6) return;
  const n = Math.max(2, segments);
  for (let i = 0; i < n; i++) {
    const a0 = startAngle + (i / n) * (endAngle - startAngle);
    const a1 = startAngle + ((i + 1) / n) * (endAngle - startAngle);
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const in0z0: Vec3 = [cx + c0 * rInner, cy + s0 * rInner, z0];
    const in1z0: Vec3 = [cx + c1 * rInner, cy + s1 * rInner, z0];
    const out0z0: Vec3 = [cx + c0 * rOuter, cy + s0 * rOuter, z0];
    const out1z0: Vec3 = [cx + c1 * rOuter, cy + s1 * rOuter, z0];

    const in0z1: Vec3 = [cx + c0 * rInner, cy + s0 * rInner, z1];
    const in1z1: Vec3 = [cx + c1 * rInner, cy + s1 * rInner, z1];
    const out0z1: Vec3 = [cx + c0 * rOuter, cy + s0 * rOuter, z1];
    const out1z1: Vec3 = [cx + c1 * rOuter, cy + s1 * rOuter, z1];

    // +Z front face, -Z back face
    b.addQuad(in0z1, out0z1, out1z1, in1z1);
    b.addQuad(out0z0, in0z0, in1z0, out1z0);
    // Outer curved extrados
    b.addQuad(out0z0, out1z0, out1z1, out0z1);
    // Inner curved intrados
    b.addQuad(in1z0, in0z0, in0z1, in1z1);

    if (capEnds && i === 0) {
      b.addQuad(in0z0, out0z0, out0z1, in0z1);
    }
    if (capEnds && i === n - 1) {
      b.addQuad(out1z0, in1z0, in1z1, out1z1);
    }
  }
}

/**
 * Sweep a circular tube along a 3D polyline using parallel-transport (Bishop) frames.
 * Produces smooth, watertight curved pipes, gooseneck conduits, and tubular pull handles.
 */
function addTubePath(
  b: MeshBuilder,
  points: readonly Vec3[],
  radius: number | readonly number[],
  segments = 10,
  capStart = true,
  capEnd = true
): void {
  if (points.length < 2) return;
  const nPts = points.length;
  const nSeg = Math.max(4, segments);

  // Compute unit tangents at each sample point
  const tangents: Vec3[] = [];
  for (let i = 0; i < nPts; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(nPts - 1, i + 1)];
    tangents.push(normalize3(sub3(next, prev)));
  }

  // Build parallel-transport normal/binormal frames (N x B = T)
  const normals: Vec3[] = [];
  const binormals: Vec3[] = [];
  const t0 = tangents[0];
  const ref: Vec3 = Math.abs(t0[0]) < 0.85 ? [1, 0, 0] : [0, 1, 0];
  let currN = normalize3(cross3(ref, t0));
  let currB = normalize3(cross3(t0, currN));
  normals.push(currN);
  binormals.push(currB);

  for (let i = 1; i < nPts; i++) {
    const ti = tangents[i];
    // Project previous normal orthogonal to new tangent
    const proj = sub3(currN, scale3(ti, dot3(currN, ti)));
    const projLen = Math.hypot(proj[0], proj[1], proj[2]);
    currN = projLen > 1e-6 ? scale3(proj, 1 / projLen) : normalize3(cross3(currB, ti));
    currB = normalize3(cross3(ti, currN));
    normals.push(currN);
    binormals.push(currB);
  }

  const getR = (idx: number): number =>
    typeof radius === 'number' ? radius : radius[Math.min(idx, radius.length - 1)];

  const ringPt = (idx: number, segIdx: number): Vec3 => {
    const ang = (segIdx / nSeg) * Math.PI * 2;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const r = getR(idx);
    const p = points[idx];
    const n = normals[idx];
    const bi = binormals[idx];
    return [
      p[0] + r * (c * n[0] + s * bi[0]),
      p[1] + r * (c * n[1] + s * bi[1]),
      p[2] + r * (c * n[2] + s * bi[2]),
    ];
  };

  for (let i = 0; i < nPts - 1; i++) {
    for (let s = 0; s < nSeg; s++) {
      const sNext = (s + 1) % nSeg;
      const v00 = ringPt(i, s);
      const v01 = ringPt(i, sNext);
      const v11 = ringPt(i + 1, sNext);
      const v10 = ringPt(i + 1, s);
      b.addQuad(v00, v01, v11, v10);
    }
  }

  if (capStart && getR(0) > 1e-6) {
    const c0 = points[0];
    for (let s = 0; s < nSeg; s++) {
      const sNext = (s + 1) % nSeg;
      b.addFlatTri(c0, ringPt(0, sNext), ringPt(0, s));
    }
  }
  if (capEnd && getR(nPts - 1) > 1e-6) {
    const cLast = points[nPts - 1];
    for (let s = 0; s < nSeg; s++) {
      const sNext = (s + 1) % nSeg;
      b.addFlatTri(cLast, ringPt(nPts - 1, s), ringPt(nPts - 1, sNext));
    }
  }
}

/** Add a recessed & beveled door panel (front & back faces) inside a stile-and-rail bay. */
function addBeveledDoorPanel(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  thickness: number
): void {
  // Core recessed flat panel plate
  b.addBox(
    cx - w * 0.5,
    cy - h * 0.5,
    cz - thickness * 0.35,
    cx + w * 0.5,
    cy + h * 0.5,
    cz + thickness * 0.35
  );
  // Raised beveled center boss on both +Z and -Z faces
  const inset = Math.min(0.032, w * 0.14, h * 0.14);
  if (w - inset * 2 > 0.04 && h - inset * 2 > 0.04) {
    b.addBeveledBox(cx, cy, cz + thickness * 0.38, w - inset * 2, h - inset * 2, thickness * 0.28, 0.011);
    b.addBeveledBox(cx, cy, cz - thickness * 0.38, w - inset * 2, h - inset * 2, thickness * 0.28, 0.011);
  }
  // Perimeter bolection molding strips on +Z face
  const bw = 0.018;
  const bz0 = cz + thickness * 0.30;
  const bz1 = cz + thickness * 0.58;
  b.addBox(cx - w * 0.5, cy - h * 0.5, bz0, cx + w * 0.5, cy - h * 0.5 + bw, bz1);
  b.addBox(cx - w * 0.5, cy + h * 0.5 - bw, bz0, cx + w * 0.5, cy + h * 0.5, bz1);
  b.addBox(cx - w * 0.5, cy - h * 0.5 + bw, bz0, cx - w * 0.5 + bw, cy + h * 0.5 - bw, bz1);
  b.addBox(cx + w * 0.5 - bw, cy - h * 0.5 + bw, bz0, cx + w * 0.5, cy + h * 0.5 - bw, bz1);
}

/** Add a horizontal tilted louver slat facing `outwardNormal` (+Z or -Z). */
function addLouverSlatZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  width: number,
  depth: number,
  thickness: number,
  facingSign: 1 | -1,
  tiltRad = 0.58
): void {
  const eX: Vec3 = [1, 0, 0];
  const s = Math.sin(tiltRad) * facingSign;
  const c = Math.cos(tiltRad);
  // Slats shed rainwater downward toward the outward face
  const eY: Vec3 = [0, c, s];
  const eZ: Vec3 = [0, -s, c];
  addOrientedBox(b, [cx, cy, cz], eX, eY, eZ, width * 0.5, thickness * 0.5, depth * 0.5);
}

// ============================================================================
// 1. Recessed Main Street Double Commercial Door (`door_corridor_recessed_commercial`)
// ============================================================================

function generateRecessedCommercialDoor(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.55 x 2.75 x 0.44 | x: -0.775..+0.775, y: 0..2.75, z: -0.28..+0.16
  const hw = 0.775;
  const zBack = -0.28;
  const leafZ = -0.175;
  const transomY = 2.14;
  const openingTopY = 2.58;

  // 1. Chamfered Commercial Threshold Sill & Ribbed Anti-Slip Tread (y: 0..0.048)
  b.addBeveledBox(0, 0.022, -0.06, 1.55, 0.044, 0.40, 0.008);
  for (let i = 0; i < 3; i++) {
    const tz = 0.015 + i * 0.032;
    b.addBox(-0.66, 0.042, tz - 0.007, 0.66, 0.050, tz + 0.007);
  }

  // 2. Outer Timber Brick-Mold Casing & Restrained Drip-Cap Head Molding
  for (const side of [-1, 1]) {
    // Outer stepped casing jamb
    b.addBeveledBox(side * 0.725, 1.32, 0.02, 0.10, 2.60, 0.11, 0.009);
    // Inner bead casing fillet
    b.addBox(side * 0.665 - 0.016, 0.044, -0.02, side * 0.665 + 0.016, openingTopY, 0.055);
    // Plinth foot block at ground
    b.addBeveledBox(side * 0.720, 0.15, 0.032, 0.106, 0.24, 0.125, 0.008);
  }

  // Stepped restrained head lintel & projecting cornice drip-cap (y: 2.56..2.75, z: -0.26..+0.16)
  const headProfile: Vec2[] = [
    [2.56, zBack],
    [2.56, 0.055],
    [2.60, 0.075],
    [2.64, 0.095],
    [2.68, 0.145],
    [2.725, 0.160],
    [2.750, 0.135],
    [2.750, zBack],
  ];
  addExtrudedProfileX(b, -hw, hw, headProfile, true);

  // 3. Deep Recessed Dark-Timber Vestibule Jambs, Cheek Panels & Soffit
  for (const side of [-1, 1]) {
    const jx = side * 0.668;
    // Deep structural jamb liner
    b.addBox(jx - 0.024, 0.044, zBack, jx + 0.024, openingTopY, 0.03);
    // Decorative recessed vestibule cheek frame rails (visible in the deep dark-timber reveal)
    const innerFaceX = side * 0.642;
    const panelX0 = side < 0 ? innerFaceX : innerFaceX - 0.012;
    const panelX1 = side < 0 ? innerFaceX + 0.012 : innerFaceX;
    for (const ry of [0.16, 0.84, 1.98, 2.52]) {
      b.addBox(panelX0, ry - 0.032, -0.14, panelX1, ry + 0.032, 0.012);
    }
    for (const rz of [-0.13, -0.002]) {
      b.addBox(panelX0, 0.16, rz - 0.014, panelX1, 2.52, rz + 0.014);
    }
    // Door stop bead along jamb behind the door leaf
    b.addBox(side * 0.635 - 0.010, 0.044, leafZ - 0.048, side * 0.635 + 0.010, openingTopY, leafZ - 0.028);
  }
  // Recessed vestibule ceiling soffit panel
  b.addBox(-0.65, openingTopY - 0.022, zBack, 0.65, openingTopY + 0.018, 0.03);
  b.addBox(-0.61, openingTopY - 0.032, -0.13, 0.61, openingTopY - 0.020, 0.008);

  // 4. Clean Molded Transom Bar & 2-Lite Rectangular Transom Sash (y: 2.14..2.56)
  const transomProfile: Vec2[] = [
    [2.135, -0.24],
    [2.135, -0.055],
    [2.160, -0.038],
    [2.200, -0.038],
    [2.222, -0.068],
    [2.222, -0.24],
  ];
  addExtrudedProfileX(b, -0.65, 0.65, transomProfile, true);

  // Transom sash perimeter & single crisp center muntin (openings left OPEN for compiler glass!)
  const tZ = -0.17;
  b.addBox(-0.635, 2.22, tZ - 0.026, 0.635, 2.265, tZ + 0.026); // bottom sash rail
  b.addBox(-0.635, 2.525, tZ - 0.026, 0.635, 2.565, tZ + 0.026); // top sash rail
  for (const side of [-1, 1]) {
    b.addBox(side * 0.612 - 0.022, 2.265, tZ - 0.026, side * 0.612 + 0.022, 2.525, tZ + 0.026);
  }
  // Center vertical transom muntin dividing into 2 clean rectangular lites
  b.addBeveledBox(0, 2.395, tZ, 0.038, 0.265, 0.048, 0.006);
  // Subtle interior glazing bead trim around each of the 2 open transom lites
  for (const side of [-1, 1]) {
    const lx0 = side < 0 ? -0.590 : 0.019;
    const lx1 = side < 0 ? -0.019 : 0.590;
    b.addBox(lx0, 2.265, tZ - 0.014, lx1, 2.279, tZ + 0.014);
    b.addBox(lx0, 2.511, tZ - 0.014, lx1, 2.525, tZ + 0.014);
  }

  // 5. Recessed Double Commercial Door Leaves (y: 0.048..2.135, z = leafZ)
  // Molded vertical center astragal strip where leaves meet
  b.addBeveledBox(0, 1.09, leafZ + 0.026, 0.034, 2.08, 0.024, 0.005);
  b.addBox(-0.009, 0.05, leafZ - 0.028, 0.009, 2.13, leafZ + 0.018);

  for (const side of [-1, 1]) {
    const outerX = side * 0.632;
    const innerX = side * 0.012;
    const xMin = Math.min(outerX, innerX);
    const xMax = Math.max(outerX, innerX);
    const leafCX = (xMin + xMax) * 0.5;
    const leafW = xMax - xMin; // ~0.620
    const stileW = 0.098;

    // Outer stile & meeting stile
    b.addBox(xMin, 0.052, leafZ - 0.026, xMin + stileW, transomY - 0.006, leafZ + 0.026);
    b.addBox(xMax - stileW, 0.052, leafZ - 0.026, xMax, transomY - 0.006, leafZ + 0.026);

    // Bottom rail, middle lock rail, top rail
    b.addBox(xMin + stileW, 0.052, leafZ - 0.026, xMax - stileW, 0.22, leafZ + 0.026);
    b.addBox(xMin + stileW, 0.72, leafZ - 0.026, xMax - stileW, 0.85, leafZ + 0.026);
    b.addBox(xMin + stileW, 1.99, leafZ - 0.026, xMax - stileW, transomY - 0.006, leafZ + 0.026);

    // Lower beveled wood panel kickzone (y: 0.22..0.72)
    addBeveledDoorPanel(b, leafCX, 0.47, leafZ, leafW - stileW * 2, 0.50, 0.052);

    // Proud lower brass kickplate guard strip on front face (y: 0.062..0.198)
    b.addBeveledBox(leafCX, 0.130, leafZ + 0.029, leafW - 0.036, 0.132, 0.012, 0.003);

    // Upper glazed opening (y: 0.85..1.99) — LEFT COMPLETELY OPEN for compiler glass!
    // Crisp stepped glazing stop beads lining the 4 inner edges of the glass pocket
    const gx0 = xMin + stileW;
    const gx1 = xMax - stileW;
    b.addBox(gx0, 0.85, leafZ - 0.016, gx1, 0.872, leafZ + 0.018);
    b.addBox(gx0, 1.968, leafZ - 0.016, gx1, 1.99, leafZ + 0.018);
    b.addBox(gx0, 0.872, leafZ - 0.016, gx0 + 0.020, 1.968, leafZ + 0.018);
    b.addBox(gx1 - 0.020, 0.872, leafZ - 0.016, gx1, 1.968, leafZ + 0.018);

    // Vertical Brass Push-Pull Bar Hardware on outer/front face
    const pullX = side * 0.068;
    // Tall escutcheon backplate
    b.addBeveledBox(pullX, 1.12, leafZ + 0.030, 0.044, 0.54, 0.010, 0.003);
    // Cylindrical mounting standoffs (top & bottom)
    addHorizontalCylinderZ(b, pullX, 1.34, leafZ + 0.032, leafZ + 0.088, 0.011, 0.011, 8, true);
    addHorizontalCylinderZ(b, pullX, 0.90, leafZ + 0.032, leafZ + 0.088, 0.011, 0.011, 8, true);
    // Vertical brass pull bar + decorative end caps
    b.addCylinder(pullX, leafZ + 0.088, 0.875, 1.365, 0.012, 0.012, 10, true, true);
    b.addCylinder(pullX, leafZ + 0.088, 1.365, 1.382, 0.014, 0.008, 10, true, true);
    b.addCylinder(pullX, leafZ + 0.088, 0.858, 0.875, 0.008, 0.014, 10, true, true);
    // Deadbolt cylinder rosette below lock rail
    addHorizontalCylinderZ(b, pullX, 0.785, leafZ + 0.026, leafZ + 0.042, 0.016, 0.014, 10, true);

    // Interior horizontal crash/push bar subtly visible on -Z side
    b.addBox(xMin + 0.05, 0.96, leafZ - 0.072, xMax - 0.05, 1.00, leafZ - 0.046);

    // Three barrel hinges along outer jamb edge
    for (const hy of [0.32, 1.12, 1.88]) {
      b.addCylinder(side * 0.630, leafZ + 0.022, hy - 0.045, hy + 0.045, 0.010, 0.010, 8, true, true);
    }
  }

  return b.build();
}

// ============================================================================
// 2. Narrow Rowhouse Single Side-Entry Door (`door_corridor_narrow_row_single`)
// ============================================================================

function generateNarrowRowSingleDoor(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.15 x 2.70 x 0.42 | x: -0.575..+0.575, y: 0..2.70, z: -0.26..+0.16
  const hw = 0.575;
  const zBack = -0.26;
  const doorZ = -0.155;
  const transomBarY = 2.02;
  const lintelBottomY = 2.46;

  // 1. Cut-Stone Threshold Sill with Side Lug Ears (y: 0..0.095)
  b.addBeveledBox(0, 0.044, -0.055, 1.15, 0.088, 0.41, 0.010);
  // Subtle front wash nosing
  b.addBeveledBox(0, 0.078, 0.095, 1.13, 0.032, 0.11, 0.007);

  // 2. Flat Cut-Stone Header / Lintel with Molded Bed & Crown Ledge (y: 2.46..2.70)
  const headerProfile: Vec2[] = [
    [lintelBottomY, zBack],
    [lintelBottomY, 0.095],
    [2.495, 0.118],
    [2.645, 0.118],
    [2.670, 0.158],
    [2.700, 0.158],
    [2.700, zBack],
  ];
  addExtrudedProfileX(b, -hw, hw, headerProfile, true);
  // Subtle drafted face panel relief on the flat stone lintel
  b.addBeveledBox(0, 2.57, 0.122, 0.96, 0.11, 0.022, 0.008);

  // 3. Outer Molded Wood Jamb Casings, Base Plinths & Deep Recessed Reveal
  for (const side of [-1, 1]) {
    // Stepped outer jamb casing
    b.addBeveledBox(side * 0.505, 1.275, 0.015, 0.095, 2.365, 0.105, 0.008);
    // Inner ogee bead trim
    b.addBox(side * 0.452 - 0.014, 0.09, -0.025, side * 0.452 + 0.014, lintelBottomY, 0.048);
    // Solid masonry-seated plinth block at base
    b.addBeveledBox(side * 0.505, 0.19, 0.025, 0.106, 0.20, 0.120, 0.008);
    // Deep recessed reveal cheek jamb
    b.addBox(side * 0.458 - 0.022, 0.09, zBack, side * 0.458 + 0.022, lintelBottomY, 0.015);
    // Recessed cheek stiles & door stop strip
    b.addBox(side * 0.432 - 0.009, 0.09, doorZ - 0.045, side * 0.432 + 0.009, lintelBottomY, doorZ - 0.024);
  }
  // Top reveal soffit under lintel
  b.addBox(-0.46, lintelBottomY - 0.022, zBack, 0.46, lintelBottomY + 0.008, 0.025);

  // 4. Molded Transom Shelf Bar & Tall Rectangular Transom Sash (y: 2.02..2.44)
  const transomBarProfile: Vec2[] = [
    [2.015, -0.23],
    [2.015, 0.010],
    [2.042, 0.036],
    [2.088, 0.048],
    [2.112, 0.028],
    [2.112, -0.23],
  ];
  addExtrudedProfileX(b, -0.455, 0.455, transomBarProfile, true);

  // Tall rectangular transom wood sash (y: 2.11..2.44, z = -0.145) — OPEN for compiler glass!
  const trZ = -0.145;
  b.addBox(-0.435, 2.11, trZ - 0.024, 0.435, 2.148, trZ + 0.024); // bottom rail
  b.addBox(-0.435, 2.404, trZ - 0.024, 0.435, 2.442, trZ + 0.024); // top rail
  for (const side of [-1, 1]) {
    b.addBox(side * 0.414 - 0.021, 2.148, trZ - 0.024, side * 0.414 + 0.021, 2.404, trZ + 0.024);
  }
  // Thin vertical center muntin dividing the tall transom into 2 crisp vertical panes
  b.addBeveledBox(0, 2.276, trZ, 0.024, 0.260, 0.038, 0.004);
  // Slender perimeter glazing bead moldings around both open transom panes
  for (const side of [-1, 1]) {
    const px0 = side < 0 ? -0.393 : 0.012;
    const px1 = side < 0 ? -0.012 : 0.393;
    b.addBox(px0, 2.148, trZ - 0.012, px1, 2.160, trZ + 0.012);
    b.addBox(px0, 2.392, trZ - 0.012, px1, 2.404, trZ + 0.012);
  }

  // 5. Recessed 5-Panel Beveled Victorian Wood Single Door Leaf (x: -0.43..+0.43, y: 0.09..2.015)
  const xMin = -0.432;
  const xMax = 0.432;
  const stileW = 0.112;
  const halfT = 0.028;

  // Left & right vertical stiles
  b.addBox(xMin, 0.092, doorZ - halfT, xMin + stileW, transomBarY - 0.004, doorZ + halfT);
  b.addBox(xMax - stileW, 0.092, doorZ - halfT, xMax, transomBarY - 0.004, doorZ + halfT);

  // Horizontal rails: bottom kick rail, lower-mid lock rail, upper-mid frieze rail, top rail
  b.addBox(xMin + stileW, 0.092, doorZ - halfT, xMax - stileW, 0.255, doorZ + halfT);
  b.addBox(xMin + stileW, 0.855, doorZ - halfT, xMax - stileW, 0.995, doorZ + halfT);
  b.addBox(xMin + stileW, 1.155, doorZ - halfT, xMax - stileW, 1.245, doorZ + halfT);
  b.addBox(xMin + stileW, 1.885, doorZ - halfT, xMax - stileW, transomBarY - 0.004, doorZ + halfT);

  // Center vertical muntin between lower twin panels & upper twin panels
  b.addBox(-0.044, 0.255, doorZ - halfT, 0.044, 0.855, doorZ + halfT);
  b.addBox(-0.044, 1.245, doorZ - halfT, 0.044, 1.885, doorZ + halfT);

  // 2 Lower vertical recessed beveled wood panels (y: 0.255..0.855)
  for (const side of [-1, 1]) {
    const pcx = side * 0.182;
    addBeveledDoorPanel(b, pcx, 0.555, doorZ, 0.276, 0.60, halfT * 2);
  }

  // 1 Central horizontal recessed beveled frieze panel (y: 0.995..1.155)
  addBeveledDoorPanel(b, 0, 1.075, doorZ, 0.640, 0.160, halfT * 2);

  // 2 Tall upper vertical recessed beveled wood panels (y: 1.245..1.885)
  for (const side of [-1, 1]) {
    const pcx = side * 0.182;
    addBeveledDoorPanel(b, pcx, 1.565, doorZ, 0.276, 0.64, halfT * 2);
  }

  // Brass kickplate band along bottom rail
  b.addBeveledBox(0, 0.165, doorZ + halfT + 0.004, 0.78, 0.115, 0.010, 0.003);

  // 6. Victorian Brass Mortise Hardware, Mail Slot & Barrel Hinges
  // Tall beveled brass escutcheon plate on right stile (x = +0.365)
  const knobX = 0.362;
  const knobY = 0.935;
  b.addBeveledBox(knobX, knobY + 0.015, doorZ + halfT + 0.005, 0.056, 0.235, 0.010, 0.003);
  // Turned brass doorknob (horizontal lathe around Z approximated via stepped Z-cylinders)
  addHorizontalCylinderZ(b, knobX, knobY, doorZ + halfT + 0.008, doorZ + halfT + 0.024, 0.022, 0.014, 12, true);
  addHorizontalCylinderZ(b, knobX, knobY, doorZ + halfT + 0.024, doorZ + halfT + 0.044, 0.011, 0.012, 10, true);
  addHorizontalCylinderZ(b, knobX, knobY, doorZ + halfT + 0.044, doorZ + halfT + 0.058, 0.018, 0.029, 14, true);
  addHorizontalCylinderZ(b, knobX, knobY, doorZ + halfT + 0.058, doorZ + halfT + 0.072, 0.029, 0.025, 14, true);
  addHorizontalCylinderZ(b, knobX, knobY, doorZ + halfT + 0.072, doorZ + halfT + 0.080, 0.025, 0.014, 14, true);
  // Deadbolt thumb-key boss above knob
  addHorizontalCylinderZ(b, knobX, knobY + 0.075, doorZ + halfT + 0.008, doorZ + halfT + 0.022, 0.014, 0.012, 10, true);

  // Brass horizontal mail slot hood on mid rail
  b.addBeveledBox(0, 0.925, doorZ + halfT + 0.008, 0.23, 0.062, 0.018, 0.004);
  b.addBox(-0.095, 0.916, doorZ + halfT + 0.015, 0.095, 0.934, doorZ + halfT + 0.022);

  // 3 Vertical brass hinge knuckles along left jamb (x = -0.43)
  for (const hy of [0.34, 1.06, 1.78]) {
    b.addCylinder(-0.430, doorZ + halfT + 0.006, hy - 0.048, hy + 0.048, 0.010, 0.010, 8, true, true);
    b.addCylinder(-0.430, doorZ + halfT + 0.006, hy + 0.048, hy + 0.060, 0.013, 0.006, 8, true, true);
    b.addCylinder(-0.430, doorZ + halfT + 0.006, hy - 0.060, hy - 0.048, 0.006, 0.013, 8, true, true);
  }

  return b.build();
}

// ============================================================================
// 3. Industrial / Adapted Brick Loft Steel Double Door (`door_corridor_loft_steel_double`)
// ============================================================================

function generateLoftSteelDoubleDoor(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.75 x 2.85 x 0.40 | x: -0.875..+0.875, y: 0..2.85, z: -0.26..+0.14
  const hw = 0.875;
  const zBack = -0.26;
  const leafZ = -0.135;
  const transomY = 2.18;
  const headerY = 2.68;

  // 1. Extruded Industrial Steel Threshold Plate with Anti-Slip Ribs (y: 0..0.036)
  b.addBeveledBox(0, 0.016, -0.06, 1.73, 0.032, 0.36, 0.006);
  for (let i = 0; i < 4; i++) {
    const rz = -0.04 + i * 0.036;
    b.addBox(-0.76, 0.030, rz - 0.005, 0.76, 0.038, rz + 0.005);
  }

  // 2. Structural Rolled Steel C-Channel Surround (Header I-Beam & Vertical Jamb Channels)
  // Header beam (y: 2.68..2.85, z: -0.26..+0.14) with proud top/bottom flanges and recessed web
  b.addBeveledBox(0, 2.828, -0.06, 1.75, 0.044, 0.40, 0.006); // top flange
  b.addBeveledBox(0, 2.702, -0.06, 1.75, 0.044, 0.40, 0.006); // bottom flange
  b.addBox(-hw + 0.015, 2.724, zBack, hw - 0.015, 2.806, 0.085); // recessed structural web
  // Row of 8 hex rivet/bolt bosses across the structural steel header web
  for (let i = 0; i < 8; i++) {
    const bx = -0.74 + (i / 7) * 1.48;
    addHorizontalCylinderZ(b, bx, 2.765, 0.085, 0.108, 0.014, 0.014, 6, true);
  }

  // Vertical structural C-channel jambs (x = ±0.785..±0.875)
  for (const side of [-1, 1]) {
    // Outer steel flange
    b.addBeveledBox(side * 0.855, 1.35, -0.08, 0.040, 2.67, 0.36, 0.005);
    // Inner door-frame flange
    b.addBeveledBox(side * 0.788, 1.35, -0.08, 0.036, 2.67, 0.36, 0.005);
    // Recessed channel web between flanges
    b.addBox(side * 0.822 - 0.022, 0.032, zBack, side * 0.822 + 0.022, headerY, 0.055);
    // Vertical line of industrial steel rivets inside channel web
    for (let i = 0; i < 5; i++) {
      const ry = 0.34 + i * 0.52;
      addHorizontalCylinderZ(b, side * 0.822, ry, 0.055, 0.075, 0.012, 0.012, 6, true);
    }
    // Corner gusset bracket plate at top jamb/header junction
    b.addBox(side * 0.74 - 0.04, 2.60, -0.01, side * 0.74 + 0.04, 2.68, 0.05);
  }

  // 3. Structural Steel Transom Tube Beam & 8-Lite (4x2) Multi-Pane Steel Transom (y: 2.18..2.68)
  b.addBeveledBox(0, 2.22, -0.08, 1.56, 0.082, 0.30, 0.007);
  // Crisp drip lip on transom beam front
  b.addBox(-0.77, 2.182, 0.055, 0.77, 2.202, 0.092);

  // Transom sash perimeter & divided industrial T-bar grid (ALL 8 PANES LEFT OPEN!)
  const trZ = -0.125;
  b.addBox(-0.768, 2.26, trZ - 0.022, 0.768, 2.292, trZ + 0.022); // bottom frame
  b.addBox(-0.768, 2.648, trZ - 0.022, 0.768, 2.680, trZ + 0.022); // top frame
  for (const side of [-1, 1]) {
    b.addBox(side * 0.752 - 0.016, 2.292, trZ - 0.022, side * 0.752 + 0.016, 2.648, trZ + 0.022);
  }
  // 3 vertical T-bar steel mullions (4 equal columns)
  for (const mx of [-0.372, 0.0, 0.372]) {
    b.addBox(mx - 0.011, 2.292, trZ - 0.022, mx + 0.011, 2.648, trZ + 0.022);
    b.addBox(mx - 0.018, 2.292, trZ - 0.007, mx + 0.018, 2.648, trZ + 0.007);
  }
  // 1 horizontal center T-bar muntin (2 rows -> 8 crisp industrial loft lites)
  b.addBox(-0.736, 2.459, trZ - 0.022, 0.736, 2.481, trZ + 0.022);
  b.addBox(-0.736, 2.452, trZ - 0.007, 0.736, 2.488, trZ + 0.007);

  // 4. Sleek Dark Steel Double-Door Frames (y: 0.036..2.18, z = leafZ)
  // Center vertical meeting astragal T-bar
  b.addBeveledBox(0, 1.11, leafZ + 0.022, 0.028, 2.13, 0.018, 0.004);

  for (const side of [-1, 1]) {
    const outerX = side * 0.766;
    const innerX = side * 0.010;
    const xMin = Math.min(outerX, innerX);
    const xMax = Math.max(outerX, innerX);
    const leafCX = (xMin + xMax) * 0.5;
    const leafW = xMax - xMin; // ~0.756
    const stileW = 0.068;

    // Narrow-stile tubular steel perimeter
    b.addBox(xMin, 0.040, leafZ - 0.025, xMin + stileW, transomY - 0.005, leafZ + 0.025);
    b.addBox(xMax - stileW, 0.040, leafZ - 0.025, xMax, transomY - 0.005, leafZ + 0.025);
    b.addBox(xMin + stileW, 0.040, leafZ - 0.025, xMax - stileW, 0.145, leafZ + 0.025);
    b.addBox(xMin + stileW, 0.485, leafZ - 0.025, xMax - stileW, 0.555, leafZ + 0.025);
    b.addBox(xMin + stileW, 2.105, leafZ - 0.025, xMax - stileW, transomY - 0.005, leafZ + 0.025);

    // Lower solid steel kickplate panel with crisp horizontal industrial ribs (y: 0.145..0.485)
    b.addBox(xMin + stileW, 0.145, leafZ - 0.014, xMax - stileW, 0.485, leafZ + 0.014);
    for (let r = 0; r < 3; r++) {
      const ry = 0.215 + r * 0.098;
      b.addBox(xMin + stileW + 0.02, ry - 0.016, leafZ + 0.012, xMax - stileW - 0.02, ry + 0.016, leafZ + 0.025);
      b.addBox(xMin + stileW + 0.02, ry - 0.016, leafZ - 0.025, xMax - stileW - 0.02, ry + 0.016, leafZ - 0.012);
    }

    // Upper loft-grid glazed opening (y: 0.555..2.105) — OPEN for compiler glass!
    // Crisp horizontal mid-muntin + slender vertical steel muntin (4 tall panes per leaf)
    b.addBox(xMin + stileW, 1.320, leafZ - 0.018, xMax - stileW, 1.348, leafZ + 0.018);
    b.addBox(leafCX - 0.012, 0.555, leafZ - 0.018, leafCX + 0.012, 2.105, leafZ + 0.018);
    // Crisp glazing snap-bead flanges around upper window perimeter
    b.addBox(xMin + stileW, 0.555, leafZ - 0.012, xMax - stileW, 0.570, leafZ + 0.012);
    b.addBox(xMin + stileW, 2.090, leafZ - 0.012, xMax - stileW, 2.105, leafZ + 0.012);

    // Sleek Stainless-Look Curved Offset D-Pull Handles (front +Z and interior -Z)
    const pullX = side * 0.056;
    const frontPullPts: Vec3[] = [
      [pullX, 0.78, leafZ + 0.025],
      [pullX, 0.78, leafZ + 0.088],
      [pullX, 0.82, leafZ + 0.104],
      [pullX, 1.48, leafZ + 0.104],
      [pullX, 1.52, leafZ + 0.088],
      [pullX, 1.52, leafZ + 0.025],
    ];
    addTubePath(b, frontPullPts, 0.013, 8, true, true);
    // Standoff flange washers at handle mounts
    addHorizontalCylinderZ(b, pullX, 0.78, leafZ + 0.024, leafZ + 0.036, 0.022, 0.020, 8, true);
    addHorizontalCylinderZ(b, pullX, 1.52, leafZ + 0.024, leafZ + 0.036, 0.022, 0.020, 8, true);

    // Interior back-to-back pull handle
    const backPullPts: Vec3[] = [
      [pullX, 0.78, leafZ - 0.025],
      [pullX, 0.78, leafZ - 0.085],
      [pullX, 1.52, leafZ - 0.085],
      [pullX, 1.52, leafZ - 0.025],
    ];
    addTubePath(b, backPullPts, 0.012, 6, true, true);

    // Industrial overhead hydraulic closer body inside top rail
    b.addBox(side * 0.54 - 0.12, 2.105, leafZ - 0.078, side * 0.54 + 0.12, 2.155, leafZ - 0.030);

    // Heavy welded commercial pivot hinges along outer stile
    for (const hy of [0.24, 1.12, 1.98]) {
      b.addCylinder(side * 0.764, leafZ + 0.020, hy - 0.046, hy + 0.046, 0.011, 0.011, 6, true, true);
    }
  }

  return b.build();
}

// ============================================================================
// 4. Tall Slender Victorian Mansard Dormer (`dormer_corridor_victorian_slender`)
// ============================================================================

function generateVictorianSlenderDormer(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.15 x 2.05 x 1.35 | x: -0.575..+0.575, y: 0..2.05, z: -0.75..+0.60
  const zBack = -0.75;
  const zWall = 0.34;
  const cheekX = 0.415;
  const eaveY = 1.38;
  const peakY = 1.85;

  // 1. Deep Slate-Clad Side Cheeks Extending Back into -Z (z: -0.75..+0.34)
  for (const side of [-1, 1]) {
    // Main solid structural cheek wall
    b.addBox(side * cheekX - 0.040, 0.02, zBack, side * cheekX + 0.040, eaveY, zWall);
    // 7 Overlapping stepped horizontal slate shingle courses on exterior face of each cheek
    for (let i = 0; i < 7; i++) {
      const sy0 = 0.08 + i * 0.18;
      const sy1 = sy0 + 0.165;
      const sxOut = side * (cheekX + 0.046);
      const sxIn = side * (cheekX + 0.036);
      b.addBox(
        Math.min(sxIn, sxOut),
        sy0,
        zBack + 0.02,
        Math.max(sxIn, sxOut),
        sy1,
        zWall - 0.02
      );
    }
  }
  // Base deck, dark recessed back interior wall, and ceiling soffit box
  b.addBox(-cheekX - 0.04, 0.0, zBack, cheekX + 0.04, 0.095, 0.40);
  b.addBox(-cheekX, 0.095, zBack, cheekX, eaveY, zBack + 0.08);
  b.addBox(-cheekX, eaveY - 0.055, zBack, cheekX, eaveY + 0.02, zWall);

  // 2. Molded Projecting Sill & Flanking Carved Console Corbels (y: 0..0.145)
  const sillProfile: Vec2[] = [
    [0.040, 0.14],
    [0.040, 0.43],
    [0.068, 0.485],
    [0.118, 0.505],
    [0.142, 0.475],
    [0.145, 0.14],
  ];
  addExtrudedProfileX(b, -0.505, 0.505, sillProfile, true);
  // Twin console brackets beneath sill ends
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.39, 0.028, 0.415, 0.085, 0.056, 0.11, 0.007);
  }

  // 3. Slender Flanking Pilaster Casings & Narrow 1-over-1 Sash Recess (y: 0.14..1.35)
  for (const side of [-1, 1]) {
    // Tall slender corner pilaster framing the narrow window
    b.addBeveledBox(side * 0.392, 0.75, 0.355, 0.115, 1.21, 0.12, 0.009);
    // Vertical recessed flute panel rib on pilaster front
    b.addBox(side * 0.392 - 0.016, 0.25, 0.410, side * 0.392 + 0.016, 1.24, 0.424);
    // Pilaster base plinth & necking capital
    b.addBeveledBox(side * 0.392, 0.185, 0.365, 0.132, 0.085, 0.142, 0.007);
    b.addBeveledBox(side * 0.392, 1.315, 0.370, 0.138, 0.075, 0.155, 0.008);
  }
  // Recessed deep window jamb reveal liners (x = ±0.335)
  b.addBox(-0.355, 0.14, 0.14, -0.320, 1.33, 0.34);
  b.addBox(0.320, 0.14, 0.14, 0.355, 1.33, 0.34);
  b.addBox(-0.355, 1.30, 0.14, 0.355, 1.35, 0.34);

  // Narrow 1-over-1 double-hung sash frames (NO opaque glass quads!)
  // Upper sash (recessed at z = 0.215, y: 0.72..1.31)
  b.addBox(-0.322, 0.72, 0.195, 0.322, 0.768, 0.238); // upper meeting rail
  b.addBox(-0.322, 1.265, 0.195, 0.322, 1.312, 0.238); // top rail
  b.addBox(-0.322, 0.768, 0.195, -0.278, 1.265, 0.238); // left stile
  b.addBox(0.278, 0.768, 0.195, 0.322, 1.265, 0.238); // right stile
  // Lower sash (stepped forward at z = 0.255, y: 0.145..0.745)
  b.addBox(-0.322, 0.145, 0.235, 0.322, 0.198, 0.278); // bottom rail
  b.addBox(-0.322, 0.708, 0.235, 0.322, 0.748, 0.282); // lower meeting rail
  b.addBox(-0.322, 0.198, 0.235, -0.278, 0.708, 0.278); // left stile
  b.addBox(0.278, 0.198, 0.235, 0.322, 0.708, 0.278); // right stile
  // Sash lock latch center detail on meeting rail
  b.addBeveledBox(0, 0.752, 0.275, 0.048, 0.022, 0.028, 0.004);

  // 4. Eave Cornice Return & Steep Gabled Slate Roof Hood (y: 1.34..1.86)
  // Horizontal fascia lintel across window head
  const eaveReturnProfile: Vec2[] = [
    [1.325, 0.22],
    [1.325, 0.435],
    [1.365, 0.485],
    [1.405, 0.515],
    [1.422, 0.480],
    [1.422, 0.22],
  ];
  addExtrudedProfileX(b, -0.545, 0.545, eaveReturnProfile, true);

  // Solid recessed triangular gable tympanum core (z: zBack..+0.36)
  addExtrudedProfileZ(
    b,
    zBack,
    0.36,
    [
      [-cheekX - 0.02, eaveY - 0.02],
      [cheekX + 0.02, eaveY - 0.02],
      [0, peakY - 0.03],
    ],
    true
  );
  // Decorative carved tympanum boss medallion in the steep gable triangle
  addHorizontalCylinderZ(b, 0, 1.545, 0.355, 0.395, 0.088, 0.072, 12, true);
  addHorizontalCylinderZ(b, 0, 1.545, 0.392, 0.415, 0.046, 0.030, 10, true);

  // Steep gabled slate roof slopes (z: zBack..+0.555, outer eaves at x = ±0.575)
  const gableOuterHalfW = 0.575;
  const roofThick = 0.068;
  const roofProfile: Vec2[] = [
    [-gableOuterHalfW, eaveY - 0.015],
    [0, peakY],
    [gableOuterHalfW, eaveY - 0.015],
    [gableOuterHalfW - 0.055, eaveY - 0.015 - roofThick],
    [0, peakY - roofThick * 1.18],
    [-gableOuterHalfW + 0.055, eaveY - 0.015 - roofThick],
  ];
  addExtrudedProfileZ(b, zBack, 0.545, roofProfile, true);

  // Molded proud front bargeboards framing the steep gable (z: 0.46..0.595)
  const bargeProfile: Vec2[] = [
    [-gableOuterHalfW, eaveY - 0.010],
    [0, peakY + 0.018],
    [gableOuterHalfW, eaveY - 0.010],
    [gableOuterHalfW - 0.065, eaveY - 0.095],
    [0, peakY - 0.090],
    [-gableOuterHalfW + 0.065, eaveY - 0.095],
  ];
  addExtrudedProfileZ(b, 0.465, 0.595, bargeProfile, true);

  // Stepped Victorian rake dentil blocks tucked under both gable bargeboards
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const t = 0.18 + i * 0.21;
      const dx = side * (gableOuterHalfW * (1 - t));
      const dy = eaveY - 0.055 + t * (peakY - eaveY) - 0.035;
      b.addBox(dx - 0.018, dy - 0.018, 0.42, dx + 0.018, dy + 0.018, 0.475);
    }
  }

  // Overlapping slate shingle ridges along both roof pitches + ridge cap roll
  for (const side of [-1, 1]) {
    const slopeVec = normalize3([-side * gableOuterHalfW, peakY - eaveY, 0]);
    const slopeNorm = normalize3([side * (peakY - eaveY), gableOuterHalfW, 0]);
    const axisZ: Vec3 = [0, 0, 1];
    for (let c = 0; c < 4; c++) {
      const t = 0.16 + c * 0.22;
      const sx = side * gableOuterHalfW * (1 - t) + slopeNorm[0] * 0.012;
      const sy = eaveY - 0.015 + t * (peakY - eaveY) + slopeNorm[1] * 0.012;
      addOrientedBox(
        b,
        [sx, sy, (zBack + 0.50) * 0.5],
        slopeVec,
        slopeNorm,
        axisZ,
        0.075,
        0.008,
        (0.50 - zBack) * 0.5
      );
    }
  }
  // Half-round slate/zinc ridge cap beam along top apex
  addHorizontalCylinderZ(b, 0, peakY + 0.016, zBack, 0.595, 0.034, 0.034, 10, true);

  // 5. Turned Victorian Finial Spike at Gable Crown (y: 1.83..2.05, z = 0.525)
  b.addBeveledBox(0, 1.855, 0.525, 0.076, 0.048, 0.076, 0.007);
  b.addLathe(
    0,
    0.525,
    [
      [0.032, 1.878],
      [0.022, 1.895],
      [0.036, 1.918],
      [0.034, 1.938],
      [0.018, 1.958],
      [0.026, 1.972],
      [0.013, 1.995],
      [0.006, 2.025],
      [0.0, 2.050],
    ],
    12,
    false
  );

  return b.build();
}

// ============================================================================
// 5. Segmental Copper-and-Slate Hood Dormer (`dormer_corridor_segmental_slate`)
// ============================================================================

function generateSegmentalSlateDormer(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.25 x 1.95 x 1.35 | x: -0.625..+0.625, y: 0..1.95, z: -0.75..+0.60
  const zBack = -0.75;
  const zWall = 0.34;
  const cheekX = 0.455;
  const springY = 1.40;

  // 1. Deep Slate-Clad Side Cheeks with Standing-Seam Copper/Slate Ribs (z: -0.75..+0.34)
  for (const side of [-1, 1]) {
    b.addBox(side * cheekX - 0.042, 0.02, zBack, side * cheekX + 0.042, springY + 0.06, zWall);
    // 4 vertical standing-seam ribs per cheek
    for (let i = 0; i < 4; i++) {
      const rz = zBack + 0.14 + i * 0.28;
      const rx = side * (cheekX + 0.048);
      b.addBox(rx - 0.009, 0.06, rz - 0.012, rx + 0.009, springY + 0.02, rz + 0.012);
    }
  }
  // Base deck, interior shadow back wall, and upper vault soffit liner
  b.addBox(-cheekX - 0.04, 0.0, zBack, cheekX + 0.04, 0.10, 0.42);
  b.addBox(-cheekX, 0.10, zBack, cheekX, springY + 0.08, zBack + 0.08);

  // 2. Projecting Molded Sill & Beveled Under-Sill Apron (y: 0..0.155)
  const sillProfile: Vec2[] = [
    [0.055, 0.16],
    [0.055, 0.445],
    [0.082, 0.495],
    [0.132, 0.520],
    [0.155, 0.490],
    [0.155, 0.16],
  ];
  addExtrudedProfileX(b, -0.575, 0.575, sillProfile, true);
  // Stepped under-sill apron fascia & flanking scroll corbels
  b.addBeveledBox(0, 0.032, 0.40, 0.96, 0.054, 0.12, 0.008);
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.46, 0.034, 0.43, 0.115, 0.068, 0.13, 0.009);
  }

  // 3. Molded Side Pilasters & Springline Capitals (y: 0.15..1.42)
  for (const side of [-1, 1]) {
    const px = side * 0.445;
    // Main pilaster shaft
    b.addBeveledBox(px, 0.78, 0.355, 0.138, 1.24, 0.135, 0.010);
    // Recessed decorative vertical panel frame on pilaster face
    b.addBeveledBox(px, 0.77, 0.422, 0.066, 0.94, 0.022, 0.005);
    // Molded pilaster base plinth
    b.addBeveledBox(px, 0.198, 0.372, 0.162, 0.092, 0.160, 0.008);
    // Stepped Tuscan capital & impost block supporting segmental arch
    b.addBeveledBox(px, 1.355, 0.378, 0.166, 0.068, 0.170, 0.008);
    b.addBeveledBox(px, 1.408, 0.390, 0.195, 0.052, 0.215, 0.008);
  }

  // 4. Recessed Segmental-Head 2-over-2 Sash Window (x: -0.355..+0.355, y: 0.155..1.43)
  b.addBox(-0.375, 0.155, 0.15, -0.340, 1.40, 0.34);
  b.addBox(0.340, 0.155, 0.15, 0.375, 1.40, 0.34);
  // Recessed upper sash (z = 0.215, y: 0.74..1.39) with center vertical muntin (NO glass quad!)
  b.addBox(-0.342, 0.745, 0.195, 0.342, 0.790, 0.238); // upper meeting rail
  b.addBox(-0.342, 1.345, 0.195, 0.342, 1.390, 0.238); // top rail
  b.addBox(-0.342, 0.790, 0.195, -0.298, 1.345, 0.238);
  b.addBox(0.298, 0.790, 0.195, 0.342, 1.345, 0.238);
  b.addBox(-0.012, 0.790, 0.202, 0.012, 1.345, 0.232); // slender upper muntin

  // Lower sash (z = 0.255, y: 0.16..0.77) with center vertical muntin (NO glass quad!)
  b.addBox(-0.342, 0.160, 0.235, 0.342, 0.212, 0.278);
  b.addBox(-0.342, 0.728, 0.235, 0.342, 0.768, 0.282);
  b.addBox(-0.342, 0.212, 0.235, -0.298, 0.728, 0.278);
  b.addBox(0.298, 0.212, 0.235, 0.342, 0.728, 0.278);
  b.addBox(-0.012, 0.212, 0.242, 0.012, 0.728, 0.272); // slender lower muntin

  // 5. Curved Segmental Copper-and-Slate Barrel Hood (y: 1.38..1.95, z: -0.75..+0.60)
  // Segmental arc centered at (0, 1.08), R_inner = 0.64, R_outer = 0.78 -> crown at y = 1.86
  // Span angle: 90° ± 51° so outer hood cornice reaches X = ±0.625 exactly
  const archCY = 1.08;
  const aStart = Math.PI * 0.5 - 0.88;
  const aEnd = Math.PI * 0.5 + 0.88;

  // Main vaulted copper-and-slate roof barrel (z: zBack..+0.55)
  addArchRingZ(b, 0, archCY, 0.64, 0.755, zBack, 0.555, aStart, aEnd, 16, true);
  // Crisp projecting outer segmental arch hood cornice molding (z: 0.44..0.60)
  addArchRingZ(b, 0, archCY, 0.65, 0.788, 0.445, 0.600, aStart - 0.03, aEnd + 0.03, 16, true);
  // Secondary lower archivolts trim step (z: 0.38..0.48)
  addArchRingZ(b, 0, archCY, 0.61, 0.68, 0.375, 0.485, aStart, aEnd, 14, true);

  // 5 Longitudinal standing-seam copper ribs running back along the segmental barrel roof
  for (let i = 0; i < 5; i++) {
    const a = aStart + ((i + 0.5) / 5) * (aEnd - aStart);
    const rMid = 0.762;
    const rx = Math.cos(a) * rMid;
    const ry = archCY + Math.sin(a) * rMid;
    const radial: Vec3 = [Math.cos(a), Math.sin(a), 0];
    const tangent: Vec3 = [-Math.sin(a), Math.cos(a), 0];
    addOrientedBox(
      b,
      [rx, ry, (zBack + 0.54) * 0.5],
      tangent,
      radial,
      [0, 0, 1],
      0.011,
      0.016,
      (0.54 - zBack) * 0.5
    );
  }

  // Solid recessed segmental tympanum core (z: zBack..+0.36)
  const tympPts: Vec2[] = [];
  for (let i = 0; i <= 14; i++) {
    const a = aStart + (i / 14) * (aEnd - aStart);
    tympPts.push([Math.cos(a) * 0.645, archCY + Math.sin(a) * 0.645]);
  }
  tympPts.push([-0.50, 1.38]);
  tympPts.push([0.50, 1.38]);
  addExtrudedProfileZ(b, zBack, 0.36, tympPts, true);

  // Beaded horizontal frieze bar at springline beneath tympanum
  b.addBeveledBox(0, 1.40, 0.37, 0.80, 0.055, 0.085, 0.006);

  // Sculpted keystone crest & low finial cap crowning the segmental hood (y: 1.72..1.95)
  addExtrudedProfileZ(
    b,
    0.43,
    0.60,
    [
      [-0.055, 1.71],
      [0.055, 1.71],
      [0.082, 1.885],
      [-0.082, 1.885],
    ],
    true
  );
  b.addBeveledBox(0, 1.915, 0.515, 0.185, 0.068, 0.17, 0.010);

  return b.build();
}

// ============================================================================
// 6. Setback Rooftop Glass Penthouse / Clerestory Monitor (`roof_corridor_glass_penthouse_monitor`)
// ============================================================================

function generateGlassPenthouseMonitor(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 5.40 x 2.65 x 4.20 | x: -2.70..+2.70, y: 0..2.65, z: -2.10..+2.10
  const roofHW = 2.70;
  const roofHD = 2.10;
  const wallHW = 2.42; // body width = 4.84
  const wallHD = 1.82; // body depth = 3.64
  const plinthH = 0.58;
  const transomY = 1.86;
  const soffitY = 2.30;

  // 1. Parapet Base Plinth & Waterproof Flashing Curb (y: 0..0.58)
  // Wide base flashing curb resting cleanly on Y = 0
  b.addBeveledBox(0, 0.055, 0, wallHW * 2 + 0.16, 0.11, wallHD * 2 + 0.16, 0.012);

  // Recessed dark-metal parapet skirt walls around all 4 sides (with doorway cutout on +Z bay)
  // Back (-Z) plinth wall
  b.addBox(-wallHW, 0.10, -wallHD, wallHW, plinthH, -wallHD + 0.16);
  // Left (-X) & Right (+X) plinth walls
  b.addBox(-wallHW, 0.10, -wallHD + 0.16, -wallHW + 0.16, plinthH, wallHD - 0.16);
  b.addBox(wallHW - 0.16, 0.10, -wallHD + 0.16, wallHW, plinthH, wallHD - 0.16);
  // Front (+Z) plinth walls split around terrace access door (door opening at x ∈ [0.48, 1.44])
  b.addBox(-wallHW, 0.10, wallHD - 0.16, 0.48, plinthH, wallHD);
  b.addBox(1.44, 0.10, wallHD - 0.16, wallHW, plinthH, wallHD);
  // Low door threshold step at terrace door
  b.addBeveledBox(0.96, 0.065, wallHD - 0.05, 0.96, 0.13, 0.24, 0.008);

  // Projecting beveled metal window-sill drip ledges along all 4 sides at y = 0.54..0.60
  b.addBeveledBox(0, 0.57, -wallHD - 0.02, wallHW * 2 + 0.12, 0.065, 0.24, 0.008);
  b.addBeveledBox(-wallHW - 0.02, 0.57, 0, 0.24, 0.065, wallHD * 2 + 0.12, 0.008);
  b.addBeveledBox(wallHW + 0.02, 0.57, 0, 0.24, 0.065, wallHD * 2 + 0.12, 0.008);
  b.addBeveledBox(-0.97, 0.57, wallHD + 0.02, 2.96, 0.065, 0.24, 0.008);
  b.addBeveledBox(1.94, 0.57, wallHD + 0.02, 1.06, 0.065, 0.24, 0.008);

  // Vertical standing panel seams on the parapet base plinth
  for (let i = 0; i < 6; i++) {
    const px = -2.20 + i * 0.88;
    b.addBox(px - 0.012, 0.11, -wallHD - 0.016, px + 0.012, 0.535, -wallHD + 0.005);
    if (px < 0.44 || px > 1.48) {
      b.addBox(px - 0.012, 0.11, wallHD - 0.005, px + 0.012, 0.535, wallHD + 0.016);
    }
  }
  for (let i = 0; i < 4; i++) {
    const pz = -1.32 + i * 0.88;
    b.addBox(-wallHW - 0.016, 0.11, pz - 0.012, -wallHW + 0.005, 0.535, pz + 0.012);
    b.addBox(wallHW - 0.005, 0.11, pz - 0.012, wallHW + 0.016, 0.535, pz + 0.012);
  }

  // 2. Interior Floor Slab, Ceiling Joists & Recessed Structural Stair/Service Core
  // (Gives deep architectural realism through the OPEN glass-free mullion bays!)
  b.addBox(-wallHW + 0.12, 0.06, -wallHD + 0.12, wallHW - 0.12, 0.18, wallHD - 0.12); // floor
  b.addBox(-wallHW + 0.08, soffitY - 0.05, -wallHD + 0.08, wallHW - 0.08, soffitY + 0.04, wallHD - 0.08); // interior ceiling
  // Recessed interior stairwell/utility core offset inside the studio monitor
  b.addBeveledBox(-0.62, 1.24, -0.28, 1.65, 2.12, 1.45, 0.018);
  // 3 exposed interior structural roof beams spanning X
  for (const bz of [-0.90, 0.0, 0.90]) {
    b.addBox(-wallHW + 0.14, soffitY - 0.16, bz - 0.045, wallHW - 0.14, soffitY - 0.05, bz + 0.045);
  }

  // 3. Perimeter Corner Steel Columns & Deep Vertical Steel Mullions (All 4 Sides, y: 0.58..2.30)
  // 4 Heavy square corner steel posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.addBeveledBox(sx * (wallHW - 0.06), 1.20, sz * (wallHD - 0.06), 0.16, 2.24, 0.16, 0.008);
    }
  }

  // Long sides (+Z and -Z): 5 bays separated by 4 projecting deep I/T-section vertical steel mullions
  const longMullionXs = [-1.44, -0.48, 0.48, 1.44];
  for (const sz of [-1, 1]) {
    const faceZ = sz * (wallHD - 0.05);
    const outZ = sz * (wallHD + 0.045);
    // Horizontal upper transom rail & window-head frame rail
    b.addBox(-wallHW + 0.08, transomY - 0.030, faceZ - 0.045, wallHW - 0.08, transomY + 0.030, faceZ + 0.045);
    b.addBox(-wallHW + 0.08, soffitY - 0.065, faceZ - 0.048, wallHW - 0.08, soffitY, faceZ + 0.048);

    // Intermediate vertical structural steel mullions
    for (const mx of longMullionXs) {
      const yStart = sz > 0 && (mx === 0.48 || mx === 1.44) ? 0.12 : plinthH;
      // Inner thermal frame bar
      b.addBox(mx - 0.034, yStart, faceZ - 0.055, mx + 0.034, soffitY, faceZ + 0.055);
      // Proud projecting exterior steel mullion fin catching raking sunlight
      b.addBox(
        mx - 0.016,
        yStart,
        Math.min(faceZ, outZ),
        mx + 0.016,
        soffitY,
        Math.max(faceZ, outZ)
      );
    }

    // Recessed slim intermediate sub-mullions inside each window bay (keeps all panes OPEN!)
    const bayCenters = [-1.92, -0.96, 0.0, 0.96, 1.92];
    for (const bcx of bayCenters) {
      if (sz > 0 && Math.abs(bcx - 0.96) < 0.05) {
        // Terrace access door leaf frame inside +Z bay (x: 0.51..1.41, y: 0.13..1.84) — glass OPEN!
        b.addBox(0.515, 0.13, faceZ - 0.025, 0.575, transomY - 0.03, faceZ + 0.025);
        b.addBox(1.345, 0.13, faceZ - 0.025, 1.405, transomY - 0.03, faceZ + 0.025);
        b.addBox(0.575, 0.13, faceZ - 0.025, 1.345, 0.28, faceZ + 0.025);
        b.addBox(0.575, 1.77, faceZ - 0.025, 1.345, transomY - 0.03, faceZ + 0.025);
        // Slim vertical stainless door pull handle
        b.addCylinder(0.615, faceZ + 0.068, 0.84, 1.34, 0.011, 0.011, 8, true, true);
        addHorizontalCylinderZ(b, 0.615, 0.88, faceZ + 0.024, faceZ + 0.068, 0.009, 0.009, 8, true);
        addHorizontalCylinderZ(b, 0.615, 1.30, faceZ + 0.024, faceZ + 0.068, 0.009, 0.009, 8, true);
      } else {
        // Recessed sill & mid vertical sash divider bar
        b.addBox(bcx - 0.44, plinthH, faceZ - 0.032, bcx + 0.44, plinthH + 0.036, faceZ + 0.026);
        b.addBox(bcx - 0.011, plinthH + 0.036, faceZ - 0.026, bcx + 0.011, soffitY - 0.065, faceZ + 0.022);
      }
    }
  }

  // Short sides (-X and +X): 4 bays separated by 3 deep vertical steel mullions
  const shortMullionZs = [-0.88, 0.0, 0.88];
  for (const sx of [-1, 1]) {
    const faceX = sx * (wallHW - 0.05);
    const outX = sx * (wallHW + 0.045);
    // Horizontal transom & head frame rails
    b.addBox(faceX - 0.045, transomY - 0.030, -wallHD + 0.08, faceX + 0.045, transomY + 0.030, wallHD - 0.08);
    b.addBox(faceX - 0.048, soffitY - 0.065, -wallHD + 0.08, faceX + 0.048, soffitY, wallHD - 0.08);

    for (const mz of shortMullionZs) {
      b.addBox(faceX - 0.055, plinthH, mz - 0.034, faceX + 0.055, soffitY, mz + 0.034);
      b.addBox(
        Math.min(faceX, outX),
        plinthH,
        mz - 0.016,
        Math.max(faceX, outX),
        soffitY,
        mz + 0.016
      );
    }

    for (const bcz of [-1.32, -0.44, 0.44, 1.32]) {
      b.addBox(faceX - 0.032, plinthH, bcz - 0.40, faceX + 0.026, plinthH + 0.036, bcz + 0.40);
      b.addBox(faceX - 0.026, plinthH + 0.036, bcz - 0.011, faceX + 0.022, soffitY - 0.065, bcz + 0.011);
    }
  }

  // 4. Crisp Overhanging Flat Metal Roof Deck & Standing Fascia Coping (y: 2.30..2.65)
  // Recessed soffit shadow reveal under cantilever
  b.addBox(-roofHW + 0.09, soffitY, -roofHD + 0.09, roofHW - 0.09, 2.38, roofHD - 0.09);
  // Full cantilevered sharp metal roof fascia deck (5.40 x 4.20)
  b.addBeveledBox(0, 2.475, 0, roofHW * 2, 0.195, roofHD * 2, 0.014);
  // Perimeter raised gravel-stop coping trim lip (creates recessed roof tray at y = 2.57..2.65)
  const copingW = 0.11;
  b.addBeveledBox(0, 2.61, roofHD - copingW * 0.5, roofHW * 2, 0.08, copingW, 0.008);
  b.addBeveledBox(0, 2.61, -roofHD + copingW * 0.5, roofHW * 2, 0.08, copingW, 0.008);
  b.addBeveledBox(-roofHW + copingW * 0.5, 2.61, 0, copingW, 0.08, (roofHD - copingW) * 2, 0.008);
  b.addBeveledBox(roofHW - copingW * 0.5, 2.61, 0, copingW, 0.08, (roofHD - copingW) * 2, 0.008);

  // Subtle low architectural roof exhaust hoods on the flat deck
  for (const ex of [-1.15, -0.55]) {
    b.addBeveledBox(ex, 2.59, -0.62, 0.34, 0.11, 0.34, 0.008);
  }

  return b.build();
}

// ============================================================================
// 7. Brick Rooftop Stair Headhouse (`roof_corridor_brick_stair_headhouse`)
// ============================================================================

function generateBrickStairHeadhouse(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 3.40 x 2.80 x 2.80 | x: -1.70..+1.70, y: 0..2.80, z: -1.40..+1.40
  const bodyHW = 1.58; // 3.16m brick core
  const bodyHD = 1.26; // 2.52m brick core
  const eaveWallY = 2.34;
  const gablePeakY = 2.72;

  // 1. Stepped Waterproof Brick Base Plinth & Counter-Flashing Strip (y: 0..0.28)
  b.addBeveledBox(0, 0.11, 0, 3.28, 0.22, 2.64, 0.012);
  b.addBeveledBox(0, 0.245, 0, 3.22, 0.055, 2.58, 0.008);

  // 2. Main Brick Stair Bulkhead Walls with Recessed Entry & Corner Pilasters
  // Rear (-Z), Left (-X), Right (+X) brick walls up to eaveWallY
  b.addBox(-bodyHW, 0.24, -bodyHD, bodyHW, eaveWallY, -bodyHD + 0.26); // back wall
  b.addBox(-bodyHW, 0.24, -bodyHD + 0.26, -bodyHW + 0.26, eaveWallY, bodyHD); // left wall
  b.addBox(bodyHW - 0.26, 0.24, -bodyHD + 0.26, bodyHW, eaveWallY, bodyHD); // right wall
  // Front (+Z) wall left & right of recessed steel door opening (door opening x ∈ [-0.50, +0.50], y ∈ [0.16, 2.12])
  b.addBox(-bodyHW, 0.24, bodyHD - 0.26, -0.50, eaveWallY, bodyHD);
  b.addBox(0.50, 0.24, bodyHD - 0.26, bodyHW, eaveWallY, bodyHD);
  // Front wall header band above door (y: 2.12..2.34)
  b.addBox(-0.52, 2.12, bodyHD - 0.26, 0.52, eaveWallY, bodyHD);
  // Interior solid stairwell closure wall behind the recessed steel door (at z = bodyHD - 0.24)
  b.addBox(-0.56, 0.16, bodyHD - 0.28, 0.56, 2.16, bodyHD - 0.18);

  // Subtle stepped corner brick pilasters & corbeled horizontal brick belt course (adds rich shadow lines!)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.addBox(
        sx * (bodyHW - 0.18) - 0.20,
        0.24,
        sz * (bodyHD - 0.14) - 0.16,
        sx * (bodyHW - 0.18) + 0.20,
        eaveWallY,
        sz * (bodyHD - 0.14) + 0.16
      );
    }
    // Recessed horizontal corbel brick band along side walls
    b.addBeveledBox(sx * (bodyHW + 0.016), 2.24, 0, 0.055, 0.13, bodyHD * 2 + 0.02, 0.007);
  }
  // Brick belt course along front & back walls below gable triangle
  b.addBeveledBox(0, 2.24, -bodyHD - 0.016, bodyHW * 2 + 0.04, 0.13, 0.055, 0.007);
  b.addBeveledBox(0, 2.24, bodyHD + 0.016, bodyHW * 2 + 0.04, 0.13, 0.055, 0.007);

  // 3. Brick Gable Parapet Triangles (+Z and -Z) & Sloped Inner Roof Deck
  // Extrude front & back gable parapet walls with recessed cutout band around the louvered vent
  for (const sz of [-1, 1]) {
    const z0 = sz > 0 ? bodyHD - 0.24 : -bodyHD;
    const z1 = sz > 0 ? bodyHD : -bodyHD + 0.24;
    addExtrudedProfileZ(
      b,
      z0,
      z1,
      [
        [-bodyHW, eaveWallY],
        [bodyHW, eaveWallY],
        [0, gablePeakY],
      ],
      true
    );
  }

  // Sloped inner tar-and-gravel / sheet-metal gable roof slab tucked inside the brick parapets
  addExtrudedProfileZ(
    b,
    -bodyHD + 0.22,
    bodyHD - 0.22,
    [
      [-bodyHW + 0.22, eaveWallY - 0.18],
      [0, gablePeakY - 0.22],
      [bodyHW - 0.22, eaveWallY - 0.18],
      [bodyHW - 0.22, eaveWallY - 0.30],
      [0, gablePeakY - 0.34],
      [-bodyHW + 0.22, eaveWallY - 0.30],
    ],
    true
  );

  // 4. Sloped Limestone Coping Caps along Gable Rakes & Side Parapets (reaches 3.40 x 2.80 x 2.80)
  // Horizontal beveled stone coping along Left (-X) and Right (+X) side parapets
  for (const sx of [-1, 1]) {
    b.addBeveledBox(sx * (bodyHW - 0.05), eaveWallY + 0.045, 0, 0.34, 0.095, 2.74, 0.012);
  }
  // Sloped gable rake stone coping segments on both +Z and -Z parapet tops
  const dxRake = bodyHW + 0.10;
  const dyRake = gablePeakY - eaveWallY;
  const rakeLen = Math.hypot(dxRake, dyRake);
  for (const sz of [-1, 1]) {
    const cz = sz * (bodyHD - 0.06);
    for (const sx of [-1, 1]) {
      // Split each rake into 3 crisp stone coping slabs with subtle joints
      const dirX = normalize3([-sx * dxRake, dyRake, 0]);
      const normY = normalize3([sx * dyRake, dxRake, 0]);
      const axisZ: Vec3 = [0, 0, 1];
      for (let k = 0; k < 3; k++) {
        const t = (k + 0.5) / 3;
        const cx = sx * dxRake * (1 - t) + normY[0] * 0.042;
        const cy = eaveWallY + dyRake * t + normY[1] * 0.042;
        addOrientedBox(b, [cx, cy, cz], dirX, normY, axisZ, rakeLen / 6 - 0.008, 0.048, 0.195);
      }
    }
    // Crown saddle capstone at gable apex (reaches y = 2.80, z = ±1.40)
    b.addBeveledBox(0, 2.755, sz * (bodyHD - 0.05), 0.30, 0.090, 0.38, 0.012);
  }
  // Small cast-iron roof drain / stairwell vent stack pipe emerging on rear slope
  b.addCylinder(0.88, -0.45, 2.25, 2.66, 0.048, 0.048, 10, true, true);
  b.addCylinder(0.88, -0.45, 2.66, 2.72, 0.072, 0.032, 10, true, true);

  // 5. Recessed Paneled Steel Roof-Access Door on +Z (x: -0.50..+0.50, y: 0.14..2.12)
  // Raised concrete entry threshold step protruding to z = +1.40
  b.addBeveledBox(0, 0.08, bodyHD + 0.02, 1.18, 0.16, 0.24, 0.010);
  // Cut-stone door lintel & angled sheet-metal rain drip hood over entry
  b.addBeveledBox(0, 2.18, bodyHD + 0.015, 1.24, 0.135, 0.20, 0.010);
  b.addBeveledBox(0, 2.115, bodyHD + 0.075, 1.10, 0.032, 0.12, 0.005);

  // Steel channel door frame inside brick opening
  const doorZ = bodyHD - 0.14;
  for (const sx of [-1, 1]) {
    b.addBox(sx * 0.475 - 0.025, 0.16, doorZ - 0.04, sx * 0.475 + 0.025, 2.12, bodyHD - 0.01);
  }
  b.addBox(-0.50, 2.075, doorZ - 0.04, 0.50, 2.12, bodyHD - 0.01);

  // Fire-rated stamped-panel steel door leaf (x: -0.45..+0.45, y: 0.16..2.075)
  b.addBox(-0.45, 0.165, doorZ - 0.026, 0.45, 2.075, doorZ + 0.026);
  // Upper & lower stamped raised-panel reliefs on +Z door face
  b.addBeveledBox(0, 1.54, doorZ + 0.030, 0.64, 0.72, 0.018, 0.008);
  b.addBeveledBox(0, 0.66, doorZ + 0.030, 0.64, 0.68, 0.018, 0.008);
  // Industrial lever handle, backplate, deadbolt & 3 steel hinges
  b.addBeveledBox(0.365, 1.06, doorZ + 0.032, 0.062, 0.22, 0.012, 0.003);
  addHorizontalCylinderZ(b, 0.365, 1.02, doorZ + 0.036, doorZ + 0.082, 0.012, 0.012, 8, true);
  b.addBeveledBox(0.315, 1.02, doorZ + 0.084, 0.125, 0.022, 0.018, 0.004); // horizontal lever grip
  addHorizontalCylinderZ(b, 0.365, 1.11, doorZ + 0.036, doorZ + 0.052, 0.014, 0.013, 8, true);
  for (const hy of [0.38, 1.10, 1.84]) {
    b.addCylinder(-0.448, doorZ + 0.026, hy - 0.045, hy + 0.045, 0.010, 0.010, 8, true, true);
  }

  // 6. Small Louvered Gable Vents on +Z and -Z Gable Peaks (y: 2.34..2.58)
  for (const sz of [-1, 1] as const) {
    const vz = sz * (bodyHD + 0.018);
    // Molded vent surround frame
    b.addBeveledBox(0, 2.345, vz, 0.64, 0.038, 0.075, 0.006); // sill
    b.addBeveledBox(0, 2.585, vz, 0.60, 0.034, 0.068, 0.006); // head
    b.addBeveledBox(-0.285, 2.465, vz, 0.038, 0.24, 0.068, 0.005); // left jamb
    b.addBeveledBox(0.285, 2.465, vz, 0.038, 0.24, 0.068, 0.005); // right jamb
    // 5 crisp tilted metal louver slats
    for (let i = 0; i < 5; i++) {
      const ly = 2.382 + i * 0.041;
      addLouverSlatZ(b, 0, ly, vz + sz * 0.005, 0.53, 0.044, 0.008, sz, 0.58);
    }
  }

  return b.build();
}

// ============================================================================
// 8. Main Street Curved Gooseneck Barn-Lamp Sconce (`sconce_corridor_gooseneck_lamp`)
// ============================================================================

function generateGooseneckLampSconce(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.36 x 0.52 x 0.58 | x: -0.18..+0.18, y: 0..0.52, z: -0.02..+0.56
  const mountY = 0.28;
  const lampZ = 0.38;

  // 1. Circular Cast-Iron Wall Backplate Flush at Z = 0 (z: -0.02..+0.062)
  // Embedded mounting flange ring + stepped beveled canopy plate + threaded conduit hub
  addHorizontalCylinderZ(b, 0, mountY, -0.020, 0.012, 0.072, 0.070, 20, true);
  addHorizontalCylinderZ(b, 0, mountY, 0.012, 0.026, 0.068, 0.056, 20, true);
  addHorizontalCylinderZ(b, 0, mountY, 0.026, 0.042, 0.046, 0.032, 16, true);
  addHorizontalCylinderZ(b, 0, mountY, 0.042, 0.064, 0.024, 0.021, 6, true); // hex lock-nut

  // 4 perimeter cast-iron mounting screw bosses at 45° diagonals
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addHorizontalCylinderZ(
      b,
      Math.cos(a) * 0.056,
      mountY + Math.sin(a) * 0.056,
      0.010,
      0.024,
      0.007,
      0.006,
      8,
      true
    );
  }

  // 2. Sweeping Curved Gooseneck Conduit Pipe (from wall hub to lamp stem apex)
  // Smooth cubic/arc spine rising to y = 0.509 (outer radius reaches y = 0.520) and curving cleanly down to (0, 0.355, lampZ)
  const pipePts: Vec3[] = [
    [0, mountY, 0.048],
    [0, mountY + 0.004, 0.088],
    [0, mountY + 0.024, 0.125],
    [0, mountY + 0.064, 0.156],
    [0, mountY + 0.115, 0.184],
    [0, mountY + 0.165, 0.214],
    [0, mountY + 0.204, 0.248],
    [0, mountY + 0.226, 0.285],
    [0, mountY + 0.228, 0.320],
    [0, mountY + 0.210, 0.350],
    [0, mountY + 0.174, 0.370],
    [0, mountY + 0.130, lampZ],
    [0, 0.355, lampZ],
  ];
  addTubePath(b, pipePts, 0.0115, 10, true, true);

  // Subtle curved tension brace strut under the rising gooseneck elbow
  const bracePts: Vec3[] = [
    [0, mountY - 0.048, 0.020],
    [0, mountY - 0.025, 0.078],
    [0, mountY + 0.032, 0.135],
    [0, mountY + 0.095, 0.174],
  ];
  addTubePath(b, bracePts, 0.0055, 6, true, true);
  // Wall lug for lower brace
  addHorizontalCylinderZ(b, 0, mountY - 0.048, 0.008, 0.028, 0.014, 0.012, 8, true);

  // Hexagonal socket union nut & ventilated cast-metal lamp neck collar above shade
  b.addCylinder(0, lampZ, 0.356, 0.376, 0.022, 0.022, 6, true, true);
  b.addCylinder(0, lampZ, 0.340, 0.356, 0.028, 0.020, 10, true, true);

  // 3. Spun-Lathe Flared Industrial Barn-Lamp Shade (double-walled watertight lathe!)
  // Reaches outer radius 0.180 -> X ∈ [-0.18, +0.18], Z ∈ [0.20, +0.56]
  const shadeProfile: Vec2[] = [
    // Inner ceiling hub -> inner sloped reflector wall -> rolled outer lip -> outer flared dome -> top collar
    [0.026, 0.312],
    [0.048, 0.296],
    [0.098, 0.252],
    [0.148, 0.200],
    [0.170, 0.164],
    // Rolled enamel bottom rim bead
    [0.176, 0.156],
    [0.180, 0.162],
    [0.178, 0.172],
    // Exterior flared industrial barn-lamp bell curve
    [0.156, 0.208],
    [0.108, 0.262],
    [0.064, 0.302],
    [0.044, 0.314],
    // Ventilated upper socket neck bell
    [0.042, 0.336],
    [0.030, 0.348],
    [0.022, 0.352],
  ];
  b.addLathe(0, lampZ, shadeProfile, 20, false);

  // 4. Inner Socket, Edison Bulb & Protective Wire Guard Cage (descends cleanly to y = 0.000)
  // Inner porcelain lamp socket & glass bulb globe (addLathe)
  b.addLathe(
    0,
    lampZ,
    [
      [0.0, 0.075],
      [0.022, 0.082],
      [0.036, 0.105],
      [0.040, 0.138],
      [0.032, 0.174],
      [0.020, 0.208],
      [0.018, 0.242],
      [0.024, 0.256],
      [0.024, 0.308],
    ],
    12,
    false
  );

  // Protective vintage 4-rib wire bulb guard cage descending cleanly to Y = 0.000
  // Bottom protective wire ring + mid ring
  const ringSegs = 12;
  for (const [ry, rr] of [
    [0.092, 0.068],
    [0.022, 0.034],
  ] as const) {
    const ringPts: Vec3[] = [];
    for (let i = 0; i <= ringSegs; i++) {
      const a = (i / ringSegs) * Math.PI * 2;
      ringPts.push([Math.cos(a) * rr, ry, lampZ + Math.sin(a) * rr]);
    }
    addTubePath(b, ringPts, 0.0032, 5, false, false);
  }
  // 4 curved vertical guard ribs joining shade rim to bottom cage ring
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ribPts: Vec3[] = [
      [ca * 0.074, 0.220, lampZ + sa * 0.074],
      [ca * 0.076, 0.145, lampZ + sa * 0.076],
      [ca * 0.068, 0.092, lampZ + sa * 0.068],
      [ca * 0.034, 0.022, lampZ + sa * 0.034],
      [0, 0.003, lampZ],
    ];
    addTubePath(b, ribPts, 0.0032, 5, true, true);
  }

  return b.build();
}

// ============================================================================
// Exported 1900s–1920s Main Street Corridor Roofs, Dormers, Doors & Sconces
// ============================================================================

export const HIST_CORRIDOR_ROOFS_AND_DOORS: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'door_corridor_recessed_commercial',
      name: '1900s Main Street Recessed Dark-Timber Double Shop Door',
      category: 'door',
      tags: ['historical', 'entrance', 'vernacular', 'taxpayer', 'minimal_trim', 'commercial'],
      eraRange: [1890, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'door_corridor_recessed_commercial',
        params: {},
      },
      bounds: { width: 1.55, height: 2.75, depth: 0.44 },
      embedDepth: 0.28,
      protrusionDepth: 0.16,
      cutout: { width: 1.36, height: 2.58, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.22, 0.19, 0.17],
      roughness: 0.56,
      metalness: 0.08,
    },
    generate: () => generateRecessedCommercialDoor(),
  },
  {
    manifest: {
      id: 'door_corridor_narrow_row_single',
      name: 'Victorian Narrow Rowhouse Side-Entry Paneled Door & Transom',
      category: 'door',
      tags: ['historical', 'entrance', 'vernacular', 'victorian', 'infill', 'commercial'],
      eraRange: [1875, 1925],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_corridor_narrow_row_single',
        params: {},
      },
      bounds: { width: 1.15, height: 2.70, depth: 0.42 },
      embedDepth: 0.26,
      protrusionDepth: 0.16,
      cutout: { width: 0.94, height: 2.48, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.34, 0.14, 0.14],
      roughness: 0.54,
      metalness: 0.06,
    },
    generate: () => generateNarrowRowSingleDoor(),
  },
  {
    manifest: {
      id: 'door_corridor_loft_steel_double',
      name: 'Brick Loft Industrial Steel Double Door & Multi-Pane Transom',
      category: 'door',
      tags: ['historical', 'entrance', 'loft', 'industrial_sash', 'pier_spandrel', 'commercial'],
      eraRange: [1895, 1940],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'door_corridor_loft_steel_double',
        params: {},
      },
      bounds: { width: 1.75, height: 2.85, depth: 0.40 },
      embedDepth: 0.26,
      protrusionDepth: 0.14,
      cutout: { width: 1.56, height: 2.68, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.16, 0.17, 0.18],
      roughness: 0.42,
      metalness: 0.72,
    },
    generate: () => generateLoftSteelDoubleDoor(),
  },
  {
    manifest: {
      id: 'dormer_corridor_victorian_slender',
      name: 'Second Empire Slender Gabled Slate Mansard Dormer',
      category: 'dormer',
      tags: ['historical', 'victorian', 'mansard', 'tall_slender', 'vernacular'],
      eraRange: [1865, 1915],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'dormer_corridor_victorian_slender',
        params: {},
      },
      bounds: { width: 1.15, height: 2.05, depth: 1.35 },
      embedDepth: 0.75,
      protrusionDepth: 0.60,
      sockets: [],
      defaultColor: [0.28, 0.29, 0.31],
      roughness: 0.68,
      metalness: 0.16,
    },
    generate: () => generateVictorianSlenderDormer(),
  },
  {
    manifest: {
      id: 'dormer_corridor_segmental_slate',
      name: 'Victorian Segmental Copper-and-Slate Hood Mansard Dormer',
      category: 'dormer',
      tags: ['historical', 'victorian', 'mansard', 'arched', 'vernacular'],
      eraRange: [1870, 1920],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'dormer_corridor_segmental_slate',
        params: {},
      },
      bounds: { width: 1.25, height: 1.95, depth: 1.35 },
      embedDepth: 0.75,
      protrusionDepth: 0.60,
      sockets: [],
      defaultColor: [0.32, 0.33, 0.35],
      roughness: 0.64,
      metalness: 0.22,
    },
    generate: () => generateSegmentalSlateDormer(),
  },
  {
    manifest: {
      id: 'roof_corridor_glass_penthouse_monitor',
      name: 'Adapted Loft Setback Rooftop Glass Clerestory Penthouse Monitor',
      category: 'rooftop_bulkhead',
      tags: ['historical', 'loft', 'commercial', 'industrial_sash', 'adapted_modern'],
      eraRange: [1900, 1945],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'roof_corridor_glass_penthouse_monitor',
        params: {},
      },
      bounds: { width: 5.40, height: 2.65, depth: 4.20 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.22, 0.23, 0.25],
      roughness: 0.44,
      metalness: 0.62,
    },
    generate: () => generateGlassPenthouseMonitor(),
  },
  {
    manifest: {
      id: 'roof_corridor_brick_stair_headhouse',
      name: 'Utilitarian Brick Rooftop Stair Headhouse with Stone Coping',
      category: 'rooftop_bulkhead',
      tags: ['historical', 'vernacular', 'taxpayer', 'brick', 'commercial'],
      eraRange: [1880, 1935],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'roof_corridor_brick_stair_headhouse',
        params: {},
      },
      bounds: { width: 3.40, height: 2.80, depth: 2.80 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.56, 0.33, 0.25],
      roughness: 0.85,
      metalness: 0.04,
    },
    generate: () => generateBrickStairHeadhouse(),
  },
  {
    manifest: {
      id: 'sconce_corridor_gooseneck_lamp',
      name: '1900s Main Street Curved Gooseneck Barn-Lamp Wall Sconce',
      category: 'sconce',
      tags: ['historical', 'vernacular', 'taxpayer', 'loft', 'commercial'],
      eraRange: [1890, 1945],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'sconce_corridor_gooseneck_lamp',
        params: {},
      },
      bounds: { width: 0.36, height: 0.52, depth: 0.58 },
      embedDepth: 0.02,
      protrusionDepth: 0.56,
      sockets: [],
      defaultColor: [0.15, 0.16, 0.17],
      roughness: 0.36,
      metalness: 0.78,
    },
    generate: () => generateGooseneckLampSconce(),
  },
];
