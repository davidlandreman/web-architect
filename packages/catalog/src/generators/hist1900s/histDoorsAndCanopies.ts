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
 * Extrude a closed 2D `[y, z]` cross-section along X from `x0` to `x1` (`x1 > x0`).
 * Automatically normalizes profile winding so all side quads and caps face outward.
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

/** Add a horizontal cylinder/frustum aligned along X (`x1 > x0`). */
function addHorizontalCylinderX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  r0: number,
  r1 = r0,
  segments = 10,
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

    if (capEnds && r1 > 1e-6) b.addFlatTri([x1, cy, cz], p11, p10);
    if (capEnds && r0 > 1e-6) b.addFlatTri([x0, cy, cz], p00, p01);
  }
}

/** Add a horizontal cylinder/frustum aligned along Z (`z1 > z0`). */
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

    if (capEnds && r1 > 1e-6) b.addFlatTri([cx, cy, z1], p01, p11);
    if (capEnds && r0 > 1e-6) b.addFlatTri([cx, cy, z0], p10, p00);
  }
}

/** Add a polygonal rod/strut connecting two 3D points `p0 -> p1`. */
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

    const q00: Vec3 = [p0[0] + ux * c0 + vx * s0, p0[1] + uy * c0 + vy * s0, p0[2] + uz * c0 + vz * s0];
    const q10: Vec3 = [p0[0] + ux * c1 + vx * s1, p0[1] + uy * c1 + vy * s1, p0[2] + uz * c1 + vz * s1];
    const q11: Vec3 = [p1[0] + ux * c1 + vx * s1, p1[1] + uy * c1 + vy * s1, p1[2] + uz * c1 + vz * s1];
    const q01: Vec3 = [p1[0] + ux * c0 + vx * s0, p1[1] + uy * c0 + vy * s0, p1[2] + uz * c0 + vz * s0];
    b.addQuad(q00, q10, q11, q01);

    if (capEnds) {
      b.addFlatTri(p1, q01, q11);
      b.addFlatTri(p0, q10, q00);
    }
  }
}

/** Add a continuous polygonal iron rod following a sequence of 3D points. */
function addPolyStrut(
  b: MeshBuilder,
  pts: readonly Vec3[],
  radius: number,
  segments = 5
): void {
  for (let i = 0; i < pts.length - 1; i++) {
    addStrut(b, pts[i], pts[i + 1], radius, segments, i === 0 || i === pts.length - 2);
  }
}

/** Add a solid segmented arch ring in XY extruded along Z (`z1 > z0`, `aEnd > aStart`). */
function addArchRingZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  rInX: number,
  rInY: number,
  rOutX: number,
  rOutY: number,
  aStart = 0,
  aEnd = Math.PI,
  steps = 12
): void {
  if (z1 <= z0 + 1e-6 || steps < 1) return;
  for (let i = 0; i < steps; i++) {
    const a0 = aStart + (i / steps) * (aEnd - aStart);
    const a1 = aStart + ((i + 1) / steps) * (aEnd - aStart);
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const in0: Vec2 = [cx + c0 * rInX, cy + s0 * rInY];
    const in1: Vec2 = [cx + c1 * rInX, cy + s1 * rInY];
    const out0: Vec2 = [cx + c0 * rOutX, cy + s0 * rOutY];
    const out1: Vec2 = [cx + c1 * rOutX, cy + s1 * rOutY];

    // +Z front face
    b.addQuad([in0[0], in0[1], z1], [out0[0], out0[1], z1], [out1[0], out1[1], z1], [in1[0], in1[1], z1]);
    // -Z back face
    b.addQuad([out0[0], out0[1], z0], [in0[0], in0[1], z0], [in1[0], in1[1], z0], [out1[0], out1[1], z0]);
    // Outer arc rim
    b.addQuad([out0[0], out0[1], z0], [out1[0], out1[1], z0], [out1[0], out1[1], z1], [out0[0], out0[1], z1]);
    // Inner intrados rim
    b.addQuad([in1[0], in1[1], z0], [in0[0], in0[1], z0], [in0[0], in0[1], z1], [in1[0], in1[1], z1]);

    if (i === 0) {
      b.addQuad([in0[0], in0[1], z0], [out0[0], out0[1], z0], [out0[0], out0[1], z1], [in0[0], in0[1], z1]);
    }
    if (i === steps - 1) {
      b.addQuad([out1[0], out1[1], z0], [in1[0], in1[1], z0], [in1[0], in1[1], z1], [out1[0], out1[1], z1]);
    }
  }
}

/** Add a flat-sided decorative oval/circle ring in the XY plane centered at `(cx, cy, cz)`. */
function addOvalRingZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  tubeR: number,
  steps = 12,
  segSides = 4
): void {
  const pts: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, cz]);
  }
  for (let i = 0; i < steps; i++) {
    addStrut(b, pts[i], pts[i + 1], tubeR, segSides, false);
  }
}

/** Build an S-curve classical corbel profile in `[y, z]` space extruded along X. */
function addScrolledCorbelX(
  b: MeshBuilder,
  cx: number,
  halfW: number,
  yBottom: number,
  yTop: number,
  zBack: number,
  zFrontTop: number,
  zFrontBottom: number,
  steps = 10
): void {
  const profile: Vec2[] = [
    [yTop, zBack],
    [yBottom, zBack],
  ];
  const spanY = yTop - yBottom;
  const spanZ = zFrontTop - zFrontBottom;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = yBottom + t * spanY;
    const s = t * t * (3 - 2 * t);
    const belly = Math.sin(t * Math.PI * 2) * (spanZ * 0.11);
    const z = zFrontBottom + s * spanZ + belly;
    profile.push([y, z]);
  }
  profile.push([yTop, zFrontTop + 0.008]);
  addExtrudedProfileX(b, cx - halfW, cx + halfW, profile, true);
}

// ============================================================================
// 1. Grand Beaux-Arts Bronze & Glass Portal (`door_hist_beaux_arts_portal`)
//    Bounds: 1.95 x 2.85 x 0.50 (embed 0.30, protrusion 0.20)
// ============================================================================

function generateBeauxArtsPortal(): RawMeshData {
  const b = new MeshBuilder();
  // x: -0.975..+0.975, y: 0..2.85, z: -0.30..+0.20

  // 1. Stepped stone threshold & bronze door saddle (y: 0..0.068)
  b.addBox(-0.975, 0.0, -0.30, 0.975, 0.044, 0.175);
  b.addBox(-0.86, 0.044, -0.27, 0.86, 0.068, 0.17);

  // 2. Deep recessed portal casing & jamb liners (z: -0.30..+0.02)
  const openHW = 0.72;
  const springY = 2.02;
  for (const s of [-1, 1]) {
    // Deep jamb wall liner
    b.addBox(
      s < 0 ? -0.84 : openHW,
      0.044,
      -0.30,
      s < 0 ? -openHW : 0.84,
      springY + 0.68,
      0.02
    );
    // Outer stepped carved Beaux-Arts architrave pilaster (x: ±0.72..±0.975)
    const px = s * 0.845;
    // Plinth pedestal
    b.addBeveledBox(px, 0.18, 0.04, 0.255, 0.28, 0.26, 0.008);
    // Recessed pilaster shaft + outer stepped architrave molding + inner bead fillet
    b.addBox(px - 0.115, 0.32, -0.02, px + 0.115, springY - 0.10, 0.115);
    b.addBox(s * 0.935 - 0.035, 0.32, 0.04, s * 0.935 + 0.035, springY - 0.06, 0.155);
    b.addBox(s * 0.755 - 0.028, 0.32, 0.04, s * 0.755 + 0.028, springY - 0.06, 0.145);
    // Carved vertical recessed shaft panel molding
    b.addBox(px - 0.038, 0.42, 0.115, px + 0.038, springY - 0.20, 0.132);
    // Springline impost capital & sculpted console scroll
    b.addBox(px - 0.13, springY - 0.095, -0.03, px + 0.13, springY + 0.035, 0.18);
    addScrolledCorbelX(b, px, 0.055, springY - 0.22, springY - 0.06, 0.10, 0.185, 0.125, 6);
  }

  // 3. Arched Beaux-Arts Architrave, Hood Molding & Carved Keystone (y: 2.02..2.85)
  // Deep arched reveal barrel (z: -0.30..+0.04)
  addArchRingZ(b, 0, springY, -0.30, 0.04, openHW, 0.64, openHW + 0.12, 0.74, 0, Math.PI, 10);
  // Mid stepped bronze/stone archivolt (z: 0.02..0.125)
  addArchRingZ(b, 0, springY, 0.02, 0.125, openHW, 0.64, openHW + 0.18, 0.78, 0, Math.PI, 10);
  // Outer proud projecting hood molding (z: 0.08..0.175)
  addArchRingZ(b, 0, springY, 0.08, 0.175, openHW + 0.16, 0.76, openHW + 0.245, 0.825, 0, Math.PI, 10);

  // Sculpted trapezoidal Beaux-Arts keystone with stepped crown & boss (y: 2.58..2.85, z..+0.20)
  addExtrudedProfileZ(
    b,
    0.04,
    0.19,
    [
      [-0.085, 2.58],
      [0.085, 2.58],
      [0.135, 2.815],
      [-0.135, 2.815],
    ],
    true
  );
  b.addBox(-0.15, 2.81, 0.02, 0.15, 2.85, 0.20);
  b.addBox(-0.055, 2.645, 0.17, 0.055, 2.775, 0.20);

  // 4. Molded Transom Bar & Arched Beaux-Arts Fanlight Grille (y: 1.97..2.66)
  b.addBox(-openHW, 1.96, -0.22, openHW, 2.04, -0.05);
  b.addBox(-openHW - 0.01, 1.968, -0.085, openHW + 0.01, 2.042, 0.005);
  // Recessed transom glass backing pane (z: -0.17..-0.155)
  addArchRingZ(b, 0, springY, -0.17, -0.155, 0.01, 0.01, openHW - 0.01, 0.63, 0, Math.PI, 8);
  // Concentric arched fanlight bronze frame & inner hub arch
  const trZ = -0.13;
  addArchRingZ(b, 0, springY, trZ - 0.015, trZ + 0.015, openHW - 0.04, 0.60, openHW, 0.64, 0, Math.PI, 8);
  addArchRingZ(b, 0, springY, trZ - 0.012, trZ + 0.012, 0.26, 0.24, 0.29, 0.27, 0, Math.PI, 6);
  // 7 radial transom muntins + central decorative ring
  for (let i = 1; i <= 7; i++) {
    const a = (i / 8) * Math.PI;
    addStrut(
      b,
      [Math.cos(a) * 0.27, springY + Math.sin(a) * 0.25, trZ],
      [Math.cos(a) * (openHW - 0.02), springY + Math.sin(a) * 0.62, trZ],
      0.011,
      3,
      false
    );
  }
  addOvalRingZ(b, 0, springY + 0.11, trZ + 0.005, 0.12, 0.09, 0.01, 8, 3);

  // 5. Grand Double Bronze-and-Glass Doors with Scrolled Iron Grilles (y: 0.068..1.96)
  const leafW = openHW - 0.024; // 0.696
  const doorZ = -0.155;
  const doorD = 0.056;
  const leafY0 = 0.068;
  const leafY1 = 1.96;

  for (const s of [-1, 1]) {
    const lx = s * (leafW * 0.5 + 0.006);
    const xL = lx - (leafW - 0.01) * 0.5;
    const xR = lx + (leafW - 0.01) * 0.5;
    const stileW = 0.105;

    // Outer stiles, bottom kick rail, lock rail, top rail
    b.addBox(xL, leafY0, doorZ - doorD * 0.5, xL + stileW, leafY1, doorZ + doorD * 0.5);
    b.addBox(xR - stileW, leafY0, doorZ - doorD * 0.5, xR, leafY1, doorZ + doorD * 0.5);
    b.addBox(xL + stileW, leafY0, doorZ - doorD * 0.5, xR - stileW, 0.60, doorZ + doorD * 0.5);
    b.addBox(xL + stileW, leafY1 - 0.11, doorZ - doorD * 0.5, xR - stileW, leafY1, doorZ + doorD * 0.5);

    // Bronze kickplate & lower raised molded panel
    b.addBox(xL + 0.02, leafY0 + 0.01, doorZ + doorD * 0.5, xR - 0.02, 0.22, doorZ + doorD * 0.5 + 0.012);
    b.addBox(xL + stileW + 0.02, 0.27, doorZ + doorD * 0.5, xR - stileW - 0.02, 0.55, doorZ + doorD * 0.5 + 0.02);

    // Glazed pane core (recessed between stiles, y: 0.60..1.85)
    b.addBox(xL + stileW, 0.60, doorZ - 0.008, xR - stileW, leafY1 - 0.11, doorZ + 0.008);

    // Ornate Scrolled Wrought-Iron Door Grille over the glazed aperture (z = doorZ + 0.022)
    const gz = doorZ + 0.022;
    const gInW = (leafW - stileW * 2) * 0.5 - 0.025;
    // Perimeter grille frame
    addStrut(b, [lx - gInW, 0.63, gz], [lx + gInW, 0.63, gz], 0.008, 3, false);
    addStrut(b, [lx - gInW, 1.82, gz], [lx + gInW, 1.82, gz], 0.008, 3, false);
    // 3 vertical wrought-iron spears
    for (const dx of [-gInW * 0.62, 0, gInW * 0.62]) {
      addStrut(b, [lx + dx, 0.63, gz], [lx + dx, 1.82, gz], 0.007, 3, false);
    }
    // Central Beaux-Arts oval medallion ring
    addOvalRingZ(b, lx, 1.225, gz + 0.004, gInW * 0.58, 0.22, 0.009, 8, 3);
    // Upper & lower mirrored C-scroll volute brackets inside grille
    for (const ySign of [-1, 1]) {
      const cyBase = 1.225 + ySign * 0.42;
      for (const xSign of [-1, 1]) {
        addPolyStrut(
          b,
          [
            [lx, cyBase - ySign * 0.14, gz],
            [lx + xSign * gInW * 0.55, cyBase - ySign * 0.04, gz],
            [lx + xSign * gInW * 0.85, cyBase + ySign * 0.06, gz],
            [lx + xSign * gInW * 0.45, cyBase + ySign * 0.14, gz],
          ],
          0.007,
          3
        );
      }
    }

    // Sculpted Beaux-Arts Bronze Pull Handle on beveled escutcheon backplate
    const hx = s * 0.072;
    b.addBox(hx - 0.028, 0.88, doorZ + doorD * 0.5, hx + 0.028, 1.22, doorZ + doorD * 0.5 + 0.016);
    addHorizontalCylinderZ(b, hx, 1.16, doorZ + doorD * 0.5 + 0.014, doorZ + doorD * 0.5 + 0.066, 0.011, 0.009, 5);
    addHorizontalCylinderZ(b, hx, 0.94, doorZ + doorD * 0.5 + 0.014, doorZ + doorD * 0.5 + 0.066, 0.011, 0.009, 5);
    b.addLathe(
      hx,
      doorZ + doorD * 0.5 + 0.066,
      [
        [0.0, 0.885],
        [0.014, 0.905],
        [0.009, 0.935],
        [0.015, 0.97],
        [0.015, 1.13],
        [0.009, 1.165],
        [0.014, 1.195],
        [0.0, 1.215],
      ],
      6,
      false
    );
  }

  // Molded bronze astragal meeting bead with decorative center boss
  b.addBox(-0.018, leafY0 + 0.01, doorZ + doorD * 0.5, 0.018, leafY1 - 0.01, doorZ + doorD * 0.5 + 0.024);

  return b.build();
}

