import { MeshBuilder, type CatalogAssetManifest, type RawMeshData, type Vec2, type Vec3 } from '@web-architect/core';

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
  segments = 12,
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
  segments = 14,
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

/** Emit a horizontal torus ring in the XZ plane centered at `(cx, cy, cz)`. */
function addTorusRing(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  majorR: number,
  minorR: number,
  majorSegs = 24,
  minorSegs = 8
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

/** Emit a watertight vertical hollow cylinder / shroud centered at `(cx, cz)` from `y0` to `y1`. */
function addHollowCylinder(
  mb: MeshBuilder,
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  outerR: number,
  innerR: number,
  segments = 24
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

    // Outer wall (normal outward)
    mb.addQuad(ob0, ob1, ot1, ot0);
    // Inner wall (normal inward)
    mb.addQuad(ib1, ib0, it0, it1);
    // Top annulus (+Y)
    mb.addQuad(ot0, ot1, it1, it0);
    // Bottom annulus (-Y)
    mb.addQuad(ob1, ob0, ib0, ib1);
  }
}

/** Deterministic small-amplitude hash for organic faceted foliage clusters. */
function hashNoise(seed: number, i: number, j: number): number {
  const x = Math.sin(seed * 127.1 + i * 311.7 + j * 74.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Emit a watertight faceted geometric bush/shrub cluster with organic perturbation. */
function addFacetedCluster(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  latSegs = 5,
  lonSegs = 9,
  seed = 1
): void {
  const rings: Vec3[][] = [];
  for (let lat = 1; lat < latSegs; lat++) {
    const phi = (lat / latSegs) * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const ring: Vec3[] = [];
    for (let lon = 0; lon < lonSegs; lon++) {
      const theta = (lon / lonSegs) * Math.PI * 2 + (lat % 2 === 1 ? Math.PI / lonSegs : 0);
      const jitter = 0.84 + hashNoise(seed, lat, lon) * 0.32;
      const yBias = cosP < 0 ? 0.92 : 1.04;
      ring.push([
        cx + Math.cos(theta) * sinP * rx * jitter,
        cy - cosP * ry * (0.9 + hashNoise(seed + 13, lat, lon) * 0.2) * yBias,
        cz + Math.sin(theta) * sinP * rz * jitter,
      ]);
    }
    rings.push(ring);
  }

  const southPole: Vec3 = [cx, cy - ry * 0.85, cz];
  const northPole: Vec3 = [cx, cy + ry * (0.95 + hashNoise(seed, 99, 1) * 0.14), cz];

  // Bottom fan (south pole -> ring 0)
  const firstRing = rings[0];
  for (let i = 0; i < lonSegs; i++) {
    const next = (i + 1) % lonSegs;
    mb.addFlatTri(southPole, firstRing[i], firstRing[next]);
  }

  // Mid quad bands
  for (let r = 0; r < rings.length - 1; r++) {
    const lower = rings[r];
    const upper = rings[r + 1];
    for (let i = 0; i < lonSegs; i++) {
      const next = (i + 1) % lonSegs;
      mb.addQuad(lower[next], lower[i], upper[i], upper[next]);
    }
  }

  // Top fan (last ring -> north pole)
  const lastRing = rings[rings.length - 1];
  for (let i = 0; i < lonSegs; i++) {
    const next = (i + 1) % lonSegs;
    mb.addFlatTri(lastRing[next], lastRing[i], northPole);
  }
}

// ============================================================================
// 1. NYC Rooftop Wooden Water Tower (`roof_water_tower`)
// Bounds: { width: 2.8, height: 5.4, depth: 2.8 }
// ============================================================================

function generateRoofWaterTower(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. 4-Leg Braced Steel Trestle Frame (y = 0 .. 2.02) ---
  const legBot = 0.88;
  const legTop = 0.74;
  const trestleH = 2.02;
  const midY = 1.02;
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
    // Base anchor plate + 4 bolts
    mb.addBeveledBox(sx * legBot, 0.022, sz * legBot, 0.28, 0.044, 0.28, 0.008);
    for (const bx of [-0.09, 0.09]) {
      for (const bz of [-0.09, 0.09]) {
        mb.addCylinder(sx * legBot + bx, sz * legBot + bz, 0.044, 0.068, 0.015, 0.015, 6);
      }
    }
    // Battered steel corner leg
    addStrut(mb, legPos(sx, sz, 0.04), legPos(sx, sz, trestleH), 0.11, 0.11);
    // Corner flange gusset collars at mid-tier & top
    const mp = legPos(sx, sz, midY);
    mb.addBeveledBox(mp[0], mp[1], mp[2], 0.16, 0.14, 0.16, 0.01);
  }

  // Horizontal steel cross beams & X-bracing diagonal struts on all 4 trestle faces
  for (let i = 0; i < 4; i++) {
    const [sx0, sz0] = signs[i];
    const [sx1, sz1] = signs[(i + 1) % 4];

    // Mid & top horizontal girders
    addStrut(mb, legPos(sx0, sz0, midY), legPos(sx1, sz1, midY), 0.075, 0.09);
    addStrut(mb, legPos(sx0, sz0, trestleH - 0.05), legPos(sx1, sz1, trestleH - 0.05), 0.09, 0.12);

    // Lower bay X-braces
    addStrut(mb, legPos(sx0, sz0, 0.08), legPos(sx1, sz1, midY - 0.04), 0.045, 0.045);
    addStrut(mb, legPos(sx1, sz1, 0.08), legPos(sx0, sz0, midY - 0.04), 0.045, 0.045);

    // Upper bay X-braces
    addStrut(mb, legPos(sx0, sz0, midY + 0.04), legPos(sx1, sz1, trestleH - 0.08), 0.045, 0.045);
    addStrut(mb, legPos(sx1, sz1, midY + 0.04), legPos(sx0, sz0, trestleH - 0.08), 0.045, 0.045);
  }

  // --- 2. Timber Dunnage Platform (y = 2.00 .. 2.28) ---
  // 2 primary steel I-beams running along X
  for (const gz of [-legTop, legTop]) {
    mb.addBeveledBox(0, 2.02, gz, 2.18, 0.025, 0.14, 0.005); // bottom flange
    mb.addBox(-1.08, 2.03, gz - 0.02, 1.08, 2.13, gz + 0.02); // web
    mb.addBeveledBox(0, 2.14, gz, 2.18, 0.025, 0.14, 0.005); // top flange
  }

  // 7 transverse timber dunnage joists running along Z
  for (let i = 0; i < 7; i++) {
    const jx = -0.9 + i * 0.3;
    const span = Math.sqrt(Math.max(0.4, 1.16 * 1.16 - jx * jx)) * 2.0;
    mb.addBeveledBox(jx, 2.19, 0, 0.085, 0.085, Math.min(2.26, span), 0.008);
  }

  // Circular timber platform deck & chime rim
  mb.addCylinder(0, 0, 2.23, 2.285, 1.13, 1.13, 24);

  // --- 3. Cylindrical Stave Tank (y = 2.28 .. 4.46) ---
  const tankY0 = 2.28;
  const tankY1 = 4.46;
  const tankH = tankY1 - tankY0;
  const tankMidY = (tankY0 + tankY1) * 0.5;

  // Watertight inner drum core
  mb.addCylinder(0, 0, tankY0, tankY1, 1.0, 0.99, 24);

  // 20 individual vertical cedar plank stave ribs around circumference
  const staveCount = 20;
  const staveRadius = 1.032;
  const staveW = (2 * Math.PI * staveRadius) / staveCount - 0.022;
  for (let i = 0; i < staveCount; i++) {
    const a = (i / staveCount) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const axisZ: Vec3 = [ca, 0, sa]; // outward radial
    const axisY: Vec3 = [0, 1, 0];
    const axisX: Vec3 = [-sa, 0, ca]; // tangential (axisX x axisY = [-sa,0,ca] x [0,1,0] = [-ca,0,-sa] -> flip)
    const rightX: Vec3 = [sa, 0, -ca]; // check: [sa,0,-ca] x [0,1,0] = [ca,0,sa] = axisZ!
    addOrientedBox(
      mb,
      [ca * staveRadius, tankMidY, sa * staveRadius],
      rightX,
      axisY,
      axisZ,
      staveW * 0.5,
      tankH * 0.5,
      0.032
    );
  }

  // 7 tensioned wrought-iron hoops (hydrostatically closer near bottom) + cast lug blocks
  const hoopYs = [2.37, 2.53, 2.73, 2.97, 3.27, 3.65, 4.16];
  for (let h = 0; h < hoopYs.length; h++) {
    const hy = hoopYs[h];
    addTorusRing(mb, 0, hy, 0, 1.078, 0.018, 28, 6);
    // Cast-iron turnbuckle lug block & tension rod ears (staggered around circumference)
    const lugAngle = 0.45 + h * 0.72;
    const lc = Math.cos(lugAngle);
    const ls = Math.sin(lugAngle);
    const axisZ: Vec3 = [lc, 0, ls];
    const axisX: Vec3 = [ls, 0, -lc];
    addOrientedBox(mb, [lc * 1.11, hy, ls * 1.11], axisX, [0, 1, 0], axisZ, 0.065, 0.032, 0.036);
    addOrientedBox(mb, [lc * 1.11, hy, ls * 1.11], axisX, [0, 1, 0], axisZ, 0.11, 0.014, 0.016);
  }

  // --- 4. Conical Roof with Overhanging Eaves & Turned Finial (y = 4.42 .. 5.40) ---
  // Eave rafter tails under overhang
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(mb, [ca * 0.98, 4.41, sa * 0.98], [ca * 1.32, 4.43, sa * 1.32], 0.048, 0.055);
  }
  // Overhanging circular eave collar
  mb.addCylinder(0, 0, 4.43, 4.49, 1.35, 1.36, 24);
  // Conical pitched roof
  mb.addCylinder(0, 0, 4.49, 5.14, 1.36, 0.08, 24);
  // 10 subtle standing-seam ridge ribs up the conical roof
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addStrut(mb, [ca * 1.34, 4.5, sa * 1.34], [ca * 0.08, 5.13, sa * 0.08], 0.024, 0.028);
  }
  // Turned copper roof finial reaching y = 5.40
  mb.addLathe(
    0,
    0,
    [
      [0.11, 5.13],
      [0.09, 5.16],
      [0.045, 5.19],
      [0.075, 5.235],
      [0.04, 5.28],
      [0.022, 5.33],
      [0.0, 5.4],
    ],
    14,
    true
  );

  // --- 5. Central Insulated Riser Pipe (y = 0 .. 2.28) ---
  mb.addCylinder(0, 0, 0, 0.06, 0.22, 0.2, 16);
  mb.addCylinder(0, 0, 0.06, 2.24, 0.16, 0.16, 16);
  for (const cy of [0.55, 1.1, 1.65, 2.15]) {
    mb.addCylinder(0, 0, cy - 0.025, cy + 0.025, 0.185, 0.185, 16);
  }

  // --- 6. Vertical Steel Access Ladder (+Z side, y = 0 .. 4.58) ---
  const ladZ = 1.22;
  const ladHalfW = 0.19;
  // Twin vertical rails
  mb.addCylinder(-ladHalfW, ladZ, 0, 4.58, 0.02, 0.02, 8);
  mb.addCylinder(ladHalfW, ladZ, 0, 4.58, 0.02, 0.02, 8);
  // Standoff mounting brackets anchoring ladder to trestle and tank
  for (const by of [1.02, 2.02, 3.1, 4.25]) {
    const innerZ = by < 2.1 ? legPos(0, 1, by)[2] : 1.04;
    addStrut(mb, [-ladHalfW, by, innerZ], [-ladHalfW, by, ladZ], 0.03, 0.035);
    addStrut(mb, [ladHalfW, by, innerZ], [ladHalfW, by, ladZ], 0.03, 0.035);
  }
  // 15 horizontal cylindrical rungs
  for (let r = 0; r < 15; r++) {
    const ry = 0.26 + r * 0.295;
    addTube(mb, [-ladHalfW, ry, ladZ], [ladHalfW, ry, ladZ], 0.013, 0.013, 8);
  }

  return mb.build();
}

