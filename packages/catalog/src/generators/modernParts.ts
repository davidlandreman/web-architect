import {
  CatalogAssetManifestSchema,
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
// Geometry Helpers (Right-handed Y-up, strict outward unit normals)
// ============================================================================

/**
 * Add an oriented cylindrical/frustum tube between arbitrary 3D points `p0` and `p1`.
 * Automatically computes a right-handed orthonormal frame so all side and cap normals point outward.
 */
function addTubeBetween(
  b: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  radius0: number,
  radius1 = radius0,
  segments = 10,
  cap0 = true,
  cap1 = true
): void {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return;

  const ax = dx / len;
  const ay = dy / len;
  const az = dz / len;

  // Pick a non-parallel reference vector
  const rx = Math.abs(ay) < 0.9 ? 0 : 1;
  const ry = Math.abs(ay) < 0.9 ? 1 : 0;
  const rz = 0;

  // u = normalize(ref x axis)
  let ux = ry * az - rz * ay;
  let uy = rz * ax - rx * az;
  let uz = rx * ay - ry * ax;
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;

  // v = axis x u  => (u, v, axis) is strictly right-handed (u x v = axis)
  const vx = ay * uz - az * uy;
  const vy = az * ux - ax * uz;
  const vz = ax * uy - ay * ux;

  const n = Math.max(3, segments);
  const ringPt = (base: Vec3, r: number, c: number, s: number): Vec3 => [
    base[0] + (c * ux + s * vx) * r,
    base[1] + (c * uy + s * vy) * r,
    base[2] + (c * uz + s * vz) * r,
  ];

  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const b0 = ringPt(p0, radius0, c0, s0);
    const b1 = ringPt(p0, radius0, c1, s1);
    const t0 = ringPt(p1, radius1, c0, s0);
    const t1 = ringPt(p1, radius1, c1, s1);

    if (radius0 > 1e-6 && radius1 > 1e-6) {
      b.addQuad(b0, b1, t1, t0);
    } else if (radius0 <= 1e-6 && radius1 > 1e-6) {
      b.addFlatTri(p0, t1, t0);
    } else if (radius0 > 1e-6 && radius1 <= 1e-6) {
      b.addFlatTri(b0, b1, p1);
    }

    if (cap1 && radius1 > 1e-6) {
      b.addFlatTri(p1, t0, t1);
    }
    if (cap0 && radius0 > 1e-6) {
      b.addFlatTri(p0, b1, b0);
    }
  }
}

/** Add a horizontal cylinder aligned along the X axis from `x0` to `x1`. */
function addCylinderX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  r0: number,
  r1 = r0,
  segments = 10,
  cap0 = true,
  cap1 = true
): void {
  addTubeBetween(b, [x0, cy, cz], [x1, cy, cz], r0, r1, segments, cap0, cap1);
}

/** Add a horizontal cylinder aligned along the Z axis from `z0` to `z1`. */
function addCylinderZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  r0: number,
  r1 = r0,
  segments = 10,
  cap0 = true,
  cap1 = true
): void {
  addTubeBetween(b, [cx, cy, z0], [cx, cy, z1], r0, r1, segments, cap0, cap1);
}

/**
 * Extrude a convex 2D polygon in XZ from `y0` to `y1` (`y1 > y0`) with auto-oriented outward normals.
 */
function addExtrudedConvexY(
  b: MeshBuilder,
  y0: number,
  y1: number,
  polyInput: readonly Vec2[]
): void {
  if (polyInput.length < 3 || y1 <= y0 + 1e-6) return;
  let signed2 = 0;
  for (let i = 0; i < polyInput.length; i++) {
    const a = polyInput[i];
    const c = polyInput[(i + 1) % polyInput.length];
    signed2 += a[0] * c[1] - c[0] * a[1];
  }
  // Top face (+Y) needs (dz0*dx1 - dx0*dz1) > 0, which corresponds to signed2 < 0
  const poly = signed2 > 0 ? [...polyInput].reverse() : polyInput;

  let cx = 0;
  let cz = 0;
  for (const p of poly) {
    cx += p[0];
    cz += p[1];
  }
  cx /= poly.length;
  cz /= poly.length;

  for (let i = 0; i < poly.length; i++) {
    const p0 = poly[i];
    const p1 = poly[(i + 1) % poly.length];
    // Side quad
    b.addQuad([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]]);
    // Top cap (+Y)
    b.addFlatTri([cx, y1, cz], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]]);
    // Bottom cap (-Y)
    b.addFlatTri([cx, y0, cz], [p1[0], y0, p1[1]], [p0[0], y0, p0[1]]);
  }
}

/**
 * Extrude a convex 2D polygon in YZ from `x0` to `x1` (`x1 > x0`) with auto-oriented outward normals.
 */
function addExtrudedConvexX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  polyInput: readonly Vec2[]
): void {
  if (polyInput.length < 3 || x1 <= x0 + 1e-6) return;
  let signed2 = 0;
  for (let i = 0; i < polyInput.length; i++) {
    const a = polyInput[i];
    const c = polyInput[(i + 1) % polyInput.length];
    signed2 += a[0] * c[1] - c[0] * a[1];
  }
  // +X cap needs (dy0*dz1 - dz0*dy1) > 0 => signed2 > 0
  const poly = signed2 < 0 ? [...polyInput].reverse() : polyInput;

  let cy = 0;
  let cz = 0;
  for (const p of poly) {
    cy += p[0];
    cz += p[1];
  }
  cy /= poly.length;
  cz /= poly.length;

  for (let i = 0; i < poly.length; i++) {
    const p0 = poly[i];
    const p1 = poly[(i + 1) % poly.length];
    // Side quad
    b.addQuad([x1, p0[0], p0[1]], [x0, p0[0], p0[1]], [x0, p1[0], p1[1]], [x1, p1[0], p1[1]]);
    // +X cap
    b.addFlatTri([x1, cy, cz], [x1, p0[0], p0[1]], [x1, p1[0], p1[1]]);
    // -X cap
    b.addFlatTri([x0, cy, cz], [x0, p1[0], p1[1]], [x0, p0[0], p0[1]]);
  }
}

/** Add a crisp architectural hex bolt (with optional washer) protruding along +Z from `zBase`. */
function addHexBoltZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  zBase: number,
  headRadius: number,
  headDepth: number,
  washerRadius = headRadius * 1.38,
  washerDepth = headDepth * 0.28
): void {
  if (washerDepth > 1e-5 && washerRadius > headRadius) {
    addCylinderZ(b, cx, cy, zBase, zBase + washerDepth, washerRadius, washerRadius, 8, false, true);
  }
  addCylinderZ(
    b,
    cx,
    cy,
    zBase + washerDepth,
    zBase + washerDepth + headDepth,
    headRadius,
    headRadius * 0.94,
    6,
    false,
    true
  );
}