// ============================================================================
// 2. Victorian Brownstone Paneled Double Doors (`door_hist_brownstone_paneled`)
//    Bounds: 1.85 x 2.75 x 0.52 (embed 0.30, protrusion 0.22)
// ============================================================================

function generateBrownstonePaneledDoor(): RawMeshData {
  const b = new MeshBuilder();
  // x: -0.925..+0.925, y: 0..2.75, z: -0.30..+0.22

  // 1. Heavy brownstone stoop threshold sill (y: 0..0.075)
  b.addBeveledBox(0, 0.0375, -0.055, 1.85, 0.075, 0.49, 0.008);

  // 2. Deeply recessed vestibule jambs with raised mahogany side panels (z: -0.30..+0.02)
  const openHW = 0.67;
  const openTopY = 2.38;
  for (const s of [-1, 1]) {
    // Structural brownstone jamb casing
    b.addBox(
      s < 0 ? -0.84 : openHW,
      0.075,
      -0.30,
      s < 0 ? -openHW : 0.84,
      openTopY,
      0.03
    );
    // Exterior rusticated brownstone surround pilasters (x: ±0.67..±0.87)
    const px = s * 0.77;
    b.addBeveledBox(px, 0.22, 0.055, 0.21, 0.30, 0.14, 0.007);
    b.addBox(px - 0.095, 0.37, 0.0, px + 0.095, openTopY, 0.10);
    // Subtle beveled stone joint courses along pilaster
    for (let cy = 0.68; cy < 2.25; cy += 0.36) {
      b.addBox(px - 0.10, cy - 0.012, 0.095, px + 0.10, cy + 0.012, 0.112);
    }

    // Paneled mahogany inner vestibule reveal jambs (2 raised panels facing inward ±X)
    const jambX = s * openHW;
    const panelInX = jambX - s * 0.016;
    const xMin = Math.min(jambX, panelInX);
    const xMax = Math.max(jambX, panelInX);
    b.addBox(xMin, 0.20, -0.22, xMax, 0.92, -0.03);
    b.addBox(xMin, 1.04, -0.22, xMax, 1.94, -0.03);
    // Proud inner reveal bevel blocks
    const bInX = jambX - s * 0.026;
    const bxMin = Math.min(panelInX, bInX);
    const bxMax = Math.max(panelInX, bInX);
    b.addBox(bxMin, 0.26, -0.19, bxMax, 0.86, -0.06);
    b.addBox(bxMin, 1.10, -0.19, bxMax, 1.88, -0.06);
  }

  // Coffered vestibule soffit head (y: 2.36..2.44, z: -0.30..+0.02)
  b.addBox(-0.84, openTopY, -0.30, 0.84, 2.46, 0.03);
  for (const cx of [-0.33, 0.33]) {
    b.addBox(cx - 0.25, openTopY - 0.018, -0.22, cx + 0.25, openTopY, -0.04);
  }

  // 3. Projecting Bracketed Brownstone Italianate Cornice Hood (y: 2.38..2.75, z: -0.02..+0.22)
  // Frieze band with recessed central tablet
  b.addBox(-0.86, 2.38, -0.02, 0.86, 2.57, 0.105);
  b.addBeveledBox(0, 2.475, 0.115, 0.72, 0.11, 0.035, 0.007);
  // Lower bed molding
  b.addBeveledBox(0, 2.59, 0.095, 1.78, 0.042, 0.23, 0.006);
  // Dentil course under cornice projection
  const dentilCount = 11;
  for (let i = 0; i < dentilCount; i++) {
    const dx = -0.78 + (i / (dentilCount - 1)) * 1.56;
    b.addBox(dx - 0.036, 2.61, 0.10, dx + 0.036, 2.66, 0.185);
  }
  // Stepped projecting Italianate crown cornice slab (reaches x: ±0.925, y: 2.75, z: +0.22)
  b.addBeveledBox(0, 2.705, 0.10, 1.85, 0.09, 0.24, 0.01);

  // Twin sculpted Italianate S-curve brownstone console brackets supporting the hood
  for (const s of [-1, 1]) {
    const bx = s * 0.77;
    addScrolledCorbelX(b, bx, 0.072, 2.04, 2.57, 0.02, 0.205, 0.095, 8);
    // Side volute scroll boss drums at top and bottom of corbel
    addHorizontalCylinderX(b, bx - 0.088, bx + 0.088, 2.51, 0.155, 0.036, 0.036, 8);
    addHorizontalCylinderX(b, bx - 0.082, bx + 0.082, 2.10, 0.11, 0.024, 0.024, 8);
  }

  // 4. Rectangular Divided Transom above doors (y: 2.00..2.38, z: -0.24..-0.18)
  b.addBeveledBox(0, 2.01, -0.19, openHW * 2, 0.07, 0.11, 0.006);
  // Transom glass backing
  b.addBox(-openHW + 0.02, 2.045, -0.225, openHW - 0.02, openTopY - 0.02, -0.21);
  // Transom perimeter frame & 2 vertical mullions
  b.addBox(-openHW, openTopY - 0.04, -0.24, openHW, openTopY, -0.18);
  for (const mx of [-0.22, 0.22]) {
    b.addBox(mx - 0.018, 2.045, -0.235, mx + 0.018, openTopY - 0.03, -0.19);
  }

  // 5. Deeply Recessed Raised-Panel Mahogany Double Doors (y: 0.075..1.975, z: -0.24..-0.175)
  const leafY0 = 0.075;
  const leafY1 = 1.975;
  const leafW = openHW - 0.016; // 0.654
  const doorZ = -0.21;
  const doorD = 0.062;

  for (const s of [-1, 1]) {
    const lx = s * (leafW * 0.5 + 0.005);
    const xL = lx - (leafW - 0.008) * 0.5;
    const xR = lx + (leafW - 0.008) * 0.5;

    // Solid mahogany door leaf core
    b.addBox(xL, leafY0, doorZ - doorD * 0.5, xR, leafY1, doorZ + doorD * 0.5);

    // Tall polished brass kickplate at bottom
    b.addBeveledBox(lx, leafY0 + 0.105, doorZ + doorD * 0.5 + 0.007, leafW - 0.04, 0.19, 0.014, 0.003);

    // 3 tiers of Victorian raised beveled mahogany panels with crisp bolection frames
    const pW = leafW - 0.18;
    const tiers: [number, number][] = [
      [0.31, 0.64],
      [0.72, 1.38],
      [1.46, 1.85],
    ];
    for (const [py0, py1] of tiers) {
      const pcy = (py0 + py1) * 0.5;
      const ph = py1 - py0;
      // Bolection outer molding frame
      b.addBox(lx - (pW + 0.05) * 0.5, py0, doorZ + doorD * 0.5, lx + (pW + 0.05) * 0.5, py1, doorZ + doorD * 0.5 + 0.015);
      // Raised beveled central panel boss
      b.addBeveledBox(lx, pcy, doorZ + doorD * 0.5 + 0.019, pW - 0.025, ph - 0.065, 0.022, 0.009);
    }

    // Brass Victorian escutcheon plate & turned oval doorknob near center stile
    const hx = s * 0.08;
    b.addBeveledBox(hx, 0.98, doorZ + doorD * 0.5 + 0.007, 0.052, 0.24, 0.014, 0.004);
    addHorizontalCylinderZ(b, hx, 0.96, doorZ + doorD * 0.5 + 0.014, doorZ + doorD * 0.5 + 0.055, 0.012, 0.01, 6);
    addHorizontalCylinderZ(b, hx, 0.96, doorZ + doorD * 0.5 + 0.05, doorZ + doorD * 0.5 + 0.078, 0.026, 0.022, 8);
  }

  // Molded mahogany astragal bead with base plinth & top capital
  b.addBeveledBox(0, 1.025, doorZ + doorD * 0.5 + 0.014, 0.036, leafY1 - leafY0 - 0.02, 0.028, 0.006);

  return b.build();
}

