import {
  MeshBuilder,
  type CatalogAssetManifest,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';

export interface ProceduralCatalogEntry {
  manifest: CatalogAssetManifest;
  generate: (params?: Record<string, unknown>) => RawMeshData;
}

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

/** Triangulate a simple 2D polygon (handles concave profiles like S-curve corbels). */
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
 * Automatically normalizes profile winding so all side quads and ear-clipped end caps face outward.
 */
function addExtrudedProfileX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  profileYZ: readonly Vec2[],
  capEnds = true
): void {
  if (x1 <= x0 + 1e-6 || profileYZ.length < 3) return;
  // In `(y, z)` space, outward side normal `(ny, nz) = (-dz, +dy)` requires signedArea2D(y, z) < 0
  // Wait: for `(0,0) -> (0,1) -> (1,1) -> (1,0)`:
  // sum(y_i * z_{i+1} - y_{i+1} * z_i) = (0*1-0*0) + (0*1-1*1) + (1*0-1*1) + (1*0-0*0) = -2 < 0.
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
    // Convert to `(z, y)` where CCW gives positive signed area & `+X` normal
    const ptsZY: Vec2[] = pts.map(([y, z]) => [z, y]);
    const tris = triangulateSimple2D(ptsZY);
    for (const [i0, i1, i2] of tris) {
      const [y0, z0] = pts[i0];
      const [y1, z1] = pts[i1];
      const [y2, z2] = pts[i2];
      // Verify orientation for +X cap: (p1 - p0) x (p2 - p0) has x = (y1-y0)*(z2-z0) - (z1-z0)*(y2-y0)
      // In (z, y) CCW: (z1-z0)*(y2-y0) - (y1-y0)*(z2-z0) > 0 => x < 0, so reverse for +X!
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
    // CCW in XY: tangent (dx, dy), ad = (0, 0, +dz) => tangent x (+z) = (dy, -dx, 0) = outward!
    b.addQuad([x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]);
  }

  if (capEnds) {
    const tris = triangulateSimple2D(pts);
    for (const [i0, i1, i2] of tris) {
      const [x0, y0] = pts[i0];
      const [x1, y1] = pts[i1];
      const [x2, y2] = pts[i2];
      // +Z cap (CCW in XY faces +Z)
      b.addFlatTri([x0, y0, z1], [x1, y1, z1], [x2, y2, z1]);
      // -Z cap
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
  majorSegs = 14,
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

  // Build right-handed orthonormal frame (u, v, t) with u x v = t
  const refX = Math.abs(ty) < 0.9 ? 0 : 1;
  const refY = Math.abs(ty) < 0.9 ? 1 : 0;
  const refZ = 0;
  // u = normalize(ref x t)
  let ux = refY * tz - refZ * ty;
  let uy = refZ * tx - refX * tz;
  let uz = refX * ty - refY * tx;
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;
  // v = t x u => u x v = t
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

/** Add a classical fluted pilaster with stepped plinth, fluted shaft, and molded capital. */
function addClassicalPilaster(
  b: MeshBuilder,
  cx: number,
  y0: number,
  y1: number,
  zBack: number,
  zFront: number,
  width: number,
  fluteCount: number,
  options: {
    plinthHeight?: number;
    capitalHeight?: number;
    plinthProjection?: number;
    capitalProjection?: number;
    includeVolutes?: boolean;
  } = {}
): void {
  const h = y1 - y0;
  const plinthH = options.plinthHeight ?? Math.min(0.32, h * 0.14);
  const capH = options.capitalHeight ?? Math.min(0.24, h * 0.11);
  const plinthProj = options.plinthProjection ?? 0.03;
  const capProj = options.capitalProjection ?? 0.045;
  const baseDepth = zFront - zBack;

  // Plinth base block + stepped torus moldings
  const p0H = plinthH * 0.68;
  const p1H = plinthH * 0.18;
  const p2H = plinthH * 0.14;
  b.addBeveledBox(
    cx,
    y0 + p0H * 0.5,
    (zBack + zFront + plinthProj) * 0.5,
    width + plinthProj * 1.1,
    p0H,
    baseDepth + plinthProj,
    0.008
  );
  b.addBeveledBox(
    cx,
    y0 + p0H + p1H * 0.5,
    (zBack + zFront + plinthProj * 0.65) * 0.5,
    width + plinthProj * 0.7,
    p1H,
    baseDepth + plinthProj * 0.65,
    0.007
  );
  b.addBeveledBox(
    cx,
    y0 + p0H + p1H + p2H * 0.5,
    (zBack + zFront + plinthProj * 0.35) * 0.5,
    width + plinthProj * 0.35,
    p2H,
    baseDepth + plinthProj * 0.35,
    0.005
  );

  // Fluted shaft core recessed slightly behind front ribs
  const shaftY0 = y0 + plinthH;
  const shaftY1 = y1 - capH;
  const shaftH = shaftY1 - shaftY0;
  const shaftCY = (shaftY0 + shaftY1) * 0.5;
  const fluteDepth = Math.min(0.018, baseDepth * 0.2);

  b.addBox(
    cx - width * 0.5,
    shaftY0,
    zBack,
    cx + width * 0.5,
    shaftY1,
    zFront - fluteDepth
  );

  // Proud vertical fillets separating the recessed flutes
  const fillets = fluteCount + 1;
  const filletW = (width / (fluteCount * 2.2 + 1)) * 0.85;
  const stepX = (width - filletW) / Math.max(1, fillets - 1);
  for (let i = 0; i < fillets; i++) {
    const fx = cx - width * 0.5 + filletW * 0.5 + i * stepX;
    b.addBox(
      fx - filletW * 0.5,
      shaftY0,
      zFront - fluteDepth,
      fx + filletW * 0.5,
      shaftY1,
      zFront
    );
  }
  // Top and bottom flute stops
  const stopH = Math.min(0.025, shaftH * 0.04);
  b.addBox(cx - width * 0.5, shaftY0, zFront - fluteDepth, cx + width * 0.5, shaftY0 + stopH, zFront);
  b.addBox(cx - width * 0.5, shaftY1 - stopH, zFront - fluteDepth, cx + width * 0.5, shaftY1, zFront);

  // Classical capital: astragal necking, echinus bell, optional volutes, abacus slab
  const c0H = capH * 0.18;
  const c1H = capH * 0.38;
  const c2H = capH * 0.18;
  const c3H = capH * 0.26;
  b.addBox(
    cx - (width + capProj * 0.35) * 0.5,
    shaftY1,
    zBack,
    cx + (width + capProj * 0.35) * 0.5,
    shaftY1 + c0H,
    zFront + capProj * 0.3
  );
  b.addBeveledBox(
    cx,
    shaftY1 + c0H + c1H * 0.5,
    (zBack + zFront + capProj * 0.65) * 0.5,
    width + capProj * 0.8,
    c1H,
    baseDepth + capProj * 0.65,
    0.008
  );
  b.addBox(
    cx - (width + capProj * 1.05) * 0.5,
    shaftY1 + c0H + c1H,
    zBack,
    cx + (width + capProj * 1.05) * 0.5,
    shaftY1 + c0H + c1H + c2H,
    zFront + capProj * 0.85
  );
  b.addBeveledBox(
    cx,
    y1 - c3H * 0.5,
    (zBack + zFront + capProj) * 0.5,
    width + capProj * 1.35,
    c3H,
    baseDepth + capProj,
    0.008
  );

  if (options.includeVolutes) {
    const volY = shaftY1 + c0H + c1H * 0.55;
    const volR = Math.min(c1H * 0.55, width * 0.18);
    const volZ0 = zFront - 0.01;
    const volZ1 = zFront + capProj * 0.88;
    addHorizontalCylinderZ(b, cx - width * 0.44, volY, volZ0, volZ1, volR, volR, 8, true);
    addHorizontalCylinderZ(b, cx + width * 0.44, volY, volZ0, volZ1, volR, volR, 8, true);
  }
}

// ============================================================================
// 1. Historical 6-over-6 Double-Hung Sash Window (`win_hist_double_hung`)
// ============================================================================

function generateHistoricalDoubleHungWindow(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 1.35 (x: -0.675..+0.675), height = 1.90 (y: 0..1.90), z: -0.28..+0.14

  const hw = 0.675;
  const openHW = 0.555; // inner window sash opening half-width

  // 1. Lug Stone Sill with sloped wash top, front drip nosing & recessed drip groove
  const sillProfile: Vec2[] = [
    [0.028, -0.27],
    [0.028, 0.06],
    [0.018, 0.072], // underside drip groove back edge
    [0.032, 0.078], // drip groove recess top
    [0.032, 0.095],
    [0.018, 0.102], // front drip lip bottom
    [0.022, 0.132], // nosing lower bevel
    [0.082, 0.136], // nosing front face
    [0.092, 0.126], // top chamfer
    [0.108, 0.01],  // sloped stone wash draining forward
    [0.112, -0.27], // inner sill flat seat
  ];
  addExtrudedProfileX(b, -hw, hw, sillProfile, true);

  // Inner wood sill stool recessed inside wall cavity
  b.addBeveledBox(0, 0.118, -0.22, openHW * 2 + 0.04, 0.028, 0.11, 0.005);

  // Paired carved sill corbel blocks under sill lugs
  for (const side of [-1, 1]) {
    const cx = side * 0.535;
    b.addBeveledBox(cx, 0.022, 0.042, 0.11, 0.044, 0.095, 0.007);
    b.addBeveledBox(cx, 0.010, 0.022, 0.088, 0.020, 0.056, 0.005);
  }

  // 2. Recessed Stepped Jambs & Brickmold Outer Trim (y: 0.105..1.72)
  const jambY0 = 0.105;
  const jambY1 = 1.72;
  const jambH = jambY1 - jambY0;
  const jambCY = (jambY0 + jambY1) * 0.5;

  for (const side of [-1, 1]) {
    // Deep masonry/timber jamb box liner back to embedDepth (-0.28)
    b.addBox(
      side > 0 ? openHW : -openHW - 0.055,
      jambY0,
      -0.28,
      side > 0 ? openHW + 0.055 : -openHW,
      jambY1,
      0.015
    );
    // Stepped outer brickmold casing (2 crisp molded tiers)
    b.addBeveledBox(side * (openHW + 0.042), jambCY, 0.022, 0.082, jambH, 0.048, 0.008);
    b.addBeveledBox(side * (openHW + 0.064), jambCY, 0.040, 0.036, jambH, 0.024, 0.006);
    // Blind stop & parting bead inside jamb reveal separating upper & lower sash tracks
    b.addBeveledBox(side * (openHW - 0.008), jambCY, -0.045, 0.020, jambH - 0.02, 0.032, 0.004);
    b.addBeveledBox(side * (openHW - 0.007), jambCY, -0.125, 0.016, jambH - 0.02, 0.014, 0.003);
    b.addBeveledBox(side * (openHW - 0.008), jambCY, -0.205, 0.020, jambH - 0.02, 0.030, 0.004);
  }

  // Head jamb liner & upper blind stop
  b.addBox(-openHW - 0.055, 1.665, -0.28, openHW + 0.055, 1.725, 0.02);
  b.addBeveledBox(0, 1.662, -0.045, openHW * 2, 0.024, 0.035, 0.004);
  b.addBeveledBox(0, 1.662, -0.125, openHW * 2, 0.018, 0.014, 0.003);

  // 3. Molded Header Lintel with Stepped Cornice & Prominent Beveled Keystone (y: 1.70..1.90)
  const lintelProfile: Vec2[] = [
    [1.70, -0.26],
    [1.70, 0.055],
    [1.72, 0.072],
    [1.765, 0.072],
    [1.785, 0.095],
    [1.825, 0.095],
    [1.845, 0.128], // cornice overhang
    [1.882, 0.132], // top corona
    [1.894, 0.120], // top bevel
    [1.896, -0.26],
  ];
  addExtrudedProfileX(b, -hw, hw, lintelProfile, true);

  // End ear-blocks flanking the lintel frieze
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.625, 1.775, 0.062, 0.095, 0.135, 0.072, 0.008);
  }

  // Prominent trapezoidal beveled keystone centered on header lintel
  const keyBotW = 0.072;
  const keyTopW = 0.112;
  const keyProfileFront: Vec2[] = [
    [-keyBotW, 1.675],
    [keyBotW, 1.675],
    [keyTopW, 1.885],
    [-keyTopW, 1.885],
  ];
  addExtrudedProfileZ(b, 0.02, 0.126, keyProfileFront, true);
  // Front chamfered face boss on keystone
  const keyBoss: Vec2[] = [
    [-keyBotW * 0.78, 1.692],
    [keyBotW * 0.78, 1.692],
    [keyTopW * 0.78, 1.868],
    [-keyTopW * 0.78, 1.868],
  ];
  addExtrudedProfileZ(b, 0.122, 0.140, keyBoss, true);
  // Keystone crown cap molding
  b.addBeveledBox(0, 1.890, 0.088, keyTopW * 2 + 0.036, 0.020, 0.104, 0.005);

  // 4. Offset Upper Sash (6-pane, recessed deeper at z = -0.17..-0.13)
  const sashHW = openHW - 0.018;
  const stileW = 0.052;
  const uZ = -0.152;
  const uD = 0.042;
  const uY0 = 0.895;
  const uY1 = 1.662;
  const uH = uY1 - uY0;
  const uCY = (uY0 + uY1) * 0.5;

  // Upper stiles & rails
  b.addBeveledBox(-sashHW + stileW * 0.5, uCY, uZ, stileW, uH, uD, 0.005);
  b.addBeveledBox(sashHW - stileW * 0.5, uCY, uZ, stileW, uH, uD, 0.005);
  b.addBeveledBox(0, uY1 - 0.032, uZ, sashHW * 2 - stileW * 2, 0.064, uD, 0.005);
  b.addBeveledBox(0, uY0 + 0.022, uZ, sashHW * 2 - stileW * 2, 0.044, uD, 0.005);

  // Upper 6-pane delicate muntin grid (2 vertical x 1 horizontal)
  const innerSpanW = (sashHW - stileW) * 2;
  const uInnerY0 = uY0 + 0.044;
  const uInnerY1 = uY1 - 0.064;
  const uInnerH = uInnerY1 - uInnerY0;
  const uInnerCY = (uInnerY0 + uInnerY1) * 0.5;
  for (const mx of [-innerSpanW / 6, innerSpanW / 6]) {
    b.addBeveledBox(mx, uInnerCY, uZ, 0.018, uInnerH, 0.024, 0.003);
    // Exterior putty bevel ridge
    b.addBeveledBox(mx, uInnerCY, uZ + 0.011, 0.010, uInnerH, 0.008, 0.002);
  }
  b.addBeveledBox(0, uInnerCY, uZ, innerSpanW, 0.018, 0.024, 0.003);
  b.addBeveledBox(0, uInnerCY, uZ + 0.011, innerSpanW, 0.010, 0.008, 0.002);

  // 5. Offset Lower Sash (6-pane, stepped forward at z = -0.105..-0.063)
  const lZ = -0.088;
  const lD = 0.042;
  const lY0 = 0.112;
  const lY1 = 0.935;
  const lH = lY1 - lY0;
  const lCY = (lY0 + lY1) * 0.5;

  // Lower stiles, deep bottom rail & overlapping meeting rail
  b.addBeveledBox(-sashHW + stileW * 0.5, lCY, lZ, stileW, lH, lD, 0.005);
  b.addBeveledBox(sashHW - stileW * 0.5, lCY, lZ, stileW, lH, lD, 0.005);
  b.addBeveledBox(0, lY0 + 0.040, lZ, sashHW * 2 - stileW * 2, 0.080, lD, 0.006);
  b.addBeveledBox(0, lY1 - 0.020, lZ, sashHW * 2 - stileW * 2, 0.040, lD, 0.005);

  // Decorative sash horns on bottom corners of upper sash stiles (classic 1900s detail!)
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * (sashHW - stileW * 0.5), uY0 - 0.022, uZ, stileW * 0.85, 0.044, uD * 0.85, 0.006);
  }

  // Lower 6-pane delicate muntin grid
  const lInnerY0 = lY0 + 0.080;
  const lInnerY1 = lY1 - 0.040;
  const lInnerH = lInnerY1 - lInnerY0;
  const lInnerCY = (lInnerY0 + lInnerY1) * 0.5;
  for (const mx of [-innerSpanW / 6, innerSpanW / 6]) {
    b.addBeveledBox(mx, lInnerCY, lZ, 0.018, lInnerH, 0.024, 0.003);
    b.addBeveledBox(mx, lInnerCY, lZ + 0.011, 0.010, lInnerH, 0.008, 0.002);
  }
  b.addBeveledBox(0, lInnerCY, lZ, innerSpanW, 0.018, 0.024, 0.003);
  b.addBeveledBox(0, lInnerCY, lZ + 0.011, innerSpanW, 0.010, 0.008, 0.002);

  // 6. Meeting Rail Sash Latch & Lower Sash Lifts
  b.addBeveledBox(0, lY1 + 0.008, lZ - 0.025, 0.068, 0.014, 0.036, 0.003);
  b.addCylinder(0, lZ - 0.024, lY1 + 0.014, lY1 + 0.032, 0.010, 0.008, 8);
  b.addBeveledBox(0.012, lY1 + 0.030, lZ - 0.024, 0.034, 0.008, 0.012, 0.002);
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.28, lY0 + 0.040, lZ - 0.024, 0.075, 0.024, 0.016, 0.004);
  }

  return b.build();
}

