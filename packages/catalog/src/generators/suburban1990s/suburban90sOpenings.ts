import { MeshBuilder, type RawMeshData, type Vec2, type Vec3 } from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

// ============================================================================
// Shared Micro-Geometry Primitives & 1990s Suburban Architectural Helpers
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
 * Guarantees outward normals on all side quads and ear-clipped end caps.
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
 * Extrude a closed 2D `[x, z]` cross-section along Y from `y0` to `y1` (`y1 > y0`).
 * Guarantees outward normals on all vertical side quads and top/bottom caps.
 */
function addExtrudedProfileY(
  b: MeshBuilder,
  y0: number,
  y1: number,
  profileXZ: readonly Vec2[],
  capEnds = true
): void {
  if (y1 <= y0 + 1e-6 || profileXZ.length < 3) return;
  // Normalize to signedArea < 0 in (x, z) so CCW when viewed from +Y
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
    const ptsZX: Vec2[] = pts.map(([x, z]) => [z, x]);
    const tris = triangulateSimple2D(ptsZX);
    for (const [i0, i1, i2] of tris) {
      const [x0, z0] = pts[i0];
      const [x1, z1] = pts[i1];
      const [x2, z2] = pts[i2];
      b.addFlatTri([x0, y1, z0], [x1, y1, z1], [x2, y1, z2]);
      b.addFlatTri([x0, y0, z0], [x2, y0, z2], [x1, y0, z1]);
    }
  }
}

/**
 * Extrude a closed 2D `[x, y]` cross-section along Z from `z0` to `z1` (`z1 > z0`).
 * Guarantees outward normals on all side quads and front/back caps.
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
 * (or closed loop when `closedLoop = true`) in the XY plane.
 * Outward normals are guaranteed for curved side faces and optional end caps.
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
  capEnds = true,
  closedLoop = false
): void {
  if (segments < 3 || profileRZ.length < 3 || thetaEnd <= thetaStart + 1e-6) return;
  const pts: Vec2[] =
    signedArea2D(profileRZ) > 0 ? [...profileRZ] : [...profileRZ].reverse();
  const m = pts.length;

  const evalRing = (theta: number): Vec3[] => {
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    const bx = cx + rx * ct;
    const by = cy + ry * st;
    // Outward unit normal to ellipse (rx*cos, ry*sin) is proportional to (ry*cos, rx*sin)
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

  if (closedLoop) {
    const rings: Vec3[][] = [];
    for (let s = 0; s < segments; s++) {
      const t = thetaStart + ((thetaEnd - thetaStart) * s) / segments;
      rings.push(evalRing(t));
    }
    for (let s = 0; s < segments; s++) {
      const r0 = rings[s];
      const r1 = rings[(s + 1) % segments];
      for (let j = 0; j < m; j++) {
        const jNext = (j + 1) % m;
        b.addQuad(r0[j], r1[j], r1[jNext], r0[jNext]);
      }
    }
    return;
  }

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
 * Add an oriented rectangular bar between 3D points `p0` and `p1` with local half-width `hw`
 * and half-thickness `ht`.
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
 * with a clean chamfered front face (20 triangles, crisp specular bevels).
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
  const bv = Math.min(bevel, w * 0.28, h * 0.28, depth * 0.48);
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
  // 4 straight sides from zBack to zMid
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
  // 4 beveled front slopes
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
 * Add two solid upper-corner arch spandrels filling the rectangular region
 * `[cx - w/2, cx + w/2] x [ySpring, yTop]` OUTSIDE an elliptical arch centered at `(cx, ySpring)`
 * with semi-axes `(rx, ry)`. Leaves the arch opening below 100% OPEN!
 */
function addUpperArchSpandrels(
  b: MeshBuilder,
  cx: number,
  ySpring: number,
  yTop: number,
  halfSpan: number,
  rx: number,
  ry: number,
  zBack: number,
  zFront: number,
  segsPerHalf = 7
): void {
  const safeTop = Math.max(yTop, ySpring + ry + 0.008);
  // Right spandrel (theta from 0 to PI/2)
  const rightPoly: Vec2[] = [
    [cx + halfSpan, ySpring],
    [cx + halfSpan, safeTop],
    [cx, safeTop],
  ];
  for (let i = segsPerHalf; i >= 0; i--) {
    const th = (i / segsPerHalf) * (Math.PI * 0.5);
    rightPoly.push([cx + rx * Math.cos(th), ySpring + ry * Math.sin(th)]);
  }
  addExtrudedProfileZ(b, zBack, zFront, rightPoly, true);

  // Left spandrel (theta from PI/2 to PI)
  const leftPoly: Vec2[] = [
    [cx, safeTop],
    [cx - halfSpan, safeTop],
    [cx - halfSpan, ySpring],
  ];
  for (let i = segsPerHalf; i >= 0; i--) {
    const th = Math.PI * 0.5 + ((segsPerHalf - i) / segsPerHalf) * (Math.PI * 0.5);
    leftPoly.push([cx + rx * Math.cos(th), ySpring + ry * Math.sin(th)]);
  }
  addExtrudedProfileZ(b, zBack, zFront, leftPoly, true);
}

// ============================================================================
// Shared 1990s Suburban Garage Door Sub-Assemblies
// ============================================================================

/**
 * Deep white wood/vinyl exterior garage jamb & header brick-mold trim casing,
 * perimeter flexible vinyl weatherstrip stop, stepped header drip-cap cornice,
 * and bottom rubber weatherstrip astragal.
 */
function addGarageOuterCasing(
  b: MeshBuilder,
  W: number,
  H: number,
  embedDepth: number,
  protrusionDepth: number,
  opts: { ornateHeader?: boolean } = {}
): { innerHalfW: number; leafBotY: number; leafTopY: number } {
  const hw = W * 0.5;
  const zBack = -embedDepth;
  const casingW = 0.095;
  const jambDepthW = 0.055;
  const innerHalfW = hw - casingW;
  const headBotY = H - 0.115;

  // 1. Left & Right stepped exterior brick-mold jamb casings + deep recessed jamb liners
  for (const s of [-1, 1]) {
    const xOuter = s * hw;
    const xInner = s * innerHalfW;
    const xStep = s * (innerHalfW + 0.032);
    const xLiner = s * (innerHalfW + jambDepthW);

    // Profiled exterior brick-mold casing extruded vertically from Y = 0 to headBotY + 0.015
    const jambXZ: Vec2[] = [
      [xOuter, zBack],
      [xOuter, 0.048],
      [xStep, 0.062],
      [xInner, 0.042],
      [xInner, -0.045],
      [xInner, zBack],
    ];
    addExtrudedProfileY(b, 0, headBotY + 0.015, jambXZ, true);

    // Inner weatherstrip vinyl seal flap tucked against garage door face (Z in [-0.092, -0.042])
    const wx0 = s < 0 ? xInner - 0.018 : xInner - 0.004;
    const wx1 = s < 0 ? xInner + 0.004 : xInner + 0.018;
    b.addBox(wx0, 0.02, -0.092, wx1, headBotY, -0.042);

    // Subtle molded base plinth shoe at bottom of jamb trim (Y in [0, 0.14]), flush with outer X
    const pcx = (xOuter + xInner) * 0.5;
    addFrontBeveledBlock(b, pcx, 0.07, 0.0, 0.074, casingW, 0.14, 0.008);
    void xLiner;
  }

  // 2. Stepped horizontal header casing + projecting water-shedding crown drip cap (Z up to protrusionDepth)
  const capZ = Math.min(protrusionDepth, 0.158);
  const headerYZ: Vec2[] = [
    [headBotY, zBack],
    [headBotY, 0.056],
    [headBotY + 0.032, 0.068],
    [headBotY + 0.058, 0.068],
    [headBotY + 0.072, capZ * 0.72],
    [headBotY + 0.092, capZ],
    [H - 0.006, capZ],
    [H, capZ - 0.014],
    [H, zBack],
  ];
  addExtrudedProfileX(b, -hw, hw, headerYZ, true);

  // Header vinyl top weatherstrip stop lip hugging top door section
  b.addBox(-innerHalfW, headBotY - 0.016, -0.092, innerHalfW, headBotY + 0.002, -0.042);

  // Optional crisp colonial corner header return blocks (flush with outer X)
  if (opts.ornateHeader) {
    for (const s of [-1, 1]) {
      const cx = s * (hw - casingW * 0.5);
      addFrontBeveledBlock(b, cx, headBotY + 0.036, 0.02, 0.088, casingW, 0.078, 0.008);
    }
  }

  // 3. Bottom rubber weatherstrip astragal cushion (Y in [0, 0.032], recessed at door plane)
  b.addBox(-innerHalfW - 0.006, 0.0, -0.142, innerHalfW + 0.006, 0.032, -0.092);

  return {
    innerHalfW,
    leafBotY: 0.032,
    leafTopY: headBotY - 0.004,
  };
}

/**
 * Sculpt a classic 1990s stamped/molded colonial recessed-and-beveled raised garage door panel.
 * Creates an outer recessed shadow cove border + proud central chamfered raised pillow.
 */
