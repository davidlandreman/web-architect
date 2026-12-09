import {
  MeshBuilder,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

// ============================================================================
// Shared Architectural Micro-Geometry Helpers (Right-Handed Y-Up, Outward +Z)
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

/**
 * Extrude a closed 2D `[y, z]` profile along X from `x0` to `x1` (`x1 > x0`).
 * Automatically normalizes winding so all side quads and end caps face outward.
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
 * Extrude a closed 2D `[x, y]` profile along Z from `z0` to `z1` (`z1 > z0`).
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
 * Extrude a closed 2D `[x, z]` profile vertically along Y from `y0` to `y1` (`y1 > y0`).
 */
function addExtrudedProfileY(
  b: MeshBuilder,
  y0: number,
  y1: number,
  profileXZ: readonly Vec2[],
  capEnds = true
): void {
  if (y1 <= y0 + 1e-6 || profileXZ.length < 3) return;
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

/** Add a horizontal cylinder/frustum aligned with the X axis from `x0` to `x1`. */
function addHorizontalCylinderX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  r0: number,
  r1 = r0,
  segments = 8,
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

/** Add a horizontal cylinder/frustum aligned with the Z axis from `z0` to `z1`. */
function addHorizontalCylinderZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  r0: number,
  r1 = r0,
  segments = 8,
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

/** Add a cylindrical strut/rod between arbitrary 3D points `p0` and `p1`. */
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
  if (len < 1e-6) return;
  const dir: Vec3 = [dx / len, dy / len, dz / len];

  const ref: Vec3 = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let ux = ref[1] * dir[2] - ref[2] * dir[1];
  let uy = ref[2] * dir[0] - ref[0] * dir[2];
  let uz = ref[0] * dir[1] - ref[1] * dir[0];
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;

  const vx = dir[1] * uz - dir[2] * uy;
  const vy = dir[2] * ux - dir[0] * uz;
  const vz = dir[0] * uy - dir[1] * ux;

  const n = Math.max(3, segments);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const c0 = Math.cos(a0) * radius;
    const s0 = Math.sin(a0) * radius;
    const c1 = Math.cos(a1) * radius;
    const s1 = Math.sin(a1) * radius;

    const r0x = ux * c0 + vx * s0;
    const r0y = uy * c0 + vy * s0;
    const r0z = uz * c0 + vz * s0;
    const r1x = ux * c1 + vx * s1;
    const r1y = uy * c1 + vy * s1;
    const r1z = uz * c1 + vz * s1;

    const q00: Vec3 = [p0[0] + r0x, p0[1] + r0y, p0[2] + r0z];
    const q10: Vec3 = [p0[0] + r1x, p0[1] + r1y, p0[2] + r1z];
    const q11: Vec3 = [p1[0] + r1x, p1[1] + r1y, p1[2] + r1z];
    const q01: Vec3 = [p1[0] + r0x, p1[1] + r0y, p1[2] + r0z];
    b.addQuad(q00, q10, q11, q01);

    if (capEnds) {
      b.addFlatTri(p1, q01, q11);
      b.addFlatTri(p0, q10, q00);
    }
  }
}

/** Add an oriented rectangular bar/beam between `p0` and `p1` with cross-section `width x height`. */
function addOrientedBox(
  b: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  width: number,
  height: number,
  upHint: Vec3 = [0, 1, 0]
): void {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return;
  const dir: Vec3 = [dx / len, dy / len, dz / len];

  let ref = upHint;
  if (Math.abs(dir[0] * ref[0] + dir[1] * ref[1] + dir[2] * ref[2]) > 0.96) {
    ref = [1, 0, 0];
  }
  let ux = ref[1] * dir[2] - ref[2] * dir[1];
  let uy = ref[2] * dir[0] - ref[0] * dir[2];
  let uz = ref[0] * dir[1] - ref[1] * dir[0];
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;

  const vx = dir[1] * uz - dir[2] * uy;
  const vy = dir[2] * ux - dir[0] * uz;
  const vz = dir[0] * uy - dir[1] * ux;

  const hw = width * 0.5;
  const hh = height * 0.5;

  const pt = (base: Vec3, su: number, sv: number): Vec3 => [
    base[0] + ux * su + vx * sv,
    base[1] + uy * su + vy * sv,
    base[2] + uz * su + vz * sv,
  ];

  const a00 = pt(p0, -hw, -hh);
  const a10 = pt(p0, hw, -hh);
  const a11 = pt(p0, hw, hh);
  const a01 = pt(p0, -hw, hh);

  const b00 = pt(p1, -hw, -hh);
  const b10 = pt(p1, hw, -hh);
  const b11 = pt(p1, hw, hh);
  const b01 = pt(p1, -hw, hh);

  // +dir, -dir, +u, -u, +v, -v
  b.addQuad(b00, b10, b11, b01);
  b.addQuad(a10, a00, a01, a11);
  b.addQuad(b10, a10, a11, b11);
  b.addQuad(a00, b00, b01, a01);
  b.addQuad(b01, b11, a11, a01);
  b.addQuad(a00, a10, b10, b00);
}

/** Add a recessed molded bulkhead panel framed by 4 perimeter rails + beveled inner tablet. */
function addRecessedBulkheadPanel(
  b: MeshBuilder,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  zFace: number,
  frameW = 0.042,
  frameDepth = 0.032,
  bevel = 0.008
): void {
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < frameW * 2.2 || h < frameW * 2.2) return;
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;

  // Outer perimeter stiles and rails proud of the recessed panel field
  b.addBeveledBox(x0 + frameW * 0.5, cy, zFace + frameDepth * 0.5, frameW, h, frameDepth, bevel);
  b.addBeveledBox(x1 - frameW * 0.5, cy, zFace + frameDepth * 0.5, frameW, h, frameDepth, bevel);
  b.addBeveledBox(cx, y0 + frameW * 0.5, zFace + frameDepth * 0.5, w - frameW * 1.9, frameW, frameDepth, bevel);
  b.addBeveledBox(cx, y1 - frameW * 0.5, zFace + frameDepth * 0.5, w - frameW * 1.9, frameW, frameDepth, bevel);

  // Inner stepped raised tablet with crisp beveled highlight edge
  const innerW = w - frameW * 2.4;
  const innerH = h - frameW * 2.4;
  if (innerW > 0.06 && innerH > 0.06) {
    b.addBeveledBox(cx, cy, zFace + frameDepth * 0.28, innerW, innerH, frameDepth * 0.52, bevel * 1.15);
  }
}

// ============================================================================
// 1. Brick Taxpayer Dark Cast-Iron Storefront (`sf_corridor_brick_taxpayer`)
//    Bounds: 2.85 x 3.25 x 0.44 (embed 0.26, protrusion 0.18)
// ============================================================================

function generateCorridorBrickTaxpayer(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.425..+1.425, y: 0..3.25, z: -0.26..+0.18
  const halfW = 1.425;
  const H = 3.25;
  const bulkTopY = 0.55;
  const transomBotY = 2.42;
  const transomTopY = 3.04;
  const revealBackZ = -0.26;
  const frameZ = -0.08;

  // 1. Outer Jamb Liners & Stepped Brick-Mold Casings (x = ±1.425)
  for (const s of [-1, 1]) {
    const outerX = s * halfW;
    const innerX = s * (halfW - 0.11);
    const x0 = Math.min(outerX, innerX);
    const x1 = Math.max(outerX, innerX);
    const cx = (x0 + x1) * 0.5;
    // Deep masonry reveal jamb liner
    b.addBox(x0, 0, revealBackZ, x1, transomTopY + 0.04, 0.04);
    // Proud outer cast-iron casing pilaster strip
    b.addBeveledBox(cx, (transomTopY + 0.04) * 0.5, 0.055, 0.11, transomTopY + 0.04, 0.09, 0.009);
    // Base plinth shoe & transom collar block on jamb
    b.addBeveledBox(cx - s * 0.008, 0.12, 0.072, 0.122, 0.24, 0.12, 0.01);
    b.addBeveledBox(cx - s * 0.008, transomBotY + 0.04, 0.075, 0.12, 0.14, 0.11, 0.009);
    // Inner glazing stop bead
    const stopX = s * (halfW - 0.125);
    b.addBox(stopX - 0.015, bulkTopY, frameZ - 0.03, stopX + 0.015, transomBotY, frameZ + 0.03);
  }

  // 2. Low Paneled Bulkhead Kickplate (y: 0..0.55)
  // Solid cast-iron/stone bulkhead core wall spanning between jambs
  b.addBox(-halfW + 0.10, 0.0, revealBackZ, halfW - 0.10, bulkTopY - 0.04, 0.015);
  // Stepped bottom plinth curb (y: 0..0.11)
  b.addBeveledBox(0, 0.055, 0.035, halfW * 2 - 0.18, 0.11, 0.11, 0.01);
  // Three recessed molded bulkhead panels across the storefront width
  const bulkSpan = (halfW - 0.13) * 2;
  const panelCount = 3;
  const panelW = bulkSpan / panelCount;
  for (let i = 0; i < panelCount; i++) {
    const px0 = -halfW + 0.13 + i * panelW + 0.015;
    const px1 = -halfW + 0.13 + (i + 1) * panelW - 0.015;
    addRecessedBulkheadPanel(b, px0, px1, 0.125, bulkTopY - 0.065, 0.015, 0.038, 0.032, 0.007);
  }
  // Projecting profiled display sill ledge at y = 0.55
  const sillProfileYZ: Vec2[] = [
    [bulkTopY - 0.065, revealBackZ],
    [bulkTopY - 0.065, 0.075],
    [bulkTopY - 0.045, 0.095],
    [bulkTopY - 0.015, 0.115],
    [bulkTopY + 0.015, 0.115],
    [bulkTopY + 0.025, 0.075],
    [bulkTopY + 0.025, revealBackZ],
  ];
  addExtrudedProfileX(b, -halfW + 0.06, halfW - 0.06, sillProfileYZ, true);

  // 3. Slim Intermediate Display Mullions (dividing display window into 3 clear bays)
  for (const mx of [-0.44, 0.44]) {
    // Structural core vertical mullion
    b.addBeveledBox(mx, (bulkTopY + transomBotY) * 0.5, frameZ + 0.02, 0.062, transomBotY - bulkTopY, 0.11, 0.008);
    // Proud front iron nose molding rib
    b.addBeveledBox(mx, (bulkTopY + transomBotY) * 0.5, frameZ + 0.08, 0.034, transomBotY - bulkTopY - 0.04, 0.045, 0.006);
    // Base shoe & top collar molding
    b.addBeveledBox(mx, bulkTopY + 0.055, frameZ + 0.045, 0.088, 0.08, 0.13, 0.008);
    b.addBeveledBox(mx, transomBotY - 0.045, frameZ + 0.045, 0.084, 0.07, 0.125, 0.008);
  }

  // 4. Stepped Horizontal Transom Bar (y: 2.40..2.50)
  const transomBarYZ: Vec2[] = [
    [transomBotY - 0.02, revealBackZ],
    [transomBotY - 0.02, 0.08],
    [transomBotY + 0.01, 0.105],
    [transomBotY + 0.055, 0.125],
    [transomBotY + 0.085, 0.125],
    [transomBotY + 0.10, 0.09],
    [transomBotY + 0.10, revealBackZ],
  ];
  addExtrudedProfileX(b, -halfW + 0.05, halfW - 0.05, transomBarYZ, true);

  // 5. Dark Prism-Grid Transom Mullion Lattice (y: 2.50..3.04, open cells - NO glass quads)
  const trInnerW = halfW - 0.12;
  const trBot = transomBotY + 0.10;
  const trTop = transomTopY;
  const trZ = frameZ + 0.01;
  // Perimeter transom frame rails
  b.addBox(-trInnerW, trBot, trZ - 0.035, trInnerW, trBot + 0.03, trZ + 0.035);
  b.addBox(-trInnerW, trTop - 0.03, trZ - 0.035, trInnerW, trTop, trZ + 0.035);
  // Horizontal mid prism bar
  const trMidY = (trBot + trTop) * 0.5;
  b.addBox(-trInnerW, trMidY - 0.014, trZ - 0.024, trInnerW, trMidY + 0.014, trZ + 0.028);
  // 8 vertical prism-grid muntins creating 9x2 prism-glass bays
  const prismCols = 9;
  for (let i = 1; i < prismCols; i++) {
    const px = -trInnerW + (i / prismCols) * (trInnerW * 2);
    const isMajor = i === 3 || i === 6;
    const hw = isMajor ? 0.019 : 0.011;
    const hd = isMajor ? 0.032 : 0.022;
    b.addBox(px - hw, trBot + 0.02, trZ - hd, px + hw, trTop - 0.02, trZ + hd);
  }

  // 6. Flat Riveted Steel Header Lintel Beam (y: 3.04..3.25, z: -0.26..+0.18)
  const lintelBotY = transomTopY;
  // Lower projecting steel shelf flange
  b.addBeveledBox(0, lintelBotY + 0.02, -0.04, halfW * 2, 0.04, 0.40, 0.006);
  // Recessed steel fascia web plate
  b.addBox(-halfW, lintelBotY + 0.04, revealBackZ, halfW, H - 0.045, 0.11);
  // Upper steel cap flange projecting cleanly to z = +0.18
  b.addBeveledBox(0, H - 0.022, -0.04, halfW * 2, 0.045, 0.44, 0.007);
  // Vertical end bearing plates + central splice plate with raised steel rivet bosses
  for (const bx of [-halfW + 0.08, 0, halfW - 0.08]) {
    b.addBeveledBox(bx, (lintelBotY + H) * 0.5, 0.125, 0.12, H - lintelBotY - 0.085, 0.03, 0.005);
  }
  const rivetCount = 11;
  for (let i = 0; i < rivetCount; i++) {
    const rx = -halfW + 0.16 + (i / (rivetCount - 1)) * (halfW * 2 - 0.32);
    addHorizontalCylinderZ(b, rx, lintelBotY + 0.075, 0.105, 0.132, 0.012, 0.01, 6);
    addHorizontalCylinderZ(b, rx, H - 0.075, 0.105, 0.132, 0.012, 0.01, 6);
  }

  return b.build();
}