// ============================================================================
// 3. Heavy Romanesque Rusticated Stone Arch Portal (`door_hist_romanesque_arch`)
//    Bounds: 2.05 x 2.90 x 0.58 (embed 0.34, protrusion 0.24)
// ============================================================================

function generateRomanesqueArchDoor(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.025..+1.025, y: 0..2.90, z: -0.34..+0.24

  const springY = 1.88;
  const innerHW = 0.64;

  // 1. Heavy quarry-faced stone threshold & stepped plinth base (y: 0..0.095)
  b.addBeveledBox(0, 0.0475, -0.05, 2.05, 0.095, 0.56, 0.01);

  // 2. Stepped Romanesque Jambs & Twin Clustered Side Colonnettes (y: 0.095..1.88)
  for (const s of [-1, 1]) {
    // Deep recessed stone jamb wall (z: -0.34..-0.14)
    b.addBox(s < 0 ? -0.94 : innerHW, 0.095, -0.34, s < 0 ? -innerHW : 0.94, springY + 0.08, -0.14);
    // Stepped stone pier backing behind colonnettes
    b.addBox(s < 0 ? -1.01 : 0.72, 0.095, -0.14, s < 0 ? -0.72 : 1.01, springY, 0.04);

    // Twin clustered colonnettes per side (inner deeper shaft + outer prouder shaft)
    const shafts: [number, number][] = [
      [s * 0.71, -0.04],
      [s * 0.87, 0.08],
    ];
    for (const [cx, cz] of shafts) {
      // Square plinth + torus Attic base
      b.addBox(cx - 0.08, 0.095, cz - 0.08, cx + 0.08, 0.235, cz + 0.08);
      b.addCylinder(cx, cz, 0.235, 0.295, 0.072, 0.062, 7);
      // Main stout stone colonnette shaft with mid-height banded ring
      b.addCylinder(cx, cz, 0.295, 1.62, 0.058, 0.055, 7);
      b.addCylinder(cx, cz, 0.93, 0.98, 0.068, 0.068, 7);
      // Romanesque cushion capital (flared neck + scalloped cubic bell)
      b.addCylinder(cx, cz, 1.62, 1.72, 0.056, 0.078, 7);
      b.addBox(cx - 0.082, 1.72, cz - 0.082, cx + 0.082, 1.825, cz + 0.082);
    }

    // Heavy stepped impost block spanning across both clustered colonnettes
    b.addBeveledBox(s * 0.825, springY - 0.01, 0.03, 0.39, 0.11, 0.36, 0.01);
  }

  // 3. Nested Stepped Semicircular Archivolts with Rusticated Voussoirs (y: 1.88..2.90)
  // Order 1 (innermost deep reveal arch, z: -0.34..-0.14)
  addArchRingZ(b, 0, springY, -0.34, -0.14, innerHW, 0.64, innerHW + 0.11, 0.75, 0, Math.PI, 10);
  // Order 2 (middle stepped chamfered archivolt, z: -0.14..+0.04)
  addArchRingZ(b, 0, springY, -0.14, 0.04, innerHW + 0.06, 0.70, innerHW + 0.21, 0.85, 0, Math.PI, 10);
  // Order 3 (outer rusticated stone archivolt with alternating proud voussoir blocks, z: +0.02..+0.24)
  const vCount = 9;
  for (let i = 0; i < vCount; i++) {
    const a0 = (i / vCount) * Math.PI;
    const a1 = ((i + 1) / vCount) * Math.PI;
    const isKey = i === Math.floor(vCount / 2);
    const isProud = i % 2 === 0 || isKey;
    const rIn = innerHW + 0.17;
    const rOut = isKey ? 1.02 : isProud ? 1.00 : 0.945;
    const zFront = isKey ? 0.24 : isProud ? 0.215 : 0.16;
    const pad = 0.012;
    addArchRingZ(b, 0, springY, 0.02, zFront, rIn, rIn, rOut, rOut, a0 + pad, a1 - pad, 1);
  }

  // 4. Recessed Fanlight Transom with Heavy Stone Transom Beam & Radial Muntins (y: 1.84..2.52)
  b.addBox(-innerHW - 0.01, springY - 0.065, -0.31, innerHW + 0.01, springY + 0.045, -0.13);
  // Recessed glass backing disc
  addArchRingZ(b, 0, springY, -0.265, -0.25, 0.01, 0.01, innerHW - 0.01, 0.63, 0, Math.PI, 8);
  // Inner fanlight hub arch + 5 radial muntins
  const flZ = -0.22;
  addArchRingZ(b, 0, springY, flZ - 0.014, flZ + 0.014, 0.22, 0.22, 0.255, 0.255, 0, Math.PI, 6);
  for (let i = 1; i <= 5; i++) {
    const a = (i / 6) * Math.PI;
    addStrut(
      b,
      [Math.cos(a) * 0.23, springY + Math.sin(a) * 0.23, flZ],
      [Math.cos(a) * (innerHW - 0.015), springY + Math.sin(a) * 0.62, flZ],
      0.012,
      3,
      false
    );
  }
  // Interlacing scalloped Romanesque chords between radial muntins
  for (let i = 0; i < 4; i++) {
    const a0 = ((i + 1) / 6) * Math.PI;
    const a1 = ((i + 2) / 6) * Math.PI;
    const aMid = (a0 + a1) * 0.5;
    addPolyStrut(
      b,
      [
        [Math.cos(a0) * 0.48, springY + Math.sin(a0) * 0.48, flZ],
        [Math.cos(aMid) * 0.58, springY + Math.sin(aMid) * 0.58, flZ],
        [Math.cos(a1) * 0.48, springY + Math.sin(a1) * 0.48, flZ],
      ],
      0.01,
      3
    );
  }

  // 5. Heavy Recessed Timber Double Doors with Forged Iron Strap Hinges & Ring Pulls
  const leafY0 = 0.095;
  const leafY1 = springY - 0.065;
  const leafW = innerHW - 0.018;
  const doorZ = -0.26;
  const doorD = 0.072;

  for (const s of [-1, 1]) {
    const lx = s * (leafW * 0.5 + 0.005);
    const xL = lx - (leafW - 0.008) * 0.5;
    const xR = lx + (leafW - 0.008) * 0.5;

    // Solid heavy oak leaf core
    b.addBox(xL, leafY0, doorZ - doorD * 0.5, xR, leafY1, doorZ + doorD * 0.5);

    // 4 heavy vertical chamfered timber planks per leaf (creating crisp vertical plank grooves)
    const plankCount = 4;
    const pW = (leafW - 0.02) / plankCount;
    for (let p = 0; p < plankCount; p++) {
      const px = xL + 0.006 + (p + 0.5) * pW;
      b.addBox(px - (pW - 0.01) * 0.5, leafY0 + 0.02, doorZ + doorD * 0.5, px + (pW - 0.01) * 0.5, leafY1 - 0.02, doorZ + doorD * 0.5 + 0.014);
    }

    // Heavy forged iron strap hinge bands (upper & lower) reaching across each leaf
    const outerX = s < 0 ? xL : xR;
    for (const hy of [0.42, 1.48]) {
      const strapEndX = outerX - s * (leafW * 0.72);
      const sx0 = Math.min(outerX, strapEndX);
      const sx1 = Math.max(outerX, strapEndX);
      b.addBox(sx0, hy - 0.026, doorZ + doorD * 0.5 + 0.012, sx1, hy + 0.026, doorZ + doorD * 0.5 + 0.026);
      // Spear tip diamond at strap end + pintle knuckle at outer jamb
      b.addBox(strapEndX - 0.026, hy - 0.034, doorZ + doorD * 0.5 + 0.012, strapEndX + 0.026, hy + 0.034, doorZ + doorD * 0.5 + 0.03);
      b.addCylinder(outerX, doorZ + doorD * 0.5 + 0.024, hy - 0.055, hy + 0.055, 0.016, 0.016, 5);
    }

    // Forged iron ring pull & rosette boss
    const rx = s * 0.11;
    addHorizontalCylinderZ(b, rx, 1.02, doorZ + doorD * 0.5 + 0.012, doorZ + doorD * 0.5 + 0.036, 0.042, 0.035, 6);
    addOvalRingZ(b, rx, 0.94, doorZ + doorD * 0.5 + 0.044, 0.056, 0.056, 0.009, 8, 3);
  }

  // Heavy center meeting post
  b.addBox(-0.021, leafY0, doorZ + doorD * 0.5, 0.021, leafY1, doorZ + doorD * 0.5 + 0.032);

  return b.build();
}

// ============================================================================
// 4. 1920s Art Deco Stepped Brass & Glass Doors (`door_hist_art_deco_brass`)
//    Bounds: 1.95 x 2.85 x 0.46 (embed 0.28, protrusion 0.18)
// ============================================================================

