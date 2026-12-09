import {
  MeshBuilder,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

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

/**
 * Surface of revolution around an X-parallel axis at `(cy, cz)`.
 * Profile pairs `[radius, x]` must be ordered with `x` monotonically increasing.
 */
function addHorizontalLatheX(
  b: MeshBuilder,
  cy: number,
  cz: number,
  profileRX: readonly Vec2[],
  segments = 8,
  capEnds = true
): void {
  if (profileRX.length < 2) return;
  const n = Math.max(3, segments);
  for (let p = 0; p < profileRX.length - 1; p++) {
    const [r0, x0] = profileRX[p];
    const [r1, x1] = profileRX[p + 1];
    if (Math.abs(x1 - x0) < 1e-6 && Math.abs(r1 - r0) < 1e-6) continue;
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

      if (r0 > 1e-6 && r1 > 1e-6) {
        b.addQuad(p00, p10, p11, p01);
      } else if (r0 <= 1e-6 && r1 > 1e-6) {
        b.addFlatTri([x0, cy, cz], p10, p11);
      } else if (r0 > 1e-6 && r1 <= 1e-6) {
        b.addFlatTri(p00, [x1, cy, cz], p01);
      }
    }
  }
  if (capEnds) {
    const [rFirst, xFirst] = profileRX[0];
    if (rFirst > 1e-6) {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        b.addFlatTri(
          [xFirst, cy, cz],
          [xFirst, cy + Math.cos(a1) * rFirst, cz + Math.sin(a1) * rFirst],
          [xFirst, cy + Math.cos(a0) * rFirst, cz + Math.sin(a0) * rFirst]
        );
      }
    }
    const [rLast, xLast] = profileRX[profileRX.length - 1];
    if (rLast > 1e-6) {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        b.addFlatTri(
          [xLast, cy, cz],
          [xLast, cy + Math.cos(a0) * rLast, cz + Math.sin(a0) * rLast],
          [xLast, cy + Math.cos(a1) * rLast, cz + Math.sin(a1) * rLast]
        );
      }
    }
  }
}

/**
 * Surface of revolution around a Z-parallel axis at `(cx, cy)`.
 * Profile pairs `[radius, z]` must be ordered with `z` monotonically increasing.
 */
function addHorizontalLatheZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  profileRZ: readonly Vec2[],
  segments = 10,
  capEnds = true
): void {
  if (profileRZ.length < 2) return;
  const n = Math.max(3, segments);
  for (let p = 0; p < profileRZ.length - 1; p++) {
    const [r0, z0] = profileRZ[p];
    const [r1, z1] = profileRZ[p + 1];
    if (Math.abs(z1 - z0) < 1e-6 && Math.abs(r1 - r0) < 1e-6) continue;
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

      if (r0 > 1e-6 && r1 > 1e-6) {
        b.addQuad(p00, p10, p11, p01);
      } else if (r0 <= 1e-6 && r1 > 1e-6) {
        b.addFlatTri([cx, cy, z0], p11, p01);
      } else if (r0 > 1e-6 && r1 <= 1e-6) {
        b.addFlatTri(p00, p10, [cx, cy, z1]);
      }
    }
  }
  if (capEnds) {
    const [rFirst, zFirst] = profileRZ[0];
    if (rFirst > 1e-6) {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        b.addFlatTri(
          [cx, cy, zFirst],
          [cx + Math.cos(a1) * rFirst, cy + Math.sin(a1) * rFirst, zFirst],
          [cx + Math.cos(a0) * rFirst, cy + Math.sin(a0) * rFirst, zFirst]
        );
      }
    }
    const [rLast, zLast] = profileRZ[profileRZ.length - 1];
    if (rLast > 1e-6) {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        b.addFlatTri(
          [cx, cy, zLast],
          [cx + Math.cos(a0) * rLast, cy + Math.sin(a0) * rLast, zLast],
          [cx + Math.cos(a1) * rLast, cy + Math.sin(a1) * rLast, zLast]
        );
      }
    }
  }
}