// ============================================================================
// 2. Victorian Painted Crimson Fascia Storefront (`sf_corridor_painted_crimson_beam`)
//    Bounds: 2.80 x 3.30 x 0.46 (embed 0.24, protrusion 0.22)
// ============================================================================

function generateCorridorPaintedCrimsonBeam(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.40..+1.40, y: 0..3.30, z: -0.24..+0.22
  const halfW = 1.40;
  const H = 3.30;
  const bulkTopY = 0.60;
  const transomBotY = 2.34;
  const beamBotY = 2.88; // 0.42m tall molded fascia cornice beam
  const revealBackZ = -0.24;
  const frameZ = -0.08;

  // 1. Flanking Recessed Jambs & Slender Corner Cast-Iron Colonnettes (x = ±1.31)
  for (const s of [-1, 1]) {
    const jx0 = s < 0 ? -halfW : halfW - 0.13;
    const jx1 = s < 0 ? -halfW + 0.13 : halfW;
    b.addBox(jx0, 0, revealBackZ, jx1, beamBotY + 0.02, 0.02);

    const colX = s * (halfW - 0.09);
    const colZ = 0.065;
    // Molded Victorian square plinth base (y: 0..0.60)
    b.addBeveledBox(colX, 0.055, colZ, 0.16, 0.11, 0.14, 0.01);
    b.addBeveledBox(colX, 0.32, colZ - 0.005, 0.132, 0.42, 0.12, 0.009);
    b.addBeveledBox(colX, 0.56, colZ + 0.005, 0.155, 0.08, 0.14, 0.01);
    // Turned slender engaged colonnette shaft (y: 0.60..2.70)
    b.addCylinder(colX, colZ, 0.60, 0.66, 0.064, 0.052, 8);
    b.addCylinder(colX, colZ, 0.66, 2.66, 0.048, 0.044, 8);
    // Mid-shaft decorative astragal ring bands
    b.addCylinder(colX, colZ, 1.42, 1.46, 0.057, 0.057, 8);
    b.addCylinder(colX, colZ, 2.34, 2.38, 0.058, 0.058, 8);
    // Stepped classical capital supporting the cornice end-console (y: 2.66..2.88)
    b.addCylinder(colX, colZ, 2.66, 2.74, 0.045, 0.068, 8);
    b.addBeveledBox(colX, 2.78, colZ, 0.15, 0.075, 0.145, 0.01);
    b.addBeveledBox(colX, 2.845, colZ + 0.01, 0.17, 0.065, 0.165, 0.01);
  }

  // 2. Recessed Square-Paneled Victorian Bulkhead (y: 0..0.60)
  b.addBox(-halfW + 0.13, 0, revealBackZ, halfW - 0.13, bulkTopY - 0.05, 0.02);
  // Molded lower curb base
  b.addBeveledBox(0, 0.05, 0.04, (halfW - 0.13) * 2, 0.10, 0.10, 0.01);
  // 4 square recessed wood-and-iron panels with raised beveled centers
  const bulkInnerW = (halfW - 0.16) * 2;
  const sqCols = 4;
  const sqW = bulkInnerW / sqCols;
  for (let i = 0; i < sqCols; i++) {
    const px0 = -halfW + 0.16 + i * sqW + 0.014;
    const px1 = -halfW + 0.16 + (i + 1) * sqW - 0.014;
    addRecessedBulkheadPanel(b, px0, px1, 0.115, bulkTopY - 0.07, 0.02, 0.036, 0.032, 0.007);
  }
  // Profiled overhanging display window sill molding
  const sillYZ: Vec2[] = [
    [bulkTopY - 0.07, revealBackZ],
    [bulkTopY - 0.07, 0.075],
    [bulkTopY - 0.045, 0.105],
    [bulkTopY - 0.01, 0.13],
    [bulkTopY + 0.018, 0.13],
    [bulkTopY + 0.03, 0.08],
    [bulkTopY + 0.03, revealBackZ],
  ];
  addExtrudedProfileX(b, -halfW + 0.11, halfW - 0.11, sillYZ, true);

  // 3. Intermediate Slender Display Mullions (3-bay shopfront glass opening)
  for (const mx of [-0.42, 0.42]) {
    b.addBeveledBox(mx, (bulkTopY + transomBotY) * 0.5, frameZ + 0.025, 0.056, transomBotY - bulkTopY, 0.105, 0.007);
    b.addCylinder(mx, frameZ + 0.078, bulkTopY + 0.04, transomBotY - 0.04, 0.021, 0.021, 8);
    b.addBeveledBox(mx, bulkTopY + 0.06, frameZ + 0.05, 0.084, 0.085, 0.125, 0.008);
    b.addBeveledBox(mx, transomBotY - 0.045, frameZ + 0.05, 0.08, 0.075, 0.12, 0.008);
  }

  // 4. Molded Transom Bar & Divided Transom Lights (y: 2.34..2.88)
  const transomBarYZ: Vec2[] = [
    [transomBotY - 0.02, revealBackZ],
    [transomBotY - 0.02, 0.085],
    [transomBotY + 0.015, 0.115],
    [transomBotY + 0.065, 0.12],
    [transomBotY + 0.095, 0.08],
    [transomBotY + 0.095, revealBackZ],
  ];
  addExtrudedProfileX(b, -halfW + 0.11, halfW - 0.11, transomBarYZ, true);

  // Divided Victorian transom muntins (6 vertical + 1 top horizontal rail, open lites)
  const trX = halfW - 0.15;
  const trY0 = transomBotY + 0.095;
  const trY1 = beamBotY;
  const trZ = frameZ + 0.02;
  b.addBox(-trX, trY0, trZ - 0.03, trX, trY0 + 0.028, trZ + 0.03);
  b.addBox(-trX, trY1 - 0.028, trZ - 0.03, trX, trY1, trZ + 0.03);
  b.addBox(-trX, trY1 - 0.145, trZ - 0.02, trX, trY1 - 0.12, trZ + 0.022);
  const trCols = 6;
  for (let i = 1; i < trCols; i++) {
    const px = -trX + (i / trCols) * (trX * 2);
    const hw = i === 2 || i === 4 ? 0.02 : 0.012;
    b.addBox(px - hw, trY0 + 0.02, trZ - 0.024, px + hw, trY1 - 0.02, trZ + 0.024);
  }

  // 5. Bold Painted Wood-and-Iron Molded Fascia Cornice Beam (y: 2.88..3.30, height 0.42m)
  // Extruded multi-stepped Victorian cornice + frieze beam profile
  const corniceBeamYZ: Vec2[] = [
    [beamBotY, revealBackZ],
    [beamBotY, 0.11],
    [beamBotY + 0.035, 0.135],
    [beamBotY + 0.06, 0.095],
    [beamBotY + 0.255, 0.095], // recessed signboard frieze band
    [beamBotY + 0.28, 0.13],
    [beamBotY + 0.315, 0.155],
    [beamBotY + 0.345, 0.195],
    [beamBotY + 0.38, 0.22], // bold projecting crown nose
    [H, 0.22],
    [H, 0.16],
    [H, revealBackZ],
  ];
  addExtrudedProfileX(b, -halfW, halfW, corniceBeamYZ, true);

  // Recessed signboard panel molding fillets across frieze face
  b.addBeveledBox(0, beamBotY + 0.155, 0.105, halfW * 2 - 0.44, 0.15, 0.024, 0.007);

  // Flanking carved console end-blocks on the fascia beam directly above colonnettes
  for (const s of [-1, 1]) {
    const bx = s * (halfW - 0.095);
    b.addBeveledBox(bx, beamBotY + 0.165, 0.14, 0.18, 0.29, 0.12, 0.012);
    b.addBeveledBox(bx, beamBotY + 0.165, 0.185, 0.085, 0.20, 0.05, 0.008);
  }

  // Crisp Victorian dentil row tucked beneath the projecting cornice crown
  const dentilCount = 11;
  for (let i = 0; i < dentilCount; i++) {
    const dx = -(halfW - 0.24) + (i / (dentilCount - 1)) * ((halfW - 0.24) * 2);
    b.addBox(dx - 0.028, beamBotY + 0.275, 0.115, dx + 0.028, beamBotY + 0.32, 0.168);
  }

  return b.build();
}

// ============================================================================
// 3. Recessed Angled Vestibule Shopfront (`sf_corridor_recessed_vestibule`)
//    Bounds: 2.90 x 3.30 x 0.62 (embed 0.44, protrusion 0.18)
// ============================================================================

