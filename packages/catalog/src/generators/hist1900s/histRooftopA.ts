import { MeshBuilder, type RawMeshData, type Vec2, type Vec3 } from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

// ============================================================================
// Shared Low-Level 3D Geometry Helpers (right-handed Y-up, unit outward normals)
// ============================================================================

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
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

/** Build a right-handed orthonormal frame `(eX, eY, eZ)` with `eY` aligned along `dir`. */
function basisFromY(dir: Vec3): { eX: Vec3; eY: Vec3; eZ: Vec3 } {
  const eY = normalize3(dir);
  const ref: Vec3 = Math.abs(eY[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const eX = normalize3(cross3(ref, eY));
  const eZ = normalize3(cross3(eX, eY));
  return { eX, eY, eZ };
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

/** Emit a rectangular structural strut from 3D point `a` to `b` with cross-section `width x depth`. */
function addStrut(mb: MeshBuilder, a: Vec3, b: Vec3, width: number, depth = width): void {
  const delta = sub3(b, a);
  const len = Math.hypot(delta[0], delta[1], delta[2]);
  if (len < 1e-5) return;
  const { eX, eY, eZ } = basisFromY(delta);
  const center: Vec3 = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
  addOrientedBox(mb, center, eX, eY, eZ, width * 0.5, len * 0.5, depth * 0.5);
}

/** Emit a horizontal torus ring in the XZ plane centered at `(cx, cy, cz)`. */
function addTorusRing(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  majorR: number,
  minorR: number,
  majorSegs = 20,
  minorSegs = 6
): void {
  const uN = Math.max(6, majorSegs);
  const vN = Math.max(4, minorSegs);
  const pt = (u: number, v: number): Vec3 => {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const r = majorR + minorR * Math.cos(v);
    return [cx + cu * r, cy + minorR * Math.sin(v), cz + su * r];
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

/** Emit a watertight vertical hollow cylinder centered at `(cx, cz)` from `y0` to `y1`. */
function addHollowCylinder(
  mb: MeshBuilder,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  outerR: number,
  innerR: number,
  segments = 18
): void {
  const n = Math.max(6, segments);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const ob0: Vec3 = [cx + c1 * outerR, y0, cz + s1 * outerR];
    const ob1: Vec3 = [cx + c0 * outerR, y0, cz + s0 * outerR];
    const ot1: Vec3 = [cx + c0 * outerR, y1, cz + s0 * outerR];
    const ot0: Vec3 = [cx + c1 * outerR, y1, cz + s1 * outerR];

    const ib0: Vec3 = [cx + c1 * innerR, y0, cz + s1 * innerR];
    const ib1: Vec3 = [cx + c0 * innerR, y0, cz + s0 * innerR];
    const it1: Vec3 = [cx + c0 * innerR, y1, cz + s0 * innerR];
    const it0: Vec3 = [cx + c1 * innerR, y1, cz + s1 * innerR];

    mb.addQuad(ob0, ob1, ot1, ot0);
    mb.addQuad(ib1, ib0, it0, it1);
    mb.addQuad(ot0, ot1, it1, it0);
    mb.addQuad(ob1, ob0, ib0, ib1);
  }
}

/**
 * Emit a vertical lathe rotated by `angleOffset` (e.g. `Math.PI / 8` aligns octagonal flats to axes).
 * Profile points are `[radius, y]` ordered bottom-to-top; supports hollow rims when profile folds back down.
 */
function addRotatedLathe(
  mb: MeshBuilder,
  cx: number,
  cz: number,
  profile: readonly Vec2[],
  segments = 12,
  angleOffset = 0,
  capBottom = true,
  capTop = true
): void {
  if (profile.length < 2) return;
  const n = Math.max(3, segments);
  for (let p = 0; p < profile.length - 1; p++) {
    const [r0, y0] = profile[p];
    const [r1, y1] = profile[p + 1];
    for (let i = 0; i < n; i++) {
      const a0 = angleOffset + (i / n) * Math.PI * 2;
      const a1 = angleOffset + ((i + 1) / n) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      const v00: Vec3 = [cx + c1 * r0, y0, cz + s1 * r0];
      const v10: Vec3 = [cx + c0 * r0, y0, cz + s0 * r0];
      const v11: Vec3 = [cx + c0 * r1, y1, cz + s0 * r1];
      const v01: Vec3 = [cx + c1 * r1, y1, cz + s1 * r1];
      if (r0 > 1e-6 && r1 > 1e-6) {
        mb.addQuad(v00, v10, v11, v01);
      } else if (r0 <= 1e-6 && r1 > 1e-6) {
        mb.addFlatTri([cx, y0, cz], v11, v01);
      } else if (r0 > 1e-6 && r1 <= 1e-6) {
        mb.addFlatTri(v00, v10, [cx, y1, cz]);
      }
    }
  }
  if (capBottom && profile[0][0] > 1e-6) {
    const [r, y] = profile[0];
    for (let i = 0; i < n; i++) {
      const a0 = angleOffset + (i / n) * Math.PI * 2;
      const a1 = angleOffset + ((i + 1) / n) * Math.PI * 2;
      mb.addFlatTri(
        [cx, y, cz],
        [cx + Math.cos(a0) * r, y, cz + Math.sin(a0) * r],
        [cx + Math.cos(a1) * r, y, cz + Math.sin(a1) * r]
      );
    }
  }
  if (capTop && profile[profile.length - 1][0] > 1e-6) {
    const [r, y] = profile[profile.length - 1];
    for (let i = 0; i < n; i++) {
      const a0 = angleOffset + (i / n) * Math.PI * 2;
      const a1 = angleOffset + ((i + 1) / n) * Math.PI * 2;
      mb.addFlatTri(
        [cx, y, cz],
        [cx + Math.cos(a1) * r, y, cz + Math.sin(a1) * r],
        [cx + Math.cos(a0) * r, y, cz + Math.sin(a0) * r]
      );
    }
  }
}

/**
 * Emit a watertight rectangular frustum, hipped roof, or pyramid centered at `(cx, cz)` from `y0` to `y1`.
 * Bottom size `w0 x d0`, top size `w1 x d1` (either or both top dimensions may be `0` for a ridge or apex).
 */
function addHipRoofPrism(
  mb: MeshBuilder,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  w0: number,
  d0: number,
  w1: number,
  d1: number,
  capBottom = true
): void {
  const hw0 = w0 * 0.5;
  const hd0 = d0 * 0.5;
  const hw1 = w1 * 0.5;
  const hd1 = d1 * 0.5;

  const bl: Vec3 = [cx - hw0, y0, cz + hd0];
  const br: Vec3 = [cx + hw0, y0, cz + hd0];
  const tr: Vec3 = [cx + hw0, y0, cz - hd0];
  const tl: Vec3 = [cx - hw0, y0, cz - hd0];

  const tbl: Vec3 = [cx - hw1, y1, cz + hd1];
  const tbr: Vec3 = [cx + hw1, y1, cz + hd1];
  const ttr: Vec3 = [cx + hw1, y1, cz - hd1];
  const ttl: Vec3 = [cx - hw1, y1, cz - hd1];

  // +Z slope
  if (w1 > 1e-5) {
    mb.addQuad(bl, br, tbr, tbl);
  } else {
    mb.addFlatTri(bl, br, tbl);
  }
  // -Z slope
  if (w1 > 1e-5) {
    mb.addQuad(tr, tl, ttl, ttr);
  } else {
    mb.addFlatTri(tr, tl, ttr);
  }
  // +X slope
  if (d1 > 1e-5) {
    mb.addQuad(br, tr, ttr, tbr);
  } else {
    mb.addFlatTri(br, tr, tbr);
  }
  // -X slope
  if (d1 > 1e-5) {
    mb.addQuad(tl, bl, tbl, ttl);
  } else {
    mb.addFlatTri(tl, bl, ttl);
  }

  // Top cap (+Y)
  if (w1 > 1e-5 && d1 > 1e-5) {
    mb.addQuad(tbl, tbr, ttr, ttl);
  }
  // Bottom cap (-Y)
  if (capBottom) {
    mb.addQuad(tl, tr, br, bl);
  }
}

/**
 * Emit a watertight convex polygon extruded along X from `x0` to `x1`.
 * `ptsZY` are `[z, y]` pairs ordered CCW when viewed from `+X` (i.e. `+Z` right, `+Y` up? Wait:
 * from `+X` looking toward origin, `-Z` is right and `+Y` is up! So in `(z, y)` coords, CW in `(z, y)`
 * means CCW from `+X`. We auto-normalize winding here so callers can pass any convex order safely!).
 */
function addExtrudedConvexZY(
  mb: MeshBuilder,
  ptsZY: readonly Vec2[],
  x0: number,
  x1: number
): void {
  if (ptsZY.length < 3 || x1 <= x0 + 1e-6) return;
  // Signed area in (z, y): positive => CCW in (z, y).
  // Vector from p0 to p1 in 3D is (0, dy, dz). With +X cap normal = (+1, 0, 0):
  // (p1 - p0) x (p2 - p0) = (dy1*dz2 - dz1*dy2, 0, 0).
  // For x-component > 0, we need dy1*dz2 - dz1*dy2 > 0, i.e., -(dz1*dy2 - dy1*dz2) > 0 => area in (z,y) < 0!
  let area = 0;
  for (let i = 0; i < ptsZY.length; i++) {
    const a = ptsZY[i];
    const b = ptsZY[(i + 1) % ptsZY.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const ordered = area < 0 ? ptsZY : [...ptsZY].reverse();

  // +X cap (normal +X)
  for (let i = 1; i < ordered.length - 1; i++) {
    const a = ordered[0];
    const b = ordered[i];
    const c = ordered[i + 1];
    mb.addFlatTri([x1, a[1], a[0]], [x1, b[1], b[0]], [x1, c[1], c[0]]);
  }
  // -X cap (normal -X)
  for (let i = 1; i < ordered.length - 1; i++) {
    const a = ordered[0];
    const b = ordered[i + 1];
    const c = ordered[i];
    mb.addFlatTri([x0, a[1], a[0]], [x0, b[1], b[0]], [x0, c[1], c[0]]);
  }
  // Perimeter quads
  for (let i = 0; i < ordered.length; i++) {
    const p0 = ordered[i];
    const p1 = ordered[(i + 1) % ordered.length];
    // On +X cap, p0 -> p1 is CCW from +X, so outward normal is (p1 - p0) x (-X).
    // Check quad( [x1,p0.y,p0.z], [x0,p0.y,p0.z], [x0,p1.y,p1.z], [x1,p1.y,p1.z] ):
    // ab = (-dx, 0, 0), ad = (0, dy, dz) => ab x ad = (0, dx*dz, -dx*dy).
    // Wait: let's test on bottom edge going from z=+1 to z=-1 (dz=-2, dy=0):
    // CCW from +X means bottom goes left(-Z? No, from +X, +Z is left, -Z is right!).
    // So bottom edge goes from +Z to -Z (dz < 0, dy = 0).
    // Outward normal for bottom edge must be -Y (0, -1, 0).
    // With ab = (-dx,0,0), ad = (0,dy,dz): ab x ad = (0, +dx*dz, -dx*dy) = (0, negative, 0) = -Y! Exact!
    mb.addQuad(
      [x1, p0[1], p0[0]],
      [x0, p0[1], p0[0]],
      [x0, p1[1], p1[0]],
      [x1, p1[1], p1[0]]
    );
  }
}

/**
 * Emit a segmented semicircular arch ring/vault extruded along Z from `z0` to `z1`,
 * centered at `(cx, cy)` with inner radius `rIn` and outer radius `rOut`.
 */
function addBarrelArchZ(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  rIn: number,
  rOut: number,
  segments = 12,
  angleStart = 0,
  angleEnd = Math.PI
): void {
  const n = Math.max(4, segments);
  for (let i = 0; i < n; i++) {
    const a0 = angleStart + (i / n) * (angleEnd - angleStart);
    const a1 = angleStart + ((i + 1) / n) * (angleEnd - angleStart);
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const o0f: Vec3 = [cx + c0 * rOut, cy + s0 * rOut, z1];
    const o1f: Vec3 = [cx + c1 * rOut, cy + s1 * rOut, z1];
    const i0f: Vec3 = [cx + c0 * rIn, cy + s0 * rIn, z1];
    const i1f: Vec3 = [cx + c1 * rIn, cy + s1 * rIn, z1];

    const o0b: Vec3 = [cx + c0 * rOut, cy + s0 * rOut, z0];
    const o1b: Vec3 = [cx + c1 * rOut, cy + s1 * rOut, z0];
    const i0b: Vec3 = [cx + c0 * rIn, cy + s0 * rIn, z0];
    const i1b: Vec3 = [cx + c1 * rIn, cy + s1 * rIn, z0];

    // +Z front arch face (CCW: i0f -> o0f -> o1f -> i1f)
    mb.addQuad(i0f, o0f, o1f, i1f);
    // -Z back arch face (CCW from -Z: o0b -> i0b -> i1b -> o1b)
    mb.addQuad(o0b, i0b, i1b, o1b);
    // Outer extrados (outward radial)
    mb.addQuad(o0b, o1b, o1f, o0f);
    // Inner intrados (inward radial)
    mb.addQuad(i0f, i1f, i1b, i0b);

    // End caps of the arch strip at i === 0 and i === n - 1
    if (i === 0) {
      mb.addQuad(i0b, o0b, o0f, i0f);
    }
    if (i === n - 1) {
      mb.addQuad(o1b, i1b, i1f, o1f);
    }
  }
}

/**
 * Emit a segmented semicircular arch ring/vault extruded along X from `x0` to `x1`,
 * spanning in ZY plane centered at `(cy, cz)` with inner radius `rIn` and outer radius `rOut`.
 */
function addBarrelArchX(
  mb: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  rIn: number,
  rOut: number,
  segments = 14,
  angleStart = 0,
  angleEnd = Math.PI
): void {
  const n = Math.max(4, segments);
  for (let i = 0; i < n; i++) {
    const a0 = angleStart + (i / n) * (angleEnd - angleStart);
    const a1 = angleStart + ((i + 1) / n) * (angleEnd - angleStart);
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    // Angle 0 => +Z, Angle PI => -Z, Angle PI/2 => +Y
    const o0r: Vec3 = [x1, cy + s0 * rOut, cz + c0 * rOut];
    const o1r: Vec3 = [x1, cy + s1 * rOut, cz + c1 * rOut];
    const i0r: Vec3 = [x1, cy + s0 * rIn, cz + c0 * rIn];
    const i1r: Vec3 = [x1, cy + s1 * rIn, cz + c1 * rIn];

    const o0l: Vec3 = [x0, cy + s0 * rOut, cz + c0 * rOut];
    const o1l: Vec3 = [x0, cy + s1 * rOut, cz + c1 * rOut];
    const i0l: Vec3 = [x0, cy + s0 * rIn, cz + c0 * rIn];
    const i1l: Vec3 = [x0, cy + s1 * rIn, cz + c1 * rIn];

    // +X cap (viewed from +X: +Z is left, +Y is up, so angle 0->PI goes left->top->right = CW! Reverse for CCW!)
    mb.addQuad(o0r, i0r, i1r, o1r);
    // -X cap (viewed from -X: +Z is right, +Y is up, so angle 0->PI is CCW!)
    mb.addQuad(i0l, o0l, o1l, i1l);
    // Outer extrados (outward normal radial in YZ)
    mb.addQuad(o0r, o1r, o1l, o0l);
    // Inner intrados (inward normal radial in YZ)
    mb.addQuad(i0l, i1l, i1r, i0r);

    if (i === 0) {
      mb.addQuad(i0r, o0r, o0l, i0l);
    }
    if (i === n - 1) {
      mb.addQuad(o1r, i1r, i1l, o1l);
    }
  }
}

/**
 * Emit a framed architectural louvered vent window proud of a vertical wall face.
 * `facing`: `'+Z' | '-Z' | '+X' | '-X'`.
 * `(cx, cy, cz)` is the center of the louver unit on the wall exterior plane.
 */
function addWallLouverUnit(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  bladeCount: number,
  facing: '+Z' | '-Z' | '+X' | '-X',
  withCenterMullion = false
): void {
  let axisX: Vec3;
  let axisZ: Vec3;
  const axisY: Vec3 = [0, 1, 0];
  if (facing === '+Z') {
    axisX = [1, 0, 0];
    axisZ = [0, 0, 1];
  } else if (facing === '-Z') {
    axisX = [-1, 0, 0];
    axisZ = [0, 0, -1];
  } else if (facing === '+X') {
    axisX = [0, 0, -1];
    axisZ = [1, 0, 0];
  } else {
    axisX = [0, 0, 1];
    axisZ = [-1, 0, 0];
  }

  const localBox = (lx: number, ly: number, lz: number, bw: number, bh: number, bd: number): void => {
    const p: Vec3 = [
      cx + lx * axisX[0] + ly * axisY[0] + lz * axisZ[0],
      cy + lx * axisX[1] + ly * axisY[1] + lz * axisZ[1],
      cz + lx * axisX[2] + ly * axisY[2] + lz * axisZ[2],
    ];
    addOrientedBox(mb, p, axisX, axisY, axisZ, bw * 0.5, bh * 0.5, bd * 0.5);
  };

  const hw = w * 0.5;
  const hh = h * 0.5;
  const frameT = 0.065;

  // Stone lintel & projecting sill
  localBox(0, hh + 0.045, 0.045, w + 0.14, 0.09, 0.13);
  localBox(0, -hh - 0.038, 0.055, w + 0.16, 0.076, 0.15);
  // Left & right jamb trim
  localBox(-hw + frameT * 0.5, 0, 0.035, frameT, h, 0.09);
  localBox(hw - frameT * 0.5, 0, 0.035, frameT, h, 0.09);
  if (withCenterMullion) {
    localBox(0, 0, 0.038, 0.055, h - 0.02, 0.09);
  }
  // Slanted louver blades
  const innerW = w - frameT * 2 + 0.01;
  const innerH = h - 0.06;
  const tilt = 0.52; // ~30 deg rain-shedding downward tilt
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const bladeY: Vec3 = [
    ct * axisY[0] + st * axisZ[0],
    ct * axisY[1] + st * axisZ[1],
    ct * axisY[2] + st * axisZ[2],
  ];
  const bladeZ: Vec3 = [
    -st * axisY[0] + ct * axisZ[0],
    -st * axisY[1] + ct * axisZ[1],
    -st * axisY[2] + ct * axisZ[2],
  ];
  const step = innerH / Math.max(1, bladeCount);
  for (let i = 0; i < bladeCount; i++) {
    const ly = -innerH * 0.5 + (i + 0.5) * step;
    const p: Vec3 = [
      cx + ly * axisY[0] + 0.025 * axisZ[0],
      cy + ly * axisY[1] + 0.025 * axisZ[1],
      cz + ly * axisY[2] + 0.025 * axisZ[2],
    ];
    addOrientedBox(mb, p, axisX, bladeY, bladeZ, innerW * 0.5, 0.012, step * 0.48);
  }
}

// ============================================================================
// 1. Enclosed Brick & Limestone Water Tower House (`roof_wt_enclosed_brick`)
// Bounds: { width: 3.2, height: 5.2, depth: 3.2 }
// ============================================================================

function generateRoofWtEnclosedBrick(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Stepped Limestone Base Plinth & Water Table (y = 0.0 .. 0.44) ---
  mb.addBeveledBox(0, 0.14, 0, 2.88, 0.28, 2.88, 0.014);
  addHipRoofPrism(mb, 0, 0, 0.28, 0.44, 2.86, 2.86, 2.62, 2.62);

  // --- 2. Brick Tower Core & Corner Pilasters (y = 0.44 .. 3.44) ---
  mb.addBox(-1.26, 0.44, -1.26, 1.26, 3.44, 1.26);

  // 4 bold stepped corner pilasters with base blocks & limestone capitals
  const corners: readonly [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (const [sx, sz] of corners) {
    const px = sx * 1.18;
    const pz = sz * 1.18;
    // Main corner pilaster pier
    mb.addBox(px - 0.19, 0.44, pz - 0.19, px + 0.19, 3.44, pz + 0.19);
    // Pilaster plinth collar
    mb.addBeveledBox(px, 0.54, pz, 0.44, 0.2, 0.44, 0.012);
    // Mid-shaft pilaster band
    mb.addBox(px - 0.21, 2.0, pz - 0.21, px + 0.21, 2.16, pz + 0.21);
    // Molded capital block
    mb.addBeveledBox(px, 3.3, pz, 0.45, 0.16, 0.45, 0.012);
    mb.addBox(px - 0.24, 3.38, pz - 0.24, px + 0.24, 3.45, pz + 0.24);
  }

  // Horizontal limestone belt course separating tank-base and louver stories
  mb.addBeveledBox(0, 2.08, 0, 2.74, 0.14, 2.74, 0.014);

  // --- 3. Maintenance Access Hatch Door on +Z Lower Wall (y = 0.44 .. 1.76) ---
  // Stone surround lintel & jambs
  mb.addBox(-0.46, 0.44, 1.26, -0.36, 1.66, 1.34);
  mb.addBox(0.36, 0.44, 1.26, 0.46, 1.66, 1.34);
  mb.addBeveledBox(0, 1.71, 1.31, 0.98, 0.12, 0.14, 0.012);
  // Paneled door leaf & hardware
  mb.addBox(-0.36, 0.46, 1.24, 0.36, 1.66, 1.3);
  mb.addBox(-0.26, 0.56, 1.3, 0.26, 1.0, 1.325);
  mb.addBox(-0.26, 1.12, 1.3, 0.26, 1.56, 1.325);
  mb.addBox(0.24, 1.0, 1.32, 0.29, 1.14, 1.36);

  // --- 4. Upper Louvered Ventilation Windows on All 4 Faces (y = 2.30 .. 3.12) ---
  addWallLouverUnit(mb, 0, 2.71, 1.26, 1.04, 0.78, 5, '+Z', true);
  addWallLouverUnit(mb, 0, 2.71, -1.26, 1.04, 0.78, 5, '-Z', true);
  addWallLouverUnit(mb, 1.26, 2.71, 0, 1.04, 0.78, 5, '+X', true);
  addWallLouverUnit(mb, -1.26, 2.71, 0, 1.04, 0.78, 5, '-X', true);

  // --- 5. Corbeled Brick & Limestone Cornice (y = 3.44 .. 3.92) ---
  mb.addBox(-1.38, 3.44, -1.38, 1.38, 3.54, 1.38);
  // Row of corbel modillion brackets on all 4 sides
  const bracketOffsets = [-1.08, -0.65, -0.22, 0.22, 0.65, 1.08];
  for (const off of bracketOffsets) {
    mb.addBox(off - 0.06, 3.54, 1.36, off + 0.06, 3.72, 1.54);
    mb.addBox(off - 0.06, 3.54, -1.54, off + 0.06, 3.72, -1.36);
    mb.addBox(1.36, 3.54, off - 0.06, 1.54, 3.72, off + 0.06);
    mb.addBox(-1.54, 3.54, off - 0.06, -1.36, 3.72, off + 0.06);
  }
  // Overhanging cornice fascia & drip crown (exact 3.20 x 3.20 bounds)
  mb.addBeveledBox(0, 3.79, 0, 3.14, 0.14, 3.14, 0.015);
  mb.addBox(-1.6, 3.86, -1.6, 1.6, 3.92, 1.6);

  // --- 6. Pyramidal Standing-Seam Copper Roof & Turned Finial (y = 3.92 .. 5.20) ---
  addHipRoofPrism(mb, 0, 0, 3.92, 4.78, 3.12, 3.12, 0.22, 0.22);

  // 4 corner hip ridge rolls
  for (const [sx, sz] of corners) {
    addStrut(mb, [sx * 1.55, 3.93, sz * 1.55], [sx * 0.1, 4.78, sz * 0.1], 0.052, 0.052);
  }
  // 3 standing-seam copper ribs per roof face (12 total)
  const seamFracs = [-0.55, 0.0, 0.55];
  for (const f of seamFracs) {
    addStrut(mb, [f * 1.48, 3.93, 1.55], [f * 0.1, 4.78, 0.11], 0.028, 0.036);
    addStrut(mb, [f * 1.48, 3.93, -1.55], [f * 0.1, 4.78, -0.11], 0.028, 0.036);
    addStrut(mb, [1.55, 3.93, f * 1.48], [0.11, 4.78, f * 0.1], 0.028, 0.036);
    addStrut(mb, [-1.55, 3.93, f * 1.48], [-0.11, 4.78, f * 0.1], 0.028, 0.036);
  }

  // Turned copper crown pedestal, orb & needle finial reaching y = 5.20
  addRotatedLathe(
    mb,
    0,
    0,
    [
      [0.16, 4.76],
      [0.15, 4.82],
      [0.09, 4.87],
      [0.055, 4.92],
      [0.105, 4.98],
      [0.085, 5.04],
      [0.035, 5.09],
      [0.018, 5.14],
      [0.0, 5.2],
    ],
    10,
    Math.PI / 10,
    true,
    false
  );

  return mb.build();
}

// ============================================================================
// 2. Riveted Steel Conical-Bottom Water Tower (`roof_wt_steel_sphere`)
// Bounds: { width: 2.9, height: 5.6, depth: 2.9 }
// ============================================================================

function generateRoofWtSteelSphere(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. 4 Battered X-Braced Steel Lattice Legs (y = 0.0 .. 2.72) ---
  const legBot = 0.94;
  const legTop = 0.72;
  const trestleH = 2.72;
  const midY = 1.38;
  const signs: readonly [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  const legPos = (sx: number, sz: number, y: number): Vec3 => {
    const t = y / trestleH;
    const r = legBot + (legTop - legBot) * t;
    return [sx * r, y, sz * r];
  };

  for (const [sx, sz] of signs) {
    // Concrete/steel base shoe + flange plate
    mb.addBox(sx * legBot - 0.17, 0.0, sz * legBot - 0.17, sx * legBot + 0.17, 0.1, sz * legBot + 0.17);
    mb.addBox(sx * legBot - 0.11, 0.1, sz * legBot - 0.11, sx * legBot + 0.11, 0.16, sz * legBot + 0.11);
    // Twin-flange steel corner column
    addStrut(mb, legPos(sx, sz, 0.1), legPos(sx, sz, trestleH), 0.115, 0.115);
    // Mid-height & top gusset plates
    const mp = legPos(sx, sz, midY);
    mb.addBox(mp[0] - 0.09, mp[1] - 0.08, mp[2] - 0.09, mp[0] + 0.09, mp[1] + 0.08, mp[2] + 0.09);
    const tp = legPos(sx, sz, trestleH - 0.06);
    mb.addBox(tp[0] - 0.11, tp[1] - 0.08, tp[2] - 0.11, tp[0] + 0.11, tp[1] + 0.1, tp[2] + 0.11);
  }

  // Horizontal girders & X-bracing rods on all 4 trestle bays
  for (let i = 0; i < 4; i++) {
    const [sx0, sz0] = signs[i];
    const [sx1, sz1] = signs[(i + 1) % 4];
    addStrut(mb, legPos(sx0, sz0, midY), legPos(sx1, sz1, midY), 0.075, 0.085);
    addStrut(mb, legPos(sx0, sz0, trestleH - 0.06), legPos(sx1, sz1, trestleH - 0.06), 0.09, 0.11);

    // Lower bay X-braces
    addStrut(mb, legPos(sx0, sz0, 0.15), legPos(sx1, sz1, midY - 0.05), 0.04, 0.04);
    addStrut(mb, legPos(sx1, sz1, 0.15), legPos(sx0, sz0, midY - 0.05), 0.04, 0.04);
    // Upper bay X-braces
    addStrut(mb, legPos(sx0, sz0, midY + 0.05), legPos(sx1, sz1, trestleH - 0.1), 0.04, 0.04);
    addStrut(mb, legPos(sx1, sz1, midY + 0.05), legPos(sx0, sz0, trestleH - 0.1), 0.04, 0.04);
  }

  // Central insulated riser pipe (y = 0 .. 2.18) with bolted flange rings
  mb.addCylinder(0, 0, 0, 0.08, 0.24, 0.22, 10);
  mb.addCylinder(0, 0, 0.08, 2.18, 0.165, 0.165, 10);
  for (const fy of [0.68, 1.38, 2.02]) {
    mb.addCylinder(0, 0, fy - 0.025, fy + 0.025, 0.2, 0.2, 10);
  }

  // --- 2. Riveted Steel Conical/Hemispherical-Bottom Tank (y = 2.08 .. 4.56) ---
  addRotatedLathe(
    mb,
    0,
    0,
    [
      [0.2, 2.08],
      [0.48, 2.2],
      [0.8, 2.44],
      [1.06, 2.78],
      [1.06, 4.54],
      [1.14, 4.56],
    ],
    14,
    0,
    true,
    true
  );

  // Riveted horizontal lap-seam stiffening bands around tank drum
  for (const bandY of [2.82, 3.38, 3.96, 4.5]) {
    mb.addCylinder(0, 0, bandY - 0.032, bandY + 0.032, 1.092, 1.092, 14, false, false);
  }
  // 8 vertical plate-seam rib strips along tank drum
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(mb, [ca * 1.065, 2.82, sa * 1.065], [ca * 1.065, 4.52, sa * 1.065], 0.028, 0.03);
  }

  // --- 3. Wrap-Around Inspection Catwalk Ring & Safety Railing (y = 2.72 .. 3.74) ---
  // 8 cantilevered steel deck brackets
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(mb, [ca * 0.9, 2.52, sa * 0.9], [ca * 1.4, 2.74, sa * 1.4], 0.048, 0.055);
  }
  // Circular catwalk deck ring (outerR = 1.44 => diameter 2.88 <= 2.90)
  addHollowCylinder(mb, 0, 0, 2.74, 2.8, 1.44, 1.07, 12);
  // Toe-kick curb band
  addHollowCylinder(mb, 0, 0, 2.8, 2.88, 1.44, 1.41, 12);

  // 8 vertical handrail stanchions + top & mid guardrail torus rings
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sx = Math.cos(a) * 1.415;
    const sz = Math.sin(a) * 1.415;
    mb.addBox(sx - 0.016, 2.8, sz - 0.016, sx + 0.016, 3.74, sz + 0.016);
  }
  addTorusRing(mb, 0, 3.73, 0, 1.415, 0.02, 12, 4);
  addTorusRing(mb, 0, 3.28, 0, 1.415, 0.015, 12, 4);

  // --- 4. Conical Steel Roof & Ventilator Finial (y = 4.54 .. 5.60) ---
  mb.addCylinder(0, 0, 4.54, 4.61, 1.2, 1.21, 14);
  mb.addCylinder(0, 0, 4.61, 5.34, 1.21, 0.1, 14, false, true);
  // 6 standing-seam roof ribs
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(mb, [ca * 1.19, 4.62, sa * 1.19], [ca * 0.1, 5.33, sa * 0.1], 0.026, 0.028);
  }
  // Mushroom vent cap & lightning finial hitting y = 5.60
  addRotatedLathe(
    mb,
    0,
    0,
    [
      [0.14, 5.32],
      [0.11, 5.37],
      [0.17, 5.41],
      [0.06, 5.47],
      [0.025, 5.52],
      [0.0, 5.6],
    ],
    8,
    0,
    true,
    false
  );

  // --- 5. Vertical Steel Access Ladder (+Z side, y = 0 .. 4.68) ---
  const ladZ = 1.24;
  const ladHW = 0.18;
  mb.addBox(-ladHW - 0.016, 0, ladZ - 0.016, -ladHW + 0.016, 4.68, ladZ + 0.016);
  mb.addBox(ladHW - 0.016, 0, ladZ - 0.016, ladHW + 0.016, 4.68, ladZ + 0.016);
  // 13 ladder rungs
  for (let i = 0; i < 13; i++) {
    const ry = 0.3 + i * 0.34;
    mb.addBox(-ladHW, ry - 0.011, ladZ - 0.011, ladHW, ry + 0.011, ladZ + 0.011);
  }
  // Standoff brackets tying ladder to trestle and tank
  for (const by of [1.38, 2.74, 3.85, 4.54]) {
    const backZ = by < 2.7 ? 0.85 : 1.07;
    mb.addBox(-ladHW - 0.012, by - 0.012, backZ, -ladHW + 0.012, by + 0.012, ladZ);
    mb.addBox(ladHW - 0.012, by - 0.012, backZ, ladHW + 0.012, by + 0.012, ladZ);
  }

  return mb.build();
}

// ============================================================================
// 3. Stepped Brick Multi-Flue Chimney with Terracotta Pots (`roof_chimney_multi_flue`)
// Bounds: { width: 1.55, height: 2.65, depth: 0.85 }
// ============================================================================

function generateRoofChimneyMultiFlue(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Base Flashing & Stepped Brick Plinth (y = 0.0 .. 0.48) ---
  mb.addBox(-0.76, 0.0, -0.41, 0.76, 0.12, 0.41); // copper step-flashing skirt
  mb.addBeveledBox(0, 0.24, 0, 1.48, 0.24, 0.78, 0.012);
  addHipRoofPrism(mb, 0, 0, 0.36, 0.48, 1.48, 0.78, 1.34, 0.66);

  // --- 2. Main Brick Stack with Recessed Panels & Corner Piers (y = 0.48 .. 1.66) ---
  // Recessed core
  mb.addBox(-0.63, 0.48, -0.29, 0.63, 1.66, 0.29);
  // 4 proud corner brick piers framing recessed panels on all 4 sides
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addBox(sx * 0.56 - 0.11, 0.48, sz * 0.25 - 0.08, sx * 0.56 + 0.11, 1.66, sz * 0.25 + 0.08);
    }
  }
  // Horizontal bottom/top panel rail bands & mid stringcourse
  mb.addBox(-0.67, 0.48, -0.33, 0.67, 0.6, 0.33);
  mb.addBox(-0.67, 1.04, -0.33, 0.67, 1.12, 0.33);
  mb.addBox(-0.67, 1.52, -0.33, 0.67, 1.66, 0.33);

  // --- 3. Corbeled Brick & Limestone Crown Cap (y = 1.66 .. 2.08) ---
  mb.addBox(-0.7, 1.66, -0.36, 0.7, 1.74, 0.36);
  mb.addBox(-0.74, 1.74, -0.39, 0.74, 1.82, 0.39);
  // Row of brick dentil corbels on front & back
  for (let i = 0; i < 7; i++) {
    const dx = -0.6 + i * 0.2;
    mb.addBox(dx - 0.045, 1.82, 0.36, dx + 0.045, 1.9, 0.42);
    mb.addBox(dx - 0.045, 1.82, -0.42, dx + 0.045, 1.9, -0.36);
  }
  for (let i = 0; i < 3; i++) {
    const dz = -0.2 + i * 0.2;
    mb.addBox(0.71, 1.82, dz - 0.045, 0.77, 1.9, dz + 0.045);
    mb.addBox(-0.77, 1.82, dz - 0.045, -0.71, 1.9, dz + 0.045);
  }
  // Overhanging beveled limestone crown cap (exact 1.55 x 0.85 footprint)
  mb.addBeveledBox(0, 1.955, 0, 1.55, 0.11, 0.85, 0.014);
  // Sloped mortar flaunching bed
  addHipRoofPrism(mb, 0, 0, 2.01, 2.09, 1.42, 0.72, 1.32, 0.6);

  // --- 4. Four Distinct Lathed Octagonal/Cylindrical Terracotta Chimney Pots (y = 2.06 .. 2.65) ---
  // Outer pair (x = -0.46, +0.46): Octagonal crown terracotta pots with flared rim & recessed flue bore
  const octPotProfile: Vec2[] = [
    [0.135, 2.06],
    [0.135, 2.13],
    [0.115, 2.16],
    [0.105, 2.38],
    [0.128, 2.43],
    [0.105, 2.47],
    [0.132, 2.55],
    [0.132, 2.61],
    [0.095, 2.61],
    [0.088, 2.42],
  ];
  for (const px of [-0.46, 0.46]) {
    addRotatedLathe(mb, px, 0, octPotProfile, 8, Math.PI / 8, true, true);
  }

  // Inner pair (x = -0.155, +0.155): Tall cylindrical ringed cannon pots reaching y = 2.65
  const cylPotProfile: Vec2[] = [
    [0.13, 2.06],
    [0.13, 2.14],
    [0.108, 2.18],
    [0.102, 2.36],
    [0.122, 2.39],
    [0.102, 2.42],
    [0.098, 2.55],
    [0.125, 2.59],
    [0.125, 2.65],
    [0.088, 2.65],
    [0.082, 2.44],
  ];
  for (const px of [-0.155, 0.155]) {
    addRotatedLathe(mb, px, 0, cylPotProfile, 12, 0, true, true);
  }

  return mb.build();
}

// ============================================================================
// 4. Romanesque Twin-Flue Arched Brick Chimney (`roof_chimney_twin_arched`)
// Bounds: { width: 1.85, height: 2.45, depth: 0.95 }
// ============================================================================

function generateRoofChimneyTwinArched(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Wide Stepped Brick Chimney Breast & Stone Shoulders (y = 0.0 .. 1.60) ---
  // Heavy rusticated stone base plinth (1.85 x 0.95)
  mb.addBeveledBox(0, 0.16, 0, 1.85, 0.32, 0.95, 0.015);
  // Lower wide brick breast
  mb.addBox(-0.87, 0.32, -0.43, 0.87, 0.78, 0.43);

  // Stepped stone weatherings / shoulders narrowing the breast on -X and +X
  addHipRoofPrism(mb, 0, 0, 0.78, 0.98, 1.8, 0.88, 1.44, 0.8);
  // Decorative stone shoulder cap blocks at each step
  for (const sx of [-1, 1]) {
    mb.addBeveledBox(sx * 0.81, 0.81, 0, 0.22, 0.08, 0.9, 0.01);
  }

  // Upper brick breast (y = 0.98 .. 1.62) with recessed twin Romanesque blind panels
  mb.addBox(-0.68, 0.98, -0.35, 0.68, 1.62, 0.35);
  // Left, center, and right vertical brick pilasters framing twin blind niches on +Z and -Z
  for (const px of [-0.61, 0.0, 0.61]) {
    mb.addBox(px - 0.11, 0.98, -0.4, px + 0.11, 1.62, 0.4);
  }
  // Twin Romanesque blind arch hood moldings above the recessed panels
  for (const ax of [-0.305, 0.305]) {
    addBarrelArchZ(mb, ax, 1.36, 0.35, 0.405, 0.16, 0.23, 8);
    addBarrelArchZ(mb, ax, 1.36, -0.405, -0.35, 0.16, 0.23, 8);
  }

  // --- 2. Corbeled Stone Necking & Springer Table (y = 1.58 .. 1.76) ---
  mb.addBox(-0.76, 1.56, -0.42, 0.76, 1.64, 0.42);
  mb.addBeveledBox(0, 1.7, 0, 1.68, 0.12, 0.92, 0.014);

  // --- 3. Twin Open Romanesque Arched Rain-Hood Cap (y = 1.76 .. 2.34) ---
  // 3 stout masonry piers supporting twin semicircular hood vaults
  for (const px of [-0.68, 0.0, 0.68]) {
    mb.addBox(px - 0.11, 1.76, -0.4, px + 0.11, 2.04, 0.4);
    // Stone impost cap on each pier
    mb.addBeveledBox(px, 2.04, 0, 0.26, 0.06, 0.86, 0.008);
  }
  // Twin barrel-vaulted rain-hood arches spanning between piers (x = -0.34, +0.34)
  for (const ax of [-0.34, 0.34]) {
    addBarrelArchZ(mb, ax, 2.05, -0.42, 0.42, 0.22, 0.34, 10);
    // Proud stone voussoir front & back accent rings
    addBarrelArchZ(mb, ax, 2.05, 0.41, 0.45, 0.24, 0.36, 10);
    addBarrelArchZ(mb, ax, 2.05, -0.45, -0.41, 0.24, 0.36, 10);
  }
  // Central spandrel masonry fill between the two arches & beveled stone saddle cap
  mb.addBox(-0.24, 2.14, -0.42, 0.24, 2.34, 0.42);
  mb.addBeveledBox(0, 2.36, 0, 1.56, 0.08, 0.9, 0.012);

  // --- 4. Twin Protruding Clay Flues (visible inside arches & rising proudly to y = 2.45) ---
  const flueProfile: Vec2[] = [
    [0.145, 1.76],
    [0.145, 1.84],
    [0.125, 1.88],
    [0.12, 2.36],
    [0.145, 2.4],
    [0.145, 2.45],
    [0.1, 2.45],
    [0.095, 2.26],
  ];
  for (const fx of [-0.34, 0.34]) {
    addRotatedLathe(mb, fx, 0, flueProfile, 10, Math.PI / 10, true, true);
  }

  return mb.build();
}

// ============================================================================
// 5. Riveted Steel Industrial Boiler Flue Stack (`roof_chimney_industrial_stack`)
// Bounds: { width: 0.95, height: 3.8, depth: 0.95 }
// ============================================================================

function generateRoofChimneyIndustrialStack(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Brick Plinth Base with Limestone Cap (y = 0.0 .. 0.72) ---
  mb.addBeveledBox(0, 0.07, 0, 0.95, 0.14, 0.95, 0.012);
  mb.addBox(-0.41, 0.14, -0.41, 0.41, 0.6, 0.41);
  // Subtle brick corner pilasters on plinth
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addBox(sx * 0.37 - 0.07, 0.14, sz * 0.37 - 0.07, sx * 0.37 + 0.07, 0.6, sz * 0.37 + 0.07);
    }
  }
  // Molded limestone cap slab
  mb.addBeveledBox(0, 0.65, 0, 0.92, 0.1, 0.92, 0.014);

  // Cast-iron bolted base flange collar + 6 hex anchor bolts
  mb.addCylinder(0, 0, 0.7, 0.76, 0.34, 0.33, 14);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    mb.addCylinder(Math.cos(a) * 0.295, Math.sin(a) * 0.295, 0.76, 0.79, 0.018, 0.018, 6);
  }

  // --- 2. Tall Riveted Steel Boiler Flue Pipe (y = 0.76 .. 3.46) ---
  // Lower 3 courses (gently tapered boiler plate sections)
  mb.addCylinder(0, 0, 0.76, 1.44, 0.255, 0.242, 16, false, false);
  mb.addCylinder(0, 0, 1.44, 2.12, 0.242, 0.228, 16, false, false);
  mb.addCylinder(0, 0, 2.12, 2.8, 0.228, 0.214, 16, false, false);
  // Upper section with real hollow flue bore at the top
  mb.addCylinder(0, 0, 2.8, 3.24, 0.214, 0.205, 16, false, false);
  addHollowCylinder(mb, 0, 0, 3.24, 3.46, 0.205, 0.172, 16);

  // Soot cleanout door box on +Z face of lower pipe (y = 0.86 .. 1.18)
  mb.addBeveledBox(0, 1.02, 0.25, 0.24, 0.3, 0.1, 0.01);
  mb.addBox(-0.08, 0.98, 0.29, 0.08, 1.06, 0.32);

  // 4 Bolted flange rings at stack joints with hex bolt studs
  const flangeSpecs: readonly [number, number][] = [
    [1.44, 0.242],
    [2.12, 0.228],
    [2.8, 0.214],
    [3.42, 0.205],
  ];
  for (const [fy, fr] of flangeSpecs) {
    mb.addCylinder(0, 0, fy - 0.024, fy + 0.024, fr + 0.052, fr + 0.052, 16);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bx = Math.cos(a) * (fr + 0.032);
      const bz = Math.sin(a) * (fr + 0.032);
      mb.addBox(bx - 0.012, fy - 0.038, bz - 0.012, bx + 0.012, fy + 0.038, bz + 0.012);
    }
  }

  // Vertical riveted seam bead running up +X side
  addStrut(mb, [0.252, 0.76, 0], [0.204, 3.44, 0], 0.022, 0.024);

  // --- 3. Guy-Wire Anchor Collar & Tension Brace Struts (y = 2.48) ---
  const collarY = 2.48;
  mb.addCylinder(0, 0, collarY - 0.048, collarY + 0.048, 0.255, 0.255, 16);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Projecting steel clevis lug tab
    const axisZ: Vec3 = [ca, 0, sa];
    const axisX: Vec3 = [sa, 0, -ca];
    addOrientedBox(mb, [ca * 0.295, collarY, sa * 0.295], axisX, [0, 1, 0], axisZ, 0.022, 0.034, 0.055);
    // Tension guy rod anchored neatly to corner cleat on plinth cap (inside 0.95 x 0.95 bounds)
    addStrut(mb, [ca * 0.32, collarY, sa * 0.32], [ca * 0.54, 0.7, sa * 0.54], 0.016, 0.016);
    mb.addBox(ca * 0.54 - 0.035, 0.7, sa * 0.54 - 0.035, ca * 0.54 + 0.035, 0.75, sa * 0.54 + 0.035);
  }

  // --- 4. Conical Weather Rain Cap on 4 Stand-Off Brackets (y = 3.44 .. 3.80) ---
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(mb, [ca * 0.2, 3.42, sa * 0.2], [ca * 0.24, 3.63, sa * 0.24], 0.022, 0.024);
  }
  // Conical rain cap with crisp lip collar reaching y = 3.80
  addRotatedLathe(
    mb,
    0,
    0,
    [
      [0.37, 3.59],
      [0.38, 3.615],
      [0.035, 3.775],
      [0.0, 3.8],
    ],
    18,
    0,
    true,
    false
  );

  return mb.build();
}