function addRaisedColonialGaragePanel(
  b: MeshBuilder,
  cx: number,
  cy: number,
  w: number,
  h: number,
  zFace: number,
  extraStep = false
): void {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const rimT = 0.022;
  const zRim = zFace + 0.011;

  // 4 outer recessed molding cove frame strips forming the recessed shadow pocket
  b.addBox(cx - hw, cy + hh - rimT, zFace - 0.002, cx + hw, cy + hh, zRim); // top rim
  b.addBox(cx - hw, cy - hh, zFace - 0.002, cx + hw, cy - hh + rimT, zRim); // bottom rim
  b.addBox(cx - hw, cy - hh + rimT, zFace - 0.002, cx - hw + rimT, cy + hh - rimT, zRim); // left rim
  b.addBox(cx + hw - rimT, cy - hh + rimT, zFace - 0.002, cx + hw, cy + hh - rimT, zRim); // right rim

  // Optional inner step fillet for single-car doors to enrich silhouette detail
  if (extraStep) {
    const pad = rimT + 0.014;
    addFrontBeveledBlock(b, cx, cy, zFace - 0.002, zFace + 0.012, w - pad * 2, h - pad * 2, 0.009);
    addFrontBeveledBlock(b, cx, cy, zFace + 0.01, zFace + 0.026, w - pad * 2 - 0.036, h - pad * 2 - 0.036, 0.014);
  } else {
    // Crisp central beveled raised colonial panel pillow
    const inset = rimT + 0.018;
    addFrontBeveledBlock(
      b,
      cx,
      cy,
      zFace - 0.002,
      zFace + 0.023,
      w - inset * 2,
      h - inset * 2,
      0.018
    );
  }
}

/**
 * Add horizontal garage section V-groove shadow astragal trim, decorative carriage lift handles,
 * center keyed T-handle lock, and subtle exterior decorative hinge straps.
 */
function addGarageHardwareAndSeams(
  b: MeshBuilder,
  innerHalfW: number,
  seamYs: readonly number[],
  zFace: number,
  opts: { isDouble: boolean; decorativeHandles?: boolean; strapHinges?: boolean }
): void {
  // Subtle overlapping horizontal section tongue-and-groove weather beads
  for (const sy of seamYs) {
    b.addBox(-innerHalfW, sy - 0.005, zFace - 0.002, innerHalfW, sy + 0.005, zFace + 0.006);
  }

  // Center keyed T-handle lock escutcheon on the second section (Y ~ 0.78)
  const lockY = seamYs[0] + 0.25;
  addFrontBeveledBlock(b, 0, lockY, zFace, zFace + 0.014, 0.052, 0.092, 0.005);
  addHorizontalCylinderZ(b, 0, lockY + 0.014, zFace + 0.012, zFace + 0.034, 0.011, 0.01, 6, true);
  // T-handle cross grip
  addHorizontalCylinderX(b, -0.044, 0.044, lockY + 0.014, zFace + 0.034, 0.008, 0.008, 6, true);

  // Twin low-profile bottom section lift handles (or heavier carriage handles on solid-panel door)
  const handleXs = opts.isDouble ? [-0.62, 0.62] : [-0.34, 0.34];
  const handleY = 0.28;
  for (const hx of handleXs) {
    if (opts.decorativeHandles) {
      // Ornate contoured vertical carriage pull handle with backing plate
      addFrontBeveledBlock(b, hx, handleY, zFace, zFace + 0.012, 0.044, 0.19, 0.005);
      addHorizontalCylinderZ(b, hx, handleY - 0.068, zFace + 0.01, zFace + 0.046, 0.009, 0.009, 6, true);
      addHorizontalCylinderZ(b, hx, handleY + 0.068, zFace + 0.01, zFace + 0.046, 0.009, 0.009, 6, true);
      b.addCylinder(hx, zFace + 0.046, handleY - 0.075, handleY + 0.075, 0.011, 0.011, 6, true, true);
    } else {
      // Standard recessed horizontal 1990s stamped steel lift grip handle
      addFrontBeveledBlock(b, hx, handleY, zFace, zFace + 0.01, 0.145, 0.042, 0.004);
      addHorizontalCylinderZ(b, hx - 0.052, handleY, zFace + 0.008, zFace + 0.036, 0.007, 0.007, 6, true);
      addHorizontalCylinderZ(b, hx + 0.052, handleY, zFace + 0.008, zFace + 0.036, 0.007, 0.007, 6, true);
      addHorizontalCylinderX(b, hx - 0.058, hx + 0.058, handleY, zFace + 0.036, 0.009, 0.009, 6, true);
    }
  }

  // Optional decorative carriage strap hinges on outer stiles at section seams
  if (opts.strapHinges) {
    for (const s of [-1, 1]) {
      for (const sy of [seamYs[0], seamYs[2]]) {
        const hx = s * (innerHalfW - 0.14);
        addFrontBeveledBlock(b, hx, sy, zFace, zFace + 0.012, 0.24, 0.046, 0.005);
        addHorizontalCylinderZ(b, s * (innerHalfW - 0.045), sy, zFace + 0.01, zFace + 0.022, 0.009, 0.007, 6, true);
        addHorizontalCylinderZ(b, s * (innerHalfW - 0.21), sy, zFace + 0.01, zFace + 0.022, 0.008, 0.006, 6, true);
      }
    }
  }
}

/**
 * Add an OPEN rectangular divided 4-pane (2x2 crossbar) garage window lite inside
 * `[cx - liteW/2, cx + liteW/2] x [yBot, yTop]`. NO opaque glass quad!
 */
function addGarageRectangular4PaneLite(
  b: MeshBuilder,
  cx: number,
  yBot: number,
  yTop: number,
  liteW: number,
  zBack: number,
  zFace: number,
  extraDetail = false
): void {
  const hw = liteW * 0.5;
  const cy = (yBot + yTop) * 0.5;
  const lh = yTop - yBot;
  const frameT = 0.024;
  const zFrameFront = zFace + 0.016;

  // Molded snap-in vinyl exterior perimeter bezel framing the OPEN rectangular aperture
  addFrontBeveledBlock(b, cx, yTop - frameT * 0.5, zBack, zFrameFront, liteW + 0.014, frameT, 0.006);
  addFrontBeveledBlock(b, cx, yBot + frameT * 0.5, zBack, zFrameFront, liteW + 0.014, frameT, 0.006);
  addFrontBeveledBlock(b, cx - hw + frameT * 0.5, cy, zBack, zFrameFront, frameT, lh - frameT * 1.9, 0.006);
  addFrontBeveledBlock(b, cx + hw - frameT * 0.5, cy, zBack, zFrameFront, frameT, lh - frameT * 1.9, 0.006);

  // Crisp 2x2 colonial muntin crossbars dividing the open glazing into 4 true open panes
  const muntinZ0 = zBack + 0.012;
  const muntinZ1 = zFace + 0.008;
  const clearW = liteW - frameT * 2 + 0.008;
  const clearH = lh - frameT * 2 + 0.008;
  // Horizontal crossbar
  addFrontBeveledBlock(b, cx, cy, muntinZ0, muntinZ1, clearW, 0.018, 0.004);
  // Vertical center muntin
  addFrontBeveledBlock(b, cx, cy, muntinZ0, muntinZ1, 0.018, clearH, 0.004);

  if (extraDetail) {
    // Crisp central muntin intersection bead + corner stop blocks
    addFrontBeveledBlock(b, cx, cy, muntinZ0, muntinZ1 + 0.004, 0.026, 0.026, 0.004);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        b.addBox(
          cx + sx * (hw - frameT - 0.014) - 0.007,
          cy + sy * (lh * 0.5 - frameT - 0.014) - 0.007,
          muntinZ0,
          cx + sx * (hw - frameT - 0.014) + 0.007,
          cy + sy * (lh * 0.5 - frameT - 0.014) + 0.007,
          muntinZ1
        );
      }
    }
  }
}

/**
 * Add an OPEN arched **sunburst** glass-lite frame inside `[cx - liteW/2, cx + liteW/2] x [yBot, yTop]`
 * with solid corner spandrels above the arch, molded arch rim, semicircular sunburst hub, and
 * 5 radiating spoke muntin bars. NO opaque glass quad!
 */
function addGarageArchedSunburstLite(
  b: MeshBuilder,
  cx: number,
  yBot: number,
  yTop: number,
  liteW: number,
  zBack: number,
  zFace: number
): void {
  const hw = liteW * 0.5;
  const lh = yTop - yBot;
  const ySpring = yBot + lh * 0.24;
  const rx = hw - 0.016;
  const ry = yTop - ySpring - 0.014;
  const zFrameFront = zFace + 0.016;

  // 1. Solid upper-corner spandrels above the arch so the arch cutout sits cleanly in the solid door panel
  addUpperArchSpandrels(b, cx, ySpring, yTop, hw, rx + 0.008, ry + 0.008, zBack, zFace, 3);

  // 2. Molded projecting arch rim bezel framing the curved aperture
  const archBezelRZ: Vec2[] = [
    [-0.014, zBack],
    [0.018, zBack],
    [0.012, zFrameFront],
    [-0.01, zFrameFront],
  ];
  addArchMoldingStrip(b, cx, ySpring, rx, ry, 0, Math.PI, 6, archBezelRZ, true, false);

  // 3. Straight bottom sill bezel & short vertical lower jamb beads below arch springline
  b.addBox(cx - hw - 0.005, yBot, zBack, cx + hw + 0.005, yBot + 0.024, zFrameFront);
  for (const s of [-1, 1]) {
    const jx0 = s < 0 ? cx - hw : cx + hw - 0.024;
    const jx1 = s < 0 ? cx - hw + 0.024 : cx + hw;
    b.addBox(jx0, yBot + 0.022, zBack, jx1, ySpring + 0.004, zFrameFront);
  }

  // 4. Inner semicircular sunburst hub ring centered at bottom of the lite
  const hubCy = yBot + 0.02;
  const hubRx = rx * 0.28;
  const hubRy = (yTop - hubCy) * 0.28;
  const hubZ0 = zBack + 0.012;
  const hubZ1 = zFace + 0.009;
  const hubProfileRZ: Vec2[] = [
    [-0.008, hubZ0],
    [0.008, hubZ0],
    [0.008, hubZ1],
    [-0.008, hubZ1],
  ];
  addArchMoldingStrip(b, cx, hubCy, hubRx, hubRy, 0, Math.PI, 4, hubProfileRZ, true, false);

  // 5. Five radiating sunburst spoke muntin bars fanning from inner hub to outer arch rim
  const spokeZ = (hubZ0 + hubZ1) * 0.5;
  const spokeCount = 5;
  for (let i = 0; i < spokeCount; i++) {
    const th = (Math.PI * (i + 1)) / (spokeCount + 1);
    const ct = Math.cos(th);
    const st = Math.sin(th);
    const p0: Vec3 = [cx + hubRx * ct, hubCy + hubRy * st, spokeZ];
    const p1: Vec3 = [cx + rx * ct, ySpring + ry * st, spokeZ];
    addOrientedBar(b, p0, p1, 0.007, 0.014, [0, 0, 1]);
  }
}

