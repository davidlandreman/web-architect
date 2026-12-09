import {
  MeshBuilder,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../historicalParts.js';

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

/** Add a horizontal cylinder/frustum aligned with the Z axis from `z0` to `z1`. */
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
 * Add an oriented solid box rotated around +Y by `yawRad` (right-handed: +X rotates toward -Z).
 * Local frame: ex = (cos, 0, -sin), ey = (0, 1, 0), ez = (sin, 0, cos).
 */
function addOrientedBox(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  yawRad: number
): void {
  if (w < 1e-5 || h < 1e-5 || d < 1e-5) return;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;
  const co = Math.cos(yawRad);
  const si = Math.sin(yawRad);

  const pt = (lx: number, ly: number, lz: number): Vec3 => [
    cx + lx * co + lz * si,
    cy + ly,
    cz - lx * si + lz * co,
  ];

  // +Z front
  b.addQuad(pt(-hw, -hh, hd), pt(hw, -hh, hd), pt(hw, hh, hd), pt(-hw, hh, hd));
  // -Z back
  b.addQuad(pt(hw, -hh, -hd), pt(-hw, -hh, -hd), pt(-hw, hh, -hd), pt(hw, hh, -hd));
  // +X right
  b.addQuad(pt(hw, -hh, hd), pt(hw, -hh, -hd), pt(hw, hh, -hd), pt(hw, hh, hd));
  // -X left
  b.addQuad(pt(-hw, -hh, -hd), pt(-hw, -hh, hd), pt(-hw, hh, hd), pt(-hw, hh, -hd));
  // +Y top
  b.addQuad(pt(-hw, hh, hd), pt(hw, hh, hd), pt(hw, hh, -hd), pt(-hw, hh, -hd));
  // -Y bottom
  b.addQuad(pt(-hw, -hh, -hd), pt(hw, -hh, -hd), pt(hw, -hh, hd), pt(-hw, -hh, hd));
}

/**
 * Sweep a closed 2D `[y, outwardOffset]` profile along an open XZ polyline (left-to-right facing +Z)
 * with exact mitered corners and watertight end caps.
 */
function addMiteredProfilePolylineXZ(
  b: MeshBuilder,
  pathXZ: readonly Vec2[],
  profileYOut: readonly Vec2[],
  capEnds = true
): void {
  if (pathXZ.length < 2 || profileYOut.length < 3) return;
  const pts: Vec2[] =
    signedArea2D(profileYOut) < 0 ? [...profileYOut] : [...profileYOut].reverse();

  const m = pathXZ.length;
  const segNorms: Vec2[] = [];
  for (let i = 0; i < m - 1; i++) {
    const dx = pathXZ[i + 1][0] - pathXZ[i][0];
    const dz = pathXZ[i + 1][1] - pathXZ[i][1];
    const len = Math.hypot(dx, dz) || 1;
    // Right-handed outward normal for left-to-right path facing +Z: (-dz, dx) / len
    segNorms.push([-dz / len, dx / len]);
  }

  const miterVecs: Vec2[] = [];
  miterVecs.push(segNorms[0]);
  for (let i = 1; i < m - 1; i++) {
    const n0 = segNorms[i - 1];
    const n1 = segNorms[i];
    const bx = n0[0] + n1[0];
    const bz = n0[1] + n1[1];
    const blen = Math.hypot(bx, bz);
    if (blen < 1e-6) {
      miterVecs.push(n1);
    } else {
      const ux = bx / blen;
      const uz = bz / blen;
      const dot = Math.max(0.35, ux * n0[0] + uz * n0[1]);
      miterVecs.push([ux / dot, uz / dot]);
    }
  }
  miterVecs.push(segNorms[m - 2]);

  const nP = pts.length;
  for (let s = 0; s < m - 1; s++) {
    const a = pathXZ[s];
    const c = pathXZ[s + 1];
    const ma = miterVecs[s];
    const mc = miterVecs[s + 1];
    for (let i = 0; i < nP; i++) {
      const [y0, d0] = pts[i];
      const [y1, d1] = pts[(i + 1) % nP];
      if (Math.hypot(y1 - y0, d1 - d0) < 1e-6) continue;
      b.addQuad(
        [a[0] + ma[0] * d0, y0, a[1] + ma[1] * d0],
        [c[0] + mc[0] * d0, y0, c[1] + mc[1] * d0],
        [c[0] + mc[0] * d1, y1, c[1] + mc[1] * d1],
        [a[0] + ma[0] * d1, y1, a[1] + ma[1] * d1]
      );
    }
  }

  if (capEnds) {
    const ptsDY: Vec2[] = pts.map(([y, d]) => [d, y]);
    const tris = triangulateSimple2D(ptsDY);
    const pStart = pathXZ[0];
    const mStart = miterVecs[0];
    const pEnd = pathXZ[m - 1];
    const mEnd = miterVecs[m - 1];
    for (const [i0, i1, i2] of tris) {
      const [y0, d0] = pts[i0];
      const [y1, d1] = pts[i1];
      const [y2, d2] = pts[i2];
      // End cap faces along +tangent
      b.addFlatTri(
        [pEnd[0] + mEnd[0] * d0, y0, pEnd[1] + mEnd[1] * d0],
        [pEnd[0] + mEnd[0] * d2, y2, pEnd[1] + mEnd[1] * d2],
        [pEnd[0] + mEnd[0] * d1, y1, pEnd[1] + mEnd[1] * d1]
      );
      // Start cap faces along -tangent
      b.addFlatTri(
        [pStart[0] + mStart[0] * d0, y0, pStart[1] + mStart[1] * d0],
        [pStart[0] + mStart[0] * d1, y1, pStart[1] + mStart[1] * d1],
        [pStart[0] + mStart[0] * d2, y2, pStart[1] + mStart[1] * d2]
      );
    }
  }
}

/** Add a semicircular or segmental arch ring (continuous watertight strip when `gapAngle === 0`). */
function addArchRingZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  rInner: number,
  rOuter: number,
  segments = 12,
  gapAngle = 0,
  startAng = 0,
  endAng = Math.PI
): void {
  const step = (endAng - startAng) / segments;
  if (gapAngle > 1e-5) {
    for (let i = 0; i < segments; i++) {
      const a0 = startAng + i * step + gapAngle * 0.5;
      const a1 = startAng + (i + 1) * step - gapAngle * 0.5;
      if (a1 <= a0 + 1e-5) continue;
      const poly: Vec2[] = [
        [cx + Math.cos(a0) * rInner, cy + Math.sin(a0) * rInner],
        [cx + Math.cos(a0) * rOuter, cy + Math.sin(a0) * rOuter],
        [cx + Math.cos(a1) * rOuter, cy + Math.sin(a1) * rOuter],
        [cx + Math.cos(a1) * rInner, cy + Math.sin(a1) * rInner],
      ];
      addExtrudedProfileZ(b, z0, z1, poly, true);
    }
    return;
  }

  const isClosed = Math.abs(endAng - startAng - Math.PI * 2) < 1e-4;
  for (let i = 0; i < segments; i++) {
    const a0 = startAng + i * step;
    const a1 = startAng + (i + 1) * step;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    const i0x = cx + c0 * rInner, i0y = cy + s0 * rInner;
    const o0x = cx + c0 * rOuter, o0y = cy + s0 * rOuter;
    const i1x = cx + c1 * rInner, i1y = cy + s1 * rInner;
    const o1x = cx + c1 * rOuter, o1y = cy + s1 * rOuter;

    // Front (+Z) & Back (-Z)
    b.addQuad([i0x, i0y, z1], [o0x, o0y, z1], [o1x, o1y, z1], [i1x, i1y, z1]);
    b.addQuad([o0x, o0y, z0], [i0x, i0y, z0], [i1x, i1y, z0], [o1x, o1y, z0]);
    // Outer radial face (+radial) & Inner radial face (-radial)
    b.addQuad([o0x, o0y, z0], [o1x, o1y, z0], [o1x, o1y, z1], [o0x, o0y, z1]);
    b.addQuad([i1x, i1y, z0], [i0x, i0y, z0], [i0x, i0y, z1], [i1x, i1y, z1]);
  }
  if (!isClosed) {
    const cS = Math.cos(startAng), sS = Math.sin(startAng);
    const cE = Math.cos(endAng), sE = Math.sin(endAng);
    b.addQuad(
      [cx + cS * rInner, cy + sS * rInner, z0],
      [cx + cS * rOuter, cy + sS * rOuter, z0],
      [cx + cS * rOuter, cy + sS * rOuter, z1],
      [cx + cS * rInner, cy + sS * rInner, z1]
    );
    b.addQuad(
      [cx + cE * rOuter, cy + sE * rOuter, z0],
      [cx + cE * rInner, cy + sE * rInner, z0],
      [cx + cE * rInner, cy + sE * rInner, z1],
      [cx + cE * rOuter, cy + sE * rOuter, z1]
    );
  }
}

/** Add a classical fluted pilaster with plinth, fluted shaft, and stepped capital. */
function addClassicalPilaster(
  b: MeshBuilder,
  cx: number,
  y0: number,
  y1: number,
  zBack: number,
  zFront: number,
  width: number,
  flutes = 3,
  opts: {
    plinthH?: number;
    capH?: number;
    plinthProj?: number;
    capProj?: number;
    volutes?: boolean;
  } = {}
): void {
  const totalH = y1 - y0;
  const plinthH = opts.plinthH ?? Math.min(0.46, totalH * 0.16);
  const capH = opts.capH ?? Math.min(0.24, totalH * 0.09);
  const plinthProj = opts.plinthProj ?? 0.032;
  const capProj = opts.capProj ?? 0.048;
  const depth = zFront - zBack;

  // Plinth base
  const pBaseH = plinthH * 0.72;
  const pCapH = plinthH * 0.28;
  b.addBeveledBox(
    cx,
    y0 + pBaseH * 0.5,
    (zBack + zFront + plinthProj) * 0.5,
    width + plinthProj * 0.85,
    pBaseH,
    depth + plinthProj,
    0.007
  );
  b.addBox(
    cx - (width + plinthProj * 0.45) * 0.5,
    y0 + pBaseH,
    zBack,
    cx + (width + plinthProj * 0.45) * 0.5,
    y0 + pBaseH + pCapH,
    zFront + plinthProj * 0.55
  );

  // Fluted shaft
  const shaftY0 = y0 + plinthH;
  const shaftY1 = y1 - capH;
  const fluteDepth = Math.min(0.018, depth * 0.2);
  b.addBox(cx - width * 0.5, shaftY0, zBack, cx + width * 0.5, shaftY1, zFront - fluteDepth);

  if (flutes > 0) {
    const reedCount = flutes + 1;
    const usableW = width * 0.94;
    const reedW = usableW / (reedCount * 2.15);
    const pitch = (usableW - reedW) / Math.max(1, reedCount - 1);
    const startX = cx - usableW * 0.5 + reedW * 0.5;
    for (let i = 0; i < reedCount; i++) {
      const rx = startX + i * pitch;
      b.addBox(rx - reedW * 0.5, shaftY0 + 0.015, zFront - fluteDepth, rx + reedW * 0.5, shaftY1 - 0.015, zFront);
    }
    b.addBox(cx - width * 0.5, shaftY0, zFront - fluteDepth, cx + width * 0.5, shaftY0 + 0.024, zFront + 0.004);
    b.addBox(cx - width * 0.5, shaftY1 - 0.024, zFront - fluteDepth, cx + width * 0.5, shaftY1, zFront + 0.004);
  } else {
    b.addBox(cx - width * 0.5, shaftY0, zFront - fluteDepth, cx + width * 0.5, shaftY1, zFront);
  }

  // Capital tiers
  const c0 = capH * 0.22;
  const c1 = capH * 0.42;
  const c2 = capH * 0.36;
  b.addBox(
    cx - (width + capProj * 0.45) * 0.5,
    shaftY1,
    zBack,
    cx + (width + capProj * 0.45) * 0.5,
    shaftY1 + c0,
    zFront + capProj * 0.38
  );
  b.addBeveledBox(
    cx,
    shaftY1 + c0 + c1 * 0.5,
    (zBack + zFront + capProj * 0.72) * 0.5,
    width + capProj * 0.85,
    c1,
    depth + capProj * 0.72,
    0.007
  );
  b.addBeveledBox(
    cx,
    y1 - c2 * 0.5,
    (zBack + zFront + capProj) * 0.5,
    width + capProj * 1.25,
    c2,
    depth + capProj,
    0.007
  );

  if (opts.volutes) {
    const volY = shaftY1 + c0 + c1 * 0.55;
    const volR = Math.min(c1 * 0.48, width * 0.17);
    addHorizontalCylinderZ(b, cx - width * 0.42, volY, zFront - 0.01, zFront + capProj * 0.85, volR, volR, 6, true);
    addHorizontalCylinderZ(b, cx + width * 0.42, volY, zFront - 0.01, zFront + capProj * 0.85, volR, volR, 6, true);
  }
}

/** Add a decorative circular cast-iron ring lying in XY plane (polygonal segmented hoop). */
function addRingXY(
  b: MeshBuilder,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  rInner: number,
  rOuter: number,
  segs = 10
): void {
  addArchRingZ(b, cx, cy, z0, z1, rInner, rOuter, segs, 0, 0, Math.PI * 2);
}

