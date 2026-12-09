import {
  MeshBuilder,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

// ============================================================================
// Shared Low-Level Architectural Geometry Helpers (Unit Outward Normals)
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

/** Build a right-handed orthonormal frame `(eX, eY, eZ)` with `eY` aligned along `dir`. */
function basisFromY(dir: Vec3): { eX: Vec3; eY: Vec3; eZ: Vec3 } {
  const eY = normalize3(dir);
  const ref: Vec3 = Math.abs(eY[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const eX = normalize3(cross3(ref, eY));
  const eZ = normalize3(cross3(eX, eY));
  return { eX, eY, eZ };
}

/** Emit a solid oriented box given center, orthonormal right-handed frame, and half-extents. */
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

  // +Z, -Z, +X, -X, +Y, -Y
  mb.addQuad(pt(-1, -1, 1), pt(1, -1, 1), pt(1, 1, 1), pt(-1, 1, 1));
  mb.addQuad(pt(1, -1, -1), pt(-1, -1, -1), pt(-1, 1, -1), pt(1, 1, -1));
  mb.addQuad(pt(1, -1, 1), pt(1, -1, -1), pt(1, 1, -1), pt(1, 1, 1));
  mb.addQuad(pt(-1, -1, -1), pt(-1, -1, 1), pt(-1, 1, 1), pt(-1, 1, -1));
  mb.addQuad(pt(-1, 1, 1), pt(1, 1, 1), pt(1, 1, -1), pt(-1, 1, -1));
  mb.addQuad(pt(-1, -1, -1), pt(1, -1, -1), pt(1, -1, 1), pt(-1, -1, 1));
}

/** Emit a rectangular structural strut from `a` to `b` with cross-section `width x depth`. */
function addStrut(mb: MeshBuilder, a: Vec3, b: Vec3, width: number, depth = width): void {
  const delta = sub3(b, a);
  const len = Math.hypot(delta[0], delta[1], delta[2]);
  if (len < 1e-5) return;
  const { eX, eY, eZ } = basisFromY(delta);
  const center: Vec3 = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
  addOrientedBox(mb, center, eX, eY, eZ, width * 0.5, len * 0.5, depth * 0.5);
}

/** Emit a tilted rectangular louver slat centered at `center` along `axisX` with pitch around `axisX`. */
function addTiltedSlat(
  mb: MeshBuilder,
  center: Vec3,
  lengthAxis: Vec3,
  outwardNormal: Vec3,
  length: number,
  depth: number,
  thickness: number,
  pitchRad: number
): void {
  const eX = normalize3(lengthAxis);
  const baseZ = normalize3(outwardNormal);
  const baseY = normalize3(cross3(baseZ, eX));
  const c = Math.cos(pitchRad);
  const s = Math.sin(pitchRad);
  const eY: Vec3 = add3(scale3(baseY, c), scale3(baseZ, s));
  const eZ: Vec3 = add3(scale3(baseZ, c), scale3(baseY, -s));
  addOrientedBox(mb, center, eX, eY, eZ, length * 0.5, thickness * 0.5, depth * 0.5);
}

/** Emit a tapered rectangular frustum / pyramid centered at `(cx, cz)` from `y0` to `y1`. */
function addFrustumBox(
  mb: MeshBuilder,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  w0: number,
  d0: number,
  w1: number,
  d1: number,
  capBot = true,
  capTop = true
): void {
  const hw0 = w0 * 0.5;
  const hd0 = d0 * 0.5;
  const hw1 = w1 * 0.5;
  const hd1 = d1 * 0.5;

  const b00: Vec3 = [cx - hw0, y0, cz + hd0];
  const b10: Vec3 = [cx + hw0, y0, cz + hd0];
  const b11: Vec3 = [cx + hw0, y0, cz - hd0];
  const b01: Vec3 = [cx - hw0, y0, cz - hd0];

  if (hw1 <= 1e-6 && hd1 <= 1e-6) {
    const apex: Vec3 = [cx, y1, cz];
    mb.addFlatTri(b00, b10, apex);
    mb.addFlatTri(b10, b11, apex);
    mb.addFlatTri(b11, b01, apex);
    mb.addFlatTri(b01, b00, apex);
    if (capBot) mb.addQuad(b01, b11, b10, b00);
    return;
  }

  const t00: Vec3 = [cx - hw1, y1, cz + hd1];
  const t10: Vec3 = [cx + hw1, y1, cz + hd1];
  const t11: Vec3 = [cx + hw1, y1, cz - hd1];
  const t01: Vec3 = [cx - hw1, y1, cz - hd1];

  mb.addQuad(b00, b10, t10, t00); // +Z
  mb.addQuad(b10, b11, t11, t10); // +X
  mb.addQuad(b11, b01, t01, t11); // -Z
  mb.addQuad(b01, b00, t00, t01); // -X
  if (capTop) mb.addQuad(t00, t10, t11, t01);
  if (capBot) mb.addQuad(b01, b11, b10, b00);
}

/** Emit a hollow flared planter trough with outer walls, rolled/flat rim, recessed interior walls, and soil surface. */
function addHollowFlaredTrough(
  mb: MeshBuilder,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  w0: number,
  d0: number,
  w1: number,
  d1: number,
  wallThick: number,
  soilY: number
): void {
  // Outer flared shell (bottom closed, top open)
  addFrustumBox(mb, cx, cz, y0, y1, w0, d0, w1, d1, true, false);

  const iw1 = Math.max(0.02, w1 - wallThick * 2);
  const id1 = Math.max(0.02, d1 - wallThick * 2);
  const tSoil = Math.max(0.05, Math.min(0.95, (soilY - y0) / Math.max(1e-5, y1 - y0)));
  const iwS = Math.max(0.02, w0 + (w1 - w0) * tSoil - wallThick * 2);
  const idS = Math.max(0.02, d0 + (d1 - d0) * tSoil - wallThick * 2);

  const ohw = w1 * 0.5;
  const ohd = d1 * 0.5;
  const ihw = iw1 * 0.5;
  const ihd = id1 * 0.5;
  const shw = iwS * 0.5;
  const shd = idS * 0.5;

  // Top rim annulus (+Y)
  const ot00: Vec3 = [cx - ohw, y1, cz + ohd];
  const ot10: Vec3 = [cx + ohw, y1, cz + ohd];
  const ot11: Vec3 = [cx + ohw, y1, cz - ohd];
  const ot01: Vec3 = [cx - ohw, y1, cz - ohd];

  const it00: Vec3 = [cx - ihw, y1, cz + ihd];
  const it10: Vec3 = [cx + ihw, y1, cz + ihd];
  const it11: Vec3 = [cx + ihw, y1, cz - ihd];
  const it01: Vec3 = [cx - ihw, y1, cz - ihd];

  mb.addQuad(ot00, ot10, it10, it00); // +Z rim
  mb.addQuad(ot10, ot11, it11, it10); // +X rim
  mb.addQuad(ot11, ot01, it01, it11); // -Z rim
  mb.addQuad(ot01, ot00, it00, it01); // -X rim

  // Inner cavity walls (facing inward) from soilY up to y1
  const sb00: Vec3 = [cx - shw, soilY, cz + shd];
  const sb10: Vec3 = [cx + shw, soilY, cz + shd];
  const sb11: Vec3 = [cx + shw, soilY, cz - shd];
  const sb01: Vec3 = [cx - shw, soilY, cz - shd];

  mb.addQuad(sb10, sb00, it00, it10); // inner +Z wall (normal -Z)
  mb.addQuad(sb11, sb10, it10, it11); // inner +X wall (normal -X)
  mb.addQuad(sb01, sb11, it11, it01); // inner -Z wall (normal +Z)
  mb.addQuad(sb00, sb01, it01, it00); // inner -X wall (normal +X)

  // Soil bed surface (+Y)
  mb.addQuad(sb00, sb10, sb11, sb01);
}

/**
 * Surface of revolution around `(cx, cz)` with custom starting azimuth `rotOffset`
 * (e.g. `Math.PI / 8` aligns octagonal flat faces with ±X and ±Z).
 */
function addLatheRotated(
  mb: MeshBuilder,
  cx: number,
  cz: number,
  profile: readonly Vec2[],
  segments = 16,
  rotOffset = 0,
  capEnds = true
): void {
  if (profile.length < 2) return;
  const n = Math.max(3, segments);
  for (let p = 0; p < profile.length - 1; p++) {
    const [r0, y0] = profile[p];
    const [r1, y1] = profile[p + 1];
    for (let i = 0; i < n; i++) {
      const a0 = rotOffset + (i / n) * Math.PI * 2;
      const a1 = rotOffset + ((i + 1) / n) * Math.PI * 2;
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
  if (capEnds) {
    const first = profile[0];
    const last = profile[profile.length - 1];
    if (first[0] > 1e-6) {
      for (let i = 0; i < n; i++) {
        const a0 = rotOffset + (i / n) * Math.PI * 2;
        const a1 = rotOffset + ((i + 1) / n) * Math.PI * 2;
        mb.addFlatTri(
          [cx, first[1], cz],
          [cx + Math.cos(a0) * first[0], first[1], cz + Math.sin(a0) * first[0]],
          [cx + Math.cos(a1) * first[0], first[1], cz + Math.sin(a1) * first[0]]
        );
      }
    }
    if (last[0] > 1e-6) {
      for (let i = 0; i < n; i++) {
        const a0 = rotOffset + (i / n) * Math.PI * 2;
        const a1 = rotOffset + ((i + 1) / n) * Math.PI * 2;
        mb.addFlatTri(
          [cx, last[1], cz],
          [cx + Math.cos(a1) * last[0], last[1], cz + Math.sin(a1) * last[0]],
          [cx + Math.cos(a0) * last[0], last[1], cz + Math.sin(a0) * last[0]]
        );
      }
    }
  }
}

/**
 * Sweep a rectangular bar (`width` in-plane x `depth` perpendicular to plane) cleanly along
 * a 3D planar polyline `pts` lying in a plane whose unit normal is `planeNormal`.
 * Guaranteed outward unit normals via right-handed `(T, N, B)` frame where `N = B x T`.
 */
function addPlanarSweep(
  mb: MeshBuilder,
  pts: readonly Vec3[],
  planeNormal: Vec3,
  width: number,
  depth: number,
  closed = false
): void {
  const m = pts.length;
  if (m < 2) return;
  const B = normalize3(planeNormal);
  const hw = width * 0.5;
  const hd = depth * 0.5;

  const segT: Vec3[] = [];
  const segCount = closed ? m : m - 1;
  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % m];
    segT.push(normalize3(sub3(b, a)));
  }

  const miterN: Vec3[] = [];
  for (let i = 0; i < m; i++) {
    if (!closed && i === 0) {
      miterN.push(scale3(normalize3(cross3(B, segT[0])), hw));
    } else if (!closed && i === m - 1) {
      miterN.push(scale3(normalize3(cross3(B, segT[segCount - 1])), hw));
    } else {
      const tPrev = segT[(i - 1 + segCount) % segCount];
      const tNext = segT[i % segCount];
      const nPrev = normalize3(cross3(B, tPrev));
      const nNext = normalize3(cross3(B, tNext));
      const avg = add3(nPrev, nNext);
      const len = Math.hypot(avg[0], avg[1], avg[2]);
      if (len < 1e-4) {
        miterN.push(scale3(nNext, hw));
      } else {
        const nAvg = scale3(avg, 1 / len);
        const cosH = Math.max(0.55, dot3(nAvg, nNext));
        miterN.push(scale3(nAvg, hw / cosH));
      }
    }
  }

  const bOff = scale3(B, hd);
  const ring = (idx: number): [Vec3, Vec3, Vec3, Vec3] => {
    const p = pts[idx];
    const n = miterN[idx];
    return [
      add3(sub3(p, n), bOff), // c0: -N, +B
      add3(add3(p, n), bOff), // c1: +N, +B
      sub3(add3(p, n), bOff), // c2: +N, -B
      sub3(sub3(p, n), bOff), // c3: -N, -B
    ];
  };

  for (let i = 0; i < segCount; i++) {
    const a = ring(i);
    const b = ring((i + 1) % m);
    mb.addQuad(a[0], b[0], b[1], a[1]); // +B
    mb.addQuad(a[2], b[2], b[3], a[3]); // -B
    mb.addQuad(a[1], b[1], b[2], a[2]); // +N
    mb.addQuad(a[3], b[3], b[0], a[0]); // -N
  }

  if (!closed) {
    const s0 = ring(0);
    const s1 = ring(m - 1);
    mb.addQuad(s0[3], s0[0], s0[1], s0[2]); // start cap (-T)
    mb.addQuad(s1[0], s1[3], s1[2], s1[1]); // end cap (+T)
  }
}

/** Emit a closed circular/polygonal forged iron ring in a plane defined by `uAxis` and `vAxis`. */
function addPlanarRing(
  mb: MeshBuilder,
  center: Vec3,
  uAxis: Vec3,
  vAxis: Vec3,
  radius: number,
  barWidth: number,
  barDepth: number,
  segments = 8
): void {
  const u = normalize3(uAxis);
  const v = normalize3(vAxis);
  const n = normalize3(cross3(u, v));
  const pts: Vec3[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a) * radius;
    const s = Math.sin(a) * radius;
    pts.push([
      center[0] + u[0] * c + v[0] * s,
      center[1] + u[1] * c + v[1] * s,
      center[2] + u[2] * c + v[2] * s,
    ]);
  }
  addPlanarSweep(mb, pts, n, barWidth, barDepth, true);
}

/** Deterministic small-amplitude hash for organic faceted foliage clusters. */
function hashNoise(seed: number, i: number, j: number): number {
  const x = Math.sin(seed * 127.1 + i * 311.7 + j * 74.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Emit a watertight faceted geometric bush/topiary/blossom cluster with organic perturbation. */
function addFacetedCluster(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  latSegs = 4,
  lonSegs = 8,
  seed = 1,
  jitterAmp = 0.24
): void {
  const rings: Vec3[][] = [];
  for (let lat = 1; lat < latSegs; lat++) {
    const phi = (lat / latSegs) * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const ring: Vec3[] = [];
    for (let lon = 0; lon < lonSegs; lon++) {
      const theta = (lon / lonSegs) * Math.PI * 2 + (lat % 2 === 1 ? Math.PI / lonSegs : 0);
      const jitter = 1 - jitterAmp * 0.5 + hashNoise(seed, lat, lon) * jitterAmp;
      const yBias = cosP < 0 ? 0.94 : 1.03;
      ring.push([
        cx + Math.cos(theta) * sinP * rx * jitter,
        cy - cosP * ry * (1 - jitterAmp * 0.35 + hashNoise(seed + 13, lat, lon) * jitterAmp * 0.7) * yBias,
        cz + Math.sin(theta) * sinP * rz * jitter,
      ]);
    }
    rings.push(ring);
  }

  const southPole: Vec3 = [cx, cy - ry * 0.88, cz];
  const northPole: Vec3 = [cx, cy + ry * (0.96 + hashNoise(seed, 99, 1) * 0.08), cz];

  const firstRing = rings[0];
  for (let i = 0; i < lonSegs; i++) {
    const next = (i + 1) % lonSegs;
    mb.addFlatTri(southPole, firstRing[i], firstRing[next]);
  }

  for (let r = 0; r < rings.length - 1; r++) {
    const lower = rings[r];
    const upper = rings[r + 1];
    for (let i = 0; i < lonSegs; i++) {
      const next = (i + 1) % lonSegs;
      mb.addQuad(lower[next], lower[i], upper[i], upper[next]);
    }
  }

  const lastRing = rings[rings.length - 1];
  for (let i = 0; i < lonSegs; i++) {
    const next = (i + 1) % lonSegs;
    mb.addFlatTri(lastRing[next], lastRing[i], northPole);
  }
}

/** Emit a small forged pyramid/diamond spearhead finial oriented along +Y. */
function addSpearFinial(mb: MeshBuilder, cx: number, yBase: number, cz: number, radius: number, height: number): void {
  const yMid = yBase + height * 0.32;
  const yTip = yBase + height;
  const bot: Vec3 = [cx, yBase, cz];
  const top: Vec3 = [cx, yTip, cz];
  const p0: Vec3 = [cx + radius, yMid, cz];
  const p1: Vec3 = [cx, yMid, cz + radius];
  const p2: Vec3 = [cx - radius, yMid, cz];
  const p3: Vec3 = [cx, yMid, cz - radius];
  // Lower cone (facing down-outward)
  mb.addFlatTri(bot, p0, p1);
  mb.addFlatTri(bot, p1, p2);
  mb.addFlatTri(bot, p2, p3);
  mb.addFlatTri(bot, p3, p0);
  // Upper pyramid (facing up-outward)
  mb.addFlatTri(p1, p0, top);
  mb.addFlatTri(p2, p1, top);
  mb.addFlatTri(p3, p2, top);
  mb.addFlatTri(p0, p3, top);
}

// ============================================================================
// 1. Ornate Octagonal Beaux-Arts Copper Rooftop Cupola (`roof_cupola_copper`)
// Bounds: { width: 2.6, height: 4.4, depth: 2.6 }
// ============================================================================

function generateRoofCupolaCopper(): RawMeshData {
  const mb = new MeshBuilder();
  const octOffset = Math.PI / 8;

  // --- 1. Stepped square base pedestal (y = 0 .. 0.68) ---
  mb.addBeveledBox(0, 0.11, 0, 2.6, 0.22, 2.6, 0.02);
  mb.addBox(-1.16, 0.22, -1.16, 1.16, 0.52, 1.16);
  // Recessed-frame base panels on all 4 sides
  for (const s of [-1, 1]) {
    mb.addBox(-0.88, 0.27, s > 0 ? 1.16 : -1.21, 0.88, 0.47, s > 0 ? 1.21 : -1.16);
    mb.addBox(s > 0 ? 1.16 : -1.21, 0.27, -0.88, s > 0 ? 1.21 : -1.16, 0.47, 0.88);
  }
  addFrustumBox(mb, 0, 0, 0.52, 0.62, 2.46, 2.46, 2.28, 2.28, true, true);

  // Octagonal base transition plinth (y = 0.62 .. 0.78)
  addLatheRotated(
    mb,
    0,
    0,
    [
      [1.12, 0.62],
      [1.12, 0.70],
      [1.04, 0.74],
      [1.02, 0.78],
    ],
    8,
    octOffset,
    true
  );

  // --- 2. Octagonal Drum, 8 Fluted Colonnettes & Louvered Vents (y = 0.78 .. 2.08) ---
  // Recessed inner dark baffle drum
  addLatheRotated(
    mb,
    0,
    0,
    [
      [0.74, 0.78],
      [0.74, 2.08],
    ],
    8,
    octOffset,
    true
  );

  // 8 corner fluted colonnettes at the 8 octagon vertices
  const colR = 0.96;
  for (let i = 0; i < 8; i++) {
    const a = octOffset + (i / 8) * Math.PI * 2;
    const cx = Math.cos(a) * colR;
    const cz = Math.sin(a) * colR;
    // Molded square/octagonal base block
    mb.addBox(cx - 0.095, 0.78, cz - 0.095, cx + 0.095, 0.86, cz + 0.095);
    // Fluted 8-sided tapered shaft (open ends seated into base & capital)
    mb.addCylinder(cx, cz, 0.86, 1.94, 0.082, 0.068, 8, false, false);
    // Molded capital & abacus
    mb.addBox(cx - 0.10, 1.94, cz - 0.10, cx + 0.10, 2.08, cz + 0.10);
  }

  // 8 louvered vent bays between adjacent colonnettes
  const faceDist = colR * Math.cos(Math.PI / 8) - 0.05;
  const bayWidth = 2 * colR * Math.sin(Math.PI / 8) - 0.18;
  for (let i = 0; i < 8; i++) {
    const faceAngle = (i / 8) * Math.PI * 2;
    const nx = Math.cos(faceAngle);
    const nz = Math.sin(faceAngle);
    const tx = -nz;
    const tz = nx;
    const fx = nx * faceDist;
    const fz = nz * faceDist;

    // Sill rail & lintel header
    addOrientedBox(mb, [fx, 0.83, fz], [tx, 0, tz], [0, 1, 0], [nx, 0, nz], bayWidth * 0.5, 0.035, 0.05);
    addOrientedBox(mb, [fx, 2.03, fz], [tx, 0, tz], [0, 1, 0], [nx, 0, nz], bayWidth * 0.5, 0.04, 0.055);

    // 3 bold angled copper louver slats per bay
    for (let s = 0; s < 3; s++) {
      const sy = 1.08 + s * 0.34;
      addTiltedSlat(mb, [fx, sy, fz], [tx, 0, tz], [nx, 0, nz], bayWidth - 0.02, 0.125, 0.024, 0.58);
    }
  }

  // --- 3. Molded Octagonal Cornice (y = 2.08 .. 2.46) ---
  addLatheRotated(
    mb,
    0,
    0,
    [
      [0.98, 2.08],
      [1.04, 2.15],
      [1.02, 2.23],
      [1.16, 2.31],
      [1.25, 2.39],
      [1.10, 2.46],
    ],
    8,
    octOffset,
    true
  );

  // 8 corner console brackets beneath the cornice overhang
  for (let i = 0; i < 8; i++) {
    const a = octOffset + (i / 8) * Math.PI * 2;
    const nx = Math.cos(a);
    const nz = Math.sin(a);
    const tx = -nz;
    const tz = nx;
    addOrientedBox(
      mb,
      [nx * 1.08, 2.22, nz * 1.08],
      [tx, 0, tz],
      [0, 1, 0],
      [nx, 0, nz],
      0.055,
      0.075,
      0.11
    );
  }

  // --- 4. Lathed Ribbed Octagonal Ogee Copper Dome (y = 2.46 .. 3.58) ---
  const domeProfile: Vec2[] = [
    [1.04, 2.46],
    [1.08, 2.62],
    [1.02, 2.80],
    [0.86, 3.00],
    [0.62, 3.20],
    [0.36, 3.40],
    [0.22, 3.58],
  ];
  addLatheRotated(mb, 0, 0, domeProfile, 8, octOffset, true);

  // 8 raised standing-seam ribs tracing the ogee dome hips along the 8 corners
  for (let i = 0; i < 8; i++) {
    const a = octOffset + (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ribPts: Vec3[] = [
      [ca * 1.07, 2.46, sa * 1.07],
      [ca * 1.11, 2.66, sa * 1.11],
      [ca * 0.90, 2.98, sa * 0.90],
      [ca * 0.56, 3.24, sa * 0.56],
      [ca * 0.24, 3.56, sa * 0.24],
    ];
    const planeN: Vec3 = [-sa, 0, ca];
    addPlanarSweep(mb, ribPts, planeN, 0.048, 0.042, false);
  }

  // --- 5. Crown Lantern Ring & Tall Spire Finial (y = 3.58 .. 4.40) ---
  mb.addLathe(
    0,
    0,
    [
      [0.24, 3.58],
      [0.26, 3.65],
      [0.14, 3.70],
      [0.18, 3.80],
      [0.08, 3.92],
      [0.042, 4.22],
      [0.052, 4.29],
      [0.0, 4.40],
    ],
    8,
    true
  );

  return mb.build();
}

// ============================================================================
// 2. Square Italianate/Edwardian Clock Belvedere (`roof_cupola_clock_belvedere`)
// Bounds: { width: 2.4, height: 3.8, depth: 2.4 }
// ============================================================================

function generateRoofCupolaClockBelvedere(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Stepped Square Pedestal Base (y = 0 .. 0.56) ---
  mb.addBox(-1.12, 0, -1.12, 1.12, 0.14, 1.12);
  mb.addBox(-1.02, 0.14, -1.02, 1.02, 0.46, 1.02);
  // Molded recessed wall panels on 4 base sides
  for (const s of [-1, 1]) {
    mb.addBox(-0.78, 0.20, s > 0 ? 1.02 : -1.06, 0.78, 0.40, s > 0 ? 1.06 : -1.02);
    mb.addBox(s > 0 ? 1.02 : -1.06, 0.20, -0.78, s > 0 ? 1.06 : -1.02, 0.40, 0.78);
  }
  mb.addBeveledBox(0, 0.51, 0, 2.20, 0.10, 2.20, 0.018);

  // --- 2. Corner Pilasters & 4 Arched Openings with Balustrades (y = 0.56 .. 1.98) ---
  const cornerPos = 0.84;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * cornerPos;
      const pz = sz * cornerPos;
      // Pilaster base block
      mb.addBox(px - 0.19, 0.56, pz - 0.19, px + 0.19, 0.68, pz + 0.19);
      // Main pilaster shaft
      mb.addBox(px - 0.16, 0.68, pz - 0.16, px + 0.16, 1.84, pz + 0.16);
      // Pilaster capital
      mb.addBox(px - 0.20, 1.84, pz - 0.20, px + 0.20, 1.98, pz + 0.20);
    }
  }

  // Interior floor & ceiling soffit inside open belvedere lantern
  mb.addBox(-0.84, 0.56, -0.84, 0.84, 0.62, 0.84);
  mb.addBox(-0.86, 1.94, -0.86, 0.86, 2.02, 0.86);

  // 4 side balustrades + semicircular arch moldings + keystones
  const sides: readonly { nx: number; nz: number; tx: number; tz: number }[] = [
    { nx: 0, nz: 1, tx: 1, tz: 0 },
    { nx: 0, nz: -1, tx: -1, tz: 0 },
    { nx: 1, nz: 0, tx: 0, tz: -1 },
    { nx: -1, nz: 0, tx: 0, tz: 1 },
  ];

  for (const { nx, nz, tx, tz } of sides) {
    const faceR = 0.88;
    const fx = nx * faceR;
    const fz = nz * faceR;

    // Lower balustrade rails (y = 0.62 .. 1.06)
    addOrientedBox(mb, [fx, 0.65, fz], [tx, 0, tz], [0, 1, 0], [nx, 0, nz], 0.66, 0.03, 0.075);
    addOrientedBox(mb, [fx, 1.05, fz], [tx, 0, tz], [0, 1, 0], [nx, 0, nz], 0.68, 0.038, 0.09);

    // 3 classical turned balusters per opening (crisp 4-sided diamond-turned profile)
    for (const offset of [-0.36, 0, 0.36]) {
      const bx = fx + tx * offset;
      const bz = fz + tz * offset;
      mb.addLathe(
        bx,
        bz,
        [
          [0.048, 0.68],
          [0.030, 0.75],
          [0.054, 0.85],
          [0.030, 0.96],
          [0.044, 1.015],
        ],
        4,
        false
      );
    }

    // Semicircular arch ring spanning between pilasters (center y = 1.38, radius = 0.56)
    const archPts: Vec3[] = [];
    const archSegs = 5;
    const archR = 0.56;
    for (let k = 0; k <= archSegs; k++) {
      const ang = (k / archSegs) * Math.PI;
      const u = Math.cos(ang) * archR;
      const v = Math.sin(ang) * archR;
      archPts.push([fx + tx * u, 1.38 + v, fz + tz * u]);
    }
    addPlanarSweep(mb, archPts, [nx, 0, nz], 0.09, 0.14, false);

    // Central projecting keystone at arch crown
    addOrientedBox(mb, [fx + nx * 0.03, 1.94, fz + nz * 0.03], [tx, 0, tz], [0, 1, 0], [nx, 0, nz], 0.075, 0.095, 0.095);
  }

  // --- 3. Clock Attic Drum with 4 Clock Faces & Hands (y = 1.98 .. 2.52) ---
  mb.addBox(-0.98, 1.98, -0.98, 0.98, 2.52, 0.98);
  mb.addBox(-1.04, 1.98, -1.04, 1.04, 2.06, 1.04); // Architrave band

  for (const { nx, nz, tx, tz } of sides) {
    const cx = nx * 0.99;
    const cz = nz * 0.99;
    const cy = 2.28;
    // Circular clock bezel ring (8 segments)
    addPlanarRing(mb, [cx + nx * 0.02, cy, cz + nz * 0.02], [tx, 0, tz], [0, 1, 0], 0.21, 0.038, 0.045, 8);
    // Center clock boss & two hands (10:10 classical architectural clock pose)
    addStrut(
      mb,
      [cx + nx * 0.03, cy, cz + nz * 0.03],
      [cx + nx * 0.03 + tx * 0.12, cy + 0.09, cz + nz * 0.03 + tz * 0.12],
      0.020,
      0.016
    );
    addStrut(
      mb,
      [cx + nx * 0.03, cy, cz + nz * 0.03],
      [cx + nx * 0.03 - tx * 0.09, cy + 0.07, cz + nz * 0.03 - tz * 0.09],
      0.024,
      0.016
    );
  }

  // --- 4. Bracketed Overhanging Italianate Cornice (y = 2.52 .. 2.68) ---
  mb.addBox(-1.12, 2.52, -1.12, 1.12, 2.58, 1.12);
  mb.addBox(-1.20, 2.58, -1.20, 1.20, 2.68, 1.20);

  // 12 crisp Italianate eave brackets (3 per side)
  for (const { nx, nz, tx, tz } of sides) {
    for (const off of [-0.72, 0, 0.72]) {
      const bx = nx * 1.07 + tx * off;
      const bz = nz * 1.07 + tz * off;
      addOrientedBox(mb, [bx, 2.46, bz], [tx, 0, tz], [0, 1, 0], [nx, 0, nz], 0.048, 0.11, 0.11);
    }
  }

  // --- 5. Hipped Pyramidal Roof with Raised Hip Ridges (y = 2.68 .. 3.24) ---
  addFrustumBox(mb, 0, 0, 2.68, 3.20, 2.36, 2.36, 0.24, 0.24, true, true);
  mb.addBox(-0.15, 3.20, -0.15, 0.15, 3.26, 0.15);

  // 4 raised standing-seam hip ridges
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addStrut(mb, [sx * 1.16, 2.68, sz * 1.16], [sx * 0.12, 3.21, sz * 0.12], 0.052, 0.052);
    }
  }

  // --- 6. Weathervane Spire (y = 3.26 .. 3.80) ---
  mb.addLathe(
    0,
    0,
    [
      [0.10, 3.26],
      [0.06, 3.31],
      [0.095, 3.38],
      [0.085, 3.44],
      [0.026, 3.48],
      [0.020, 3.76],
      [0.0, 3.80],
    ],
    8,
    true
  );
  // N/S & E/W cardinal crossbars
  mb.addBox(-0.26, 3.55, -0.012, 0.26, 3.574, 0.012);
  mb.addBox(-0.012, 3.55, -0.26, 0.012, 3.574, 0.26);
  // Weathervane arrow (oriented along +X / -X at y = 3.68)
  mb.addBox(-0.34, 3.668, -0.012, 0.34, 3.692, 0.012);
  // Arrow pointer head (+X)
  addOrientedBox(mb, [0.34, 3.68, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0], 0.012, 0.075, 0.05);
  // Fletched tail fin (-X)
  mb.addBox(-0.38, 3.62, -0.01, -0.22, 3.74, 0.01);

  return mb.build();
}

