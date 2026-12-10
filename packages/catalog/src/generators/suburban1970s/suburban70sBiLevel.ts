import {
  MeshBuilder,
  makeTransformMatrix,
  type RawMeshData,
  type Vec2,
  type Vec3,
} from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

// ============================================================================
// Shared Micro-Geometry Primitives (Watertight, Strictly Outward-Wound)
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

/** Add an oriented rectangular bar between 3D points `p0` and `p1` with half-width `hw` and half-thickness `ht`. */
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
    const alt: Vec3 = Math.abs(ty) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    ux = ty * alt[2] - tz * alt[1];
    uy = tz * alt[0] - tx * alt[2];
    uz = tx * alt[1] - ty * alt[0];
    uLen = Math.hypot(ux, uy, uz) || 1;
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

/** Add a front-beveled rectangular block anchored at `zBack` and projecting to `zFront` (20 triangles). */
function addFrontBeveledBlock(
  b: MeshBuilder,
  cx: number,
  cy: number,
  zBack: number,
  zFront: number,
  w: number,
  h: number,
  bevel = 0.01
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
  // 4 straight sides
  b.addQuad([cx - hw, cy - hh, zBack], [cx + hw, cy - hh, zBack], [cx + hw, cy - hh, zMid], [cx - hw, cy - hh, zMid]);
  b.addQuad([cx + hw, cy - hh, zBack], [cx + hw, cy + hh, zBack], [cx + hw, cy + hh, zMid], [cx + hw, cy - hh, zMid]);
  b.addQuad([cx + hw, cy + hh, zBack], [cx - hw, cy + hh, zBack], [cx - hw, cy + hh, zMid], [cx + hw, cy + hh, zMid]);
  b.addQuad([cx - hw, cy + hh, zBack], [cx - hw, cy - hh, zBack], [cx - hw, cy - hh, zMid], [cx - hw, cy + hh, zMid]);
  // 4 beveled slopes
  b.addQuad([cx - hw, cy - hh, zMid], [cx + hw, cy - hh, zMid], [cx + iw, cy - ih, zFront], [cx - iw, cy - ih, zFront]);
  b.addQuad([cx + hw, cy - hh, zMid], [cx + hw, cy + hh, zMid], [cx + iw, cy + ih, zFront], [cx + iw, cy - ih, zFront]);
  b.addQuad([cx + hw, cy + hh, zMid], [cx - hw, cy + hh, zMid], [cx - iw, cy + ih, zFront], [cx + iw, cy + ih, zFront]);
  b.addQuad([cx - hw, cy + hh, zMid], [cx - hw, cy - hh, zMid], [cx - iw, cy - ih, zFront], [cx - iw, cy + ih, zFront]);
  // Front face (+Z)
  b.addQuad([cx - iw, cy - ih, zFront], [cx + iw, cy - ih, zFront], [cx + iw, cy + ih, zFront], [cx - iw, cy + ih, zFront]);
}

/** Add an angled 3D louver slat extruded along X (`x0..x1`), tilted downward toward `+Z`. */
function addAngledLouverSlatX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  zBack: number,
  zFront: number,
  heightDrop: number,
  thickness: number
): void {
  const halfT = thickness * 0.5;
  const dz = zFront - zBack;
  const dy = -heightDrop;
  const len = Math.hypot(dz, dy) || 1;
  const ny = dz / len;
  const nz = -dy / len;

  const yTop = cy + heightDrop * 0.5;
  const yBot = cy - heightDrop * 0.5;

  const profileYZ: Vec2[] = [
    [yTop + ny * halfT, zBack + nz * halfT],
    [yBot + ny * halfT, zFront + nz * halfT],
    [yBot - ny * halfT, zFront - nz * halfT],
    [yTop - ny * halfT, zBack - nz * halfT],
  ];
  addExtrudedProfileX(b, x0, x1, profileYZ, true);
}

// ============================================================================
// Shared 1970s Suburban Bi-Level Helpers (Clean Flat Casing, Louvered Shutters)
// ============================================================================

/**
 * Sleek 1970s louvered exterior shutter mounted proud at `Z ∈ [0.0, 0.045]`.
 * Crisp flat-beveled perimeter stiles/rails, shadow backing plate, and angled 3D louver slats.
 */
function addSub70sLouveredShutter(
  b: MeshBuilder,
  xMin: number,
  xMax: number,
  yBot: number,
  yTop: number,
  slatsTotal = 14
): void {
  const w = xMax - xMin;
  const h = yTop - yBot;
  const cx = (xMin + xMax) * 0.5;
  const cy = (yBot + yTop) * 0.5;
  const stileW = 0.042;
  const topRailH = 0.062;
  const botRailH = 0.078;
  const midRailH = 0.056;
  const midRailY = yBot + h * 0.48;
  const zFront = 0.045;

  // Thin shadow backing plate flush to exterior wall
  b.addBox(xMin + 0.012, yBot + 0.012, 0.0, xMax - 0.012, yTop - 0.012, 0.01);

  // Outer stiles (crisp 1970s flat-bevel profile)
  addFrontBeveledBlock(b, xMin + stileW * 0.5, cy, 0.0, zFront, stileW, h, 0.006);
  addFrontBeveledBlock(b, xMax - stileW * 0.5, cy, 0.0, zFront, stileW, h, 0.006);

  // Top, mid divider, and bottom rails
  const innerW = w - stileW * 2 + 0.004;
  addFrontBeveledBlock(b, cx, yTop - topRailH * 0.5, 0.0, zFront, innerW, topRailH, 0.005);
  addFrontBeveledBlock(b, cx, midRailY, 0.0, zFront, innerW, midRailH, 0.005);
  addFrontBeveledBlock(b, cx, yBot + botRailH * 0.5, 0.0, zFront, innerW, botRailH, 0.005);

  // Angled 3D louver slats split across lower and upper bays
  const lowerCount = Math.floor(slatsTotal / 2);
  const upperCount = slatsTotal - lowerCount;
  const slatX0 = xMin + stileW - 0.002;
  const slatX1 = xMax - stileW + 0.002;

  const lowerBot = yBot + botRailH + 0.016;
  const lowerTop = midRailY - midRailH * 0.5 - 0.016;
  for (let i = 0; i < lowerCount; i++) {
    const sy = lowerBot + ((lowerTop - lowerBot) * (i + 0.5)) / lowerCount;
    addAngledLouverSlatX(b, slatX0, slatX1, sy, 0.01, 0.041, 0.032, 0.01);
  }

  const upperBot = midRailY + midRailH * 0.5 + 0.016;
  const upperTop = yTop - topRailH - 0.016;
  for (let i = 0; i < upperCount; i++) {
    const sy = upperBot + ((upperTop - upperBot) * (i + 0.5)) / upperCount;
    addAngledLouverSlatX(b, slatX0, slatX1, sy, 0.01, 0.041, 0.032, 0.01);
  }

  // Subtle top & bottom 1970s shutter mounting screw-cap buttons on outer stile
  const capX = cx < 0 ? xMin + stileW * 0.5 : xMax - stileW * 0.5;
  for (const hy of [yBot + 0.11, yTop - 0.11]) {
    b.addBox(capX - 0.008, hy - 0.008, zFront - 0.002, capX + 0.008, hy + 0.008, zFront + 0.005);
  }
}

/**
 * Clean 1970s projecting beveled wood window sill with drip undercut and flat apron molding.
 */
function addSub70sWindowSillAndApron(
  b: MeshBuilder,
  W: number,
  embedDepth: number,
  protrusionDepth: number,
  yTop = 0.042
): void {
  const hw = W * 0.5;
  const sillProj = Math.min(protrusionDepth, 0.136);
  const sillYZ: Vec2[] = [
    [yTop - 0.056, -embedDepth],
    [yTop - 0.056, sillProj - 0.016],
    [yTop - 0.064, sillProj - 0.012], // drip groove lip
    [yTop - 0.064, sillProj],
    [yTop - 0.022, sillProj],
    [yTop - 0.006, 0.015], // crisp 1970s sloped wash
    [yTop, -0.025],
    [yTop, -embedDepth],
  ];
  addExtrudedProfileX(b, -(hw + 0.045), hw + 0.045, sillYZ, true);

  // Clean flat beveled 1970s under-sill wood apron
  addFrontBeveledBlock(b, 0, yTop - 0.088, 0.0, 0.044, W + 0.04, 0.056, 0.007);
}

/**
 * Clean 1970s flat exterior wood casing + slim anodized metal header drip-cap flashing.
 */
function addSub70sFlatCasingAndDripCap(
  b: MeshBuilder,
  W: number,
  H: number,
  embedDepth: number,
  protrusionDepth: number,
  casingW = 0.072,
  sillTopY = 0.042
): { innerHW: number; headBotY: number } {
  const hw = W * 0.5;
  const innerHW = hw - casingW;
  const headBotY = H - casingW;
  const capProj = Math.min(protrusionDepth - 0.01, 0.108);

  // Recessed interior wood jamb liners (Z in [-embedDepth, +0.005])
  for (const s of [-1, 1]) {
    const xOuter = s * hw;
    const xInner = s * innerHW;
    const x0 = Math.min(xOuter, xInner);
    const x1 = Math.max(xOuter, xInner);
    b.addBox(x0, sillTopY - 0.006, -embedDepth, x1, headBotY + 0.006, 0.004);
    // Crisp flat 1970s exterior casing board (proud Z in [0.0, 0.042])
    addFrontBeveledBlock(
      b,
      (x0 + x1) * 0.5,
      (sillTopY + headBotY) * 0.5,
      0.0,
      0.042,
      casingW + 0.008,
      headBotY - sillTopY + 0.008,
      0.006
    );
  }

  // Recessed top head liner
  b.addBox(-innerHW, headBotY, -embedDepth, innerHW, H, 0.004);

  // Clean flat horizontal header fascia board + angled metal drip-cap flashing lip
  const headerYZ: Vec2[] = [
    [headBotY, 0.0],
    [headBotY, 0.046],
    [H - 0.016, 0.046],
    [H - 0.014, capProj],
    [H - 0.003, capProj],
    [H + 0.014, 0.018],
    [H + 0.016, 0.0],
  ];
  addExtrudedProfileX(b, -(hw + 0.025), hw + 0.025, headerYZ, true);

  return { innerHW, headBotY };
}

/**
 * Add a recessed 1-over-1 double-hung flanking sash unit (NO glass quads, NO busy muntins!).
 * Upper sash sits outward (`zUpper = -0.092`), lower sash recessed (`zLower = -0.132`),
 * with meeting rail, glazing stop beads, and central chrome sash cam lock.
 */
