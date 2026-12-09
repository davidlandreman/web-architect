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
// Shared Low-Level 3D Geometry Helpers (all guaranteed unit outward normals)
// ============================================================================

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
 * Emit a solid oriented box given a center, a right-handed orthonormal frame `(axisX, axisY, axisZ)`
 * where `axisX x axisY = axisZ`, and half-extents `(hx, hy, hz)`.
 */
function addOrientedBox(
  mb: MeshBuilder,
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

  // +Z
  mb.addQuad(pt(-1, -1, 1), pt(1, -1, 1), pt(1, 1, 1), pt(-1, 1, 1));
  // -Z
  mb.addQuad(pt(1, -1, -1), pt(-1, -1, -1), pt(-1, 1, -1), pt(1, 1, -1));
  // +X
  mb.addQuad(pt(1, -1, 1), pt(1, -1, -1), pt(1, 1, -1), pt(1, 1, 1));
  // -X
  mb.addQuad(pt(-1, -1, -1), pt(-1, -1, 1), pt(-1, 1, 1), pt(-1, 1, -1));
  // +Y
  mb.addQuad(pt(-1, 1, 1), pt(1, 1, 1), pt(1, 1, -1), pt(-1, 1, -1));
  // -Y
  mb.addQuad(pt(-1, -1, -1), pt(1, -1, -1), pt(1, -1, 1), pt(-1, -1, 1));
}

/** Build a right-handed basis `(eX, eY, eZ)` with `eY` aligned along `dir`. */
function basisFromY(dir: Vec3): { eX: Vec3; eY: Vec3; eZ: Vec3 } {
  const eY = normalize3(dir);
  const ref: Vec3 = Math.abs(eY[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const eX = normalize3(cross3(ref, eY));
  const eZ = normalize3(cross3(eX, eY));
  return { eX, eY, eZ };
}

/** Emit a rectangular structural strut from 3D point `a` to `b` with cross-section `width x depth`. */
function addStrut(mb: MeshBuilder, a: Vec3, b: Vec3, width: number, depth = width): void {
  const delta = sub3(b, a);
  const len = Math.hypot(delta[0], delta[1], delta[2]);
  if (len < 1e-5) return;
  const { eX, eY, eZ } = basisFromY(delta);
  const center: Vec3 = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
  addOrientedBox(mb, center, eX, eY, eZ, width * 0.5, len * 0.5, depth * 0.5);
}

/** Emit an arbitrarily oriented cylinder/frustum from 3D point `a` to `b`. */
function addTube(
  mb: MeshBuilder,
  a: Vec3,
  b: Vec3,
  radiusA: number,
  radiusB = radiusA,
  segments = 10,
  capA = true,
  capB = true
): void {
  const delta = sub3(b, a);
  const len = Math.hypot(delta[0], delta[1], delta[2]);
  if (len < 1e-5) return;
  const { eX, eY, eZ } = basisFromY(delta);
  const n = Math.max(3, segments);

  const ringPt = (origin: Vec3, r: number, angle: number): Vec3 => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [
      origin[0] + (c * eX[0] + s * eZ[0]) * r,
      origin[1] + (c * eX[1] + s * eZ[1]) * r,
      origin[2] + (c * eX[2] + s * eZ[2]) * r,
    ];
  };

  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const b0 = ringPt(a, radiusA, a1);
    const b1 = ringPt(a, radiusA, a0);
    const t1 = ringPt(b, radiusB, a0);
    const t0 = ringPt(b, radiusB, a1);
    if (radiusA > 1e-6 && radiusB > 1e-6) {
      mb.addQuad(b0, b1, t1, t0);
    } else if (radiusA <= 1e-6 && radiusB > 1e-6) {
      mb.addFlatTri(a, t1, t0);
    } else if (radiusA > 1e-6 && radiusB <= 1e-6) {
      mb.addFlatTri(b0, b1, b);
    }
    if (capB && radiusB > 1e-6) {
      mb.addFlatTri(b, t0, t1);
    }
    if (capA && radiusA > 1e-6) {
      mb.addFlatTri(a, b1, b0);
    }
  }
}

/**
 * Emit a surface of revolution oriented along an arbitrary axis from `origin` along unit `axis`.
 * Profile points are `[radius, distAlongAxis]` ordered in increasing `distAlongAxis`.
 */
function addOrientedLathe(
  mb: MeshBuilder,
  origin: Vec3,
  axis: Vec3,
  profile: readonly Vec2[],
  segments = 12,
  capEnds = true
): void {
  if (profile.length < 2) return;
  const { eX, eY, eZ } = basisFromY(axis);
  const n = Math.max(3, segments);

  const pt = (r: number, d: number, angle: number): Vec3 => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [
      origin[0] + eY[0] * d + (c * eX[0] + s * eZ[0]) * r,
      origin[1] + eY[1] * d + (c * eX[1] + s * eZ[1]) * r,
      origin[2] + eY[2] * d + (c * eX[2] + s * eZ[2]) * r,
    ];
  };

  for (let p = 0; p < profile.length - 1; p++) {
    const [r0, d0] = profile[p];
    const [r1, d1] = profile[p + 1];
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const v00 = pt(r0, d0, a1);
      const v10 = pt(r0, d0, a0);
      const v11 = pt(r1, d1, a0);
      const v01 = pt(r1, d1, a1);
      if (r0 > 1e-6 && r1 > 1e-6) {
        mb.addQuad(v00, v10, v11, v01);
      } else if (r0 <= 1e-6 && r1 > 1e-6) {
        mb.addFlatTri(add3(origin, scale3(eY, d0)), v11, v01);
      } else if (r0 > 1e-6 && r1 <= 1e-6) {
        mb.addFlatTri(v00, v10, add3(origin, scale3(eY, d1)));
      }
    }
  }

  if (capEnds) {
    const first = profile[0];
    const last = profile[profile.length - 1];
    if (first[0] > 1e-6) {
      const c0 = add3(origin, scale3(eY, first[1]));
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        mb.addFlatTri(c0, pt(first[0], first[1], a0), pt(first[0], first[1], a1));
      }
    }
    if (last[0] > 1e-6) {
      const c1 = add3(origin, scale3(eY, last[1]));
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        mb.addFlatTri(c1, pt(last[0], last[1], a1), pt(last[0], last[1], a0));
      }
    }
  }
}

/**
 * Emit a torus ring oriented around arbitrary unit `axis` (normal to ring plane),
 * centered at `center`.
 */
function addOrientedTorus(
  mb: MeshBuilder,
  center: Vec3,
  axis: Vec3,
  majorR: number,
  minorR: number,
  majorSegs = 16,
  minorSegs = 6
): void {
  const { eX, eY, eZ } = basisFromY(axis);
  const uN = Math.max(6, majorSegs);
  const vN = Math.max(4, minorSegs);

  const pt = (u: number, v: number): Vec3 => {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    const r = majorR + minorR * cv;
    return [
      center[0] + (cu * eX[0] + su * eZ[0]) * r + eY[0] * (minorR * sv),
      center[1] + (cu * eX[1] + su * eZ[1]) * r + eY[1] * (minorR * sv),
      center[2] + (cu * eX[2] + su * eZ[2]) * r + eY[2] * (minorR * sv),
    ];
  };

  for (let i = 0; i < uN; i++) {
    const u0 = (i / uN) * Math.PI * 2;
    const u1 = ((i + 1) / uN) * Math.PI * 2;
    for (let j = 0; j < vN; j++) {
      const v0 = (j / vN) * Math.PI * 2;
      const v1 = ((j + 1) / vN) * Math.PI * 2;
      mb.addQuad(pt(u1, v0), pt(u0, v0), pt(u0, v1), pt(u1, v1));
    }
  }
}

/**
 * Sweep a circular tube along a 3D polyline using parallel-transport frames
 * so curved arms and scrolled legs have smooth, twist-free outward normals.
 */
