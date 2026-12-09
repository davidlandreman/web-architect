import { MeshBuilder, type RawMeshData, type Vec2, type Vec3 } from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

// ============================================================================
// Shared Micro-Geometry Primitives & 1880s Italianate Architectural Helpers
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
  segments = 12,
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
  segments = 12,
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
 * Outward normals are guaranteed for both curved side faces and both end caps.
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

  // u = normalize(t x upHint)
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

  // v = t x u so (t, u, v) is right-handed (u x v = +t)
  const vx = ty * uz - tz * uy;
  const vy = tz * ux - tx * uz;
  const vz = tx * uy - ty * ux;

  const corner = (base: Vec3, su: number, sv: number): Vec3 => [
    base[0] + ux * (su * hw) + vx * (sv * ht),
    base[1] + uy * (su * hw) + vy * (sv * ht),
    base[2] + uz * (su * hw) + vz * (sv * ht),
  ];

  // Ring around t: (u, v) CCW looking from +t -> (-1,-1), (+1,-1), (+1,+1), (-1,+1)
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
  // End caps
  b.addQuad(a3, a2, a1, a0);
  b.addQuad(b0, b1, b2, b3);
}

/**
 * Add a front-beveled rectangular block anchored at `zBack` and projecting to `zFront`
 * with a clean chamfered front face.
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

  // Back rectangle -> front chamfer transition -> front inset face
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

// ============================================================================
// Shared Italianate Window Sub-Assemblies (Hood-Only + Recessed Brick Reveals!)
// ============================================================================

/**
 * Recessed 1880s Italianate double-hung wood sash assembly strictly inside the brick reveal (`Z < 0`).
 * CRITICAL RULE: NO exterior stone side casings in `+Z`! Only thin recessed wood blind-stops
 * tucked cleanly inside the brick reveal (`Z <= -0.025`). NO solid glass quads!
 */
function addItalianateRecessedSash(
  b: MeshBuilder,
  W: number,
  H: number,
  opts: {
    twoOverTwo: boolean;
    embedDepth?: number;
    archedTop?: boolean;
  }
): void {
  const hw = W * 0.5;
  const zBack = -(opts.embedDepth ?? 0.22);

  // 1. Thin recessed wood jamb blind-stops & parting beads strictly inside the brick reveal (Z <= -0.025)
  for (const s of [-1, 1]) {
    const jx0 = s < 0 ? -hw : hw - 0.036;
    const jx1 = s < 0 ? -hw + 0.036 : hw;
    // Main recessed timber jamb frame box (Z in [zBack, -0.04])
    b.addBox(jx0, 0.015, zBack, jx1, H - 0.01, -0.042);
    // Subtle interior blind-stop step catching reveal shadow (Z in [-0.075, -0.026])
    const bx = s < 0 ? -hw + 0.022 : hw - 0.022;
    b.addBeveledBox(bx, H * 0.5, -0.05, 0.026, H - 0.03, 0.048, 0.005);
    // Parting bead strip between upper and lower sash tracks
    const px = s < 0 ? -hw + 0.038 : hw - 0.038;
    b.addBox(px - 0.006, 0.02, -0.145, px + 0.006, H - 0.02, -0.125);
  }

  // Recessed timber head jamb liner & interior sill stool (Z < 0)
  b.addBox(-hw, H - 0.042, zBack, hw, H - 0.005, -0.038);
  b.addBeveledBox(0, 0.024, (zBack - 0.04) * 0.5, W - 0.02, 0.034, Math.abs(zBack + 0.04), 0.006);

  // Inner clear sash width inside jamb frames
  const innerHW = hw - 0.036;
  const meetY = H * 0.505;
  const stileW = 0.044;

  // 2. Upper sash (recessed further in: Z in [-0.175, -0.135])
  const uZ = -0.155;
  const uD = 0.038;
  const uBotY = meetY - 0.022;
  const uTopY = H - 0.042;
  const uMidY = (uBotY + uTopY) * 0.5;
  const uH = uTopY - uBotY;
  // Upper sash left & right stiles
  b.addBeveledBox(-innerHW + stileW * 0.5, uMidY, uZ, stileW, uH, uD, 0.006);
  b.addBeveledBox(innerHW - stileW * 0.5, uMidY, uZ, stileW, uH, uD, 0.006);
  // Upper sash top rail & bottom meeting rail
  b.addBeveledBox(0, uTopY - 0.028, uZ, innerHW * 2 - 0.004, 0.056, uD, 0.006);
  b.addBeveledBox(0, uBotY + 0.02, uZ, innerHW * 2 - 0.004, 0.04, uD + 0.006, 0.006);

  // Subtle curved corner spandrel fillets in upper sash corners for Italianate arched-head character
  if (opts.archedTop) {
    for (const s of [-1, 1]) {
      const cx = s * (innerHW - stileW - 0.045);
      b.addBeveledBox(cx, uTopY - 0.072, uZ, 0.09, 0.045, uD - 0.008, 0.005);
    }
  }

  // Optional center vertical muntin in upper sash (2-over-2)
  if (opts.twoOverTwo) {
    b.addBeveledBox(0, uMidY, uZ, 0.022, uH - 0.07, 0.03, 0.005);
    // Crisp interior glazing bead along muntin
    b.addBox(-0.007, uBotY + 0.035, uZ + 0.011, 0.007, uTopY - 0.045, uZ + 0.019);
  }

  // 3. Lower sash (stepped forward for real double-hung depth: Z in [-0.132, -0.092])
  const lZ = -0.112;
  const lD = 0.038;
  const lBotY = 0.038;
  const lTopY = meetY + 0.022;
  const lMidY = (lBotY + lTopY) * 0.5;
  const lH = lTopY - lBotY;
  // Lower sash left & right stiles
  b.addBeveledBox(-innerHW + stileW * 0.5, lMidY, lZ, stileW, lH, lD, 0.006);
  b.addBeveledBox(innerHW - stileW * 0.5, lMidY, lZ, stileW, lH, lD, 0.006);
  // Lower sash meeting rail & taller bottom rail
  b.addBeveledBox(0, lTopY - 0.02, lZ, innerHW * 2 - 0.004, 0.04, lD + 0.006, 0.006);
  b.addBeveledBox(0, lBotY + 0.034, lZ, innerHW * 2 - 0.004, 0.068, lD, 0.006);

  // Optional center vertical muntin in lower sash (2-over-2)
  if (opts.twoOverTwo) {
    b.addBeveledBox(0, lMidY, lZ, 0.022, lH - 0.08, 0.03, 0.005);
    b.addBox(-0.007, lBotY + 0.055, lZ + 0.011, 0.007, lTopY - 0.032, lZ + 0.019);
  }

  // 4. Period hardware details: meeting rail cam lock & twin brass sash-lift pulls
  b.addBeveledBox(0, meetY + 0.028, -0.13, 0.056, 0.018, 0.036, 0.004);
  for (const lx of [-innerHW * 0.52, innerHW * 0.52]) {
    b.addBeveledBox(lx, lBotY + 0.038, lZ + 0.022, 0.052, 0.02, 0.018, 0.004);
  }
}

/**
 * Projecting beveled Italianate limestone lug sill (`Y in [-0.09, 0.02]`, `Z in [-0.06, +0.16]`)
 * with sloped water-shedding top wash, underside drip groove, raised end lugs, and optional corbel blocks.
 */
function addItalianateLugSill(
  b: MeshBuilder,
  W: number,
  opts: {
    protrusion?: number;
    depthBottom?: number;
    lugOverhang?: number;
    withUnderCorbels?: boolean;
  } = {}
): void {
  const hw = W * 0.5;
  const overhang = opts.lugOverhang ?? 0.11;
  const xHalf = hw + overhang;
  const zFront = opts.protrusion ?? 0.155;
  const yBot = opts.depthBottom ?? -0.09;

  // Main extruded stone lug sill cross-section (sloped top wash + beveled nose + drip groove)
  const sillProfileYZ: Vec2[] = [
    [yBot, -0.06],
    [yBot, zFront - 0.038],
    [yBot + 0.014, zFront - 0.038], // drip undercut step
    [yBot + 0.014, zFront - 0.022],
    [yBot, zFront - 0.022],
    [yBot, zFront - 0.008],
    [yBot + 0.016, zFront],
    [-0.004, zFront],
    [0.006, zFront - 0.012],
    [0.02, -0.06],
  ];
  addExtrudedProfileX(b, -xHalf, xHalf, sillProfileYZ, true);

  // Subtle recessed central sill apron fascia bar underneath for deeper shadow line
  b.addBeveledBox(0, yBot - 0.016, zFront * 0.42, W + 0.04, 0.034, zFront * 0.86, 0.007);

  // Raised end lug shoulders projecting slightly outward at the brick-embedded ears
  for (const s of [-1, 1]) {
    const lugCx = s * (hw + overhang * 0.48);
    addFrontBeveledBlock(b, lugCx, (yBot + 0.012) * 0.5, 0.0, zFront + 0.012, overhang * 0.96, 0.015 - yBot, 0.008);
  }

  // Optional paired petite under-sill stone console corbels
  if (opts.withUnderCorbels) {
    const corbelYZ: Vec2[] = [
      [yBot - 0.068, 0.0],
      [yBot - 0.068, 0.042],
      [yBot - 0.046, 0.062],
      [yBot - 0.022, 0.072],
      [yBot + 0.002, 0.11],
      [yBot + 0.002, 0.0],
    ];
    for (const s of [-1, 1]) {
      const cx = s * (hw - 0.065);
      addExtrudedProfileX(b, cx - 0.042, cx + 0.042, corbelYZ, true);
      b.addBeveledBox(cx, yBot - 0.026, 0.064, 0.052, 0.044, 0.036, 0.006);
    }
  }
}

/**
 * Short sculpted Italianate scrolled side-ear corbel drop hanging ONLY down the upper jambs
 * (`height` typically 0.18–0.28m). NEVER full-height side casings!
 */