// ============================================================================
// 3. Curved Sheet-Metal Gooseneck Exhaust Vent (`roof_vent_gooseneck`)
// Bounds: { width: 0.72, height: 1.15, depth: 0.95 }
// ============================================================================

function generateRoofVentGooseneck(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Flanged Roof Curb (y = 0 .. 0.24, centered at z = -0.15) ---
  const curbZ = -0.15;
  mb.addBox(-0.36, 0, curbZ - 0.325, 0.36, 0.03, curbZ + 0.325); // Mounting flange (w=0.72, z=[-0.475..0.175])
  // 8 flange anchor bolts
  const boltX = [-0.31, 0, 0.31];
  const boltZ = [curbZ - 0.27, curbZ + 0.27];
  for (const bx of boltX) {
    for (const bz of boltZ) {
      mb.addCylinder(bx, bz, 0.03, 0.052, 0.018, 0.018, 6, false, true);
    }
  }
  mb.addCylinder(-0.31, curbZ, 0.03, 0.052, 0.018, 0.018, 6, false, true);
  mb.addCylinder(0.31, curbZ, 0.03, 0.052, 0.018, 0.018, 6, false, true);

  // Tapered sheet-metal curb with counter-flashing skirt
  addFrustumBox(mb, 0, curbZ, 0.03, 0.22, 0.60, 0.50, 0.52, 0.40, false, true);
  mb.addBox(-0.29, 0.20, curbZ - 0.23, 0.29, 0.245, curbZ + 0.23);

  // --- 2. Curved 180-Degree Rectangular Sheet-Metal Gooseneck Duct ---
  // Vertical rise from y = 0.24 .. 0.65 at z = -0.15, then 180° bend centered at (y = 0.65, z = 0.095),
  // centerline radius R = 0.245, duct half-width hx = 0.24, half-depth hd = 0.165 (outer radius = 0.41 -> top y = 1.06, flared hood reaches y = 1.15? Let's tune so maxY = 1.15 and maxZ = 0.475!)
  // Check exact math:
  // Center of bend: cy = 0.72, cz = 0.065
  // Centerline radius R = 0.265, duct radial half-depth = 0.165 -> outerR = 0.43 ->
  //   Rear outer Z = 0.065 - 0.43 = -0.365 (inside -0.475)
  //   Front outer Z = 0.065 + 0.43 = +0.495 -> let's use cz = 0.045, R = 0.255, radialHalf = 0.16 ->
  //   outerR = 0.415 -> maxZ = 0.045 + 0.415 = 0.460 (with flared seam lip = 0.475!)
  //   minZ at bend = 0.045 - 0.415 = -0.370 (curb flange reaches -0.475)
  //   cy = 0.725 -> maxY = 0.725 + 0.415 = 1.140 (with crown stiffening seam ring = 1.150!)
  const bendCy = 0.715;
  const bendCz = 0.040;
  const R = 0.255;
  const rInner = R - 0.16; // 0.095
  const rOuter = R + 0.16; // 0.415
  const ductHW = 0.245;

  // Vertical riser section (y = 0.24 .. 0.725, z = bendCz - rOuter .. bendCz - rInner = -0.370 .. -0.050)
  const riserZ0 = bendCz - rOuter;
  const riserZ1 = bendCz - rInner;
  mb.addBox(-ductHW, 0.24, riserZ0, ductHW, bendCy, riserZ1);

  // Stiffening seam collar on riser
  mb.addBox(-(ductHW + 0.022), 0.46, riserZ0 - 0.022, ductHW + 0.022, 0.495, riserZ1 + 0.022);

  // 180-degree mitered curved elbow (10 segments from angle = PI (rear) to 0 (front))
  const bendSegs = 10;
  const elbowStation = (idx: number, rIn: number, rOut: number, hw: number): [Vec3, Vec3, Vec3, Vec3] => {
    // theta = PI (back, z = cz - r, y = cy) -> PI/2 (top, z = cz, y = cy + r) -> 0 (front, z = cz + r, y = cy)
    const theta = Math.PI * (1 - idx / bendSegs);
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const zIn = bendCz + c * rIn;
    const yIn = bendCy + s * rIn;
    const zOut = bendCz + c * rOut;
    const yOut = bendCy + s * rOut;
    return [
      [-hw, yOut, zOut], // 0: -X outer
      [hw, yOut, zOut],  // 1: +X outer
      [hw, yIn, zIn],    // 2: +X inner
      [-hw, yIn, zIn],   // 3: -X inner
    ];
  };

  for (let i = 0; i < bendSegs; i++) {
    const a = elbowStation(i, rInner, rOuter, ductHW);
    const b = elbowStation(i + 1, rInner, rOuter, ductHW);
    // Check winding as theta decreases from PI -> 0: moving a -> b goes clockwise in (Z, Y) plane (+Z, +Y then +Z, -Y)
    // Outer wall: a[0](-X), a[1](+X), b[1](+X), b[0](-X)
    // At theta=PI/2: a->b is +Z, a[0]->a[1] is +X. (a[1]-a[0]) x (b[0]-a[0]) = (+X) x (+Z) = -Y (INWARD!).
    // So outward winding is (b[0], b[1], a[1], a[0]) -> (+X) x (-Z) = +Y!
    mb.addQuad(b[0], b[1], a[1], a[0]); // Outer curved wall
    mb.addQuad(a[3], a[2], b[2], b[3]); // Inner throat wall (normal toward bend center)
    mb.addQuad(a[1], b[1], b[2], a[2]); // +X side cheek
    mb.addQuad(b[0], a[0], a[3], b[3]); // -X side cheek
  }

  // 4 raised standing-seam stiffening rings along the curved elbow (at stations 0, 3, 5, 7, 10)
  for (const st of [0, 3, 5, 7, 10]) {
    const theta = Math.PI * (1 - st / bendSegs);
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const ribRad: Vec3 = [0, s, c];
    const ribTan: Vec3 = [0, -c, s]; // tangent along curve
    const seamR = st === 5 ? rOuter + 0.01 : rOuter + 0.015;
    const seamIn = rInner - 0.015;
    const midR = (seamR + seamIn) * 0.5;
    const halfD = (seamR - seamIn) * 0.5;
    const center: Vec3 = [0, bendCy + s * midR, bendCz + c * midR];
    // Thin raised collar frame around duct perimeter (4 bars)
    const hwSeam = ductHW + 0.018;
    // Outer arc strip
    addOrientedBox(
      mb,
      [0, bendCy + s * (rOuter + 0.006), bendCz + c * (rOuter + 0.006)],
      [1, 0, 0],
      ribRad,
      ribTan,
      hwSeam,
      0.014,
      0.018
    );
    // Inner arc strip
    addOrientedBox(
      mb,
      [0, bendCy + s * (rInner - 0.006), bendCz + c * (rInner - 0.006)],
      [1, 0, 0],
      ribRad,
      ribTan,
      hwSeam,
      0.014,
      0.018
    );
    // Side strips
    for (const sx of [-1, 1]) {
      addOrientedBox(
        mb,
        [sx * (ductHW + 0.008), center[1], center[2]],
        [1, 0, 0],
        ribRad,
        ribTan,
        0.012,
        halfD,
        0.018
      );
    }
  }

  // --- 3. Downward Flared Hood Mouth & Louvered Intake Screen (y = 0.54 .. 0.725, z = 0.14 .. 0.475) ---
  const mouthZ0 = bendCz + rInner; // 0.14
  const mouthZ1 = bendCz + rOuter; // 0.46
  const mouthMidZ = (mouthZ0 + mouthZ1) * 0.5; // 0.30
  const mouthTopY = bendCy;
  const mouthBotY = 0.54;

  // Hollow flared mouth skirt (outer walls extending down from y=0.725 to y=0.54)
  const flareHW = ductHW + 0.025; // 0.27
  const flareZ0 = mouthZ0 - 0.015;
  const flareZ1 = mouthZ1 + 0.015; // 0.475!
  const wallT = 0.022;

  // 4 outer skirt walls around mouth
  // Front (+Z) wall
  mb.addBox(-flareHW, mouthBotY, flareZ1 - wallT, flareHW, mouthTopY, flareZ1);
  // Rear (-Z) wall
  mb.addBox(-flareHW, mouthBotY, flareZ0, flareHW, mouthTopY, flareZ0 + wallT);
  // Left & Right walls
  mb.addBox(-flareHW, mouthBotY, flareZ0, -flareHW + wallT, mouthTopY, flareZ1);
  mb.addBox(flareHW - wallT, mouthBotY, flareZ0, flareHW, mouthTopY, flareZ1);

  // Dark recessed throat ceiling inside the hood mouth so it doesn't look hollow/empty
  mb.addBox(-(flareHW - wallT), mouthTopY - 0.04, flareZ0 + wallT, flareHW - wallT, mouthTopY, flareZ1 - wallT);

  // Rolled drip lip around bottom mouth opening
  mb.addBox(-(flareHW + 0.015), mouthBotY - 0.015, flareZ1 - 0.03, flareHW + 0.015, mouthBotY + 0.015, flareZ1 + 0.005);
  mb.addBox(-(flareHW + 0.015), mouthBotY - 0.015, flareZ0 - 0.005, flareHW + 0.015, mouthBotY + 0.015, flareZ0 + 0.03);

  // Louvered intake screen / bird-guard slats spanning the downward mouth opening (at y = 0.56)
  for (let i = 0; i < 6; i++) {
    const lz = flareZ0 + 0.048 + i * 0.049;
    addTiltedSlat(mb, [0, mouthBotY + 0.02, lz], [1, 0, 0], [0, -1, 0], flareHW * 2 - 0.045, 0.038, 0.010, 0.55);
  }
  // 3 longitudinal bird-screen support bars
  for (const sx of [-0.15, 0, 0.15]) {
    mb.addBox(sx - 0.008, mouthBotY + 0.005, flareZ0 + 0.02, sx + 0.008, mouthBotY + 0.025, flareZ1 - 0.02);
  }

  // Rear access cleanout hatch plate on back face (-Z)
  mb.addBox(-0.14, 0.34, riserZ0 - 0.016, 0.14, 0.60, riserZ0);
  mb.addBox(-0.04, 0.46, riserZ0 - 0.032, 0.04, 0.49, riserZ0 - 0.016);

  return mb.build();
}

