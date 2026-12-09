import { MeshBuilder, type RawMeshData, type Vec2, type Vec3 } from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

// ============================================================================
// Shared Micro-Geometry Primitives & 1880s–1900s Italianate Helpers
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
 * Normalizes winding so all side quads and ear-clipped end caps have outward normals.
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
  const n = Math.max(4, segments);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const p00: Vec3 = [x0, cy + c0 * r0, cz + s0 * r0];
    const p10: Vec3 = [x1, cy + c0 * r1, cz + s0 * r1];
    const p11: Vec3 = [x1, cy + c1 * r1, cz + s1 * r1];
    const p01: Vec3 = [x0, cy + c1 * r0, cz + s1 * r0];
    b.addQuad(p01, p11, p10, p00);

    if (capEnds && r0 > 1e-6) {
      b.addFlatTri([x0, cy, cz], p01, p00);
    }
    if (capEnds && r1 > 1e-6) {
      b.addFlatTri([x1, cy, cz], p10, p11);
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
  const n = Math.max(4, segments);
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

    if (capEnds && r0 > 1e-6) {
      b.addFlatTri([cx, cy, z0], p10, p00);
    }
    if (capEnds && r1 > 1e-6) {
      b.addFlatTri([cx, cy, z1], p01, p11);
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
 * Sweep a closed 2D cross-section `[normalOffset, z]` along an arbitrary smooth 2D polyline
 * in the XY plane ordered from right-to-left (so outward normal `N = (Ty, -Tx)` points up/out).
 */
function addCurveMoldingStrip(
  b: MeshBuilder,
  curvePtsXY: readonly Vec2[],
  profileNZ: readonly Vec2[],
  capEnds = true
): void {
  if (curvePtsXY.length < 2 || profileNZ.length < 3) return;
  const pts: Vec2[] =
    signedArea2D(profileNZ) > 0 ? [...profileNZ] : [...profileNZ].reverse();
  const m = pts.length;
  const count = curvePtsXY.length;

  const segNormals: Vec2[] = [];
  for (let i = 0; i < count - 1; i++) {
    const dx = curvePtsXY[i + 1][0] - curvePtsXY[i][0];
    const dy = curvePtsXY[i + 1][1] - curvePtsXY[i][1];
    const len = Math.hypot(dx, dy) || 1;
    // Outward normal for right-to-left curve: (dy, -dx) / len
    segNormals.push([dy / len, -dx / len]);
  }

  const rings: Vec3[][] = [];
  for (let i = 0; i < count; i++) {
    let nx: number;
    let ny: number;
    if (i === 0) {
      [nx, ny] = segNormals[0];
    } else if (i === count - 1) {
      [nx, ny] = segNormals[count - 2];
    } else {
      const [n0x, n0y] = segNormals[i - 1];
      const [n1x, n1y] = segNormals[i];
      nx = n0x + n1x;
      ny = n0y + n1y;
      const nLen = Math.hypot(nx, ny);
      if (nLen < 1e-5) {
        nx = n0x;
        ny = n0y;
      } else {
        nx /= nLen;
        ny /= nLen;
        const miterDot = Math.max(0.72, nx * n0x + ny * n0y);
        nx /= miterDot;
        ny /= miterDot;
      }
    }
    const [bx, by] = curvePtsXY[i];
    const ring: Vec3[] = [];
    for (let j = 0; j < m; j++) {
      const [nOff, zVal] = pts[j];
      ring.push([bx + nx * nOff, by + ny * nOff, zVal]);
    }
    rings.push(ring);
  }

  for (let s = 0; s < count - 1; s++) {
    const r0 = rings[s];
    const r1 = rings[s + 1];
    for (let j = 0; j < m; j++) {
      const jNext = (j + 1) % m;
      b.addQuad(r0[j], r1[j], r1[jNext], r0[jNext]);
    }
  }

  if (capEnds) {
    const tris = triangulateSimple2D(pts);
    const firstRing = rings[0];
    const lastRing = rings[count - 1];
    for (const [i0, i1, i2] of tris) {
      b.addFlatTri(firstRing[i0], firstRing[i1], firstRing[i2]);
      b.addFlatTri(lastRing[i0], lastRing[i2], lastRing[i1]);
    }
  }
}

/**
 * Add an oriented rectangular bar between 3D points `p0` and `p1` with local half-width `hw`
 * (aligned along the cross product with `upHint`) and half-thickness `ht`.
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
    ux = 0;
    uy = 1;
    uz = 0;
    uLen = 1;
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

/**
 * Add a front-beveled rectangular block anchored at `zBack` and projecting to `zFront`
 * with a crisp chamfered front face.
 */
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
  const bv = Math.min(bevel, w * 0.25, h * 0.25, depth * 0.45);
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
  b.addQuad(
    [cx - hw, cy - hh, zBack],
    [cx + hw, cy - hh, zBack],
    [cx + hw, cy - hh, zMid],
    [cx - hw, cy - hh, zMid]
  );
  b.addQuad(
    [cx + hw, cy - hh, zBack],
    [cx + hw, cy + hh, zBack],
    [cx + hw, cy + hh, zMid],
    [cx + hw, cy - hh, zMid]
  );
  b.addQuad(
    [cx + hw, cy + hh, zBack],
    [cx - hw, cy + hh, zBack],
    [cx - hw, cy + hh, zMid],
    [cx + hw, cy + hh, zMid]
  );
  b.addQuad(
    [cx - hw, cy + hh, zBack],
    [cx - hw, cy - hh, zBack],
    [cx - hw, cy - hh, zMid],
    [cx - hw, cy + hh, zMid]
  );
  // 4 beveled slopes
  b.addQuad(
    [cx - hw, cy - hh, zMid],
    [cx + hw, cy - hh, zMid],
    [cx + iw, cy - ih, zFront],
    [cx - iw, cy - ih, zFront]
  );
  b.addQuad(
    [cx + hw, cy - hh, zMid],
    [cx + hw, cy + hh, zMid],
    [cx + iw, cy + ih, zFront],
    [cx + iw, cy - ih, zFront]
  );
  b.addQuad(
    [cx + hw, cy + hh, zMid],
    [cx - hw, cy + hh, zMid],
    [cx - iw, cy + ih, zFront],
    [cx + iw, cy + ih, zFront]
  );
  b.addQuad(
    [cx - hw, cy + hh, zMid],
    [cx - hw, cy - hh, zMid],
    [cx - iw, cy - ih, zFront],
    [cx - iw, cy + ih, zFront]
  );
  // Front face (+Z)
  b.addQuad(
    [cx - iw, cy - ih, zFront],
    [cx + iw, cy - ih, zFront],
    [cx + iw, cy + ih, zFront],
    [cx - iw, cy + ih, zFront]
  );
}

/**
 * Add a front-beveled panel oriented along a horizontal XZ segment `p0 -> p1` (left-to-right viewed
 * from exterior `+Z`), projecting along the segment's outward normal from `nBack` to `nFront`.
 */
function addOrientedFrontBeveledPanel(
  b: MeshBuilder,
  p0: Vec2,
  p1: Vec2,
  cy: number,
  w: number,
  h: number,
  nBack: number,
  nFront: number,
  bevel = 0.01
): void {
  const dx = p1[0] - p0[0];
  const dz = p1[1] - p0[1];
  const len = Math.hypot(dx, dz);
  const depth = nFront - nBack;
  if (len < 1e-5 || depth <= 1e-5 || w <= 1e-5 || h <= 1e-5) return;

  const tx = dx / len;
  const tz = dz / len;
  // Outward normal in XZ: (-tz, tx) so (T, U, N) is right-handed
  const nx = -tz;
  const nz = tx;
  const mx = (p0[0] + p1[0]) * 0.5;
  const mz = (p0[1] + p1[1]) * 0.5;

  const bv = Math.min(bevel, w * 0.25, h * 0.25, depth * 0.45);
  const hw = w * 0.5;
  const hh = h * 0.5;
  const iw = hw - bv;
  const ih = hh - bv;
  const nMid = nFront - bv;

  const pt = (lx: number, ly: number, ln: number): Vec3 => [
    mx + tx * lx + nx * ln,
    cy + ly,
    mz + tz * lx + nz * ln,
  ];

  // Back face
  b.addQuad(pt(hw, -hh, nBack), pt(-hw, -hh, nBack), pt(-hw, hh, nBack), pt(hw, hh, nBack));
  // 4 straight sides
  b.addQuad(pt(-hw, -hh, nBack), pt(hw, -hh, nBack), pt(hw, -hh, nMid), pt(-hw, -hh, nMid));
  b.addQuad(pt(hw, -hh, nBack), pt(hw, hh, nBack), pt(hw, hh, nMid), pt(hw, -hh, nMid));
  b.addQuad(pt(hw, hh, nBack), pt(-hw, hh, nBack), pt(-hw, hh, nMid), pt(hw, hh, nMid));
  b.addQuad(pt(-hw, hh, nBack), pt(-hw, -hh, nBack), pt(-hw, -hh, nMid), pt(-hw, hh, nMid));
  // 4 beveled slopes
  b.addQuad(pt(-hw, -hh, nMid), pt(hw, -hh, nMid), pt(iw, -ih, nFront), pt(-iw, -ih, nFront));
  b.addQuad(pt(hw, -hh, nMid), pt(hw, hh, nMid), pt(iw, ih, nFront), pt(iw, -ih, nFront));
  b.addQuad(pt(hw, hh, nMid), pt(-hw, hh, nMid), pt(-iw, ih, nFront), pt(iw, ih, nFront));
  b.addQuad(pt(-hw, hh, nMid), pt(-hw, -hh, nMid), pt(-iw, -ih, nFront), pt(-iw, ih, nFront));
  // Front face
  b.addQuad(pt(-iw, -ih, nFront), pt(iw, -ih, nFront), pt(iw, ih, nFront), pt(-iw, ih, nFront));
}

/**
 * Sweep a 2D `[y, outwardOffset]` molding profile along a horizontal XZ polyline `ptsXZ`
 * (ordered left-to-right viewed from exterior `+Z`), with clean vertical mitered joints and end caps.
 */
function addSweptHorizontalPolylineProfile(
  b: MeshBuilder,
  ptsXZ: readonly Vec2[],
  profileYN: readonly Vec2[],
  capEnds = true
): void {
  if (ptsXZ.length < 2 || profileYN.length < 3) return;
  const prof: Vec2[] =
    signedArea2D(profileYN) < 0 ? [...profileYN] : [...profileYN].reverse();
  const m = prof.length;
  const count = ptsXZ.length;

  const segNormals: Vec2[] = [];
  for (let i = 0; i < count - 1; i++) {
    const dx = ptsXZ[i + 1][0] - ptsXZ[i][0];
    const dz = ptsXZ[i + 1][1] - ptsXZ[i][1];
    const len = Math.hypot(dx, dz) || 1;
    segNormals.push([-dz / len, dx / len]);
  }

  const rings: Vec3[][] = [];
  for (let i = 0; i < count; i++) {
    let nx: number;
    let nz: number;
    if (i === 0) {
      [nx, nz] = segNormals[0];
    } else if (i === count - 1) {
      [nx, nz] = segNormals[count - 2];
    } else {
      const [n0x, n0z] = segNormals[i - 1];
      const [n1x, n1z] = segNormals[i];
      nx = n0x + n1x;
      nz = n0z + n1z;
      const nLen = Math.hypot(nx, nz) || 1;
      nx /= nLen;
      nz /= nLen;
      const dot = Math.max(0.65, nx * n0x + nz * n0z);
      nx /= dot;
      nz /= dot;
    }
    const [bx, bz] = ptsXZ[i];
    const ring: Vec3[] = [];
    for (let j = 0; j < m; j++) {
      const [yVal, nOff] = prof[j];
      ring.push([bx + nx * nOff, yVal, bz + nz * nOff]);
    }
    rings.push(ring);
  }

  for (let s = 0; s < count - 1; s++) {
    const r0 = rings[s];
    const r1 = rings[s + 1];
    for (let j = 0; j < m; j++) {
      const jNext = (j + 1) % m;
      b.addQuad(r0[j], r1[j], r1[jNext], r0[jNext]);
    }
  }

  if (capEnds) {
    const ptsNY: Vec2[] = prof.map(([y, n]) => [n, y]);
    const tris = triangulateSimple2D(ptsNY);
    const firstRing = rings[0];
    const lastRing = rings[count - 1];
    for (const [i0, i1, i2] of tris) {
      b.addFlatTri(lastRing[i0], lastRing[i2], lastRing[i1]);
      b.addFlatTri(firstRing[i0], firstRing[i1], firstRing[i2]);
    }
  }
}

/** Add a turned circular cast-iron rosette medallion on the front (+Z) face. */
function addCastIronRosette(
  b: MeshBuilder,
  cx: number,
  cy: number,
  zBase: number,
  radius: number,
  depth: number,
  petals = 4
): void {
  addHorizontalCylinderZ(b, cx, cy, zBase, zBase + depth * 0.65, radius, radius * 0.88, 8, true);
  addHorizontalCylinderZ(
    b,
    cx,
    cy,
    zBase + depth * 0.6,
    zBase + depth,
    radius * 0.42,
    radius * 0.24,
    6,
    true
  );
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2;
    const px = cx + Math.cos(a) * radius * 0.66;
    const py = cy + Math.sin(a) * radius * 0.66;
    addHorizontalCylinderZ(
      b,
      px,
      py,
      zBase + depth * 0.48,
      zBase + depth * 0.86,
      radius * 0.22,
      radius * 0.14,
      5,
      true
    );
  }
}

// ============================================================================
// Shared Hood-Only Italianate Window Sub-Assemblies (ZERO +Z Mid-Jamb Casings!)
// ============================================================================

/**
 * Recessed double-hung timber sash strictly inside the brick reveal (`Z <= -0.025`).
 * Zero exterior `+Z` side casings, zero solid glass quads!
 */
function addHoodOnlyRecessedSash(
  b: MeshBuilder,
  W: number,
  H: number,
  opts: {
    twoOverTwo: boolean;
    embedDepth?: number;
    archedCornerFillets?: boolean;
  }
): void {
  const hw = W * 0.5;
  const zBack = -(opts.embedDepth ?? 0.22);

  for (const s of [-1, 1]) {
    const jx0 = s < 0 ? -hw : hw - 0.036;
    const jx1 = s < 0 ? -hw + 0.036 : hw;
    b.addBox(jx0, 0.015, zBack, jx1, H - 0.01, -0.042);
    const bx = s < 0 ? -hw + 0.022 : hw - 0.022;
    b.addBeveledBox(bx, H * 0.5, -0.05, 0.026, H - 0.03, 0.046, 0.005);
    const px = s < 0 ? -hw + 0.038 : hw - 0.038;
    b.addBox(px - 0.006, 0.02, -0.145, px + 0.006, H - 0.02, -0.125);
  }

  b.addBox(-hw, H - 0.042, zBack, hw, H - 0.005, -0.038);
  b.addBeveledBox(0, 0.024, (zBack - 0.04) * 0.5, W - 0.02, 0.034, Math.abs(zBack + 0.04), 0.006);

  const innerHW = hw - 0.036;
  const meetY = H * 0.505;
  const stileW = 0.044;

  // Upper sash (recessed deeper: Z = -0.155)
  const uZ = -0.155;
  const uD = 0.038;
  const uBotY = meetY - 0.022;
  const uTopY = H - 0.042;
  const uMidY = (uBotY + uTopY) * 0.5;
  const uH = uTopY - uBotY;
  b.addBeveledBox(-innerHW + stileW * 0.5, uMidY, uZ, stileW, uH, uD, 0.006);
  b.addBeveledBox(innerHW - stileW * 0.5, uMidY, uZ, stileW, uH, uD, 0.006);
  b.addBeveledBox(0, uTopY - 0.028, uZ, innerHW * 2 - 0.004, 0.056, uD, 0.006);
  b.addBeveledBox(0, uBotY + 0.02, uZ, innerHW * 2 - 0.004, 0.04, uD + 0.006, 0.006);

  if (opts.archedCornerFillets) {
    for (const s of [-1, 1]) {
      b.addBeveledBox(s * (innerHW - stileW - 0.042), uTopY - 0.07, uZ, 0.084, 0.044, uD - 0.008, 0.005);
    }
  }

  if (opts.twoOverTwo) {
    b.addBeveledBox(0, uMidY, uZ, 0.022, uH - 0.07, 0.03, 0.005);
  }

  // Lower sash (Z = -0.112)
  const lZ = -0.112;
  const lD = 0.038;
  const lBotY = 0.038;
  const lTopY = meetY + 0.022;
  const lMidY = (lBotY + lTopY) * 0.5;
  const lH = lTopY - lBotY;
  b.addBeveledBox(-innerHW + stileW * 0.5, lMidY, lZ, stileW, lH, lD, 0.006);
  b.addBeveledBox(innerHW - stileW * 0.5, lMidY, lZ, stileW, lH, lD, 0.006);
  b.addBeveledBox(0, lTopY - 0.02, lZ, innerHW * 2 - 0.004, 0.04, lD + 0.006, 0.006);
  b.addBeveledBox(0, lBotY + 0.034, lZ, innerHW * 2 - 0.004, 0.068, lD, 0.006);

  if (opts.twoOverTwo) {
    b.addBeveledBox(0, lMidY, lZ, 0.022, lH - 0.08, 0.03, 0.005);
  }

  // Period sash lock + twin brass lift pulls (strictly at Z < -0.07)
  b.addBeveledBox(0, meetY + 0.026, -0.13, 0.052, 0.018, 0.034, 0.004);
  for (const lx of [-innerHW * 0.5, innerHW * 0.5]) {
    b.addBeveledBox(lx, lBotY + 0.036, lZ + 0.02, 0.048, 0.018, 0.016, 0.004);
  }
}

