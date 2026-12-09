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

/** Triangulate a simple 2D polygon (handles concave profiles). */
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
 * Automatically normalizes winding so all side quads and ear-clipped end caps face outward.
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
 * Automatically normalizes winding so all side quads and ear-clipped end caps face outward.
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
  segments = 16,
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
  segments = 16,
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

/** Add a decorative circular torus ring lying in the XY plane (axis along Z). */
function addTorusRingZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  majorR: number,
  minorR: number,
  majorSegs = 16,
  minorSegs = 6
): void {
  const nU = Math.max(6, majorSegs);
  const nV = Math.max(4, minorSegs);
  const pt = (u: number, v: number): Vec3 => {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    const rad = majorR + minorR * cv;
    return [cx + rad * cu, cy + rad * su, cz + minorR * sv];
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

/** Add a decorative circular or elliptical torus ring lying in the YZ plane (axis along X). */
function addEllipticalTorusX(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  majorRY: number,
  majorRZ: number,
  minorR: number,
  majorSegs = 20,
  minorSegs = 6
): void {
  const nU = Math.max(6, majorSegs);
  const nV = Math.max(4, minorSegs);
  const pt = (u: number, v: number): Vec3 => {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    // Outward normal in YZ for ellipse (ry*cu, rz*su) is proportional to (rz*cu, ry*su)
    const ny = majorRZ * cu;
    const nz = majorRY * su;
    const nLen = Math.hypot(ny, nz) || 1;
    const uny = ny / nLen;
    const unz = nz / nLen;
    return [
      cx + minorR * sv,
      cy + majorRY * cu + minorR * cv * uny,
      cz + majorRZ * su + minorR * cv * unz,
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

/** Add an elliptical torus ring lying in the XY plane (axis along Z). */
function addEllipticalTorusZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  majorRX: number,
  majorRY: number,
  minorR: number,
  majorSegs = 20,
  minorSegs = 6
): void {
  const nU = Math.max(6, majorSegs);
  const nV = Math.max(4, minorSegs);
  const pt = (u: number, v: number): Vec3 => {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    const nx = majorRY * cu;
    const ny = majorRX * su;
    const nLen = Math.hypot(nx, ny) || 1;
    const unx = nx / nLen;
    const uny = ny / nLen;
    return [
      cx + majorRX * cu + minorR * cv * unx,
      cy + majorRY * su + minorR * cv * uny,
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
      b.addFlatTri(p1, q01, q11);
      b.addFlatTri(p0, q10, q00);
    }
  }
}

/** Add a continuous chain of tubular struts along a 3D polyline. */
function addPolylineStruts(
  b: MeshBuilder,
  pts: readonly Vec3[],
  radius: number,
  segments = 6
): void {
  for (let i = 0; i < pts.length - 1; i++) {
    addStrut(b, pts[i], pts[i + 1], radius, segments, true);
  }
}

/** Add a small rosette bolt/medallion boss facing +Z. */
function addRosetteBossZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  zBase: number,
  radius: number,
  height: number,
  sides = 8
): void {
  addHorizontalCylinderZ(b, cx, cy, zBase, zBase + height * 0.45, radius, radius * 0.88, sides, true);
  addHorizontalCylinderZ(
    b,
    cx,
    cy,
    zBase + height * 0.45,
    zBase + height,
    radius * 0.72,
    radius * 0.36,
    sides,
    true
  );
}

/** Add an extruded tapered leaf/fin facing +Z (oriented vertically, flaring forward at top). */
function addAcanthusLeaf(
  b: MeshBuilder,
  cx: number,
  y0: number,
  y1: number,
  zBase: number,
  zTip: number,
  baseHalfW: number,
  midHalfW: number
): void {
  const h = y1 - y0;
  const yMid = y0 + h * 0.62;
  const zMid = zBase + (zTip - zBase) * 0.58;
  const zBack = zBase - 0.008;

  const bl: Vec3 = [cx - baseHalfW, y0, zBase];
  const br: Vec3 = [cx + baseHalfW, y0, zBase];
  const ml: Vec3 = [cx - midHalfW, yMid, zMid - 0.006];
  const mr: Vec3 = [cx + midHalfW, yMid, zMid - 0.006];
  const mc: Vec3 = [cx, yMid, zMid + 0.010];
  const tip: Vec3 = [cx, y1, zTip];
  const bc: Vec3 = [cx, y0, zBase + 0.008];

  // Front sculpted faceted leaf lobes (ridge down center)
  b.addQuad(bl, bc, mc, ml);
  b.addQuad(bc, br, mr, mc);
  b.addFlatTri(ml, mc, tip);
  b.addFlatTri(mc, mr, tip);

  // Back & side thickness so leaf is solid from oblique angles
  const bbl: Vec3 = [cx - baseHalfW, y0, zBack];
  const bbr: Vec3 = [cx + baseHalfW, y0, zBack];
  const bml: Vec3 = [cx - midHalfW * 0.85, yMid, zBack + (zMid - zBase) * 0.35];
  const bmr: Vec3 = [cx + midHalfW * 0.85, yMid, zBack + (zMid - zBase) * 0.35];
  const btip: Vec3 = [cx, y1 - 0.008, zTip - 0.014];

  b.addQuad(bbl, bl, ml, bml);
  b.addQuad(br, bbr, bmr, mr);
  b.addFlatTri(bml, ml, tip);
  b.addFlatTri(bml, tip, btip);
  b.addFlatTri(mr, bmr, tip);
  b.addFlatTri(bmr, btip, tip);
  // Back surface
  b.addQuad(bbr, bbl, bml, bmr);
  b.addFlatTri(bmr, bml, btip);
}

/** Add a flat-topped beveled box whose front face sits on `+Z` and back on `-Z`, rotated in XY around `(cx, cy)`. */
function addRotatedBarZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  angleRad: number,
  u0: number,
  u1: number,
  halfWidth: number,
  z0: number,
  z1: number
): void {
  const ca = Math.cos(angleRad);
  const sa = Math.sin(angleRad);
  const pt = (u: number, v: number): Vec2 => [cx + ca * u - sa * v, cy + sa * u + ca * v];
  const poly: Vec2[] = [
    pt(u0, -halfWidth),
    pt(u1, -halfWidth),
    pt(u1, halfWidth),
    pt(u0, halfWidth),
  ];
  addExtrudedProfileZ(b, z0, z1, poly, true);
}

/** Add a rotated rectangular bar lying in the YZ plane, extruded along X from `x0` to `x1`. */
function addRotatedBarX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  angleRad: number,
  u0: number,
  u1: number,
  halfWidth: number
): void {
  const ca = Math.cos(angleRad);
  const sa = Math.sin(angleRad);
  const pt = (u: number, v: number): Vec2 => [cy + ca * u - sa * v, cz + sa * u + ca * v];
  const poly: Vec2[] = [
    pt(u0, -halfWidth),
    pt(u1, -halfWidth),
    pt(u1, halfWidth),
    pt(u0, halfWidth),
  ];
  addExtrudedProfileX(b, x0, x1, poly, true);
}

/** Add a vertical beveled fin rotated around the Y axis at `(cx, cz)` at azimuth `angleRad` (0 = +Z). */
function addRadialVerticalFin(
  b: MeshBuilder,
  cx: number,
  cz: number,
  angleRad: number,
  rInner: number,
  rOuter: number,
  y0: number,
  y1: number,
  halfThick: number
): void {
  // Direction outward: (sin(a), cos(a)), tangent: (cos(a), -sin(a))
  const dx = Math.sin(angleRad);
  const dz = Math.cos(angleRad);
  const tx = Math.cos(angleRad);
  const tz = -Math.sin(angleRad);
  const bevelR = Math.min(0.012, (rOuter - rInner) * 0.2);

  const p = (r: number, t: number): Vec2 => [cx + dx * r + tx * t, cz + dz * r + tz * t];
  const outerPoly: Vec2[] = [
    p(rInner, -halfThick),
    p(rOuter - bevelR, -halfThick),
    p(rOuter, -halfThick * 0.45),
    p(rOuter, halfThick * 0.45),
    p(rOuter - bevelR, halfThick),
    p(rInner, halfThick),
  ];
  b.addPolygonSlab(outerPoly, y0, y1, [], true, true);
}

// ============================================================================
// 1. Corinthian Fluted Wall Pilaster (`pilaster_hist_corinthian`)
// ============================================================================

function generateCorinthianPilaster(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.48 x 3.35 x 0.22, z in [-0.02, 0.20]
  const zBack = -0.02;

  // 1. Stepped Attic Plinth Base (y: 0.00..0.46)
  b.addBeveledBox(0, 0.13, 0.09, 0.48, 0.26, 0.22, 0.009);
  b.addBeveledBox(0, 0.30, 0.08, 0.445, 0.08, 0.20, 0.008);
  b.addBeveledBox(0, 0.365, 0.072, 0.415, 0.05, 0.184, 0.007);
  b.addBeveledBox(0, 0.425, 0.064, 0.395, 0.07, 0.168, 0.006);

  // 2. Fluted Shaft with 5 True Recessed Faceted Flutes (y: 0.46..2.84)
  const shaftW = 0.37;
  const shaftY0 = 0.46;
  const shaftY1 = 2.84;
  const zShaftFront = 0.142;
  const zFluteBack = 0.114;

  // Solid recessed backing core
  b.addBox(-shaftW * 0.5, shaftY0, zBack, shaftW * 0.5, shaftY1, zFluteBack);

  // Top & bottom flute-stop collars
  b.addBeveledBox(0, shaftY0 + 0.022, (zFluteBack + zShaftFront) * 0.5, shaftW, 0.044, zShaftFront - zFluteBack, 0.004);
  b.addBeveledBox(0, shaftY1 - 0.022, (zFluteBack + zShaftFront) * 0.5, shaftW, 0.044, zShaftFront - zFluteBack, 0.004);

  // 6 proud vertical fillets + 5 angled concave flute coves between them
  const fluteCount = 5;
  const filletW = 0.022;
  const fluteW = (shaftW - (fluteCount + 1) * filletW) / fluteCount;
  const fluteY0 = shaftY0 + 0.044;
  const fluteY1 = shaftY1 - 0.044;
  const coveW = fluteW * 0.24;

  for (let i = 0; i <= fluteCount; i++) {
    const fx0 = -shaftW * 0.5 + i * (filletW + fluteW);
    const fx1 = fx0 + filletW;
    b.addBox(fx0, fluteY0, zFluteBack, fx1, fluteY1, zShaftFront);

    if (i < fluteCount) {
      // Subtle angled cove bevels along left & right walls of each flute
      const fl0 = fx1;
      const fl1 = fx1 + fluteW;
      b.addQuad(
        [fl0, fluteY0, zShaftFront - 0.006],
        [fl0 + coveW, fluteY0, zFluteBack],
        [fl0 + coveW, fluteY1, zFluteBack],
        [fl0, fluteY1, zShaftFront - 0.006]
      );
      b.addQuad(
        [fl1 - coveW, fluteY0, zFluteBack],
        [fl1, fluteY0, zShaftFront - 0.006],
        [fl1, fluteY1, zShaftFront - 0.006],
        [fl1 - coveW, fluteY1, zFluteBack]
      );
      // Curved chamfered top & bottom flute stop transitions
      b.addQuad(
        [fl0, fluteY1, zShaftFront - 0.006],
        [fl1, fluteY1, zShaftFront - 0.006],
        [fl1, fluteY1 + 0.008, zShaftFront],
        [fl0, fluteY1 + 0.008, zShaftFront]
      );
      b.addQuad(
        [fl0, fluteY0 - 0.008, zShaftFront],
        [fl1, fluteY0 - 0.008, zShaftFront],
        [fl1, fluteY0, zShaftFront - 0.006],
        [fl0, fluteY0, zShaftFront - 0.006]
      );
    }
  }

  // Side recessed decorative strips on shaft edges
  b.addBox(-shaftW * 0.5 - 0.008, shaftY0 + 0.06, 0.02, -shaftW * 0.5, shaftY1 - 0.06, 0.11);
  b.addBox(shaftW * 0.5, shaftY0 + 0.06, 0.02, shaftW * 0.5 + 0.008, shaftY1 - 0.06, 0.11);

  // 3. Astragal Necking Collar (y: 2.84..2.90)
  b.addBeveledBox(0, 2.87, 0.068, 0.40, 0.056, 0.176, 0.010);

  // 4. Tiered Corinthian Bell Capital (y: 2.90..3.35)
  // Flared kalathos bell core
  b.addBeveledBox(0, 3.00, 0.068, 0.37, 0.16, 0.172, 0.008);
  b.addBeveledBox(0, 3.13, 0.078, 0.41, 0.13, 0.192, 0.008);

  // Lower tier of 5 sculpted upright acanthus leaves across front
  const lowerLeafXs = [-0.145, -0.072, 0, 0.072, 0.145];
  for (const lx of lowerLeafXs) {
    addAcanthusLeaf(b, lx, 2.895, 3.055, 0.150, 0.178, 0.030, 0.024);
  }
  // Upper tier of 4 taller staggered acanthus leaves
  const upperLeafXs = [-0.125, -0.042, 0.042, 0.125];
  for (const lx of upperLeafXs) {
    addAcanthusLeaf(b, lx, 3.01, 3.195, 0.162, 0.194, 0.032, 0.025);
  }
  // Side acanthus leaves wrapping left & right returns
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * 0.198, 2.98, 0.082, 0.028, 0.14, 0.09, 0.006);
    b.addBeveledBox(s * 0.214, 3.11, 0.095, 0.032, 0.13, 0.10, 0.007);
  }

  // Twin Corinthian Corner Volutes (spiraling outward under the abacus corners)
  for (const s of [-1, 1]) {
    // Diagonal volute stem flaring out to the corner
    addStrut(b, [s * 0.12, 3.12, 0.158], [s * 0.208, 3.222, 0.178], 0.019, 6, true);
    // Coiled cylindrical corner volute scroll drum
    addHorizontalCylinderZ(b, s * 0.208, 3.218, 0.110, 0.194, 0.031, 0.031, 10, true);
    // Inner volute eye boss
    addHorizontalCylinderZ(b, s * 0.208, 3.218, 0.192, 0.200, 0.014, 0.011, 8, true);
    // Inner smaller helix tendril curling toward center
    addStrut(b, [s * 0.10, 3.14, 0.164], [s * 0.045, 3.21, 0.184], 0.013, 6, true);
  }

  // Central Abacus Fleuron Rosette Boss
  addRosetteBossZ(b, 0, 3.245, 0.174, 0.034, 0.026, 8);

  // Molded Corinthian Abacus Crown Slab (y: 3.24..3.35, full 0.48 x 0.22)
  b.addBeveledBox(0, 3.268, 0.085, 0.455, 0.052, 0.21, 0.007);
  b.addBeveledBox(0, 3.322, 0.09, 0.48, 0.056, 0.22, 0.008);

  return b.build();
}