function generateCorridorRecessedVestibule(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.45..+1.45, y: 0..3.30, z: -0.44..+0.18
  const halfW = 1.45;
  const H = 3.30;
  const bulkTopY = 0.56;
  const transomBotY = 2.54;
  const transomTopY = 3.10;
  const outerZ = 0.02;
  const innerZ = -0.40;
  const backZ = -0.44;
  const frontCornerX = 0.90; // front display turns inward here
  const doorPocketX = 0.54;  // recessed central entry pocket width = 1.08m

  // 1. Flanking Masonry Jamb Liners & Outer Pilasters (x = ±1.45)
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -halfW : halfW - 0.11;
    const x1 = s < 0 ? -halfW + 0.11 : halfW;
    const cx = (x0 + x1) * 0.5;
    b.addBox(x0, 0, backZ, x1, transomTopY + 0.02, outerZ + 0.02);
    b.addBeveledBox(cx, (transomTopY + 0.02) * 0.5, 0.055, 0.11, transomTopY + 0.02, 0.095, 0.009);
    b.addBeveledBox(cx - s * 0.006, 0.11, 0.075, 0.12, 0.22, 0.12, 0.01);
  }

  // 2. Splayed Bulkhead Display Bases (left and right angled showcase bays, y: 0..0.56)
  for (const s of [-1, 1]) {
    const outerWallX = s * (halfW - 0.10);
    const turnX = s * frontCornerX;
    const pocketX = s * doorPocketX;

    // Extruded polygonal bulkhead solid matching the splayed shopfront geometry
    const bulkPolyXZ: Vec2[] = [
      [outerWallX, backZ],
      [outerWallX, outerZ],
      [turnX, outerZ],
      [pocketX, innerZ],
      [pocketX, backZ],
    ];
    addExtrudedProfileY(b, 0.0, bulkTopY - 0.04, bulkPolyXZ, true);

    // Projecting beveled sill cap following the exact splayed plan (+0.035m overhang)
    const sillPolyXZ: Vec2[] = [
      [outerWallX, backZ],
      [outerWallX, outerZ + 0.045],
      [turnX - s * 0.01, outerZ + 0.045],
      [pocketX - s * 0.035, innerZ + 0.02],
      [pocketX - s * 0.035, backZ],
    ];
    addExtrudedProfileY(b, bulkTopY - 0.04, bulkTopY + 0.015, sillPolyXZ, true);

    // Tiled-look beveled bulkhead relief courses on front face (outerWallX -> turnX)
    const fMinX = Math.min(outerWallX, turnX) + 0.03;
    const fMaxX = Math.max(outerWallX, turnX) - 0.03;
    const fW = fMaxX - fMinX;
    const fCx = (fMinX + fMaxX) * 0.5;
    for (let row = 0; row < 3; row++) {
      const ry = 0.11 + row * 0.145;
      b.addBeveledBox(fCx, ry, outerZ + 0.016, fW, 0.125, 0.03, 0.009);
    }

    // Tiled-look beveled bulkhead strips along the splayed angled return (turnX -> pocketX)
    const pStart: Vec3 = [turnX, 0, outerZ];
    const pEnd: Vec3 = [pocketX, 0, innerZ];
    // Outward normal of the splayed return points toward center & +Z
    const sDx = pocketX - turnX;
    const sDz = innerZ - outerZ;
    const sLen = Math.hypot(sDx, sDz) || 1;
    // Normal pointing into the vestibule pocket
    let nX = -sDz / sLen;
    let nZ = sDx / sLen;
    if (nX * (-s) < 0) {
      nX = -nX;
      nZ = -nZ;
    }
    for (let row = 0; row < 3; row++) {
      const ry = 0.11 + row * 0.145;
      const off = 0.014;
      const a: Vec3 = [
        pStart[0] + sDx * 0.06 + nX * off,
        ry,
        pStart[2] + sDz * 0.06 + nZ * off,
      ];
      const c: Vec3 = [
        pStart[0] + sDx * 0.94 + nX * off,
        ry,
        pStart[2] + sDz * 0.94 + nZ * off,
      ];
      addOrientedBox(b, a, c, 0.026, 0.122);
    }

    // 3. Splayed Showcase Corner Mullion Posts (at front turn & inner pocket jamb)
    // Chamfered corner metal vitrine post at (turnX, outerZ)
    b.addCylinder(turnX, outerZ + 0.005, bulkTopY, transomBotY, 0.036, 0.036, 8);
    b.addBeveledBox(turnX, bulkTopY + 0.05, outerZ + 0.005, 0.09, 0.08, 0.09, 0.009);
    b.addBeveledBox(turnX, transomBotY - 0.045, outerZ + 0.005, 0.088, 0.075, 0.088, 0.009);

    // Recessed entrance jamb post at (pocketX, innerZ)
    b.addBeveledBox(pocketX, transomBotY * 0.5, innerZ, 0.082, transomBotY, 0.09, 0.009);
    b.addBeveledBox(pocketX, 0.12, innerZ + 0.01, 0.098, 0.24, 0.105, 0.01);

    // Top glazing frame rail along the angled splay
    addOrientedBox(
      b,
      [turnX, transomBotY - 0.025, outerZ],
      [pocketX, transomBotY - 0.025, innerZ],
      0.055,
      0.055
    );
    // Bottom glazing bead rail along the angled splay
    addOrientedBox(
      b,
      [turnX, bulkTopY + 0.025, outerZ],
      [pocketX, bulkTopY + 0.025, innerZ],
      0.048,
      0.042
    );
    // Mid vertical muntin on the splayed return
    const midX = (turnX + pocketX) * 0.5;
    const midZ = (outerZ + innerZ) * 0.5;
    b.addCylinder(midX, midZ, bulkTopY + 0.02, transomBotY - 0.02, 0.016, 0.016, 6);
  }

  // 4. Recessed Vestibule Threshold Step, Soffit Ceiling & Slim Recessed Entry Frame
  // Low bronze/terrazzo vestibule threshold curb
  const threshPolyXZ: Vec2[] = [
    [-frontCornerX, outerZ],
    [frontCornerX, outerZ],
    [doorPocketX, innerZ],
    [-doorPocketX, innerZ],
  ];
  addExtrudedProfileY(b, 0.0, 0.048, threshPolyXZ, true);

  // Recessed vestibule coffered soffit ceiling (y: 2.52..2.62)
  const soffitPolyXZ: Vec2[] = [
    [-halfW + 0.10, backZ],
    [halfW - 0.10, backZ],
    [halfW - 0.10, outerZ + 0.02],
    [-halfW + 0.10, outerZ + 0.02],
  ];
  addExtrudedProfileY(b, transomBotY - 0.02, transomBotY + 0.07, soffitPolyXZ, true);
  // Central vestibule light rosette medallion on soffit underside
  b.addCylinder(0, -0.19, transomBotY - 0.055, transomBotY - 0.018, 0.085, 0.11, 10);
  b.addCylinder(0, -0.19, transomBotY - 0.078, transomBotY - 0.055, 0.04, 0.055, 8);

  // Slim recessed entrance door surround rails at z = innerZ (open glazed interior, no glass quad)
  const doorW = doorPocketX - 0.04;
  b.addBeveledBox(0, transomBotY - 0.055, innerZ, doorW * 2, 0.09, 0.085, 0.008);
  b.addBox(-doorW, 0.048, innerZ - 0.025, doorW, 0.18, innerZ + 0.025); // door kickplate rail
  b.addBox(-doorW, 0.18, innerZ - 0.025, -doorW + 0.07, transomBotY - 0.09, innerZ + 0.025);
  b.addBox(doorW - 0.07, 0.18, innerZ - 0.025, doorW, transomBotY - 0.09, innerZ + 0.025);
  // Horizontal bronze push bar across the open entry leaf
  addHorizontalCylinderX(b, -doorW + 0.09, doorW - 0.09, 1.04, innerZ + 0.058, 0.015, 0.015, 8);
  for (const s of [-1, 1]) {
    addHorizontalCylinderZ(b, s * (doorW - 0.12), 1.04, innerZ + 0.01, innerZ + 0.06, 0.013, 0.013, 6);
  }

  // 5. Clean Continuous Transom Rail & Upper Transom Mullions (y: 2.54..3.10)
  const transomRailYZ: Vec2[] = [
    [transomBotY - 0.02, backZ],
    [transomBotY - 0.02, 0.09],
    [transomBotY + 0.02, 0.125],
    [transomBotY + 0.08, 0.125],
    [transomBotY + 0.105, 0.085],
    [transomBotY + 0.105, backZ],
  ];
  addExtrudedProfileX(b, -halfW + 0.06, halfW - 0.06, transomRailYZ, true);

  const trZ = -0.05;
  const trBot = transomBotY + 0.105;
  const trTop = transomTopY;
  b.addBox(-halfW + 0.11, trBot, trZ - 0.03, halfW - 0.11, trBot + 0.028, trZ + 0.03);
  b.addBox(-halfW + 0.11, trTop - 0.028, trZ - 0.03, halfW - 0.11, trTop, trZ + 0.03);
  b.addBox(-halfW + 0.11, (trBot + trTop) * 0.5 - 0.012, trZ - 0.02, halfW - 0.11, (trBot + trTop) * 0.5 + 0.012, trZ + 0.022);
  const trDivs = 7;
  for (let i = 1; i < trDivs; i++) {
    const px = -(halfW - 0.11) + (i / trDivs) * ((halfW - 0.11) * 2);
    const hw = i === 2 || i === 5 ? 0.022 : 0.012;
    b.addBox(px - hw, trBot + 0.02, trZ - 0.025, px + hw, trTop - 0.02, trZ + 0.025);
  }

  // 6. Clean Bronze Stepped Fascia Header Cap (y: 3.10..3.30)
  const fasciaYZ: Vec2[] = [
    [transomTopY, backZ],
    [transomTopY, 0.105],
    [transomTopY + 0.04, 0.135],
    [transomTopY + 0.13, 0.135],
    [transomTopY + 0.16, 0.18],
    [H, 0.18],
    [H, backZ],
  ];
  addExtrudedProfileX(b, -halfW, halfW, fasciaYZ, true);

  return b.build();
}

// ============================================================================
// 4. Industrial / Adapted Loft Steel-Grid Storefront (`sf_corridor_loft_steel_grid`)
//    Bounds: 2.95 x 3.45 x 0.42 (embed 0.24, protrusion 0.18)
// ============================================================================