function addScrollEarCorbel(
  b: MeshBuilder,
  xCenter: number,
  yTop: number,
  height: number,
  width: number,
  depth: number
): void {
  const hw = width * 0.5;
  const yBot = yTop - height;

  // S-curved scroll ear side silhouette [y, z] extruded across X
  const earProfileYZ: Vec2[] = [
    [yBot, 0.0],
    [yBot, depth * 0.44],
    [yBot + height * 0.12, depth * 0.62],
    [yBot + height * 0.28, depth * 0.56],
    [yBot + height * 0.48, depth * 0.46],
    [yBot + height * 0.68, depth * 0.72],
    [yBot + height * 0.84, depth * 0.96],
    [yTop, depth],
    [yTop, 0.0],
  ];
  addExtrudedProfileX(b, xCenter - hw, xCenter + hw, earProfileYZ, true);

  // Top molded ear cap fillet
  b.addBeveledBox(xCenter, yTop - 0.012, depth * 0.52, width + 0.022, 0.028, depth + 0.016, 0.006);

  // Central vertical fluted face rib along the scroll front
  b.addBeveledBox(xCenter, yBot + height * 0.56, depth * 0.64, width * 0.34, height * 0.52, depth * 0.28, 0.005);

  // Lower rolled volute scroll cylinder + side eye bosses
  const volY = yBot + height * 0.14;
  const volZ = depth * 0.46;
  const volR = Math.min(height * 0.12, depth * 0.24);
  addHorizontalCylinderX(b, xCenter - hw - 0.008, xCenter + hw + 0.008, volY, volZ, volR, volR, 10, true);
  // Upper rolled volute accent drum
  const topVolY = yTop - height * 0.22;
  const topVolZ = depth * 0.78;
  addHorizontalCylinderX(
    b,
    xCenter - hw - 0.006,
    xCenter + hw + 0.006,
    topVolY,
    topVolZ,
    volR * 0.95,
    volR * 0.95,
    10,
    true
  );
}

// ============================================================================
// 1. win_ital_eyebrow_hood (1.05 x 2.05 x 0.42)
// ============================================================================

function buildItalEyebrowHoodWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.05;
  const H = 2.05;
  const hw = W * 0.5;

  // 1. Recessed 2-over-2 slender wood sash inside brick reveal (NO exterior side casings!)
  addItalianateRecessedSash(b, W, H, { twoOverTwo: true, embedDepth: 0.22, archedTop: true });

  // 2. Projecting beveled stone lug sill with petite under-sill consoles
  addItalianateLugSill(b, W, {
    protrusion: 0.16,
    depthBottom: -0.09,
    lugOverhang: 0.105,
    withUnderCorbels: true,
  });

  // 3. Bold projecting curved eyebrow limestone hood mold across top (Y in [H - 0.06, H + 0.30], Z in [0, +0.20])
  // Elliptical eyebrow arch spanning X in [-0.57, +0.57], springing at Y = H - 0.02
  const archCy = H - 0.06;
  const rx = 0.585;
  const ry = 0.245;

  // Inner stepped arch fascia molding hugging wall (Z in [0, +0.10])
  const innerArchProfileRZ: Vec2[] = [
    [-0.032, 0.0],
    [0.068, 0.0],
    [0.068, 0.088],
    [0.042, 0.104],
    [-0.018, 0.104],
    [-0.032, 0.072],
  ];
  addArchMoldingStrip(b, 0, archCy, rx, ry, 0.06 * Math.PI, 0.94 * Math.PI, 16, innerArchProfileRZ, true);

  // Outer proud curved drip-molding eyebrow hood (Z in [0, +0.20])
  const outerEyebrowProfileRZ: Vec2[] = [
    [0.056, 0.0],
    [0.132, 0.0],
    [0.132, 0.115],
    [0.118, 0.165],
    [0.104, 0.2],
    [0.082, 0.2],
    [0.068, 0.165],
    [0.056, 0.138],
    [0.042, 0.138],
    [0.042, 0.085],
    [0.056, 0.078],
  ];
  addArchMoldingStrip(b, 0, archCy, rx, ry, 0.04 * Math.PI, 0.96 * Math.PI, 18, outerEyebrowProfileRZ, true);

  // Subtle beaded astragal rib tucked under the eyebrow crown drip
  const beadArchProfileRZ: Vec2[] = [
    [0.026, 0.095],
    [0.052, 0.095],
    [0.052, 0.128],
    [0.026, 0.128],
  ];
  addArchMoldingStrip(b, 0, archCy, rx, ry, 0.08 * Math.PI, 0.92 * Math.PI, 14, beadArchProfileRZ, true);

  // Carved peak crest palmette/diamond medallion at the crown of the eyebrow (X = 0)
  const apexY = archCy + ry + 0.085;
  addFrontBeveledBlock(b, 0, apexY - 0.015, 0.04, 0.2, 0.145, 0.14, 0.014);
  const crestDiamondXY: Vec2[] = [
    [0, apexY + 0.05],
    [-0.052, apexY - 0.01],
    [0, apexY - 0.068],
    [0.052, apexY - 0.01],
  ];
  addExtrudedProfileZ(b, 0.15, 0.2, crestDiamondXY, true);
  // Flanking petite crown scroll dots
  for (const s of [-1, 1]) {
    addHorizontalCylinderZ(b, s * 0.092, apexY - 0.032, 0.11, 0.175, 0.022, 0.016, 8, true);
  }

  // 4. Short horizontal eared shoulder returns + upper-jamb scroll corbel ears ONLY
  for (const s of [-1, 1]) {
    const xInner = s * (hw + 0.005);
    const xOuter = s * (hw + 0.135);
    const x0 = Math.min(xInner, xOuter);
    const x1 = Math.max(xInner, xOuter);
    const returnYZ: Vec2[] = [
      [H - 0.072, 0.0],
      [H - 0.072, 0.148],
      [H - 0.044, 0.184],
      [H - 0.012, 0.192],
      [H + 0.008, 0.165],
      [H + 0.008, 0.0],
    ];
    addExtrudedProfileX(b, x0, x1, returnYZ, true);

    // Short scrolled side ear corbel hanging 0.24m down upper jamb only
    addScrollEarCorbel(b, s * (hw + 0.058), H - 0.068, 0.23, 0.095, 0.14);
  }

  return b.build();
}

// ============================================================================
// 2. win_ital_pediment_eared_hood (1.05 x 2.05 x 0.44)
// ============================================================================

function buildItalPedimentEaredHoodWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.05;
  const H = 2.05;
  const hw = W * 0.5;

  // 1. Recessed 2-over-2 slender wood sash inside brick reveal (NO exterior side casings!)
  addItalianateRecessedSash(b, W, H, { twoOverTwo: true, embedDepth: 0.22 });

  // 2. Projecting molded stone lug sill
  addItalianateLugSill(b, W, {
    protrusion: 0.16,
    depthBottom: -0.09,
    lugOverhang: 0.11,
    withUnderCorbels: true,
  });

  // 3. Proud projecting triangular pedimented eared limestone hood (Z up to +0.22)
  // Horizontal architrave / lintel bed cornice across window head (Y in [H - 0.03, H + 0.095])
  const bedHalfX = hw + 0.155;
  const bedProfileYZ: Vec2[] = [
    [H - 0.032, 0.0],
    [H - 0.032, 0.095],
    [H - 0.008, 0.112],
    [H + 0.025, 0.118],
    [H + 0.052, 0.162],
    [H + 0.088, 0.184],
    [H + 0.098, 0.168],
    [H + 0.098, 0.0],
  ];
  addExtrudedProfileX(b, -bedHalfX, bedHalfX, bedProfileYZ, true);

  // Crisp dentil row tucked beneath the projecting horizontal bed cornice
  const dentilCount = 9;
  const dentilSpan = W + 0.14;
  for (let i = 0; i < dentilCount; i++) {
    const dx = -dentilSpan * 0.5 + (i / (dentilCount - 1)) * dentilSpan;
    b.addBeveledBox(dx, H + 0.036, 0.132, 0.044, 0.034, 0.042, 0.005);
  }

  // Recessed triangular tympanum slab (Z in [0, +0.095])
  const eaveX = hw + 0.125;
  const eaveY = H + 0.094;
  const apexY = H + 0.365;
  const tympanumXY: Vec2[] = [
    [-eaveX, eaveY],
    [eaveX, eaveY],
    [0, apexY - 0.035],
  ];
  addExtrudedProfileZ(b, 0.0, 0.094, tympanumXY, true);

  // Inner stepped recessed tympanum triangular relief border
  const innerTympXY: Vec2[] = [
    [-(eaveX - 0.11), eaveY + 0.018],
    [eaveX - 0.11, eaveY + 0.018],
    [0, apexY - 0.088],
  ];
  addExtrudedProfileZ(b, 0.09, 0.116, innerTympXY, true);

  // Carved central decorative boss / rosette medallion inside tympanum
  const bossY = eaveY + 0.088;
  addHorizontalCylinderZ(b, 0, bossY, 0.105, 0.148, 0.062, 0.052, 12, true);
  addHorizontalCylinderZ(b, 0, bossY, 0.144, 0.172, 0.03, 0.018, 10, true);
  // 4 radiating carved acanthus petals around the central boss
  for (const ang of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
    const px = Math.cos(ang) * 0.068;
    const py = bossY + Math.sin(ang) * 0.044;
    b.addBeveledBox(px, py, 0.128, 0.048, 0.034, 0.034, 0.006);
  }

  // Twin sloped pitched cornice rakes rising to apex (multi-tiered out to Z = +0.22)
  const rakeOuterX = hw + 0.185;
  const rakeStartY = H + 0.092;
  for (const s of [-1, 1]) {
    const pStartBase: Vec3 = [s * (rakeOuterX - 0.025), rakeStartY + 0.004, 0.085];
    const pApexBase: Vec3 = [0, apexY - 0.028, 0.085];
    addOrientedBar(b, pStartBase, pApexBase, 0.028, 0.085, [0, 0, 1]);

    // Proud projecting raking corona cornice (reaching Z = +0.215)
    const pStartCrown: Vec3 = [s * rakeOuterX, rakeStartY + 0.028, 0.12];
    const pApexCrown: Vec3 = [0, apexY + 0.002, 0.12];
    addOrientedBar(b, pStartCrown, pApexCrown, 0.024, 0.098, [0, 0, 1]);

    // Sloped upper weather drip lip (Z = +0.22)
    const pStartCap: Vec3 = [s * (rakeOuterX + 0.015), rakeStartY + 0.05, 0.115];
    const pApexCap: Vec3 = [0, apexY + 0.026, 0.115];
    addOrientedBar(b, pStartCap, pApexCap, 0.014, 0.105, [0, 0, 1]);

    // Flared horizontal eave return blocks at each outer corner
    const ex0 = s < 0 ? -(rakeOuterX + 0.02) : rakeOuterX - 0.08;
    const ex1 = s < 0 ? -(rakeOuterX - 0.08) : rakeOuterX + 0.02;
    const eaveYZ: Vec2[] = [
      [H + 0.068, 0.0],
      [H + 0.068, 0.188],
      [H + 0.098, 0.215],
      [H + 0.128, 0.215],
      [H + 0.136, 0.195],
      [H + 0.136, 0.0],
    ];
    addExtrudedProfileX(b, ex0, ex1, eaveYZ, true);
  }

  // Carved pediment apex keystone / acroterion crown cap
  addFrontBeveledBlock(b, 0, apexY + 0.024, 0.02, 0.215, 0.12, 0.072, 0.012);
  addFrontBeveledBlock(b, 0, apexY + 0.068, 0.04, 0.185, 0.072, 0.044, 0.009);

  // 4. Scrolled side ear corbel drops hanging 0.28m down the UPPER JAMBS ONLY (NO full-height side casings!)
  for (const s of [-1, 1]) {
    addScrollEarCorbel(b, s * (hw + 0.075), H - 0.028, 0.28, 0.108, 0.155);
  }

  return b.build();
}