function addSub70sOneOverOneSash(
  b: MeshBuilder,
  x0: number,
  x1: number,
  y0: number,
  y1: number
): void {
  const w = x1 - x0;
  const h = y1 - y0;
  const cx = (x0 + x1) * 0.5;
  const midY = y0 + h * 0.5;
  const stileW = 0.036;
  const railH = 0.038;
  const zUp = -0.092;
  const zLo = -0.132;
  const sashD = 0.032;

  // Inner wood parting stop track strips on left/right jambs
  b.addBox(x0 - 0.004, y0, -0.155, x0 + 0.008, y1, -0.068);
  b.addBox(x1 - 0.008, y0, -0.155, x1 + 0.004, y1, -0.068);

  // Upper 1-lite sash frame (Y in [midY - 0.014, y1], 100% OPEN glass pane!)
  const upBot = midY - 0.014;
  const upH = y1 - upBot;
  const upCy = (upBot + y1) * 0.5;
  b.addBeveledBox(x0 + stileW * 0.5, upCy, zUp, stileW, upH, sashD, 0.004);
  b.addBeveledBox(x1 - stileW * 0.5, upCy, zUp, stileW, upH, sashD, 0.004);
  b.addBeveledBox(cx, y1 - railH * 0.5, zUp, w - stileW * 1.9, railH, sashD, 0.004);
  b.addBeveledBox(cx, upBot + railH * 0.5, zUp, w - stileW * 1.9, railH, sashD + 0.006, 0.004);

  // Lower 1-lite sash frame (Y in [y0, midY + 0.014], 100% OPEN glass pane!)
  const loTop = midY + 0.014;
  const loH = loTop - y0;
  const loCy = (y0 + loTop) * 0.5;
  b.addBeveledBox(x0 + stileW * 0.5, loCy, zLo, stileW, loH, sashD, 0.004);
  b.addBeveledBox(x1 - stileW * 0.5, loCy, zLo, stileW, loH, sashD, 0.004);
  b.addBeveledBox(cx, y0 + railH * 0.55, zLo, w - stileW * 1.9, railH * 1.1, sashD, 0.004);
  b.addBeveledBox(cx, loTop - railH * 0.5, zLo, w - stileW * 1.9, railH, sashD + 0.006, 0.004);

  // Central sash meeting-rail cam lock & bottom lift lip
  b.addBeveledBox(cx, midY + 0.014, -0.114, 0.044, 0.018, 0.026, 0.003);
  b.addBox(cx - 0.055, y0 + railH * 0.5, zLo - 0.024, cx + 0.055, y0 + railH * 0.5 + 0.014, zLo - 0.012);
}

/**
 * Add a 1970s 2-lite horizontal sliding window sash pair inside `[x0, x1] x [y0, y1]`:
 * Left fixed rear track sash + Right active stepped-forward sliding sash, dual tracks,
 * interlocking center meeting rail, cam latch & extruded finger pull. 100% OPEN panes!
 */
function addSub70sHorizontalSliderUnit(
  b: MeshBuilder,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  opts: {
    zFixed: number;
    zSlide: number;
    frameW: number;
    sashD: number;
    weepCount?: number;
  }
): void {
  const { zFixed, zSlide, frameW, sashD } = opts;
  const cx = (x0 + x1) * 0.5;
  const h = y1 - y0;
  const cy = (y0 + y1) * 0.5;
  const overlap = 0.022;

  // Dual extruded aluminum horizontal slider track rails on sill & head
  b.addBox(x0, y0, zFixed - 0.012, x1, y0 + 0.014, zFixed + 0.012);
  b.addBox(x0, y0, zSlide - 0.012, x1, y0 + 0.014, zSlide + 0.012);
  b.addBox(x0, y1 - 0.014, zFixed - 0.012, x1, y1, zFixed + 0.012);
  b.addBox(x0, y1 - 0.014, zSlide - 0.012, x1, y1, zSlide + 0.012);

  // Side jamb receiver channels
  for (const sx of [x0, x1]) {
    const sx0 = sx === x0 ? x0 : x1 - 0.016;
    const sx1 = sx === x0 ? x0 + 0.016 : x1;
    b.addBox(sx0, y0 + 0.014, zFixed - 0.018, sx1, y1 - 0.014, zSlide + 0.018);
  }

  // Optional exterior sill drainage weep-hole cover hoods
  const weepCount = opts.weepCount ?? 2;
  for (let i = 0; i < weepCount; i++) {
    const t = (i + 1) / (weepCount + 1);
    const wx = x0 + (x1 - x0) * t;
    addFrontBeveledBlock(b, wx, y0 + 0.008, zSlide + 0.014, zSlide + 0.044, 0.036, 0.012, 0.003);
  }

  const sY0 = y0 + 0.014;
  const sY1 = y1 - 0.014;
  const sH = sY1 - sY0;
  const sCy = (sY0 + sY1) * 0.5;

  const addSliderSash = (sx0: number, sx1: number, zC: number, isActive: boolean) => {
    const sw = sx1 - sx0;
    const scx = (sx0 + sx1) * 0.5;
    // 4 perimeter anodized/wood beveled rails & stiles framing 100% OPEN glass aperture
    b.addBeveledBox(sx0 + frameW * 0.5, sCy, zC, frameW, sH, sashD, 0.004);
    b.addBeveledBox(sx1 - frameW * 0.5, sCy, zC, frameW, sH, sashD, 0.004);
    b.addBeveledBox(scx, sY0 + frameW * 0.5, zC, sw - frameW * 1.9, frameW, sashD, 0.004);
    b.addBeveledBox(scx, sY1 - frameW * 0.5, zC, sw - frameW * 1.9, frameW, sashD, 0.004);

    // Inner recessed glazing vinyl stop beads around the open pane
    const gx0 = sx0 + frameW;
    const gx1 = sx1 - frameW;
    const gy0 = sY0 + frameW;
    const gy1 = sY1 - frameW;
    const beadT = 0.01;
    const bz0 = zC - sashD * 0.35;
    const bz1 = zC + sashD * 0.42;
    b.addBox(gx0, gy0, bz0, gx1, gy0 + beadT, bz1);
    b.addBox(gx0, gy1 - beadT, bz0, gx1, gy1, bz1);
    b.addBox(gx0, gy0 + beadT, bz0, gx0 + beadT, gy1 - beadT, bz1);
    b.addBox(gx1 - beadT, gy0 + beadT, bz0, gx1, gy1 - beadT, bz1);

    if (isActive) {
      // Interlocking vertical meeting-rail weatherstrip lip on left stile
      b.addBox(sx0 - 0.008, sY0 + 0.006, zFixed + 0.002, sx0 + 0.004, sY1 - 0.006, zC + sashD * 0.5);
      // Center sweep cam-lock housing & lever at mid-height
      addFrontBeveledBlock(b, sx0 + frameW * 0.45, cy, zC + sashD * 0.3, zC + sashD * 0.5 + 0.016, 0.024, 0.068, 0.004);
      b.addBeveledBox(sx0 + frameW * 0.45, cy + 0.012, zC - sashD * 0.5 - 0.01, 0.022, 0.056, 0.018, 0.003);
      // Extruded vertical finger-pull grip channel along right active stile
      addFrontBeveledBlock(b, sx1 - frameW * 0.48, cy, zC + sashD * 0.3, zC + sashD * 0.5 + 0.014, 0.018, Math.min(0.16, h * 0.28), 0.003);
      b.addBeveledBox(sx1 - frameW * 0.48, cy, zC - sashD * 0.5 - 0.009, 0.018, Math.min(0.16, h * 0.28), 0.016, 0.003);
    }
  };

  // Left fixed sash (deeper track) + Right active sliding sash (forward track)
  addSliderSash(x0 + 0.01, cx + overlap, zFixed, false);
  addSliderSash(cx - overlap, x1 - 0.01, zSlide, true);
}

// ============================================================================
// 1. win_sub70s_picture_tripartite (2.55 x 1.45 x 0.32)
// ============================================================================

function buildSub70sPictureTripartiteWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.55;
  const H = 1.45;
  const embedDepth = 0.18;
  const protrusionDepth = 0.14;

  // 1. Projecting beveled wood sill + drip undercut + clean flat 1970s under-sill apron
  const sillTopY = 0.042;
  addSub70sWindowSillAndApron(b, W, embedDepth, protrusionDepth, sillTopY);

  // 2. Simple flat 1970s wood exterior casing + recessed jambs + slim header drip-cap flashing
  const { innerHW, headBotY } = addSub70sFlatCasingAndDripCap(
    b,
    W,
    H,
    embedDepth,
    protrusionDepth,
    0.072,
    sillTopY
  );

  // 3. Twin slim structural vertical divider mullions framing ~1.40m center picture pane
  const mullionHalfX = 0.725;
  const mullionW = 0.056;
  const mullionH = headBotY - sillTopY;
  const mullionCy = (sillTopY + headBotY) * 0.5;
  for (const s of [-1, 1]) {
    const mx = s * mullionHalfX;
    // Deep structural mullion post extending into reveal
    b.addBox(mx - mullionW * 0.5, sillTopY, -0.168, mx + mullionW * 0.5, headBotY, 0.004);
    // Clean proud exterior mullion cover batten with crisp bevel
    addFrontBeveledBlock(b, mx, mullionCy, 0.0, 0.036, mullionW + 0.008, mullionH + 0.004, 0.005);
  }

  // 4. Huge clean fixed center picture pane (X in [-0.697, +0.697], ~1.394m wide, ZERO muntins!)
  const picX0 = -(mullionHalfX - mullionW * 0.5);
  const picX1 = mullionHalfX - mullionW * 0.5;
  const picW = picX1 - picX0;
  const picH = headBotY - sillTopY;
  const picCy = (sillTopY + headBotY) * 0.5;
  const picFrameW = 0.036;
  const picZ = -0.108;
  const picD = 0.042;

  // Perimeter fixed picture sash frame (100% OPEN glass aperture!)
  b.addBeveledBox(picX0 + picFrameW * 0.5, picCy, picZ, picFrameW, picH, picD, 0.005);
  b.addBeveledBox(picX1 - picFrameW * 0.5, picCy, picZ, picFrameW, picH, picD, 0.005);
  b.addBeveledBox(0, sillTopY + picFrameW * 0.5, picZ, picW - picFrameW * 1.9, picFrameW, picD, 0.005);
  b.addBeveledBox(0, headBotY - picFrameW * 0.5, picZ, picW - picFrameW * 1.9, picFrameW, picD, 0.005);

  // Stepped inner glazing stop bead molding around the big picture glass pocket
  const glX0 = picX0 + picFrameW;
  const glX1 = picX1 - picFrameW;
  const glY0 = sillTopY + picFrameW;
  const glY1 = headBotY - picFrameW;
  const stopT = 0.014;
  b.addBox(glX0, glY0, picZ - 0.012, glX1, glY0 + stopT, picZ + 0.022);
  b.addBox(glX0, glY1 - stopT, picZ - 0.012, glX1, glY1, picZ + 0.022);
  b.addBox(glX0, glY0 + stopT, picZ - 0.012, glX0 + stopT, glY1 - stopT, picZ + 0.022);
  b.addBox(glX1 - stopT, glY0 + stopT, picZ - 0.012, glX1, glY1 - stopT, picZ + 0.022);

  // 5. Twin narrower 1-over-1 double-hung flanking sashes (~0.45m each, 100% OPEN glass panes!)
  const sideInner = mullionHalfX + mullionW * 0.5;
  addSub70sOneOverOneSash(b, -innerHW, -sideInner, sillTopY, headBotY);
  addSub70sOneOverOneSash(b, sideInner, innerHW, sillTopY, headBotY);

  // 6. Pair of sleek 3D louvered exterior shutters flanking outer edges (X in [-1.66, -1.30] & [+1.30, +1.66])
  addSub70sLouveredShutter(b, -1.66, -1.3, 0.02, H - 0.015, 14);
  addSub70sLouveredShutter(b, 1.3, 1.66, 0.02, H - 0.015, 14);

  return b.build();
}

// ============================================================================
// 2. win_sub70s_horizontal_slider (1.45 x 1.15 x 0.30)
// ============================================================================