// ============================================================================
// 1. Victorian 3-Faceted Bow Shopfront Bay (`sf_hist_victorian_bow`)
// ============================================================================

function generateVictorianBowStorefront(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 2.85 (x: -1.425..+1.425), height = 3.20 (y: 0..3.20), z: -0.25..+0.53

  const hw = 1.425;
  // Wall anchor casing pilasters at left & right edges
  for (const side of [-1, 1]) {
    const px = side * 1.335;
    b.addBox(px - 0.075, 0.0, -0.25, px + 0.075, 2.94, 0.075);
    // Molded pilaster trim strip & base block
    b.addBeveledBox(px, 0.34, 0.068, 0.145, 0.68, 0.056, 0.007);
    b.addBeveledBox(px, 2.74, 0.088, 0.155, 0.24, 0.095, 0.007);
    // Carved console scroll bracket beneath cornice return
    const corbelProfile: Vec2[] = [
      [2.54, 0.04],
      [2.54, 0.11],
      [2.64, 0.125],
      [2.72, 0.165],
      [2.82, 0.185],
      [2.88, 0.185],
      [2.88, 0.04],
    ];
    addExtrudedProfileX(b, px - 0.042, px + 0.042, corbelProfile, true);
  }

  // Deep masonry jamb backing box top & bottom inside wall opening
  b.addBox(-1.26, 0.0, -0.25, 1.26, 0.66, 0.03);
  b.addBox(-1.26, 2.86, -0.25, 1.26, 3.16, 0.04);

  // 3-Faceted Bow Polyline in XZ (base wall line of the bay glass/stallriser)
  const bowPath: Vec2[] = [
    [-1.26, 0.03],
    [-0.78, 0.38],
    [0.78, 0.38],
    [1.26, 0.03],
  ];

  // Solid polygonal floor/stallriser deck & ceiling soffit closing the projecting bay
  const bowDeckPoly: Vec2[] = [
    [-1.26, 0.03],
    [-0.78, 0.38],
    [0.78, 0.38],
    [1.26, 0.03],
    [1.26, -0.24],
    [-1.26, -0.24],
  ];
  b.addPolygonSlab(bowDeckPoly, 0.0, 0.64, [], true, true);
  b.addPolygonSlab(bowDeckPoly, 2.84, 3.04, [], true, true);

  // Mitered Base Plinth Molding wrapping all 3 facets (y: 0.0..0.15)
  const baseProfile: Vec2[] = [
    [0.0, -0.01],
    [0.0, 0.052],
    [0.095, 0.052],
    [0.115, 0.036],
    [0.142, 0.022],
    [0.148, -0.01],
  ];
  addMiteredProfilePolylineXZ(b, bowPath, baseProfile, true);

  // Mitered Display Sill Ledge wrapping all 3 facets (y: 0.60..0.70)
  const sillProfile: Vec2[] = [
    [0.60, -0.01],
    [0.60, 0.035],
    [0.625, 0.068],
    [0.675, 0.072],
    [0.695, 0.056],
    [0.70, -0.01],
  ];
  addMiteredProfilePolylineXZ(b, bowPath, sillProfile, true);

  // Helper to build raised wood stallriser panels & vertical muntin bars along each of the 3 facets
  const buildFacet = (p0: Vec2, p1: Vec2, panelCount: number, glassCols: number): void => {
    const dx = p1[0] - p0[0];
    const dz = p1[1] - p0[1];
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(-dz, dx); // matches addOrientedBox: ex = (cos, 0, -sin)
    const nx = -dz / len;
    const nz = dx / len;
    const mx = (p0[0] + p1[0]) * 0.5;
    const mz = (p0[1] + p1[1]) * 0.5;

    // Stallriser raised wood coffer panels (y: 0.16..0.58)
    const pSpan = (len - 0.10) / panelCount;
    for (let i = 0; i < panelCount; i++) {
      const t = (i + 0.5) / panelCount;
      const fx = p0[0] + dx * (0.05 / len + t * ((len - 0.10) / len));
      const fz = p0[1] + dz * (0.05 / len + t * ((len - 0.10) / len));
      const pw = pSpan - 0.045;
      // Outer recessed molding frame
      addOrientedBox(b, fx + nx * 0.012, 0.37, fz + nz * 0.012, pw, 0.38, 0.024, yaw);
      // Raised inner fielded wood panel
      addOrientedBox(b, fx + nx * 0.026, 0.37, fz + nz * 0.026, pw - 0.065, 0.28, 0.020, yaw);
      // Innermost proud diamond/bevel tablet
      addOrientedBox(b, fx + nx * 0.036, 0.37, fz + nz * 0.036, pw - 0.14, 0.17, 0.012, yaw);
    }

    // Horizontal glazing bottom rail, upper transom bar, and head rail
    addOrientedBox(b, mx - nx * 0.02, 0.725, mz - nz * 0.02, len - 0.04, 0.05, 0.06, yaw);
    addOrientedBox(b, mx - nx * 0.01, 2.34, mz - nz * 0.01, len - 0.02, 0.075, 0.085, yaw);
    addOrientedBox(b, mx + nx * 0.028, 2.34, mz + nz * 0.028, len - 0.02, 0.044, 0.032, yaw);
    addOrientedBox(b, mx - nx * 0.02, 2.815, mz - nz * 0.02, len - 0.04, 0.05, 0.06, yaw);

    // Slender vertical muntin bars across lower showcase & upper transom
    for (let c = 1; c < glassCols; c++) {
      const t = c / glassCols;
      const gx = p0[0] + dx * t;
      const gz = p0[1] + dz * t;
      // Lower slender muntin with proud exterior putty nose
      addOrientedBox(b, gx - nx * 0.02, 1.53, gz - nz * 0.02, 0.026, 1.56, 0.048, yaw);
      addOrientedBox(b, gx + nx * 0.008, 1.53, gz + nz * 0.008, 0.014, 1.56, 0.018, yaw);
      // Upper transom vertical bar
      addOrientedBox(b, gx - nx * 0.018, 2.58, gz - nz * 0.018, 0.022, 0.44, 0.038, yaw);
    }
    // Delicate mid-transom horizontal glazing bar
    addOrientedBox(b, mx - nx * 0.018, 2.58, mz - nz * 0.018, len - 0.06, 0.018, 0.032, yaw);

    // Crisp dentil frieze blocks tucked underneath cornice hood along this facet (y: 2.91..2.98)
    const dentCount = Math.max(4, Math.round(len * 7.2));
    for (let d = 0; d < dentCount; d++) {
      const t = (d + 0.5) / dentCount;
      const dxPos = p0[0] + dx * t + nx * 0.062;
      const dzPos = p0[1] + dz * t + nz * 0.062;
      addOrientedBox(b, dxPos, 2.945, dzPos, 0.042, 0.064, 0.054, yaw);
    }
  };

  buildFacet(bowPath[0], bowPath[1], 1, 2);
  buildFacet(bowPath[1], bowPath[2], 3, 4);
  buildFacet(bowPath[2], bowPath[3], 1, 2);

  // Turned Corner Colonnette Mullions at the two bow vertices (x: ±0.78, z: 0.38)
  for (const side of [-1, 1]) {
    const cx = side * 0.78;
    const cz = 0.38;
    // Lower stallriser corner pilaster bead
    b.addCylinder(cx, cz, 0.02, 0.68, 0.046, 0.046, 8);
    // Main slender turned shaft (y: 0.68..2.84)
    b.addLathe(
      cx,
      cz,
      [
        [0.048, 0.68],
        [0.036, 0.73],
        [0.046, 0.77],
        [0.032, 0.82],
        [0.032, 2.28],
        [0.048, 2.34],
        [0.032, 2.40],
        [0.032, 2.74],
        [0.050, 2.80],
        [0.056, 2.85],
      ],
      10,
      true
    );
  }

  // Deeply Projecting Mitered Molded Cornice Hood wrapping all 3 bow facets (y: 2.84..3.20)
  // Max outward offset = 0.145 => front zMax = 0.38 + 0.145 = 0.525 <= 0.53!
  const corniceProfile: Vec2[] = [
    [2.84, -0.02],
    [2.84, 0.036],
    [2.88, 0.055],
    [2.98, 0.055], // dentil frieze backing
    [3.01, 0.105], // soffit overhang
    [3.065, 0.138], // projecting corona
    [3.135, 0.145], // top cyma lip
    [3.185, 0.125], // sloped hood wash
    [3.20, -0.02],
  ];
  addMiteredProfilePolylineXZ(b, bowPath, corniceProfile, true);

  // Top roof hood cap closing back to the exterior wall plane (y: 3.14..3.20)
  const roofCapPoly: Vec2[] = [
    [-hw + 0.01, 0.02],
    [-0.84, 0.495],
    [0.84, 0.495],
    [hw - 0.01, 0.02],
    [hw - 0.01, -0.24],
    [-hw + 0.01, -0.24],
  ];
  b.addPolygonSlab(roofCapPoly, 3.12, 3.195, [], true, true);

  return b.build();
}

// ============================================================================
// 2. Chicago School Wide Commercial Showcase (`sf_hist_chicago_wide`)
// ============================================================================

function generateChicagoWideStorefront(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 3.00 (x: -1.50..+1.50), height = 3.25 (y: 0..3.25), z: -0.28..+0.18

  const hw = 1.5;
  const pierW = 0.20;
  const pierCX = hw - pierW * 0.5 - 0.02; // ±1.38
  const innerHW = pierCX - pierW * 0.5; // 1.28

  // 1. Clean Chicago School Dark-Bronze Structural Piers with Chamfered Channels
  for (const side of [-1, 1]) {
    const cx = side * pierCX;
    // Main structural pier casing
    b.addBox(cx - pierW * 0.5, 0.0, -0.28, cx + pierW * 0.5, 3.08, 0.105);
    // Low granite base plinth collar
    b.addBeveledBox(cx, 0.24, -0.065, pierW + 0.036, 0.48, 0.42, 0.007);
    // Recessed vertical bronze channel strips (3 proud linear ribs)
    for (const dx of [-0.065, 0.0, 0.065]) {
      b.addBox(cx + dx - 0.016, 0.50, 0.10, cx + dx + 0.016, 2.94, 0.128);
    }
    // Sullivan-inspired banded geometric capital collar
    b.addBeveledBox(cx, 2.99, 0.035, pierW + 0.032, 0.12, 0.22, 0.006);
    b.addBox(cx - pierW * 0.44, 2.94, 0.125, cx + pierW * 0.44, 2.97, 0.146);
  }

  // 2. Low Granite Bulkhead with Bronze Vent Grille & Extruded Sill (y: 0.0..0.52)
  b.addBeveledBox(0, 0.06, -0.10, innerHW * 2, 0.12, 0.36, 0.008);
  b.addBox(-innerHW, 0.12, -0.28, innerHW, 0.46, 0.035);
  // 3 recessed granite bulkhead slab faces with crisp bronze divider strips
  for (const bx of [-0.84, 0.0, 0.84]) {
    b.addBeveledBox(bx, 0.29, 0.044, 0.76, 0.28, 0.022, 0.008);
  }
  // Center bronze ventilation louver grille inset in center bulkhead
  for (let i = 0; i < 4; i++) {
    const ly = 0.225 + i * 0.042;
    b.addBox(-0.26, ly, 0.048, 0.26, ly + 0.016, 0.066);
  }
  b.addBox(-0.28, 0.20, 0.046, -0.255, 0.385, 0.066);
  b.addBox(0.255, 0.20, 0.046, 0.28, 0.385, 0.066);

  // Crisp Bronze Display Sill Extrusion (y: 0.45..0.53)
  const sillProfile: Vec2[] = [
    [0.45, -0.27],
    [0.45, 0.07],
    [0.475, 0.098],
    [0.51, 0.104],
    [0.528, 0.088],
    [0.53, -0.27],
  ];
  addExtrudedProfileX(b, -innerHW - 0.01, innerHW + 0.01, sillProfile, true);

  // 3. Expansive Lower Chicago Showcase Bay (y: 0.53..2.28)
  // Classic Chicago tripartite proportion: wide central showcase + narrower side bays
  const dispY0 = 0.53;
  const dispY1 = 2.28;
  const dispH = dispY1 - dispY0;
  const dispCY = (dispY0 + dispY1) * 0.5;
  const glZ = -0.095;

  // Perimeter bronze glazing channel
  b.addBox(-innerHW, dispY0, glZ - 0.055, innerHW, dispY0 + 0.036, glZ + 0.048);
  b.addBox(-innerHW, dispY1 - 0.036, glZ - 0.055, innerHW, dispY1, glZ + 0.048);
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? innerHW - 0.036 : -innerHW;
    const x1 = side > 0 ? innerHW : -innerHW + 0.036;
    b.addBox(x0, dispY0, glZ - 0.055, x1, dispY1, glZ + 0.048);
  }
  // Slender crisp Chicago bronze mullions at ±0.74 (creating 1.48m central plate bay + two 0.54m side bays)
  for (const mx of [-0.74, 0.74]) {
    b.addBox(mx - 0.022, dispY0, glZ - 0.055, mx + 0.022, dispY1, glZ + 0.052);
    // Crisp projecting triangular/chamfered bronze fin bead
    b.addBeveledBox(mx, dispCY, glZ + 0.062, 0.024, dispH - 0.04, 0.026, 0.005);
    // Base & top bronze shoes
    b.addBeveledBox(mx, dispY0 + 0.055, glZ + 0.01, 0.068, 0.075, 0.125, 0.006);
    b.addBeveledBox(mx, dispY1 - 0.055, glZ + 0.01, 0.068, 0.075, 0.125, 0.006);
  }

  // 4. Bold Projecting Chicago Transom Beam (y: 2.28..2.46)
  const transomProfile: Vec2[] = [
    [2.28, -0.28],
    [2.28, 0.085],
    [2.31, 0.115],
    [2.345, 0.115],
    [2.365, 0.152],
    [2.425, 0.158],
    [2.45, 0.135],
    [2.46, -0.28],
  ];
  addExtrudedProfileX(b, -hw + 0.01, hw - 0.01, transomProfile, true);

  // Subtle decorative bronze rivet bosses along the transom fascia
  for (let i = 0; i < 9; i++) {
    const rx = -1.16 + (i / 8) * 2.32;
    addHorizontalCylinderZ(b, rx, 2.395, 0.152, 0.170, 0.014, 0.010, 6);
  }

  // 5. Dense Luxfer Prism-Glass Gridded Upper Transom Band (y: 2.46..3.04)
  const trY0 = 2.46;
  const trY1 = 3.04;
  const trZ = -0.07;

  // Perimeter prism frame
  b.addBox(-innerHW, trY0, trZ - 0.04, innerHW, trY0 + 0.036, trZ + 0.045);
  b.addBox(-innerHW, trY1 - 0.036, trZ - 0.04, innerHW, trY1, trZ + 0.045);
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? innerHW - 0.036 : -innerHW;
    const x1 = side > 0 ? innerHW : -innerHW + 0.036;
    b.addBox(x0, trY0, trZ - 0.04, x1, trY1, trZ + 0.045);
  }

  // Major structural transom vertical bars aligned with lower mullions
  for (const mx of [-0.74, 0.74]) {
    b.addBox(mx - 0.020, trY0, trZ - 0.038, mx + 0.020, trY1, trZ + 0.048);
  }

  // Dense prism-glass lattice: 11 vertical muntin bars x 2 horizontal muntin bars
  const cols = 12;
  for (let i = 1; i < cols; i++) {
    const x = -innerHW + (i / cols) * (innerHW * 2);
    if (Math.abs(Math.abs(x) - 0.74) < 0.06) continue;
    b.addBox(x - 0.008, trY0 + 0.03, trZ - 0.014, x + 0.008, trY1 - 0.03, trZ + 0.022);
  }
  for (const frac of [1 / 3, 2 / 3]) {
    const y = trY0 + frac * (trY1 - trY0);
    b.addBox(-innerHW + 0.03, y - 0.008, trZ - 0.014, innerHW - 0.03, y + 0.008, trZ + 0.022);
  }
  // Tiny diamond/square bronze prism-frame clasps at major grid crossings
  for (const x of [-0.74, 0.0, 0.74]) {
    for (const frac of [1 / 3, 2 / 3]) {
      const y = trY0 + frac * (trY1 - trY0);
      b.addBeveledBox(x, y, trZ + 0.024, 0.038, 0.038, 0.020, 0.004);
    }
  }

  // 6. Clean Stepped Chicago School Crown Lintel Cornice (y: 3.04..3.25)
  const crownProfile: Vec2[] = [
    [3.04, -0.28],
    [3.04, 0.105],
    [3.08, 0.132],
    [3.13, 0.132],
    [3.155, 0.172],
    [3.225, 0.178],
    [3.245, 0.162],
    [3.25, -0.28],
  ];
  addExtrudedProfileX(b, -hw, hw, crownProfile, true);

  return b.build();
}

