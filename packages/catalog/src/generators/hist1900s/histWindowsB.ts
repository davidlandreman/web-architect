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

/** Triangulate a simple 2D polygon via ear clipping. */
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
 * Normalizes winding so all side quads and end caps face outward.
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

/** Add a horizontal cylinder/frustum aligned with Z from `z0` to `z1` (`z1 > z0`). */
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

/** Add a polygonal bar/strut connecting two 3D points `p0 -> p1`. */
function addStrut(
  b: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  radius: number,
  segments = 4,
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

/**
 * Add an extruded annular circular arc in the XY plane along Z from `z0` to `z1` (`z1 > z0`).
 * `aStart < aEnd` sweeps CCW in XY; all outer, inner, front (+Z), back (-Z), and end-cap faces face outward.
 */
function addArchRingZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  z0: number,
  z1: number,
  aStart: number,
  aEnd: number,
  segments = 16,
  capEnds = true
): void {
  if (z1 <= z0 + 1e-6 || rOuter <= rInner + 1e-6 || aEnd <= aStart + 1e-6) return;
  const n = Math.max(2, segments);
  const fullCircle = aEnd - aStart >= Math.PI * 2 - 1e-4;

  for (let i = 0; i < n; i++) {
    const a0 = aStart + (i / n) * (aEnd - aStart);
    const a1 = aStart + ((i + 1) / n) * (aEnd - aStart);
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const i0z0: Vec3 = [cx + c0 * rInner, cy + s0 * rInner, z0];
    const i1z0: Vec3 = [cx + c1 * rInner, cy + s1 * rInner, z0];
    const o0z0: Vec3 = [cx + c0 * rOuter, cy + s0 * rOuter, z0];
    const o1z0: Vec3 = [cx + c1 * rOuter, cy + s1 * rOuter, z0];

    const i0z1: Vec3 = [cx + c0 * rInner, cy + s0 * rInner, z1];
    const i1z1: Vec3 = [cx + c1 * rInner, cy + s1 * rInner, z1];
    const o0z1: Vec3 = [cx + c0 * rOuter, cy + s0 * rOuter, z1];
    const o1z1: Vec3 = [cx + c1 * rOuter, cy + s1 * rOuter, z1];

    // Outer radial wall
    b.addQuad(o0z0, o1z0, o1z1, o0z1);
    // Inner radial wall
    b.addQuad(i1z0, i0z0, i0z1, i1z1);
    // Front (+Z)
    b.addQuad(i0z1, o0z1, o1z1, i1z1);
    // Back (-Z)
    b.addQuad(o0z0, i0z0, i1z0, o1z0);

    if (capEnds && !fullCircle) {
      if (i === 0) {
        b.addQuad(i0z0, o0z0, o0z1, i0z1);
      }
      if (i === n - 1) {
        b.addQuad(o1z0, i1z0, i1z1, o1z1);
      }
    }
  }
}

/**
 * Add a Gothic/Venetian two-centered pointed arch band extruded along Z (`z0..z1`).
 * Requires `rise >= halfSpan` (equals a semicircle when `rise === halfSpan`).
 */
function addPointedArchRingZ(
  b: MeshBuilder,
  cx: number,
  springY: number,
  halfSpan: number,
  rise: number,
  bandWidth: number,
  z0: number,
  z1: number,
  segsPerSide = 8
): void {
  const effRise = Math.max(halfSpan, rise);
  const cOff = (effRise * effRise - halfSpan * halfSpan) / (2 * halfSpan);
  const rIn = cOff + halfSpan;
  const rOut = rIn + bandWidth;
  const alphaIn = Math.atan2(effRise, cOff);
  const outerApexY = Math.sqrt(Math.max(0, rOut * rOut - cOff * cOff));
  const alphaOut = Math.atan2(outerApexY, cOff);

  const n = Math.max(3, segsPerSide);
  const innerPts: Vec2[] = [];
  const outerPts: Vec2[] = [];

  // Right side: spring -> apex
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const aIn = t * alphaIn;
    const aOut = t * alphaOut;
    innerPts.push([cx - cOff + Math.cos(aIn) * rIn, springY + Math.sin(aIn) * rIn]);
    outerPts.push([cx - cOff + Math.cos(aOut) * rOut, springY + Math.sin(aOut) * rOut]);
  }
  // Left side: apex -> spring
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const aIn = Math.PI - alphaIn + t * alphaIn;
    const aOut = Math.PI - alphaOut + t * alphaOut;
    innerPts.push([cx + cOff + Math.cos(aIn) * rIn, springY + Math.sin(aIn) * rIn]);
    outerPts.push([cx + cOff + Math.cos(aOut) * rOut, springY + Math.sin(aOut) * rOut]);
  }

  const totalSegs = innerPts.length - 1;
  for (let i = 0; i < totalSegs; i++) {
    const [ix0, iy0] = innerPts[i];
    const [ix1, iy1] = innerPts[i + 1];
    const [ox0, oy0] = outerPts[i];
    const [ox1, oy1] = outerPts[i + 1];

    const i0z0: Vec3 = [ix0, iy0, z0];
    const i1z0: Vec3 = [ix1, iy1, z0];
    const o0z0: Vec3 = [ox0, oy0, z0];
    const o1z0: Vec3 = [ox1, oy1, z0];

    const i0z1: Vec3 = [ix0, iy0, z1];
    const i1z1: Vec3 = [ix1, iy1, z1];
    const o0z1: Vec3 = [ox0, oy0, z1];
    const o1z1: Vec3 = [ox1, oy1, z1];

    // Outer face
    b.addQuad(o0z0, o1z0, o1z1, o0z1);
    // Inner face
    b.addQuad(i1z0, i0z0, i0z1, i1z1);
    // Front (+Z)
    b.addQuad(i0z1, o0z1, o1z1, i1z1);
    // Back (-Z)
    b.addQuad(o0z0, i0z0, i1z0, o1z0);

    if (i === 0) {
      b.addQuad(i0z0, o0z0, o0z1, i0z1);
    }
    if (i === totalSegs - 1) {
      b.addQuad(o1z0, i1z0, i1z1, o1z1);
    }
  }
}

/** Add a Beaux-Arts / Second Empire S-curved stone volute scroll cheek extruded along Z. */
function addScrolledVolute(
  b: MeshBuilder,
  innerX: number,
  outerW: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  side: -1 | 1
): void {
  const h = y1 - y0;
  const pts: Vec2[] = [
    [innerX, y0],
    [innerX + side * (outerW * 0.96), y0],
    [innerX + side * outerW, y0 + h * 0.14],
    [innerX + side * (outerW * 0.84), y0 + h * 0.28],
    [innerX + side * (outerW * 0.62), y0 + h * 0.45],
    [innerX + side * (outerW * 0.56), y0 + h * 0.66],
    [innerX + side * (outerW * 0.68), y0 + h * 0.84],
    [innerX + side * (outerW * 0.44), y1],
    [innerX, y1],
  ];
  addExtrudedProfileZ(b, z0, z1, pts, true);

  // Lower & upper projecting spiral scroll eye bosses
  const botEyeX = innerX + side * (outerW * 0.62);
  const botEyeY = y0 + h * 0.14;
  const botR = Math.min(outerW * 0.34, h * 0.11);
  addHorizontalCylinderZ(b, botEyeX, botEyeY, z0 - 0.004, z1 + 0.022, botR, botR * 0.82, 8, true);

  const topEyeX = innerX + side * (outerW * 0.38);
  const topEyeY = y0 + h * 0.86;
  const topR = Math.min(outerW * 0.26, h * 0.085);
  addHorizontalCylinderZ(b, topEyeX, topEyeY, z0 - 0.004, z1 + 0.020, topR, topR * 0.82, 8, true);
}

/** Add a compact classical fluted pilaster with plinth, vertical flutes, and stepped capital. */
function addMiniFlutedPilaster(
  b: MeshBuilder,
  cx: number,
  y0: number,
  y1: number,
  zBack: number,
  zFront: number,
  width: number,
  fluteCount: number,
  plinthH = 0.14,
  capH = 0.12
): void {
  const hw = width * 0.5;
  // Plinth base + collar
  b.addBox(cx - hw - 0.018, y0, zBack, cx + hw + 0.018, y0 + plinthH * 0.68, zFront + 0.024);
  b.addBox(cx - hw - 0.009, y0 + plinthH * 0.68, zBack, cx + hw + 0.009, y0 + plinthH, zFront + 0.012);

  // Recessed shaft backing + proud vertical flute fillets
  const sy0 = y0 + plinthH;
  const sy1 = y1 - capH;
  const fluteD = 0.014;
  b.addBox(cx - hw, sy0, zBack, cx + hw, sy1, zFront - fluteD);

  const fillets = fluteCount + 1;
  const filletW = (width / (fluteCount * 2.2 + 1)) * 0.86;
  const stepX = (width - filletW) / Math.max(1, fillets - 1);
  for (let i = 0; i < fillets; i++) {
    const fx = cx - hw + filletW * 0.5 + i * stepX;
    b.addBox(fx - filletW * 0.5, sy0, zFront - fluteD, fx + filletW * 0.5, sy1, zFront);
  }
  // Top & bottom flute stops
  b.addBox(cx - hw, sy0, zFront - fluteD, cx + hw, sy0 + 0.02, zFront);
  b.addBox(cx - hw, sy1 - 0.02, zFront - fluteD, cx + hw, sy1, zFront);

  // Stepped capital necking & abacus
  b.addBox(cx - hw - 0.012, sy1, zBack, cx + hw + 0.012, sy1 + capH * 0.35, zFront + 0.016);
  b.addBox(cx - hw - 0.022, sy1 + capH * 0.35, zBack, cx + hw + 0.022, sy1 + capH * 0.70, zFront + 0.028);
  b.addBox(cx - hw - 0.032, sy1 + capH * 0.70, zBack, cx + hw + 0.032, y1, zFront + 0.040);
}

/** Add a flat rectangular bar along XY between 2D points `(x0,y0) -> (x1,y1)` at Z range `z0..z1`. */
function addDiagonalBarZ(
  b: MeshBuilder,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  halfW: number,
  z0: number,
  z1: number
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  const nx = (-dy / len) * halfW;
  const ny = (dx / len) * halfW;
  addExtrudedProfileZ(
    b,
    z0,
    z1,
    [
      [x0 - nx, y0 - ny],
      [x1 - nx, y1 - ny],
      [x1 + nx, y1 + ny],
      [x0 + nx, y0 + ny],
    ],
    true
  );
}