function buildSub70sHorizontalSliderWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.45;
  const H = 1.15;
  const embedDepth = 0.18;
  const protrusionDepth = 0.12;

  // 1. Projecting beveled sill + drip undercut + clean flat apron
  const sillTopY = 0.04;
  addSub70sWindowSillAndApron(b, W, embedDepth, protrusionDepth, sillTopY);

  // 2. Clean flat exterior wood casing + recessed jambs + header flashing drip cap
  const { innerHW, headBotY } = addSub70sFlatCasingAndDripCap(
    b,
    W,
    H,
    embedDepth,
    protrusionDepth,
    0.068,
    sillTopY
  );

  // 3. Classic 1970s 2-lite horizontal sliding aluminum/wood sashes (NO glass quads!)
  addSub70sHorizontalSliderUnit(b, -innerHW, innerHW, sillTopY, headBotY, {
    zFixed: -0.132,
    zSlide: -0.088,
    frameW: 0.036,
    sashD: 0.034,
    weepCount: 2,
  });

  // 4. Pair of sleek 3D louvered exterior shutters flanking the outer casing
  addSub70sLouveredShutter(b, -1.075, -0.755, 0.02, H - 0.015, 12);
  addSub70sLouveredShutter(b, 0.755, 1.075, 0.02, H - 0.015, 12);

  return b.build();
}

// ============================================================================
// 3. win_sub70s_daylight_basement (1.35 x 0.72 x 0.30)
// ============================================================================

function buildSub70sDaylightBasementWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.35;
  const H = 0.72;
  const hw = W * 0.5;
  const embedDepth = 0.18;
  const sillTopY = 0.045;
  const headBotY = H - 0.062;

  // 1. Deep recessed masonry rowlock brick-sill ledge (8 sloped beveled masonry sill blocks!)
  const sillBaseYZ: Vec2[] = [
    [-0.052, -embedDepth],
    [-0.052, 0.082],
    [-0.046, 0.105],
    [0.018, 0.105],
    [sillTopY, -0.02],
    [sillTopY, -embedDepth],
  ];
  addExtrudedProfileX(b, -(hw + 0.03), hw + 0.03, sillBaseYZ, true);

  // 8 individual proud beveled rowlock brick sill blocks along the masonry ledge for crisp shadow joints
  const brickCount = 8;
  const sillSpan = W + 0.04;
  const pitch = sillSpan / brickCount;
  const brickW = pitch - 0.012;
  for (let i = 0; i < brickCount; i++) {
    const bx = -sillSpan * 0.5 + (i + 0.5) * pitch;
    const brickYZ: Vec2[] = [
      [-0.048, 0.004],
      [-0.054, 0.116],
      [0.014, 0.118],
      [0.036, 0.004],
    ];
    addExtrudedProfileX(b, bx - brickW * 0.5, bx + brickW * 0.5, brickYZ, true);
  }

  // 2. Deep masonry jamb reveals with subtle coursed block-jamb relief + anodized receiver frame
  const jambW = 0.055;
  const innerHW = hw - jambW;
  for (const s of [-1, 1]) {
    const xOuter = s * hw;
    const xInner = s * innerHW;
    const x0 = Math.min(xOuter, xInner);
    const x1 = Math.max(xOuter, xInner);
    // Deep structural masonry jamb liner (Z in [-0.18, +0.025])
    b.addBox(x0, sillTopY, -embedDepth, x1, headBotY, 0.014);
    // 4 subtle coursed masonry/wood reveal trim blocks up each jamb face
    const courseH = (headBotY - sillTopY) / 4;
    for (let c = 0; c < 4; c++) {
      const cy = sillTopY + (c + 0.5) * courseH;
      addFrontBeveledBlock(b, (x0 + x1) * 0.5, cy, 0.0, 0.036, jambW + 0.004, courseH - 0.008, 0.005);
    }
    // Inner anodized aluminum master frame jamb flange
    const fx0 = s < 0 ? xInner - 0.004 : xInner - 0.018;
    const fx1 = s < 0 ? xInner + 0.018 : xInner + 0.004;
    b.addBox(fx0, sillTopY, -0.165, fx1, headBotY, -0.052);
  }

  // 3. Clean steel angle-iron lintel + precast/wood header cap (Y in [headBotY, H + 0.02])
  // Exposed horizontal steel angle lintel flange tucked right beneath header
  b.addBox(-(hw + 0.045), headBotY - 0.006, -0.02, hw + 0.045, headBotY + 0.012, 0.048);
  // Crisp clean lintel head block with beveled drip edge
  const lintelYZ: Vec2[] = [
    [headBotY + 0.006, -embedDepth],
    [headBotY + 0.006, 0.064],
    [headBotY + 0.022, 0.082],
    [H + 0.008, 0.082],
    [H + 0.02, 0.068],
    [H + 0.02, -embedDepth],
  ];
  addExtrudedProfileX(b, -(hw + 0.035), hw + 0.035, lintelYZ, true);

  // Subtle decorative lintel end bevel joints + outer masonry caulk reveal
  for (const s of [-1, 1]) {
    addFrontBeveledBlock(b, s * (hw - 0.04), headBotY + 0.044, 0.055, 0.09, 0.095, 0.056, 0.006);
  }

  // Recessed master aluminum sill & head frame channels
  b.addBox(-innerHW, sillTopY, -0.165, innerHW, sillTopY + 0.018, -0.048);
  b.addBox(-innerHW, headBotY - 0.018, -0.165, innerHW, headBotY, -0.048);

  // 4. Slim anodized double-track 2-lite horizontal slider frames + center latch rail (NO shutters, NO glass quads!)
  addSub70sHorizontalSliderUnit(b, -innerHW + 0.008, innerHW - 0.008, sillTopY + 0.016, headBotY - 0.016, {
    zFixed: -0.138,
    zSlide: -0.096,
    frameW: 0.032,
    sashD: 0.028,
    weepCount: 3,
  });

  // Corner aluminum frame miter gusset clips on exterior reveal for crisp specular reads
  const clipXs = [-innerHW + 0.028, innerHW - 0.028];
  const clipYs = [sillTopY + 0.036, headBotY - 0.036];
  for (const cx of clipXs) {
    for (const cy of clipYs) {
      addFrontBeveledBlock(b, cx, cy, -0.098, -0.072, 0.026, 0.026, 0.003);
    }
  }

  return b.build();
}

// ============================================================================
// 4. win_sub70s_bay_cantilevered (2.45 x 1.52 x 0.68)
// ============================================================================

/** Build a clean 1970s open bay window sash unit (NO muntin grid, NO glass quads!). */
function buildSub70sBaySashMesh(
  w: number,
  h: number,
  opts: { isCasement: boolean; crankSide?: -1 | 1 }
): RawMeshData {
  const sb = new MeshBuilder();
  const hw = w * 0.5;
  const outerW = 0.042;
  const sashW = opts.isCasement ? 0.036 : 0.032;

  // Outer perimeter wood jamb & head/sill casing
  sb.addBox(-hw, 0, -0.044, -hw + outerW, h, 0.022);
  sb.addBox(hw - outerW, 0, -0.044, hw, h, 0.022);
  sb.addBox(-hw + outerW, 0, -0.044, hw - outerW, outerW, 0.022);
  sb.addBox(-hw + outerW, h - outerW, -0.044, hw - outerW, h, 0.022);

  // Recessed inner sash frame (clean 1-lite 1970s silhouette!)
  const sw = hw - outerW;
  const sZ0 = -0.034;
  const sZ1 = 0.006;
  sb.addBeveledBox(-sw + sashW * 0.5, h * 0.5, (sZ0 + sZ1) * 0.5, sashW, h - outerW * 2, sZ1 - sZ0, 0.004);
  sb.addBeveledBox(sw - sashW * 0.5, h * 0.5, (sZ0 + sZ1) * 0.5, sashW, h - outerW * 2, sZ1 - sZ0, 0.004);
  sb.addBeveledBox(0, outerW + sashW * 0.5, (sZ0 + sZ1) * 0.5, (sw - sashW) * 2 + 0.004, sashW, sZ1 - sZ0, 0.004);
  sb.addBeveledBox(0, h - outerW - sashW * 0.5, (sZ0 + sZ1) * 0.5, (sw - sashW) * 2 + 0.004, sashW, sZ1 - sZ0, 0.004);

  // Inner glazing stop beads framing the 100% OPEN glass pane
  const gx = sw - sashW;
  const gy0 = outerW + sashW;
  const gy1 = h - outerW - sashW;
  const beadT = 0.011;
  sb.addBox(-gx, gy0, -0.024, gx, gy0 + beadT, 0.002);
  sb.addBox(-gx, gy1 - beadT, -0.024, gx, gy1, 0.002);
  sb.addBox(-gx, gy0 + beadT, -0.024, -gx + beadT, gy1 - beadT, 0.002);
  sb.addBox(gx - beadT, gy0 + beadT, -0.024, gx, gy1 - beadT, 0.002);

  // Subtle exterior bottom drip lip & top trim molding
  sb.addBeveledBox(0, outerW * 0.45, 0.014, w - 0.018, 0.022, 0.024, 0.004);
  sb.addBeveledBox(0, h - outerW * 0.45, 0.014, w - 0.018, 0.022, 0.024, 0.004);

  // For 45-degree casement wing sashes, add authentic 1970s interior rotary crank operator & lock lever
  if (opts.isCasement) {
    const cs = opts.crankSide ?? 1;
    // Lower sill rotary crank gearbox on interior face (-Z)
    sb.addBeveledBox(0, outerW * 0.55, -0.048, 0.072, 0.032, 0.024, 0.004);
    addHorizontalCylinderZ(sb, 0.012 * cs, outerW * 0.55, -0.072, -0.056, 0.006, 0.006, 6, true);
    // Side casement sash locking handle on interior stile
    sb.addBeveledBox(cs * (sw - sashW * 0.5), h * 0.44, -0.042, 0.018, 0.078, 0.018, 0.003);
  }

  return sb.build();
}

/** Build a clean horizontal-grooved 1970s under-sill bay soffit panel facing +Z. */
function buildSub70sBaySkirtTrimMesh(w: number, h: number): RawMeshData {
  const sb = new MeshBuilder();
  const hw = w * 0.5 - 0.03;
  // Clean 1970s dual horizontal shadow-groove clapboard bands
  addFrontBeveledBlock(sb, 0, h * 0.24, -0.004, 0.018, hw * 2, h * 0.36, 0.006);
  addFrontBeveledBlock(sb, 0, -h * 0.24, -0.004, 0.018, hw * 2, h * 0.36, 0.006);
  return sb.build();
}