// ============================================================================
// 2. Commercial Rooftop HVAC Chiller (`roof_hvac_chiller`)
// Bounds: { width: 2.6, height: 1.55, depth: 1.5 }
// ============================================================================

function generateRoofHvacChiller(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Steel I-Beam Skid Rails & Vibration Isolators (y = 0 .. 0.15) ---
  for (const px of [-1.14, 1.14]) {
    for (const pz of [-0.58, 0.58]) {
      mb.addBeveledBox(px, 0.018, pz, 0.16, 0.036, 0.16, 0.005);
    }
  }
  for (const rz of [-0.58, 0.58]) {
    mb.addBeveledBox(0, 0.045, rz, 2.54, 0.022, 0.13, 0.004); // bottom flange
    mb.addBox(-1.26, 0.055, rz - 0.018, 1.26, 0.13, rz + 0.018); // web
    mb.addBeveledBox(0, 0.14, rz, 2.54, 0.022, 0.13, 0.004); // top flange
  }
  for (const cx of [-1.06, -0.35, 0.35, 1.06]) {
    mb.addBeveledBox(cx, 0.095, 0, 0.075, 0.085, 1.08, 0.008);
  }

  // --- 2. Main Sheet-Metal Cabinet & Louvered Coil Grilles (y = 0.15 .. 1.24) ---
  // Inner recessed dark condenser coil core
  mb.addBox(-1.08, 0.17, -0.57, 0.84, 1.2, 0.57);

  // Structural corner & mid upright frame posts
  for (const px of [-1.09, -0.12, 0.83]) {
    for (const pz of [-0.63, 0.63]) {
      mb.addBeveledBox(px, 0.695, pz, 0.085, 1.08, 0.09, 0.01);
    }
  }
  // Bottom & top perimeter rails of chiller body
  mb.addBeveledBox(-0.13, 0.21, 0, 2.02, 0.11, 1.36, 0.012);
  mb.addBeveledBox(-0.13, 1.205, 0, 2.04, 0.075, 1.38, 0.012);

  // Louvered intake coil grilles on both long sides (+Z and -Z), 2 bays per side
  const bayCentersX = [-0.605, 0.355];
  const slatCount = 11;
  const slatTilt = (32 * Math.PI) / 180;
  const ct = Math.cos(slatTilt);
  const st = Math.sin(slatTilt);

  for (const side of [-1, 1]) {
    const faceZ = side * 0.64;
    for (const bx of bayCentersX) {
      // Top, bottom, and center vertical divider mullions for coil bay
      mb.addBox(bx - 0.014, 0.27, faceZ - 0.025, bx + 0.014, 1.15, faceZ + 0.025);
      // 11 angled louver fins per bay
      for (let s = 0; s < slatCount; s++) {
        const sy = 0.31 + s * 0.077;
        // Outward tilted fin (rain-shedding downward on exterior face)
        const axisX: Vec3 = [1, 0, 0];
        const axisY: Vec3 = [0, ct, side * st];
        const axisZ: Vec3 = [0, -side * st, ct];
        addOrientedBox(mb, [bx, sy, faceZ], axisX, axisY, axisZ, 0.43, 0.032, 0.008);
      }
    }
  }

  // --- 3. Twin Top Cylindrical Fan Shrouds + 6-Blade Axial Fans + Guard Rings (y = 1.24 .. 1.55) ---
  for (const fx of [-0.6, 0.36]) {
    // Cylindrical fan shroud wall
    addHollowCylinder(mb, fx, 0, 1.24, 1.52, 0.44, 0.395, 24);
    // Flared top shroud lip ring
    addHollowCylinder(mb, fx, 0, 1.5, 1.54, 0.46, 0.4, 24);

    // Central motor housing & hub
    mb.addCylinder(fx, 0, 1.22, 1.43, 0.105, 0.095, 14);
    mb.addCylinder(fx, 0, 1.43, 1.46, 0.06, 0.04, 12);

    // 3 motor mount tripod struts inside shroud
    for (let m = 0; m < 3; m++) {
      const ma = (m / 3) * Math.PI * 2 + 0.3;
      addStrut(
        mb,
        [fx + Math.cos(ma) * 0.09, 1.28, Math.sin(ma) * 0.09],
        [fx + Math.cos(ma) * 0.4, 1.31, Math.sin(ma) * 0.4],
        0.024,
        0.024
      );
    }

    // 6 angled axial fan blades
    const pitch = (28 * Math.PI) / 180;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    for (let b = 0; b < 6; b++) {
      const ba = (b / 6) * Math.PI * 2;
      const ca = Math.cos(ba);
      const sa = Math.sin(ba);
      // Radial axis = [ca, 0, sa], tangent = [-sa, 0, ca], up = [0, 1, 0]
      const rad: Vec3 = [ca, 0, sa];
      const tan: Vec3 = [-sa, 0, ca];
      // Pitch blade around radial axis
      const bladeChord: Vec3 = [tan[0] * cp, sp, tan[2] * cp];
      const bladeNorm: Vec3 = [-tan[0] * sp, cp, -tan[2] * sp];
      // Right-handed frame check: rad x bladeChord = bladeNorm?
      // rad x tan = [ca,0,sa] x [-sa,0,ca] = [0, -1, 0]; so use (-rad) or swap order
      const axisX = rad;
      const axisZ = bladeChord;
      const axisY = normalize3(cross3(axisZ, axisX)); // ensure axisX x axisY = axisZ
      void bladeNorm;
      addOrientedBox(
        mb,
        [fx + ca * 0.235, 1.38, sa * 0.235],
        axisX,
        axisY,
        axisZ,
        0.145,
        0.007,
        0.068
      );
    }

    // Concentric wire safety guard rings & crossbars at y = 1.538
    for (const gr of [0.15, 0.27, 0.39]) {
      addTorusRing(mb, fx, 1.538, 0, gr, 0.0085, 24, 6);
    }
    for (let w = 0; w < 4; w++) {
      const wa = (w / 4) * Math.PI;
      const c = Math.cos(wa);
      const s = Math.sin(wa);
      addTube(mb, [fx - c * 0.42, 1.54, -s * 0.42], [fx + c * 0.42, 1.54, s * 0.42], 0.008, 0.008, 6);
    }
  }

  // --- 4. Bolted Electrical Control Cabinet (+X end, x = 0.85 .. 1.25) ---
  mb.addBeveledBox(1.04, 0.69, 0, 0.36, 1.0, 1.18, 0.014);
  // Recessed hinged access panel door on +X face
  mb.addBeveledBox(1.225, 0.71, 0, 0.025, 0.84, 0.98, 0.008);
  // Hinges
  for (const hy of [0.46, 0.96]) {
    mb.addCylinder(1.24, -0.49, hy - 0.04, hy + 0.04, 0.016, 0.016, 8);
  }
  // Rotary disconnect switch handle + gauge bezel + bolt heads
  mb.addBeveledBox(1.25, 0.86, 0.28, 0.035, 0.14, 0.1, 0.006);
  mb.addBeveledBox(1.275, 0.89, 0.28, 0.028, 0.022, 0.085, 0.004);
  addTube(mb, [1.23, 0.86, -0.22], [1.265, 0.86, -0.22], 0.055, 0.05, 12);
  for (const bz of [-0.43, 0.43]) {
    for (const by of [0.34, 0.71, 1.06]) {
      mb.addBeveledBox(1.242, by, bz, 0.016, 0.022, 0.022, 0.003);
    }
  }

  // --- 5. Side Refrigerant Manifold Pipes with Valve Collars (-X end, x = -1.29 .. -1.10) ---
  // Horizontal refrigerant receiver drum
  addTube(mb, [-1.2, 0.34, -0.46], [-1.2, 0.34, 0.46], 0.105, 0.105, 14);
  // Twin vertical manifold risers with flange collars & shutoff valves
  for (const pz of [-0.28, 0.28]) {
    addTube(mb, [-1.2, 0.36, pz], [-1.2, 1.06, pz], 0.034, 0.034, 10);
    addTube(mb, [-1.2, 1.06, pz], [-1.08, 1.06, pz], 0.034, 0.034, 10);
    // Bolted pipe flange collars
    for (const cy of [0.56, 0.86]) {
      mb.addCylinder(-1.2, pz, cy - 0.02, cy + 0.02, 0.055, 0.055, 10);
    }
    // Side valve stem & miniature wheel
    addTube(mb, [-1.2, 0.71, pz], [-1.275, 0.71, pz], 0.014, 0.014, 8);
    addTube(mb, [-1.275, 0.71, pz], [-1.29, 0.71, pz], 0.048, 0.048, 10);
  }
  // Cross-connecting balance header pipe
  addTube(mb, [-1.2, 0.92, -0.28], [-1.2, 0.92, 0.28], 0.024, 0.024, 8);

  return mb.build();
}