// ============================================================================
// 3. SoHo Cast-Iron Corinthian Arcade Storefront (`sf_hist_cast_iron_arcade`)
// ============================================================================

function generateCastIronArcadeStorefront(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 2.90 (x: -1.45..+1.45), height = 3.25 (y: 0..3.25), z: -0.28..+0.22

  const hw = 1.45;
  const colOuterX = 1.24;
  const colZ = 0.065;

  // Helper: Corinthian Cast-Iron Column with bolted plinth base, fluted shaft & Corinthian capital
  const addCorinthianColumn = (cx: number, rShaft: number, plinthW: number): void => {
    // Tall square bolted cast-iron base plinth (y: 0..0.52)
    b.addBox(cx - (plinthW + 0.04) * 0.5, 0.0, -0.22, cx + (plinthW + 0.04) * 0.5, 0.11, colZ + 0.125);
    b.addBox(cx - plinthW * 0.5, 0.11, -0.22, cx + plinthW * 0.5, 0.48, colZ + 0.105);
    b.addBox(cx - (plinthW + 0.03) * 0.5, 0.48, -0.22, cx + (plinthW + 0.03) * 0.5, 0.525, colZ + 0.120);
    // Raised bolted plate & 4 corner hex bolt heads on front of plinth
    b.addBox(cx - plinthW * 0.34, 0.16, colZ + 0.105, cx + plinthW * 0.34, 0.43, colZ + 0.122);
    for (const bx of [-1, 1]) {
      for (const by of [-1, 1]) {
        const hx = cx + bx * plinthW * 0.24;
        const hy = 0.295 + by * 0.095;
        b.addBox(hx - 0.013, hy - 0.013, colZ + 0.122, hx + 0.013, hy + 0.013, colZ + 0.138);
      }
    }

    // Attic torus/scotia base molding (y: 0.52..0.64)
    b.addLathe(
      cx,
      colZ,
      [
        [rShaft * 1.38, 0.525],
        [rShaft * 1.42, 0.56],
        [rShaft * 1.16, 0.595],
        [rShaft * 1.02, 0.64],
      ],
      8,
      false
    );

    // Fluted column shaft (core + 6 crisp vertical cast-iron arris ribs, y: 0.64..2.06)
    b.addCylinder(cx, colZ, 0.64, 2.06, rShaft * 0.92, rShaft * 0.85, 8, false, false);
    const ribCount = 6;
    for (let i = 0; i < ribCount; i++) {
      const ang = (i / ribCount) * Math.PI * 2;
      const rx = cx + Math.cos(ang) * rShaft * 0.90;
      const rz = colZ + Math.sin(ang) * rShaft * 0.90;
      b.addCylinder(rx, rz, 0.66, 2.04, rShaft * 0.15, rShaft * 0.13, 4, false, false);
    }

    // Corinthian Capital (y: 2.06..2.36): astragal, flaring acanthus bell, corner volutes, abacus
    b.addLathe(
      cx,
      colZ,
      [
        [rShaft * 0.86, 2.06],
        [rShaft * 1.08, 2.095],
        [rShaft * 0.92, 2.13],
        [rShaft * 1.24, 2.27],
        [rShaft * 1.06, 2.31],
      ],
      8,
      false
    );
    // 2 sculpted front corner acanthus/volute lugs
    for (const sx of [-1, 1]) {
      const vx = cx + sx * rShaft * 0.92;
      const vz = colZ + rShaft * 0.82;
      b.addBox(vx - rShaft * 0.28, 2.22, vz - rShaft * 0.26, vx + rShaft * 0.28, 2.31, vz + rShaft * 0.26);
    }
    // Molded square abacus cap slab
    const abHalf = rShaft * 1.35;
    b.addBox(cx - abHalf, 2.315, colZ - abHalf, cx + abHalf, 2.375, colZ + abHalf);
  };

  // Twin outer Corinthian columns + slender central arcade Corinthian column
  addCorinthianColumn(-colOuterX, 0.095, 0.27);
  addCorinthianColumn(colOuterX, 0.095, 0.27);
  addCorinthianColumn(0.0, 0.078, 0.22);

  // Outer wall-return masonry backing jambs
  for (const side of [-1, 1]) {
    b.addBox(side > 0 ? colOuterX + 0.06 : -hw, 0.0, -0.28, side > 0 ? hw : -colOuterX - 0.06, 3.04, 0.04);
  }

  // Low Cast-Iron Paneled Bulkheads inside the twin bays (y: 0..0.52)
  for (const baySide of [-1, 1]) {
    const bx = baySide * 0.62;
    b.addBox(bx - 0.52, 0.0, -0.26, bx + 0.52, 0.50, -0.02);
    b.addBox(bx - 0.42, 0.12, -0.02, bx + 0.42, 0.42, 0.008);
    b.addBox(bx - 0.33, 0.18, 0.008, bx + 0.33, 0.36, 0.024);
    // Display sill ledge
    b.addBox(bx - 0.51, 0.495, -0.18, bx + 0.51, 0.548, 0.06);
  }

  // Twin Semicircular Cast-Iron Archivolts (springing at y = 2.37, centers x = ±0.62)
  const springY = 2.37;
  const archRIn = 0.48;
  const archRMid = 0.55;
  const archROut = 0.61;
  for (const baySide of [-1, 1]) {
    const acx = baySide * 0.62;
    // Deep recessed iron arch liner + inner molded archivolt ring
    addArchRingZ(b, acx, springY, -0.26, 0.135, archRIn, archRMid, 8);
    // Proud outer stepped cast-iron archivolt ring
    addArchRingZ(b, acx, springY, 0.05, 0.175, archRMid - 0.01, archROut, 8);
    // Cast-iron crown keystone clasp at top of each arch
    const ksProfile: Vec2[] = [
      [acx - 0.055, springY + archRIn - 0.01],
      [acx + 0.055, springY + archRIn - 0.01],
      [acx + 0.078, springY + archROut + 0.03],
      [acx - 0.078, springY + archROut + 0.03],
    ];
    addExtrudedProfileZ(b, 0.04, 0.202, ksProfile, true);

    // Recessed showcase glazing frame & radial fanlight spokes inside each arched bay
    b.addBox(acx - 0.49, 0.54, -0.14, acx - 0.45, springY, -0.06);
    b.addBox(acx + 0.45, 0.54, -0.14, acx + 0.49, springY, -0.06);
    // Mid vertical showcase mullion & horizontal transom bar at springing line
    b.addBox(acx - 0.018, 0.54, -0.14, acx + 0.018, springY, -0.06);
    b.addBox(acx - 0.49, springY - 0.032, -0.14, acx + 0.49, springY + 0.028, -0.05);
    // Half-hub + 3 radial fanlight glazing spokes
    addHorizontalCylinderZ(b, acx, springY + 0.01, -0.12, -0.05, 0.055, 0.055, 6);
    for (let k = 1; k <= 3; k++) {
      const a = (k / 4) * Math.PI;
      addStrut(
        b,
        [acx + Math.cos(a) * 0.04, springY + Math.sin(a) * 0.04, -0.09],
        [acx + Math.cos(a) * archRIn, springY + Math.sin(a) * archRIn, -0.09],
        0.011,
        4,
        false
      );
    }
  }

  // Spandrel Backing Wall & Carved Cast-Iron Spandrel Medallion Bosses (y: 2.37..3.02)
  b.addBox(-hw + 0.02, 2.37, -0.26, -1.16, 3.02, 0.05);
  b.addBox(1.16, 2.37, -0.26, hw - 0.02, 3.02, 0.05);
  b.addBox(-0.14, 2.37, -0.26, 0.14, 3.02, 0.05);
  b.addBox(-hw + 0.02, 2.94, -0.26, hw - 0.02, 3.02, 0.07);

  // Carved circular rosette medallion bosses in the center and corner spandrels
  const spandrelBosses: [number, number, number][] = [
    [0.0, 2.81, 0.088],
    [-1.23, 2.86, 0.068],
    [1.23, 2.86, 0.068],
  ];
  for (const [bx, by, br] of spandrelBosses) {
    addRingXY(b, bx, by, 0.05, 0.125, br * 0.62, br, 6);
    addHorizontalCylinderZ(b, bx, by, 0.05, 0.155, br * 0.45, br * 0.25, 6);
  }

  // Crown Cast-Iron Entablature Cornice (y: 3.02..3.25, projecting to z = 0.218)
  const crownProfile: Vec2[] = [
    [3.02, -0.28],
    [3.02, 0.095],
    [3.055, 0.125],
    [3.10, 0.125],
    [3.135, 0.185],
    [3.195, 0.216],
    [3.235, 0.205],
    [3.25, -0.28],
  ];
  addExtrudedProfileX(b, -hw, hw, crownProfile, true);

  // Modillion cornice blocks over the 3 column axes
  for (const cx of [-colOuterX, 0.0, colOuterX]) {
    b.addBox(cx - 0.075, 3.035, 0.095, cx + 0.075, 3.125, 0.195);
  }

  return b.build();
}

// ============================================================================
// 4. Neoclassical Bank Arched Window Bay (`sf_hist_bank_arched`)
// ============================================================================