function addSweptTube(
  mb: MeshBuilder,
  points: readonly Vec3[],
  radii: readonly number[],
  segments = 6,
  capStart = true,
  capEnd = true
): void {
  if (points.length < 2) return;
  const n = Math.max(3, segments);
  const count = points.length;

  const tangents: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(count - 1, i + 1)];
    tangents.push(normalize3(sub3(next, prev)));
  }

  const frames: Array<{ eX: Vec3; eY: Vec3; eZ: Vec3 }> = [];
  frames.push(basisFromY(tangents[0]));
  for (let i = 1; i < count; i++) {
    const prevX = frames[i - 1].eX;
    const t = tangents[i];
    const proj = dot3(prevX, t);
    let candX: Vec3 = [prevX[0] - proj * t[0], prevX[1] - proj * t[1], prevX[2] - proj * t[2]];
    if (Math.hypot(candX[0], candX[1], candX[2]) < 1e-5) {
      candX = basisFromY(t).eX;
    } else {
      candX = normalize3(candX);
    }
    const eZ = normalize3(cross3(candX, t));
    frames.push({ eX: candX, eY: t, eZ });
  }

  const rings: Vec3[][] = [];
  for (let k = 0; k < count; k++) {
    const p = points[k];
    const r = radii[Math.min(k, radii.length - 1)];
    const { eX, eZ } = frames[k];
    const ring: Vec3[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      ring.push([
        p[0] + (c * eX[0] + s * eZ[0]) * r,
        p[1] + (c * eX[1] + s * eZ[1]) * r,
        p[2] + (c * eX[2] + s * eZ[2]) * r,
      ]);
    }
    rings.push(ring);
  }

  for (let k = 0; k < count - 1; k++) {
    const r0 = rings[k];
    const r1 = rings[k + 1];
    for (let i = 0; i < n; i++) {
      const iNext = (i + 1) % n;
      mb.addQuad(r0[iNext], r0[i], r1[i], r1[iNext]);
    }
  }

  if (capStart) {
    const r0 = rings[0];
    const p0 = points[0];
    for (let i = 0; i < n; i++) {
      const iNext = (i + 1) % n;
      mb.addFlatTri(p0, r0[i], r0[iNext]);
    }
  }
  if (capEnd) {
    const rLast = rings[count - 1];
    const pLast = points[count - 1];
    for (let i = 0; i < n; i++) {
      const iNext = (i + 1) % n;
      mb.addFlatTri(pLast, rLast[iNext], rLast[i]);
    }
  }
}

/**
 * Emit a watertight double-sided undulating fabric mesh from front (-Z) and back (+Z) grids.
 * Expects `sideSign < 0` when grid column `i` runs in `+X` direction, and `sideSign > 0` when `i` runs in `-X`.
 */
function addFabricPanelFromGrids(
  mb: MeshBuilder,
  frontGrid: readonly (readonly Vec3[])[],
  backGrid: readonly (readonly Vec3[])[],
  colsRunningPosX: boolean
): void {
  const rows = frontGrid.length - 1;
  const cols = frontGrid[0].length - 1;

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const f00 = frontGrid[j][i];
      const f10 = frontGrid[j][i + 1];
      const f11 = frontGrid[j + 1][i + 1];
      const f01 = frontGrid[j + 1][i];

      const b00 = backGrid[j][i];
      const b10 = backGrid[j][i + 1];
      const b11 = backGrid[j + 1][i + 1];
      const b01 = backGrid[j + 1][i];

      if (colsRunningPosX) {
        mb.addQuad(f10, f00, f01, f11);
        mb.addQuad(b00, b10, b11, b01);
      } else {
        mb.addQuad(f00, f10, f11, f01);
        mb.addQuad(b10, b00, b01, b11);
      }
    }
  }

  // Stitch top (+Y) and bottom (-Y) edges
  for (let i = 0; i < cols; i++) {
    if (colsRunningPosX) {
      mb.addQuad(frontGrid[rows][i], frontGrid[rows][i + 1], backGrid[rows][i + 1], backGrid[rows][i]);
      mb.addQuad(backGrid[0][i], backGrid[0][i + 1], frontGrid[0][i + 1], frontGrid[0][i]);
    } else {
      mb.addQuad(frontGrid[rows][i + 1], frontGrid[rows][i], backGrid[rows][i], backGrid[rows][i + 1]);
      mb.addQuad(backGrid[0][i + 1], backGrid[0][i], frontGrid[0][i], frontGrid[0][i + 1]);
    }
  }

  // Stitch left & right vertical hems
  for (let j = 0; j < rows; j++) {
    if (colsRunningPosX) {
      mb.addQuad(frontGrid[j][0], backGrid[j][0], backGrid[j + 1][0], frontGrid[j + 1][0]);
      mb.addQuad(backGrid[j][cols], frontGrid[j][cols], frontGrid[j + 1][cols], backGrid[j + 1][cols]);
    } else {
      mb.addQuad(backGrid[j][0], frontGrid[j][0], frontGrid[j + 1][0], backGrid[j + 1][0]);
      mb.addQuad(frontGrid[j][cols], backGrid[j][cols], backGrid[j + 1][cols], frontGrid[j + 1][cols]);
    }
  }
}

// ============================================================================
// 1. Heavy 1900s Stained Timber Venetian Blinds (`int_blinds_wood_heavy`)
// Window-mounted: origin bottom-center at z = 0, facing +Z outward toward window
// Bounds: { width: 1.32, height: 1.65, depth: 0.10 }
// ============================================================================

function generateIntBlindsWoodHeavy(): RawMeshData {
  const mb = new MeshBuilder();

  const w = 1.32;
  const h = 1.65;
  const slatW = 1.24;

  // --- 1. Molded Architectural Crown Valance Box (y = 1.50 .. 1.65) ---
  // Main structural wood headrail trough
  mb.addBox(-0.625, 1.515, -0.032, 0.625, 1.622, 0.044);
  // Front molded valance fascia board (-Z interior side)
  mb.addBeveledBox(0, 1.568, -0.036, 1.28, 0.118, 0.018, 0.004);
  // Projecting upper crown cornice lip (flaring to full 1.32m x 0.10m bounds)
  mb.addBeveledBox(0, 1.635, -0.002, w, 0.03, 0.096, 0.007);
  // Lower ogee decorative valance fillet bead
  mb.addBox(-0.648, 1.502, -0.046, 0.648, 1.518, -0.026);
  // Left & right mitered valance side returns
  for (const sx of [-1, 1]) {
    mb.addBox(sx * 0.632 - 0.012, 1.508, -0.045, sx * 0.632 + 0.012, 1.622, 0.048);
    // Steel jamb mounting brackets at +Z window face
    mb.addBox(sx * 0.56 - 0.02, 1.535, 0.042, sx * 0.56 + 0.02, 1.615, 0.05);
  }

  // --- 2. 18 Thick Angled Wide Basswood Slats (y = 0.095 .. 1.475) ---
  const slatCount = 18;
  const slatYStart = 0.098;
  const slatYEnd = 1.468;
  const tilt = (32 * Math.PI) / 180;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const axisX: Vec3 = [1, 0, 0];
  const axisY: Vec3 = [0, ct, -st];
  const axisZ: Vec3 = [0, st, ct];

  for (let i = 0; i < slatCount; i++) {
    const sy = slatYStart + (i / (slatCount - 1)) * (slatYEnd - slatYStart);
    addOrientedBox(mb, [0, sy, 0.002], axisX, axisY, axisZ, slatW * 0.5, 0.0045, 0.031);
  }

  // --- 3. Weighted Molded Timber Bottom Rail (y = 0.0 .. 0.050) ---
  mb.addBeveledBox(0, 0.025, 0.002, slatW + 0.012, 0.05, 0.068, 0.008);
  // Bottom tape anchor cleats & brass end buttons
  for (const lx of [-0.42, 0, 0.42]) {
    mb.addBox(lx - 0.02, 0.0, -0.024, lx + 0.02, 0.008, 0.028);
  }

  // --- 4. Three Wide 1900s Cotton Twill Cloth Ladder Tapes (x = -0.42, 0, +0.42) ---
  for (const lx of [-0.42, 0, 0.42]) {
    // Wide front (-Z) & back (+Z) woven cloth vertical ribbons
    mb.addBox(lx - 0.016, 0.048, -0.032, lx + 0.016, 1.515, -0.027);
    mb.addBox(lx - 0.016, 0.048, 0.031, lx + 0.016, 1.515, 0.036);
    // Horizontal cross-ladder support tapes beneath every second slat
    for (let i = 0; i < slatCount; i += 2) {
      const sy = slatYStart + (i / (slatCount - 1)) * (slatYEnd - slatYStart) - 0.007;
      mb.addBox(lx - 0.012, sy - 0.002, -0.028, lx + 0.012, sy + 0.002, 0.032);
    }
  }

  // --- 5. Left Tilt Cords & Right Lift Cords with Turned Wooden Bell Tassels ---
  const addBellTassel = (cx: number, cz: number, botY: number) => {
    mb.addLathe(
      cx,
      cz,
      [
        [0.013, botY],
        [0.015, botY + 0.012],
        [0.011, botY + 0.03],
        [0.007, botY + 0.046],
        [0.0035, botY + 0.054],
      ],
      8,
      true
    );
  };

  // Left twin tilt cords & acorn pulls
  for (const [cx, botY] of [
    [-0.565, 0.56],
    [-0.53, 0.64],
  ] as const) {
    mb.addCylinder(cx, -0.034, botY + 0.05, 1.512, 0.0032, 0.0032, 6);
    addBellTassel(cx, -0.034, botY);
  }

  // Right twin lift cords, wooden cord equalizer & heavy bell tassels
  for (const [cx, botY] of [
    [0.535, 0.44],
    [0.568, 0.39],
  ] as const) {
    mb.addCylinder(cx, -0.034, botY + 0.05, 1.512, 0.0032, 0.0032, 6);
    addBellTassel(cx, -0.034, botY);
  }
  // Wooden cord condenser/equalizer bead
  mb.addLathe(
    0.551,
    -0.034,
    [
      [0.008, 0.72],
      [0.014, 0.735],
      [0.014, 0.76],
      [0.008, 0.775],
    ],
    8,
    true
  );

  // Brass wall cleat tie-off on right jamb
  mb.addBox(0.618, 0.52, -0.012, 0.632, 0.61, 0.006);

  void h;
  return mb.build();
}