function buildSub70sBayCantileveredWindow(): RawMeshData {
  const b = new MeshBuilder();

  // Exact 45-degree trapezoidal bay footprint (protrusion strictly <= 0.50m):
  // Wall corners at (-1.16, 0) & (+1.16, 0); front corners at (-0.73, +0.43) & (+0.73, +0.43)
  const wallHW = 1.16;
  const frontHW = 0.73;
  const projZ = 0.43;
  const winY0 = 0.048;
  const winH = 1.24;
  const winY1 = winY0 + winH; // 1.288

  // 1. Trapezoidal sill seat deck + lower seat-box soffit + clean horizontal 1970s fascia bands
  const sillPolyXZ: Vec2[] = [
    [-wallHW - 0.04, -0.18],
    [wallHW + 0.04, -0.18],
    [wallHW + 0.04, 0.0],
    [frontHW + 0.03, projZ + 0.038],
    [-frontHW - 0.03, projZ + 0.038],
    [-wallHW - 0.04, 0.0],
  ];
  b.addPolygonSlab(sillPolyXZ, -0.018, winY0);

  // Angled lower seat-box skirt body (Y in [-0.175, -0.018])
  const skirtPolyXZ: Vec2[] = [
    [-wallHW + 0.015, -0.03],
    [wallHW - 0.015, -0.03],
    [wallHW - 0.015, 0.0],
    [frontHW - 0.008, projZ - 0.008],
    [-frontHW + 0.008, projZ - 0.008],
    [-wallHW + 0.015, 0.0],
  ];
  b.addPolygonSlab(skirtPolyXZ, -0.175, -0.018);

  // Bottom soffit trim ledge under seat box
  const botTrimXZ: Vec2[] = [
    [-wallHW - 0.005, -0.02],
    [wallHW + 0.005, -0.02],
    [wallHW + 0.005, 0.0],
    [frontHW + 0.01, projZ + 0.01],
    [-frontHW - 0.01, projZ + 0.01],
    [-wallHW - 0.005, 0.0],
  ];
  b.addPolygonSlab(botTrimXZ, -0.205, -0.175);

  // Clean horizontal-banded trim strips on all 3 faces of the lower seat-box
  const skirtCenterY = -0.096;
  b.appendMesh(
    buildSub70sBaySkirtTrimMesh(frontHW * 2 - 0.02, 0.145),
    makeTransformMatrix(0, skirtCenterY, projZ - 0.008, 0)
  );
  const sideLenFull = Math.hypot(wallHW - frontHW, projZ); // ~0.608m
  const sideSkirt = buildSub70sBaySkirtTrimMesh(sideLenFull - 0.03, 0.145);
  const sideMidX = (wallHW + frontHW) * 0.5;
  const sideMidZ = projZ * 0.5;
  b.appendMesh(sideSkirt, makeTransformMatrix(-sideMidX + 0.005, skirtCenterY, sideMidZ - 0.005, -Math.PI * 0.25));
  b.appendMesh(sideSkirt, makeTransformMatrix(sideMidX - 0.005, skirtCenterY, sideMidZ - 0.005, Math.PI * 0.25));

  // 2. Three carved triangular wood knee-brackets supporting the cantilevered seat box!
  // Stepped mid-century triangular profile with concave under-cut & wall mounting back-cleat
  const kneeBracketYZ: Vec2[] = [
    [-0.41, 0.0],
    [-0.41, 0.052],
    [-0.35, 0.095],
    [-0.295, 0.165],
    [-0.25, 0.255],
    [-0.222, 0.345],
    [-0.198, 0.362],
    [-0.198, 0.0],
  ];
  for (const bx of [-0.66, 0.0, 0.66]) {
    addExtrudedProfileX(b, bx - 0.036, bx + 0.036, kneeBracketYZ, true);
    // Subtle chamfered side cleat ribs on bracket sides
    b.addBox(bx - 0.044, -0.228, 0.0, bx + 0.044, -0.2, 0.335);
    b.addBox(bx - 0.044, -0.395, 0.0, bx + 0.044, -0.2, 0.024);
  }

  // 3. Recessed wall-return jamb liners + 2 angled front chamfered corner mullion posts
  for (const s of [-1, 1]) {
    b.addBox(
      s < 0 ? -wallHW - 0.025 : wallHW - 0.042,
      winY0 - 0.01,
      -0.18,
      s < 0 ? -wallHW + 0.042 : wallHW + 0.025,
      winY1 + 0.03,
      0.024
    );
    // Crisp octagonal front corner mullion posts with top & bottom collar bands
    b.addCylinder(s * frontHW, projZ, winY0 - 0.005, winY1 + 0.01, 0.044, 0.044, 8, true, true);
    b.addCylinder(s * frontHW, projZ, winY0, winY0 + 0.045, 0.052, 0.052, 8, true, true);
    b.addCylinder(s * frontHW, projZ, winY1 - 0.045, winY1, 0.052, 0.052, 8, true, true);
  }
  // Wall reveal top lintel liner
  b.addBox(-wallHW, winY1, -0.18, wallHW, winY1 + 0.055, 0.02);

  // 4. Wide clean central fixed picture window sash (NO muntins, NO glass quads!)
  const centerSash = buildSub70sBaySashMesh(frontHW * 2 - 0.04, winH, { isCasement: false });
  b.appendMesh(centerSash, makeTransformMatrix(0, winY0, projZ, 0));

  // 5. Left & right 45-degree angled casement wing sashes (clean single-pane + crank hardware!)
  const sideSashW = sideLenFull - 0.04;
  const leftWing = buildSub70sBaySashMesh(sideSashW, winH, { isCasement: true, crankSide: 1 });
  const rightWing = buildSub70sBaySashMesh(sideSashW, winH, { isCasement: true, crankSide: -1 });
  b.appendMesh(leftWing, makeTransformMatrix(-sideMidX, winY0, sideMidZ, -Math.PI * 0.25));
  b.appendMesh(rightWing, makeTransformMatrix(sideMidX, winY0, sideMidZ, Math.PI * 0.25));

  // 6. Sleek low-pitched hipped standing-seam roof cap (Y in [1.288, 1.54], Z strictly <= 0.495)
  const soffitPolyXZ: Vec2[] = [
    [-wallHW - 0.04, -0.18],
    [wallHW + 0.04, -0.18],
    [wallHW + 0.04, 0.0],
    [frontHW + 0.025, projZ + 0.038],
    [-frontHW - 0.025, projZ + 0.038],
    [-wallHW - 0.04, 0.0],
  ];
  b.addPolygonSlab(soffitPolyXZ, winY1, winY1 + 0.045);

  const eaveWallX = wallHW + 0.062; // 1.222 (within 2.45/2 = 1.225)
  const eaveFrontX = frontHW + 0.042; // 0.772
  const eaveProjZ = projZ + 0.06; // 0.490 (strictly within protrusionDepth = 0.50)

  const fasciaPolyXZ: Vec2[] = [
    [-eaveWallX, -0.02],
    [eaveWallX, -0.02],
    [eaveWallX, 0.0],
    [eaveFrontX, eaveProjZ],
    [-eaveFrontX, eaveProjZ],
    [-eaveWallX, 0.0],
  ];
  const yFasciaBot = winY1 + 0.045; // 1.333
  const yEave = winY1 + 0.098; // 1.386
  const yPeak = yEave + 0.148; // 1.534 (sleek low-pitched 1970s cap!)
  b.addPolygonSlab(fasciaPolyXZ, yFasciaBot, yEave);

  // Strictly watertight outward-wound 5-face low-pitched hipped roof solid
  const L0: Vec3 = [-eaveWallX, yEave, 0.0];
  const L1: Vec3 = [-eaveFrontX, yEave, eaveProjZ];
  const R1: Vec3 = [eaveFrontX, yEave, eaveProjZ];
  const R0: Vec3 = [eaveWallX, yEave, 0.0];
  const RL: Vec3 = [-eaveFrontX, yPeak, 0.0];
  const RR: Vec3 = [eaveFrontX, yPeak, 0.0];

  b.addQuad(L1, R1, RR, RL); // front slope (+Y, +Z)
  b.addFlatTri(L0, L1, RL); // left hip
  b.addFlatTri(R1, R0, RR); // right hip
  b.addQuad(R0, L0, RL, RR); // back wall face (-Z)
  b.addQuad(L0, R0, R1, L1); // bottom face (-Y)

  // Standing-seam metal ribs along the front slope (7 crisp raised seams)
  const frontSeamCount = 7;
  for (let i = 0; i < frontSeamCount; i++) {
    const t = (i + 0.5) / frontSeamCount;
    const sx = -eaveFrontX + 0.055 + t * (eaveFrontX * 2 - 0.11);
    addOrientedBar(
      b,
      [sx, yEave + 0.007, eaveProjZ - 0.01],
      [sx, yPeak + 0.008, 0.008],
      0.009,
      0.012,
      [0, 1, 0]
    );
  }

  // Planar standing-seam ribs on left & right angled hip faces + hip cap ridges
  const lerp3 = (a: Vec3, c: Vec3, t: number): Vec3 => [
    a[0] + (c[0] - a[0]) * t,
    a[1] + (c[1] - a[1]) * t,
    a[2] + (c[2] - a[2]) * t,
  ];
  for (const s of [-1, 1]) {
    const pWall: Vec3 = [s * eaveWallX, yEave, 0.0];
    const pFront: Vec3 = [s * eaveFrontX, yEave, eaveProjZ];
    const pPeak: Vec3 = [s * eaveFrontX, yPeak, 0.0];
    // Hip ridge seam cap
    addOrientedBar(
      b,
      [pFront[0], yEave + 0.008, eaveProjZ],
      [pPeak[0], yPeak + 0.009, 0.008],
      0.014,
      0.013,
      [0, 1, 0]
    );
    // 2 planar standing seams per hip face
    const s0 = lerp3(pWall, pFront, 0.34);
    const e0 = lerp3(pWall, pPeak, 0.66);
    addOrientedBar(b, [s0[0], s0[1] + 0.008, s0[2]], [e0[0], e0[1] + 0.008, e0[2] + 0.005], 0.008, 0.011, [0, 1, 0]);
    const s1 = lerp3(pWall, pFront, 0.68);
    const e1 = lerp3(pWall, pPeak, 0.34);
    addOrientedBar(b, [s1[0], s1[1] + 0.008, s1[2]], [e1[0], e1[1] + 0.008, e1[2] + 0.005], 0.008, 0.011, [0, 1, 0]);
  }

  // Clean wall-junction counter-flashing apron along top back ridge
  b.addBeveledBox(0, yPeak + 0.018, 0.01, eaveFrontX * 2 + 0.04, 0.036, 0.022, 0.004);

  return b.build();
}

// ============================================================================
// 5. door_sub70s_split_foyer_diamond (1.55 x 2.20 x 0.34)
// ============================================================================

/**
 * Shared 1970s entry door outer frame: extruded aluminum sloped threshold,
 * recessed jamb/head liners, clean flat 1970s casing, and header drip-cap flashing.
 */
function addSub70sEntryOuterFrame(
  b: MeshBuilder,
  W: number,
  H: number,
  embedDepth: number,
  protrusionDepth: number,
  opts: { casingW?: number; headH?: number } = {}
): { innerHW: number; leafBotY: number; leafTopY: number } {
  const hw = W * 0.5;
  const casingW = opts.casingW ?? 0.072;
  const headH = opts.headH ?? 0.092;
  const innerHW = hw - casingW;
  const headBotY = H - headH;
  const threshProj = Math.min(protrusionDepth - 0.02, 0.132);

  // 1. Extruded ribbed aluminum threshold plate (Y in [0.0, 0.038])
  const threshYZ: Vec2[] = [
    [0.0, -embedDepth],
    [0.0, threshProj],
    [0.014, threshProj],
    [0.03, 0.012],
    [0.038, -0.045],
    [0.038, -embedDepth],
  ];
  addExtrudedProfileX(b, -hw + 0.008, hw - 0.008, threshYZ, true);
  // Subtle non-slip threshold tread ribs
  for (const tz of [0.025, 0.055, 0.085]) {
    b.addBox(-innerHW, 0.018, tz - 0.005, innerHW, 0.028, tz + 0.005);
  }

  // 2. Left & right recessed jamb liners + clean flat beveled 1970s exterior casings
  for (const s of [-1, 1]) {
    const xOuter = s * hw;
    const xInner = s * innerHW;
    const x0 = Math.min(xOuter, xInner);
    const x1 = Math.max(xOuter, xInner);
    // Deep recessed structural jamb
    b.addBox(x0, 0.028, -embedDepth, x1, headBotY + 0.01, 0.006);
    // Clean flat 1970s exterior wood casing
    addFrontBeveledBlock(b, (x0 + x1) * 0.5, headBotY * 0.5 + 0.006, 0.0, 0.048, casingW + 0.004, headBotY + 0.012, 0.006);
    // Interior door stop rabbet strip
    const st0 = s < 0 ? xInner - 0.002 : xInner - 0.018;
    const st1 = s < 0 ? xInner + 0.018 : xInner + 0.002;
    b.addBox(st0, 0.038, -0.068, st1, headBotY, -0.046);
  }

  // 3. Recessed top head liner + clean flat fascia header with drip-cap overhang
  b.addBox(-innerHW, headBotY, -embedDepth, innerHW, H, 0.006);
  const capZ = Math.min(protrusionDepth, 0.148);
  const headerYZ: Vec2[] = [
    [headBotY, 0.0],
    [headBotY, 0.054],
    [H - 0.026, 0.054],
    [H - 0.02, capZ],
    [H - 0.006, capZ],
    [H + 0.004, capZ - 0.016],
    [H + 0.004, 0.0],
  ];
  addExtrudedProfileX(b, -(hw + 0.018), hw + 0.018, headerYZ, true);

  // Header interior door stop strip
  b.addBox(-innerHW, headBotY - 0.016, -0.068, innerHW, headBotY + 0.002, -0.046);

  return {
    innerHW,
    leafBotY: 0.042,
    leafTopY: headBotY - 0.004,
  };
}