/** Add a recessed perimeter rectangular picture-frame (4 solid strips) around an open bay. */
function addRectFrameStrips(
  b: MeshBuilder,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  barWidth: number,
  bevel = 0
): void {
  const d = z1 - z0;
  const cz = (z0 + z1) * 0.5;
  const bw = Math.min(barWidth, (x1 - x0) * 0.4, (y1 - y0) * 0.4);
  if (bevel > 1e-4) {
    // Bottom & top full span
    b.addBeveledBox((x0 + x1) * 0.5, y0 + bw * 0.5, cz, x1 - x0, bw, d, bevel);
    b.addBeveledBox((x0 + x1) * 0.5, y1 - bw * 0.5, cz, x1 - x0, bw, d, bevel);
    // Left & right between top and bottom
    const innerH = y1 - y0 - bw * 2;
    if (innerH > 1e-4) {
      const cy = (y0 + y1) * 0.5;
      b.addBeveledBox(x0 + bw * 0.5, cy, cz, bw, innerH, d, bevel);
      b.addBeveledBox(x1 - bw * 0.5, cy, cz, bw, innerH, d, bevel);
    }
  } else {
    b.addBox(x0, y0, z0, x1, y0 + bw, z1);
    b.addBox(x0, y1 - bw, z0, x1, y1, z1);
    b.addBox(x0, y0 + bw, z0, x0 + bw, y1 - bw, z1);
    b.addBox(x1 - bw, y0 + bw, z0, x1, y1 - bw, z1);
  }
}

// ============================================================================
// 1. curtain_mod_office
// ============================================================================

function generateCurtainModOffice(): RawMeshData {
  const b = new MeshBuilder();
  const w = 3.0;
  const h = 2.8;
  const hw = w * 0.5;
  const zBack = -0.1;
  const zFront = 0.16;

  // Vertical mullion positions: left & right perimeter mullions + center subdivision fin
  const addVerticalMullion = (cx: number, halfW: number, noseZ: number, fullDepth = true) => {
    // Structural aluminum back-box embedded in wall
    b.addBox(cx - halfW, 0, zBack, cx + halfW, h, 0.014);

    // Recessed thermal-break polyamide channel (narrower waist creating crisp shadow reveal)
    const tbW = halfW * 0.58;
    b.addBox(cx - tbW, 0.01, 0.014, cx + tbW, h - 0.01, 0.036);

    // Exterior beveled pressure plate
    b.addBeveledBox(cx, h * 0.5, 0.052, halfW * 2.02, h - 0.004, 0.032, 0.005);

    // Deep tapered extruded aluminum nose-cap fin
    const finHalfBase = halfW * 0.78;
    const finHalfTip = halfW * (fullDepth ? 0.48 : 0.42);
    const finProfile: Vec2[] = [
      [cx - finHalfBase, 0.066],
      [cx + finHalfBase, 0.066],
      [cx + finHalfTip, noseZ - 0.008],
      [cx + finHalfTip * 0.72, noseZ],
      [cx - finHalfTip * 0.72, noseZ],
      [cx - finHalfTip, noseZ - 0.008],
    ];
    addExtrudedConvexY(b, 0.008, h - 0.008, finProfile);
  };

  // Left & right perimeter deep nose-cap mullions (stay strictly within [-1.5, +1.5])
  addVerticalMullion(-hw + 0.042, 0.042, zFront, true);
  addVerticalMullion(hw - 0.042, 0.042, zFront, true);

  // Center subdivision fin (slightly slimmer, projecting crisply)
  addVerticalMullion(0, 0.034, 0.145, false);

  // Top head & bottom sill perimeter extrusions with thermal-break channel
  const innerX0 = -hw + 0.084;
  const innerX1 = hw - 0.084;
  const spanW = innerX1 - innerX0;

  // Bottom sill extrusion (y = 0..0.088)
  b.addBox(innerX0, 0, zBack, innerX1, 0.088, 0.014);
  b.addBox(innerX0, 0.018, 0.014, innerX1, 0.070, 0.034); // thermal break
  b.addBeveledBox(0, 0.044, 0.058, spanW, 0.084, 0.048, 0.006);
  // Subtle lower drip-flange accent along sill front
  b.addBox(innerX0, 0.006, 0.074, innerX1, 0.022, 0.092);

  // Top head extrusion (y = 2.712..2.80)
  b.addBox(innerX0, h - 0.088, zBack, innerX1, h, 0.014);
  b.addBox(innerX0, h - 0.070, 0.014, innerX1, h - 0.018, 0.034); // thermal break
  b.addBeveledBox(0, h - 0.044, 0.062, spanW, 0.084, 0.056, 0.006);
  // Top projecting weather-drip brow
  b.addBox(innerX0, h - 0.020, 0.084, innerX1, h - 0.004, 0.108);

  // Intermediate horizontal transom with shadow-box flange (centered at y = 2.04)
  const transomY = 2.04;
  const transomH = 0.092;
  const baySpans: [number, number][] = [
    [innerX0, -0.034],
    [0.034, innerX1],
  ];
  for (const [bx0, bx1] of baySpans) {
    const bw = bx1 - bx0;
    const bcx = (bx0 + bx1) * 0.5;
    // Embedded transom box
    b.addBox(bx0, transomY - transomH * 0.5, zBack + 0.01, bx1, transomY + transomH * 0.5, 0.014);
    // Thermal-break neck
    b.addBox(bx0, transomY - 0.026, 0.014, bx1, transomY + 0.026, 0.034);
    // Upper & lower recessed shadow-box flanges creating crisp architectural reveal grooves
    b.addBox(bx0, transomY + 0.034, 0.024, bx1, transomY + 0.052, 0.082);
    b.addBox(bx0, transomY - 0.052, 0.024, bx1, transomY - 0.034, 0.082);
    // Recessed central shadow-box cove plate
    b.addBox(bx0, transomY - 0.034, 0.034, bx1, transomY + 0.034, 0.056);
    // Projecting beveled transom nose bar
    b.addBeveledBox(bcx, transomY, 0.092, bw - 0.008, 0.044, 0.068, 0.006);
  }

  // Perimeter glazing gasket beads framing all 4 glass bays (2 lower vision + 2 upper clerestory)
  const lowerY0 = 0.088;
  const lowerY1 = transomY - 0.052;
  const upperY0 = transomY + 0.052;
  const upperY1 = h - 0.088;

  for (const [bx0, bx1] of baySpans) {
    // Exterior EPDM gasket glazing stop frame
    addRectFrameStrips(b, bx0, bx1, lowerY0, lowerY1, 0.010, 0.028, 0.016, 0);
    addRectFrameStrips(b, bx0, bx1, upperY0, upperY1, 0.010, 0.028, 0.016, 0);
    // Interior glazing stop trim bead
    addRectFrameStrips(b, bx0, bx1, lowerY0, lowerY1, -0.026, -0.012, 0.014, 0);
    addRectFrameStrips(b, bx0, bx1, upperY0, upperY1, -0.026, -0.012, 0.014, 0);
  }

  // Corner & intersection pressure-plate bolts (hex fasteners seated on pressure plate pockets)
  const boltJunctionsY = [0.044, transomY, h - 0.044];
  const boltXs = [
    -hw + 0.096,
    -0.052,
    0.052,
    hw - 0.096,
  ];
  for (const by of boltJunctionsY) {
    for (const bx of boltXs) {
      // Recessed clip pad + visible hex bolt head
      b.addBox(bx - 0.016, by - 0.018, 0.064, bx + 0.016, by + 0.018, 0.086);
      addHexBoltZ(b, bx, by, 0.086, 0.0085, 0.009, 0.012, 0.003);
    }
  }

  return b.build();
}