// ============================================================================
// 4. Spun-Metal Low-Profile Mushroom Exhaust Hood (`roof_vent_mushroom`)
// Bounds: { width: 0.85, height: 0.72, depth: 0.85 }
// ============================================================================

function generateRoofVentMushroom(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Flanged Square Curb Base (y = 0 .. 0.04) ---
  mb.addBox(-0.36, 0, -0.36, 0.36, 0.032, 0.36);
  // 8 corner/side mounting bolts
  for (const bx of [-0.31, 0, 0.31]) {
    for (const bz of [-0.31, 0.31]) {
      mb.addCylinder(bx, bz, 0.032, 0.052, 0.016, 0.016, 6, false, true);
    }
  }
  mb.addCylinder(-0.31, 0, 0.032, 0.052, 0.016, 0.016, 6, false, true);
  mb.addCylinder(0.31, 0, 0.032, 0.052, 0.016, 0.016, 6, false, true);

  // --- 2. Cylindrical Curb Drum with Rolled Bead (y = 0.032 .. 0.24) ---
  mb.addLathe(
    0,
    0,
    [
      [0.31, 0.032],
      [0.295, 0.055],
      [0.285, 0.205],
      [0.305, 0.222],
      [0.290, 0.242],
      [0.24, 0.242],
    ],
    20,
    true
  );

  // --- 3. Inner Fan Shroud & Conical Baffle Louver Rings (y = 0.24 .. 0.46) ---
  mb.addCylinder(0, 0, 0.24, 0.48, 0.175, 0.165, 14, false, true);

  // 3 stacked conical annular louver/baffle rings visible beneath the mushroom hood
  for (let i = 0; i < 3; i++) {
    const yBot = 0.275 + i * 0.052;
    const yTop = yBot + 0.032;
    mb.addLathe(
      0,
      0,
      [
        [0.23, yTop],
        [0.315, yBot + 0.008],
        [0.312, yBot],
        [0.225, yTop - 0.010],
      ],
      18,
      false
    );
  }

  // 6 radial galvanized support brackets joining curb to mushroom dome skirt
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(mb, [ca * 0.275, 0.22, sa * 0.275], [ca * 0.36, 0.42, sa * 0.36], 0.024, 0.032);
  }

  // --- 4. Spun-Metal Low-Profile Mushroom Dome Cap (y = 0.38 .. 0.72) ---
  // Outer radius = 0.425 (width/depth = 0.85), top lock-nut cap = 0.72
  mb.addLathe(
    0,
    0,
    [
      // Underside skirt returning inward
      [0.24, 0.44],
      [0.38, 0.40],
      [0.422, 0.385],
      // Rolled spun outer drip lip
      [0.425, 0.408],
      [0.415, 0.435],
      // Lower spun bead step
      [0.395, 0.465],
      [0.402, 0.478],
      // Graceful low-profile mushroom dome curve
      [0.370, 0.535],
      [0.315, 0.595],
      [0.235, 0.648],
      [0.140, 0.684],
      [0.055, 0.698],
      // Top spun finial nut cap
      [0.048, 0.712],
      [0.028, 0.720],
      [0.0, 0.720],
    ],
    22,
    true
  );

  return mb.build();
}