// ============================================================================
// 3. win_ital_segmental_keystone_hood (1.05 x 2.05 x 0.42)
// ============================================================================

function buildItalSegmentalKeystoneHoodWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.05;
  const H = 2.05;
  const hw = W * 0.5;

  // 1. Recessed 2-over-2 slender wood sash inside brick reveal (NO exterior side casings!)
  addItalianateRecessedSash(b, W, H, { twoOverTwo: true, embedDepth: 0.22, archedTop: true });

  // 2. Projecting beveled stone lug sill
  addItalianateLugSill(b, W, {
    protrusion: 0.155,
    depthBottom: -0.09,
    lugOverhang: 0.105,
    withUnderCorbels: false,
  });

  // 3. Bold projecting segmental arched limestone hood with proud beveled keystone (Y in [H - 0.05, H + 0.29], Z up to +0.20)
  // Large-radius segmental arc for authentic gentle Italianate curve
  const segR = 1.28;
  const segCy = H - segR + 0.155;
  const halfAngle = Math.asin(Math.min(0.95, (hw + 0.065) / segR));
  const tStart = Math.PI * 0.5 - halfAngle;
  const tEnd = Math.PI * 0.5 + halfAngle;

  // Main segmental arch lintel stone body (Z in [0, +0.125])
  const archBodyProfileRZ: Vec2[] = [
    [-0.028, 0.0],
    [0.095, 0.0],
    [0.095, 0.108],
    [0.078, 0.124],
    [-0.012, 0.124],
    [-0.028, 0.096],
  ];
  addArchMoldingStrip(b, 0, segCy, segR, segR, tStart, tEnd, 16, archBodyProfileRZ, true);

  // Projecting segmental crown drip cornice cap riding atop the arch (Z up to +0.185)
  const archCapProfileRZ: Vec2[] = [
    [0.088, 0.0],
    [0.148, 0.0],
    [0.148, 0.158],
    [0.132, 0.185],
    [0.104, 0.185],
    [0.088, 0.152],
  ];
  addArchMoldingStrip(b, 0, segCy, segR, segR, tStart - 0.02, tEnd + 0.02, 16, archCapProfileRZ, true);

  // Subtle carved radiating stone voussoir joint ribs flanking the keystone (3 per side)
  for (const s of [-1, 1]) {
    for (const frac of [0.34, 0.62, 0.88]) {
      const ang = Math.PI * 0.5 + s * halfAngle * frac;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const pIn: Vec3 = [ca * (segR - 0.012), segCy + sa * (segR - 0.012), 0.124];
      const pOut: Vec3 = [ca * (segR + 0.09), segCy + sa * (segR + 0.09), 0.124];
      addOrientedBar(b, pIn, pOut, 0.012, 0.012, [0, 0, 1]);
    }
  }

  // Proud tapered beveled central keystone projecting to Z = +0.20
  const keyBotY = H + 0.085;
  const keyTopY = H + 0.305;
  const keystoneXY: Vec2[] = [
    [-0.068, keyBotY],
    [0.068, keyBotY],
    [0.105, keyTopY],
    [-0.105, keyTopY],
  ];
  addExtrudedProfileZ(b, 0.0, 0.184, keystoneXY, true);
  // Chamfered proud raised front plaque on keystone (Z up to +0.20)
  const keyFaceXY: Vec2[] = [
    [-0.048, keyBotY + 0.026],
    [0.048, keyBotY + 0.026],
    [0.078, keyTopY - 0.028],
    [-0.078, keyTopY - 0.028],
  ];
  addExtrudedProfileZ(b, 0.178, 0.2, keyFaceXY, true);
  // Stepped keystone crown cap molding
  addFrontBeveledBlock(b, 0, keyTopY + 0.014, 0.0, 0.2, 0.245, 0.036, 0.008);

  // 4. Short eared shoulder stops + short scrolled side ears on upper jambs ONLY
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -(hw + 0.13) : hw + 0.01;
    const x1 = s < 0 ? -(hw + 0.01) : hw + 0.13;
    const shoulderYZ: Vec2[] = [
      [H - 0.04, 0.0],
      [H - 0.04, 0.132],
      [H + 0.012, 0.165],
      [H + 0.048, 0.18],
      [H + 0.064, 0.155],
      [H + 0.064, 0.0],
    ];
    addExtrudedProfileX(b, x0, x1, shoulderYZ, true);

    // Short scrolled side ear corbel (0.22m down upper jamb only)
    addScrollEarCorbel(b, s * (hw + 0.062), H - 0.038, 0.22, 0.094, 0.135);
  }

  return b.build();
}

// ============================================================================
// 4. win_ital_top_short_lintel (1.05 x 1.55 x 0.38)
// ============================================================================

function buildItalTopShortLintelWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.05;
  const H = 1.55;
  const hw = W * 0.5;

  // 1. Recessed 1-over-1 wood sash inside brick reveal (NO exterior side casings!)
  addItalianateRecessedSash(b, W, H, { twoOverTwo: false, embedDepth: 0.21 });

  // 2. Slim projecting beveled lug sill (Y in [-0.075, 0.02], Z in [-0.05, +0.135])
  addItalianateLugSill(b, W, {
    protrusion: 0.135,
    depthBottom: -0.075,
    lugOverhang: 0.088,
    withUnderCorbels: false,
  });

  // 3. Crisp stepped flat eared limestone lintel hood (Y in [H - 0.02, H + 0.205], Z in [0, +0.17])
  const lintelHalfX = hw + 0.125;
  const lintelProfileYZ: Vec2[] = [
    [H - 0.022, 0.0],
    [H - 0.022, 0.092],
    [H + 0.006, 0.106],
    [H + 0.098, 0.106],
    [H + 0.122, 0.136],
    [H + 0.146, 0.17],
    [H + 0.188, 0.17],
    [H + 0.204, 0.152],
    [H + 0.204, 0.0],
  ];
  addExtrudedProfileX(b, -lintelHalfX, lintelHalfX, lintelProfileYZ, true);

  // Recessed beveled geometric frieze tablet on front face of the flat lintel
  addFrontBeveledBlock(b, 0, H + 0.054, 0.1, 0.134, W - 0.04, 0.068, 0.008);
  // Central crisp beveled diamond/keystone plaque on lintel face
  addFrontBeveledBlock(b, 0, H + 0.058, 0.104, 0.152, 0.165, 0.092, 0.01);
  // Flanking horizontal recessed bead bars
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * 0.295, H + 0.054, 0.122, 0.142, 0.32, 0.028, 0.005);
  }

  // Stepped eared shoulder blocks & petite upper-jamb ear corbel drops (0.16m down upper jamb only!)
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * (hw + 0.068), H + 0.062, 0.0, 0.138, 0.128, 0.155, 0.009);
    addScrollEarCorbel(b, s * (hw + 0.058), H - 0.018, 0.16, 0.088, 0.118);
  }

  return b.build();
}

// ============================================================================
// 5. win_ital_frieze_paired_arched (1.15 x 0.56 x 0.22) — facade_ornament
// ============================================================================

function buildItalFriezePairedArched(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.15;
  const hw = W * 0.5;

  // 1. Continuous molded limestone sill bar (Y in [0.0, 0.085], Z in [-0.05, +0.155])
  const sillProfileYZ: Vec2[] = [
    [0.0, -0.05],
    [0.0, 0.126],
    [0.014, 0.148],
    [0.056, 0.155],
    [0.074, 0.135],
    [0.085, -0.05],
  ];
  addExtrudedProfileX(b, -hw, hw, sillProfileYZ, true);
  // Sill end lug stops
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * (hw - 0.055), 0.042, 0.0, 0.16, 0.11, 0.082, 0.008);
  }

  // 2. Recessed dark-shadowed frieze backing plate (mounted on solid attic frieze wall)
  b.addBox(-0.48, 0.08, -0.06, 0.48, 0.44, -0.036);

  // 3. Outer limestone frame cheek piers (X = ±0.485, Y in [0.085, 0.30])
  for (const s of [-1, 1]) {
    const px = s * 0.495;
    addFrontBeveledBlock(b, px, 0.195, -0.05, 0.105, 0.11, 0.225, 0.01);
    // Vertical recessed flute channel accent on outer piers
    b.addBeveledBox(px, 0.195, 0.108, 0.036, 0.15, 0.022, 0.005);
  }

  // 4. Central miniature colonnette mullion separating the twin arched frieze windows (X = 0)
  // Molded square plinth
  b.addBeveledBox(0, 0.106, 0.036, 0.095, 0.044, 0.135, 0.006);
  // Turned central shaft + astragal neck ring + flared capital
  b.addCylinder(0, 0.045, 0.126, 0.268, 0.034, 0.03, 12, true, true);
  // 4 subtle vertical shaft flute ribs on front half of colonnette
  for (const ang of [-0.65, -0.22, 0.22, 0.65]) {
    const rx = Math.sin(ang) * 0.033;
    const rz = 0.045 + Math.cos(ang) * 0.033;
    b.addBox(rx - 0.005, 0.134, rz - 0.005, rx + 0.005, 0.26, rz + 0.005);
  }
  b.addLathe(
    0,
    0.045,
    [
      [0.031, 0.26],
      [0.042, 0.268],
      [0.032, 0.276],
      [0.048, 0.296],
      [0.054, 0.308],
    ],
    12,
    true
  );
  b.addBeveledBox(0, 0.314, 0.046, 0.108, 0.028, 0.135, 0.006);

  // 5. Twin semicircular arched pockets & shared sculpted double-arch hood molding
  const archCenters = [-0.252, 0.252];
  const springY = 0.265;
  const archR = 0.188;

  const innerArchRZ: Vec2[] = [
    [-0.016, -0.045],
    [0.046, -0.045],
    [0.046, 0.088],
    [0.022, 0.102],
    [-0.016, 0.094],
  ];
  const outerHoodRZ: Vec2[] = [
    [0.038, -0.02],
    [0.098, -0.02],
    [0.098, 0.125],
    [0.082, 0.16],
    [0.054, 0.16],
    [0.038, 0.122],
  ];

  for (const acx of archCenters) {
    // Inner arch reveal & casing ring
    addArchMoldingStrip(b, acx, springY, archR, archR, 0, Math.PI, 14, innerArchRZ, true);
    // Proud projecting curved eyebrow hood molding over each arch
    addArchMoldingStrip(b, acx, springY, archR, archR, -0.02, Math.PI + 0.02, 16, outerHoodRZ, true);

    // Recessed miniature cast-iron attic vent sash & radial fanlight muntins inside shadow pocket
    // Recessed perimeter inner frame
    b.addBox(acx - 0.175, 0.085, -0.032, acx - 0.152, springY, -0.008);
    b.addBox(acx + 0.152, 0.085, -0.032, acx + 0.175, springY, -0.008);
    b.addBox(acx - 0.165, 0.085, -0.032, acx + 0.165, 0.108, -0.008);
    // Horizontal spring transom muntin + vertical center muntin
    b.addBeveledBox(acx, springY - 0.008, -0.016, 0.34, 0.022, 0.022, 0.004);
    b.addBeveledBox(acx, (0.105 + springY) * 0.5, -0.016, 0.02, springY - 0.1, 0.022, 0.004);
    // 3 radial fan spokes in upper semicircular pocket
    for (const ang of [Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75]) {
      const p0: Vec3 = [acx, springY, -0.016];
      const p1: Vec3 = [acx + Math.cos(ang) * (archR - 0.01), springY + Math.sin(ang) * (archR - 0.01), -0.016];
      addOrientedBar(b, p0, p1, 0.008, 0.009, [0, 0, 1]);
    }
    // Petite central keystone stud at top of each arch
    addFrontBeveledBlock(b, acx, springY + archR + 0.068, 0.04, 0.16, 0.062, 0.072, 0.008);
  }

  // 6. Central valley spandrel teardrop medallion where the two arches meet (X = 0, Y = 0.38)
  addFrontBeveledBlock(b, 0, 0.375, -0.02, 0.135, 0.105, 0.11, 0.01);
  addHorizontalCylinderZ(b, 0, 0.39, 0.115, 0.158, 0.028, 0.018, 10, true);

  // Outer scrolled eared return stops at left and right ends of double-arch hood
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * (hw - 0.052), springY + 0.012, -0.02, 0.156, 0.102, 0.068, 0.009);
    addHorizontalCylinderX(b, s * (hw - 0.095), s * (hw - 0.015), springY - 0.036, 0.105, 0.024, 0.024, 8, true);
  }

  return b.build();
}