/** Add a continuous swept polygonal tube along a 3D polyline using parallel-transport frames. */
function addSweptTube(
  b: MeshBuilder,
  pts: readonly Vec3[],
  radius: number,
  segments = 6,
  capEnds = true
): void {
  if (pts.length < 2 || radius < 1e-6) return;
  const n = Math.max(3, segments);

  // Deduplicate near-identical consecutive points
  const clean: Vec3[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = clean[clean.length - 1];
    const curr = pts[i];
    if (Math.hypot(curr[0] - prev[0], curr[1] - prev[1], curr[2] - prev[2]) > 1e-5) {
      clean.push(curr);
    }
  }
  if (clean.length < 2) return;

  const tangents: Vec3[] = [];
  for (let i = 0; i < clean.length; i++) {
    const pPrev = clean[Math.max(0, i - 1)];
    const pNext = clean[Math.min(clean.length - 1, i + 1)];
    const dx = pNext[0] - pPrev[0];
    const dy = pNext[1] - pPrev[1];
    const dz = pNext[2] - pPrev[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    tangents.push([dx / len, dy / len, dz / len]);
  }

  // Initial orthonormal frame (u, v, t0)
  const t0 = tangents[0];
  const refX = Math.abs(t0[1]) < 0.9 ? 0 : 1;
  const refY = Math.abs(t0[1]) < 0.9 ? 1 : 0;
  const refZ = 0;
  let ux = refY * t0[2] - refZ * t0[1];
  let uy = refZ * t0[0] - refX * t0[2];
  let uz = refX * t0[1] - refY * t0[0];
  let uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;
  let vx = t0[1] * uz - t0[2] * uy;
  let vy = t0[2] * ux - t0[0] * uz;
  let vz = t0[0] * uy - t0[1] * ux;

  const rings: Vec3[][] = [];
  for (let k = 0; k < clean.length; k++) {
    const t = tangents[k];
    if (k > 0) {
      // Gram-Schmidt parallel transport of u perpendicular to t
      const dot = ux * t[0] + uy * t[1] + uz * t[2];
      ux -= dot * t[0];
      uy -= dot * t[1];
      uz -= dot * t[2];
      uLen = Math.hypot(ux, uy, uz);
      if (uLen < 1e-5) {
        const rx = Math.abs(t[1]) < 0.9 ? 0 : 1;
        const ry = Math.abs(t[1]) < 0.9 ? 1 : 0;
        ux = ry * t[2];
        uy = -rx * t[2];
        uz = rx * t[1] - ry * t[0];
        uLen = Math.hypot(ux, uy, uz) || 1;
      }
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;
      vx = t[1] * uz - t[2] * uy;
      vy = t[2] * ux - t[0] * uz;
      vz = t[0] * uy - t[1] * ux;
    }

    const c = clean[k];
    const ring: Vec3[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const ca = Math.cos(a) * radius;
      const sa = Math.sin(a) * radius;
      ring.push([
        c[0] + ux * ca + vx * sa,
        c[1] + uy * ca + vy * sa,
        c[2] + uz * ca + vz * sa,
      ]);
    }
    rings.push(ring);
  }

  for (let k = 0; k < rings.length - 1; k++) {
    const r0 = rings[k];
    const r1 = rings[k + 1];
    for (let i = 0; i < n; i++) {
      const iNext = (i + 1) % n;
      b.addQuad(r0[i], r0[iNext], r1[iNext], r1[i]);
    }
  }

  if (capEnds) {
    const first = clean[0];
    const rFirst = rings[0];
    const last = clean[clean.length - 1];
    const rLast = rings[rings.length - 1];
    for (let i = 0; i < n; i++) {
      const iNext = (i + 1) % n;
      b.addFlatTri(first, rFirst[iNext], rFirst[i]);
      b.addFlatTri(last, rLast[i], rLast[iNext]);
    }
  }
}

/** Add a polygonal straight strut connecting two 3D points `p0 -> p1`. */
function addStrut(
  b: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  radius: number,
  segments = 6,
  capEnds = true
): void {
  addSweptTube(b, [p0, p1], radius, segments, capEnds);
}

/** Add a circular torus ring lying in the XY plane (axis along Z). */
function addTorusRingZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  majorR: number,
  minorR: number,
  majorSegs = 12,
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

/** Add a circular torus ring lying in the YZ plane (axis along X). */
function addTorusRingX(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  majorR: number,
  minorR: number,
  majorSegs = 12,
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

/**
 * Add a 5-sided masonry block projecting from `zBack` to `zFront` (`zFront > zBack`)
 * with crisp chamfered front edges and zero wasted back-face triangles (18 tris).
 */
function addFrontBeveledBlock(
  b: MeshBuilder,
  cx: number,
  cy: number,
  zBack: number,
  zFront: number,
  w: number,
  h: number,
  bevel = 0.008
): void {
  const depth = zFront - zBack;
  if (w < 1e-4 || h < 1e-4 || depth < 1e-4) return;
  const bv = Math.min(bevel, w * 0.22, h * 0.22, depth * 0.45);
  const hw = w * 0.5;
  const hh = h * 0.5;
  const iw = hw - bv;
  const ih = hh - bv;
  const zc = zFront - bv;

  // Front (+Z)
  b.addQuad(
    [cx - iw, cy - ih, zFront],
    [cx + iw, cy - ih, zFront],
    [cx + iw, cy + ih, zFront],
    [cx - iw, cy + ih, zFront]
  );
  // 4 Front chamfers
  b.addQuad(
    [cx - iw, cy + ih, zFront],
    [cx + iw, cy + ih, zFront],
    [cx + hw, cy + hh, zc],
    [cx - hw, cy + hh, zc]
  );
  b.addQuad(
    [cx - hw, cy - hh, zc],
    [cx + hw, cy - hh, zc],
    [cx + iw, cy - ih, zFront],
    [cx - iw, cy - ih, zFront]
  );
  b.addQuad(
    [cx + iw, cy - ih, zFront],
    [cx + hw, cy - hh, zc],
    [cx + hw, cy + hh, zc],
    [cx + iw, cy + ih, zFront]
  );
  b.addQuad(
    [cx - hw, cy - hh, zc],
    [cx - iw, cy - ih, zFront],
    [cx - iw, cy + ih, zFront],
    [cx - hw, cy + hh, zc]
  );
  // 4 Sides
  b.addQuad(
    [cx - hw, cy + hh, zc],
    [cx + hw, cy + hh, zc],
    [cx + hw, cy + hh, zBack],
    [cx - hw, cy + hh, zBack]
  );
  b.addQuad(
    [cx - hw, cy - hh, zBack],
    [cx + hw, cy - hh, zBack],
    [cx + hw, cy - hh, zc],
    [cx - hw, cy - hh, zc]
  );
  b.addQuad(
    [cx + hw, cy - hh, zc],
    [cx + hw, cy - hh, zBack],
    [cx + hw, cy + hh, zBack],
    [cx + hw, cy + hh, zc]
  );
  b.addQuad(
    [cx - hw, cy - hh, zBack],
    [cx - hw, cy - hh, zc],
    [cx - hw, cy + hh, zc],
    [cx - hw, cy + hh, zBack]
  );
}

/** Add a hexagonal bolt head protruding along +Z from `z0` to `z1`. */
function addHexBoltZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  radius: number
): void {
  addHorizontalCylinderZ(b, cx, cy, z0, z1, radius, radius * 0.92, 6, true);
}

/** Add a flat rectangular wrought-iron scroll ribbon in the YZ plane at `x = cx`. */
function addScrollCurveYZ(
  b: MeshBuilder,
  cx: number,
  ptsYZ: readonly Vec2[],
  radius: number,
  segments = 5
): void {
  const pts3D: Vec3[] = ptsYZ.map(([y, z]) => [cx, y, z]);
  addSweptTube(b, pts3D, radius, segments, true);
}

// ============================================================================
// 1. sign_corridor_tall_blade_modern_loft (0.34 x 4.60 x 1.25)
// ============================================================================

function generateTallBladeModernLoft(): RawMeshData {
  const b = new MeshBuilder();

  // Main tapered steel cabinet profile in [y, z]:
  // Iconic Short North / loft 2-story vertical blade with angled bottom prow taper
  const cabinetYZ: Vec2[] = [
    [0.0, 0.24],
    [0.0, 0.72],
    [0.52, 1.18],
    [4.48, 1.18],
    [4.54, 1.12],
    [4.54, 0.24],
  ];
  // Core cabinet body (X in [-0.125, +0.125])
  addExtrudedProfileX(b, -0.125, 0.125, cabinetYZ, true);

  // Chamfered outer perimeter frame strips on BOTH faces (+X and -X)
  // Top horizontal rim bar
  b.addBeveledBox(0, 4.54, 0.69, 0.32, 0.09, 0.96, 0.016);
  // Top crown cap plate
  b.addBeveledBox(0, 4.585, 0.68, 0.34, 0.03, 0.98, 0.008);

  // Slim vertical spine rail (wall side, Z = 0.24) and outer nose fin (street side, Z = 1.18)
  b.addBeveledBox(0, 2.27, 0.255, 0.30, 4.54, 0.07, 0.012);
  b.addBeveledBox(0, 2.50, 1.170, 0.30, 3.98, 0.07, 0.014);
  // Slim projecting stainless/steel nose rib along outer prow (reaches Z = 1.210)
  b.addBeveledBox(0, 2.50, 1.195, 0.14, 3.94, 0.03, 0.006);

  // Angled bottom chamfer rail along the diagonal taper (0.0, 0.72) -> (0.52, 1.18)
  const diagFrameYZ: Vec2[] = [
    [0.0, 0.66],
    [0.0, 0.75],
    [0.54, 1.205],
    [0.58, 1.14],
    [0.07, 0.66],
  ];
  addExtrudedProfileX(b, -0.15, 0.15, diagFrameYZ, true);
  // Flat bottom base rail (Z = 0.24..0.72)
  b.addBeveledBox(0, 0.04, 0.48, 0.30, 0.08, 0.48, 0.012);

  // Dual-face recessed vertical letter-track relief panels (+X and -X faces)
  // 8 architectural vertical letter-tile bays with slim horizontal divider rails
  // and bold geometric loft-style relief letterforms
  const letterPatterns: Array<Array<[number, number, number, number]>> = [
    // Each entry: [uMin, vMin, uMax, vMax] in normalized cell coords (u along Z [0..1], v along Y [0..1])
    // 'I' bar
    [[0.40, 0.08, 0.60, 0.92], [0.22, 0.08, 0.78, 0.22], [0.22, 0.78, 0.78, 0.92]],
    // 'M' block
    [[0.14, 0.08, 0.30, 0.92], [0.70, 0.08, 0.86, 0.92], [0.28, 0.52, 0.52, 0.92], [0.48, 0.52, 0.72, 0.92]],
    // 'M' block
    [[0.14, 0.08, 0.30, 0.92], [0.70, 0.08, 0.86, 0.92], [0.28, 0.52, 0.52, 0.92], [0.48, 0.52, 0.72, 0.92]],
    // 'U' block
    [[0.16, 0.08, 0.34, 0.92], [0.66, 0.08, 0.84, 0.92], [0.16, 0.08, 0.84, 0.26]],
    // 'T' block
    [[0.14, 0.74, 0.86, 0.92], [0.41, 0.08, 0.59, 0.76]],
    // 'A' block
    [[0.16, 0.08, 0.34, 0.92], [0.66, 0.08, 0.84, 0.92], [0.22, 0.74, 0.78, 0.92], [0.28, 0.38, 0.72, 0.54]],
    // Architectural chevron / crest mark
    [[0.18, 0.20, 0.82, 0.36], [0.28, 0.56, 0.72, 0.74]],
  ];

  const trackZMin = 0.34;
  const trackZMax = 1.09;
  const trackZSpan = trackZMax - trackZMin;
  const slotCount = letterPatterns.length;
  const trackYStart = 4.26;
  const slotPitch = 0.50;
  const slotH = 0.38;

  for (const side of [-1, 1] as const) {
    const faceX = side * 0.125;
    const xInner = side > 0 ? faceX : faceX - 0.022;
    const xOuter = side > 0 ? faceX + 0.022 : faceX;

    // Slim recessed side trim rails framing the vertical letter bay
    b.addBox(
      side > 0 ? faceX : faceX - 0.028,
      0.64,
      trackZMin - 0.03,
      side > 0 ? faceX + 0.028 : faceX,
      4.40,
      trackZMin
    );
    b.addBox(
      side > 0 ? faceX : faceX - 0.028,
      0.64,
      trackZMax,
      side > 0 ? faceX + 0.028 : faceX,
      4.40,
      trackZMax + 0.03
    );

    for (let i = 0; i < slotCount; i++) {
      const yTop = trackYStart - i * slotPitch;
      const yBot = yTop - slotH;

      // Slim horizontal letter-track channel bar under each letter
      b.addBox(
        side > 0 ? faceX : faceX - 0.016,
        yBot - 0.032,
        trackZMin,
        side > 0 ? faceX + 0.016 : faceX,
        yBot - 0.012,
        trackZMax
      );

      // Raised geometric letterform relief strokes
      const strokes = letterPatterns[i];
      for (const [u0, v0, u1, v1] of strokes) {
        const z0 = trackZMin + 0.07 + u0 * (trackZSpan - 0.14);
        const z1 = trackZMin + 0.07 + u1 * (trackZSpan - 0.14);
        const y0 = yBot + v0 * slotH;
        const y1 = yBot + v1 * slotH;
        b.addBox(xInner, y0, z0, xOuter, y1, z1);
      }
    }
  }

  // 3 Heavy bolted steel wall mounting brackets at Z = 0
  const bracketYs = [0.62, 2.38, 4.14];
  for (const by of bracketYs) {
    // Wall anchor plate (embeds into wall Z = -0.04..+0.024)
    b.addBeveledBox(0, by, -0.008, 0.32, 0.36, 0.064, 0.008);

    // 4 proud hexagonal anchor bolts per wall plate
    for (const bx of [-0.115, 0.115]) {
      for (const dy of [-0.125, 0.125]) {
        addHexBoltZ(b, bx, by + dy, 0.022, 0.052, 0.016);
      }
    }

    // Twin cantilevered I-channel standoff arms bridging Z = 0.02 to Z = 0.25
    b.addBox(-0.085, by - 0.085, 0.02, -0.045, by + 0.085, 0.245);
    b.addBox(0.045, by - 0.085, 0.02, 0.085, by + 0.085, 0.245);
    // Upper & lower flange plates on standoff box
    b.addBox(-0.105, by + 0.075, 0.02, 0.105, by + 0.105, 0.255);
    b.addBox(-0.105, by - 0.105, 0.02, 0.105, by - 0.075, 0.255);

    // Bolted steel clamp collar gripping the cabinet spine
    b.addBox(-0.165, by - 0.065, 0.22, 0.165, by + 0.065, 0.30);
    // Side clamp bolts along X
    addHorizontalCylinderX(b, -0.17, 0.17, by, 0.26, 0.013, 0.013, 6, true);
  }

  // Upper diagonal tension tie-rod with clevis anchor & turnbuckle
  b.addBeveledBox(0, 4.54, 0.0, 0.16, 0.12, 0.06, 0.006);
  addStrut(b, [0, 4.55, 0.03], [0, 4.55, 0.96], 0.014, 6, true);
  addHorizontalCylinderZ(b, 0, 4.55, 0.36, 0.56, 0.024, 0.024, 6, true);

  return b.build();
}

// ============================================================================
// 2. sign_corridor_tall_blade_vintage_marquee (0.38 x 4.40 x 1.30)
// ============================================================================

function generateTallBladeVintageMarquee(): RawMeshData {
  const b = new MeshBuilder();

  // Main vintage sheet-metal vertical marquee cabinet (Y in [0.28, 3.74], Z in [0.30, 1.18])
  b.addBeveledBox(0, 2.01, 0.74, 0.28, 3.46, 0.88, 0.016);

  // Outer stepped beaded cabinet frames on both faces (X stepping to +/-0.175)
  b.addBox(-0.175, 0.31, 0.295, 0.175, 3.71, 0.405);
  b.addBox(-0.175, 0.31, 1.075, 0.175, 3.71, 1.185);
  b.addBeveledBox(0, 3.74, 0.75, 0.37, 0.12, 0.96, 0.016);
  b.addBeveledBox(0, 0.28, 0.75, 0.37, 0.12, 0.94, 0.016);

  // Outer prow vertical fluted cresting along Z = 1.18..1.26
  b.addBox(-0.08, 0.36, 1.18, 0.08, 3.66, 1.24);
  b.addBox(-0.035, 0.43, 1.24, 0.035, 3.59, 1.26);

  // Bottom stepped Art-Deco / Beaux-Arts drop pendant & finial (Y in [0.0, 0.24])
  b.addBox(-0.14, 0.15, 0.41, 0.14, 0.23, 1.07);
  b.addBox(-0.09, 0.09, 0.54, 0.09, 0.15, 0.94);
  b.addLathe(
    0,
    0.74,
    [
      [0.0, 0.0],
      [0.044, 0.045],
      [0.032, 0.082],
      [0.058, 0.098],
    ],
    8
  );

  // Stepped Art-Deco / Beaux-Arts top crown crest (Y in [3.78, 4.40])
  b.addBox(-0.17, 3.80, 0.34, 0.17, 3.96, 1.14);
  b.addBox(-0.13, 3.95, 0.46, 0.13, 4.11, 1.02);
  b.addBeveledBox(0, 4.18, 0.74, 0.18, 0.16, 0.34, 0.012);
  // Central vertical crown flute ribs & peak spire finial up to Y = 4.40
  for (const dz of [-0.18, 0.0, 0.18]) {
    const h = 0.28 - Math.abs(dz) * 0.65;
    b.addBox(-0.155, 3.80, 0.74 + dz - 0.022, 0.155, 3.80 + h, 0.74 + dz + 0.022);
  }
  b.addLathe(
    0,
    0.74,
    [
      [0.064, 4.24],
      [0.046, 4.30],
      [0.026, 4.365],
      [0.0, 4.40],
    ],
    8
  );

  // Rows of sculpted bulb-rim bosses along BOTH faces (+X and -X)
  // 7 sculpted bezel-and-bulb bosses per vertical chase rail x 2 rails x 2 faces = 28 bosses
  const bulbZCols = [0.355, 1.125];
  const bulbCountY = 7;
  for (const side of [-1, 1] as const) {
    const xBase = side * 0.172;
    const xRim = side * 0.181;
    const xTip = side * 0.190;

    for (const bz of bulbZCols) {
      for (let i = 0; i < bulbCountY; i++) {
        const by = 0.48 + (i / (bulbCountY - 1)) * 3.06;
        const prof: Vec2[] =
          side > 0
            ? [
                [0.026, xBase],
                [0.020, xRim],
                [0.0, xTip],
              ]
            : [
                [0.0, xTip],
                [0.020, xRim],
                [0.026, xBase],
              ];
        addHorizontalLatheX(b, by, bz, prof, 6, false);
      }
    }

    // Center recessed marquee panel divider bands & bold vertical letter-medallions
    const f0 = side > 0 ? 0.140 : -0.158;
    const f1 = side > 0 ? 0.158 : -0.140;
    b.addBox(f0, 0.40, 0.44, f1, 3.62, 0.475);
    b.addBox(f0, 0.40, 1.005, f1, 3.62, 1.04);

    // 6 stepped Art-Deco vertical letter-blocks down the center field
    for (let k = 0; k < 6; k++) {
      const cy = 0.68 + k * 0.525;
      b.addBox(f0, cy - 0.24, 0.475, f1, cy - 0.22, 1.005);
      const p0 = side > 0 ? 0.140 : -0.168;
      const p1 = side > 0 ? 0.168 : -0.140;
      if (k % 3 === 0) {
        b.addBox(p0, cy - 0.15, 0.56, p1, cy + 0.15, 0.63);
        b.addBox(p0, cy - 0.15, 0.85, p1, cy + 0.15, 0.92);
        b.addBox(p0, cy - 0.035, 0.63, p1, cy + 0.035, 0.85);
      } else if (k % 3 === 1) {
        b.addBox(p0, cy - 0.15, 0.56, p1, cy + 0.15, 0.92);
        b.addBox(
          side > 0 ? 0.168 : -0.176,
          cy - 0.085,
          0.64,
          side > 0 ? 0.176 : -0.168,
          cy + 0.085,
          0.84
        );
      } else {
        b.addBox(p0, cy + 0.075, 0.54, p1, cy + 0.15, 0.94);
        b.addBox(p0, cy - 0.15, 0.70, p1, cy + 0.08, 0.78);
      }
    }
  }

  // Twin heavy riveted steel cantilever trusses anchored to Z = 0
  const trussConfigs = [
    { yBot: 0.46, yTop: 0.86 },
    { yBot: 3.16, yTop: 3.56 },
  ];
  for (const tc of trussConfigs) {
    const yMid = (tc.yBot + tc.yTop) * 0.5;
    // Riveted wall anchor plate (Z in [-0.04, +0.024])
    b.addBeveledBox(0, yMid, -0.008, 0.34, 0.54, 0.064, 0.008);
    for (const rx of [-0.125, 0.125]) {
      for (const ry of [tc.yBot - 0.02, tc.yTop + 0.02]) {
        addHexBoltZ(b, rx, ry, 0.022, 0.045, 0.013);
      }
    }
    // Twin side steel truss chords (X = +/-0.095)
    for (const sx of [-0.095, 0.095]) {
      b.addBox(sx - 0.018, tc.yTop - 0.024, 0.02, sx + 0.018, tc.yTop + 0.024, 0.34);
      b.addBox(sx - 0.018, tc.yBot - 0.024, 0.02, sx + 0.018, tc.yBot + 0.024, 0.34);
      addStrut(b, [sx, tc.yBot, 0.04], [sx, tc.yTop, 0.30], 0.013, 4, false);
      addStrut(b, [sx, tc.yTop, 0.04], [sx, tc.yBot, 0.30], 0.013, 4, false);
    }
    b.addBox(-0.145, tc.yBot - 0.02, 0.27, 0.145, tc.yTop + 0.02, 0.32);
  }

  // Mid-height wall brace strut + upper diagonal guy-rod
  b.addBox(-0.11, 1.90, -0.03, 0.11, 2.12, 0.025);
  b.addBox(-0.04, 1.97, 0.02, 0.04, 2.05, 0.32);
  b.addBox(-0.08, 4.17, -0.03, 0.08, 4.31, 0.025);
  addStrut(b, [0, 4.24, 0.02], [0, 3.84, 1.06], 0.013, 5, true);

  return b.build();
}

// ============================================================================
// 3. sign_corridor_tall_blade_iron_bracket (0.30 x 3.80 x 1.15)
// ============================================================================

function generateTallBladeIronBracket(): RawMeshData {
  const b = new MeshBuilder();

  // Narrow vertical sign panel (Y in [0.52, 3.28], Z in [0.32, 1.04])
  // Core recessed sign sheet (X in [-0.075, +0.075])
  b.addBox(-0.075, 0.56, 0.36, 0.075, 3.24, 1.00);

  // Outer multi-step beveled border molding around all 4 edges of the narrow blade
  // Vertical spine & outer stiles (X in [-0.115, +0.115])
  b.addBeveledBox(0, 1.90, 0.355, 0.23, 2.74, 0.075, 0.014);
  b.addBeveledBox(0, 1.90, 1.005, 0.23, 2.74, 0.075, 0.014);
  // Top & bottom beveled moldings
  b.addBeveledBox(0, 3.255, 0.68, 0.25, 0.08, 0.74, 0.015);
  b.addBeveledBox(0, 0.545, 0.68, 0.25, 0.08, 0.74, 0.015);
  // Secondary stepped inner trim rail
  b.addBox(-0.098, 0.60, 0.405, 0.098, 3.20, 0.43);
  b.addBox(-0.098, 0.60, 0.93, 0.098, 3.20, 0.955);

  // Raised vertical plaque bars & horizontal cross-ties on BOTH faces (+X and -X)
  for (const side of [-1, 1] as const) {
    const x0 = side > 0 ? 0.075 : -0.104;
    const x1 = side > 0 ? 0.104 : -0.075;
    // 3 raised vertical fluted/beveled plaque tablet bars
    for (const pz of [0.54, 0.68, 0.82]) {
      b.addBox(x0, 0.72, pz - 0.032, x1, 3.08, pz + 0.032);
    }
    // 5 horizontal iron cross-band dividers with center studs
    for (let k = 0; k < 5; k++) {
      const hy = 0.76 + k * 0.57;
      b.addBox(
        side > 0 ? 0.075 : -0.114,
        hy - 0.022,
        0.43,
        side > 0 ? 0.114 : -0.075,
        hy + 0.022,
        0.93
      );
    }
  }

  // Forged spear finial on top center of blade & drop acorn at bottom
  b.addLathe(
    0,
    0.68,
    [
      [0.038, 3.29],
      [0.022, 3.33],
      [0.034, 3.37],
      [0.005, 3.44],
    ],
    8
  );
  b.addLathe(
    0,
    0.68,
    [
      [0.005, 0.39],
      [0.028, 0.43],
      [0.036, 0.47],
      [0.022, 0.51],
    ],
    8
  );

  // ------------------------------------------------------------------
  // Upper wrought-iron diagonal scroll bracket (Y in [3.26, 3.80])
  // ------------------------------------------------------------------
  // Wall anchor escutcheon plate (Z in [-0.03, +0.025], width 0.28m)
  b.addBeveledBox(0, 3.54, -0.002, 0.28, 0.52, 0.055, 0.009);
  for (const bx of [-0.095, 0.095]) {
    for (const by of [3.34, 3.74]) {
      addHexBoltZ(b, bx, by, 0.022, 0.044, 0.013);
    }
  }
  // Upper horizontal forged cantilever bar (Y = 3.40, Z = 0.02..1.04)
  b.addBeveledBox(0, 3.40, 0.53, 0.062, 0.052, 1.02, 0.008);
  // Turned cast-iron horizontal finial at outer tip (Z = 1.03..1.12)
  addHorizontalLatheZ(
    b,
    0,
    3.40,
    [
      [0.032, 1.03],
      [0.042, 1.055],
      [0.022, 1.08],
      [0.004, 1.12],
    ],
    8,
    true
  );
  // Upper diagonal tension brace
  addStrut(b, [0, 3.74, 0.02], [0, 3.41, 0.94], 0.017, 5, true);

  // Forged wrought-iron S-scroll & C-scroll filling the upper bracket triangle
  const upperSScroll: Vec2[] = [];
  for (let i = 0; i <= 11; i++) {
    const t = i / 11;
    const z = 0.06 + t * 0.72;
    const yBase = 3.66 - t * 0.24;
    const wave = Math.sin(t * Math.PI * 2) * 0.075;
    upperSScroll.push([yBase + wave, z]);
  }
  addScrollCurveYZ(b, 0, upperSScroll, 0.012, 4);

  const upperCurlInner: Vec2[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI * 1.65;
    const rad = 0.085 - (i / 8) * 0.045;
    upperCurlInner.push([3.53 + Math.sin(a) * rad, 0.16 + Math.cos(a) * rad]);
  }
  addScrollCurveYZ(b, 0, upperCurlInner, 0.011, 4);

  // Twin forged hanging rings suspending top of blade from upper arm
  for (const rz of [0.46, 0.90]) {
    addTorusRingX(b, 0, 3.33, rz, 0.042, 0.011, 8, 4);
    b.addBox(-0.042, 3.28, rz - 0.025, 0.042, 3.315, rz + 0.025);
  }

  // ------------------------------------------------------------------
  // Lower wrought-iron diagonal scroll bracket (Y in [0.0, 0.56])
  // ------------------------------------------------------------------
  b.addBeveledBox(0, 0.26, -0.002, 0.28, 0.52, 0.055, 0.009);
  for (const bx of [-0.095, 0.095]) {
    for (const by of [0.06, 0.46]) {
      addHexBoltZ(b, bx, by, 0.022, 0.044, 0.013);
    }
  }
  // Lower horizontal iron support arm (Y = 0.40, Z = 0.02..1.04)
  b.addBeveledBox(0, 0.40, 0.53, 0.062, 0.052, 1.02, 0.008);
  addHorizontalLatheZ(
    b,
    0,
    0.40,
    [
      [0.032, 1.03],
      [0.042, 1.055],
      [0.022, 1.08],
      [0.004, 1.12],
    ],
    8,
    true
  );
  // Lower diagonal knee brace
  addStrut(b, [0, 0.06, 0.02], [0, 0.39, 0.94], 0.017, 5, true);

  // Forged S-scroll & inner spiral volute in lower bracket triangle
  const lowerSScroll: Vec2[] = [];
  for (let i = 0; i <= 11; i++) {
    const t = i / 11;
    const z = 0.06 + t * 0.72;
    const yBase = 0.14 + t * 0.24;
    const wave = -Math.sin(t * Math.PI * 2) * 0.075;
    lowerSScroll.push([yBase + wave, z]);
  }
  addScrollCurveYZ(b, 0, lowerSScroll, 0.012, 4);

  const lowerCurlInner: Vec2[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = -(i / 8) * Math.PI * 1.65;
    const rad = 0.085 - (i / 8) * 0.045;
    lowerCurlInner.push([0.27 + Math.sin(a) * rad, 0.16 + Math.cos(a) * rad]);
  }
  addScrollCurveYZ(b, 0, lowerCurlInner, 0.011, 4);

  // Twin lower anchor rings & clamping shackles locking sign base
  for (const rz of [0.46, 0.90]) {
    addTorusRingX(b, 0, 0.47, rz, 0.042, 0.011, 8, 4);
    b.addBox(-0.042, 0.485, rz - 0.025, 0.042, 0.525, rz + 0.025);
  }

  // Mid-height wall stabilizer tie-bar & wall rosette (Y = 1.90)
  b.addBeveledBox(0, 1.90, -0.002, 0.18, 0.18, 0.05, 0.008);
  addHorizontalCylinderZ(b, 0, 1.90, 0.02, 0.33, 0.018, 0.018, 6, true);

  return b.build();
}

// ============================================================================
// 4. sign_corridor_fascia_signboard_lit (2.60 x 0.72 x 0.55)
// ============================================================================

function generateFasciaSignboardLit(): RawMeshData {
  const b = new MeshBuilder();

  const W = 2.60;
  const hw = W * 0.5;

  // Rear mounting cleats embedded slightly into wall plane (Z in [-0.02, 0.02])
  b.addBox(-hw + 0.08, 0.06, -0.02, -hw + 0.22, 0.52, 0.02);
  b.addBox(-0.07, 0.06, -0.02, 0.07, 0.52, 0.02);
  b.addBox(hw - 0.22, 0.06, -0.02, hw - 0.08, 0.52, 0.02);

  // Recessed dark slate signboard backing field (Z = 0.015..0.052)
  b.addBox(-hw + 0.04, 0.05, 0.015, hw - 0.04, 0.54, 0.052);

  // Extruded stepped bottom sill molding (Y in [0.0, 0.085])
  const botMoldingYZ: Vec2[] = [
    [0.0, 0.01],
    [0.0, 0.105],
    [0.032, 0.105],
    [0.042, 0.088],
    [0.065, 0.088],
    [0.082, 0.062],
    [0.082, 0.01],
  ];
  addExtrudedProfileX(b, -hw, hw, botMoldingYZ, true);

  // Extruded stepped top fascia cornice rail (Y in [0.505, 0.605])
  const topMoldingYZ: Vec2[] = [
    [0.505, 0.01],
    [0.505, 0.075],
    [0.532, 0.095],
    [0.562, 0.118],
    [0.595, 0.118],
    [0.605, 0.105],
    [0.605, 0.01],
  ];
  addExtrudedProfileX(b, -hw, hw, topMoldingYZ, true);

  // Left and right molded vertical end stiles + stepped corner rosette blocks
  for (const side of [-1, 1] as const) {
    const cx = side * (hw - 0.055);
    b.addBeveledBox(cx, 0.295, 0.055, 0.11, 0.44, 0.082, 0.010);
    // Raised inner vertical fillet
    b.addBox(
      side * (hw - 0.135) - 0.014,
      0.082,
      0.050,
      side * (hw - 0.135) + 0.014,
      0.505,
      0.074
    );
    // Top & bottom corner rosette bosses
    for (const ry of [0.125, 0.465]) {
      addFrontBeveledBlock(b, cx, ry, 0.085, 0.108, 0.068, 0.068, 0.008);
    }
  }

  // Sculpted inner pinstripe border & crisp horizontal storefront lettering relief
  // Top & bottom subtle raised pinstripe moldings inside field
  b.addBox(-hw + 0.17, 0.11, 0.052, hw - 0.17, 0.128, 0.066);
  b.addBox(-hw + 0.17, 0.462, 0.052, hw - 0.17, 0.480, 0.066);

  // 11 crisp architectural signboard relief character blocks across X = [-0.96, +0.96]
  const glyphCount = 11;
  for (let i = 0; i < glyphCount; i++) {
    const gx = -0.92 + (i / (glyphCount - 1)) * 1.84;
    // Varying geometric block letterforms (vertical stems, crossbars, frames)
    const pat = i % 4;
    if (pat === 0) {
      b.addBox(gx - 0.052, 0.19, 0.052, gx - 0.022, 0.40, 0.076);
      b.addBox(gx + 0.022, 0.19, 0.052, gx + 0.052, 0.40, 0.076);
      b.addBox(gx - 0.024, 0.28, 0.052, gx + 0.024, 0.312, 0.076);
    } else if (pat === 1) {
      b.addBox(gx - 0.050, 0.19, 0.052, gx + 0.050, 0.222, 0.076);
      b.addBox(gx - 0.050, 0.368, 0.052, gx + 0.050, 0.40, 0.076);
      b.addBox(gx - 0.050, 0.22, 0.052, gx - 0.020, 0.37, 0.076);
      b.addBox(gx + 0.020, 0.22, 0.052, gx + 0.050, 0.37, 0.076);
    } else if (pat === 2) {
      b.addBox(gx - 0.054, 0.368, 0.052, gx + 0.054, 0.40, 0.076);
      b.addBox(gx - 0.017, 0.19, 0.052, gx + 0.017, 0.37, 0.076);
    } else {
      b.addBox(gx - 0.050, 0.19, 0.052, gx - 0.020, 0.40, 0.076);
      b.addBox(gx - 0.022, 0.368, 0.052, gx + 0.050, 0.40, 0.076);
      b.addBox(gx - 0.022, 0.28, 0.052, gx + 0.036, 0.312, 0.076);
      b.addBox(gx - 0.022, 0.19, 0.052, gx + 0.050, 0.222, 0.076);
    }
  }

  // 3 Projecting gooseneck barn-shade lamps curving out from the top rail
  const lampXs = [-0.82, 0.0, 0.82];
  for (const lx of lampXs) {
    // Circular stepped mounting wall/rail escutcheon flange
    addHorizontalLatheZ(
      b,
      lx,
      0.565,
      [
        [0.048, 0.08],
        [0.044, 0.118],
        [0.022, 0.136],
      ],
      8,
      true
    );

    // Smooth curved gooseneck conduit pipe arching up to Y = 0.71 and out to Z = 0.425
    const neckPts: Vec3[] = [];
    const steps = 7;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const z = 0.13 + t * 0.295;
      const arch = Math.sin(t * Math.PI);
      const y = 0.565 + arch * 0.146 - t * t * 0.012;
      neckPts.push([lx, y, z]);
    }
    neckPts.push([lx, 0.535, 0.425]);
    addSweptTube(b, neckPts, 0.011, 5, true);

    // Turned RLM industrial barn-shade dome + ventilated socket cap + inner bulb globe
    // Centered at (lx, z = 0.425), outer lip radius 0.104m -> reaches Z = 0.529 (exact 0.55 total depth!)
    b.addLathe(
      lx,
      0.425,
      [
        [0.098, 0.422], // inner rolled rim lip
        [0.105, 0.432], // outer rolled rim bead
        [0.088, 0.464], // mid-dome curve
        [0.056, 0.494], // upper dome shoulder
        [0.028, 0.514], // socket collar
        [0.028, 0.538], // ventilated neck cap
        [0.015, 0.548], // conduit ferrule
      ],
      10,
      true
    );

    // Inner bulb globe peeking slightly below the shade rim
    b.addLathe(
      lx,
      0.425,
      [
        [0.004, 0.398],
        [0.026, 0.422],
        [0.016, 0.452],
      ],
      6,
      true
    );
  }

  return b.build();
}