// ============================================================================
// 5. Square Louvered Gravity Roof Ventilator (`roof_vent_louver_box`)
// Bounds: { width: 0.95, height: 0.92, depth: 0.95 }
// ============================================================================

function generateRoofVentLouverBox(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Flanged Roof Base Curb (y = 0 .. 0.18) ---
  mb.addBox(-0.42, 0, -0.42, 0.42, 0.03, 0.42);
  // 8 anchor bolts
  for (const bx of [-0.37, 0, 0.37]) {
    for (const bz of [-0.37, 0.37]) {
      mb.addCylinder(bx, bz, 0.03, 0.05, 0.016, 0.016, 6, false, true);
    }
  }
  mb.addCylinder(-0.37, 0, 0.03, 0.05, 0.016, 0.016, 6, false, true);
  mb.addCylinder(0.37, 0, 0.03, 0.05, 0.016, 0.016, 6, false, true);

  addFrustumBox(mb, 0, 0, 0.03, 0.16, 0.76, 0.76, 0.70, 0.70, false, true);
  mb.addBox(-0.37, 0.15, -0.37, 0.37, 0.19, 0.37); // Drip sill lip

  // --- 2. Square Louvered Ventilator Body (y = 0.19 .. 0.67) ---
  // Dark recessed inner baffle core
  mb.addBox(-0.26, 0.19, -0.26, 0.26, 0.67, 0.26);

  // 4 angle-iron corner posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * 0.335;
      const pz = sz * 0.335;
      mb.addBox(px - 0.035, 0.19, pz - 0.035, px + 0.035, 0.67, pz + 0.035);
    }
  }

  // Top & bottom louver perimeter rails
  mb.addBox(-0.365, 0.64, -0.365, 0.365, 0.68, 0.365);

  // 6 angled louver slats + center vertical mullion on ALL 4 sides
  const sides: readonly { nx: number; nz: number; tx: number; tz: number }[] = [
    { nx: 0, nz: 1, tx: 1, tz: 0 },
    { nx: 0, nz: -1, tx: -1, tz: 0 },
    { nx: 1, nz: 0, tx: 0, tz: -1 },
    { nx: -1, nz: 0, tx: 0, tz: 1 },
  ];

  for (const { nx, nz, tx, tz } of sides) {
    const faceR = 0.335;
    const fx = nx * faceR;
    const fz = nz * faceR;

    // Center vertical louver tie bar
    addOrientedBox(mb, [fx - nx * 0.015, 0.42, fz - nz * 0.015], [tx, 0, tz], [0, 1, 0], [nx, 0, nz], 0.016, 0.22, 0.025);

    // 6 crisp tilted sheet-metal louver slats
    for (let s = 0; s < 6; s++) {
      const sy = 0.24 + s * 0.072;
      addTiltedSlat(mb, [fx, sy, fz], [tx, 0, tz], [nx, 0, nz], 0.60, 0.078, 0.016, 0.56);
    }
  }

  // --- 3. Overhanging Pyramidal Cap (y = 0.67 .. 0.92, full 0.95 x 0.95 overhang) ---
  // Eave fascia skirt with drip hem
  mb.addBox(-0.475, 0.66, -0.475, 0.475, 0.705, 0.475);
  // Pyramidal sheet-metal roof cap
  addFrustumBox(mb, 0, 0, 0.705, 0.885, 0.95, 0.95, 0.09, 0.09, false, true);
  // 4 raised standing-seam hip ribs along diagonals
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addStrut(mb, [sx * 0.465, 0.705, sz * 0.465], [sx * 0.042, 0.885, sz * 0.042], 0.028, 0.028);
    }
  }
  // Top pyramidal cap finial
  mb.addLathe(
    0,
    0,
    [
      [0.055, 0.885],
      [0.032, 0.902],
      [0.038, 0.912],
      [0.0, 0.920],
    ],
    8,
    true
  );

  return mb.build();
}