// ============================================================================
// 1. Edwardian Diamond-Leaded Transom Window (`win_hist_diamond_leaded`)
// ============================================================================

function generateDiamondLeadedWindow(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.40 x 1.95 x 0.42 | x: -0.70..+0.70, y: 0..1.95, z: -0.28..+0.14
  const hw = 0.70;
  const openHW = 0.56;

  // 1. Molded Edwardian Lug Stone Sill with drip groove & paired sill corbels
  const sillProfile: Vec2[] = [
    [0.026, -0.275],
    [0.026, 0.055],
    [0.016, 0.068],
    [0.030, 0.078],
    [0.030, 0.098],
    [0.018, 0.106],
    [0.024, 0.132],
    [0.082, 0.138],
    [0.095, 0.125],
    [0.112, 0.005],
    [0.115, -0.275],
  ];
  addExtrudedProfileX(b, -hw, hw, sillProfile, true);
  // Inner wood stool
  b.addBox(-openHW - 0.02, 0.115, -0.275, openHW + 0.02, 0.140, -0.17);
  // Paired beveled sill lug brackets
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.56, 0.020, 0.048, 0.11, 0.040, 0.095, 0.006);
  }

  // 2. Stepped Jamb Liners & Molded Edwardian Outer Architrave (y: 0.11..1.77)
  const jY0 = 0.11;
  const jY1 = 1.77;
  for (const side of [-1, 1]) {
    const xIn = side > 0 ? openHW : -openHW - 0.062;
    const xOut = side > 0 ? openHW + 0.062 : -openHW;
    b.addBox(xIn, jY0, -0.28, xOut, jY1, 0.02);
    // Two-tier stepped stone brickmold casing
    b.addBox(
      side > 0 ? openHW + 0.005 : -openHW - 0.095,
      jY0,
      0.015,
      side > 0 ? openHW + 0.095 : -openHW - 0.005,
      jY1,
      0.058
    );
    b.addBox(
      side > 0 ? openHW + 0.055 : -openHW - 0.112,
      jY0,
      0.045,
      side > 0 ? openHW + 0.112 : -openHW - 0.055,
      jY1,
      0.082
    );
    // Inner casement stop bead
    b.addBox(
      side > 0 ? openHW - 0.018 : -openHW,
      jY0 + 0.01,
      -0.14,
      side > 0 ? openHW : -openHW + 0.018,
      jY1 - 0.02,
      -0.055
    );
  }
  // Head liner
  b.addBox(-openHW - 0.062, 1.715, -0.28, openHW + 0.062, 1.775, 0.025);

  // 3. Carved Ogee Transom Bar (y: 1.22..1.34)
  const transomProfile: Vec2[] = [
    [1.225, -0.24],
    [1.225, 0.055],
    [1.242, 0.082],
    [1.268, 0.088],
    [1.286, 0.112],
    [1.318, 0.116],
    [1.335, 0.098],
    [1.342, 0.020],
    [1.342, -0.24],
  ];
  addExtrudedProfileX(b, -openHW - 0.10, openHW + 0.10, transomProfile, true);
  // Carved dentil bead blocks beneath transom bar + corner rosettes
  for (let i = 0; i < 7; i++) {
    const dx = -0.45 + (i / 6) * 0.90;
    b.addBox(dx - 0.022, 1.210, 0.020, dx + 0.022, 1.236, 0.072);
  }
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.625, 1.285, 0.088, 0.105, 0.118, 0.068, 0.008);
  }

  // 4. Stepped Edwardian Hood Lintel & Central Keystone (y: 1.76..1.95)
  const lintelProfile: Vec2[] = [
    [1.760, -0.26],
    [1.760, 0.060],
    [1.785, 0.082],
    [1.835, 0.082],
    [1.860, 0.108],
    [1.895, 0.136],
    [1.936, 0.140],
    [1.948, 0.125],
    [1.948, -0.26],
  ];
  addExtrudedProfileX(b, -hw, hw, lintelProfile, true);
  // Trapezoidal carved central keystone
  const keyXY: Vec2[] = [
    [-0.074, 1.735],
    [0.074, 1.735],
    [0.108, 1.946],
    [-0.108, 1.946],
  ];
  addExtrudedProfileZ(b, 0.03, 0.138, keyXY, true);
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.64, 1.825, 0.078, 0.10, 0.12, 0.078, 0.007);
  }

  // 5. Upper Transom Sash with Diagonal Diamond-Leaded Muntin Lattice (y: 1.34..1.715)
  const tZ0 = -0.145;
  const tZ1 = -0.105;
  const tY0 = 1.342;
  const tY1 = 1.715;
  const tHW = openHW - 0.015;
  // Transom sash perimeter
  b.addBox(-tHW, tY0, tZ0, -tHW + 0.042, tY1, tZ1);
  b.addBox(tHW - 0.042, tY0, tZ0, tHW, tY1, tZ1);
  b.addBox(-tHW, tY1 - 0.042, tZ0, tHW, tY1, tZ1);
  b.addBox(-tHW, tY0, tZ0, tHW, tY0 + 0.036, tZ1);

  // Diagonal diamond lattice clipped to inner transom pane [xMin..xMax] x [yMin..yMax]
  const lxMin = -tHW + 0.040;
  const lxMax = tHW - 0.040;
  const lyMin = tY0 + 0.034;
  const lyMax = tY1 - 0.040;
  const lH = lyMax - lyMin;
  const pitch = lH * 0.56; // crisp 45-degree diamond pitch
  const cZ0 = -0.132;
  const cZ1 = -0.114;

  // Clip line y = lyMin + slope*(x - xStart) to [lxMin, lxMax] x [lyMin, lyMax]
  const clipAndAddCame = (xStart: number, slope: number): void => {
    const pts: Vec2[] = [];
    const candidates: Vec2[] = [
      [lxMin, lyMin + slope * (lxMin - xStart)],
      [lxMax, lyMin + slope * (lxMax - xStart)],
      [xStart, lyMin],
      [xStart + (lyMax - lyMin) / slope, lyMax],
    ];
    for (const [px, py] of candidates) {
      if (px >= lxMin - 1e-4 && px <= lxMax + 1e-4 && py >= lyMin - 1e-4 && py <= lyMax + 1e-4) {
        if (!pts.some((q) => Math.hypot(q[0] - px, q[1] - py) < 1e-3)) {
          pts.push([px, py]);
        }
      }
    }
    if (pts.length === 2) {
      addDiagonalBarZ(b, pts[0][0], pts[0][1], pts[1][0], pts[1][1], 0.0075, cZ0, cZ1);
    }
  };

  for (let i = -3; i <= 5; i++) {
    const xBase = lxMin + i * pitch;
    clipAndAddCame(xBase, 1.0);
    clipAndAddCame(xBase, -1.0);
  }

  // 6. Twin Lower Casement Panes (y: 0.115..1.225, z: -0.135..-0.088)
  const cY0 = 0.118;
  const cY1 = 1.225;
  const mullW = 0.056;
  // Central vertical molded mullion post separating left & right casements
  b.addBox(-mullW * 0.5, cY0, -0.165, mullW * 0.5, cY1, -0.055);
  b.addBox(-0.016, cY0, -0.058, 0.016, cY1, -0.032);

  // Left and right casement leaves
  for (const side of [-1, 1]) {
    const leafX0 = side < 0 ? -openHW + 0.012 : mullW * 0.5 + 0.004;
    const leafX1 = side < 0 ? -mullW * 0.5 - 0.004 : openHW - 0.012;
    const leafCX = (leafX0 + leafX1) * 0.5;
    const stW = 0.044;
    const sZ0 = -0.132;
    const sZ1 = -0.090;

    // Outer stiles & rails
    b.addBox(leafX0, cY0, sZ0, leafX0 + stW, cY1, sZ1);
    b.addBox(leafX1 - stW, cY0, sZ0, leafX1, cY1, sZ1);
    b.addBox(leafX0 + stW, cY1 - 0.046, sZ0, leafX1 - stW, cY1, sZ1);
    b.addBox(leafX0 + stW, cY0, sZ0, leafX1 - stW, cY0 + 0.068, sZ1);

    // Delicate 1x2 Edwardian casement muntins (2 vertical panes x 2 horizontal rows = 4 panes per leaf)
    const inY0 = cY0 + 0.068;
    const inY1 = cY1 - 0.046;
    const midY = (inY0 + inY1) * 0.5;
    b.addBox(leafCX - 0.009, inY0, sZ0 + 0.008, leafCX + 0.009, inY1, sZ1 - 0.004);
    b.addBox(leafX0 + stW, midY - 0.009, sZ0 + 0.008, leafX1 - stW, midY + 0.009, sZ1 - 0.004);

    // Casement latch handle on meeting stile
    const handleX = side < 0 ? leafX1 - 0.022 : leafX0 + 0.022;
    b.addBox(handleX - 0.008, 0.62, sZ0 - 0.022, handleX + 0.008, 0.72, sZ0 + 0.004);
    b.addBox(handleX - 0.006, 0.66, sZ0 - 0.042, handleX + 0.006, 0.68, sZ0 - 0.018);
  }

  return b.build();
}

// ============================================================================
// 2. Pointed Gothic / Venetian Arched Window (`win_hist_venetian_arch`)
// ============================================================================