// ============================================================================
// 2. Historical Cast-Iron Commercial Storefront Bay (`storefront_hist_transom`)
// ============================================================================

function generateHistoricalStorefront(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 2.8 (x: -1.4..+1.4), height = 3.2 (y: 0..3.2), z: -0.30..+0.18

  const hw = 1.4;
  const pilW = 0.24;
  const pilCX = hw - pilW * 0.5 - 0.045; // ±1.235 so abacus stays cleanly within ±1.40
  const innerHW = pilCX - pilW * 0.5; // 1.115

  // 1. Fluted Cast-Iron Side Pilasters with Plinths & Capitals
  for (const side of [-1, 1]) {
    addClassicalPilaster(b, side * pilCX, 0.0, 3.02, -0.30, 0.085, pilW, 4, {
      plinthHeight: 0.54,
      capitalHeight: 0.28,
      plinthProjection: 0.036,
      capitalProjection: 0.056,
      includeVolutes: true,
    });
    // Recessed decorative plinth front coffer panel
    b.addBeveledBox(side * pilCX, 0.21, 0.126, pilW * 0.62, 0.24, 0.016, 0.005);
  }

  // 2. Raised Paneled Bulkhead Kickplate (y: 0.0..0.64, x: -innerHW..+innerHW)
  // Granite/cast-iron kick base plinth
  b.addBeveledBox(0, 0.055, -0.115, innerHW * 2, 0.11, 0.35, 0.008);
  // Main bulkhead structural backing wall
  b.addBox(-innerHW, 0.11, -0.29, innerHW, 0.56, 0.025);

  // 3 raised paneled bulkhead coffers with nested beveled frames & center diamond bosses
  const panelCount = 3;
  const baySpan = (innerHW * 2) / panelCount;
  for (let i = 0; i < panelCount; i++) {
    const px = -innerHW + (i + 0.5) * baySpan;
    const pw = baySpan - 0.09;
    // Outer frame rails
    b.addBox(px - (pw + 0.06) * 0.5, 0.50, 0.021, px + (pw + 0.06) * 0.5, 0.55, 0.051);
    b.addBox(px - (pw + 0.06) * 0.5, 0.116, 0.021, px + (pw + 0.06) * 0.5, 0.168, 0.051);
    b.addBox(px - pw * 0.5 - 0.036, 0.168, 0.021, px - pw * 0.5 + 0.006, 0.50, 0.051);
    b.addBox(px + pw * 0.5 - 0.006, 0.168, 0.021, px + pw * 0.5 + 0.036, 0.50, 0.051);
    // Raised inner coffer molding
    b.addBeveledBox(px, 0.335, 0.034, pw - 0.06, 0.28, 0.026, 0.010);
    // Proud beveled central cast-iron tablet boss
    b.addBeveledBox(px, 0.335, 0.050, pw - 0.16, 0.18, 0.022, 0.009);
  }

  // Projecting storefront display sill ledge with underside drip molding (y: 0.56..0.64)
  const sillProfile: Vec2[] = [
    [0.555, -0.29],
    [0.555, 0.065],
    [0.575, 0.085],
    [0.575, 0.105],
    [0.625, 0.112],
    [0.642, 0.098],
    [0.645, -0.29],
  ];
  addExtrudedProfileX(b, -innerHW - 0.02, innerHW + 0.02, sillProfile, true);

  // 3. Recessed Display Glazing Beads & Slender Intermediate Cast-Iron Mullions (y: 0.64..2.30)
  const dispY0 = 0.64;
  const dispY1 = 2.30;
  const dispH = dispY1 - dispY0;
  const dispCY = (dispY0 + dispY1) * 0.5;

  // Perimeter recessed glazing frame & beads
  b.addBox(-innerHW, dispY0, -0.14, innerHW, dispY0 + 0.044, -0.05);
  b.addBox(-innerHW, dispY1 - 0.044, -0.14, innerHW, dispY1, -0.05);
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? innerHW - 0.044 : -innerHW;
    const x1 = side > 0 ? innerHW : -innerHW + 0.044;
    b.addBox(x0, dispY0, -0.14, x1, dispY1, -0.05);
    // Inner stepped bronze glazing stop bead
    const bx = side * (innerHW - 0.048);
    b.addBox(bx - 0.009, dispY0 + 0.04, -0.123, bx + 0.009, dispY1 - 0.04, -0.087);
  }

  // 2 sculpted intermediate display mullions dividing storefront into 3 tall show windows
  for (const mx of [-innerHW / 3, innerHW / 3]) {
    b.addBox(mx - 0.028, dispY0, -0.15, mx + 0.028, dispY1, -0.04);
    // Proud front astragal nose bead
    b.addBeveledBox(mx, dispCY, -0.032, 0.026, dispH - 0.06, 0.032, 0.005);
    // Base & capital collars on intermediate mullions
    b.addBeveledBox(mx, dispY0 + 0.07, -0.082, 0.082, 0.10, 0.135, 0.007);
    b.addBeveledBox(mx, dispY1 - 0.07, -0.082, 0.082, 0.10, 0.135, 0.007);
  }

  // 4. Deep Projecting Dentiled Transom Bar (y: 2.28..2.52, full width)
  const transomProfile: Vec2[] = [
    [2.28, -0.29],
    [2.28, 0.075],
    [2.31, 0.095],
    [2.36, 0.095],
    [2.38, 0.135], // projecting soffit shelf
    [2.43, 0.168], // corona projection
    [2.485, 0.174],
    [2.505, 0.160],
    [2.52, 0.09],
    [2.52, -0.29],
  ];
  addExtrudedProfileX(b, -hw, hw, transomProfile, true);

  // Row of 15 crisp dentil blocks nestled beneath the transom cornice overhang
  const dentilCount = 15;
  const dentilSpan = 2.48;
  for (let i = 0; i < dentilCount; i++) {
    const dx = -dentilSpan * 0.5 + (i / (dentilCount - 1)) * dentilSpan;
    b.addBox(dx - 0.029, 2.314, 0.095, dx + 0.029, 2.376, 0.149);
  }

  // 5. Divided Upper Transom Mullions (y: 2.52..3.01, 6x2 grid with corner beads)
  const trY0 = 2.52;
  const trY1 = 3.01;
  const trCY = (trY0 + trY1) * 0.5;
  const trZ = -0.105;

  // Transom perimeter frame
  b.addBox(-innerHW, trY0, trZ - 0.04, innerHW, trY0 + 0.044, trZ + 0.04);
  b.addBox(-innerHW, trY1 - 0.044, trZ - 0.04, innerHW, trY1, trZ + 0.04);
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? innerHW - 0.044 : -innerHW;
    const x1 = side > 0 ? innerHW : -innerHW + 0.044;
    b.addBox(x0, trY0, trZ - 0.04, x1, trY1, trZ + 0.04);
  }
  // 5 vertical transom mullions + 1 horizontal center muntin
  const trCols = 6;
  for (let i = 1; i < trCols; i++) {
    const mx = -innerHW + (i / trCols) * (innerHW * 2);
    const isMajor = i === 2 || i === 4;
    const mw = isMajor ? 0.020 : 0.011;
    const md = isMajor ? 0.032 : 0.021;
    b.addBox(mx - mw, trY0 + 0.02, trZ - md, mx + mw, trY1 - 0.02, trZ + md);
    // Decorative cast-iron rosette boss at intersection
    addHorizontalCylinderZ(b, mx, trCY, trZ + 0.015, trZ + 0.040, isMajor ? 0.024 : 0.016, isMajor ? 0.018 : 0.012, 6);
  }
  b.addBox(-innerHW + 0.02, trCY - 0.012, trZ - 0.022, innerHW - 0.02, trCY + 0.012, trZ + 0.022);

  // 6. Crown Entablature Header Cornice (y: 3.01..3.20)
  const crownProfile: Vec2[] = [
    [3.01, -0.30],
    [3.01, 0.09],
    [3.045, 0.115],
    [3.095, 0.115],
    [3.125, 0.165],
    [3.175, 0.178],
    [3.195, 0.165],
    [3.20, -0.30],
  ];
  addExtrudedProfileX(b, -hw, hw, crownProfile, true);

  // End bracket console blocks over side pilasters
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * pilCX, 3.07, 0.125, pilW * 0.92, 0.11, 0.085, 0.007);
  }

  return b.build();
}