// ============================================================================
// 3. Architectural Rooftop Deck Pergola (`roof_pergola_mod`)
// Bounds: { width: 4.2, height: 2.75, depth: 3.2 }
// ============================================================================

function generateRoofPergolaMod(): RawMeshData {
  const mb = new MeshBuilder();

  const postX = 1.72;
  const postZ = 1.24;
  const postH = 2.48;
  const postW = 0.17;

  // --- 1. 4 Beveled Structural Posts on Steel Base Plates + Knee Braces ---
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * postX;
      const pz = sz * postZ;

      // Steel anchor base plate (y = 0 .. 0.026) + 4 corner anchor bolts
      mb.addBeveledBox(px, 0.013, pz, 0.29, 0.026, 0.29, 0.005);
      for (const bx of [-0.105, 0.105]) {
        for (const bz of [-0.105, 0.105]) {
          mb.addCylinder(px + bx, pz + bz, 0.026, 0.052, 0.014, 0.014, 6);
        }
      }
      // Steel U-saddle shoe collars
      mb.addBeveledBox(px, 0.085, pz, 0.195, 0.12, 0.195, 0.008);

      // Main beveled vertical structural post
      mb.addBeveledBox(px, 0.03 + (postH - 0.03) * 0.5, pz, postW, postH - 0.03, postW, 0.014);

      // Decorative upper post necking collar
      mb.addBeveledBox(px, 2.27, pz, 0.21, 0.05, 0.21, 0.008);

      // Architectural 45° diagonal knee braces along X and Z
      addStrut(mb, [px, 1.98, pz], [px - sx * 0.42, 2.4, pz], 0.075, 0.095);
      addStrut(mb, [px, 1.98, pz], [px, 2.4, pz - sz * 0.42], 0.095, 0.075);
    }
  }

  // --- 2. Double Perimeter Fascia Beams (y = 2.36 .. 2.58) ---
  // Double longitudinal ledger beams sandwiching front and back post rows along X
  for (const sz of [-1, 1]) {
    const zBase = sz * postZ;
    for (const off of [-0.115, 0.115]) {
      mb.addBeveledBox(0, 2.47, zBase + off, 4.16, 0.2, 0.058, 0.012);
    }
    // End spacer blocking & steel tie plates at posts
    for (const sx of [-1, 1]) {
      mb.addBeveledBox(sx * 2.02, 2.47, zBase, 0.07, 0.17, 0.18, 0.008);
      mb.addBeveledBox(sx * postX, 2.47, zBase + sz * 0.15, 0.22, 0.15, 0.016, 0.004);
    }
  }

  // Side cross-tie fascia beams running along Z on ±X sides
  for (const sx of [-1, 1]) {
    const xBase = sx * postX;
    for (const off of [-0.11, 0.11]) {
      mb.addBeveledBox(xBase + off, 2.45, 0, 0.052, 0.16, 3.04, 0.01);
    }
  }

  // --- 3. 16 Overhead Slatted Shade Rafters with Beveled Ends (y = 2.56 .. 2.71) ---
  const rafterCount = 16;
  const xStart = -1.96;
  const xEnd = 1.96;
  const rafterY0 = 2.56;
  const rafterY1 = 2.705;
  const halfLen = 1.59;
  const bevelCut = 0.12;
  const halfW = 0.026;

  for (let i = 0; i < rafterCount; i++) {
    const rx = xStart + (i / (rafterCount - 1)) * (xEnd - xStart);
    // Main central span of rafter (beveled box)
    const bodyLen = (halfLen - bevelCut) * 2;
    mb.addBeveledBox(rx, (rafterY0 + rafterY1) * 0.5, 0, halfW * 2, rafterY1 - rafterY0, bodyLen, 0.007);

    // Architectural miter-beveled sloped tail ends on both +Z and -Z
    for (const sz of [-1, 1]) {
      const zInner = sz * (halfLen - bevelCut);
      const zOuter = sz * halfLen;
      const yTailBot = rafterY0 + 0.065;
      const xL = rx - halfW;
      const xR = rx + halfW;

      if (sz > 0) {
        // +Z tail wedge
        mb.addQuad([xL, rafterY1, zOuter], [xR, rafterY1, zOuter], [xR, rafterY1, zInner], [xL, rafterY1, zInner]); // top
        mb.addQuad([xL, yTailBot, zOuter], [xR, yTailBot, zOuter], [xR, rafterY1, zOuter], [xL, rafterY1, zOuter]); // end nose
        mb.addQuad([xL, rafterY0, zInner], [xR, rafterY0, zInner], [xR, yTailBot, zOuter], [xL, yTailBot, zOuter]); // sloped underside
        mb.addQuad([xR, rafterY0, zInner], [xR, yTailBot, zOuter], [xR, rafterY1, zOuter], [xR, rafterY1, zInner]); // +X cheek
        mb.addQuad([xL, yTailBot, zOuter], [xL, rafterY0, zInner], [xL, rafterY1, zInner], [xL, rafterY1, zOuter]); // -X cheek
      } else {
        // -Z tail wedge
        mb.addQuad([xL, rafterY1, zInner], [xR, rafterY1, zInner], [xR, rafterY1, zOuter], [xL, rafterY1, zOuter]); // top
        mb.addQuad([xR, yTailBot, zOuter], [xL, yTailBot, zOuter], [xL, rafterY1, zOuter], [xR, rafterY1, zOuter]); // end nose
        mb.addQuad([xR, rafterY0, zInner], [xL, rafterY0, zInner], [xL, yTailBot, zOuter], [xR, yTailBot, zOuter]); // sloped underside
        mb.addQuad([xR, yTailBot, zOuter], [xR, rafterY0, zInner], [xR, rafterY1, zInner], [xR, rafterY1, zOuter]); // +X cheek
        mb.addQuad([xL, rafterY0, zInner], [xL, yTailBot, zOuter], [xL, rafterY1, zOuter], [xL, rafterY1, zInner]); // -X cheek
      }
    }
  }

  // 3 longitudinal shade purlin battens crowning the rafters (y = 2.705 .. 2.748)
  for (const pz of [-1.18, 0, 1.18]) {
    mb.addBeveledBox(0, 2.726, pz, 4.12, 0.044, 0.044, 0.008);
  }

  return mb.build();
}

// ============================================================================
// 4. Architectural Concrete Rooftop Planter (`roof_planter_box`)
// Bounds: { width: 1.5, height: 1.15, depth: 0.72 }
// ============================================================================