// ============================================================================
// 6. Classical Fluted Terracotta/Limestone Urn (`roof_planter_terracotta_urn`)
// Bounds: { width: 0.88, height: 1.32, depth: 0.88 }
// ============================================================================

function generateRoofPlanterTerracottaUrn(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Classical Square Pedestal (y = 0 .. 0.40) ---
  mb.addBox(-0.30, 0, -0.30, 0.30, 0.075, 0.30);
  addFrustumBox(mb, 0, 0, 0.075, 0.125, 0.56, 0.56, 0.46, 0.46, false, true);
  mb.addBox(-0.21, 0.125, -0.21, 0.21, 0.33, 0.21);
  // Framed recessed panel moldings on 4 sides of pedestal dado
  for (const s of [-1, 1]) {
    mb.addBox(-0.145, 0.16, s > 0 ? 0.21 : -0.228, 0.145, 0.295, s > 0 ? 0.228 : -0.21);
    mb.addBox(s > 0 ? 0.21 : -0.228, 0.16, -0.145, s > 0 ? 0.228 : -0.21, 0.295, 0.145);
  }
  addFrustumBox(mb, 0, 0, 0.33, 0.365, 0.44, 0.44, 0.52, 0.52, true, true);
  mb.addBox(-0.275, 0.365, -0.275, 0.275, 0.40, 0.275);

  // --- 2. Classical Medici/Campana Urn via addLathe (y = 0.40 .. 0.95) ---
  // Max rim radius = 0.42 (diameter = 0.84; with scrolled handles reaches 0.88!)
  mb.addLathe(
    0,
    0,
    [
      // Foot & scotia
      [0.22, 0.40],
      [0.21, 0.43],
      [0.15, 0.46],
      [0.115, 0.50],
      // Torus waist collar
      [0.14, 0.53],
      [0.115, 0.56],
      // Swelling gadrooned belly
      [0.21, 0.60],
      [0.31, 0.66],
      [0.365, 0.73],
      [0.375, 0.79],
      // Concave neck & wide flared classical lip
      [0.345, 0.84],
      [0.395, 0.89],
      [0.420, 0.925],
      [0.405, 0.950],
      [0.355, 0.950],
      // Dip inward to soil bed
      [0.325, 0.885],
      [0.0, 0.885],
    ],
    16,
    true
  );

  // 16 classical gadroon/fluting ribs hugging the lower urn belly
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(mb, [ca * 0.22, 0.60, sa * 0.22], [ca * 0.375, 0.77, sa * 0.375], 0.032, 0.028);
  }

  // Two scrolled classical volute handles on -X and +X sides (reaching ±0.44 => width 0.88)
  for (const sx of [-1, 1]) {
    const hPts: Vec3[] = [
      [sx * 0.33, 0.68, 0],
      [sx * 0.415, 0.71, 0],
      [sx * 0.425, 0.78, 0],
      [sx * 0.395, 0.84, 0],
      [sx * 0.35, 0.86, 0],
    ];
    addPlanarSweep(mb, hPts, [0, 0, 1], 0.032, 0.042, false);
  }

  // --- 3. Sculpted Faceted Topiary Greenery (y = 0.88 .. 1.32) ---
  // Main clipped classical topiary globe
  addFacetedCluster(mb, 0, 1.04, 0, 0.32, 0.20, 0.32, 4, 9, 17, 0.16);
  // 4 lush lower foliage tufts spilling around the rim
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i / 4) * Math.PI * 2;
    addFacetedCluster(
      mb,
      Math.cos(a) * 0.24,
      0.95,
      Math.sin(a) * 0.24,
      0.16,
      0.11,
      0.16,
      3,
      7,
      31 + i * 7,
      0.22
    );
  }
  // Upper sculpted topiary finial tuft reaching y = 1.32
  addFacetedCluster(mb, 0, 1.22, 0, 0.16, 0.10, 0.16, 4, 7, 53, 0.14);

  return mb.build();
}