function generateVenetianArchWindow(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.42 x 2.15 x 0.44 | x: -0.71..+0.71, y: 0..2.15, z: -0.28..+0.16
  const hw = 0.71;
  const openHW = 0.50;
  const springY = 1.38;
  const innerRise = 0.56; // apex at 1.94

  // 1. Chamfered Gothic Weathered Stone Sill (y: 0..0.12)
  const sillProfile: Vec2[] = [
    [0.014, -0.275],
    [0.014, 0.065],
    [0.000, 0.080],
    [0.020, 0.095],
    [0.020, 0.145],
    [0.068, 0.152],
    [0.118, 0.035],
    [0.122, -0.275],
  ];
  addExtrudedProfileX(b, -hw, hw, sillProfile, true);
  // Corner base plinths supporting engaged nook shafts
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.585, 0.145, 0.042, 0.16, 0.065, 0.12, 0.007);
  }

  // 2. Splayed Masonry Jambs & Slender Engaged Colonnette Nook Shafts (y: 0.12..1.38)
  for (const side of [-1, 1]) {
    // Deep recessed jamb reveal
    b.addBox(
      side > 0 ? openHW : -openHW - 0.11,
      0.12,
      -0.28,
      side > 0 ? openHW + 0.11 : -openHW,
      springY,
      0.015
    );
    // Outer chamfered stone jamb order
    b.addBox(
      side > 0 ? openHW + 0.055 : -openHW - 0.155,
      0.12,
      0.01,
      side > 0 ? openHW + 0.155 : -openHW - 0.055,
      springY,
      0.085
    );
    // Slender Gothic cylindrical nook-shaft colonnette with annulet & foliate capital
    const sx = side * (openHW + 0.052);
    const sz = 0.055;
    b.addCylinder(sx, sz, 0.175, 0.215, 0.048, 0.038, 10);
    b.addCylinder(sx, sz, 0.215, 1.255, 0.034, 0.034, 10);
    b.addCylinder(sx, sz, 0.72, 0.755, 0.044, 0.044, 10); // mid-shaft annulet ring
    // Flared capital bell & abacus impost
    b.addCylinder(sx, sz, 1.255, 1.340, 0.036, 0.056, 10);
    b.addBeveledBox(side * (openHW + 0.075), 1.365, 0.048, 0.19, 0.052, 0.135, 0.007);
  }

  // 3. Pointed Gothic Stone Arch Surround & Drip-Mold Hood (springY = 1.38)
  // Inner masonry arch order
  addPointedArchRingZ(b, 0, springY, openHW, innerRise, 0.075, -0.28, 0.025, 7);
  // Chamfered middle stone archivolt order
  addPointedArchRingZ(b, 0, springY, openHW + 0.055, innerRise + 0.055, 0.075, -0.02, 0.095, 7);
  // Proud projecting outer drip-mold hood (label mold)
  addPointedArchRingZ(b, 0, springY, openHW + 0.125, innerRise + 0.120, 0.042, 0.065, 0.158, 7);

  // Label-stop horizontal corbel returns at hood springing + apex crocket block
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.655, springY - 0.015, 0.105, 0.105, 0.052, 0.105, 0.006);
  }
  b.addBeveledBox(0, 2.115, 0.105, 0.078, 0.068, 0.095, 0.008);

  // 4. Slender Central Gothic Mullion, Twin Sub-Lancets & Trefoil Tracery (z: -0.14..-0.07)
  const trZ0 = -0.138;
  const trZ1 = -0.078;
  // Inner window sill bar
  b.addBox(-openHW, 0.12, trZ0, openHW, 0.165, trZ1);

  // Central slender stone mullion with tiny base & capital
  b.addBox(-0.024, 0.16, trZ0, 0.024, 1.36, trZ1 + 0.012);
  b.addBox(-0.036, 0.16, trZ0, 0.036, 0.21, trZ1 + 0.018);
  b.addBox(-0.036, 1.31, trZ0, 0.036, 1.36, trZ1 + 0.018);

  // Twin horizontal stone transom bars across the two lancets
  b.addBox(-openHW, 0.74, trZ0 + 0.008, openHW, 0.778, trZ1 + 0.004);
  // Delicate vertical leaded glazing bars down center of each lancet
  for (const side of [-1, 1]) {
    b.addBox(side * 0.25 - 0.009, 0.165, trZ0 + 0.014, side * 0.25 + 0.009, 1.54, trZ1 - 0.008);
  }

  // Twin pointed sub-arches springing from y = 1.24 over left & right lancets (cx = ±0.255)
  for (const side of [-1, 1]) {
    addPointedArchRingZ(b, side * 0.255, 1.24, 0.215, 0.29, 0.034, trZ0, trZ1, 5);
  }

  // Chamfered Trefoil Tracery Rosette nested in upper pointed arch head (cx = 0, cy = 1.695)
  const roseY = 1.695;
  addArchRingZ(b, 0, roseY, 0.140, 0.175, trZ0, trZ1, 0, Math.PI * 2, 14, false);
  // Three cusped trefoil inner lobes arranged at 90°, 210°, 330°
  for (let i = 0; i < 3; i++) {
    const a = Math.PI * 0.5 + (i * Math.PI * 2) / 3;
    const lx = Math.cos(a) * 0.068;
    const ly = roseY + Math.sin(a) * 0.068;
    addArchRingZ(b, lx, ly, 0.056, 0.078, trZ0 + 0.006, trZ1 - 0.004, a - 1.9, a + 1.9, 6, true);
  }
  // Tiny connecting tracery struts linking sub-arches and trefoil ring to main arch
  addStrut(b, [0, 1.35, (trZ0 + trZ1) * 0.5], [0, roseY - 0.145, (trZ0 + trZ1) * 0.5], 0.018, 4, true);

  return b.build();
}

// ============================================================================
// 3. 1920s Art Deco Stepped Ziggurat Window (`win_hist_art_deco_stepped`)
// ============================================================================

function generateArtDecoSteppedWindow(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.45 x 2.00 x 0.44 | x: -0.725..+0.725, y: 0..2.00, z: -0.28..+0.16
  const hw = 0.725;
  const openHW = 0.525;

  // 1. Stepped Geometric Art Deco Stone Sill (y: 0.0..0.115)
  const sillProfile: Vec2[] = [
    [0.030, -0.275],
    [0.030, 0.085],
    [0.055, 0.118],
    [0.085, 0.152],
    [0.105, 0.152],
    [0.115, 0.025],
    [0.115, -0.275],
  ];
  addExtrudedProfileX(b, -hw, hw, sillProfile, true);
  // Central stepped Deco apron drop beneath sill
  b.addBox(-0.26, 0.015, 0.04, 0.26, 0.055, 0.125);
  b.addBox(-0.14, 0.00, 0.05, 0.14, 0.040, 0.145);

  // 2. Fluted Vertical Art Deco Side Piers (y: 0.11..1.72)
  for (const side of [-1, 1]) {
    // Deep recessed jamb return back to embedDepth
    b.addBox(
      side > 0 ? openHW : -openHW - 0.18,
      0.11,
      -0.28,
      side > 0 ? openHW + 0.18 : -openHW,
      1.72,
      0.015
    );
    // 3 stepped vertical Deco speed-ribs stepping proud outward
    const xBase = side * openHW;
    for (let s = 0; s < 3; s++) {
      const wOff0 = s * 0.062;
      const wOff1 = wOff0 + 0.048;
      const zFront = 0.055 + s * 0.028;
      const yTop = 1.72 + (2 - s) * 0.03;
      const xA = xBase + side * wOff0;
      const xB = xBase + side * wOff1;
      b.addBox(Math.min(xA, xB), 0.11, 0.01, Math.max(xA, xB), yTop, zFront);
    }
    // Horizontal geometric speed-line bands near pier capital & base
    for (const bandY of [0.22, 0.27, 1.56, 1.62]) {
      b.addBox(
        side > 0 ? openHW : -hw,
        bandY,
        0.04,
        side > 0 ? hw : -openHW,
        bandY + 0.022,
        0.132
      );
    }
  }
  // Recessed head jamb liner
  b.addBox(-openHW - 0.06, 1.67, -0.28, openHW + 0.06, 1.72, 0.02);

  // 3. Stepped Ziggurat Stone Lintel Crown (y: 1.68..2.00)
  // Full 4-tier setback ziggurat silhouette
  b.addBox(-hw, 1.68, -0.26, hw, 1.79, 0.105);
  b.addBox(-0.54, 1.79, -0.22, 0.54, 1.865, 0.128);
  b.addBox(-0.34, 1.865, -0.18, 0.34, 1.935, 0.146);
  b.addBox(-0.16, 1.935, -0.12, 0.16, 2.000, 0.160);

  // Decorative proud Deco vertical center ribs & chevron relief on ziggurat face
  for (const rx of [-0.08, 0.0, 0.08]) {
    b.addBox(rx - 0.014, 1.70, 0.10, rx + 0.014, 1.985, 0.158);
  }
  for (const rx of [-0.42, -0.24, 0.24, 0.42]) {
    b.addBox(rx - 0.014, 1.70, 0.10, rx + 0.014, 1.855, 0.138);
  }
  // Bold stepped lintel fascia chevron accent
  addDiagonalBarZ(b, -0.32, 1.73, 0.0, 1.86, 0.016, 0.125, 0.148);
  addDiagonalBarZ(b, 0.32, 1.73, 0.0, 1.86, 0.016, 0.125, 0.148);

  // 4. Geometric Chevron Transom Grille (y: 1.36..1.67, z: -0.11..-0.065)
  // Bold ribbed Deco transom bar
  b.addBox(-openHW - 0.02, 1.32, -0.18, openHW + 0.02, 1.375, 0.045);
  b.addBox(-openHW - 0.02, 1.336, 0.035, openHW + 0.02, 1.358, 0.072);

  const gY0 = 1.375;
  const gY1 = 1.668;
  const gZ0 = -0.105;
  const gZ1 = -0.072;
  // Transom steel perimeter
  b.addBox(-openHW, gY0, gZ0, -openHW + 0.026, gY1, gZ1);
  b.addBox(openHW - 0.026, gY0, gZ0, openHW, gY1, gZ1);
  b.addBox(-openHW, gY1 - 0.024, gZ0, openHW, gY1, gZ1);

  // Nested geometric V-chevrons spanning transom opening
  const bays = 4;
  const bayW = (openHW * 2 - 0.052) / bays;
  const startX = -openHW + 0.026;
  for (let i = 0; i < bays; i++) {
    const bx0 = startX + i * bayW;
    const bx1 = bx0 + bayW;
    const bMid = (bx0 + bx1) * 0.5;
    // Outer upward chevron
    addDiagonalBarZ(b, bx0, gY0 + 0.01, bMid, gY1 - 0.024, 0.010, gZ0, gZ1);
    addDiagonalBarZ(b, bMid, gY1 - 0.024, bx1, gY0 + 0.01, 0.010, gZ0, gZ1);
    // Inner nested chevron
    addDiagonalBarZ(b, bx0 + 0.04, gY0 + 0.01, bMid, gY1 - 0.105, 0.008, gZ0, gZ1);
    addDiagonalBarZ(b, bMid, gY1 - 0.105, bx1 - 0.04, gY0 + 0.01, 0.008, gZ0, gZ1);
    // Vertical bay divider
    if (i > 0) {
      b.addBox(bx0 - 0.009, gY0, gZ0, bx0 + 0.009, gY1 - 0.02, gZ1);
    }
  }

  // 5. Recessed Steel Casements (y: 0.115..1.32, z: -0.165..-0.115)
  const sZ0 = -0.162;
  const sZ1 = -0.122;
  const cY0 = 0.115;
  const cY1 = 1.320;
  // Steel outer frame + crisp central steel T-mullion
  b.addBox(-openHW, cY0, sZ0, -openHW + 0.028, cY1, sZ1);
  b.addBox(openHW - 0.028, cY0, sZ0, openHW, cY1, sZ1);
  b.addBox(-openHW, cY0, sZ0, openHW, cY0 + 0.032, sZ1);
  b.addBox(-0.022, cY0, sZ0 - 0.006, 0.022, cY1, sZ1 + 0.014);

  // Twin steel casement leaves with horizontal Art Deco glazing bands
  for (const side of [-1, 1]) {
    const lx0 = side < 0 ? -openHW + 0.032 : 0.026;
    const lx1 = side < 0 ? -0.026 : openHW - 0.032;
    const stW = 0.024;
    b.addBox(lx0, cY0 + 0.03, sZ0 + 0.004, lx0 + stW, cY1 - 0.01, sZ1);
    b.addBox(lx1 - stW, cY0 + 0.03, sZ0 + 0.004, lx1, cY1 - 0.01, sZ1);
    b.addBox(lx0 + stW, cY0 + 0.03, sZ0 + 0.004, lx1 - stW, cY0 + 0.056, sZ1);
    b.addBox(lx0 + stW, cY1 - 0.034, sZ0 + 0.004, lx1 - stW, cY1 - 0.01, sZ1);
    // 3 horizontal slender steel muntin bars per leaf
    for (let r = 1; r <= 3; r++) {
      const ry = cY0 + 0.056 + (r / 4) * (cY1 - cY0 - 0.09);
      b.addBox(lx0 + stW, ry - 0.008, sZ0 + 0.008, lx1 - stW, ry + 0.008, sZ1 - 0.002);
    }
    // Deco lever handle
    const hx = side < 0 ? lx1 - 0.014 : lx0 + 0.014;
    b.addBox(hx - 0.007, 0.65, sZ0 - 0.024, hx + 0.007, 0.75, sZ0 + 0.004);
  }

  return b.build();
}