// ============================================================================
// 2. Banded Rusticated Stone Pier Pilaster (`pilaster_hist_rusticated`)
// ============================================================================

function generateRusticatedPilaster(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.54 x 3.35 x 0.24, z in [-0.02, 0.22]
  const zBack = -0.02;

  // 1. Monumental Plinth Footing (y: 0.00..0.34)
  b.addBeveledBox(0, 0.14, 0.10, 0.54, 0.28, 0.24, 0.012);
  b.addBeveledBox(0, 0.31, 0.085, 0.50, 0.06, 0.21, 0.010);

  // 2. Continuous Recessed Mortar Spine (y: 0.34..3.06)
  b.addBox(-0.215, 0.34, zBack, 0.215, 3.06, 0.115);

  // 3. Eight Alternating Deeply Beveled Vermiculated Ashlar Courses (y: 0.34..3.06)
  const courseCount = 8;
  const startY = 0.34;
  const totalH = 2.72;
  const stepH = totalH / courseCount; // 0.34m per course
  const jointGap = 0.026;

  for (let i = 0; i < courseCount; i++) {
    const cy = startY + (i + 0.5) * stepH;
    const blockH = stepH - jointGap;
    const isBold = i % 2 === 0;

    if (isBold) {
      // Bold projecting deeply beveled rusticated stone block
      const w = 0.54;
      const zFront = 0.212;
      const d = zFront - zBack;
      b.addBeveledBox(0, cy, (zBack + zFront) * 0.5, w, blockH, d, 0.026);

      // Vermiculated chiseled inner cushion table + 3 horizontal rustic ridges
      b.addBeveledBox(0, cy, zFront + 0.002, w - 0.09, blockH - 0.075, 0.012, 0.005);
      for (const dy of [-0.065, 0, 0.065]) {
        b.addBox(-0.18, cy + dy - 0.014, zFront + 0.004, 0.18, cy + dy + 0.014, zFront + 0.008);
      }
      // Subtle vertical rustic chiseling notches on sides
      for (const s of [-1, 1]) {
        b.addBox(s * 0.268, cy - 0.06, 0.04, s * 0.27, cy + 0.06, 0.17);
      }
    } else {
      // Narrower recessed banded ashlar course with crisp drafted margins
      const w = 0.475;
      const zFront = 0.172;
      const d = zFront - zBack;
      b.addBeveledBox(0, cy, (zBack + zFront) * 0.5, w, blockH, d, 0.020);
      // Raised central drafted stone panel
      b.addBeveledBox(0, cy, zFront + 0.002, w - 0.085, blockH - 0.07, 0.010, 0.004);
    }
  }

  // 4. Heavy Romanesque Impost Capital (y: 3.06..3.35)
  // Necking astragal band
  b.addBeveledBox(0, 3.09, 0.078, 0.46, 0.056, 0.196, 0.009);
  // Flared echinus block
  b.addBeveledBox(0, 3.17, 0.088, 0.50, 0.105, 0.216, 0.012);
  // Three carved dentil/corbel lugs beneath the abacus
  for (const dx of [-0.17, 0, 0.17]) {
    b.addBeveledBox(dx, 3.175, 0.188, 0.064, 0.085, 0.052, 0.006);
  }
  // Crown impost abacus slab (full 0.54 x 0.24)
  b.addBeveledBox(0, 3.285, 0.10, 0.54, 0.13, 0.24, 0.012);

  return b.build();
}

// ============================================================================
// 3. SoHo Cast-Iron Commercial Pier Pilaster (`pilaster_hist_cast_iron`)
// ============================================================================