// ============================================================================
// 1. garage_sub90s_double_sunburst (4.88 x 2.15 x 0.34)
// ============================================================================

function buildGarageDoubleSunburst(): RawMeshData {
  const b = new MeshBuilder();
  const W = 4.88;
  const H = 2.15;
  const zBack = -0.145;
  const zFace = -0.098;

  const { innerHalfW, leafBotY, leafTopY } = addGarageOuterCasing(b, W, H, 0.18, 0.16, {
    ornateHeader: true,
  });

  const totalH = leafTopY - leafBotY;
  const secH = totalH / 4;
  const cols = 4;
  const doorW = innerHalfW * 2;
  const colStep = doorW / cols;

  // Lower 3 horizontal sections: solid door slabs + 4 columns of raised beveled colonial panels
  for (let row = 0; row < 3; row++) {
    const y0 = leafBotY + row * secH + 0.003;
    const y1 = leafBotY + (row + 1) * secH - 0.003;
    const cy = (y0 + y1) * 0.5;
    b.addBox(-innerHalfW, y0, zBack, innerHalfW, y1, zFace);

    const panW = colStep - 0.18;
    const panH = secH - 0.13;
    for (let c = 0; c < cols; c++) {
      const cx = -innerHalfW + (c + 0.5) * colStep;
      addRaisedColonialGaragePanel(b, cx, cy, panW, panH, zFace, false);
    }
  }

  // Top horizontal section (row 3): 4 OPEN arched sunburst glass-lite apertures!
  const topY0 = leafBotY + 3 * secH + 0.003;
  const topY1 = leafTopY;
  const liteBotY = topY0 + 0.068;
  const liteTopY = topY1 - 0.056;
  const liteW = colStep - 0.21;

  // Solid bottom & top rails of top section
  b.addBox(-innerHalfW, topY0, zBack, innerHalfW, liteBotY, zFace);
  b.addBox(-innerHalfW, liteTopY, zBack, innerHalfW, topY1, zFace);

  // 5 solid vertical stiles framing the 4 open arched sunburst lites
  for (let i = 0; i <= cols; i++) {
    const sx0 = i === 0 ? -innerHalfW : -innerHalfW + (i - 0.5) * colStep + liteW * 0.5;
    const sx1 = i === cols ? innerHalfW : -innerHalfW + (i + 0.5) * colStep - liteW * 0.5;
    b.addBox(sx0, liteBotY, zBack, sx1, liteTopY, zFace);
  }

  // 4 arched sunburst glass-lite frames with radiating spokes
  for (let c = 0; c < cols; c++) {
    const cx = -innerHalfW + (c + 0.5) * colStep;
    addGarageArchedSunburstLite(b, cx, liteBotY, liteTopY, liteW, zBack, zFace);
  }

  addGarageHardwareAndSeams(
    b,
    innerHalfW,
    [leafBotY + secH, leafBotY + 2 * secH, leafBotY + 3 * secH],
    zFace,
    { isDouble: true, decorativeHandles: false, strapHinges: false }
  );

  return b.build();
}

// ============================================================================
// 2. garage_sub90s_double_colonial_lites (4.88 x 2.15 x 0.34)
// ============================================================================

function buildGarageDoubleColonialLites(): RawMeshData {
  const b = new MeshBuilder();
  const W = 4.88;
  const H = 2.15;
  const zBack = -0.145;
  const zFace = -0.098;

  const { innerHalfW, leafBotY, leafTopY } = addGarageOuterCasing(b, W, H, 0.18, 0.16, {
    ornateHeader: true,
  });

  const totalH = leafTopY - leafBotY;
  const secH = totalH / 4;
  const cols = 4;
  const doorW = innerHalfW * 2;
  const colStep = doorW / cols;

  // Lower 3 rows: solid sectional slabs + 4 columns of raised beveled colonial panels
  for (let row = 0; row < 3; row++) {
    const y0 = leafBotY + row * secH + 0.003;
    const y1 = leafBotY + (row + 1) * secH - 0.003;
    const cy = (y0 + y1) * 0.5;
    b.addBox(-innerHalfW, y0, zBack, innerHalfW, y1, zFace);

    const panW = colStep - 0.18;
    const panH = secH - 0.13;
    for (let c = 0; c < cols; c++) {
      const cx = -innerHalfW + (c + 0.5) * colStep;
      addRaisedColonialGaragePanel(b, cx, cy, panW, panH, zFace, false);
    }
  }

  // Top row (row 3): 4 wide rectangular OPEN divided 4-pane glass lites!
  const topY0 = leafBotY + 3 * secH + 0.003;
  const topY1 = leafTopY;
  const liteBotY = topY0 + 0.074;
  const liteTopY = topY1 - 0.068;
  const liteW = colStep - 0.21;

  // Solid top & bottom rails
  b.addBox(-innerHalfW, topY0, zBack, innerHalfW, liteBotY, zFace);
  b.addBox(-innerHalfW, liteTopY, zBack, innerHalfW, topY1, zFace);

  // 5 solid vertical stiles framing the 4 open rectangular apertures
  for (let i = 0; i <= cols; i++) {
    const sx0 = i === 0 ? -innerHalfW : -innerHalfW + (i - 0.5) * colStep + liteW * 0.5;
    const sx1 = i === cols ? innerHalfW : -innerHalfW + (i + 0.5) * colStep - liteW * 0.5;
    b.addBox(sx0, liteBotY, zBack, sx1, liteTopY, zFace);
  }

  // 4 open rectangular 4-pane glass lites with crisp muntin crossbars
  for (let c = 0; c < cols; c++) {
    const cx = -innerHalfW + (c + 0.5) * colStep;
    addGarageRectangular4PaneLite(b, cx, liteBotY, liteTopY, liteW, zBack, zFace, true);
  }

  addGarageHardwareAndSeams(
    b,
    innerHalfW,
    [leafBotY + secH, leafBotY + 2 * secH, leafBotY + 3 * secH],
    zFace,
    { isDouble: true, decorativeHandles: false, strapHinges: false }
  );

  return b.build();
}

// ============================================================================
// 3. garage_sub90s_double_solid_panel (4.88 x 2.15 x 0.32)
// ============================================================================

function buildGarageDoubleSolidPanel(): RawMeshData {
  const b = new MeshBuilder();
  const W = 4.88;
  const H = 2.15;
  const zBack = -0.145;
  const zFace = -0.098;

  const { innerHalfW, leafBotY, leafTopY } = addGarageOuterCasing(b, W, H, 0.18, 0.14, {
    ornateHeader: false,
  });

  const totalH = leafTopY - leafBotY;
  const secH = totalH / 4;
  const cols = 4;
  const doorW = innerHalfW * 2;
  const colStep = doorW / cols;

  // All 4 rows: solid sectional slabs + 4 columns of raised beveled colonial panels (16 total)
  for (let row = 0; row < 4; row++) {
    const y0 = leafBotY + row * secH + 0.003;
    const y1 = leafBotY + (row + 1) * secH - 0.003;
    const cy = (y0 + y1) * 0.5;
    b.addBox(-innerHalfW, y0, zBack, innerHalfW, y1, zFace);

    const panW = colStep - 0.18;
    const panH = secH - 0.13;
    for (let c = 0; c < cols; c++) {
      const cx = -innerHalfW + (c + 0.5) * colStep;
      addRaisedColonialGaragePanel(b, cx, cy, panW, panH, zFace, false);
    }
  }

  addGarageHardwareAndSeams(
    b,
    innerHalfW,
    [leafBotY + secH, leafBotY + 2 * secH, leafBotY + 3 * secH],
    zFace,
    { isDouble: true, decorativeHandles: true, strapHinges: true }
  );

  return b.build();
}

// ============================================================================
// 4. garage_sub90s_single_raised_panel (2.50 x 2.15 x 0.32)
// ============================================================================

function buildGarageSingleRaisedPanel(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.5;
  const H = 2.15;
  const zBack = -0.145;
  const zFace = -0.098;

  const { innerHalfW, leafBotY, leafTopY } = addGarageOuterCasing(b, W, H, 0.18, 0.14, {
    ornateHeader: true,
  });

  const totalH = leafTopY - leafBotY;
  const secH = totalH / 4;
  const cols = 2;
  const doorW = innerHalfW * 2;
  const colStep = doorW / cols;

  // Lower 3 rows: 2 columns of double-stepped raised beveled colonial panels (6 total)
  for (let row = 0; row < 3; row++) {
    const y0 = leafBotY + row * secH + 0.003;
    const y1 = leafBotY + (row + 1) * secH - 0.003;
    const cy = (y0 + y1) * 0.5;
    b.addBox(-innerHalfW, y0, zBack, innerHalfW, y1, zFace);

    const panW = colStep - 0.19;
    const panH = secH - 0.13;
    for (let c = 0; c < cols; c++) {
      const cx = -innerHalfW + (c + 0.5) * colStep;
      addRaisedColonialGaragePanel(b, cx, cy, panW, panH, zFace, true);
    }
  }

  // Top row (row 3): 2 OPEN rectangular 4-pane glass lites!
  const topY0 = leafBotY + 3 * secH + 0.003;
  const topY1 = leafTopY;
  const liteBotY = topY0 + 0.072;
  const liteTopY = topY1 - 0.066;
  const liteW = colStep - 0.21;

  // Solid bottom & top rails
  b.addBox(-innerHalfW, topY0, zBack, innerHalfW, liteBotY, zFace);
  b.addBox(-innerHalfW, liteTopY, zBack, innerHalfW, topY1, zFace);

  // 3 solid vertical stiles framing the 2 open rectangular 4-pane lites
  for (let i = 0; i <= cols; i++) {
    const sx0 = i === 0 ? -innerHalfW : -innerHalfW + (i - 0.5) * colStep + liteW * 0.5;
    const sx1 = i === cols ? innerHalfW : -innerHalfW + (i + 0.5) * colStep - liteW * 0.5;
    b.addBox(sx0, liteBotY, zBack, sx1, liteTopY, zFace);
  }

  for (let c = 0; c < cols; c++) {
    const cx = -innerHalfW + (c + 0.5) * colStep;
    addGarageRectangular4PaneLite(b, cx, liteBotY, liteTopY, liteW, zBack, zFace, true);
  }

  addGarageHardwareAndSeams(
    b,
    innerHalfW,
    [leafBotY + secH, leafBotY + 2 * secH, leafBotY + 3 * secH],
    zFace,
    { isDouble: false, decorativeHandles: true, strapHinges: true }
  );

  return b.build();
}