function generateCorridorLoftSteelGrid(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.475..+1.475, y: 0..3.45, z: -0.24..+0.18
  const halfW = 1.475;
  const H = 3.45;
  const kickTopY = 0.44;
  const transomBotY = 2.48;
  const transomTopY = 3.16;
  const backZ = -0.24;
  const sashZ = -0.06;

  // 1. Flanking Steel Channel Jamb Columns (x = ±1.475)
  for (const s of [-1, 1]) {
    const outerX = s * halfW;
    const innerX = s * (halfW - 0.115);
    const x0 = Math.min(outerX, innerX);
    const x1 = Math.max(outerX, innerX);
    const cx = (x0 + x1) * 0.5;
    b.addBox(x0, 0, backZ, x1, transomTopY + 0.02, 0.05);
    // Steel angle-iron outer flange plate with bolt bosses
    b.addBeveledBox(cx, transomTopY * 0.5, 0.062, 0.11, transomTopY, 0.05, 0.006);
    for (const by of [0.35, 1.15, 1.95, 2.75]) {
      addHorizontalCylinderZ(b, cx, by, 0.08, 0.105, 0.012, 0.01, 6);
    }
  }

  // 2. Low Concrete & Iron Kickplate Bulkhead (y: 0..0.44)
  b.addBox(-halfW + 0.10, 0.0, backZ, halfW - 0.10, kickTopY - 0.03, 0.03);
  // Heavy beveled concrete base plinth curb
  b.addBeveledBox(0, 0.065, 0.045, (halfW - 0.10) * 2, 0.13, 0.10, 0.01);
  // 4 industrial recessed cast-iron kickplate bays with diagonal rib slats
  const innerSpan = (halfW - 0.12) * 2;
  const bayCols = 4;
  const bayW = innerSpan / bayCols;
  for (let i = 0; i < bayCols; i++) {
    const bx0 = -halfW + 0.12 + i * bayW + 0.02;
    const bx1 = -halfW + 0.12 + (i + 1) * bayW - 0.02;
    const bcx = (bx0 + bx1) * 0.5;
    const bw = bx1 - bx0;
    b.addBeveledBox(bcx, 0.265, 0.042, bw, 0.23, 0.03, 0.007);
    // Subtle industrial vertical ribbed slats inside kickplate
    for (let r = 0; r < 5; r++) {
      const rx = bx0 + 0.05 + (r / 4) * (bw - 0.10);
      b.addBox(rx - 0.01, 0.18, 0.052, rx + 0.01, 0.35, 0.066);
    }
  }
  // Angle-iron sill cap ledge (y: 0.41..0.46)
  b.addBeveledBox(0, kickTopY - 0.005, 0.01, halfW * 2 - 0.18, 0.05, 0.22, 0.006);

  // 3. Crisp Vertical Steel T-Mullions (dividing display zone into 4 tall loft bays)
  for (let i = 1; i < bayCols; i++) {
    const mx = -halfW + 0.12 + i * bayW;
    // Rear wider steel flange plate
    b.addBox(mx - 0.038, kickTopY + 0.02, sashZ - 0.04, mx + 0.038, transomBotY, sashZ + 0.01);
    // Projecting front T-web fin catching crisp vertical light
    b.addBeveledBox(mx, (kickTopY + transomBotY) * 0.5, sashZ + 0.055, 0.028, transomBotY - kickTopY - 0.02, 0.10, 0.005);
    // Base & top bolted gusset brackets
    b.addBeveledBox(mx, kickTopY + 0.055, sashZ + 0.045, 0.095, 0.07, 0.11, 0.006);
    b.addBeveledBox(mx, transomBotY - 0.045, sashZ + 0.045, 0.095, 0.07, 0.11, 0.006);
  }

  // 4. Substantial Steel Channel Transom Bar (y: 2.48..2.61)
  b.addBeveledBox(0, transomBotY + 0.02, -0.04, halfW * 2 - 0.16, 0.04, 0.34, 0.006);
  b.addBox(-halfW + 0.10, transomBotY + 0.04, backZ, halfW - 0.10, transomBotY + 0.10, 0.08);
  b.addBeveledBox(0, transomBotY + 0.115, -0.04, halfW * 2 - 0.16, 0.035, 0.34, 0.006);

  // 5. High Divided Industrial Factory-Sash Transom Band (y: 2.61..3.16)
  const trBot = transomBotY + 0.13;
  const trTop = transomTopY;
  const trHalf = halfW - 0.115;
  // Perimeter steel sash frame
  b.addBox(-trHalf, trBot, sashZ - 0.03, trHalf, trBot + 0.026, sashZ + 0.03);
  b.addBox(-trHalf, trTop - 0.026, sashZ - 0.03, trHalf, trTop, sashZ + 0.03);
  // Horizontal mid muntin bar across entire transom
  const trMidY = (trBot + trTop) * 0.5;
  b.addBox(-trHalf, trMidY - 0.012, sashZ - 0.022, trHalf, trMidY + 0.012, sashZ + 0.028);
  // 8-pane industrial muntin grid (major T-stiles aligned with lower bays + slim intermediate muntins)
  const trCols = 8;
  for (let i = 1; i < trCols; i++) {
    const px = -trHalf + (i / trCols) * (trHalf * 2);
    const isMajor = i % 2 === 0;
    const hw = isMajor ? 0.022 : 0.011;
    const zOut = isMajor ? sashZ + 0.045 : sashZ + 0.025;
    b.addBox(px - hw, trBot + 0.02, sashZ - 0.025, px + hw, trTop - 0.02, zOut);
  }
  // Subtle proud perimeter frame on center two transom bays mimicking pivoted steel hopper vent
  const hopX0 = -trHalf * 0.5 + 0.025;
  const hopX1 = trHalf * 0.5 - 0.025;
  b.addBox(hopX0, trBot + 0.045, sashZ + 0.025, hopX1, trBot + 0.068, sashZ + 0.055);
  b.addBox(hopX0, trTop - 0.068, sashZ + 0.025, hopX1, trTop - 0.045, sashZ + 0.055);

  // 6. Heavy Dark Steel I-Beam Lintel (y: 3.16..3.45, z: -0.24..+0.18)
  // Bottom steel I-beam flange
  b.addBeveledBox(0, transomTopY + 0.024, -0.03, halfW * 2, 0.048, 0.42, 0.007);
  // Recessed steel I-beam web
  b.addBox(-halfW, transomTopY + 0.048, backZ, halfW, H - 0.05, 0.06);
  // Top steel I-beam flange
  b.addBeveledBox(0, H - 0.025, -0.03, halfW * 2, 0.05, 0.42, 0.007);
  // Vertical welded I-beam web stiffener ribs aligned with T-mullions and ends
  for (const sx of [-halfW + 0.05, -halfW + 0.12 + bayW, 0, halfW - 0.12 - bayW, halfW - 0.05]) {
    b.addBeveledBox(sx, (transomTopY + H) * 0.5, 0.11, 0.032, H - transomTopY - 0.095, 0.11, 0.005);
  }
  // Exposed structural rivet pairs along top & bottom flange edges
  const rivetN = 12;
  for (let i = 0; i < rivetN; i++) {
    const rx = -halfW + 0.14 + (i / (rivetN - 1)) * (halfW * 2 - 0.28);
    addHorizontalCylinderZ(b, rx, transomTopY + 0.075, 0.055, 0.088, 0.011, 0.009, 6);
    addHorizontalCylinderZ(b, rx, H - 0.075, 0.055, 0.088, 0.011, 0.009, 6);
  }

  return b.build();
}

// ============================================================================
// 5. 1920s Buff-Brick Commercial Block Storefront (`sf_corridor_buff_1920s_shop`)
//    Bounds: 2.85 x 3.30 x 0.42 (embed 0.24, protrusion 0.18)
// ============================================================================

function generateCorridorBuff1920sShop(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.425..+1.425, y: 0..3.30, z: -0.24..+0.18
  const halfW = 1.425;
  const H = 3.30;
  const kneeTopY = 0.58;
  const transomBotY = 2.38;
  const transomTopY = 3.04;
  const backZ = -0.24;
  const frameZ = -0.07;

  // 1. Stepped Bronze Outer Jamb Casings (x = ±1.425)
  for (const s of [-1, 1]) {
    const outerX = s * halfW;
    const innerX = s * (halfW - 0.115);
    const x0 = Math.min(outerX, innerX);
    const x1 = Math.max(outerX, innerX);
    const cx = (x0 + x1) * 0.5;
    b.addBox(x0, 0, backZ, x1, transomTopY + 0.02, 0.03);
    // Stepped 1920s reeded bronze casing profile
    b.addBeveledBox(cx, transomTopY * 0.5, 0.048, 0.115, transomTopY, 0.075, 0.008);
    b.addBeveledBox(cx - s * 0.02, transomTopY * 0.5, 0.082, 0.052, transomTopY - 0.08, 0.04, 0.006);
    // Molded bronze plinth block
    b.addBeveledBox(cx, 0.09, 0.068, 0.13, 0.18, 0.105, 0.009);
  }

  // 2. Paneled 1920s Knee Wall (y: 0..0.58)
  b.addBox(-halfW + 0.11, 0, backZ, halfW - 0.11, kneeTopY - 0.05, 0.02);
  // Base plinth curb
  b.addBeveledBox(0, 0.055, 0.042, (halfW - 0.11) * 2, 0.11, 0.095, 0.01);
  // Chicago-school tripartite knee wall panels (narrow flanking + wide center showcase panel)
  const panelBounds: [number, number][] = [
    [-halfW + 0.14, -0.56],
    [-0.53, 0.53],
    [0.56, halfW - 0.14],
  ];
  for (const [px0, px1] of panelBounds) {
    addRecessedBulkheadPanel(b, px0, px1, 0.125, kneeTopY - 0.07, 0.02, 0.038, 0.034, 0.008);
    // Corner bronze rosette bosses on each knee panel
    for (const rx of [px0 + 0.065, px1 - 0.065]) {
      b.addBeveledBox(rx, (0.125 + kneeTopY - 0.07) * 0.5, 0.058, 0.032, 0.032, 0.016, 0.004);
    }
  }
  // Stepped bronze display window sill cap
  const sillYZ: Vec2[] = [
    [kneeTopY - 0.065, backZ],
    [kneeTopY - 0.065, 0.07],
    [kneeTopY - 0.035, 0.10],
    [kneeTopY, 0.125],
    [kneeTopY + 0.022, 0.125],
    [kneeTopY + 0.032, 0.08],
    [kneeTopY + 0.032, backZ],
  ];
  addExtrudedProfileX(b, -halfW + 0.09, halfW - 0.09, sillYZ, true);

  // 3. Bronze-Framed Display Glass Mullions (Chicago tripartite rhythm: side + wide center + side)
  for (const mx of [-0.545, 0.545]) {
    b.addBeveledBox(mx, (kneeTopY + transomBotY) * 0.5, frameZ + 0.025, 0.062, transomBotY - kneeTopY, 0.11, 0.008);
    // Double vertical reeded bronze face beads
    b.addBox(mx - 0.018, kneeTopY + 0.04, frameZ + 0.075, mx - 0.006, transomBotY - 0.04, frameZ + 0.098);
    b.addBox(mx + 0.006, kneeTopY + 0.04, frameZ + 0.075, mx + 0.018, transomBotY - 0.04, frameZ + 0.098);
    // Base and capital bronze collars
    b.addBeveledBox(mx, kneeTopY + 0.06, frameZ + 0.05, 0.092, 0.08, 0.13, 0.008);
    b.addBeveledBox(mx, transomBotY - 0.045, frameZ + 0.05, 0.09, 0.075, 0.125, 0.008);
  }

  // 4. Reeded Bronze Transom Bar (y: 2.38..2.49)
  const trBarYZ: Vec2[] = [
    [transomBotY - 0.015, backZ],
    [transomBotY - 0.015, 0.085],
    [transomBotY + 0.015, 0.11],
    [transomBotY + 0.045, 0.10],
    [transomBotY + 0.075, 0.12],
    [transomBotY + 0.105, 0.12],
    [transomBotY + 0.115, 0.075],
    [transomBotY + 0.115, backZ],
  ];
  addExtrudedProfileX(b, -halfW + 0.08, halfW - 0.08, trBarYZ, true);

  // 5. Recessed Prism-Glass Transom Mullions (y: 2.49..3.04, recessed deeper at z = -0.11)
  const trBot = transomBotY + 0.115;
  const trTop = transomTopY;
  const trHalf = halfW - 0.12;
  const prismZ = -0.11;
  b.addBox(-trHalf, trBot, prismZ - 0.03, trHalf, trBot + 0.028, prismZ + 0.035);
  b.addBox(-trHalf, trTop - 0.028, prismZ - 0.03, trHalf, trTop, prismZ + 0.035);
  // Two fine horizontal prism muntin rails (creating 3 horizontal prism bands)
  const bandH = (trTop - trBot) / 3;
  for (let r = 1; r <= 2; r++) {
    const ry = trBot + r * bandH;
    b.addBox(-trHalf, ry - 0.011, prismZ - 0.02, trHalf, ry + 0.011, prismZ + 0.026);
  }
  // 8 vertical prism mullions (aligned with the bronze display mullions + intermediate prism stiles)
  const prismXs = [-0.94, -0.545, -0.27, 0.0, 0.27, 0.545, 0.94];
  for (const px of prismXs) {
    const isMajor = Math.abs(Math.abs(px) - 0.545) < 0.01;
    const hw = isMajor ? 0.022 : 0.011;
    const zF = isMajor ? prismZ + 0.045 : prismZ + 0.025;
    b.addBox(px - hw, trBot + 0.02, prismZ - 0.024, px + hw, trTop - 0.02, zF);
  }

  // 6. Clean Stepped 1920s Metal Fascia Cap (y: 3.04..3.30, 3-tier Chicago setback)
  const fasciaCapYZ: Vec2[] = [
    [transomTopY, backZ],
    [transomTopY, 0.08],
    [transomTopY + 0.04, 0.115],
    [transomTopY + 0.115, 0.115],
    [transomTopY + 0.135, 0.145],
    [transomTopY + 0.20, 0.145],
    [transomTopY + 0.22, 0.18],
    [H, 0.18],
    [H, backZ],
  ];
  addExtrudedProfileX(b, -halfW, halfW, fasciaCapYZ, true);

  // Subtle decorative horizontal bronze trim fillets along the mid fascia band
  for (const fx of [-1.05, 0, 1.05]) {
    b.addBeveledBox(fx, transomTopY + 0.08, 0.125, 0.42, 0.036, 0.024, 0.005);
  }

  return b.build();
}