// ============================================================================
// 3. Historical Double Paneled Entry Door with Transom (`door_hist_arched`)
// ============================================================================

function generateHistoricalArchedDoor(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 1.8 (x: -0.9..+0.9), height = 2.7 (y: 0..2.7), z: -0.30..+0.16

  const hw = 0.9;
  const pilW = 0.20;
  const pilCX = 0.765; // abacus stays cleanly within ±0.90
  const innerHW = pilCX - pilW * 0.5; // 0.665

  // 1. Beveled Granite Threshold Step (y: 0..0.065)
  b.addBeveledBox(0, 0.032, -0.09, hw * 2, 0.064, 0.42, 0.009);

  // 2. Molded Surround Pilasters (y: 0.06..2.42)
  for (const side of [-1, 1]) {
    addClassicalPilaster(b, side * pilCX, 0.06, 2.42, -0.30, 0.075, pilW, 3, {
      plinthHeight: 0.30,
      capitalHeight: 0.22,
      plinthProjection: 0.030,
      capitalProjection: 0.046,
      includeVolutes: true,
    });
    // Recessed inner door jamb stop
    const jx = side * (innerHW - 0.015);
    b.addBox(jx - 0.017, 0.06, -0.29, jx + 0.017, 2.42, -0.03);
  }

  // 3. Stepped Pediment Header (y: 2.40..2.70)
  // Horizontal architrave + projecting cornice shelf
  const headerProfile: Vec2[] = [
    [2.40, -0.30],
    [2.40, 0.065],
    [2.44, 0.085],
    [2.49, 0.085],
    [2.515, 0.145],
    [2.548, 0.155],
    [2.562, 0.142],
    [2.565, -0.30],
  ];
  addExtrudedProfileX(b, -hw, hw, headerProfile, true);

  // Stepped Triangular Pediment Crown (y: 2.55..2.70)
  const tympanumProfile: Vec2[] = [
    [-0.78, 2.555],
    [0.78, 2.555],
    [0.0, 2.675],
  ];
  addExtrudedProfileZ(b, -0.26, 0.095, tympanumProfile, true);

  // Raking left & right pediment cornice moldings peaking at (0, 2.70)
  const rakeLeft: Vec2[] = [
    [-0.88, 2.552],
    [-0.88, 2.582],
    [0.0, 2.700],
    [0.0, 2.662],
  ];
  const rakeRight: Vec2[] = [
    [0.0, 2.662],
    [0.0, 2.700],
    [0.88, 2.582],
    [0.88, 2.552],
  ];
  addExtrudedProfileZ(b, -0.02, 0.156, rakeLeft, true);
  addExtrudedProfileZ(b, -0.02, 0.156, rakeRight, true);

  // Central pediment medallion boss / keystone crest
  addHorizontalCylinderZ(b, 0, 2.605, 0.09, 0.125, 0.042, 0.032, 10);
  b.addBeveledBox(0, 2.455, 0.102, 0.12, 0.10, 0.056, 0.008);

  // 4. Transom Bar & Divided Arched Fanlight Transom Frame (y: 1.98..2.40)
  const trBarProfile: Vec2[] = [
    [1.97, -0.26],
    [1.97, 0.045],
    [1.995, 0.068],
    [2.045, 0.068],
    [2.065, 0.045],
    [2.065, -0.26],
  ];
  addExtrudedProfileX(b, -innerHW, innerHW, trBarProfile, true);

  // Transom recessed perimeter frame
  const trY0 = 2.065;
  const trY1 = 2.40;
  const trZ = -0.125;
  b.addBox(-innerHW + 0.02, trY1 - 0.036, trZ - 0.037, innerHW - 0.02, trY1, trZ + 0.037);
  for (const side of [-1, 1]) {
    const sx = side * (innerHW - 0.038);
    b.addBox(sx - 0.018, trY0, trZ - 0.037, sx + 0.018, trY1, trZ + 0.037);
  }

  // Sculpted elliptical fanlight arch ring + 5 radial sunburst spokes inside transom!
  const archRX = innerHW - 0.06;
  const archRY = trY1 - trY0 - 0.045;
  const archSegs = 10;
  for (let i = 0; i < archSegs; i++) {
    const a0 = (i / archSegs) * Math.PI;
    const a1 = ((i + 1) / archSegs) * Math.PI;
    const p0: Vec3 = [Math.cos(a0) * archRX, trY0 + Math.sin(a0) * archRY, trZ];
    const p1: Vec3 = [Math.cos(a1) * archRX, trY0 + Math.sin(a1) * archRY, trZ];
    addStrut(b, p0, p1, 0.017, 5, false);
  }
  // Inner concentric half-ring hub + 5 radial fanlight muntins
  const hubRX = archRX * 0.28;
  const hubRY = archRY * 0.34;
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI;
    const a1 = ((i + 1) / 6) * Math.PI;
    addStrut(
      b,
      [Math.cos(a0) * hubRX, trY0 + Math.sin(a0) * hubRY, trZ],
      [Math.cos(a1) * hubRX, trY0 + Math.sin(a1) * hubRY, trZ],
      0.012,
      5,
      false
    );
  }
  for (let i = 1; i <= 5; i++) {
    const a = (i / 6) * Math.PI;
    addStrut(
      b,
      [Math.cos(a) * hubRX, trY0 + Math.sin(a) * hubRY, trZ],
      [Math.cos(a) * archRX, trY0 + Math.sin(a) * archRY, trZ],
      0.011,
      5,
      false
    );
  }

  // 5. Double Paneled Entry Doors (Left & Right leaves, y: 0.065..1.97, z: -0.185..-0.105)
  const leafY0 = 0.065;
  const leafY1 = 1.97;
  const leafH = leafY1 - leafY0;
  const leafCY = (leafY0 + leafY1) * 0.5;
  const leafW = innerHW - 0.036; // ~0.629 per leaf
  const doorZ = -0.145;
  const doorD = 0.064;

  for (const side of [-1, 1]) {
    const lx = side * (leafW * 0.5 + 0.004);
    // Main solid leaf core
    b.addBox(
      lx - (leafW - 0.008) * 0.5,
      leafY0 + 0.004,
      doorZ - doorD * 0.5,
      lx + (leafW - 0.008) * 0.5,
      leafY1 - 0.004,
      doorZ + doorD * 0.5
    );

    // Brass/bronze kickplate at bottom of each leaf (front + back)
    b.addBox(lx - (leafW - 0.04) * 0.5, leafY0 + 0.02, doorZ + doorD * 0.5, lx + (leafW - 0.04) * 0.5, leafY0 + 0.20, doorZ + doorD * 0.5 + 0.011);
    b.addBox(lx - (leafW - 0.04) * 0.5, leafY0 + 0.02, doorZ - doorD * 0.5 - 0.009, lx + (leafW - 0.04) * 0.5, leafY0 + 0.20, doorZ - doorD * 0.5);

    // Lower raised beveled coffer panel (front face) with bolection frame
    const pW = leafW - 0.18;
    b.addBox(lx - (pW + 0.05) * 0.5, 0.29, doorZ + doorD * 0.5, lx + (pW + 0.05) * 0.5, 0.87, doorZ + doorD * 0.5 + 0.014);
    b.addBeveledBox(lx, 0.58, doorZ + doorD * 0.5 + 0.018, pW - 0.02, 0.50, 0.018, 0.008);

    // Upper tall raised panel with nested molding frame
    b.addBox(lx - (pW + 0.05) * 0.5, 1.03, doorZ + doorD * 0.5, lx + (pW + 0.05) * 0.5, 1.81, doorZ + doorD * 0.5 + 0.014);
    b.addBeveledBox(lx, 1.42, doorZ + doorD * 0.5 + 0.018, pW - 0.02, 0.70, 0.018, 0.008);
    // Decorative lock-rail cross panel between lower & upper panels
    b.addBox(lx - (pW + 0.02) * 0.5, 0.912, doorZ + doorD * 0.5, lx + (pW + 0.02) * 0.5, 0.988, doorZ + doorD * 0.5 + 0.015);

    // Sculpted vertical pull handle assembly near meeting stile
    const hx = side * 0.088;
    // Escutcheon backplate
    b.addBox(hx - 0.027, 0.86, doorZ + doorD * 0.5, hx + 0.027, 1.22, doorZ + doorD * 0.5 + 0.015);
    // Upper & lower turned standoffs
    addHorizontalCylinderZ(b, hx, 1.16, doorZ + doorD * 0.5 + 0.012, doorZ + doorD * 0.5 + 0.068, 0.012, 0.009, 6);
    addHorizontalCylinderZ(b, hx, 0.92, doorZ + doorD * 0.5 + 0.012, doorZ + doorD * 0.5 + 0.068, 0.012, 0.009, 6);
    // Vertical sculpted pull bar with lathed end finials
    const handleZ = doorZ + doorD * 0.5 + 0.068;
    b.addLathe(
      hx,
      handleZ,
      [
        [0.0, 0.875],
        [0.013, 0.895],
        [0.009, 0.920],
        [0.014, 0.950],
        [0.014, 1.130],
        [0.009, 1.160],
        [0.013, 1.185],
        [0.0, 1.205],
      ],
      8,
      false
    );
  }

  // Molded center astragal meeting bead with mini capital & plinth
  b.addBeveledBox(0, leafCY, doorZ + doorD * 0.5 + 0.014, 0.036, leafH - 0.02, 0.028, 0.006);
  b.addBox(-0.027, leafY1 - 0.092, doorZ + doorD * 0.5, 0.027, leafY1 - 0.028, doorZ + doorD * 0.5 + 0.038);
  b.addBox(-0.027, leafY0 + 0.028, doorZ + doorD * 0.5, 0.027, leafY0 + 0.092, doorZ + doorD * 0.5 + 0.038);

  return b.build();
}