// ============================================================================
// 2. Classic Pull-Down Linen Roller Shade (`int_blinds_roller_shade`)
// Window-mounted: origin bottom-center at z = 0, facing +Z outward toward window
// Bounds: { width: 1.30, height: 1.55, depth: 0.08 }
// ============================================================================

function generateIntBlindsRollerShade(): RawMeshData {
  const mb = new MeshBuilder();

  const rollerY = 1.515;
  const rollerZ = 0.004;
  const rollerR = 0.033;
  const shadeHalfW = 0.605;

  // --- 1. Spring-Loaded Cylindrical Linen Roller Barrel (y = 1.482 .. 1.548) ---
  addTube(mb, [-shadeHalfW, rollerY, rollerZ], [shadeHalfW, rollerY, rollerZ], rollerR, rollerR, 18);
  // Brass end ferrules & steel ratchet/pivot pins
  for (const sx of [-1, 1]) {
    addTube(
      mb,
      [sx * shadeHalfW, rollerY, rollerZ],
      [sx * (shadeHalfW + 0.016), rollerY, rollerZ],
      rollerR + 0.002,
      rollerR + 0.002,
      14
    );
    addTube(
      mb,
      [sx * (shadeHalfW + 0.014), rollerY, rollerZ],
      [sx * 0.636, rollerY, rollerZ],
      0.006,
      0.006,
      6
    );
  }

  // --- 2. Cast-Brass Window-Jamb Mounting Brackets (x = ±0.638) ---
  for (const sx of [-1, 1]) {
    const bx = sx * 0.638;
    // Jamb flange plate against +Z window frame (z = 0.032..0.040)
    mb.addBox(bx - 0.012, rollerY - 0.042, 0.031, bx + 0.012, rollerY + 0.035, 0.04);
    // Projecting slotted bracket ear holding roller pin
    mb.addBeveledBox(bx, rollerY - 0.004, 0.012, 0.016, 0.048, 0.054, 0.003);
    // Decorative lower bracket gusset strut
    addStrut(mb, [bx, rollerY - 0.038, 0.032], [bx, rollerY - 0.016, -0.008], 0.01, 0.012);
  }

  // --- 3. Pulled-Down Holland Linen Shade Cloth (y = 0.148 .. 1.515) ---
  const cols = 14;
  const rows = 8;
  const clothTop = rollerY;
  const clothBot = 0.148;
  const sheetZ = rollerZ - rollerR + 0.004; // hangs cleanly off front (-Z) tangent of barrel
  const halfT = 0.0032;

  const fGrid: Vec3[][] = [];
  const bGrid: Vec3[][] = [];
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    const y = clothBot + v * (clothTop - clothBot);
    // Gentle tension sag in the center of the linen cloth
    const vBow = Math.sin(v * Math.PI);
    const fRow: Vec3[] = [];
    const bRow: Vec3[] = [];
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const x = -shadeHalfW + u * (shadeHalfW * 2);
      const ripple = 0.0035 * Math.sin(u * Math.PI * 3) * vBow;
      const zMid = sheetZ + ripple;
      fRow.push([x, y, zMid - halfT]);
      bRow.push([x, y, zMid + halfT]);
    }
    fGrid.push(fRow);
    bGrid.push(bRow);
  }
  addFabricPanelFromGrids(mb, fGrid, bGrid, true);

  // --- 4. Concealed Wooden Hem Slat Pocket & Scalloped Edwardian Bottom Skirt ---
  // Weighted wooden hem bar sewn inside bottom pocket (y = 0.132 .. 0.168)
  mb.addBeveledBox(0, 0.15, sheetZ, shadeHalfW * 2 + 0.004, 0.036, 0.016, 0.004);

  // Scalloped 7-lobe decorative hem skirt hanging below hem bar (y = 0.088 .. 0.145)
  const scallopCount = 7;
  const scCols = scallopCount * 4; // 28 columns -> crisp rounded arch lobes
  const scRows = 2;
  const scFront: Vec3[][] = [];
  const scBack: Vec3[][] = [];
  for (let j = 0; j <= scRows; j++) {
    const v = j / scRows; // 0 = scalloped lower tip, 1 = pocket seam
    const fRow: Vec3[] = [];
    const bRow: Vec3[] = [];
    for (let i = 0; i <= scCols; i++) {
      const u = i / scCols;
      const x = -shadeHalfW + u * (shadeHalfW * 2);
      // 7 crisp arch scallops (deepest at lobe centers, notched at lobe valleys)
      const lobePhase = (u * scallopCount) % 1;
      const arch = Math.sin(lobePhase * Math.PI);
      const botY = 0.122 - 0.044 * arch;
      const y = botY + v * (0.144 - botY);
      const zMid = sheetZ - 0.002 * (1 - v);
      fRow.push([x, y, zMid - 0.0038]);
      bRow.push([x, y, zMid + 0.0038]);
    }
    scFront.push(fRow);
    scBack.push(bRow);
  }
  addFabricPanelFromGrids(mb, scFront, scBack, true);

  // Tiny decorative braided bullion drops at the 6 interior scallop cusp valleys
  for (let k = 1; k < scallopCount; k++) {
    const ux = -shadeHalfW + (k / scallopCount) * (shadeHalfW * 2);
    mb.addCylinder(ux, sheetZ - 0.002, 0.095, 0.122, 0.006, 0.003, 6);
  }

  // --- 5. Central Brass Eyelet, Pull Cord & Crocheted Ring Pull (y = 0.0 .. 0.15) ---
  // Brass grommet eyelet at center of hem bar
  addTube(mb, [0, 0.148, sheetZ - 0.01], [0, 0.148, sheetZ + 0.01], 0.011, 0.011, 10);
  // Hanging braided pull cord
  mb.addCylinder(0, sheetZ - 0.003, 0.056, 0.146, 0.0032, 0.0032, 6);
  // Turned knot ferrule above ring
  mb.addLathe(
    0,
    sheetZ - 0.003,
    [
      [0.007, 0.05],
      [0.01, 0.058],
      [0.006, 0.068],
    ],
    8,
    true
  );
  // Classic circular crocheted ring pull facing outward in XY plane (bottom rests at y = 0.0)
  addOrientedTorus(mb, [0, 0.026, sheetZ - 0.003], [0, 0, 1], 0.021, 0.005, 16, 6);

  return mb.build();
}

// ============================================================================
// 3. Grand Victorian Draped Valance Curtains (`int_curtains_valance`)
// Window-mounted: origin bottom-center at z = 0, facing +Z outward toward window
// Bounds: { width: 1.55, height: 1.95, depth: 0.16 }
// ============================================================================