// ============================================================================
// Shared 1990s Suburban Entry Door Sub-Assemblies
// ============================================================================

/** Sloped aluminum/oak entry threshold sill resting cleanly on `Y = 0`. */
function addEntryThresholdSill(
  b: MeshBuilder,
  W: number,
  zBack: number,
  zFront: number
): void {
  const hw = W * 0.5;
  const sillYZ: Vec2[] = [
    [0.0, zBack],
    [0.0, zFront],
    [0.016, zFront],
    [0.032, zFront - 0.045],
    [0.04, -0.04],
    [0.04, zBack],
  ];
  addExtrudedProfileX(b, -hw, hw, sillYZ, true);
}

/** Realistic 1990s brass entry lever handle + deadbolt rosette + beveled escutcheon backplate. */
function addEntryHandleset(
  b: MeshBuilder,
  hx: number,
  handleY: number,
  zFace: number,
  leverDir: -1 | 1,
  ornate = false
): void {
  // Beveled escutcheon backplate
  addFrontBeveledBlock(b, hx, handleY + 0.02, zFace, zFace + 0.012, 0.056, ornate ? 0.28 : 0.21, 0.005);

  // Upper deadbolt cylinder rosette
  const boltY = handleY + (ornate ? 0.105 : 0.082);
  addHorizontalCylinderZ(b, hx, boltY, zFace + 0.01, zFace + 0.032, 0.024, 0.021, 10, true);
  addHorizontalCylinderZ(b, hx, boltY, zFace + 0.03, zFace + 0.038, 0.013, 0.012, 8, true);

  if (ornate) {
    // Vertical brass handleset thumb-latch grip bar
    addHorizontalCylinderZ(b, hx, handleY + 0.01, zFace + 0.01, zFace + 0.064, 0.011, 0.01, 8, true);
    addHorizontalCylinderZ(b, hx, handleY - 0.105, zFace + 0.01, zFace + 0.064, 0.011, 0.01, 8, true);
    b.addCylinder(hx, zFace + 0.064, handleY - 0.115, handleY + 0.02, 0.012, 0.012, 8, true, true);
  } else {
    // Classic 1990s horizontal brass lever handle
    addHorizontalCylinderZ(b, hx, handleY - 0.022, zFace + 0.01, zFace + 0.056, 0.022, 0.014, 10, true);
    const lx0 = Math.min(hx, hx + leverDir * 0.105);
    const lx1 = Math.max(hx, hx + leverDir * 0.105);
    addHorizontalCylinderX(b, lx0, lx1, handleY - 0.022, zFace + 0.056, 0.01, 0.009, 8, true);
  }
}

/**
 * Wide semicircular/elliptical spoked fanlight transom spanning `[-innerHalfW, +innerHalfW] x [yBot, yTop]`.
 * Leaves all glazed wedges between the spokes 100% OPEN!
 */
function addSpokedFanlightTransom(
  b: MeshBuilder,
  innerHalfW: number,
  yBot: number,
  yTop: number,
  zBack: number,
  zFront: number,
  spokeCount: number,
  withKeystone = false
): void {
  const rx = innerHalfW - 0.018;
  const ry = yTop - yBot - 0.018;

  // Solid corner spandrel cheeks above the curved arch
  addUpperArchSpandrels(b, 0, yBot, yTop, innerHalfW, rx + 0.008, ry + 0.008, zBack, zFront, 8);

  // Outer molded arch casing rim
  const archProfileRZ: Vec2[] = [
    [-0.014, zBack],
    [0.022, zBack],
    [0.022, zFront + 0.012],
    [0.01, zFront + 0.028],
    [-0.008, zFront + 0.028],
    [-0.014, zFront + 0.008],
  ];
  addArchMoldingStrip(b, 0, yBot, rx, ry, 0, Math.PI, 14, archProfileRZ, true, false);

  // Inner sunburst fanlight hub ring at bottom-center of transom
  const hubRx = rx * 0.24;
  const hubRy = ry * 0.34;
  const mZ0 = zBack + 0.03;
  const mZ1 = zFront - 0.015;
  const hubProfileRZ: Vec2[] = [
    [-0.01, mZ0],
    [0.01, mZ0],
    [0.01, mZ1],
    [-0.01, mZ1],
  ];
  addArchMoldingStrip(b, 0, yBot + 0.006, hubRx, hubRy, 0, Math.PI, 8, hubProfileRZ, true, false);

  // Radiating fanlight spoke muntin bars
  const spokeZ = (mZ0 + mZ1) * 0.5;
  for (let i = 0; i < spokeCount; i++) {
    const th = (Math.PI * (i + 1)) / (spokeCount + 1);
    const ct = Math.cos(th);
    const st = Math.sin(th);
    const p0: Vec3 = [hubRx * ct, yBot + 0.006 + hubRy * st, spokeZ];
    const p1: Vec3 = [rx * ct, yBot + ry * st, spokeZ];
    addOrientedBar(b, p0, p1, 0.008, 0.016, [0, 0, 1]);
  }

  // Optional proud central keystone block at arch crown
  if (withKeystone) {
    const ksXY: Vec2[] = [
      [-0.044, yTop - 0.055],
      [0.044, yTop - 0.055],
      [0.068, yTop + 0.045],
      [-0.068, yTop + 0.045],
    ];
    addExtrudedProfileZ(b, zFront - 0.01, zFront + 0.068, ksXY, true);
  }
}

/**
 * Add a vertical sidelight unit (`[x0, x1] x [yBot, yTop]`) with raised lower kick-panel
 * and stacked OPEN glass panes above (`paneCount` panes separated by horizontal muntins).
 */
function addSuburbanSidelight(
  b: MeshBuilder,
  x0: number,
  x1: number,
  yBot: number,
  yTop: number,
  splitY: number,
  zBack: number,
  zFront: number,
  paneCount: number
): void {
  const cx = (x0 + x1) * 0.5;
  const sw = x1 - x0;
  const stileT = 0.032;

  // Left & right full-height sidelight stiles
  b.addBox(x0, yBot, zBack, x0 + stileT, yTop, zFront);
  b.addBox(x1 - stileT, yBot, zBack, x1, yTop, zFront);
  // Bottom rail, lock/mid rail, and top rail
  b.addBox(x0, yBot, zBack, x1, yBot + 0.095, zFront);
  b.addBox(x0, splitY - 0.045, zBack, x1, splitY + 0.03, zFront);
  b.addBox(x0, yTop - 0.045, zBack, x1, yTop, zFront);

  // Solid lower kick-panel backing + raised beveled panel on both exterior & interior
  const panBot = yBot + 0.095;
  const panTop = splitY - 0.045;
  const panCy = (panBot + panTop) * 0.5;
  const panH = panTop - panBot;
  const panW = sw - stileT * 2;
  const midZ = (zBack + zFront) * 0.5;
  b.addBox(x0 + stileT, panBot, midZ - 0.012, x1 - stileT, panTop, midZ + 0.012);
  addFrontBeveledBlock(b, cx, panCy, midZ + 0.01, zFront + 0.008, panW - 0.036, panH - 0.045, 0.012);

  // Upper OPEN glazing aperture: perimeter glazing bead + crisp horizontal muntins (NO glass quad!)
  const glBot = splitY + 0.03;
  const glTop = yTop - 0.045;
  const glH = glTop - glBot;
  const clearW = sw - stileT * 2 + 0.006;

  // Crisp exterior perimeter glazing stop beads
  b.addBox(x0 + stileT - 0.004, glBot, zFront - 0.018, x1 - stileT + 0.004, glBot + 0.014, zFront + 0.005);
  b.addBox(x0 + stileT - 0.004, glTop - 0.014, zFront - 0.018, x1 - stileT + 0.004, glTop, zFront + 0.005);

  // Horizontal muntin bars dividing into `paneCount` stacked open panes
  for (let i = 1; i < paneCount; i++) {
    const my = glBot + (glH * i) / paneCount;
    addFrontBeveledBlock(b, cx, my, midZ - 0.012, midZ + 0.016, clearW, 0.016, 0.004);
  }
}

// ============================================================================
// 5. door_sub90s_oval_glass_sidelights (1.85 x 2.35 x 0.36)
// ============================================================================