/**
 * Projecting beveled Italianate limestone lug sill (`Y in [depthBottom, 0.02]`).
 */
function addItalianateLugSill(
  b: MeshBuilder,
  W: number,
  opts: {
    protrusion?: number;
    depthBottom?: number;
    lugOverhang?: number;
    corbelStyle?: 'none' | 'petite' | 'deep';
  } = {}
): void {
  const hw = W * 0.5;
  const overhang = opts.lugOverhang ?? 0.11;
  const xHalf = hw + overhang;
  const zFront = opts.protrusion ?? 0.16;
  const yBot = opts.depthBottom ?? -0.09;

  const sillProfileYZ: Vec2[] = [
    [yBot, -0.06],
    [yBot, zFront - 0.038],
    [yBot + 0.014, zFront - 0.038],
    [yBot + 0.014, zFront - 0.022],
    [yBot, zFront - 0.022],
    [yBot, zFront - 0.008],
    [yBot + 0.016, zFront],
    [-0.004, zFront],
    [0.006, zFront - 0.012],
    [0.02, -0.06],
  ];
  addExtrudedProfileX(b, -xHalf, xHalf, sillProfileYZ, true);

  // Recessed under-sill apron fascia
  b.addBeveledBox(0, yBot - 0.016, zFront * 0.42, W + 0.04, 0.032, zFront * 0.84, 0.007);

  // Raised end lug shoulders
  for (const s of [-1, 1]) {
    const lugCx = s * (hw + overhang * 0.48);
    addFrontBeveledBlock(b, lugCx, (yBot + 0.012) * 0.5, 0.0, zFront + 0.012, overhang * 0.96, 0.015 - yBot, 0.008);
  }

  const corbelStyle = opts.corbelStyle ?? 'none';
  if (corbelStyle === 'petite') {
    const corbelYZ: Vec2[] = [
      [yBot - 0.068, 0.0],
      [yBot - 0.068, 0.042],
      [yBot - 0.044, 0.064],
      [yBot - 0.02, 0.075],
      [yBot + 0.002, 0.112],
      [yBot + 0.002, 0.0],
    ];
    for (const s of [-1, 1]) {
      const cx = s * (hw - 0.065);
      addExtrudedProfileX(b, cx - 0.042, cx + 0.042, corbelYZ, true);
    }
  } else if (corbelStyle === 'deep') {
    const corbelYZ: Vec2[] = [
      [yBot - 0.118, 0.0],
      [yBot - 0.118, 0.045],
      [yBot - 0.09, 0.072],
      [yBot - 0.056, 0.066],
      [yBot - 0.026, 0.105],
      [yBot + 0.002, 0.145],
      [yBot + 0.002, 0.0],
    ];
    for (const s of [-1, 1]) {
      const cx = s * (hw - 0.055);
      addExtrudedProfileX(b, cx - 0.052, cx + 0.052, corbelYZ, true);
      addHorizontalCylinderX(b, cx - 0.058, cx + 0.058, yBot - 0.095, 0.052, 0.018, 0.018, 8, true);
      b.addBeveledBox(cx, yBot - 0.048, 0.088, 0.042, 0.062, 0.036, 0.005);
    }
  }
}

/**
 * Short scrolled Italianate upper-corner console corbel hanging strictly along the upper corner
 * (`height` 0.16–0.32m) — NEVER extending down the mid-jambs!
 */
function addUpperScrollConsole(
  b: MeshBuilder,
  xCenter: number,
  yTop: number,
  height: number,
  width: number,
  depth: number,
  ornate = false
): void {
  const hw = width * 0.5;
  const yBot = yTop - height;

  const profileYZ: Vec2[] = [
    [yBot, 0.0],
    [yBot, depth * 0.42],
    [yBot + height * 0.14, depth * 0.62],
    [yBot + height * 0.32, depth * 0.54],
    [yBot + height * 0.52, depth * 0.48],
    [yBot + height * 0.72, depth * 0.76],
    [yBot + height * 0.88, depth * 0.98],
    [yTop, depth],
    [yTop, 0.0],
  ];
  addExtrudedProfileX(b, xCenter - hw, xCenter + hw, profileYZ, true);

  // Molded top abacus fillet
  b.addBeveledBox(xCenter, yTop - 0.014, depth * 0.52, width + 0.022, 0.028, depth + 0.016, 0.006);

  // Central fluted vertical front rib
  b.addBeveledBox(xCenter, yBot + height * 0.56, depth * 0.65, width * 0.32, height * 0.5, depth * 0.26, 0.005);

  // Lower & upper rolled volute scroll barrels
  const volR = Math.min(height * 0.11, depth * 0.22);
  addHorizontalCylinderX(b, xCenter - hw - 0.008, xCenter + hw + 0.008, yBot + height * 0.14, depth * 0.46, volR, volR, 8, true);
  addHorizontalCylinderX(b, xCenter - hw - 0.008, xCenter + hw + 0.008, yTop - height * 0.2, depth * 0.8, volR * 1.08, volR * 1.08, 8, true);

  if (ornate) {
    // Side scroll eye studs & carved front acanthus bead
    addHorizontalCylinderZ(b, xCenter, yBot + height * 0.48, depth * 0.52, depth * 0.88, width * 0.22, width * 0.14, 8, true);
  }
}

// ============================================================================
// GROUP A: 4 DISTINCT ITALIANATE CAST-IRON STOREFRONTS (2.25 x 3.35 x 0.44..0.48)
// ============================================================================

/**
 * 1. sf_ital_arched_arcade_bay (2.25 x 3.35 x 0.44)
 * Twin semicircular round-arched cast-iron arcade display openings separated by a slender
 * central fluted mullion colonnette, carved spandrel rosettes above the arches, molded
 * transom rail, and deeply recessed paneled cast-iron bulkhead kickplate.
 */
function buildItalArchedArcadeStorefront(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.25;
  const hw = W * 0.5;
  const bulkH = 0.5;
  const springY = 2.06;
  const archR = 0.44;
  const transomBarBot = 2.58;
  const transomBarTop = 2.68;
  const lintelY = 3.16;

  // 1. Deeply recessed paneled cast-iron bulkhead kickplate (Y in [0, 0.50], Z in [-0.22, +0.14])
  b.addBeveledBox(0, 0.044, -0.04, W - 0.04, 0.088, 0.34, 0.009);
  b.addBox(-hw + 0.11, 0.085, -0.19, hw - 0.11, 0.44, 0.025);

  // Twin wide deeply recessed cast-iron bulkhead coffer panels aligned beneath the twin arches
  for (const s of [-1, 1]) {
    const pcx = s * 0.505;
    const pw = 0.84;
    // Outer deep frame molding around coffer (Z in [0.02, +0.105])
    addFrontBeveledBlock(b, pcx, 0.402, 0.022, 0.102, pw, 0.046, 0.008);
    addFrontBeveledBlock(b, pcx, 0.122, 0.022, 0.102, pw, 0.046, 0.008);
    addFrontBeveledBlock(b, pcx - pw * 0.5 + 0.026, 0.262, 0.022, 0.102, 0.052, 0.236, 0.008);
    addFrontBeveledBlock(b, pcx + pw * 0.5 - 0.026, 0.262, 0.022, 0.102, 0.052, 0.236, 0.008);
    // Deep recessed inner raised chamfered panel
    addFrontBeveledBlock(b, pcx, 0.262, 0.024, 0.078, pw - 0.16, 0.156, 0.014);
    // Central elongated horizontal oval/lozenge cast-iron boss
    addFrontBeveledBlock(b, pcx, 0.262, 0.072, 0.098, 0.34, 0.072, 0.01);
    // Corner cast-iron bolt studs
    for (const bx of [-0.32, 0.32]) {
      addHorizontalCylinderZ(b, pcx + bx, 0.262, 0.074, 0.094, 0.016, 0.011, 6, true);
    }
  }

  // Molded projecting cast-iron sill ledge (Y in [0.435, 0.505])
  const sillYZ: Vec2[] = [
    [0.435, -0.2],
    [0.435, 0.118],
    [0.458, 0.148],
    [0.488, 0.148],
    [0.505, 0.122],
    [0.505, -0.2],
  ];
  addExtrudedProfileX(b, -hw + 0.06, hw - 0.06, sillYZ, true);

  // 2. Flanking outer cast-iron arcade jamb piers (X = ±1.06, Y in [0, 3.16])
  for (const s of [-1, 1]) {
    const px = s * (hw - 0.065);
    b.addBeveledBox(px, lintelY * 0.5, -0.08, 0.13, lintelY, 0.36, 0.009);
    // Pedestal base block
    b.addBeveledBox(px, 0.25, -0.05, 0.15, 0.5, 0.38, 0.009);
    // Fluted pilaster front ribs
    addFrontBeveledBlock(b, px - 0.026, 1.28, 0.095, 0.136, 0.03, 1.48, 0.005);
    addFrontBeveledBlock(b, px + 0.026, 1.28, 0.095, 0.136, 0.03, 1.48, 0.005);
    // Molded arch impost capital at Y = 2.06
    b.addBeveledBox(px, springY - 0.02, 0.01, 0.165, 0.095, 0.28, 0.009);
    // Upper capital cap at lintel
    b.addBeveledBox(px, lintelY - 0.06, 0.02, 0.168, 0.11, 0.29, 0.009);
  }

  // 3. Slender central fluted mullion colonnette (X = 0, Y in [0.50, 2.08])
  const colZ = -0.025;
  // Square pedestal plinth
  b.addBeveledBox(0, 0.585, colZ, 0.128, 0.17, 0.17, 0.008);
  // Turned Attic base
  b.addLathe(
    0,
    colZ,
    [
      [0.062, 0.67],
      [0.065, 0.695],
      [0.05, 0.725],
      [0.048, 0.76],
    ],
    8,
    true
  );
  // Slender cylindrical shaft (Y in [0.76, 1.90]) + 6 proud vertical flute ribs
  b.addCylinder(0, colZ, 0.76, 1.9, 0.046, 0.041, 10, true, true);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addOrientedBar(
      b,
      [ca * 0.049, 0.775, colZ + sa * 0.049],
      [ca * 0.044, 1.885, colZ + sa * 0.044],
      0.005,
      0.006,
      [ca, 0, sa]
    );
  }
  // Flared Corinthian-inspired capital & square impost abacus
  b.addLathe(
    0,
    colZ,
    [
      [0.043, 1.89],
      [0.054, 1.912],
      [0.046, 1.93],
      [0.068, 2.035],
    ],
    8,
    true
  );
  b.addBeveledBox(0, 2.062, colZ, 0.155, 0.054, 0.195, 0.007);

  // 4. Twin semicircular round-arched cast-iron arcade openings (OPEN GLAZING!) + spandrel webs & rosettes
  const archCenters = [-0.505, 0.505];
  const archivoltRZ: Vec2[] = [
    [-0.012, -0.13],
    [0.068, -0.13],
    [0.068, 0.088],
    [0.048, 0.112],
    [0.018, 0.112],
    [-0.012, 0.072],
  ];

  for (const acx of archCenters) {
    // Semicircular molded cast-iron archivolt framing the open arched display pane
    addArchMoldingStrip(b, acx, springY, archR, archR, 0, Math.PI, 10, archivoltRZ, true);
    // Petite arch crown keystone stud
    addFrontBeveledBlock(b, acx, springY + archR + 0.036, 0.02, 0.132, 0.092, 0.092, 0.009);
  }

  // Exact curved spandrel webs strictly outside the two open arches (Y in [springY, transomBarBot])
  // Outer left & right triangular-curved spandrels
  for (const s of [-1, 1]) {
    const acx = s * 0.505;
    const outerX = s * (hw - 0.12);
    const poly: Vec2[] = [];
    const steps = 6;
    const t0 = s < 0 ? Math.PI : 0;
    const t1 = Math.PI * 0.5;
    for (let i = 0; i <= steps; i++) {
      const t = t0 + ((t1 - t0) * i) / steps;
      poly.push([acx + Math.cos(t) * (archR + 0.055), springY + Math.sin(t) * (archR + 0.055)]);
    }
    poly.push([acx, transomBarBot + 0.005]);
    poly.push([outerX, transomBarBot + 0.005]);
    poly.push([outerX, springY]);
    addExtrudedProfileZ(b, -0.11, 0.058, poly, true);

    // Carved cast-iron spandrel rosette medallion in outer spandrel corner
    addCastIronRosette(b, s * 0.875, 2.435, 0.054, 0.056, 0.045, 4);
  }

  // Central valley spandrel web between the two twin arches
  {
    const poly: Vec2[] = [];
    const steps = 5;
    // Right arch inner slope from theta = PI down to PI/2
    for (let i = 0; i <= steps; i++) {
      const t = Math.PI - (Math.PI * 0.5 * i) / steps;
      poly.push([0.505 + Math.cos(t) * (archR + 0.055), springY + Math.sin(t) * (archR + 0.055)]);
    }
    poly.push([0.505, transomBarBot + 0.005]);
    poly.push([-0.505, transomBarBot + 0.005]);
    // Left arch inner slope from theta = PI/2 down to 0
    for (let i = 0; i <= steps; i++) {
      const t = Math.PI * 0.5 - (Math.PI * 0.5 * i) / steps;
      poly.push([-0.505 + Math.cos(t) * (archR + 0.055), springY + Math.sin(t) * (archR + 0.055)]);
    }
    addExtrudedProfileZ(b, -0.11, 0.058, poly, true);

    // Prominent central carved spandrel rosette medallion
    addCastIronRosette(b, 0, 2.385, 0.054, 0.072, 0.052, 4);
  }

  // 5. Molded horizontal transom rail & open divided 5-light upper transom (Y in [2.58, 3.16])
  const transomYZ: Vec2[] = [
    [transomBarBot, -0.18],
    [transomBarBot, 0.088],
    [transomBarBot + 0.032, 0.118],
    [transomBarTop - 0.025, 0.118],
    [transomBarTop, 0.092],
    [transomBarTop, -0.18],
  ];
  addExtrudedProfileX(b, -hw + 0.11, hw - 0.11, transomYZ, true);

  // 4 slender vertical cast-iron transom muntins (5 open transom panes!)
  const tMidY = (transomBarTop + lintelY) * 0.5;
  const tH = lintelY - transomBarTop;
  for (let i = 1; i <= 4; i++) {
    const tx = -hw + 0.13 + ((W - 0.26) * i) / 5;
    b.addBox(tx - 0.013, transomBarTop, -0.112, tx + 0.013, lintelY, -0.038);
    addFrontBeveledBlock(b, tx, tMidY, -0.042, -0.024, 0.024, tH - 0.01, 0.004);
  }

  // 6. Crowning cast-iron storefront lintel cornice (Y in [3.15, 3.35], Z in [-0.24, +0.18])
  const lintelYZ: Vec2[] = [
    [3.15, -0.24],
    [3.15, 0.115],
    [3.195, 0.132],
    [3.248, 0.132],
    [3.28, 0.162],
    [3.308, 0.18],
    [3.338, 0.18],
    [3.35, 0.165],
    [3.35, -0.24],
  ];
  addExtrudedProfileX(b, -hw, hw, lintelYZ, true);
  for (const rx of [-0.94, 0, 0.94]) {
    addHorizontalCylinderZ(b, rx, 3.225, 0.128, 0.16, 0.032, 0.022, 8, true);
  }

  return b.build();
}