// ============================================================================
// 4. Circular Bull's-Eye Attic Oculus Window (`win_hist_attic_oculus`)
// ============================================================================

function generateAtticOculusWindow(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.25 x 1.25 x 0.42 | x: -0.625..+0.625, y: 0..1.25, z: -0.26..+0.16
  const cy = 0.625;

  // 1. Ringed Molded Stone Surround (concentric stepped circular archivolts)
  // Deep embedded masonry drum sleeve
  addArchRingZ(b, 0, cy, 0.415, 0.495, -0.26, 0.035, 0, Math.PI * 2, 20, false);
  // Mid bolection stone molding ring
  addArchRingZ(b, 0, cy, 0.435, 0.540, 0.015, 0.088, 0, Math.PI * 2, 20, false);
  // Proud outer torus-stepped stone trim ring
  addArchRingZ(b, 0, cy, 0.505, 0.578, 0.045, 0.125, 0, Math.PI * 2, 20, false);
  // Inner crisp reveal bead ring
  addArchRingZ(b, 0, cy, 0.395, 0.425, -0.11, -0.04, 0, Math.PI * 2, 16, false);

  // 2. Four Cardinal Keystone Blocks (12, 3, 6, 9 o'clock reaching exact outer bounds)
  // Top (12 o'clock) & Bottom (6 o'clock) trapezoidal keystones
  for (const dirY of [-1, 1]) {
    const innerY = cy + dirY * 0.415;
    const outerY = cy + dirY * 0.622;
    const wIn = 0.078;
    const wOut = 0.112;
    const pts: Vec2[] =
      dirY > 0
        ? [
            [-wIn, innerY],
            [wIn, innerY],
            [wOut, outerY],
            [-wOut, outerY],
          ]
        : [
            [-wOut, outerY],
            [wOut, outerY],
            [wIn, innerY],
            [-wIn, innerY],
          ];
    addExtrudedProfileZ(b, -0.02, 0.145, pts, true);
    // Front raised chamfer boss on keystone
    const bPts: Vec2[] =
      dirY > 0
        ? [
            [-wIn * 0.72, innerY + 0.02],
            [wIn * 0.72, innerY + 0.02],
            [wOut * 0.72, outerY - 0.018],
            [-wOut * 0.72, outerY - 0.018],
          ]
        : [
            [-wOut * 0.72, outerY + 0.018],
            [wOut * 0.72, outerY + 0.018],
            [wIn * 0.72, innerY - 0.02],
            [-wIn * 0.72, innerY - 0.02],
          ];
    addExtrudedProfileZ(b, 0.140, 0.160, bPts, true);
  }

  // Left (9 o'clock) & Right (3 o'clock) cardinal keystones
  for (const dirX of [-1, 1]) {
    const innerX = dirX * 0.415;
    const outerX = dirX * 0.622;
    const hIn = 0.072;
    const hOut = 0.104;
    const pts: Vec2[] =
      dirX > 0
        ? [
            [innerX, cy - hIn],
            [outerX, cy - hOut],
            [outerX, cy + hOut],
            [innerX, cy + hIn],
          ]
        : [
            [outerX, cy - hOut],
            [innerX, cy - hIn],
            [innerX, cy + hIn],
            [outerX, cy + hOut],
          ];
    addExtrudedProfileZ(b, -0.02, 0.145, pts, true);
    const bPts: Vec2[] =
      dirX > 0
        ? [
            [innerX + 0.02, cy - hIn * 0.72],
            [outerX - 0.018, cy - hOut * 0.72],
            [outerX - 0.018, cy + hOut * 0.72],
            [innerX + 0.02, cy + hIn * 0.72],
          ]
        : [
            [outerX + 0.018, cy - hOut * 0.72],
            [innerX - 0.02, cy - hIn * 0.72],
            [innerX - 0.02, cy + hIn * 0.72],
            [outerX + 0.018, cy + hOut * 0.72],
          ];
    addExtrudedProfileZ(b, 0.140, 0.158, bPts, true);
  }

  // 3. Recessed Circular Sash & 8-Spoke Wheel Mullions (z: -0.155..-0.105)
  const sZ0 = -0.155;
  const sZ1 = -0.105;
  const sZM = (sZ0 + sZ1) * 0.5;
  // Circular timber sash frame
  addArchRingZ(b, 0, cy, 0.355, 0.415, sZ0, sZ1, 0, Math.PI * 2, 18, false);
  // Central oculus wheel hub ring + rosette center boss
  addArchRingZ(b, 0, cy, 0.072, 0.112, sZ0 + 0.005, sZ1 - 0.004, 0, Math.PI * 2, 12, false);
  addHorizontalCylinderZ(b, 0, cy, sZ0 + 0.01, sZ1 + 0.006, 0.042, 0.032, 10, true);

  // 8 Radial Spoke Mullions at 45-degree intervals
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const isCardinal = i % 2 === 0;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(
      b,
      [ca * 0.105, cy + sa * 0.105, sZM],
      [ca * 0.365, cy + sa * 0.365, sZM],
      isCardinal ? 0.015 : 0.011,
      4,
      true
    );
  }

  return b.build();
}

// ============================================================================
// 5. Semicircular Thermal / Lunette Window (`win_hist_attic_lunette`)
// ============================================================================

function generateAtticLunetteWindow(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.65 x 1.15 x 0.42 | x: -0.825..+0.825, y: 0..1.15, z: -0.26..+0.16
  const hw = 0.825;
  const springY = 0.22;

  // 1. Stepped Molded Stone Sill & Paired Impost Blocks (y: 0.0..0.24)
  const sillProfile: Vec2[] = [
    [0.025, -0.26],
    [0.025, 0.070],
    [0.014, 0.085],
    [0.028, 0.098],
    [0.028, 0.145],
    [0.075, 0.155],
    [0.102, 0.142],
    [0.135, 0.020],
    [0.140, -0.26],
  ];
  addExtrudedProfileX(b, -hw, hw, sillProfile, true);
  // Lower stepped stone sill apron bed-mold & lug brackets
  b.addBox(-hw + 0.04, 0.0, 0.02, hw - 0.04, 0.032, 0.10);
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.70, 0.185, 0.042, 0.24, 0.088, 0.175, 0.007);
  }

  // 2. Semicircular Arch Barrel & 11 Radial Stone Voussoirs (centered at (0, 0.22))
  // Deep embedded masonry arch liner
  addArchRingZ(b, 0, springY, 0.60, 0.71, -0.26, 0.035, 0, Math.PI, 18, true);
  // Outer continuous hood molding behind voussoirs
  addArchRingZ(b, 0, springY, 0.75, 0.815, 0.02, 0.095, 0, Math.PI, 18, true);

  // 11 Distinct Radial Stone Voussoir Wedge Blocks (0..PI) with prominent keystone at i=5
  const numVoussoirs = 11;
  const gap = 0.018;
  for (let i = 0; i < numVoussoirs; i++) {
    const isKey = i === 5;
    const isAlt = i % 2 === 0;
    const a0 = (i / numVoussoirs) * Math.PI + gap;
    const a1 = ((i + 1) / numVoussoirs) * Math.PI - gap;
    const rIn = isKey ? 0.595 : 0.62;
    const rOut = isKey ? 0.925 : isAlt ? 0.825 : 0.785;
    const zF = isKey ? 0.160 : isAlt ? 0.132 : 0.112;
    addArchRingZ(b, 0, springY, rIn, rOut, 0.02, zF, a0, a1, isKey ? 2 : 1, true);
  }

  // 3. Recessed Semicircular Sash, Thermal Vertical Mullions & Radial Fanlight Bars
  const sZ0 = -0.148;
  const sZ1 = -0.098;
  const sZM = (sZ0 + sZ1) * 0.5;
  // Horizontal bottom sash rail + semicircular perimeter sash frame
  b.addBox(-0.62, 0.14, sZ0, 0.62, springY + 0.022, sZ1);
  addArchRingZ(b, 0, springY, 0.555, 0.615, sZ0, sZ1, 0, Math.PI, 16, true);

  // Inner concentric fanlight semicircle hub ring
  addArchRingZ(b, 0, springY, 0.245, 0.285, sZ0 + 0.006, sZ1 - 0.004, 0, Math.PI, 12, true);

  // 2 Classic Thermal/Diocletian Vertical Mullions at x = ±0.265
  for (const side of [-1, 1]) {
    const mx = side * 0.265;
    const topY = springY + Math.sqrt(Math.max(0.01, 0.565 * 0.565 - mx * mx));
    b.addBox(mx - 0.020, springY + 0.015, sZ0 + 0.002, mx + 0.020, topY, sZ1);
  }
  // Center horizontal crossbar across mid thermal bay
  b.addBox(-0.265, springY + 0.255, sZ0 + 0.010, 0.265, springY + 0.280, sZ1 - 0.004);

  // 5 Radial Fanlight Bars radiating from inner semicircle to outer sash rim
  for (const deg of [28, 58, 90, 122, 152]) {
    const a = (deg * Math.PI) / 180;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(
      b,
      [ca * 0.275, springY + sa * 0.275, sZM],
      [ca * 0.568, springY + sa * 0.568, sZM],
      0.011,
      4,
      true
    );
  }

  return b.build();
}