function generateRoofPlanterBox(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Recessed Shadow-Gap Plinth Base (y = 0 .. 0.08) ---
  mb.addBeveledBox(0, 0.04, 0, 1.32, 0.08, 0.54, 0.008);

  // --- 2. Concrete Planter Walls with Architectural Reveal Bands (y = 0.08 .. 0.58) ---
  // Bottom floor slab of trough
  mb.addBox(-0.68, 0.08, -0.29, 0.68, 0.16, 0.29);

  // 4 thick planter walls forming an open interior cavity
  const wallY = 0.33;
  const wallH = 0.5;
  // Front (+Z) & Back (-Z) walls
  mb.addBeveledBox(0, wallY, 0.285, 1.44, wallH, 0.085, 0.01);
  mb.addBeveledBox(0, wallY, -0.285, 1.44, wallH, 0.085, 0.01);
  // Left (-X) & Right (+X) walls
  mb.addBeveledBox(-0.675, wallY, 0, 0.09, wallH, 0.655, 0.01);
  mb.addBeveledBox(0.675, wallY, 0, 0.09, wallH, 0.655, 0.01);

  // Horizontal decorative architectural band ribs around outer concrete faces
  for (const bandY of [0.22, 0.44]) {
    mb.addBeveledBox(0, bandY, 0.33, 1.455, 0.028, 0.018, 0.005);
    mb.addBeveledBox(0, bandY, -0.33, 1.455, 0.028, 0.018, 0.005);
    mb.addBeveledBox(-0.722, bandY, 0, 0.018, 0.028, 0.665, 0.005);
    mb.addBeveledBox(0.722, bandY, 0, 0.018, 0.028, 0.665, 0.005);
  }

  // --- 3. Overhanging Beveled Coping Lip (y = 0.57 .. 0.64) ---
  mb.addBeveledBox(0, 0.605, 0.3, 1.5, 0.07, 0.12, 0.014);
  mb.addBeveledBox(0, 0.605, -0.3, 1.5, 0.07, 0.12, 0.014);
  mb.addBeveledBox(-0.69, 0.605, 0, 0.12, 0.07, 0.72, 0.014);
  mb.addBeveledBox(0.69, 0.605, 0, 0.12, 0.07, 0.72, 0.014);

  // --- 4. Mounded Soil Bed (y = 0.48 .. 0.56) ---
  mb.addBeveledBox(0, 0.515, 0, 1.24, 0.08, 0.47, 0.02);

  // --- 5. Multi-Tiered Faceted Geometric Boxwood / Ornamental Shrub Clusters (y = 0.54 .. 1.14) ---
  // Woody branch stems beneath foliage
  addTube(mb, [0, 0.52, 0], [0.02, 0.82, -0.01], 0.032, 0.02, 8);
  addTube(mb, [-0.38, 0.52, 0.02], [-0.42, 0.76, -0.02], 0.026, 0.016, 8);
  addTube(mb, [0.38, 0.52, -0.02], [0.43, 0.75, 0.03], 0.026, 0.016, 8);

  // Central hero boxwood crown + upper tier (reaches y ~ 1.14)
  addFacetedCluster(mb, 0.0, 0.82, 0.0, 0.34, 0.28, 0.25, 5, 10, 11);
  addFacetedCluster(mb, 0.04, 0.99, -0.02, 0.22, 0.15, 0.18, 4, 8, 23);

  // Flanking mid-tier sculpted shrub masses
  addFacetedCluster(mb, -0.41, 0.76, 0.02, 0.27, 0.22, 0.22, 5, 9, 37);
  addFacetedCluster(mb, 0.42, 0.75, -0.02, 0.26, 0.21, 0.22, 5, 9, 53);

  // Lower overlapping ornamental greenery tufts & rim accents
  const tufts: readonly [number, number, number, number, number, number, number][] = [
    [-0.56, 0.67, -0.09, 0.15, 0.12, 0.14, 71],
    [-0.22, 0.69, 0.14, 0.17, 0.14, 0.14, 83],
    [-0.21, 0.71, -0.13, 0.16, 0.14, 0.13, 97],
    [0.21, 0.7, 0.13, 0.17, 0.14, 0.14, 109],
    [0.23, 0.69, -0.14, 0.16, 0.13, 0.13, 127],
    [0.57, 0.66, 0.08, 0.14, 0.12, 0.14, 139],
    [0.0, 0.68, 0.16, 0.16, 0.12, 0.13, 151],
    [-0.03, 0.68, -0.16, 0.16, 0.13, 0.13, 163],
  ];
  for (const [tx, ty, tz, rx, ry, rz, seed] of tufts) {
    addFacetedCluster(mb, tx, ty, tz, rx, ry, rz, 4, 7, seed);
  }

  return mb.build();
}

// ============================================================================
// 5. Sheet-Metal Rooftop Turbine Ventilator (`roof_vent_turbine`)
// Bounds: { width: 0.65, height: 0.95, depth: 0.65 }
// ============================================================================

function generateRoofVentTurbine(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Square Roof Curb Flashing (y = 0 .. 0.17) ---
  // Flat sheet-metal flashing base flange
  mb.addBeveledBox(0, 0.014, 0, 0.64, 0.028, 0.64, 0.005);
  // 8 perimeter flashing fasteners
  for (const fx of [-0.27, 0, 0.27]) {
    for (const fz of [-0.27, 0, 0.27]) {
      if (fx === 0 && fz === 0) continue;
      mb.addCylinder(fx, fz, 0.028, 0.04, 0.012, 0.01, 6);
    }
  }

  // Tapered square-to-curb transition pyramid (y = 0.028 .. 0.145)
  const b0 = 0.245;
  const b1 = 0.195;
  const y0 = 0.028;
  const y1 = 0.145;
  mb.addQuad([-b0, y0, b0], [b0, y0, b0], [b1, y1, b1], [-b1, y1, b1]); // +Z
  mb.addQuad([b0, y0, -b0], [-b0, y0, -b0], [-b1, y1, -b1], [b1, y1, -b1]); // -Z
  mb.addQuad([b0, y0, b0], [b0, y0, -b0], [b1, y1, -b1], [b1, y1, b1]); // +X
  mb.addQuad([-b0, y0, -b0], [-b0, y0, b0], [-b1, y1, b1], [-b1, y1, -b1]); // -X
  mb.addQuad([-b1, y1, b1], [b1, y1, b1], [b1, y1, -b1], [-b1, y1, -b1]); // top

  // --- 2. Cylindrical Neck Collar (y = 0.14 .. 0.46) ---
  mb.addCylinder(0, 0, 0.14, 0.18, 0.205, 0.185, 20);
  mb.addCylinder(0, 0, 0.18, 0.44, 0.172, 0.172, 20);
  // Rolled stiffening bead collars & seam ring
  addTorusRing(mb, 0, 0.25, 0, 0.176, 0.012, 20, 6);
  addTorusRing(mb, 0, 0.37, 0, 0.176, 0.012, 20, 6);
  mb.addCylinder(0, 0, 0.425, 0.46, 0.195, 0.195, 20);

  // Central rotor spindle & inner spider struts
  mb.addCylinder(0, 0, 0.44, 0.87, 0.022, 0.022, 10);
  for (let s = 0; s < 3; s++) {
    const a = (s / 3) * Math.PI * 2;
    addStrut(mb, [0, 0.48, 0], [Math.cos(a) * 0.22, 0.48, Math.sin(a) * 0.22], 0.018, 0.014);
  }

  // --- 3. Turbine Rotor Rings & 12 Angled Bowed Radial Turbine Fins (y = 0.46 .. 0.83) ---
  addHollowCylinder(mb, 0, 0, 0.46, 0.495, 0.23, 0.2, 24);
  addHollowCylinder(mb, 0, 0, 0.8, 0.832, 0.255, 0.22, 24);

  // 12 curved radial sheet-metal turbine vanes
  const finCount = 12;
  const vaneProfile: readonly [number, number][] = [
    [0.205, 0.48],
    [0.272, 0.565],
    [0.292, 0.655],
    [0.272, 0.745],
    [0.232, 0.815],
  ];
  const vaneDepth = 0.062;
  const vaneThick = 0.012;
  const vaneAngleOffset = 0.52; // tangential twist so fins scoop wind

  for (let f = 0; f < finCount; f++) {
    const baseA = (f / finCount) * Math.PI * 2;
    for (let s = 0; s < vaneProfile.length - 1; s++) {
      const [r0, vy0] = vaneProfile[s];
      const [r1, vy1] = vaneProfile[s + 1];
      // Slight helical swirl with height
      const a0 = baseA + (s / (vaneProfile.length - 1)) * 0.22;
      const a1 = baseA + ((s + 1) / (vaneProfile.length - 1)) * 0.22;

      const p0: Vec3 = [Math.cos(a0) * r0, vy0, Math.sin(a0) * r0];
      const p1: Vec3 = [Math.cos(a1) * r1, vy1, Math.sin(a1) * r1];
      const segVec = sub3(p1, p0);
      const segLen = Math.hypot(segVec[0], segVec[1], segVec[2]);
      const midPt: Vec3 = [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5];

      const midA = (a0 + a1) * 0.5 + vaneAngleOffset;
      const axisY = normalize3(segVec);
      const roughBladeDir: Vec3 = [Math.cos(midA), 0, Math.sin(midA)];
      const axisX = normalize3(cross3(axisY, roughBladeDir));
      const axisZ = normalize3(cross3(axisX, axisY));

      addOrientedBox(mb, midPt, axisX, axisY, axisZ, vaneThick * 0.5, segLen * 0.54, vaneDepth * 0.5);
    }
  }

  // --- 4. Lathed Spun-Metal Dome Cap (y = 0.815 .. 0.95) ---
  mb.addLathe(
    0,
    0,
    [
      [0.26, 0.815],
      [0.258, 0.835],
      [0.23, 0.868],
      [0.175, 0.9],
      [0.1, 0.924],
      [0.032, 0.935],
      [0.025, 0.95],
      [0.0, 0.95],
    ],
    24,
    true
  );

  return mb.build();
}

// ============================================================================
// 6. Tilted Venetian Window Blinds (`int_blinds_venetian`)
// Window-mounted: origin bottom-center at z=0, facing +Z outward toward window
// Bounds: { width: 1.3, height: 1.6, depth: 0.08 }
// ============================================================================