function generateBankArchedStorefront(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 2.85 (x: -1.425..+1.425), height = 3.30 (y: 0..3.30), z: -0.30..+0.22

  const hw = 1.425;
  const openHW = 0.92;
  const springY = 2.02;

  // 1. Rusticated Limestone Surround Piers (6 stacked chamfered ashlar courses per side, y: 0..2.02)
  const courses = 6;
  const courseH = springY / courses;
  for (const side of [-1, 1]) {
    const pxMin = side > 0 ? openHW : -hw;
    const pxMax = side > 0 ? hw : -openHW;
    const pcx = (pxMin + pxMax) * 0.5;
    const pw = pxMax - pxMin;
    // Continuous recessed masonry backing jamb
    b.addBox(pxMin, 0.0, -0.30, pxMax, springY, 0.06);
    for (let c = 0; c < courses; c++) {
      const cy = (c + 0.5) * courseH;
      const isBase = c === 0;
      const blockProj = isBase ? 0.155 : 0.128;
      if (isBase) {
        b.addBeveledBox(pcx, cy, blockProj * 0.5, pw - 0.008, courseH - 0.018, blockProj, 0.014);
      } else {
        b.addBox(pxMin + 0.006, cy - (courseH - 0.022) * 0.5, 0.055, pxMax - 0.006, cy + (courseH - 0.022) * 0.5, blockProj);
      }
    }
    // Molded classical impost cap molding at springing line (y: 1.98..2.07), kept inside ±hw
    b.addBeveledBox(pcx - side * 0.01, 2.025, 0.075, pw - 0.01, 0.092, 0.21, 0.009);
  }

  // 2. Paneled Stone Apron Bulkhead & Projecting Window Sill (y: 0.0..0.74)
  b.addBeveledBox(0, 0.075, -0.08, openHW * 2, 0.15, 0.44, 0.010);
  b.addBox(-openHW, 0.15, -0.30, openHW, 0.65, 0.035);
  // Deep recessed coffered stone apron frame & central beveled tablet
  b.addBeveledBox(0, 0.40, 0.042, openHW * 2 - 0.16, 0.42, 0.028, 0.010);
  b.addBeveledBox(0, 0.40, 0.062, openHW * 2 - 0.34, 0.26, 0.026, 0.010);
  // Projecting stone sill with twin corbel block consoles underneath
  const sillProfile: Vec2[] = [
    [0.64, -0.30],
    [0.64, 0.085],
    [0.675, 0.135],
    [0.725, 0.142],
    [0.745, 0.122],
    [0.75, -0.30],
  ];
  addExtrudedProfileX(b, -openHW - 0.02, openHW + 0.02, sillProfile, true);
  for (const sx of [-0.66, 0.66]) {
    b.addBeveledBox(sx, 0.56, 0.082, 0.14, 0.16, 0.10, 0.009);
  }

  // 3. Monumental Rusticated Semicircular Arch & Giant Keystone (y: 2.02..3.18)
  const archRIn = openHW; // 0.92
  const archROut = 1.24;
  // Deep recessed arch intrados stone liner
  addArchRingZ(b, 0, springY, -0.30, 0.05, archRIn, archRIn + 0.09, 14);
  // 11 radially chamfered limestone voussoirs (skipping center slot #5 for the giant keystone)
  const voussoirCount = 11;
  const vStep = Math.PI / voussoirCount;
  for (let i = 0; i < voussoirCount; i++) {
    if (i === 5) continue;
    const a0 = i * vStep + 0.014;
    const a1 = (i + 1) * vStep - 0.014;
    const rExt = i % 2 === 0 ? archROut : archROut - 0.035;
    const zExt = i % 2 === 0 ? 0.155 : 0.135;
    const poly: Vec2[] = [
      [Math.cos(a0) * archRIn, springY + Math.sin(a0) * archRIn],
      [Math.cos(a0) * rExt, springY + Math.sin(a0) * rExt],
      [Math.cos(a1) * rExt, springY + Math.sin(a1) * rExt],
      [Math.cos(a1) * archRIn, springY + Math.sin(a1) * archRIn],
    ];
    addExtrudedProfileZ(b, 0.02, zExt, poly, true);
  }

  // Rusticated limestone spandrel corner blocks filling out to the surround rectangle
  for (const side of [-1, 1]) {
    const sx0 = side > 0 ? 1.05 : -hw;
    const sx1 = side > 0 ? hw : -1.05;
    b.addBox(sx0, springY + 0.02, -0.30, sx1, 3.12, 0.075);
    // Stepped upper spandrel rusticated corner block
    b.addBeveledBox(side * 1.18, 2.94, 0.055, 0.46, 0.30, 0.11, 0.010);
  }
  b.addBox(-hw, 3.06, -0.30, hw, 3.14, 0.085);

  // Giant Scrolled Beaux-Arts Trapezoidal Keystone (projecting to z = 0.218)
  const keyMain: Vec2[] = [
    [-0.145, springY + archRIn - 0.04],
    [0.145, springY + archRIn - 0.04],
    [0.215, 3.24],
    [-0.215, 3.24],
  ];
  addExtrudedProfileZ(b, 0.01, 0.192, keyMain, true);
  // Proud front carved tablet boss on keystone
  const keyFace: Vec2[] = [
    [-0.105, springY + archRIn + 0.01],
    [0.105, springY + archRIn + 0.01],
    [0.158, 3.19],
    [-0.158, 3.19],
  ];
  addExtrudedProfileZ(b, 0.185, 0.218, keyFace, true);
  // Keystone crown cap
  b.addBeveledBox(0, 3.26, 0.115, 0.48, 0.064, 0.20, 0.008);

  // Crown Limestone Cornice Band (y: 3.12..3.30)
  const crownProfile: Vec2[] = [
    [3.12, -0.30],
    [3.12, 0.115],
    [3.17, 0.155],
    [3.24, 0.195],
    [3.285, 0.182],
    [3.30, -0.30],
  ];
  addExtrudedProfileX(b, -hw, hw, crownProfile, true);

  // 4. Recessed Bronze Frame & Decorative Security Grille Bars (z = -0.14..-0.05)
  const grZ = -0.09;
  // Bronze window perimeter frame & heavy transom bar at springing line
  b.addBox(-openHW, 0.74, grZ - 0.045, openHW, 0.79, grZ + 0.035);
  b.addBox(-openHW, springY - 0.04, grZ - 0.045, openHW, springY + 0.04, grZ + 0.045);
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? openHW - 0.045 : -openHW;
    const x1 = side > 0 ? openHW : -openHW + 0.045;
    b.addBox(x0, 0.74, grZ - 0.045, x1, springY, grZ + 0.035);
  }

  // Lower bronze security grille: 7 vertical bronze bars + 2 horizontal lock rails + ring frieze
  const barCount = 7;
  for (let i = 0; i < barCount; i++) {
    const bx = -0.72 + (i / (barCount - 1)) * 1.44;
    b.addCylinder(bx, grZ + 0.025, 0.78, springY - 0.03, 0.014, 0.014, 5, false, false);
    // Decorative mid collar bead on each vertical bar
    b.addBox(bx - 0.020, 1.36, grZ + 0.005, bx + 0.020, 1.42, grZ + 0.045);
  }
  // Horizontal grille lock bars with decorative circular ring frieze at top & diamond bosses at bottom
  for (const ry of [0.92, 1.06, 1.72, 1.86]) {
    b.addBox(-openHW + 0.04, ry - 0.012, grZ + 0.012, openHW - 0.04, ry + 0.012, grZ + 0.038);
  }
  for (let i = 0; i < 6; i++) {
    const rx = -0.60 + i * 0.24;
    addRingXY(b, rx, 1.79, grZ + 0.014, grZ + 0.036, 0.038, 0.056, 6);
    b.addBox(rx - 0.028, 0.955, grZ + 0.012, rx + 0.028, 1.025, grZ + 0.038);
  }

  // Arched Lunette Bronze Sunburst Security Grille (above springY)
  addArchRingZ(b, 0, springY, grZ - 0.01, grZ + 0.035, 0.44, 0.48, 10);
  addArchRingZ(b, 0, springY, grZ - 0.01, grZ + 0.035, 0.86, 0.91, 12);
  addHorizontalCylinderZ(b, 0, springY + 0.02, grZ - 0.01, grZ + 0.045, 0.095, 0.080, 8);
  for (let k = 1; k <= 7; k++) {
    const a = (k / 8) * Math.PI;
    addStrut(
      b,
      [Math.cos(a) * 0.08, springY + Math.sin(a) * 0.08, grZ + 0.015],
      [Math.cos(a) * 0.89, springY + Math.sin(a) * 0.89, grZ + 0.015],
      0.013,
      4,
      false
    );
  }

  return b.build();
}

// ============================================================================
// 5. Carved Timber Traditional Apothecary Shopfront (`sf_hist_apothecary_wood`)
// ============================================================================

function generateApothecaryWoodStorefront(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 2.80 (x: -1.40..+1.40), height = 3.20 (y: 0..3.20), z: -0.28..+0.24

  const hw = 1.40;
  const pilW = 0.24;
  const pilCX = hw - pilW * 0.5; // ±1.28
  const innerHW = pilCX - pilW * 0.5; // 1.16

  // 1. Carved Timber Side Pilasters with Turned Corner Colonnettes (y: 0..2.52)
  for (const side of [-1, 1]) {
    const cx = side * pilCX;
    // Main carved wood pilaster body
    b.addBox(cx - pilW * 0.5, 0.0, -0.28, cx + pilW * 0.5, 2.54, 0.08);
    // Tall timber plinth pedestal (kept strictly inside ±hw)
    b.addBeveledBox(cx, 0.34, -0.06, pilW, 0.68, 0.42, 0.008);
    b.addBeveledBox(cx, 0.34, 0.148, pilW * 0.58, 0.42, 0.018, 0.005);
    // Turned wooden corner colonnette nestled along inner pilaster edge (y: 0.68..2.46)
    const colX = side * (innerHW + 0.045);
    const colZ = 0.085;
    b.addLathe(
      colX,
      colZ,
      [
        [0.056, 0.68],
        [0.042, 0.74],
        [0.058, 0.80],
        [0.040, 0.88],
        [0.044, 1.56],
        [0.056, 1.60],
        [0.040, 1.64],
        [0.038, 2.34],
        [0.054, 2.40],
        [0.062, 2.48],
      ],
      10,
      true
    );
    // Recessed carved vertical timber groove on outer face of pilaster
    b.addBeveledBox(side * (pilCX + 0.035), 1.58, 0.088, 0.075, 1.62, 0.022, 0.006);
  }

  // 2. Recessed Beadboard Kickplate Bulkhead (y: 0.0..0.70)
  b.addBeveledBox(0, 0.055, -0.10, innerHW * 2, 0.11, 0.36, 0.007);
  b.addBox(-innerHW, 0.11, -0.28, innerHW, 0.64, 0.005);
  // Recessed beadboard framing rails & stiles
  b.addBox(-innerHW, 0.11, 0.005, innerHW, 0.165, 0.065);
  b.addBox(-innerHW, 0.58, 0.005, innerHW, 0.64, 0.065);
  for (const sx of [-innerHW + 0.04, 0.0, innerHW - 0.04]) {
    b.addBox(sx - 0.038, 0.165, 0.005, sx + 0.038, 0.58, 0.065);
  }
  // 16 crisp vertical beadboard tongue-and-groove slats inside the recessed bays
  const slatsPerBay = 8;
  for (const baySide of [-1, 1]) {
    const xStart = baySide < 0 ? -innerHW + 0.085 : 0.045;
    const xEnd = baySide < 0 ? -0.045 : innerHW - 0.085;
    const span = xEnd - xStart;
    const slatW = span / slatsPerBay;
    for (let i = 0; i < slatsPerBay; i++) {
      const sx = xStart + (i + 0.5) * slatW;
      b.addBox(sx - slatW * 0.42, 0.165, 0.005, sx + slatW * 0.42, 0.58, 0.036);
    }
  }

  // Projecting Bullnose Timber Display Sill (y: 0.63..0.72)
  const sillProfile: Vec2[] = [
    [0.63, -0.28],
    [0.63, 0.075],
    [0.655, 0.115],
    [0.70, 0.122],
    [0.72, 0.105],
    [0.722, -0.28],
  ];
  addExtrudedProfileX(b, -innerHW - 0.02, innerHW + 0.02, sillProfile, true);

  // 3. Divided Traditional Apothecary Showcase Panes (4 cols x 3 rows, y: 0.72..2.48)
  const shY0 = 0.72;
  const shY1 = 2.48;
  const glZ = -0.065;

  // Perimeter showcase sash frame
  b.addBox(-innerHW, shY0, glZ - 0.045, innerHW, shY0 + 0.045, glZ + 0.045);
  b.addBox(-innerHW, shY1 - 0.045, glZ - 0.045, innerHW, shY1, glZ + 0.045);
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? innerHW - 0.045 : -innerHW;
    const x1 = side > 0 ? innerHW : -innerHW + 0.045;
    b.addBox(x0, shY0, glZ - 0.045, x1, shY1, glZ + 0.045);
  }

  // 3 vertical mullions (thickened central mullion + 2 slender flanking mullions)
  const cols = 4;
  const colW = (innerHW * 2) / cols;
  for (let i = 1; i < cols; i++) {
    const mx = -innerHW + i * colW;
    const isCenter = i === 2;
    const mw = isCenter ? 0.028 : 0.017;
    const md = isCenter ? 0.042 : 0.030;
    b.addBox(mx - mw, shY0 + 0.03, glZ - md, mx + mw, shY1 - 0.03, glZ + md);
    // Exterior putty bevel rib
    b.addBox(mx - mw * 0.45, shY0 + 0.04, glZ + md, mx + mw * 0.45, shY1 - 0.04, glZ + md + 0.012);
  }
  // 2 horizontal transom/muntin bars dividing showcase into 3 traditional tiers
  for (const hy of [1.34, 1.96]) {
    const isUpperBar = hy > 1.8;
    const hh = isUpperBar ? 0.024 : 0.015;
    b.addBox(-innerHW + 0.03, hy - hh, glZ - 0.032, innerHW - 0.03, hy + hh, glZ + 0.036);
  }
  // Carved timber corner fretwork spandrel brackets inside top row of 4 panes
  for (let c = 0; c < cols; c++) {
    const xL = -innerHW + c * colW + 0.035;
    const xR = -innerHW + (c + 1) * colW - 0.035;
    addStrut(b, [xL, shY1 - 0.14, glZ + 0.015], [xL + 0.11, shY1 - 0.04, glZ + 0.015], 0.012, 4, true);
    addStrut(b, [xR, shY1 - 0.14, glZ + 0.015], [xR - 0.11, shY1 - 0.04, glZ + 0.015], 0.012, 4, true);
  }

  // 4. Bracketed Fascia Signboard Box & Molded Timber Cornice (y: 2.48..3.20)
  // Main structural signboard box housing
  b.addBox(-innerHW - 0.06, 2.48, -0.28, innerHW + 0.06, 3.04, 0.145);
  // Recessed signboard framing molding rails + raised nameplate tablet + corner rosette bosses
  b.addBox(-innerHW, 2.52, 0.145, innerHW, 2.575, 0.188);
  b.addBox(-innerHW, 2.94, 0.145, innerHW, 2.995, 0.188);
  b.addBox(-innerHW, 2.575, 0.145, -innerHW + 0.055, 2.94, 0.188);
  b.addBox(innerHW - 0.055, 2.575, 0.145, innerHW, 2.94, 0.188);
  // Subtle proud central apothecary plaque border
  b.addBeveledBox(0, 2.755, 0.156, innerHW * 1.48, 0.25, 0.022, 0.006);
  for (const sx of [-innerHW + 0.14, innerHW - 0.14]) {
    addHorizontalCylinderZ(b, sx, 2.755, 0.145, 0.188, 0.048, 0.036, 8);
  }

  // Twin Carved S-Scroll Console Brackets flanking the fascia signboard box (x = ±1.28)
  const bracketProfile: Vec2[] = [
    [2.30, 0.04],
    [2.30, 0.125],
    [2.42, 0.135],
    [2.54, 0.188],
    [2.68, 0.175],
    [2.84, 0.222],
    [3.02, 0.232],
    [3.02, -0.26],
    [2.48, -0.26],
  ];
  for (const side of [-1, 1]) {
    const cx = side * pilCX;
    addExtrudedProfileX(b, cx - 0.105, cx + 0.105, bracketProfile, true);
    // Decorative side volute bosses on the carved console bracket
    addHorizontalCylinderZ(b, cx, 2.91, 0.19, 0.235, 0.046, 0.036, 8);
    addHorizontalCylinderZ(b, cx, 2.40, 0.10, 0.145, 0.034, 0.026, 8);
  }

  // Projecting Stepped Timber Eave Cornice Hood (y: 3.00..3.20, zMax = 0.238 <= 0.24)
  const eaveProfile: Vec2[] = [
    [3.00, -0.28],
    [3.00, 0.165],
    [3.04, 0.205],
    [3.095, 0.232],
    [3.155, 0.238],
    [3.192, 0.215],
    [3.20, -0.28],
  ];
  addExtrudedProfileX(b, -hw, hw, eaveProfile, true);

  return b.build();
}