// ============================================================================
// 7. Long Paneled Victorian Cast-Iron Planter Trough (`roof_planter_iron_trough`)
// Bounds: { width: 1.75, height: 1.18, depth: 0.68 }
// ============================================================================

function generateRoofPlanterIronTrough(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Four Stepped / Claw Cast-Iron Feet & Stretcher Frame (y = 0 .. 0.14) ---
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const fx = sx * 0.72;
      const fz = sz * 0.24;
      // Wide claw foot pad resting on y = 0
      mb.addBox(fx - 0.095, 0, fz - 0.075, fx + 0.095, 0.035, fz + 0.075);
      // Tapered stepped ankle & knee
      addFrustumBox(mb, fx, fz, 0.035, 0.125, 0.15, 0.12, 0.11, 0.09, false, true);
      // Diagonal scrolled corner knee bracket
      addStrut(mb, [fx - sx * 0.04, 0.05, fz], [fx - sx * 0.14, 0.13, fz], 0.032, 0.036);
    }
  }
  // Cast-iron bottom apron stretcher rails
  mb.addBox(-0.68, 0.07, -0.22, 0.68, 0.11, -0.18);
  mb.addBox(-0.68, 0.07, 0.18, 0.68, 0.11, 0.22);

  // --- 2. Paneled Victorian Cast-Iron Trough Body (y = 0.12 .. 0.68) ---
  // Molded base skirt
  mb.addBeveledBox(0, 0.145, 0, 1.62, 0.05, 0.58, 0.012);
  // Hollow flared trough body (bottom 1.54x0.52 -> top 1.66x0.60, soil at y=0.58)
  addHollowFlaredTrough(mb, 0, 0, 0.16, 0.63, 1.54, 0.52, 1.66, 0.60, 0.045, 0.58);

  // Bold overhanging Victorian rolled rim cornice (full 1.75 x 0.68)
  mb.addBeveledBox(0, 0.655, 0, 1.75, 0.05, 0.68, 0.014);
  // Recut visual top opening collar (dark recessed soil bed raised slightly above bevel center)
  mb.addBox(-0.78, 0.65, -0.25, 0.78, 0.682, 0.25);

  // 4 corner fluted cast-iron pilaster ribs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addStrut(mb, [sx * 0.77, 0.17, sz * 0.26], [sx * 0.825, 0.63, sz * 0.30], 0.055, 0.055);
    }
  }

  // 3 ornate raised Victorian panels + central rosette medallions on front (+Z) & back (-Z)
  for (const sz of [-1, 1]) {
    for (const px of [-0.48, 0, 0.48]) {
      const pz = sz * 0.285;
      // Panel perimeter frame
      mb.addBox(px - 0.19, 0.22, pz - 0.014, px + 0.19, 0.25, pz + 0.014);
      mb.addBox(px - 0.19, 0.54, pz - 0.014, px + 0.19, 0.57, pz + 0.014);
      mb.addBox(px - 0.19, 0.25, pz - 0.014, px - 0.16, 0.54, pz + 0.014);
      mb.addBox(px + 0.16, 0.25, pz - 0.014, px + 0.19, 0.54, pz + 0.014);
      // Central raised rosette medallion boss
      addOrientedBox(mb, [px, 0.395, pz + sz * 0.012], [1, 0, 0], [0, 1, 0], [0, 0, sz], 0.055, 0.055, 0.016);
    }
  }
  // 1 raised panel + medallion on each short end (±X)
  for (const sx of [-1, 1]) {
    const px = sx * 0.80;
    mb.addBox(px - 0.014, 0.23, -0.17, px + 0.014, 0.56, -0.14);
    mb.addBox(px - 0.014, 0.23, 0.14, px + 0.014, 0.56, 0.17);
    mb.addBox(px - 0.014, 0.23, -0.14, px + 0.014, 0.26, 0.14);
    mb.addBox(px - 0.014, 0.53, -0.14, px + 0.014, 0.56, 0.14);
    addOrientedBox(mb, [px + sx * 0.012, 0.395, 0], [0, 0, 1], [0, 1, 0], [sx, 0, 0], 0.055, 0.055, 0.016);
  }

  // --- 3. Multi-Stem Clipped Boxwood Hedge Geometry (y = 0.62 .. 1.18) ---
  // 5 woody stems emerging from soil bed
  for (const stemX of [-0.62, -0.31, 0, 0.31, 0.62]) {
    mb.addCylinder(stemX, 0, 0.64, 0.82, 0.022, 0.015, 6, false, false);
  }

  // 7 overlapping sculpted faceted clipped boxwood clusters forming a dense rectangular-crowned hedge
  const hedgeClusters: readonly [number, number, number, number, number, number, number][] = [
    [-0.625, 0.93, 0.0, 0.23, 0.21, 0.27, 11],
    [-0.37, 0.945, 0.02, 0.24, 0.215, 0.28, 23],
    [-0.13, 0.94, -0.02, 0.24, 0.22, 0.27, 37],
    [0.12, 0.945, 0.02, 0.24, 0.215, 0.28, 47],
    [0.37, 0.94, -0.01, 0.24, 0.22, 0.27, 59],
    [0.625, 0.93, 0.01, 0.23, 0.21, 0.27, 71],
    [0.0, 0.96, 0.0, 0.22, 0.20, 0.26, 83],
  ];
  for (const [cx, cy, cz, rx, ry, rz, seed] of hedgeClusters) {
    addFacetedCluster(mb, cx, cy, cz, rx, ry, rz, 4, 8, seed, 0.16);
  }

  return mb.build();
}

// ============================================================================
// 8. Wrought-Iron & Copper Window Flowerbox (`win_acc_flowerbox`)
// Bounds: { width: 1.28, height: 0.56, depth: 0.34 }, embed: 0.02, protrusion: 0.32
// Origin (0,0,0) at bottom-center on exterior wall plane (z = 0), facing +Z.
// ============================================================================