// ============================================================================
// 6. Commercial Hipped Steel-and-Glass Skylight (`roof_skylight_hipped`)
// Bounds: { width: 3.2, height: 1.35, depth: 2.2 }
// ============================================================================

function generateRoofSkylightHipped(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Raised Brick & Stone Curb (y = 0.0 .. 0.40) ---
  mb.addBox(-1.6, 0.0, -1.1, 1.6, 0.08, 1.1); // base flashing skirt (exact 3.2 x 2.2)
  mb.addBox(-1.52, 0.08, -1.02, 1.52, 0.3, 1.02); // brick curb core
  // Corner stone curb blocks
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addBox(sx * 1.46 - 0.1, 0.08, sz * 0.96 - 0.1, sx * 1.46 + 0.1, 0.3, sz * 0.96 + 0.1);
    }
  }
  // Beveled stone curb coping & steel gutter sill
  mb.addBeveledBox(0, 0.34, 0, 3.16, 0.08, 2.16, 0.012);
  mb.addBox(-1.53, 0.38, -1.03, 1.53, 0.42, 1.03);

  // --- 2. Hipped Glazed Skylight Body (y = 0.42 .. 1.08) ---
  const baseHW = 1.48;
  const baseHD = 0.98;
  const ridgeHW = 0.56;
  const ridgeHD = 0.09;
  const yBase = 0.42;
  const yRidge = 1.08;

  // Watertight recessed glazing prism
  addHipRoofPrism(mb, 0, 0, yBase, yRidge, baseHW * 2, baseHD * 2, ridgeHW * 2, ridgeHD * 2);

  // 4 heavy standing-seam hip rafters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addStrut(
        mb,
        [sx * (baseHW + 0.01), yBase, sz * (baseHD + 0.01)],
        [sx * ridgeHW, yRidge, sz * ridgeHD],
        0.052,
        0.062
      );
    }
  }

  // Standing-seam glazing mullions on long +Z and -Z slopes (5 main mullions + 2 jack rafters per side)
  const longXs = [-1.1, -0.74, -0.38, 0.0, 0.38, 0.74, 1.1];
  for (const mx of longXs) {
    const absX = Math.abs(mx);
    // If |mx| <= ridgeHW, mullion reaches full ridge; else it meets the hip rafter line!
    let topY = yRidge;
    let topZ = ridgeHD;
    if (absX > ridgeHW) {
      const t = (baseHW - absX) / (baseHW - ridgeHW); // 0 at corner, 1 at hip apex
      topY = yBase + t * (yRidge - yBase);
      topZ = baseHD + t * (ridgeHD - baseHD);
    }
    addStrut(mb, [mx, yBase, baseHD + 0.01], [mx, topY, topZ], 0.032, 0.044);
    addStrut(mb, [mx, yBase, -baseHD - 0.01], [mx, topY, -topZ], 0.032, 0.044);
  }

  // 3 glazing mullions on short +X and -X hip ends
  const endZs = [-0.52, 0.0, 0.52];
  for (const mz of endZs) {
    const absZ = Math.abs(mz);
    let topY = yRidge;
    let topX = ridgeHW;
    if (absZ > ridgeHD) {
      const t = (baseHD - absZ) / (baseHD - ridgeHD);
      topY = yBase + t * (yRidge - yBase);
      topX = baseHW + t * (ridgeHW - baseHW);
    }
    addStrut(mb, [baseHW + 0.01, yBase, mz], [topX, topY, mz], 0.032, 0.044);
    addStrut(mb, [-baseHW - 0.01, yBase, mz], [-topX, topY, mz], 0.032, 0.044);
  }

  // Mid-height horizontal condensation / purlin bar wrapping all 4 sloped faces
  const midT = 0.5;
  const midY = yBase + midT * (yRidge - yBase);
  const midHW = baseHW + midT * (ridgeHW - baseHW) + 0.01;
  const midHD = baseHD + midT * (ridgeHD - baseHD) + 0.01;
  addStrut(mb, [-midHW, midY, midHD], [midHW, midY, midHD], 0.028, 0.032);
  addStrut(mb, [-midHW, midY, -midHD], [midHW, midY, -midHD], 0.028, 0.032);
  addStrut(mb, [midHW, midY, -midHD], [midHW, midY, midHD], 0.028, 0.032);
  addStrut(mb, [-midHW, midY, -midHD], [-midHW, midY, midHD], 0.028, 0.032);

  // --- 3. Louvered Ridge Ventilator Monitor (y = 1.06 .. 1.35) ---
  // Monitor base & core body
  mb.addBox(-0.6, 1.05, -0.13, 0.6, 1.24, 0.13);
  // Corner posts of ventilator turret
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addBox(sx * 0.58 - 0.03, 1.06, sz * 0.12 - 0.03, sx * 0.58 + 0.03, 1.25, sz * 0.12 + 0.03);
    }
  }
  // Louver blades along +Z and -Z faces of ridge ventilator
  for (let i = 0; i < 3; i++) {
    const ly = 1.1 + i * 0.045;
    mb.addBox(-0.56, ly, 0.12, 0.56, ly + 0.016, 0.165);
    mb.addBox(-0.56, ly, -0.165, 0.56, ly + 0.016, -0.12);
  }
  // Overhanging hipped metal ventilator cap reaching y = 1.35
  addHipRoofPrism(mb, 0, 0, 1.24, 1.335, 1.32, 0.42, 1.1, 0.02);
  mb.addBox(-0.56, 1.32, -0.02, 0.56, 1.35, 0.02);

  return mb.build();
}