function generateArtDecoBrassDoor(): RawMeshData {
  const b = new MeshBuilder();
  // x: -0.975..+0.975, y: 0..2.85, z: -0.28..+0.18

  const openHW = 0.69;
  const transomY0 = 2.00;
  const transomY1 = 2.58;

  // 1. Stepped Deco threshold sill (y: 0..0.056)
  b.addBox(-0.975, 0.0, -0.28, 0.975, 0.036, 0.16);
  b.addBox(-0.78, 0.036, -0.26, 0.78, 0.056, 0.06);

  // 2. Stepped Telescoping Ziggurat Surround with Vertical Deco Flutes
  for (const s of [-1, 1]) {
    // Deep recessed reveal casing (z: -0.28..+0.02)
    b.addBox(s < 0 ? -0.82 : openHW, 0.036, -0.28, s < 0 ? -openHW : 0.82, transomY1 + 0.12, 0.02);

    // 3 stepped telescoping brass/stone ziggurat piers stepping outward
    // Step 1 (outermost, tallest, proudest: x ±0.88..±0.975, z: -0.02..+0.16)
    b.addBox(s < 0 ? -0.975 : 0.88, 0.036, -0.02, s < 0 ? -0.88 : 0.975, 2.74, 0.16);
    // Step 2 (middle, x ±0.785..±0.88, z: -0.02..+0.115)
    b.addBox(s < 0 ? -0.88 : 0.785, 0.036, -0.02, s < 0 ? -0.785 : 0.88, 2.66, 0.115);
    // Step 3 (inner chamfered surround, x ±0.69..±0.785, z: -0.02..+0.065)
    b.addBox(s < 0 ? -0.785 : 0.69, 0.036, -0.02, s < 0 ? -0.69 : 0.785, 2.58, 0.065);

    // Crisp vertical Art Deco reeded flutes along outer pier face
    for (let f = 0; f < 3; f++) {
      const fx = s * (0.90 + f * 0.027);
      b.addBox(fx - 0.008, 0.24, 0.16, fx + 0.008, 2.66, 0.178);
    }
    // Stepped Deco base plinth shoes
    b.addBeveledBox(s * 0.86, 0.14, 0.09, 0.23, 0.20, 0.18, 0.006);
  }

  // 3. Stepped Art Deco Ziggurat Header Lintel & Central Crown Crest (y: 2.58..2.85)
  b.addBox(-0.88, 2.58, -0.28, 0.88, 2.66, 0.115);
  b.addBox(-0.975, 2.66, -0.02, 0.975, 2.75, 0.16);
  // Central stepped ziggurat Deco crown crest rising to y = 2.85, z = +0.18
  b.addBox(-0.46, 2.64, 0.115, 0.46, 2.79, 0.175);
  b.addBox(-0.26, 2.66, 0.14, 0.26, 2.83, 0.18);
  b.addBox(-0.11, 2.68, 0.15, 0.11, 2.85, 0.18);
  // Flanking horizontal Deco speed-lines on header
  for (const hy of [2.685, 2.725]) {
    b.addBox(-0.94, hy - 0.008, 0.16, -0.48, hy + 0.008, 0.176);
    b.addBox(0.48, hy - 0.008, 0.16, 0.94, hy + 0.008, 0.176);
  }

  // 4. Geometric Sunburst Art Deco Transom Grille (y: 2.00..2.58)
  // Stepped transom bar
  b.addBox(-openHW, 1.96, -0.20, openHW, 2.03, -0.04);
  b.addBox(-openHW + 0.04, 1.975, -0.04, openHW - 0.04, 2.015, 0.025);
  // Recessed glass backing plane
  b.addBox(-openHW + 0.01, 2.03, -0.17, openHW - 0.01, transomY1 - 0.01, -0.155);

  const tz = -0.115;
  // Semi-octagonal stepped rising-sun hub at bottom-center of transom
  addArchRingZ(b, 0, 2.03, tz - 0.018, tz + 0.018, 0.01, 0.01, 0.14, 0.14, 0, Math.PI, 6);
  addArchRingZ(b, 0, 2.03, tz - 0.014, tz + 0.014, 0.17, 0.17, 0.20, 0.20, 0, Math.PI, 6);
  // 9 radiating brass sunburst rays extending to transom perimeter
  for (let i = 1; i <= 9; i++) {
    const a = (i / 10) * Math.PI;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const maxLenX = Math.abs(dx) > 1e-4 ? (openHW - 0.02) / Math.abs(dx) : 99;
    const maxLenY = dy > 1e-4 ? (transomY1 - 2.04) / dy : 99;
    const rayLen = Math.min(maxLenX, maxLenY);
    addStrut(
      b,
      [dx * 0.14, 2.03 + dy * 0.14, tz],
      [dx * rayLen, 2.03 + dy * rayLen, tz],
      0.011,
      4,
      false
    );
  }
  // Geometric chevron zigzag inner frame accent
  addPolyStrut(
    b,
    [
      [-openHW + 0.03, 2.06, tz + 0.008],
      [-0.42, 2.38, tz + 0.008],
      [-0.22, 2.28, tz + 0.008],
      [0.0, 2.53, tz + 0.008],
      [0.22, 2.28, tz + 0.008],
      [0.42, 2.38, tz + 0.008],
      [openHW - 0.03, 2.06, tz + 0.008],
    ],
    0.012,
    4
  );

  // 5. Double Brass-and-Glass Commercial Doors with Art Deco Bar Handles (y: 0.056..1.96)
  const leafY0 = 0.056;
  const leafY1 = 1.96;
  const leafW = openHW - 0.016;
  const doorZ = -0.145;
  const doorD = 0.054;

  for (const s of [-1, 1]) {
    const lx = s * (leafW * 0.5 + 0.005);
    const xL = lx - (leafW - 0.008) * 0.5;
    const xR = lx + (leafW - 0.008) * 0.5;
    const st = 0.092;

    // Brass perimeter stiles, top rail, deep bottom kick panel
    b.addBox(xL, leafY0, doorZ - doorD * 0.5, xL + st, leafY1, doorZ + doorD * 0.5);
    b.addBox(xR - st, leafY0, doorZ - doorD * 0.5, xR, leafY1, doorZ + doorD * 0.5);
    b.addBox(xL + st, leafY0, doorZ - doorD * 0.5, xR - st, 0.54, doorZ + doorD * 0.5);
    b.addBox(xL + st, leafY1 - 0.10, doorZ - doorD * 0.5, xR - st, leafY1, doorZ + doorD * 0.5);

    // Lower Deco stepped kickplate & geometric diamond relief
    b.addBox(xL + 0.015, leafY0 + 0.008, doorZ + doorD * 0.5, xR - 0.015, 0.21, doorZ + doorD * 0.5 + 0.012);
    addExtrudedProfileZ(
      b,
      doorZ + doorD * 0.5,
      doorZ + doorD * 0.5 + 0.018,
      [
        [lx, 0.26],
        [lx + 0.15, 0.375],
        [lx, 0.49],
        [lx - 0.15, 0.375],
      ],
      true
    );

    // Glazed upper aperture (y: 0.54..1.86)
    b.addBox(xL + st, 0.54, doorZ - 0.007, xR - st, leafY1 - 0.10, doorZ + 0.007);

    // Crisp Art Deco vertical brass fins & geometric chevron muntin bars over glass
    const mz = doorZ + 0.016;
    for (const dx of [-0.11, 0.11]) {
      b.addBox(lx + dx - 0.01, 0.54, mz - 0.008, lx + dx + 0.01, leafY1 - 0.10, mz + 0.008);
    }
    // Upper & lower Deco diamond accents
    for (const cy of [0.80, 1.60]) {
      addPolyStrut(
        b,
        [
          [lx - 0.11, cy, mz + 0.004],
          [lx, cy + 0.12, mz + 0.004],
          [lx + 0.11, cy, mz + 0.004],
          [lx, cy - 0.12, mz + 0.004],
          [lx - 0.11, cy, mz + 0.004],
        ],
        0.009,
        4
      );
    }

    // Iconic Art Deco Bar Handles (horizontal push bar + stacked vertical fluted grip)
    const hz = doorZ + doorD * 0.5 + 0.058;
    const hInnerX = s * 0.068;
    const hOuterX = s * (leafW - 0.12);
    // Horizontal cross push-bar spanning glass aperture
    addHorizontalCylinderX(
      b,
      Math.min(hInnerX, hOuterX),
      Math.max(hInnerX, hOuterX),
      1.04,
      hz,
      0.013,
      0.013,
      6
    );
    // Twin horizontal mounting standoffs
    addHorizontalCylinderZ(b, hOuterX, 1.04, doorZ + doorD * 0.5, hz, 0.012, 0.012, 6);
    addHorizontalCylinderZ(b, hInnerX, 1.24, doorZ + doorD * 0.5, hz, 0.012, 0.012, 6);
    addHorizontalCylinderZ(b, hInnerX, 0.84, doorZ + doorD * 0.5, hz, 0.012, 0.012, 6);
    // Vertical Deco stepped brass pull bar with stacked collar rings
    b.addBeveledBox(hInnerX, 1.04, hz, 0.028, 0.48, 0.026, 0.005);
    b.addBeveledBox(hInnerX, 1.04, doorZ + doorD * 0.5 + 0.008, 0.056, 0.50, 0.016, 0.004);
  }

  // Stepped center brass astragal bar
  b.addBox(-0.016, leafY0, doorZ + doorD * 0.5, 0.016, leafY1, doorZ + doorD * 0.5 + 0.022);

  return b.build();
}

// ============================================================================
// 5. Riveted Cast-Iron SoHo Loft Double Doors (`door_hist_service_iron`)
//    Bounds: 1.65 x 2.65 x 0.44 (embed 0.28, protrusion 0.16)
// ============================================================================