// ============================================================================
// 6. Compact Narrow-Parcel Infill Storefront (`sf_corridor_narrow_infill_shop`)
//    Bounds: 2.35 x 3.20 x 0.48 (embed 0.26, protrusion 0.22)
// ============================================================================

function generateCorridorNarrowInfillShop(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.175..+1.175, y: 0..3.20, z: -0.26..+0.22
  const halfW = 1.175;
  const H = 3.20;
  const bulkTopY = 0.54;
  const signBotY = 2.26;
  const signTopY = 2.52;
  const transomTopY = 3.00;
  const backZ = -0.26;
  const frameZ = -0.08;

  // 1. Slim Flanking Cast-Iron Pilasters (x = ±1.09, width 0.17m)
  for (const s of [-1, 1]) {
    const outerX = s * halfW;
    const innerX = s * (halfW - 0.17);
    const x0 = Math.min(outerX, innerX);
    const x1 = Math.max(outerX, innerX);
    const cx = (x0 + x1) * 0.5;

    // Embedded masonry reveal cheek
    b.addBox(x0, 0, backZ, x1, transomTopY + 0.02, 0.03);
    // Molded plinth base (y: 0..0.54)
    b.addBeveledBox(cx, 0.055, 0.075, 0.17, 0.11, 0.145, 0.01);
    b.addBeveledBox(cx, 0.28, 0.068, 0.152, 0.36, 0.125, 0.009);
    b.addBeveledBox(cx, 0.50, 0.078, 0.17, 0.08, 0.145, 0.01);

    // Fluted/paneled cast-iron pilaster shaft (y: 0.54..2.84)
    b.addBeveledBox(cx, 1.69, 0.055, 0.146, 2.30, 0.10, 0.008);
    // Three vertical proud flute ribs creating twin recessed channels
    for (const rx of [-0.048, 0, 0.048]) {
      b.addBox(cx + rx - 0.011, 0.60, 0.095, cx + rx + 0.011, 2.78, 0.122);
    }
    // Necking collar & molded bracket capital (y: 2.80..3.00)
    b.addBeveledBox(cx, 2.83, 0.082, 0.166, 0.055, 0.145, 0.008);
    b.addBeveledBox(cx - s * 0.006, 2.91, 0.098, 0.18, 0.105, 0.17, 0.01);
    b.addBeveledBox(cx - s * 0.008, 2.98, 0.115, 0.184, 0.05, 0.19, 0.009);
  }

  // 2. Low Paneled Cast-Iron Bulkhead (y: 0..0.54)
  const openHalfW = halfW - 0.17;
  b.addBox(-openHalfW, 0, backZ, openHalfW, bulkTopY - 0.04, 0.02);
  b.addBeveledBox(0, 0.05, 0.04, openHalfW * 2, 0.10, 0.095, 0.01);
  // Twin recessed beveled panels on bulkhead
  const pW = openHalfW - 0.045;
  addRecessedBulkheadPanel(b, -openHalfW + 0.025, -0.02, 0.11, bulkTopY - 0.065, 0.02, 0.036, 0.032, 0.007);
  addRecessedBulkheadPanel(b, 0.02, openHalfW - 0.025, 0.11, bulkTopY - 0.065, 0.02, 0.036, 0.032, 0.007);
  // Display sill cap
  const sillYZ: Vec2[] = [
    [bulkTopY - 0.065, backZ],
    [bulkTopY - 0.065, 0.075],
    [bulkTopY - 0.03, 0.105],
    [bulkTopY + 0.015, 0.12],
    [bulkTopY + 0.025, 0.075],
    [bulkTopY + 0.025, backZ],
  ];
  addExtrudedProfileX(b, -openHalfW - 0.02, openHalfW + 0.02, sillYZ, true);

  // 3. Compact Tripartite Display Mullions (narrow side entry/display + generous center display)
  for (const mx of [-0.34, 0.34]) {
    b.addBeveledBox(mx, (bulkTopY + signBotY) * 0.5, frameZ + 0.025, 0.054, signBotY - bulkTopY, 0.105, 0.007);
    b.addBeveledBox(mx, (bulkTopY + signBotY) * 0.5, frameZ + 0.08, 0.028, signBotY - bulkTopY - 0.04, 0.042, 0.005);
    b.addBeveledBox(mx, bulkTopY + 0.055, frameZ + 0.048, 0.08, 0.075, 0.122, 0.008);
    b.addBeveledBox(mx, signBotY - 0.045, frameZ + 0.048, 0.08, 0.075, 0.122, 0.008);
  }
  // Keep pW referenced cleanly via subtle plinth divider
  b.addBeveledBox(0, (0.11 + bulkTopY - 0.065) * 0.5, 0.042, Math.min(0.042, pW * 0.08), bulkTopY - 0.175, 0.045, 0.006);

  // 4. Bold Horizontal Transom Signboard Bar (y: 2.26..2.52)
  const signBarYZ: Vec2[] = [
    [signBotY, backZ],
    [signBotY, 0.115],
    [signBotY + 0.035, 0.145],
    [signBotY + 0.06, 0.12],
    [signTopY - 0.06, 0.12], // signboard plaque recess
    [signTopY - 0.035, 0.16],
    [signTopY, 0.16],
    [signTopY + 0.015, 0.10],
    [signTopY + 0.015, backZ],
  ];
  addExtrudedProfileX(b, -openHalfW - 0.02, openHalfW + 0.02, signBarYZ, true);
  // Crisp beveled signboard tablet inside the signboard bar
  b.addBeveledBox(0, (signBotY + signTopY) * 0.5, 0.132, openHalfW * 1.82, 0.125, 0.028, 0.007);

  // 5. Fine Divided-Lite Upper Transom (y: 2.52..3.00, 6x2 slim muntins)
  const trBot = signTopY + 0.015;
  const trTop = transomTopY;
  const trZ = frameZ + 0.015;
  b.addBox(-openHalfW, trBot, trZ - 0.028, openHalfW, trBot + 0.025, trZ + 0.028);
  b.addBox(-openHalfW, trTop - 0.025, trZ - 0.028, openHalfW, trTop, trZ + 0.028);
  const trMidY = (trBot + trTop) * 0.5;
  b.addBox(-openHalfW, trMidY - 0.011, trZ - 0.02, openHalfW, trMidY + 0.011, trZ + 0.024);
  const trCols = 6;
  for (let i = 1; i < trCols; i++) {
    const px = -openHalfW + (i / trCols) * (openHalfW * 2);
    const isMajor = i === 2 || i === 4;
    const hw = isMajor ? 0.018 : 0.01;
    b.addBox(px - hw, trBot + 0.018, trZ - 0.022, px + hw, trTop - 0.018, trZ + 0.024);
  }

  // 6. Compact Stepped Cornice Header (y: 3.00..3.20, z: -0.26..+0.22)
  const headerYZ: Vec2[] = [
    [transomTopY, backZ],
    [transomTopY, 0.125],
    [transomTopY + 0.04, 0.15],
    [transomTopY + 0.11, 0.15],
    [transomTopY + 0.15, 0.195],
    [transomTopY + 0.18, 0.22],
    [H, 0.22],
    [H, backZ],
  ];
  addExtrudedProfileX(b, -halfW, halfW, headerYZ, true);

  // Subtle bracketed dentils under upper cornice projection
  const dentilN = 9;
  for (let i = 0; i < dentilN; i++) {
    const dx = -openHalfW + 0.08 + (i / (dentilN - 1)) * (openHalfW * 2 - 0.16);
    b.addBox(dx - 0.024, transomTopY + 0.105, 0.135, dx + 0.024, transomTopY + 0.145, 0.18);
  }

  return b.build();
}

// ============================================================================
// 7. Classic Sloped Main Street Dark Canvas Awning (`awn_corridor_sloped_canvas_wide`)
//    Bounds: 3.40 x 1.15 x 1.45 (embed 0.05, protrusion 1.45)
// ============================================================================