// ============================================================================
// 7. Industrial Twin-Bay Sawtooth Skylight (`roof_skylight_sawtooth`)
// Bounds: { width: 3.4, height: 1.45, depth: 2.6 }
// ============================================================================

function generateRoofSkylightSawtooth(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Crimped Flashing Curb & Perimeter Base (y = 0.0 .. 0.34) ---
  mb.addBox(-1.7, 0.0, -1.3, 1.7, 0.08, 1.3); // base counter-flashing (exact 3.4 x 2.6)
  mb.addBox(-1.63, 0.08, -1.23, 1.63, 0.32, 1.23); // main curb box

  // Crimped vertical flashing cleats along +Z and -Z curb walls
  for (let i = 0; i < 7; i++) {
    const cx = -1.44 + i * 0.48;
    mb.addBox(cx - 0.022, 0.08, 1.22, cx + 0.022, 0.32, 1.265);
    mb.addBox(cx - 0.022, 0.08, -1.265, cx + 0.022, 0.32, -1.22);
  }
  // Central steel valley gutter & scupper blocks between the two sawtooth bays
  mb.addBox(-1.67, 0.28, -0.07, 1.67, 0.37, 0.07);

  // --- 2. Twin Industrial Sawtooth North-Light Bays (y = 0.32 .. 1.45) ---
  const bayRanges: readonly [number, number][] = [
    [-1.22, -0.04],
    [0.04, 1.22],
  ];
  const xHalf = 1.62;
  const yCurb = 0.32;
  const yPeak = 1.41;

  for (const [zBack, zFront] of bayRanges) {
    const zPeak = zFront - 0.24; // steep glazed face leans slightly inward from zFront to zPeak

    // Watertight extruded triangular sawtooth body along X
    addExtrudedConvexZY(
      mb,
      [
        [zBack, yCurb],
        [zFront, yCurb],
        [zPeak, yPeak],
      ],
      -xHalf,
      xHalf
    );

    // Crimped sheet-metal ridge flashing cap along sawtooth peak (reaches y = 1.45)
    mb.addBeveledBox(0, 1.415, zPeak - 0.01, xHalf * 2 + 0.06, 0.07, 0.12, 0.012);

    // Steep glazed north-light face: steel head bar, sill bar, 7 mullions, and 2 horizontal transoms
    addStrut(mb, [-xHalf, yCurb + 0.02, zFront + 0.01], [xHalf, yCurb + 0.02, zFront + 0.01], 0.045, 0.05);
    addStrut(mb, [-xHalf, yPeak - 0.02, zPeak + 0.01], [xHalf, yPeak - 0.02, zPeak + 0.01], 0.045, 0.05);

    for (let m = 0; m < 7; m++) {
      const mx = -xHalf + 0.03 + (m / 6) * (xHalf * 2 - 0.06);
      addStrut(
        mb,
        [mx, yCurb + 0.01, zFront + 0.012],
        [mx, yPeak - 0.01, zPeak + 0.012],
        m === 0 || m === 6 ? 0.055 : 0.032,
        0.045
      );
    }

    // 2 horizontal factory muntin transoms across the steep glazed face
    for (const frac of [0.34, 0.67]) {
      const ty = yCurb + frac * (yPeak - yCurb);
      const tz = zFront + frac * (zPeak - zFront) + 0.014;
      addStrut(mb, [-xHalf, ty, tz], [xHalf, ty, tz], 0.024, 0.034);
    }

    // Solid sloped back roof: 7 standing-seam metal ribs running down from ridge to gutter
    for (let r = 0; r < 7; r++) {
      const rx = -xHalf + 0.04 + (r / 6) * (xHalf * 2 - 0.08);
      addStrut(
        mb,
        [rx, yPeak - 0.01, zPeak - 0.015],
        [rx, yCurb + 0.01, zBack - 0.01],
        0.026,
        0.036
      );
    }

    // End cheek sheet-metal rake flashing strips on -X and +X gables
    for (const sx of [-1, 1]) {
      const ex = sx * (xHalf + 0.012);
      addStrut(mb, [ex, yCurb, zBack], [ex, yPeak, zPeak], 0.04, 0.045);
      addStrut(mb, [ex, yCurb, zFront], [ex, yPeak, zPeak], 0.04, 0.045);
    }
  }

  return mb.build();
}