// ============================================================================
// 4. Classical Scrolled Cornice Corbel Bracket (`cornice_bracket_hist`)
// ============================================================================

function generateHistoricalCorniceBracket(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 0.22 (x: -0.11..+0.11), height = 0.58 (y: 0..0.58), z: -0.04..+0.50

  // 1. Wall Anchor Backplate (z: -0.04..+0.02)
  b.addBeveledBox(0, 0.28, -0.01, 0.175, 0.50, 0.06, 0.006);

  // 2. Molded Top Abacus Plate (y: 0.50..0.58, z: -0.04..+0.50)
  b.addBeveledBox(0, 0.512, 0.225, 0.185, 0.026, 0.51, 0.005);
  b.addBeveledBox(0, 0.538, 0.230, 0.205, 0.028, 0.528, 0.006);
  b.addBeveledBox(0, 0.566, 0.230, 0.220, 0.028, 0.540, 0.006);

  // 3. Smooth S-Curve (Cyma Reversa) Corbel Body Profile extruded along X
  const sCurvePoints: Vec2[] = [];
  const curveSteps = 14;
  // Back vertical spine from top to bottom
  sCurvePoints.push([0.505, 0.01]);
  sCurvePoints.push([0.045, 0.01]);
  // S-curve underside profile from bottom-back (0.045, 0.085) to top-front (0.485, 0.455)
  for (let i = 0; i <= curveSteps; i++) {
    const t = i / curveSteps;
    const y = 0.045 + t * 0.440;
    // Smooth classical S-curve belly (concave lower, convex upper)
    const s = t * t * (3 - 2 * t);
    const belly = Math.sin(t * Math.PI * 2) * 0.024;
    const z = 0.095 + s * 0.355 + belly;
    sCurvePoints.push([y, z]);
  }
  sCurvePoints.push([0.505, 0.465]);

  // Main central corbel body
  addExtrudedProfileX(b, -0.074, 0.074, sCurvePoints, true);

  // Paired proud stepped side scroll ribs framing the corbel sides
  const sideRibProfile: Vec2[] = [];
  sideRibProfile.push([0.495, 0.03]);
  sideRibProfile.push([0.075, 0.03]);
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const y = 0.075 + t * 0.400;
    const s = t * t * (3 - 2 * t);
    const z = 0.115 + s * 0.315 + Math.sin(t * Math.PI * 2) * 0.022;
    sideRibProfile.push([y, z]);
  }
  sideRibProfile.push([0.495, 0.44]);
  addExtrudedProfileX(b, -0.092, -0.072, sideRibProfile, true);
  addExtrudedProfileX(b, 0.072, 0.092, sideRibProfile, true);

  // 4. Cylindrical Volute Scrolls at Top & Bottom (concentric stepped spiral eyes!)
  // Upper large volute scroll at (y = 0.422, z = 0.422)
  addHorizontalCylinderX(b, -0.098, 0.098, 0.422, 0.422, 0.072, 0.072, 16, true);
  addHorizontalCylinderX(b, -0.105, 0.105, 0.422, 0.422, 0.050, 0.050, 14, true);
  addHorizontalCylinderX(b, -0.110, 0.110, 0.422, 0.422, 0.028, 0.028, 12, true);

  // Lower volute scroll at (y = 0.088, z = 0.118)
  addHorizontalCylinderX(b, -0.090, 0.090, 0.088, 0.118, 0.048, 0.048, 14, true);
  addHorizontalCylinderX(b, -0.098, 0.098, 0.088, 0.118, 0.030, 0.030, 12, true);
  addHorizontalCylinderX(b, -0.104, 0.104, 0.088, 0.118, 0.015, 0.015, 10, true);

  // 5. Central Fluted Acanthus Rib running along the S-curve belly
  const ribOffsetsX = [-0.042, 0.0, 0.042];
  for (const rx of ribOffsetsX) {
    const isCenter = rx === 0;
    const rad = isCenter ? 0.015 : 0.010;
    for (let i = 0; i < 8; i++) {
      const t0 = 0.12 + (i / 8) * 0.74;
      const t1 = 0.12 + ((i + 1) / 8) * 0.74;
      const y0 = 0.045 + t0 * 0.440;
      const y1 = 0.045 + t1 * 0.440;
      const s0 = t0 * t0 * (3 - 2 * t0);
      const s1 = t1 * t1 * (3 - 2 * t1);
      const z0 = 0.098 + s0 * 0.355 + Math.sin(t0 * Math.PI * 2) * 0.024 + (isCenter ? 0.012 : 0.006);
      const z1 = 0.098 + s1 * 0.355 + Math.sin(t1 * Math.PI * 2) * 0.024 + (isCenter ? 0.012 : 0.006);
      addStrut(b, [rx, y0, z0], [rx, y1, z1], rad, 5, true);
    }
  }

  // Carved pendant drop bud at base tip (y = 0.0..0.045)
  b.addLathe(
    0,
    0.068,
    [
      [0.0, 0.0],
      [0.022, 0.016],
      [0.032, 0.032],
      [0.026, 0.048],
    ],
    10,
    true
  );

  return b.build();
}