// ============================================================================
// 6. Richardsonian Romanesque Triple-Arched Arcade Window (`win_hist_triple_arched`)
// ============================================================================

function generateTripleArchedWindow(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.85 x 1.95 x 0.44 | x: -0.925..+0.925, y: 0..1.95, z: -0.28..+0.16
  const hw = 0.925;
  const springY = 1.40;
  const bayCenters = [-0.55, 0.0, 0.55];
  const archRIn = 0.205;
  const archROut = 0.275;

  // 1. Heavy Romanesque Stepped Stone Sill & Column Plinth Pads (y: 0.0..0.145)
  const sillProfile: Vec2[] = [
    [0.025, -0.28],
    [0.025, 0.075],
    [0.012, 0.095],
    [0.032, 0.115],
    [0.032, 0.155],
    [0.095, 0.160],
    [0.125, 0.140],
    [0.145, 0.020],
    [0.145, -0.28],
  ];
  addExtrudedProfileX(b, -hw, hw, sillProfile, true);
  // Stout sill lug plinths under outer piers & twin colonnettes
  for (const px of [-0.84, -0.275, 0.275, 0.84]) {
    b.addBox(px - 0.085, 0.0, 0.01, px + 0.085, 0.038, 0.135);
  }

  // 2. Heavy Outer Jamb Piers & Twin Stubby Cylindrical Colonnettes (y: 0.14..1.40)
  for (const side of [-1, 1]) {
    const xInner = side > 0 ? 0.755 : -0.915;
    const xOuter = side > 0 ? 0.915 : -0.755;
    b.addBox(xInner, 0.14, -0.28, xOuter, 1.80, 0.085);
    // Outer rusticated/stepped impost capital at springY
    b.addBeveledBox(side * 0.835, springY - 0.035, 0.055, 0.18, 0.085, 0.145, 0.007);
  }

  // Twin Stubby Cylindrical Romanesque Colonnettes at x = ±0.275 with Cushion Capitals
  for (const cx of [-0.275, 0.275]) {
    // Deep recessed mullion pier backing behind colonnette
    b.addBox(cx - 0.068, 0.14, -0.28, cx + 0.068, springY, -0.055);
    // Square plinth & molded Attic base
    b.addBox(cx - 0.088, 0.145, -0.06, cx + 0.088, 0.225, 0.115);
    b.addCylinder(cx, 0.025, 0.225, 0.275, 0.078, 0.066, 8);
    // Stubby cylindrical stone shaft
    b.addCylinder(cx, 0.025, 0.275, 1.155, 0.064, 0.062, 8);
    // Astragal necking collar
    b.addCylinder(cx, 0.025, 1.155, 1.190, 0.072, 0.072, 8);
    // Romanesque Cushion Capital (flared lower cushion + thick beveled square abacus)
    b.addCylinder(cx, 0.025, 1.190, 1.325, 0.062, 0.095, 8);
    b.addBox(cx - 0.098, 1.295, -0.065, cx + 0.098, 1.355, 0.125);
    b.addBox(cx - 0.110, 1.355, -0.075, cx + 0.110, 1.415, 0.138);
  }

  // 3. Triple-Arched Romanesque Arcade, Spandrels & Rosettes (y: 1.40..1.79)
  for (const bx of bayCenters) {
    // Embedded arch barrel liner
    addArchRingZ(b, bx, springY, archRIn, archROut, -0.28, 0.045, 0, Math.PI, 9, true);
    // Stepped projecting Romanesque archivolt ring
    addArchRingZ(b, bx, springY, archRIn + 0.012, archROut, 0.04, 0.105, 0, Math.PI, 9, true);
    // Crown keystone block on each of the 3 arches
    b.addBox(bx - 0.036, springY + archRIn, 0.04, bx + 0.036, springY + archROut + 0.045, 0.132);
  }

  // Recessed Arch Spandrel Backing Wall (fills triangles between the 3 arches cleanly)
  for (const spX of [-0.275, 0.275]) {
    const spPts: Vec2[] = [
      [spX - 0.065, springY + 0.02],
      [spX + 0.065, springY + 0.02],
      [spX + 0.23, 1.785],
      [spX - 0.23, 1.785],
    ];
    addExtrudedProfileZ(b, -0.26, 0.032, spPts, true);
    // Carved Romanesque sunken rosette medallion in each inner spandrel
    addHorizontalCylinderZ(b, spX, 1.675, 0.030, 0.068, 0.056, 0.046, 8, true);
  }
  // Outer corner spandrels
  for (const side of [-1, 1]) {
    const xA = side * 0.55;
    const xB = side * 0.85;
    const spOuter: Vec2[] =
      side > 0
        ? [
            [xB, springY + 0.02],
            [xB, 1.785],
            [xA, 1.785],
            [xA + 0.23, springY + 0.14],
          ]
        : [
            [xB, springY + 0.02],
            [xA - 0.23, springY + 0.14],
            [xA, 1.785],
            [xB, 1.785],
          ];
    addExtrudedProfileZ(b, -0.26, 0.032, spOuter, true);
  }

  // 4. Continuous Romanesque Hood Cornice & Corbel-Table Billet Blocks (y: 1.78..1.95)
  const corniceProfile: Vec2[] = [
    [1.775, -0.26],
    [1.775, 0.075],
    [1.815, 0.095],
    [1.855, 0.132],
    [1.915, 0.158],
    [1.946, 0.148],
    [1.950, -0.26],
  ];
  addExtrudedProfileX(b, -hw, hw, corniceProfile, true);
  for (let i = 0; i < 11; i++) {
    const bx = -0.80 + (i / 10) * 1.60;
    b.addBox(bx - 0.026, 1.742, 0.055, bx + 0.026, 1.785, 0.105);
  }

  // 5. Recessed Arched Window Sashes in all 3 Arcade Bays (z: -0.16..-0.11)
  const sZ0 = -0.155;
  const sZ1 = -0.112;
  for (const bx of bayCenters) {
    const bHW = archRIn - 0.005;
    b.addBox(bx - bHW, 0.145, sZ0, bx - bHW + 0.028, springY, sZ1);
    b.addBox(bx + bHW - 0.028, 0.145, sZ0, bx + bHW, springY, sZ1);
    b.addBox(bx - bHW, 0.145, sZ0, bx + bHW, 0.195, sZ1);
    // Horizontal meeting rail + transom rail at springY
    b.addBox(bx - bHW + 0.024, 0.78, sZ0, bx + bHW - 0.024, 0.816, sZ1 + 0.010);
    b.addBox(bx - bHW + 0.024, springY - 0.024, sZ0, bx + bHW - 0.024, springY + 0.012, sZ1 + 0.008);
    // Delicate vertical muntin bar
    b.addBox(bx - 0.009, 0.195, sZ0 + 0.008, bx + 0.009, springY + archRIn - 0.02, sZ1 - 0.004);
    // Semicircular arched sash head
    addArchRingZ(b, bx, springY, bHW - 0.028, bHW, sZ0, sZ1, 0, Math.PI, 8, true);
  }

  return b.build();
}

// ============================================================================
// 7. Sweeping Copper-Clad Eyebrow Mansard Dormer (`dormer_hist_eyebrow`)
// ============================================================================