// ============================================================================
// 2. curtain_mod_lobby
// ============================================================================

function generateCurtainModLobby(): RawMeshData {
  const b = new MeshBuilder();
  const w = 3.2;
  const h = 4.8;
  const hw = w * 0.5;
  const zBack = -0.12;
  const zFront = 0.22;

  // Anodized base shoe channel (y = 0..0.14)
  // Heavy solid base plate + front & back glazing channel walls leaving central glass pocket
  b.addBox(-hw, 0, -0.07, hw, 0.032, 0.075);
  b.addBeveledBox(0, 0.082, 0.056, w, 0.112, 0.044, 0.006); // exterior shoe wall
  b.addBox(-hw, 0.026, -0.068, hw, 0.138, -0.024); // interior shoe wall
  // Beveled flashing cap & weather-seal lips at shoe top
  b.addBox(-hw + 0.01, 0.132, 0.022, hw - 0.01, 0.146, 0.078);
  b.addBox(-hw + 0.01, 0.132, -0.068, hw - 0.01, 0.146, -0.016);

  // Top structural head channel (y = 4.67..4.80)
  b.addBox(-hw, h - 0.036, -0.08, hw, h, 0.085);
  b.addBeveledBox(0, h - 0.082, 0.058, w, 0.104, 0.046, 0.006);
  b.addBox(-hw, h - 0.134, -0.071, hw, h - 0.030, -0.025);

  // Heavy extruded vertical knife-edge fins at left, center, right (strictly within [-1.60, +1.60])
  const finXs = [-hw + 0.052, 0, hw - 0.052];
  for (const fx of finXs) {
    // Aerodynamic knife-edge fin profile spanning z = -0.12 to +0.22
    const profile: Vec2[] = [
      [fx - 0.036, zBack],
      [fx + 0.036, zBack],
      [fx + 0.040, -0.02],
      [fx + 0.028, 0.09],
      [fx + 0.011, zFront],
      [fx - 0.011, zFront],
      [fx - 0.028, 0.09],
      [fx - 0.040, -0.02],
    ];
    addExtrudedConvexY(b, 0.024, h - 0.024, profile);

    // Base & head structural steel clamping shoes gripping each fin
    b.addBox(fx - 0.047, 0.09, -0.08, fx + 0.047, 0.23, 0.16);
    b.addBox(fx - 0.047, h - 0.23, -0.08, fx + 0.047, h - 0.09, 0.16);
    // Clamping side bolts (clamped strictly inside [-hw, +hw])
    const boltX0 = Math.max(-hw, fx - 0.052);
    const boltX1 = Math.min(hw, fx + 0.052);
    addCylinderX(b, boltX0, boltX1, 0.19, 0.09, 0.010, 0.010, 6, true, true);
    addCylinderX(b, boltX0, boltX1, h - 0.19, 0.09, 0.010, 0.010, 6, true, true);
  }

  // Horizontal tie-rod tension struts at two intermediate structural tiers
  const tierYs = [1.62, 3.22];
  const strutZ = 0.145;
  const bayPairs: [number, number][] = [
    [finXs[0], finXs[1]],
    [finXs[1], finXs[2]],
  ];

  for (const ty of tierYs) {
    for (const [xA, xB] of bayPairs) {
      const midX = (xA + xB) * 0.5;
      // Main stainless tension rod
      addCylinderX(b, xA + 0.042, xB - 0.042, ty, strutZ, 0.014, 0.014, 6, false, false);
      // Machined center turnbuckle sleeve
      addCylinderX(b, midX - 0.095, midX + 0.095, ty, strutZ, 0.023, 0.023, 6, true, true);
      // Clevis fork collars at each fin end
      addCylinderX(b, xA + 0.024, xA + 0.072, ty, strutZ, 0.022, 0.018, 6, false, true);
      addCylinderX(b, xB - 0.072, xB - 0.024, ty, strutZ, 0.018, 0.022, 6, true, false);
    }
  }

  // Stainless steel spider-fitting arms & circular point-fixings (routels)
  const addSpiderNode = (fx: number, ny: number, dirLeft: boolean, dirRight: boolean) => {
    // Central machined spider hub boss clamped around the knife-edge fin
    b.addBox(fx - 0.037, ny - 0.044, 0.065, fx + 0.037, ny + 0.044, 0.175);

    const xDirs: number[] = [];
    if (dirLeft) xDirs.push(-1);
    if (dirRight) xDirs.push(1);

    const armDX = 0.155;
    const armDY = 0.145;
    const glassZ = 0.016; // exterior glass plane for point-fixing routels

    for (const sx of xDirs) {
      for (const sy of [-1, 1]) {
        const pHub: Vec3 = [fx + sx * 0.026, ny + sy * 0.016, 0.125];
        const pTip: Vec3 = [fx + sx * armDX, ny + sy * armDY, 0.068];
        // Tapered forged stainless spider arm
        addTubeBetween(b, pHub, pTip, 0.016, 0.011, 4, false, true);

        // Articulated point-fixing pin connecting arm tip to glass
        addCylinderZ(b, pTip[0], pTip[1], glassZ - 0.018, pTip[2] + 0.012, 0.012, 0.012, 6, true, true);

        // Circular stainless point-fixing rosette (chamfered routel disc) on exterior face of glass
        addCylinderZ(b, pTip[0], pTip[1], glassZ, glassZ + 0.015, 0.036, 0.031, 8, false, true);
      }
    }
  };

  for (const ty of tierYs) {
    addSpiderNode(finXs[0], ty, false, true); // Left fin: 2-arm inward spider
    addSpiderNode(finXs[1], ty, true, true);  // Center fin: 4-arm full spider
    addSpiderNode(finXs[2], ty, true, false); // Right fin: 2-arm inward spider
  }

  return b.build();
}

// ============================================================================
// 3. win_mod_casement
// ============================================================================