function generateCastIronPilaster(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.42 x 3.35 x 0.20, z in [-0.02, 0.18]
  const zBack = -0.02;

  // 1. Cast-Iron Flanged Pedestal Base (y: 0.00..0.48)
  b.addBeveledBox(0, 0.055, 0.08, 0.42, 0.11, 0.20, 0.008);
  b.addBeveledBox(0, 0.245, 0.068, 0.38, 0.27, 0.176, 0.007);
  // Recessed base panel & framing trim on pedestal face
  b.addBox(-0.13, 0.145, 0.156, -0.095, 0.345, 0.168);
  b.addBox(0.095, 0.145, 0.156, 0.13, 0.345, 0.168);
  b.addBox(-0.13, 0.145, 0.156, 0.13, 0.175, 0.168);
  b.addBox(-0.13, 0.315, 0.156, 0.13, 0.345, 0.168);
  // Base pedestal rosette bolt bosses
  addRosetteBossZ(b, -0.145, 0.245, 0.155, 0.020, 0.016, 6);
  addRosetteBossZ(b, 0.145, 0.245, 0.155, 0.020, 0.016, 6);
  // Stepped cast-iron molding collar
  b.addBeveledBox(0, 0.415, 0.062, 0.395, 0.07, 0.164, 0.008);
  b.addBeveledBox(0, 0.465, 0.055, 0.365, 0.036, 0.150, 0.005);

  // 2. Slender Paneled Shaft with Two Recessed Vertical Panels (y: 0.48..2.86)
  const shaftW = 0.33;
  const zCoreFront = 0.098;
  const zRailFront = 0.128;

  // Solid recessed panel backplate
  b.addBox(-shaftW * 0.5, 0.48, zBack, shaftW * 0.5, 2.86, zCoreFront);
  // Outer bolted cast-iron side flange seams
  for (const s of [-1, 1]) {
    b.addBox(s * 0.165 - (s > 0 ? 0 : 0.016), 0.48, 0.00, s * 0.165 + (s > 0 ? 0.016 : 0), 2.86, 0.065);
  }
  // Proud vertical stiles
  b.addBox(-shaftW * 0.5, 0.48, zCoreFront, -shaftW * 0.5 + 0.052, 2.86, zRailFront);
  b.addBox(shaftW * 0.5 - 0.052, 0.48, zCoreFront, shaftW * 0.5, 2.86, zRailFront);

  // Horizontal framing rails: bottom, central mid-band, top
  b.addBeveledBox(0, 0.525, (zCoreFront + zRailFront) * 0.5, shaftW, 0.09, zRailFront - zCoreFront, 0.005);
  b.addBeveledBox(0, 1.67, 0.062, 0.375, 0.11, 0.164, 0.008);
  b.addBeveledBox(0, 2.815, (zCoreFront + zRailFront) * 0.5, shaftW, 0.09, zRailFront - zCoreFront, 0.005);

  // Mid-band cast-iron rosette bolt bosses
  addRosetteBossZ(b, -0.11, 1.67, 0.143, 0.024, 0.018, 8);
  addRosetteBossZ(b, 0.0, 1.67, 0.143, 0.026, 0.020, 8);
  addRosetteBossZ(b, 0.11, 1.67, 0.143, 0.024, 0.018, 8);

  // Two recessed panel bays with bolection frames + vertical fluted spine + top/bottom bolt bosses
  const panels: [number, number][] = [
    [0.57, 1.61],
    [1.73, 2.77],
  ];
  for (const [py0, py1] of panels) {
    const ph = py1 - py0;
    const pcy = (py0 + py1) * 0.5;
    // Inner bolection perimeter beading
    b.addBox(-0.102, py0 + 0.03, zCoreFront, -0.084, py1 - 0.03, zCoreFront + 0.016);
    b.addBox(0.084, py0 + 0.03, zCoreFront, 0.102, py1 - 0.03, zCoreFront + 0.016);
    b.addBox(-0.102, py0 + 0.03, zCoreFront, 0.102, py0 + 0.048, zCoreFront + 0.016);
    b.addBox(-0.102, py1 - 0.048, zCoreFront, 0.102, py1 - 0.03, zCoreFront + 0.016);
    // Central raised vertical cast-iron spear-rib
    b.addBeveledBox(0, pcy, zCoreFront + 0.010, 0.034, ph - 0.18, 0.020, 0.005);
    // End rosette bosses inside each panel
    addRosetteBossZ(b, 0, py0 + 0.095, zCoreFront, 0.022, 0.018, 8);
    addRosetteBossZ(b, 0, py1 - 0.095, zCoreFront, 0.022, 0.018, 8);
  }

  // 3. Flared Bracketed Cast-Iron Capital (y: 2.86..3.35)
  // Necking collar with bead rivets
  b.addBeveledBox(0, 2.895, 0.060, 0.37, 0.07, 0.16, 0.008);
  for (const rx of [-0.12, -0.04, 0.04, 0.12]) {
    addHorizontalCylinderZ(b, rx, 2.895, 0.138, 0.150, 0.012, 0.009, 6, true);
  }

  // Capital bell core
  b.addBeveledBox(0, 3.07, 0.068, 0.35, 0.28, 0.172, 0.007);

  // Twin side S-curve cast-iron capital brackets flaring outward
  const bracketYZ: Vec2[] = [
    [2.92, 0.02],
    [2.92, 0.12],
    [2.98, 0.145],
    [3.07, 0.138],
    [3.16, 0.168],
    [3.23, 0.178],
    [3.23, 0.02],
  ];
  addExtrudedProfileX(b, -0.205, -0.155, bracketYZ, true);
  addExtrudedProfileX(b, 0.155, 0.205, bracketYZ, true);

  // Central front stepped console bracket & cast rosette medallion
  const frontBracketYZ: Vec2[] = [
    [2.94, 0.145],
    [3.02, 0.166],
    [3.13, 0.162],
    [3.22, 0.178],
    [3.22, 0.13],
    [2.94, 0.13],
  ];
  addExtrudedProfileX(b, -0.042, 0.042, frontBracketYZ, true);
  addRosetteBossZ(b, 0, 3.095, 0.160, 0.030, 0.020, 8);

  // Top bearing abacus plate (full 0.42 x 0.20)
  b.addBeveledBox(0, 3.255, 0.075, 0.40, 0.055, 0.19, 0.006);
  b.addBeveledBox(0, 3.315, 0.08, 0.42, 0.07, 0.20, 0.008);

  return b.build();
}

// ============================================================================
// 4. Circular Terracotta Rosette Medallion (`orn_hist_rosette_medallion`)
// ============================================================================

function generateRosetteMedallion(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.62 x 0.62 x 0.14, z in [-0.02, 0.12], centered at (0, 0.31)
  const cy = 0.31;
  const zBack = -0.02;

  // 1. Stepped Circular Perimeter Drum & Dished Backplate
  addHorizontalCylinderZ(b, 0, cy, zBack, 0.032, 0.31, 0.304, 24, true);
  addHorizontalCylinderZ(b, 0, cy, 0.032, 0.050, 0.298, 0.286, 24, true);
  // Molded outer torus lip
  addTorusRingZ(b, 0, cy, 0.058, 0.272, 0.022, 24, 6);
  // Inner beaded/fillet perimeter collar
  addTorusRingZ(b, 0, cy, 0.058, 0.236, 0.011, 24, 5);

  // 2. Twelve Secondary Under-Petals (Sepals) + Twelve Primary Beveled Radiating Petals
  const petalCount = 12;
  for (let i = 0; i < petalCount; i++) {
    const a = (i / petalCount) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const tx = -sa;
    const ty = ca;

    // Sculpted 3D faceted primary petal (central crest ridge + beveled flanks)
    const r0 = 0.074;
    const rMid = 0.168;
    const rTip = 0.226;
    const w0 = 0.018;
    const wMid = 0.044;
    const zBase = 0.050;
    const zMid = 0.076;
    const zCrest = 0.098;

    const pt = (r: number, t: number, z: number): Vec3 => [
      ca * r + tx * t,
      cy + sa * r + ty * t,
      z,
    ];

    const pBaseL = pt(r0, -w0, zBase);
    const pBaseR = pt(r0, w0, zBase);
    const pBaseC = pt(r0, 0, zBase + 0.020);
    const pMidL = pt(rMid, -wMid, zMid);
    const pMidR = pt(rMid, wMid, zMid);
    const pMidC = pt(rMid, 0, zCrest);
    const pTip = pt(rTip, 0, zBase + 0.016);
    const pTipBaseL = pt(rMid, -wMid * 0.9, zBase);
    const pTipBaseR = pt(rMid, wMid * 0.9, zBase);

    // Upper sculpted bevel faces (CCW viewed from +Z)
    b.addQuad(pBaseC, pBaseR, pMidR, pMidC);
    b.addQuad(pBaseL, pBaseC, pMidC, pMidL);
    b.addFlatTri(pMidC, pMidR, pTip);
    b.addFlatTri(pMidL, pMidC, pTip);
    // Side walls grounding petal to dish backplate
    b.addFlatTri(pBaseR, pTipBaseR, pMidR);
    b.addFlatTri(pMidR, pTipBaseR, pTip);
    b.addFlatTri(pBaseL, pMidL, pTipBaseL);
    b.addFlatTri(pMidL, pTip, pTipBaseL);

    // Secondary sepal point tucked between adjacent primary petals
    const aSub = ((i + 0.5) / petalCount) * Math.PI * 2;
    const cs = Math.cos(aSub);
    const ss = Math.sin(aSub);
    const stx = -ss;
    const sty = cs;
    const spt = (r: number, t: number, z: number): Vec3 => [
      cs * r + stx * t,
      cy + ss * r + sty * t,
      z,
    ];
    const sL = spt(0.165, -0.022, zBase);
    const sR = spt(0.165, 0.022, zBase);
    const sC = spt(0.195, 0, zBase + 0.024);
    const sTip = spt(0.232, 0, zBase + 0.006);
    b.addFlatTri(sL, sC, sTip);
    b.addFlatTri(sC, sR, sTip);
    b.addFlatTri(sL, sR, sC);
  }

  // 3. Central Sculpted Terracotta Boss (protruding cleanly to z = 0.120)
  addHorizontalCylinderZ(b, 0, cy, 0.048, 0.072, 0.086, 0.080, 16, true);
  addTorusRingZ(b, 0, cy, 0.072, 0.074, 0.012, 16, 5);
  addHorizontalCylinderZ(b, 0, cy, 0.072, 0.098, 0.068, 0.048, 16, true);
  addHorizontalCylinderZ(b, 0, cy, 0.098, 0.114, 0.048, 0.024, 12, true);
  addHorizontalCylinderZ(b, 0, cy, 0.114, 0.120, 0.024, 0.004, 12, true);

  return b.build();
}

// ============================================================================
// 5. Beaux-Arts Oval Heraldic Cartouche Shield (`orn_hist_cartouche_shield`)
// ============================================================================