function generateWinAccFlowerbox(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Wrought-Iron Wall Mounting Bars & 3 S-Scrolled Console Brackets (y = 0 .. 0.33, z = -0.02 .. 0.30) ---
  // Wall anchor bar embedded slightly into masonry (z = -0.02 .. 0.008)
  mb.addBox(-0.56, 0.155, -0.02, 0.56, 0.185, 0.008);
  mb.addBox(-0.56, 0.29, -0.02, 0.56, 0.315, 0.008);

  // 3 S-scrolled wrought-iron wall brackets (x = -0.46, 0, +0.46)
  for (const bx of [-0.46, 0, 0.46]) {
    // Vertical wall plate down to y = 0
    mb.addBox(bx - 0.018, 0, -0.02, bx + 0.018, 0.32, 0.010);
    // Horizontal cradle support bar under planter
    mb.addBox(bx - 0.014, 0.145, 0.0, bx + 0.014, 0.168, 0.285);
    // Curved S-scroll bracket strut in YZ plane (normal = +X)
    const scrollPts: Vec3[] = [
      [bx, 0.018, 0.012],
      [bx, 0.032, 0.055],
      [bx, 0.075, 0.085],
      [bx, 0.105, 0.145],
      [bx, 0.132, 0.215],
      [bx, 0.155, 0.268],
    ];
    addPlanarSweep(mb, scrollPts, [1, 0, 0], 0.018, 0.020, false);
    // Inner curled scroll ring tucked into bracket throat
    addPlanarRing(mb, [bx, 0.088, 0.058], [0, 0, 1], [0, 1, 0], 0.034, 0.012, 0.014, 6);
  }

  // Wrought-iron front & side retaining cradle rails
  mb.addBox(-0.615, 0.21, 0.268, 0.615, 0.230, 0.290);
  mb.addBox(-0.615, 0.305, 0.278, 0.615, 0.325, 0.300);
  for (const sx of [-1, 1]) {
    const rx = sx * 0.605;
    mb.addBox(rx - 0.012, 0.21, 0.0, rx + 0.012, 0.230, 0.290);
    mb.addBox(rx - 0.012, 0.305, 0.0, rx + 0.012, 0.325, 0.300);
  }
  // 5 decorative front cradle scroll hoops between the two front rails
  for (const sx of [-0.46, -0.23, 0, 0.23, 0.46]) {
    addPlanarRing(mb, [sx, 0.268, 0.286], [1, 0, 0], [0, 1, 0], 0.042, 0.012, 0.014, 6);
  }

  // --- 2. Riveted Copper Window Sill Planter Box (y = 0.165 .. 0.365, z = 0.02 .. 0.275) ---
  addHollowFlaredTrough(mb, 0, 0.145, 0.165, 0.355, 1.08, 0.20, 1.18, 0.25, 0.022, 0.32);
  // Rolled copper top rim
  mb.addBeveledBox(0, 0.360, 0.145, 1.22, 0.022, 0.275, 0.006);
  // 2 vertical lap-seam straps + 10 raised copper rivets on front face
  for (const seamX of [-0.28, 0.28]) {
    addStrut(mb, [seamX, 0.175, 0.246], [seamX, 0.352, 0.270], 0.024, 0.010);
  }
  for (let i = 0; i < 7; i++) {
    const rx = -0.48 + i * 0.16;
    mb.addBox(rx - 0.008, 0.328, 0.266, rx + 0.008, 0.344, 0.278);
  }

  // --- 3. Overflowing Dense Faceted Foliage & Blossom Clusters (y = 0.28 .. 0.56) ---
  // Main overflowing greenery clusters across the copper planter
  const foliage: readonly [number, number, number, number, number, number, number][] = [
    [-0.48, 0.42, 0.15, 0.16, 0.11, 0.14, 13],
    [-0.26, 0.44, 0.14, 0.17, 0.12, 0.14, 29],
    [-0.04, 0.45, 0.16, 0.18, 0.12, 0.15, 41],
    [0.20, 0.44, 0.14, 0.17, 0.12, 0.14, 53],
    [0.46, 0.42, 0.15, 0.17, 0.11, 0.14, 67],
  ];
  for (const [cx, cy, cz, rx, ry, rz, seed] of foliage) {
    addFacetedCluster(mb, cx, cy, cz, rx, ry, rz, 4, 7, seed, 0.22);
  }

  // 3 trailing front foliage drapes spilling gracefully over the copper lip (z up to 0.32)
  const trailers: readonly [number, number, number, number][] = [
    [-0.36, 0.34, 0.265, 79],
    [0.02, 0.33, 0.270, 89],
    [0.36, 0.34, 0.265, 97],
  ];
  for (const [cx, cy, cz, seed] of trailers) {
    addFacetedCluster(mb, cx, cy, cz, 0.095, 0.075, 0.055, 3, 6, seed, 0.20);
  }

  // 4 sculpted faceted blossom rosettes crowning the foliage (reaching y = 0.56)
  for (let i = 0; i < 4; i++) {
    const bx = -0.39 + i * 0.26;
    const bz = i % 2 === 0 ? 0.18 : 0.13;
    const by = i === 1 || i === 2 ? 0.502 : 0.486;
    addFacetedCluster(mb, bx, by, bz, 0.068, 0.044, 0.065, 3, 6, 111 + i * 11, 0.16);
  }

  return mb.build();
}

// ============================================================================
// 9. Retrofitted Window Air-Conditioner Unit (`win_acc_window_ac`)
// Bounds: { width: 0.64, height: 0.42, depth: 0.52 }, embed: 0.14, protrusion: 0.38
// Origin (0,0,0) at bottom-center on exterior wall plane (z = 0), facing +Z.
// ============================================================================

function generateWinAccWindowAc(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Angled Steel Wall Support Brackets (y = 0 .. 0.13, z = -0.02 .. 0.34) ---
  for (const sx of [-1, 1]) {
    const bx = sx * 0.195;
    // Vertical wall flange resting on exterior masonry
    mb.addBox(bx - 0.022, 0, -0.015, bx + 0.022, 0.125, 0.014);
    // Horizontal support shelf arm under AC unit
    mb.addBox(bx - 0.020, 0.105, 0.0, bx + 0.020, 0.128, 0.345);
    // Angled 45-degree steel diagonal brace
    addStrut(mb, [bx, 0.016, 0.012], [bx, 0.112, 0.275], 0.024, 0.022);
    // Rubber anti-vibration foot pad
    mb.addBox(bx - 0.024, 0.125, 0.28, bx + 0.024, 0.136, 0.335);
    // Wall anchor bolt head
    mb.addBox(bx - 0.010, 0.045, 0.014, bx + 0.010, 0.065, 0.026);
  }

  // --- 2. Side Accordion Filler Panels & Sash Lock Track (x = ±0.245 .. ±0.32, y = 0.13 .. 0.42) ---
  // Top window sash lock flange spanning full 0.64 width
  mb.addBox(-0.32, 0.398, -0.025, 0.32, 0.420, 0.022);
  // Bottom sill sealing strip
  mb.addBox(-0.32, 0.125, -0.022, 0.32, 0.145, 0.022);

  for (const sx of [-1, 1]) {
    // Outer jamb frame channel
    const xOuter = sx > 0 ? 0.304 : -0.320;
    mb.addBox(xOuter, 0.135, -0.020, xOuter + 0.016, 0.405, 0.020);
    // 4 crisp accordion pleats per side panel
    for (let p = 0; p < 4; p++) {
      const px = sx * (0.252 + p * 0.015);
      const pz = p % 2 === 0 ? 0.008 : -0.008;
      mb.addBox(px - 0.006, 0.145, pz - 0.009, px + 0.006, 0.398, pz + 0.009);
    }
  }

  // --- 3. Main Sheet-Metal Retrofitted AC Casing (x = ±0.245, y = 0.13 .. 0.405, z = -0.14 .. 0.38) ---
  // Main outer enameled steel cabinet
  mb.addBeveledBox(0, 0.268, 0.112, 0.49, 0.272, 0.495, 0.012);

  // Underside condensate drip tray & rear drain tube
  mb.addBox(-0.235, 0.122, 0.04, 0.235, 0.138, 0.365);
  mb.addCylinder(0.18, 0.35, 0.105, 0.125, 0.010, 0.010, 6, true, false);

  // Interior room-side bezel panel (z = -0.14 .. -0.115) with 2 rotary dial knobs & discharge grille
  mb.addBox(-0.238, 0.138, -0.135, 0.238, 0.398, -0.115);
  mb.addCylinder(0.165, -0.130, 0.21, 0.23, 0.010, 0.010, 6, true, true);
  mb.addCylinder(0.165, -0.130, 0.28, 0.30, 0.010, 0.010, 6, true, true);
  for (let i = 0; i < 4; i++) {
    const gy = 0.305 + i * 0.020;
    mb.addBox(-0.20, gy, -0.140, 0.10, gy + 0.009, -0.132);
  }

  // Side intake louver banks on both -X and +X exterior casing walls (z = 0.08 .. 0.32)
  for (const sx of [-1, 1]) {
    const lx = sx * 0.246;
    for (let i = 0; i < 6; i++) {
      const ly = 0.175 + i * 0.036;
      addTiltedSlat(mb, [lx, ly, 0.205], [0, 0, -sx], [sx, 0, 0], 0.22, 0.022, 0.008, 0.52);
    }
  }

  // Top cooling louver bank (y = 0.405)
  for (let i = 0; i < 4; i++) {
    const lz = 0.11 + i * 0.062;
    mb.addBox(-0.18, 0.400, lz - 0.016, 0.18, 0.412, lz + 0.016);
  }

  // --- 4. Rear Exterior Exhaust Condenser Grille (z = 0.355 .. 0.380) ---
  // Perimeter rear casing flange
  mb.addBox(-0.245, 0.134, 0.355, 0.245, 0.158, 0.380); // bottom frame
  mb.addBox(-0.245, 0.380, 0.355, 0.245, 0.404, 0.380); // top frame
  mb.addBox(-0.245, 0.158, 0.355, -0.220, 0.380, 0.380); // left frame
  mb.addBox(0.220, 0.158, 0.355, 0.245, 0.380, 0.380); // right frame

  // Circular condenser fan shroud ring visible behind the grille bars
  addPlanarRing(mb, [-0.03, 0.268, 0.362], [1, 0, 0], [0, 1, 0], 0.095, 0.016, 0.014, 12);

  // 8 crisp horizontal rear exhaust louver slats + 3 vertical guard rods
  for (let i = 0; i < 8; i++) {
    const gy = 0.172 + i * 0.0275;
    addTiltedSlat(mb, [0, gy, 0.371], [1, 0, 0], [0, 0, 1], 0.435, 0.018, 0.007, 0.48);
  }
  for (const gx of [-0.12, 0, 0.12]) {
    mb.addBox(gx - 0.006, 0.156, 0.366, gx + 0.006, 0.382, 0.378);
  }

  return mb.build();
}

// ============================================================================
// 10. Ornate Wrought-Iron Scrolled Security Grille (`win_acc_security_grille`)
// Bounds: { width: 1.32, height: 1.65, depth: 0.16 }, embed: 0.02, protrusion: 0.14
// Origin (0,0,0) at bottom-center on exterior wall plane (z = 0), facing +Z.
// ============================================================================