function generateEyebrowDormer(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.50 x 1.55 x 1.15 | x: -0.75..+0.75, y: 0..1.55, z: -0.55..+0.60
  const hw = 0.75;
  const zBack = -0.55;
  const zFrontWall = 0.34;
  const zEave = 0.585;

  // Eyebrow smooth cosine bell curve: yBase = 0.12, peakY = 1.48 (outer roof top ~1.545)
  const eyebrowY = (x: number, peakH: number, spanHW: number): number => {
    const u = Math.max(-1, Math.min(1, x / spanHW));
    return 0.11 + peakH * (0.5 + 0.5 * Math.cos(Math.PI * u));
  };

  // 1. Solid Dormer Base Apron, Molded Sill & Recessed Interior Cavity Backing
  b.addBox(-hw, 0.0, zBack, hw, 0.115, 0.38);
  const sillProfile: Vec2[] = [
    [0.035, 0.16],
    [0.035, 0.45],
    [0.060, 0.52],
    [0.105, 0.54],
    [0.135, 0.51],
    [0.145, 0.16],
  ];
  addExtrudedProfileX(b, -0.58, 0.58, sillProfile, true);

  // Solid recessed interior dark cavity wall behind the oval window (prevents see-through holes)
  const cavityPts: Vec2[] = [];
  const cavSegs = 18;
  for (let i = 0; i <= cavSegs; i++) {
    const x = -0.68 + (i / cavSegs) * 1.36;
    cavityPts.push([x, eyebrowY(x, 1.24, 0.70)]);
  }
  cavityPts.push([0.68, 0.11]);
  cavityPts.push([-0.68, 0.11]);
  addExtrudedProfileZ(b, zBack, 0.18, cavityPts, true);

  // 2. Sweeping Curved Copper-Clad Eyebrow Hood Shell (lofted front-to-back with flared eave)
  const roofSegs = 20;
  const outerShellPts: Vec2[] = [];
  // Top outer eyebrow contour (left -> right)
  for (let i = 0; i <= roofSegs; i++) {
    const x = -hw + (i / roofSegs) * (hw * 2);
    outerShellPts.push([x, eyebrowY(x, 1.41, hw)]);
  }
  // Underside inner eyebrow soffit contour (right -> left)
  for (let i = roofSegs; i >= 0; i--) {
    const x = -hw + (i / roofSegs) * (hw * 2);
    const thick = 0.068 + 0.045 * (0.5 + 0.5 * Math.cos(Math.PI * (x / hw)));
    outerShellPts.push([x, Math.max(0.055, eyebrowY(x, 1.41, hw) - thick)]);
  }
  addExtrudedProfileZ(b, zBack, zEave, outerShellPts, true);

  // Rolled copper front fascia molding bead following the eyebrow overhang lip
  for (let i = 0; i < roofSegs; i++) {
    const span = hw - 0.018;
    const x0 = -span + (i / roofSegs) * (span * 2);
    const x1 = -span + ((i + 1) / roofSegs) * (span * 2);
    const y0 = eyebrowY(x0, 1.41, hw);
    const y1 = eyebrowY(x1, 1.41, hw);
    addStrut(b, [x0, y0, zEave - 0.008], [x1, y1, zEave - 0.008], 0.017, 5, false);
  }

  // 3. Standing-Seam Copper Roof Ribs (7 crisp longitudinal ribs across the eyebrow hood)
  for (let r = -3; r <= 3; r++) {
    const rx = (r / 4) * hw;
    const ry = eyebrowY(rx, 1.41, hw);
    const ribH = 0.026;
    b.addBox(rx - 0.011, ry - 0.008, zBack + 0.02, rx + 0.011, ry + ribH, zEave - 0.015);
  }

  // 4. Front Dormer Spandrel Wall Frame & Recessed Oval/Arched Multi-Pane Window
  // Recessed elliptical/arched casing surrounding the window opening
  const winHW = 0.45;
  const winH = 0.96;
  const winY0 = 0.145;
  const frameSegs = 14;
  // Build arched casing band in XY at z: 0.25..0.38
  for (let i = 0; i < frameSegs; i++) {
    const a0 = (i / frameSegs) * Math.PI;
    const a1 = ((i + 1) / frameSegs) * Math.PI;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const ix0 = c0 * winHW;
    const iy0 = winY0 + s0 * winH;
    const ix1 = c1 * winHW;
    const iy1 = winY0 + s1 * winH;

    const ox0 = c0 * (winHW + 0.075);
    const oy0 = winY0 + s0 * (winH + 0.085);
    const ox1 = c1 * (winHW + 0.075);
    const oy1 = winY0 + s1 * (winH + 0.085);

    const z0 = 0.24;
    const z1 = zFrontWall + 0.05;
    b.addQuad([ox0, oy0, z0], [ox1, oy1, z0], [ox1, oy1, z1], [ox0, oy0, z1]);
    b.addQuad([ix1, iy1, z0], [ix0, iy0, z0], [ix0, iy0, z1], [ix1, iy1, z1]);
    b.addQuad([ix0, iy0, z1], [ox0, oy0, z1], [ox1, oy1, z1], [ix1, iy1, z1]);
    b.addQuad([ox0, oy0, z0], [ix0, iy0, z0], [ix1, iy1, z0], [ox1, oy1, z0]);
  }

  // Recessed multi-pane arched sash mullions (z: 0.21..0.26)
  const sZ0 = 0.21;
  const sZ1 = 0.26;
  b.addBox(-winHW, winY0, sZ0, winHW, winY0 + 0.042, sZ1);
  // 3 vertical muntins clipped to ellipse height
  for (const mx of [-0.22, 0.0, 0.22]) {
    const t = Math.sqrt(Math.max(0.01, 1 - (mx / winHW) * (mx / winHW)));
    const topY = winY0 + winH * t;
    b.addBox(mx - 0.011, winY0 + 0.038, sZ0, mx + 0.011, topY, sZ1);
  }
  // 2 horizontal curved-clipped muntin bars
  for (const frac of [0.34, 0.66]) {
    const my = winY0 + winH * frac;
    const spanX = winHW * Math.sqrt(Math.max(0.01, 1 - frac * frac));
    b.addBox(-spanX, my - 0.011, sZ0, spanX, my + 0.011, sZ1);
  }

  return b.build();
}

// ============================================================================
// 8. Second Empire Arched-Pediment Mansard Dormer (`dormer_hist_arched_pediment`)
// ============================================================================

function generateArchedPedimentDormer(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.48 x 2.15 x 1.15 | x: -0.74..+0.74, y: 0..2.15, z: -0.55..+0.60
  const zBack = -0.55;
  const zFrontWall = 0.36;
  const cheekX = 0.46;

  // 1. Solid Dormer Cheek Walls, Standing-Seam Zinc Ribs & Recessed Cavity
  for (const side of [-1, 1]) {
    b.addBox(side * cheekX - 0.045, 0.02, zBack, side * cheekX + 0.045, 1.38, zFrontWall);
    // Raised standing-seam zinc cheek ribs
    for (const sz of [-0.36, -0.14, 0.08]) {
      const rx = side * (cheekX + 0.052);
      b.addBox(rx - 0.009, 0.08, sz - 0.014, rx + 0.009, 1.32, sz + 0.014);
    }
  }
  // Floor apron, dark cavity backplate, and ceiling deck
  b.addBox(-cheekX - 0.045, 0.0, zBack, cheekX + 0.045, 0.10, 0.40);
  b.addBox(-cheekX, 0.10, zBack, cheekX, 1.38, zBack + 0.08);
  b.addBox(-cheekX, 1.32, zBack, cheekX, 1.40, zFrontWall);

  // 2. Projecting Molded Sill Ledge with Paired Brackets (y: 0.02..0.13)
  const sillProfile: Vec2[] = [
    [0.030, 0.18],
    [0.030, 0.44],
    [0.052, 0.49],
    [0.102, 0.51],
    [0.125, 0.48],
    [0.132, 0.18],
  ];
  addExtrudedProfileX(b, -0.62, 0.62, sillProfile, true);
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.46, 0.024, 0.40, 0.11, 0.048, 0.12, 0.006);
  }

  // 3. Twin Scrolled Side Volute Buttresses & Slender Flanking Pilasters
  for (const side of [-1, 1] as const) {
    // S-curved Second Empire stone volutes reaching x = ±0.74
    addScrolledVolute(b, side * 0.48, 0.255, 0.13, 1.32, 0.22, 0.44, side);
    // Front miniature fluted pilaster framing the window
    addMiniFlutedPilaster(b, side * 0.43, 0.13, 1.32, 0.26, 0.44, 0.13, 2, 0.14, 0.13);
  }

  // 4. Recessed 6-Pane Window Frame (x: -0.36..+0.36, y: 0.13..1.30)
  const wHW = 0.36;
  const wY0 = 0.13;
  const wY1 = 1.30;
  const frameZ = 0.27;
  b.addBox(-wHW, wY0, frameZ - 0.055, -wHW + 0.046, wY1, frameZ + 0.055);
  b.addBox(wHW - 0.046, wY0, frameZ - 0.055, wHW, wY1, frameZ + 0.055);
  b.addBox(-wHW, wY1 - 0.052, frameZ - 0.055, wHW, wY1, frameZ + 0.055);
  b.addBox(-wHW, wY0, frameZ - 0.055, wHW, wY0 + 0.052, frameZ + 0.055);

  // Recessed 6-pane sash (2 columns x 3 rows)
  const sZ0 = 0.215;
  const sZ1 = 0.262;
  const sHW = wHW - 0.044;
  b.addBox(-sHW, wY0 + 0.045, sZ0, -sHW + 0.036, wY1 - 0.045, sZ1);
  b.addBox(sHW - 0.036, wY0 + 0.045, sZ0, sHW, wY1 - 0.045, sZ1);
  b.addBox(-sHW, wY1 - 0.082, sZ0, sHW, wY1 - 0.045, sZ1);
  b.addBox(-sHW, wY0 + 0.045, sZ0, sHW, wY0 + 0.092, sZ1);
  // Central vertical mullion & 2 horizontal muntin bars -> 6 panes
  b.addBox(-0.013, wY0 + 0.088, sZ0 + 0.004, 0.013, wY1 - 0.078, sZ1 + 0.006);
  for (const frac of [0.35, 0.67]) {
    const my = wY0 + 0.088 + frac * (wY1 - wY0 - 0.166);
    b.addBox(-sHW + 0.032, my - 0.011, sZ0 + 0.005, sHW - 0.032, my + 0.011, sZ1 + 0.004);
  }

  // 5. Horizontal Cornice Entablature with Dentils (y: 1.31..1.43)
  const corniceProfile: Vec2[] = [
    [1.31, zBack],
    [1.31, 0.44],
    [1.35, 0.48],
    [1.39, 0.53],
    [1.425, 0.545],
    [1.435, 0.525],
    [1.435, zBack],
  ];
  addExtrudedProfileX(b, -0.66, 0.66, corniceProfile, true);
  for (let i = 0; i < 7; i++) {
    const dx = -0.39 + (i / 6) * 0.78;
    b.addBox(dx - 0.020, 1.325, 0.44, dx + 0.020, 1.362, 0.488);
  }

  // 6. Semicircular Arched Pediment Hood, Barrel Roof & Carved Tympanum (y: 1.40..1.94)
  const archCY = 1.40;
  // Barrel vault roof shell extruded from zBack to z = +0.57
  addArchRingZ(b, 0, archCY, 0.42, 0.52, zBack, 0.565, 0, Math.PI, 16, true);
  // Proud projecting semicircular pediment arch cornice molding at front (z: 0.46..0.60)
  addArchRingZ(b, 0, archCY, 0.43, 0.555, 0.46, 0.598, 0, Math.PI, 16, true);
  // Solid recessed semicircular attic tympanum core (z: zBack..0.42)
  const tympPts: Vec2[] = [];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * Math.PI;
    tympPts.push([Math.cos(a) * 0.435, archCY + Math.sin(a) * 0.435]);
  }
  addExtrudedProfileZ(b, zBack, 0.42, tympPts, true);
  // Carved Beaux-Arts sunburst medallion in tympanum + keystone at pediment crown
  addHorizontalCylinderZ(b, 0, archCY + 0.185, 0.415, 0.468, 0.11, 0.095, 12, true);
  addHorizontalCylinderZ(b, 0, archCY + 0.185, 0.465, 0.490, 0.062, 0.042, 10, true);
  // Keystone crest crowning the arched pediment
  addExtrudedProfileZ(
    b,
    0.42,
    0.60,
    [
      [-0.056, 1.79],
      [0.056, 1.79],
      [0.080, 1.955],
      [-0.080, 1.955],
    ],
    true
  );

  // 7. Turned Beaux-Arts Urn Finial atop Arched Pediment (y: 1.92..2.15)
  b.addBox(-0.072, 1.90, 0.41, 0.072, 1.955, 0.55);
  b.addLathe(
    0,
    0.48,
    [
      [0.052, 1.952],
      [0.032, 1.972],
      [0.022, 1.992],
      [0.050, 2.028],
      [0.056, 2.055],
      [0.036, 2.082],
      [0.022, 2.098],
      [0.032, 2.114],
      [0.014, 2.132],
      [0.0, 2.150],
    ],
    10,
    false
  );

  return b.build();
}