function generateIntCurtainsValance(): RawMeshData {
  const mb = new MeshBuilder();

  const poleY = 1.87;
  const poleZ = 0.012;

  // --- 1. Molded Pelmet Cornice Board & Carved Curtain Pole (y = 1.84 .. 1.95) ---
  // Stepped Victorian wooden cornice cap crowning the pelmet valance (reaches y = 1.95)
  mb.addBeveledBox(0, 1.932, 0.0, 1.54, 0.036, 0.156, 0.008);
  mb.addBox(-0.745, 1.882, -0.068, 0.745, 1.916, 0.072);
  // Wall mounting cleats on +Z back
  for (const bx of [-0.62, 0.62]) {
    mb.addBox(bx - 0.022, 1.835, 0.068, bx + 0.022, 1.915, 0.08);
  }

  // Carved drapery pole tucked just beneath cornice with turned finials reaching x = ±0.775
  addTube(mb, [-0.68, poleY, poleZ], [0.68, poleY, poleZ], 0.016, 0.016, 8);
  const finialProf: readonly Vec2[] = [
    [0.02, 0.0],
    [0.028, 0.018],
    [0.016, 0.034],
    [0.032, 0.056],
    [0.024, 0.078],
    [0.0, 0.095],
  ];
  addOrientedLathe(mb, [-0.68, poleY, poleZ], [-1, 0, 0], finialProf, 8, true);
  addOrientedLathe(mb, [0.68, poleY, poleZ], [1, 0, 0], finialProf, 8, true);

  // --- 2. Scalloped Box-Pleat Top Pelmet Valance (y = 1.54 .. 1.89) ---
  // 3 grand arched Victorian scallops across full width, with crisp pleated ridges
  const valCols = 15;
  const valRows = 3;
  const valHalfW = 0.73;
  const valZ = -0.056;
  const valFront: Vec3[][] = [];
  const valBack: Vec3[][] = [];

  for (let j = 0; j <= valRows; j++) {
    const v = j / valRows; // 0 = scalloped lower hem, 1 = cornice tuck
    const fRow: Vec3[] = [];
    const bRow: Vec3[] = [];
    for (let i = 0; i <= valCols; i++) {
      const u = i / valCols;
      const x = -valHalfW + u * (valHalfW * 2);
      // 3 sweeping swag scallops across width
      const swagPhase = (u * 3) % 1;
      const swagDip = Math.sin(swagPhase * Math.PI);
      // Deeper side cascade tails at outer edges
      const sideTail = Math.pow(Math.abs(u - 0.5) * 2, 3) * 0.14;
      const botY = 1.71 - 0.12 * swagDip - sideTail;
      const y = botY + v * (1.89 - botY);
      // Crisp box-pleat undulation in Z
      const pleat = 0.014 * Math.cos(u * Math.PI * 10) * (1 - 0.4 * v);
      const zMid = valZ + pleat;
      fRow.push([x, y, zMid - 0.0055]);
      bRow.push([x, y, zMid + 0.0055]);
    }
    valFront.push(fRow);
    valBack.push(bRow);
  }
  addFabricPanelFromGrids(mb, valFront, valBack, true);

  // Side pelmet returns closing the left & right depth back to window frame (+Z)
  for (const sx of [-1, 1]) {
    mb.addBox(sx * valHalfW - 0.008, 1.56, valZ, sx * valHalfW + 0.008, 1.89, 0.068);
  }

  // 4 ornate hanging bullion valance tassels at the scallop nodes
  for (const tx of [-0.72, -0.243, 0.243, 0.72]) {
    const ty = Math.abs(tx) > 0.5 ? 1.56 : 1.705;
    mb.addLathe(
      tx,
      valZ - 0.004,
      [
        [0.014, ty - 0.085],
        [0.016, ty - 0.055],
        [0.008, ty - 0.025],
        [0.005, ty + 0.005],
      ],
      6,
      true
    );
  }

  // --- 3. Grand Sweeping Gathered Side Drapery Panels (y = 0.0 .. 1.84) ---
  const cols = 8;
  const rows = 7;
  const panelTop = 1.84;
  const panelBot = 0.0;
  const halfThick = 0.006;

  for (const side of [-1, 1]) {
    const fGrid: Vec3[][] = [];
    const bGrid: Vec3[][] = [];

    for (let j = 0; j <= rows; j++) {
      const v = j / rows; // 0 = floor hem, 1 = top beneath pelmet
      const y = panelBot + v * (panelTop - panelBot);

      // Dramatic Beaux-Arts hourglass tie-back gather centered at v = 0.42 (y ~ 0.77)
      const wDist = (v - 0.42) / 0.22;
      const pinch = Math.exp(-wDist * wDist);

      const outerAbsX = 0.715 - 0.02 * pinch;
      // Sweeps wide at upper pelmet and floor, cinched tightly at tie-back waist
      const innerAbsX = 0.16 + 0.09 * (1 - v) + 0.29 * pinch;
      const pleatAmp = 0.024 + 0.016 * Math.sin(v * Math.PI) + 0.008 * pinch;

      const fRow: Vec3[] = [];
      const bRow: Vec3[] = [];
      for (let i = 0; i <= cols; i++) {
        const u = i / cols; // 0 = outer edge, 1 = inner sweeping edge
        const absX = outerAbsX + u * (innerAbsX - outerAbsX);
        const x = side * absX;
        const wave = Math.sin(u * 3.5 * Math.PI * 2 + (side < 0 ? 0.25 : 0.85));
        const zMid = 0.008 + wave * pleatAmp - 0.012 * pinch;
        fRow.push([x, y, zMid - halfThick]);
        bRow.push([x, y, zMid + halfThick]);
      }
      fGrid.push(fRow);
      bGrid.push(bRow);
    }

    addFabricPanelFromGrids(mb, fGrid, bGrid, side < 0);

    // Sculpted gilded tie-back sash collar, wall rosette & corded tassel (y ~ 0.77)
    const tieY = 0.77;
    mb.addBeveledBox(side * 0.575, tieY, 0.0, 0.27, 0.052, 0.098, 0.012);
    // Wall holdback brass rosette pin
    addTube(mb, [side * 0.7, tieY, 0.072], [side * 0.7, tieY, -0.01], 0.01, 0.01, 6);
    // Hanging braided tie-back tassel
    mb.addLathe(
      side * 0.445,
      -0.044,
      [
        [0.018, tieY - 0.16],
        [0.02, tieY - 0.11],
        [0.009, tieY - 0.055],
        [0.006, tieY],
      ],
      6,
      true
    );
  }

  return mb.build();
}

// ============================================================================
// 4. Half-Height Parisian Café Curtains (`int_curtains_sheer_cafe`)
// Window-mounted: origin bottom-center at z = 0, facing +Z outward toward window
// Bounds: { width: 1.36, height: 0.95, depth: 0.10 }
// ============================================================================

function generateIntCurtainsSheerCafe(): RawMeshData {
  const mb = new MeshBuilder();

  const rodY = 0.928;
  const rodZ = -0.01;
  const rodHalfSpan = 0.625;

  // --- 1. Mid-Window Solid Brass Café Rod, Finials & Mullion Brackets ---
  addTube(mb, [-rodHalfSpan, rodY, rodZ], [rodHalfSpan, rodY, rodZ], 0.0095, 0.0095, 10);

  // Turned spherical brass ball finials reaching x = ±0.68 and top y = 0.950
  const ballFinial: readonly Vec2[] = [
    [0.012, 0.0],
    [0.009, 0.014],
    [0.021, 0.028],
    [0.022, 0.039],
    [0.0, 0.055],
  ];
  addOrientedLathe(mb, [-rodHalfSpan, rodY, rodZ], [-1, 0, 0], ballFinial, 8, true);
  addOrientedLathe(mb, [rodHalfSpan, rodY, rodZ], [1, 0, 0], ballFinial, 8, true);

  // 3 brass window-frame mounting brackets (left, center, right) back to +Z = 0.050
  for (const bx of [-0.59, 0, 0.59]) {
    addTube(mb, [bx, rodY, 0.044], [bx, rodY, rodZ], 0.0065, 0.0065, 6);
    // Oval brass escutcheon mount plate
    addTube(mb, [bx, rodY, 0.041], [bx, rodY, 0.05], 0.019, 0.019, 8);
    // Saddle clip around rod
    mb.addBox(bx - 0.009, rodY - 0.015, rodZ - 0.015, bx + 0.009, rodY + 0.015, rodZ + 0.015);
  }

  // --- 2. 12 Brass Café Hanging Rings & Pinch Clips + Paired Crisp Pleated Panels ---
  const cols = 12;
  const rows = 4;
  const panelTop = 0.888;
  const panelBot = 0.0;
  const halfThick = 0.004;

  for (const side of [-1, 1]) {
    // 6 brass rings & spring pinch clips along the rod above each panel
    for (let r = 0; r < 6; r++) {
      const rx = side * (0.065 + (r / 5) * 0.5);
      // Short thin brass ring collar encircling the rod
      addTube(mb, [rx - 0.0035, rodY, rodZ], [rx + 0.0035, rodY, rodZ], 0.0165, 0.0165, 8);
      // Small vertical clip tab holding the curtain header
      mb.addBox(rx - 0.004, panelTop - 0.008, rodZ - 0.006, rx + 0.004, rodY - 0.012, rodZ + 0.006);
    }

    const fGrid: Vec3[][] = [];
    const bGrid: Vec3[][] = [];

    for (let j = 0; j <= rows; j++) {
      const v = j / rows; // 0 = tailored bottom hem (y = 0), 1 = café ring header
      const fRow: Vec3[] = [];
      const bRow: Vec3[] = [];
      for (let i = 0; i <= cols; i++) {
        const u = i / cols; // 0 = outer edge, 1 = inner central parting
        const outerAbsX = 0.595;
        // Charming narrow Parisian center opening slightly widening near bottom
        const innerAbsX = 0.032 + 0.022 * (1 - v);
        const absX = outerAbsX + u * (innerAbsX - outerAbsX);
        const x = side * absX;

        // Subtle scalloped dip between the 6 brass café clips along the top edge
        const clipPhase = (u * 5) % 1;
        const headerDip = 0.014 * Math.sin(clipPhase * Math.PI);
        const y = panelBot + v * (panelTop - headerDip - panelBot);

        // Crisp tailored vertical knife pleats (6 full pleats per panel)
        const pleatWave = Math.sin(u * 6 * Math.PI * 2);
        const pleatAmp = 0.026 + 0.006 * (1 - v);
        const zMid = rodZ + pleatWave * pleatAmp;

        fRow.push([x, y, zMid - halfThick]);
        bRow.push([x, y, zMid + halfThick]);
      }
      fGrid.push(fRow);
      bGrid.push(bRow);
    }

    addFabricPanelFromGrids(mb, fGrid, bGrid, side < 0);

    // Subtle weighted lace hem band along bottom edge (y = 0 .. 0.014)
    mb.addBox(
      side < 0 ? -0.595 : 0.054,
      0.0,
      rodZ - 0.03,
      side < 0 ? -0.054 : 0.595,
      0.014,
      rodZ + 0.03
    );
  }

  return mb.build();
}