/**
 * Punch a true OPEN diamond glass cutout centered at `(dx, dy)` with half-diagonal `r`
 * inside a door band `[bandX0, bandX1] x [dy - r, dy + r]`, then wrap it with a bold
 * raised beveled mid-century diamond bezel frame on front & back. NO glass quad!
 */
function addOpenDiamondLiteBand(
  b: MeshBuilder,
  bandX0: number,
  bandX1: number,
  dx: number,
  dy: number,
  r: number,
  zBack: number,
  zFront: number
): void {
  const yBot = dy - r;
  const yTop = dy + r;
  const xLeft = dx - r;
  const xRight = dx + r;

  // Solid left & right door slab flanks outside the diamond bounding square
  if (xLeft > bandX0 + 1e-4) {
    b.addBox(bandX0, yBot, zBack, xLeft, yTop, zFront);
  }
  if (bandX1 > xRight + 1e-4) {
    b.addBox(xRight, yBot, zBack, bandX1, yTop, zFront);
  }

  // 4 extruded corner right-triangles forming the solid spandrels around the OPEN diamond!
  const cornerTris: Vec2[][] = [
    // Bottom-left spandrel
    [
      [xLeft, yBot],
      [dx, yBot],
      [xLeft, dy],
    ],
    // Bottom-right spandrel
    [
      [dx, yBot],
      [xRight, yBot],
      [xRight, dy],
    ],
    // Top-right spandrel
    [
      [xRight, dy],
      [xRight, yTop],
      [dx, yTop],
    ],
    // Top-left spandrel
    [
      [dx, yTop],
      [xLeft, yTop],
      [xLeft, dy],
    ],
  ];
  for (const tri of cornerTris) {
    addExtrudedProfileZ(b, zBack, zFront, tri, true);
  }

  // Molded raised diamond bezel frame around the 4 diagonal edges (outer step + inner stop)
  const verts: Vec2[] = [
    [dx, dy + r], // top
    [dx + r, dy], // right
    [dx, dy - r], // bottom
    [dx - r, dy], // left
  ];
  const outerPad = 0.022;
  const innerInset = 0.012;
  const zBezelBack = zBack - 0.011;
  const zBezelFront = zFront + 0.016;

  for (let i = 0; i < 4; i++) {
    const a = verts[i];
    const c = verts[(i + 1) % 4];
    // Outward unit normal in XY for diamond edge
    const mx = (a[0] + c[0]) * 0.5 - dx;
    const my = (a[1] + c[1]) * 0.5 - dy;
    const mLen = Math.hypot(mx, my) || 1;
    const nx = mx / mLen;
    const ny = my / mLen;

    // 4 mitered corners of this trapezoidal outer molding bar
    const scalePt = (p: Vec2, delta: number): Vec2 => [
      dx + (p[0] - dx) * ((r + delta) / r),
      dy + (p[1] - dy) * ((r + delta) / r),
    ];
    const pInA = scalePt(a, -innerInset);
    const pInC = scalePt(c, -innerInset);
    const pOutA = scalePt(a, outerPad);
    const pOutC = scalePt(c, outerPad);

    // Main raised molded bezel collar
    addExtrudedProfileZ(b, zBezelBack, zBezelFront, [pInA, pOutA, pOutC, pInC], true);

    // Crisp proud outer accent fillet ridge along each diamond bevel
    const pRidgeA = scalePt(a, outerPad * 0.45);
    const pRidgeC = scalePt(c, outerPad * 0.45);
    addOrientedBar(
      b,
      [pRidgeA[0], pRidgeA[1], zBezelFront + 0.003],
      [pRidgeC[0], pRidgeC[1], zBezelFront + 0.003],
      0.006,
      0.006,
      [nx, ny, 0]
    );
  }
}

function buildDoorSub70sSplitFoyerDiamond(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.55;
  const H = 2.2;
  const embedDepth = 0.18;
  const protrusionDepth = 0.16;

  // 1. Aluminum threshold, recessed jambs, clean flat 1970s casing & header drip-cap
  const { innerHW, leafBotY, leafTopY } = addSub70sEntryOuterFrame(b, W, H, embedDepth, protrusionDepth, {
    casingW: 0.072,
    headH: 0.09,
  });

  // 2. Structural vertical mullion separating door leaf (left) from 3-pane sidelight (right)
  const mullX0 = 0.245;
  const mullX1 = 0.305;
  const mullCx = (mullX0 + mullX1) * 0.5;
  b.addBox(mullX0, leafBotY - 0.004, -embedDepth, mullX1, leafTopY + 0.004, 0.006);
  addFrontBeveledBlock(b, mullCx, (leafBotY + leafTopY) * 0.5, 0.0, 0.044, 0.064, leafTopY - leafBotY + 0.008, 0.005);

  // 3. Stained-wood split-foyer door slab with 3 diagonally stacked OPEN diamond glass lites!
  const dX0 = -innerHW + 0.004;
  const dX1 = mullX0 - 0.004;
  const dCx = (dX0 + dX1) * 0.5;
  const dW = dX1 - dX0;
  const zDoorBack = -0.116;
  const zDoorFront = -0.068;

  // 3 diagonally cascading diamond lites with strictly disjoint Y bands:
  // Diamond 1 (top-left):   center (-0.37, 1.72), r = 0.12 -> Y in [1.60, 1.84]
  // Diamond 2 (center):     center (-0.23, 1.44), r = 0.12 -> Y in [1.32, 1.56]
  // Diamond 3 (lower-right):center (-0.09, 1.16), r = 0.12 -> Y in [1.04, 1.28]
  const diamonds: [number, number, number][] = [
    [-0.37, 1.72, 0.12],
    [-0.23, 1.44, 0.12],
    [-0.09, 1.16, 0.12],
  ];

  // Solid lower door slab below Diamond 3 (Y in [leafBotY, 1.04])
  b.addBox(dX0, leafBotY, zDoorBack, dX1, 1.04, zDoorFront);
  // Solid strips between diamond bands
  b.addBox(dX0, 1.28, zDoorBack, dX1, 1.32, zDoorFront);
  b.addBox(dX0, 1.56, zDoorBack, dX1, 1.6, zDoorFront);
  // Solid upper door slab above Diamond 1 (Y in [1.84, leafTopY])
  b.addBox(dX0, 1.84, zDoorBack, dX1, leafTopY, zDoorFront);

  // Punch the 3 true OPEN diamond glass lites with raised beveled mid-century bezels!
  for (const [dx, dy, dr] of diamonds) {
    addOpenDiamondLiteBand(b, dX0, dX1, dx, dy, dr, zDoorBack, zDoorFront);
  }

  // Subtle decorative mid-century vertical & horizontal applied wood molding accent on lower door
  addFrontBeveledBlock(b, dCx, 0.58, zDoorFront - 0.002, zDoorFront + 0.011, dW - 0.24, 0.54, 0.009);
  addFrontBeveledBlock(b, dCx, 0.58, zDoorFront + 0.009, zDoorFront + 0.018, dW - 0.34, 0.44, 0.006);

  // Brass/anodized aluminum bottom kickplate with 4 corner fastener studs
  addFrontBeveledBlock(b, dCx, leafBotY + 0.105, zDoorFront - 0.002, zDoorFront + 0.009, dW - 0.04, 0.19, 0.003);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      b.addBox(
        dCx + sx * (dW * 0.5 - 0.055) - 0.005,
        leafBotY + 0.105 + sy * 0.072 - 0.005,
        zDoorFront + 0.007,
        dCx + sx * (dW * 0.5 - 0.055) + 0.005,
        leafBotY + 0.105 + sy * 0.072 + 0.005,
        zDoorFront + 0.014
      );
    }
  }

  // Iconic mid-century diamond-backplate escutcheon + tulip doorknob + upper deadbolt (right lock stile)
  const lockX = dX1 - 0.088;
  const knobY = 0.96;
  const escR = 0.058;
  const escDiamond: Vec2[] = [
    [lockX, knobY + escR],
    [lockX + escR * 0.78, knobY],
    [lockX, knobY - escR],
    [lockX - escR * 0.78, knobY],
  ];
  addExtrudedProfileZ(b, zDoorFront - 0.002, zDoorFront + 0.009, escDiamond, true);
  // Exterior tulip doorknob (rosette -> neck -> wide knob face)
  addHorizontalCylinderZ(b, lockX, knobY, zDoorFront + 0.007, zDoorFront + 0.018, 0.028, 0.022, 10, true);
  addHorizontalCylinderZ(b, lockX, knobY, zDoorFront + 0.018, zDoorFront + 0.044, 0.012, 0.014, 10, true);
  addHorizontalCylinderZ(b, lockX, knobY, zDoorFront + 0.042, zDoorFront + 0.068, 0.029, 0.025, 10, true);
  // Interior doorknob on back side (-Z)
  addHorizontalCylinderZ(b, lockX, knobY, zDoorBack - 0.042, zDoorBack - 0.014, 0.012, 0.012, 8, true);
  addHorizontalCylinderZ(b, lockX, knobY, zDoorBack - 0.062, zDoorBack - 0.04, 0.024, 0.028, 8, true);
  // Matching upper deadbolt cylinder
  addHorizontalCylinderZ(b, lockX, knobY + 0.135, zDoorFront - 0.002, zDoorFront + 0.018, 0.024, 0.021, 10, true);
  addHorizontalCylinderZ(b, lockX, knobY + 0.135, zDoorFront + 0.016, zDoorFront + 0.025, 0.014, 0.014, 8, true);

  // 4. Flanking tall 3-pane vertical OPEN glazed sidelight with lower wood panel (right side)
  const slX0 = mullX1 + 0.002;
  const slX1 = innerHW - 0.002;
  const slCx = (slX0 + slX1) * 0.5;
  const slW = slX1 - slX0;
  const slStile = 0.036;
  const slPanelTop = 0.56;
  const slZ0 = -0.114;
  const slZ1 = -0.072;
  const slZc = (slZ0 + slZ1) * 0.5;

  // Lower solid wood sidelight panel + clean beveled raised tablet
  b.addBox(slX0, leafBotY, slZ0, slX1, slPanelTop, slZ1);
  addFrontBeveledBlock(
    b,
    slCx,
    (leafBotY + slPanelTop) * 0.5,
    slZ1 - 0.002,
    slZ1 + 0.014,
    slW - 0.085,
    slPanelTop - leafBotY - 0.095,
    0.009
  );

  // Upper 3-pane vertical open glazed sidelight sash (Y in [slPanelTop, leafTopY], 100% OPEN panes!)
  const glY0 = slPanelTop;
  const glY1 = leafTopY;
  const glH = glY1 - glY0;
  const glCy = (glY0 + glY1) * 0.5;
  b.addBeveledBox(slX0 + slStile * 0.5, glCy, slZc, slStile, glH, slZ1 - slZ0, 0.004);
  b.addBeveledBox(slX1 - slStile * 0.5, glCy, slZc, slStile, glH, slZ1 - slZ0, 0.004);
  b.addBeveledBox(slCx, glY1 - slStile * 0.5, slZc, slW - slStile * 1.9, slStile, slZ1 - slZ0, 0.004);
  b.addBeveledBox(slCx, glY0 + slStile * 0.4, slZc, slW - slStile * 1.9, slStile * 0.8, slZ1 - slZ0, 0.004);

  // 2 crisp horizontal divider bars creating 3 tall vertical open glass panes
  const openY0 = glY0 + slStile * 0.8;
  const openY1 = glY1 - slStile;
  const openW = slW - slStile * 2;
  for (let i = 1; i <= 2; i++) {
    const my = openY0 + ((openY1 - openY0) * i) / 3;
    b.addBeveledBox(slCx, my, slZc, openW + 0.006, 0.024, 0.032, 0.004);
  }
  // Inner glazing perimeter stop beads
  b.addBox(slX0 + slStile, openY0, slZc - 0.012, slX0 + slStile + 0.01, openY1, slZ1 - 0.002);
  b.addBox(slX1 - slStile - 0.01, openY0, slZc - 0.012, slX1 - slStile, openY1, slZ1 - 0.002);

  return b.build();
}