// ============================================================================
// 9. Wide Twin-Window Gabled Dormer (`dormer_hist_double_gable`)
// ============================================================================

function generateDoubleGableDormer(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 2.10 x 2.05 x 1.15 | x: -1.05..+1.05, y: 0..2.05, z: -0.55..+0.60
  const zBack = -0.55;
  const zFrontWall = 0.35;
  const cheekX = 0.85;

  // 1. Wide Dormer Cheek Walls, Standing-Seam Ribs & Recessed Cavity
  for (const side of [-1, 1]) {
    b.addBox(side * cheekX - 0.048, 0.02, zBack, side * cheekX + 0.048, 1.32, zFrontWall);
    for (const sz of [-0.36, -0.14, 0.08]) {
      const rx = side * (cheekX + 0.054);
      b.addBox(rx - 0.009, 0.08, sz - 0.014, rx + 0.009, 1.26, sz + 0.014);
    }
  }
  // Floor apron, interior back wall, central divider wall, and ceiling deck
  b.addBox(-cheekX - 0.048, 0.0, zBack, cheekX + 0.048, 0.10, 0.40);
  b.addBox(-cheekX, 0.10, zBack, cheekX, 1.32, zBack + 0.08);
  b.addBox(-0.075, 0.10, zBack, 0.075, 1.32, zFrontWall);
  b.addBox(-cheekX, 1.26, zBack, cheekX, 1.34, zFrontWall);

  // 2. Continuous Molded Stone Sill with 3 Supporting Brackets (y: 0.0..0.13)
  const sillProfile: Vec2[] = [
    [0.030, 0.16],
    [0.030, 0.45],
    [0.052, 0.50],
    [0.102, 0.52],
    [0.124, 0.49],
    [0.132, 0.16],
  ];
  addExtrudedProfileX(b, -0.96, 0.96, sillProfile, true);
  for (const bx of [-0.82, 0.0, 0.82]) {
    b.addBeveledBox(bx, 0.022, 0.41, 0.12, 0.044, 0.12, 0.006);
  }

  // 3. Central Fluted Pilaster & Flanking Corner Pilasters (y: 0.13..1.28)
  addMiniFlutedPilaster(b, 0.0, 0.13, 1.28, 0.24, 0.445, 0.18, 3, 0.14, 0.13);
  for (const side of [-1, 1]) {
    addMiniFlutedPilaster(b, side * 0.82, 0.13, 1.28, 0.24, 0.435, 0.15, 2, 0.14, 0.13);
  }

  // 4. Twin Recessed Multi-Pane Windows (cx = -0.425 and +0.425, y: 0.13..1.26)
  for (const side of [-1, 1]) {
    const cx = side * 0.425;
    const wHW = 0.305;
    const wY0 = 0.13;
    const wY1 = 1.26;
    const fZ = 0.27;

    // Outer casing frame
    b.addBox(cx - wHW, wY0, fZ - 0.055, cx - wHW + 0.042, wY1, fZ + 0.055);
    b.addBox(cx + wHW - 0.042, wY0, fZ - 0.055, cx + wHW, wY1, fZ + 0.055);
    b.addBox(cx - wHW, wY1 - 0.048, fZ - 0.055, cx + wHW, wY1, fZ + 0.055);
    b.addBox(cx - wHW, wY0, fZ - 0.055, cx + wHW, wY0 + 0.048, fZ + 0.055);

    // Recessed 6-pane sash per window
    const sZ0 = 0.215;
    const sZ1 = 0.258;
    const sHW = wHW - 0.042;
    b.addBox(cx - sHW, wY0 + 0.044, sZ0, cx - sHW + 0.032, wY1 - 0.044, sZ1);
    b.addBox(cx + sHW - 0.032, wY0 + 0.044, sZ0, cx + sHW, wY1 - 0.044, sZ1);
    b.addBox(cx - sHW, wY1 - 0.078, sZ0, cx + sHW, wY1 - 0.044, sZ1);
    b.addBox(cx - sHW, wY0 + 0.044, sZ0, cx + sHW, wY0 + 0.086, sZ1);
    // Horizontal meeting rail + upper 2x2 muntin cross + lower vertical muntin
    const midY = (wY0 + wY1) * 0.5;
    b.addBox(cx - sHW + 0.028, midY - 0.014, sZ0, cx + sHW - 0.028, midY + 0.016, sZ1 + 0.010);
    b.addBox(cx - 0.010, wY0 + 0.082, sZ0 + 0.004, cx + 0.010, wY1 - 0.074, sZ1 + 0.002);
    const upMidY = (midY + wY1 - 0.074) * 0.5;
    b.addBox(cx - sHW + 0.028, upMidY - 0.009, sZ0 + 0.005, cx + sHW - 0.028, upMidY + 0.009, sZ1);
  }

  // 5. Horizontal Eave Cornice with Dentils (y: 1.27..1.36)
  const corniceProfile: Vec2[] = [
    [1.27, zBack],
    [1.27, 0.44],
    [1.305, 0.48],
    [1.345, 0.535],
    [1.365, 0.525],
    [1.365, zBack],
  ];
  addExtrudedProfileX(b, -0.98, 0.98, corniceProfile, true);
  for (let i = 0; i < 11; i++) {
    const dx = -0.80 + (i / 10) * 1.60;
    b.addBox(dx - 0.022, 1.278, 0.435, dx + 0.022, 1.312, 0.480);
  }

  // 6. Steep Pitched Gable Roof with Overhanging Eaves, Bargeboard Trim & Attic Vent
  const roofShell: Vec2[] = [
    [-1.05, 1.275],
    [-0.90, 1.325],
    [0.0, 1.815],
    [0.90, 1.325],
    [1.05, 1.275],
    [1.05, 1.312],
    [0.90, 1.368],
    [0.0, 1.868],
    [-0.90, 1.368],
    [-1.05, 1.312],
  ];
  addExtrudedProfileZ(b, zBack, 0.60, roofShell, true);

  // Solid gable attic core behind front tympanum
  addExtrudedProfileZ(
    b,
    zBack,
    0.38,
    [
      [-0.88, 1.35],
      [0.88, 1.35],
      [0.0, 1.82],
    ],
    true
  );

  // Decorative diamond gable attic louver frame in center of tympanum
  const ventY = 1.545;
  addExtrudedProfileZ(
    b,
    0.375,
    0.425,
    [
      [0.0, ventY - 0.115],
      [0.145, ventY],
      [0.0, ventY + 0.115],
      [-0.145, ventY],
    ],
    true
  );
  b.addBox(-0.075, ventY - 0.012, 0.42, 0.075, ventY + 0.012, 0.442);

  // Decorative Scalloped Bargeboard Trim along both raking eaves (z: 0.50..0.585)
  for (const side of [-1, 1]) {
    // Raking bargeboard fascia
    addDiagonalBarZ(b, side * 1.00, 1.275, 0.0, 1.815, 0.024, 0.515, 0.582);
    // 5 decorative scalloped bargeboard pendant teeth descending along each raking slope
    for (let k = 1; k <= 5; k++) {
      const t = k / 6;
      const px = side * (1.0 - t) * 0.94;
      const py = 1.285 + t * 0.505;
      b.addBox(px - 0.018, py - 0.055, 0.525, px + 0.018, py + 0.005, 0.572);
    }
  }
  // King-post gable brace & hanging apex pendant drop
  b.addBox(-0.022, 1.655, 0.515, 0.022, 1.825, 0.575);
  b.addCylinder(0, 0.545, 1.615, 1.665, 0.012, 0.026, 6);

  // Proud zinc ridge cap roll
  addHorizontalCylinderZ(b, 0, 1.872, zBack, 0.60, 0.026, 0.026, 8, true);

  // 7. Roof Ridge Spire Finial (y: 1.85..2.05)
  b.addLathe(
    0,
    0.535,
    [
      [0.044, 1.855],
      [0.036, 1.882],
      [0.020, 1.902],
      [0.038, 1.930],
      [0.034, 1.956],
      [0.015, 1.976],
      [0.022, 1.995],
      [0.009, 2.018],
      [0.0, 2.050],
    ],
    10,
    false
  );

  return b.build();
}

// ============================================================================
// 10. Parisian Bull's-Eye Oculus Mansard Dormer (`dormer_hist_bulls_eye`)
// ============================================================================