// ============================================================================
// 5. Ornate 6-Arm Beaux-Arts Brass Chandelier (`int_light_chandelier`)
// Freestanding/ceiling: origin bottom-center resting on y = 0
// Bounds: { width: 0.95, height: 0.85, depth: 0.95 }
// ============================================================================

function generateIntLightChandelier(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Ceiling Medallion Canopy Rosette (y = 0.785 .. 0.85) ---
  mb.addLathe(
    0,
    0,
    [
      [0.018, 0.785],
      [0.032, 0.802],
      [0.074, 0.822],
      [0.108, 0.84],
      [0.104, 0.85],
    ],
    12,
    true
  );

  // --- 2. Suspension Chain Links & Central Fluted Rod (y = 0.55 .. 0.79) ---
  mb.addCylinder(0, 0, 0.54, 0.79, 0.007, 0.007, 8);
  // 3 alternating orthogonal oval brass chain links
  for (let k = 0; k < 3; k++) {
    const cy = 0.61 + k * 0.062;
    const axis: Vec3 = k % 2 === 0 ? [0, 0, 1] : [1, 0, 0];
    addOrientedTorus(mb, [0, cy, 0], axis, 0.018, 0.0045, 8, 4);
  }

  // --- 3. Turned Central Baluster Stem, Arm Hub & Bottom Acorn Finial (y = 0.0 .. 0.56) ---
  mb.addLathe(
    0,
    0,
    [
      [0.0, 0.0], // crisp acorn finial tip resting on y = 0
      [0.024, 0.042],
      [0.016, 0.082],
      [0.046, 0.112], // lower hub dish
      [0.094, 0.185], // main 6-arm cast-brass distributor bowl
      [0.082, 0.232],
      [0.034, 0.268],
      [0.028, 0.31], // slender waist
      [0.056, 0.365], // central turned urn baluster belly
      [0.044, 0.43],
      [0.022, 0.472],
      [0.034, 0.51], // upper suspension crown collar
      [0.018, 0.555],
    ],
    12,
    true
  );

  // --- 4. Six Sweeping Curved Brass S-Arms, Bobeches & Glowing Opal Globes ---
  const armCount = 6;
  const globeRadius = 0.082;
  const armReach = 0.392; // armReach + globeRadius = 0.474 <= 0.475 (exact 0.95m width!)

  for (let i = 0; i < armCount; i++) {
    const ang = (i / armCount) * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);

    // Graceful 5-point S-scroll brass arm sweeping out, dipping, then curling upward to bobeche
    const armPts: Vec3[] = [
      [ca * 0.082, 0.195, sa * 0.082],
      [ca * 0.175, 0.135, sa * 0.175],
      [ca * 0.295, 0.145, sa * 0.295],
      [ca * 0.375, 0.22, sa * 0.375],
      [ca * armReach, 0.292, sa * armReach],
    ];
    const armRadii = [0.013, 0.011, 0.01, 0.0095, 0.011];
    addSweptTube(mb, armPts, armRadii, 5, true, true);

    // Decorative upper scroll C-brace connecting mid-stem to arm elbow
    addStrut(
      mb,
      [ca * 0.048, 0.365, sa * 0.048],
      [ca * 0.235, 0.142, sa * 0.235],
      0.007,
      0.007
    );

    // Continuous turned brass bobeche drip dish + fitter collar + glowing opal glass globe!
    const gx = ca * armReach;
    const gz = sa * armReach;
    mb.addLathe(
      gx,
      gz,
      [
        [0.012, 0.285],
        [0.058, 0.302], // flared brass bobeche saucer
        [0.026, 0.326], // brass globe fitter cup
        [0.036, 0.352],
        // Glowing spherical/tulip opal glass globe (diameter 0.164m)
        [0.072, 0.388],
        [globeRadius, 0.432],
        [0.068, 0.478],
        [0.0, 0.508],
      ],
      8,
      true
    );
  }

  return mb.build();
}

// ============================================================================
// 6. Iconic 1900s Milk-Glass Ribbed Schoolhouse Pendant (`int_light_schoolhouse`)
// Freestanding/ceiling: origin bottom-center resting on y = 0
// Bounds: { width: 0.44, height: 0.68, depth: 0.44 }
// ============================================================================

function generateIntLightSchoolhouse(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Stepped Brass Ceiling Canopy & Swivel Joint (y = 0.61 .. 0.68) ---
  mb.addLathe(
    0,
    0,
    [
      [0.014, 0.61],
      [0.022, 0.622], // brass swivel ball
      [0.016, 0.635],
      [0.046, 0.646],
      [0.078, 0.662],
      [0.088, 0.674],
      [0.086, 0.68],
    ],
    18,
    true
  );

  // --- 2. Rigid Brass Conduit Downrod & Mid-Stem Coupling Collar (y = 0.35 .. 0.615) ---
  mb.addCylinder(0, 0, 0.352, 0.615, 0.0105, 0.0105, 12);
  mb.addLathe(
    0,
    0,
    [
      [0.011, 0.47],
      [0.018, 0.482],
      [0.018, 0.496],
      [0.011, 0.508],
    ],
    12,
    false
  );

  // --- 3. Brass Fitter Gallery with Shade-Holder Thumbscrews (y = 0.268 .. 0.36) ---
  mb.addLathe(
    0,
    0,
    [
      [0.082, 0.268], // beaded gallery lip gripping glass neck
      [0.088, 0.28],
      [0.082, 0.296],
      [0.072, 0.322],
      [0.046, 0.342],
      [0.024, 0.354],
      [0.014, 0.36],
    ],
    20,
    true
  );
  // 3 projecting knurled brass shade-holder thumbscrews (120° apart)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addTube(mb, [ca * 0.08, 0.284, sa * 0.08], [ca * 0.112, 0.284, sa * 0.112], 0.0045, 0.0045, 6);
    addTube(mb, [ca * 0.106, 0.284, sa * 0.106], [ca * 0.118, 0.284, sa * 0.118], 0.0095, 0.0095, 8);
  }

  // --- 4. Iconic Stepped Ribbed Milk-Glass Schoolhouse Globe (y = 0.0 .. 0.275) ---
  // Max radius = 0.22m (exact 0.44m width/depth)
  mb.addLathe(
    0,
    0,
    [
      [0.0, 0.0], // smooth milk-glass bottom nipple resting at y = 0
      [0.048, 0.008],
      [0.108, 0.028],
      [0.156, 0.06],
      [0.194, 0.098],
      [0.214, 0.125], // stepped equatorial lower shoulder
      [0.22, 0.14], // crisp schoolhouse perimeter rim
      [0.214, 0.158],
      [0.186, 0.178], // dramatic inward step shoulder
      [0.162, 0.2],
      [0.12, 0.226],
      [0.082, 0.246],
      [0.074, 0.272], // fitter neck
    ],
    24,
    true
  );

  // 12 subtle radial molded glass prismatic ribs encircling the stepped upper belly
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(
      mb,
      [ca * 0.212, 0.132, sa * 0.212],
      [ca * 0.156, 0.198, sa * 0.156],
      0.012,
      0.012
    );
  }

  return mb.build();
}

// ============================================================================
// 7. Suspended Commercial Linear Banker/Library Fixture (`int_light_banker_linear`)
// Freestanding/ceiling: origin bottom-center resting on y = 0
// Bounds: { width: 1.65, height: 0.55, depth: 0.36 }
// ============================================================================