function generateIntBlindsVenetian(): RawMeshData {
  const mb = new MeshBuilder();

  const w = 1.3;
  const h = 1.6;

  // --- 1. Molded Top Headrail Channel & End Mounting Brackets (y = 1.52 .. 1.60) ---
  // Main aluminum headrail housing
  mb.addBeveledBox(0, h - 0.036, 0, w - 0.02, 0.062, 0.062, 0.008);
  // Molded front (-Z interior) crown valance trim strip
  mb.addBeveledBox(0, h - 0.036, -0.032, w - 0.004, 0.072, 0.014, 0.004);
  // Left & right end box mounting brackets
  for (const sx of [-1, 1]) {
    mb.addBeveledBox(sx * (w * 0.5 - 0.009), h - 0.038, 0, 0.018, 0.076, 0.076, 0.004);
  }

  // --- 2. 22 Tilted Horizontal Slats (y = 0.09 .. 1.48) ---
  // Tilted at 34° so light filters between slats with crisp horizontal striping
  const slatCount = 22;
  const slatW = w - 0.036;
  const slatYStart = 0.088;
  const slatYEnd = 1.478;
  const tilt = (34 * Math.PI) / 180;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const axisX: Vec3 = [1, 0, 0];
  const axisY: Vec3 = [0, ct, -st];
  const axisZ: Vec3 = [0, st, ct];

  for (let i = 0; i < slatCount; i++) {
    const sy = slatYStart + (i / (slatCount - 1)) * (slatYEnd - slatYStart);
    addOrientedBox(mb, [0, sy, 0], axisX, axisY, axisZ, slatW * 0.5, 0.0032, 0.024);
  }

  // --- 3. Weighted Bottom Rail (y = 0 .. 0.038) ---
  mb.addBeveledBox(0, 0.019, 0, slatW + 0.006, 0.038, 0.052, 0.007);
  // Bottom cord retainer buttons
  for (const lx of [-0.38, 0.38]) {
    mb.addCylinder(lx, 0, 0.0, 0.008, 0.012, 0.012, 8);
  }

  // --- 4. Dual Vertical Ladder Tapes (x = ±0.38) ---
  for (const lx of [-0.38, 0.38]) {
    // Front (-Z) and back (+Z) fabric ladder ribbons
    mb.addBox(lx - 0.008, 0.038, -0.025, lx + 0.008, h - 0.066, -0.021);
    mb.addBox(lx - 0.008, 0.038, 0.021, lx + 0.008, h - 0.066, 0.025);
    // Cross-ladder horizontal support tapes under every second slat
    for (let i = 0; i < slatCount; i += 2) {
      const sy = slatYStart + (i / (slatCount - 1)) * (slatYEnd - slatYStart) - 0.006;
      mb.addBox(lx - 0.006, sy - 0.002, -0.022, lx + 0.006, sy + 0.002, 0.022);
    }
  }

  // --- 5. Tilt Wand (-X side) & Pull Cords with Tassels (+X side) ---
  // Left tilt wand
  mb.addCylinder(-0.56, -0.028, 1.48, h - 0.06, 0.009, 0.007, 8);
  mb.addCylinder(-0.56, -0.028, 0.58, 1.48, 0.0065, 0.0065, 8);
  mb.addLathe(
    -0.56,
    -0.028,
    [
      [0.0, 0.53],
      [0.01, 0.545],
      [0.01, 0.585],
      [0.0065, 0.595],
    ],
    8,
    true
  );

  // Right dual lift cords + turned wooden bell tassels
  for (const [cx, cy] of [
    [0.54, 0.68],
    [0.57, 0.62],
  ] as const) {
    mb.addCylinder(cx, -0.026, cy + 0.035, h - 0.064, 0.003, 0.003, 6);
    mb.addLathe(
      cx,
      -0.026,
      [
        [0.012, cy],
        [0.013, cy + 0.01],
        [0.008, cy + 0.03],
        [0.004, cy + 0.04],
      ],
      8,
      true
    );
  }

  return mb.build();
}

// ============================================================================
// 7. Pleated Gathered Drapery Curtains (`int_curtains_pleated`)
// Window-mounted: origin bottom-center at z=0, facing +Z outward toward window
// Bounds: { width: 1.5, height: 1.9, depth: 0.14 }
// ============================================================================

function generateIntCurtainsPleated(): RawMeshData {
  const mb = new MeshBuilder();

  const rodY = 1.845;
  const rodZ = -0.015;
  const rodHalfSpan = 0.665;

  // --- 1. Curtain Rod, Wall Brackets, Lathed End Finials & Hanging Rings ---
  addTube(mb, [-rodHalfSpan, rodY, rodZ], [rodHalfSpan, rodY, rodZ], 0.014, 0.014, 12);

  // Wall-mount brackets connecting to window frame plane (+Z)
  for (const bx of [-0.57, 0.57]) {
    addTube(mb, [bx, rodY, 0.062], [bx, rodY, rodZ], 0.009, 0.009, 8);
    // Rosette mount plate against window surround
    addTube(mb, [bx, rodY, 0.056], [bx, rodY, 0.068], 0.028, 0.028, 12);
    // Rod saddle collar
    mb.addBeveledBox(bx, rodY, rodZ, 0.022, 0.038, 0.038, 0.005);
  }

  // Turned decorative end finials on -X and +X ends (reaching x = ±0.75)
  const finialProfile: readonly Vec2[] = [
    [0.018, 0.0],
    [0.022, 0.012],
    [0.014, 0.022],
    [0.028, 0.042],
    [0.03, 0.054],
    [0.02, 0.068],
    [0.009, 0.078],
    [0.0, 0.085],
  ];
  addOrientedLathe(mb, [-rodHalfSpan, rodY, rodZ], [-1, 0, 0], finialProfile, 12, true);
  addOrientedLathe(mb, [rodHalfSpan, rodY, rodZ], [1, 0, 0], finialProfile, 12, true);

  // --- 2. Paired Left & Right Undulating Pleated Drapery Panels (y = 0 .. 1.81) ---
  const cols = 18;
  const rows = 16;
  const panelTop = 1.815;
  const panelBot = 0.0;
  const halfThick = 0.0055;
  const pleats = 4.5;

  for (const side of [-1, 1]) {
    // 7 hanging rings along the rod above each panel
    for (let r = 0; r < 7; r++) {
      const rx = side * (0.24 + (r / 6) * 0.4);
      addTube(mb, [rx - 0.004, rodY, rodZ], [rx + 0.004, rodY, rodZ], 0.022, 0.022, 10);
    }

    // Build front (-Z interior) and back (+Z window) surface grids for clean double-sided solid fabric
    const frontGrid: Vec3[][] = [];
    const backGrid: Vec3[][] = [];

    for (let j = 0; j <= rows; j++) {
      const v = j / rows; // 0 = hem (y=0), 1 = header (y=1.815)
      const y = panelBot + v * (panelTop - panelBot);

      // Gathered hourglass tie-back waist curve centered around v = 0.39 (y ~ 0.71)
      const waistDist = (v - 0.39) / 0.22;
      const pinch = Math.exp(-waistDist * waistDist);

      // Outer edge stays near x = ±0.675; inner edge curves gracefully outward at tie-back waist
      const outerAbsX = 0.675 - 0.015 * pinch;
      const innerAbsX = 0.21 + 0.06 * (1 - v) + 0.22 * pinch;

      // Pleat depth swells smoothly in mid-drape and tightens into crisp pinch pleats at header
      const pleatAmp = 0.02 + 0.014 * Math.sin(v * Math.PI) + 0.008 * pinch;

      const fRow: Vec3[] = [];
      const bRow: Vec3[] = [];
      for (let i = 0; i <= cols; i++) {
        const u = i / cols; // 0 = outer edge, 1 = inner edge
        const absX = outerAbsX + u * (innerAbsX - outerAbsX);
        const x = side * absX;
        const wave = Math.sin(u * pleats * Math.PI * 2 + (side < 0 ? 0.3 : 0.9));
        // Subtle inward bow at waist so tie-back hugs the gathers
        const zMid = rodZ + wave * pleatAmp - 0.008 * pinch;
        fRow.push([x, y, zMid - halfThick]);
        bRow.push([x, y, zMid + halfThick]);
      }
      frontGrid.push(fRow);
      backGrid.push(bRow);
    }

    // Emit front (-Z) and back (+Z) vertical faceted pleat strips with verified outward winding!
    // For side < 0: u increases from -0.675 toward -0.21 (+X direction), v increases (+Y).
    //   Front face (-Z normal): (i+1, j) -> (i, j) -> (i, j+1) -> (i+1, j+1) => (-X) x (+Y) = -Z!
    //   Back face (+Z normal):  (i, j) -> (i+1, j) -> (i+1, j+1) -> (i, j+1) => (+X) x (+Y) = +Z!
    // For side > 0: u increases from +0.675 toward +0.21 (-X direction), v increases (+Y).
    //   Front face (-Z normal): (i, j) -> (i+1, j) -> (i+1, j+1) -> (i, j+1) => (-X) x (+Y) = -Z!
    //   Back face (+Z normal):  (i+1, j) -> (i, j) -> (i, j+1) -> (i+1, j+1) => (+X) x (+Y) = +Z!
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

        if (side < 0) {
          mb.addQuad(f10, f00, f01, f11);
          mb.addQuad(b00, b10, b11, b01);
        } else {
          mb.addQuad(f00, f10, f11, f01);
          mb.addQuad(b10, b00, b01, b11);
        }
      }
    }

    // Stitch top header & bottom hem closed
    for (let i = 0; i < cols; i++) {
      if (side < 0) {
        // Top (+Y)
        mb.addQuad(frontGrid[rows][i], frontGrid[rows][i + 1], backGrid[rows][i + 1], backGrid[rows][i]);
        // Bottom (-Y)
        mb.addQuad(backGrid[0][i], backGrid[0][i + 1], frontGrid[0][i + 1], frontGrid[0][i]);
      } else {
        // Top (+Y)
        mb.addQuad(frontGrid[rows][i + 1], frontGrid[rows][i], backGrid[rows][i], backGrid[rows][i + 1]);
        // Bottom (-Y)
        mb.addQuad(backGrid[0][i + 1], backGrid[0][i], frontGrid[0][i], frontGrid[0][i + 1]);
      }
    }

    // Stitch outer & inner vertical edges closed
    for (let j = 0; j < rows; j++) {
      if (side < 0) {
        // Outer edge (i=0, normal -X)
        mb.addQuad(frontGrid[j][0], backGrid[j][0], backGrid[j + 1][0], frontGrid[j + 1][0]);
        // Inner edge (i=cols, normal +X)
        mb.addQuad(backGrid[j][cols], frontGrid[j][cols], frontGrid[j + 1][cols], backGrid[j + 1][cols]);
      } else {
        // Outer edge (i=0, normal +X)
        mb.addQuad(backGrid[j][0], frontGrid[j][0], frontGrid[j + 1][0], backGrid[j + 1][0]);
        // Inner edge (i=cols, normal -X)
        mb.addQuad(frontGrid[j][cols], backGrid[j][cols], backGrid[j + 1][cols], frontGrid[j + 1][cols]);
      }
    }

    // --- 3. Sculpted Gathered Tie-Back Sash Band & Tassel (y ~ 0.71) ---
    const tieY = 0.71;
    const tieCx = side * 0.56;
    mb.addBeveledBox(tieCx, tieY, rodZ - 0.004, 0.26, 0.048, 0.088, 0.012);
    // Wall holdback hook pin & hanging tassel cord
    addTube(mb, [side * 0.67, tieY, 0.04], [side * 0.67, tieY, -0.02], 0.008, 0.008, 8);
    mb.addLathe(
      side * 0.44,
      rodZ - 0.035,
      [
        [0.016, tieY - 0.14],
        [0.018, tieY - 0.1],
        [0.009, tieY - 0.05],
        [0.012, tieY - 0.025],
        [0.005, tieY],
      ],
      8,
      true
    );
  }

  return mb.build();
}