function generateBullsEyeDormer(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: 1.38 x 1.85 x 1.10 | x: -0.69..+0.69, y: 0..1.85, z: -0.52..+0.58
  const zBack = -0.52;
  const cy = 0.88;

  // 1. Mansard Pedestal Base Apron & Molded Stone Sill (y: 0.0..0.30)
  b.addBox(-0.50, 0.0, zBack, 0.50, 0.25, 0.38);
  const sillProfile: Vec2[] = [
    [0.165, 0.14],
    [0.165, 0.45],
    [0.195, 0.51],
    [0.248, 0.535],
    [0.285, 0.505],
    [0.295, 0.14],
  ];
  addExtrudedProfileX(b, -0.62, 0.62, sillProfile, true);
  // Paired stone sill console brackets beneath sill
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.44, 0.095, 0.40, 0.11, 0.15, 0.13, 0.007);
  }

  // 2. Scrolled Parisian Stone Volute Cheeks cradling the circular drum (x: ±0.43..±0.69)
  for (const side of [-1, 1] as const) {
    addScrolledVolute(b, side * 0.43, 0.26, 0.29, 1.18, 0.18, 0.43, side);
  }

  // 3. Cylindrical Dormer Drum Housing & Curved Zinc Dome Hood (centered at (0, 0.88))
  // Recessed interior dark cavity cylinder backplate
  addHorizontalCylinderZ(b, 0, cy, zBack, 0.16, 0.44, 0.44, 12, true);
  // Lower cheek transitions seating cylinder cleanly to pedestal apron
  b.addBox(-0.46, 0.25, zBack, 0.46, cy, 0.34);

  // Outer zinc barrel drum housing (z: -0.52..+0.42)
  addArchRingZ(b, 0, cy, 0.365, 0.495, zBack, 0.42, 0, Math.PI * 2, 14, false);

  // Curved Zinc Dome / Bell Roof Hood arching over upper half with tapered front dome brow
  const domeRings = [
    { z0: zBack, z1: 0.28, rIn: 0.485, rOut: 0.562 },
    { z0: 0.28, z1: 0.545, rIn: 0.465, rOut: 0.556 },
  ];
  for (const ring of domeRings) {
    addArchRingZ(b, 0, cy, ring.rIn, ring.rOut, ring.z0, ring.z1, -0.06 * Math.PI, 1.06 * Math.PI, 12, true);
  }

  // 5 Raised Standing-Seam Zinc Ribs running longitudinally over the curved dome hood
  for (const deg of [22, 56, 90, 124, 158]) {
    const a = (deg * Math.PI) / 180;
    const rx = Math.cos(a) * 0.564;
    const ry = cy + Math.sin(a) * 0.564;
    addStrut(b, [rx, ry, zBack + 0.02], [rx, ry, 0.535], 0.015, 4, true);
  }

  // 4. Circular Molded Stone Oculus Surround, Keystone Crown & Acorn Finial
  // Stepped front circular stone architrave rings
  addArchRingZ(b, 0, cy, 0.365, 0.465, 0.34, 0.495, 0, Math.PI * 2, 14, false);
  addArchRingZ(b, 0, cy, 0.445, 0.520, 0.38, 0.535, 0, Math.PI * 2, 14, false);

  // Bold Keystone Crown at 12 o'clock (y: 1.25..1.54, z: 0.36..0.58)
  addExtrudedProfileZ(
    b,
    0.36,
    0.565,
    [
      [-0.072, 1.25],
      [0.072, 1.25],
      [0.108, 1.525],
      [-0.108, 1.525],
    ],
    true
  );
  // Front boss on keystone crown + bottom 6-o'clock apron block
  b.addBeveledBox(0, 1.40, 0.545, 0.125, 0.19, 0.070, 0.008);
  b.addBeveledBox(0, 0.385, 0.485, 0.145, 0.125, 0.115, 0.007);

  // Turned Parisian Zinc Acorn/Flame Finial atop dome crest (y: 1.48..1.85)
  b.addLathe(
    0,
    0.43,
    [
      [0.056, 1.48],
      [0.044, 1.52],
      [0.024, 1.555],
      [0.052, 1.615],
      [0.058, 1.665],
      [0.038, 1.720],
      [0.018, 1.755],
      [0.026, 1.785],
      [0.011, 1.815],
      [0.0, 1.850],
    ],
    8,
    false
  );

  // 5. Recessed Spoke-Mullioned Round Sash (z: 0.24..0.32)
  const sZ0 = 0.245;
  const sZ1 = 0.310;
  const sZM = (sZ0 + sZ1) * 0.5;
  addArchRingZ(b, 0, cy, 0.315, 0.372, sZ0, sZ1, 0, Math.PI * 2, 14, false);
  // Central hub ring & turned boss
  addArchRingZ(b, 0, cy, 0.062, 0.100, sZ0 + 0.004, sZ1 - 0.002, 0, Math.PI * 2, 10, false);
  addHorizontalCylinderZ(b, 0, cy, sZ0 + 0.008, sZ1 + 0.008, 0.036, 0.026, 8, true);

  // 8-Spoke Mullions radiating from hub to round sash rim
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const isCardinal = i % 2 === 0;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(
      b,
      [ca * 0.092, cy + sa * 0.092, sZM],
      [ca * 0.325, cy + sa * 0.325, sZM],
      isCardinal ? 0.014 : 0.010,
      4,
      true
    );
  }

  return b.build();
}

// ============================================================================
// Exported 1900s Specialty Windows & Mansard Dormers (`HIST_WINDOWS_B`)
// ============================================================================

export const HIST_WINDOWS_B: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'win_hist_diamond_leaded',
      name: 'Edwardian Diamond-Leaded Transom Casement Window',
      category: 'window',
      tags: ['historical', '1900s', 'edwardian', 'ornate'],
      eraRange: [1890, 1925],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_diamond_leaded',
        params: {},
      },
      bounds: { width: 1.4, height: 1.95, depth: 0.42 },
      embedDepth: 0.28,
      protrusionDepth: 0.14,
      cutout: { width: 1.24, height: 1.80, offsetY: 0.08 },
      sockets: [],
      defaultColor: [0.85, 0.81, 0.73],
      roughness: 0.74,
      metalness: 0.04,
    },
    generate: () => generateDiamondLeadedWindow(),
  },
  {
    manifest: {
      id: 'win_hist_venetian_arch',
      name: 'Gothic Venetian Pointed-Arch Trefoil Window',
      category: 'window',
      tags: ['historical', '1900s', 'romanesque', 'gothic', 'arched'],
      eraRange: [1870, 1925],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_venetian_arch',
        params: {},
      },
      bounds: { width: 1.42, height: 2.15, depth: 0.44 },
      embedDepth: 0.28,
      protrusionDepth: 0.16,
      cutout: { width: 1.20, height: 1.96, offsetY: 0.08 },
      sockets: [],
      defaultColor: [0.78, 0.73, 0.65],
      roughness: 0.80,
      metalness: 0.02,
    },
    generate: () => generateVenetianArchWindow(),
  },
  {
    manifest: {
      id: 'win_hist_art_deco_stepped',
      name: '1920s Art Deco Stepped Ziggurat Casement Window',
      category: 'window',
      tags: ['historical', '1920s', 'art_deco', 'commercial'],
      eraRange: [1920, 1940],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_art_deco_stepped',
        params: {},
      },
      bounds: { width: 1.45, height: 2.0, depth: 0.44 },
      embedDepth: 0.28,
      protrusionDepth: 0.16,
      cutout: { width: 1.22, height: 1.80, offsetY: 0.08 },
      sockets: [],
      defaultColor: [0.82, 0.78, 0.70],
      roughness: 0.72,
      metalness: 0.08,
    },
    generate: () => generateArtDecoSteppedWindow(),
  },
  {
    manifest: {
      id: 'win_hist_attic_oculus',
      name: 'Beaux-Arts Circular Bull\'s-Eye Attic Oculus Window',
      category: 'window',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'attic'],
      eraRange: [1865, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_attic_oculus',
        params: {},
      },
      bounds: { width: 1.25, height: 1.25, depth: 0.42 },
      embedDepth: 0.26,
      protrusionDepth: 0.16,
      cutout: { width: 0.94, height: 0.94, offsetY: 0.155 },
      sockets: [],
      defaultColor: [0.84, 0.80, 0.73],
      roughness: 0.76,
      metalness: 0.02,
    },
    generate: () => generateAtticOculusWindow(),
  },
  {
    manifest: {
      id: 'win_hist_attic_lunette',
      name: 'Beaux-Arts Semicircular Thermal Lunette Window',
      category: 'window',
      tags: ['historical', '1900s', 'beaux_arts', 'romanesque', 'attic'],
      eraRange: [1870, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_attic_lunette',
        params: {},
      },
      bounds: { width: 1.65, height: 1.15, depth: 0.42 },
      embedDepth: 0.26,
      protrusionDepth: 0.16,
      cutout: { width: 1.36, height: 0.92, offsetY: 0.10 },
      sockets: [],
      defaultColor: [0.83, 0.78, 0.70],
      roughness: 0.78,
      metalness: 0.02,
    },
    generate: () => generateAtticLunetteWindow(),
  },
  {
    manifest: {
      id: 'win_hist_triple_arched',
      name: 'Richardsonian Romanesque Triple-Arched Arcade Window',
      category: 'window',
      tags: ['historical', '1900s', 'romanesque', 'chicago_school', 'arched'],
      eraRange: [1875, 1920],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_triple_arched',
        params: {},
      },
      bounds: { width: 1.85, height: 1.95, depth: 0.44 },
      embedDepth: 0.28,
      protrusionDepth: 0.16,
      cutout: { width: 1.64, height: 1.74, offsetY: 0.10 },
      sockets: [],
      defaultColor: [0.74, 0.66, 0.58],
      roughness: 0.82,
      metalness: 0.02,
    },
    generate: () => generateTripleArchedWindow(),
  },
  {
    manifest: {
      id: 'dormer_hist_eyebrow',
      name: 'Edwardian Sweeping Copper-Clad Eyebrow Mansard Dormer',
      category: 'dormer',
      tags: ['historical', '1900s', 'edwardian', 'second_empire', 'mansard'],
      eraRange: [1880, 1925],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'dormer_hist_eyebrow',
        params: {},
      },
      bounds: { width: 1.5, height: 1.55, depth: 1.15 },
      embedDepth: 0.55,
      protrusionDepth: 0.60,
      sockets: [],
      defaultColor: [0.42, 0.54, 0.48],
      roughness: 0.52,
      metalness: 0.45,
    },
    generate: () => generateEyebrowDormer(),
  },
  {
    manifest: {
      id: 'dormer_hist_arched_pediment',
      name: 'Second Empire Arched-Pediment Mansard Dormer',
      category: 'dormer',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'mansard'],
      eraRange: [1865, 1925],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'dormer_hist_arched_pediment',
        params: {},
      },
      bounds: { width: 1.48, height: 2.15, depth: 1.15 },
      embedDepth: 0.55,
      protrusionDepth: 0.60,
      sockets: [],
      defaultColor: [0.75, 0.72, 0.66],
      roughness: 0.68,
      metalness: 0.14,
    },
    generate: () => generateArchedPedimentDormer(),
  },
  {
    manifest: {
      id: 'dormer_hist_double_gable',
      name: 'Edwardian Wide Twin-Window Gabled Dormer',
      category: 'dormer',
      tags: ['historical', '1900s', 'edwardian', 'italianate', 'mansard'],
      eraRange: [1875, 1925],
      buildingTypes: ['residential', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'dormer_hist_double_gable',
        params: {},
      },
      bounds: { width: 2.1, height: 2.05, depth: 1.15 },
      embedDepth: 0.55,
      protrusionDepth: 0.60,
      sockets: [],
      defaultColor: [0.76, 0.73, 0.68],
      roughness: 0.66,
      metalness: 0.12,
    },
    generate: () => generateDoubleGableDormer(),
  },
  {
    manifest: {
      id: 'dormer_hist_bulls_eye',
      name: 'Parisian Circular Bull\'s-Eye Oculus Mansard Dormer',
      category: 'dormer',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'mansard'],
      eraRange: [1865, 1925],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'dormer_hist_bulls_eye',
        params: {},
      },
      bounds: { width: 1.38, height: 1.85, depth: 1.10 },
      embedDepth: 0.52,
      protrusionDepth: 0.58,
      sockets: [],
      defaultColor: [0.68, 0.70, 0.72],
      roughness: 0.56,
      metalness: 0.35,
    },
    generate: () => generateBullsEyeDormer(),
  },
];