function generateWinModCasement(): RawMeshData {
  const b = new MeshBuilder();
  const w = 1.5;
  const h = 2.0;
  const hw = w * 0.5;
  const zBack = -0.22;
  const zFront = 0.12;

  // 1. Projecting beveled metal shadow-box surround (z = -0.02 to +0.12)
  const surroundT = 0.044;
  // Left & right projecting surround blades
  b.addBeveledBox(-hw + surroundT * 0.5, h * 0.5 + 0.02, 0.05, surroundT, h - 0.04, 0.14, 0.006);
  b.addBeveledBox(hw - surroundT * 0.5, h * 0.5 + 0.02, 0.05, surroundT, h - 0.04, 0.14, 0.006);
  // Top projecting head surround blade with crisp drip-edge lip
  b.addBeveledBox(0, h - surroundT * 0.5, 0.05, w, surroundT, 0.14, 0.006);
  b.addBox(-hw + 0.006, h - surroundT - 0.010, 0.095, hw - 0.006, h - surroundT + 0.004, zFront);

  // Subtle exterior perimeter shadow-reveal flange seated against wall plane (z = -0.01..+0.015)
  addRectFrameStrips(b, -hw + 0.004, hw - 0.004, 0.048, h - 0.004, -0.015, 0.015, 0.014, 0);

  // 2. Sloped drip sill with undercut drip nose, end dams & weep slots (y = 0..0.064)
  const sillProfileYZ: Vec2[] = [
    [0.054, -0.06],     // inner sill back top
    [0.052, 0.015],     // sill slope start
    [0.032, zFront],    // outer sloped nose top
    [0.010, zFront],    // vertical front fascia of sill nose
    [0.010, zFront - 0.018], // undercut drip kerf return
    [0.020, zFront - 0.022], // drip groove step
    [0.020, -0.06],     // underside back
  ];
  addExtrudedConvexX(b, -hw, hw, sillProfileYZ);
  // Sill support sub-base & thermal seal back block
  b.addBox(-hw + 0.01, 0.00, zBack, hw - 0.01, 0.054, -0.06);
  // Left & right sill end-dam cheeks
  b.addBox(-hw, 0.030, 0.00, -hw + 0.016, 0.076, zFront - 0.006);
  b.addBox(hw - 0.016, 0.030, 0.00, hw, 0.076, zFront - 0.006);
  // 3 recessed drainage weep-slot hoods along the sill riser
  for (const wx of [-0.42, 0.0, 0.42]) {
    b.addBeveledBox(wx, 0.062, 0.020, 0.052, 0.016, 0.022, 0.003);
  }

  // 3. Deep recessed wall-jamb liner & thermally-broken outer aluminum window frame
  const jX0 = -hw + surroundT;
  const jX1 = hw - surroundT;
  const jY0 = 0.054;
  const jY1 = h - surroundT;

  // Full-depth recessed reveal liner (z = -0.22..-0.02)
  addRectFrameStrips(b, jX0, jX1, jY0, jY1, zBack, -0.02, 0.026, 0);

  // Main thermally-broken outer frame inside liner (z = -0.17..-0.045)
  const fX0 = jX0 + 0.022;
  const fX1 = jX1 - 0.022;
  const fY0 = jY0 + 0.022;
  const fY1 = jY1 - 0.022;
  addRectFrameStrips(b, fX0, fX1, fY0, fY1, -0.17, -0.048, 0.046, 0.005);
  // Thermal-break perimeter reveal channel step
  addRectFrameStrips(b, fX0 + 0.038, fX1 - 0.038, fY0 + 0.038, fY1 - 0.038, -0.115, -0.088, 0.016, 0);

  // 4. Asymmetrical vertical mullion (offset at x = +0.16 => wider left picture sash, narrower right casement)
  const mulX = 0.16;
  const mulHW = 0.028;
  b.addBeveledBox(mulX, (fY0 + fY1) * 0.5, -0.105, mulHW * 2, fY1 - fY0 - 0.08, 0.118, 0.005);
  // Exterior mullion cap ridge
  b.addBeveledBox(mulX, (fY0 + fY1) * 0.5, -0.042, 0.038, fY1 - fY0 - 0.08, 0.024, 0.004);

  // 5. Recessed dual casement sashes (separate mitered frames inside left & right bays)
  const sY0 = fY0 + 0.046;
  const sY1 = fY1 - 0.046;

  // Left wider fixed/tilt sash
  const lX0 = fX0 + 0.046;
  const lX1 = mulX - mulHW;
  addRectFrameStrips(b, lX0, lX1, sY0, sY1, -0.145, -0.072, 0.044, 0.005);
  // Inner crisp glazing bead step
  addRectFrameStrips(b, lX0 + 0.040, lX1 - 0.040, sY0 + 0.040, sY1 - 0.040, -0.122, -0.092, 0.015, 0);

  // Right operable casement sash (slightly stepped forward for realistic operable overlap)
  const rX0 = mulX + mulHW;
  const rX1 = fX1 - 0.046;
  addRectFrameStrips(b, rX0, rX1, sY0, sY1, -0.135, -0.058, 0.048, 0.005);
  addRectFrameStrips(b, rX0 + 0.044, rX1 - 0.044, sY0 + 0.044, sY1 - 0.044, -0.112, -0.082, 0.015, 0);

  // Subtle architectural hinge barrels on the right outer sash jamb
  for (const hy of [sY0 + 0.22, sY1 - 0.22]) {
    b.addCylinder(rX1 - 0.008, -0.052, hy - 0.042, hy + 0.042, 0.009, 0.009, 8, true, true);
  }

  // 6. Minimalist lever handle on right casement meeting stile (visible both exterior/interior side)
  const handleX = rX0 + 0.024;
  const handleY = 0.96;
  // Exterior architectural casement handle & slim escutcheon
  b.addBeveledBox(handleX, handleY, -0.050, 0.024, 0.092, 0.016, 0.003);
  addCylinderZ(b, handleX, handleY + 0.018, -0.045, -0.008, 0.009, 0.008, 8, false, true);
  // Minimalist flat-bar L-lever pointing cleanly downward
  b.addBeveledBox(handleX, handleY - 0.036, -0.008, 0.016, 0.118, 0.014, 0.003);

  // Matching interior lever handle (visible through glass)
  b.addBeveledBox(handleX, handleY, -0.142, 0.024, 0.092, 0.014, 0.003);
  addCylinderZ(b, handleX, handleY + 0.018, -0.175, -0.142, 0.008, 0.009, 8, true, false);
  b.addBeveledBox(handleX, handleY - 0.036, -0.178, 0.016, 0.118, 0.014, 0.003);

  return b.build();
}

// ============================================================================
// 4. door_mod_entrance
// ============================================================================