function generateCorridorSlopedCanvasWide(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.70..+1.70, y: 0..1.15, z: -0.05..+1.45
  const halfW = 1.70;
  const topY = 1.15;
  const slopeBackY = 1.10;
  const slopeBackZ = 0.04;
  const slopeFrontY = 0.24;
  const slopeFrontZ = 1.41;
  const valanceBotY = 0.02;

  // 1. Wall Mounting Ledger Bar & Iron Cleat Brackets (y: 1.04..1.15, z: -0.05..+0.06)
  b.addBeveledBox(0, 1.095, 0.005, halfW * 2, 0.11, 0.11, 0.008);
  for (const cx of [-1.52, -0.76, 0, 0.76, 1.52]) {
    b.addBeveledBox(cx, 1.08, 0.025, 0.075, 0.13, 0.10, 0.007);
    addHorizontalCylinderZ(b, cx, 1.08, 0.065, 0.088, 0.013, 0.011, 6);
  }

  // 2. Classic 45-Degree Sloped Taut Canvas Roof (8 stitched canvas panels with seam ribs)
  const panelCount = 8;
  const panelW = (halfW * 2) / panelCount;
  const slopeSteps = 4;
  for (let i = 0; i < panelCount; i++) {
    const x0 = -halfW + i * panelW;
    const x1 = x0 + panelW;
    const prof: Vec2[] = [];
    // Taut top fabric surface with very gentle natural tension curve
    for (let s = 0; s <= slopeSteps; s++) {
      const t = s / slopeSteps;
      const z = slopeBackZ + t * (slopeFrontZ - slopeBackZ);
      const tensionDip = Math.sin(t * Math.PI) * 0.012;
      const y = slopeBackY + t * (slopeFrontY - slopeBackY) - tensionDip;
      prof.push([y, z]);
    }
    // Underside canvas thickness return
    for (let s = slopeSteps; s >= 0; s--) {
      const t = s / slopeSteps;
      const z = slopeBackZ + t * (slopeFrontZ - slopeBackZ);
      const tensionDip = Math.sin(t * Math.PI) * 0.012;
      const y = slopeBackY + t * (slopeFrontY - slopeBackY) - tensionDip - 0.022;
      prof.push([y, z]);
    }
    addExtrudedProfileX(b, x0 + 0.003, x1 - 0.003, prof, true);

    // Subtle stitched fabric seam rib between panels
    if (i > 0) {
      addStrut(
        b,
        [x0, slopeBackY + 0.004, slopeBackZ],
        [x0, slopeFrontY + 0.004, slopeFrontZ],
        0.009,
        5,
        true
      );
    }
  }

  // 3. Crisp Vertical Straight Front Valance Apron (y: 0.02..0.24, z: 1.40..1.45)
  for (let i = 0; i < panelCount; i++) {
    const x0 = -halfW + i * panelW + 0.003;
    const x1 = -halfW + (i + 1) * panelW - 0.003;
    const cx = (x0 + x1) * 0.5;
    b.addBeveledBox(cx, (valanceBotY + slopeFrontY) * 0.5, 1.422, panelW - 0.008, slopeFrontY - valanceBotY, 0.032, 0.005);
    if (i > 0) {
      // Stitched vertical valance seam rib
      b.addBox(x0 - 0.008, valanceBotY + 0.005, 1.425, x0 + 0.008, slopeFrontY + 0.005, 1.446);
    }
  }
  // Bottom stitched binding hem bead along the valance
  addHorizontalCylinderX(b, -halfW, halfW, valanceBotY + 0.008, 1.425, 0.012, 0.012, 6);
  // Crisp eave fold crease rod at top of valance
  addHorizontalCylinderX(b, -halfW, halfW, slopeFrontY, 1.418, 0.016, 0.016, 6);

  // 4. Closed Triangular Side End-Panels (x = ±1.68..±1.70)
  const sideEndYZ: Vec2[] = [
    [slopeBackY, slopeBackZ],
    [slopeFrontY, slopeFrontZ],
    [valanceBotY, slopeFrontZ],
    [valanceBotY, slopeBackZ],
  ];
  for (const s of [-1, 1]) {
    const sx0 = s < 0 ? -halfW : halfW - 0.026;
    const sx1 = s < 0 ? -halfW + 0.026 : halfW;
    addExtrudedProfileX(b, sx0, sx1, sideEndYZ, true);
    // Side bottom binding hem rail
    addHorizontalCylinderZ(b, s * (halfW - 0.013), valanceBotY + 0.008, slopeBackZ, slopeFrontZ, 0.011, 0.011, 6);
  }

  // 5. Underside Iron Pipe Frame Bars & Wall Anchor Plates (grounding y = 0 cleanly)
  // Front horizontal iron frame pipe tucked behind valance
  addHorizontalCylinderX(b, -halfW + 0.03, halfW - 0.03, slopeFrontY - 0.02, slopeFrontZ - 0.045, 0.019, 0.019, 8);
  // 3 under-slope iron rafter pipes
  for (const rx of [-0.85, 0.0, 0.85]) {
    addStrut(b, [rx, slopeBackY - 0.04, slopeBackZ + 0.01], [rx, slopeFrontY - 0.02, slopeFrontZ - 0.045], 0.015, 6, true);
    // Mid purlin tie collar
    b.addBeveledBox(rx, (slopeBackY + slopeFrontY) * 0.5 - 0.035, (slopeBackZ + slopeFrontZ) * 0.5, 0.04, 0.04, 0.04, 0.005);
  }
  // Mid horizontal iron purlin pipe under canvas
  addHorizontalCylinderX(
    b,
    -halfW + 0.03,
    halfW - 0.03,
    (slopeBackY + slopeFrontY) * 0.5 - 0.035,
    (slopeBackZ + slopeFrontZ) * 0.5 - 0.01,
    0.014,
    0.014,
    6
  );
  // Left & right side horizontal iron frame arms + wall anchor plates (y: 0..0.24)
  for (const s of [-1, 1]) {
    const ax = s * (halfW - 0.055);
    b.addBeveledBox(ax, 0.12, 0.0, 0.075, 0.24, 0.10, 0.008);
    // Horizontal lower side arm bar
    addStrut(b, [ax, 0.21, 0.04], [ax, slopeFrontY - 0.02, slopeFrontZ - 0.045], 0.017, 6, true);
    // Diagonal corner knee-brace strut
    addStrut(b, [ax, 0.04, 0.04], [ax, 0.215, 0.72], 0.014, 6, true);
    // Top side rafter inside cheek
    addStrut(b, [ax, slopeBackY - 0.04, slopeBackZ], [ax, slopeFrontY - 0.02, slopeFrontZ - 0.045], 0.015, 6, true);
  }

  return b.build();
}

// ============================================================================
// 8. Retractable Ribbed Fabric Awning (`awn_corridor_striped_retractable`)
//    Bounds: 3.10 x 1.10 x 1.35 (embed 0.05, protrusion 1.35)
// ============================================================================

function generateCorridorStripedRetractable(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.55..+1.55, y: 0..1.10, z: -0.05..+1.35
  const halfW = 1.55;
  const topY = 1.10;
  const rollerY = 0.98;
  const rollerZ = 0.08;
  const frontY = 0.24;
  const frontZ = 1.31;

  // 1. Molded Sheet-Metal Roller Hood Box Mounted at Z = 0 (y: 0.92..1.10, z: -0.05..+0.15)
  const hoodYZ: Vec2[] = [
    [0.93, -0.05],
    [0.93, 0.03],
    [1.03, 0.03],
    [1.02, 0.15],
    [0.96, 0.15],
    [0.96, 0.17],
    [1.055, 0.17],
    [topY, 0.06],
    [topY, -0.05],
  ];
  addExtrudedProfileX(b, -halfW, halfW, hoodYZ, true);

  // Side end-caps of roller hood box & exposed cylindrical roller tube inside
  for (const s of [-1, 1]) {
    const cx = s * (halfW - 0.025);
    b.addBeveledBox(cx, 1.00, 0.055, 0.052, 0.18, 0.21, 0.008);
  }
  addHorizontalCylinderX(b, -halfW + 0.05, halfW - 0.05, rollerY - 0.015, rollerZ, 0.044, 0.044, 10);
  // Wall mounting straps along top back of hood
  for (const bx of [-1.25, -0.42, 0.42, 1.25]) {
    b.addBeveledBox(bx, 0.98, -0.005, 0.065, 0.16, 0.09, 0.007);
  }

  // 2. Sloped Segmented Canopy Ribs (10 alternating proud/recessed striped gores)
  const stripeCount = 10;
  const stripeW = (halfW * 2 - 0.04) / stripeCount;
  const sagSteps = 4;
  for (let i = 0; i < stripeCount; i++) {
    const x0 = -(halfW - 0.02) + i * stripeW;
    const x1 = x0 + stripeW;
    const lift = i % 2 === 0 ? 0.013 : 0.0;
    const prof: Vec2[] = [];
    for (let s = 0; s <= sagSteps; s++) {
      const t = s / sagSteps;
      const z = rollerZ + 0.03 + t * (frontZ - (rollerZ + 0.03));
      const sag = Math.sin(t * Math.PI) * 0.026;
      const y = rollerY - 0.01 + t * (frontY - (rollerY - 0.01)) - sag + lift;
      prof.push([y, z]);
    }
    for (let s = sagSteps; s >= 0; s--) {
      const t = s / sagSteps;
      const z = rollerZ + 0.03 + t * (frontZ - (rollerZ + 0.03));
      const sag = Math.sin(t * Math.PI) * 0.026;
      const y = rollerY - 0.01 + t * (frontY - (rollerY - 0.01)) - sag - 0.02;
      prof.push([y, z]);
    }
    addExtrudedProfileX(b, x0 + 0.002, x1 - 0.002, prof, true);

    if (i > 0) {
      addStrut(
        b,
        [x0, rollerY - 0.004, rollerZ + 0.03],
        [x0, frontY + 0.005, frontZ],
        0.008,
        4,
        false
      );
    }
  }

  // 3. Scalloped Victorian Front Valance (10 rounded lobes, y: 0.04..0.24, z: 1.31..1.35)
  for (let i = 0; i < stripeCount; i++) {
    const x0 = -(halfW - 0.02) + i * stripeW;
    const x1 = x0 + stripeW;
    const xc = (x0 + x1) * 0.5;
    const hw = stripeW * 0.485;
    const zBack = i % 2 === 0 ? 1.316 : 1.308;
    const zFront = i % 2 === 0 ? 1.348 : 1.336;
    const lobeXY: Vec2[] = [
      [xc - hw, 0.245],
      [xc - hw, 0.125],
      [xc - hw * 0.72, 0.072],
      [xc - hw * 0.28, 0.045],
      [xc + hw * 0.28, 0.045],
      [xc + hw * 0.72, 0.072],
      [xc + hw, 0.125],
      [xc + hw, 0.245],
    ];
    addExtrudedProfileZ(b, zBack, zFront, lobeXY, true);
  }
  // Exposed front iron tension bar tucked right behind valance top
  addHorizontalCylinderX(b, -halfW + 0.02, halfW - 0.02, frontY - 0.015, frontZ - 0.025, 0.021, 0.021, 8);
  // Decorative front bar end-caps
  for (const s of [-1, 1]) {
    addHorizontalCylinderX(
      b,
      s < 0 ? -halfW : halfW - 0.03,
      s < 0 ? -halfW + 0.03 : halfW,
      frontY - 0.015,
      frontZ - 0.025,
      0.028,
      0.028,
      8
    );
  }

  // 4. Folded Lateral Iron Extension Arms (articulated retractable elbow arms, grounding y = 0)
  for (const s of [-1, 1]) {
    const ax = s * (halfW - 0.12);
    const elbowX = s * (halfW - 0.34);
    const elbowY = 0.22;
    const elbowZ = 0.68;

    // Lower wall pivot shoe grounded cleanly at y = 0..0.18
    b.addBeveledBox(ax, 0.09, 0.005, 0.075, 0.18, 0.105, 0.008);
    // Upper wall arm hinge bracket at y = 0.20..0.34
    b.addBeveledBox(ax, 0.27, 0.02, 0.068, 0.14, 0.11, 0.008);
    // Vertical steel slide track connecting lower shoe to upper pivot bracket
    addStrut(b, [ax, 0.06, 0.045], [ax, 0.31, 0.045], 0.015, 6, true);

    // Rear articulated arm segment (wall hinge -> folded inward elbow)
    addOrientedBox(b, [ax, 0.24, 0.06], [elbowX, elbowY, elbowZ], 0.028, 0.044);
    // Sculpted circular cast-iron elbow knuckle hinge joint
    b.addCylinder(elbowX, elbowZ, elbowY - 0.035, elbowY + 0.035, 0.032, 0.032, 8);
    // Front articulated arm segment (folded elbow -> front iron tension bar)
    addOrientedBox(b, [elbowX, elbowY, elbowZ], [ax, frontY - 0.015, frontZ - 0.03], 0.026, 0.04);
    // Front tension bar clevis clamp
    b.addBeveledBox(ax, frontY - 0.015, frontZ - 0.03, 0.055, 0.058, 0.06, 0.006);
    // Diagonal stiffening brace from lower wall shoe up to rear arm midpoint
    const midArmX = (ax + elbowX) * 0.5;
    const midArmY = (0.24 + elbowY) * 0.5;
    const midArmZ = (0.06 + elbowZ) * 0.5;
    addStrut(b, [ax, 0.05, 0.05], [midArmX, midArmY, midArmZ], 0.012, 6, true);
  }

  // Hand-crank gear eyelet loop under right-side roller hood
  b.addCylinder(halfW - 0.08, 0.09, 0.85, 0.93, 0.018, 0.022, 6);
  addHorizontalCylinderZ(b, halfW - 0.08, 0.83, 0.075, 0.105, 0.022, 0.022, 8);

  return b.build();
}