function generateWinAccSecurityGrille(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Six Forged Wall-Anchor Mounting Lugs (x = ±0.66, z = -0.02 .. 0.075) ---
  for (const sx of [-1, 1]) {
    const sideX = sx * 0.60;
    const lugOuterX = sx * 0.66;
    for (const ly of [0.06, 0.56, 1.46]) {
      // Side return bar from wall plane out to front grille bar
      mb.addBox(sideX - 0.011, ly - 0.014, 0.0, sideX + 0.011, ly + 0.014, 0.080);
      // Wall mounting ear plate embedded slightly to z = -0.02
      const xMin = sx > 0 ? sideX - 0.010 : lugOuterX;
      const xMax = sx > 0 ? lugOuterX : sideX + 0.010;
      mb.addBox(xMin, ly - 0.026, -0.020, xMax, ly + 0.026, 0.012);
      // Anchor bolt head
      const bx = sx * 0.635;
      mb.addBox(bx - 0.009, ly - 0.009, 0.012, bx + 0.009, ly + 0.009, 0.022);
    }
  }

  // --- 2. Nine Bowed-Belly Vertical Spear Bars (y = 0 .. 1.65, z belly up to 0.14) ---
  // Classic 1900s brownstone "belly cage" curve in YZ plane
  const barXs = [-0.60, -0.45, -0.30, -0.15, 0, 0.15, 0.30, 0.45, 0.60];
  for (const bx of barXs) {
    const barPts: Vec3[] = [
      [bx, 0.005, 0.055],
      [bx, 0.08, 0.088],
      [bx, 0.18, 0.125],
      [bx, 0.28, 0.131], // belly crest (with half-width 0.009 reaches z = 0.140!)
      [bx, 0.42, 0.112],
      [bx, 0.56, 0.075],
      [bx, 1.545, 0.075],
    ];
    addPlanarSweep(mb, barPts, [1, 0, 0], 0.018, 0.018, false);

    // Forged spearhead finial crowning each vertical bar (y = 1.545 .. 1.65)
    addSpearFinial(mb, bx, 1.545, 0.075, 0.022, 0.105);
  }

  // --- 3. Horizontal Forged Cross Straps & Bottom Belly Rail ---
  // Bottom sill strap (z = 0.062)
  mb.addBox(-0.615, 0.046, 0.050, 0.615, 0.074, 0.080);
  // Belly crest tie strap (z = 0.122 .. 0.140)
  mb.addBox(-0.615, 0.266, 0.120, 0.615, 0.294, 0.140);
  // Belly shoulder strap (y = 0.56)
  mb.addBox(-0.615, 0.546, 0.060, 0.615, 0.574, 0.090);
  // Upper frieze bottom & top straps (y = 1.22 & y = 1.46)
  mb.addBox(-0.615, 1.206, 0.060, 0.615, 1.234, 0.090);
  mb.addBox(-0.615, 1.446, 0.060, 0.615, 1.474, 0.090);

  // Side bowed return bars at belly crest (connecting crest back to wall plane)
  for (const sx of [-1, 1]) {
    mb.addBox(sx * 0.60 - 0.010, 0.268, 0.0, sx * 0.60 + 0.010, 0.292, 0.130);
  }

  // --- 4. Decorative Wrought-Iron Scroll Rings ---
  // 8 forged scroll rings filling the upper frieze band (y = 1.22 .. 1.46)
  for (let i = 0; i < 8; i++) {
    const cx = -0.525 + i * 0.15;
    addPlanarRing(mb, [cx, 1.34, 0.075], [1, 0, 0], [0, 1, 0], 0.068, 0.013, 0.014, 8);
  }

  // 4 forged decorative scroll rings across the bowed lower belly band (y = 0.28 .. 0.52)
  for (const cx of [-0.525, -0.225, 0.225, 0.525]) {
    addPlanarRing(mb, [cx, 0.42, 0.112], [1, 0, 0], [0, 1, 0], 0.066, 0.013, 0.014, 8);
  }

  // Central ornate diamond/medallion scroll in the middle of the grille (y = 0.89)
  addPlanarRing(mb, [0, 0.89, 0.075], [1, 0, 0], [0, 1, 0], 0.125, 0.014, 0.015, 8);
  addPlanarRing(mb, [-0.225, 0.89, 0.075], [1, 0, 0], [0, 1, 0], 0.064, 0.012, 0.014, 6);
  addPlanarRing(mb, [0.225, 0.89, 0.075], [1, 0, 0], [0, 1, 0], 0.064, 0.012, 0.014, 6);

  return mb.build();
}

// ============================================================================
// Exported 1900s Rooftop Cupolas, Vents, Planters & Window Accessories Catalog
// ============================================================================

export const HIST_ROOFTOP_B: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'roof_cupola_copper',
      name: 'Ornate Octagonal Beaux-Arts Copper Cupola',
      category: 'rooftop_cupola',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'rooftop', 'ornate'],
      eraRange: [1870, 1935],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'roof_cupola_copper', params: {} },
      bounds: { width: 2.6, height: 4.4, depth: 2.6 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.34, 0.56, 0.48],
      roughness: 0.44,
      metalness: 0.68,
    },
    generate: () => generateRoofCupolaCopper(),
  },
  {
    manifest: {
      id: 'roof_cupola_clock_belvedere',
      name: 'Italianate Edwardian Clock Belvedere Lantern',
      category: 'rooftop_cupola',
      tags: ['historical', '1900s', 'italianate', 'edwardian', 'rooftop'],
      eraRange: [1865, 1935],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'roof_cupola_clock_belvedere', params: {} },
      bounds: { width: 2.4, height: 3.8, depth: 2.4 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.82, 0.79, 0.72],
      roughness: 0.68,
      metalness: 0.08,
    },
    generate: () => generateRoofCupolaClockBelvedere(),
  },
  {
    manifest: {
      id: 'roof_vent_gooseneck',
      name: 'Curved Sheet-Metal Gooseneck Exhaust Duct',
      category: 'rooftop_vent',
      tags: ['historical', '1900s', 'commercial_loft', 'chicago_school', 'rooftop'],
      eraRange: [1880, 1965],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'roof_vent_gooseneck', params: {} },
      bounds: { width: 0.72, height: 1.15, depth: 0.95 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.62, 0.65, 0.67],
      roughness: 0.45,
      metalness: 0.78,
    },
    generate: () => generateRoofVentGooseneck(),
  },
  {
    manifest: {
      id: 'roof_vent_mushroom',
      name: 'Spun-Metal Commercial Mushroom Exhaust Hood',
      category: 'rooftop_vent',
      tags: ['historical', '1900s', 'art_deco', 'chicago_school', 'rooftop'],
      eraRange: [1890, 1975],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'roof_vent_mushroom', params: {} },
      bounds: { width: 0.85, height: 0.72, depth: 0.85 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.68, 0.70, 0.72],
      roughness: 0.36,
      metalness: 0.82,
    },
    generate: () => generateRoofVentMushroom(),
  },
  {
    manifest: {
      id: 'roof_vent_louver_box',
      name: 'Square Louvered Gravity Roof Ventilator',
      category: 'rooftop_vent',
      tags: ['historical', '1900s', 'cast_iron', 'edwardian', 'rooftop'],
      eraRange: [1875, 1955],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'roof_vent_louver_box', params: {} },
      bounds: { width: 0.95, height: 0.92, depth: 0.95 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.42, 0.45, 0.47],
      roughness: 0.52,
      metalness: 0.70,
    },
    generate: () => generateRoofVentLouverBox(),
  },
  {
    manifest: {
      id: 'roof_planter_terracotta_urn',
      name: 'Classical Fluted Terracotta Terrace Urn with Topiary',
      category: 'rooftop_planter',
      tags: ['historical', '1900s', 'beaux_arts', 'second_empire', 'italianate', 'deck'],
      eraRange: [1865, 1945],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: { type: 'procedural', generatorId: 'roof_planter_terracotta_urn', params: {} },
      bounds: { width: 0.88, height: 1.32, depth: 0.88 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.76, 0.54, 0.42],
      roughness: 0.80,
      metalness: 0.02,
    },
    generate: () => generateRoofPlanterTerracottaUrn(),
  },
  {
    manifest: {
      id: 'roof_planter_iron_trough',
      name: 'Victorian Cast-Iron Terrace Planter Trough with Boxwood',
      category: 'rooftop_planter',
      tags: ['historical', '1900s', 'edwardian', 'brownstone', 'cast_iron', 'deck'],
      eraRange: [1870, 1945],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: { type: 'procedural', generatorId: 'roof_planter_iron_trough', params: {} },
      bounds: { width: 1.75, height: 1.18, depth: 0.68 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.20, 0.24, 0.22],
      roughness: 0.56,
      metalness: 0.62,
    },
    generate: () => generateRoofPlanterIronTrough(),
  },
  {
    manifest: {
      id: 'win_acc_flowerbox',
      name: 'Scrolled Wrought-Iron & Copper Window Flowerbox',
      category: 'window_accessory',
      tags: ['historical', '1900s', 'beaux_arts', 'edwardian', 'brownstone', 'residential'],
      eraRange: [1870, 1950],
      buildingTypes: ['residential', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'win_acc_flowerbox', params: {} },
      bounds: { width: 1.28, height: 0.56, depth: 0.34 },
      embedDepth: 0.02,
      protrusionDepth: 0.32,
      sockets: [],
      defaultColor: [0.46, 0.34, 0.26],
      roughness: 0.48,
      metalness: 0.66,
    },
    generate: () => generateWinAccFlowerbox(),
  },
  {
    manifest: {
      id: 'win_acc_window_ac',
      name: 'Retrofitted Window Air-Conditioner on Steel Brackets',
      category: 'window_accessory',
      tags: ['historical', '1900s', 'commercial_loft', 'chicago_school', 'edwardian', 'retrofitted'],
      eraRange: [1880, 1990],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'win_acc_window_ac', params: {} },
      bounds: { width: 0.64, height: 0.42, depth: 0.52 },
      embedDepth: 0.14,
      protrusionDepth: 0.38,
      sockets: [],
      defaultColor: [0.72, 0.71, 0.67],
      roughness: 0.55,
      metalness: 0.42,
    },
    generate: () => generateWinAccWindowAc(),
  },
  {
    manifest: {
      id: 'win_acc_security_grille',
      name: 'Ornate Wrought-Iron Scrolled Window Security Grille',
      category: 'window_accessory',
      tags: ['historical', '1900s', 'cast_iron', 'brownstone', 'romanesque', 'ground_floor'],
      eraRange: [1865, 1950],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: { type: 'procedural', generatorId: 'win_acc_security_grille', params: {} },
      bounds: { width: 1.32, height: 1.65, depth: 0.16 },
      embedDepth: 0.02,
      protrusionDepth: 0.14,
      sockets: [],
      defaultColor: [0.16, 0.17, 0.18],
      roughness: 0.48,
      metalness: 0.80,
    },
    generate: () => generateWinAccSecurityGrille(),
  },
];