// ============================================================================
// 8. Victorian Barrel-Vaulted Atrium Iron Skylight (`roof_skylight_barrel`)
// Bounds: { width: 3.2, height: 1.55, depth: 2.1 }
// ============================================================================

function generateRoofSkylightBarrel(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Raised Limestone Curb with Molded Coping (y = 0.0 .. 0.44) ---
  mb.addBox(-1.6, 0.0, -1.05, 1.6, 0.1, 1.05); // base stone plinth (exact 3.2 x 2.1)
  mb.addBox(-1.53, 0.1, -0.98, 1.53, 0.35, 0.98); // curb masonry core
  // Corner dressed quoin piers
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addBox(sx * 1.46 - 0.1, 0.1, sz * 0.91 - 0.1, sx * 1.46 + 0.1, 0.35, sz * 0.91 + 0.1);
    }
  }
  // Overhanging molded limestone coping sill
  mb.addBeveledBox(0, 0.395, 0, 3.16, 0.09, 2.06, 0.014);

  // --- 2. Barrel-Vaulted Glazed Shell (y = 0.44 .. 1.38) ---
  const vaultY = 0.44;
  const glassR = 0.92;
  const xHalf = 1.51;
  // Glazed barrel shell (thick curved shell)
  addBarrelArchX(mb, -xHalf, xHalf, vaultY, 0, glassR - 0.04, glassR, 14);

  // 7 Curved Structural Iron Arch Ribs proud of the glazing
  const ribCount = 7;
  for (let i = 0; i < ribCount; i++) {
    const rx = -xHalf + (i / (ribCount - 1)) * (xHalf * 2);
    const halfT = i === 0 || i === ribCount - 1 ? 0.032 : 0.022;
    addBarrelArchX(mb, rx - halfT, rx + halfT, vaultY, 0, glassR - 0.01, glassR + 0.042, 14);
  }

  // 5 Longitudinal Iron Purlin Bars intersecting the curved ribs
  const purlinAngles = [0.36, 0.88, Math.PI * 0.5, Math.PI - 0.88, Math.PI - 0.36];
  for (const ang of purlinAngles) {
    const pz = Math.cos(ang) * (glassR + 0.018);
    const py = vaultY + Math.sin(ang) * (glassR + 0.018);
    addStrut(mb, [-xHalf - 0.02, py, pz], [xHalf + 0.02, py, pz], 0.03, 0.035);
  }

  // --- 3. Semicircular Glazed End Lunettes with Radial Sunburst Muntins (x = ±1.51) ---
  const lunetteSegs = 12;
  const lunettePts: Vec2[] = [];
  for (let i = 0; i <= lunetteSegs; i++) {
    const a = (i / lunetteSegs) * Math.PI;
    lunettePts.push([Math.cos(a) * (glassR - 0.02), vaultY + Math.sin(a) * (glassR - 0.02)]);
  }
  // Watertight thin glazed lunette plates at both ends
  addExtrudedConvexZY(mb, lunettePts, xHalf - 0.04, xHalf - 0.005);
  addExtrudedConvexZY(mb, lunettePts, -xHalf + 0.005, -xHalf + 0.04);

  // Sunburst hub boss & 5 radial iron muntin spokes on each lunette
  for (const sx of [-1, 1]) {
    const ex = sx * (xHalf + 0.006);
    mb.addBeveledBox(ex, vaultY + 0.04, 0, 0.05, 0.14, 0.24, 0.01);
    for (let k = 1; k <= 5; k++) {
      const a = (k / 6) * Math.PI;
      const tipZ = Math.cos(a) * (glassR + 0.01);
      const tipY = vaultY + Math.sin(a) * (glassR + 0.01);
      addStrut(mb, [ex, vaultY + 0.04, 0], [ex, tipY, tipZ], 0.024, 0.026);
    }
  }

  // --- 4. Victorian Iron Ridge Cresting & End Finials (y = 1.38 .. 1.55) ---
  mb.addBox(-xHalf - 0.02, 1.37, -0.035, xHalf + 0.02, 1.43, 0.035);
  // Decorative ridge cresting spears along the spine
  for (let i = 0; i < 11; i++) {
    const fx = -1.48 + i * 0.296;
    const isEnd = i === 0 || i === 10;
    const topY = isEnd ? 1.55 : 1.51;
    mb.addCylinder(fx, 0, 1.43, topY - 0.035, isEnd ? 0.026 : 0.016, 0.012, 6);
    mb.addCylinder(fx, 0, topY - 0.035, topY, isEnd ? 0.03 : 0.02, 0.0, 6);
  }

  return mb.build();
}