/**
 * 2. sf_ital_divided_transom_shop (2.25 x 3.35 x 0.44)
 * Tall 3-pane vertical display bays below a richly divided 6-pane prism-glass transom bar
 * with molded iron muntins, stepped wooden/iron stallriser with diamond bosses, and slender beaded framing.
 */
function buildItalDividedTransomShop(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.25;
  const hw = W * 0.5;
  const bulkH = 0.54;
  const transomBot = 2.36;
  const transomTop = 2.47;
  const lintelY = 3.16;

  // 1. Stepped wooden/iron stallriser with diamond bosses (Y in [0, 0.54])
  // Stepped base plinth
  b.addBeveledBox(0, 0.045, -0.04, W - 0.04, 0.09, 0.34, 0.008);
  b.addBeveledBox(0, 0.105, -0.035, W - 0.08, 0.036, 0.31, 0.006);
  // Solid stallriser core
  b.addBox(-hw + 0.11, 0.115, -0.18, hw - 0.11, 0.48, 0.048);

  // 3 stepped stallriser coffer panels with faceted diamond bosses
  for (const pcx of [-0.665, 0.0, 0.665]) {
    const pw = 0.61;
    // Outer beaded panel frame
    addFrontBeveledBlock(b, pcx, 0.432, 0.045, 0.098, pw, 0.038, 0.006);
    addFrontBeveledBlock(b, pcx, 0.154, 0.045, 0.098, pw, 0.038, 0.006);
    addFrontBeveledBlock(b, pcx - pw * 0.5 + 0.022, 0.293, 0.045, 0.098, 0.044, 0.244, 0.006);
    addFrontBeveledBlock(b, pcx + pw * 0.5 - 0.022, 0.293, 0.045, 0.098, 0.044, 0.244, 0.006);
    // Inner stepped tablet
    addFrontBeveledBlock(b, pcx, 0.293, 0.048, 0.086, pw - 0.13, 0.165, 0.012);
    // Crisp faceted diamond boss
    const diaXY: Vec2[] = [
      [pcx, 0.362],
      [pcx - 0.115, 0.293],
      [pcx, 0.224],
      [pcx + 0.115, 0.293],
    ];
    addExtrudedProfileZ(b, 0.082, 0.116, diaXY, true);
    // Inner diamond facet tip
    const diaInnerXY: Vec2[] = [
      [pcx, 0.332],
      [pcx - 0.062, 0.293],
      [pcx, 0.254],
      [pcx + 0.062, 0.293],
    ];
    addExtrudedProfileZ(b, 0.112, 0.128, diaInnerXY, true);
  }

  // Projecting stepped stallriser sill molding (Y in [0.47, 0.54])
  const sillYZ: Vec2[] = [
    [0.47, -0.2],
    [0.47, 0.115],
    [0.495, 0.145],
    [0.525, 0.145],
    [0.54, 0.12],
    [0.54, -0.2],
  ];
  addExtrudedProfileX(b, -hw + 0.05, hw - 0.05, sillYZ, true);

  // 2. Flanking slender beaded jamb framing (X = ±1.065)
  for (const s of [-1, 1]) {
    const px = s * (hw - 0.06);
    b.addBeveledBox(px, lintelY * 0.5, -0.08, 0.12, lintelY, 0.36, 0.008);
    // Triple vertical beaded framing reeds on front face
    for (const ro of [-0.032, 0, 0.032]) {
      b.addCylinder(px + ro, 0.105, 0.54, 3.04, 0.011, 0.011, 6, true, true);
    }
    b.addBeveledBox(px, 0.27, -0.05, 0.142, 0.54, 0.38, 0.008);
    b.addBeveledBox(px, 3.09, 0.02, 0.155, 0.12, 0.29, 0.009);
  }

  // 3. Tall 3-pane vertical display bays (Y in [0.54, 2.36]) — OPEN GLAZING!
  const dispMidY = (bulkH + transomBot) * 0.5;
  const dispH = transomBot - bulkH;
  for (const mx of [-0.335, 0.335]) {
    // Slender beveled iron display mullion
    b.addBeveledBox(mx, dispMidY, -0.085, 0.044, dispH, 0.11, 0.006);
    // Proud half-round front bead along mullion nose
    b.addCylinder(mx, -0.026, bulkH + 0.03, transomBot - 0.03, 0.016, 0.016, 8, true, true);
    // Miniature molded base boot & capital bracket
    b.addBeveledBox(mx, bulkH + 0.024, -0.075, 0.068, 0.048, 0.13, 0.006);
    b.addBeveledBox(mx, transomBot - 0.024, -0.075, 0.068, 0.048, 0.13, 0.006);
  }
  // Thin inner perimeter glazing bead along bottom of display opening
  b.addBox(-hw + 0.11, bulkH, -0.13, hw - 0.11, bulkH + 0.024, -0.065);

  // 4. Molded horizontal transom bar & richly divided 6-pane prism-glass transom (Y in [2.36, 3.16]) — OPEN GLAZING!
  const transomYZ: Vec2[] = [
    [transomBot, -0.19],
    [transomBot, 0.082],
    [transomBot + 0.03, 0.112],
    [transomTop - 0.025, 0.112],
    [transomTop, 0.086],
    [transomTop, -0.19],
  ];
  addExtrudedProfileX(b, -hw + 0.1, hw - 0.1, transomYZ, true);

  // Crisp dentil row under transom bar
  for (let i = 0; i < 9; i++) {
    const dx = -0.84 + (i / 8) * 1.68;
    b.addBox(dx - 0.018, transomBot - 0.024, 0.035, dx + 0.018, transomBot, 0.078);
  }

  // 6-pane wide x 2-tier prism-glass transom frame with molded iron muntins (5 vertical + 1 horizontal)
  const trH = lintelY - transomTop;
  const trMidY = (transomTop + lintelY) * 0.5;
  // Horizontal mid prism transom muntin bar (beveled + front bead)
  b.addBeveledBox(0, trMidY, -0.08, W - 0.24, 0.026, 0.074, 0.004);
  // Subtle upper & lower prism-glass border bars
  b.addBox(-hw + 0.12, transomTop, -0.11, hw - 0.12, transomTop + 0.024, -0.05);
  b.addBox(-hw + 0.12, lintelY - 0.024, -0.11, hw - 0.12, lintelY, -0.05);

  // 5 molded vertical iron muntins creating 6 crisp prism-glass bays
  for (let i = 1; i <= 5; i++) {
    const tx = -hw + 0.12 + ((W - 0.24) * i) / 6;
    b.addBeveledBox(tx, trMidY, -0.08, 0.024, trH, 0.074, 0.004);
    // Decorative intersection boss stud where vertical & horizontal transom muntins cross
    addFrontBeveledBlock(b, tx, trMidY, -0.046, -0.022, 0.044, 0.044, 0.006);
  }

  // 5. Crowning stepped cast-iron lintel cornice (Y in [3.15, 3.35], Z in [-0.24, +0.18])
  const lintelYZ: Vec2[] = [
    [3.15, -0.24],
    [3.15, 0.118],
    [3.19, 0.135],
    [3.255, 0.135],
    [3.29, 0.165],
    [3.315, 0.18],
    [3.34, 0.18],
    [3.35, 0.165],
    [3.35, -0.24],
  ];
  addExtrudedProfileX(b, -hw, hw, lintelYZ, true);
  // Molded signboard fascia border plaque
  addFrontBeveledBlock(b, 0, 3.222, 0.13, 0.154, W - 0.34, 0.056, 0.007);

  return b.build();
}

/**
 * 3. sf_ital_shallow_canted_bay (2.25 x 3.35 x 0.48)
 * Classic shallow canted/chamfered shopfront bay projecting slightly (+0.20m) with angled
 * mitered side jambs, projecting miniature dentiled sill molding, paneled stallriser,
 * and 3-part divided upper transom bar.
 */
function buildItalShallowCantedBayStorefront(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.25;
  const hw = W * 0.5;
  const bulkH = 0.5;
  const transomBot = 2.46;
  const transomTop = 2.55;
  const lintelY = 3.16;

  // Shallow canted bay control points in XZ (left-to-right viewed from street +Z):
  // Outer jamb edge at (±1.00, 0.01) -> canted corners at (±0.66, 0.18)
  const pL0: Vec2 = [-1.0, 0.01];
  const pL1: Vec2 = [-0.66, 0.18];
  const pR1: Vec2 = [0.66, 0.18];
  const pR0: Vec2 = [1.0, 0.01];
  const bayPolyline: Vec2[] = [pL0, pL1, pR1, pR0];

  // 1. Outer wall-anchored cast-iron reveal jamb piers (X = ±1.06, Z in [-0.26, +0.06])
  for (const s of [-1, 1]) {
    const px = s * (hw - 0.065);
    b.addBeveledBox(px, lintelY * 0.5, -0.1, 0.13, lintelY, 0.32, 0.008);
    b.addBeveledBox(px, 0.25, -0.09, 0.148, 0.5, 0.34, 0.008);
  }

  // 2. Canted paneled stallriser (Y in [0, 0.50])
  // Solid trapezoidal base plinth & bulkhead body
  const plinthPolyXZ: Vec2[] = [
    [-1.02, -0.22],
    [1.02, -0.22],
    [1.02, 0.02],
    [0.68, 0.195],
    [-0.68, 0.195],
    [-1.02, 0.02],
  ];
  b.addPolygonSlab(plinthPolyXZ, 0.0, 0.09, [], true, true);

  const bulkPolyXZ: Vec2[] = [
    [-1.0, -0.2],
    [1.0, -0.2],
    [1.0, 0.0],
    [0.66, 0.172],
    [-0.66, 0.172],
    [-1.0, 0.0],
  ];
  b.addPolygonSlab(bulkPolyXZ, 0.09, 0.445, [], true, true);

  // Raised beveled stallriser panels on front face (2 panels) and both angled side cheeks (1 each)
  for (const fx of [-0.31, 0.31]) {
    addFrontBeveledBlock(b, fx, 0.268, 0.168, 0.198, 0.52, 0.26, 0.012);
    addFrontBeveledBlock(b, fx, 0.268, 0.194, 0.212, 0.36, 0.14, 0.009);
  }
  // Angled mitered left & right cheek stallriser panels
  addOrientedFrontBeveledPanel(b, pL0, pL1, 0.268, 0.28, 0.26, -0.004, 0.024, 0.01);
  addOrientedFrontBeveledPanel(b, pL0, pL1, 0.268, 0.17, 0.14, 0.02, 0.036, 0.007);
  addOrientedFrontBeveledPanel(b, pR1, pR0, 0.268, 0.28, 0.26, -0.004, 0.024, 0.01);
  addOrientedFrontBeveledPanel(b, pR1, pR0, 0.268, 0.17, 0.14, 0.02, 0.036, 0.007);

  // 3. Projecting miniature dentiled canted sill molding (Y in [0.435, 0.505])
  const sillProfileYN: Vec2[] = [
    [0.435, -0.04],
    [0.435, 0.024],
    [0.456, 0.042],
    [0.488, 0.042],
    [0.505, 0.02],
    [0.505, -0.04],
  ];
  addSweptHorizontalPolylineProfile(b, bayPolyline, sillProfileYN, true);
  // Interior sill deck bridging cleanly back into the reveal
  b.addPolygonSlab(bulkPolyXZ, 0.445, 0.5, [], true, true);

  // Miniature dentils tucked underneath the canted sill molding along front & angled cheeks
  for (let i = 0; i < 9; i++) {
    const dx = -0.56 + (i / 8) * 1.12;
    b.addBox(dx - 0.016, 0.415, 0.172, dx + 0.016, 0.438, 0.204);
  }
  for (const seg of [
    [pL0, pL1],
    [pR1, pR0],
  ] as [Vec2, Vec2][]) {
    for (const frac of [0.28, 0.52, 0.76]) {
      const a: Vec2 = [
        seg[0][0] + (seg[1][0] - seg[0][0]) * (frac - 0.06),
        seg[0][1] + (seg[1][1] - seg[0][1]) * (frac - 0.06),
      ];
      const c: Vec2 = [
        seg[0][0] + (seg[1][0] - seg[0][0]) * (frac + 0.06),
        seg[0][1] + (seg[1][1] - seg[0][1]) * (frac + 0.06),
      ];
      addOrientedFrontBeveledPanel(b, a, c, 0.426, 0.032, 0.022, -0.002, 0.024, 0.003);
    }
  }

  // 4. Twin angled mitered corner mullions at (±0.66, Z = 0.16) — OPEN GLAZING!
  const bayMidY = (bulkH + lintelY) * 0.5;
  for (const s of [-1, 1]) {
    const cx = s * 0.66;
    const cz = 0.155;
    // Beveled mitered vertical corner post
    b.addBeveledBox(cx, bayMidY, cz, 0.064, lintelY - bulkH, 0.072, 0.008);
    // Slender decorative corner colonnette bead on front outer arris
    b.addCylinder(cx + s * 0.018, cz + 0.028, bulkH + 0.04, transomBot - 0.04, 0.018, 0.016, 8, true, true);
    // Base & capital collar rings
    b.addBeveledBox(cx, bulkH + 0.026, cz, 0.088, 0.052, 0.095, 0.007);
    b.addBeveledBox(cx, transomBot - 0.026, cz, 0.088, 0.052, 0.095, 0.007);
    b.addBeveledBox(cx, lintelY - 0.032, cz, 0.088, 0.058, 0.095, 0.007);
  }
  // Thin perimeter glazing beads following the canted bay bottom (open glass!)
  const beadProfileYN: Vec2[] = [
    [bulkH, -0.028],
    [bulkH, -0.002],
    [bulkH + 0.024, -0.002],
    [bulkH + 0.024, -0.028],
  ];
  addSweptHorizontalPolylineProfile(b, bayPolyline, beadProfileYN, true);

  // 5. Canted transom bar & 3-part divided upper transom (Y in [2.46, 3.16]) — OPEN GLAZING!
  const transomProfileYN: Vec2[] = [
    [transomBot, -0.06],
    [transomBot, 0.026],
    [transomBot + 0.03, 0.044],
    [transomTop - 0.02, 0.044],
    [transomTop, 0.024],
    [transomTop, -0.06],
  ];
  addSweptHorizontalPolylineProfile(b, bayPolyline, transomProfileYN, true);

  // 3-part divided front transom (2 vertical muntins at X = ±0.22 + horizontal mid muntin across front & cheeks)
  const trMidY = (transomTop + lintelY) * 0.5;
  const trH = lintelY - transomTop;
  for (const tx of [-0.22, 0.22]) {
    b.addBeveledBox(tx, trMidY, 0.145, 0.024, trH, 0.056, 0.004);
  }
  const midBarYN: Vec2[] = [
    [trMidY - 0.012, -0.04],
    [trMidY - 0.012, -0.002],
    [trMidY + 0.012, -0.002],
    [trMidY + 0.012, -0.04],
  ];
  addSweptHorizontalPolylineProfile(b, bayPolyline, midBarYN, true);

  // 6. Crowning stepped canted bay cornice & lintel roof cap (Y in [3.14, 3.35], Z out to +0.22)
  const corniceProfileYN: Vec2[] = [
    [3.14, -0.06],
    [3.14, 0.018],
    [3.185, 0.028],
    [3.245, 0.028],
    [3.285, 0.042],
    [3.32, 0.048],
    [3.345, 0.048],
    [3.35, 0.036],
    [3.35, -0.06],
  ];
  addSweptHorizontalPolylineProfile(b, bayPolyline, corniceProfileYN, true);

  // Solid bay soffit & top lintel cap slab bridging back to Z = -0.24
  const capPolyXZ: Vec2[] = [
    [-hw, -0.24],
    [hw, -0.24],
    [hw, 0.035],
    [0.69, 0.205],
    [-0.69, 0.205],
    [-hw, 0.035],
  ];
  b.addPolygonSlab(capPolyXZ, 3.27, 3.35, [], true, true);
  // Upper lintel end brackets flanking the canted cornice
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * (hw - 0.06), 3.18, -0.02, 0.125, 0.115, 0.17, 0.009);
  }

  return b.build();
}