// ============================================================================
// 5. sign_corridor_small_hanging_blade (0.24 x 0.95 x 0.92)
// ============================================================================

function generateSmallHangingBlade(): RawMeshData {
  const b = new MeshBuilder();

  // Wall mounting escutcheon plate (Z in [-0.03, +0.025], Y in [0.56, 0.95])
  b.addBeveledBox(0, 0.755, -0.002, 0.20, 0.38, 0.055, 0.009);
  // Top & bottom molded wall plate caps
  b.addBeveledBox(0, 0.934, 0.010, 0.22, 0.032, 0.045, 0.006);
  b.addBeveledBox(0, 0.576, 0.010, 0.22, 0.032, 0.045, 0.006);
  for (const bx of [-0.062, 0.062]) {
    for (const by of [0.625, 0.885]) {
      addHexBoltZ(b, bx, by, 0.022, 0.042, 0.011);
    }
  }

  // Sleek horizontal iron wall bracket arm (Y = 0.815, Z = 0.02..0.81)
  b.addBeveledBox(0, 0.815, 0.415, 0.046, 0.042, 0.79, 0.007);

  // Turned cast-iron spear-and-ball finial at outer arm tip (Z = 0.79..0.89 -> exact 0.92 depth!)
  addHorizontalLatheZ(
    b,
    0,
    0.815,
    [
      [0.026, 0.79],
      [0.036, 0.815],
      [0.020, 0.840],
      [0.026, 0.858],
      [0.004, 0.89],
    ],
    8,
    true
  );

  // Graceful curved wrought-iron lower bracket knee-scroll (Y = 0.60..0.81, Z = 0.02..0.24)
  const kneePts: Vec2[] = [];
  for (let i = 0; i <= 9; i++) {
    const t = i / 9;
    const angle = (1 - t) * Math.PI * 0.5;
    kneePts.push([0.81 - Math.sin(angle) * 0.19, 0.22 - Math.cos(angle) * 0.19]);
  }
  addScrollCurveYZ(b, 0, kneePts, 0.011, 5);

  // Upper forged diagonal tie-rod + small decorative S-curl crest above the bracket arm
  addStrut(b, [0, 0.915, 0.025], [0, 0.82, 0.62], 0.011, 5, true);
  const topCurl: Vec2[] = [];
  for (let i = 0; i <= 9; i++) {
    const a = (i / 9) * Math.PI * 1.55;
    const rad = 0.052 - (i / 9) * 0.024;
    topCurl.push([0.875 + Math.sin(a) * rad, 0.24 + Math.cos(a) * rad]);
  }
  addScrollCurveYZ(b, 0, topCurl, 0.009, 4);

  // Twin iron hanging ring assemblies at Z = 0.29 and Z = 0.70
  for (const rz of [0.29, 0.70]) {
    // Underside mounting lug collar on arm
    b.addBeveledBox(0, 0.785, rz, 0.056, 0.032, 0.044, 0.005);
    // Upper iron ring (in YZ plane)
    addTorusRingX(b, 0, 0.745, rz, 0.034, 0.0095, 8, 5);
    // Interlocking lower iron ring (in XY plane)
    addTorusRingZ(b, 0, 0.692, rz, 0.032, 0.0095, 8, 5);
    // Bolted wrought-iron clevis clasp gripping top rail of sign panel
    b.addBeveledBox(0, 0.650, rz, 0.096, 0.042, 0.048, 0.005);
    addHorizontalCylinderX(b, -0.056, 0.056, 0.645, rz, 0.009, 0.009, 6, true);
  }

  // Compact square pedestrian hanging sign panel (Y in [0.02, 0.64], Z in [0.18, 0.82])
  b.addBox(-0.036, 0.06, 0.22, 0.036, 0.60, 0.78);

  // Multi-step beveled wooden/iron perimeter frame (X in [-0.078, +0.078])
  b.addBeveledBox(0, 0.618, 0.50, 0.156, 0.056, 0.64, 0.012);
  b.addBeveledBox(0, 0.042, 0.50, 0.156, 0.056, 0.64, 0.012);
  b.addBeveledBox(0, 0.33, 0.208, 0.156, 0.53, 0.056, 0.012);
  b.addBeveledBox(0, 0.33, 0.792, 0.156, 0.53, 0.056, 0.012);

  // Proud cast-iron corner strap brackets with rivets (X in [-0.098, +0.098])
  for (const cy of [0.058, 0.602]) {
    for (const cz of [0.224, 0.776]) {
      b.addBeveledBox(0, cy, cz, 0.196, 0.068, 0.068, 0.008);
    }
  }

  // Bottom decorative cast-iron drop stud feet touching Y = 0
  for (const cz of [0.26, 0.76]) {
    b.addLathe(
      0,
      cz,
      [
        [0.004, 0.0],
        [0.018, 0.012],
        [0.014, 0.024],
      ],
      6
    );
  }

  // Double-sided raised beveled shop crest & horizontal double-bar emblem on +X and -X faces
  for (const side of [-1, 1] as const) {
    const x0 = side > 0 ? 0.034 : -0.054;
    const x1 = side > 0 ? 0.054 : -0.034;

    // Inner bead frame line
    b.addBox(x0, 0.105, 0.275, x1, 0.125, 0.745);
    b.addBox(x0, 0.535, 0.275, x1, 0.555, 0.745);
    b.addBox(x0, 0.125, 0.275, x1, 0.535, 0.295);
    b.addBox(x0, 0.125, 0.725, x1, 0.535, 0.745);

    // Sculpted diamond lozenge center plaque extruded along X
    const diamondOuterYZ: Vec2[] = [
      [0.33, 0.35],
      [0.19, 0.51],
      [0.33, 0.67],
      [0.47, 0.51],
    ];
    addExtrudedProfileX(
      b,
      side > 0 ? 0.034 : -0.056,
      side > 0 ? 0.056 : -0.034,
      diamondOuterYZ,
      true
    );
    const diamondInnerYZ: Vec2[] = [
      [0.33, 0.42],
      [0.25, 0.51],
      [0.33, 0.60],
      [0.41, 0.51],
    ];
    addExtrudedProfileX(
      b,
      side > 0 ? 0.056 : -0.072,
      side > 0 ? 0.072 : -0.056,
      diamondInnerYZ,
      true
    );
  }

  return b.build();
}