function buildDoorOvalGlassSidelights(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.85;
  const H = 2.35;
  const hw = W * 0.5;
  const zBack = -0.2;

  // 1. Entry threshold sill resting on Y = 0
  addEntryThresholdSill(b, W - 0.04, zBack + 0.02, 0.11);

  // 2. Flat colonial exterior side casings + recessed jamb liners (Y in [0, 2.27])
  const casingW = 0.095;
  const innerHalfW = hw - casingW;
  const transomBotY = 1.94;
  const transomBarTopY = 2.0;
  const headBotY = 2.265;

  for (const s of [-1, 1]) {
    const xOuter = s * hw;
    const xInner = s * innerHalfW;
    const xStep = s * (innerHalfW + 0.026);
    const jambXZ: Vec2[] = [
      [xOuter, zBack],
      [xOuter, 0.052],
      [xStep, 0.064],
      [xInner, 0.044],
      [xInner, zBack],
    ];
    addExtrudedProfileY(b, 0.0, headBotY + 0.01, jambXZ, true);
    // Colonial plinth base block (flush with outer X)
    addFrontBeveledBlock(b, (xOuter + xInner) * 0.5, 0.075, 0.0, 0.076, casingW, 0.15, 0.008);
  }

  // Stepped colonial head casing + projecting crown drip cap (Z up to +0.16)
  const headYZ: Vec2[] = [
    [headBotY, zBack],
    [headBotY, 0.058],
    [headBotY + 0.028, 0.074],
    [headBotY + 0.052, 0.125],
    [H - 0.008, 0.158],
    [H, 0.142],
    [H, zBack],
  ];
  addExtrudedProfileX(b, -hw, hw, headYZ, true);

  // Horizontal transom mullion bar separating door + sidelights from overhead fanlight
  const transomBarYZ: Vec2[] = [
    [transomBotY, zBack + 0.01],
    [transomBotY, 0.046],
    [transomBotY + 0.022, 0.064],
    [transomBarTopY - 0.014, 0.064],
    [transomBarTopY, 0.044],
    [transomBarTopY, zBack + 0.01],
  ];
  addExtrudedProfileX(b, -innerHalfW, innerHalfW, transomBarYZ, true);

  // 3. Two vertical mullion posts separating central front door ([-0.45, +0.45]) from twin sidelights
  const doorHalfW = 0.445;
  const mullionW = 0.052;
  for (const s of [-1, 1]) {
    const mx = s * (doorHalfW + mullionW * 0.5);
    b.addBox(mx - mullionW * 0.5, 0.036, zBack + 0.015, mx + mullionW * 0.5, transomBotY, 0.028);
    // Molded exterior mullion bead
    addFrontBeveledBlock(b, mx, (0.036 + transomBotY) * 0.5, 0.022, 0.048, 0.038, transomBotY - 0.04, 0.006);
  }

  // 4. Centered 6-panel style front door with sculpted OPEN OVAL GLASS INSERT (Y in [0.04, 1.94])
  const dZ0 = -0.132;
  const dZ1 = -0.076;
  const dMidZ = (dZ0 + dZ1) * 0.5;
  const dBot = 0.04;
  const dSplitY = 0.94;
  const dTop = transomBotY;

  // Lower solid door half: outer stiles, bottom rail, lock rail, center stile, and twin raised colonial panels
  b.addBox(-doorHalfW, dBot, dZ0, doorHalfW, dSplitY, dZ1);
  // Twin vertical lower raised beveled panels (left & right)
  for (const s of [-1, 1]) {
    const px = s * 0.195;
    const pCy = (dBot + 0.16 + dSplitY - 0.09) * 0.5;
    const pW = 0.255;
    const pH = dSplitY - dBot - 0.25;
    // Recessed outer cove molding strip frame + proud raised beveled pillow
    addRaisedColonialGaragePanel(b, px, pCy, pW, pH, dZ1, false);
  }
  // Protective brass kickplate along bottom exterior of door
  addFrontBeveledBlock(b, 0, dBot + 0.082, dZ1 - 0.002, dZ1 + 0.012, doorHalfW * 2 - 0.04, 0.135, 0.004);

  // Upper door half (Y in [0.94, 1.94]): TRUE OPEN OVAL GLASS APERTURE!
  // 4 watertight corner spandrel polygons surrounding elliptical cutout (center (0, 1.44), rx = 0.215, ry = 0.365)
  const ovalCy = 1.44;
  const ovalRx = 0.215;
  const ovalRy = 0.365;
  const qSegs = 6;

  // Helper to emit each quadrant spandrel around the ellipse
  const emitOvalSpandrel = (sx: -1 | 1, sy: -1 | 1) => {
    const xEdge = sx * doorHalfW;
    const yEdge = sy > 0 ? dTop : dSplitY;
    const poly: Vec2[] = [
      [0, yEdge],
      [xEdge, yEdge],
      [xEdge, ovalCy],
    ];
    // Trace ellipse from horizontal axis (0 or PI) to vertical axis (PI/2 or 3*PI/2)
    const aStart = sx > 0 ? 0 : Math.PI;
    const aEnd = sy > 0 ? Math.PI * 0.5 : sx > 0 ? -Math.PI * 0.5 : Math.PI * 1.5;
    for (let i = 0; i <= qSegs; i++) {
      const a = aStart + ((aEnd - aStart) * i) / qSegs;
      poly.push([ovalRx * Math.cos(a), ovalCy + ovalRy * Math.sin(a)]);
    }
    addExtrudedProfileZ(b, dZ0, dZ1, poly, true);
  };
  emitOvalSpandrel(1, 1);
  emitOvalSpandrel(-1, 1);
  emitOvalSpandrel(1, -1);
  emitOvalSpandrel(-1, -1);

  // Sculpted projecting molded oval glass bezel frame (closed elliptical loop, 24 segments)
  const ovalBezelRZ: Vec2[] = [
    [-0.012, dZ0 - 0.012],
    [0.028, dZ0 - 0.012],
    [0.036, dZ0],
    [0.036, dZ1],
    [0.026, dZ1 + 0.018],
    [0.008, dZ1 + 0.026],
    [-0.008, dZ1 + 0.022],
    [-0.012, dZ1 + 0.006],
  ];
  addArchMoldingStrip(b, 0, ovalCy, ovalRx, ovalRy, 0, Math.PI * 2, 24, ovalBezelRZ, false, true);

  // Delicate slim 1990s leaded-glass brass caming diamond accent inside open oval (leaves 90%+ open!)
  const camZ = dMidZ;
  const dTopPt: Vec3 = [0, ovalCy + ovalRy * 0.62, camZ];
  const dBotPt: Vec3 = [0, ovalCy - ovalRy * 0.62, camZ];
  const dLeftPt: Vec3 = [-ovalRx * 0.58, ovalCy, camZ];
  const dRightPt: Vec3 = [ovalRx * 0.58, ovalCy, camZ];
  addOrientedBar(b, dTopPt, dRightPt, 0.005, 0.008, [0, 0, 1]);
  addOrientedBar(b, dRightPt, dBotPt, 0.005, 0.008, [0, 0, 1]);
  addOrientedBar(b, dBotPt, dLeftPt, 0.005, 0.008, [0, 0, 1]);
  addOrientedBar(b, dLeftPt, dTopPt, 0.005, 0.008, [0, 0, 1]);
  // Short radial tie-bars connecting diamond tips to oval frame
  addOrientedBar(b, dTopPt, [0, ovalCy + ovalRy, camZ], 0.005, 0.008, [0, 0, 1]);
  addOrientedBar(b, dBotPt, [0, ovalCy - ovalRy, camZ], 0.005, 0.008, [0, 0, 1]);
  addOrientedBar(b, dLeftPt, [-ovalRx, ovalCy, camZ], 0.005, 0.008, [0, 0, 1]);
  addOrientedBar(b, dRightPt, [ovalRx, ovalCy, camZ], 0.005, 0.008, [0, 0, 1]);

  // Brass lever handle & deadbolt on right door stile
  addEntryHandleset(b, doorHalfW - 0.068, 0.96, dZ1, -1, false);

  // 5. Twin tall 4-pane open-glazed sidelights with raised lower panels
  const sideInner = doorHalfW + mullionW;
  const sideOuter = innerHalfW;
  addSuburbanSidelight(b, -sideOuter, -sideInner, dBot, transomBotY, 0.72, dZ0, dZ1, 4);
  addSuburbanSidelight(b, sideInner, sideOuter, dBot, transomBotY, 0.72, dZ0, dZ1, 4);

  // 6. Wide semicircular/elliptical spoked fanlight transom overhead (OPEN glazing!)
  addSpokedFanlightTransom(b, innerHalfW, transomBarTopY, headBotY, dZ0, -0.02, 7, false);

  return b.build();
}

// ============================================================================
// 6. door_sub90s_colonial_fanlight_pair (1.95 x 2.40 x 0.38)
// ============================================================================