// ============================================================================
// 6. win_ital_frieze_single_oculus (0.95 x 0.52 x 0.22) — facade_ornament
// ============================================================================

function buildItalFriezeSingleOculus(): RawMeshData {
  const b = new MeshBuilder();
  const W = 0.95;
  const H = 0.52;
  const hw = W * 0.5;

  // 1. Stepped limestone sill ledge (Y in [0.0, 0.074], Z in [-0.05, +0.15])
  const sillYZ: Vec2[] = [
    [0.0, -0.05],
    [0.0, 0.125],
    [0.016, 0.15],
    [0.056, 0.15],
    [0.074, 0.122],
    [0.074, -0.05],
  ];
  addExtrudedProfileX(b, -hw, hw, sillYZ, true);

  // 2. Stepped crowning lintel cap (Y in [0.432, 0.52], Z in [-0.05, +0.16])
  const capYZ: Vec2[] = [
    [0.432, -0.05],
    [0.432, 0.115],
    [0.456, 0.138],
    [0.474, 0.16],
    [0.508, 0.16],
    [0.52, 0.144],
    [0.52, -0.05],
  ];
  addExtrudedProfileX(b, -hw, hw, capYZ, true);

  // Petite dentil bead blocks tucked under the frieze cap
  for (let i = 0; i < 7; i++) {
    const dx = -0.34 + (i / 6) * 0.68;
    b.addBeveledBox(dx, 0.422, 0.112, 0.04, 0.026, 0.038, 0.005);
  }

  // 3. Double-beveled rectangular stone surround frame (X in [-0.345, +0.345], Y in [0.074, 0.432])
  // Outer surround rails & stiles (Z in [-0.04, +0.11])
  addFrontBeveledBlock(b, 0, 0.402, -0.04, 0.112, 0.69, 0.058, 0.01);
  addFrontBeveledBlock(b, 0, 0.104, -0.04, 0.112, 0.69, 0.058, 0.01);
  addFrontBeveledBlock(b, -0.315, 0.253, -0.04, 0.112, 0.06, 0.244, 0.01);
  addFrontBeveledBlock(b, 0.315, 0.253, -0.04, 0.112, 0.06, 0.244, 0.01);

  // Second inner recessed bevel frame (Z in [-0.04, +0.065])
  addFrontBeveledBlock(b, 0, 0.362, -0.04, 0.065, 0.58, 0.032, 0.007);
  addFrontBeveledBlock(b, 0, 0.144, -0.04, 0.065, 0.58, 0.032, 0.007);
  addFrontBeveledBlock(b, -0.275, 0.253, -0.04, 0.065, 0.034, 0.19, 0.007);
  addFrontBeveledBlock(b, 0.275, 0.253, -0.04, 0.065, 0.034, 0.19, 0.007);

  // 4. Deep recessed dark shadow backing plate + crisp cast-iron louvered vent grid
  b.addBox(-0.262, 0.156, -0.06, 0.262, 0.35, -0.042);

  // 5 angled horizontal vent louver blades catching sunlight inside the recessed pocket
  for (let i = 0; i < 5; i++) {
    const ly = 0.178 + i * 0.038;
    const louverYZ: Vec2[] = [
      [ly - 0.008, -0.004],
      [ly + 0.012, -0.034],
      [ly + 0.018, -0.03],
      [ly - 0.002, 0.0],
    ];
    addExtrudedProfileX(b, -0.256, 0.256, louverYZ, true);
  }
  // 3 vertical cast-iron vent grid bars + central carved ring/oculus boss
  for (const vx of [-0.14, 0.0, 0.14]) {
    b.addBeveledBox(vx, 0.253, -0.006, 0.018, 0.194, 0.024, 0.004);
  }
  // Central decorative cast-iron oculus ring on the vent grille
  const oculusSegs = 12;
  const oR = 0.056;
  for (let i = 0; i < oculusSegs; i++) {
    const a0 = (i / oculusSegs) * Math.PI * 2;
    const a1 = ((i + 1) / oculusSegs) * Math.PI * 2;
    const p0: Vec3 = [Math.cos(a0) * oR, 0.253 + Math.sin(a0) * oR, 0.008];
    const p1: Vec3 = [Math.cos(a1) * oR, 0.253 + Math.sin(a1) * oR, 0.008];
    addOrientedBar(b, p0, p1, 0.008, 0.01, [0, 0, 1]);
  }
  addHorizontalCylinderZ(b, 0, 0.253, -0.01, 0.024, 0.02, 0.014, 8, true);

  // 5. Flanking miniature Italianate S-scroll consoles (X = ±0.405, Y in [0.074, 0.432])
  for (const s of [-1, 1]) {
    const cx = s * 0.405;
    const scrollYZ: Vec2[] = [
      [0.074, -0.02],
      [0.074, 0.095],
      [0.125, 0.126],
      [0.195, 0.098],
      [0.295, 0.114],
      [0.365, 0.148],
      [0.432, 0.154],
      [0.432, -0.02],
    ];
    addExtrudedProfileX(b, cx - 0.048, cx + 0.048, scrollYZ, true);
    // Raised central scroll flute rib on each mini console
    b.addBeveledBox(cx, 0.255, 0.112, 0.032, 0.24, 0.038, 0.005);
    // Upper & lower mini volute barrels
    addHorizontalCylinderX(b, cx - 0.055, cx + 0.055, 0.378, 0.122, 0.026, 0.026, 10, true);
    addHorizontalCylinderX(b, cx - 0.055, cx + 0.055, 0.122, 0.098, 0.022, 0.022, 10, true);
  }
  void H;

  return b.build();
}

// ============================================================================
// Shared Deep Italianate S-Scroll Console Builder (used by #7 and #8)
// ============================================================================