function generateDoorModEntrance(): RawMeshData {
  const b = new MeshBuilder();
  const w = 2.1;
  const h = 2.8;
  const hw = w * 0.5;
  const zBack = -0.18;

  // 1. Brushed aluminum ADA threshold plate with anti-slip ribs (y = 0..0.026)
  const threshProfileYZ: Vec2[] = [
    [0.0, zBack],
    [0.014, zBack],
    [0.024, -0.11],
    [0.024, 0.06],
    [0.010, 0.115],
    [0.0, 0.12],
  ];
  addExtrudedConvexX(b, -hw, hw, threshProfileYZ);
  // 5 crisp anti-slip traction ribs along the threshold deck
  for (let i = 0; i < 5; i++) {
    const rz = -0.085 + i * 0.034;
    b.addBox(-hw + 0.06, 0.023, rz - 0.004, hw - 0.06, 0.027, rz + 0.004);
  }

  // 2. Heavy anodized outer portal frame (jambs + header) with projecting exterior casing
  const jambW = 0.068;
  // Left & right full-depth jambs
  b.addBox(-hw, 0.024, zBack, -hw + jambW, h, 0.04);
  b.addBox(hw - jambW, 0.024, zBack, hw, h, 0.04);
  // Exterior projecting casing fins with shadow reveal groove
  b.addBeveledBox(-hw + 0.026, h * 0.5, 0.056, 0.052, h, 0.048, 0.005);
  b.addBeveledBox(hw - 0.026, h * 0.5, 0.056, 0.052, h, 0.048, 0.005);

  // Top head frame bar
  const innerX0 = -hw + jambW;
  const innerX1 = hw - jambW;
  const innerW = innerX1 - innerX0;
  b.addBox(-hw, h - 0.072, zBack, hw, h, 0.04);
  b.addBeveledBox(0, h - 0.028, 0.062, w, 0.056, 0.062, 0.005);

  // 3. Overhead transom bar (y = 2.18..2.29) & recessed door-closer housing
  const transomY0 = 2.18;
  const transomY1 = 2.29;
  const transomMidY = (transomY0 + transomY1) * 0.5;
  b.addBox(innerX0, transomY0, -0.16, innerX1, transomY1, 0.03);
  // Projecting transom drip/accent trim lip on exterior
  b.addBeveledBox(0, transomMidY, 0.045, innerW, 0.068, 0.042, 0.005);

  // Overhead transom glass perimeter stops (above transom bar, y = 2.29..2.728)
  addRectFrameStrips(b, innerX0, innerX1, transomY1, h - 0.072, -0.075, -0.035, 0.022, 0);
  // Center slender transom divider mullion
  b.addBeveledBox(0, (transomY1 + h - 0.072) * 0.5, -0.055, 0.036, h - 0.072 - transomY1, 0.084, 0.004);

  // Recessed twin overhead door-closer housings & slide tracks integrated under transom bar
  for (const side of [-1, 1]) {
    // Closer body cassette recessed into interior/underside of transom header
    b.addBeveledBox(side * 0.54, transomY0 + 0.022, -0.115, 0.34, 0.052, 0.056, 0.005);
    // Closer track arm channel + spindle pin
    b.addBox(side * 0.36 - 0.14, transomY0 - 0.012, -0.088, side * 0.36 + 0.14, transomY0 + 0.004, -0.062);
    addTubeBetween(
      b,
      [side * 0.64, transomY0 - 0.004, -0.105],
      [side * 0.42, transomY0 - 0.008, -0.074],
      0.007,
      0.007,
      6,
      true,
      true
    );
  }

  // 4. Double glass-entry door leaves (left & right)
  const doorY0 = 0.030;
  const doorY1 = transomY0 - 0.010;
  const doorZ0 = -0.095;
  const doorZ1 = -0.025;
  const doorCZ = (doorZ0 + doorZ1) * 0.5;
  const doorD = doorZ1 - doorZ0;
  const stileW = 0.066;
  const kickH = 0.245;
  const topRailH = 0.074;

  const leaves: [number, number, number][] = [
    [innerX0 + 0.006, -0.007, -1], // Left leaf
    [0.007, innerX1 - 0.006, 1],   // Right leaf
  ];

  for (const [lx0, lx1, side] of leaves) {
    const lw = lx1 - lx0;
    const lcx = (lx0 + lx1) * 0.5;

    // Outer & inner vertical stiles
    b.addBeveledBox(lx0 + stileW * 0.5, (doorY0 + doorY1) * 0.5, doorCZ, stileW, doorY1 - doorY0, doorD, 0.004);
    b.addBeveledBox(lx1 - stileW * 0.5, (doorY0 + doorY1) * 0.5, doorCZ, stileW, doorY1 - doorY0, doorD, 0.004);

    // Tall heavy-duty bottom kick rail with raised protective kickplate panels
    b.addBox(lx0 + stileW - 0.002, doorY0, doorZ0, lx1 - stileW + 0.002, doorY0 + kickH, doorZ1);
    b.addBeveledBox(lcx, doorY0 + kickH * 0.48, doorZ1 + 0.004, lw - 0.024, kickH - 0.032, 0.008, 0.002);
    b.addBox(lx0 + 0.012, doorY0 + 0.016, doorZ0 - 0.008, lx1 - 0.012, doorY0 + kickH - 0.016, doorZ0);

    // Slim top rail
    b.addBox(lx0 + stileW - 0.002, doorY1 - topRailH, doorZ0, lx1 - stileW + 0.002, doorY1, doorZ1);

    // Perimeter glazing stop beads around the door glass opening
    addRectFrameStrips(
      b,
      lx0 + stileW,
      lx1 - stileW,
      doorY0 + kickH,
      doorY1 - topRailH,
      doorZ0 + 0.012,
      doorZ1 - 0.012,
      0.016,
      0
    );

    // Continuous architectural pivot hinge knuckles on the jamb edge
    const hingeX = side < 0 ? lx0 + 0.004 : lx1 - 0.004;
    for (const hy of [0.22, 1.10, 1.98]) {
      b.addCylinder(hingeX, doorZ1 + 0.002, hy - 0.055, hy + 0.055, 0.011, 0.011, 6, true, true);
    }
  }

  // Center meeting-stile astragal weather-seal bar
  b.addBox(-0.007, doorY0, doorZ0 + 0.015, 0.007, doorY1, doorZ1 + 0.006);

  // 5. Full-height cylindrical stainless steel push/pull bars with standoffs
  const pullY0 = 0.34;
  const pullY1 = 2.02;
  const pullZ = 0.118; // radius 0.018 => outer edge at z = 0.136 <= 0.14
  const pullR = 0.018;

  for (const side of [-1, 1]) {
    const px = side * 0.115;
    // Full-height exterior tubular vertical pull bar with chamfered end-caps
    b.addCylinder(px, pullZ, pullY0, pullY1, pullR, pullR, 10, false, false);
    b.addCylinder(px, pullZ, pullY1, pullY1 + 0.008, pullR, pullR * 0.72, 10, false, true);
    b.addCylinder(px, pullZ, pullY0 - 0.008, pullY0, pullR * 0.72, pullR, 10, true, false);

    // 3 horizontal cylindrical standoffs + circular escutcheon rosettes
    for (const sy of [pullY0 + 0.10, (pullY0 + pullY1) * 0.5, pullY1 - 0.10]) {
      addCylinderZ(b, px, sy, doorZ1, pullZ - pullR * 0.5, 0.012, 0.012, 6, false, false);
      addCylinderZ(b, px, sy, doorZ1, doorZ1 + 0.010, 0.025, 0.023, 8, false, true);
    }

    // Matching interior horizontal push bar (visible through glass)
    const bx0 = side < 0 ? innerX0 + 0.11 : 0.11;
    const bx1 = side < 0 ? -0.11 : innerX1 - 0.11;
    addCylinderX(b, bx0, bx1, 1.04, -0.155, 0.015, 0.015, 6, true, true);
    addCylinderZ(b, bx0 + 0.04, 1.04, -0.155, doorZ0, 0.011, 0.011, 6, false, false);
    addCylinderZ(b, bx1 - 0.04, 1.04, -0.155, doorZ0, 0.011, 0.011, 6, false, false);
  }

  // Mortise lock cylinder escutcheon on right meeting stile
  addCylinderZ(b, 0.042, 0.96, doorZ1, doorZ1 + 0.014, 0.018, 0.017, 8, false, true);

  return b.build();
}