// ============================================================================
// 9. Flat Cantilevered Steel-and-Channel Canopy (`awn_corridor_flat_steel_canopy`)
//    Bounds: 3.00 x 0.55 x 1.30 (embed 0.05, protrusion 1.30)
// ============================================================================

function generateCorridorFlatSteelCanopy(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.50..+1.50, y: 0..0.55, z: -0.05..+1.30
  const halfW = 1.50;
  const frontZ = 1.30;
  const fasciaBotY = 0.0;
  const fasciaTopY = 0.185;
  const topY = 0.55;

  // 1. Wall Mounting Steel C-Channel Ledger (y: 0..0.185, z: -0.05..+0.055)
  b.addBeveledBox(0, (fasciaBotY + fasciaTopY) * 0.5, 0.002, halfW * 2, fasciaTopY, 0.105, 0.007);
  for (const bx of [-1.32, -0.44, 0.44, 1.32]) {
    b.addBeveledBox(bx, 0.0925, 0.02, 0.095, 0.185, 0.09, 0.007);
  }

  // 2. Perimeter Structural Steel C-Channel Fascia (front & both sides, y: 0..0.185)
  // Front C-channel profile extruded along X (with projecting top & bottom flanges + recessed web)
  const frontChannelYZ: Vec2[] = [
    [fasciaBotY, frontZ - 0.075],
    [fasciaBotY, frontZ],
    [fasciaBotY + 0.032, frontZ],
    [fasciaBotY + 0.032, frontZ - 0.032],
    [fasciaTopY - 0.032, frontZ - 0.032],
    [fasciaTopY - 0.032, frontZ],
    [fasciaTopY, frontZ],
    [fasciaTopY, frontZ - 0.075],
  ];
  addExtrudedProfileX(b, -halfW, halfW, frontChannelYZ, true);

  // Left & right side C-channel fascia beams (z: 0.03..frontZ - 0.03)
  for (const s of [-1, 1]) {
    const outX = s * halfW;
    const inX = s * (halfW - 0.075);
    const midX = s * (halfW - 0.032);
    const sideXY: Vec2[] = [
      [inX, fasciaBotY],
      [outX, fasciaBotY],
      [outX, fasciaBotY + 0.032],
      [midX, fasciaBotY + 0.032],
      [midX, fasciaTopY - 0.032],
      [outX, fasciaTopY - 0.032],
      [outX, fasciaTopY],
      [inX, fasciaTopY],
    ];
    addExtrudedProfileZ(b, 0.03, frontZ - 0.03, sideXY, true);

    // Structural corner splice plates with hex bolts at front corners
    b.addBeveledBox(s * (halfW - 0.09), 0.0925, frontZ - 0.024, 0.18, 0.115, 0.026, 0.005);
    for (const ry of [0.06, 0.125]) {
      addHorizontalCylinderZ(b, s * (halfW - 0.05), ry, frontZ - 0.014, frontZ, 0.01, 0.009, 6);
      addHorizontalCylinderZ(b, s * (halfW - 0.13), ry, frontZ - 0.014, frontZ, 0.01, 0.009, 6);
    }
  }
  // Front fascia decorative rivet/bolt pairs along the recessed channel web
  for (let i = 0; i < 7; i++) {
    const rx = -1.14 + (i / 6) * 2.28;
    addHorizontalCylinderZ(b, rx, 0.092, frontZ - 0.035, frontZ - 0.012, 0.011, 0.009, 6);
  }

  // 3. Recessed Ribbed Steel Roof Deck & Underside Structural I-Joist Purlins
  // Flat slightly pitched steel roof deck plate tucked inside the perimeter channel (y: 0.125..0.165)
  b.addBox(-halfW + 0.06, 0.125, 0.04, halfW - 0.06, 0.165, frontZ - 0.06);
  // Corrugated / standing-rib deck fins on top surface for crisp roof detail
  const topRibN = 11;
  for (let i = 0; i < topRibN; i++) {
    const rx = -(halfW - 0.16) + (i / (topRibN - 1)) * ((halfW - 0.16) * 2);
    b.addBox(rx - 0.012, 0.165, 0.06, rx + 0.012, 0.188, frontZ - 0.08);
  }
  // 5 longitudinal steel structural rafters visible from underneath (y: 0.03..0.125)
  for (const jx of [-1.02, -0.51, 0.0, 0.51, 1.02]) {
    b.addBox(jx - 0.018, 0.035, 0.04, jx + 0.018, 0.128, frontZ - 0.06);
    // Lower T-flange strip of each rafter
    b.addBox(jx - 0.036, 0.022, 0.05, jx + 0.036, 0.038, frontZ - 0.07);
  }
  // 2 transverse steel cross-bridging purlins
  for (const pz of [0.46, 0.88]) {
    b.addBox(-halfW + 0.06, 0.045, pz - 0.018, halfW - 0.06, 0.125, pz + 0.018);
  }

  // 4. Two Diagonal Steel Suspension Tie-Rods with Turnbuckles & Wall Flange Plates (y up to 0.55)
  for (const s of [-1, 1]) {
    const rx = s * 1.24;
    // Heavy beveled wall flange anchor plate at Z = 0 (y: 0.39..0.55)
    b.addBeveledBox(rx, 0.47, 0.0, 0.145, 0.16, 0.095, 0.009);
    // 4 corner anchor bolts on wall flange plate
    for (const dx of [-0.045, 0.045]) {
      for (const dy of [-0.048, 0.048]) {
        addHorizontalCylinderZ(b, rx + dx, 0.47 + dy, 0.04, 0.064, 0.011, 0.009, 6);
      }
    }
    // Wall clevis ear lug & horizontal pin
    b.addBeveledBox(rx, 0.47, 0.075, 0.046, 0.065, 0.075, 0.006);
    addHorizontalCylinderX(b, rx - 0.035, rx + 0.035, 0.47, 0.095, 0.015, 0.015, 8);

    // Deck clevis ear lug at z = 1.04, y = 0.185..0.245
    b.addBeveledBox(rx, 0.21, 1.04, 0.055, 0.075, 0.09, 0.006);
    addHorizontalCylinderX(b, rx - 0.038, rx + 0.038, 0.22, 1.04, 0.015, 0.015, 8);

    // Main diagonal steel suspension rod
    const pWall: Vec3 = [rx, 0.47, 0.095];
    const pDeck: Vec3 = [rx, 0.22, 1.04];
    addStrut(b, pWall, pDeck, 0.015, 8, true);

    // Mid-span hexagonal steel turnbuckle sleeve + locknut collars
    const lerp = (t: number): Vec3 => [
      pWall[0] + (pDeck[0] - pWall[0]) * t,
      pWall[1] + (pDeck[1] - pWall[1]) * t,
      pWall[2] + (pDeck[2] - pWall[2]) * t,
    ];
    addStrut(b, lerp(0.38), lerp(0.62), 0.027, 6, true);
    addStrut(b, lerp(0.34), lerp(0.38), 0.022, 6, true);
    addStrut(b, lerp(0.62), lerp(0.66), 0.022, 6, true);
  }
  // Keep topY bound accurate
  void topY;

  return b.build();
}

// ============================================================================
// 10. Restrained Dark Iron Sloped Entry Hood (`awn_corridor_narrow_entry_hood`)
//     Bounds: 1.85 x 0.85 x 1.05 (embed 0.05, protrusion 1.05)
// ============================================================================