function generateServiceIronDoor(): RawMeshData {
  const b = new MeshBuilder();
  // x: -0.825..+0.825, y: 0..2.65, z: -0.28..+0.16

  const openHW = 0.65;
  const transomY0 = 2.02;
  const transomY1 = 2.44;

  // 1. Heavy ribbed cast-iron threshold sill (y: 0..0.06)
  b.addBox(-0.825, 0.0, -0.28, 0.825, 0.048, 0.14);
  for (let rz = -0.12; rz <= 0.11; rz += 0.046) {
    b.addBox(-openHW, 0.048, rz - 0.008, openHW, 0.058, rz + 0.008);
  }

  // 2. Heavy Bolted Cast-Iron Channel Jambs & Corner Wheel-Guard Shoes
  for (const s of [-1, 1]) {
    const jx0 = s < 0 ? -0.80 : openHW;
    const jx1 = s < 0 ? -openHW : 0.80;
    // Deep recessed iron frame channel
    b.addBox(jx0, 0.048, -0.28, jx1, transomY1, 0.08);
    // Proud outer cast-iron flange lip
    b.addBox(s < 0 ? -0.82 : 0.72, 0.048, 0.06, s < 0 ? -0.72 : 0.82, transomY1, 0.12);
    // Heavy cast-iron wheel-guard / base bumper shoe at bottom of jamb
    b.addBeveledBox(s * 0.745, 0.19, 0.08, 0.16, 0.28, 0.15, 0.015);
    // Vertical row of proud hex flange bolts on outer jamb
    for (let by = 0.52; by <= 2.30; by += 0.54) {
      addHorizontalCylinderZ(b, s * 0.77, by, 0.12, 0.138, 0.016, 0.014, 6);
    }
  }

  // 3. Heavy Cast-Iron Riveted I-Beam Lintel with Stiffeners & Bolts (y: 2.44..2.65)
  // Lintel web & deep top/bottom flanges reaching z=+0.16
  b.addBox(-0.825, 2.44, -0.28, 0.825, 2.65, 0.09);
  b.addBox(-0.825, 2.44, 0.09, 0.825, 2.485, 0.16);
  b.addBox(-0.825, 2.605, 0.09, 0.825, 2.65, 0.16);
  // 5 vertical I-beam stiffener plates + riveted bolt bosses across lintel web
  for (let i = 0; i < 5; i++) {
    const sx = -0.74 + (i / 4) * 1.48;
    b.addBox(sx - 0.016, 2.485, 0.09, sx + 0.016, 2.605, 0.152);
  }
  for (let i = 0; i < 4; i++) {
    const bx = -0.555 + i * 0.37;
    addHorizontalCylinderZ(b, bx - 0.06, 2.545, 0.09, 0.118, 0.017, 0.015, 5);
    addHorizontalCylinderZ(b, bx + 0.06, 2.545, 0.09, 0.118, 0.017, 0.015, 5);
  }

  // 4. Divided Industrial Steel Transom (y: 2.00..2.44)
  b.addBox(-openHW, 1.98, -0.22, openHW, 2.045, -0.04);
  b.addBox(-openHW, 1.995, -0.04, openHW, 2.03, 0.04);
  // Transom glass core
  b.addBox(-openHW + 0.015, 2.045, -0.185, openHW - 0.015, transomY1 - 0.015, -0.17);
  // 4 vertical steel muntin mullions + 1 horizontal bar (creating 10-pane factory grid)
  const trZ = -0.155;
  b.addBox(-openHW + 0.01, 2.23, trZ - 0.015, openHW - 0.01, 2.255, trZ + 0.015);
  for (let i = 1; i <= 4; i++) {
    const mx = -openHW + (i / 5) * (openHW * 2);
    b.addBox(mx - 0.012, 2.045, trZ - 0.015, mx + 0.012, transomY1 - 0.01, trZ + 0.015);
  }

  // 5. Riveted Iron-Studded SoHo Loft Double Doors with Heavy Strap Hinges (y: 0.058..1.98)
  const leafY0 = 0.058;
  const leafY1 = 1.98;
  const leafW = openHW - 0.012;
  const doorZ = -0.165;
  const doorD = 0.056;

  for (const s of [-1, 1]) {
    const lx = s * (leafW * 0.5 + 0.004);
    const xL = lx - (leafW - 0.006) * 0.5;
    const xR = lx + (leafW - 0.006) * 0.5;
    const frontZ = doorZ + doorD * 0.5;

    // Solid iron plate door core
    b.addBox(xL, leafY0, doorZ - doorD * 0.5, xR, leafY1, frontZ);

    // Raised riveted angle-iron perimeter frame & cross-rails
    const bnd = 0.072;
    b.addBox(xL, leafY0, frontZ, xL + bnd, leafY1, frontZ + 0.016);
    b.addBox(xR - bnd, leafY0, frontZ, xR, leafY1, frontZ + 0.016);
    b.addBox(xL + bnd, leafY0, frontZ, xR - bnd, leafY0 + 0.14, frontZ + 0.016);
    b.addBox(xL + bnd, 0.96, frontZ, xR - bnd, 1.08, frontZ + 0.016);
    b.addBox(xL + bnd, leafY1 - 0.10, frontZ, xR - bnd, leafY1, frontZ + 0.016);

    // Lower steel recessed panel diagonal X-brace straps
    addStrut(b, [xL + bnd, leafY0 + 0.14, frontZ + 0.008], [xR - bnd, 0.96, frontZ + 0.008], 0.016, 4, false);
    addStrut(b, [xR - bnd, leafY0 + 0.14, frontZ + 0.008], [xL + bnd, 0.96, frontZ + 0.008], 0.016, 4, false);

    // Rows of crisp forged iron studs/rivets along vertical stiles & mid-rail
    for (const ry of [0.16, 0.62, 1.02, 1.48, 1.88]) {
      b.addBox(xL + 0.026, ry - 0.012, frontZ + 0.016, xL + 0.050, ry + 0.012, frontZ + 0.028);
      b.addBox(xR - 0.050, ry - 0.012, frontZ + 0.016, xR - 0.026, ry + 0.012, frontZ + 0.028);
    }
    for (const rx of [lx - 0.11, lx + 0.11]) {
      b.addBox(rx - 0.012, 1.008, frontZ + 0.016, rx + 0.012, 1.032, frontZ + 0.028);
      b.addBox(rx - 0.012, 0.11, frontZ + 0.016, rx + 0.012, 0.134, frontZ + 0.028);
    }

    // 2 heavy forged strap hinges per leaf (upper & lower) with cylindrical pintles
    const outerX = s < 0 ? xL : xR;
    for (const hy of [0.36, 1.66]) {
      const endX = outerX - s * (leafW * 0.68);
      const sx0 = Math.min(outerX, endX);
      const sx1 = Math.max(outerX, endX);
      b.addBox(sx0, hy - 0.032, frontZ + 0.016, sx1, hy + 0.032, frontZ + 0.032);
      // Tapered hinge finial + vertical pintle cylinder at jamb
      b.addBox(endX - 0.025, hy - 0.034, frontZ + 0.016, endX + 0.025, hy + 0.034, frontZ + 0.034);
      b.addCylinder(outerX, frontZ + 0.028, hy - 0.06, hy + 0.06, 0.018, 0.018, 5);
    }

    // Industrial iron D-pull handle
    const hx = s * 0.09;
    b.addBox(hx - 0.018, 0.90, frontZ + 0.016, hx + 0.018, 1.16, frontZ + 0.026);
    addPolyStrut(
      b,
      [
        [hx, 0.93, frontZ + 0.024],
        [hx, 0.93, frontZ + 0.072],
        [hx, 1.13, frontZ + 0.072],
        [hx, 1.13, frontZ + 0.024],
      ],
      0.011,
      4
    );
  }

  // Heavy center security astragal bar with padlock hasp plate
  b.addBox(-0.022, leafY0, doorZ + doorD * 0.5, 0.022, leafY1, doorZ + doorD * 0.5 + 0.026);
  b.addBox(-0.07, 0.99, doorZ + doorD * 0.5 + 0.024, 0.07, 1.052, doorZ + doorD * 0.5 + 0.048);

  return b.build();
}

// ============================================================================
// 6. Classic Striped Shopfront Canvas Awning (`awning_hist_striped_canvas`)
//    Bounds: 2.70 x 0.95 x 1.35 (embed 0.04, protrusion 1.35)
// ============================================================================

function generateStripedCanvasAwning(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.35..+1.35, y: 0..0.95, z: -0.04..+1.35

  const halfW = 1.35;
  const wallTopY = 0.95;
  const slopeBackY = 0.91;
  const slopeBackZ = 0.04;
  const slopeFrontY = 0.25;
  const slopeFrontZ = 1.32;

  // 1. Wall mounting ledger box & cast-iron mounting cleats (y: 0.85..0.95, z: -0.04..+0.06)
  b.addBox(-halfW, 0.86, -0.04, halfW, wallTopY, 0.06);
  for (const cx of [-1.22, -0.45, 0.45, 1.22]) {
    b.addBox(cx - 0.032, 0.83, -0.04, cx + 0.032, 0.95, 0.078);
  }

  // 2. Faceted Striped Sloped Canvas Canopy (12 alternating raised/recessed ribs along X)
  const stripeCount = 12;
  const stripeW = (halfW * 2) / stripeCount;
  const sagSteps = 4;
  for (let i = 0; i < stripeCount; i++) {
    const x0 = -halfW + i * stripeW;
    const x1 = x0 + stripeW;
    // Alternate slight proud/recessed step so stripes read crisply in light & shadow
    const ribLift = i % 2 === 0 ? 0.014 : 0.0;
    const prof: Vec2[] = [];
    // Top fabric surface from wall to front with gentle catenary fabric sag
    for (let s = 0; s <= sagSteps; s++) {
      const t = s / sagSteps;
      const z = slopeBackZ + t * (slopeFrontZ - slopeBackZ);
      const sag = Math.sin(t * Math.PI) * 0.028;
      const y = slopeBackY + t * (slopeFrontY - slopeBackY) - sag + ribLift;
      prof.push([y, z]);
    }
    // Bottom fabric surface returning to wall
    for (let s = sagSteps; s >= 0; s--) {
      const t = s / sagSteps;
      const z = slopeBackZ + t * (slopeFrontZ - slopeBackZ);
      const sag = Math.sin(t * Math.PI) * 0.028;
      const y = slopeBackY + t * (slopeFrontY - slopeBackY) - sag - 0.018;
      prof.push([y, z]);
    }
    addExtrudedProfileX(b, x0 + 0.002, x1 - 0.002, prof, true);

    // Crisp stitched seam rib between adjacent fabric stripes
    if (i > 0) {
      addStrut(
        b,
        [x0, slopeBackY + 0.008, slopeBackZ],
        [x0, slopeFrontY + 0.008, slopeFrontZ],
        0.008,
        4,
        false
      );
    }
  }

  // 3. Scalloped Hanging Front Valance Fringe (12 rounded lobes, y: 0.06..0.25, z: 1.31..1.35)
  for (let i = 0; i < stripeCount; i++) {
    const x0 = -halfW + i * stripeW;
    const x1 = x0 + stripeW;
    const xc = (x0 + x1) * 0.5;
    const zBack = i % 2 === 0 ? 1.316 : 1.310;
    const zFront = i % 2 === 0 ? 1.346 : 1.336;
    const hw = stripeW * 0.49;
    // Scalloped arch bottom profile in XY
    const valProfile: Vec2[] = [
      [xc - hw, 0.255],
      [xc - hw, 0.135],
      [xc - hw * 0.72, 0.088],
      [xc - hw * 0.30, 0.064],
      [xc + hw * 0.30, 0.064],
      [xc + hw * 0.72, 0.088],
      [xc + hw, 0.135],
      [xc + hw, 0.255],
    ];
    addExtrudedProfileZ(b, zBack, zFront, valProfile, true);
  }

  // 4. Triangular Side Curtains Closing Left & Right Ends (x = ±1.335) with Scalloped Bottom
  const sideCurtainYZ: Vec2[] = [
    [slopeBackY, slopeBackZ],
    [slopeFrontY, slopeFrontZ],
    [0.095, slopeFrontZ],
    [0.075, 1.08],
    [0.11, 0.86],
    [0.075, 0.64],
    [0.11, 0.42],
    [0.08, 0.18],
    [0.14, slopeBackZ],
  ];
  for (const s of [-1, 1]) {
    const sx0 = s < 0 ? -halfW : halfW - 0.022;
    const sx1 = s < 0 ? -halfW + 0.022 : halfW;
    addExtrudedProfileX(b, sx0, sx1, sideCurtainYZ, true);
  }

  // 5. Exposed Wrought-Iron Front Crossbar, Spear Finials & Diagonal Spear Support Arms
  addHorizontalCylinderX(b, -halfW, halfW, slopeFrontY - 0.015, slopeFrontZ - 0.02, 0.018, 0.018, 8);
  // Central underside iron rafter bar
  addStrut(b, [0, slopeBackY - 0.03, slopeBackZ], [0, slopeFrontY - 0.02, slopeFrontZ - 0.02], 0.012, 5, true);

  for (const s of [-1, 1]) {
    const ax = s * (halfW - 0.06);
    // Wall pivot shoe mounted at y = 0..0.14 (grounding the awning origin cleanly at y = 0)
    b.addBeveledBox(ax, 0.07, 0.01, 0.07, 0.14, 0.10, 0.008);
    // Horizontal side awning frame bar
    addStrut(b, [ax, 0.235, 0.04], [ax, slopeFrontY - 0.015, slopeFrontZ - 0.02], 0.015, 6, true);
    // Diagonal wrought-iron spear brace from lower wall pivot up to mid-front arm
    addStrut(b, [ax, 0.05, 0.04], [ax, 0.235, 1.14], 0.014, 6, true);
    // Decorative spear finial extending slightly beyond the front iron bar
    addHorizontalCylinderZ(b, ax, slopeFrontY - 0.015, slopeFrontZ - 0.02, slopeFrontZ + 0.03, 0.02, 0.005, 6);
  }

  return b.build();
}

// ============================================================================
// 7. Beaux-Arts Cast-Iron & Ribbed-Glass Canopy (`awning_hist_glass_marquee`)
//    Bounds: 2.60 x 0.85 x 1.65 (embed 0.05, protrusion 1.65)
// ============================================================================