// ============================================================================
// 5. Ornate Wrought-Iron Balcony Railing (`balc_rail_hist_iron`)
// ============================================================================

function generateHistoricalBalconyRailing(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 2.0 (x: -1.0..+1.0), height = 1.08 (y: 0..1.08), z: 0.0..+0.08
  const cz = 0.04;
  const postX = 0.96;

  // 1. Heavy Corner Newel Posts with Molded Plinths & Lathed Ball Finials
  for (const side of [-1, 1]) {
    const px = side * postX;
    // Stepped cast-iron plinth base
    b.addBeveledBox(px, 0.045, cz, 0.080, 0.090, 0.080, 0.007);
    b.addBox(px - 0.034, 0.090, cz - 0.034, px + 0.034, 0.132, cz + 0.034);
    // Main post shaft
    b.addBox(px - 0.026, 0.132, cz - 0.026, px + 0.026, 0.958, cz + 0.026);
    // Decorative mid-post band collars
    b.addBox(px - 0.032, 0.434, cz - 0.032, px + 0.032, 0.466, cz + 0.032);
    b.addBox(px - 0.032, 0.786, cz - 0.032, px + 0.032, 0.814, cz + 0.032);
    // Molded capital cap
    b.addBeveledBox(px, 0.975, cz, 0.076, 0.036, 0.076, 0.006);
    // Lathed ball/urn finial (y: 0.99..1.08)
    b.addLathe(
      px,
      cz,
      [
        [0.026, 0.992],
        [0.016, 1.004],
        [0.028, 1.022],
        [0.032, 1.040],
        [0.025, 1.058],
        [0.011, 1.068],
        [0.0, 1.080],
      ],
      10,
      false
    );
  }

  // 2. Molded Top Handrail (extruded classical rounded/beveled cap profile)
  const handrailProfile: Vec2[] = [
    [0.922, cz - 0.022],
    [0.922, cz + 0.022],
    [0.942, cz + 0.034],
    [0.968, cz + 0.036],
    [0.985, cz + 0.018],
    [0.985, cz - 0.018],
    [0.968, cz - 0.036],
    [0.942, cz - 0.034],
  ];
  addExtrudedProfileX(b, -postX, postX, handrailProfile, true);

  // 3. Double Frieze Rails & Bottom Shoe Rail
  b.addBox(-postX, 0.788, cz - 0.022, postX, 0.816, cz + 0.022);
  b.addBox(-postX, 0.091, cz - 0.022, postX, 0.119, cz + 0.022);
  // Bottom mounting feet anchoring the lower rail to balcony deck
  for (const fx of [-0.48, 0.0, 0.48]) {
    b.addBox(fx - 0.016, 0.020, cz - 0.022, fx + 0.016, 0.091, cz + 0.022);
    b.addBox(fx - 0.028, 0.000, cz - 0.032, fx + 0.028, 0.020, cz + 0.032);
  }

  // 4. Decorative Frieze Geometric Rings & Diamond Bosses (y: 0.816..0.922)
  const ringCount = 9;
  const ringSpan = 1.62;
  const friezeCY = 0.869;
  for (let i = 0; i < ringCount; i++) {
    const rx = -ringSpan * 0.5 + (i / (ringCount - 1)) * ringSpan;
    addTorusRingZ(b, rx, friezeCY, cz, 0.043, 0.009, 8, 4);
    // Small diamond/rosette spacer between adjacent rings
    if (i < ringCount - 1) {
      const mx = rx + (ringSpan / (ringCount - 1)) * 0.5;
      addHorizontalCylinderZ(b, mx, friezeCY, cz - 0.014, cz + 0.014, 0.015, 0.015, 4, true);
    }
  }

  // 5. Collared Vertical Balusters (11 balusters with central ornamental medallion bay)
  const balusterCount = 11;
  const balSpan = 1.68;
  for (let i = 0; i < balusterCount; i++) {
    const bx = -balSpan * 0.5 + (i / (balusterCount - 1)) * balSpan;
    b.addBox(bx - 0.009, 0.119, cz - 0.009, bx + 0.009, 0.788, cz + 0.009);

    // Sculpted bottom & top forged collars on every baluster
    b.addBox(bx - 0.015, 0.152, cz - 0.015, bx + 0.015, 0.178, cz + 0.015);
    b.addBox(bx - 0.015, 0.729, cz - 0.015, bx + 0.015, 0.755, cz + 0.015);

    if (i !== Math.floor(balusterCount / 2)) {
      // Ornate forged central double-collar boss on pickets
      b.addLathe(
        bx,
        cz,
        [
          [0.011, 0.405],
          [0.023, 0.430],
          [0.014, 0.453],
          [0.023, 0.476],
          [0.011, 0.501],
        ],
        6,
        false
      );
    }
  }

  // Central wrought-iron medallion ring & flanking diamond scrollwork struts
  addTorusRingZ(b, 0, 0.453, cz, 0.135, 0.011, 12, 4);
  addTorusRingZ(b, 0, 0.453, cz, 0.068, 0.009, 8, 4);
  addHorizontalCylinderZ(b, 0, 0.453, cz - 0.018, cz + 0.018, 0.024, 0.018, 8);
  // Diagonal diamond frame around central medallion
  const dPts: Vec3[] = [
    [0, 0.64, cz],
    [0.20, 0.453, cz],
    [0, 0.266, cz],
    [-0.20, 0.453, cz],
  ];
  for (let i = 0; i < 4; i++) {
    addStrut(b, dPts[i], dPts[(i + 1) % 4], 0.009, 5, false);
  }

  return b.build();
}