function generateCartoucheShield(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.85 x 1.05 x 0.22, z in [-0.02, 0.20]
  const cy = 0.54;
  const zBack = -0.02;

  // Helper to create an ellipse polygon in XY
  const makeEllipseXY = (rx: number, ry: number, centerY: number, segs: number): Vec2[] => {
    const pts: Vec2[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push([Math.cos(a) * rx, centerY + Math.sin(a) * ry]);
    }
    return pts;
  };

  // 1. Stepped Oval Backplate & Domed Heraldic Escutcheon Shield
  addExtrudedProfileZ(b, zBack, 0.045, makeEllipseXY(0.32, 0.39, cy, 24), true);
  addExtrudedProfileZ(b, 0.045, 0.080, makeEllipseXY(0.265, 0.335, cy, 24), true);

  // Sculpted multi-tiered oval dome for the central shield boss (z: 0.080..0.172)
  const domeTiers: [number, number, number][] = [
    [0.245, 0.310, 0.080],
    [0.225, 0.285, 0.115],
    [0.180, 0.232, 0.146],
    [0.115, 0.150, 0.166],
    [0.045, 0.060, 0.176],
  ];
  const domeSegs = 20;
  for (let t = 0; t < domeTiers.length - 1; t++) {
    const [rx0, ry0, z0] = domeTiers[t];
    const [rx1, ry1, z1] = domeTiers[t + 1];
    for (let i = 0; i < domeSegs; i++) {
      const a0 = (i / domeSegs) * Math.PI * 2;
      const a1 = ((i + 1) / domeSegs) * Math.PI * 2;
      const p00: Vec3 = [Math.cos(a0) * rx0, cy + Math.sin(a0) * ry0, z0];
      const p10: Vec3 = [Math.cos(a1) * rx0, cy + Math.sin(a1) * ry0, z0];
      const p11: Vec3 = [Math.cos(a1) * rx1, cy + Math.sin(a1) * ry1, z1];
      const p01: Vec3 = [Math.cos(a0) * rx1, cy + Math.sin(a0) * ry1, z1];
      b.addQuad(p00, p10, p11, p01);
    }
  }
  // Cap top of oval dome
  const topTier = domeTiers[domeTiers.length - 1];
  for (let i = 0; i < domeSegs; i++) {
    const a0 = (i / domeSegs) * Math.PI * 2;
    const a1 = ((i + 1) / domeSegs) * Math.PI * 2;
    b.addFlatTri(
      [0, cy, topTier[2] + 0.004],
      [Math.cos(a0) * topTier[0], cy + Math.sin(a0) * topTier[1], topTier[2]],
      [Math.cos(a1) * topTier[0], cy + Math.sin(a1) * topTier[1], topTier[2]]
    );
  }

  // Molded oval heraldic rim surround
  addEllipticalTorusZ(b, 0, cy, 0.088, 0.258, 0.328, 0.022, 24, 6);

  // Raised diagonal heraldic bend-bar across the shield dome
  addRotatedBarZ(b, 0, cy, -0.58, -0.175, 0.175, 0.024, 0.135, 0.184);

  // 2. Symmetrical Scrolled Volute Strapwork Frame (Left & Right Ears reaching x = ±0.425)
  for (const s of [-1, 1]) {
    // Sweeping vertical C-scroll ear strapwork
    const earPts: Vec3[] = [
      [s * 0.23, 0.85, 0.065],
      [s * 0.35, 0.82, 0.095],
      [s * 0.398, 0.72, 0.115],
      [s * 0.376, 0.56, 0.105],
      [s * 0.395, 0.40, 0.112],
      [s * 0.34, 0.27, 0.092],
      [s * 0.22, 0.21, 0.068],
    ];
    addPolylineStruts(b, earPts, 0.023, 6);

    // Rolled corner volute spiral drums (upper & lower ears)
    addHorizontalCylinderZ(b, s * 0.36, 0.77, 0.01, 0.145, 0.044, 0.040, 10, true);
    addHorizontalCylinderZ(b, s * 0.36, 0.77, 0.145, 0.158, 0.024, 0.016, 8, true);

    addHorizontalCylinderZ(b, s * 0.34, 0.31, 0.01, 0.138, 0.042, 0.038, 10, true);
    addHorizontalCylinderZ(b, s * 0.34, 0.31, 0.138, 0.150, 0.022, 0.014, 8, true);

    // Outer scroll wing flare reaching full x = ±0.425
    b.addBeveledBox(s * 0.39, 0.54, 0.068, 0.07, 0.24, 0.11, 0.010);
  }

  // 3. Crown Keystone & Scallop Crest (y: 0.82..1.05, protruding to z = 0.20)
  const keystoneXY: Vec2[] = [
    [-0.10, 0.82],
    [0.10, 0.82],
    [0.155, 1.01],
    [-0.155, 1.01],
  ];
  addExtrudedProfileZ(b, zBack, 0.155, keystoneXY, true);
  // Crown stepped cornice cap
  b.addBeveledBox(0, 1.022, 0.09, 0.37, 0.056, 0.22, 0.010);
  // 5-ribbed scallop shell crest radiating across the keystone face
  for (let i = -2; i <= 2; i++) {
    const a = Math.PI * 0.5 + i * 0.24;
    addRotatedBarZ(b, 0, 0.85, a, 0.01, 0.145, 0.014, 0.145, 0.175);
  }

  // 4. Bottom Festoon Swag & Acorn Drop Finial (y: 0.00..0.24)
  const swagCount = 7;
  for (let i = 0; i < swagCount; i++) {
    const t = i / (swagCount - 1); // 0..1
    const u = (t - 0.5) * 2; // -1..1
    const sx = u * 0.26;
    const sy = 0.175 + u * u * 0.085;
    const r = 0.034 - Math.abs(u) * 0.010;
    addHorizontalCylinderZ(b, sx, sy, 0.02, 0.125 - Math.abs(u) * 0.02, r, r * 0.82, 8, true);
  }
  // Central vertical pendant drop finial reaching y = 0.00
  b.addLathe(
    0,
    0.078,
    [
      [0.0, 0.000],
      [0.024, 0.032],
      [0.044, 0.078],
      [0.034, 0.118],
      [0.048, 0.148],
      [0.038, 0.180],
    ],
    10,
    true
  );

  return b.build();
}

// ============================================================================
// 6. Recessed Molded Commemorative Date Plaque (`orn_hist_date_plaque`)
// ============================================================================

function generateDatePlaque(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.15 x 0.52 x 0.16, z in [-0.02, 0.14]
  const zBack = -0.02;

  // 1. Main Slab & Deeply Recessed Inscription Field
  b.addBox(-0.52, 0.045, zBack, 0.52, 0.475, 0.060);

  // 2. Stepped Classical Frame Molding around Recessed Field
  // Outer heavy architrave frame bars (z: 0.060..0.118)
  b.addBeveledBox(0, 0.445, 0.088, 1.04, 0.064, 0.062, 0.008); // top
  b.addBeveledBox(0, 0.075, 0.088, 1.04, 0.064, 0.062, 0.008); // bottom
  b.addBeveledBox(-0.485, 0.26, 0.088, 0.072, 0.34, 0.062, 0.008); // left
  b.addBeveledBox(0.485, 0.26, 0.088, 0.072, 0.34, 0.062, 0.008); // right

  // Inner cyma-reversa stepped liner molding (z: 0.060..0.092)
  b.addBeveledBox(0, 0.402, 0.074, 0.91, 0.032, 0.034, 0.005);
  b.addBeveledBox(0, 0.118, 0.074, 0.91, 0.032, 0.034, 0.005);
  b.addBeveledBox(-0.438, 0.26, 0.074, 0.032, 0.27, 0.034, 0.005);
  b.addBeveledBox(0.438, 0.26, 0.074, 0.032, 0.27, 0.034, 0.005);

  // 3. Four Beveled Corner Ears (Crossettes) reaching full bounds 1.15 x 0.52
  const earCoords: [number, number][] = [
    [-0.515, 0.462],
    [0.515, 0.462],
    [-0.515, 0.058],
    [0.515, 0.058],
  ];
  for (const [ex, ey] of earCoords) {
    b.addBeveledBox(ex, ey, 0.056, 0.12, 0.116, 0.152, 0.010);
    addRosetteBossZ(b, ex, ey, 0.128, 0.026, 0.012, 8);
  }

  // Central top keystone tab & bottom apron pendant reaching y=0.52 and y=0.00
  b.addBeveledBox(0, 0.478, 0.070, 0.22, 0.084, 0.140, 0.008);
  b.addBeveledBox(0, 0.038, 0.068, 0.28, 0.076, 0.132, 0.008);

  // 4. Carved Raised Relief Date-Tablet Bars inside the Recessed Field (z: 0.060..0.094)
  // Upper & lower engraved horizontal rule bars
  b.addBeveledBox(0, 0.350, 0.074, 0.72, 0.018, 0.028, 0.003);
  b.addBeveledBox(0, 0.170, 0.074, 0.72, 0.018, 0.028, 0.003);

  // Flanking diamond stop bosses
  for (const sx of [-0.34, 0.34]) {
    addRotatedBarZ(b, sx, 0.26, Math.PI * 0.25, -0.028, 0.028, 0.028, 0.060, 0.090);
  }

  // Stylized Roman-numeral / "1904" carved stone relief bars ("M C M I V" rhythm)
  const glyphZ0 = 0.060;
  const glyphZ1 = 0.094;
  // Digit 1: "1" vertical pillar with top/bottom serifs at x = -0.22
  b.addBeveledBox(-0.22, 0.26, 0.077, 0.028, 0.128, glyphZ1 - glyphZ0, 0.004);
  b.addBox(-0.245, 0.196, glyphZ0, -0.195, 0.214, glyphZ1);
  b.addBox(-0.245, 0.306, glyphZ0, -0.205, 0.324, glyphZ1);

  // Digit 2: "9" framed square-loop block at x = -0.08
  b.addBox(-0.125, 0.255, glyphZ0, -0.035, 0.324, glyphZ1);
  b.addBox(-0.062, 0.196, glyphZ0, -0.035, 0.324, glyphZ1);
  b.addBox(-0.125, 0.196, glyphZ0, -0.035, 0.218, glyphZ1);

  // Digit 3: "0" crisp framed oval-rect loop at x = +0.07
  b.addBox(0.025, 0.196, glyphZ0, 0.052, 0.324, glyphZ1);
  b.addBox(0.088, 0.196, glyphZ0, 0.115, 0.324, glyphZ1);
  b.addBox(0.025, 0.302, glyphZ0, 0.115, 0.324, glyphZ1);
  b.addBox(0.025, 0.196, glyphZ0, 0.115, 0.218, glyphZ1);

  // Digit 4: "2"/"4" stepped numeral relief at x = +0.21
  b.addBox(0.175, 0.248, glyphZ0, 0.200, 0.324, glyphZ1);
  b.addBox(0.175, 0.248, glyphZ0, 0.258, 0.272, glyphZ1);
  b.addBox(0.232, 0.196, glyphZ0, 0.258, 0.324, glyphZ1);

  return b.build();
}

// ============================================================================
// 7. Recessed Cast-Iron / Terracotta Spandrel Panel (`orn_hist_spandrel_panel`)
// ============================================================================