// ============================================================================
// 6. door_sub70s_raised_panel_sidelight (1.60 x 2.20 x 0.34)
// ============================================================================

/** Sculpt a crisp traditional recessed-and-beveled raised door panel on +Z face. */
function addTraditionalDoorPanel(
  b: MeshBuilder,
  cx: number,
  cy: number,
  w: number,
  h: number,
  zFace: number
): void {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const rim = 0.018;
  // Recessed cove molding rim frame
  b.addBox(cx - hw, cy + hh - rim, zFace - 0.002, cx + hw, cy + hh, zFace + 0.009);
  b.addBox(cx - hw, cy - hh, zFace - 0.002, cx + hw, cy - hh + rim, zFace + 0.009);
  b.addBox(cx - hw, cy - hh + rim, zFace - 0.002, cx - hw + rim, cy + hh - rim, zFace + 0.009);
  b.addBox(cx + hw - rim, cy - hh + rim, zFace - 0.002, cx + hw, cy + hh - rim, zFace + 0.009);
  // Proud beveled central raised panel pillow
  addFrontBeveledBlock(b, cx, cy, zFace - 0.002, zFace + 0.02, w - rim * 2 - 0.016, h - rim * 2 - 0.016, 0.014);
}

function buildDoorSub70sRaisedPanelSidelight(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.6;
  const H = 2.2;
  const embedDepth = 0.18;
  const protrusionDepth = 0.16;

  // 1. Aluminum threshold, recessed jambs, clean traditional casing & horizontal fascia transom bar
  const { innerHW, leafBotY, leafTopY } = addSub70sEntryOuterFrame(b, W, H, embedDepth, protrusionDepth, {
    casingW: 0.075,
    headH: 0.108,
  });

  // Clean horizontal fascia transom molding bar accentuating the header
  addFrontBeveledBlock(b, 0, leafTopY + 0.048, 0.04, 0.072, W + 0.02, 0.056, 0.006);

  // 2. Vertical structural mullion separating 6-panel door (left) from narrow glazed sidelight (right)
  const mullX0 = 0.235;
  const mullX1 = 0.298;
  const mullCx = (mullX0 + mullX1) * 0.5;
  b.addBox(mullX0, leafBotY - 0.004, -embedDepth, mullX1, leafTopY + 0.004, 0.006);
  addFrontBeveledBlock(b, mullCx, (leafBotY + leafTopY) * 0.5, 0.0, 0.048, 0.068, leafTopY - leafBotY + 0.008, 0.006);

  // 3. Traditional 6-panel wood entry door with upper 2-pane OPEN glass insert!
  const dX0 = -innerHW + 0.004;
  const dX1 = mullX0 - 0.004;
  const dCx = (dX0 + dX1) * 0.5;
  const dW = dX1 - dX0;
  const zBack = -0.116;
  const zFront = -0.068;
  const zMid = (zBack + zFront) * 0.5;

  // Upper 2-pane open glass insert occupies Y in [1.56, 1.96], X in [dX0 + 0.115, dX1 - 0.115]
  const glassY0 = 1.56;
  const glassY1 = 1.96;
  const stileW = 0.115;
  const gx0 = dX0 + stileW;
  const gx1 = dX1 - stileW;

  // Solid lower body of door below upper 2-pane glass insert (Y in [leafBotY, glassY0])
  b.addBox(dX0, leafBotY, zBack, dX1, glassY0, zFront);
  // Solid top rail above glass insert (Y in [glassY1, leafTopY])
  b.addBox(dX0, glassY1, zBack, dX1, leafTopY, zFront);
  // Left & right solid upper stiles flanking the 2-pane glass cutout
  b.addBox(dX0, glassY0, zBack, gx0, glassY1, zFront);
  b.addBox(gx1, glassY0, zBack, dX1, glassY1, zFront);

  // Molded glazing trim bezel + vertical center mullion creating 2 true OPEN upper glass panes!
  const bezelT = 0.022;
  const gw = gx1 - gx0;
  const gh = glassY1 - glassY0;
  const gcy = (glassY0 + glassY1) * 0.5;
  addFrontBeveledBlock(b, dCx, glassY1 - bezelT * 0.5, zBack - 0.004, zFront + 0.014, gw + 0.024, bezelT, 0.005);
  addFrontBeveledBlock(b, dCx, glassY0 + bezelT * 0.5, zBack - 0.004, zFront + 0.014, gw + 0.024, bezelT, 0.005);
  addFrontBeveledBlock(b, gx0 + bezelT * 0.5, gcy, zBack - 0.004, zFront + 0.014, bezelT, gh - bezelT * 1.9, 0.005);
  addFrontBeveledBlock(b, gx1 - bezelT * 0.5, gcy, zBack - 0.004, zFront + 0.014, bezelT, gh - bezelT * 1.9, 0.005);
  // Center vertical divider bar splitting the open insert into 2 crisp traditional panes
  addFrontBeveledBlock(b, dCx, gcy, zBack + 0.004, zFront + 0.012, 0.028, gh - bezelT * 1.6, 0.005);

  // 4 traditional recessed-and-beveled raised panels on lower & middle door zones (2 x 2)
  const colOff = (dW - stileW * 2 - 0.065) * 0.25 + 0.032;
  const panelW = (dW - stileW * 2 - 0.065) * 0.5;
  for (const s of [-1, 1]) {
    const px = dCx + s * colOff;
    // Tall middle raised panels (Y in [0.76, 1.44])
    addTraditionalDoorPanel(b, px, 1.1, panelW, 0.66, zFront);
    // Lower raised panels (Y in [0.18, 0.62])
    addTraditionalDoorPanel(b, px, 0.4, panelW, 0.42, zFront);
  }

  // Subtle interior recessed rail moldings on back face (-Z)
  b.addBox(dX0 + 0.09, 0.64, zBack - 0.007, dX1 - 0.09, 0.74, zBack);
  b.addBox(dX0 + 0.09, 1.46, zBack - 0.007, dX1 - 0.09, 1.56, zBack);

  // Bottom brass kickplate
  addFrontBeveledBlock(b, dCx, leafBotY + 0.075, zFront - 0.002, zFront + 0.008, dW - 0.036, 0.135, 0.003);

  // Traditional 1970s brass handleset + thumb-latch grip + upper deadbolt + peephole
  const lockX = dX1 - 0.062;
  const handleY = 0.94;
  addFrontBeveledBlock(b, lockX, handleY, zFront - 0.002, zFront + 0.011, 0.044, 0.25, 0.005);
  addHorizontalCylinderZ(b, lockX, handleY + 0.065, zFront + 0.009, zFront + 0.048, 0.009, 0.009, 8, true);
  addHorizontalCylinderZ(b, lockX, handleY - 0.088, zFront + 0.009, zFront + 0.048, 0.009, 0.009, 8, true);
  b.addCylinder(lockX, zFront + 0.048, handleY - 0.096, handleY + 0.072, 0.011, 0.011, 8, true, true);
  // Deadbolt cylinder above handleset
  addHorizontalCylinderZ(b, lockX, handleY + 0.165, zFront - 0.002, zFront + 0.02, 0.022, 0.019, 8, true);
  // Interior brass knob
  addHorizontalCylinderZ(b, lockX, handleY, zBack - 0.048, zBack - 0.004, 0.011, 0.011, 8, true);
  addHorizontalCylinderZ(b, lockX, handleY, zBack - 0.062, zBack - 0.044, 0.025, 0.027, 8, true);
  // Brass door viewer peephole centered below upper glass
  addHorizontalCylinderZ(b, dCx, 1.495, zFront - 0.002, zFront + 0.012, 0.01, 0.009, 8, true);

  // 4. Flanking single narrow glazed sidelight (4 stacked OPEN panes + lower raised panel)
  const slX0 = mullX1 + 0.002;
  const slX1 = innerHW - 0.002;
  const slCx = (slX0 + slX1) * 0.5;
  const slW = slX1 - slX0;
  const slStile = 0.038;
  const slPanelTop = 0.66;

  // Lower solid wood panel with matching raised beveled panel
  b.addBox(slX0, leafBotY, zBack, slX1, slPanelTop, zFront);
  addTraditionalDoorPanel(b, slCx, (leafBotY + slPanelTop) * 0.5, slW - 0.085, slPanelTop - leafBotY - 0.14, zFront);

  // Upper 4-lite narrow glazed sidelight sash (Y in [slPanelTop, leafTopY], 100% OPEN panes!)
  const slH = leafTopY - slPanelTop;
  const slCy = (slPanelTop + leafTopY) * 0.5;
  b.addBeveledBox(slX0 + slStile * 0.5, slCy, zMid, slStile, slH, zFront - zBack, 0.004);
  b.addBeveledBox(slX1 - slStile * 0.5, slCy, zMid, slStile, slH, zFront - zBack, 0.004);
  b.addBeveledBox(slCx, leafTopY - slStile * 0.5, zMid, slW - slStile * 1.9, slStile, zFront - zBack, 0.004);
  b.addBeveledBox(slCx, slPanelTop + slStile * 0.45, zMid, slW - slStile * 1.9, slStile * 0.9, zFront - zBack, 0.004);

  // 3 crisp horizontal muntin divider bars creating 4 open sidelight panes
  const slOpenY0 = slPanelTop + slStile * 0.9;
  const slOpenY1 = leafTopY - slStile;
  const slOpenW = slW - slStile * 2;
  for (let i = 1; i <= 3; i++) {
    const my = slOpenY0 + ((slOpenY1 - slOpenY0) * i) / 4;
    b.addBeveledBox(slCx, my, zMid, slOpenW + 0.006, 0.02, 0.028, 0.004);
  }
  // Inner vertical glazing stop beads
  b.addBox(slX0 + slStile, slOpenY0, zMid - 0.012, slX0 + slStile + 0.01, slOpenY1, zFront - 0.004);
  b.addBox(slX1 - slStile - 0.01, slOpenY0, zMid - 0.012, slX1 - slStile, slOpenY1, zFront - 0.004);

  return b.build();
}

// ============================================================================
// 7. garage_sub70s_double_flush_lites (4.88 x 2.15 x 0.32)
// ============================================================================