function generateIntLightBankerLinear(): RawMeshData {
  const mb = new MeshBuilder();

  const beamY = 0.295;
  const rodX = 0.48;

  // --- 1. Twin Brass Ceiling Canopies & Rigid Vertical Downrods (x = ±0.48) ---
  for (const sx of [-1, 1]) {
    const rx = sx * rodX;
    // Stepped ceiling canopy rose (reaching y = 0.55)
    mb.addLathe(
      rx,
      0,
      [
        [0.014, 0.502],
        [0.024, 0.516],
        [0.068, 0.54],
        [0.066, 0.55],
      ],
      12,
      true
    );
    // Rigid tubular brass downrod
    mb.addCylinder(rx, 0, beamY, 0.505, 0.011, 0.011, 8);
    // Mid-rod turned coupling knuckle
    mb.addLathe(
      rx,
      0,
      [
        [0.012, 0.39],
        [0.019, 0.408],
        [0.012, 0.426],
      ],
      8,
      false
    );
    // Heavy cast-brass T-junction collar joining downrod to horizontal beam
    mb.addCylinder(rx, 0, beamY - 0.026, beamY + 0.028, 0.024, 0.024, 8);
  }

  // Upper decorative stabilizer tie-bar between twin downrods with central brass ring
  addTube(mb, [-rodX, 0.408, 0], [rodX, 0.408, 0], 0.007, 0.007, 6);
  addOrientedTorus(mb, [0, 0.408, 0], [0, 0, 1], 0.036, 0.006, 10, 4);

  // --- 2. Horizontal Tubular Brass Beam & Turned End Finials (x = -0.825 .. +0.825) ---
  addTube(mb, [-0.74, beamY, 0], [0.74, beamY, 0], 0.018, 0.018, 10);

  // Turned brass end-cap finials reaching exact x = ±0.825
  const endFinial: readonly Vec2[] = [
    [0.022, 0.0],
    [0.026, 0.014],
    [0.016, 0.028],
    [0.024, 0.052],
    [0.0, 0.085],
  ];
  addOrientedLathe(mb, [-0.74, beamY, 0], [-1, 0, 0], endFinial, 8, true);
  addOrientedLathe(mb, [0.74, beamY, 0], [1, 0, 0], endFinial, 8, true);

  // --- 3. Three Lathed Glass Dome Shades with Brass Fitters & Glowing Bulbs ---
  for (const sx of [-0.56, 0.0, 0.56]) {
    // Cast-brass T-saddle & ventilated socket gallery (y = 0.185 .. 0.315)
    mb.addLathe(
      sx,
      0,
      [
        [0.046, 0.185],
        [0.048, 0.21],
        [0.024, 0.258],
        [0.026, 0.295],
        [0.022, 0.316],
      ],
      10,
      true
    );

    // Double-walled lathed glass dome shade (outer radius 0.18 -> depth 0.36m, resting at y = 0.0)
    mb.addLathe(
      sx,
      0,
      [
        // Outer rolled bottom lip -> domed belly -> fitter neck
        [0.178, 0.0],
        [0.18, 0.018],
        [0.148, 0.084],
        [0.102, 0.142],
        [0.045, 0.19],
        // Inner reflector return path (y decreasing -> inward downward normals!)
        [0.038, 0.184],
        [0.094, 0.135],
        [0.14, 0.08],
        [0.172, 0.014],
        [0.178, 0.0],
      ],
      12,
      false
    );

    // Inner glowing frosted filament bulb visible beneath dome lip
    mb.addLathe(
      sx,
      0,
      [
        [0.0, 0.045],
        [0.042, 0.095],
        [0.026, 0.138],
        [0.016, 0.168],
      ],
      8,
      true
    );
  }

  return mb.build();
}

// ============================================================================
// 8. Slender SoHo Fluted Cast-Iron Structural Column (`int_column_cast_iron`)
// Freestanding: origin bottom-center resting on y = 0
// Bounds: { width: 0.44, height: 3.60, depth: 0.44 }
// ============================================================================

function generateIntColumnCastIron(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Bolted Square Flange & Octagonal Cast-Iron Plinth (y = 0.0 .. 0.56) ---
  // Heavy cast-iron base bearing plate resting flat on y = 0
  mb.addBeveledBox(0, 0.028, 0, 0.42, 0.056, 0.42, 0.008);
  // 4 hexagonal corner anchor bolts on floor flange
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addCylinder(sx * 0.165, sz * 0.165, 0.054, 0.082, 0.018, 0.018, 6);
    }
  }

  // Tall octagonal SoHo cast-iron pedestal plinth (y = 0.056 .. 0.39)
  mb.addCylinder(0, 0, 0.056, 0.11, 0.195, 0.18, 8);
  mb.addCylinder(0, 0, 0.11, 0.36, 0.176, 0.168, 8);
  mb.addCylinder(0, 0, 0.36, 0.405, 0.184, 0.158, 8);

  // Turned Attic torus base molding transitioning into slender shaft (y = 0.405 .. 0.58)
  mb.addLathe(
    0,
    0,
    [
      [0.154, 0.405],
      [0.162, 0.435],
      [0.136, 0.47],
      [0.142, 0.5],
      [0.122, 0.535],
      [0.106, 0.58],
    ],
    16,
    true
  );

  // --- 2. Slender Fluted Cast-Iron Shaft (y = 0.58 .. 3.04) ---
  const shaftY0 = 0.58;
  const shaftY1 = 3.04;
  const rBot = 0.104;
  const rTop = 0.094;
  const fluteCount = 12;

  // Slender tapered 12-sided cast-iron core
  mb.addCylinder(0, 0, shaftY0, 1.8, rBot, 0.1, fluteCount, false, false);
  mb.addCylinder(0, 0, 1.8, shaftY1, 0.1, rTop, fluteCount, false, false);

  // 12 raised crisp vertical fluting ribs creating deep cast-iron shadow grooves
  for (let i = 0; i < fluteCount; i++) {
    const a = (i / fluteCount) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const pBot: Vec3 = [ca * (rBot + 0.005), shaftY0 + 0.03, sa * (rBot + 0.005)];
    const pTop: Vec3 = [ca * (rTop + 0.005), shaftY1 - 0.03, sa * (rTop + 0.005)];
    const seg = sub3(pTop, pBot);
    const len = Math.hypot(seg[0], seg[1], seg[2]);
    const mid: Vec3 = [(pBot[0] + pTop[0]) * 0.5, (pBot[1] + pTop[1]) * 0.5, (pBot[2] + pTop[2]) * 0.5];
    const axisY = normalize3(seg);
    const axisX: Vec3 = [sa, 0, -ca];
    const axisZ = normalize3(cross3(axisX, axisY));
    addOrientedBox(mb, mid, axisX, axisY, axisZ, 0.0085, len * 0.5, 0.01);
  }

  // Foundry astragal banding collar at lower shaft & necking ring below capital
  mb.addLathe(
    0,
    0,
    [
      [0.102, 0.92],
      [0.122, 0.945],
      [0.122, 0.968],
      [0.102, 0.992],
    ],
    14,
    false
  );

  // --- 3. Flared Bracketed Corinthian Cast-Iron Capital (y = 3.04 .. 3.60) ---
  // Astragal necking + flared Corinthian kalathos bell
  mb.addLathe(
    0,
    0,
    [
      [0.095, 3.02],
      [0.122, 3.045], // astragal torus ring
      [0.122, 3.068],
      [0.1, 3.092],
      [0.118, 3.16],
      [0.145, 3.26],
      [0.175, 3.37],
      [0.198, 3.455],
      [0.186, 3.48],
    ],
    16,
    true
  );

  // 8 sculpted acanthus leaf projections ringing the lower Corinthian bell
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(
      mb,
      [ca * 0.108, 3.095, sa * 0.108],
      [ca * 0.168, 3.29, sa * 0.168],
      0.036,
      0.022
    );
  }

  // 4 sweeping corner volute brackets supporting the heavy girder abacus corners
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const volPts: Vec3[] = [
      [ca * 0.112, 3.16, sa * 0.112],
      [ca * 0.168, 3.28, sa * 0.168],
      [ca * 0.218, 3.4, sa * 0.218],
      [ca * 0.242, 3.48, sa * 0.242],
    ];
    addSweptTube(mb, volPts, [0.02, 0.024, 0.026, 0.022], 6, true, true);
  }

  // Two-tier square cast-iron abacus & bolted beam-seat cap plate (reaching y = 3.60)
  mb.addBeveledBox(0, 3.5, 0, 0.38, 0.056, 0.38, 0.008);
  mb.addBeveledBox(0, 3.564, 0, 0.44, 0.072, 0.44, 0.01);

  return mb.build();
}

// ============================================================================
// 9. Paneled Square Commercial Lobby Pier Column (`int_column_square_cased`)
// Freestanding: origin bottom-center resting on y = 0
// Bounds: { width: 0.58, height: 3.60, depth: 0.58 }
// ============================================================================