function generateGlassMarquee(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.30..+1.30, y: 0..0.85, z: -0.05..+1.65

  const halfW = 1.30;

  // 1. Cast-Iron Wall Ledger Beam & Lower Wall Bracket Consoles
  b.addBox(-halfW, 0.14, -0.05, halfW, 0.34, 0.06);
  for (const s of [-1, 1]) {
    const bx = s * (halfW - 0.08);
    b.addBox(bx - 0.055, 0.0, -0.04, bx + 0.055, 0.16, 0.10);
    addScrolledCorbelX(b, bx, 0.036, 0.01, 0.16, 0.02, 0.24, 0.07, 6);
  }

  // 2. Ornate Molded Cast-Iron Perimeter Fascia Frame (front & left/right sides)
  // Front fascia beam (y: 0.08..0.25, z: 1.54..1.65)
  b.addBox(-halfW, 0.10, 1.54, halfW, 0.24, 1.62);
  b.addBox(-halfW, 0.232, 1.52, halfW, 0.264, 1.65);
  b.addBox(-halfW, 0.078, 1.525, halfW, 0.106, 1.645);
  // Recessed decorative frieze panels along front fascia
  for (let i = 0; i < 4; i++) {
    const px = -0.94 + i * 0.626;
    b.addBox(px - 0.24, 0.13, 1.615, px + 0.24, 0.21, 1.638);
  }

  // Side fascia beams (x: ±1.22..±1.30, sloped slightly from y=0.28 at wall to y=0.24 at front)
  const sideFasciaYZ: Vec2[] = [
    [0.31, 0.04],
    [0.25, 1.56],
    [0.09, 1.56],
    [0.14, 0.04],
  ];
  for (const s of [-1, 1]) {
    const sx0 = s < 0 ? -halfW : halfW - 0.08;
    const sx1 = s < 0 ? -halfW + 0.08 : halfW;
    addExtrudedProfileX(b, sx0, sx1, sideFasciaYZ, true);

    // Side molded cornice lip + corner teardrop hanging finial at front corner (down to y = 0)
    const cx = s * (halfW - 0.05);
    b.addBox(cx - 0.05, 0.07, 1.53, cx + 0.05, 0.275, 1.64);
    b.addLathe(
      cx,
      1.585,
      [
        [0.0, 0.0],
        [0.022, 0.028],
        [0.012, 0.055],
        [0.03, 0.085],
        [0.0, 0.098],
      ],
      6,
      false
    );
  }

  // 3. Ribbed-Glass Sloped Skylight Roof & Cast-Iron T-Bar Glazing Rafters
  const paneCount = 6;
  const innerSpan = (halfW - 0.08) * 2;
  const paneW = innerSpan / paneCount;
  // Glazing roof profile (sloping from y=0.33 at z=0.05 down to y=0.22 at z=1.55)
  const glassProfileYZ: Vec2[] = [
    [0.325, 0.05],
    [0.215, 1.55],
    [0.195, 1.55],
    [0.305, 0.05],
  ];
  const rafterProfileYZ: Vec2[] = [
    [0.345, 0.04],
    [0.235, 1.56],
    [0.175, 1.56],
    [0.285, 0.04],
  ];
  for (let i = 0; i < paneCount; i++) {
    const x0 = -(halfW - 0.08) + i * paneW;
    const x1 = x0 + paneW;
    // Ribbed glass pane (split into 2 subtle facets per pane for crisp ribbed glass shimmer)
    const xm = (x0 + x1) * 0.5;
    addExtrudedProfileX(b, x0 + 0.018, xm - 0.004, glassProfileYZ, true);
    addExtrudedProfileX(b, xm + 0.004, x1 - 0.018, glassProfileYZ, true);
    // Cast-iron T-bar glazing rafter
    if (i > 0) {
      addExtrudedProfileX(b, x0 - 0.018, x0 + 0.018, rafterProfileYZ, true);
    }
  }
  // Underside transverse tie purlin at mid-depth
  b.addBox(-(halfW - 0.08), 0.21, 0.78, halfW - 0.08, 0.255, 0.83);

  // 4. Ornate Beaux-Arts Cast-Iron Cresting Filigree along Front Eave (y: 0.26..0.41)
  b.addBox(-halfW + 0.04, 0.345, 1.57, halfW - 0.04, 0.365, 1.60);
  // Alternating scrollwork rings & spear finials across front cresting
  for (let i = 0; i < 6; i++) {
    const cx = -1.04 + (i / 5) * 2.08;
    addOvalRingZ(b, cx, 0.305, 1.585, 0.055, 0.042, 0.008, 6, 3);
    b.addCylinder(cx, 1.585, 0.355, 0.405, 0.012, 0.002, 4);
  }
  // Central ornate arched Beaux-Arts crest plaque
  addArchRingZ(b, 0, 0.27, 1.565, 1.61, 0.01, 0.01, 0.24, 0.16, 0, Math.PI, 8);
  addOvalRingZ(b, 0, 0.34, 1.615, 0.075, 0.055, 0.01, 6, 3);

  // 5. Twin Wall Suspension Rosettes & Diagonal Forged Tension Tie-Rods with Turnbuckles
  for (const s of [-1, 1]) {
    const rx = s * 1.12;
    const wallY = 0.76;
    // Ornate layered wall medallion rosette (y: 0.67..0.85, z: -0.05..+0.07)
    addHorizontalCylinderZ(b, rx, wallY, -0.05, 0.035, 0.09, 0.082, 10);
    addHorizontalCylinderZ(b, rx, wallY, 0.035, 0.065, 0.055, 0.042, 8);
    // Forged wall anchor clevis eye
    b.addBox(rx - 0.022, wallY - 0.03, 0.055, rx + 0.022, wallY + 0.03, 0.115);

    // Front deck clevis lug on canopy frame
    const pStart: Vec3 = [rx, wallY, 0.095];
    const pEnd: Vec3 = [rx, 0.255, 1.44];
    b.addBox(rx - 0.025, 0.23, 1.40, rx + 0.025, 0.285, 1.48);

    // Main diagonal forged tension tie-rod
    addStrut(b, pStart, pEnd, 0.014, 6, true);

    // Sculpted central turnbuckle sleeve & locking collar rings along tie-rod
    const lerpPt = (t: number): Vec3 => [
      pStart[0] + (pEnd[0] - pStart[0]) * t,
      pStart[1] + (pEnd[1] - pStart[1]) * t,
      pStart[2] + (pEnd[2] - pStart[2]) * t,
    ];
    addStrut(b, lerpPt(0.41), lerpPt(0.59), 0.026, 6, true);
    addStrut(b, lerpPt(0.38), lerpPt(0.41), 0.021, 6, true);
    addStrut(b, lerpPt(0.59), lerpPt(0.62), 0.021, 6, true);
  }

  return b.build();
}

// ============================================================================
// 8. Grand 1920s Theater / Hotel Marquee (`awning_hist_theater_marquee`)
//    Bounds: 3.20 x 0.92 x 1.85 (embed 0.06, protrusion 1.85)
// ============================================================================

function generateTheaterMarquee(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.60..+1.60, y: 0..0.92, z: -0.06..+1.85

  const halfW = 1.60;
  const frontZ = 1.85;

  // 1. Structural Steel Wall Anchor Ledger Plate (z: -0.06..+0.05, y: 0.05..0.58)
  b.addBox(-halfW + 0.04, 0.05, -0.06, halfW - 0.04, 0.58, 0.05);

  // 2. Cantilevered Marquee Structural Body & Waterproof Top Deck (y: 0.06..0.56)
  // Core perimeter walls leaving recessed soffit below y = 0.09
  b.addBox(-halfW + 0.06, 0.09, 0.04, halfW - 0.06, 0.53, frontZ - 0.08);
  // Sloped top deck parapet roof slab
  b.addBox(-halfW + 0.04, 0.51, 0.02, halfW - 0.04, 0.56, frontZ - 0.04);

  // 3. Stepped Illuminated Fascia Signboards (Front + Left/Right Sides, y: 0.08..0.52)
  // Front stepped signboard frame (protruding proud to z = 1.85)
  b.addBox(-halfW + 0.012, 0.08, frontZ - 0.12, halfW - 0.012, 0.52, frontZ - 0.04);
  // Upper & lower protruding light-channel molding rails (front + sides)
  b.addBeveledBox(0, 0.525, frontZ * 0.5 + 0.01, halfW * 2, 0.045, frontZ - 0.02, 0.008);
  b.addBeveledBox(0, 0.075, frontZ * 0.5 + 0.01, halfW * 2, 0.042, frontZ - 0.02, 0.008);

  // Recessed illuminated marquee sign box + 3 crisp horizontal letter-track rails on front face
  b.addBox(-1.46, 0.12, frontZ - 0.04, 1.46, 0.48, frontZ - 0.015);
  for (const ty of [0.19, 0.30, 0.41]) {
    b.addBox(-1.44, ty - 0.008, frontZ - 0.015, 1.44, ty + 0.008, frontZ);
  }
  // Vertical Art Deco corner & bay pilasters framing the signboard
  for (const px of [-1.54, -0.82, 0.82, 1.54]) {
    b.addBox(px - 0.055, 0.07, frontZ - 0.08, px + 0.055, 0.53, frontZ);
  }

  // Side illuminated signboard panels & horizontal letter tracks (x = ±1.60)
  for (const s of [-1, 1]) {
    const sx = s * (halfW - 0.012);
    const x0 = s < 0 ? sx : sx - 0.05;
    const x1 = s < 0 ? sx + 0.05 : sx;
    b.addBox(x0, 0.10, 0.06, x1, 0.50, frontZ - 0.10);
    // Raised side letter tracks reaching exactly ±halfW
    const tx0 = s < 0 ? -halfW : sx;
    const tx1 = s < 0 ? sx : halfW;
    for (const ty of [0.20, 0.30, 0.40]) {
      b.addBox(tx0, ty - 0.008, 0.18, tx1, ty + 0.008, frontZ - 0.20);
    }
  }

  // 4. Dentil Cornice Cresting & Stepped Central Art Deco Marquee Crown (y: 0.54..0.78)
  // Front dentil blocks under crown cornice
  const dentilN = 15;
  for (let i = 0; i < dentilN; i++) {
    const dx = -1.48 + (i / (dentilN - 1)) * 2.96;
    b.addBox(dx - 0.04, 0.548, frontZ - 0.08, dx + 0.04, 0.595, frontZ - 0.015);
  }
  // Stepped Art Deco central crest pediment at front center
  b.addBox(-0.62, 0.55, frontZ - 0.12, 0.62, 0.67, frontZ - 0.03);
  b.addBox(-0.36, 0.67, frontZ - 0.11, 0.36, 0.74, frontZ - 0.03);
  b.addBox(-0.14, 0.74, frontZ - 0.10, 0.14, 0.79, frontZ - 0.03);
  // Corner Deco stepped pinnacle finials
  for (const s of [-1, 1]) {
    b.addBox(s * 1.54 - 0.055, 0.545, frontZ - 0.10, s * 1.54 + 0.055, 0.675, frontZ);
  }

  // 5. Coffered Soffit Underside with Marquee Bulb Sockets (y: 0.0..0.09)
  // Perimeter & interior coffer beams creating a crisp 3 x 2 recessed coffer grid
  for (const bx of [-0.52, 0.52]) {
    b.addBox(bx - 0.045, 0.035, 0.05, bx + 0.045, 0.095, frontZ - 0.08);
  }
  b.addBox(-halfW + 0.06, 0.035, 0.90, halfW - 0.06, 0.095, 0.98);
  // Perimeter soffit skirt framing
  b.addBox(-halfW + 0.02, 0.03, frontZ - 0.12, halfW - 0.02, 0.09, frontZ - 0.03);
  for (const s of [-1, 1]) {
    b.addBox(s < 0 ? -halfW + 0.02 : halfW - 0.12, 0.03, 0.04, s < 0 ? -halfW + 0.12 : halfW - 0.02, 0.09, frontZ - 0.08);
  }

  // Sculpted marquee bulb sockets (short brass collars + rounded bulbs hanging down to y = 0)
  // Perimeter bulb row along front edge (9 bulbs)
  for (let i = 0; i < 9; i++) {
    const bx = -1.36 + (i / 8) * 2.72;
    b.addCylinder(bx, frontZ - 0.075, 0.0, 0.035, 0.018, 0.022, 5);
  }
  // 6 central coffer rosette lights (one in each of the 3 x 2 recessed coffers)
  for (const cx of [-1.04, 0.0, 1.04]) {
    for (const cz of [0.48, 1.36]) {
      b.addCylinder(cx, cz, 0.05, 0.095, 0.055, 0.068, 6);
      b.addCylinder(cx, cz, 0.015, 0.05, 0.026, 0.034, 5);
    }
  }

  // 6. Heavy Forged Suspension Tie Chains (wall anchor plates y = 0.84 down to marquee deck z = 1.48)
  for (const s of [-1, 1]) {
    const cx = s * 1.24;
    // Ornate wall anchor bracket plate (y: 0.74..0.92, z: -0.06..+0.06)
    b.addBox(cx - 0.09, 0.74, -0.06, cx + 0.09, 0.92, 0.06);
    addHorizontalCylinderZ(b, cx, 0.83, 0.05, 0.11, 0.038, 0.032, 7);
    // Deck clevis lug
    b.addBox(cx - 0.05, 0.545, 1.42, cx + 0.05, 0.635, 1.54);

    const p0: Vec3 = [cx, 0.83, 0.10];
    const p1: Vec3 = [cx, 0.60, 1.48];
    // Core chain bar + 5 alternating sculpted heavy oval chain link blocks along the span
    addStrut(b, p0, p1, 0.015, 5, true);
    const links = 5;
    for (let k = 0; k < links; k++) {
      const t0 = (k + 0.15) / links;
      const t1 = (k + 0.85) / links;
      const lp0: Vec3 = [
        p0[0] + (p1[0] - p0[0]) * t0,
        p0[1] + (p1[1] - p0[1]) * t0,
        p0[2] + (p1[2] - p0[2]) * t0,
      ];
      const lp1: Vec3 = [
        p0[0] + (p1[0] - p0[0]) * t1,
        p0[1] + (p1[1] - p0[1]) * t1,
        p0[2] + (p1[2] - p0[2]) * t1,
      ];
      const rad = k % 2 === 0 ? 0.029 : 0.023;
      addStrut(b, lp0, lp1, rad, 5, true);
    }
  }

  return b.build();
}