// ============================================================================
// 8. Recessed Parabolic Office Ceiling Troffer (`int_light_troffer`)
// Bounds: { width: 1.2, height: 0.14, depth: 0.6 }
// ============================================================================

function generateIntLightTroffer(): RawMeshData {
  const mb = new MeshBuilder();

  const w = 1.2;
  const d = 0.6;
  const h = 0.14;
  const frameW = 0.046;
  const innerW = w - frameW * 2;
  const innerD = d - frameW * 2;

  // --- 1. Beveled Perimeter Flush-Mount Bezel (y = 0 .. 0.026) ---
  mb.addBeveledBox(0, 0.013, d * 0.5 - frameW * 0.5, w, 0.026, frameW, 0.006);
  mb.addBeveledBox(0, 0.013, -(d * 0.5 - frameW * 0.5), w, 0.026, frameW, 0.006);
  mb.addBeveledBox(-(w * 0.5 - frameW * 0.5), 0.013, 0, frameW, 0.026, innerD, 0.006);
  mb.addBeveledBox(w * 0.5 - frameW * 0.5, 0.013, 0, frameW, 0.026, innerD, 0.006);

  // --- 2. Recessed Upper Reflector Plenum Housing (y = 0.024 .. 0.14) ---
  // Outer tapered steel backbox side walls + top closure pan
  const bx0 = innerW * 0.5 + 0.012;
  const bz0 = innerD * 0.5 + 0.012;
  const bx1 = innerW * 0.5 - 0.03;
  const bz1 = innerD * 0.5 - 0.03;
  const py0 = 0.024;
  const py1 = h;

  // Exterior sloped walls of troffer housing
  mb.addQuad([-bx0, py0, bz0], [bx0, py0, bz0], [bx1, py1, bz1], [-bx1, py1, bz1]); // +Z
  mb.addQuad([bx0, py0, -bz0], [-bx0, py0, -bz0], [-bx1, py1, -bz1], [bx1, py1, -bz1]); // -Z
  mb.addQuad([bx0, py0, bz0], [bx0, py0, -bz0], [bx1, py1, -bz1], [bx1, py1, bz1]); // +X
  mb.addQuad([-bx0, py0, -bz0], [-bx0, py0, bz0], [-bx1, py1, bz1], [-bx1, py1, -bz1]); // -X
  mb.addQuad([-bx1, py1, bz1], [bx1, py1, bz1], [bx1, py1, -bz1], [-bx1, py1, -bz1]); // +Y top
  // Interior downward-facing reflector ceiling pan (visible looking up through the louver cells!)
  mb.addQuad([-bx1, py1 - 0.014, -bz1], [bx1, py1 - 0.014, -bz1], [bx1, py1 - 0.014, bz1], [-bx1, py1 - 0.014, bz1]);

  // Twin recessed T8 LED/fluorescent light tubes inside reflector cavity
  for (const lz of [-0.125, 0.125]) {
    addTube(mb, [-innerW * 0.46, 0.104, lz], [innerW * 0.46, 0.104, lz], 0.014, 0.014, 10);
  }

  // --- 3. 3x6 Parabolic Louver Baffle Grid (y = 0.014 .. 0.088) ---
  // Helper for a V-profile tapered parabolic louver blade along X or Z
  const addBaffleBladeX = (cz: number, lenX: number, botW: number, topW: number, y0: number, y1: number) => {
    const hx = lenX * 0.5;
    const hb = botW * 0.5;
    const ht = topW * 0.5;
    // Bottom knife edge (-Y)
    mb.addQuad([-hx, y0, cz - hb], [hx, y0, cz - hb], [hx, y0, cz + hb], [-hx, y0, cz + hb]);
    // Top cap (+Y)
    mb.addQuad([-hx, y1, cz + ht], [hx, y1, cz + ht], [hx, y1, cz - ht], [-hx, y1, cz - ht]);
    // +Z sloped reflector cheek
    mb.addQuad([-hx, y0, cz + hb], [hx, y0, cz + hb], [hx, y1, cz + ht], [-hx, y1, cz + ht]);
    // -Z sloped reflector cheek
    mb.addQuad([hx, y0, cz - hb], [-hx, y0, cz - hb], [-hx, y1, cz - ht], [hx, y1, cz - ht]);
    // +X & -X ends
    mb.addQuad([hx, y0, cz + hb], [hx, y0, cz - hb], [hx, y1, cz - ht], [hx, y1, cz + ht]);
    mb.addQuad([-hx, y0, cz - hb], [-hx, y0, cz + hb], [-hx, y1, cz + ht], [-hx, y1, cz - ht]);
  };

  const addBaffleBladeZ = (cx: number, lenZ: number, botW: number, topW: number, y0: number, y1: number) => {
    const hz = lenZ * 0.5;
    const hb = botW * 0.5;
    const ht = topW * 0.5;
    // Bottom edge (-Y)
    mb.addQuad([cx - hb, y0, -hz], [cx + hb, y0, -hz], [cx + hb, y0, hz], [cx - hb, y0, hz]);
    // Top cap (+Y)
    mb.addQuad([cx - ht, y1, hz], [cx + ht, y1, hz], [cx + ht, y1, -hz], [cx - ht, y1, -hz]);
    // +X sloped reflector cheek
    mb.addQuad([cx + hb, y0, hz], [cx + hb, y0, -hz], [cx + ht, y1, -hz], [cx + ht, y1, hz]);
    // -X sloped reflector cheek
    mb.addQuad([cx - hb, y0, -hz], [cx - hb, y0, hz], [cx - ht, y1, hz], [cx - ht, y1, -hz]);
    // +Z & -Z ends
    mb.addQuad([cx - hb, y0, hz], [cx + hb, y0, hz], [cx + ht, y1, hz], [cx - ht, y1, hz]);
    mb.addQuad([cx + hb, y0, -hz], [cx - hb, y0, -hz], [cx - ht, y1, -hz], [cx + ht, y1, -hz]);
  };

  // 2 interior longitudinal parabolic blades (creating 3 rows along Z) + perimeter angled cheek trim
  const cellD = innerD / 3;
  for (let r = 1; r <= 2; r++) {
    const bz = -innerD * 0.5 + r * cellD;
    addBaffleBladeX(bz, innerW, 0.008, 0.028, 0.014, 0.088);
  }
  addBaffleBladeX(-innerD * 0.5 + 0.008, innerW, 0.008, 0.018, 0.018, 0.09);
  addBaffleBladeX(innerD * 0.5 - 0.008, innerW, 0.008, 0.018, 0.018, 0.09);

  // 5 interior transverse parabolic cross-baffles (creating 6 columns along X -> 3x6 = 18 cells!)
  const cellW = innerW / 6;
  for (let c = 1; c <= 5; c++) {
    const bx = -innerW * 0.5 + c * cellW;
    addBaffleBladeZ(bx, innerD, 0.007, 0.024, 0.016, 0.084);
  }

  return mb.build();
}