function generateIntColumnSquareCased(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Heavy Molded Base Wainscot Pedestal (y = 0.0 .. 0.88) ---
  // Bottom marble/oak kick plinth resting flat on y = 0
  mb.addBeveledBox(0, 0.07, 0, 0.58, 0.14, 0.58, 0.01);
  mb.addBeveledBox(0, 0.175, 0, 0.54, 0.07, 0.54, 0.008);

  // Recessed wainscot pedestal core (y = 0.21 .. 0.79)
  mb.addBox(-0.245, 0.21, -0.245, 0.245, 0.79, 0.245);

  // Raised wainscot corner stiles, top/bottom rails & beveled center panels on all 4 sides
  const addSquarePanelTier = (
    y0: number,
    y1: number,
    coreHalf: number,
    stileDepth: number,
    stileW: number,
    railH: number,
    panelProtrusion: number
  ) => {
    const innerSpan = (coreHalf + stileDepth) * 2 - stileW * 2;
    const panelH = y1 - y0 - railH * 2;
    const cy = (y0 + y1) * 0.5;

    // 4 vertical corner pilaster stiles framing all 4 sides simultaneously
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x0 = sx < 0 ? -(coreHalf + stileDepth) : coreHalf + stileDepth - stileW;
        const x1 = sx < 0 ? -(coreHalf + stileDepth) + stileW : coreHalf + stileDepth;
        const z0 = sz < 0 ? -(coreHalf + stileDepth) : coreHalf + stileDepth - stileW;
        const z1 = sz < 0 ? -(coreHalf + stileDepth) + stileW : coreHalf + stileDepth;
        mb.addBox(x0, y0, z0, x1, y1, z1);
      }
    }

    // Horizontal top & bottom framing rails + beveled recessed inner panel on each of the 4 faces
    const outerHalf = coreHalf + stileDepth;
    for (const dir of [-1, 1]) {
      // ±Z faces
      mb.addBox(-innerSpan * 0.5, y0, dir < 0 ? -outerHalf : coreHalf, innerSpan * 0.5, y0 + railH, dir < 0 ? -coreHalf : outerHalf);
      mb.addBox(-innerSpan * 0.5, y1 - railH, dir < 0 ? -outerHalf : coreHalf, innerSpan * 0.5, y1, dir < 0 ? -coreHalf : outerHalf);
      // Raised beveled oak/plaster center panel field
      mb.addBeveledBox(
        0,
        cy,
        dir * (coreHalf + panelProtrusion * 0.5),
        innerSpan - 0.055,
        panelH - 0.055,
        panelProtrusion,
        0.008
      );

      // ±X faces
      mb.addBox(dir < 0 ? -outerHalf : coreHalf, y0, -innerSpan * 0.5, dir < 0 ? -coreHalf : outerHalf, y0 + railH, innerSpan * 0.5);
      mb.addBox(dir < 0 ? -outerHalf : coreHalf, y1 - railH, -innerSpan * 0.5, dir < 0 ? -coreHalf : outerHalf, y1, innerSpan * 0.5);
      mb.addBeveledBox(
        dir * (coreHalf + panelProtrusion * 0.5),
        cy,
        0,
        panelProtrusion,
        panelH - 0.055,
        innerSpan - 0.055,
        0.008
      );
    }
  };

  // Lower wainscot recessed panels (y = 0.21 .. 0.79)
  addSquarePanelTier(0.21, 0.79, 0.24, 0.022, 0.072, 0.068, 0.015);

  // Projecting beveled wainscot chair-rail cap molding (y = 0.79 .. 0.89)
  mb.addBeveledBox(0, 0.84, 0, 0.56, 0.1, 0.56, 0.012);

  // --- 2. Paneled Square Pier Shaft with Double-Stacked Recessed Beveled Panels (y = 0.89 .. 3.12) ---
  mb.addBox(-0.21, 0.89, -0.21, 0.21, 3.12, 0.21);

  // Lower shaft tall panel tier (y = 0.89 .. 2.02)
  addSquarePanelTier(0.89, 2.02, 0.21, 0.024, 0.068, 0.072, 0.016);
  // Subtle mid-shaft molded belt band
  mb.addBox(-0.244, 1.995, -0.244, 0.244, 2.035, 0.244);
  // Upper shaft tall panel tier (y = 2.035 .. 3.12)
  addSquarePanelTier(2.035, 3.12, 0.21, 0.024, 0.068, 0.072, 0.016);

  // --- 3. Stepped Classical Entablature Capital (y = 3.12 .. 3.60) ---
  // Necking astragal band
  mb.addBeveledBox(0, 3.148, 0, 0.5, 0.056, 0.5, 0.008);
  // Recessed frieze necking block (y = 3.176 .. 3.35)
  mb.addBox(-0.23, 3.176, -0.23, 0.23, 3.35, 0.23);
  // 12 classical dentil/triglyph blocks (3 per face) beneath the crowning cornice
  for (const offset of [-0.135, 0, 0.135]) {
    mb.addBox(offset - 0.026, 3.21, 0.228, offset + 0.026, 3.335, 0.254);
    mb.addBox(offset - 0.026, 3.21, -0.254, offset + 0.026, 3.335, -0.228);
    mb.addBox(0.228, 3.21, offset - 0.026, 0.254, 3.335, offset + 0.026);
    mb.addBox(-0.254, 3.21, offset - 0.026, -0.228, 3.335, offset + 0.026);
  }
  // Stepped classical architrave & crowning entablature cornice cap (reaching y = 3.60)
  mb.addBeveledBox(0, 3.395, 0, 0.52, 0.09, 0.52, 0.01);
  mb.addBeveledBox(0, 3.485, 0, 0.556, 0.09, 0.556, 0.01);
  mb.addBeveledBox(0, 3.565, 0, 0.58, 0.07, 0.58, 0.01);

  return mb.build();
}

// ============================================================================
// 10. Low Ornate Cast-Iron Window-Seat Radiator Bench (`int_radiator_ornate_bench`)
// Freestanding: origin bottom-center resting on y = 0
// Bounds: { width: 1.18, height: 0.58, depth: 0.28 }
// ============================================================================

function generateIntRadiatorOrnateBench(): RawMeshData {
  const mb = new MeshBuilder();

  const finCount = 12;
  const finXStart = -0.5;
  const finXEnd = 0.42;
  const finPitch = (finXEnd - finXStart) / (finCount - 1);

  // --- 1. Twelve Ornate Ribbed Cast-Iron Fin Loops (y = 0.09 .. 0.515) ---
  for (let i = 0; i < finCount; i++) {
    const fx = finXStart + i * finPitch;
    // Outer front & rear cast-iron tubular fin columns
    mb.addBox(fx - 0.016, 0.115, -0.11, fx + 0.016, 0.474, -0.064);
    mb.addBox(fx - 0.016, 0.115, 0.064, fx + 0.016, 0.474, 0.11);
    // Center ribbed cast-iron convection fin column + web
    mb.addBox(fx - 0.01, 0.12, -0.064, fx + 0.01, 0.47, 0.064);
    // Stepped arched upper & lower cast-iron header knuckles
    mb.addBox(fx - 0.02, 0.472, -0.114, fx + 0.02, 0.51, 0.114);
    mb.addBox(fx - 0.02, 0.092, -0.114, fx + 0.02, 0.122, 0.114);
  }

  // --- 2. Upper & Lower Cylindrical Steam Manifolds, Air Vent & Brass Valve ---
  addTube(mb, [finXStart - 0.028, 0.488, 0], [finXEnd + 0.028, 0.488, 0], 0.024, 0.024, 8);
  addTube(mb, [finXStart - 0.028, 0.108, 0], [finXEnd + 0.028, 0.108, 0], 0.028, 0.028, 8);
  // Left hex bushing end caps & classic bullet air vent valve (x = -0.56)
  addTube(mb, [finXStart - 0.044, 0.488, 0], [finXStart - 0.026, 0.488, 0], 0.02, 0.02, 6);
  addTube(mb, [finXStart - 0.044, 0.108, 0], [finXStart - 0.026, 0.108, 0], 0.023, 0.023, 6);
  addTube(mb, [finXStart - 0.056, 0.34, 0], [finXStart - 0.016, 0.34, 0], 0.007, 0.007, 6);
  mb.addLathe(
    finXStart - 0.056,
    0,
    [
      [0.014, 0.325],
      [0.016, 0.35],
      [0.016, 0.395],
      [0.0, 0.415],
    ],
    6,
    true
  );

  // Right-side brass steam control valve & spoked handwheel (x = 0.525, within x <= 0.59)
  const vx = 0.525;
  addTube(mb, [finXEnd + 0.02, 0.108, 0], [vx, 0.108, 0], 0.02, 0.02, 8);
  mb.addCylinder(vx, 0, 0.0, 0.016, 0.038, 0.03, 8); // floor escutcheon flange
  mb.addCylinder(vx, 0, 0.016, 0.112, 0.018, 0.018, 8); // steam supply riser
  mb.addLathe(
    vx,
    0,
    [
      [0.024, 0.086],
      [0.03, 0.108],
      [0.022, 0.14],
      [0.01, 0.212],
    ],
    8,
    true
  );
  // Spoked cast-iron steam valve wheel
  const wheelY = 0.212;
  addOrientedTorus(mb, [vx, wheelY, 0], [0, 1, 0], 0.044, 0.0075, 10, 4);
  for (let s = 0; s < 4; s++) {
    const sa = (s / 4) * Math.PI * 2;
    addStrut(mb, [vx, wheelY, 0], [vx + Math.cos(sa) * 0.042, wheelY, Math.sin(sa) * 0.042], 0.008, 0.008);
  }

  // --- 3. Decorative Lattice Window-Seat Top Shelf (y = 0.525 .. 0.58) ---
  // Molded cast-iron perimeter bench frame spanning exact w = 1.18m x d = 0.28m
  const shelfHalfW = 0.59;
  const shelfHalfD = 0.14;
  const railW = 0.036;
  // Front & back molded beveled shelf rails
  mb.addBeveledBox(0, 0.558, shelfHalfD - railW * 0.5, shelfHalfW * 2, 0.044, railW, 0.006);
  mb.addBeveledBox(0, 0.558, -(shelfHalfD - railW * 0.5), shelfHalfW * 2, 0.044, railW, 0.006);
  // Left & right end shelf rails
  mb.addBox(-shelfHalfW, 0.536, -(shelfHalfD - railW), -(shelfHalfW - railW), 0.58, shelfHalfD - railW);
  mb.addBox(shelfHalfW - railW, 0.536, -(shelfHalfD - railW), shelfHalfW, 0.58, shelfHalfD - railW);

  // Decorative pierced diagonal diamond-lattice grille inside the bench top frame!
  const latticeY = 0.558;
  const innerZ = shelfHalfD - railW;
  for (let k = -3; k <= 3; k++) {
    const cx = k * 0.145;
    addStrut(
      mb,
      [Math.max(-0.55, cx - 0.11), latticeY, -innerZ],
      [Math.min(0.55, cx + 0.11), latticeY, innerZ],
      0.012,
      0.016
    );
    addStrut(
      mb,
      [Math.max(-0.55, cx - 0.11), latticeY, innerZ],
      [Math.min(0.55, cx + 0.11), latticeY, -innerZ],
      0.012,
      0.016
    );
  }
  // 4 cast-iron shelf support brackets anchoring bench top down onto end fin loops
  for (const bx of [finXStart, finXEnd]) {
    for (const sz of [-1, 1]) {
      addStrut(mb, [bx, 0.495, sz * 0.088], [bx, 0.542, sz * 0.12], 0.022, 0.022);
    }
  }

  // --- 4. Four Ornate Scrolled Cast-Iron Cabriole End Legs (y = 0.0 .. 0.12) ---
  for (const fx of [finXStart, finXEnd]) {
    const endSign = fx < 0 ? -1 : 1;
    for (const sz of [-1, 1]) {
      // Sculpted outward-flaring cabriole S-scroll leg resting on y = 0 (within z = ±0.14)
      const legPts: Vec3[] = [
        [fx + endSign * 0.032, 0.012, sz * 0.114],
        [fx + endSign * 0.02, 0.052, sz * 0.102],
        [fx, 0.106, sz * 0.088],
      ];
      addSweptTube(mb, legPts, [0.022, 0.018, 0.022], 5, true, true);
      // Flat claw-foot floor contact pad resting cleanly on y = 0.0
      mb.addBox(
        fx + endSign * 0.032 - 0.024,
        0.0,
        sz * 0.114 - 0.024,
        fx + endSign * 0.032 + 0.024,
        0.018,
        sz * 0.114 + 0.024
      );
    }
    // Decorative scalloped side apron bar linking front and rear legs
    mb.addBox(fx - 0.014, 0.055, -0.095, fx + 0.014, 0.092, 0.095);
  }

  return mb.build();
}