// ============================================================================
// 6. 1920s Art Deco Fluted Bronze Storefront (`sf_hist_art_deco_bronze`)
// ============================================================================

function generateArtDecoBronzeStorefront(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 2.90 (x: -1.45..+1.45), height = 3.25 (y: 0..3.25), z: -0.28..+0.20

  const hw = 1.45;
  const pilW = 0.26;
  const pilCX = hw - pilW * 0.5 - 0.01; // ±1.31
  const innerHW = pilCX - pilW * 0.5; // 1.18

  // 1. Ribbed Art Deco Bronze Pilasters with Ziggurat Setbacks (y: 0..3.16)
  for (const side of [-1, 1]) {
    const cx = side * pilCX;
    // Outer stepped backing pier
    b.addBox(cx - pilW * 0.5, 0.0, -0.28, cx + pilW * 0.5, 3.16, 0.085);
    // Stepped marble/bronze pedestal shoe
    b.addBeveledBox(cx, 0.27, -0.05, pilW + 0.02, 0.54, 0.42, 0.007);
    // 5 crisp vertical bronze ribs rising along shaft (stepped in depth like a Deco setback!)
    for (let r = -2; r <= 2; r++) {
      const rx = cx + r * 0.044;
      const depthBoost = (2 - Math.abs(r)) * 0.016;
      const topH = 3.04 + (2 - Math.abs(r)) * 0.045;
      b.addBox(rx - 0.014, 0.54, 0.08, rx + 0.014, topH, 0.125 + depthBoost);
    }
    // Geometric stepped Deco capital chevrons/bands
    b.addBox(cx - pilW * 0.48, 2.86, 0.09, cx + pilW * 0.48, 2.90, 0.172);
    b.addBox(cx - pilW * 0.36, 2.94, 0.09, cx + pilW * 0.36, 2.98, 0.185);
  }

  // 2. Stepped Marble Bulkhead with Vertical Bronze Speed-Stripes (y: 0.0..0.58)
  // 3 stepped horizontal ziggurat marble courses
  b.addBox(-innerHW, 0.0, -0.28, innerHW, 0.14, 0.095);
  b.addBox(-innerHW, 0.14, -0.28, innerHW, 0.48, 0.055);
  b.addBeveledBox(0, 0.525, -0.095, innerHW * 2 + 0.02, 0.092, 0.36, 0.007);
  // Inset vertical bronze Deco speed-stripe triplets across the marble face
  for (const gx of [-0.72, 0.0, 0.72]) {
    for (const dx of [-0.055, 0.0, 0.055]) {
      const h = dx === 0 ? 0.28 : 0.21;
      b.addBox(gx + dx - 0.011, 0.31 - h * 0.5, 0.05, gx + dx + 0.011, 0.31 + h * 0.5, 0.080);
    }
  }

  // 3. Fluted Bronze Showcase Mullions (y: 0.57..2.22)
  const shY0 = 0.57;
  const shY1 = 2.22;
  const glZ = -0.085;
  b.addBox(-innerHW, shY0, glZ - 0.045, innerHW, shY0 + 0.036, glZ + 0.048);
  b.addBox(-innerHW, shY1 - 0.036, glZ - 0.045, innerHW, shY1, glZ + 0.048);
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? innerHW - 0.036 : -innerHW;
    const x1 = side > 0 ? innerHW : -innerHW + 0.036;
    b.addBox(x0, shY0, glZ - 0.045, x1, shY1, glZ + 0.048);
  }
  // Pair of fluted bronze showcase mullions at ±0.64
  for (const mx of [-0.64, 0.64]) {
    b.addBox(mx - 0.028, shY0, glZ - 0.048, mx + 0.028, shY1, glZ + 0.042);
    // 3 proud vertical flutes on front of mullion
    for (const dx of [-0.016, 0.0, 0.016]) {
      const dExtra = dx === 0 ? 0.022 : 0.010;
      b.addBox(mx + dx - 0.005, shY0 + 0.02, glZ + 0.04, mx + dx + 0.005, shY1 - 0.02, glZ + 0.048 + dExtra);
    }
  }

  // 4. Stepped Ziggurat Bronze Transom Beam (y: 2.22..2.42)
  const transomProfile: Vec2[] = [
    [2.22, -0.28],
    [2.22, 0.08],
    [2.255, 0.115],
    [2.29, 0.115],
    [2.31, 0.155],
    [2.355, 0.155],
    [2.38, 0.125],
    [2.42, 0.085],
    [2.42, -0.28],
  ];
  addExtrudedProfileX(b, -hw + 0.02, hw - 0.02, transomProfile, true);

  // 5. Intricate Geometric Chevron & Sunburst Transom Grille (y: 2.42..3.04)
  const trY0 = 2.42;
  const trY1 = 3.04;
  const trZ = -0.02;

  // Perimeter transom frame
  b.addBox(-innerHW, trY0, trZ - 0.04, innerHW, trY0 + 0.034, trZ + 0.045);
  b.addBox(-innerHW, trY1 - 0.034, trZ - 0.04, innerHW, trY1, trZ + 0.045);
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? innerHW - 0.034 : -innerHW;
    const x1 = side > 0 ? innerHW : -innerHW + 0.034;
    b.addBox(x0, trY0, trZ - 0.04, x1, trY1, trZ + 0.045);
  }
  // Vertical divider mullions isolating central sunburst from flanking chevron bays
  for (const mx of [-0.64, 0.64]) {
    b.addBox(mx - 0.020, trY0, trZ - 0.032, mx + 0.020, trY1, trZ + 0.044);
  }

  // Central Art Deco Sunburst Medallion (x: -0.64..+0.64, y: 2.44..3.02)
  const sunOriginY = trY0 + 0.03;
  // Stepped half-disc center hub
  addArchRingZ(b, 0, sunOriginY, trZ - 0.01, trZ + 0.048, 0.005, 0.11, 8);
  addArchRingZ(b, 0, sunOriginY, trZ - 0.01, trZ + 0.038, 0.25, 0.285, 10);
  addArchRingZ(b, 0, sunOriginY, trZ - 0.01, trZ + 0.038, 0.45, 0.485, 12);
  // 9 crisp radiating bronze sunburst rays reaching outer boundary of central transom bay
  for (let k = 1; k <= 9; k++) {
    const a = (k / 10) * Math.PI;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const maxR = Math.min(
      Math.abs(ca) > 1e-4 ? 0.62 / Math.abs(ca) : 10,
      sa > 1e-4 ? 0.56 / sa : 10
    );
    addStrut(
      b,
      [ca * 0.09, sunOriginY + sa * 0.09, trZ + 0.02],
      [ca * maxR, sunOriginY + sa * maxR, trZ + 0.02],
      0.012,
      4,
      true
    );
  }

  // Flanking Geometric Chevron Zigzag Grilles (left & right transom bays)
  for (const side of [-1, 1]) {
    const xInner = side * 0.66;
    const xOuter = side * (innerHW - 0.035);
    const xMid = (xInner + xOuter) * 0.5;
    // 3 nested Art Deco upward-pointing bronze chevrons + central vertical spine
    b.addBox(xMid - 0.010, trY0 + 0.03, trZ, xMid + 0.010, trY1 - 0.03, trZ + 0.032);
    for (let row = 0; row < 3; row++) {
      const yBase = trY0 + 0.07 + row * 0.145;
      const yPeak = yBase + 0.20;
      addStrut(b, [xInner, yBase, trZ + 0.016], [xMid, yPeak, trZ + 0.016], 0.012, 4, true);
      addStrut(b, [xMid, yPeak, trZ + 0.016], [xOuter, yBase, trZ + 0.016], 0.012, 4, true);
    }
  }

  // 6. Stepped Art Deco Ziggurat Crown Cornice (y: 3.04..3.25)
  const crownProfile: Vec2[] = [
    [3.04, -0.28],
    [3.04, 0.105],
    [3.09, 0.145],
    [3.145, 0.145],
    [3.17, 0.188],
    [3.215, 0.195],
    [3.225, -0.28],
  ];
  addExtrudedProfileX(b, -hw, hw, crownProfile, true);
  // Central stepped Deco ziggurat crest rising to y = 3.25
  b.addBeveledBox(0, 3.195, 0.145, 0.92, 0.105, 0.10, 0.006);
  b.addBeveledBox(0, 3.225, 0.155, 0.48, 0.050, 0.088, 0.005);

  return b.build();
}

// ============================================================================
// 7. Parisian/NYC Bistro 4-Panel Bifold Shopfront (`sf_hist_bistro_bifold`)
// ============================================================================