function buildGarageSub70sDoubleFlushLites(): RawMeshData {
  const b = new MeshBuilder();
  const W = 4.88;
  const H = 2.15;
  const hw = W * 0.5;
  const embedDepth = 0.18;
  const protrusionDepth = 0.14;
  const casingW = 0.092;
  const innerHW = hw - casingW; // 2.348
  const headBotY = H - 0.11; // 2.04

  // 1. Clean 1970s flat/beveled wood jamb casings, weatherstrip stops & stepped header drip-cap
  for (const s of [-1, 1]) {
    const xOuter = s * hw;
    const xInner = s * innerHW;
    const xStep = s * (innerHW + 0.028);
    const jambXZ: Vec2[] = [
      [xOuter, -embedDepth],
      [xOuter, 0.044],
      [xStep, 0.056],
      [xInner, 0.04],
      [xInner, -embedDepth],
    ];
    addExtrudedProfileY(b, 0.0, headBotY + 0.012, jambXZ, true);

    // Side flexible vinyl weatherstrip stop lip against door leaf
    const wx0 = s < 0 ? xInner - 0.016 : xInner - 0.004;
    const wx1 = s < 0 ? xInner + 0.004 : xInner + 0.016;
    b.addBox(wx0, 0.024, -0.094, wx1, headBotY, -0.044);

    // Crisp bottom jamb plinth shoe
    addFrontBeveledBlock(b, (xOuter + xInner) * 0.5, 0.068, 0.0, 0.066, casingW, 0.136, 0.007);
  }

  // Horizontal header fascia & projecting drip-cap flashing (Z up to +0.138)
  const capZ = Math.min(protrusionDepth, 0.138);
  const headerYZ: Vec2[] = [
    [headBotY, -embedDepth],
    [headBotY, 0.052],
    [headBotY + 0.056, 0.056],
    [headBotY + 0.072, capZ],
    [H - 0.008, capZ],
    [H, capZ - 0.016],
    [H, -embedDepth],
  ];
  addExtrudedProfileX(b, -hw, hw, headerYZ, true);

  // Header vinyl weatherstrip stop + bottom rubber astragal cushion
  b.addBox(-innerHW, headBotY - 0.016, -0.094, innerHW, headBotY + 0.002, -0.044);
  b.addBox(-innerHW - 0.006, 0.0, -0.144, innerHW + 0.006, 0.032, -0.092);

  // 2. Four wide horizontal planked wood sections with crisp V-groove shadow channels!
  // NO 1990s colonial raised panels — pure flush/horizontally-grooved 1970s sectional door!
  const leafBotY = 0.032;
  const leafTopY = headBotY - 0.004; // 2.036
  const secH = (leafTopY - leafBotY) / 4; // ~0.501m per section
  const zBack = -0.144;
  const zFace = -0.094;
  const zGroove = -0.106; // 1.2cm crisp V-groove shadow depth

  // Lower 3 sections: each extruded horizontally with 3 flush wood planks & 2 crisp V-groove channels
  for (let s = 0; s < 3; s++) {
    const y0 = leafBotY + s * secH + 0.003;
    const y1 = leafBotY + (s + 1) * secH - 0.003;
    const g1 = y0 + (y1 - y0) / 3;
    const g2 = y0 + ((y1 - y0) * 2) / 3;
    const vHalf = 0.01;
    const chamfer = 0.007;

    const sectionYZ: Vec2[] = [
      [y0, zBack],
      [y0, zFace - chamfer],
      [y0 + chamfer, zFace],
      [g1 - vHalf, zFace],
      [g1, zGroove],
      [g1 + vHalf, zFace],
      [g2 - vHalf, zFace],
      [g2, zGroove],
      [g2 + vHalf, zFace],
      [y1 - chamfer, zFace],
      [y1, zFace - chamfer],
      [y1, zBack],
    ];
    addExtrudedProfileX(b, -innerHW + 0.004, innerHW - 0.004, sectionYZ, true);

    // Interior horizontal steel reinforcement U-strut on back face
    b.addBox(-innerHW + 0.06, (y0 + y1) * 0.5 - 0.022, zBack - 0.024, innerHW - 0.06, (y0 + y1) * 0.5 + 0.022, zBack);
  }

  // 3. Top section (s = 3) with 4 wide horizontal rectangular OPEN glass lites (1 wide pane each!)
  const topY0 = leafBotY + 3 * secH + 0.003;
  const topY1 = leafTopY - 0.002;
  const liteY0 = topY0 + 0.096;
  const liteY1 = topY1 - 0.096; // ~0.304m tall horizontal lite!

  // Solid bottom & top rails of the top glazed section
  b.addBox(-innerHW + 0.004, topY0, zBack, innerHW - 0.004, liteY0, zFace);
  b.addBox(-innerHW + 0.004, liteY1, zBack, innerHW - 0.004, topY1, zFace);
  // Subtle horizontal groove bead along top & bottom rails of top section
  b.addBox(-innerHW + 0.004, topY0 + 0.038, zFace - 0.002, innerHW - 0.004, topY0 + 0.048, zFace + 0.004);
  b.addBox(-innerHW + 0.004, topY1 - 0.048, zFace - 0.002, innerHW - 0.004, topY1 - 0.038, zFace + 0.004);

  // 4 wide horizontal rectangular open glass lites spaced cleanly across the 4.70m span
  const liteCount = 4;
  const liteW = 0.92;
  const innerSpan = innerHW * 2 - 0.008; // ~4.688m
  const gap = (innerSpan - liteCount * liteW) / (liteCount + 1); // ~0.202m vertical stiles
  const leftEdge = -innerHW + 0.004;

  // 5 solid vertical stiles separating & framing the 4 open glass cutouts
  for (let i = 0; i <= liteCount; i++) {
    const sx0 = leftEdge + i * (liteW + gap);
    const sx1 = sx0 + gap;
    b.addBox(sx0, liteY0, zBack, sx1, liteY1, zFace);
  }

  // Molded exterior & interior snap-in rectangular glazing bezels framing all 4 OPEN glass panes!
  const bezelT = 0.022;
  const lh = liteY1 - liteY0;
  const lcy = (liteY0 + liteY1) * 0.5;
  for (let i = 0; i < liteCount; i++) {
    const lx0 = leftEdge + gap + i * (liteW + gap);
    const lx1 = lx0 + liteW;
    const lcx = (lx0 + lx1) * 0.5;

    // Front beveled aluminum/wood lite bezel (100% OPEN interior, NO muntins, NO glass quads!)
    addFrontBeveledBlock(b, lcx, liteY1 - bezelT * 0.5, zBack + 0.004, zFace + 0.016, liteW + 0.016, bezelT, 0.005);
    addFrontBeveledBlock(b, lcx, liteY0 + bezelT * 0.5, zBack + 0.004, zFace + 0.016, liteW + 0.016, bezelT, 0.005);
    addFrontBeveledBlock(b, lx0 + bezelT * 0.5, lcy, zBack + 0.004, zFace + 0.016, bezelT, lh - bezelT * 1.9, 0.005);
    addFrontBeveledBlock(b, lx1 - bezelT * 0.5, lcy, zBack + 0.004, zFace + 0.016, bezelT, lh - bezelT * 1.9, 0.005);

    // Subtle interior recessed glazing stop lip
    b.addBox(lx0 + bezelT, liteY0 + bezelT, zBack + 0.012, lx1 - bezelT, liteY0 + bezelT + 0.01, zFace - 0.006);
    b.addBox(lx0 + bezelT, liteY1 - bezelT - 0.01, zBack + 0.012, lx1 - bezelT, liteY1 - bezelT, zFace - 0.006);
  }

  // 4. Center chrome T-handle lock + twin sleek 1970s horizontal lift handles + section seam beads
  const lockY = leafBotY + secH + 0.25;
  // Escutcheon backplate
  addFrontBeveledBlock(b, 0, lockY, zFace - 0.002, zFace + 0.014, 0.056, 0.102, 0.006);
  // Keyed cylinder collar + T-handle shaft + chrome cross grip
  addHorizontalCylinderZ(b, 0, lockY + 0.012, zFace + 0.012, zFace + 0.038, 0.012, 0.01, 8, true);
  addHorizontalCylinderX(b, -0.048, 0.048, lockY + 0.012, zFace + 0.038, 0.009, 0.009, 8, true);

  // Twin low-profile 1970s stamped-chrome horizontal lift handles on bottom section
  const handleY = 0.285;
  for (const hx of [-0.74, 0.74]) {
    addFrontBeveledBlock(b, hx, handleY, zFace - 0.002, zFace + 0.01, 0.165, 0.044, 0.005);
    addHorizontalCylinderZ(b, hx - 0.058, handleY, zFace + 0.008, zFace + 0.038, 0.007, 0.007, 6, true);
    addHorizontalCylinderZ(b, hx + 0.058, handleY, zFace + 0.008, zFace + 0.038, 0.007, 0.007, 6, true);
    addHorizontalCylinderX(b, hx - 0.064, hx + 0.064, handleY, zFace + 0.038, 0.009, 0.009, 8, true);
  }

  // Subtle decorative horizontal weather-seal beads along the 3 section seams
  for (let s = 1; s <= 3; s++) {
    const sy = leafBotY + s * secH;
    b.addBox(-innerHW + 0.006, sy - 0.004, zFace - 0.006, innerHW - 0.006, sy + 0.004, zFace + 0.004);
  }

  return b.build();
}

// ============================================================================
// 8. sconce_sub70s_modern_cylinder (0.18 x 0.42 x 0.24)
// ============================================================================