// ============================================================================
// 6. Heavy Cantilevered Stone Balcony Support Corbel (`balc_bracket_hist`)
// ============================================================================

function generateHistoricalBalconyBracket(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 0.26 (x: -0.13..+0.13), height = 0.62 (y: 0..0.62), z: -0.05..+1.20

  // 1. Wall Anchor Back Block (z: -0.05..+0.08)
  b.addBeveledBox(0, 0.31, 0.015, 0.23, 0.60, 0.13, 0.008);

  // 2. Molded Top Bearing Cap / Abacus (y: 0.52..0.62, full cantilever depth)
  b.addBeveledBox(0, 0.535, 0.57, 0.225, 0.030, 1.21, 0.006);
  b.addBeveledBox(0, 0.568, 0.575, 0.245, 0.036, 1.23, 0.007);
  b.addBeveledBox(0, 0.602, 0.575, 0.260, 0.036, 1.25, 0.007);

  // 3. Stepped Underside Console Profile extruded along X (4 sculpted classical tiers)
  const consoleProfile: Vec2[] = [
    [0.525, 0.02],
    [0.020, 0.02],
    [0.020, 0.20], // tier 1 bottom
    [0.065, 0.24],
    [0.125, 0.25],
    [0.145, 0.42], // tier 2 step
    [0.180, 0.46],
    [0.235, 0.48],
    [0.260, 0.68], // tier 3 step
    [0.295, 0.73],
    [0.345, 0.76],
    [0.370, 0.98], // tier 4 step
    [0.410, 1.05],
    [0.455, 1.14], // curved nose under front scroll
    [0.525, 1.16],
  ];
  addExtrudedProfileX(b, -0.098, 0.098, consoleProfile, true);

  // Raised beveled side cheek moldings with recessed stone side panels
  const cheekProfile: Vec2[] = [
    [0.515, 0.04],
    [0.065, 0.04],
    [0.065, 0.21],
    [0.175, 0.43],
    [0.290, 0.69],
    [0.405, 1.00],
    [0.515, 1.12],
  ];
  addExtrudedProfileX(b, -0.114, -0.096, cheekProfile, true);
  addExtrudedProfileX(b, 0.096, 0.114, cheekProfile, true);

  // 4. Chamfered Longitudinal Flutes / Ribs along the stepped underside
  const tiers: Array<{ y: number; z0: number; z1: number }> = [
    { y: 0.020, z0: 0.04, z1: 0.21 },
    { y: 0.145, z0: 0.24, z1: 0.44 },
    { y: 0.260, z0: 0.47, z1: 0.70 },
    { y: 0.370, z0: 0.74, z1: 1.01 },
  ];
  for (const tier of tiers) {
    const tz = (tier.z0 + tier.z1) * 0.5;
    const td = tier.z1 - tier.z0;
    // 3 chamfered underside ribs creating deep recessed flutes between them
    for (const rx of [-0.062, 0.0, 0.062]) {
      b.addBeveledBox(rx, tier.y - 0.008, tz, 0.032, 0.024, td, 0.006);
    }
    // Crisp transverse step riser molding at each console drop
    b.addBeveledBox(0, tier.y + 0.042, tier.z1 + 0.004, 0.216, 0.026, 0.032, 0.005);
  }

  // 5. Carved End Scroll (Outer Cantilevered Volute) & Wall Base Volute
  // Main outer carved end scroll at (y = 0.452, z = 1.115)
  addHorizontalCylinderX(b, -0.116, 0.116, 0.452, 1.115, 0.078, 0.078, 16, true);
  addHorizontalCylinderX(b, -0.124, 0.124, 0.452, 1.115, 0.052, 0.052, 14, true);
  addHorizontalCylinderX(b, -0.130, 0.130, 0.452, 1.115, 0.028, 0.028, 12, true);

  // Secondary base scroll at wall root (y = 0.078, z = 0.195)
  addHorizontalCylinderX(b, -0.112, 0.112, 0.078, 0.195, 0.052, 0.052, 14, true);
  addHorizontalCylinderX(b, -0.122, 0.122, 0.078, 0.195, 0.030, 0.030, 12, true);

  return b.build();
}

// ============================================================================
// 7. Second Empire / Beaux-Arts Mansard Roof Dormer (`dormer_hist_mansard`)
// ============================================================================