/**
 * 4. sf_ital_segmental_iron_shop (2.25 x 3.35 x 0.44)
 * Wide segmental-arched cast-iron shopfront display frame with keystoned cast-iron archivolt,
 * vertical-ribbed upper transom lights, and raised geometric cast-iron kickplate panels.
 */
function buildItalSegmentalIronShop(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.25;
  const hw = W * 0.5;
  const bulkH = 0.5;
  const lintelY = 3.16;

  // Wide segmental arch geometry spanning X in [-0.99, +0.99], springing at Y = 2.22, crest at Y = 2.55
  const segR = 1.65;
  const segCy = 2.55 - segR; // 0.90
  const halfAng = Math.asin(Math.min(0.95, 0.99 / segR));
  const tStart = Math.PI * 0.5 - halfAng;
  const tEnd = Math.PI * 0.5 + halfAng;
  const springY = segCy + Math.cos(halfAng) * segR; // ~2.22
  const transomBarBot = 2.66;
  const transomBarTop = 2.74;

  // 1. Raised geometric cast-iron kickplate panels (Y in [0, 0.50])
  b.addBeveledBox(0, 0.044, -0.04, W - 0.04, 0.088, 0.34, 0.008);
  b.addBox(-hw + 0.11, 0.085, -0.18, hw - 0.11, 0.44, 0.045);

  for (const pcx of [-0.66, 0.0, 0.66]) {
    const pw = 0.58;
    // Cast-iron kickplate outer coffer frame
    addFrontBeveledBlock(b, pcx, 0.4, 0.042, 0.095, pw, 0.04, 0.006);
    addFrontBeveledBlock(b, pcx, 0.125, 0.042, 0.095, pw, 0.04, 0.006);
    addFrontBeveledBlock(b, pcx - pw * 0.5 + 0.022, 0.262, 0.042, 0.095, 0.044, 0.236, 0.006);
    addFrontBeveledBlock(b, pcx + pw * 0.5 - 0.022, 0.262, 0.042, 0.095, 0.044, 0.236, 0.006);
    // Raised octagonal geometric cast-iron kickplate medallion
    const rx = 0.21;
    const ry = 0.082;
    const ch = 0.036;
    const octXY: Vec2[] = [
      [pcx - rx + ch, 0.262 - ry],
      [pcx + rx - ch, 0.262 - ry],
      [pcx + rx, 0.262 - ry + ch],
      [pcx + rx, 0.262 + ry - ch],
      [pcx + rx - ch, 0.262 + ry],
      [pcx - rx + ch, 0.262 + ry],
      [pcx - rx, 0.262 + ry - ch],
      [pcx - rx, 0.262 - ry + ch],
    ];
    addExtrudedProfileZ(b, 0.045, 0.088, octXY, true);
    // Inner raised geometric bar + flanking rivet studs
    addFrontBeveledBlock(b, pcx, 0.262, 0.084, 0.108, 0.24, 0.068, 0.008);
    for (const sx of [-0.155, 0.155]) {
      addHorizontalCylinderZ(b, pcx + sx, 0.262, 0.084, 0.104, 0.015, 0.01, 6, true);
    }
  }

  // Molded display sill ledge (Y in [0.435, 0.505])
  const sillYZ: Vec2[] = [
    [0.435, -0.2],
    [0.435, 0.115],
    [0.46, 0.145],
    [0.49, 0.145],
    [0.505, 0.12],
    [0.505, -0.2],
  ];
  addExtrudedProfileX(b, -hw + 0.05, hw - 0.05, sillYZ, true);

  // 2. Flanking rusticated/channeled cast-iron jamb piers (X = ±1.065)
  for (const s of [-1, 1]) {
    const px = s * (hw - 0.062);
    b.addBeveledBox(px, lintelY * 0.5, -0.08, 0.125, lintelY, 0.36, 0.008);
    // Lower pedestal & channeled face blocks
    b.addBeveledBox(px, 0.25, -0.05, 0.146, 0.5, 0.38, 0.008);
    for (let k = 0; k < 4; k++) {
      const by = 0.72 + k * 0.38;
      addFrontBeveledBlock(b, px, by, 0.095, 0.132, 0.096, 0.31, 0.008);
    }
    // Molded segmental arch impost capital
    b.addBeveledBox(px, springY, 0.015, 0.162, 0.095, 0.28, 0.009);
    b.addBeveledBox(px, lintelY - 0.055, 0.02, 0.162, 0.1, 0.29, 0.009);
  }

  // 3. Wide segmental-arched cast-iron archivolt + keystoned crown + twin display mullions (OPEN GLAZING!)
  const archivoltRZ: Vec2[] = [
    [-0.014, -0.14],
    [0.072, -0.14],
    [0.072, 0.098],
    [0.05, 0.124],
    [0.018, 0.124],
    [-0.014, 0.082],
  ];
  addArchMoldingStrip(b, 0, segCy, segR, segR, tStart, tEnd, 18, archivoltRZ, true);

  // Outer stepped drip lip along segmental archivolt
  const dripRZ: Vec2[] = [
    [0.068, 0.0],
    [0.105, 0.0],
    [0.105, 0.142],
    [0.085, 0.155],
    [0.068, 0.125],
  ];
  addArchMoldingStrip(b, 0, segCy, segR, segR, tStart, tEnd, 16, dripRZ, true);

  // Corner spandrel fill webs outside segmental arch curve up to transom bar
  for (const s of [-1, 1]) {
    const outerX = s * (hw - 0.115);
    const poly: Vec2[] = [];
    const steps = 8;
    const a0 = s < 0 ? tEnd : tStart;
    const a1 = Math.PI * 0.5;
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      poly.push([Math.cos(a) * (segR + 0.068), segCy + Math.sin(a) * (segR + 0.068)]);
    }
    poly.push([0, transomBarBot + 0.005]);
    poly.push([outerX, transomBarBot + 0.005]);
    poly.push([outerX, springY]);
    addExtrudedProfileZ(b, -0.12, 0.062, poly, true);
  }

  // Bold tapered cast-iron central keystone at crown of segmental archivolt
  const keyBot = 2.49;
  const keyTop = 2.74;
  const keystoneXY: Vec2[] = [
    [-0.068, keyBot],
    [0.068, keyBot],
    [0.108, keyTop],
    [-0.108, keyTop],
  ];
  addExtrudedProfileZ(b, -0.08, 0.156, keystoneXY, true);
  // Raised geometric face plaque on keystone
  const keyPlaqueXY: Vec2[] = [
    [-0.044, keyBot + 0.025],
    [0.044, keyBot + 0.025],
    [0.072, keyTop - 0.028],
    [-0.072, keyTop - 0.028],
  ];
  addExtrudedProfileZ(b, 0.15, 0.178, keyPlaqueXY, true);

  // Twin vertical display mullions meeting the exact underside of the segmental arch
  for (const mx of [-0.45, 0.45]) {
    const archUnderY = segCy + Math.sqrt(Math.max(0.01, segR * segR - mx * mx)) - 0.005;
    const mH = archUnderY - bulkH;
    const mMidY = (bulkH + archUnderY) * 0.5;
    b.addBeveledBox(mx, mMidY, -0.085, 0.044, mH, 0.105, 0.006);
    b.addBox(mx - 0.012, bulkH + 0.02, -0.032, mx + 0.012, archUnderY - 0.02, -0.016);
    b.addBeveledBox(mx, bulkH + 0.024, -0.08, 0.068, 0.048, 0.125, 0.006);
  }

  // 4. Stepped transom bar & vertical-ribbed upper transom lights (Y in [2.66, 3.16]) — OPEN GLAZING!
  const transomYZ: Vec2[] = [
    [transomBarBot, -0.18],
    [transomBarBot, 0.092],
    [transomBarBot + 0.025, 0.118],
    [transomBarTop - 0.02, 0.118],
    [transomBarTop, 0.095],
    [transomBarTop, -0.18],
  ];
  addExtrudedProfileX(b, -hw + 0.11, hw - 0.11, transomYZ, true);

  // 7 closely-spaced vertical cast-iron transom ribs (creating 8 crisp vertical-ribbed transom lights!)
  const tMidY = (transomBarTop + lintelY) * 0.5;
  const tH = lintelY - transomBarTop;
  for (let i = 1; i <= 7; i++) {
    const tx = -hw + 0.12 + ((W - 0.24) * i) / 8;
    b.addBeveledBox(tx, tMidY, -0.075, 0.022, tH, 0.078, 0.004);
    // Crisp projecting vertical front flute fin on each transom rib
    b.addBox(tx - 0.007, transomBarTop + 0.005, -0.038, tx + 0.007, lintelY - 0.005, -0.014);
  }

  // 5. Crowning cast-iron lintel cornice (Y in [3.15, 3.35], Z in [-0.24, +0.18])
  const lintelYZ: Vec2[] = [
    [3.15, -0.24],
    [3.15, 0.118],
    [3.195, 0.136],
    [3.255, 0.136],
    [3.29, 0.165],
    [3.315, 0.18],
    [3.34, 0.18],
    [3.35, 0.165],
    [3.35, -0.24],
  ];
  addExtrudedProfileX(b, -hw, hw, lintelYZ, true);
  // Horizontal fluted relief bands on fascia
  for (const fy of [3.21, 3.24]) {
    b.addBox(-hw + 0.14, fy - 0.008, 0.132, hw - 0.14, fy + 0.008, 0.15);
  }

  return b.build();
}

// ============================================================================
// GROUP B: 4 DISTINCT ITALIANATE STREET DOORS (1.55 x 2.85 x 0.46..0.50)
// ============================================================================

/**
 * 5. door_ital_arched_fanlight_double (1.55 x 2.85 x 0.48)
 * Paired recessed Victorian/Italianate double shop doors with twin arched upper-glass openings,
 * raised beveled lower kick-panels, brass pull handles, and a semicircular spoked fanlight transom overhead.
 */