// ============================================================================
// 9. Arched Standing-Seam Copper Entrance Hood (`awning_hist_copper_hood`)
//    Bounds: 2.30 x 0.95 x 1.15 (embed 0.04, protrusion 1.15)
// ============================================================================

function generateCopperHood(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.15..+1.15, y: 0..0.95, z: -0.04..+1.15

  const halfW = 1.15;
  const frontZ = 1.15;
  const eaveY = 0.50;
  const archSpanX = 1.105;
  const archRiseY = 0.422; // crown at y = 0.922 (+ standing seam = 0.948)

  // 1. Copper Wall Flashing Ledger Strip (z: -0.04..+0.04)
  addArchRingZ(b, 0, eaveY, -0.04, 0.04, 0.01, 0.01, archSpanX + 0.03, archRiseY + 0.02, 0, Math.PI, 12);
  b.addBox(-halfW, eaveY - 0.04, -0.04, halfW, eaveY + 0.04, 0.05);

  // 2. Barrel-Arched Patinated Copper Hood Shell (z: 0.02..1.14)
  // Thick curved copper barrel roof shell (outer arch + recessed arched soffit intrados)
  addArchRingZ(b, 0, eaveY, 0.02, frontZ - 0.03, archSpanX - 0.075, archRiseY - 0.06, archSpanX, archRiseY, 0, Math.PI, 14);
  // Projecting molded arched front fascia & drip crown rim (z: 1.09..1.15)
  addArchRingZ(b, 0, eaveY, frontZ - 0.06, frontZ, archSpanX - 0.085, archRiseY - 0.07, archSpanX + 0.035, archRiseY + 0.02, 0, Math.PI, 14);
  // Recessed inner coffered soffit rib bands along the barrel underside
  for (const rz of [0.36, 0.74]) {
    addArchRingZ(b, 0, eaveY, rz - 0.022, rz + 0.022, archSpanX - 0.095, archRiseY - 0.08, archSpanX - 0.072, archRiseY - 0.055, 0.06, Math.PI - 0.06, 10);
  }

  // 3. 9 Crisp Longitudinal Standing-Seam Copper Roof Ribs running from wall to front edge
  const seamCount = 9;
  for (let i = 0; i < seamCount; i++) {
    const a = 0.14 + (i / (seamCount - 1)) * (Math.PI - 0.28);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const baseX = ca * archSpanX;
    const baseY = eaveY + sa * archRiseY;
    // Outward normal approximation for standing seam fin
    const nx = ca / archSpanX;
    const ny = sa / archRiseY;
    const nLen = Math.hypot(nx, ny) || 1;
    const ux = nx / nLen;
    const uy = ny / nLen;
    const tx = -uy;
    const ty = ux;
    const finW = 0.011;
    const finH = 0.026;

    const seamPoly: Vec2[] = [
      [baseX - tx * finW, baseY - ty * finW],
      [baseX + tx * finW, baseY + ty * finW],
      [baseX + tx * finW + ux * finH, baseY + ty * finW + uy * finH],
      [baseX - tx * finW + ux * finH, baseY - ty * finW + uy * finH],
    ];
    addExtrudedProfileZ(b, 0.01, frontZ - 0.01, seamPoly, true);
  }

  // 4. Molded Horizontal Side Eaves & Copper Drip Gutters (x: ±1.00..±1.15, y: 0.45..0.54)
  for (const s of [-1, 1]) {
    const ex = s * 1.075;
    b.addBeveledBox(ex, eaveY, frontZ * 0.5, 0.15, 0.085, frontZ, 0.008);
    // Half-round beaded copper drip eave lip on outer edge
    addHorizontalCylinderZ(b, s * (halfW - 0.02), eaveY - 0.02, 0.02, frontZ, 0.02, 0.02, 6);
  }

  // 5. Twin Ornate Scrolled Wrought-Iron Wall Support Brackets (x = ±1.04, y: 0..0.46, z: -0.04..+1.06)
  for (const s of [-1, 1]) {
    const bx = s * 1.04;
    // Vertical iron wall backplate with top & bottom mounting bolt heads (grounds y = 0)
    b.addBeveledBox(bx, 0.23, -0.005, 0.062, 0.46, 0.07, 0.006);
    addHorizontalCylinderZ(b, bx, 0.045, 0.025, 0.048, 0.015, 0.013, 6);
    addHorizontalCylinderZ(b, bx, 0.415, 0.025, 0.048, 0.015, 0.013, 6);

    // Top horizontal wrought-iron support arm under eave
    b.addBox(bx - 0.02, 0.43, 0.02, bx + 0.02, 0.465, 1.06);

    // Sweeping main diagonal S-curve wrought-iron brace (from wall y=0.05 out to eave z=1.00)
    const sPts: Vec3[] = [];
    const sSteps = 8;
    for (let i = 0; i <= sSteps; i++) {
      const t = i / sSteps;
      const z = 0.03 + t * 0.97;
      const smooth = t * t * (3 - 2 * t);
      const y = 0.05 + smooth * 0.39 - Math.sin(t * Math.PI * 2) * 0.025;
      sPts.push([bx, y, z]);
    }
    addPolyStrut(b, sPts, 0.014, 5);

    // Nested upper C-scroll volute curl nestled between wall, arm, and brace
    const cScroll1: Vec3[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = -0.3 + (i / 8) * Math.PI * 1.7;
      const r = 0.115 * (1 - (i / 8) * 0.45);
      cScroll1.push([bx, 0.315 + Math.sin(a) * r, 0.20 + Math.cos(a) * r]);
    }
    addPolyStrut(b, cScroll1, 0.010, 4);

    // Second outer C-scroll volute curl toward the front tip
    const cScroll2: Vec3[] = [];
    for (let i = 0; i <= 7; i++) {
      const a = 0.4 + (i / 7) * Math.PI * 1.65;
      const r = 0.078 * (1 - (i / 7) * 0.42);
      cScroll2.push([bx, 0.365 + Math.sin(a) * r, 0.56 + Math.cos(a) * r]);
    }
    addPolyStrut(b, cScroll2, 0.009, 4);

    // Front decorative curled eave tip scroll
    addHorizontalCylinderX(b, bx - 0.022, bx + 0.022, 0.435, 1.055, 0.022, 0.022, 6);
  }

  return b.build();
}

// ============================================================================
// 10. Vintage Commercial Retractable Roller-Box Awning (`awning_hist_retractable_box`)
//     Bounds: 2.75 x 0.72 x 1.25 (embed 0.04, protrusion 1.25)
// ============================================================================