function addItalianateScrollConsole(
  b: MeshBuilder,
  cx: number,
  opts: {
    width: number;
    height: number;
    depth: number;
    yBase?: number;
    includeTopAbacus?: boolean;
    highDetail?: boolean;
  }
): void {
  const w = opts.width;
  const hw = w * 0.5;
  const h = opts.height;
  const d = opts.depth;
  const y0 = opts.yBase ?? 0;
  const hi = opts.highDetail ?? true;

  // Back wall mounting plate (Z in [-0.04, +0.036])
  b.addBeveledBox(cx, y0 + h * 0.54, -0.002, w * 0.98, h * 0.86, 0.076, 0.008);

  // Main deep S-scroll bracket body extruded across X
  const scrollBodyYZ: Vec2[] = [
    [y0 + h * 0.15, 0.0],
    [y0 + h * 0.15, d * 0.24],
    [y0 + h * 0.21, d * 0.34],
    [y0 + h * 0.31, d * 0.32],
    [y0 + h * 0.42, d * 0.28],
    [y0 + h * 0.52, d * 0.36],
    [y0 + h * 0.62, d * 0.56],
    [y0 + h * 0.7, d * 0.78],
    [y0 + h * 0.78, d * 0.92],
    [y0 + h * 0.86, d * 0.95],
    [y0 + h * 0.89, d * 0.88],
    [y0 + h * 0.89, 0.0],
  ];
  const bodyHW = hw * 0.78;
  addExtrudedProfileX(b, cx - bodyHW, cx + bodyHW, scrollBodyYZ, true);

  // Stepped side cheek raised S-border plates (creating deeply recessed Italianate side panels!)
  const cheekOuterYZ: Vec2[] = [
    [y0 + h * 0.19, 0.035],
    [y0 + h * 0.19, d * 0.22],
    [y0 + h * 0.36, d * 0.24],
    [y0 + h * 0.56, d * 0.38],
    [y0 + h * 0.74, d * 0.76],
    [y0 + h * 0.85, d * 0.84],
    [y0 + h * 0.85, 0.035],
  ];
  for (const s of [-1, 1]) {
    const sx0 = s < 0 ? cx - hw * 0.94 : cx + bodyHW;
    const sx1 = s < 0 ? cx - bodyHW : cx + hw * 0.94;
    addExtrudedProfileX(b, sx0, sx1, cheekOuterYZ, true);

    // Carved side cheek circular scroll-eye rosette medallion
    const eyeY = y0 + h * 0.72;
    const eyeZ = d * 0.64;
    const rx0 = s < 0 ? cx - hw - 0.008 : cx + hw * 0.86;
    const rx1 = s < 0 ? cx - hw * 0.86 : cx + hw + 0.008;
    addHorizontalCylinderX(b, rx0, rx1, eyeY, eyeZ, h * 0.068, h * 0.068, hi ? 12 : 8, true);
    if (hi) {
      const bx0 = s < 0 ? cx - hw - 0.02 : cx + hw;
      const bx1 = s < 0 ? cx - hw : cx + hw + 0.02;
      addHorizontalCylinderX(b, bx0, bx1, eyeY, eyeZ, h * 0.032, h * 0.022, 10, true);
    }

    // Lower side cheek small scroll button
    const lowEyeY = y0 + h * 0.24;
    const lowEyeZ = d * 0.21;
    addHorizontalCylinderX(b, rx0, rx1, lowEyeY, lowEyeZ, h * 0.042, h * 0.042, hi ? 10 : 8, true);
  }

  // Double volute spiral drums (upper deep volute + lower scroll volute)
  const upVolY = y0 + h * 0.76;
  const upVolZ = d * 0.84;
  addHorizontalCylinderX(
    b,
    cx - hw * 1.02,
    cx + hw * 1.02,
    upVolY,
    upVolZ,
    h * 0.076,
    h * 0.076,
    hi ? 14 : 10,
    true
  );
  // Concentric inner spiral ring boss on upper volute ends
  for (const s of [-1, 1]) {
    const vx0 = s < 0 ? cx - hw * 1.12 : cx + hw * 1.0;
    const vx1 = s < 0 ? cx - hw * 1.0 : cx + hw * 1.12;
    addHorizontalCylinderX(b, vx0, vx1, upVolY, upVolZ, h * 0.042, h * 0.032, hi ? 10 : 8, true);
  }

  const loVolY = y0 + h * 0.22;
  const loVolZ = d * 0.27;
  addHorizontalCylinderX(
    b,
    cx - hw * 0.96,
    cx + hw * 0.96,
    loVolY,
    loVolZ,
    h * 0.052,
    h * 0.052,
    hi ? 12 : 8,
    true
  );

  // Fluted face ribs following the front S-curve (3 parallel curved reed moldings)
  const curvePts: Vec2[] = [
    [y0 + h * 0.23, d * 0.31],
    [y0 + h * 0.34, d * 0.33],
    [y0 + h * 0.46, d * 0.31],
    [y0 + h * 0.56, d * 0.44],
    [y0 + h * 0.66, d * 0.66],
    [y0 + h * 0.76, d * 0.89],
  ];
  const ribOffsets = hi ? [-hw * 0.48, 0, hw * 0.48] : [-hw * 0.42, hw * 0.42];
  for (const ro of ribOffsets) {
    const isCenter = Math.abs(ro) < 1e-4;
    const rHalfW = isCenter ? w * 0.11 : w * 0.075;
    const rHalfT = isCenter ? 0.022 : 0.015;
    for (let k = 0; k < curvePts.length - 1; k++) {
      const p0: Vec3 = [cx + ro, curvePts[k][0], curvePts[k][1]];
      const p1: Vec3 = [cx + ro, curvePts[k + 1][0], curvePts[k + 1][1]];
      addOrientedBar(b, p0, p1, rHalfW, rHalfT, [1, 0, 0]);
    }
  }

  // Turned drop pendant (acorn/urn finial) beneath the lower volute (Y in [y0, y0 + h * 0.16])
  const penZ = d * 0.17;
  const penProfile: Vec2[] = [
    [0.001, y0],
    [w * 0.14, y0 + h * 0.025],
    [w * 0.24, y0 + h * 0.058],
    [w * 0.22, y0 + h * 0.09],
    [w * 0.12, y0 + h * 0.118],
    [w * 0.26, y0 + h * 0.14],
    [w * 0.22, y0 + h * 0.16],
  ];
  b.addLathe(cx, penZ, penProfile, hi ? 12 : 8, true);

  // Optional stepped top modillion abacus block (for standalone single bracket)
  if (opts.includeTopAbacus) {
    const abacusYZ: Vec2[] = [
      [y0 + h * 0.86, -0.04],
      [y0 + h * 0.86, d * 0.94],
      [y0 + h * 0.91, d * 0.98],
      [y0 + h * 0.95, d],
      [y0 + h, d],
      [y0 + h, -0.04],
    ];
    addExtrudedProfileX(b, cx - hw, cx + hw, abacusYZ, true);
    // Crisp top cap cornice overhang
    b.addBeveledBox(cx, y0 + h - 0.022, (d - 0.02) * 0.5, w + 0.036, 0.044, d + 0.02, 0.008);
  }
}

// ============================================================================
// 7. corbel_ital_heavy_scroll_bracket (0.26 x 0.78 x 0.62) — cornice_bracket
// ============================================================================

function buildItalHeavyScrollBracket(): RawMeshData {
  const b = new MeshBuilder();
  const W = 0.26;
  const H = 0.78;
  const D = 0.58; // Z in [-0.04, +0.58] -> total depth 0.62

  addItalianateScrollConsole(b, 0, {
    width: W,
    height: H,
    depth: D,
    yBase: 0,
    includeTopAbacus: true,
    highDetail: true,
  });

  // Additional decorative pressed-tin rosette medallions on front upper belly & side flutes
  addHorizontalCylinderZ(b, 0, H * 0.62, D * 0.54, D * 0.64, 0.038, 0.028, 12, true);
  addHorizontalCylinderZ(b, 0, H * 0.62, D * 0.63, D * 0.67, 0.018, 0.01, 10, true);
  // Crisp stepped front drip lip under the modillion block
  b.addBeveledBox(0, H * 0.875, D * 0.92, W * 0.92, 0.034, 0.085, 0.006);

  return b.build();
}

// ============================================================================
// 8. corbel_ital_paired_console_cluster (0.76 x 0.82 x 0.66) — cornice_bracket
// ============================================================================

function buildItalPairedConsoleCluster(): RawMeshData {
  const b = new MeshBuilder();
  const W = 0.76;
  const H = 0.82;
  const hw = W * 0.5;
  const D = 0.62; // Z in [-0.04, +0.62] -> total depth 0.66

  // 1. Shared deep projecting crown cornice return (Y in [0.68, 0.82], Z in [-0.04, +0.62])
  const crownYZ: Vec2[] = [
    [0.68, -0.04],
    [0.68, 0.54],
    [0.712, 0.568],
    [0.742, 0.602],
    [0.788, 0.62],
    [0.812, 0.62],
    [0.82, 0.606],
    [0.82, -0.04],
  ];
  addExtrudedProfileX(b, -hw, hw, crownYZ, true);

  // Underside dentil tooth row between and across the paired consoles (7 crisp blocks)
  for (let i = 0; i < 7; i++) {
    const dx = -0.31 + (i / 6) * 0.62;
    b.addBeveledBox(dx, 0.664, 0.51, 0.044, 0.034, 0.052, 0.005);
  }

  // 2. Twin deep Italianate S-scroll consoles flanking the center frieze panel
  for (const s of [-1, 1]) {
    addItalianateScrollConsole(b, s * 0.242, {
      width: 0.205,
      height: 0.74,
      depth: 0.56,
      yBase: 0,
      includeTopAbacus: false,
      highDetail: false,
    });
  }

  // 3. Central recessed beaded frieze panel & lower tie molding (X in [-0.145, +0.145], Y in [0.15, 0.68])
  // Backing panel slab (Z in [-0.04, +0.055])
  b.addBox(-0.155, 0.15, -0.04, 0.155, 0.68, 0.055);
  // Lower horizontal stepped bed molding tying the two brackets cleanly together
  const tieBarYZ: Vec2[] = [
    [0.145, -0.03],
    [0.145, 0.125],
    [0.175, 0.142],
    [0.205, 0.118],
    [0.205, -0.03],
  ];
  addExtrudedProfileX(b, -0.34, 0.34, tieBarYZ, true);

  // Beveled central coffer border frame (Z in [0.05, +0.108])
  addFrontBeveledBlock(b, 0, 0.642, 0.048, 0.108, 0.275, 0.048, 0.008);
  addFrontBeveledBlock(b, 0, 0.232, 0.048, 0.108, 0.275, 0.048, 0.008);
  addFrontBeveledBlock(b, -0.116, 0.437, 0.048, 0.108, 0.042, 0.365, 0.008);
  addFrontBeveledBlock(b, 0.116, 0.437, 0.048, 0.108, 0.042, 0.365, 0.008);

  // Raised vertical diamond cabochon medallion inside the center frieze panel
  const diaXY: Vec2[] = [
    [0, 0.565],
    [-0.072, 0.437],
    [0, 0.31],
    [0.072, 0.437],
  ];
  addExtrudedProfileZ(b, 0.052, 0.115, diaXY, true);
  addHorizontalCylinderZ(b, 0, 0.437, 0.105, 0.142, 0.034, 0.022, 10, true);

  // Crisp vertical bead studs framing the central medallion
  for (const by of [0.29, 0.585]) {
    addHorizontalCylinderZ(b, 0, by, 0.052, 0.092, 0.015, 0.01, 8, true);
  }
  void H;

  return b.build();
}

// ============================================================================
// 9. pilaster_ital_cast_iron_column (0.24 x 3.45 x 0.26) — pilaster
// ============================================================================