// ============================================================================
// 5. balc_rail_mod_glass
// ============================================================================

function generateBalcRailModGlass(): RawMeshData {
  const b = new MeshBuilder();
  const w = 2.2;
  const hw = w * 0.5;
  const glassZ = 0.056; // central glazing plane within [0..0.12]

  // 1. Heavy extruded bottom U-channel shoe (y = 0..0.115, z = 0.008..0.104)
  // Base mounting flange
  b.addBox(-hw, 0.0, glassZ - 0.048, hw, 0.024, glassZ + 0.048);
  // Front & back vertical U-channel walls creating an authentic open glass glazing slot
  b.addBeveledBox(0, 0.068, glassZ + 0.028, w, 0.094, 0.032, 0.005);
  b.addBox(-hw, 0.021, glassZ - 0.044, hw, 0.115, glassZ - 0.012);
  // Wedge EPDM gasket strips along top of U-channel slot
  b.addBox(-hw + 0.006, 0.108, glassZ + 0.009, hw - 0.006, 0.122, glassZ + 0.018);
  b.addBox(-hw + 0.006, 0.108, glassZ - 0.018, hw - 0.006, 0.122, glassZ - 0.009);
  // Shoe end-cap plates
  b.addBox(-hw, 0.020, glassZ - 0.044, -hw + 0.010, 0.115, glassZ + 0.044);
  b.addBox(hw - 0.010, 0.020, glassZ - 0.044, hw, 0.115, glassZ + 0.044);

  // Visible anchor bolts along base flange lip
  for (const ax of [-0.92, -0.46, 0.0, 0.46, 0.92]) {
    b.addCylinder(ax, glassZ + 0.038, 0.022, 0.032, 0.008, 0.007, 6, false, true);
  }

  // 2. Beveled stainless stanchion posts (3 posts: left, center, right)
  const postXs = [-hw + 0.055, 0.0, hw - 0.055];
  const postTopY = 0.995;

  for (const px of postXs) {
    // Main beveled rectangular stainless post
    b.addBeveledBox(px, (0.020 + postTopY) * 0.5, glassZ, 0.044, postTopY - 0.020, 0.054, 0.006);
    // Heavy base reinforcement collar seated over U-channel
    b.addBox(px - 0.036, 0.020, glassZ - 0.048, px + 0.036, 0.156, glassZ + 0.048);
    // Top post cap finial
    b.addBox(px - 0.024, postTopY, glassZ - 0.029, px + 0.024, postTopY + 0.012, glassZ + 0.029);
  }

  // 3. Circular stainless glass clamp pucks (spider-style round point clamps on stanchions)
  const clampYs = [0.30, 0.80];
  const clampSites: { postX: number; side: number }[] = [
    { postX: postXs[0], side: 1 },
    { postX: postXs[1], side: -1 },
    { postX: postXs[1], side: 1 },
    { postX: postXs[2], side: -1 },
  ];

  for (const cy of clampYs) {
    for (const site of clampSites) {
      const puckX = site.postX + site.side * 0.058;
      // Horizontal machined clamp arm joining stanchion to puck
      addCylinderX(
        b,
        Math.min(site.postX + site.side * 0.018, puckX),
        Math.max(site.postX + site.side * 0.018, puckX),
        cy,
        glassZ,
        0.011,
        0.011,
        6,
        false,
        false
      );
      // Circular front & back chamfered clamp pucks sandwiching the glass plane
      addCylinderZ(b, puckX, cy, glassZ + 0.008, glassZ + 0.028, 0.026, 0.022, 8, false, true);
      addCylinderZ(b, puckX, cy, glassZ - 0.028, glassZ - 0.008, 0.022, 0.026, 8, true, false);
    }
  }

  // 4. Cylindrical offset top handrail with bent standoffs
  // Handrail centered at y = 1.055, z = 0.096, r = 0.022 => maxY = 1.077 <= 1.08, maxZ = 0.118 <= 0.12
  const railY = 1.055;
  const railZ = 0.096;
  const railR = 0.022;
  addCylinderX(b, -hw + 0.008, hw - 0.008, railY, railZ, railR, railR, 10, false, false);
  // Domed/chamfered end-caps flush to [-1.10, +1.10]
  addCylinderX(b, -hw, -hw + 0.008, railY, railZ, railR * 0.72, railR, 10, true, false);
  addCylinderX(b, hw - 0.008, hw, railY, railZ, railR, railR * 0.72, 10, false, true);

  // Bent stainless standoffs from each stanchion top forward & up to the offset handrail
  for (const px of postXs) {
    const pBase: Vec3 = [px, postTopY - 0.022, glassZ + 0.022];
    const pElbow: Vec3 = [px, postTopY + 0.002, railZ];
    const pSaddle: Vec3 = [px, railY - railR + 0.004, railZ];

    // Base rosette on stanchion front
    addCylinderZ(b, px, postTopY - 0.022, glassZ + 0.020, glassZ + 0.032, 0.015, 0.014, 6, false, true);
    // Angled horizontal-forward arm to elbow
    addTubeBetween(b, pBase, pElbow, 0.009, 0.009, 6, false, true);
    // Vertical neck up from elbow into rail saddle
    addTubeBetween(b, pElbow, pSaddle, 0.009, 0.010, 6, true, false);
    // Curved saddle bracket plate gripping underside of handrail
    b.addBox(px - 0.021, railY - railR - 0.006, railZ - 0.016, px + 0.021, railY - railR + 0.006, railZ + 0.016);
  }

  // 5. Intermediate horizontal tension cable/rod accents (3 taut exterior stainless cables)
  const cableZ = 0.096;
  const cableYs = [0.43, 0.56, 0.69];
  for (const cy of cableYs) {
    // Continuous tension rod across module
    addCylinderX(b, postXs[0] + 0.01, postXs[2] - 0.01, cy, cableZ, 0.005, 0.005, 6, false, false);
    // Offset standoff brackets & swage terminal sleeves at each stanchion post
    for (let i = 0; i < postXs.length; i++) {
      const px = postXs[i];
      addCylinderZ(b, px, cy, glassZ + 0.024, cableZ + 0.004, 0.007, 0.007, 6, false, true);
      const swageHalf = i === 1 ? 0.018 : 0.028;
      addCylinderX(b, px - swageHalf, px + swageHalf, cy, cableZ, 0.009, 0.009, 6, true, true);
    }
  }

  return b.build();
}

// ============================================================================
// 6. cornice_bracket_mod
// ============================================================================