// ============================================================================
// Exported 1900s Historical Interiors Catalog Entries
// ============================================================================

export const HIST_INTERIORS: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'int_blinds_wood_heavy',
      name: '1900s Heavy Stained Timber Venetian Blinds',
      category: 'interior_blinds',
      tags: ['historical', '1900s', 'chicago_school', 'brownstone', 'blinds'],
      eraRange: [1880, 1955],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_blinds_wood_heavy', params: {} },
      bounds: { width: 1.32, height: 1.65, depth: 0.1 },
      embedDepth: 0.05,
      protrusionDepth: 0.05,
      sockets: [],
      defaultColor: [0.36, 0.22, 0.13],
      roughness: 0.52,
      metalness: 0.05,
    },
    generate: () => generateIntBlindsWoodHeavy(),
  },
  {
    manifest: {
      id: 'int_blinds_roller_shade',
      name: 'Edwardian Scalloped Linen Roller Shade',
      category: 'interior_blinds',
      tags: ['historical', '1900s', 'edwardian', 'commercial_loft', 'blinds'],
      eraRange: [1885, 1960],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_blinds_roller_shade', params: {} },
      bounds: { width: 1.3, height: 1.55, depth: 0.08 },
      embedDepth: 0.04,
      protrusionDepth: 0.04,
      sockets: [],
      defaultColor: [0.87, 0.82, 0.71],
      roughness: 0.85,
      metalness: 0.04,
    },
    generate: () => generateIntBlindsRollerShade(),
  },
  {
    manifest: {
      id: 'int_curtains_valance',
      name: 'Grand Victorian Pelmet Valance Drapery',
      category: 'interior_curtains',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'curtains'],
      eraRange: [1860, 1940],
      buildingTypes: ['residential', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_curtains_valance', params: {} },
      bounds: { width: 1.55, height: 1.95, depth: 0.16 },
      embedDepth: 0.08,
      protrusionDepth: 0.08,
      sockets: [],
      defaultColor: [0.48, 0.18, 0.18],
      roughness: 0.88,
      metalness: 0.02,
    },
    generate: () => generateIntCurtainsValance(),
  },
  {
    manifest: {
      id: 'int_curtains_sheer_cafe',
      name: 'Parisian Bistro Half-Height Café Curtains',
      category: 'interior_curtains',
      tags: ['historical', '1900s', 'edwardian', 'italianate', 'curtains'],
      eraRange: [1875, 1965],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_curtains_sheer_cafe', params: {} },
      bounds: { width: 1.36, height: 0.95, depth: 0.1 },
      embedDepth: 0.05,
      protrusionDepth: 0.05,
      sockets: [],
      defaultColor: [0.93, 0.9, 0.84],
      roughness: 0.86,
      metalness: 0.05,
    },
    generate: () => generateIntCurtainsSheerCafe(),
  },
  {
    manifest: {
      id: 'int_light_chandelier',
      name: 'Beaux-Arts 6-Arm Brass & Opal Chandelier',
      category: 'interior_light',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'pendant'],
      eraRange: [1870, 1945],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_light_chandelier', params: {} },
      bounds: { width: 0.95, height: 0.85, depth: 0.95 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.8, 0.65, 0.36],
      roughness: 0.32,
      metalness: 0.72,
    },
    generate: () => generateIntLightChandelier(),
  },
  {
    manifest: {
      id: 'int_light_schoolhouse',
      name: '1900s Milk-Glass Ribbed Schoolhouse Pendant',
      category: 'interior_light',
      tags: ['historical', '1900s', 'chicago_school', 'edwardian', 'commercial_loft', 'pendant'],
      eraRange: [1895, 1955],
      buildingTypes: ['commercial', 'residential', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_light_schoolhouse', params: {} },
      bounds: { width: 0.44, height: 0.68, depth: 0.44 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.92, 0.89, 0.8],
      roughness: 0.28,
      metalness: 0.25,
    },
    generate: () => generateIntLightSchoolhouse(),
  },
  {
    manifest: {
      id: 'int_light_banker_linear',
      name: 'Suspended Brass Commercial Triple-Dome Linear Light',
      category: 'interior_light',
      tags: ['historical', '1900s', 'chicago_school', 'art_deco', 'commercial', 'troffer'],
      eraRange: [1900, 1955],
      buildingTypes: ['commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_light_banker_linear', params: {} },
      bounds: { width: 1.65, height: 0.55, depth: 0.36 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.72, 0.58, 0.3],
      roughness: 0.3,
      metalness: 0.78,
    },
    generate: () => generateIntLightBankerLinear(),
  },
  {
    manifest: {
      id: 'int_column_cast_iron',
      name: 'SoHo Fluted Cast-Iron Structural Column',
      category: 'interior_column',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'chicago_school'],
      eraRange: [1865, 1935],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'int_column_cast_iron', params: {} },
      bounds: { width: 0.44, height: 3.6, depth: 0.44 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.3, 0.32, 0.34],
      roughness: 0.48,
      metalness: 0.72,
    },
    generate: () => generateIntColumnCastIron(),
  },
  {
    manifest: {
      id: 'int_column_square_cased',
      name: 'Paneled Commercial Lobby Square Pier Column',
      category: 'interior_column',
      tags: ['historical', '1900s', 'beaux_arts', 'art_deco', 'commercial'],
      eraRange: [1885, 1950],
      buildingTypes: ['commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_column_square_cased', params: {} },
      bounds: { width: 0.58, height: 3.6, depth: 0.58 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.68, 0.56, 0.42],
      roughness: 0.62,
      metalness: 0.04,
    },
    generate: () => generateIntColumnSquareCased(),
  },
  {
    manifest: {
      id: 'int_radiator_ornate_bench',
      name: 'Ornate Cast-Iron Window-Seat Radiator Bench',
      category: 'interior_radiator',
      tags: ['historical', '1900s', 'beaux_arts', 'edwardian', 'brownstone'],
      eraRange: [1880, 1945],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_radiator_ornate_bench', params: {} },
      bounds: { width: 1.18, height: 0.58, depth: 0.28 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.34, 0.3, 0.25],
      roughness: 0.5,
      metalness: 0.72,
    },
    generate: () => generateIntRadiatorOrnateBench(),
  },
];