// ============================================================================
// 6. orn_corridor_brick_frieze_panel (2.10 x 0.65 x 0.16)
// ============================================================================

function generateBrickFriezePanel(): RawMeshData {
  const b = new MeshBuilder();

  const W = 2.10;
  const hw = W * 0.5;

  // Solid recessed masonry backing slab (embeds into wall plane Z in [-0.02, 0.045])
  b.addBox(-hw, 0.01, -0.02, hw, 0.64, 0.045);

  // Stepped bottom sill molding rail (Y in [0.0, 0.088], Z up to 0.128)
  const sillYZ: Vec2[] = [
    [0.0, 0.01],
    [0.0, 0.128],
    [0.036, 0.128],
    [0.052, 0.108],
    [0.074, 0.108],
    [0.088, 0.088],
    [0.088, 0.01],
  ];
  addExtrudedProfileX(b, -hw, hw, sillYZ, true);

  // Stepped top parapet frieze cornice cap (Y in [0.562, 0.65], Z up to 0.140 -> exact 0.16 depth)
  const crownYZ: Vec2[] = [
    [0.562, 0.01],
    [0.562, 0.090],
    [0.584, 0.112],
    [0.610, 0.112],
    [0.620, 0.140],
    [0.650, 0.140],
    [0.650, 0.01],
  ];
  addExtrudedProfileX(b, -hw, hw, crownYZ, true);

  // Left & right stepped masonry end-piers (composed of stacked crisp beveled stone/brick courses)
  for (const side of [-1, 1] as const) {
    const px = side * (hw - 0.095);
    for (let row = 0; row < 5; row++) {
      const cy = 0.135 + row * 0.095;
      const zOut = row % 2 === 0 ? 0.125 : 0.112;
      addFrontBeveledBlock(b, px, cy, 0.042, zOut, 0.175, 0.084, 0.008);
    }
    // Inner vertical return molding framing the recessed panel
    b.addBox(
      side * (hw - 0.215) - 0.022,
      0.088,
      0.042,
      side * (hw - 0.215) + 0.022,
      0.562,
      0.096
    );
  }

  // Top & bottom stepped soldier-course brick border moldings (16 upright soldier bricks each)
  const soldierCount = 16;
  const spanX = W - 0.50;
  const pitchX = spanX / soldierCount;
  const brickW = pitchX - 0.012;
  for (let i = 0; i < soldierCount; i++) {
    const cx = -spanX * 0.5 + (i + 0.5) * pitchX;
    const zRelief = i % 2 === 0 ? 0.096 : 0.086;
    // Bottom soldier course (Y = 0.092..0.172)
    addFrontBeveledBlock(b, cx, 0.132, 0.042, zRelief, brickW, 0.076, 0.007);
    // Top soldier course (Y = 0.478..0.558)
    addFrontBeveledBlock(b, cx, 0.518, 0.042, zRelief, brickW, 0.076, 0.007);
  }

  // Thin inner recessed frieze border bead framing the central relief bay
  b.addBox(-spanX * 0.5, 0.180, 0.042, spanX * 0.5, 0.196, 0.072);
  b.addBox(-spanX * 0.5, 0.454, 0.042, spanX * 0.5, 0.470, 0.072);

  // Subtle geometric diamond & dentil center relief inside the recessed panel (Y in [0.196, 0.454])
  // 3 stepped geometric diamond lozenges at X = -0.52, 0.0, +0.52
  const diamondXs = [-0.52, 0.0, 0.52];
  for (const dx of diamondXs) {
    const isCenter = dx === 0.0;
    const rx = isCenter ? 0.165 : 0.125;
    const ry = isCenter ? 0.110 : 0.088;
    const outerDia: Vec2[] = [
      [dx, 0.325 - ry],
      [dx + rx, 0.325],
      [dx, 0.325 + ry],
      [dx - rx, 0.325],
    ];
    addExtrudedProfileZ(b, 0.042, 0.088, outerDia, true);

    const innerDia: Vec2[] = [
      [dx, 0.325 - ry * 0.58],
      [dx + rx * 0.58, 0.325],
      [dx, 0.325 + ry * 0.58],
      [dx - rx * 0.58, 0.325],
    ];
    addExtrudedProfileZ(b, 0.088, 0.114, innerDia, true);

    // Center square keystone boss inside each diamond
    addFrontBeveledBlock(b, dx, 0.325, 0.110, 0.130, 0.042, 0.042, 0.006);
  }

  // Horizontal dentil teeth bridging between the diamonds
  const dentilCenters = [-0.26, 0.26];
  for (const dcx of dentilCenters) {
    b.addBox(dcx - 0.10, 0.312, 0.042, dcx + 0.10, 0.338, 0.076);
    for (const off of [-0.068, 0.0, 0.068]) {
      addFrontBeveledBlock(b, dcx + off, 0.325, 0.070, 0.102, 0.044, 0.064, 0.006);
    }
  }

  return b.build();
}