function generateSpandrelPanel(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.35 x 0.56 x 0.14, z in [-0.02, 0.12]
  const zBack = -0.02;
  const cy = 0.28;

  // 1. Solid Recessed Spandrel Backing Plate
  b.addBox(-0.675, 0.0, zBack, 0.675, 0.56, 0.048);

  // 2. Heavy Top & Bottom Horizontal Moldings + Vertical Framing Stiles
  b.addBeveledBox(0, 0.525, 0.052, 1.35, 0.070, 0.136, 0.009); // top cornice cap
  b.addBeveledBox(0, 0.035, 0.052, 1.35, 0.070, 0.136, 0.009); // bottom sill rail
  b.addBeveledBox(-0.635, cy, 0.045, 0.080, 0.42, 0.118, 0.007); // left stile
  b.addBeveledBox(0.635, cy, 0.045, 0.080, 0.42, 0.118, 0.007); // right stile

  // Vertical bay dividers separating center diamond coffer from flanking panels
  b.addBeveledBox(-0.345, cy, 0.068, 0.046, 0.42, 0.064, 0.006);
  b.addBeveledBox(0.345, cy, 0.068, 0.046, 0.42, 0.064, 0.006);

  // Inner stepped rectangular frame rails across central bay
  b.addBeveledBox(0, 0.472, 0.068, 0.66, 0.028, 0.048, 0.004);
  b.addBeveledBox(0, 0.088, 0.068, 0.66, 0.028, 0.048, 0.004);

  // 3. Central Sculpted Diamond Coffer Molding (x: -0.31..0.31, y: 0.10..0.46)
  const addDiamondFrame = (
    cx: number,
    centerY: number,
    rx: number,
    ry: number,
    barHalfW: number,
    z0: number,
    z1: number
  ) => {
    const verts: Vec2[] = [
      [cx, centerY + ry],
      [cx + rx, centerY],
      [cx, centerY - ry],
      [cx - rx, centerY],
    ];
    for (let i = 0; i < 4; i++) {
      const p0 = verts[i];
      const p1 = verts[(i + 1) % 4];
      const mx = (p0[0] + p1[0]) * 0.5;
      const my = (p0[1] + p1[1]) * 0.5;
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const ang = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
      addRotatedBarZ(b, mx, my, ang, -len * 0.52, len * 0.52, barHalfW, z0, z1);
    }
  };

  // Outer bold diamond frame + nested inner diamond coffer
  addDiamondFrame(0, cy, 0.30, 0.175, 0.022, 0.048, 0.098);
  addDiamondFrame(0, cy, 0.21, 0.118, 0.015, 0.048, 0.086);

  // Central faceted diamond/rosette medallion boss (protruding to z = 0.120)
  addHorizontalCylinderZ(b, 0, cy, 0.048, 0.092, 0.072, 0.056, 8, true);
  addHorizontalCylinderZ(b, 0, cy, 0.092, 0.120, 0.056, 0.018, 8, true);

  // 4. Flanking Left & Right Recessed Diamond/Chevron Compartments (x = ±0.48)
  for (const s of [-1, 1]) {
    const fx = s * 0.482;
    // Recessed inner frame
    b.addBeveledBox(fx, 0.458, 0.068, 0.21, 0.024, 0.044, 0.004);
    b.addBeveledBox(fx, 0.102, 0.068, 0.21, 0.024, 0.044, 0.004);
    // Crisp nested vertical diamond coffer + diagonal cross ribs
    addDiamondFrame(fx, cy, 0.095, 0.155, 0.016, 0.048, 0.092);
    addRosetteBossZ(b, fx, cy, 0.048, 0.036, 0.056, 8);
  }

  // 5. Four Corner Rosettes + Four Spandrel Corner Studs
  const outerCorners: [number, number][] = [
    [-0.635, 0.525],
    [0.635, 0.525],
    [-0.635, 0.035],
    [0.635, 0.035],
  ];
  for (const [rx, ry] of outerCorners) {
    addRosetteBossZ(b, rx, ry, 0.102, 0.026, 0.018, 8);
  }
  const innerSpandrelRosettes: [number, number][] = [
    [-0.265, 0.425],
    [0.265, 0.425],
    [-0.265, 0.135],
    [0.265, 0.135],
  ];
  for (const [rx, ry] of innerSpandrelRosettes) {
    addRosetteBossZ(b, rx, ry, 0.048, 0.024, 0.040, 8);
  }

  return b.build();
}

// ============================================================================
// 8. Projecting Wrought-Iron Oval Blade Signboard (`sign_hist_blade_iron`)
// ============================================================================

function generateBladeIronSign(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.24 x 0.95 x 1.35, z in [-0.03, 1.32]

  // 1. Ornate Wall-Mounting Backplate (z: -0.03..0.032, y: 0.16..0.95, w=0.23)
  b.addBeveledBox(0, 0.545, 0.001, 0.15, 0.72, 0.062, 0.008);
  // Flared iron mounting ears at top & bottom (reaching width 0.23 within 0.24)
  b.addBox(-0.115, 0.745, -0.026, 0.115, 0.855, 0.028);
  b.addBox(-0.115, 0.225, -0.026, 0.115, 0.335, 0.028);
  // Spear-point top finial on wall plate
  const wallFinialXY: Vec2[] = [
    [-0.055, 0.89],
    [0.055, 0.89],
    [0.0, 0.95],
  ];
  addExtrudedProfileZ(b, -0.02, 0.028, wallFinialXY, true);
  // 4 forged hex bolts on mounting ears
  for (const bx of [-0.085, 0.085]) {
    for (const by of [0.28, 0.80]) {
      addHorizontalCylinderZ(b, bx, by, 0.028, 0.044, 0.015, 0.012, 6, true);
    }
  }

  // 2. Projecting Wrought-Iron Cantilever Beam & Scrolled Brackets
  // Main horizontal wrought-iron arm (y = 0.76, z: 0.02..1.26)
  b.addBox(-0.018, 0.742, 0.02, 0.018, 0.778, 1.26);
  // Decorative curled spear-scroll end finial (z: 1.25..1.32)
  addStrut(b, [0, 0.76, 1.24], [0, 0.76, 1.32], 0.014, 5, true);
  addHorizontalCylinderX(b, -0.018, 0.018, 0.794, 1.265, 0.026, 0.026, 8, true);
  addHorizontalCylinderX(b, -0.016, 0.016, 0.726, 1.245, 0.020, 0.020, 8, true);

  // Upper diagonal wrought-iron tie rod + S-scroll cresting above arm (y: 0.77..0.95)
  addStrut(b, [0, 0.91, 0.02], [0, 0.775, 0.92], 0.011, 5, true);
  const upperScrollPts: Vec3[] = [
    [0, 0.89, 0.08],
    [0, 0.935, 0.25],
    [0, 0.905, 0.44],
    [0, 0.825, 0.60],
    [0, 0.785, 0.78],
    [0, 0.835, 0.92],
  ];
  addPolylineStruts(b, upperScrollPts, 0.010, 5);
  // Curled iron scroll volutes tucked inside upper triangle
  addEllipticalTorusX(b, 0, 0.845, 0.22, 0.048, 0.048, 0.009, 10, 4);
  addEllipticalTorusX(b, 0, 0.815, 0.44, 0.036, 0.036, 0.008, 10, 4);

  // Lower curved wall-gusset bracket scroll (z: 0.02..0.38, y: 0.22..0.75)
  const lowerBracePts: Vec3[] = [
    [0, 0.23, 0.025],
    [0, 0.37, 0.065],
    [0, 0.54, 0.145],
    [0, 0.67, 0.255],
    [0, 0.75, 0.38],
  ];
  addPolylineStruts(b, lowerBracePts, 0.012, 5);
  addEllipticalTorusX(b, 0, 0.62, 0.14, 0.054, 0.054, 0.010, 10, 4);
  addEllipticalTorusX(b, 0, 0.46, 0.08, 0.032, 0.032, 0.009, 8, 4);

  // 3. Twin Hanging Rings & Eye-Bolt Links (at z = 0.48 and z = 0.98)
  for (const hz of [0.48, 0.98]) {
    // Upper collar around main beam
    b.addBox(-0.024, 0.734, hz - 0.022, 0.024, 0.786, hz + 0.022);
    // Upper ring (in YZ plane)
    addEllipticalTorusX(b, 0, 0.710, hz, 0.026, 0.022, 0.008, 8, 4);
    // Lower interlocked link (in XY plane)
    addTorusRingZ(b, 0, 0.666, hz, 0.024, 0.008, 8, 4);
  }

  // 4. Suspended Double-Sided Oval Commercial Blade Signboard
  // Centered at (0, 0.335, 0.73), ry = 0.292, rz = 0.445
  const signCY = 0.335;
  const signCZ = 0.73;
  const signRY = 0.292;
  const signRZ = 0.445;

  const ovalYZ: Vec2[] = [];
  const ovalSegs = 20;
  for (let i = 0; i < ovalSegs; i++) {
    const a = (i / ovalSegs) * Math.PI * 2;
    ovalYZ.push([signCY + Math.cos(a) * signRY, signCZ + Math.sin(a) * signRZ]);
  }
  // Core double-sided oval sign board (x: -0.026..0.026)
  addExtrudedProfileX(b, -0.026, 0.026, ovalYZ, true);

  // Molded perimeter oval iron border frame (reaches y = 0.009 at bottom)
  addEllipticalTorusX(b, 0, signCY, signCZ, signRY + 0.006, signRZ + 0.006, 0.026, 20, 5);

  // Raised decorative inner oval pinstripe moldings & commercial banner plaques on BOTH faces
  for (const s of [-1, 1]) {
    addEllipticalTorusX(b, s * 0.028, signCY, signCZ, signRY - 0.046, signRZ - 0.056, 0.008, 16, 4);
    const xIn = s > 0 ? 0.025 : -0.042;
    const xOut = s > 0 ? 0.042 : -0.025;
    b.addBox(xIn, signCY + 0.024, signCZ - 0.28, xOut, signCY + 0.096, signCZ + 0.28);
    b.addBox(xIn, signCY - 0.084, signCZ - 0.21, xOut, signCY - 0.036, signCZ + 0.21);
    // End decorative bosses flanking the nameplate
    addHorizontalCylinderX(b, s > 0 ? 0.025 : -0.044, s > 0 ? 0.044 : -0.025, signCY, signCZ - 0.32, 0.024, 0.016, 6, true);
    addHorizontalCylinderX(b, s > 0 ? 0.025 : -0.044, s > 0 ? 0.044 : -0.025, signCY, signCZ + 0.32, 0.024, 0.016, 6, true);
  }

  // Decorative bottom & side iron scroll clasps on the oval border (reaches y = 0.000)
  b.addBox(-0.026, 0.000, signCZ - 0.042, 0.026, 0.032, signCZ + 0.042);
  b.addBox(-0.026, signCY - 0.042, signCZ + signRZ + 0.008, 0.026, signCY + 0.042, signCZ + signRZ + 0.042);

  return b.build();
}