function buildItalArchedFanlightDoubleDoor(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.55;
  const hw = W * 0.5;
  const doorTopY = 2.08;
  const transomTopY = 2.71;

  // 1. Threshold step & deep paneled vestibule jambs (Z in [-0.30, +0.16])
  b.addBeveledBox(0, 0.025, -0.075, W - 0.04, 0.05, 0.43, 0.008);
  for (const tz of [-0.1, -0.02, 0.06]) {
    b.addBox(-hw + 0.1, 0.048, tz - 0.009, hw - 0.1, 0.055, tz + 0.009);
  }

  for (const s of [-1, 1]) {
    const jx = s * (hw - 0.055);
    b.addBeveledBox(jx, transomTopY * 0.5, -0.09, 0.11, transomTopY, 0.42, 0.008);
    addFrontBeveledBlock(b, jx, transomTopY * 0.5, 0.1, 0.138, 0.105, transomTopY - 0.04, 0.008);
    // Molded impost capital at fanlight springing
    b.addBeveledBox(jx, doorTopY + 0.02, 0.02, 0.135, 0.072, 0.25, 0.007);
    // Recessed vestibule cheek panel
    const inwardX = s < 0 ? jx + 0.052 : jx - 0.052;
    b.addBeveledBox(inwardX, 1.06, -0.04, 0.016, 1.82, 0.22, 0.004);
  }
  b.addBox(-hw + 0.08, transomTopY - 0.02, -0.3, hw - 0.08, transomTopY + 0.02, 0.12);

  // 2. Paired recessed double shop doors with twin arched upper-glass openings (OPEN GLAZING!)
  const leafZ = -0.21;
  const leafD = 0.062;
  const leafBotY = 0.052;
  const leafTopY = doorTopY - 0.01;
  const lockBot = 0.84;
  const lockTop = 0.96;
  const leafW = 0.652;
  const stileW = 0.09;

  for (const s of [-1, 1]) {
    const xInner = s * 0.012;
    const xOuter = s * (0.012 + leafW);
    const lcx = (xInner + xOuter) * 0.5;
    const xMin = Math.min(xInner, xOuter);
    const xMax = Math.max(xInner, xOuter);

    // Outer & inner vertical stiles
    b.addBeveledBox(xMin + stileW * 0.5, (leafBotY + leafTopY) * 0.5, leafZ, stileW, leafTopY - leafBotY, leafD, 0.006);
    b.addBeveledBox(xMax - stileW * 0.5, (leafBotY + leafTopY) * 0.5, leafZ, stileW, leafTopY - leafBotY, leafD, 0.006);

    // Bottom rail, lock rail, top rail
    b.addBeveledBox(lcx, 0.145, leafZ, leafW - 0.006, 0.186, leafD, 0.006);
    b.addBeveledBox(lcx, (lockBot + lockTop) * 0.5, leafZ, leafW - 0.006, lockTop - lockBot, leafD, 0.006);
    b.addBeveledBox(lcx, leafTopY - 0.048, leafZ, leafW - 0.006, 0.096, leafD, 0.006);

    // Raised beveled lower kick-panels (exterior & interior) + bottom kickplate
    const panW = leafW - stileW * 2 + 0.014;
    const panH = lockBot - 0.236;
    const panCy = (0.236 + lockBot) * 0.5;
    b.addBox(lcx - panW * 0.5, 0.23, leafZ - 0.014, lcx + panW * 0.5, lockBot + 0.005, leafZ + 0.014);
    addFrontBeveledBlock(b, lcx, panCy, leafZ + 0.012, leafZ + 0.044, panW - 0.052, panH - 0.058, 0.014);
    addFrontBeveledBlock(b, lcx, panCy, leafZ + 0.036, leafZ + 0.054, panW - 0.15, panH - 0.16, 0.01);
    b.addBeveledBox(lcx, panCy, leafZ - 0.022, panW - 0.065, panH - 0.072, 0.02, 0.007);
    addFrontBeveledBlock(b, lcx, 0.135, leafZ + 0.028, leafZ + 0.04, leafW - 0.036, 0.145, 0.004);

    // Twin round-arched upper glazing opening inside each door leaf (Y in [0.96, 1.97]) — OPEN GLAZING!
    const glW = leafW - stileW * 2; // 0.472
    const glArchR = glW * 0.5; // 0.236
    const glTopY = leafTopY - 0.094; // 1.976
    const glSpringY = glTopY - glArchR; // 1.74
    const leafArchRZ: Vec2[] = [
      [-0.006, leafZ - 0.026],
      [0.028, leafZ - 0.026],
      [0.028, leafZ + 0.034],
      [0.006, leafZ + 0.038],
      [-0.006, leafZ + 0.024],
    ];
    addArchMoldingStrip(b, lcx, glSpringY, glArchR, glArchR, 0, Math.PI, 10, leafArchRZ, true);

    // Solid carved corner spandrels above each leaf's round-arched glazing opening
    for (const cs of [-1, 1]) {
      const cornerX = lcx + cs * glArchR;
      const spPoly: Vec2[] = [];
      const t0 = cs < 0 ? Math.PI : 0;
      const t1 = Math.PI * 0.5;
      for (let k = 0; k <= 5; k++) {
        const t = t0 + ((t1 - t0) * k) / 5;
        spPoly.push([lcx + Math.cos(t) * (glArchR + 0.012), glSpringY + Math.sin(t) * (glArchR + 0.012)]);
      }
      spPoly.push([lcx, glTopY + 0.008]);
      spPoly.push([cornerX, glTopY + 0.008]);
      spPoly.push([cornerX, glSpringY]);
      addExtrudedProfileZ(b, leafZ - 0.022, leafZ + 0.024, spPoly, true);
    }

    // Brass pull handle & escutcheon plate
    const hx = s * 0.086;
    addFrontBeveledBlock(b, hx, 0.99, leafZ + 0.028, leafZ + 0.044, 0.046, 0.32, 0.005);
    addHorizontalCylinderZ(b, hx, 1.11, leafZ + 0.04, leafZ + 0.098, 0.01, 0.01, 6, true);
    addHorizontalCylinderZ(b, hx, 0.87, leafZ + 0.04, leafZ + 0.098, 0.01, 0.01, 6, true);
    b.addCylinder(hx, leafZ + 0.098, 0.855, 1.125, 0.012, 0.012, 8, true, true);
  }

  // Central meeting astragal strip
  b.addBeveledBox(0, (leafBotY + leafTopY) * 0.5, leafZ + 0.032, 0.03, leafTopY - leafBotY, 0.024, 0.005);

  // 3. Semicircular spoked fanlight transom overhead (Y in [2.08, 2.71]) — OPEN GLAZING!
  const transomYZ: Vec2[] = [
    [2.08, -0.27],
    [2.08, 0.06],
    [2.112, 0.09],
    [2.148, 0.09],
    [2.17, 0.06],
    [2.17, -0.27],
  ];
  addExtrudedProfileX(b, -hw + 0.09, hw - 0.09, transomYZ, true);

  // Sweeping fanlight arch ring (cx=0, cy=2.165, rx=0.625, ry=0.505)
  const fanCy = 2.165;
  const fanRx = 0.625;
  const fanRy = 0.505;
  const fanOuterRZ: Vec2[] = [
    [-0.012, -0.24],
    [0.056, -0.24],
    [0.056, 0.068],
    [0.032, 0.095],
    [-0.012, 0.06],
  ];
  addArchMoldingStrip(b, 0, fanCy, fanRx, fanRy, 0, Math.PI, 16, fanOuterRZ, true);

  // Upper fanlight corner spandrel webs between elliptical fanlight & rectangular head
  for (const s of [-1, 1]) {
    const outerX = s * (hw - 0.1);
    const spPoly: Vec2[] = [];
    const t0 = s < 0 ? Math.PI : 0;
    const t1 = Math.PI * 0.5;
    for (let k = 0; k <= 7; k++) {
      const t = t0 + ((t1 - t0) * k) / 7;
      spPoly.push([Math.cos(t) * (fanRx + 0.035), fanCy + Math.sin(t) * (fanRy + 0.035)]);
    }
    spPoly.push([0, transomTopY]);
    spPoly.push([outerX, transomTopY]);
    spPoly.push([outerX, fanCy]);
    addExtrudedProfileZ(b, -0.22, 0.052, spPoly, true);
  }

  // Inner concentric fanlight muntin arc + semicircular hub + 5 radiating spokes (OPEN!)
  const innerArcRZ: Vec2[] = [
    [-0.009, -0.205],
    [0.009, -0.205],
    [0.009, -0.165],
    [-0.009, -0.165],
  ];
  addArchMoldingStrip(b, 0, fanCy, fanRx * 0.52, fanRy * 0.52, 0.03 * Math.PI, 0.97 * Math.PI, 12, innerArcRZ, true);
  // Central semicircular fanlight hub boss
  addArchMoldingStrip(b, 0, fanCy, 0.085, 0.085, 0, Math.PI, 8, [
    [-0.084, -0.21],
    [0.012, -0.21],
    [0.012, -0.155],
    [-0.084, -0.155],
  ], true);
  // 5 radiating fanlight spokes
  for (let i = 1; i <= 5; i++) {
    const ang = (i / 6) * Math.PI;
    const p0: Vec3 = [Math.cos(ang) * 0.08, fanCy + Math.sin(ang) * 0.08, -0.185];
    const p1: Vec3 = [Math.cos(ang) * (fanRx - 0.005), fanCy + Math.sin(ang) * (fanRy - 0.005), -0.185];
    addOrientedBar(b, p0, p1, 0.01, 0.018, [0, 0, 1]);
  }
  // Keystone crowning the fanlight arch
  addFrontBeveledBlock(b, 0, fanCy + fanRy + 0.032, -0.04, 0.135, 0.105, 0.11, 0.009);

  // 4. Crowning cast-iron door hood cornice (Y in [2.70, 2.85], Z in [-0.26, +0.18])
  const hoodYZ: Vec2[] = [
    [2.7, -0.26],
    [2.7, 0.125],
    [2.745, 0.148],
    [2.79, 0.18],
    [2.836, 0.18],
    [2.85, 0.162],
    [2.85, -0.26],
  ];
  addExtrudedProfileX(b, -hw, hw, hoodYZ, true);

  return b.build();
}

/**
 * 6. door_ital_vestibule_single_sidelights (1.55 x 2.85 x 0.50)
 * Deep recessed entry vestibule with a centered single glazed 2-panel shop door flanked by
 * narrow tall glazed sidelights with paneled kick-bases and a 3-light horizontal transom bar above.
 */
function buildItalVestibuleSingleSidelightsDoor(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.55;
  const hw = W * 0.5;
  const doorTopY = 2.18;
  const transomTopY = 2.71;
  const doorZ = -0.245;

  // 1. Deep recessed entry vestibule threshold & paneled side cheeks (Z in [-0.32, +0.18])
  b.addBeveledBox(0, 0.025, -0.07, W - 0.04, 0.05, 0.48, 0.008);
  for (const tz of [-0.14, -0.04, 0.06, 0.12]) {
    b.addBox(-hw + 0.1, 0.048, tz - 0.009, hw - 0.1, 0.055, tz + 0.009);
  }

  // Deep vestibule side jamb piers & 2-tier recessed cheek paneling
  for (const s of [-1, 1]) {
    const jx = s * (hw - 0.052);
    b.addBeveledBox(jx, transomTopY * 0.5, -0.1, 0.104, transomTopY, 0.44, 0.008);
    // Exterior slim molded casing pilaster
    addFrontBeveledBlock(b, jx, transomTopY * 0.5, 0.1, 0.142, 0.104, transomTopY - 0.04, 0.008);
    // Two-tier vestibule cheek relief panels facing inward
    const inwardX = s < 0 ? jx + 0.052 : jx - 0.052;
    b.addBeveledBox(inwardX, 0.48, -0.04, 0.018, 0.72, 0.24, 0.005);
    b.addBeveledBox(inwardX, 1.56, -0.04, 0.018, 1.12, 0.24, 0.005);
  }
  // Deep vestibule ceiling soffit
  b.addBox(-hw + 0.08, transomTopY - 0.02, -0.32, hw - 0.08, transomTopY + 0.02, 0.12);

  // 2. Twin vertical door jamb mullions separating center single door from narrow sidelights (X = ±0.43)
  const mulX = 0.43;
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * mulX, (0.05 + doorTopY) * 0.5, doorZ + 0.015, 0.062, doorTopY - 0.05, 0.115, 0.006);
    // Fluted front mullion bead
    addFrontBeveledBlock(b, s * mulX, 1.12, doorZ + 0.068, doorZ + 0.092, 0.032, 1.98, 0.004);
    b.addBeveledBox(s * mulX, 0.11, doorZ + 0.02, 0.078, 0.11, 0.132, 0.006);
    b.addBeveledBox(s * mulX, doorTopY - 0.055, doorZ + 0.02, 0.078, 0.09, 0.132, 0.006);
  }

  // 3. Centered single glazed 2-panel shop door (X in [-0.395, +0.395], Y in [0.05, 2.17]) — OPEN UPPER GLASS!
  const dW = 0.79;
  const dStile = 0.094;
  const dDepth = 0.062;
  const lockBot = 0.85;
  const lockTop = 0.98;
  // Outer stiles
  b.addBeveledBox(-dW * 0.5 + dStile * 0.5, 1.11, doorZ, dStile, 2.115, dDepth, 0.006);
  b.addBeveledBox(dW * 0.5 - dStile * 0.5, 1.11, doorZ, dStile, 2.115, dDepth, 0.006);
  // Bottom rail, lock rail, top rail
  b.addBeveledBox(0, 0.148, doorZ, dW - 0.006, 0.19, dDepth, 0.006);
  b.addBeveledBox(0, (lockBot + lockTop) * 0.5, doorZ, dW - 0.006, lockTop - lockBot, dDepth, 0.006);
  b.addBeveledBox(0, doorTopY - 0.062, doorZ, dW - 0.006, 0.104, dDepth, 0.006);
  // Center vertical lower mullion dividing lower zone into 2 tall vertical beveled panels
  b.addBeveledBox(0, (0.24 + lockBot) * 0.5, doorZ, 0.064, lockBot - 0.24, dDepth, 0.006);
  b.addBox(-0.31, 0.235, doorZ - 0.015, 0.31, lockBot + 0.005, doorZ + 0.015);
  for (const s of [-1, 1]) {
    const pcx = s * 0.168;
    const panCy = (0.242 + lockBot) * 0.5;
    addFrontBeveledBlock(b, pcx, panCy, doorZ + 0.012, doorZ + 0.044, 0.21, 0.52, 0.013);
    b.addBeveledBox(pcx, panCy, doorZ - 0.022, 0.2, 0.5, 0.02, 0.007);
  }
  // Protective brass kickplate along bottom of door
  addFrontBeveledBlock(b, 0, 0.14, doorZ + 0.028, doorZ + 0.042, dW - 0.04, 0.15, 0.004);

  // Crisp glazing bead framing the OPEN upper glass window of the single door
  const glBot = lockTop;
  const glTop = doorTopY - 0.114;
  const glW = dW - dStile * 2;
  b.addBeveledBox(0, glBot + 0.012, doorZ + 0.014, glW + 0.022, 0.024, 0.036, 0.004);
  b.addBeveledBox(0, glTop - 0.012, doorZ + 0.014, glW + 0.022, 0.024, 0.036, 0.004);
  for (const cs of [-1, 1]) {
    b.addBeveledBox(cs * (glW * 0.5 - 0.026), glTop - 0.036, doorZ, 0.052, 0.046, 0.032, 0.004);
  }
  // Entry brass pull handle & lockset escutcheon on right door stile
  const hx = dW * 0.5 - dStile * 0.5;
  addFrontBeveledBlock(b, hx, 1.0, doorZ + 0.028, doorZ + 0.044, 0.048, 0.34, 0.005);
  addHorizontalCylinderZ(b, hx, 1.12, doorZ + 0.04, doorZ + 0.098, 0.01, 0.01, 6, true);
  addHorizontalCylinderZ(b, hx, 0.88, doorZ + 0.04, doorZ + 0.098, 0.01, 0.01, 6, true);
  b.addCylinder(hx, doorZ + 0.098, 0.865, 1.135, 0.012, 0.012, 8, true, true);

  // 4. Narrow tall glazed sidelights with paneled kick-bases (X in [-0.67, -0.46] and [+0.46, +0.67]) — OPEN GLAZING!
  for (const s of [-1, 1]) {
    const scx = s * 0.568;
    const sw = 0.21;
    // Solid paneled lower kick-base matching door lock rail (Y in [0.05, 0.88])
    b.addBox(scx - sw * 0.5, 0.05, doorZ - 0.03, scx + sw * 0.5, 0.88, doorZ + 0.03);
    addFrontBeveledBlock(b, scx, 0.48, doorZ + 0.026, doorZ + 0.054, sw - 0.055, 0.58, 0.011);
    // Miniature stepped sidelight sill ledge at Y = 0.88
    b.addBeveledBox(scx, 0.892, doorZ + 0.02, sw + 0.016, 0.044, 0.11, 0.006);
    // Tall slender open glazed sidelight frame with 1 horizontal mid-muntin (Y = 1.54)
    b.addBeveledBox(scx, 1.54, doorZ + 0.005, sw, 0.026, 0.058, 0.004);
    b.addBox(scx - sw * 0.5, 2.13, doorZ - 0.024, scx + sw * 0.5, 2.17, doorZ + 0.028);
  }

  // 5. Molded horizontal transom bar & 3-light horizontal transom above (Y in [2.17, 2.71]) — OPEN GLAZING!
  const transomYZ: Vec2[] = [
    [2.17, -0.29],
    [2.17, 0.055],
    [2.205, 0.088],
    [2.248, 0.088],
    [2.272, 0.058],
    [2.272, -0.29],
  ];
  addExtrudedProfileX(b, -hw + 0.09, hw - 0.09, transomYZ, true);

  // 2 vertical transom muntins aligned cleanly over the sidelight mullions (creating 3-light transom!)
  const trBot = 2.27;
  const trTop = transomTopY - 0.015;
  const trMidY = (trBot + trTop) * 0.5;
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * mulX, trMidY, doorZ + 0.015, 0.032, trTop - trBot, 0.072, 0.005);
  }

  // 6. Crowning door lintel cornice (Y in [2.70, 2.85], Z in [-0.28, +0.18])
  const hoodYZ: Vec2[] = [
    [2.7, -0.28],
    [2.7, 0.125],
    [2.742, 0.148],
    [2.785, 0.18],
    [2.835, 0.18],
    [2.85, 0.162],
    [2.85, -0.28],
  ];
  addExtrudedProfileX(b, -hw, hw, hoodYZ, true);
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * (hw - 0.052), 2.63, 0.04, 0.165, 0.104, 0.135, 0.008);
  }

  return b.build();
}

/**
 * 7. door_ital_ornate_molded_panel_pair (1.55 x 2.85 x 0.48)
 * Heavy carved paired double entry doors with tall narrow upper-glazing frames, triple-tiered
 * beveled wooden moldings, carved rosette frieze transom rail, and stone threshold sill.
 */