function generateRetractableBoxAwning(): RawMeshData {
  const b = new MeshBuilder();
  // x: -1.375..+1.375, y: 0..0.72, z: -0.04..+1.25

  const halfW = 1.375;

  // 1. Vintage Cast-Iron / Riveted Sheet-Metal Roller-Hood Housing (y: 0.46..0.72, z: -0.04..+0.25)
  // Back wall mounting flange
  b.addBox(-halfW, 0.44, -0.04, halfW, 0.72, 0.035);
  // Curved sheet-metal protective hood profile extruded across width
  const hoodProfileYZ: Vec2[] = [
    [0.72, 0.02],
    [0.72, 0.14],
    [0.695, 0.205],
    [0.64, 0.245],
    [0.545, 0.255],
    [0.515, 0.245],
    [0.535, 0.22],
    [0.625, 0.215],
    [0.67, 0.18],
    [0.69, 0.125],
    [0.69, 0.02],
  ];
  addExtrudedProfileX(b, -halfW + 0.045, halfW - 0.045, hoodProfileYZ, true);

  // Heavy decorative cast-iron end-caps on left & right of roller hood
  const endCapYZ: Vec2[] = [
    [0.45, 0.0],
    [0.72, 0.0],
    [0.72, 0.145],
    [0.695, 0.215],
    [0.635, 0.258],
    [0.52, 0.258],
    [0.45, 0.18],
  ];
  addExtrudedProfileX(b, -halfW, -halfW + 0.048, endCapYZ, true);
  addExtrudedProfileX(b, halfW - 0.068, halfW - 0.02, endCapYZ, true);
  // Exposed fabric roller cylinder visible inside underside of hood
  addHorizontalCylinderX(b, -halfW + 0.045, halfW - 0.065, 0.565, 0.135, 0.068, 0.068, 10);
  // External cast-iron worm-drive gear crank hub on right end cap (within x <= halfW)
  addHorizontalCylinderX(b, halfW - 0.025, halfW, 0.565, 0.135, 0.042, 0.036, 8);
  b.addCylinder(halfW - 0.012, 0.135, 0.43, 0.53, 0.012, 0.012, 6);

  // 2. Extended Sloped Ribbed Awning Fabric (10 crisp faceted panels, z: 0.17..1.215)
  const backY = 0.545;
  const backZ = 0.17;
  const fY = 0.195;
  const fZ = 1.212;
  const ribs = 10;
  const spanX = (halfW - 0.055) * 2;
  const ribW = spanX / ribs;
  for (let i = 0; i < ribs; i++) {
    const x0 = -(halfW - 0.055) + i * ribW;
    const x1 = x0 + ribW;
    const lift = i % 2 === 0 ? 0.011 : 0.0;
    const fabricYZ: Vec2[] = [
      [backY + lift, backZ],
      [(backY + fY) * 0.5 - 0.016 + lift, (backZ + fZ) * 0.5],
      [fY + lift, fZ],
      [fY - 0.018, fZ],
      [(backY + fY) * 0.5 - 0.034, (backZ + fZ) * 0.5],
      [backY - 0.018, backZ],
    ];
    addExtrudedProfileX(b, x0 + 0.002, x1 - 0.002, fabricYZ, true);
  }

  // 3. Heavy Front Drop Valance Bar & Hanging Commercial Valance Skirt (y: 0..0.21, z: 1.21..1.25)
  // Extruded front lead rail bar + turned end caps
  b.addBeveledBox(0, fY - 0.01, fZ + 0.01, halfW * 1.98, 0.048, 0.055, 0.007);
  addHorizontalCylinderX(b, -halfW, halfW, fY - 0.012, fZ - 0.005, 0.022, 0.022, 8);
  // Straight commercial notched valance skirt hanging from front rail down to y = 0
  for (let i = 0; i < ribs; i++) {
    const x0 = -(halfW - 0.055) + i * ribW;
    const x1 = x0 + ribW;
    const zBack = i % 2 === 0 ? 1.222 : 1.216;
    const zFront = i % 2 === 0 ? 1.248 : 1.240;
    const notch = 0.018;
    const skirtXY: Vec2[] = [
      [x0 + 0.003, fY - 0.028],
      [x0 + 0.003, notch],
      [x0 + ribW * 0.14, 0.0],
      [x1 - ribW * 0.14, 0.0],
      [x1 - 0.003, notch],
      [x1 - 0.003, fY - 0.028],
    ];
    addExtrudedProfileZ(b, zBack, zFront, skirtXY, true);
  }
  // Bottom weighted hem trim bar along valance
  b.addBox(-(halfW - 0.06), 0.012, 1.215, halfW - 0.06, 0.028, 1.25);

  // 4. Twin Articulated Scissor (Pantograph / Lazy-Tong) Folding Arms Underneath (x = ±1.12)
  for (const s of [-1, 1]) {
    const ax = s * 1.10;
    // Heavy cast-iron wall pivot channel bracket (y: 0.24..0.46, z: -0.04..+0.07)
    b.addBeveledBox(ax, 0.35, 0.015, 0.072, 0.22, 0.11, 0.007);
    // Front bar slide shoe bracket
    b.addBox(ax - 0.028, fY - 0.045, fZ - 0.045, ax + 0.028, fY + 0.005, fZ + 0.01);

    // 3 articulated X-scissor pantograph bays stretching from wall (z=0.05) to front rail (z=1.18)
    const bays = 3;
    const zStart = 0.06;
    const zEnd = 1.18;
    const spanZ = zEnd - zStart;
    for (let k = 0; k < bays; k++) {
      const t0 = k / bays;
      const t1 = (k + 1) / bays;
      const za = zStart + t0 * spanZ;
      const zb = zStart + t1 * spanZ;
      const ymA = 0.35 + t0 * (fY - 0.02 - 0.35);
      const ymB = 0.35 + t1 * (fY - 0.02 - 0.35);
      const spreadA = 0.085 - t0 * 0.022;
      const spreadB = 0.085 - t1 * 0.022;

      // Inner & outer criss-crossing pantograph links (offset slightly in X so they articulate cleanly)
      addStrut(b, [ax - 0.012, ymA + spreadA, za], [ax - 0.012, ymB - spreadB, zb], 0.009, 4, true);
      addStrut(b, [ax + 0.012, ymA - spreadA, za], [ax + 0.012, ymB + spreadB, zb], 0.009, 4, true);

      // Center & end cylindrical pivot pin bolts
      addHorizontalCylinderX(b, ax - 0.026, ax + 0.026, (ymA + ymB) * 0.5, (za + zb) * 0.5, 0.011, 0.011, 6);
      addHorizontalCylinderX(b, ax - 0.026, ax + 0.026, ymA + spreadA, za, 0.01, 0.01, 6);
      addHorizontalCylinderX(b, ax - 0.026, ax + 0.026, ymA - spreadA, za, 0.01, 0.01, 6);
    }
    // Terminal front pivot pins
    addHorizontalCylinderX(b, ax - 0.026, ax + 0.026, fY - 0.02 + 0.063, zEnd, 0.01, 0.01, 6);
    addHorizontalCylinderX(b, ax - 0.026, ax + 0.026, fY - 0.02 - 0.063, zEnd, 0.01, 0.01, 6);
  }

  return b.build();
}

// ============================================================================
// Exported Procedural Catalog Registry Entries
// ============================================================================

export const HIST_DOORS_AND_CANOPIES: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'door_hist_beaux_arts_portal',
      name: 'Beaux-Arts Bronze & Glass Commercial Portal',
      category: 'door',
      tags: ['historical', '1900s', 'beaux_arts', 'ornate', 'entrance'],
      eraRange: [1885, 1925],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_hist_beaux_arts_portal',
        params: {},
      },
      bounds: { width: 1.95, height: 2.85, depth: 0.50 },
      embedDepth: 0.30,
      protrusionDepth: 0.20,
      cutout: { width: 1.62, height: 2.62, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.24, 0.21, 0.17],
      roughness: 0.42,
      metalness: 0.55,
    },
    generate: () => generateBeauxArtsPortal(),
  },
  {
    manifest: {
      id: 'door_hist_brownstone_paneled',
      name: 'Victorian Brownstone Raised-Panel Mahogany Doors',
      category: 'door',
      tags: ['historical', '1900s', 'brownstone', 'italianate', 'entrance'],
      eraRange: [1865, 1910],
      buildingTypes: ['residential', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'door_hist_brownstone_paneled',
        params: {},
      },
      bounds: { width: 1.85, height: 2.75, depth: 0.52 },
      embedDepth: 0.30,
      protrusionDepth: 0.22,
      cutout: { width: 1.54, height: 2.48, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.32, 0.18, 0.12],
      roughness: 0.62,
      metalness: 0.08,
    },
    generate: () => generateBrownstonePaneledDoor(),
  },
  {
    manifest: {
      id: 'door_hist_romanesque_arch',
      name: 'Romanesque Rusticated Stone Arched Portal',
      category: 'door',
      tags: ['historical', '1900s', 'romanesque', 'arched', 'entrance'],
      eraRange: [1875, 1915],
      buildingTypes: ['commercial', 'residential', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'door_hist_romanesque_arch',
        params: {},
      },
      bounds: { width: 2.05, height: 2.90, depth: 0.58 },
      embedDepth: 0.34,
      protrusionDepth: 0.24,
      cutout: { width: 1.66, height: 2.62, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.50, 0.43, 0.37],
      roughness: 0.86,
      metalness: 0.02,
    },
    generate: () => generateRomanesqueArchDoor(),
  },
  {
    manifest: {
      id: 'door_hist_art_deco_brass',
      name: '1920s Art Deco Stepped Brass & Glass Doors',
      category: 'door',
      tags: ['historical', '1920s', 'art_deco', 'commercial', 'entrance'],
      eraRange: [1920, 1940],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'door_hist_art_deco_brass',
        params: {},
      },
      bounds: { width: 1.95, height: 2.85, depth: 0.46 },
      embedDepth: 0.28,
      protrusionDepth: 0.18,
      cutout: { width: 1.62, height: 2.62, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.72, 0.58, 0.28],
      roughness: 0.30,
      metalness: 0.78,
    },
    generate: () => generateArtDecoBrassDoor(),
  },
  {
    manifest: {
      id: 'door_hist_service_iron',
      name: 'SoHo Loft Riveted Cast-Iron Double Doors',
      category: 'door',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'entrance'],
      eraRange: [1875, 1925],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'door_hist_service_iron',
        params: {},
      },
      bounds: { width: 1.65, height: 2.65, depth: 0.44 },
      embedDepth: 0.28,
      protrusionDepth: 0.16,
      cutout: { width: 1.40, height: 2.42, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.22, 0.23, 0.25],
      roughness: 0.48,
      metalness: 0.68,
    },
    generate: () => generateServiceIronDoor(),
  },
  {
    manifest: {
      id: 'awning_hist_striped_canvas',
      name: 'Edwardian Striped Shopfront Canvas Awning',
      category: 'awning',
      tags: ['historical', '1900s', 'edwardian', 'chicago_school', 'storefront', 'commercial'],
      eraRange: [1880, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'awning_hist_striped_canvas',
        params: {},
      },
      bounds: { width: 2.70, height: 0.95, depth: 1.35 },
      embedDepth: 0.04,
      protrusionDepth: 1.35,
      sockets: [],
      defaultColor: [0.58, 0.16, 0.14],
      roughness: 0.85,
      metalness: 0.04,
    },
    generate: () => generateStripedCanvasAwning(),
  },
  {
    manifest: {
      id: 'awning_hist_glass_marquee',
      name: 'Beaux-Arts Cast-Iron & Ribbed-Glass Entrance Canopy',
      category: 'awning',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'entrance', 'ornate'],
      eraRange: [1885, 1925],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'awning_hist_glass_marquee',
        params: {},
      },
      bounds: { width: 2.60, height: 0.85, depth: 1.65 },
      embedDepth: 0.05,
      protrusionDepth: 1.65,
      sockets: [],
      defaultColor: [0.18, 0.22, 0.21],
      roughness: 0.42,
      metalness: 0.68,
    },
    generate: () => generateGlassMarquee(),
  },
  {
    manifest: {
      id: 'awning_hist_theater_marquee',
      name: '1920s Cantilevered Hotel & Theater Marquee',
      category: 'awning',
      tags: ['historical', '1920s', 'art_deco', 'chicago_school', 'entrance', 'commercial'],
      eraRange: [1915, 1940],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'awning_hist_theater_marquee',
        params: {},
      },
      bounds: { width: 3.20, height: 0.92, depth: 1.85 },
      embedDepth: 0.06,
      protrusionDepth: 1.85,
      sockets: [],
      defaultColor: [0.22, 0.20, 0.18],
      roughness: 0.38,
      metalness: 0.62,
    },
    generate: () => generateTheaterMarquee(),
  },
  {
    manifest: {
      id: 'awning_hist_copper_hood',
      name: 'Arched Standing-Seam Copper Entrance Hood',
      category: 'awning',
      tags: ['historical', '1900s', 'italianate', 'brownstone', 'romanesque', 'entrance'],
      eraRange: [1870, 1920],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: {
        type: 'procedural',
        generatorId: 'awning_hist_copper_hood',
        params: {},
      },
      bounds: { width: 2.30, height: 0.95, depth: 1.15 },
      embedDepth: 0.04,
      protrusionDepth: 1.15,
      sockets: [],
      defaultColor: [0.32, 0.52, 0.44],
      roughness: 0.48,
      metalness: 0.58,
    },
    generate: () => generateCopperHood(),
  },
  {
    manifest: {
      id: 'awning_hist_retractable_box',
      name: 'Vintage Commercial Retractable Roller-Box Awning',
      category: 'awning',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'storefront'],
      eraRange: [1890, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'awning_hist_retractable_box',
        params: {},
      },
      bounds: { width: 2.75, height: 0.72, depth: 1.25 },
      embedDepth: 0.04,
      protrusionDepth: 1.25,
      sockets: [],
      defaultColor: [0.25, 0.34, 0.27],
      roughness: 0.68,
      metalness: 0.24,
    },
    generate: () => generateRetractableBoxAwning(),
  },
];