// ============================================================================
// 9. Projecting 1900s Cast-Iron Street Clock (`sign_hist_street_clock`)
// ============================================================================

function generateStreetClock(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.36 x 1.15 x 1.25, z in [-0.04, 1.21]
  const clockCY = 0.58;
  const clockCZ = 0.815;
  const drumR = 0.355;

  // 1. Monumental Cast-Iron Wall Mounting Plate (z: -0.04..0.04, w=0.35, y: 0.14..1.02)
  b.addBeveledBox(0, 0.58, 0.0, 0.35, 0.84, 0.08, 0.012);
  b.addBox(-0.135, 0.22, 0.035, 0.135, 0.94, 0.055);
  // Top & bottom molded wall-plate crests
  b.addBox(-0.11, 0.99, -0.02, 0.11, 1.04, 0.042);
  b.addBox(-0.11, 0.12, -0.02, 0.11, 0.17, 0.042);
  // 4 heavy anchor bolt heads
  for (const bx of [-0.125, 0.125]) {
    for (const by of [0.22, 0.94]) {
      b.addBox(bx - 0.016, by - 0.016, 0.038, bx + 0.016, by + 0.016, 0.062);
    }
  }

  // 2. Ornate Cast-Iron Wall Scroll Bracket Arm (z: 0.04..0.48)
  addHorizontalCylinderZ(b, 0, clockCY, 0.04, 0.14, 0.072, 0.056, 8, true);
  addHorizontalCylinderZ(b, 0, clockCY, 0.14, 0.47, 0.044, 0.048, 8, true);

  // Upper & lower gracefully curved wrought-iron scroll support arms
  const upperArm: Vec3[] = [
    [0, 0.92, 0.04],
    [0, 0.94, 0.20],
    [0, 0.89, 0.38],
    [0, 0.85, 0.60],
  ];
  const lowerArm: Vec3[] = [
    [0, 0.24, 0.04],
    [0, 0.22, 0.20],
    [0, 0.27, 0.38],
    [0, 0.31, 0.60],
  ];
  addPolylineStruts(b, upperArm, 0.018, 4);
  addPolylineStruts(b, lowerArm, 0.018, 4);

  // Decorative cast-iron scroll volutes filling the bracket spandrels
  addEllipticalTorusX(b, 0, 0.77, 0.22, 0.088, 0.095, 0.015, 8, 4);
  addEllipticalTorusX(b, 0, 0.39, 0.22, 0.088, 0.095, 0.015, 8, 4);
  addHorizontalCylinderX(b, -0.022, 0.022, 0.73, 0.39, 0.052, 0.052, 8, true);
  addHorizontalCylinderX(b, -0.022, 0.022, 0.43, 0.39, 0.052, 0.052, 8, true);

  // 3. Twin Circular Clock Drum Case (x: -0.178..0.178, z: 0.46..1.17)
  // Main drum barrel
  addHorizontalCylinderX(b, -0.126, 0.126, clockCY, clockCZ, drumR, drumR, 18, true);
  // Decorative center seam band around drum circumference
  addHorizontalCylinderX(b, -0.020, 0.020, clockCY, clockCZ, drumR + 0.016, drumR + 0.016, 18, true);

  // Twin stepped circular cast-iron bezels, 12 hour ticks, and clock hands on BOTH +X and -X faces
  for (const s of [-1, 1]) {
    // Outer bold molded bezel ring (reaching x = ±0.176)
    addEllipticalTorusX(b, s * 0.146, clockCY, clockCZ, drumR - 0.005, drumR - 0.005, 0.030, 18, 4);
    // Inner brass bezel lip
    addEllipticalTorusX(b, s * 0.144, clockCY, clockCZ, drumR - 0.048, drumR - 0.048, 0.012, 14, 4);

    // 12 raised radial hour ticks around the dial face
    const tickX0 = s > 0 ? 0.125 : -0.141;
    const tickX1 = s > 0 ? 0.141 : -0.125;
    for (let h = 0; h < 12; h++) {
      const ang = (h / 12) * Math.PI * 2;
      const isCardinal = h % 3 === 0;
      const rIn = isCardinal ? 0.215 : 0.242;
      const rOut = 0.292;
      const hw = isCardinal ? 0.014 : 0.0085;
      addRotatedBarX(b, tickX0, tickX1, clockCY, clockCZ, ang, rIn, rOut, hw);
    }

    // Classic 10:10 watchmaker clock hands
    const hrAng = s > 0 ? -Math.PI / 3 : Math.PI / 3;
    const minAng = s > 0 ? Math.PI / 3 : -Math.PI / 3;
    const hrX0 = s > 0 ? 0.132 : -0.148;
    const hrX1 = s > 0 ? 0.148 : -0.132;
    const minX0 = s > 0 ? 0.144 : -0.158;
    const minX1 = s > 0 ? 0.158 : -0.144;

    addRotatedBarX(b, hrX0, hrX1, clockCY, clockCZ, hrAng, -0.045, 0.175, 0.015);
    addRotatedBarX(b, minX0, minX1, clockCY, clockCZ, minAng, -0.055, 0.255, 0.011);

    // Central raised hub cap
    addHorizontalCylinderX(
      b,
      s > 0 ? 0.125 : -0.170,
      s > 0 ? 0.170 : -0.125,
      clockCY,
      clockCZ,
      s > 0 ? 0.032 : 0.016,
      s > 0 ? 0.016 : 0.032,
      8,
      true
    );
  }

  // 4. Turned Top & Bottom Beaux-Arts Finials + Leading Nose Rosette
  b.addLathe(
    0,
    clockCZ,
    [
      [0.080, 0.925],
      [0.044, 0.968],
      [0.056, 1.018],
      [0.026, 1.068],
      [0.030, 1.098],
      [0.0, 1.150],
    ],
    8,
    false
  );
  b.addLathe(
    0,
    clockCZ,
    [
      [0.0, 0.000],
      [0.022, 0.042],
      [0.044, 0.095],
      [0.028, 0.135],
      [0.054, 0.175],
      [0.078, 0.235],
    ],
    8,
    false
  );
  // Front-most leading edge nose finial reaching z = 1.21
  addHorizontalCylinderZ(b, 0, clockCY, clockCZ + drumR - 0.005, 1.195, 0.038, 0.022, 8, true);
  addHorizontalCylinderZ(b, 0, clockCY, 1.195, 1.210, 0.022, 0.004, 8, true);

  return b.build();
}

// ============================================================================
// 10. 1920s Art Deco Vertical Marquee Blade Sign (`sign_hist_vertical_marquee`)
// ============================================================================

function generateVerticalMarqueeSign(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.34 x 2.65 x 0.92, z in [-0.04, 0.88]

  // 1. Twin Steel Wall-Mount Anchor Plates, Struts & Diagonal Wind Braces
  for (const sy of [0.52, 2.02]) {
    b.addBeveledBox(0, sy, -0.006, 0.30, 0.24, 0.068, 0.008);
    for (const bx of [-0.11, 0.11]) {
      for (const by of [sy - 0.08, sy + 0.08]) {
        b.addBox(bx - 0.012, by - 0.012, 0.026, bx + 0.012, by + 0.012, 0.044);
      }
    }
    for (const sx of [-0.085, 0.085]) {
      b.addBox(sx - 0.018, sy - 0.024, 0.024, sx + 0.018, sy + 0.024, 0.29);
    }
  }
  for (const sx of [-0.095, 0.095]) {
    addStrut(b, [sx, 2.34, 0.01], [sx, 2.06, 0.28], 0.013, 5, true);
    addStrut(b, [sx, 0.22, 0.01], [sx, 0.48, 0.28], 0.013, 5, true);
  }

  // 2. Vertical Illuminated Blade Sign Cabinet (y: 0.24..2.30, z: 0.26..0.84)
  b.addBeveledBox(0, 1.27, 0.55, 0.23, 2.06, 0.58, 0.010);

  // Leading-edge (+Z) vertical Art Deco speed-stripe nose fin (reaching z = 0.88)
  b.addBeveledBox(0, 1.27, 0.845, 0.16, 2.04, 0.044, 0.008);
  b.addBox(-0.036, 0.21, 0.856, 0.036, 2.33, 0.880);

  // Perimeter Chase-Bulb Channels & Chaser Bulbs on BOTH +X and -X faces
  for (const s of [-1, 1]) {
    const faceX = s * 0.115;
    const ridgeX0 = s > 0 ? 0.114 : -0.146;
    const ridgeX1 = s > 0 ? 0.146 : -0.114;
    // Raised perimeter chase-bulb molding frame
    b.addBox(ridgeX0, 0.26, 0.784, ridgeX1, 2.28, 0.826); // front vertical ridge
    b.addBox(ridgeX0, 0.26, 0.274, ridgeX1, 2.28, 0.316); // back vertical ridge
    b.addBox(ridgeX0, 2.24, 0.274, ridgeX1, 2.28, 0.826); // top ridge
    b.addBox(ridgeX0, 0.26, 0.274, ridgeX1, 0.30, 0.826); // bottom ridge

    // Row of 10 faceted chase-bulb bosses along both front & back vertical ridges
    const bulbCount = 10;
    const bx0 = s > 0 ? 0.145 : -0.168;
    const bx1 = s > 0 ? 0.168 : -0.145;
    for (let i = 0; i < bulbCount; i++) {
      const by = 0.36 + (i / (bulbCount - 1)) * 1.82;
      b.addBox(bx0, by - 0.013, 0.792, bx1, by + 0.013, 0.818);
      b.addBox(bx0, by - 0.013, 0.282, bx1, by + 0.013, 0.308);
    }

    // 6 Vertical Illuminated Letter-Box Relief Plaques ("H-O-T-E-L" stacked marquee panels)
    const letterCount = 6;
    for (let i = 0; i < letterCount; i++) {
      const ly = 0.44 + i * 0.33;
      b.addBox(
        faceX + (s > 0 ? 0.0 : -0.022),
        ly - 0.12,
        0.36,
        faceX + (s > 0 ? 0.022 : 0.0),
        ly + 0.12,
        0.74
      );
      b.addBox(
        faceX + (s > 0 ? 0.020 : -0.036),
        ly - 0.065,
        0.44,
        faceX + (s > 0 ? 0.036 : -0.020),
        ly + 0.065,
        0.66
      );
    }
  }

  // 3. Stepped Art Deco Ziggurat Crown (y: 2.30..2.65, width up to 0.34 at cornice flare)
  b.addBeveledBox(0, 2.345, 0.55, 0.34, 0.09, 0.64, 0.010);
  b.addBeveledBox(0, 2.435, 0.55, 0.27, 0.09, 0.50, 0.009);
  b.addBeveledBox(0, 2.525, 0.55, 0.19, 0.09, 0.36, 0.008);
  b.addBeveledBox(0, 2.605, 0.55, 0.11, 0.09, 0.20, 0.007);
  b.addBox(-0.022, 2.33, 0.27, 0.022, 2.645, 0.83);

  // 4. Inverted Stepped Art Deco Bottom Finial Drop (y: 0.00..0.24)
  b.addBeveledBox(0, 0.20, 0.55, 0.30, 0.08, 0.56, 0.009);
  b.addBeveledBox(0, 0.125, 0.55, 0.22, 0.075, 0.40, 0.008);
  b.addBox(-0.07, 0.032, 0.43, 0.07, 0.092, 0.67);
  b.addBox(-0.035, 0.000, 0.495, 0.035, 0.036, 0.605);

  return b.build();
}