function buildItalCastIronColumn(): RawMeshData {
  const b = new MeshBuilder();
  const H = 3.45;
  const colZ = 0.105; // Embedded back at Z = -0.04, front face reaches Z = +0.22

  // 1. Tall molded cast-iron pedestal plinth (Y in [0.0, 0.58])
  // Base foot slab (0.24 x 0.10 x 0.26)
  b.addBeveledBox(0, 0.048, 0.09, 0.24, 0.096, 0.26, 0.01);
  // Stepped base transition molding
  b.addBeveledBox(0, 0.114, 0.094, 0.218, 0.044, 0.238, 0.008);
  // Main square pedestal die (Y in [0.132, 0.495])
  b.addBeveledBox(0, 0.314, 0.098, 0.194, 0.365, 0.214, 0.008);
  // Recessed beveled relief panels on front (+Z) and exposed sides (±X) of pedestal
  addFrontBeveledBlock(b, 0, 0.314, 0.198, 0.22, 0.128, 0.272, 0.012);
  addFrontBeveledBlock(b, 0, 0.314, 0.214, 0.232, 0.068, 0.165, 0.01);
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * 0.102, 0.314, 0.098, 0.018, 0.265, 0.128, 0.005);
  }
  // Projecting molded pedestal cap cornice (Y in [0.495, 0.58])
  b.addBeveledBox(0, 0.514, 0.095, 0.216, 0.038, 0.236, 0.007);
  b.addBeveledBox(0, 0.556, 0.09, 0.238, 0.048, 0.254, 0.009);

  // 2. Attic turned circular column base (Y in [0.58, 0.72])
  const baseProfile: Vec2[] = [
    [0.106, 0.58],
    [0.108, 0.602],
    [0.096, 0.62],
    [0.084, 0.642],
    [0.095, 0.666],
    [0.088, 0.688],
    [0.082, 0.72],
  ];
  b.addLathe(0, colZ, baseProfile, 14, true);

  // 3. Slender fluted cylindrical cast-iron shaft (Y in [0.72, 2.98])
  const shaftY0 = 0.72;
  const shaftY1 = 2.98;
  const rBot = 0.081;
  const rTop = 0.073;
  b.addCylinder(0, colZ, shaftY0, shaftY1, rBot, rTop, 16, true, true);

  // 12 proud vertical cast-iron flute ribs creating crisp 3D concave-reading flutes!
  const ribCount = 12;
  for (let i = 0; i < ribCount; i++) {
    const a = (i / ribCount) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const p0: Vec3 = [ca * (rBot + 0.005), shaftY0 + 0.025, colZ + sa * (rBot + 0.005)];
    const p1: Vec3 = [ca * (rTop + 0.005), shaftY1 - 0.025, colZ + sa * (rTop + 0.005)];
    addOrientedBar(b, p0, p1, 0.007, 0.009, [ca, 0, sa]);
  }

  // Decorative mid-shaft cast-iron astragal collar ring (Y = 1.48) & upper necking astragal (Y = 2.96)
  b.addLathe(
    0,
    colZ,
    [
      [0.078, 1.455],
      [0.094, 1.472],
      [0.094, 1.494],
      [0.078, 1.512],
    ],
    14,
    true
  );
  b.addLathe(
    0,
    colZ,
    [
      [0.074, 2.935],
      [0.092, 2.952],
      [0.094, 2.974],
      [0.076, 2.99],
    ],
    14,
    true
  );

  // 4. Flared cast-iron Corinthian-inspired capital (Y in [2.98, 3.45])
  const bellProfile: Vec2[] = [
    [0.076, 2.985],
    [0.084, 3.07],
    [0.094, 3.19],
    [0.106, 3.31],
    [0.114, 3.36],
  ];
  b.addLathe(0, colZ, bellProfile, 14, true);

  // Two staggered tiers of upright sculpted cast-iron acanthus leaves around the bell
  // Lower tier: 8 leaves
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const p0: Vec3 = [ca * 0.082, 2.995, colZ + sa * 0.082];
    const p1: Vec3 = [ca * 0.112, 3.165, colZ + sa * 0.112];
    addOrientedBar(b, p0, p1, 0.022, 0.013, [ca, 0, sa]);
    // Curled leaf tip boss
    b.addBeveledBox(ca * 0.118, 3.168, colZ + sa * 0.118, 0.036, 0.026, 0.028, 0.005);
  }
  // Upper tier: 8 taller leaves staggered by pi/8
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const p0: Vec3 = [ca * 0.088, 3.12, colZ + sa * 0.088];
    const p1: Vec3 = [ca * 0.118, 3.32, colZ + sa * 0.118];
    addOrientedBar(b, p0, p1, 0.02, 0.012, [ca, 0, sa]);
  }

  // 4 corner volute scrolls curling beneath the abacus corners
  for (let i = 0; i < 4; i++) {
    const a = ((i + 0.5) / 4) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const vx = ca * 0.125;
    const vz = colZ + sa * 0.125;
    b.addCylinder(vx, vz, 3.295, 3.362, 0.024, 0.028, 8, true, true);
  }

  // Molded projecting square abacus cap (Y in [3.355, 3.45])
  b.addBeveledBox(0, 3.378, 0.095, 0.218, 0.044, 0.236, 0.008);
  b.addBeveledBox(0, 3.424, 0.09, 0.24, 0.052, 0.256, 0.009);
  // Central abacus front flower boss
  addHorizontalCylinderZ(b, 0, 3.405, 0.205, 0.232, 0.024, 0.016, 8, true);

  // Subtle rear wall anchor flange so column embeds cleanly into brick wall without gap
  b.addBox(-0.075, 0.0, -0.04, 0.075, H, 0.03);

  return b.build();
}

// ============================================================================
// 10. sf_ital_cast_iron_bay (2.25 x 3.35 x 0.44) — storefront
// ============================================================================

function buildItalCastIronStorefrontBay(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.25;
  const H = 3.35;
  const hw = W * 0.5;
  const bulkH = 0.48;
  const transomY = 2.52;
  const lintelY = 3.16;

  // 1. Low paneled cast-iron bulkhead base (Y in [0.0, 0.48], Z in [-0.22, +0.14])
  // Base granite/iron plinth curb
  b.addBeveledBox(0, 0.045, -0.04, W - 0.04, 0.09, 0.34, 0.009);
  // Solid bulkhead core panel wall (between flanking piers)
  b.addBox(-hw + 0.12, 0.088, -0.18, hw - 0.12, 0.425, 0.05);

  // 3 recessed double-beveled cast-iron bulkhead panels (X = -0.64, 0, +0.64)
  const panelCenters = [-0.645, 0.0, 0.645];
  const panelW = 0.56;
  for (const pcx of panelCenters) {
    // Outer frame stiles & rails around each recessed panel (Z in [0.04, +0.105])
    addFrontBeveledBlock(b, pcx, 0.382, 0.045, 0.102, panelW, 0.042, 0.007);
    addFrontBeveledBlock(b, pcx, 0.122, 0.045, 0.102, panelW, 0.042, 0.007);
    addFrontBeveledBlock(b, pcx - panelW * 0.5 + 0.024, 0.252, 0.045, 0.102, 0.048, 0.22, 0.007);
    addFrontBeveledBlock(b, pcx + panelW * 0.5 - 0.024, 0.252, 0.045, 0.102, 0.048, 0.22, 0.007);
    // Proud raised chamfered central panel plaque inside coffer
    addFrontBeveledBlock(b, pcx, 0.252, 0.048, 0.096, panelW - 0.15, 0.148, 0.014);
    // Crisp central geometric diamond boss
    const dXY: Vec2[] = [
      [pcx, 0.305],
      [pcx - 0.095, 0.252],
      [pcx, 0.199],
      [pcx + 0.095, 0.252],
    ];
    addExtrudedProfileZ(b, 0.092, 0.114, dXY, true);
  }

  // Projecting molded display window sill ledge (Y in [0.415, 0.485], Z in [-0.20, +0.145])
  const sillYZ: Vec2[] = [
    [0.415, -0.2],
    [0.415, 0.118],
    [0.436, 0.145],
    [0.468, 0.145],
    [0.485, 0.122],
    [0.485, -0.2],
  ];
  addExtrudedProfileX(b, -hw + 0.06, hw - 0.06, sillYZ, true);

  // 2. Flanking slender recessed cast-iron storefront jamb piers (X = ±1.06, Y in [0.0, 3.16])
  for (const s of [-1, 1]) {
    const px = s * (hw - 0.065);
    // Deep recessed reveal jamb liner (Z in [-0.26, +0.11])
    b.addBeveledBox(px, lintelY * 0.5, -0.075, 0.13, lintelY, 0.37, 0.009);
    // Molded pedestal plinth foot at base of jamb pier
    b.addBeveledBox(px, 0.24, -0.045, 0.152, 0.48, 0.39, 0.01);
    // Front cast-iron fluted pilaster face strip (Y in [0.50, 2.94])
    addFrontBeveledBlock(b, px - 0.028, 1.72, 0.102, 0.142, 0.032, 2.44, 0.005);
    addFrontBeveledBlock(b, px + 0.028, 1.72, 0.102, 0.142, 0.032, 2.44, 0.005);
    // Upper capital console cap supporting lintel (Y in [2.95, 3.16])
    b.addBeveledBox(px, 3.01, 0.02, 0.155, 0.085, 0.28, 0.009);
    b.addBeveledBox(px, 3.105, 0.03, 0.172, 0.105, 0.31, 0.01);
  }

  // 3. Crisp thin vertical display mullions (Y in [0.48, 2.46], Z in [-0.15, -0.02]) — OPEN GLAZING!
  for (const mx of [-0.34, 0.34]) {
    // Slender beveled cast-iron mullion shaft
    b.addBeveledBox(mx, (bulkH + transomY - 0.04) * 0.5, -0.085, 0.046, transomY - bulkH - 0.04, 0.11, 0.007);
    // Proud outer front nose bead on mullion
    b.addBeveledBox(mx, (bulkH + transomY - 0.04) * 0.5, -0.022, 0.022, transomY - bulkH - 0.06, 0.032, 0.004);
    // Miniature turned base foot & capital collar at mullion ends
    b.addBeveledBox(mx, bulkH + 0.025, -0.08, 0.072, 0.048, 0.132, 0.006);
    b.addBeveledBox(mx, transomY - 0.075, -0.08, 0.072, 0.048, 0.132, 0.006);
  }
  // Thin inner perimeter glazing bead along bottom & top of display opening (NO solid glass quad!)
  b.addBox(-hw + 0.12, bulkH, -0.13, hw - 0.12, bulkH + 0.026, -0.06);

  // 4. Stepped horizontal transom bar & tall divided transom grid (Y in [2.44, 3.16]) — OPEN GLAZING!
  const transomBarYZ: Vec2[] = [
    [2.44, -0.19],
    [2.44, 0.075],
    [2.472, 0.105],
    [2.515, 0.105],
    [2.542, 0.078],
    [2.542, -0.19],
  ];
  addExtrudedProfileX(b, -hw + 0.11, hw - 0.11, transomBarYZ, true);

  // Crisp dentil beads along underside of transom bar
  for (let i = 0; i < 11; i++) {
    const dx = -0.88 + (i / 10) * 1.76;
    b.addBeveledBox(dx, 2.428, 0.058, 0.034, 0.024, 0.034, 0.004);
  }

  // Tall divided transom grid: 5 vertical muntins + 1 horizontal mid bar (6x2 open transom lights!)
  const tBot = 2.54;
  const tTop = lintelY;
  const tMidY = (tBot + tTop) * 0.5;
  for (let i = 1; i <= 5; i++) {
    const tx = -hw + 0.13 + ((W - 0.26) * i) / 6;
    b.addBeveledBox(tx, tMidY, -0.085, 0.024, tTop - tBot, 0.072, 0.004);
  }
  // Horizontal mid-transom muntin bar
  b.addBeveledBox(0, tMidY, -0.085, W - 0.24, 0.024, 0.072, 0.004);

  // 5. Cast-iron crowning storefront lintel cornice (Y in [3.15, 3.35], Z in [-0.24, +0.18])
  const lintelYZ: Vec2[] = [
    [3.15, -0.24],
    [3.15, 0.115],
    [3.195, 0.132],
    [3.248, 0.132],
    [3.28, 0.162],
    [3.305, 0.18],
    [3.338, 0.18],
    [3.35, 0.165],
    [3.35, -0.24],
  ];
  addExtrudedProfileX(b, -hw, hw, lintelYZ, true);

  // Cast-iron bolted rosette bosses along the lintel fascia
  for (const rx of [-0.94, -0.34, 0.34, 0.94]) {
    addHorizontalCylinderZ(b, rx, 3.225, 0.126, 0.162, 0.034, 0.024, 10, true);
  }
  void H;

  return b.build();
}

// ============================================================================
// 11. door_ital_recessed_double_shop (1.55 x 2.85 x 0.48) — door
// ============================================================================