function generateCorniceBracketMod(): RawMeshData {
  const b = new MeshBuilder();
  const w = 0.16;
  const h = 0.34;
  const zBack = -0.04;
  const zFront = 0.38;

  // 1. Embedded wall anchor stub & beveled steel mounting plate
  b.addBox(-0.048, 0.04, zBack, 0.048, h - 0.04, 0.0);
  b.addBeveledBox(0, h * 0.5, 0.011, w, h, 0.022, 0.004);

  // 4 visible hex bolt heads with circular washers on wall mounting plate
  for (const bx of [-0.052, 0.052]) {
    for (const by of [0.048, h - 0.048]) {
      addHexBoltZ(b, bx, by, 0.022, 0.012, 0.012, 0.017, 0.004);
    }
  }

  // 2. Tapered I-beam web (deep at wall, crisply tapered upward toward outer fascia tip)
  const webYBottomWall = 0.036;
  const webYBottomTip = 0.228;
  const webYTop = h - 0.018;
  const webZStart = 0.022;
  const capZFront = zFront - 0.009; // leaves room so front hex bolts terminate flush at z = 0.380
  const webZEnd = capZFront - 0.012;

  const webProfileYZ: Vec2[] = [
    [webYBottomWall, webZStart],
    [webYTop, webZStart],
    [webYTop, webZEnd],
    [webYBottomTip, webZEnd],
  ];
  addExtrudedConvexX(b, -0.011, 0.011, webProfileYZ);

  // 3. Top horizontal steel flange (y = 0.322..0.340)
  b.addBeveledBox(0, h - 0.009, (webZStart + capZFront) * 0.5, 0.112, 0.018, capZFront - webZStart, 0.003);

  // 4. Sloped tapered bottom steel flange flush along underside of web
  const dz = webZEnd - webZStart;
  const dy = webYBottomTip - webYBottomWall;
  const slopeLen = Math.hypot(dz, dy);
  // Outward-downward normal in (y, z) plane: perpendicular to (dy, dz)
  const ny = -dz / slopeLen;
  const nz = dy / slopeLen;
  const flT = 0.016;
  const botFlangeYZ: Vec2[] = [
    [webYBottomWall, webZStart],
    [webYBottomTip, webZEnd],
    [webYBottomTip + ny * flT, webZEnd + nz * flT],
    [webYBottomWall + ny * flT, webZStart + nz * flT],
  ];
  addExtrudedConvexX(b, -0.052, 0.052, botFlangeYZ);

  // 5. Front fascia mounting end-cap plate + 2 fascia attachment bolts (tips at z = 0.380)
  b.addBeveledBox(0, (webYBottomTip - flT + h) * 0.5, capZFront - 0.007, 0.112, h - (webYBottomTip - flT), 0.014, 0.003);
  addHexBoltZ(b, -0.030, 0.278, capZFront, 0.007, 0.007, 0.010, 0.002);
  addHexBoltZ(b, 0.030, 0.278, capZFront, 0.007, 0.007, 0.010, 0.002);

  // 6. Intermediate vertical web stiffener ribs welded between top and bottom flanges
  for (const sz of [0.145, 0.255]) {
    const t = (sz - webZStart) / dz;
    const yBotAtZ = webYBottomWall + dy * t;
    for (const side of [-1, 1]) {
      const rx0 = side < 0 ? -0.048 : 0.011;
      const rx1 = side < 0 ? -0.011 : 0.048;
      b.addBox(rx0, yBotAtZ + 0.004, sz - 0.006, rx1, webYTop, sz + 0.006);
    }
  }

  // 7. Twin triangular stiffening gussets at lower wall-to-bracket junction
  const gussetYZ: Vec2[] = [
    [0.020, webZStart],
    [0.165, webZStart],
    [0.112, 0.172],
  ];
  addExtrudedConvexX(b, -0.034, -0.020, gussetYZ);
  addExtrudedConvexX(b, 0.020, 0.034, gussetYZ);

  // Top fascia anchor studs on upper flange
  b.addCylinder(-0.032, 0.22, h - 0.004, h, 0.009, 0.008, 6, false, true);
  b.addCylinder(0.032, 0.22, h - 0.004, h, 0.009, 0.008, 6, false, true);

  return b.build();
}

// ============================================================================
// 7. sconce_mod_cylinder
// ============================================================================

function generateSconceModCylinder(): RawMeshData {
  const b = new MeshBuilder();
  const h = 0.38;
  const cy = h * 0.5; // 0.19

  // 1. Recessed wall canopy & back junction-box collar (z = -0.01..+0.022)
  // Embedded back collar
  addCylinderZ(b, 0, cy, -0.01, 0.0, 0.044, 0.044, 16, true, false);
  // Shadow-gap inset neck right off the wall plane
  addCylinderZ(b, 0, cy, 0.0, 0.008, 0.048, 0.048, 18, false, true);
  // Main chamfered circular architectural wall canopy disc (radius 0.058 => width 0.116 <= 0.14)
  addCylinderZ(b, 0, cy, 0.008, 0.018, 0.058, 0.058, 20, true, false);
  addCylinderZ(b, 0, cy, 0.018, 0.023, 0.058, 0.053, 20, false, true);
  // Tiny architectural top & bottom canopy set-screw bosses
  b.addCylinder(0, 0.013, cy + 0.056, cy + 0.062, 0.005, 0.004, 6, false, true);
  b.addCylinder(0, 0.013, cy - 0.062, cy - 0.056, 0.004, 0.005, 6, true, false);

  // 2. Horizontal standoff stem with machined collars (z = 0.020..0.066)
  const bodyZ = 0.110; // outer radius 0.058 => maxZ = 0.168 <= 0.17
  const bodyR = 0.058;

  // Canopy-side stepped flange collar
  addCylinderZ(b, 0, cy, 0.022, 0.030, 0.026, 0.022, 16, false, true);
  // Main cylindrical horizontal standoff stem
  addCylinderZ(b, 0, cy, 0.028, bodyZ - bodyR + 0.012, 0.016, 0.016, 16, false, false);
  // Body-side machined saddle collar
  addCylinderZ(b, 0, cy, bodyZ - bodyR - 0.004, bodyZ - bodyR + 0.010, 0.023, 0.025, 16, true, false);

  // 3. Chamfered twin-aperture cylinder body with deep recessed up/down optical cavities
  // Single watertight continuous lathe profile: bottom LED lens -> inner cavity -> outer chamfered
  // cylinder with decorative shadow-reveal accent grooves -> top chamfer -> top inner cavity -> top LED lens
  const bodyProfile: Vec2[] = [
    [0.0, 0.054],     // bottom recessed LED lens center
    [0.036, 0.054],   // bottom lens rim
    [0.042, 0.048],   // bottom inner optical reflector bevel
    [0.044, 0.014],   // bottom inner cavity wall down to aperture lip
    [0.050, 0.014],   // bottom rim face
    [0.058, 0.024],   // bottom outer chamfer
    [0.058, 0.064],   // lower barrel
    [0.055, 0.066],   // lower architectural reveal groove
    [0.055, 0.072],
    [0.058, 0.074],
    [0.058, 0.185],   // central barrel lower half
    [0.056, 0.187],   // center micro-seam groove
    [0.056, 0.193],
    [0.058, 0.195],
    [0.058, 0.306],   // central barrel upper half
    [0.055, 0.308],   // upper architectural reveal groove
    [0.055, 0.314],
    [0.058, 0.316],
    [0.058, 0.356],   // upper barrel
    [0.050, 0.366],   // top outer chamfer
    [0.044, 0.366],   // top rim face
    [0.044, 0.332],   // top inner cavity wall down to reflector
    [0.042, 0.326],   // top inner optical reflector bevel
    [0.036, 0.326],   // top lens rim
    [0.0, 0.326],     // top recessed LED lens center
  ];
  b.addLathe(0, bodyZ, bodyProfile, 20, false);

  // 4. Twin projecting glare-shield rings (annular knife-edge rings at bottom y=0..0.018 & top y=0.362..0.380)
  const addGlareShieldRing = (yInner: number, yOuter: number) => {
    const yLo = Math.min(yInner, yOuter);
    const yHi = Math.max(yInner, yOuter);
    const rOut = 0.052;
    const rIn = 0.045;
    const ringLoop: Vec2[] = [
      [rIn, yLo],
      [rOut, yLo],
      [rOut, yHi],
      [rIn, yHi],
      [rIn, yLo],
    ];
    b.addLathe(0, bodyZ, ringLoop, 20, false);
  };

  // Bottom glare-shield ring (y = 0.000..0.018)
  addGlareShieldRing(0.018, 0.0);
  // Top glare-shield ring (y = 0.362..0.380)
  addGlareShieldRing(0.362, h);

  return b.build();
}