// ============================================================================
// 7. orn_corridor_corbel_brick_band (1.10 x 0.42 x 0.22)
// ============================================================================

function generateCorbelBrickBand(): RawMeshData {
  const b = new MeshBuilder();

  const W = 1.10;
  const hw = W * 0.5;

  // Continuous mortar backing bed embedded into wall plane (Z in [-0.02, 0.032])
  b.addBox(-hw, 0.0, -0.02, hw, 0.415, 0.032);

  // Course 1 (Bottom starter header-brick course, Y in [0.004, 0.078])
  // 10 crisp header bricks with subtle alternating sawtooth/dentil relief
  const c1Count = 10;
  const pitch = W / c1Count; // 0.110m
  const bw = pitch - 0.012; // 0.098m with crisp 1.2cm mortar joints
  for (let i = 0; i < c1Count; i++) {
    const cx = -hw + (i + 0.5) * pitch;
    const zFront = i % 2 === 0 ? 0.084 : 0.062;
    addFrontBeveledBlock(b, cx, 0.041, 0.026, zFront, bw, 0.070, 0.007);
  }

  // Recessed mortar shadow bed between courses 1 & 2
  b.addBox(-hw, 0.076, 0.024, hw, 0.088, 0.068);

  // Course 2 (Staggered half-brick projecting header corbel course, Y in [0.086, 0.162])
  // 9 full interior headers + 2 half end-headers so the module tiles seamlessly horizontally!
  for (let i = 0; i < c1Count - 1; i++) {
    const cx = -hw + (i + 1.0) * pitch;
    const zFront = i % 2 === 0 ? 0.122 : 0.106;
    addFrontBeveledBlock(b, cx, 0.124, 0.028, zFront, bw, 0.072, 0.007);
  }
  // Left & right half-headers at module seam
  addFrontBeveledBlock(b, -hw + pitch * 0.23, 0.124, 0.028, 0.106, pitch * 0.44, 0.072, 0.006);
  addFrontBeveledBlock(b, hw - pitch * 0.23, 0.124, 0.028, 0.106, pitch * 0.44, 0.072, 0.006);

  // Stepped masonry shelf backing between courses 2 & 3
  b.addBox(-hw, 0.160, 0.026, hw, 0.172, 0.102);

  // Course 3 (Stepped projecting header-brick corbel course, Y in [0.170, 0.250])
  // Back in phase with Course 1, stepping out further to Z = 0.158
  for (let i = 0; i < c1Count; i++) {
    const cx = -hw + (i + 0.5) * pitch;
    const zFront = i % 2 === 0 ? 0.158 : 0.138;
    addFrontBeveledBlock(b, cx, 0.210, 0.030, zFront, bw, 0.076, 0.008);
  }

  // Stepped masonry shelf backing between courses 3 & 4
  b.addBox(-hw, 0.248, 0.030, hw, 0.260, 0.134);

  // Course 4 (Upper paired corbel bracket teeth alternating with recessed frieze stretchers, Y in [0.258, 0.344])
  for (let i = 0; i < c1Count; i++) {
    const cx = -hw + (i + 0.5) * pitch;
    const isCorbelTooth = i % 2 === 0;
    const zFront = isCorbelTooth ? 0.194 : 0.146;
    addFrontBeveledBlock(b, cx, 0.301, 0.032, zFront, bw, 0.082, 0.008);
  }

  // Crowning stepped brick/terracotta cornice cap (Y in [0.348, 0.420], Z up to 0.20)
  // Divided into 3 tight coping blocks with crisp vertical joints
  const capProfileYZ: Vec2[] = [
    [0.348, 0.02],
    [0.348, 0.174],
    [0.366, 0.174],
    [0.376, 0.198],
    [0.412, 0.198],
    [0.420, 0.188],
    [0.420, 0.02],
  ];
  const segW = W / 3;
  for (let s = 0; s < 3; s++) {
    const x0 = -hw + s * segW + 0.004;
    const x1 = -hw + (s + 1) * segW - 0.004;
    addExtrudedProfileX(b, x0, x1, capProfileYZ, true);
  }

  return b.build();
}