function buildItalOrnateMoldedPanelPairDoor(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.55;
  const hw = W * 0.5;
  const doorTopY = 2.14;
  const transomTopY = 2.71;

  // 1. Heavy stone threshold sill (Y in [0, 0.068], Z in [-0.30, +0.18])
  const threshYZ: Vec2[] = [
    [0.0, -0.3],
    [0.0, 0.168],
    [0.018, 0.18],
    [0.052, 0.18],
    [0.066, 0.162],
    [0.068, -0.3],
  ];
  addExtrudedProfileX(b, -hw + 0.01, hw - 0.01, threshYZ, true);

  // Flanking fluted vestibule jamb piers & scrolled top brackets
  for (const s of [-1, 1]) {
    const jx = s * (hw - 0.055);
    b.addBeveledBox(jx, transomTopY * 0.5, -0.09, 0.11, transomTopY, 0.42, 0.008);
    // Exterior fluted pilaster casing
    addFrontBeveledBlock(b, jx - 0.022, 1.38, 0.1, 0.138, 0.032, 2.45, 0.005);
    addFrontBeveledBlock(b, jx + 0.022, 1.38, 0.1, 0.138, 0.032, 2.45, 0.005);
    // Carved top console bracket under door cornice
    addFrontBeveledBlock(b, jx, 2.6, 0.06, 0.168, 0.115, 0.18, 0.01);
    addHorizontalCylinderX(b, jx - 0.06, jx + 0.06, 2.53, 0.145, 0.024, 0.024, 8, true);
  }
  b.addBox(-hw + 0.08, transomTopY - 0.02, -0.3, hw - 0.08, transomTopY + 0.02, 0.12);

  // 2. Heavy carved paired double entry doors with triple-tiered beveled moldings & tall narrow glazing
  const leafZ = -0.205;
  const leafD = 0.068;
  const leafBotY = 0.068;
  const leafTopY = doorTopY - 0.01;
  const leafW = 0.652;
  const stileW = 0.118; // Generous heavy carved stiles -> stately tall narrow upper glazing!

  for (const s of [-1, 1]) {
    const xInner = s * 0.012;
    const xOuter = s * (0.012 + leafW);
    const lcx = (xInner + xOuter) * 0.5;
    const xMin = Math.min(xInner, xOuter);
    const xMax = Math.max(xInner, xOuter);

    // Heavy beveled stiles
    b.addBox(xMin, leafBotY, leafZ - leafD * 0.5, xMin + stileW, leafTopY, leafZ + leafD * 0.5);
    b.addBox(xMax - stileW, leafBotY, leafZ - leafD * 0.5, xMax, leafTopY, leafZ + leafD * 0.5);

    // Bottom rail, lower sub-rail, heavy lock rail, top rail
    b.addBox(xMin + 0.003, leafBotY, leafZ - leafD * 0.5, xMax - 0.003, 0.202, leafZ + leafD * 0.5);
    b.addBox(xMin + 0.003, 0.398, leafZ - leafD * 0.5, xMax - 0.003, 0.472, leafZ + leafD * 0.5);
    b.addBox(xMin + 0.003, 0.938, leafZ - leafD * 0.5, xMax - 0.003, 1.062, leafZ + leafD * 0.5);
    b.addBox(xMin + 0.003, leafTopY - 0.12, leafZ - leafD * 0.5, xMax - 0.003, leafTopY, leafZ + leafD * 0.5);

    // Solid panel backing behind lower stacked carved panels (Y in [0.19, 0.95])
    const panW = leafW - stileW * 2 + 0.02;
    b.addBox(lcx - panW * 0.5, 0.195, leafZ - 0.016, lcx + panW * 0.5, 0.945, leafZ + 0.016);

    // Lower plinth carved panel (Y in [0.20, 0.40]) — triple-tiered beveled molding!
    addFrontBeveledBlock(b, lcx, 0.3, leafZ + 0.012, leafZ + 0.036, panW - 0.024, 0.168, 0.009);
    addFrontBeveledBlock(b, lcx, 0.3, leafZ + 0.032, leafZ + 0.05, panW - 0.076, 0.116, 0.008);
    addFrontBeveledBlock(b, lcx, 0.3, leafZ + 0.046, leafZ + 0.062, panW - 0.132, 0.066, 0.007);

    // Middle carved vertical panel (Y in [0.47, 0.94]) — triple-tiered beveled wooden moldings!
    addFrontBeveledBlock(b, lcx, 0.705, leafZ + 0.012, leafZ + 0.038, panW - 0.022, 0.43, 0.011);
    addFrontBeveledBlock(b, lcx, 0.705, leafZ + 0.034, leafZ + 0.054, panW - 0.076, 0.365, 0.01);
    addFrontBeveledBlock(b, lcx, 0.705, leafZ + 0.05, leafZ + 0.068, panW - 0.135, 0.29, 0.009);
    // Interior panel block
    b.addBox(lcx - panW * 0.42, 0.5, leafZ - 0.034, lcx + panW * 0.42, 0.91, leafZ - 0.014);

    // Tall narrow upper-glazing frame (Y in [1.06, 2.01], OPEN GLAZING!) with beveled bolection molding
    const glW = leafW - stileW * 2; // 0.416m wide x 0.95m tall
    const glBot = 1.062;
    const glTop = leafTopY - 0.12;
    const glMidY = (glBot + glTop) * 0.5;
    addFrontBeveledBlock(b, lcx, glBot + 0.014, leafZ - 0.006, leafZ + 0.04, glW + 0.032, 0.028, 0.006);
    addFrontBeveledBlock(b, lcx, glTop - 0.014, leafZ - 0.006, leafZ + 0.04, glW + 0.032, 0.028, 0.006);
    for (const cs of [-1, 1]) {
      addFrontBeveledBlock(b, lcx + cs * (glW * 0.5 + 0.008), glMidY, leafZ - 0.006, leafZ + 0.04, 0.026, glTop - glBot, 0.006);
      // Carved corner spandrel scroll brackets inside upper glazing corners
      addFrontBeveledBlock(b, lcx + cs * (glW * 0.5 - 0.032), glTop - 0.044, leafZ - 0.018, leafZ + 0.022, 0.064, 0.058, 0.007);
    }

    // Ornate vertical pull handle with rosette bosses on meeting stile
    const hx = s * 0.088;
    addFrontBeveledBlock(b, hx, 1.02, leafZ + 0.03, leafZ + 0.048, 0.052, 0.34, 0.006);
    addHorizontalCylinderZ(b, hx, 1.14, leafZ + 0.044, leafZ + 0.104, 0.012, 0.012, 6, true);
    addHorizontalCylinderZ(b, hx, 0.9, leafZ + 0.044, leafZ + 0.104, 0.012, 0.012, 6, true);
    b.addCylinder(hx, leafZ + 0.104, 0.885, 1.155, 0.014, 0.014, 8, true, true);
  }

  // Bold fluted central meeting astragal molding
  addFrontBeveledBlock(b, 0, (leafBotY + leafTopY) * 0.5, leafZ + 0.02, leafZ + 0.052, 0.038, leafTopY - leafBotY, 0.006);

  // 3. Carved rosette frieze transom rail (Y in [2.14, 2.34]) + open divided 4-pane transom (Y in [2.34, 2.71])
  const friezeRailYZ: Vec2[] = [
    [2.14, -0.27],
    [2.14, 0.068],
    [2.172, 0.098],
    [2.195, 0.072],
    [2.295, 0.072],
    [2.318, 0.104],
    [2.345, 0.072],
    [2.345, -0.27],
  ];
  addExtrudedProfileX(b, -hw + 0.09, hw - 0.09, friezeRailYZ, true);

  // 5 carved circular rosettes studded cleanly along the transom frieze band!
  for (let i = 0; i < 5; i++) {
    const rx = -0.48 + (i / 4) * 0.96;
    addCastIronRosette(b, rx, 2.245, 0.068, 0.038, 0.034, 4);
  }

  // Open 4-pane divided upper transom (3 vertical muntins)
  const trBot = 2.345;
  const trTop = transomTopY - 0.015;
  for (const tx of [-0.33, 0.0, 0.33]) {
    b.addBox(tx - 0.013, trBot, -0.218, tx + 0.013, trTop, -0.152);
  }

  // 4. Heavy stepped crowning door cornice hood with dentils (Y in [2.70, 2.85], Z in [-0.26, +0.18])
  const hoodYZ: Vec2[] = [
    [2.7, -0.26],
    [2.7, 0.128],
    [2.742, 0.15],
    [2.788, 0.18],
    [2.836, 0.18],
    [2.85, 0.162],
    [2.85, -0.26],
  ];
  addExtrudedProfileX(b, -hw, hw, hoodYZ, true);
  for (let i = 0; i < 9; i++) {
    const dx = -0.58 + (i / 8) * 1.16;
    b.addBox(dx - 0.018, 2.675, 0.088, dx + 0.018, 2.702, 0.125);
  }

  return b.build();
}

/**
 * 8. door_ital_transom_glass_commercial (1.55 x 2.85 x 0.46)
 * Wide-glass paired commercial doors with horizontal brass push-bars, tall divided 4-pane
 * upper transom hopper with curved corner brackets, and molded kick-panels.
 */
function buildItalTransomGlassCommercialDoor(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.55;
  const hw = W * 0.5;
  const doorTopY = 2.08;
  const transomTopY = 2.71;

  // 1. Threshold sill & crisp commercial jamb frames (Z in [-0.28, +0.14])
  b.addBeveledBox(0, 0.024, -0.068, W - 0.04, 0.048, 0.41, 0.008);
  for (const tz of [-0.1, -0.02, 0.06]) {
    b.addBox(-hw + 0.09, 0.046, tz - 0.009, hw - 0.09, 0.053, tz + 0.009);
  }

  for (const s of [-1, 1]) {
    const jx = s * (hw - 0.052);
    b.addBeveledBox(jx, transomTopY * 0.5, -0.08, 0.104, transomTopY, 0.4, 0.008);
    addFrontBeveledBlock(b, jx, transomTopY * 0.5, 0.102, 0.138, 0.096, transomTopY - 0.04, 0.008);
  }
  b.addBox(-hw + 0.08, transomTopY - 0.02, -0.28, hw - 0.08, transomTopY + 0.02, 0.12);

  // 2. Wide-glass paired commercial doors with horizontal brass push-bars & molded kick-panels (OPEN GLAZING!)
  const leafZ = -0.19;
  const leafD = 0.058;
  const leafBotY = 0.048;
  const leafTopY = doorTopY - 0.01;
  const kickTopY = 0.62;
  const leafW = 0.658;
  const stileW = 0.074; // Slimmer stiles for generous wide commercial glass!

  for (const s of [-1, 1]) {
    const xInner = s * 0.011;
    const xOuter = s * (0.011 + leafW);
    const lcx = (xInner + xOuter) * 0.5;
    const xMin = Math.min(xInner, xOuter);
    const xMax = Math.max(xInner, xOuter);

    // Slim outer & inner stiles
    b.addBeveledBox(xMin + stileW * 0.5, (leafBotY + leafTopY) * 0.5, leafZ, stileW, leafTopY - leafBotY, leafD, 0.006);
    b.addBeveledBox(xMax - stileW * 0.5, (leafBotY + leafTopY) * 0.5, leafZ, stileW, leafTopY - leafBotY, leafD, 0.006);

    // Low kick-panel rail & slim top rail
    b.addBeveledBox(lcx, 0.115, leafZ, leafW - 0.006, 0.135, leafD, 0.006);
    b.addBeveledBox(lcx, kickTopY - 0.042, leafZ, leafW - 0.006, 0.084, leafD, 0.006);
    b.addBeveledBox(lcx, leafTopY - 0.046, leafZ, leafW - 0.006, 0.092, leafD, 0.006);

    // Molded lower kick-panels (Y in [0.18, 0.58]) + metal kickplate
    const panW = leafW - stileW * 2 + 0.014;
    b.addBox(lcx - panW * 0.5, 0.18, leafZ - 0.015, lcx + panW * 0.5, kickTopY - 0.08, leafZ + 0.015);
    addFrontBeveledBlock(b, lcx, 0.36, leafZ + 0.012, leafZ + 0.042, panW - 0.048, 0.29, 0.012);
    b.addBeveledBox(lcx, 0.36, leafZ - 0.02, panW - 0.056, 0.28, 0.02, 0.006);
    addFrontBeveledBlock(b, lcx, 0.125, leafZ + 0.026, leafZ + 0.038, leafW - 0.03, 0.145, 0.004);

    // Crisp inner perimeter glazing beads framing the WIDE OPEN glass aperture (Y in [0.62, 1.97])
    const glW = leafW - stileW * 2;
    b.addBeveledBox(lcx, kickTopY + 0.01, leafZ + 0.012, glW + 0.018, 0.022, 0.034, 0.004);
    b.addBeveledBox(lcx, leafTopY - 0.102, leafZ + 0.012, glW + 0.018, 0.022, 0.034, 0.004);

    // Twin horizontal brass push-bars spanning cleanly across the wide glass opening (Y = 1.03 & 0.94)
    const barX0 = xMin + stileW * 0.5;
    const barX1 = xMax - stileW * 0.5;
    for (const barY of [0.94, 1.03]) {
      // Turned mounting rosette collars on both stiles
      addHorizontalCylinderZ(b, barX0, barY, leafZ + 0.026, leafZ + 0.082, 0.016, 0.011, 8, true);
      addHorizontalCylinderZ(b, barX1, barY, leafZ + 0.026, leafZ + 0.082, 0.016, 0.011, 8, true);
      // Horizontal cylindrical brass push-bar
      addHorizontalCylinderX(b, barX0, barX1, barY, leafZ + 0.082, 0.011, 0.011, 8, true);
    }
    // Vertical brass pull-bar on inner meeting stile
    const pullX = s * (0.011 + stileW * 0.5);
    b.addCylinder(pullX, leafZ + 0.095, 0.89, 1.15, 0.012, 0.012, 8, true, true);
    addHorizontalCylinderZ(b, pullX, 1.135, leafZ + 0.026, leafZ + 0.095, 0.01, 0.01, 6, true);
  }

  // Central meeting astragal
  b.addBeveledBox(0, (leafBotY + leafTopY) * 0.5, leafZ + 0.03, 0.028, leafTopY - leafBotY, 0.022, 0.004);

  // 3. Stepped transom bar & tall divided 4-pane upper transom hopper with curved corner brackets (Y in [2.08, 2.71])
  const transomYZ: Vec2[] = [
    [2.08, -0.26],
    [2.08, 0.06],
    [2.11, 0.09],
    [2.15, 0.09],
    [2.172, 0.06],
    [2.172, -0.26],
  ];
  addExtrudedProfileX(b, -hw + 0.09, hw - 0.09, transomYZ, true);

  // Curved cast-iron quadrant corner brackets tucked under transom bar & inside upper hopper corners
  for (const s of [-1, 1]) {
    const cornerX = s * (hw - 0.105);
    const brR = 0.145;
    const brPoly: Vec2[] = [];
    // Concave curved quadrant bracket under transom bar (Y in [1.93, 2.08])
    const t0 = s < 0 ? Math.PI : 0;
    const t1 = Math.PI * 0.5;
    const arcCx = cornerX - s * brR;
    const arcCy = 2.08 - brR;
    for (let k = 0; k <= 6; k++) {
      const t = t0 + ((t1 - t0) * k) / 6;
      brPoly.push([arcCx + Math.cos(t) * brR, arcCy + Math.sin(t) * brR]);
    }
    brPoly.push([cornerX, 2.08]);
    addExtrudedProfileZ(b, -0.02, 0.048, brPoly, true);
    // Decorative scroll ring stud inside bracket
    addHorizontalCylinderZ(b, cornerX - s * 0.032, 2.048, 0.044, 0.062, 0.016, 0.011, 6, true);
  }

  // Tall divided 4-pane upper transom hopper sash (recessed open frame: Y in [2.172, 2.70], Z = -0.17)
  const hopBot = 2.185;
  const hopTop = transomTopY - 0.022;
  const hopMidY = (hopBot + hopTop) * 0.5;
  const hopH = hopTop - hopBot;
  const hopZ = -0.172;
  // Outer hopper perimeter sash rails & stiles
  b.addBeveledBox(0, hopBot + 0.016, hopZ, W - 0.22, 0.032, 0.056, 0.004);
  b.addBeveledBox(0, hopTop - 0.016, hopZ, W - 0.22, 0.032, 0.056, 0.004);
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (hw - 0.126), hopMidY, hopZ, 0.032, hopH, 0.056, 0.004);
    // Subtle tilted transom hopper stay-arm hardware inside side reveal
    addOrientedBar(
      b,
      [s * (hw - 0.115), hopBot + 0.08, -0.13],
      [s * (hw - 0.115), hopTop - 0.1, -0.17],
      0.006,
      0.008,
      [1, 0, 0]
    );
    // Upper curved corner gusset fillets inside outer hopper corners
    b.addBeveledBox(s * (hw - 0.168), hopTop - 0.052, hopZ, 0.054, 0.044, 0.034, 0.004);
  }
  // 3 slender vertical muntins dividing the tall transom hopper into 4 crisp OPEN panes!
  for (const tx of [-0.325, 0.0, 0.325]) {
    b.addBeveledBox(tx, hopMidY, hopZ, 0.022, hopH - 0.04, 0.052, 0.004);
  }

  // 4. Crowning commercial door lintel cornice (Y in [2.70, 2.85], Z in [-0.24, +0.18])
  const hoodYZ: Vec2[] = [
    [2.7, -0.24],
    [2.7, 0.125],
    [2.742, 0.148],
    [2.785, 0.18],
    [2.836, 0.18],
    [2.85, 0.162],
    [2.85, -0.24],
  ];
  addExtrudedProfileX(b, -hw, hw, hoodYZ, true);
  // Beaded frieze strip on lintel fascia
  addFrontBeveledBlock(b, 0, 2.74, 0.122, 0.148, W - 0.26, 0.036, 0.005);

  return b.build();
}