function buildItalRecessedDoubleShopDoor(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.55;
  const H = 2.85;
  const hw = W * 0.5;
  const doorTopY = 2.18;
  const transomTopY = 2.71;

  // 1. Threshold step & deep recessed vestibule jambs (Z in [-0.30, +0.16])
  // Beveled cast-iron/stone threshold sill
  b.addBeveledBox(0, 0.024, -0.075, W - 0.04, 0.048, 0.43, 0.008);
  // Subtle anti-slip tread ribs on threshold step
  for (const tz of [-0.12, -0.04, 0.04, 0.1]) {
    b.addBox(-hw + 0.1, 0.046, tz - 0.01, hw - 0.1, 0.053, tz + 0.01);
  }

  // Deep paneled vestibule jamb piers (X = ±0.725, Y in [0.0, 2.71], Z in [-0.30, +0.12])
  for (const s of [-1, 1]) {
    const jx = s * (hw - 0.055);
    b.addBeveledBox(jx, transomTopY * 0.5, -0.09, 0.11, transomTopY, 0.42, 0.009);
    // Exterior slim molded jamb casing pilaster strip
    addFrontBeveledBlock(b, s * (hw - 0.055), transomTopY * 0.5, 0.1, 0.14, 0.11, transomTopY - 0.04, 0.009);
    // Recessed vertical cheek panel molding inside vestibule reveal (facing inward)
    const inwardX = s < 0 ? jx + 0.052 : jx - 0.052;
    b.addBeveledBox(inwardX, 1.08, -0.04, 0.018, 1.88, 0.24, 0.005);
  }
  // Recessed vestibule head soffit
  b.addBox(-hw + 0.08, transomTopY - 0.02, -0.3, hw - 0.08, transomTopY + 0.02, 0.12);

  // 2. Twin tall narrow recessed Italianate shop door leaves (Z in [-0.24, -0.175])
  // Open upper glazing frames — NO solid glass quads!
  const leafZ = -0.208;
  const leafD = 0.062;
  const leafBotY = 0.05;
  const leafTopY = doorTopY - 0.012;
  const lockRailBot = 0.88;
  const lockRailTop = 1.01;
  const leafW = 0.652;

  for (const s of [-1, 1]) {
    const xInner = s * 0.012;
    const xOuter = s * (0.012 + leafW);
    const lcx = (xInner + xOuter) * 0.5;
    const xMin = Math.min(xInner, xOuter);
    const xMax = Math.max(xInner, xOuter);

    // Outer & inner vertical stiles (0.092m wide)
    const stileW = 0.092;
    b.addBeveledBox(xMin + stileW * 0.5, (leafBotY + leafTopY) * 0.5, leafZ, stileW, leafTopY - leafBotY, leafD, 0.007);
    b.addBeveledBox(xMax - stileW * 0.5, (leafBotY + leafTopY) * 0.5, leafZ, stileW, leafTopY - leafBotY, leafD, 0.007);

    // Wide bottom rail, lock rail, and top rail
    b.addBeveledBox(lcx, 0.145, leafZ, leafW - 0.006, 0.19, leafD, 0.007);
    b.addBeveledBox(lcx, (lockRailBot + lockRailTop) * 0.5, leafZ, leafW - 0.006, lockRailTop - lockRailBot, leafD, 0.007);
    b.addBeveledBox(lcx, leafTopY - 0.052, leafZ, leafW - 0.006, 0.104, leafD, 0.007);

    // Molded lower panel backing + proud beveled raised panel on both exterior (+Z) & interior (-Z)
    const panW = leafW - stileW * 2 + 0.016;
    const panH = lockRailBot - 0.24;
    const panCy = (0.24 + lockRailBot) * 0.5;
    b.addBox(lcx - panW * 0.5, 0.235, leafZ - 0.015, lcx + panW * 0.5, lockRailBot + 0.005, leafZ + 0.015);
    // Exterior raised beveled bolection panel
    addFrontBeveledBlock(b, lcx, panCy, leafZ + 0.012, leafZ + 0.044, panW - 0.055, panH - 0.065, 0.015);
    // Interior raised beveled panel
    b.addBeveledBox(lcx, panCy, leafZ - 0.022, panW - 0.065, panH - 0.075, 0.022, 0.008);

    // Protective metal kickplate along bottom of door exterior (+Z)
    addFrontBeveledBlock(b, lcx, 0.138, leafZ + 0.028, leafZ + 0.042, leafW - 0.036, 0.152, 0.004);

    // Crisp bolection glazing bead frame lining the OPEN upper glass aperture (Y in [1.01, 2.065])
    const glBot = lockRailTop;
    const glTop = leafTopY - 0.104;
    const glW = leafW - stileW * 2;
    b.addBeveledBox(lcx, glBot + 0.012, leafZ + 0.014, glW + 0.024, 0.024, 0.038, 0.004);
    b.addBeveledBox(lcx, glTop - 0.012, leafZ + 0.014, glW + 0.024, 0.024, 0.038, 0.004);
    // Subtle Italianate curved corner brackets inside top corners of the upper glazing opening
    for (const cs of [-1, 1]) {
      b.addBeveledBox(lcx + cs * (glW * 0.5 - 0.028), glTop - 0.038, leafZ, 0.056, 0.048, 0.034, 0.005);
    }

    // Exterior vertical brass/iron pull handle + beveled escutcheon backplate
    const hx = s * 0.088;
    addFrontBeveledBlock(b, hx, 1.03, leafZ + 0.028, leafZ + 0.044, 0.048, 0.34, 0.005);
    // Upper & lower handle standoff posts
    addHorizontalCylinderZ(b, hx, 1.16, leafZ + 0.04, leafZ + 0.102, 0.011, 0.011, 8, true);
    addHorizontalCylinderZ(b, hx, 0.9, leafZ + 0.04, leafZ + 0.102, 0.011, 0.011, 8, true);
    // Vertical grip handle bar
    b.addCylinder(hx, leafZ + 0.102, 0.885, 1.175, 0.013, 0.013, 10, true, true);
  }

  // Central meeting astragal strip + keyhole escutcheon
  b.addBeveledBox(0, (leafBotY + leafTopY) * 0.5, leafZ + 0.032, 0.032, leafTopY - leafBotY, 0.024, 0.005);

  // 3. Molded horizontal transom bar & tall divided rectangular transom (Y in [2.17, 2.70]) — OPEN GLAZING!
  const transomBarYZ: Vec2[] = [
    [2.17, -0.27],
    [2.17, 0.055],
    [2.205, 0.085],
    [2.248, 0.085],
    [2.275, 0.055],
    [2.275, -0.27],
  ];
  addExtrudedProfileX(b, -hw + 0.09, hw - 0.09, transomBarYZ, true);

  // Petite dentil studs under transom bar
  for (let i = 0; i < 7; i++) {
    const dx = -0.54 + (i / 6) * 1.08;
    b.addBeveledBox(dx, 2.158, 0.042, 0.032, 0.022, 0.032, 0.004);
  }

  // Open 3x2 divided rectangular transom muntins (Z in [-0.22, -0.15])
  const trBot = 2.272;
  const trTop = transomTopY - 0.015;
  const trMidY = (trBot + trTop) * 0.5;
  for (const tx of [-0.225, 0.225]) {
    b.addBeveledBox(tx, trMidY, -0.185, 0.026, trTop - trBot, 0.068, 0.005);
  }
  b.addBeveledBox(0, trMidY, -0.185, W - 0.22, 0.026, 0.068, 0.005);

  // 4. Projecting Italianate cast-iron door hood lintel cornice (Y in [2.70, 2.85], Z in [-0.26, +0.18])
  const hoodYZ: Vec2[] = [
    [2.7, -0.26],
    [2.7, 0.128],
    [2.742, 0.148],
    [2.785, 0.18],
    [2.835, 0.18],
    [2.85, 0.162],
    [2.85, -0.26],
  ];
  addExtrudedProfileX(b, -hw, hw, hoodYZ, true);

  // End console corbel blocks supporting the door lintel hood
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * (hw - 0.055), 2.64, 0.04, 0.165, 0.105, 0.125, 0.009);
  }
  void H;

  return b.build();
}

// ============================================================================
// 12. orn_ital_frieze_coffer_panel (1.35 x 0.46 x 0.14) — facade_ornament
// ============================================================================

function buildItalFriezeCofferPanel(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.35;
  const H = 0.46;
  const hw = W * 0.5;
  const cy = H * 0.5;

  // 1. Recessed shadow backing plate (Z in [-0.02, +0.028])
  b.addBox(-hw + 0.01, 0.01, -0.02, hw - 0.01, H - 0.01, 0.028);

  // 2. Outer stepped molding frame (top & bottom horizontal rails + left & right vertical stiles)
  // Bottom rail profile (Y in [0.0, 0.068], Z up to +0.105)
  const botRailYZ: Vec2[] = [
    [0.0, -0.02],
    [0.0, 0.095],
    [0.022, 0.108],
    [0.05, 0.104],
    [0.068, 0.072],
    [0.068, -0.02],
  ];
  addExtrudedProfileX(b, -hw, hw, botRailYZ, true);

  // Top rail profile (Y in [0.392, 0.46], Z up to +0.112)
  const topRailYZ: Vec2[] = [
    [0.392, -0.02],
    [0.392, 0.072],
    [0.412, 0.106],
    [0.442, 0.112],
    [0.46, 0.098],
    [0.46, -0.02],
  ];
  addExtrudedProfileX(b, -hw, hw, topRailYZ, true);

  // Left & right vertical end stiles
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * (hw - 0.042), cy, -0.02, 0.108, 0.084, H - 0.128, 0.012);
    // Corner eared rosette square bosses at all 4 corners
    for (const sy of [0.044, H - 0.044]) {
      addFrontBeveledBlock(b, s * (hw - 0.044), sy, 0.06, 0.118, 0.076, 0.076, 0.01);
      addHorizontalCylinderZ(b, s * (hw - 0.044), sy, 0.11, 0.128, 0.018, 0.012, 8, true);
    }
  }

  // 3. Inner double-beveled recessed coffer frame (X in [-0.57, +0.57], Y in [0.075, 0.385])
  addFrontBeveledBlock(b, 0, 0.368, 0.024, 0.082, 1.14, 0.036, 0.008);
  addFrontBeveledBlock(b, 0, 0.092, 0.024, 0.082, 1.14, 0.036, 0.008);
  addFrontBeveledBlock(b, -0.552, cy, 0.024, 0.082, 0.036, 0.244, 0.008);
  addFrontBeveledBlock(b, 0.552, cy, 0.024, 0.082, 0.036, 0.244, 0.008);

  // Delicate pearl-bead molding studs running along inner top & bottom coffer edges (9 per edge)
  for (let i = 0; i < 9; i++) {
    const bx = -0.44 + (i / 8) * 0.88;
    addHorizontalCylinderZ(b, bx, 0.368, 0.076, 0.094, 0.012, 0.008, 6, true);
    addHorizontalCylinderZ(b, bx, 0.092, 0.076, 0.094, 0.012, 0.008, 6, true);
  }

  // 4. Raised central sculpted diamond-and-oval boss medallion (Z up to +0.12)
  // Faceted horizontal diamond lozenge baseplate (0.58m x 0.21m)
  const lozengeXY: Vec2[] = [
    [0, cy + 0.105],
    [-0.295, cy],
    [0, cy - 0.105],
    [0.295, cy],
  ];
  addExtrudedProfileZ(b, 0.026, 0.072, lozengeXY, true);

  // Inner stepped oval medallion outer ring (16-segment ellipse, rx = 0.195, ry = 0.086)
  const ovalPts1: Vec2[] = [];
  const ovalPts2: Vec2[] = [];
  const ovalPts3: Vec2[] = [];
  const segs = 16;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    ovalPts1.push([ca * 0.195, cy + sa * 0.086]);
    ovalPts2.push([ca * 0.145, cy + sa * 0.062]);
    ovalPts3.push([ca * 0.088, cy + sa * 0.038]);
  }
  addExtrudedProfileZ(b, 0.068, 0.094, ovalPts1, true);
  addExtrudedProfileZ(b, 0.09, 0.11, ovalPts2, true);
  addExtrudedProfileZ(b, 0.106, 0.12, ovalPts3, true);

  // Flanking sculpted horizontal scroll/reed wings extending cleanly toward coffer ends
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * 0.365, cy, 0.026, 0.076, 0.2, 0.056, 0.009);
    addFrontBeveledBlock(b, s * 0.38, cy, 0.072, 0.092, 0.14, 0.024, 0.005);
    addHorizontalCylinderZ(b, s * 0.485, cy, 0.026, 0.082, 0.026, 0.018, 8, true);
  }

  return b.build();
}