function buildDoorColonialFanlightPair(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.95;
  const H = 2.4;
  const hw = W * 0.5;
  const zBack = -0.2;

  // 1. Sloped entry threshold sill
  addEntryThresholdSill(b, W - 0.02, zBack + 0.02, 0.12);

  // 2. Fluted classical side pilasters (left & right, X outer to inner = 0.195m wide)
  const pilW = 0.195;
  const innerHalfW = hw - pilW;
  const transomBotY = 1.96;
  const transomTopY = 2.025;
  const entabBotY = 2.29;

  for (const s of [-1, 1]) {
    const xOuter = s * hw;
    const xInner = s * innerHalfW;
    const cx = (xOuter + xInner) * 0.5;

    // Recessed jamb liner backing
    const lx0 = Math.min(xOuter, xInner);
    const lx1 = Math.max(xOuter, xInner);
    b.addBox(lx0, 0.0, zBack, lx1, entabBotY + 0.01, 0.02);

    // Classical plinth base block (Y in [0, 0.22])
    addFrontBeveledBlock(b, cx, 0.11, 0.0, 0.105, pilW, 0.22, 0.01);
    addFrontBeveledBlock(b, cx, 0.232, 0.0, 0.095, pilW - 0.014, 0.028, 0.006);

    // Fluted pilaster shaft with 3 crisp recessed vertical flutes (Y in [0.246, 1.92])
    const fMin = cx - 0.078;
    const fMax = cx + 0.078;
    const zBase = 0.02;
    const zRib = 0.088;
    const zFlute = 0.064;
    const shaftXZ: Vec2[] = [
      [fMin, zBase],
      [fMin, zRib],
      [fMin + 0.022, zRib],
      [fMin + 0.026, zFlute],
      [fMin + 0.048, zFlute],
      [fMin + 0.052, zRib],
      [fMin + 0.066, zRib],
      [fMin + 0.07, zFlute],
      [fMin + 0.086, zFlute],
      [fMin + 0.09, zRib],
      [fMin + 0.104, zRib],
      [fMin + 0.108, zFlute],
      [fMin + 0.13, zFlute],
      [fMin + 0.134, zRib],
      [fMax, zRib],
      [fMax, zBase],
    ];
    addExtrudedProfileY(b, 0.246, 1.92, shaftXZ, true);

    // Molded Doric/colonial pilaster necking & stepped capital (Y in [1.92, 2.04])
    addFrontBeveledBlock(b, cx, 1.94, 0.0, 0.102, pilW - 0.01, 0.036, 0.007);
    addFrontBeveledBlock(b, cx, 1.985, 0.0, 0.118, pilW, 0.052, 0.008);
    // Upper pilaster extension flanking arched transom
    addFrontBeveledBlock(b, cx, 2.155, 0.0, 0.086, pilW - 0.012, 0.27, 0.008);
  }

  // 3. Horizontal transom bar with petite dentil molding beneath
  const transomBarYZ: Vec2[] = [
    [transomBotY, zBack + 0.01],
    [transomBotY, 0.062],
    [transomBotY + 0.024, 0.084],
    [transomTopY - 0.012, 0.084],
    [transomTopY, 0.06],
    [transomTopY, zBack + 0.01],
  ];
  addExtrudedProfileX(b, -innerHalfW, innerHalfW, transomBarYZ, true);

  // Crisp dentils tucked beneath transom beam
  const dentilN = 9;
  for (let i = 0; i < dentilN; i++) {
    const dx = -innerHalfW + 0.1 + ((innerHalfW * 2 - 0.2) * i) / (dentilN - 1);
    b.addBox(dx - 0.018, transomBotY - 0.022, 0.018, dx + 0.018, transomBotY + 0.002, 0.056);
  }

  // 4. Projecting Neo-Eclectic entablature lintel cornice overhead (Y in [2.29, 2.40], Z up to +0.18)
  const corniceYZ: Vec2[] = [
    [entabBotY, zBack],
    [entabBotY, 0.082],
    [entabBotY + 0.032, 0.105],
    [entabBotY + 0.062, 0.155],
    [H - 0.01, 0.18],
    [H, 0.162],
    [H, zBack],
  ];
  addExtrudedProfileX(b, -hw, hw, corniceYZ, true);

  // 5. Twin double front entry doors (X in [-innerHalfW, -0.008] and [+0.008, +innerHalfW])
  const dZ0 = -0.138;
  const dZ1 = -0.078;
  const dMidZ = (dZ0 + dZ1) * 0.5;
  const dBot = 0.04;
  const dTop = transomBotY;
  const lockTopY = 0.92;
  const stileW = 0.088;

  for (const s of [-1, 1]) {
    const xInner = s * 0.008;
    const xOuter = s * innerHalfW;
    const xMin = Math.min(xInner, xOuter);
    const xMax = Math.max(xInner, xOuter);
    const lcx = (xMin + xMax) * 0.5;
    const leafW = xMax - xMin;

    // Outer & inner vertical stiles (full height)
    b.addBox(xMin, dBot, dZ0, xMin + stileW, dTop, dZ1);
    b.addBox(xMax - stileW, dBot, dZ0, xMax, dTop, dZ1);
    // Bottom rail, lock rail, top rail
    b.addBox(xMin + stileW, dBot, dZ0, xMax - stileW, dBot + 0.16, dZ1);
    b.addBox(xMin + stileW, lockTopY - 0.11, dZ0, xMax - stileW, lockTopY, dZ1);
    b.addBox(xMin + stileW, dTop - 0.095, dZ0, xMax - stileW, dTop, dZ1);

    // Lower solid double-beveled raised panel (Y in [dBot + 0.16, lockTopY - 0.11])
    const panBot = dBot + 0.16;
    const panTop = lockTopY - 0.11;
    const panCy = (panBot + panTop) * 0.5;
    const panW = leafW - stileW * 2;
    const panH = panTop - panBot;
    b.addBox(xMin + stileW, panBot, dMidZ - 0.014, xMax - stileW, panTop, dMidZ + 0.014);
    // Double-beveled raised panel (outer bolection step + inner proud chamfered pillow)
    addFrontBeveledBlock(b, lcx, panCy, dMidZ + 0.012, dZ1 + 0.012, panW - 0.024, panH - 0.028, 0.012);
    addFrontBeveledBlock(b, lcx, panCy, dZ1 + 0.01, dZ1 + 0.028, panW - 0.095, panH - 0.105, 0.016);

    // Protective brass kickplate
    addFrontBeveledBlock(b, lcx, dBot + 0.075, dZ1 - 0.002, dZ1 + 0.011, leafW - 0.04, 0.125, 0.004);

    // Upper tall 6-pane OPEN glass aperture (Y in [lockTopY, dTop - 0.095]) — 2 cols x 3 rows!
    const glBot = lockTopY;
    const glTop = dTop - 0.095;
    const glH = glTop - glBot;
    const clearW = leafW - stileW * 2;
    const glCy = (glBot + glTop) * 0.5;

    // Perimeter glazing stop molding around the open glass aperture
    addFrontBeveledBlock(b, lcx, glBot + 0.01, dZ0 + 0.008, dZ1 + 0.01, clearW + 0.016, 0.02, 0.005);
    addFrontBeveledBlock(b, lcx, glTop - 0.01, dZ0 + 0.008, dZ1 + 0.01, clearW + 0.016, 0.02, 0.005);
    // 1 vertical center muntin + 2 horizontal muntins = 6 open panes
    addFrontBeveledBlock(b, lcx, glCy, dMidZ - 0.012, dMidZ + 0.018, 0.018, glH, 0.004);
    for (const frac of [1 / 3, 2 / 3]) {
      const my = glBot + glH * frac;
      addFrontBeveledBlock(b, lcx, my, dMidZ - 0.012, dMidZ + 0.018, clearW + 0.004, 0.018, 0.004);
    }

    // Ornate vertical brass handleset flanking center astragal
    addEntryHandleset(b, s * 0.068, 0.96, dZ1, s < 0 ? -1 : 1, true);
  }

  // Center meeting astragal strip between double leaves
  addFrontBeveledBlock(b, 0, (dBot + dTop) * 0.5, dZ1 - 0.004, dZ1 + 0.018, 0.032, dTop - dBot, 0.005);

  // 6. Wide arched sunburst transom overhead with proud central keystone (OPEN glazing!)
  addSpokedFanlightTransom(b, innerHalfW, transomTopY, entabBotY, dZ0, 0.02, 7, true);

  return b.build();
}

// ============================================================================
// 7. door_sub90s_craftsman_sidelights (1.75 x 2.25 x 0.34)
// ============================================================================