// ============================================================================
// GROUP C: 4 DISTINCT HOOD-AND-SILL-ONLY UPPER ITALIANATE WINDOWS
// CRITICAL: ZERO EXTERIOR +Z SIDE CASINGS ALONG MID-JAMBS!
// ============================================================================

/**
 * 9. win_ital_paired_arched_mullion (1.05 x 2.05 x 0.42)
 * Twin slender round-arched sashes separated by a central recessed colonnette mullion,
 * crowned by a joined double-arch sculpted eyebrow limestone hood with center pendant drop
 * and projecting lug sill. ZERO exterior +Z mid-jamb casings!
 */
function buildItalPairedArchedMullionWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.05;
  const H = 2.05;
  const hw = W * 0.5;
  const zBack = -0.22;

  // 1. Recessed timber outer jamb liners strictly inside brick reveal (Z <= -0.028)
  for (const s of [-1, 1]) {
    const jx0 = s < 0 ? -hw : hw - 0.034;
    const jx1 = s < 0 ? -hw + 0.034 : hw;
    b.addBox(jx0, 0.015, zBack, jx1, H - 0.01, -0.042);
    const bx = s < 0 ? -hw + 0.02 : hw - 0.02;
    b.addBeveledBox(bx, H * 0.5, -0.052, 0.024, H - 0.03, 0.044, 0.004);
  }
  b.addBox(-hw, H - 0.04, zBack, hw, H - 0.005, -0.04);
  b.addBeveledBox(0, 0.024, (zBack - 0.04) * 0.5, W - 0.02, 0.034, Math.abs(zBack + 0.04), 0.005);

  // 2. Central recessed slender colonnette mullion separating twin arched sashes (STRICTLY Z <= -0.03!)
  const mulZ = -0.095;
  // Recessed mullion backing bar
  b.addBox(-0.028, 0.035, zBack, 0.028, H - 0.035, -0.085);
  // Miniature square plinth base
  b.addBeveledBox(0, 0.09, mulZ, 0.068, 0.11, 0.09, 0.006);
  // Turned cylindrical mullion shaft (Z in [-0.125, -0.065])
  b.addCylinder(0, mulZ, 0.145, 1.72, 0.028, 0.025, 10, true, true);
  // Mid-shaft astragal band & flared mini capital supporting the twin arches
  b.addLathe(
    0,
    mulZ,
    [
      [0.027, 1.0],
      [0.036, 1.015],
      [0.027, 1.03],
    ],
    10,
    true
  );
  b.addLathe(
    0,
    mulZ,
    [
      [0.026, 1.71],
      [0.036, 1.725],
      [0.029, 1.74],
      [0.044, 1.785],
    ],
    10,
    true
  );
  b.addBeveledBox(0, 1.802, mulZ, 0.086, 0.036, 0.098, 0.005);

  // 3. Twin slender round-arched recessed wood sashes (Z <= -0.09, OPEN GLAZING!)
  const meetY = H * 0.5;
  const sashArchSpringY = 1.79;
  const sashArchR = 0.21;
  for (const s of [-1, 1]) {
    const scx = s * 0.258;
    const sw = 0.445;
    const stileW = 0.036;

    // Lower sash (Z = -0.118)
    const lZ = -0.118;
    const lBot = 0.04;
    const lTop = meetY + 0.018;
    b.addBox(scx - sw * 0.5, lBot, lZ - 0.017, scx - sw * 0.5 + stileW, lTop, lZ + 0.017);
    b.addBox(scx + sw * 0.5 - stileW, lBot, lZ - 0.017, scx + sw * 0.5, lTop, lZ + 0.017);
    b.addBox(scx - sw * 0.5 + 0.002, lBot, lZ - 0.017, scx + sw * 0.5 - 0.002, lBot + 0.056, lZ + 0.017);
    b.addBox(scx - sw * 0.5 + 0.002, lTop - 0.036, lZ - 0.019, scx + sw * 0.5 - 0.002, lTop, lZ + 0.019);

    // Upper round-arched sash (Z = -0.158)
    const uZ = -0.158;
    const uBot = meetY - 0.018;
    b.addBox(scx - sw * 0.5, uBot, uZ - 0.017, scx - sw * 0.5 + stileW, sashArchSpringY, uZ + 0.017);
    b.addBox(scx + sw * 0.5 - stileW, uBot, uZ - 0.017, scx + sw * 0.5, sashArchSpringY, uZ + 0.017);
    b.addBox(scx - sw * 0.5 + 0.002, uBot, uZ - 0.019, scx + sw * 0.5 - 0.002, uBot + 0.036, uZ + 0.019);
    // Semicircular arched sash head rail inside brick reveal
    const sashArchRZ: Vec2[] = [
      [-0.012, uZ - 0.018],
      [0.028, uZ - 0.018],
      [0.028, uZ + 0.018],
      [-0.012, uZ + 0.018],
    ];
    addArchMoldingStrip(b, scx, sashArchSpringY, sashArchR, sashArchR, 0, Math.PI, 8, sashArchRZ, true);
  }

  // 4. Projecting limestone lug sill with central miniature mullion sill block
  addItalianateLugSill(b, W, {
    protrusion: 0.16,
    depthBottom: -0.09,
    lugOverhang: 0.105,
    corbelStyle: 'petite',
  });
  addFrontBeveledBlock(b, 0, -0.036, 0.0, 0.172, 0.1, 0.1, 0.008);

  // 5. Joined double-arch sculpted eyebrow limestone hood with center pendant drop (Y in [H - 0.24, H + 0.30], Z in [0, +0.20])
  const hoodSpringY = H - 0.05;
  const hoodArchR = 0.285;
  const innerArchRZ: Vec2[] = [
    [-0.022, 0.0],
    [0.058, 0.0],
    [0.058, 0.092],
    [0.032, 0.11],
    [-0.014, 0.11],
    [-0.022, 0.078],
  ];
  const outerEyebrowRZ: Vec2[] = [
    [0.05, 0.0],
    [0.118, 0.0],
    [0.118, 0.125],
    [0.102, 0.178],
    [0.088, 0.2],
    [0.068, 0.2],
    [0.05, 0.15],
  ];

  for (const s of [-1, 1]) {
    const acx = s * 0.275;
    addArchMoldingStrip(b, acx, hoodSpringY, hoodArchR, hoodArchR, 0.04 * Math.PI, 0.96 * Math.PI, 10, innerArchRZ, true);
    addArchMoldingStrip(b, acx, hoodSpringY, hoodArchR, hoodArchR, 0.02 * Math.PI, 0.98 * Math.PI, 10, outerEyebrowRZ, true);
    // Petite arch crown keystone boss on each paired arch
    addFrontBeveledBlock(b, acx, hoodSpringY + hoodArchR + 0.075, 0.04, 0.2, 0.102, 0.105, 0.01);
  }

  // Sculpted center pendant drop hanging from the central double-arch valley (X = 0, Y in [H - 0.22, H + 0.08])
  addFrontBeveledBlock(b, 0, H + 0.025, 0.0, 0.155, 0.125, 0.145, 0.01);
  addFrontBeveledBlock(b, 0, H - 0.07, 0.0, 0.138, 0.092, 0.085, 0.008);
  // Turned limestone acorn/teardrop pendant finial below the center valley
  const pendantProfile: Vec2[] = [
    [0.001, H - 0.215],
    [0.026, H - 0.19],
    [0.042, H - 0.16],
    [0.036, H - 0.132],
    [0.022, H - 0.112],
    [0.038, H - 0.095],
  ];
  b.addLathe(0, 0.082, pendantProfile, 10, true);

  // Outer eared shoulder stops & short scrolled corner ears at UPPER CORNERS ONLY!
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -(hw + 0.14) : hw + 0.015;
    const x1 = s < 0 ? -(hw + 0.015) : hw + 0.14;
    const shYZ: Vec2[] = [
      [H - 0.068, 0.0],
      [H - 0.068, 0.145],
      [H - 0.036, 0.182],
      [H - 0.006, 0.19],
      [H + 0.01, 0.162],
      [H + 0.01, 0.0],
    ];
    addExtrudedProfileX(b, x0, x1, shYZ, true);
    addUpperScrollConsole(b, s * (hw + 0.064), H - 0.064, 0.2, 0.092, 0.132, false);
  }

  return b.build();
}

/**
 * 10. win_ital_corbeled_flat_entablature (1.05 x 2.05 x 0.44)
 * Bold heavy projecting flat classical Italianate cornice hood with dentil frieze carried
 * on twin carved S-scroll console brackets at the upper corners ONLY (no mid-jamb casings!)
 * + deep corbeled lug sill.
 */
function buildItalCorbeledFlatEntablatureWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.05;
  const H = 2.05;
  const hw = W * 0.5;

  // 1. Recessed 2-over-2 slender wood sash strictly inside brick reveal (ZERO exterior +Z side casings!)
  addHoodOnlyRecessedSash(b, W, H, { twoOverTwo: true, embedDepth: 0.22 });

  // 2. Deep corbeled limestone lug sill
  addItalianateLugSill(b, W, {
    protrusion: 0.17,
    depthBottom: -0.105,
    lugOverhang: 0.115,
    corbelStyle: 'deep',
  });

  // 3. Bold heavy projecting flat classical Italianate cornice entablature hood (Y in [H - 0.02, H + 0.34], Z out to +0.22)
  // Lower stepped architrave & bed molding across window head
  const architraveHalfX = hw + 0.145;
  const architraveYZ: Vec2[] = [
    [H - 0.025, 0.0],
    [H - 0.025, 0.095],
    [H + 0.008, 0.112],
    [H + 0.042, 0.112],
    [H + 0.064, 0.128],
    [H + 0.082, 0.105],
    [H + 0.082, 0.0],
  ];
  addExtrudedProfileX(b, -architraveHalfX, architraveHalfX, architraveYZ, true);

  // Classical recessed frieze band (Y in [H + 0.08, H + 0.195]) with central beveled tablet & flanking coffer bars
  b.addBox(-architraveHalfX + 0.02, H + 0.08, 0.0, architraveHalfX - 0.02, H + 0.196, 0.104);
  addFrontBeveledBlock(b, 0, H + 0.138, 0.1, 0.138, 0.24, 0.082, 0.009);
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * 0.35, H + 0.138, 0.1, 0.126, 0.36, 0.056, 0.007);
  }

  // Crisp classical dentil frieze row tucked under the deep projecting cornice (11 dentils!)
  const dentilCount = 11;
  const dentilSpan = W + 0.22;
  for (let i = 0; i < dentilCount; i++) {
    const dx = -dentilSpan * 0.5 + (i / (dentilCount - 1)) * dentilSpan;
    b.addBeveledBox(dx, H + 0.204, 0.142, 0.044, 0.036, 0.056, 0.005);
  }

  // Heavy projecting flat classical crown cornice (Y in [H + 0.215, H + 0.34], Z out to +0.22, wide overhang!)
  const crownHalfX = hw + 0.195;
  const crownYZ: Vec2[] = [
    [H + 0.215, 0.0],
    [H + 0.215, 0.168],
    [H + 0.236, 0.192],
    [H + 0.268, 0.205],
    [H + 0.295, 0.22],
    [H + 0.326, 0.22],
    [H + 0.34, 0.195],
    [H + 0.34, 0.0],
  ];
  addExtrudedProfileX(b, -crownHalfX, crownHalfX, crownYZ, true);

  // Subtle stepped pediment-like center blocking crest bar atop the flat cornice
  addFrontBeveledBlock(b, 0, H + 0.352, 0.02, 0.175, 0.42, 0.032, 0.007);

  // 4. Twin carved S-scroll console brackets at the UPPER CORNERS ONLY (Y in [H - 0.27, H + 0.215])!
  for (const s of [-1, 1]) {
    addUpperScrollConsole(b, s * (hw + 0.088), H + 0.212, 0.46, 0.118, 0.172, true);
  }

  return b.build();
}

/**
 * 11. win_ital_ogee_crown_hood (1.05 x 2.05 x 0.44)
 * Distinctive Cincinnati ogee / bell-curve sculpted limestone hood rising to a carved central
 * crest finial with scrolled side stops + recessed 2-over-2 sash + beveled lug sill.
 * ZERO exterior +Z mid-jamb casings!
 */
function buildItalOgeeCrownHoodWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.05;
  const H = 2.05;
  const hw = W * 0.5;

  // 1. Recessed 2-over-2 wood sash strictly inside brick reveal (ZERO exterior +Z side casings!)
  addHoodOnlyRecessedSash(b, W, H, { twoOverTwo: true, embedDepth: 0.22, archedCornerFillets: true });

  // 2. Projecting beveled limestone lug sill
  addItalianateLugSill(b, W, {
    protrusion: 0.16,
    depthBottom: -0.09,
    lugOverhang: 0.105,
    corbelStyle: 'petite',
  });

  // 3. Distinctive Cincinnati ogee / bell-curve sculpted limestone hood (Y in [H - 0.05, H + 0.36], Z out to +0.21)
  // Sample smooth symmetric bell/ogee curve from right (+xSpan) -> apex (0) -> left (-xSpan)
  const xSpan = hw + 0.095; // 0.62
  const yStart = H - 0.04;
  const archRise = 0.34;
  const halfSteps = 10;

  const evalOgeeY = (u: number): number => {
    // u in [0, 1] from outer shoulder to pointed center ogee apex:
    // horizontal flare at shoulder (u=0), graceful convex swell, then crisp concave ogee inflection to peak
    const bell = 0.5 * (1 - Math.cos(Math.PI * u));
    const peakKick = Math.pow(u, 2.75);
    return yStart + archRise * (bell * 0.68 + peakKick * 0.32);
  };

  const rightCurve: Vec2[] = [];
  for (let i = 0; i <= halfSteps; i++) {
    const u = i / halfSteps;
    rightCurve.push([xSpan * (1 - u), evalOgeeY(u)]);
  }
  const leftCurve: Vec2[] = [];
  for (let i = 0; i <= halfSteps; i++) {
    const u = 1 - i / halfSteps;
    leftCurve.push([-xSpan * (1 - u), evalOgeeY(u)]);
  }

  // Sweep each half cleanly to the sharp central ogee peak so the miter at X=0 stays crisp!
  const innerOgeeNZ: Vec2[] = [
    [-0.022, 0.0],
    [0.052, 0.0],
    [0.052, 0.095],
    [0.028, 0.115],
    [-0.012, 0.115],
    [-0.022, 0.08],
  ];
  const outerOgeeNZ: Vec2[] = [
    [0.046, 0.0],
    [0.118, 0.0],
    [0.118, 0.132],
    [0.102, 0.182],
    [0.086, 0.205],
    [0.064, 0.205],
    [0.046, 0.152],
  ];

  addCurveMoldingStrip(b, rightCurve, innerOgeeNZ, true);
  addCurveMoldingStrip(b, leftCurve, innerOgeeNZ, true);
  addCurveMoldingStrip(b, rightCurve, outerOgeeNZ, true);
  addCurveMoldingStrip(b, leftCurve, outerOgeeNZ, true);

  // Recessed sculpted ogee stone tympanum spandrel tucked cleanly under the bell curve (above Y = H - 0.02)
  const tympPoly: Vec2[] = [[xSpan - 0.04, H - 0.025]];
  for (let i = 1; i <= halfSteps; i++) {
    const u = i / halfSteps;
    tympPoly.push([(xSpan - 0.04) * (1 - u), evalOgeeY(u) - 0.012]);
  }
  for (let i = 1; i <= halfSteps; i++) {
    const u = 1 - i / halfSteps;
    tympPoly.push([-(xSpan - 0.04) * (1 - u), evalOgeeY(u) - 0.012]);
  }
  tympPoly.push([-(xSpan - 0.04), H - 0.025]);
  addExtrudedProfileZ(b, 0.0, 0.082, tympPoly, true);

  // Carved foliate diamond medallion nested inside the ogee bell tympanum
  const medCy = H + 0.115;
  const medXY: Vec2[] = [
    [0, medCy + 0.072],
    [-0.145, medCy],
    [0, medCy - 0.062],
    [0.145, medCy],
  ];
  addExtrudedProfileZ(b, 0.078, 0.125, medXY, true);
  addHorizontalCylinderZ(b, 0, medCy, 0.118, 0.152, 0.036, 0.022, 8, true);

  // Carved central crest finial crowning the ogee peak (X = 0, Y in [H + 0.27, H + 0.45], Z out to +0.22)
  const peakY = yStart + archRise; // H + 0.30
  addFrontBeveledBlock(b, 0, peakY + 0.045, 0.02, 0.215, 0.125, 0.11, 0.012);
  // Sculpted palmette / fleur-de-lis crest silhouette
  const crestXY: Vec2[] = [
    [-0.042, peakY + 0.085],
    [0.042, peakY + 0.085],
    [0.068, peakY + 0.125],
    [0.032, peakY + 0.148],
    [0.0, peakY + 0.175],
    [-0.032, peakY + 0.148],
    [-0.068, peakY + 0.125],
  ];
  addExtrudedProfileZ(b, 0.06, 0.195, crestXY, true);
  // Flanking petite scrolled finial volutes
  for (const s of [-1, 1]) {
    addHorizontalCylinderZ(b, s * 0.078, peakY + 0.042, 0.11, 0.188, 0.026, 0.018, 8, true);
  }

  // 4. Scrolled side stops at the UPPER CORNERS ONLY (zero mid-jamb casings!)
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -(hw + 0.145) : hw + 0.012;
    const x1 = s < 0 ? -(hw + 0.012) : hw + 0.145;
    const shYZ: Vec2[] = [
      [H - 0.062, 0.0],
      [H - 0.062, 0.155],
      [H - 0.028, 0.192],
      [H + 0.004, 0.198],
      [H + 0.022, 0.168],
      [H + 0.022, 0.0],
    ];
    addExtrudedProfileX(b, x0, x1, shYZ, true);
    addUpperScrollConsole(b, s * (hw + 0.068), H - 0.058, 0.2, 0.094, 0.138, false);
  }

  return b.build();
}