// ============================================================================
// 11. Beaux-Arts Bronze & Ribbed Opal Globe Sconce (`sconce_hist_beaux_arts_globe`)
// ============================================================================

function generateBeauxArtsGlobeSconce(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.30 x 0.56 x 0.36, z in [-0.02, 0.34]
  const globeZ = 0.22;

  // 1. Ornate Acanthus Wall Backplate (z: -0.02..0.042, y: 0.04..0.44, w up to 0.24)
  const plateXY: Vec2[] = [];
  const pSegs = 20;
  for (let i = 0; i < pSegs; i++) {
    const a = (i / pSegs) * Math.PI * 2;
    // Lobed Beaux-Arts cartouche silhouette
    const lobe = 1 + 0.08 * Math.cos(4 * a);
    plateXY.push([Math.cos(a) * 0.105 * lobe, 0.24 + Math.sin(a) * 0.175 * lobe]);
  }
  addExtrudedProfileZ(b, -0.02, 0.028, plateXY, true);
  // Molded oval bronze border collar on wall plate
  addEllipticalTorusZ(b, 0, 0.24, 0.028, 0.095, 0.162, 0.012, 20, 5);
  // Sculpted acanthus crest at top & bottom of wall plate
  addAcanthusLeaf(b, 0, 0.36, 0.455, 0.022, 0.048, 0.040, 0.030);
  addAcanthusLeaf(b, 0, 0.000, 0.110, 0.022, 0.044, 0.032, 0.024);
  // Side scrolled ear flares reaching width ~0.285 (within 0.30)
  for (const s of [-1, 1]) {
    addHorizontalCylinderZ(b, s * 0.122, 0.24, -0.01, 0.038, 0.026, 0.022, 8, true);
  }
  // Arm socket rosette boss
  addHorizontalCylinderZ(b, 0, 0.22, 0.024, 0.068, 0.044, 0.032, 12, true);

  // 2. Curved Swan-Neck Bronze Bracket Arm + Underside Scroll
  const armPts: Vec3[] = [
    [0, 0.22, 0.055],
    [0, 0.185, 0.095],
    [0, 0.155, 0.140],
    [0, 0.165, 0.185],
    [0, 0.215, globeZ],
  ];
  addPolylineStruts(b, armPts, 0.016, 8);
  // Decorative curled bronze scroll volute tucked under the swan-neck arm
  addEllipticalTorusX(b, 0, 0.125, 0.092, 0.034, 0.038, 0.009, 12, 5);

  // 3. Turned Pendant Drop & Gallery Fitter Cup (y: 0.08..0.30, cz = globeZ)
  b.addLathe(
    0,
    globeZ,
    [
      [0.0, 0.095],
      [0.016, 0.122],
      [0.026, 0.152],
      [0.014, 0.175],
      [0.038, 0.205],
      [0.034, 0.228],
      [0.068, 0.254],
      [0.092, 0.276],
      [0.086, 0.298],
    ],
    14,
    false
  );

  // 4. Laurel Collar Ring (12 overlapping angled laurel leaves ringing y = 0.278)
  const leafCount = 12;
  for (let i = 0; i < leafCount; i++) {
    const a = (i / leafCount) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const r = 0.092;
    const lx = ca * r;
    const lz = globeZ + sa * r;
    const p0: Vec3 = [lx - sa * 0.018, 0.264, lz + ca * 0.018];
    const p1: Vec3 = [lx + sa * 0.018, 0.290, lz - ca * 0.018];
    addStrut(b, p0, p1, 0.010, 5, true);
  }

  // 5. Lathed Ribbed Opal Glass Globe (y: 0.292..0.535, max radius ~0.12 -> z reaches 0.340)
  // Custom ribbed surface of revolution: 24 angular segments producing 12 crisp vertical melon flutes!
  const globeProfile: [number, number][] = [
    [0.070, 0.292],
    [0.092, 0.320],
    [0.110, 0.362],
    [0.114, 0.412],
    [0.106, 0.460],
    [0.084, 0.500],
    [0.046, 0.528],
    [0.022, 0.538],
  ];
  const segs = 24;
  const ribAmp = 0.048; // 12 ribs around 24 segments (alternating crest & trough!)
  for (let p = 0; p < globeProfile.length - 1; p++) {
    const [r0Base, y0] = globeProfile[p];
    const [r1Base, y1] = globeProfile[p + 1];
    // Taper rib modulation smoothly at top & bottom collars
    const m0 = p === 0 || p === globeProfile.length - 1 ? 0 : ribAmp;
    const m1 = p + 1 === globeProfile.length - 1 ? 0 : ribAmp;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const rib0 = 1 + (i % 2 === 0 ? 1 : -1) * m0;
      const rib0Next = 1 + ((i + 1) % 2 === 0 ? 1 : -1) * m0;
      const rib1 = 1 + (i % 2 === 0 ? 1 : -1) * m1;
      const rib1Next = 1 + ((i + 1) % 2 === 0 ? 1 : -1) * m1;

      const r00 = r0Base * rib0;
      const r01 = r0Base * rib0Next;
      const r10 = r1Base * rib1;
      const r11 = r1Base * rib1Next;

      const v00: Vec3 = [Math.cos(a1) * r01, y0, globeZ + Math.sin(a1) * r01];
      const v10: Vec3 = [Math.cos(a0) * r00, y0, globeZ + Math.sin(a0) * r00];
      const v11: Vec3 = [Math.cos(a0) * r10, y1, globeZ + Math.sin(a0) * r10];
      const v01: Vec3 = [Math.cos(a1) * r11, y1, globeZ + Math.sin(a1) * r11];
      b.addQuad(v00, v10, v11, v01);
    }
  }

  // 6. Top Bronze Globe Finial Cap (y: 0.535..0.560)
  b.addLathe(
    0,
    globeZ,
    [
      [0.032, 0.534],
      [0.022, 0.544],
      [0.014, 0.552],
      [0.0, 0.560],
    ],
    10,
    false
  );

  return b.build();
}

// ============================================================================
// 12. 1920s Art Deco Fluted Bronze Torchiere Sconce (`sconce_hist_deco_torchiere`)
// ============================================================================

function generateDecoTorchiereSconce(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 0.24 x 0.62 x 0.26, z in [-0.02, 0.24]
  const coreZ = 0.125;

  // 1. Stepped Ziggurat Art Deco Wall Backplate (z: -0.02..0.032, w=0.24, y: 0.04..0.50)
  b.addBeveledBox(0, 0.27, 0.004, 0.24, 0.28, 0.048, 0.006); // widest center tier
  b.addBeveledBox(0, 0.27, 0.006, 0.17, 0.38, 0.052, 0.006); // mid stepped tier
  b.addBeveledBox(0, 0.27, 0.008, 0.10, 0.46, 0.056, 0.005); // tallest narrow crown/base tier
  // Vertical Art Deco speed-line flutes across backplate face
  for (const fx of [-0.075, -0.035, 0.035, 0.075]) {
    b.addBox(fx - 0.007, 0.12, 0.028, fx + 0.007, 0.42, 0.040);
  }

  // 2. Cantilevered Stepped Bronze Support Arm
  b.addBeveledBox(0, 0.165, 0.078, 0.056, 0.095, 0.11, 0.006);
  b.addBeveledBox(0, 0.215, 0.072, 0.078, 0.040, 0.095, 0.005);

  // 3. Stepped Fluted Bronze Torchiere Cup & Lower Tapered Finial (y: 0.00..0.30)
  // Inverted stepped Art Deco chalice profile (8-sided faceted bronze)
  b.addLathe(
    0,
    coreZ,
    [
      [0.0, 0.000],
      [0.022, 0.048],
      [0.016, 0.068],
      [0.036, 0.115],
      [0.030, 0.132],
      [0.054, 0.185],
      [0.048, 0.200],
      [0.076, 0.258],
      [0.088, 0.282],
      [0.082, 0.302],
    ],
    8,
    false
  );

  // 5 projecting bronze chevron ribs embracing the lower cup
  for (let i = -2; i <= 2; i++) {
    const ang = i * 0.52; // radians from +Z
    addRadialVerticalFin(b, 0, coreZ, ang, 0.045, 0.094 - Math.abs(i) * 0.006, 0.16 + Math.abs(i) * 0.018, 0.315, 0.008);
  }

  // 4. Inner Frosted Diffuser Core (stepped octagonal Art Deco glass cylinder)
  b.addCylinder(0, coreZ, 0.295, 0.465, 0.072, 0.068, 8, true, true);
  b.addCylinder(0, coreZ, 0.465, 0.545, 0.054, 0.046, 8, true, true);
  b.addCylinder(0, coreZ, 0.545, 0.585, 0.032, 0.020, 8, true, true);

  // 5. Seven Tiered Vertical Frosted Glass Fins (dramatic stepped Art Deco fan)
  // Center fin reaches y = 0.62 and z = 0.24; outer fins reach x = ±0.118
  const finSpecs: { ang: number; rOut: number; y0: number; y1: number; stepY: number }[] = [
    { ang: 0.0, rOut: 0.115, y0: 0.27, y1: 0.62, stepY: 0.54 },
    { ang: -0.44, rOut: 0.112, y0: 0.265, y1: 0.565, stepY: 0.49 },
    { ang: 0.44, rOut: 0.112, y0: 0.265, y1: 0.565, stepY: 0.49 },
    { ang: -0.88, rOut: 0.108, y0: 0.255, y1: 0.505, stepY: 0.44 },
    { ang: 0.88, rOut: 0.108, y0: 0.255, y1: 0.505, stepY: 0.44 },
    { ang: -1.32, rOut: 0.104, y0: 0.245, y1: 0.445, stepY: 0.38 },
    { ang: 1.32, rOut: 0.104, y0: 0.245, y1: 0.445, stepY: 0.38 },
  ];
  for (const f of finSpecs) {
    // Lower full-projection glass fin tier
    addRadialVerticalFin(b, 0, coreZ, f.ang, 0.048, f.rOut, f.y0, f.stepY, 0.0075);
    // Upper recessed ziggurat step on the fin top
    addRadialVerticalFin(b, 0, coreZ, f.ang, 0.036, f.rOut - 0.024, f.stepY, f.y1, 0.0065);
  }

  // 6. Horizontal Bronze Retaining Bands clamping the Glass Fins
  b.addCylinder(0, coreZ, 0.285, 0.312, 0.094, 0.094, 12, true, true);
  b.addCylinder(0, coreZ, 0.405, 0.422, 0.088, 0.088, 12, true, true);

  return b.build();
}