function generateBistroBifoldStorefront(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 2.85 (x: -1.425..+1.425), height = 3.20 (y: 0..3.20), z: -0.28..+0.20

  const hw = 1.425;
  const pilW = 0.21;
  const pilCX = hw - pilW * 0.5 - 0.036; // ±1.284 so abacus stays cleanly within ±1.425
  const innerHW = pilCX - pilW * 0.5; // 1.179

  // 1. Granite Threshold Step & Beaux-Arts Side Pilasters
  b.addBox(-hw + 0.01, 0.0, -0.275, hw - 0.01, 0.056, 0.125);

  for (const side of [-1, 1]) {
    addClassicalPilaster(b, side * pilCX, 0.055, 2.94, -0.28, 0.085, pilW, 3, {
      plinthH: 0.36,
      capH: 0.22,
      plinthProj: 0.032,
      capProj: 0.048,
      volutes: false,
    });
  }

  // 2. Four-Panel Multi-Pane Folding French Bistro Doors (y: 0.056..2.32)
  // Slight authentic bifold articulation: outer leaves recessed slightly, inner pair slightly proud
  const doorY0 = 0.056;
  const doorY1 = 2.32;
  const leafCount = 4;
  const leafW = (innerHW * 2) / leafCount; // 0.595m per French folding door leaf

  // Top & bottom bifold track rails
  b.addBox(-innerHW, doorY0, -0.14, innerHW, doorY0 + 0.028, -0.03);
  b.addBox(-innerHW, doorY1 - 0.036, -0.14, innerHW, doorY1, -0.03);

  for (let i = 0; i < leafCount; i++) {
    const lx0 = -innerHW + i * leafW + 0.008;
    const lx1 = -innerHW + (i + 1) * leafW - 0.008;
    const lcx = (lx0 + lx1) * 0.5;
    const lw = lx1 - lx0;
    const isInnerPair = i === 1 || i === 2;
    const lz = isInnerPair ? -0.078 : -0.095;
    const ld = 0.044;

    // Outer door stiles & rails
    const stW = 0.058;
    b.addBox(lx0, doorY0 + 0.01, lz - ld * 0.5, lx0 + stW, doorY1 - 0.01, lz + ld * 0.5);
    b.addBox(lx1 - stW, doorY0 + 0.01, lz - ld * 0.5, lx1, doorY1 - 0.01, lz + ld * 0.5);
    b.addBox(lx0 + stW, doorY1 - 0.085, lz - ld * 0.5, lx1 - stW, doorY1 - 0.01, lz + ld * 0.5);
    // Solid lower door panel + prominent brass kickplate (y: 0.066..0.68)
    b.addBox(lx0 + stW, doorY0 + 0.01, lz - ld * 0.45, lx1 - stW, 0.68, lz + ld * 0.45);
    // Brass kickplate band along very bottom
    b.addBox(lx0 + 0.015, 0.075, lz + ld * 0.5, lx1 - 0.015, 0.255, lz + ld * 0.5 + 0.015);
    // Raised lower wood door panel above kickplate
    b.addBox(lx0 + stW + 0.025, 0.305, lz + ld * 0.45, lx1 - stW - 0.025, 0.625, lz + ld * 0.5 + 0.014);
    b.addBox(lx0 + stW + 0.055, 0.345, lz + ld * 0.5 + 0.014, lx1 - stW - 0.055, 0.585, lz + ld * 0.5 + 0.026);

    // Multi-pane vertical & horizontal French glazing bars (2x3 panes per leaf)
    const gY0 = 0.68;
    const gY1 = doorY1 - 0.085;
    b.addBox(lcx - 0.011, gY0, lz - 0.015, lcx + 0.011, gY1, lz + 0.018);
    for (const frac of [1 / 3, 2 / 3]) {
      const gy = gY0 + frac * (gY1 - gY0);
      b.addBox(lx0 + stW, gy - 0.011, lz - 0.015, lx1 - stW, gy + 0.011, lz + 0.018);
    }

    // Brass French vertical handle / cremone latch on the two central meeting stiles
    if (i === 1 || i === 2) {
      const hx = i === 1 ? lx1 - 0.036 : lx0 + 0.036;
      b.addBox(hx - 0.014, 0.97, lz + ld * 0.5, hx + 0.014, 1.15, lz + ld * 0.5 + 0.018);
      b.addBox(hx - 0.008, 0.99, lz + ld * 0.5 + 0.036, hx + 0.008, 1.13, lz + ld * 0.5 + 0.050);
      b.addBox(hx - 0.007, 0.99, lz + ld * 0.5 + 0.014, hx + 0.007, 1.01, lz + ld * 0.5 + 0.040);
      b.addBox(hx - 0.007, 1.11, lz + ld * 0.5 + 0.014, hx + 0.007, 1.13, lz + ld * 0.5 + 0.040);
    }
  }

  // Bifold knuckle hinges along fold joints (2 per joint)
  for (const jx of [-innerHW + 0.008, -leafW, leafW, innerHW - 0.008]) {
    for (const hy of [0.42, 1.98]) {
      b.addBox(jx - 0.011, hy - 0.038, -0.068, jx + 0.011, hy + 0.038, -0.044);
    }
  }

  // 3. Molded Transom Bar (y: 2.32..2.46)
  const transomProfile: Vec2[] = [
    [2.32, -0.28],
    [2.32, 0.07],
    [2.35, 0.105],
    [2.415, 0.135],
    [2.45, 0.125],
    [2.46, -0.28],
  ];
  addExtrudedProfileX(b, -hw + 0.02, hw - 0.02, transomProfile, true);

  // 4. Paired Transom Fanlights (y: 2.46..2.94)
  const trY0 = 2.46;
  const trY1 = 2.94;
  const trZ = -0.08;
  b.addBox(-innerHW, trY0, trZ - 0.038, innerHW, trY0 + 0.032, trZ + 0.038);
  b.addBox(-innerHW, trY1 - 0.032, trZ - 0.038, innerHW, trY1, trZ + 0.038);
  b.addBox(-0.026, trY0, trZ - 0.038, 0.026, trY1, trZ + 0.042);

  // Twin semicircular Parisian bistro fanlight arches (centered at x = ±innerHW/2)
  for (const side of [-1, 1]) {
    const fcx = side * (innerHW * 0.5);
    const fR = 0.42;
    const fBaseY = trY0 + 0.025;
    addArchRingZ(b, fcx, fBaseY, trZ - 0.022, trZ + 0.028, fR - 0.032, fR, 8);
    addHorizontalCylinderZ(b, fcx, fBaseY + 0.01, trZ - 0.018, trZ + 0.032, 0.055, 0.046, 6);
    for (let k = 1; k <= 3; k++) {
      const a = (k / 4) * Math.PI;
      addStrut(
        b,
        [fcx + Math.cos(a) * 0.045, fBaseY + Math.sin(a) * 0.045, trZ + 0.005],
        [fcx + Math.cos(a) * (fR - 0.015), fBaseY + Math.sin(a) * (fR - 0.015), trZ + 0.005],
        0.009,
        4,
        false
      );
    }
  }

  // 5. Beaux-Arts Cornice Header & Decorative Wrought-Iron Cresting (y: 2.94..3.20)
  const corniceProfile: Vec2[] = [
    [2.94, -0.28],
    [2.94, 0.09],
    [2.98, 0.135],
    [3.035, 0.192],
    [3.072, 0.198],
    [3.08, -0.28],
  ];
  addExtrudedProfileX(b, -hw, hw, corniceProfile, true);

  // Decorative Parisian Wrought-Iron Cresting Rail along top lip (y: 3.075..3.20, z: 0.168)
  const crZ = 0.168;
  b.addBox(-hw + 0.06, 3.075, crZ - 0.010, hw - 0.06, 3.095, crZ + 0.010);
  b.addBox(-hw + 0.08, 3.152, crZ - 0.008, hw - 0.08, 3.168, crZ + 0.008);
  const crestBays = 6;
  const crestSpan = (hw - 0.12) * 2;
  for (let i = 0; i <= crestBays; i++) {
    const cx = -crestSpan * 0.5 + (i / crestBays) * crestSpan;
    const isTall = i % 2 === 0;
    const tipY = isTall ? 3.198 : 3.178;
    b.addBox(cx - 0.007, 3.075, crZ - 0.007, cx + 0.007, tipY - 0.025, crZ + 0.007);
    b.addCylinder(cx, crZ, tipY - 0.025, tipY, 0.014, 0.002, 4, false, true);
    if (i < crestBays) {
      const rx = cx + crestSpan / (crestBays * 2);
      addRingXY(b, rx, 3.124, crZ - 0.007, crZ + 0.007, 0.022, 0.035, 5);
    }
  }

  return b.build();
}

// ============================================================================
// 8. Deeply Angled Recessed Vestibule Storefront (`sf_hist_recessed_vestibule`)
// ============================================================================

function generateRecessedVestibuleStorefront(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 2.95 (x: -1.475..+1.475), height = 3.20 (y: 0..3.20), z: -0.62..+0.20

  const hw = 1.475;
  const pilW = 0.21;
  const pilCX = hw - pilW * 0.5 - 0.036; // ±1.334 so abacus stays cleanly within ±1.475
  const innerHW = pilCX - pilW * 0.5; // 1.229

  // 1. Outer Commercial-Loft Portal Piers (y: 0..3.02, z: -0.24..+0.14)
  for (const side of [-1, 1]) {
    addClassicalPilaster(b, side * pilCX, 0.0, 3.02, -0.24, 0.105, pilW, 3, {
      plinthH: 0.50,
      capH: 0.24,
      plinthProj: 0.032,
      capProj: 0.048,
      volutes: false,
    });
  }

  // 2. Recessed Tiled Threshold Floor Slab & Geometric Mosaic Border (y: 0..0.06, z: -0.62..+0.08)
  const vestibulePoly: Vec2[] = [
    [-innerHW, 0.08],
    [innerHW, 0.08],
    [0.60, -0.615],
    [-0.60, -0.615],
  ];
  b.addPolygonSlab(vestibulePoly, 0.0, 0.048, [], true, true);
  // Crisp raised mosaic border strips & inner stone threshold step
  b.addBox(-1.14, 0.048, -0.02, 1.14, 0.060, 0.055);
  b.addBox(-0.58, 0.048, -0.61, 0.58, 0.068, -0.52);
  b.addBeveledBox(0, 0.056, -0.26, 0.88, 0.016, 0.36, 0.004);

  // Recessed Coffered Vestibule Soffit Ceiling (y: 2.34..2.44)
  b.addPolygonSlab(vestibulePoly, 2.34, 2.44, [], true, true);
  // Recessed ceiling coffer frame rib
  b.addBeveledBox(0, 2.33, -0.28, 0.96, 0.026, 0.42, 0.005);

  // 3. Flanking Angled Chamfered Showcase Display Wings (Left & Right)
  // Wing spans from outer front corner (±1.22, 0.02) inward to recessed doorway jamb (±0.58, -0.53)
  const buildAngledWing = (side: -1 | 1): void => {
    // Define left-to-right ordered endpoints so outward normal faces into vestibule (+Z and inward)
    const pA: Vec2 = side < 0 ? [-1.22, 0.02] : [0.58, -0.53];
    const pB: Vec2 = side < 0 ? [-0.58, -0.53] : [1.22, 0.02];
    const dx = pB[0] - pA[0];
    const dz = pB[1] - pA[1];
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(-dz, dx);
    // Outward normal facing into vestibule cavity (+Z bias)
    const nx = -dz / len;
    const nz = dx / len;
    const mx = (pA[0] + pB[0]) * 0.5;
    const mz = (pA[1] + pB[1]) * 0.5;

    // Angled bulkhead plinth & solid stallriser wall (y: 0.048..0.58)
    addOrientedBox(b, mx - nx * 0.035, 0.315, mz - nz * 0.035, len, 0.535, 0.09, yaw);
    // Raised paneled bulkhead face facing vestibule
    addOrientedBox(b, mx + nx * 0.018, 0.32, mz + nz * 0.018, len - 0.14, 0.34, 0.026, yaw);
    addOrientedBox(b, mx + nx * 0.032, 0.32, mz + nz * 0.032, len - 0.26, 0.21, 0.018, yaw);
    // Projecting angled display sill ledge (y: 0.56..0.63)
    addOrientedBox(b, mx + nx * 0.01, 0.595, mz + nz * 0.01, len, 0.068, 0.14, yaw);

    // Angled bronze showcase window frame & intermediate mullion (y: 0.63..2.34)
    addOrientedBox(b, mx, 0.655, mz, len, 0.044, 0.068, yaw);
    addOrientedBox(b, mx, 2.315, mz, len, 0.048, 0.068, yaw);
    addOrientedBox(b, mx, 1.485, mz, 0.036, 1.64, 0.062, yaw);
    addOrientedBox(b, mx + nx * 0.028, 1.485, mz + nz * 0.028, 0.018, 1.62, 0.024, yaw);

    // Slender bronze corner stanchion columns at front & back bends
    b.addCylinder(side * 1.21, 0.01, 0.58, 2.36, 0.034, 0.034, 8);
    b.addCylinder(side * 0.58, -0.53, 0.048, 2.36, 0.040, 0.040, 8);
  };

  buildAngledWing(-1);
  buildAngledWing(1);

  // 4. Recessed Entry Portal Door at Back of Vestibule (z = -0.57, x: -0.56..+0.56)
  const dZ = -0.57;
  // Door jambs & head rail
  b.addBox(-0.58, 0.048, dZ - 0.03, -0.51, 2.35, dZ + 0.04);
  b.addBox(0.51, 0.048, dZ - 0.03, 0.58, 2.35, dZ + 0.04);
  b.addBox(-0.58, 2.26, dZ - 0.03, 0.58, 2.35, dZ + 0.04);
  // Double recessed glazed shop doors (left & right leaves)
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -0.505 : 0.008;
    const x1 = side < 0 ? -0.008 : 0.505;
    const cx = (x0 + x1) * 0.5;
    // Stiles & rails
    b.addBox(x0, 0.065, dZ - 0.022, x0 + 0.065, 2.26, dZ + 0.022);
    b.addBox(x1 - 0.065, 0.065, dZ - 0.022, x1, 2.26, dZ + 0.022);
    b.addBox(x0 + 0.065, 2.16, dZ - 0.022, x1 - 0.065, 2.26, dZ + 0.022);
    // Solid lower kick panel + brass kickplate
    b.addBox(x0 + 0.065, 0.065, dZ - 0.02, x1 - 0.065, 0.62, dZ + 0.02);
    b.addBeveledBox(cx, 0.36, dZ + 0.024, 0.30, 0.34, 0.018, 0.005);
    // Vertical door pull bar near meeting stile
    const px = side < 0 ? x1 - 0.045 : x0 + 0.045;
    addStrut(b, [px, 0.94, dZ + 0.062], [px, 1.24, dZ + 0.062], 0.011, 5, true);
    b.addBox(px - 0.008, 0.94, dZ + 0.02, px + 0.008, 0.96, dZ + 0.062);
    b.addBox(px - 0.008, 1.22, dZ + 0.02, px + 0.008, 1.24, dZ + 0.062);
  }

  // 5. Ornate Exterior Central Transom Header & Entablature (y: 2.34..3.20, z: -0.24..+0.20)
  const transomBeamProfile: Vec2[] = [
    [2.34, -0.24],
    [2.34, 0.105],
    [2.375, 0.145],
    [2.43, 0.168],
    [2.47, 0.155],
    [2.48, -0.24],
  ];
  addExtrudedProfileX(b, -hw + 0.01, hw - 0.01, transomBeamProfile, true);

  // Ornate upper transom grid with central cartouche nameplate plaque (y: 2.48..3.00)
  const trY0 = 2.48;
  const trY1 = 3.00;
  const trZ = -0.03;
  b.addBox(-innerHW, trY0, trZ - 0.035, innerHW, trY0 + 0.036, trZ + 0.042);
  b.addBox(-innerHW, trY1 - 0.036, trZ - 0.035, innerHW, trY1, trZ + 0.042);
  // 7 vertical transom bars + mid horizontal rail
  for (let i = 1; i < 8; i++) {
    const mx = -innerHW + (i / 8) * (innerHW * 2);
    const isMajor = i === 2 || i === 6;
    const mw = isMajor ? 0.022 : 0.011;
    b.addBox(mx - mw, trY0 + 0.03, trZ - 0.02, mx + mw, trY1 - 0.03, trZ + 0.032);
  }
  b.addBox(-innerHW + 0.02, 2.74 - 0.012, trZ - 0.018, innerHW - 0.02, 2.74 + 0.012, trZ + 0.028);
  // Ornate central vestibule address cartouche plaque framed by twin scroll rings
  b.addBeveledBox(0, 2.74, trZ + 0.042, 0.62, 0.28, 0.044, 0.010);
  b.addBeveledBox(0, 2.74, trZ + 0.068, 0.46, 0.16, 0.022, 0.006);
  for (const sx of [-0.38, 0.38]) {
    addRingXY(b, sx, 2.74, trZ + 0.01, trZ + 0.045, 0.042, 0.068, 8);
  }

  // Crown Entablature Cornice (y: 3.00..3.20, projecting to z = 0.198)
  const crownProfile: Vec2[] = [
    [3.00, -0.24],
    [3.00, 0.105],
    [3.045, 0.145],
    [3.10, 0.145],
    [3.135, 0.192],
    [3.185, 0.198],
    [3.20, -0.24],
  ];
  addExtrudedProfileX(b, -hw, hw, crownProfile, true);
  // 11 dentil blocks beneath crown overhang
  for (let i = 0; i < 11; i++) {
    const dx = -1.24 + (i / 10) * 2.48;
    b.addBox(dx - 0.032, 3.048, 0.142, dx + 0.032, 3.105, 0.184);
  }

  return b.build();
}