/**
 * 12. win_ital_top_arched_eyebrow_short (1.05 x 1.55 x 0.38)
 * Shorter top-story Italianate window with a crisp segmental-arched eyebrow limestone hood,
 * scrolled corner stops, 1-over-1 recessed sash, and lug sill. ZERO exterior +Z mid-jamb casings!
 */
function buildItalTopArchedEyebrowShortWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.05;
  const H = 1.55;
  const hw = W * 0.5;

  // 1. Recessed 1-over-1 wood sash strictly inside brick reveal (ZERO exterior +Z side casings!)
  addHoodOnlyRecessedSash(b, W, H, { twoOverTwo: false, embedDepth: 0.21, archedCornerFillets: true });

  // 2. Slim beveled limestone lug sill
  addItalianateLugSill(b, W, {
    protrusion: 0.14,
    depthBottom: -0.075,
    lugOverhang: 0.09,
    corbelStyle: 'none',
  });

  // 3. Crisp segmental-arched eyebrow limestone hood (Y in [H - 0.04, H + 0.22], Z in [0, +0.17])
  const segR = 1.18;
  const segCy = H - segR + 0.125;
  const halfAng = Math.asin(Math.min(0.95, (hw + 0.055) / segR));
  const tStart = Math.PI * 0.5 - halfAng;
  const tEnd = Math.PI * 0.5 + halfAng;

  // Inner beveled segmental fascia band (Z in [0, +0.095])
  const innerSegRZ: Vec2[] = [
    [-0.022, 0.0],
    [0.062, 0.0],
    [0.062, 0.082],
    [0.042, 0.096],
    [-0.01, 0.096],
    [-0.022, 0.072],
  ];
  addArchMoldingStrip(b, 0, segCy, segR, segR, tStart, tEnd, 14, innerSegRZ, true);

  // Proud projecting segmental eyebrow drip-cornice cap (Z out to +0.17)
  const outerEyebrowRZ: Vec2[] = [
    [0.055, 0.0],
    [0.115, 0.0],
    [0.115, 0.132],
    [0.098, 0.17],
    [0.074, 0.17],
    [0.055, 0.13],
  ];
  addArchMoldingStrip(b, 0, segCy, segR, segR, tStart - 0.018, tEnd + 0.018, 16, outerEyebrowRZ, true);

  // Subtle recessed eyebrow astragal rib
  const beadRZ: Vec2[] = [
    [0.026, 0.088],
    [0.048, 0.088],
    [0.048, 0.114],
    [0.026, 0.114],
  ];
  addArchMoldingStrip(b, 0, segCy, segR, segR, tStart + 0.02, tEnd - 0.02, 12, beadRZ, true);

  // Crisp central eyebrow crown stud medallion (distinguishing from plain lintel)
  const crownY = segCy + segR + 0.075;
  addFrontBeveledBlock(b, 0, crownY, 0.04, 0.17, 0.115, 0.092, 0.01);
  addHorizontalCylinderZ(b, 0, crownY, 0.155, 0.174, 0.026, 0.016, 8, true);

  // 4. Scrolled corner stops at the UPPER CORNERS ONLY (0.15m drop, ZERO mid-jamb casings!)
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -(hw + 0.125) : hw + 0.01;
    const x1 = s < 0 ? -(hw + 0.01) : hw + 0.125;
    const stopYZ: Vec2[] = [
      [H - 0.036, 0.0],
      [H - 0.036, 0.128],
      [H + 0.008, 0.16],
      [H + 0.036, 0.168],
      [H + 0.05, 0.145],
      [H + 0.05, 0.0],
    ];
    addExtrudedProfileX(b, x0, x1, stopYZ, true);
    addUpperScrollConsole(b, s * (hw + 0.058), H - 0.034, 0.155, 0.086, 0.118, false);
  }

  return b.build();
}

// ============================================================================
// Exported Procedural Catalog Entries (12 American Italianate Variety Assets)
// ============================================================================

export const HIST_ITALIANATE_VARIETY: ProceduralCatalogEntry[] = [
  // --- A. 4 Distinct Italianate Cast-Iron Storefronts ---
  {
    manifest: {
      id: 'sf_ital_arched_arcade_bay',
      name: '1880s Italianate Twin-Arched Cast-Iron Arcade Storefront',
      category: 'storefront',
      tags: ['historical', 'italianate', 'cast_iron', 'commercial', 'arched', 'arcade', 'ornate'],
      eraRange: [1870, 1910],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_ital_arched_arcade_bay',
        params: {},
      },
      bounds: { width: 2.25, height: 3.35, depth: 0.44 },
      embedDepth: 0.26,
      protrusionDepth: 0.18,
      cutout: { width: 2.08, height: 3.16, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.2, 0.23, 0.24],
      roughness: 0.48,
      metalness: 0.46,
    },
    generate: () => buildItalArchedArcadeStorefront(),
  },
  {
    manifest: {
      id: 'sf_ital_divided_transom_shop',
      name: '1880s Italianate Divided Prism-Transom Cast-Iron Shopfront',
      category: 'storefront',
      tags: ['historical', 'italianate', 'cast_iron', 'commercial', 'prism_transom', 'divided_light'],
      eraRange: [1870, 1910],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_ital_divided_transom_shop',
        params: {},
      },
      bounds: { width: 2.25, height: 3.35, depth: 0.44 },
      embedDepth: 0.26,
      protrusionDepth: 0.18,
      cutout: { width: 2.08, height: 3.16, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.24, 0.19, 0.17],
      roughness: 0.52,
      metalness: 0.36,
    },
    generate: () => buildItalDividedTransomShop(),
  },
  {
    manifest: {
      id: 'sf_ital_shallow_canted_bay',
      name: '1880s Italianate Shallow Canted Bay Cast-Iron Storefront',
      category: 'storefront',
      tags: ['historical', 'italianate', 'cast_iron', 'commercial', 'canted_bay', 'bay_window', 'ornate'],
      eraRange: [1870, 1910],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_ital_shallow_canted_bay',
        params: {},
      },
      bounds: { width: 2.25, height: 3.35, depth: 0.48 },
      embedDepth: 0.26,
      protrusionDepth: 0.22,
      cutout: { width: 2.08, height: 3.16, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.19, 0.25, 0.21],
      roughness: 0.5,
      metalness: 0.4,
    },
    generate: () => buildItalShallowCantedBayStorefront(),
  },
  {
    manifest: {
      id: 'sf_ital_segmental_iron_shop',
      name: '1880s Italianate Segmental-Arched Keystoned Cast-Iron Shopfront',
      category: 'storefront',
      tags: ['historical', 'italianate', 'cast_iron', 'commercial', 'segmental', 'keystone'],
      eraRange: [1870, 1910],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_ital_segmental_iron_shop',
        params: {},
      },
      bounds: { width: 2.25, height: 3.35, depth: 0.44 },
      embedDepth: 0.26,
      protrusionDepth: 0.18,
      cutout: { width: 2.08, height: 3.16, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.23, 0.23, 0.25],
      roughness: 0.46,
      metalness: 0.48,
    },
    generate: () => buildItalSegmentalIronShop(),
  },

  // --- B. 4 Distinct Italianate Street Doors ---
  {
    manifest: {
      id: 'door_ital_arched_fanlight_double',
      name: '1880s Italianate Arched Double Shop Door with Spoked Fanlight',
      category: 'door',
      tags: ['historical', 'italianate', 'cast_iron', 'entrance', 'commercial', 'fanlight', 'arched', 'double_door', 'ornate'],
      eraRange: [1870, 1910],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_ital_arched_fanlight_double',
        params: {},
      },
      bounds: { width: 1.55, height: 2.85, depth: 0.48 },
      embedDepth: 0.3,
      protrusionDepth: 0.18,
      cutout: { width: 1.4, height: 2.74, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.25, 0.16, 0.15],
      roughness: 0.54,
      metalness: 0.24,
    },
    generate: () => buildItalArchedFanlightDoubleDoor(),
  },
  {
    manifest: {
      id: 'door_ital_vestibule_single_sidelights',
      name: '1880s Italianate Recessed Vestibule Single Door with Sidelights',
      category: 'door',
      tags: ['historical', 'italianate', 'cast_iron', 'entrance', 'commercial', 'sidelights', 'vestibule', 'single_door'],
      eraRange: [1870, 1910],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_ital_vestibule_single_sidelights',
        params: {},
      },
      bounds: { width: 1.55, height: 2.85, depth: 0.5 },
      embedDepth: 0.32,
      protrusionDepth: 0.18,
      cutout: { width: 1.4, height: 2.74, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.18, 0.22, 0.25],
      roughness: 0.5,
      metalness: 0.3,
    },
    generate: () => buildItalVestibuleSingleSidelightsDoor(),
  },
  {
    manifest: {
      id: 'door_ital_ornate_molded_panel_pair',
      name: '1880s Italianate Carved Molded-Panel Double Entry Doors',
      category: 'door',
      tags: ['historical', 'italianate', 'cast_iron', 'entrance', 'commercial', 'double_door', 'ornate', 'carved_panel'],
      eraRange: [1870, 1910],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_ital_ornate_molded_panel_pair',
        params: {},
      },
      bounds: { width: 1.55, height: 2.85, depth: 0.48 },
      embedDepth: 0.3,
      protrusionDepth: 0.18,
      cutout: { width: 1.4, height: 2.74, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.28, 0.2, 0.14],
      roughness: 0.56,
      metalness: 0.18,
    },
    generate: () => buildItalOrnateMoldedPanelPairDoor(),
  },
  {
    manifest: {
      id: 'door_ital_transom_glass_commercial',
      name: '1880s Italianate Wide-Glass Commercial Doors with Hopper Transom',
      category: 'door',
      tags: ['historical', 'italianate', 'cast_iron', 'entrance', 'commercial', 'double_door', 'push_bar', 'wide_glass'],
      eraRange: [1870, 1910],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_ital_transom_glass_commercial',
        params: {},
      },
      bounds: { width: 1.55, height: 2.85, depth: 0.46 },
      embedDepth: 0.28,
      protrusionDepth: 0.18,
      cutout: { width: 1.4, height: 2.74, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.17, 0.23, 0.19],
      roughness: 0.48,
      metalness: 0.34,
    },
    generate: () => buildItalTransomGlassCommercialDoor(),
  },

  // --- C. 4 Distinct Hood-and-Sill-Only Upper Italianate Windows ---
  {
    manifest: {
      id: 'win_ital_paired_arched_mullion',
      name: '1880s Italianate Paired Arched Mullion & Double-Eyebrow Hood Window',
      category: 'window',
      tags: ['historical', 'italianate', 'hood_only', 'arched', 'curved_hood', 'eyebrow', 'paired_mullion', 'double_hung'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_ital_paired_arched_mullion',
        params: {},
      },
      bounds: { width: 1.05, height: 2.05, depth: 0.42 },
      embedDepth: 0.22,
      protrusionDepth: 0.2,
      cutout: { width: 0.96, height: 1.98, offsetY: 0.02 },
      sockets: [],
      defaultColor: [0.88, 0.85, 0.79],
      roughness: 0.73,
      metalness: 0.02,
    },
    generate: () => buildItalPairedArchedMullionWindow(),
  },
  {
    manifest: {
      id: 'win_ital_corbeled_flat_entablature',
      name: '1880s Italianate Corbeled Classical Flat Entablature Hood Window',
      category: 'window',
      tags: ['historical', 'italianate', 'hood_only', 'pedimented', 'eared', 'entablature', 'double_hung', 'corbel'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_ital_corbeled_flat_entablature',
        params: {},
      },
      bounds: { width: 1.05, height: 2.05, depth: 0.44 },
      embedDepth: 0.22,
      protrusionDepth: 0.22,
      cutout: { width: 0.96, height: 1.98, offsetY: 0.02 },
      sockets: [],
      defaultColor: [0.87, 0.84, 0.78],
      roughness: 0.72,
      metalness: 0.02,
    },
    generate: () => buildItalCorbeledFlatEntablatureWindow(),
  },
  {
    manifest: {
      id: 'win_ital_ogee_crown_hood',
      name: '1880s Cincinnati Italianate Ogee Bell-Curve Crown Hood Window',
      category: 'window',
      tags: ['historical', 'italianate', 'hood_only', 'eyebrow', 'curved_hood', 'ogee', 'double_hung', 'ornate'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_ital_ogee_crown_hood',
        params: {},
      },
      bounds: { width: 1.05, height: 2.05, depth: 0.44 },
      embedDepth: 0.22,
      protrusionDepth: 0.22,
      cutout: { width: 0.96, height: 1.98, offsetY: 0.02 },
      sockets: [],
      defaultColor: [0.89, 0.86, 0.8],
      roughness: 0.72,
      metalness: 0.02,
    },
    generate: () => buildItalOgeeCrownHoodWindow(),
  },
  {
    manifest: {
      id: 'win_ital_top_arched_eyebrow_short',
      name: '1880s Italianate Top-Story Segmental Eyebrow Hood Window',
      category: 'window',
      tags: ['historical', 'italianate', 'top_story', 'hood_only', 'eyebrow', 'segmental'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_ital_top_arched_eyebrow_short',
        params: {},
      },
      bounds: { width: 1.05, height: 1.55, depth: 0.38 },
      embedDepth: 0.21,
      protrusionDepth: 0.17,
      cutout: { width: 0.96, height: 1.48, offsetY: 0.02 },
      sockets: [],
      defaultColor: [0.87, 0.84, 0.78],
      roughness: 0.74,
      metalness: 0.02,
    },
    generate: () => buildItalTopArchedEyebrowShortWindow(),
  },
];