// ============================================================================
// Exported Procedural Catalog Entries (12 American Italianate Row Assets)
// ============================================================================

export const HIST_ITALIANATE_ROW: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'win_ital_eyebrow_hood',
      name: '1880s Italianate Curved Limestone Eyebrow Hood Window',
      category: 'window',
      tags: ['historical', 'italianate', 'hood_only', 'curved_hood', 'double_hung'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_ital_eyebrow_hood',
        params: {},
      },
      bounds: { width: 1.05, height: 2.05, depth: 0.42 },
      embedDepth: 0.22,
      protrusionDepth: 0.2,
      cutout: { width: 0.96, height: 1.98, offsetY: 0.02 },
      sockets: [],
      defaultColor: [0.86, 0.84, 0.79],
      roughness: 0.74,
      metalness: 0.02,
    },
    generate: () => buildItalEyebrowHoodWindow(),
  },
  {
    manifest: {
      id: 'win_ital_pediment_eared_hood',
      name: '1880s Italianate Triangular Pedimented Eared Hood Window',
      category: 'window',
      tags: ['historical', 'italianate', 'hood_only', 'pedimented', 'double_hung'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_ital_pediment_eared_hood',
        params: {},
      },
      bounds: { width: 1.05, height: 2.05, depth: 0.44 },
      embedDepth: 0.22,
      protrusionDepth: 0.22,
      cutout: { width: 0.96, height: 1.98, offsetY: 0.02 },
      sockets: [],
      defaultColor: [0.88, 0.86, 0.81],
      roughness: 0.72,
      metalness: 0.02,
    },
    generate: () => buildItalPedimentEaredHoodWindow(),
  },
  {
    manifest: {
      id: 'win_ital_segmental_keystone_hood',
      name: '1880s Italianate Segmental Arched Keystone Hood Window',
      category: 'window',
      tags: ['historical', 'italianate', 'hood_only', 'arched', 'double_hung'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_ital_segmental_keystone_hood',
        params: {},
      },
      bounds: { width: 1.05, height: 2.05, depth: 0.42 },
      embedDepth: 0.22,
      protrusionDepth: 0.2,
      cutout: { width: 0.96, height: 1.98, offsetY: 0.02 },
      sockets: [],
      defaultColor: [0.84, 0.81, 0.75],
      roughness: 0.76,
      metalness: 0.02,
    },
    generate: () => buildItalSegmentalKeystoneHoodWindow(),
  },
  {
    manifest: {
      id: 'win_ital_top_short_lintel',
      name: '1880s Italianate Top-Story Stepped Eared Lintel Window',
      category: 'window',
      tags: ['historical', 'italianate', 'hood_only', 'top_story', 'minimal_trim'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_ital_top_short_lintel',
        params: {},
      },
      bounds: { width: 1.05, height: 1.55, depth: 0.38 },
      embedDepth: 0.21,
      protrusionDepth: 0.17,
      cutout: { width: 0.96, height: 1.48, offsetY: 0.02 },
      sockets: [],
      defaultColor: [0.86, 0.84, 0.79],
      roughness: 0.74,
      metalness: 0.02,
    },
    generate: () => buildItalTopShortLintelWindow(),
  },
  {
    manifest: {
      id: 'win_ital_frieze_paired_arched',
      name: '1880s Italianate Paired Arched Attic Frieze Eyebrow Window',
      category: 'facade_ornament',
      tags: ['historical', 'italianate', 'attic_frieze', 'eyebrow_window', 'arched'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_ital_frieze_paired_arched',
        params: {},
      },
      bounds: { width: 1.15, height: 0.56, depth: 0.22 },
      embedDepth: 0.06,
      protrusionDepth: 0.16,
      sockets: [],
      defaultColor: [0.87, 0.85, 0.8],
      roughness: 0.72,
      metalness: 0.04,
    },
    generate: () => buildItalFriezePairedArched(),
  },
  {
    manifest: {
      id: 'win_ital_frieze_single_oculus',
      name: '1880s Italianate Sculpted Frieze Vent & Scroll Console Window',
      category: 'facade_ornament',
      tags: ['historical', 'italianate', 'attic_frieze', 'eyebrow_window'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_ital_frieze_single_oculus',
        params: {},
      },
      bounds: { width: 0.95, height: 0.52, depth: 0.22 },
      embedDepth: 0.06,
      protrusionDepth: 0.16,
      sockets: [],
      defaultColor: [0.85, 0.83, 0.78],
      roughness: 0.72,
      metalness: 0.06,
    },
    generate: () => buildItalFriezeSingleOculus(),
  },
  {
    manifest: {
      id: 'corbel_ital_heavy_scroll_bracket',
      name: '1880s Italianate Deep Pressed-Tin S-Scroll Cornice Bracket',
      category: 'cornice_bracket',
      tags: ['historical', 'italianate', 'corbel', 'paired_bracket', 'ornate'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'corbel_ital_heavy_scroll_bracket',
        params: {},
      },
      bounds: { width: 0.26, height: 0.78, depth: 0.62 },
      embedDepth: 0.04,
      protrusionDepth: 0.58,
      sockets: [],
      defaultColor: [0.88, 0.86, 0.82],
      roughness: 0.62,
      metalness: 0.12,
    },
    generate: () => buildItalHeavyScrollBracket(),
  },
  {
    manifest: {
      id: 'corbel_ital_paired_console_cluster',
      name: '1880s Italianate Paired Cornice Console Cluster & Frieze Panel',
      category: 'cornice_bracket',
      tags: ['historical', 'italianate', 'corbel', 'paired_bracket', 'clustered'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'corbel_ital_paired_console_cluster',
        params: {},
      },
      bounds: { width: 0.76, height: 0.82, depth: 0.66 },
      embedDepth: 0.04,
      protrusionDepth: 0.62,
      sockets: [],
      defaultColor: [0.88, 0.86, 0.82],
      roughness: 0.62,
      metalness: 0.12,
    },
    generate: () => buildItalPairedConsoleCluster(),
  },
  {
    manifest: {
      id: 'pilaster_ital_cast_iron_column',
      name: '1880s Italianate Fluted Cast-Iron Storefront Column',
      category: 'pilaster',
      tags: ['historical', 'italianate', 'cast_iron', 'storefront_column'],
      eraRange: [1870, 1910],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'pilaster_ital_cast_iron_column',
        params: {},
      },
      bounds: { width: 0.24, height: 3.45, depth: 0.26 },
      embedDepth: 0.04,
      protrusionDepth: 0.22,
      sockets: [],
      defaultColor: [0.88, 0.86, 0.81],
      roughness: 0.48,
      metalness: 0.42,
    },
    generate: () => buildItalCastIronColumn(),
  },
  {
    manifest: {
      id: 'sf_ital_cast_iron_bay',
      name: '1880s Italianate Slender Cast-Iron Glazed Storefront Bay',
      category: 'storefront',
      tags: ['historical', 'italianate', 'cast_iron', 'commercial'],
      eraRange: [1870, 1910],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'sf_ital_cast_iron_bay',
        params: {},
      },
      bounds: { width: 2.25, height: 3.35, depth: 0.44 },
      embedDepth: 0.26,
      protrusionDepth: 0.18,
      cutout: { width: 2.08, height: 3.16, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.22, 0.25, 0.22],
      roughness: 0.5,
      metalness: 0.44,
    },
    generate: () => buildItalCastIronStorefrontBay(),
  },
  {
    manifest: {
      id: 'door_ital_recessed_double_shop',
      name: '1880s Italianate Recessed Glazed Double Shopfront Door',
      category: 'door',
      tags: ['historical', 'italianate', 'entrance', 'cast_iron', 'commercial'],
      eraRange: [1870, 1910],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_ital_recessed_double_shop',
        params: {},
      },
      bounds: { width: 1.55, height: 2.85, depth: 0.48 },
      embedDepth: 0.3,
      protrusionDepth: 0.18,
      cutout: { width: 1.4, height: 2.74, offsetY: 0.0 },
      sockets: [],
      defaultColor: [0.18, 0.24, 0.2],
      roughness: 0.52,
      metalness: 0.28,
    },
    generate: () => buildItalRecessedDoubleShopDoor(),
  },
  {
    manifest: {
      id: 'orn_ital_frieze_coffer_panel',
      name: '1880s Italianate Cornice Frieze Coffer & Oval Boss Panel',
      category: 'facade_ornament',
      tags: ['historical', 'italianate', 'frieze_panel', 'cornice'],
      eraRange: [1870, 1910],
      buildingTypes: ['residential', 'commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'orn_ital_frieze_coffer_panel',
        params: {},
      },
      bounds: { width: 1.35, height: 0.46, depth: 0.14 },
      embedDepth: 0.02,
      protrusionDepth: 0.12,
      sockets: [],
      defaultColor: [0.87, 0.85, 0.8],
      roughness: 0.68,
      metalness: 0.08,
    },
    generate: () => buildItalFriezeCofferPanel(),
  },
];