// ============================================================================
// 9. Flared Dome Ceiling Pendant Light (`int_light_pendant`)
// Bounds: { width: 0.42, height: 0.58, depth: 0.42 }
// ============================================================================

function generateIntLightPendant(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Top Ceiling Canopy Disc & Strain Relief Collar (y = 0.525 .. 0.58) ---
  mb.addLathe(
    0,
    0,
    [
      [0.015, 0.525],
      [0.02, 0.545],
      [0.048, 0.555],
      [0.068, 0.568],
      [0.072, 0.58],
    ],
    20,
    true
  );

  // --- 2. Vertical Downrod with Brass Knuckle Joint (y = 0.25 .. 0.53) ---
  mb.addCylinder(0, 0, 0.255, 0.53, 0.0085, 0.0085, 12);
  mb.addLathe(
    0,
    0,
    [
      [0.009, 0.485],
      [0.016, 0.498],
      [0.016, 0.51],
      [0.009, 0.522],
    ],
    12,
    false
  );

  // --- 3. Turned Brass Neck Collar & Heat-Vent Gallery (y = 0.19 .. 0.265) ---
  mb.addLathe(
    0,
    0,
    [
      [0.05, 0.19],
      [0.05, 0.215],
      [0.042, 0.225],
      [0.036, 0.245],
      [0.022, 0.255],
      [0.015, 0.265],
    ],
    18,
    true
  );
  // 6 decorative radial brass fin ribs on the gallery collar
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addOrientedBox(mb, [ca * 0.048, 0.215, sa * 0.048], [sa, 0, -ca], [0, 1, 0], [ca, 0, sa], 0.004, 0.018, 0.008);
  }

  // --- 4. Double-Walled Lathed Flared Dome Shade (y = 0.0 .. 0.20) ---
  // Sweeps outer wall bottom-to-top (outward normals), then loops back top-to-bottom on inner wall (inward reflector normals)
  mb.addLathe(
    0,
    0,
    [
      // Outer bottom rolled rim -> flared dome -> neck
      [0.203, 0.0],
      [0.21, 0.007],
      [0.205, 0.022],
      [0.184, 0.068],
      [0.15, 0.118],
      [0.106, 0.16],
      [0.064, 0.186],
      [0.046, 0.198],
      // Inner reflector return path (y decreasing -> normals point into the dome cavity!)
      [0.039, 0.192],
      [0.058, 0.178],
      [0.098, 0.152],
      [0.141, 0.112],
      [0.174, 0.065],
      [0.195, 0.02],
      [0.199, 0.005],
      [0.203, 0.0],
    ],
    28,
    false
  );

  // --- 5. Inner Porcelain Socket & Opal Bulb Globe (y = 0.03 .. 0.19) ---
  mb.addCylinder(0, 0, 0.142, 0.19, 0.022, 0.024, 14);
  mb.addLathe(
    0,
    0,
    [
      [0.0, 0.034],
      [0.024, 0.04],
      [0.044, 0.058],
      [0.052, 0.084],
      [0.046, 0.112],
      [0.028, 0.134],
      [0.018, 0.146],
    ],
    18,
    true
  );

  return mb.build();
}

// ============================================================================
// 10. Fluted Architectural Interior Column (`int_column_fluted`)
// Bounds: { width: 0.52, height: 3.6, depth: 0.52 }
// ============================================================================

function generateIntColumnFluted(): RawMeshData {
  const mb = new MeshBuilder();

  // --- 1. Stepped Square Plinth (y = 0 .. 0.24) ---
  mb.addBeveledBox(0, 0.07, 0, 0.52, 0.14, 0.52, 0.01);
  mb.addBeveledBox(0, 0.19, 0, 0.46, 0.1, 0.46, 0.01);

  // --- 2. Lathed Classical Attic Torus Base Molding (y = 0.24 .. 0.45) ---
  mb.addLathe(
    0,
    0,
    [
      [0.215, 0.24],
      [0.228, 0.265],
      [0.228, 0.29],
      [0.206, 0.312],
      [0.184, 0.335], // concave scotia
      [0.186, 0.355],
      [0.206, 0.375], // upper torus
      [0.206, 0.398],
      [0.19, 0.418],
      [0.172, 0.45], // apophyge fillet into shaft
    ],
    24,
    true
  );

  // --- 3. 16-Sided Tapered Shaft with Vertical Fluting Ribs (y = 0.45 .. 3.22) ---
  const shaftY0 = 0.45;
  const shaftY1 = 3.22;
  const rBot = 0.166;
  const rTop = 0.15;
  const fluteCount = 16;

  // Inner 16-sided flute-valley core (with subtle classical entasis in 3 stacked frustums)
  const yMid1 = 1.38;
  const yMid2 = 2.34;
  const rMid1 = 0.163;
  const rMid2 = 0.157;
  mb.addCylinder(0, 0, shaftY0, yMid1, rBot, rMid1, fluteCount, false, false);
  mb.addCylinder(0, 0, yMid1, yMid2, rMid1, rMid2, fluteCount, false, false);
  mb.addCylinder(0, 0, yMid2, shaftY1, rMid2, rTop, fluteCount, false, false);

  // 16 raised vertical fluting fillet ribs creating deep classical light/shadow flutes
  const ribY0 = shaftY0 + 0.04;
  const ribY1 = shaftY1 - 0.04;
  for (let i = 0; i < fluteCount; i++) {
    const a = (i / fluteCount) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const pBot: Vec3 = [ca * (rBot + 0.008), ribY0, sa * (rBot + 0.008)];
    const pTop: Vec3 = [ca * (rTop + 0.007), ribY1, sa * (rTop + 0.007)];
    const seg = sub3(pTop, pBot);
    const len = Math.hypot(seg[0], seg[1], seg[2]);
    const mid: Vec3 = [(pBot[0] + pTop[0]) * 0.5, (pBot[1] + pTop[1]) * 0.5, (pBot[2] + pTop[2]) * 0.5];

    const axisY = normalize3(seg);
    const axisX: Vec3 = [sa, 0, -ca]; // tangential width
    const axisZ = normalize3(cross3(axisX, axisY)); // outward radial projection
    addOrientedBox(mb, mid, axisX, axisY, axisZ, 0.011, len * 0.5, 0.013);
  }

  // --- 4. Stepped Molded Capital (y = 3.22 .. 3.60) ---
  // Astragal necking collar + flaring echinus ovolo bell
  mb.addLathe(
    0,
    0,
    [
      [0.154, 3.21],
      [0.172, 3.235], // astragal ring
      [0.172, 3.255],
      [0.156, 3.275],
      [0.168, 3.31], // necking
      [0.195, 3.355], // flaring echinus
      [0.228, 3.4],
      [0.242, 3.435],
      [0.236, 3.455],
    ],
    24,
    true
  );

  // Two-tier stepped square abacus crowning capital (reaching y = 3.60)
  mb.addBeveledBox(0, 3.485, 0, 0.45, 0.06, 0.45, 0.008);
  mb.addBeveledBox(0, 3.555, 0, 0.52, 0.09, 0.52, 0.012);

  return mb.build();
}

// ============================================================================
// 11. Cast-Iron Multi-Column Steam Radiator (`int_radiator_cast`)
// Bounds: { width: 0.92, height: 0.68, depth: 0.22 }
// ============================================================================