function buildSconceSub70sModernCylinder(): RawMeshData {
  const b = new MeshBuilder();
  const lanZ = 0.132; // center of lantern cage (protrusion max <= 0.22)

  // 1. Beveled rectangular matte-black/bronze wall backplate (Z in [-0.02, +0.024], Y in [0.115, 0.315])
  addFrontBeveledBlock(b, 0, 0.215, -0.02, 0.015, 0.112, 0.196, 0.007);
  addFrontBeveledBlock(b, 0, 0.215, 0.013, 0.024, 0.088, 0.172, 0.005);

  // Top & bottom architectural cap-nut fasteners on backplate
  for (const ny of [0.148, 0.282]) {
    addHorizontalCylinderZ(b, 0, ny, 0.022, 0.034, 0.007, 0.006, 8, true);
  }

  // 2. Clean rectilinear mid-century arm + lower geometric tie strut
  // Upper mounting boss + squared arm extending out to lantern cap collar
  addFrontBeveledBlock(b, 0, 0.258, 0.022, 0.044, 0.036, 0.04, 0.004);
  b.addBeveledBox(0, 0.258, 0.068, 0.02, 0.022, 0.068, 0.003);
  // Crisp vertical riser joining upper arm to stepped overhang cap
  b.addBeveledBox(0, 0.292, 0.082, 0.02, 0.072, 0.022, 0.003);
  b.addBeveledBox(0, 0.324, 0.106, 0.022, 0.018, 0.064, 0.003);

  // Lower slim rectilinear tie bar connecting backplate to lower cage base
  addFrontBeveledBlock(b, 0, 0.146, 0.022, 0.038, 0.028, 0.028, 0.003);
  b.addBeveledBox(0, 0.108, 0.056, 0.014, 0.014, 0.056, 0.002);
  addOrientedBar(b, [0, 0.146, 0.034], [0, 0.108, 0.068], 0.007, 0.007, [1, 0, 0]);

  // 3. Open-frame dark bronze geometric rectangular glass-box lantern cage (NO opaque glass quads!)
  const yCageBot = 0.082;
  const yCageTop = 0.308;
  const cageH = yCageTop - yCageBot;
  const cageCy = (yCageBot + yCageTop) * 0.5;
  const halfC = 0.062; // 0.124m square footprint, Z in [0.070, 0.194]

  // 4 beveled corner vertical mullions with top & bottom collar stops
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * halfC;
      const pz = lanZ + sz * halfC;
      b.addBeveledBox(px, cageCy, pz, 0.013, cageH, 0.013, 0.0025);
      // Decorative crisp geometric corner collars top & bottom
      b.addBeveledBox(px, yCageBot + 0.014, pz, 0.018, 0.018, 0.018, 0.003);
      b.addBeveledBox(px, yCageTop - 0.014, pz, 0.018, 0.018, 0.018, 0.003);
    }
  }

  // Open rectangular top & bottom perimeter bezel frame bars (4 bars top, 4 bars bottom)
  for (const barY of [yCageBot + 0.008, yCageTop - 0.008]) {
    // Front & back X-bars
    b.addBeveledBox(0, barY, lanZ + halfC, halfC * 2 + 0.014, 0.016, 0.015, 0.003);
    b.addBeveledBox(0, barY, lanZ - halfC, halfC * 2 + 0.014, 0.016, 0.015, 0.003);
    // Left & right Z-bars
    b.addBeveledBox(-halfC, barY, lanZ, 0.015, 0.016, halfC * 2 - 0.008, 0.003);
    b.addBeveledBox(halfC, barY, lanZ, 0.015, 0.016, halfC * 2 - 0.008, 0.003);
  }

  // Mid-century architectural slim horizontal accent band wrapping upper quarter of cage
  const bandY = yCageTop - 0.044;
  b.addBox(-halfC - 0.004, bandY - 0.004, lanZ + halfC - 0.004, halfC + 0.004, bandY + 0.004, lanZ + halfC + 0.005);
  b.addBox(-halfC - 0.004, bandY - 0.004, lanZ - halfC - 0.005, halfC + 0.004, bandY + 0.004, lanZ - halfC + 0.004);
  b.addBox(-halfC - 0.005, bandY - 0.004, lanZ - halfC, -halfC + 0.004, bandY + 0.004, lanZ + halfC);
  b.addBox(halfC - 0.004, bandY - 0.004, lanZ - halfC, halfC + 0.005, bandY + 0.004, lanZ + halfC);

  // 4. Flat stepped mid-century overhang cap (Y in [0.308, 0.418], X in [-0.088, +0.088], Z <= 0.219)
  // Upper lantern deck plate
  b.addBeveledBox(0, 0.314, lanZ, 0.144, 0.014, 0.144, 0.003);
  // Recessed shadow vent reveal neck
  b.addBeveledBox(0, 0.33, lanZ, 0.118, 0.022, 0.118, 0.003);
  // Wide cantilevered flat mid-century stepped overhang roof cap
  b.addBeveledBox(0, 0.348, lanZ, 0.176, 0.018, 0.174, 0.004);
  // Stepped upper architectural louver-vent plinth
  b.addBeveledBox(0, 0.368, lanZ, 0.128, 0.024, 0.128, 0.004);
  b.addBeveledBox(0, 0.386, lanZ, 0.086, 0.014, 0.086, 0.003);
  // Clean up-down architectural cylinder finial cap at apex (Y up to 0.418)
  const capFinialProfile: Vec2[] = [
    [0.026, 0.39],
    [0.026, 0.404],
    [0.018, 0.408],
    [0.018, 0.415],
    [0.012, 0.418],
    [0.0, 0.418],
  ];
  b.addLathe(0, lanZ, capFinialProfile, 14, true);

  // 5. Lower stepped architectural base pan & cylindrical downlight collar (Y in [0.006, 0.082])
  b.addBeveledBox(0, 0.074, lanZ, 0.138, 0.016, 0.138, 0.003);
  b.addBeveledBox(0, 0.056, lanZ, 0.104, 0.022, 0.104, 0.004);
  const lowerCylProfile: Vec2[] = [
    [0.0, 0.006],
    [0.014, 0.008],
    [0.032, 0.018],
    [0.036, 0.036],
    [0.042, 0.046],
    [0.042, 0.052],
  ];
  b.addLathe(0, lanZ, lowerCylProfile, 14, true);

  // 6. Interior vertical architectural bulb stem, knurled bronze socket & tubular bulb (Y in [0.082, 0.278])
  const bulbStemProfile: Vec2[] = [
    [0.02, 0.082],
    [0.02, 0.094],
    [0.011, 0.1],
    [0.011, 0.148], // clean stem
    [0.022, 0.154], // stepped bronze socket collar
    [0.022, 0.184],
    [0.016, 0.19], // bulb base
    [0.024, 0.205], // architectural tubular-globe bulb
    [0.024, 0.252],
    [0.019, 0.268],
    [0.009, 0.276],
    [0.0, 0.278],
  ];
  b.addLathe(0, lanZ, bulbStemProfile, 14, true);

  // Upper circular internal glare-baffle reflector disc tucked under cap
  b.addCylinder(0, lanZ, 0.296, 0.304, 0.044, 0.048, 12, true, true);

  return b.build();
}

// ============================================================================
// Exported Procedural Catalog Entries (8 Authentic 1970s Bi-Level Micro-Meshes)
// ============================================================================

export const SUBURBAN_1970S_BILEVEL_ENTRIES: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'win_sub70s_picture_tripartite',
      name: '1970s Suburban Bi-Level Tripartite Picture Window with Shutters',
      category: 'window',
      tags: ['suburban_1970s', 'bilevel', 'single_family', 'picture_window', 'paired', 'shuttered'],
      eraRange: [1965, 1986],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_sub70s_picture_tripartite',
        params: {},
      },
      bounds: { width: 2.55, height: 1.45, depth: 0.32 },
      embedDepth: 0.18,
      protrusionDepth: 0.14,
      cutout: { width: 2.46, height: 1.38, offsetY: 0 },
      sockets: [],
      defaultColor: [0.89, 0.88, 0.84],
      roughness: 0.58,
      metalness: 0.04,
    },
    generate: () => buildSub70sPictureTripartiteWindow(),
  },
  {
    manifest: {
      id: 'win_sub70s_horizontal_slider',
      name: '1970s Suburban Bi-Level Horizontal Slider Window with Shutters',
      category: 'window',
      tags: ['suburban_1970s', 'bilevel', 'single_family', 'slider', 'shuttered'],
      eraRange: [1965, 1986],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_sub70s_horizontal_slider',
        params: {},
      },
      bounds: { width: 1.45, height: 1.15, depth: 0.3 },
      embedDepth: 0.18,
      protrusionDepth: 0.12,
      cutout: { width: 1.38, height: 1.08, offsetY: 0 },
      sockets: [],
      defaultColor: [0.88, 0.87, 0.83],
      roughness: 0.56,
      metalness: 0.08,
    },
    generate: () => buildSub70sHorizontalSliderWindow(),
  },
  {
    manifest: {
      id: 'win_sub70s_daylight_basement',
      name: '1970s Suburban Bi-Level Daylight Basement Slider Window',
      category: 'window',
      tags: ['suburban_1970s', 'bilevel', 'single_family', 'basement_window', 'slider'],
      eraRange: [1965, 1986],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_sub70s_daylight_basement',
        params: {},
      },
      bounds: { width: 1.35, height: 0.72, depth: 0.3 },
      embedDepth: 0.18,
      protrusionDepth: 0.12,
      cutout: { width: 1.28, height: 0.65, offsetY: 0 },
      sockets: [],
      defaultColor: [0.85, 0.84, 0.8],
      roughness: 0.62,
      metalness: 0.1,
    },
    generate: () => buildSub70sDaylightBasementWindow(),
  },
  {
    manifest: {
      id: 'win_sub70s_bay_cantilevered',
      name: '1970s Suburban Bi-Level Cantilevered Trapezoidal Bay Window',
      category: 'window',
      tags: ['suburban_1970s', 'bilevel', 'single_family', 'bay_window', 'picture_window'],
      eraRange: [1965, 1986],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_sub70s_bay_cantilevered',
        params: {},
      },
      bounds: { width: 2.45, height: 1.52, depth: 0.68 },
      embedDepth: 0.18,
      protrusionDepth: 0.5,
      cutout: { width: 2.32, height: 1.44, offsetY: 0 },
      sockets: [],
      defaultColor: [0.88, 0.86, 0.82],
      roughness: 0.58,
      metalness: 0.06,
    },
    generate: () => buildSub70sBayCantileveredWindow(),
  },
  {
    manifest: {
      id: 'door_sub70s_split_foyer_diamond',
      name: '1970s Split-Foyer Stained Wood Diamond-Lite Entry Door with Sidelight',
      category: 'door',
      tags: ['suburban_1970s', 'bilevel', 'single_family', 'entrance', 'midcentury', 'diamond'],
      eraRange: [1965, 1984],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_sub70s_split_foyer_diamond',
        params: {},
      },
      bounds: { width: 1.55, height: 2.2, depth: 0.34 },
      embedDepth: 0.18,
      protrusionDepth: 0.16,
      cutout: { width: 1.44, height: 2.12, offsetY: 0 },
      sockets: [],
      defaultColor: [0.55, 0.38, 0.25],
      roughness: 0.6,
      metalness: 0.06,
    },
    generate: () => buildDoorSub70sSplitFoyerDiamond(),
  },
  {
    manifest: {
      id: 'door_sub70s_raised_panel_sidelight',
      name: '1970s Split-Foyer Traditional 6-Panel Entry Door with Sidelight',
      category: 'door',
      tags: ['suburban_1970s', 'bilevel', 'single_family', 'entrance', 'traditional'],
      eraRange: [1965, 1986],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'door_sub70s_raised_panel_sidelight',
        params: {},
      },
      bounds: { width: 1.6, height: 2.2, depth: 0.34 },
      embedDepth: 0.18,
      protrusionDepth: 0.16,
      cutout: { width: 1.48, height: 2.12, offsetY: 0 },
      sockets: [],
      defaultColor: [0.86, 0.84, 0.8],
      roughness: 0.58,
      metalness: 0.06,
    },
    generate: () => buildDoorSub70sRaisedPanelSidelight(),
  },
  {
    manifest: {
      id: 'garage_sub70s_double_flush_lites',
      name: '1970s Suburban Double Flush Grooved-Wood 4-Lite Garage Door',
      category: 'garage_door',
      tags: ['suburban_1970s', 'bilevel', 'single_family', 'garage', 'double_garage', 'flush'],
      eraRange: [1965, 1986],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'garage_sub70s_double_flush_lites',
        params: {},
      },
      bounds: { width: 4.88, height: 2.15, depth: 0.32 },
      embedDepth: 0.18,
      protrusionDepth: 0.14,
      sockets: [],
      defaultColor: [0.88, 0.86, 0.82],
      roughness: 0.64,
      metalness: 0.06,
    },
    generate: () => buildGarageSub70sDoubleFlushLites(),
  },
  {
    manifest: {
      id: 'sconce_sub70s_modern_cylinder',
      name: '1970s Matte-Bronze Modern Geometric Lantern Sconce',
      category: 'sconce',
      tags: ['suburban_1970s', 'bilevel', 'single_family', 'sconce', 'garage', 'modern'],
      eraRange: [1965, 1986],
      buildingTypes: ['residential'],
      source: {
        type: 'procedural',
        generatorId: 'sconce_sub70s_modern_cylinder',
        params: {},
      },
      bounds: { width: 0.18, height: 0.42, depth: 0.24 },
      embedDepth: 0.02,
      protrusionDepth: 0.22,
      sockets: [],
      defaultColor: [0.18, 0.17, 0.16],
      roughness: 0.42,
      metalness: 0.65,
    },
    generate: () => buildSconceSub70sModernCylinder(),
  },
];