function buildDoorCraftsmanSidelights(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.75;
  const H = 2.25;
  const hw = W * 0.5;
  const zBack = -0.18;

  // 1. Sloped oak/aluminum entry threshold sill
  addEntryThresholdSill(b, W - 0.04, zBack + 0.02, 0.1);

  // 2. Clean craftsman wide flat side casings + recessed jamb liners
  const casingW = 0.105;
  const innerHalfW = hw - casingW;
  const headBotY = 2.085;

  for (const s of [-1, 1]) {
    const xOuter = s * hw;
    const xInner = s * innerHalfW;
    const cx = (xOuter + xInner) * 0.5;
    const jambXZ: Vec2[] = [
      [xOuter, zBack],
      [xOuter, 0.052],
      [xInner, 0.052],
      [xInner, zBack],
    ];
    addExtrudedProfileY(b, 0.0, headBotY + 0.01, jambXZ, true);
    // Crisp square craftsman base plinth block (flush with outer X)
    addFrontBeveledBlock(b, cx, 0.085, 0.0, 0.074, casingW, 0.17, 0.007);
    // Upper capital trim fillet right under the stepped head casing
    addFrontBeveledBlock(b, cx, headBotY - 0.022, 0.0, 0.072, casingW, 0.044, 0.006);
  }

  // 3. Crisp stepped craftsman crown head molding (Y in [2.085, 2.25], Z up to +0.16)
  const headYZ: Vec2[] = [
    [headBotY, zBack],
    [headBotY, 0.062],
    [headBotY + 0.068, 0.062],
    [headBotY + 0.078, 0.095],
    [headBotY + 0.112, 0.108],
    [headBotY + 0.135, 0.158],
    [H - 0.006, 0.158],
    [H, 0.146],
    [H, zBack],
  ];
  addExtrudedProfileX(b, -hw, hw, headYZ, true);

  // 4. Two vertical mullion posts separating central craftsman door from twin sidelights
  const doorHalfW = 0.435;
  const mullionW = 0.052;
  for (const s of [-1, 1]) {
    const mx = s * (doorHalfW + mullionW * 0.5);
    b.addBox(mx - mullionW * 0.5, 0.036, zBack + 0.015, mx + mullionW * 0.5, headBotY, 0.036);
    addFrontBeveledBlock(b, mx, (0.036 + headBotY) * 0.5, 0.028, 0.052, 0.04, headBotY - 0.04, 0.005);
  }

  // 5. Centered 3-panel Craftsman door with 3-pane upper OPEN glazing + dentil shelf bar
  const dZ0 = -0.125;
  const dZ1 = -0.072;
  const dMidZ = (dZ0 + dZ1) * 0.5;
  const dBot = 0.04;
  const shelfY = 1.44;
  const dTop = headBotY;
  const stileW = 0.092;

  // Lower solid door leaf (Y in [0.04, 1.44]) + 3 crisp vertical raised craftsman panels side-by-side
  b.addBox(-doorHalfW, dBot, dZ0, doorHalfW, shelfY, dZ1);
  const panBot = dBot + 0.19;
  const panTop = shelfY - 0.1;
  const panCy = (panBot + panTop) * 0.5;
  const panH = panTop - panBot;
  const panelSpan = doorHalfW * 2 - stileW * 2;
  const colW = panelSpan / 3;
  for (let c = 0; c < 3; c++) {
    const px = -panelSpan * 0.5 + (c + 0.5) * colW;
    addRaisedColonialGaragePanel(b, px, panCy, colW - 0.036, panH, dZ1, false);
  }
  // Kickplate
  addFrontBeveledBlock(b, 0, dBot + 0.082, dZ1 - 0.002, dZ1 + 0.01, doorHalfW * 2 - 0.04, 0.13, 0.004);

  // Signature Craftsman projecting dentil shelf bar right below the 3-pane upper glazing
  const shelfYZ: Vec2[] = [
    [shelfY - 0.016, dZ1 - 0.005],
    [shelfY - 0.016, dZ1 + 0.052],
    [shelfY + 0.014, dZ1 + 0.068],
    [shelfY + 0.042, dZ1 + 0.068],
    [shelfY + 0.048, dZ1 + 0.054],
    [shelfY + 0.048, dZ1 - 0.005],
  ];
  addExtrudedProfileX(b, -doorHalfW + 0.055, doorHalfW - 0.055, shelfYZ, true);

  // 5 crisp craftsman square dentil blocks tucked under the shelf
  for (let i = 0; i < 5; i++) {
    const dx = -0.26 + (i / 4) * 0.52;
    addFrontBeveledBlock(b, dx, shelfY - 0.036, dZ1 - 0.002, dZ1 + 0.048, 0.044, 0.042, 0.005);
  }

  // Upper 3-pane OPEN glazing (Y in [shelfY + 0.048, dTop - 0.092]) — NO glass quad!
  const glBot = shelfY + 0.048;
  const glTop = dTop - 0.092;
  const glH = glTop - glBot;
  const glCy = (glBot + glTop) * 0.5;
  const clearW = doorHalfW * 2 - stileW * 2;

  // Left & right upper door stiles + top rail
  b.addBox(-doorHalfW, shelfY, dZ0, -doorHalfW + stileW, dTop, dZ1);
  b.addBox(doorHalfW - stileW, shelfY, dZ0, doorHalfW, dTop, dZ1);
  b.addBox(-doorHalfW + stileW, glTop, dZ0, doorHalfW - stileW, dTop, dZ1);
  // Glazing top & bottom stop beads
  addFrontBeveledBlock(b, 0, glBot + 0.009, dZ0 + 0.008, dZ1 + 0.01, clearW + 0.016, 0.018, 0.004);
  addFrontBeveledBlock(b, 0, glTop - 0.009, dZ0 + 0.008, dZ1 + 0.01, clearW + 0.016, 0.018, 0.004);
  // 2 vertical craftsman muntin bars creating 3 tall vertical open panes
  for (const frac of [-1 / 6, 1 / 6]) {
    addFrontBeveledBlock(b, clearW * frac, glCy, dMidZ - 0.014, dMidZ + 0.02, 0.022, glH, 0.004);
  }

  // Craftsman lever handleset & deadbolt
  addEntryHandleset(b, doorHalfW - 0.056, 0.96, dZ1, -1, false);

  // 6. Twin flanking 3-pane sidelights with raised kick-panels (OPEN upper glazing!)
  const sideInner = doorHalfW + mullionW;
  const sideOuter = innerHalfW;
  addSuburbanSidelight(b, -sideOuter, -sideInner, dBot, headBotY, 1.02, dZ0, dZ1, 3);
  addSuburbanSidelight(b, sideInner, sideOuter, dBot, headBotY, 1.02, dZ0, dZ1, 3);

  // Small matching craftsman sills under each sidelight glazing section
  for (const s of [-1, 1]) {
    const scx = s * ((sideInner + sideOuter) * 0.5);
    addFrontBeveledBlock(b, scx, 1.03, dZ1 - 0.004, dZ1 + 0.032, sideOuter - sideInner - 0.02, 0.03, 0.005);
  }

  return b.build();
}

// ============================================================================
// 8. door_sub90s_sliding_patio (2.10 x 2.10 x 0.30)
// ============================================================================

function buildDoorSlidingPatio(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.1;
  const H = 2.1;
  const hw = W * 0.5;
  const zBack = -0.18;

  // 1. Sloped aluminum sill track with dual raised interior slider rails (Y in [0, 0.052])
  const sillYZ: Vec2[] = [
    [0.0, zBack],
    [0.0, 0.078],
    [0.018, 0.078],
    [0.034, 0.01],
    [0.044, -0.045],
    [0.044, zBack],
  ];
  addExtrudedProfileX(b, -hw + 0.01, hw - 0.01, sillYZ, true);

  // Dual raised aluminum rolling track ridges inside the sill channel
  b.addBox(-hw + 0.06, 0.044, -0.088, hw - 0.06, 0.058, -0.074);
  b.addBox(-hw + 0.06, 0.044, -0.142, hw - 0.06, 0.058, -0.128);

  // Exterior sill weep-hole cover hoods (3 tiny crisp hoods along bottom exterior)
  for (const wx of [-0.62, 0.0, 0.62]) {
    addFrontBeveledBlock(b, wx, 0.02, 0.042, 0.084, 0.044, 0.014, 0.003);
  }

  // 2. Outer vinyl/wood brick-mold casing + recessed master jamb & head frame
  const casingW = 0.078;
  const innerHalfW = hw - casingW;
  const headBotY = H - 0.085;

  for (const s of [-1, 1]) {
    const xOuter = s * hw;
    const xInner = s * innerHalfW;
    const xStep = s * (innerHalfW + 0.026);
    const cx = (xOuter + xInner) * 0.5;
    // Profiled exterior brick-mold jamb casing
    const jambXZ: Vec2[] = [
      [xOuter, zBack],
      [xOuter, 0.044],
      [xStep, 0.058],
      [xInner, 0.042],
      [xInner, zBack],
    ];
    addExtrudedProfileY(b, 0.0, headBotY + 0.008, jambXZ, true);
    // Crisp vinyl/wood jamb base shoe & top corner return block
    addFrontBeveledBlock(b, cx, 0.065, 0.0, 0.068, casingW, 0.13, 0.006);
    addFrontBeveledBlock(b, cx, headBotY + 0.028, 0.0, 0.072, casingW, 0.062, 0.006);
    // Recessed aluminum side track channel stops
    const chX0 = s < 0 ? xInner - 0.002 : xInner - 0.018;
    const chX1 = s < 0 ? xInner + 0.018 : xInner + 0.002;
    b.addBox(chX0, 0.044, -0.155, chX1, headBotY, -0.118);
    b.addBox(chX0, 0.044, -0.102, chX1, headBotY, -0.062);
  }

  // Top head master frame + sloped aluminum/vinyl head drip-cap flashing (Z up to +0.118)
  const headYZ: Vec2[] = [
    [headBotY, zBack],
    [headBotY, 0.052],
    [headBotY + 0.045, 0.056],
    [headBotY + 0.058, 0.118],
    [H - 0.008, 0.118],
    [H, 0.104],
    [H, zBack],
  ];
  addExtrudedProfileX(b, -hw, hw, headYZ, true);

  // Upper dual aluminum roller track guide rails tucked beneath head frame
  b.addBox(-innerHalfW, headBotY - 0.016, -0.092, innerHalfW, headBotY, -0.07);
  b.addBox(-innerHalfW, headBotY - 0.016, -0.146, innerHalfW, headBotY, -0.124);

  // 3. Stepped offset 2-panel sliding glass frames + crisp 10-lite (2x5) colonial muntin grids!
  // Left panel = fixed rear slider (zFixed = -0.135); Right panel = active forward slider (zSlide = -0.081)
  const panelBot = 0.052;
  const panelTop = headBotY - 0.008;
  const stileW = 0.076;
  const botRailH = 0.105;
  const topRailH = 0.082;
  const overlap = 0.032;

  const addPatioSliderPanel = (
    x0: number,
    x1: number,
    zCenter: number,
    isActive: boolean
  ) => {
    const pD = 0.046;
    const z0 = zCenter - pD * 0.5;
    const z1 = zCenter + pD * 0.5;
    const pw = x1 - x0;
    const pcx = (x0 + x1) * 0.5;
    const ph = panelTop - panelBot;
    const pcy = (panelBot + panelTop) * 0.5;

    // 4 double-sided beveled perimeter vinyl/wood panel rails & stiles framing the 100% OPEN glass aperture
    b.addBeveledBox(x0 + stileW * 0.5, pcy, zCenter, stileW, ph, pD, 0.007);
    b.addBeveledBox(x1 - stileW * 0.5, pcy, zCenter, stileW, ph, pD, 0.007);
    b.addBeveledBox(pcx, panelBot + botRailH * 0.5, zCenter, pw - stileW * 1.9, botRailH, pD, 0.007);
    b.addBeveledBox(pcx, panelTop - topRailH * 0.5, zCenter, pw - stileW * 1.9, topRailH, pD, 0.007);

    // Glazing pocket area
    const glX0 = x0 + stileW;
    const glX1 = x1 - stileW;
    const glY0 = panelBot + botRailH;
    const glY1 = panelTop - topRailH;
    const glW = glX1 - glX0;
    const glH = glY1 - glY0;
    const glCx = (glX0 + glX1) * 0.5;
    const glCy = (glY0 + glY1) * 0.5;

    // 4-sided crisp sloped glazing stop beads around perimeter of open aperture (both front & interior depth)
    b.addBox(glX0, glY0, zCenter - 0.016, glX1, glY0 + 0.014, z1 - 0.002);
    b.addBox(glX0, glY1 - 0.014, zCenter - 0.016, glX1, glY1, z1 - 0.002);
    b.addBox(glX0, glY0 + 0.014, zCenter - 0.016, glX0 + 0.014, glY1 - 0.014, z1 - 0.002);
    b.addBox(glX1 - 0.014, glY0 + 0.014, zCenter - 0.016, glX1, glY1 - 0.014, z1 - 0.002);

    // 10-lite colonial muntin grille grid (2 cols x 5 rows = 10 open lites!) with true 3D beveled bars
    b.addBeveledBox(glCx, glCy, zCenter, 0.018, glH + 0.006, 0.024, 0.004);
    for (let r = 1; r <= 4; r++) {
      const my = glY0 + (glH * r) / 5;
      b.addBeveledBox(glCx, my, zCenter, glW + 0.006, 0.018, 0.024, 0.004);
    }

    // Active panel weatherstrip interlock astragal + contoured exterior & interior pull handles + foot-lock
    if (isActive) {
      // Interlock astragal strip along meeting edge
      b.addBox(x0 - 0.012, panelBot + 0.01, z0 - 0.016, x0 + 0.004, panelTop - 0.01, z1);

      // Exterior contoured vertical pull handle + beveled escutcheon backplate + key cylinder
      const hx = x0 + stileW * 0.5;
      const hy = 0.99;
      addFrontBeveledBlock(b, hx, hy, z1 - 0.002, z1 + 0.012, 0.036, 0.26, 0.005);
      addHorizontalCylinderZ(b, hx, hy + 0.088, z1 + 0.01, z1 + 0.056, 0.009, 0.009, 8, true);
      addHorizontalCylinderZ(b, hx, hy - 0.088, z1 + 0.01, z1 + 0.056, 0.009, 0.009, 8, true);
      b.addCylinder(hx, z1 + 0.056, hy - 0.098, hy + 0.098, 0.011, 0.011, 10, true, true);
      // Key-lock cylinder boss above handle
      addHorizontalCylinderZ(b, hx, hy + 0.145, z1, z1 + 0.02, 0.012, 0.011, 8, true);

      // Interior thumb-latch handle on back side (-Z)
      b.addBeveledBox(hx, hy, z0 - 0.006, 0.034, 0.22, 0.012, 0.003);
      addHorizontalCylinderZ(b, hx, hy + 0.072, z0 - 0.048, z0 - 0.008, 0.008, 0.008, 6, true);
      addHorizontalCylinderZ(b, hx, hy - 0.072, z0 - 0.048, z0 - 0.008, 0.008, 0.008, 6, true);
      b.addCylinder(hx, z0 - 0.048, hy - 0.082, hy + 0.082, 0.01, 0.01, 8, true, true);

      // Auxiliary bottom security foot-bolt latch housing at base of meeting stile
      addFrontBeveledBlock(b, hx, panelBot + 0.06, z1 - 0.002, z1 + 0.018, 0.038, 0.072, 0.004);
    }
  };

  // Fixed left panel (recessed deeper in track)
  addPatioSliderPanel(-innerHalfW, overlap, -0.135, false);
  // Active right sliding panel (stepped forward on outer track)
  addPatioSliderPanel(-overlap, innerHalfW, -0.081, true);

  return b.build();
}