function generateIntRadiatorCast(): RawMeshData {
  const mb = new MeshBuilder();

  const finCount = 10;
  const finXStart = -0.39;
  const finXEnd = 0.27;
  const finPitch = (finXEnd - finXStart) / (finCount - 1);

  // --- 1. 10 Individual Beveled Vertical Cast-Iron Multi-Column Fin Sections ---
  for (let i = 0; i < finCount; i++) {
    const fx = finXStart + i * finPitch;

    // 3 vertical cast-iron tubular columns per fin section (front, center, rear)
    for (const cz of [-0.072, 0, 0.072]) {
      mb.addBeveledBox(fx, 0.385, cz, 0.036, 0.5, 0.044, 0.009);
    }
    // Thin connecting cast-iron vertical convection web between columns
    mb.addBox(fx - 0.007, 0.145, -0.07, fx + 0.007, 0.625, 0.07);

    // Sculpted arched top & bottom header knuckles joining the 3 columns
    mb.addBeveledBox(fx, 0.652, 0, 0.044, 0.056, 0.205, 0.012);
    mb.addBeveledBox(fx, 0.118, 0, 0.044, 0.056, 0.205, 0.012);
  }

  // --- 2. Upper & Lower Cylindrical Tie Rods / Steam Manifolds ---
  addTube(mb, [finXStart - 0.025, 0.648, 0], [finXEnd + 0.025, 0.648, 0], 0.026, 0.026, 12);
  addTube(mb, [finXStart - 0.025, 0.118, 0], [finXEnd + 0.025, 0.118, 0], 0.03, 0.03, 12);
  // End threaded hex plug caps on -X end
  addTube(mb, [finXStart - 0.042, 0.648, 0], [finXStart - 0.022, 0.648, 0], 0.022, 0.022, 6);
  addTube(mb, [finXStart - 0.042, 0.118, 0], [finXStart - 0.022, 0.118, 0], 0.025, 0.025, 6);

  // Classic bullet-shaped chrome air vent valve on -X side
  addTube(mb, [finXStart - 0.048, 0.44, 0], [finXStart - 0.015, 0.44, 0], 0.008, 0.008, 8);
  mb.addLathe(
    finXStart - 0.048,
    0,
    [
      [0.016, 0.425],
      [0.018, 0.445],
      [0.018, 0.495],
      [0.013, 0.515],
      [0.0, 0.525],
    ],
    10,
    true
  );

  // --- 3. Sculpted Cast-Iron End Feet (resting cleanly on y = 0) ---
  for (const fx of [finXStart, finXEnd]) {
    for (const sz of [-1, 1]) {
      const fz = sz * 0.072;
      // Floor contact pad
      mb.addBeveledBox(fx, 0.014, fz + sz * 0.008, 0.052, 0.028, 0.052, 0.006);
      // Curved/tapered cast-iron leg strut into bottom header
      addStrut(mb, [fx, 0.022, fz + sz * 0.007], [fx, 0.105, fz - sz * 0.004], 0.038, 0.038);
    }
  }

  // --- 4. Side Steam Control Valve & Spoked Handwheel (+X side, x = 0.28 .. 0.455) ---
  const vx = 0.395;
  // Horizontal union nipple & hex brass nut connecting lower manifold to valve body
  addTube(mb, [finXEnd + 0.015, 0.118, 0], [vx, 0.118, 0], 0.022, 0.022, 10);
  addTube(mb, [finXEnd + 0.045, 0.118, 0], [finXEnd + 0.075, 0.118, 0], 0.032, 0.032, 6);

  // Vertical steam supply riser pipe to floor escutcheon flange
  mb.addCylinder(vx, 0, 0, 0.018, 0.045, 0.036, 12);
  mb.addCylinder(vx, 0, 0.018, 0.125, 0.02, 0.02, 10);

  // Valve globe body & brass packing bonnet rising to handwheel
  mb.addLathe(
    vx,
    0,
    [
      [0.026, 0.09],
      [0.034, 0.118],
      [0.028, 0.148],
      [0.02, 0.172],
      [0.024, 0.188],
      [0.012, 0.2],
      [0.01, 0.248],
    ],
    12,
    true
  );

  // Spoked steam valve handwheel (horizontal torus + 4 spokes + top nut)
  const wheelY = 0.246;
  addTorusRing(mb, vx, wheelY, 0, 0.052, 0.0085, 18, 6);
  mb.addCylinder(vx, 0, wheelY - 0.01, wheelY + 0.014, 0.014, 0.012, 8);
  for (let s = 0; s < 4; s++) {
    const sa = (s / 4) * Math.PI * 2;
    addStrut(mb, [vx, wheelY, 0], [vx + Math.cos(sa) * 0.05, wheelY, Math.sin(sa) * 0.05], 0.009, 0.009);
  }

  return mb.build();
}

// ============================================================================
// Exported Procedural Catalog Registry Entries
// ============================================================================

export const ROOFTOP_AND_INTERIOR_CATALOG_ENTRIES: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'roof_water_tower',
      name: 'NYC Rooftop Wooden Water Tower',
      category: 'rooftop_water_tower',
      tags: ['historical', '1900s', 'rooftop', 'water_tower'],
      eraRange: [1870, 1985],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'roof_water_tower', params: {} },
      bounds: { width: 2.8, height: 5.4, depth: 2.8 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.46, 0.34, 0.24],
      roughness: 0.85,
      metalness: 0.15,
    },
    generate: () => generateRoofWaterTower(),
  },
  {
    manifest: {
      id: 'roof_hvac_chiller',
      name: 'Commercial Rooftop HVAC Chiller',
      category: 'rooftop_hvac',
      tags: ['modern', 'historical', 'commercial', 'rooftop', 'hvac'],
      eraRange: [1955, 2040],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'roof_hvac_chiller', params: {} },
      bounds: { width: 2.6, height: 1.55, depth: 1.5 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.58, 0.61, 0.64],
      roughness: 0.55,
      metalness: 0.45,
    },
    generate: () => generateRoofHvacChiller(),
  },
  {
    manifest: {
      id: 'roof_pergola_mod',
      name: 'Architectural Rooftop Deck Pergola',
      category: 'rooftop_pergola',
      tags: ['modern', 'historical', 'residential', 'rooftop', 'deck', 'pergola'],
      eraRange: [1920, 2040],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: { type: 'procedural', generatorId: 'roof_pergola_mod', params: {} },
      bounds: { width: 4.2, height: 2.75, depth: 3.2 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.48, 0.32, 0.2],
      roughness: 0.78,
      metalness: 0.08,
    },
    generate: () => generateRoofPergolaMod(),
  },
  {
    manifest: {
      id: 'roof_planter_box',
      name: 'Architectural Concrete Rooftop Planter',
      category: 'rooftop_planter',
      tags: ['modern', 'historical', 'residential', 'commercial', 'rooftop', 'deck', 'planter'],
      eraRange: [1930, 2040],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'roof_planter_box', params: {} },
      bounds: { width: 1.5, height: 1.15, depth: 0.72 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.34, 0.46, 0.28],
      roughness: 0.82,
      metalness: 0.0,
    },
    generate: () => generateRoofPlanterBox(),
  },
  {
    manifest: {
      id: 'roof_vent_turbine',
      name: 'Sheet-Metal Rooftop Turbine Ventilator',
      category: 'rooftop_vent',
      tags: ['historical', 'modern', 'rooftop', 'vent'],
      eraRange: [1900, 2040],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'roof_vent_turbine', params: {} },
      bounds: { width: 0.65, height: 0.95, depth: 0.65 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.68, 0.7, 0.72],
      roughness: 0.42,
      metalness: 0.75,
    },
    generate: () => generateRoofVentTurbine(),
  },
  {
    manifest: {
      id: 'int_blinds_venetian',
      name: 'Tilted Venetian Window Blinds',
      category: 'interior_blinds',
      tags: ['modern', 'historical', 'residential', 'commercial', 'blinds'],
      eraRange: [1920, 2040],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_blinds_venetian', params: {} },
      bounds: { width: 1.3, height: 1.6, depth: 0.08 },
      embedDepth: 0.04,
      protrusionDepth: 0.04,
      sockets: [],
      defaultColor: [0.88, 0.85, 0.79],
      roughness: 0.62,
      metalness: 0.08,
    },
    generate: () => generateIntBlindsVenetian(),
  },
  {
    manifest: {
      id: 'int_curtains_pleated',
      name: 'Pleated Gathered Drapery Curtains',
      category: 'interior_curtains',
      tags: ['historical', 'modern', 'residential', 'curtains'],
      eraRange: [1850, 2040],
      buildingTypes: ['residential', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_curtains_pleated', params: {} },
      bounds: { width: 1.5, height: 1.9, depth: 0.14 },
      embedDepth: 0.07,
      protrusionDepth: 0.07,
      sockets: [],
      defaultColor: [0.84, 0.79, 0.72],
      roughness: 0.92,
      metalness: 0.0,
    },
    generate: () => generateIntCurtainsPleated(),
  },
  {
    manifest: {
      id: 'int_light_troffer',
      name: 'Recessed Parabolic Office Ceiling Troffer',
      category: 'interior_light',
      tags: ['modern', 'commercial', 'troffer', 'office'],
      eraRange: [1965, 2040],
      buildingTypes: ['commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_light_troffer', params: {} },
      bounds: { width: 1.2, height: 0.14, depth: 0.6 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.86, 0.88, 0.9],
      roughness: 0.35,
      metalness: 0.55,
    },
    generate: () => generateIntLightTroffer(),
  },
  {
    manifest: {
      id: 'int_light_pendant',
      name: 'Flared Dome Ceiling Pendant Light',
      category: 'interior_light',
      tags: ['historical', 'modern', 'residential', 'pendant'],
      eraRange: [1900, 2040],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: { type: 'procedural', generatorId: 'int_light_pendant', params: {} },
      bounds: { width: 0.42, height: 0.58, depth: 0.42 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.76, 0.62, 0.38],
      roughness: 0.38,
      metalness: 0.65,
    },
    generate: () => generateIntLightPendant(),
  },
  {
    manifest: {
      id: 'int_column_fluted',
      name: 'Fluted Architectural Interior Column',
      category: 'interior_column',
      tags: ['historical', 'modern', 'commercial', 'column'],
      eraRange: [1850, 2040],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: { type: 'procedural', generatorId: 'int_column_fluted', params: {} },
      bounds: { width: 0.52, height: 3.6, depth: 0.52 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.86, 0.84, 0.79],
      roughness: 0.72,
      metalness: 0.0,
    },
    generate: () => generateIntColumnFluted(),
  },
  {
    manifest: {
      id: 'int_radiator_cast',
      name: 'Cast-Iron Multi-Column Steam Radiator',
      category: 'interior_radiator',
      tags: ['historical', 'residential', 'radiator'],
      eraRange: [1880, 1975],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: { type: 'procedural', generatorId: 'int_radiator_cast', params: {} },
      bounds: { width: 0.92, height: 0.68, depth: 0.22 },
      embedDepth: 0,
      protrusionDepth: 0,
      sockets: [],
      defaultColor: [0.32, 0.33, 0.35],
      roughness: 0.55,
      metalness: 0.68,
    },
    generate: () => generateIntRadiatorCast(),
  },
];