// ============================================================================
// 8. orn_corridor_stone_date_tablet (1.65 x 0.68 x 0.18)
// ============================================================================

function generateStoneDateTablet(): RawMeshData {
  const b = new MeshBuilder();

  const W = 1.65;
  const hw = W * 0.5;

  // Main carved buff limestone backing slab (Z in [-0.02, 0.068])
  b.addBeveledBox(0, 0.34, 0.024, W - 0.02, 0.64, 0.088, 0.010);

  // Bottom stepped limestone sill ledge (Y in [0.0, 0.072], Z up to 0.142)
  const sillYZ: Vec2[] = [
    [0.0, 0.01],
    [0.0, 0.138],
    [0.032, 0.138],
    [0.048, 0.116],
    [0.072, 0.116],
    [0.072, 0.01],
  ];
  addExtrudedProfileX(b, -hw, hw, sillYZ, true);

  // Top stepped parapet crowning cornice cap (Y in [0.604, 0.68], Z up to 0.160)
  const capYZ: Vec2[] = [
    [0.604, 0.01],
    [0.604, 0.118],
    [0.626, 0.136],
    [0.642, 0.160],
    [0.672, 0.160],
    [0.680, 0.148],
    [0.680, 0.01],
  ];
  addExtrudedProfileX(b, -hw, hw, capYZ, true);

  // Central date/name tablet double-beveled border frame (X in [-0.54, +0.54], Y in [0.095, 0.585])
  // Outer raised beveled limestone frame rails (Z = 0.065..0.134)
  // Top & bottom outer rails
  addFrontBeveledBlock(b, 0, 0.556, 0.062, 0.134, 1.08, 0.062, 0.012);
  addFrontBeveledBlock(b, 0, 0.124, 0.062, 0.134, 1.08, 0.062, 0.012);
  // Left & right outer stiles
  addFrontBeveledBlock(b, -0.508, 0.340, 0.062, 0.134, 0.064, 0.376, 0.012);
  addFrontBeveledBlock(b, 0.508, 0.340, 0.062, 0.134, 0.064, 0.376, 0.012);

  // Inner stepped second-bevel border fillet (Z = 0.064..0.106)
  addFrontBeveledBlock(b, 0, 0.506, 0.062, 0.106, 0.96, 0.038, 0.008);
  addFrontBeveledBlock(b, 0, 0.174, 0.062, 0.106, 0.96, 0.038, 0.008);
  addFrontBeveledBlock(b, -0.456, 0.340, 0.062, 0.106, 0.040, 0.300, 0.008);
  addFrontBeveledBlock(b, 0.456, 0.340, 0.062, 0.106, 0.040, 0.300, 0.008);

  // Corner eared geometric tabs where outer border meets the stiles
  for (const sx of [-0.525, 0.525]) {
    for (const sy of [0.115, 0.565]) {
      addFrontBeveledBlock(b, sx, sy, 0.062, 0.146, 0.072, 0.072, 0.009);
    }
  }

  // Smooth recessed inner inscription field (Z = 0.068..0.080)
  b.addBox(-0.438, 0.190, 0.064, 0.438, 0.490, 0.080);

  // Restrained 1920s geometric carved inscription relief ("1914" + crisp horizontal rule bars)
  // Upper & lower fine horizontal divider rules
  b.addBox(-0.37, 0.442, 0.078, 0.37, 0.456, 0.092);
  b.addBox(-0.37, 0.224, 0.078, 0.37, 0.238, 0.092);

  // Flanking diamond stops on left and right of date numerals
  for (const sx of [-0.335, 0.335]) {
    const stopDia: Vec2[] = [
      [sx, 0.312],
      [sx + 0.028, 0.340],
      [sx, 0.368],
      [sx - 0.028, 0.340],
    ];
    addExtrudedProfileZ(b, 0.078, 0.102, stopDia, true);
  }

  // Carved geometric numeral strokes "1 9 1 4" (X in [-0.24, +0.24], Y in [0.268, 0.412])
  // '1' at x = -0.20
  addFrontBeveledBlock(b, -0.20, 0.340, 0.078, 0.102, 0.032, 0.142, 0.004);
  addFrontBeveledBlock(b, -0.20, 0.278, 0.078, 0.102, 0.064, 0.022, 0.003);
  addFrontBeveledBlock(b, -0.214, 0.400, 0.078, 0.102, 0.044, 0.022, 0.003);

  // '9' at x = -0.07
  addFrontBeveledBlock(b, -0.07, 0.400, 0.078, 0.102, 0.086, 0.024, 0.003);
  addFrontBeveledBlock(b, -0.07, 0.338, 0.078, 0.102, 0.086, 0.024, 0.003);
  addFrontBeveledBlock(b, -0.07, 0.278, 0.078, 0.102, 0.086, 0.024, 0.003);
  addFrontBeveledBlock(b, -0.102, 0.370, 0.078, 0.102, 0.024, 0.068, 0.003);
  addFrontBeveledBlock(b, -0.038, 0.340, 0.078, 0.102, 0.024, 0.136, 0.003);

  // '1' at x = +0.065
  addFrontBeveledBlock(b, 0.065, 0.340, 0.078, 0.102, 0.032, 0.142, 0.004);
  addFrontBeveledBlock(b, 0.065, 0.278, 0.078, 0.102, 0.064, 0.022, 0.003);
  addFrontBeveledBlock(b, 0.051, 0.400, 0.078, 0.102, 0.044, 0.022, 0.003);

  // '4' at x = +0.195
  addFrontBeveledBlock(b, 0.164, 0.372, 0.078, 0.102, 0.024, 0.076, 0.003);
  addFrontBeveledBlock(b, 0.220, 0.340, 0.078, 0.102, 0.026, 0.142, 0.004);
  addFrontBeveledBlock(b, 0.196, 0.334, 0.078, 0.102, 0.088, 0.024, 0.003);

  // Flanking carved geometric limestone end-blocks (X in [-0.80, -0.58] and [+0.58, +0.80])
  for (const side of [-1, 1] as const) {
    const ex = side * 0.69;
    // Main proud stepped end-block body
    addFrontBeveledBlock(b, ex, 0.340, 0.062, 0.132, 0.215, 0.495, 0.012);

    // Top & bottom triglyph-inspired stepped geometric cap & base bands
    addFrontBeveledBlock(b, ex, 0.556, 0.120, 0.152, 0.226, 0.052, 0.008);
    addFrontBeveledBlock(b, ex, 0.124, 0.120, 0.152, 0.226, 0.052, 0.008);

    // 3 proud vertical geometric ribs flanking a centered square carved rosette boss
    for (const dx of [-0.062, 0.0, 0.062]) {
      addFrontBeveledBlock(b, ex + dx, 0.456, 0.124, 0.148, 0.032, 0.125, 0.005);
      addFrontBeveledBlock(b, ex + dx, 0.224, 0.124, 0.148, 0.032, 0.125, 0.005);
    }

    // Center geometric stepped square-and-diamond carved medallion on each end-block
    addFrontBeveledBlock(b, ex, 0.340, 0.124, 0.152, 0.118, 0.088, 0.008);
    const endDia: Vec2[] = [
      [ex, 0.304],
      [ex + 0.044, 0.340],
      [ex, 0.376],
      [ex - 0.044, 0.340],
    ];
    addExtrudedProfileZ(b, 0.148, 0.160, endDia, true);
  }

  return b.build();
}