// ============================================================================
// 9. NYC Brick Stair-Access Rooftop Bulkhead (`roof_bulkhead_stair`)
// Bounds: { width: 3.1, height: 2.85, depth: 2.5 }
// ============================================================================

function generateRoofBulkheadStair(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Stone Base Flashing & Water Table (y = 0.0 .. 0.28) ---
  mb.addBox(-1.49, 0.0, -1.19, 1.49, 0.12, 1.19); // perimeter flashing skirt
  mb.addBeveledBox(0, 0.2, 0, 2.92, 0.16, 2.32, 0.012);

  // --- 2. Brick Bulkhead Body & Corner Pilasters (y = 0.28 .. 2.48) ---
  mb.addBox(-1.42, 0.28, -1.12, 1.42, 2.48, 1.12);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      mb.addBox(sx * 1.32 - 0.14, 0.28, sz * 1.02 - 0.14, sx * 1.32 + 0.14, 2.48, sz * 1.02 + 0.14);
    }
  }
  // Subtle recessed brick relief frame on rear (-Z) wall
  mb.addBox(-0.98, 0.62, -1.16, 0.98, 0.7, -1.12);
  mb.addBox(-0.98, 2.16, -1.16, 0.98, 2.24, -1.12);
  mb.addBox(-0.98, 0.7, -1.16, -0.9, 2.16, -1.12);
  mb.addBox(0.9, 0.7, -1.16, 0.98, 2.16, -1.12);

  // --- 3. Heavy Paneled Steel Roof-Access Door (+Z face, y = 0.0 .. 2.36) ---
  // Raised bluestone threshold step (protruding to z = +1.25 => exact 2.50 depth with rear cornice)
  mb.addBeveledBox(0, 0.075, 1.15, 1.24, 0.15, 0.2, 0.012);
  // Heavy steel doorframe jambs & stone lintel
  mb.addBox(-0.56, 0.15, 1.11, -0.47, 2.14, 1.2);
  mb.addBox(0.47, 0.15, 1.11, 0.56, 2.14, 1.2);
  mb.addBeveledBox(0, 2.2, 1.15, 1.22, 0.12, 0.16, 0.012);
  // Steel door leaf with upper & lower molded panels + lock rail
  mb.addBox(-0.47, 0.16, 1.11, 0.47, 2.14, 1.16);
  mb.addBox(-0.36, 0.28, 1.16, 0.36, 0.98, 1.19);
  mb.addBox(-0.36, 1.18, 1.16, 0.36, 2.02, 1.19);
  // 3 heavy steel barrel hinges on left & handle + deadbolt plate on right
  for (const hy of [0.46, 1.12, 1.82]) {
    mb.addCylinder(-0.46, 1.18, hy - 0.045, hy + 0.045, 0.018, 0.018, 6);
  }
  mb.addBox(0.32, 0.98, 1.17, 0.42, 1.2, 1.2);
  mb.addBox(0.35, 1.04, 1.2, 0.39, 1.12, 1.24);
  // Sloped steel rain drip hood over door with twin iron brackets (flush within z <= 1.25)
  addExtrudedConvexZY(
    mb,
    [
      [1.11, 2.24],
      [1.25, 2.24],
      [1.11, 2.38],
    ],
    -0.64,
    0.64
  );
  for (const sx of [-1, 1]) {
    addStrut(mb, [sx * 0.58, 2.08, 1.13], [sx * 0.58, 2.24, 1.24], 0.028, 0.032);
  }
  // Caged bulkhead wall sconce next to door
  mb.addCylinder(0.78, 1.16, 1.86, 1.98, 0.055, 0.055, 8);
  mb.addCylinder(0.78, 1.21, 1.84, 1.95, 0.04, 0.032, 8);

  // --- 4. Recessed Side Louvered Vent (+X) & Wired-Glass Stair Window (-X) ---
  addWallLouverUnit(mb, 1.42, 1.78, 0, 0.86, 0.64, 5, '+X', false);

  // -X side framed stair-landing transom window (y = 1.42 .. 2.12)
  mb.addBeveledBox(-1.46, 2.16, 0, 0.14, 0.09, 0.98, 0.01); // lintel
  mb.addBeveledBox(-1.47, 1.38, 0, 0.16, 0.08, 1.0, 0.01); // sill
  mb.addBox(-1.48, 1.42, -0.42, -1.41, 2.12, -0.35);
  mb.addBox(-1.48, 1.42, 0.35, -1.41, 2.12, 0.42);
  // Cross muntins
  mb.addBox(-1.46, 1.42, -0.025, -1.42, 2.12, 0.025);
  mb.addBox(-1.46, 1.75, -0.36, -1.42, 1.8, 0.36);

  // --- 5. Overhanging Corbeled Brick & Sheet-Metal Coping Cornice (y = 2.48 .. 2.85) ---
  mb.addBox(-1.48, 2.48, -1.18, 1.48, 2.57, 1.18);
  // Dentil corbel blocks along +Z and -Z
  for (let i = 0; i < 9; i++) {
    const dx = -1.28 + i * 0.32;
    mb.addBox(dx - 0.05, 2.57, 1.16, dx + 0.05, 2.65, 1.23);
    mb.addBox(dx - 0.05, 2.57, -1.23, dx + 0.05, 2.65, -1.16);
  }
  for (let i = 0; i < 7; i++) {
    const dz = -0.96 + i * 0.32;
    mb.addBox(1.46, 2.57, dz - 0.05, 1.53, 2.65, dz + 0.05);
    mb.addBox(-1.53, 2.57, dz - 0.05, -1.46, 2.65, dz + 0.05);
  }
  // Overhanging cornice crown (exact 3.10 x 2.50 bounds)
  mb.addBeveledBox(0, 2.71, 0, 3.1, 0.12, 2.5, 0.015);
  // Slight shed-sloped rooftop parapet cap (y = 2.77 .. 2.85)
  addExtrudedConvexZY(
    mb,
    [
      [-1.16, 2.76],
      [1.16, 2.76],
      [1.16, 2.85],
      [-1.16, 2.79],
    ],
    -1.46,
    1.46
  );

  return mb.build();
}