// ============================================================================
// Exported Procedural Catalog Entries (8 1990s Suburban Openings)
// ============================================================================

export const SUBURBAN_1990S_OPENINGS: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'garage_sub90s_double_sunburst',
      name: '1990s Suburban Double Raised-Panel Sunburst Garage Door',
      category: 'garage_door',
      tags: ['suburban_1990s', 'single_family', 'garage', 'double_garage', 'sunburst', 'colonial'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'garage_sub90s_double_sunburst',
        params: {},
      },
      bounds: { width: 4.88, height: 2.15, depth: 0.34 },
      embedDepth: 0.18,
      protrusionDepth: 0.16,
      sockets: [],
      defaultColor: [0.92, 0.91, 0.88],
      roughness: 0.62,
      metalness: 0.06,
    },
    generate: () => buildGarageDoubleSunburst(),
  },
  {
    manifest: {
      id: 'garage_sub90s_double_colonial_lites',
      name: '1990s Suburban Double Raised-Panel Colonial-Lite Garage Door',
      category: 'garage_door',
      tags: ['suburban_1990s', 'single_family', 'garage', 'double_garage', 'colonial_lites'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'garage_sub90s_double_colonial_lites',
        params: {},
      },
      bounds: { width: 4.88, height: 2.15, depth: 0.34 },
      embedDepth: 0.18,
      protrusionDepth: 0.16,
      sockets: [],
      defaultColor: [0.9, 0.89, 0.85],
      roughness: 0.64,
      metalness: 0.06,
    },
    generate: () => buildGarageDoubleColonialLites(),
  },
  {
    manifest: {
      id: 'garage_sub90s_double_solid_panel',
      name: '1990s Suburban Double Solid Raised-Panel Garage Door',
      category: 'garage_door',
      tags: ['suburban_1990s', 'single_family', 'garage', 'double_garage', 'solid_panel', 'modest'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'garage_sub90s_double_solid_panel',
        params: {},
      },
      bounds: { width: 4.88, height: 2.15, depth: 0.32 },
      embedDepth: 0.18,
      protrusionDepth: 0.14,
      sockets: [],
      defaultColor: [0.89, 0.88, 0.85],
      roughness: 0.66,
      metalness: 0.06,
    },
    generate: () => buildGarageDoubleSolidPanel(),
  },
  {
    manifest: {
      id: 'garage_sub90s_single_raised_panel',
      name: '1990s Suburban Single Raised-Panel 4-Lite Garage Door',
      category: 'garage_door',
      tags: ['suburban_1990s', 'single_family', 'garage', 'single_garage', 'colonial'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'garage_sub90s_single_raised_panel',
        params: {},
      },
      bounds: { width: 2.5, height: 2.15, depth: 0.32 },
      embedDepth: 0.18,
      protrusionDepth: 0.14,
      sockets: [],
      defaultColor: [0.91, 0.9, 0.87],
      roughness: 0.64,
      metalness: 0.06,
    },
    generate: () => buildGarageSingleRaisedPanel(),
  },
  {
    manifest: {
      id: 'door_sub90s_oval_glass_sidelights',
      name: '1990s Suburban Oval-Glass Front Entry Door with Sidelights & Fanlight',
      category: 'door',
      tags: ['suburban_1990s', 'single_family', 'entrance', 'colonial', 'fanlight', 'oval_glass'],
      eraRange: [1985, 2005],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_sub90s_oval_glass_sidelights',
        params: {},
      },
      bounds: { width: 1.85, height: 2.35, depth: 0.36 },
      embedDepth: 0.2,
      protrusionDepth: 0.16,
      cutout: { width: 1.72, height: 2.24, offsetY: 0 },
      sockets: [],
      defaultColor: [0.9, 0.89, 0.86],
      roughness: 0.58,
      metalness: 0.08,
    },
    generate: () => buildDoorOvalGlassSidelights(),
  },
  {
    manifest: {
      id: 'door_sub90s_colonial_fanlight_pair',
      name: '1990s Suburban Neo-Eclectic Double Entry Doors with Sunburst Fanlight',
      category: 'door',
      tags: ['suburban_1990s', 'single_family', 'entrance', 'colonial', 'neo_eclectic', 'ornate'],
      eraRange: [1988, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_sub90s_colonial_fanlight_pair',
        params: {},
      },
      bounds: { width: 1.95, height: 2.4, depth: 0.38 },
      embedDepth: 0.2,
      protrusionDepth: 0.18,
      cutout: { width: 1.82, height: 2.28, offsetY: 0 },
      sockets: [],
      defaultColor: [0.88, 0.86, 0.82],
      roughness: 0.56,
      metalness: 0.1,
    },
    generate: () => buildDoorColonialFanlightPair(),
  },
  {
    manifest: {
      id: 'door_sub90s_craftsman_sidelights',
      name: '1990s Suburban Craftsman 3-Panel Entry Door with Sidelights',
      category: 'door',
      tags: ['suburban_1990s', 'single_family', 'entrance', 'ranch', 'craftsman', 'traditional'],
      eraRange: [1988, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_sub90s_craftsman_sidelights',
        params: {},
      },
      bounds: { width: 1.75, height: 2.25, depth: 0.34 },
      embedDepth: 0.18,
      protrusionDepth: 0.16,
      cutout: { width: 1.62, height: 2.14, offsetY: 0 },
      sockets: [],
      defaultColor: [0.86, 0.84, 0.8],
      roughness: 0.62,
      metalness: 0.06,
    },
    generate: () => buildDoorCraftsmanSidelights(),
  },
  {
    manifest: {
      id: 'door_sub90s_sliding_patio',
      name: '1990s Suburban 10-Lite Sliding Glass Patio Door',
      category: 'door',
      tags: ['suburban_1990s', 'single_family', 'patio_door', 'rear', 'sliding'],
      eraRange: [1985, 2008],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_sub90s_sliding_patio',
        params: {},
      },
      bounds: { width: 2.1, height: 2.1, depth: 0.3 },
      embedDepth: 0.18,
      protrusionDepth: 0.12,
      cutout: { width: 1.98, height: 2.0, offsetY: 0 },
      sockets: [],
      defaultColor: [0.92, 0.92, 0.9],
      roughness: 0.48,
      metalness: 0.12,
    },
    generate: () => buildDoorSlidingPatio(),
  },
];