// ============================================================================
// Exported 1900s Facade Pilasters, Ornaments, Signage & Sconces
// ============================================================================

export const HIST_FACADE_ORNAMENTS: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'pilaster_hist_corinthian',
      name: '1900s Fluted Corinthian Classical Wall Pilaster',
      category: 'pilaster',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'classical'],
      eraRange: [1865, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'pilaster_hist_corinthian',
        params: {},
      },
      bounds: { width: 0.48, height: 3.35, depth: 0.22 },
      embedDepth: 0.02,
      protrusionDepth: 0.20,
      sockets: [],
      defaultColor: [0.82, 0.79, 0.73],
      roughness: 0.76,
      metalness: 0.02,
    },
    generate: () => generateCorinthianPilaster(),
  },
  {
    manifest: {
      id: 'pilaster_hist_rusticated',
      name: '1900s Banded Rusticated Stone Pier Pilaster',
      category: 'pilaster',
      tags: ['historical', '1900s', 'romanesque', 'brownstone', 'italianate'],
      eraRange: [1870, 1925],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'pilaster_hist_rusticated',
        params: {},
      },
      bounds: { width: 0.54, height: 3.35, depth: 0.24 },
      embedDepth: 0.02,
      protrusionDepth: 0.22,
      sockets: [],
      defaultColor: [0.58, 0.44, 0.36],
      roughness: 0.86,
      metalness: 0.0,
    },
    generate: () => generateRusticatedPilaster(),
  },
  {
    manifest: {
      id: 'pilaster_hist_cast_iron',
      name: '1900s SoHo Cast-Iron Paneled Commercial Pier Pilaster',
      category: 'pilaster',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'chicago_school'],
      eraRange: [1865, 1920],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'pilaster_hist_cast_iron',
        params: {},
      },
      bounds: { width: 0.42, height: 3.35, depth: 0.20 },
      embedDepth: 0.02,
      protrusionDepth: 0.18,
      sockets: [],
      defaultColor: [0.22, 0.24, 0.23],
      roughness: 0.42,
      metalness: 0.72,
    },
    generate: () => generateCastIronPilaster(),
  },
  {
    manifest: {
      id: 'orn_hist_rosette_medallion',
      name: '1900s Carved Terracotta Architectural Rosette Medallion',
      category: 'facade_ornament',
      tags: ['historical', '1900s', 'beaux_arts', 'chicago_school', 'terracotta'],
      eraRange: [1880, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'orn_hist_rosette_medallion',
        params: {},
      },
      bounds: { width: 0.62, height: 0.62, depth: 0.14 },
      embedDepth: 0.02,
      protrusionDepth: 0.12,
      sockets: [],
      defaultColor: [0.76, 0.50, 0.36],
      roughness: 0.72,
      metalness: 0.04,
    },
    generate: () => generateRosetteMedallion(),
  },
  {
    manifest: {
      id: 'orn_hist_cartouche_shield',
      name: '1900s Beaux-Arts Oval Heraldic Stone Cartouche Plaque',
      category: 'facade_ornament',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'ornate'],
      eraRange: [1865, 1925],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'orn_hist_cartouche_shield',
        params: {},
      },
      bounds: { width: 0.85, height: 1.05, depth: 0.22 },
      embedDepth: 0.02,
      protrusionDepth: 0.20,
      sockets: [],
      defaultColor: [0.84, 0.81, 0.75],
      roughness: 0.75,
      metalness: 0.02,
    },
    generate: () => generateCartoucheShield(),
  },
  {
    manifest: {
      id: 'orn_hist_date_plaque',
      name: '1900s Recessed Molded Commemorative Date Tablet',
      category: 'facade_ornament',
      tags: ['historical', '1900s', 'italianate', 'edwardian', 'romanesque'],
      eraRange: [1870, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'orn_hist_date_plaque',
        params: {},
      },
      bounds: { width: 1.15, height: 0.52, depth: 0.16 },
      embedDepth: 0.02,
      protrusionDepth: 0.14,
      sockets: [],
      defaultColor: [0.80, 0.76, 0.69],
      roughness: 0.80,
      metalness: 0.0,
    },
    generate: () => generateDatePlaque(),
  },
  {
    manifest: {
      id: 'orn_hist_spandrel_panel',
      name: '1900s Cast-Iron Diamond Coffer Spandrel Panel',
      category: 'facade_ornament',
      tags: ['historical', '1900s', 'chicago_school', 'cast_iron', 'art_deco'],
      eraRange: [1885, 1935],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'orn_hist_spandrel_panel',
        params: {},
      },
      bounds: { width: 1.35, height: 0.56, depth: 0.14 },
      embedDepth: 0.02,
      protrusionDepth: 0.12,
      sockets: [],
      defaultColor: [0.24, 0.28, 0.25],
      roughness: 0.46,
      metalness: 0.68,
    },
    generate: () => generateSpandrelPanel(),
  },
  {
    manifest: {
      id: 'sign_hist_blade_iron',
      name: '1900s Projecting Wrought-Iron Oval Commercial Blade Sign',
      category: 'signage',
      tags: ['historical', '1900s', 'edwardian', 'beaux_arts', 'commercial', 'storefront'],
      eraRange: [1875, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sign_hist_blade_iron',
        params: {},
      },
      bounds: { width: 0.24, height: 0.95, depth: 1.35 },
      embedDepth: 0.03,
      protrusionDepth: 1.32,
      sockets: [],
      defaultColor: [0.15, 0.17, 0.19],
      roughness: 0.38,
      metalness: 0.78,
    },
    generate: () => generateBladeIronSign(),
  },
  {
    manifest: {
      id: 'sign_hist_street_clock',
      name: '1900s Projecting Cast-Iron Commercial Street Clock',
      category: 'signage',
      tags: ['historical', '1900s', 'beaux_arts', 'chicago_school', 'commercial', 'clock'],
      eraRange: [1880, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sign_hist_street_clock',
        params: {},
      },
      bounds: { width: 0.36, height: 1.15, depth: 1.25 },
      embedDepth: 0.04,
      protrusionDepth: 1.21,
      sockets: [],
      defaultColor: [0.18, 0.21, 0.19],
      roughness: 0.36,
      metalness: 0.80,
    },
    generate: () => generateStreetClock(),
  },
  {
    manifest: {
      id: 'sign_hist_vertical_marquee',
      name: '1920s Art Deco Vertical Projecting Blade Marquee Sign',
      category: 'signage',
      tags: ['historical', '1920s', 'art_deco', 'commercial_loft', 'commercial'],
      eraRange: [1915, 1945],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sign_hist_vertical_marquee',
        params: {},
      },
      bounds: { width: 0.34, height: 2.65, depth: 0.92 },
      embedDepth: 0.04,
      protrusionDepth: 0.88,
      sockets: [],
      defaultColor: [0.20, 0.24, 0.28],
      roughness: 0.34,
      metalness: 0.76,
    },
    generate: () => generateVerticalMarqueeSign(),
  },
  {
    manifest: {
      id: 'sconce_hist_beaux_arts_globe',
      name: '1900s Beaux-Arts Bronze & Ribbed Opal Globe Wall Sconce',
      category: 'sconce',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'lighting'],
      eraRange: [1870, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sconce_hist_beaux_arts_globe',
        params: {},
      },
      bounds: { width: 0.30, height: 0.56, depth: 0.36 },
      embedDepth: 0.02,
      protrusionDepth: 0.34,
      sockets: [],
      defaultColor: [0.26, 0.21, 0.14],
      roughness: 0.34,
      metalness: 0.85,
    },
    generate: () => generateBeauxArtsGlobeSconce(),
  },
  {
    manifest: {
      id: 'sconce_hist_deco_torchiere',
      name: '1920s Art Deco Stepped Fluted Bronze Torchiere Sconce',
      category: 'sconce',
      tags: ['historical', '1920s', 'art_deco', 'chicago_school', 'lighting'],
      eraRange: [1920, 1945],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sconce_hist_deco_torchiere',
        params: {},
      },
      bounds: { width: 0.24, height: 0.62, depth: 0.26 },
      embedDepth: 0.02,
      protrusionDepth: 0.24,
      sockets: [],
      defaultColor: [0.34, 0.26, 0.16],
      roughness: 0.30,
      metalness: 0.88,
    },
    generate: () => generateDecoTorchiereSconce(),
  },
];