// ============================================================================
// 10. Brick & Limestone Elevator Machine-Room Penthouse (`roof_bulkhead_elevator`)
// Bounds: { width: 3.8, height: 3.6, depth: 3.4 }
// ============================================================================

function generateRoofBulkheadElevator(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Limestone Base Plinth & Flashing (y = 0.0 .. 0.40) ---
  mb.addBox(-1.82, 0.0, -1.52, 1.82, 0.12, 1.52); // perimeter flashing skirt
  mb.addBeveledBox(0, 0.23, 0, 3.58, 0.22, 2.98, 0.015);
  addHipRoofPrism(mb, 0, 0, 0.34, 0.42, 3.58, 2.98, 3.44, 2.84);

  // --- 2. Tall Brick & Limestone Machine-Room Tower (y = 0.42 .. 3.10) ---
  mb.addBox(-1.7, 0.42, -1.4, 1.7, 3.1, 1.4);

  // 4 bold stepped corner pilasters with limestone pedestals & Art-Deco/Chicago capitals
  const corners: readonly [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (const [sx, sz] of corners) {
    const px = sx * 1.58;
    const pz = sz * 1.28;
    // Main corner pilaster shaft
    mb.addBox(px - 0.21, 0.42, pz - 0.21, px + 0.21, 3.1, pz + 0.21);
    // Outer fluted step reveal
    mb.addBox(px - 0.15, 0.56, pz - 0.24, px + 0.15, 2.94, pz + 0.24);
    mb.addBox(px - 0.24, 0.56, pz - 0.15, px + 0.24, 2.94, pz + 0.15);
    // Limestone capital collars
    mb.addBeveledBox(px, 3.01, pz, 0.48, 0.14, 0.48, 0.012);
  }

  // Horizontal limestone belt course at y = 2.04 .. 2.16
  mb.addBeveledBox(0, 2.1, 0, 3.64, 0.12, 3.04, 0.014);

  // --- 3. Double Steel Machine-Room Service Doors (+Z face, y = 0.0 .. 2.02) ---
  // Raised limestone threshold step
  mb.addBeveledBox(0, 0.08, 1.46, 1.54, 0.16, 0.22, 0.012);
  // Steel channel frame & heavy stone lintel
  mb.addBox(-0.74, 0.16, 1.39, -0.64, 1.94, 1.48);
  mb.addBox(0.64, 0.16, 1.39, 0.74, 1.94, 1.48);
  mb.addBeveledBox(0, 1.99, 1.43, 1.62, 0.12, 0.16, 0.012);
  // Double recessed steel door leaves + center astragal bar
  mb.addBox(-0.64, 0.16, 1.39, 0.64, 1.94, 1.43);
  mb.addBox(-0.03, 0.16, 1.43, 0.03, 1.94, 1.46); // center astragal
  for (const dx of [-0.34, 0.34]) {
    mb.addBox(dx - 0.22, 0.28, 1.43, dx + 0.22, 0.96, 1.455);
    mb.addBox(dx - 0.22, 1.12, 1.43, dx + 0.22, 1.82, 1.455);
  }
  // Dual industrial pull handles
  mb.addBox(-0.14, 0.96, 1.45, -0.1, 1.14, 1.5);
  mb.addBox(0.1, 0.96, 1.45, 0.14, 1.14, 1.5);

  // --- 4. Upper Louvered Equipment Vents on All 4 Faces (y = 2.24 .. 2.86) ---
  addWallLouverUnit(mb, 0, 2.55, 1.4, 1.54, 0.56, 4, '+Z', true);
  addWallLouverUnit(mb, 0, 2.55, -1.4, 1.54, 0.56, 4, '-Z', true);
  addWallLouverUnit(mb, 1.7, 2.55, 0, 1.24, 0.56, 4, '+X', true);
  addWallLouverUnit(mb, -1.7, 2.55, 0, 1.24, 0.56, 4, '-X', true);

  // --- 5. Exterior Steel Hoist I-Beam (+Z face, y = 2.86 .. 3.06, projecting to z = +1.70) ---
  // Bolted steel wall bearing plate
  mb.addBox(-0.22, 2.76, 1.39, 0.22, 3.08, 1.44);
  // Cantilevered I-beam (bottom flange, central web, top flange)
  mb.addBox(-0.075, 2.88, 1.42, 0.075, 2.91, 1.7);
  mb.addBox(-0.018, 2.91, 1.42, 0.018, 3.02, 1.69);
  mb.addBox(-0.075, 3.02, 1.42, 0.075, 3.05, 1.7);
  // End stop cap plate
  mb.addBox(-0.08, 2.86, 1.68, 0.08, 3.06, 1.7);
  // Twin angled steel knee struts bracing hoist beam back to lintel/wall
  addStrut(mb, [-0.07, 2.89, 1.64], [-0.2, 2.74, 1.42], 0.026, 0.026);
  addStrut(mb, [0.07, 2.89, 1.64], [0.2, 2.74, 1.42], 0.026, 0.026);
  // Hanging hoist trolley carriage & pulley hook ring
  mb.addBeveledBox(0, 2.82, 1.58, 0.14, 0.1, 0.12, 0.01);
  mb.addCylinder(0, 1.58, 2.68, 2.77, 0.025, 0.025, 8);

  // --- 6. Stepped Limestone Cornice & Art-Deco Parapet Coping (y = 3.10 .. 3.60) ---
  // Main projecting cornice belt (width = 3.80, depth = 3.20; with hoist z=+1.70, total depth = 3.30 <= 3.40)
  mb.addBeveledBox(0, 3.17, 0, 3.8, 0.14, 3.2, 0.016);

  // Recessed flat roof deck at y = 3.22 surrounded by 4 parapet walls
  mb.addBox(-1.62, 3.16, -1.32, 1.62, 3.23, 1.32);
  // Perimeter parapet walls (y = 3.22 .. 3.46) with limestone coping cap
  mb.addBox(-1.74, 3.22, 1.24, 1.74, 3.46, 1.44);
  mb.addBox(-1.74, 3.22, -1.44, 1.74, 3.46, -1.24);
  mb.addBox(1.54, 3.22, -1.24, 1.74, 3.46, 1.24);
  mb.addBox(-1.74, 3.22, -1.24, -1.54, 3.46, 1.24);
  // Coping stones on parapet walls
  mb.addBeveledBox(0, 3.49, 1.34, 3.56, 0.07, 0.28, 0.01);
  mb.addBeveledBox(0, 3.49, -1.34, 3.56, 0.07, 0.28, 0.01);
  mb.addBeveledBox(1.64, 3.49, 0, 0.28, 0.07, 2.48, 0.01);
  mb.addBeveledBox(-1.64, 3.49, 0, 0.28, 0.07, 2.48, 0.01);

  // Stepped corner parapet piers & central crown pediments rising to y = 3.60
  for (const [sx, sz] of corners) {
    mb.addBeveledBox(sx * 1.6, 3.52, sz * 1.3, 0.46, 0.16, 0.46, 0.014);
  }
  mb.addBeveledBox(0, 3.53, 1.34, 1.18, 0.14, 0.3, 0.014);
  mb.addBeveledBox(0, 3.53, -1.34, 1.18, 0.14, 0.3, 0.014);

  // Small mechanical vent hood on recessed roof deck (visible from aerial view)
  mb.addCylinder(-0.55, -0.35, 3.23, 3.45, 0.14, 0.14, 10);
  mb.addCylinder(-0.55, -0.35, 3.45, 3.53, 0.22, 0.04, 10);

  return mb.build();
}

// ============================================================================
// Exported 1900s Historical Rooftop Catalog Entries (Group A: 10 structures)
// ============================================================================

export const HIST_ROOFTOP_A: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'roof_wt_enclosed_brick',
      name: 'Enclosed Brick & Limestone Water Tower House',
      category: 'rooftop_water_tower',
      tags: ['historical', '1900s', 'beaux_arts', 'chicago_school', 'rooftop'],
      eraRange: [1885, 1935],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'roof_wt_enclosed_brick', params: {} },
      bounds: { width: 3.2, height: 5.2, depth: 3.2 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.58, 0.34, 0.25],
      roughness: 0.84,
      metalness: 0.04,
    },
    generate: () => generateRoofWtEnclosedBrick(),
  },
  {
    manifest: {
      id: 'roof_wt_steel_sphere',
      name: 'Riveted Steel Conical-Bottom Water Tower',
      category: 'rooftop_water_tower',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'rooftop'],
      eraRange: [1895, 1945],
      buildingTypes: ['commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'roof_wt_steel_sphere', params: {} },
      bounds: { width: 2.9, height: 5.6, depth: 2.9 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.38, 0.42, 0.44],
      roughness: 0.56,
      metalness: 0.72,
    },
    generate: () => generateRoofWtSteelSphere(),
  },
  {
    manifest: {
      id: 'roof_chimney_multi_flue',
      name: 'Stepped Brick Multi-Flue Chimney with Terracotta Pots',
      category: 'rooftop_chimney',
      tags: ['historical', '1900s', 'edwardian', 'brownstone', 'italianate', 'rooftop'],
      eraRange: [1875, 1930],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: { type: 'procedural', generatorId: 'roof_chimney_multi_flue', params: {} },
      bounds: { width: 1.55, height: 2.65, depth: 0.85 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.59, 0.31, 0.23],
      roughness: 0.88,
      metalness: 0.0,
    },
    generate: () => generateRoofChimneyMultiFlue(),
  },
  {
    manifest: {
      id: 'roof_chimney_twin_arched',
      name: 'Romanesque Twin-Flue Arched Brick Chimney',
      category: 'rooftop_chimney',
      tags: ['historical', '1900s', 'romanesque', 'beaux_arts', 'rooftop'],
      eraRange: [1880, 1925],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: { type: 'procedural', generatorId: 'roof_chimney_twin_arched', params: {} },
      bounds: { width: 1.85, height: 2.45, depth: 0.95 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.55, 0.32, 0.25],
      roughness: 0.86,
      metalness: 0.0,
    },
    generate: () => generateRoofChimneyTwinArched(),
  },
  {
    manifest: {
      id: 'roof_chimney_industrial_stack',
      name: 'Riveted Steel Industrial Boiler Flue Stack',
      category: 'rooftop_chimney',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'chicago_school', 'rooftop'],
      eraRange: [1885, 1950],
      buildingTypes: ['commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'roof_chimney_industrial_stack', params: {} },
      bounds: { width: 0.95, height: 3.8, depth: 0.95 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.28, 0.29, 0.31],
      roughness: 0.58,
      metalness: 0.72,
    },
    generate: () => generateRoofChimneyIndustrialStack(),
  },
  {
    manifest: {
      id: 'roof_skylight_hipped',
      name: 'Commercial Hipped Steel-and-Glass Skylight',
      category: 'rooftop_skylight',
      tags: ['historical', '1900s', 'chicago_school', 'beaux_arts', 'rooftop'],
      eraRange: [1885, 1940],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'roof_skylight_hipped', params: {} },
      bounds: { width: 3.2, height: 1.35, depth: 2.2 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.38, 0.44, 0.46],
      roughness: 0.44,
      metalness: 0.58,
    },
    generate: () => generateRoofSkylightHipped(),
  },
  {
    manifest: {
      id: 'roof_skylight_sawtooth',
      name: 'Industrial Twin-Bay Sawtooth North-Light Skylight',
      category: 'rooftop_skylight',
      tags: ['historical', '1900s', 'cast_iron', 'commercial_loft', 'rooftop'],
      eraRange: [1890, 1945],
      buildingTypes: ['commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'roof_skylight_sawtooth', params: {} },
      bounds: { width: 3.4, height: 1.45, depth: 2.6 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.42, 0.45, 0.46],
      roughness: 0.48,
      metalness: 0.56,
    },
    generate: () => generateRoofSkylightSawtooth(),
  },
  {
    manifest: {
      id: 'roof_skylight_barrel',
      name: 'Victorian Barrel-Vaulted Atrium Iron Skylight',
      category: 'rooftop_skylight',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'rooftop'],
      eraRange: [1875, 1925],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'roof_skylight_barrel', params: {} },
      bounds: { width: 3.2, height: 1.55, depth: 2.1 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.35, 0.42, 0.42],
      roughness: 0.45,
      metalness: 0.56,
    },
    generate: () => generateRoofSkylightBarrel(),
  },
  {
    manifest: {
      id: 'roof_bulkhead_stair',
      name: 'NYC Brick Stair-Access Rooftop Bulkhead',
      category: 'rooftop_bulkhead',
      tags: ['historical', '1900s', 'edwardian', 'brownstone', 'chicago_school', 'rooftop'],
      eraRange: [1880, 1940],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: { type: 'procedural', generatorId: 'roof_bulkhead_stair', params: {} },
      bounds: { width: 3.1, height: 2.85, depth: 2.5 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.57, 0.33, 0.25],
      roughness: 0.86,
      metalness: 0.05,
    },
    generate: () => generateRoofBulkheadStair(),
  },
  {
    manifest: {
      id: 'roof_bulkhead_elevator',
      name: 'Brick & Limestone Elevator Machine-Room Penthouse',
      category: 'rooftop_bulkhead',
      tags: ['historical', '1900s', 'chicago_school', 'art_deco', 'commercial_loft', 'rooftop'],
      eraRange: [1895, 1940],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'roof_bulkhead_elevator', params: {} },
      bounds: { width: 3.8, height: 3.6, depth: 3.4 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.63, 0.56, 0.47],
      roughness: 0.82,
      metalness: 0.06,
    },
    generate: () => generateRoofBulkheadElevator(),
  },
];