function generateHistoricalMansardDormer(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 1.4 (x: -0.70..+0.70), height = 2.0 (y: 0..2.0), z: -0.55..+0.55

  const cheekX = 0.49;
  const cheekT = 0.095;
  const zBack = -0.55;
  const zFrontWall = 0.34;

  // 1. Solid Dormer Cheek Walls + Standing-Seam Zinc Side Panels + Apron Base
  for (const side of [-1, 1]) {
    b.addBox(
      side * cheekX - cheekT * 0.5,
      0.01,
      zBack,
      side * cheekX + cheekT * 0.5,
      1.39,
      zFrontWall
    );
    // Decorative raised standing-seam zinc cheek ribs on exterior side faces
    for (const sz of [-0.36, -0.14, 0.08]) {
      const rx = side * (cheekX + cheekT * 0.5 + 0.008);
      b.addBox(rx - 0.010, 0.08, sz - 0.016, rx + 0.010, 1.32, sz + 0.016);
    }
  }
  // Bottom dormer floor/apron & recessed interior dark cavity backplate
  b.addBox(-cheekX - cheekT * 0.5, 0.0, zBack, cheekX + cheekT * 0.5, 0.09, 0.38);
  b.addBox(-cheekX, 0.09, zBack, cheekX, 1.38, zBack + 0.08);
  b.addBox(-cheekX, 1.32, zBack, cheekX, 1.40, zFrontWall);

  // 2. Projecting Molded Sill Ledge with Paired Corbel Brackets (y: 0.0..0.115)
  const sillProfile: Vec2[] = [
    [0.028, 0.14],
    [0.028, 0.42],
    [0.045, 0.455],
    [0.092, 0.465],
    [0.108, 0.448],
    [0.115, 0.14],
  ];
  addExtrudedProfileX(b, -0.60, 0.60, sillProfile, true);
  for (const side of [-1, 1]) {
    b.addBeveledBox(side * 0.45, 0.020, 0.38, 0.10, 0.040, 0.11, 0.006);
  }

  // 3. Miniature Classical Side Pilasters (x = ±0.46, y = 0.11..1.35)
  for (const side of [-1, 1]) {
    addClassicalPilaster(b, side * 0.46, 0.11, 1.34, 0.24, 0.415, 0.16, 2, {
      plinthHeight: 0.18,
      capitalHeight: 0.16,
      plinthProjection: 0.022,
      capitalProjection: 0.036,
      includeVolutes: true,
    });
  }

  // 4. Recessed 4-Pane Sash Window Frame (x: -0.37..+0.37, y: 0.115..1.32)
  const wHW = 0.375;
  const wY0 = 0.115;
  const wY1 = 1.315;
  const wCY = (wY0 + wY1) * 0.5;
  const frameZ = 0.255;

  // Outer window casing & jambs
  b.addBox(-wHW, wY0, frameZ - 0.06, -wHW + 0.050, wY1, frameZ + 0.06);
  b.addBox(wHW - 0.050, wY0, frameZ - 0.06, wHW, wY1, frameZ + 0.06);
  b.addBox(-wHW, wY1 - 0.056, frameZ - 0.06, wHW, wY1, frameZ + 0.06);
  b.addBox(-wHW, wY0, frameZ - 0.06, wHW, wY0 + 0.056, frameZ + 0.06);

  // Inner recessed sash rails & stiles + 4-pane muntin cross
  const sashZ = 0.22;
  const sashHW = wHW - 0.05;
  b.addBox(-sashHW, wY0 + 0.04, sashZ - 0.023, -sashHW + 0.040, wY1 - 0.04, sashZ + 0.023);
  b.addBox(sashHW - 0.040, wY0 + 0.04, sashZ - 0.023, sashHW, wY1 - 0.04, sashZ + 0.023);
  b.addBox(-sashHW, wY1 - 0.089, sashZ - 0.023, sashHW, wY1 - 0.047, sashZ + 0.023);
  b.addBox(-sashHW, wY0 + 0.046, sashZ - 0.023, sashHW, wY0 + 0.098, sashZ + 0.023);
  // 4-pane vertical mullion & horizontal meeting bar
  b.addBox(-0.013, wY0 + 0.07, sashZ - 0.018, 0.013, wY1 - 0.07, sashZ + 0.018);
  b.addBox(-sashHW + 0.03, wCY, sashZ - 0.012, sashHW - 0.03, wCY + 0.030, sashZ + 0.028);

  // 5. Horizontal Cornice Entablature with Dentils (y: 1.32..1.43)
  const corniceProfile: Vec2[] = [
    [1.32, zBack],
    [1.32, 0.425],
    [1.355, 0.455],
    [1.395, 0.495],
    [1.425, 0.505],
    [1.435, 0.490],
    [1.435, zBack],
  ];
  addExtrudedProfileX(b, -0.64, 0.64, corniceProfile, true);
  // Row of 9 crisp dentil blocks beneath the dormer pediment cornice
  for (let i = 0; i < 9; i++) {
    const dx = -0.44 + (i / 8) * 0.88;
    b.addBox(dx - 0.019, 1.333, 0.425, dx + 0.019, 1.371, 0.465);
  }

  // 6. Triangular Pediment Roof with Swept Eaves & Medallion Tympanum (y: 1.40..1.79)
  // Main gable roof body extending from zBack (-0.55) to z = +0.52 with flared swept eaves
  const roofShellProfile: Vec2[] = [
    [-0.70, 1.405], // left swept eave tip
    [-0.58, 1.415],
    [-0.52, 1.445],
    [0.0, 1.785],   // ridge peak
    [0.52, 1.445],
    [0.58, 1.415],
    [0.70, 1.405],  // right swept eave tip
    [0.70, 1.432],
    [0.56, 1.468],
    [0.0, 1.815],   // outer ridge top
    [-0.56, 1.468],
    [-0.70, 1.432],
  ];
  addExtrudedProfileZ(b, zBack, 0.545, roofShellProfile, true);

  // Solid gable attic core behind front tympanum
  const atticCore: Vec2[] = [
    [-0.54, 1.43],
    [0.54, 1.43],
    [0.0, 1.785],
  ];
  addExtrudedProfileZ(b, zBack, 0.38, atticCore, true);

  // Decorative recessed pediment molding frame + circular Beaux-Arts oculus medallion in tympanum
  addHorizontalCylinderZ(b, 0, 1.565, 0.375, 0.425, 0.095, 0.088, 14);
  addHorizontalCylinderZ(b, 0, 1.565, 0.420, 0.442, 0.062, 0.048, 12);

  // Proud zinc ridge cap cylinder along the roof crest
  addHorizontalCylinderZ(b, 0, 1.818, zBack, 0.545, 0.028, 0.028, 10, true);

  // 7. Turned Beaux-Arts Roof Finial (y: 1.79..2.00 at front ridge apex)
  b.addLathe(
    0,
    0.475,
    [
      [0.048, 1.790],
      [0.042, 1.815],
      [0.024, 1.832],
      [0.036, 1.855],
      [0.030, 1.880],
      [0.014, 1.900],
      [0.024, 1.922],
      [0.022, 1.942],
      [0.009, 1.962],
      [0.0, 2.000],
    ],
    12,
    false
  );

  return b.build();
}

// ============================================================================
// 8. Wall-Mounted Hexagonal Cast-Iron Coach Lantern (`sconce_hist_lantern`)
// ============================================================================

function generateHistoricalLanternSconce(): RawMeshData {
  const b = new MeshBuilder();
  // Bounds: width = 0.28 (x: -0.14..+0.14), height = 0.52 (y: 0..0.52), z: -0.02..+0.32

  const lanternZ = 0.185; // max brim radius 0.135 => zMax = 0.320, x in [-0.135, +0.135]

  // 1. Beveled Wall Mounting Backplate (cartouche shield profile, z: -0.02..+0.022)
  b.addBeveledBox(0, 0.26, 0.001, 0.105, 0.24, 0.042, 0.008);
  // Upper & lower pointed cartouche decorative extensions
  b.addBeveledBox(0, 0.398, 0.003, 0.068, 0.056, 0.034, 0.007);
  b.addBeveledBox(0, 0.122, 0.003, 0.068, 0.056, 0.034, 0.007);
  // 4 forged corner rivet bosses
  for (const sx of [-0.036, 0.036]) {
    for (const sy of [0.165, 0.355]) {
      addHorizontalCylinderZ(b, sx, sy, 0.018, 0.030, 0.009, 0.006, 8);
    }
  }

  // 2. Stepped Scroll Wall Arm & Lower S-Brace
  // Turned center wall boss
  addHorizontalCylinderZ(b, 0, 0.275, 0.015, 0.052, 0.028, 0.020, 12);

  // Upper stepped scroll arm curving out to lantern hood collar
  const upperArmPts: Vec3[] = [
    [0, 0.305, 0.025],
    [0, 0.355, 0.068],
    [0, 0.382, 0.125],
    [0, 0.365, 0.175],
    [0, 0.355, lanternZ],
  ];
  for (let i = 0; i < upperArmPts.length - 1; i++) {
    addStrut(b, upperArmPts[i], upperArmPts[i + 1], 0.010, 6, true);
  }

  // Lower stepped scroll support arm connecting backplate to lantern base
  const lowerArmPts: Vec3[] = [
    [0, 0.245, 0.025],
    [0, 0.195, 0.065],
    [0, 0.140, 0.088],
    [0, 0.108, 0.135],
    [0, 0.115, lanternZ],
  ];
  for (let i = 0; i < lowerArmPts.length - 1; i++) {
    addStrut(b, lowerArmPts[i], lowerArmPts[i + 1], 0.010, 6, true);
  }
  // Decorative curled scroll volute ring tucked inside the arm crook
  addHorizontalCylinderX(b, -0.009, 0.009, 0.175, 0.058, 0.024, 0.024, 12, true);
  addHorizontalCylinderX(b, -0.009, 0.009, 0.325, 0.058, 0.020, 0.020, 10, true);

  // 3. Hexagonal Lantern Base & Bottom Lathed Finial Drop (y: 0.0..0.135)
  b.addLathe(
    0,
    lanternZ,
    [
      [0.0, 0.000],
      [0.014, 0.022],
      [0.020, 0.042],
      [0.011, 0.058],
      [0.026, 0.072],
      [0.046, 0.086],
    ],
    12,
    false
  );
  // Hexagonal tapered lower bowl & rim
  b.addCylinder(0, lanternZ, 0.084, 0.118, 0.052, 0.086, 6, true, true);
  b.addCylinder(0, lanternZ, 0.118, 0.132, 0.092, 0.088, 6, true, true);

  // 4. Inner Candlestick Socket & Bulb Silhouette (centered inside cage)
  b.addLathe(
    0,
    lanternZ,
    [
      [0.022, 0.130],
      [0.014, 0.145],
      [0.012, 0.195],
      [0.019, 0.205],
      [0.012, 0.215],
      [0.020, 0.245],
      [0.016, 0.275],
      [0.0, 0.292],
    ],
    10,
    false
  );

  // 5. Six Corner Hexagonal Cage Bars + Mid Ornamental Ring
  const rBot = 0.080;
  const rTop = 0.114;
  const cageY0 = 0.130;
  const cageY1 = 0.335;
  const midY = (cageY0 + cageY1) * 0.5;
  const rMid = (rBot + rTop) * 0.5;

  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2;
    const a1 = ((i + 1) / 6) * Math.PI * 2;
    const pBot: Vec3 = [Math.cos(a0) * rBot, cageY0, lanternZ + Math.sin(a0) * rBot];
    const pTop: Vec3 = [Math.cos(a0) * rTop, cageY1, lanternZ + Math.sin(a0) * rTop];
    addStrut(b, pBot, pTop, 0.0085, 6, true);

    // Lower & upper hexagonal glazing frame bars connecting adjacent corners
    const pBotNext: Vec3 = [Math.cos(a1) * rBot, cageY0 + 0.006, lanternZ + Math.sin(a1) * rBot];
    const pTopNext: Vec3 = [Math.cos(a1) * rTop, cageY1 - 0.006, lanternZ + Math.sin(a1) * rTop];
    addStrut(b, [pBot[0], cageY0 + 0.006, pBot[2]], pBotNext, 0.0065, 5, true);
    addStrut(b, [pTop[0], cageY1 - 0.006, pTop[2]], pTopNext, 0.0065, 5, true);

    // Subtle mid-height corner decorative boss bead
    const pMid: Vec3 = [Math.cos(a0) * rMid, midY, lanternZ + Math.sin(a0) * rMid];
    b.addCylinder(pMid[0], pMid[2], midY - 0.010, midY + 0.010, 0.012, 0.012, 6);
  }

  // 6. Hexagonal Projecting Eave Brim & Stepped Pagoda Top Hood (y: 0.332..0.448)
  b.addCylinder(0, lanternZ, 0.332, 0.352, 0.122, 0.135, 6, true, true);
  b.addCylinder(0, lanternZ, 0.352, 0.362, 0.135, 0.122, 6, true, true);
  // Lower bell roof tier
  b.addCylinder(0, lanternZ, 0.362, 0.408, 0.118, 0.068, 6, true, true);
  // Upper vent collar & cap tier
  b.addCylinder(0, lanternZ, 0.408, 0.432, 0.056, 0.056, 6, true, true);
  b.addCylinder(0, lanternZ, 0.432, 0.450, 0.066, 0.036, 6, true, true);

  // 6 tiny decorative corner ear finials around the hexagonal eave brim
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const ex = Math.cos(a) * 0.128;
    const ez = lanternZ + Math.sin(a) * 0.128;
    b.addCylinder(ex, ez, 0.350, 0.376, 0.009, 0.003, 6);
  }

  // 7. Lathed Top Hood Finial (y: 0.448..0.520)
  b.addLathe(
    0,
    lanternZ,
    [
      [0.036, 0.448],
      [0.018, 0.460],
      [0.024, 0.476],
      [0.020, 0.492],
      [0.008, 0.504],
      [0.0, 0.520],
    ],
    12,
    false
  );

  return b.build();
}