function generateCorridorNarrowEntryHood(): RawMeshData {
  const b = new MeshBuilder();
  // x: -0.925..+0.925, y: 0..0.85, z: -0.05..+1.05
  const halfW = 0.925;
  const topY = 0.85;
  const roofBackY = 0.80;
  const roofFrontY = 0.37;
  const frontZ = 1.05;
  const fasciaBotY = 0.25;

  // 1. Wall Flashing Ledger & Riveted Anchor Strip (y: 0.70..0.85, z: -0.05..+0.045)
  b.addBeveledBox(0, 0.775, -0.002, halfW * 2, 0.15, 0.095, 0.007);
  for (let i = 0; i < 5; i++) {
    const rx = -0.78 + (i / 4) * 1.56;
    addHorizontalCylinderZ(b, rx, 0.815, 0.04, 0.062, 0.011, 0.009, 6);
  }

  // 2. Clean Shallow-Sloped Dark Iron Shed Roof Deck (y: 0.80 at wall -> 0.37 at front)
  const roofSlabYZ: Vec2[] = [
    [roofBackY - 0.04, 0.02],
    [roofFrontY - 0.04, frontZ - 0.03],
    [roofFrontY + 0.01, frontZ - 0.03],
    [roofBackY + 0.01, 0.02],
  ];
  addExtrudedProfileX(b, -halfW + 0.03, halfW - 0.03, roofSlabYZ, true);

  // 7 Crisp Standing-Seam Metal Roof Ribs running down the slope
  const seamCount = 7;
  for (let i = 0; i < seamCount; i++) {
    const sx = -(halfW - 0.09) + (i / (seamCount - 1)) * ((halfW - 0.09) * 2);
    const seamYZ: Vec2[] = [
      [roofBackY + 0.005, 0.03],
      [roofFrontY + 0.005, frontZ - 0.04],
      [roofFrontY + 0.032, frontZ - 0.04],
      [roofBackY + 0.032, 0.03],
    ];
    addExtrudedProfileX(b, sx - 0.009, sx + 0.009, seamYZ, true);
  }

  // 3. Crisp Perimeter Steel Fascia Channel & Sloped Side Eave Cheeks
  // Front rectangular steel fascia channel (y: 0.25..0.39, z: 0.99..1.05)
  const frontFasciaYZ: Vec2[] = [
    [fasciaBotY, frontZ - 0.06],
    [fasciaBotY, frontZ],
    [fasciaBotY + 0.024, frontZ],
    [fasciaBotY + 0.024, frontZ - 0.024],
    [roofFrontY - 0.004, frontZ - 0.024],
    [roofFrontY - 0.004, frontZ],
    [roofFrontY + 0.02, frontZ],
    [roofFrontY + 0.02, frontZ - 0.06],
  ];
  addExtrudedProfileX(b, -halfW, halfW, frontFasciaYZ, true);

  // Sloped side cheek fascia beams closing left and right roof edges
  const sideCheekYZ: Vec2[] = [
    [fasciaBotY, 0.02],
    [fasciaBotY, frontZ - 0.02],
    [roofFrontY + 0.02, frontZ - 0.02],
    [roofBackY + 0.025, 0.02],
  ];
  for (const s of [-1, 1]) {
    const sx0 = s < 0 ? -halfW : halfW - 0.042;
    const sx1 = s < 0 ? -halfW + 0.042 : halfW;
    addExtrudedProfileX(b, sx0, sx1, sideCheekYZ, true);
    // Crisp corner drip molding bead along bottom side edge
    addHorizontalCylinderZ(b, s * (halfW - 0.012), fasciaBotY + 0.008, 0.02, frontZ, 0.012, 0.012, 6);
  }
  // Subtle front fascia drip bead & center-spaced rivets
  addHorizontalCylinderX(b, -halfW, halfW, fasciaBotY + 0.008, frontZ - 0.008, 0.011, 0.011, 6);
  for (const rx of [-0.72, -0.36, 0, 0.36, 0.72]) {
    addHorizontalCylinderZ(b, rx, (fasciaBotY + roofFrontY) * 0.5, frontZ - 0.026, frontZ - 0.006, 0.009, 0.008, 6);
  }

  // 4. Recessed Paneled Soffit Underside & Cross-Rafter Framing (y: 0.25..0.32)
  // Horizontal recessed soffit plate at y = 0.28..0.32
  b.addBox(-halfW + 0.04, 0.285, 0.03, halfW - 0.04, 0.32, frontZ - 0.05);
  // 3 exposed underside cross-rafters creating clean industrial coffer bays
  for (const cx of [-0.46, 0.0, 0.46]) {
    b.addBeveledBox(cx, 0.275, 0.51, 0.04, 0.038, 0.94, 0.005);
  }
  // Transverse mid soffit batten & back wall soffit ledger
  b.addBeveledBox(0, 0.275, 0.52, halfW * 2 - 0.09, 0.032, 0.036, 0.005);
  b.addBeveledBox(0, 0.27, 0.01, halfW * 2 - 0.06, 0.07, 0.09, 0.006);

  // 5. Slender Diagonal Iron Support Rods & Wall Anchor Plates (grounding y = 0 cleanly)
  for (const s of [-1, 1]) {
    const bx = s * (halfW - 0.085);
    // Lower wall anchor base plate grounded at y = 0..0.14
    b.addBeveledBox(bx, 0.07, -0.005, 0.085, 0.14, 0.09, 0.007);
    // Anchor bolt bosses on base plate
    addHorizontalCylinderZ(b, bx, 0.03, 0.035, 0.056, 0.011, 0.009, 6);
    addHorizontalCylinderZ(b, bx, 0.11, 0.035, 0.056, 0.011, 0.009, 6);

    // Under-fascia clevis lug at z = 0.86
    b.addBeveledBox(bx, 0.245, 0.86, 0.052, 0.055, 0.08, 0.006);

    // Primary slender diagonal iron support rod from wall base up to front hood lug
    const pBase: Vec3 = [bx, 0.07, 0.045];
    const pLug: Vec3 = [bx, 0.25, 0.86];
    addStrut(b, pBase, pLug, 0.014, 8, true);

    // Turned collar rings near ends of diagonal rod for crisp architectural finish
    const lerp = (t: number): Vec3 => [
      pBase[0] + (pLug[0] - pBase[0]) * t,
      pBase[1] + (pLug[1] - pBase[1]) * t,
      pBase[2] + (pLug[2] - pBase[2]) * t,
    ];
    addStrut(b, lerp(0.12), lerp(0.18), 0.022, 8, true);
    addStrut(b, lerp(0.82), lerp(0.88), 0.022, 8, true);

    // Secondary slender horizontal iron strut connecting upper wall bracket to mid-rod collar
    b.addBeveledBox(bx, 0.255, 0.01, 0.06, 0.065, 0.08, 0.006);
    addStrut(b, [bx, 0.255, 0.045], lerp(0.55), 0.011, 6, true);
  }
  void topY;

  return b.build();
}

// ============================================================================
// Exported Procedural Catalog Entries (10 Main Street Corridor Assets)
// ============================================================================

export const HIST_CORRIDOR_STOREFRONTS: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'sf_corridor_brick_taxpayer',
      name: '1900s Brick Taxpayer Cast-Iron Storefront',
      category: 'storefront',
      tags: ['historical', 'vernacular', 'taxpayer', 'brick', 'minimal_trim', 'commercial'],
      eraRange: [1890, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_corridor_brick_taxpayer',
        params: {},
      },
      bounds: { width: 2.85, height: 3.25, depth: 0.44 },
      embedDepth: 0.26,
      protrusionDepth: 0.18,
      cutout: { width: 2.58, height: 3.04, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.17, 0.18, 0.19],
      roughness: 0.54,
      metalness: 0.48,
    },
    generate: () => generateCorridorBrickTaxpayer(),
  },
  {
    manifest: {
      id: 'sf_corridor_painted_crimson_beam',
      name: 'Victorian Main Street Painted Crimson Fascia Storefront',
      category: 'storefront',
      tags: ['historical', 'vernacular', 'victorian', 'painted_fascia', 'commercial'],
      eraRange: [1880, 1920],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_corridor_painted_crimson_beam',
        params: {},
      },
      bounds: { width: 2.80, height: 3.30, depth: 0.46 },
      embedDepth: 0.24,
      protrusionDepth: 0.22,
      cutout: { width: 2.50, height: 2.86, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.42, 0.14, 0.13],
      roughness: 0.62,
      metalness: 0.18,
    },
    generate: () => generateCorridorPaintedCrimsonBeam(),
  },
  {
    manifest: {
      id: 'sf_corridor_recessed_vestibule',
      name: '1910s Splayed Recessed Vestibule Display Shopfront',
      category: 'storefront',
      tags: ['historical', 'vernacular', 'taxpayer', 'infill', 'commercial'],
      eraRange: [1895, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_corridor_recessed_vestibule',
        params: {},
      },
      bounds: { width: 2.90, height: 3.30, depth: 0.62 },
      embedDepth: 0.44,
      protrusionDepth: 0.18,
      cutout: { width: 2.64, height: 3.08, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.18, 0.17, 0.16],
      roughness: 0.48,
      metalness: 0.55,
    },
    generate: () => generateCorridorRecessedVestibule(),
  },
  {
    manifest: {
      id: 'sf_corridor_loft_steel_grid',
      name: 'Early-1900s Adapted Loft Steel-Grid Storefront',
      category: 'storefront',
      tags: ['historical', 'loft', 'industrial_sash', 'pier_spandrel', 'commercial'],
      eraRange: [1895, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_corridor_loft_steel_grid',
        params: {},
      },
      bounds: { width: 2.95, height: 3.45, depth: 0.42 },
      embedDepth: 0.24,
      protrusionDepth: 0.18,
      cutout: { width: 2.70, height: 3.16, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.16, 0.17, 0.18],
      roughness: 0.48,
      metalness: 0.64,
    },
    generate: () => generateCorridorLoftSteelGrid(),
  },
  {
    manifest: {
      id: 'sf_corridor_buff_1920s_shop',
      name: '1920s Commercial Block Bronze & Prism-Transom Storefront',
      category: 'storefront',
      tags: ['historical', 'buff_brick', 'commercial', 'chicago_school'],
      eraRange: [1910, 1938],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_corridor_buff_1920s_shop',
        params: {},
      },
      bounds: { width: 2.85, height: 3.30, depth: 0.42 },
      embedDepth: 0.24,
      protrusionDepth: 0.18,
      cutout: { width: 2.58, height: 3.04, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.19, 0.22, 0.20],
      roughness: 0.44,
      metalness: 0.60,
    },
    generate: () => generateCorridorBuff1920sShop(),
  },
  {
    manifest: {
      id: 'sf_corridor_narrow_infill_shop',
      name: 'Compact Narrow-Parcel Infill Pilaster Storefront',
      category: 'storefront',
      tags: ['historical', 'vernacular', 'infill', 'tripartite', 'commercial'],
      eraRange: [1890, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_corridor_narrow_infill_shop',
        params: {},
      },
      bounds: { width: 2.35, height: 3.20, depth: 0.48 },
      embedDepth: 0.26,
      protrusionDepth: 0.22,
      cutout: { width: 2.00, height: 2.98, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.19, 0.19, 0.20],
      roughness: 0.52,
      metalness: 0.52,
    },
    generate: () => generateCorridorNarrowInfillShop(),
  },
  {
    manifest: {
      id: 'awn_corridor_sloped_canvas_wide',
      name: 'Main Street Sloped Dark Canvas Storefront Awning',
      category: 'awning',
      tags: ['historical', 'storefront', 'vernacular', 'taxpayer', 'continuous_awning', 'commercial'],
      eraRange: [1885, 1940],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'awn_corridor_sloped_canvas_wide',
        params: {},
      },
      bounds: { width: 3.40, height: 1.15, depth: 1.45 },
      embedDepth: 0.05,
      protrusionDepth: 1.45,
      sockets: [],
      defaultColor: [0.16, 0.17, 0.18],
      roughness: 0.88,
      metalness: 0.04,
    },
    generate: () => generateCorridorSlopedCanvasWide(),
  },
  {
    manifest: {
      id: 'awn_corridor_striped_retractable',
      name: 'Victorian Retractable Ribbed Fabric Storefront Awning',
      category: 'awning',
      tags: ['historical', 'storefront', 'vernacular', 'victorian', 'commercial'],
      eraRange: [1885, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'awn_corridor_striped_retractable',
        params: {},
      },
      bounds: { width: 3.10, height: 1.10, depth: 1.35 },
      embedDepth: 0.05,
      protrusionDepth: 1.35,
      sockets: [],
      defaultColor: [0.15, 0.24, 0.19],
      roughness: 0.86,
      metalness: 0.06,
    },
    generate: () => generateCorridorStripedRetractable(),
  },
  {
    manifest: {
      id: 'awn_corridor_flat_steel_canopy',
      name: 'Loft Flat Cantilevered Steel-and-Channel Canopy',
      category: 'awning',
      tags: ['historical', 'storefront', 'loft', 'industrial_sash', 'commercial'],
      eraRange: [1895, 1940],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'awn_corridor_flat_steel_canopy',
        params: {},
      },
      bounds: { width: 3.00, height: 0.55, depth: 1.30 },
      embedDepth: 0.05,
      protrusionDepth: 1.30,
      sockets: [],
      defaultColor: [0.18, 0.19, 0.20],
      roughness: 0.46,
      metalness: 0.72,
    },
    generate: () => generateCorridorFlatSteelCanopy(),
  },
  {
    manifest: {
      id: 'awn_corridor_narrow_entry_hood',
      name: 'Restrained Dark Iron Sloped Vestibule Entry Hood',
      category: 'awning',
      tags: ['historical', 'entrance', 'vernacular', 'minimal_trim', 'commercial'],
      eraRange: [1890, 1935],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'awn_corridor_narrow_entry_hood',
        params: {},
      },
      bounds: { width: 1.85, height: 0.85, depth: 1.05 },
      embedDepth: 0.05,
      protrusionDepth: 1.05,
      sockets: [],
      defaultColor: [0.16, 0.16, 0.17],
      roughness: 0.48,
      metalness: 0.68,
    },
    generate: () => generateCorridorNarrowEntryHood(),
  },
];