// ============================================================================
// Exported Modern Procedural Catalog Entries
// ============================================================================

export const MODERN_CATALOG_ENTRIES: ProceduralCatalogEntry[] = [
  {
    manifest: CatalogAssetManifestSchema.parse({
      id: 'curtain_mod_office',
      name: 'Modern Office Curtain-Wall Module',
      category: 'curtain_module',
      tags: ['modern', '2020s', 'commercial', 'office', 'curtain_wall', 'aluminum'],
      eraRange: [2010, 2035],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'curtain_mod_office',
        params: {},
      },
      bounds: { width: 3.0, height: 2.8, depth: 0.26 },
      embedDepth: 0.1,
      protrusionDepth: 0.16,
      cutout: { width: 2.84, height: 2.64, offsetY: 0.08 },
      sockets: [],
      defaultColor: [0.22, 0.25, 0.29],
      roughness: 0.36,
      metalness: 0.78,
    }),
    generate: () => generateCurtainModOffice(),
  },
  {
    manifest: CatalogAssetManifestSchema.parse({
      id: 'curtain_mod_lobby',
      name: 'Monumental Double-Height Lobby Curtain-Wall Module',
      category: 'curtain_module',
      tags: ['modern', '2020s', 'commercial', 'lobby', 'curtain_wall'],
      eraRange: [2012, 2035],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'curtain_mod_lobby',
        params: {},
      },
      bounds: { width: 3.2, height: 4.8, depth: 0.34 },
      embedDepth: 0.12,
      protrusionDepth: 0.22,
      cutout: { width: 3.04, height: 4.54, offsetY: 0.13 },
      sockets: [],
      defaultColor: [0.72, 0.75, 0.78],
      roughness: 0.28,
      metalness: 0.88,
    }),
    generate: () => generateCurtainModLobby(),
  },
  {
    manifest: CatalogAssetManifestSchema.parse({
      id: 'win_mod_casement',
      name: 'Modern Thermally-Broken Aluminum Casement Window',
      category: 'window',
      tags: ['modern', '2020s', 'residential', 'aluminum', 'casement'],
      eraRange: [2010, 2035],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: {
        type: 'procedural',
        generatorId: 'win_mod_casement',
        params: {},
      },
      bounds: { width: 1.5, height: 2.0, depth: 0.34 },
      embedDepth: 0.22,
      protrusionDepth: 0.12,
      cutout: { width: 1.38, height: 1.88, offsetY: 0.06 },
      sockets: [],
      defaultColor: [0.18, 0.2, 0.23],
      roughness: 0.42,
      metalness: 0.72,
    }),
    generate: () => generateWinModCasement(),
  },
  {
    manifest: CatalogAssetManifestSchema.parse({
      id: 'door_mod_entrance',
      name: 'Modern Anodized Aluminum Double Glass-Entry Door',
      category: 'door',
      tags: ['modern', '2020s', 'commercial', 'residential', 'entrance'],
      eraRange: [2010, 2035],
      buildingTypes: ['commercial', 'residential', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'door_mod_entrance',
        params: {},
      },
      bounds: { width: 2.1, height: 2.8, depth: 0.32 },
      embedDepth: 0.18,
      protrusionDepth: 0.14,
      cutout: { width: 1.98, height: 2.74, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.24, 0.26, 0.29],
      roughness: 0.34,
      metalness: 0.82,
    }),
    generate: () => generateDoorModEntrance(),
  },
  {
    manifest: CatalogAssetManifestSchema.parse({
      id: 'balc_rail_mod_glass',
      name: 'Modern Glass & Stainless Steel Balustrade Hardware',
      category: 'balcony_railing',
      tags: ['modern', '2020s', 'residential', 'glass', 'balcony'],
      eraRange: [2012, 2035],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: {
        type: 'procedural',
        generatorId: 'balc_rail_mod_glass',
        params: {},
      },
      bounds: { width: 2.2, height: 1.08, depth: 0.12 },
      embedDepth: 0.0,
      protrusionDepth: 0.12,
      sockets: [],
      defaultColor: [0.76, 0.79, 0.82],
      roughness: 0.26,
      metalness: 0.9,
    }),
    generate: () => generateBalcRailModGlass(),
  },
  {
    manifest: CatalogAssetManifestSchema.parse({
      id: 'cornice_bracket_mod',
      name: 'Modern Architectural Steel Fascia Outrigger Bracket',
      category: 'cornice_bracket',
      tags: ['modern', '2020s', 'steel', 'outrigger'],
      eraRange: [2010, 2035],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'cornice_bracket_mod',
        params: {},
      },
      bounds: { width: 0.16, height: 0.34, depth: 0.42 },
      embedDepth: 0.04,
      protrusionDepth: 0.38,
      sockets: [],
      defaultColor: [0.25, 0.28, 0.31],
      roughness: 0.38,
      metalness: 0.85,
    }),
    generate: () => generateCorniceBracketMod(),
  },
  {
    manifest: CatalogAssetManifestSchema.parse({
      id: 'sconce_mod_cylinder',
      name: 'Modern Cylindrical Up/Down Architectural LED Wall Sconce',
      category: 'sconce',
      tags: ['modern', '2020s', 'lighting', 'architectural'],
      eraRange: [2012, 2035],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sconce_mod_cylinder',
        params: {},
      },
      bounds: { width: 0.14, height: 0.38, depth: 0.18 },
      embedDepth: 0.01,
      protrusionDepth: 0.17,
      sockets: [],
      defaultColor: [0.16, 0.17, 0.19],
      roughness: 0.35,
      metalness: 0.78,
    }),
    generate: () => generateSconceModCylinder(),
  },
];