// ============================================================================
// 9. Richardsonian Romanesque Heavy Sandstone Arch (`sf_hist_romanesque_heavy`)
// ============================================================================

function generateRomanesqueHeavyStorefront(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 2.90 (x: -1.45..+1.45), height = 3.25 (y: 0..3.25), z: -0.32..+0.24

  const hw = 1.45;
  const openHW = 0.94;
  const springY = 1.86;

  // 1. Squat Bundled Side Piers on Heavy Rock-Faced Pedestals (y: 0..1.86)
  for (const side of [-1, 1]) {
    const pxMin = side > 0 ? openHW : -hw;
    const pxMax = side > 0 ? hw : -openHW;
    const pcx = (pxMin + pxMax) * 0.5; // ±1.195
    const pw = pxMax - pxMin; // 0.51

    // Continuous deep masonry backing wall
    b.addBox(pxMin, 0.0, -0.32, pxMax, springY, 0.02);

    // Rock-faced 2-course heavy sandstone base pedestal (y: 0..0.68)
    b.addBeveledBox(pcx, 0.17, 0.055, pw - 0.01, 0.34, 0.30, 0.018);
    b.addBeveledBox(pcx, 0.51, 0.045, pw - 0.02, 0.32, 0.27, 0.016);
    // Bold chamfered plinth cap slab (kept inside ±hw)
    b.addBeveledBox(pcx - side * 0.008, 0.70, 0.06, pw - 0.006, 0.072, 0.30, 0.010);

    // Triplet of squat bundled Romanesque columns per side (y: 0.73..1.58)
    const bundleSpecs: [number, number, number][] = [
      [pcx, 0.095, 0.105],                  // stout front-center shaft
      [pcx - side * 0.135, 0.025, 0.072],   // inner reveal colonnette
      [pcx + side * 0.135, 0.025, 0.072],   // outer corner colonnette
    ];
    for (const [bx, bz, br] of bundleSpecs) {
      // Base torus collar
      b.addCylinder(bx, bz, 0.73, 0.80, br * 1.24, br * 1.05, 8, false, true);
      // Squat sturdy shaft
      b.addCylinder(bx, bz, 0.80, 1.48, br, br * 0.96, 8, false, false);
      // Carved Romanesque cushion capital flare
      b.addCylinder(bx, bz, 1.48, 1.62, br * 0.98, br * 1.38, 8, true, false);
    }

    // Heavy continuous Romanesque impost block & carved abacus (y: 1.62..1.86, kept inside ±hw)
    b.addBeveledBox(pcx - side * 0.008, 1.68, 0.05, pw - 0.006, 0.125, 0.30, 0.012);
    b.addBeveledBox(pcx - side * 0.010, 1.80, 0.07, pw - 0.006, 0.125, 0.33, 0.012);
  }

  // 2. Massive Rock-Faced Sandstone Arch Voussoirs (y: 1.86..3.18)
  const archRIn = openHW; // 0.94
  const archROut = 1.30;
  // Deep shadow arch reveal liner
  addArchRingZ(b, 0, springY, -0.32, 0.03, archRIn, archRIn + 0.10, 14);

  // 13 massive alternating-projection rock-faced sandstone voussoirs!
  const vCount = 13;
  const vStep = Math.PI / vCount;
  for (let i = 0; i < vCount; i++) {
    const a0 = i * vStep + 0.012;
    const a1 = (i + 1) * vStep - 0.012;
    const isLong = i % 2 === 0;
    const rOut = isLong ? archROut : archROut - 0.055;
    const zFace = isLong ? 0.236 : 0.185;
    const poly: Vec2[] = [
      [Math.cos(a0) * archRIn, springY + Math.sin(a0) * archRIn],
      [Math.cos(a0) * rOut, springY + Math.sin(a0) * rOut],
      [Math.cos(a1) * rOut, springY + Math.sin(a1) * rOut],
      [Math.cos(a1) * archRIn, springY + Math.sin(a1) * archRIn],
    ];
    addExtrudedProfileZ(b, 0.0, zFace, poly, true);
    // Quarried rock-face bevel boss on every alternate proud voussoir
    if (isLong) {
      const am0 = a0 + 0.025;
      const am1 = a1 - 0.025;
      const rMidIn = archRIn + 0.04;
      const rMidOut = rOut - 0.04;
      const bossPoly: Vec2[] = [
        [Math.cos(am0) * rMidIn, springY + Math.sin(am0) * rMidIn],
        [Math.cos(am0) * rMidOut, springY + Math.sin(am0) * rMidOut],
        [Math.cos(am1) * rMidOut, springY + Math.sin(am1) * rMidOut],
        [Math.cos(am1) * rMidIn, springY + Math.sin(am1) * rMidIn],
      ];
      addExtrudedProfileZ(b, zFace - 0.01, 0.240, bossPoly, true);
    }
  }

  // Rock-faced sandstone spandrel corner masonry blocks & top stringcourse belt
  for (const side of [-1, 1]) {
    const sx0 = side > 0 ? 1.08 : -hw;
    const sx1 = side > 0 ? hw : -1.08;
    b.addBox(sx0, springY, -0.32, sx1, 3.12, 0.075);
    // Heavy rock-faced spandrel corner stone blocks
    b.addBeveledBox(side * 1.24, 2.74, 0.09, 0.38, 0.34, 0.14, 0.016);
    b.addBeveledBox(side * 1.18, 3.01, 0.09, 0.50, 0.22, 0.14, 0.014);
  }
  b.addBox(-hw, 3.06, -0.32, hw, 3.14, 0.09);

  // Heavy Romanesque Stepped Sandstone Stringcourse Lintel (y: 3.12..3.25)
  const crownProfile: Vec2[] = [
    [3.12, -0.32],
    [3.12, 0.145],
    [3.165, 0.195],
    [3.22, 0.205],
    [3.248, 0.185],
    [3.25, -0.32],
  ];
  addExtrudedProfileX(b, -hw, hw, crownProfile, true);

  // 3. Deeply Recessed Bronze Commercial Framing (z = -0.22..-0.10)
  const brZ = -0.155;
  // Low stone bulkhead inside recessed reveal (y: 0..0.54)
  b.addBox(-openHW, 0.0, -0.32, openHW, 0.52, brZ + 0.07);
  b.addBeveledBox(0, 0.52, brZ + 0.02, openHW * 2, 0.068, 0.20, 0.008);
  for (const bx of [-0.54, 0.0, 0.54]) {
    b.addBeveledBox(bx, 0.26, brZ + 0.075, 0.44, 0.30, 0.026, 0.008);
  }

  // Recessed bronze perimeter & 2 sturdy mullions dividing bay into 3 show windows
  b.addBox(-openHW, 0.55, brZ - 0.045, openHW, 0.60, brZ + 0.045);
  b.addBox(-openHW, springY - 0.045, brZ - 0.045, openHW, springY + 0.045, brZ + 0.055);
  for (const mx of [-openHW + 0.025, -0.32, 0.32, openHW - 0.025]) {
    b.addBox(mx - 0.024, 0.55, brZ - 0.045, mx + 0.024, springY, brZ + 0.048);
  }

  // Recessed arched bronze lunette mullions (vertical + concentric arch ring)
  addArchRingZ(b, 0, springY, brZ - 0.03, brZ + 0.035, openHW - 0.055, openHW, 14);
  addArchRingZ(b, 0, springY, brZ - 0.02, brZ + 0.028, 0.48, 0.515, 10);
  for (const vx of [-0.32, 0.0, 0.32]) {
    const topY = springY + Math.sqrt(Math.max(0.01, (openHW - 0.04) ** 2 - vx * vx));
    b.addBox(vx - 0.015, springY + 0.03, brZ - 0.02, vx + 0.015, topY, brZ + 0.028);
  }

  return b.build();
}

// ============================================================================
// 10. Grand Department-Store Tall Showcase Bay (`sf_hist_corner_display`)
// ============================================================================