// ============================================================================
// Exported Historical Catalog Entries
// ============================================================================

export const HISTORICAL_CATALOG_ENTRIES: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'win_hist_double_hung',
      name: 'Historical 6-over-6 Double-Hung Sash Window',
      category: 'window',
      tags: ['historical', '1900s', 'masonry', 'double_hung', 'ornate'],
      eraRange: [1870, 1935],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_hist_double_hung',
        params: {},
      },
      bounds: { width: 1.35, height: 1.9, depth: 0.42 },
      embedDepth: 0.28,
      protrusionDepth: 0.14,
      cutout: { width: 1.22, height: 1.76, offsetY: 0.07 },
      sockets: [],
      defaultColor: [0.84, 0.80, 0.72],
      roughness: 0.76,
      metalness: 0.02,
    },
    generate: () => generateHistoricalDoubleHungWindow(),
  },
  {
    manifest: {
      id: 'storefront_hist_transom',
      name: 'Historical Cast-Iron Commercial Storefront Bay',
      category: 'storefront',
      tags: ['historical', '1900s', 'commercial', 'storefront', 'cast_iron'],
      eraRange: [1875, 1930],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'storefront_hist_transom',
        params: {},
      },
      bounds: { width: 2.8, height: 3.2, depth: 0.48 },
      embedDepth: 0.3,
      protrusionDepth: 0.18,
      cutout: { width: 2.52, height: 3.04, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.20, 0.24, 0.22],
      roughness: 0.42,
      metalness: 0.65,
    },
    generate: () => generateHistoricalStorefront(),
  },
  {
    manifest: {
      id: 'door_hist_arched',
      name: 'Historical Double Paneled Entry Door with Transom',
      category: 'door',
      tags: ['historical', '1900s', 'entrance', 'ornate'],
      eraRange: [1870, 1935],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'door_hist_arched',
        params: {},
      },
      bounds: { width: 1.8, height: 2.7, depth: 0.46 },
      embedDepth: 0.3,
      protrusionDepth: 0.16,
      cutout: { width: 1.56, height: 2.52, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.34, 0.22, 0.15],
      roughness: 0.62,
      metalness: 0.12,
    },
    generate: () => generateHistoricalArchedDoor(),
  },
  {
    manifest: {
      id: 'cornice_bracket_hist',
      name: 'Historical Scrolled Cornice Corbel Bracket',
      category: 'cornice_bracket',
      tags: ['historical', '1900s', 'ornate', 'corbel'],
      eraRange: [1865, 1930],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'cornice_bracket_hist',
        params: {},
      },
      bounds: { width: 0.22, height: 0.58, depth: 0.54 },
      embedDepth: 0.04,
      protrusionDepth: 0.5,
      sockets: [],
      defaultColor: [0.78, 0.74, 0.67],
      roughness: 0.76,
      metalness: 0.05,
    },
    generate: () => generateHistoricalCorniceBracket(),
  },
  {
    manifest: {
      id: 'balc_rail_hist_iron',
      name: 'Historical Wrought-Iron Balcony Railing',
      category: 'balcony_railing',
      tags: ['historical', '1900s', 'wrought_iron', 'ornate'],
      eraRange: [1870, 1935],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_rail_hist_iron',
        params: {},
      },
      bounds: { width: 2.0, height: 1.08, depth: 0.1 },
      embedDepth: 0.0,
      protrusionDepth: 0.08,
      sockets: [],
      defaultColor: [0.12, 0.13, 0.14],
      roughness: 0.38,
      metalness: 0.85,
    },
    generate: () => generateHistoricalBalconyRailing(),
  },
  {
    manifest: {
      id: 'balc_bracket_hist',
      name: 'Historical Cantilevered Stone Balcony Corbel',
      category: 'balcony_bracket',
      tags: ['historical', '1900s', 'masonry', 'corbel'],
      eraRange: [1870, 1935],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'balc_bracket_hist',
        params: {},
      },
      bounds: { width: 0.26, height: 0.62, depth: 1.25 },
      embedDepth: 0.06,
      protrusionDepth: 1.2,
      sockets: [],
      defaultColor: [0.76, 0.72, 0.65],
      roughness: 0.82,
      metalness: 0.0,
    },
    generate: () => generateHistoricalBalconyBracket(),
  },
  {
    manifest: {
      id: 'dormer_hist_mansard',
      name: 'Historical Beaux-Arts Mansard Roof Dormer',
      category: 'dormer',
      tags: ['historical', '1900s', 'mansard', 'ornate'],
      eraRange: [1865, 1925],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'dormer_hist_mansard',
        params: {},
      },
      bounds: { width: 1.4, height: 2.0, depth: 1.1 },
      embedDepth: 0.55,
      protrusionDepth: 0.55,
      sockets: [],
      defaultColor: [0.72, 0.70, 0.66],
      roughness: 0.68,
      metalness: 0.15,
    },
    generate: () => generateHistoricalMansardDormer(),
  },
  {
    manifest: {
      id: 'sconce_hist_lantern',
      name: 'Historical Cast-Iron Hexagonal Coach Lantern',
      category: 'sconce',
      tags: ['historical', '1900s', 'lighting', 'cast_iron'],
      eraRange: [1870, 1935],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sconce_hist_lantern',
        params: {},
      },
      bounds: { width: 0.28, height: 0.52, depth: 0.34 },
      embedDepth: 0.02,
      protrusionDepth: 0.32,
      sockets: [],
      defaultColor: [0.13, 0.14, 0.15],
      roughness: 0.35,
      metalness: 0.88,
    },
    generate: () => generateHistoricalLanternSconce(),
  },
];