// ============================================================================
// Exported Catalog Entries
// ============================================================================

export const HIST_CORRIDOR_SIGNS_AND_FRIEZES: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'sign_corridor_tall_blade_modern_loft',
      name: '1900s–1920s Tall Loft Projecting Vertical Steel Blade Sign',
      category: 'signage',
      tags: ['historical', 'commercial', 'tall_blade', 'loft', 'pier_spandrel', 'vertical_sign'],
      eraRange: [1900, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sign_corridor_tall_blade_modern_loft',
        params: {},
      },
      bounds: { width: 0.34, height: 4.6, depth: 1.25 },
      embedDepth: 0.04,
      protrusionDepth: 1.21,
      sockets: [],
      defaultColor: [0.18, 0.19, 0.21],
      roughness: 0.42,
      metalness: 0.72,
    },
    generate: () => generateTallBladeModernLoft(),
  },
  {
    manifest: {
      id: 'sign_corridor_tall_blade_vintage_marquee',
      name: '1920s Vintage Vertical Marquee Projecting Blade Sign',
      category: 'signage',
      tags: ['historical', 'commercial', 'tall_blade', 'vintage', 'vertical_sign', 'stepped_parapet'],
      eraRange: [1910, 1940],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sign_corridor_tall_blade_vintage_marquee',
        params: {},
      },
      bounds: { width: 0.38, height: 4.4, depth: 1.3 },
      embedDepth: 0.04,
      protrusionDepth: 1.26,
      sockets: [],
      defaultColor: [0.16, 0.2, 0.26],
      roughness: 0.36,
      metalness: 0.76,
    },
    generate: () => generateTallBladeVintageMarquee(),
  },
  {
    manifest: {
      id: 'sign_corridor_tall_blade_iron_bracket',
      name: '1900s Wrought-Iron Scroll-Bracket Vertical Commercial Blade Sign',
      category: 'signage',
      tags: ['historical', 'commercial', 'tall_blade', 'vernacular', 'vertical_sign'],
      eraRange: [1890, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sign_corridor_tall_blade_iron_bracket',
        params: {},
      },
      bounds: { width: 0.3, height: 3.8, depth: 1.15 },
      embedDepth: 0.03,
      protrusionDepth: 1.12,
      sockets: [],
      defaultColor: [0.2, 0.19, 0.18],
      roughness: 0.4,
      metalness: 0.78,
    },
    generate: () => generateTallBladeIronBracket(),
  },
  {
    manifest: {
      id: 'sign_corridor_fascia_signboard_lit',
      name: '1910s Storefront Fascia Signboard with Gooseneck Barn Lamps',
      category: 'signage',
      tags: ['historical', 'commercial', 'vernacular', 'taxpayer', 'storefront_sign'],
      eraRange: [1895, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sign_corridor_fascia_signboard_lit',
        params: {},
      },
      bounds: { width: 2.6, height: 0.72, depth: 0.55 },
      embedDepth: 0.02,
      protrusionDepth: 0.53,
      sockets: [],
      defaultColor: [0.18, 0.19, 0.2],
      roughness: 0.45,
      metalness: 0.58,
    },
    generate: () => generateFasciaSignboardLit(),
  },
  {
    manifest: {
      id: 'sign_corridor_small_hanging_blade',
      name: '1900s Pedestrian Hanging Shop Blade Sign with Iron Bracket',
      category: 'signage',
      tags: ['historical', 'commercial', 'vernacular', 'infill', 'victorian'],
      eraRange: [1885, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sign_corridor_small_hanging_blade',
        params: {},
      },
      bounds: { width: 0.24, height: 0.95, depth: 0.92 },
      embedDepth: 0.03,
      protrusionDepth: 0.89,
      sockets: [],
      defaultColor: [0.34, 0.15, 0.14],
      roughness: 0.42,
      metalness: 0.62,
    },
    generate: () => generateSmallHangingBlade(),
  },
  {
    manifest: {
      id: 'orn_corridor_brick_frieze_panel',
      name: '1910s Stepped Soldier-Course Brick & Stone Parapet Frieze Panel',
      category: 'facade_ornament',
      tags: ['historical', 'vernacular', 'buff_brick', 'brick_frieze', 'corbel', 'minimal_trim'],
      eraRange: [1895, 1935],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'orn_corridor_brick_frieze_panel',
        params: {},
      },
      bounds: { width: 2.1, height: 0.65, depth: 0.16 },
      embedDepth: 0.02,
      protrusionDepth: 0.14,
      sockets: [],
      defaultColor: [0.78, 0.74, 0.66],
      roughness: 0.82,
      metalness: 0.0,
    },
    generate: () => generateBrickFriezePanel(),
  },
  {
    manifest: {
      id: 'orn_corridor_corbel_brick_band',
      name: '1900s Stepped Header-Brick Corbel Cornice Band Module',
      category: 'cornice_bracket',
      tags: ['historical', 'vernacular', 'taxpayer', 'brick', 'corbel', 'minimal_trim'],
      eraRange: [1885, 1935],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'orn_corridor_corbel_brick_band',
        params: {},
      },
      bounds: { width: 1.1, height: 0.42, depth: 0.22 },
      embedDepth: 0.02,
      protrusionDepth: 0.2,
      sockets: [],
      defaultColor: [0.54, 0.31, 0.24],
      roughness: 0.85,
      metalness: 0.0,
    },
    generate: () => generateCorbelBrickBand(),
  },
  {
    manifest: {
      id: 'orn_corridor_stone_date_tablet',
      name: '1920s Carved Limestone Stepped-Parapet Date Tablet Plaque',
      category: 'facade_ornament',
      tags: ['historical', 'commercial', 'stepped_parapet', 'stone', 'vernacular'],
      eraRange: [1900, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'orn_corridor_stone_date_tablet',
        params: {},
      },
      bounds: { width: 1.65, height: 0.68, depth: 0.18 },
      embedDepth: 0.02,
      protrusionDepth: 0.16,
      sockets: [],
      defaultColor: [0.8, 0.77, 0.7],
      roughness: 0.78,
      metalness: 0.0,
    },
    generate: () => generateStoneDateTablet(),
  },
];