function generateCornerDisplayStorefront(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 2.95 (x: -1.475..+1.475), height = 3.30 (y: 0..3.30), z: -0.28..+0.26

  const hw = 1.475;
  const pilW = 0.25;
  const pilCX = hw - pilW * 0.5 - 0.04; // ±1.31 so abacus stays cleanly within ±1.475
  const innerHW = pilCX - pilW * 0.5; // 1.185

  // 1. Tall Fluted Bronze Pilasters with Beaux-Arts Capitals (y: 0..2.94)
  for (const side of [-1, 1]) {
    addClassicalPilaster(b, side * pilCX, 0.0, 2.94, -0.28, 0.105, pilW, 4, {
      plinthH: 0.46,
      capH: 0.28,
      plinthProj: 0.034,
      capProj: 0.054,
      volutes: true,
    });
    // Ornamental bronze collar rings & plinth medallion boss
    b.addBox(side * pilCX - pilW * 0.28, 0.11, 0.135, side * pilCX + pilW * 0.28, 0.33, 0.154);
    addHorizontalCylinderZ(b, side * pilCX, 0.22, 0.150, 0.168, 0.036, 0.026, 6);
  }

  // 2. Low Department-Store Granite & Bronze Bulkhead (y: 0.0..0.44)
  b.addBox(-innerHW, 0.0, -0.28, innerHW, 0.11, 0.08);
  b.addBox(-innerHW, 0.11, -0.28, innerHW, 0.39, 0.035);
  // 3 wide refined bronze bulkhead panels with rosette corner studs
  for (const bx of [-0.77, 0.0, 0.77]) {
    b.addBox(bx - 0.34, 0.145, 0.035, bx + 0.34, 0.355, 0.056);
    for (const sx of [-0.27, 0.27]) {
      b.addBox(bx + sx - 0.013, 0.237, 0.052, bx + sx + 0.013, 0.263, 0.068);
    }
  }
  // Crisp bronze bullnose display sill (y: 0.38..0.45)
  const sillProfile: Vec2[] = [
    [0.38, -0.28],
    [0.38, 0.075],
    [0.405, 0.105],
    [0.438, 0.108],
    [0.452, 0.092],
    [0.454, -0.28],
  ];
  addExtrudedProfileX(b, -innerHW - 0.01, innerHW + 0.01, sillProfile, true);

  // 3. Grand Tall Department-Store Showcase Window Bay (y: 0.45..2.44)
  const shY0 = 0.45;
  const shY1 = 2.44;
  const glZ = -0.075;

  // Deep stepped bronze perimeter glazing reveals
  b.addBox(-innerHW, shY0, glZ - 0.05, innerHW, shY0 + 0.038, glZ + 0.05);
  b.addBox(-innerHW, shY1 - 0.042, glZ - 0.05, innerHW, shY1, glZ + 0.05);
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? innerHW - 0.04 : -innerHW;
    const x1 = side > 0 ? innerHW : -innerHW + 0.04;
    b.addBox(x0, shY0, glZ - 0.05, x1, shY1, glZ + 0.05);
  }
  // 2 slender reeded bronze vertical showcase mullions at ±0.58 with sculpted base/top collars
  for (const mx of [-0.58, 0.58]) {
    b.addBox(mx - 0.020, shY0, glZ - 0.048, mx + 0.020, shY1, glZ + 0.048);
    b.addBox(mx - 0.011, shY0 + 0.04, glZ + 0.044, mx + 0.011, shY1 - 0.04, glZ + 0.068);
    b.addBox(mx - 0.034, shY0 + 0.02, glZ - 0.055, mx + 0.034, shY0 + 0.10, glZ + 0.072);
    b.addBox(mx - 0.034, shY1 - 0.10, glZ - 0.055, mx + 0.034, shY1 - 0.02, glZ + 0.072);
  }
  // Delicate corner angle brackets framing the upper showcase corners
  for (const xL of [-innerHW + 0.04, -0.56, 0.60]) {
    const span = xL < -0.7 ? 0.56 : xL > 0.2 ? 0.56 : 1.12;
    const xR = xL + span;
    addStrut(b, [xL, shY1 - 0.16, glZ + 0.02], [xL + 0.12, shY1 - 0.04, glZ + 0.02], 0.011, 4, false);
    addStrut(b, [xR, shY1 - 0.16, glZ + 0.02], [xR - 0.12, shY1 - 0.04, glZ + 0.02], 0.011, 4, false);
  }

  // 4. Projecting Illuminated Signboard Cornice Box (y: 2.44..3.12, projecting to z = 0.26)
  // Lower projecting soffit shelf & illuminated signboard housing
  const signCorniceProfile: Vec2[] = [
    [2.44, -0.28],
    [2.44, 0.135],
    [2.48, 0.185],  // projecting illuminated soffit drip
    [2.53, 0.195],
    [2.55, 0.175],  // recessed signboard frame bottom
    [2.88, 0.175],  // illuminated signboard face plane
    [2.90, 0.205],  // upper cornice bed mold
    [2.95, 0.205],
    [2.99, 0.248],  // bold projecting corona
    [3.07, 0.258],  // top cornice nose
    [3.11, 0.238],
    [3.12, -0.28],
  ];
  addExtrudedProfileX(b, -hw, hw, signCorniceProfile, true);

  // Illuminated Signboard Framed Lightbox Panels (3 crisp bays on front fascia, z: 0.175..0.212)
  b.addBox(-1.26, 2.55, 0.172, 1.26, 2.59, 0.212);
  b.addBox(-1.26, 2.84, 0.172, 1.26, 2.88, 0.212);
  for (const sx of [-1.26, -0.62, 0.62, 1.26]) {
    b.addBox(sx - 0.028, 2.55, 0.172, sx + 0.028, 2.88, 0.216);
  }
  // Slightly proud illuminated glass nameplate panels inside lightbox frame
  b.addBox(-0.57, 2.61, 0.175, 0.57, 2.82, 0.200);
  b.addBox(-1.21, 2.61, 0.175, -0.67, 2.82, 0.200);
  b.addBox(0.67, 2.61, 0.175, 1.21, 2.82, 0.200);

  // Row of 11 crisp cornice modillion dentils beneath top overhang (y: 2.90..2.98)
  for (let i = 0; i < 11; i++) {
    const dx = -1.30 + (i / 10) * 2.60;
    b.addBox(dx - 0.032, 2.90, 0.202, dx + 0.032, 2.968, 0.242);
  }

  // 5. Cast-Iron Scrolled Cresting Rail crowning the signboard cornice (y: 3.115..3.30, z: 0.226)
  const crZ = 0.226;
  b.addBox(-hw + 0.06, 3.115, crZ - 0.012, hw - 0.06, 3.136, crZ + 0.012);
  b.addBox(-hw + 0.10, 3.210, crZ - 0.009, hw - 0.10, 3.226, crZ + 0.009);

  // Rhythmic cast-iron spear finials & scrolled circular volutes along the cresting rail
  const crCols = 6;
  const crSpan = (hw - 0.14) * 2;
  for (let i = 0; i <= crCols; i++) {
    const cx = -crSpan * 0.5 + (i / crCols) * crSpan;
    const isCenter = i === crCols / 2;
    const topY = isCenter ? 3.298 : i % 2 === 0 ? 3.275 : 3.248;
    b.addBox(cx - 0.008, 3.115, crZ - 0.008, cx + 0.008, topY - 0.03, crZ + 0.008);
    b.addCylinder(cx, crZ, topY - 0.03, topY, 0.014, 0.002, 4, false, true);
    if (i < crCols) {
      const rx = cx + crSpan / (crCols * 2);
      addRingXY(b, rx, 3.173, crZ - 0.008, crZ + 0.008, 0.025, 0.039, 6);
    }
  }
  // Raised central Beaux-Arts scrolled crest cartouche ring
  addRingXY(b, 0, 3.222, crZ - 0.010, crZ + 0.010, 0.044, 0.064, 6);

  return b.build();
}

// ============================================================================
// Exported 1900s Historical Commercial Storefront Catalog Entries
// ============================================================================

export const HIST_STOREFRONTS: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'sf_hist_victorian_bow',
      name: 'Victorian 3-Faceted Bow Shopfront Bay',
      category: 'storefront',
      tags: ['historical', '1900s', 'edwardian', 'italianate', 'storefront'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_hist_victorian_bow',
        params: {},
      },
      bounds: { width: 2.85, height: 3.2, depth: 0.78 },
      embedDepth: 0.25,
      protrusionDepth: 0.53,
      cutout: { width: 2.54, height: 3.04, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.18, 0.27, 0.22],
      roughness: 0.56,
      metalness: 0.08,
    },
    generate: () => generateVictorianBowStorefront(),
  },
  {
    manifest: {
      id: 'sf_hist_chicago_wide',
      name: 'Chicago School Wide Prism-Transom Storefront',
      category: 'storefront',
      tags: ['historical', '1900s', 'chicago_school', 'commercial', 'storefront'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_hist_chicago_wide',
        params: {},
      },
      bounds: { width: 3.0, height: 3.25, depth: 0.46 },
      embedDepth: 0.28,
      protrusionDepth: 0.18,
      cutout: { width: 2.74, height: 3.08, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.22, 0.19, 0.16],
      roughness: 0.36,
      metalness: 0.78,
    },
    generate: () => generateChicagoWideStorefront(),
  },
  {
    manifest: {
      id: 'sf_hist_cast_iron_arcade',
      name: 'SoHo Cast-Iron Corinthian Arcade Storefront',
      category: 'storefront',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'storefront'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_hist_cast_iron_arcade',
        params: {},
      },
      bounds: { width: 2.9, height: 3.25, depth: 0.5 },
      embedDepth: 0.28,
      protrusionDepth: 0.22,
      cutout: { width: 2.62, height: 3.06, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.74, 0.72, 0.68],
      roughness: 0.44,
      metalness: 0.48,
    },
    generate: () => generateCastIronArcadeStorefront(),
  },
  {
    manifest: {
      id: 'sf_hist_bank_arched',
      name: 'Beaux-Arts Rusticated Bank Arched Window Bay',
      category: 'storefront',
      tags: ['historical', '1900s', 'beaux_arts', 'classical', 'storefront'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_hist_bank_arched',
        params: {},
      },
      bounds: { width: 2.85, height: 3.3, depth: 0.52 },
      embedDepth: 0.3,
      protrusionDepth: 0.22,
      cutout: { width: 2.48, height: 3.12, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.83, 0.79, 0.71],
      roughness: 0.78,
      metalness: 0.04,
    },
    generate: () => generateBankArchedStorefront(),
  },
  {
    manifest: {
      id: 'sf_hist_apothecary_wood',
      name: 'Edwardian Carved Timber Apothecary Shopfront',
      category: 'storefront',
      tags: ['historical', '1900s', 'edwardian', 'brownstone', 'storefront'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_hist_apothecary_wood',
        params: {},
      },
      bounds: { width: 2.8, height: 3.2, depth: 0.52 },
      embedDepth: 0.28,
      protrusionDepth: 0.24,
      cutout: { width: 2.52, height: 3.02, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.33, 0.2, 0.13],
      roughness: 0.58,
      metalness: 0.05,
    },
    generate: () => generateApothecaryWoodStorefront(),
  },
  {
    manifest: {
      id: 'sf_hist_art_deco_bronze',
      name: '1920s Art Deco Fluted Bronze & Sunburst Storefront',
      category: 'storefront',
      tags: ['historical', '1920s', 'art_deco', 'commercial', 'storefront'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_hist_art_deco_bronze',
        params: {},
      },
      bounds: { width: 2.9, height: 3.25, depth: 0.48 },
      embedDepth: 0.28,
      protrusionDepth: 0.2,
      cutout: { width: 2.62, height: 3.08, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.46, 0.37, 0.24],
      roughness: 0.32,
      metalness: 0.84,
    },
    generate: () => generateArtDecoBronzeStorefront(),
  },
  {
    manifest: {
      id: 'sf_hist_bistro_bifold',
      name: 'Beaux-Arts Parisian Bistro 4-Panel Bifold Shopfront',
      category: 'storefront',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'storefront'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_hist_bistro_bifold',
        params: {},
      },
      bounds: { width: 2.85, height: 3.2, depth: 0.48 },
      embedDepth: 0.28,
      protrusionDepth: 0.2,
      cutout: { width: 2.58, height: 3.02, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.2, 0.23, 0.28],
      roughness: 0.48,
      metalness: 0.32,
    },
    generate: () => generateBistroBifoldStorefront(),
  },
  {
    manifest: {
      id: 'sf_hist_recessed_vestibule',
      name: 'Chicago Recessed Chamfered Showcase Vestibule',
      category: 'storefront',
      tags: ['historical', '1900s', 'chicago_school', 'commercial_loft', 'storefront'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_hist_recessed_vestibule',
        params: {},
      },
      bounds: { width: 2.95, height: 3.2, depth: 0.82 },
      embedDepth: 0.62,
      protrusionDepth: 0.2,
      cutout: { width: 2.66, height: 3.02, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.27, 0.22, 0.19],
      roughness: 0.46,
      metalness: 0.52,
    },
    generate: () => generateRecessedVestibuleStorefront(),
  },
  {
    manifest: {
      id: 'sf_hist_romanesque_heavy',
      name: 'Richardsonian Romanesque Heavy Sandstone Arch Storefront',
      category: 'storefront',
      tags: ['historical', '1900s', 'romanesque', 'brownstone', 'storefront'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_hist_romanesque_heavy',
        params: {},
      },
      bounds: { width: 2.9, height: 3.25, depth: 0.56 },
      embedDepth: 0.32,
      protrusionDepth: 0.24,
      cutout: { width: 2.54, height: 3.05, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.52, 0.34, 0.27],
      roughness: 0.88,
      metalness: 0.02,
    },
    generate: () => generateRomanesqueHeavyStorefront(),
  },
  {
    manifest: {
      id: 'sf_hist_corner_display',
      name: 'Beaux-Arts Department Store Grand Showcase Bay',
      category: 'storefront',
      tags: ['historical', '1900s', 'beaux_arts', 'cast_iron', 'storefront'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_hist_corner_display',
        params: {},
      },
      bounds: { width: 2.95, height: 3.3, depth: 0.54 },
      embedDepth: 0.28,
      protrusionDepth: 0.26,
      cutout: { width: 2.66, height: 3.1, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.22, 0.24, 0.23],
      roughness: 0.36,
      metalness: 0.72,
    },
    generate: () => generateCornerDisplayStorefront(),
  },
];
