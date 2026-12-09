import { MeshBuilder, type RawMeshData, type Vec2, type Vec3 } from '@web-architect/core';
import type { ProceduralCatalogEntry } from '../../registry.js';

// ============================================================================
// Shared Micro-Geometry Primitives & Architectural Helpers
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
 * Normalizes winding so all side quads and caps have outward unit normals.
 */
function addExtrudedProfileX(
  b: MeshBuilder,
  x0: number,
  x1: number,
  profileYZ: readonly Vec2[],
  capEnds = true
): void {
  if (x1 <= x0 + 1e-6 || profileYZ.length < 3) return;
  const pts: Vec2[] = signedArea2D(profileYZ) < 0 ? [...profileYZ] : [...profileYZ].reverse();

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
 * Normalizes winding so all side quads and end caps face outward.
 */
function addExtrudedProfileZ(
  b: MeshBuilder,
  z0: number,
  z1: number,
  profileXY: readonly Vec2[],
  capEnds = true
): void {
  if (z1 <= z0 + 1e-6 || profileXY.length < 3) return;
  const pts: Vec2[] = signedArea2D(profileXY) > 0 ? [...profileXY] : [...profileXY].reverse();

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

/**
 * Extrude a closed 2D `[x, z]` cross-section along Y from `y0` to `y1` (`y1 > y0`).
 * Normalizes winding so all side quads and top/bottom caps face outward.
 */
function addExtrudedProfileY(
  b: MeshBuilder,
  y0: number,
  y1: number,
  profileXZ: readonly Vec2[],
  capEnds = true
): void {
  if (y1 <= y0 + 1e-6 || profileXZ.length < 3) return;
  const pts: Vec2[] = signedArea2D(profileXZ) < 0 ? [...profileXZ] : [...profileXZ].reverse();

  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % n];
    if (Math.hypot(x1 - x0, z1 - z0) < 1e-6) continue;
    b.addQuad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]);
  }

  if (capEnds) {
    const tris = triangulateSimple2D(pts);
    for (const [i0, i1, i2] of tris) {
      const [x0, z0] = pts[i0];
      const [x1, z1] = pts[i1];
      const [x2, z2] = pts[i2];
      b.addFlatTri([x0, y1, z0], [x2, y1, z2], [x1, y1, z1]);
      b.addFlatTri([x0, y0, z0], [x1, y0, z1], [x2, y0, z2]);
    }
  }
}

/** Add a solid cylinder aligned along Z from `z0` to `z1` (rivets, medallions, lock cylinders). */
function addCylinderZ(
  b: MeshBuilder,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  rBack: number,
  rFront = rBack,
  segments = 10,
  capBack = true,
  capFront = true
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

    const p00: Vec3 = [cx + c0 * rBack, cy + s0 * rBack, z0];
    const p10: Vec3 = [cx + c1 * rBack, cy + s1 * rBack, z0];
    const p11: Vec3 = [cx + c1 * rFront, cy + s1 * rFront, z1];
    const p01: Vec3 = [cx + c0 * rFront, cy + s0 * rFront, z1];
    b.addQuad(p00, p10, p11, p01);

    if (capFront && rFront > 1e-6) {
      b.addFlatTri([cx, cy, z1], p01, p11);
    }
    if (capBack && rBack > 1e-6) {
      b.addFlatTri([cx, cy, z0], p10, p00);
    }
  }
}

/** Add a box rotated around the X axis by `angleRad` about pivot `(cx, pivotY, pivotZ)`. */
function addTiltedBoxX(
  b: MeshBuilder,
  minX: number,
  maxX: number,
  localY0: number,
  localY1: number,
  localZ0: number,
  localZ1: number,
  pivotY: number,
  pivotZ: number,
  angleRad: number
): void {
  if (maxX <= minX + 1e-6 || localY1 <= localY0 + 1e-6 || localZ1 <= localZ0 + 1e-6) return;
  const ca = Math.cos(angleRad);
  const sa = Math.sin(angleRad);
  const xf = (x: number, ly: number, lz: number): Vec3 => {
    const dy = ly - pivotY;
    const dz = lz - pivotZ;
    return [x, pivotY + dy * ca - dz * sa, pivotZ + dy * sa + dz * ca];
  };

  const p000 = xf(minX, localY0, localZ0);
  const p100 = xf(maxX, localY0, localZ0);
  const p110 = xf(maxX, localY1, localZ0);
  const p010 = xf(minX, localY1, localZ0);
  const p001 = xf(minX, localY0, localZ1);
  const p101 = xf(maxX, localY0, localZ1);
  const p111 = xf(maxX, localY1, localZ1);
  const p011 = xf(minX, localY1, localZ1);

  // +Z front
  b.addQuad(p001, p101, p111, p011);
  // -Z back
  b.addQuad(p100, p000, p010, p110);
  // +X right
  b.addQuad(p101, p100, p110, p111);
  // -X left
  b.addQuad(p000, p001, p011, p010);
  // +Y top
  b.addQuad(p011, p111, p110, p010);
  // -Y bottom
  b.addQuad(p000, p100, p101, p001);
}

/**
 * Add a crisp beveled stone sill extruded along X with a sloped rain wash,
 * undercut drip kerf groove, optional end lugs, and optional under-sill bed molding.
 */
function addMoldedStoneSill(
  b: MeshBuilder,
  spanWidth: number,
  yTop: number,
  zBack: number,
  zFront: number,
  opts: {
    thickness?: number;
    washDrop?: number;
    lugExtraW?: number;
    lugHeight?: number;
    apronHeight?: number;
    apronDepth?: number;
    apronInsetX?: number;
  } = {}
): void {
  const thick = opts.thickness ?? 0.095;
  const wash = opts.washDrop ?? 0.022;
  const halfW = spanWidth * 0.5;
  const dripZ = zFront - 0.026;
  const dripCutZ = zFront - 0.042;
  const dripDepth = 0.014;
  const yBot = yTop - thick;

  const profileYZ: Vec2[] = [
    [yTop, zBack],
    [yTop, zBack + 0.04],
    [yTop - wash, zFront - 0.012],
    [yTop - wash - 0.012, zFront],
    [yBot + 0.014, zFront],
    [yBot, zFront - 0.012],
    [yBot, dripZ],
    [yBot + dripDepth, dripZ - 0.004],
    [yBot + dripDepth, dripCutZ + 0.004],
    [yBot, dripCutZ],
    [yBot, zBack],
  ];
  addExtrudedProfileX(b, -halfW, halfW, profileYZ, true);

  // Subtle chamfered corner return blocks / lug seats if specified
  if (opts.lugExtraW && opts.lugExtraW > 0.005) {
    const lugW = opts.lugExtraW;
    const lugH = opts.lugHeight ?? thick + 0.012;
    const lugZCenter = (zBack + zFront * 0.65) * 0.5;
    const lugD = zFront * 0.65 - zBack;
    for (const s of [-1, 1]) {
      b.addBeveledBox(
        s * (halfW + lugW * 0.5 - 0.01),
        yBot + lugH * 0.5,
        lugZCenter,
        lugW + 0.02,
        lugH,
        lugD,
        0.008
      );
    }
  }

  // Optional recessed under-sill bed strip / apron
  if (opts.apronHeight && opts.apronHeight > 0.005) {
    const aH = opts.apronHeight;
    const aD = opts.apronDepth ?? Math.max(0.04, zFront * 0.55);
    const aW = spanWidth - (opts.apronInsetX ?? 0.08) * 2;
    b.addBeveledBox(0, yBot - aH * 0.5, aD * 0.5 - 0.015, aW, aH, aD + 0.03, 0.008);
  }
}

/**
 * Add deep-reveal recessed masonry/timber opening jamb liners, exterior brick-mold casing,
 * and inner parting/stop beads (`Z <= 0.025`).
 */
function addDeepRevealFrame(
  b: MeshBuilder,
  W: number,
  H: number,
  zBack: number,
  opts: {
    jambThick?: number;
    headThick?: number;
    sillBaseY?: number;
    brickMoldW?: number;
    brickMoldProj?: number;
    includeHead?: boolean;
    includeSillSub?: boolean;
    partingZ?: number;
  } = {}
): void {
  const jT = opts.jambThick ?? 0.048;
  const hT = opts.headThick ?? 0.045;
  const y0 = opts.sillBaseY ?? 0.0;
  const bmW = opts.brickMoldW ?? 0.046;
  const bmProj = opts.brickMoldProj ?? 0.022;
  const includeHead = opts.includeHead ?? true;
  const includeSillSub = opts.includeSillSub ?? true;
  const partingZ = opts.partingZ ?? -0.145;
  const hw = W * 0.5;
  const depth = Math.abs(zBack);

  // Left & right full-depth reveal jamb liners
  for (const s of [-1, 1]) {
    const xOuter = s * hw;
    const xInner = s * (hw - jT);
    const cx = (xOuter + xInner) * 0.5;
    b.addBeveledBox(cx, (y0 + H) * 0.5, zBack * 0.5, jT, H - y0, depth, 0.005);

    // Subtle exterior brick-mold trim bead flush inside reveal corner
    if (bmW > 0.005 && bmProj > 0.003) {
      const bmProfile: Vec2[] = [
        [s * (hw - jT * 0.25), -0.045],
        [s * (hw + bmW * 0.45), -0.045],
        [s * (hw + bmW * 0.45), bmProj * 0.55],
        [s * (hw + bmW * 0.15), bmProj],
        [s * (hw - bmW * 0.42), bmProj],
        [s * (hw - bmW * 0.55), bmProj * 0.4],
        [s * (hw - jT * 0.25), -0.005],
      ];
      addExtrudedProfileY(b, y0, H, bmProfile, true);
    }

    // Inner sash parting bead & exterior blind stop along jamb
    b.addBox(
      s < 0 ? xInner : xInner - 0.012,
      y0 + 0.015,
      partingZ - 0.008,
      s < 0 ? xInner + 0.012 : xInner,
      H - hT,
      partingZ + 0.008
    );
    b.addBox(
      s < 0 ? xInner : xInner - 0.016,
      y0 + 0.015,
      zBack + 0.02,
      s < 0 ? xInner + 0.016 : xInner,
      H - hT,
      zBack + 0.048
    );
  }

  // Head jamb liner & brick-mold head stop
  if (includeHead) {
    b.addBeveledBox(0, H - hT * 0.5, zBack * 0.5, W, hT, depth, 0.005);
    if (bmW > 0.005 && bmProj > 0.003) {
      b.addBeveledBox(
        0,
        H - hT * 0.18,
        bmProj * 0.5 - 0.018,
        W + bmW * 0.9,
        bmW * 0.85,
        bmProj + 0.036,
        0.006
      );
    }
    b.addBox(-hw + jT, H - hT - 0.012, partingZ - 0.008, hw - jT, H - hT, partingZ + 0.008);
  }

  // Sub-sill sloped interior sill liner board
  if (includeSillSub) {
    const subProfile: Vec2[] = [
      [y0 + 0.034, zBack],
      [y0 + 0.022, -0.02],
      [y0 - 0.006, -0.02],
      [y0 - 0.006, zBack],
    ];
    addExtrudedProfileX(b, -hw + jT * 0.5, hw - jT * 0.5, subProfile, true);
  }
}

/**
 * Add an authentic offset double-hung sash assembly (upper sash recessed slightly
 * forward of lower sash for crisp check-rail shadow, NO opaque glass quads).
 */
function addDoubleHungSashUnit(
  b: MeshBuilder,
  cx: number,
  y0: number,
  clearW: number,
  clearH: number,
  zUpper: number,
  zLower: number,
  opts: {
    stileW?: number;
    topRailH?: number;
    botRailH?: number;
    meetRailH?: number;
    sashDepth?: number;
    upperCols?: number;
    upperRows?: number;
    lowerCols?: number;
    lowerRows?: number;
    muntinW?: number;
    sashHorns?: boolean;
    meetingRatio?: number;
    includeHardware?: boolean;
    includeGlazingBeads?: boolean;
    compactSash?: boolean;
  } = {}
): void {
  const sW = opts.stileW ?? 0.044;
  const topH = opts.topRailH ?? 0.048;
  const botH = opts.botRailH ?? 0.068;
  const meetH = opts.meetRailH ?? 0.044;
  const sD = opts.sashDepth ?? 0.038;
  const mW = opts.muntinW ?? 0.018;
  const meetY = y0 + clearH * (opts.meetingRatio ?? 0.51);
  const y1 = y0 + clearH;
  const xL = cx - clearW * 0.5;
  const xR = cx + clearW * 0.5;
  const addBar = (
    bx: number,
    by: number,
    bz: number,
    bw: number,
    bh: number,
    bd: number,
    bevel: number
  ) => {
    if (opts.compactSash) {
      b.addBox(bx - bw * 0.5, by - bh * 0.5, bz - bd * 0.5, bx + bw * 0.5, by + bh * 0.5, bz + bd * 0.5);
    } else {
      b.addBeveledBox(bx, by, bz, bw, bh, bd, bevel);
    }
  };

  // --- Upper sash (at zUpper) ---
  const upY0 = meetY - meetH * 0.45;
  const upY1 = y1;
  // Upper stiles
  addBar(xL + sW * 0.5, (upY0 + upY1) * 0.5, zUpper, sW, upY1 - upY0, sD, 0.004);
  addBar(xR - sW * 0.5, (upY0 + upY1) * 0.5, zUpper, sW, upY1 - upY0, sD, 0.004);
  // Upper top rail
  addBar(cx, upY1 - topH * 0.5, zUpper, clearW - sW * 1.8, topH, sD, 0.004);
  // Upper meeting rail (always beveled for crisp center shadow line)
  b.addBeveledBox(cx, upY0 + meetH * 0.5, zUpper, clearW - sW * 1.8, meetH, sD + 0.006, 0.005);

  // Optional Victorian sash horns (joggles extending slightly down from upper stiles)
  if (opts.sashHorns) {
    const hornH = 0.062;
    for (const s of [-1, 1]) {
      const hx = s < 0 ? xL + sW * 0.5 : xR - sW * 0.5;
      const hornProf: Vec2[] = [
        [upY0, zUpper - sD * 0.42],
        [upY0, zUpper + sD * 0.45],
        [upY0 - hornH * 0.45, zUpper + sD * 0.45],
        [upY0 - hornH * 0.82, zUpper + sD * 0.16],
        [upY0 - hornH, zUpper - sD * 0.18],
        [upY0 - hornH, zUpper - sD * 0.42],
      ];
      addExtrudedProfileX(b, hx - sW * 0.46, hx + sW * 0.46, hornProf, true);
    }
  }

  // Upper muntin grid
  const uCols = opts.upperCols ?? 1;
  const uRows = opts.upperRows ?? 1;
  const uGlassL = xL + sW;
  const uGlassR = xR - sW;
  const uGlassB = upY0 + meetH;
  const uGlassT = upY1 - topH;
  for (let c = 1; c < uCols; c++) {
    const mx = uGlassL + ((uGlassR - uGlassL) * c) / uCols;
    addBar(mx, (uGlassB + uGlassT) * 0.5, zUpper, mW, uGlassT - uGlassB + 0.01, sD * 0.68, 0.003);
  }
  for (let r = 1; r < uRows; r++) {
    const my = uGlassB + ((uGlassT - uGlassB) * r) / uRows;
    addBar(cx, my, zUpper, uGlassR - uGlassL + 0.01, mW, sD * 0.68, 0.003);
  }

  // --- Lower sash (at zLower) ---
  const loY0 = y0;
  const loY1 = meetY + meetH * 0.55;
  addBar(xL + sW * 0.5, (loY0 + loY1) * 0.5, zLower, sW, loY1 - loY0, sD, 0.004);
  addBar(xR - sW * 0.5, (loY0 + loY1) * 0.5, zLower, sW, loY1 - loY0, sD, 0.004);
  // Lower bottom rail (always beveled toward sill)
  b.addBeveledBox(cx, loY0 + botH * 0.5, zLower, clearW - sW * 1.8, botH, sD + 0.006, 0.005);
  // Lower meeting check rail
  addBar(cx, loY1 - meetH * 0.5, zLower, clearW - sW * 1.8, meetH, sD + 0.006, 0.005);

  // Lower muntin grid
  const lCols = opts.lowerCols ?? 1;
  const lRows = opts.lowerRows ?? 1;
  const lGlassB = loY0 + botH;
  const lGlassT = loY1 - meetH;
  for (let c = 1; c < lCols; c++) {
    const mx = uGlassL + ((uGlassR - uGlassL) * c) / lCols;
    addBar(mx, (lGlassB + lGlassT) * 0.5, zLower, mW, lGlassT - lGlassB + 0.01, sD * 0.68, 0.003);
  }
  for (let r = 1; r < lRows; r++) {
    const my = lGlassB + ((lGlassT - lGlassB) * r) / lRows;
    addBar(cx, my, zLower, uGlassR - uGlassL + 0.01, mW, sD * 0.68, 0.003);
  }

  // Fine inner glazing putty beads around open lites for specular catchlight
  if (opts.includeGlazingBeads ?? true) {
    const bead = 0.011;
    // Upper sash beads
    b.addBox(uGlassL, uGlassB, zUpper + sD * 0.16, uGlassL + bead, uGlassT, zUpper + sD * 0.44);
    b.addBox(uGlassR - bead, uGlassB, zUpper + sD * 0.16, uGlassR, uGlassT, zUpper + sD * 0.44);
    b.addBox(uGlassL, uGlassT - bead, zUpper + sD * 0.16, uGlassR, uGlassT, zUpper + sD * 0.44);
    b.addBox(uGlassL, uGlassB, zUpper + sD * 0.16, uGlassR, uGlassB + bead, zUpper + sD * 0.44);
    // Lower sash beads
    b.addBox(uGlassL, lGlassB, zLower + sD * 0.16, uGlassL + bead, lGlassT, zLower + sD * 0.44);
    b.addBox(uGlassR - bead, lGlassB, zLower + sD * 0.16, uGlassR, lGlassT, zLower + sD * 0.44);
    b.addBox(uGlassL, lGlassT - bead, zLower + sD * 0.16, uGlassR, lGlassT, zLower + sD * 0.44);
    b.addBox(uGlassL, lGlassB, zLower + sD * 0.16, uGlassR, lGlassB + bead, zLower + sD * 0.44);
  }

  // Authentic brass cam sash lock & dual bar sash lifts
  if (opts.includeHardware ?? true) {
    const lockZ = (zUpper + zLower) * 0.5;
    b.addBeveledBox(cx, loY1 + 0.008, lockZ, 0.056, 0.016, 0.036, 0.003);
    b.addCylinder(cx, lockZ + 0.004, loY1 + 0.014, loY1 + 0.026, 0.01, 0.008, 8);
    // Dual bar sash lifts on lower rail
    const liftSpan = Math.min(clearW * 0.28, 0.24);
    for (const s of [-1, 1]) {
      const lx = cx + s * liftSpan;
      b.addBeveledBox(lx, loY0 + botH * 0.52, zLower - sD * 0.58, 0.068, 0.018, 0.016, 0.003);
    }
  }
}

/** Rolled steel vertical T-bar muntin (rear glazing flange + narrow projecting front web). */
function addSteelTBarV(
  b: MeshBuilder,
  cx: number,
  y0: number,
  y1: number,
  zCenter: number,
  flangeW = 0.026,
  webW = 0.011,
  depth = 0.036
): void {
  if (y1 <= y0 + 1e-4) return;
  const zBack = zCenter - depth * 0.5;
  const zMid = zBack + depth * 0.32;
  const zFront = zCenter + depth * 0.5;
  // Rear flange
  b.addBox(cx - flangeW * 0.5, y0, zBack, cx + flangeW * 0.5, y1, zMid);
  // Forward web fin
  b.addBox(cx - webW * 0.5, y0, zMid, cx + webW * 0.5, y1, zFront);
}

/** Rolled steel horizontal T-bar muntin (rear glazing flange + narrow projecting front web). */
function addSteelTBarH(
  b: MeshBuilder,
  x0: number,
  x1: number,
  cy: number,
  zCenter: number,
  flangeH = 0.026,
  webH = 0.011,
  depth = 0.036
): void {
  if (x1 <= x0 + 1e-4) return;
  const zBack = zCenter - depth * 0.5;
  const zMid = zBack + depth * 0.32;
  const zFront = zCenter + depth * 0.5;
  b.addBox(x0, cy - flangeH * 0.5, zBack, x1, cy + flangeH * 0.5, zMid);
  b.addBox(x0, cy - webH * 0.5, zMid, x1, cy + webH * 0.5, zFront);
}

/**
 * Add an extruded steel angle lintel (exposed vertical leg + horizontal bearing soffit leg).
 */
function addSteelAngleLintel(
  b: MeshBuilder,
  spanW: number,
  yBottom: number,
  zBack: number,
  zFront: number,
  legH = 0.085,
  thick = 0.014
): void {
  const hw = spanW * 0.5;
  const prof: Vec2[] = [
    [yBottom, zBack],
    [yBottom, zFront],
    [yBottom + thick, zFront],
    [yBottom + thick, zBack + thick],
    [yBottom + legH, zBack + thick],
    [yBottom + legH, zBack],
  ];
  addExtrudedProfileX(b, -hw, hw, prof, true);
}

// ============================================================================
// 1. win_corridor_taxpayer_plain
// ============================================================================

function buildTaxpayerPlainWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.15;
  const H = 1.75;
  const hw = W * 0.5;
  const zBack = -0.24;

  // Deep brick reveal jambs + parting beads + modest brick-mold stop
  addDeepRevealFrame(b, W, H, zBack, {
    jambThick: 0.052,
    headThick: 0.048,
    brickMoldW: 0.04,
    brickMoldProj: 0.018,
    partingZ: -0.15,
  });

  // Slim beveled stone slip/lug sill with drip kerf
  addMoldedStoneSill(b, W + 0.14, 0.008, zBack + 0.02, 0.095, {
    thickness: 0.088,
    washDrop: 0.02,
    lugExtraW: 0.03,
    lugHeight: 0.092,
    apronHeight: 0.032,
    apronDepth: 0.048,
    apronInsetX: 0.06,
  });

  // Exposed recessed steel angle bearing lintel under the jack arch
  addSteelAngleLintel(b, W + 0.14, H - 0.004, -0.12, 0.032, 0.072, 0.013);

  // Flat jack-arch / soldier-course brick lintel bar (11 subtly splayed beveled bricks)
  const brickCount = 11;
  const lintelW = W + 0.18;
  const lintelY0 = H + 0.008;
  const lintelH = 0.195;
  const mortar = 0.009;
  const stepX = lintelW / brickCount;
  for (let i = 0; i < brickCount; i++) {
    const t0 = -0.5 + i / brickCount;
    const t1 = -0.5 + (i + 1) / brickCount;
    const bx0 = t0 * lintelW + mortar * 0.5;
    const bx1 = t1 * lintelW - mortar * 0.5;
    // Slight jack-arch splay toward top corners
    const splay0 = t0 * 0.036;
    const splay1 = t1 * 0.036;
    const isCenter = i === Math.floor(brickCount / 2);
    const zF = isCenter ? 0.054 : 0.038;
    const topBoost = isCenter ? 0.012 : 0.0;

    // Extruded splayed brick voussoir
    addExtrudedProfileZ(
      b,
      -0.06,
      zF,
      [
        [bx0, lintelY0],
        [bx1, lintelY0],
        [bx1 + splay1, lintelY0 + lintelH + topBoost],
        [bx0 + splay0, lintelY0 + lintelH + topBoost],
      ],
      true
    );
    // Crisp beveled front face cap for raking-light catch
    const cx = (bx0 + bx1 + (splay0 + splay1) * 0.5) * 0.5;
    b.addBeveledBox(
      cx,
      lintelY0 + (lintelH + topBoost) * 0.5,
      zF + 0.005,
      stepX - mortar * 1.4,
      lintelH + topBoost - 0.012,
      0.014,
      0.005
    );
  }

  // Thin mortar shadow backing strip behind soldier joints
  b.addBox(-lintelW * 0.5, lintelY0, -0.08, lintelW * 0.5, lintelY0 + lintelH - 0.006, 0.014);

  // Subtle top soldier header cap bead
  b.addBeveledBox(0, lintelY0 + lintelH + 0.018, 0.022, lintelW + 0.04, 0.026, 0.09, 0.006);

  // Recessed 1-over-1 double-hung dark wood sash
  addDoubleHungSashUnit(b, 0, 0.026, W - 0.104, H - 0.074, -0.175, -0.132, {
    stileW: 0.046,
    topRailH: 0.052,
    botRailH: 0.072,
    meetRailH: 0.044,
    sashDepth: 0.038,
    upperCols: 1,
    upperRows: 1,
    lowerCols: 1,
    lowerRows: 1,
    includeHardware: true,
    includeGlazingBeads: true,
  });

  // Pulley-stile corner stop blocks at jamb heads
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (hw - 0.028), H - 0.09, -0.07, 0.028, 0.065, 0.04, 0.004);
  }

  return b.build();
}

// ============================================================================
// 2. win_corridor_slender_victorian
// ============================================================================

function buildSlenderVictorianWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 0.9;
  const H = 2.15;
  const hw = W * 0.5;
  const zBack = -0.24;

  // Deep shadowed reveal & slender Victorian outer casing
  addDeepRevealFrame(b, W, H, zBack, {
    jambThick: 0.048,
    headThick: 0.046,
    brickMoldW: 0.044,
    brickMoldProj: 0.024,
    partingZ: -0.15,
  });

  // Projecting slender stone lug sill with sloped wash, drip groove, & small under-sill apron
  addMoldedStoneSill(b, W + 0.14, 0.008, zBack + 0.02, 0.115, {
    thickness: 0.095,
    washDrop: 0.022,
    lugExtraW: 0.045,
    lugHeight: 0.1,
    apronHeight: 0.045,
    apronDepth: 0.06,
    apronInsetX: 0.05,
  });

  // Pair of modest bevel-cut sill end corbel stops
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (hw - 0.03), -0.11, 0.038, 0.068, 0.058, 0.088, 0.008);
  }

  // Modest flat stone header lintel with chamfered top wash, recessed fillet, and subtle end ears
  const lintelW = W + 0.22;
  const lintelY0 = H - 0.004;
  const lintelProf: Vec2[] = [
    [lintelY0, -0.1],
    [lintelY0, 0.078],
    [lintelY0 + 0.016, 0.095],
    [lintelY0 + 0.165, 0.095],
    [lintelY0 + 0.185, 0.112],
    [lintelY0 + 0.215, 0.112],
    [lintelY0 + 0.238, 0.075],
    [lintelY0 + 0.242, -0.1],
  ];
  addExtrudedProfileX(b, -lintelW * 0.5, lintelW * 0.5, lintelProf, true);

  // Subtle recessed incised horizontal reveal panel & side ear blocks on the flat stone header
  b.addBeveledBox(0, lintelY0 + 0.09, 0.1, W + 0.04, 0.105, 0.022, 0.007);
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (lintelW * 0.5 - 0.042), lintelY0 + 0.095, 0.082, 0.078, 0.16, 0.046, 0.008);
    // Tiny stepped lintel end return drops
    b.addBeveledBox(s * (hw + 0.06), lintelY0 - 0.024, 0.048, 0.072, 0.044, 0.068, 0.006);
  }

  // Crisp 2-over-2 slender dark sash with Victorian sash horns
  addDoubleHungSashUnit(b, 0, 0.026, W - 0.096, H - 0.072, -0.175, -0.132, {
    stileW: 0.042,
    topRailH: 0.048,
    botRailH: 0.07,
    meetRailH: 0.044,
    sashDepth: 0.036,
    upperCols: 2,
    upperRows: 1,
    lowerCols: 2,
    lowerRows: 1,
    muntinW: 0.018,
    sashHorns: true,
    meetingRatio: 0.52,
    includeHardware: true,
    includeGlazingBeads: true,
  });

  // Exterior slender wooden stop molding along reveal jamb edges
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (hw - 0.042), H * 0.5, -0.055, 0.02, H - 0.06, 0.036, 0.004);
  }

  return b.build();
}

// ============================================================================
// 3. win_corridor_slender_segmental
// ============================================================================

function buildSlenderSegmentalWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 0.92;
  const H = 2.15;
  const hw = W * 0.5;
  const zBack = -0.24;

  // Segmental arch geometry: chord = W, rise = 0.14m at top of opening
  const rise = 0.14;
  const springY = H - rise;
  const R = (hw * hw + rise * rise) / (2 * rise);
  const cy = springY - (R - rise);
  const halfAng = Math.asin(Math.min(0.999, hw / R));
  const segs = 12;

  // Deep reveal jamb liners up to arch spring line (skip straight head)
  addDeepRevealFrame(b, W, springY + 0.02, zBack, {
    jambThick: 0.048,
    headThick: 0.0,
    brickMoldW: 0.042,
    brickMoldProj: 0.022,
    includeHead: false,
    partingZ: -0.15,
  });

  // Slim beveled stone sill
  addMoldedStoneSill(b, W + 0.15, 0.008, zBack + 0.02, 0.11, {
    thickness: 0.09,
    washDrop: 0.02,
    lugExtraW: 0.04,
    lugHeight: 0.094,
    apronHeight: 0.036,
    apronDepth: 0.052,
    apronInsetX: 0.05,
  });

  // Arched recessed reveal soffit liner following segmental curve (`zBack` to `0.02`)
  const archLinerT = 0.046;
  for (let i = 0; i < segs; i++) {
    const a0 = -halfAng + (2 * halfAng * i) / segs;
    const a1 = -halfAng + (2 * halfAng * (i + 1)) / segs;
    const rIn = R - archLinerT;
    const rOut = R + 0.012;
    addExtrudedProfileZ(
      b,
      zBack,
      0.018,
      [
        [Math.sin(a0) * rIn, cy + Math.cos(a0) * rIn],
        [Math.sin(a1) * rIn, cy + Math.cos(a1) * rIn],
        [Math.sin(a1) * rOut, cy + Math.cos(a1) * rOut],
        [Math.sin(a0) * rOut, cy + Math.cos(a0) * rOut],
      ],
      true
    );
  }

  // Shallow segmental brick/stone arch header with 11 radial voussoirs + proud central keystone
  const vCount = 11;
  const vBand = 0.185;
  const extAng = halfAng * 1.12;
  const mortarAng = 0.008;
  for (let i = 0; i < vCount; i++) {
    const a0 = -extAng + (2 * extAng * i) / vCount + mortarAng * 0.5;
    const a1 = -extAng + (2 * extAng * (i + 1)) / vCount - mortarAng * 0.5;
    const isKey = i === Math.floor(vCount / 2);
    const r0 = isKey ? R - 0.018 : R - 0.002;
    const r1 = isKey ? R + vBand + 0.042 : R + vBand;
    const zFront = isKey ? 0.132 : 0.088;

    // Main voussoir wedge block
    addExtrudedProfileZ(
      b,
      -0.06,
      zFront - 0.01,
      [
        [Math.sin(a0) * r0, cy + Math.cos(a0) * r0],
        [Math.sin(a1) * r0, cy + Math.cos(a1) * r0],
        [Math.sin(a1) * r1, cy + Math.cos(a1) * r1],
        [Math.sin(a0) * r1, cy + Math.cos(a0) * r1],
      ],
      true
    );

    // Subtle beveled front stone relief face (inset slightly for crisp chamfer highlight)
    const am = (a0 + a1) * 0.5;
    const dA = (a1 - a0) * 0.42;
    const rb0 = r0 + 0.01;
    const rb1 = r1 - 0.01;
    addExtrudedProfileZ(
      b,
      zFront - 0.012,
      zFront,
      [
        [Math.sin(am - dA) * rb0, cy + Math.cos(am - dA) * rb0],
        [Math.sin(am + dA) * rb0, cy + Math.cos(am + dA) * rb0],
        [Math.sin(am + dA) * rb1, cy + Math.cos(am + dA) * rb1],
        [Math.sin(am - dA) * rb1, cy + Math.cos(am - dA) * rb1],
      ],
      true
    );
  }

  // Molded stone drip-hood eyebrow arc capping the segmental arch extrados
  for (let i = 0; i < segs; i++) {
    const a0 = -extAng * 1.03 + (2 * extAng * 1.03 * i) / segs;
    const a1 = -extAng * 1.03 + (2 * extAng * 1.03 * (i + 1)) / segs;
    const r0 = R + vBand - 0.004;
    const r1 = R + vBand + 0.032;
    addExtrudedProfileZ(
      b,
      -0.04,
      0.105,
      [
        [Math.sin(a0) * r0, cy + Math.cos(a0) * r0],
        [Math.sin(a1) * r0, cy + Math.cos(a1) * r0],
        [Math.sin(a1) * r1, cy + Math.cos(a1) * r1],
        [Math.sin(a0) * r1, cy + Math.cos(a0) * r1],
      ],
      true
    );
  }

  // Stepped skewback springer blocks at both ends of the segmental arch
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (hw + 0.075), springY + 0.03, 0.045, 0.11, 0.125, 0.14, 0.008);
  }

  // Recessed 2-over-2 sash with curved segmental upper top rail
  const clearW = W - 0.096;
  const sW = 0.042;
  const sD = 0.036;
  const zUpper = -0.175;
  const zLower = -0.132;
  const meetY = 0.026 + (H - 0.072) * 0.51;
  const meetH = 0.044;
  const botH = 0.068;
  const xL = -clearW * 0.5;
  const xR = clearW * 0.5;

  // Upper sash stiles + meeting rail + arched top rail
  const upY0 = meetY - meetH * 0.45;
  b.addBeveledBox(xL + sW * 0.5, (upY0 + springY) * 0.5, zUpper, sW, springY - upY0 + 0.02, sD, 0.004);
  b.addBeveledBox(xR - sW * 0.5, (upY0 + springY) * 0.5, zUpper, sW, springY - upY0 + 0.02, sD, 0.004);
  b.addBeveledBox(0, upY0 + meetH * 0.5, zUpper, clearW - sW * 1.8, meetH, sD + 0.006, 0.005);

  // Curved segmental upper sash top rail
  const rSashOut = R - archLinerT + 0.004;
  const rSashIn = rSashOut - 0.046;
  const sashAng = Math.asin(Math.min(0.99, (clearW * 0.5) / rSashOut));
  for (let i = 0; i < 8; i++) {
    const a0 = -sashAng + (2 * sashAng * i) / 8;
    const a1 = -sashAng + (2 * sashAng * (i + 1)) / 8;
    addExtrudedProfileZ(
      b,
      zUpper - sD * 0.5,
      zUpper + sD * 0.5,
      [
        [Math.sin(a0) * rSashIn, cy + Math.cos(a0) * rSashIn],
        [Math.sin(a1) * rSashIn, cy + Math.cos(a1) * rSashIn],
        [Math.sin(a1) * rSashOut, cy + Math.cos(a1) * rSashOut],
        [Math.sin(a0) * rSashOut, cy + Math.cos(a0) * rSashOut],
      ],
      true
    );
  }

  // Upper center vertical muntin reaching up to curved rail crown
  const crownInY = cy + rSashIn;
  b.addBeveledBox(0, (upY0 + meetH + crownInY) * 0.5, zUpper, 0.018, crownInY - (upY0 + meetH) + 0.012, sD * 0.68, 0.003);

  // Lower sash (2-over-2 matching)
  const loY0 = 0.026;
  const loY1 = meetY + meetH * 0.55;
  b.addBeveledBox(xL + sW * 0.5, (loY0 + loY1) * 0.5, zLower, sW, loY1 - loY0, sD, 0.004);
  b.addBeveledBox(xR - sW * 0.5, (loY0 + loY1) * 0.5, zLower, sW, loY1 - loY0, sD, 0.004);
  b.addBeveledBox(0, loY0 + botH * 0.5, zLower, clearW - sW * 1.8, botH, sD + 0.006, 0.005);
  b.addBeveledBox(0, loY1 - meetH * 0.5, zLower, clearW - sW * 1.8, meetH, sD + 0.006, 0.005);
  b.addBeveledBox(0, (loY0 + botH + loY1 - meetH) * 0.5, zLower, 0.018, loY1 - meetH - (loY0 + botH) + 0.01, sD * 0.68, 0.003);

  // Brass cam lock + dual sash lifts
  b.addBeveledBox(0, loY1 + 0.008, (zUpper + zLower) * 0.5, 0.054, 0.016, 0.034, 0.003);
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * 0.18, loY0 + botH * 0.52, zLower - sD * 0.58, 0.064, 0.016, 0.016, 0.003);
  }

  return b.build();
}

// ============================================================================
// 4. win_corridor_loft_steel_6x6
// ============================================================================

function buildLoftSteel6x6Window(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.45;
  const H = 2.35;
  const hw = W * 0.5;
  const zBack = -0.24;
  const sashZ = -0.145;

  // Deep recessed perimeter masonry & steel angle channel frame
  addDeepRevealFrame(b, W, H, zBack, {
    jambThick: 0.038,
    headThick: 0.038,
    brickMoldW: 0.028,
    brickMoldProj: 0.016,
    partingZ: sashZ - 0.025,
  });

  // Slim cast-iron / steel drip sill projecting cleanly to +0.095
  addMoldedStoneSill(b, W + 0.08, 0.006, zBack + 0.02, 0.095, {
    thickness: 0.062,
    washDrop: 0.018,
    apronHeight: 0.024,
    apronDepth: 0.036,
    apronInsetX: 0.02,
  });

  // Exposed steel angle header lintel with subtle hex/rivet bolt bosses
  addSteelAngleLintel(b, W + 0.12, H - 0.004, -0.1, 0.042, 0.092, 0.014);
  for (let i = 0; i < 6; i++) {
    const rx = -hw + 0.1 + ((W - 0.2) * i) / 5;
    addCylinderZ(b, rx, H + 0.044, -0.09, -0.072, 0.009, 0.007, 6, false, true);
  }

  // Crisp perimeter rolled-steel angle frame around glazing field
  const fT = 0.032;
  const xL = -hw + 0.038;
  const xR = hw - 0.038;
  const yB = 0.024;
  const yT = H - 0.038;
  const fW = xR - xL;
  const fH = yT - yB;

  b.addBeveledBox(xL + fT * 0.5, (yB + yT) * 0.5, sashZ, fT, fH, 0.044, 0.004);
  b.addBeveledBox(xR - fT * 0.5, (yB + yT) * 0.5, sashZ, fT, fH, 0.044, 0.004);
  b.addBeveledBox(0, yB + fT * 0.5, sashZ, fW, fT, 0.044, 0.004);
  b.addBeveledBox(0, yT - fT * 0.5, sashZ, fW, fT, 0.044, 0.004);

  // Slender steel T-bar grid: 3 columns × 5 rows of open lites
  const cols = 3;
  const rows = 5;
  const gL = xL + fT;
  const gR = xR - fT;
  const gB = yB + fT;
  const gT = yT - fT;
  const colW = (gR - gL) / cols;
  const rowH = (gT - gB) / rows;

  // 2 full-height vertical steel T-muntins
  for (let c = 1; c < cols; c++) {
    const mx = gL + colW * c;
    addSteelTBarV(b, mx, gB, gT, sashZ, 0.026, 0.011, 0.038);
  }
  // 4 full-width horizontal steel T-muntins
  for (let r = 1; r < rows; r++) {
    const my = gB + rowH * r;
    addSteelTBarH(b, gL, gR, my, sashZ, 0.026, 0.011, 0.038);
  }

  // Central operable awning/hopper vent sash frame (rows 1..3, all 3 columns) slightly proud (+0.028m)
  const vY0 = gB + rowH * 1;
  const vY1 = gB + rowH * 3;
  const vX0 = gL + 0.008;
  const vX1 = gR - 0.008;
  const vZ = sashZ + 0.026;
  const vFrame = 0.024;

  // Double-stepped proud operable vent perimeter frame
  b.addBeveledBox(vX0 + vFrame * 0.5, (vY0 + vY1) * 0.5, vZ, vFrame, vY1 - vY0, 0.032, 0.004);
  b.addBeveledBox(vX1 - vFrame * 0.5, (vY0 + vY1) * 0.5, vZ, vFrame, vY1 - vY0, 0.032, 0.004);
  b.addBeveledBox(0, vY0 + vFrame * 0.5, vZ, vX1 - vX0, vFrame, 0.034, 0.004);
  b.addBeveledBox(0, vY1 - vFrame * 0.5, vZ, vX1 - vX0, vFrame, 0.034, 0.004);

  // Weather-drip hood bar at top of operable vent + proud vent muntins
  addTiltedBoxX(b, vX0 - 0.006, vX1 + 0.006, vY1 - 0.006, vY1 + 0.01, vZ - 0.004, vZ + 0.032, vY1, vZ, 0.28);
  for (let c = 1; c < cols; c++) {
    addSteelTBarV(b, gL + colW * c, vY0 + vFrame, vY1 - vFrame, vZ, 0.02, 0.01, 0.028);
  }
  addSteelTBarH(b, vX0 + vFrame, vX1 - vFrame, (vY0 + vY1) * 0.5, vZ, 0.02, 0.01, 0.028);

  // Side friction pivot-stay hinges & center cam latch handle on vent
  for (const s of [-1, 1]) {
    const px = s < 0 ? vX0 + 0.014 : vX1 - 0.014;
    b.addBeveledBox(px, (vY0 + vY1) * 0.5, vZ + 0.018, 0.02, 0.068, 0.022, 0.003);
    addTiltedBoxX(b, px - 0.005, px + 0.005, vY0 + 0.05, vY0 + 0.24, sashZ + 0.006, sashZ + 0.016, vY0 + 0.05, sashZ + 0.01, 0.14);
  }
  // Center cast-iron spring-catch lever at bottom rail of vent
  b.addBeveledBox(0, vY0 + 0.018, vZ + 0.022, 0.056, 0.028, 0.022, 0.004);
  b.addBeveledBox(0.024, vY0 - 0.016, vZ + 0.028, 0.016, 0.058, 0.014, 0.003);

  // Subtle corner glazing clips at outer frame corners
  for (const sx of [-1, 1]) {
    for (const sy of [yB + 0.05, yT - 0.05]) {
      b.addBox(sx * (hw - 0.042) - 0.01, sy - 0.014, sashZ + 0.018, sx * (hw - 0.042) + 0.01, sy + 0.014, sashZ + 0.03);
    }
  }

  return b.build();
}

// ============================================================================
// 5. win_corridor_loft_tall_dark
// ============================================================================

function buildLoftTallDarkWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.35;
  const H = 2.45;
  const hw = W * 0.5;
  const zBack = -0.24;
  const frameZ = -0.125;

  // Deep brick reveal jambs with crisp dark minimal metal perimeter trim
  addDeepRevealFrame(b, W, H, zBack, {
    jambThick: 0.042,
    headThick: 0.042,
    brickMoldW: 0.024,
    brickMoldProj: 0.014,
    partingZ: frameZ - 0.03,
  });

  // Dark recessed metal spandrel sill trim: hemmed sloped sill flashing + shadow channel band
  const sillProf: Vec2[] = [
    [0.018, zBack + 0.02],
    [0.014, -0.02],
    [-0.008, 0.088],
    [-0.028, 0.095],
    [-0.044, 0.085],
    [-0.044, 0.052],
    [-0.03, 0.048],
    [-0.03, -0.01],
    [-0.085, -0.01],
    [-0.085, zBack + 0.02],
  ];
  addExtrudedProfileX(b, -hw - 0.035, hw + 0.035, sillProf, true);

  // Recessed horizontal ribbed metal spandrel shadow band below the sill drip
  b.addBeveledBox(0, -0.068, 0.015, W + 0.05, 0.056, 0.068, 0.005);
  b.addBox(-hw - 0.02, -0.052, 0.042, hw + 0.02, -0.044, 0.056);
  b.addBox(-hw - 0.02, -0.086, 0.042, hw + 0.02, -0.078, 0.056);

  // Crisp beveled dark metal head flashing / recessed lintel angle
  const headProf: Vec2[] = [
    [H - 0.006, zBack + 0.02],
    [H - 0.006, 0.058],
    [H + 0.012, 0.072],
    [H + 0.082, 0.072],
    [H + 0.094, 0.058],
    [H + 0.094, -0.06],
    [H + 0.038, -0.06],
    [H + 0.038, zBack + 0.02],
  ];
  addExtrudedProfileX(b, -hw - 0.045, hw + 0.045, headProf, true);

  // Thin dark extruded perimeter aluminum/steel loft subframe
  const fT = 0.042;
  const xL = -hw + 0.042;
  const xR = hw - 0.042;
  const yB = 0.022;
  const yT = H - 0.042;
  const fW = xR - xL;
  const fH = yT - yB;

  b.addBeveledBox(xL + fT * 0.5, (yB + yT) * 0.5, frameZ, fT, fH, 0.072, 0.005);
  b.addBeveledBox(xR - fT * 0.5, (yB + yT) * 0.5, frameZ, fT, fH, 0.072, 0.005);
  b.addBeveledBox(0, yB + fT * 0.5, frameZ, fW, fT, 0.072, 0.005);
  b.addBeveledBox(0, yT - fT * 0.5, frameZ, fW, fT, 0.072, 0.005);

  // Bold vertical central structural mullion with stepped front fin & shadow reveals
  const mProfXZ: Vec2[] = [
    [-0.044, frameZ - 0.046],
    [0.044, frameZ - 0.046],
    [0.044, frameZ + 0.024],
    [0.032, frameZ + 0.024],
    [0.032, frameZ + 0.042],
    [0.018, frameZ + 0.058],
    [-0.018, frameZ + 0.058],
    [-0.032, frameZ + 0.042],
    [-0.032, frameZ + 0.024],
    [-0.044, frameZ + 0.024],
  ];
  addExtrudedProfileY(b, yB + fT * 0.5, yT - fT * 0.5, mProfXZ, true);

  // Bold horizontal upper transom bar at ~74% height with sloped drip nose
  const trY = yB + fH * 0.74;
  const trProfYZ: Vec2[] = [
    [trY - 0.034, frameZ - 0.044],
    [trY - 0.034, frameZ + 0.036],
    [trY - 0.018, frameZ + 0.056],
    [trY + 0.018, frameZ + 0.056],
    [trY + 0.034, frameZ + 0.03],
    [trY + 0.034, frameZ - 0.044],
  ];
  addExtrudedProfileX(b, xL + fT * 0.5, xR - fT * 0.5, trProfYZ, true);

  // Crisp inner thermal-break glazing stop frames around all 4 open lites
  const halfInnerW = (fW * 0.5 - fT - 0.044);
  for (const s of [-1, 1]) {
    const bx0 = s < 0 ? xL + fT : 0.044;
    const bx1 = s < 0 ? -0.044 : xR - fT;
    const bcx = (bx0 + bx1) * 0.5;
    const bw = bx1 - bx0;
    const bead = 0.014;
    const bz = frameZ + 0.018;

    // Lower tall lite glazing stops
    const ly0 = yB + fT;
    const ly1 = trY - 0.034;
    b.addBeveledBox(bx0 + bead * 0.5, (ly0 + ly1) * 0.5, bz, bead, ly1 - ly0, 0.024, 0.003);
    b.addBeveledBox(bx1 - bead * 0.5, (ly0 + ly1) * 0.5, bz, bead, ly1 - ly0, 0.024, 0.003);
    b.addBeveledBox(bcx, ly0 + bead * 0.5, bz, bw, bead, 0.024, 0.003);
    b.addBeveledBox(bcx, ly1 - bead * 0.5, bz, bw, bead, 0.024, 0.003);

    // Upper transom lite glazing stops
    const uy0 = trY + 0.034;
    const uy1 = yT - fT;
    b.addBeveledBox(bx0 + bead * 0.5, (uy0 + uy1) * 0.5, bz, bead, uy1 - uy0, 0.024, 0.003);
    b.addBeveledBox(bx1 - bead * 0.5, (uy0 + uy1) * 0.5, bz, bead, uy1 - uy0, 0.024, 0.003);
    b.addBeveledBox(bcx, uy0 + bead * 0.5, bz, bw, bead, 0.024, 0.003);
    b.addBeveledBox(bcx, uy1 - bead * 0.5, bz, bw, bead, 0.024, 0.003);

    // Subtle slim horizontal mid-rail accent bar inside lower loft pane (modern industrial loft look)
    if (halfInnerW > 0.2) {
      addSteelTBarH(b, bx0 + bead, bx1 - bead, ly0 + (ly1 - ly0) * 0.52, frameZ, 0.022, 0.01, 0.034);
    }
  }

  return b.build();
}

// ============================================================================
// 6. win_corridor_chicago_paired
// ============================================================================

function buildChicagoPairedWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.1;
  const H = 1.95;
  const hw = W * 0.5;
  const zBack = -0.24;

  // Deep masonry reveal frame
  addDeepRevealFrame(b, W, H, zBack, {
    jambThick: 0.048,
    headThick: 0.045,
    brickMoldW: 0.044,
    brickMoldProj: 0.024,
    partingZ: -0.15,
  });

  // Continuous projecting stone sill across both units
  addMoldedStoneSill(b, W + 0.18, 0.008, zBack + 0.02, 0.12, {
    thickness: 0.098,
    washDrop: 0.022,
    lugExtraW: 0.045,
    lugHeight: 0.104,
    apronHeight: 0.038,
    apronDepth: 0.056,
    apronInsetX: 0.06,
  });

  // Continuous flat steel lintel plate with bottom bearing flange & rhythmic rivet heads!
  const lintelW = W + 0.24;
  const lintelY0 = H - 0.006;
  const lintelProf: Vec2[] = [
    [lintelY0, -0.12],
    [lintelY0, 0.088],
    [lintelY0 + 0.018, 0.088],
    [lintelY0 + 0.018, 0.058],
    [lintelY0 + 0.178, 0.058],
    [lintelY0 + 0.178, 0.074],
    [lintelY0 + 0.194, 0.074],
    [lintelY0 + 0.194, -0.04],
    [lintelY0 + 0.032, -0.04],
    [lintelY0 + 0.032, -0.12],
  ];
  addExtrudedProfileX(b, -lintelW * 0.5, lintelW * 0.5, lintelProf, true);

  // Rhythmic structural rivet heads along the steel lintel plate
  const rivetCount = 13;
  for (let i = 0; i < rivetCount; i++) {
    const rx = -lintelW * 0.45 + (lintelW * 0.9 * i) / (rivetCount - 1);
    addCylinderZ(b, rx, lintelY0 + 0.098, 0.056, 0.074, 0.012, 0.008, 6, false, true);
  }
  // End splice plates on steel lintel
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (lintelW * 0.5 - 0.055), lintelY0 + 0.098, 0.064, 0.09, 0.145, 0.018, 0.004);
  }

  // Crisp molded central wood/iron mullion post dividing the 2 units
  const mulW = 0.14;
  const mulProfXZ: Vec2[] = [
    [-mulW * 0.5, zBack],
    [mulW * 0.5, zBack],
    [mulW * 0.5, 0.006],
    [mulW * 0.36, 0.022],
    [mulW * 0.36, 0.042],
    [mulW * 0.22, 0.052],
    [-mulW * 0.22, 0.052],
    [-mulW * 0.36, 0.042],
    [-mulW * 0.36, 0.022],
    [-mulW * 0.5, 0.006],
  ];
  addExtrudedProfileY(b, 0.016, H - 0.036, mulProfXZ, true);
  // Central mullion plinth base & head capital block
  b.addBeveledBox(0, 0.068, 0.024, mulW + 0.024, 0.105, 0.082, 0.007);
  b.addBeveledBox(0, H - 0.088, 0.024, mulW + 0.024, 0.096, 0.082, 0.007);

  // Continuous molded transom bar separating lower sashes from 4-lite upper transoms
  const trY = 1.46;
  const trH = 0.074;
  const trProfYZ: Vec2[] = [
    [trY - trH * 0.5, zBack + 0.02],
    [trY - trH * 0.5, 0.022],
    [trY - trH * 0.25, 0.046],
    [trY + trH * 0.25, 0.046],
    [trY + trH * 0.5, 0.024],
    [trY + trH * 0.5, zBack + 0.02],
  ];
  addExtrudedProfileX(b, -hw + 0.04, hw - 0.04, trProfYZ, true);

  // Two paired units (left & right of central mullion)
  const unitW = (W - 0.096 - mulW) * 0.5;
  const unitCenters = [-(mulW * 0.5 + unitW * 0.5), mulW * 0.5 + unitW * 0.5];
  const lowerH = trY - trH * 0.5 - 0.024;
  const transY0 = trY + trH * 0.5;
  const transY1 = H - 0.045;
  const transZ = -0.15;

  for (const ux of unitCenters) {
    // Lower double-hung 1-over-1 sash
    addDoubleHungSashUnit(b, ux, 0.024, unitW, lowerH, -0.175, -0.132, {
      stileW: 0.04,
      topRailH: 0.042,
      botRailH: 0.064,
      meetRailH: 0.04,
      sashDepth: 0.036,
      upperCols: 1,
      upperRows: 1,
      lowerCols: 1,
      lowerRows: 1,
      includeHardware: true,
      includeGlazingBeads: false,
      compactSash: true,
    });

    // Upper 4-lite transom sash (4 crisp vertical lites per unit)
    const tRail = 0.032;
    const txL = ux - unitW * 0.5;
    const txR = ux + unitW * 0.5;
    b.addBox(txL, transY0, transZ - 0.018, txL + tRail, transY1, transZ + 0.018);
    b.addBox(txR - tRail, transY0, transZ - 0.018, txR, transY1, transZ + 0.018);
    b.addBox(txL + tRail, transY0, transZ - 0.018, txR - tRail, transY0 + tRail, transZ + 0.018);
    b.addBox(txL + tRail, transY1 - tRail, transZ - 0.018, txR - tRail, transY1, transZ + 0.018);

    // 3 vertical muntins creating 4 crisp prism transom lites
    const innerL = txL + tRail;
    const innerR = txR - tRail;
    for (let m = 1; m <= 3; m++) {
      const mx = innerL + ((innerR - innerL) * m) / 4;
      b.addBox(mx - 0.009, transY0 + tRail, transZ - 0.013, mx + 0.009, transY1 - tRail, transZ + 0.013);
    }
  }

  return b.build();
}

// ============================================================================
// 7. win_corridor_tripartite_arched_hood
// ============================================================================

function buildTripartiteArchedHoodWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.45;
  const H = 2.05;
  const hw = W * 0.5;
  const zBack = -0.24;

  // Three tightly grouped slender semicircular arched bays
  const jambW = 0.14;
  const colSpan = 0.145;
  const clearTotal = W - jambW * 2 - colSpan * 2;
  const bayW = clearTotal / 3;
  const archR = bayW * 0.5;
  const springY = H - archR - 0.08;
  const bayCenters = [-(bayW + colSpan), 0, bayW + colSpan];
  const colCenters = [-(bayW * 0.5 + colSpan * 0.5), bayW * 0.5 + colSpan * 0.5];

  // Continuous projecting molded limestone sill
  addMoldedStoneSill(b, W + 0.18, 0.01, zBack + 0.02, 0.165, {
    thickness: 0.11,
    washDrop: 0.024,
    lugExtraW: 0.05,
    lugHeight: 0.116,
    apronHeight: 0.05,
    apronDepth: 0.08,
    apronInsetX: 0.05,
  });

  // Outer chamfered stone jamb piers (left & right)
  for (const s of [-1, 1]) {
    const jx = s * (hw - jambW * 0.5);
    b.addBeveledBox(jx, springY * 0.5, (zBack + 0.085) * 0.5, jambW, springY, 0.085 - zBack, 0.01);
    // Base plinth & impost capital on outer piers
    b.addBox(jx - (jambW + 0.03) * 0.5, 0.01, -0.03, jx + (jambW + 0.03) * 0.5, 0.16, 0.12);
    b.addBeveledBox(jx, springY - 0.035, 0.052, jambW + 0.04, 0.072, 0.165, 0.008);
  }

  // Two slim intermediate carved stone colonnette mullions separating the 3 openings
  for (const cx of colCenters) {
    // Recessed masonry mullion core behind colonnette (`zBack` to `-0.02`)
    b.addBox(cx - colSpan * 0.39, 0.0, zBack, cx + colSpan * 0.39, springY, -0.01);

    // Molded square Attic plinth base
    b.addBox(cx - (colSpan + 0.018) * 0.5, 0.008, -0.02, cx + (colSpan + 0.018) * 0.5, 0.112, 0.115);
    b.addBox(cx - (colSpan - 0.004) * 0.5, 0.112, -0.01, cx + (colSpan - 0.004) * 0.5, 0.142, 0.106);

    // Turned colonnette base torus + shaft + necking ring
    b.addLathe(
      cx,
      0.048,
      [
        [0.058, 0.14],
        [0.062, 0.165],
        [0.048, 0.19],
        [0.045, 0.21],
      ],
      8,
      true
    );
    b.addCylinder(cx, 0.048, 0.21, springY - 0.155, 0.045, 0.041, 8, false, false);
    // Astragal necking & flared echinus capital
    b.addLathe(
      cx,
      0.048,
      [
        [0.041, springY - 0.155],
        [0.05, springY - 0.14],
        [0.044, springY - 0.125],
        [0.066, springY - 0.068],
      ],
      8,
      true
    );
    // Stepped square abacus block receiving adjacent arch springings
    b.addBeveledBox(cx, springY - 0.034, 0.052, colSpan + 0.034, 0.068, 0.16, 0.008);
  }

  // ONE continuous sculpted limestone tripartite hood panel spanning the top (`springY` to `H + 0.16`)
  const hoodY0 = springY;
  const hoodTop = H + 0.16;
  const archSegs = 7;

  // Build arched spandrel hood web: 3 crisp semicircular voussoir heads embedded in one continuous stone panel
  for (const bx of bayCenters) {
    const rIn = archR;
    const rMold = archR + 0.068;

    // Continuous unified recessed arched soffit liner (`zBack` to `0.08`)
    const soffitPoly: Vec2[] = [];
    for (let i = 0; i <= archSegs; i++) {
      const a = Math.PI - (Math.PI * i) / archSegs;
      soffitPoly.push([bx + Math.cos(a) * rIn, hoodY0 + Math.sin(a) * rIn]);
    }
    for (let i = archSegs; i >= 0; i--) {
      const a = Math.PI - (Math.PI * i) / archSegs;
      soffitPoly.push([bx + Math.cos(a) * (rIn + 0.052), hoodY0 + Math.sin(a) * (rIn + 0.052)]);
    }
    addExtrudedProfileZ(b, zBack, 0.08, soffitPoly, true);

    // 7 distinct radial carved voussoir archivolt blocks around each semicircle (with subtle mortar gaps)
    for (let i = 0; i < archSegs; i++) {
      const a0 = Math.PI - (Math.PI * i) / archSegs - 0.012;
      const a1 = Math.PI - (Math.PI * (i + 1)) / archSegs + 0.012;
      const vx0 = bx + Math.cos(a0) * (rIn + 0.008);
      const vy0 = hoodY0 + Math.sin(a0) * (rIn + 0.008);
      const vx1 = bx + Math.cos(a1) * (rIn + 0.008);
      const vy1 = hoodY0 + Math.sin(a1) * (rIn + 0.008);
      const vox0 = bx + Math.cos(a0) * rMold;
      const voy0 = hoodY0 + Math.sin(a0) * rMold;
      const vox1 = bx + Math.cos(a1) * rMold;
      const voy1 = hoodY0 + Math.sin(a1) * rMold;

      addExtrudedProfileZ(
        b,
        0.055,
        0.122,
        [
          [vx0, vy0],
          [vx1, vy1],
          [vox1, voy1],
          [vox0, voy0],
        ],
        true
      );
    }

    // Continuous unified stone spandrel panel above the arch extrados up to `hoodTop` (single polygon!)
    const spLeft = bx - archR - colSpan * 0.5;
    const spRight = bx + archR + colSpan * 0.5;
    const spPoly: Vec2[] = [
      [spLeft, hoodY0],
      [spLeft, hoodTop],
      [spRight, hoodTop],
      [spRight, hoodY0],
    ];
    for (let i = archSegs; i >= 0; i--) {
      const a = Math.PI - (Math.PI * i) / archSegs;
      spPoly.push([bx + Math.cos(a) * (rIn + 0.04), hoodY0 + Math.sin(a) * (rIn + 0.04)]);
    }
    addExtrudedProfileZ(b, -0.05, 0.085, spPoly, true);

    // Proud carved keystone block crowning each arch
    b.addBeveledBox(bx, hoodY0 + archR + 0.048, 0.125, 0.105, 0.145, 0.08, 0.01);
  }

  // Outer stone hood end cheeks filling past outer arches
  for (const s of [-1, 1]) {
    const xEnd = s * (hw + 0.04);
    const xInner = s * (hw - jambW);
    b.addBox(Math.min(xEnd, xInner), hoodY0, -0.048, Math.max(xEnd, xInner), hoodTop, 0.112);
  }

  // Decorative carved spandrel bosses (medallion rosettes) between the arches!
  for (const cx of colCenters) {
    const bossY = hoodY0 + archR * 0.72;
    addCylinderZ(b, cx, bossY, 0.082, 0.118, 0.068, 0.058, 8, false, true);
    addCylinderZ(b, cx, bossY, 0.115, 0.138, 0.036, 0.02, 8, false, true);
  }

  // Continuous stepped molded limestone cornice/drip hood capping the entire tripartite panel
  const cornProfYZ: Vec2[] = [
    [hoodTop - 0.01, -0.08],
    [hoodTop - 0.01, 0.11],
    [hoodTop + 0.024, 0.138],
    [hoodTop + 0.045, 0.138],
    [hoodTop + 0.072, 0.195],
    [hoodTop + 0.11, 0.195],
    [hoodTop + 0.142, 0.145],
    [hoodTop + 0.15, -0.08],
  ];
  addExtrudedProfileX(b, -hw - 0.12, hw + 0.12, cornProfYZ, true);

  // Recessed dark arched sash frames inside each of the 3 openings (open glass!)
  const sashZ = -0.155;
  const sW = 0.034;
  for (const bx of bayCenters) {
    const wIn = bayW - 0.02;
    const xL = bx - wIn * 0.5;
    const xR = bx + wIn * 0.5;
    // Vertical sash stiles up to springY
    b.addBox(xL, 0.024, sashZ - 0.018, xL + sW, springY, sashZ + 0.018);
    b.addBox(xR - sW, 0.024, sashZ - 0.018, xR, springY, sashZ + 0.018);
    // Bottom rail, horizontal meeting rail, and impost transom rail at arch spring
    b.addBox(xL, 0.024, sashZ - 0.019, xR, 0.08, sashZ + 0.019);
    b.addBox(xL, springY * 0.54 - 0.019, sashZ - 0.014, xR, springY * 0.54 + 0.019, sashZ + 0.026);
    b.addBox(xL, springY - 0.017, sashZ - 0.015, xR, springY + 0.017, sashZ + 0.023);
    // Continuous semicircular upper sash rim
    const rSash = wIn * 0.5;
    const rimPoly: Vec2[] = [];
    for (let i = 0; i <= 6; i++) {
      const a = Math.PI - (Math.PI * i) / 6;
      rimPoly.push([bx + Math.cos(a) * (rSash - 0.032), springY + Math.sin(a) * (rSash - 0.032)]);
    }
    for (let i = 6; i >= 0; i--) {
      const a = Math.PI - (Math.PI * i) / 6;
      rimPoly.push([bx + Math.cos(a) * rSash, springY + Math.sin(a) * rSash]);
    }
    addExtrudedProfileZ(b, sashZ - 0.016, sashZ + 0.016, rimPoly, true);
    // Single slender vertical center muntin in upper fan & lower pane
    b.addBox(bx - 0.008, 0.075, sashZ - 0.01, bx + 0.008, springY + rSash - 0.028, sashZ + 0.012);
  }

  return b.build();
}

// ============================================================================
// 8. win_corridor_chicago_triple_wide
// ============================================================================

function buildChicagoTripleWideWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 2.55;
  const H = 1.9;
  const hw = W * 0.5;
  const zBack = -0.24;

  // Deep masonry reveal frame
  addDeepRevealFrame(b, W, H, zBack, {
    jambThick: 0.05,
    headThick: 0.048,
    brickMoldW: 0.046,
    brickMoldProj: 0.024,
    partingZ: -0.15,
  });

  // Continuous beveled limestone sill
  addMoldedStoneSill(b, W + 0.18, 0.008, zBack + 0.02, 0.115, {
    thickness: 0.095,
    washDrop: 0.022,
    lugExtraW: 0.045,
    lugHeight: 0.1,
    apronHeight: 0.036,
    apronDepth: 0.054,
    apronInsetX: 0.05,
  });

  // Recessed brick-mold flat lintel header with crisp steel bearing soffit flange
  addSteelAngleLintel(b, W + 0.14, H - 0.005, -0.12, 0.04, 0.07, 0.013);
  const lintelProfYZ: Vec2[] = [
    [H + 0.006, -0.06],
    [H + 0.006, 0.062],
    [H + 0.022, 0.078],
    [H + 0.145, 0.078],
    [H + 0.165, 0.098],
    [H + 0.185, 0.098],
    [H + 0.2, 0.062],
    [H + 0.2, -0.06],
  ];
  addExtrudedProfileX(b, -hw - 0.1, hw + 0.1, lintelProfYZ, true);

  // Subtle recessed brick-mold trim groove along lintel face
  b.addBeveledBox(0, H + 0.085, 0.082, W + 0.06, 0.086, 0.016, 0.005);

  // Classic Chicago proportion: wide fixed center picture pane (~50%) + two narrow side double-hung sashes (~25% each)
  const mulW = 0.125;
  const clearW = W - 0.1;
  const centerW = (clearW - mulW * 2) * 0.51;
  const sideW = (clearW - mulW * 2 - centerW) * 0.5;
  const mulX = centerW * 0.5 + mulW * 0.5;
  const sideCenterX = centerW * 0.5 + mulW + sideW * 0.5;

  // Two crisp architectural vertical box-mullion posts (hiding counterweight pockets)
  for (const s of [-1, 1]) {
    const mx = s * mulX;
    const mProfXZ: Vec2[] = [
      [mx - mulW * 0.5, zBack],
      [mx + mulW * 0.5, zBack],
      [mx + mulW * 0.5, -0.005],
      [mx + mulW * 0.38, 0.015],
      [mx + mulW * 0.38, 0.036],
      [mx + mulW * 0.2, 0.046],
      [mx - mulW * 0.2, 0.046],
      [mx - mulW * 0.38, 0.036],
      [mx - mulW * 0.38, 0.015],
      [mx - mulW * 0.5, -0.005],
    ];
    addExtrudedProfileY(b, 0.016, H - 0.04, mProfXZ, true);
    // Molded plinth base & head stop block
    b.addBeveledBox(mx, 0.064, 0.018, mulW + 0.022, 0.095, 0.075, 0.006);
    b.addBeveledBox(mx, H - 0.082, 0.018, mulW + 0.022, 0.086, 0.075, 0.006);
  }

  // Wide fixed center Chicago picture pane frame (crisp recessed perimeter frame + glazing stop beads, open glass!)
  const picZ = -0.155;
  const pF = 0.046;
  const yB = 0.024;
  const yT = H - 0.048;
  const pH = yT - yB;
  b.addBeveledBox(-centerW * 0.5 + pF * 0.5, (yB + yT) * 0.5, picZ, pF, pH, 0.048, 0.005);
  b.addBeveledBox(centerW * 0.5 - pF * 0.5, (yB + yT) * 0.5, picZ, pF, pH, 0.048, 0.005);
  b.addBeveledBox(0, yB + 0.034, picZ, centerW - pF * 1.6, 0.068, 0.052, 0.005);
  b.addBeveledBox(0, yT - pF * 0.5, picZ, centerW - pF * 1.6, pF, 0.048, 0.005);

  // Subtle upper transom bar across center pane (classic Chicago picture-window transom line)
  const trY = yB + pH * 0.78;
  b.addBeveledBox(0, trY, picZ + 0.008, centerW - pF * 1.4, 0.046, 0.054, 0.005);

  // Fine perimeter glazing bead strips around center picture pane & center transom
  const cL = -centerW * 0.5 + pF;
  const cR = centerW * 0.5 - pF;
  const bead = 0.014;
  const bz = picZ + 0.018;
  b.addBox(cL, yB + 0.068, bz - 0.01, cL + bead, trY - 0.023, bz + 0.01);
  b.addBox(cR - bead, yB + 0.068, bz - 0.01, cR, trY - 0.023, bz + 0.01);
  b.addBox(cL, yB + 0.068, bz - 0.01, cR, yB + 0.068 + bead, bz + 0.01);
  b.addBox(cL, trY - 0.023 - bead, bz - 0.01, cR, trY - 0.023, bz + 0.01);

  b.addBox(cL, trY + 0.023, bz - 0.01, cL + bead, yT - pF, bz + 0.01);
  b.addBox(cR - bead, trY + 0.023, bz - 0.01, cR, yT - pF, bz + 0.01);
  b.addBox(cL, trY + 0.023, bz - 0.01, cR, trY + 0.023 + bead, bz + 0.01);
  b.addBox(cL, yT - pF - bead, bz - 0.01, cR, yT - pF, bz + 0.01);

  // Two narrow flanking operable 1-over-1 double-hung sashes
  for (const s of [-1, 1]) {
    addDoubleHungSashUnit(b, s * sideCenterX, yB, sideW, pH, -0.175, -0.132, {
      stileW: 0.038,
      topRailH: 0.044,
      botRailH: 0.068,
      meetRailH: 0.04,
      sashDepth: 0.036,
      upperCols: 1,
      upperRows: 1,
      lowerCols: 1,
      lowerRows: 1,
      meetingRatio: 0.5,
      includeHardware: true,
      includeGlazingBeads: false,
      compactSash: true,
    });
  }

  return b.build();
}

// ============================================================================
// 9. win_corridor_buff_commercial_grid
// ============================================================================

function buildBuffCommercialGridWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.65;
  const H = 1.95;
  const hw = W * 0.5;
  const zBack = -0.24;
  const sashZ = -0.145;

  // Deep masonry shadow reveal with crisp dark steel perimeter channel
  addDeepRevealFrame(b, W, H, zBack, {
    jambThick: 0.042,
    headThick: 0.04,
    brickMoldW: 0.03,
    brickMoldProj: 0.016,
    partingZ: sashZ - 0.028,
  });

  // Thin beveled limestone sill
  addMoldedStoneSill(b, W + 0.14, 0.008, zBack + 0.02, 0.11, {
    thickness: 0.082,
    washDrop: 0.02,
    lugExtraW: 0.035,
    lugHeight: 0.086,
    apronHeight: 0.028,
    apronDepth: 0.042,
    apronInsetX: 0.05,
  });

  // Crisp recessed steel I-beam header flange lintel!
  const beamW = W + 0.2;
  const bY0 = H - 0.005;
  const iBeamProfYZ: Vec2[] = [
    [bY0, -0.11],
    [bY0, 0.068],
    [bY0 + 0.018, 0.068],
    [bY0 + 0.022, 0.024],
    [bY0 + 0.118, 0.024],
    [bY0 + 0.122, 0.068],
    [bY0 + 0.14, 0.068],
    [bY0 + 0.14, -0.05],
    [bY0 + 0.024, -0.05],
    [bY0 + 0.024, -0.11],
  ];
  addExtrudedProfileX(b, -beamW * 0.5, beamW * 0.5, iBeamProfYZ, true);

  // Subtle web stiffener plates & bolts recessed inside the I-beam channel
  for (const sx of [-hw + 0.06, 0, hw - 0.06]) {
    b.addBeveledBox(sx, bY0 + 0.07, 0.042, 0.024, 0.102, 0.04, 0.003);
  }
  for (let i = 0; i < 6; i++) {
    const bx = -hw + 0.18 + ((W - 0.36) * i) / 5;
    addCylinderZ(b, bx, bY0 + 0.07, 0.022, 0.038, 0.01, 0.008, 6, false, true);
  }

  // Dark steel perimeter sash frame
  const fT = 0.036;
  const xL = -hw + 0.042;
  const xR = hw - 0.042;
  const yB = 0.024;
  const yT = H - 0.04;
  const fW = xR - xL;
  const fH = yT - yB;

  b.addBeveledBox(xL + fT * 0.5, (yB + yT) * 0.5, sashZ, fT, fH, 0.048, 0.004);
  b.addBeveledBox(xR - fT * 0.5, (yB + yT) * 0.5, sashZ, fT, fH, 0.048, 0.004);
  b.addBeveledBox(0, yB + fT * 0.5, sashZ, fW, fT, 0.048, 0.004);
  b.addBeveledBox(0, yT - fT * 0.5, sashZ, fW, fT, 0.048, 0.004);

  // 2×4 dark steel divided lites: 1 bold vertical center steel mullion + 3 horizontal steel T-muntins
  const gL = xL + fT;
  const gR = xR - fT;
  const gB = yB + fT;
  const gT = yT - fT;
  const rowH = (gT - gB) / 4;

  // Center vertical structural steel mullion with stepped fin
  addExtrudedProfileY(
    b,
    gB - 0.01,
    gT + 0.01,
    [
      [-0.026, sashZ - 0.024],
      [0.026, sashZ - 0.024],
      [0.026, sashZ + 0.012],
      [0.012, sashZ + 0.016],
      [0.012, sashZ + 0.034],
      [-0.012, sashZ + 0.034],
      [-0.012, sashZ + 0.016],
      [-0.026, sashZ + 0.012],
    ],
    true
  );

  // 3 horizontal steel T-muntins dividing each column into 4 crisp stacked lites
  for (let r = 1; r <= 3; r++) {
    const my = gB + rowH * r;
    addSteelTBarH(b, gL, gR, my, sashZ, 0.03, 0.012, 0.042);
  }

  // Proud operable steel vent frame in the middle 2 rows (rows 1..2) on both halves
  const vY0 = gB + rowH * 1;
  const vY1 = gB + rowH * 3;
  const vZ = sashZ + 0.022;
  const vF = 0.022;
  for (const s of [-1, 1]) {
    const vx0 = s < 0 ? gL + 0.006 : 0.028;
    const vx1 = s < 0 ? -0.028 : gR - 0.006;
    const vcx = (vx0 + vx1) * 0.5;
    b.addBeveledBox(vx0 + vF * 0.5, (vY0 + vY1) * 0.5, vZ, vF, vY1 - vY0, 0.028, 0.003);
    b.addBeveledBox(vx1 - vF * 0.5, (vY0 + vY1) * 0.5, vZ, vF, vY1 - vY0, 0.028, 0.003);
    b.addBeveledBox(vcx, vY0 + vF * 0.5, vZ, vx1 - vx0, vF, 0.028, 0.003);
    b.addBeveledBox(vcx, vY1 - vF * 0.5, vZ, vx1 - vx0, vF, 0.028, 0.003);
    // Mid horizontal vent muntin
    addSteelTBarH(b, vx0 + vF, vx1 - vF, (vY0 + vY1) * 0.5, vZ, 0.02, 0.01, 0.026);
    // Small bottom cam handle
    b.addBeveledBox(vcx, vY0 + 0.016, vZ + 0.018, 0.048, 0.02, 0.018, 0.003);
  }

  return b.build();
}

// ============================================================================
// 10. win_corridor_stepped_block_sash
// ============================================================================

function buildSteppedBlockSashWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.32;
  const H = 1.92;
  const hw = W * 0.5;
  const zBack = -0.24;

  // Clean restrained deep brick reveal with crisp minimal brick-mold trim
  addDeepRevealFrame(b, W, H, zBack, {
    jambThick: 0.05,
    headThick: 0.048,
    brickMoldW: 0.042,
    brickMoldProj: 0.02,
    partingZ: -0.15,
  });

  // Subtle stone lug-sill extending cleanly past jambs with crisp wash & flat end seats
  addMoldedStoneSill(b, W + 0.14, 0.008, zBack + 0.02, 0.11, {
    thickness: 0.095,
    washDrop: 0.022,
    lugExtraW: 0.065,
    lugHeight: 0.098,
    apronHeight: 0.026,
    apronDepth: 0.042,
    apronInsetX: 0.06,
  });

  // Clean flat stone lintel beam (zero heavy ornament — crisp 1920s masonry block proportions)
  const lintelW = W + 0.24;
  const lY0 = H - 0.004;
  const lintelProfYZ: Vec2[] = [
    [lY0, -0.12],
    [lY0, 0.072],
    [lY0 + 0.012, 0.084],
    [lY0 + 0.172, 0.084],
    [lY0 + 0.194, 0.066],
    [lY0 + 0.196, -0.06],
    [lY0 + 0.03, -0.06],
    [lY0 + 0.03, -0.12],
  ];
  addExtrudedProfileX(b, -lintelW * 0.5, lintelW * 0.5, lintelProfYZ, true);

  // Subtle recessed architectural scoring lines near top & bottom of flat lintel (clean 1920s detail)
  b.addBeveledBox(0, lY0 + 0.094, 0.088, W + 0.14, 0.112, 0.012, 0.004);
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (lintelW * 0.5 - 0.04), lY0 + 0.094, 0.074, 0.075, 0.168, 0.028, 0.006);
  }
  // Recessed steel bearing soffit strip under lintel
  b.addBox(-hw - 0.04, lY0 - 0.006, -0.1, hw + 0.04, lY0 + 0.004, 0.035);

  // Restrained recessed 1-over-1 double-hung dark umber sash
  addDoubleHungSashUnit(b, 0, 0.026, W - 0.1, H - 0.074, -0.175, -0.132, {
    stileW: 0.046,
    topRailH: 0.052,
    botRailH: 0.074,
    meetRailH: 0.044,
    sashDepth: 0.038,
    upperCols: 1,
    upperRows: 1,
    lowerCols: 1,
    lowerRows: 1,
    meetingRatio: 0.51,
    includeHardware: true,
    includeGlazingBeads: true,
  });

  // Exterior blind stop & sash weight pocket reveal beads
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (hw - 0.046), H * 0.5, -0.06, 0.02, H - 0.065, 0.032, 0.004);
  }

  return b.build();
}

// ============================================================================
// 11. win_corridor_alley_steel_hopper
// ============================================================================

function buildAlleySteelHopperWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.2;
  const H = 1.7;
  const hw = W * 0.5;
  const zBack = -0.22;
  const sashZ = -0.135;

  // Utilitarian masonry reveal jambs (minimal trim)
  addDeepRevealFrame(b, W, H, zBack, {
    jambThick: 0.036,
    headThick: 0.036,
    brickMoldW: 0.018,
    brickMoldProj: 0.01,
    partingZ: sashZ - 0.024,
  });

  // Simple poured concrete beveled sill
  addMoldedStoneSill(b, W + 0.08, 0.006, zBack + 0.02, 0.075, {
    thickness: 0.074,
    washDrop: 0.018,
  });

  // Flush utilitarian steel angle lintel at head
  addSteelAngleLintel(b, W + 0.12, H - 0.004, -0.11, 0.028, 0.072, 0.012);

  // Perimeter rolled-steel frame
  const fT = 0.032;
  const xL = -hw + 0.036;
  const xR = hw - 0.036;
  const yB = 0.022;
  const yT = H - 0.036;
  const fW = xR - xL;
  const fH = yT - yB;

  b.addBeveledBox(xL + fT * 0.5, (yB + yT) * 0.5, sashZ, fT, fH, 0.042, 0.004);
  b.addBeveledBox(xR - fT * 0.5, (yB + yT) * 0.5, sashZ, fT, fH, 0.042, 0.004);
  b.addBeveledBox(0, yB + fT * 0.5, sashZ, fW, fT, 0.042, 0.004);
  b.addBeveledBox(0, yT - fT * 0.5, sashZ, fW, fT, 0.042, 0.004);

  // Fixed industrial steel multi-pane grid: 3 columns × 4 rows (rows 0, 3 fixed; rows 1..2 hopper vent)
  const cols = 3;
  const rows = 4;
  const gL = xL + fT;
  const gR = xR - fT;
  const gB = yB + fT;
  const gT = yT - fT;
  const colW = (gR - gL) / cols;
  const rowH = (gT - gB) / rows;
  const hopY0 = gB + rowH * 0.5; // Hopper starts near lower half (bottom-middle 2 rows)
  const hopY1 = gB + rowH * 2.5;

  // Fixed horizontal steel transom bars framing the hopper opening
  addSteelTBarH(b, gL, gR, hopY0, sashZ, 0.028, 0.012, 0.04);
  addSteelTBarH(b, gL, gR, hopY1, sashZ, 0.028, 0.012, 0.04);
  addSteelTBarH(b, gL, gR, gB + rowH * 3.25, sashZ, 0.024, 0.01, 0.034);

  // Vertical fixed T-muntins above & below hopper zone
  for (let c = 1; c < cols; c++) {
    const mx = gL + colW * c;
    addSteelTBarV(b, mx, gB, hopY0, sashZ, 0.024, 0.01, 0.034);
    addSteelTBarV(b, mx, hopY1, gT, sashZ, 0.024, 0.01, 0.034);
  }

  // Tilted operable hopper vent frame pivoted at bottom rail (`hopY0`) tilting outward/inward by 13°!
  const tiltRad = 0.22; // ~12.6 deg tilted hopper awning projection into +Z for crisp shadow catch
  const hX0 = gL + 0.008;
  const hX1 = gR - 0.008;
  const hBar = 0.024;
  const pivY = hopY0 + 0.012;
  const pivZ = sashZ + 0.012;

  // Tilted outer perimeter bars of hopper sash (left, right, bottom, top)
  addTiltedBoxX(b, hX0, hX0 + hBar, hopY0 + 0.01, hopY1 - 0.01, pivZ - 0.014, pivZ + 0.018, pivY, pivZ, tiltRad);
  addTiltedBoxX(b, hX1 - hBar, hX1, hopY0 + 0.01, hopY1 - 0.01, pivZ - 0.014, pivZ + 0.018, pivY, pivZ, tiltRad);
  addTiltedBoxX(b, hX0, hX1, hopY0 + 0.01, hopY0 + 0.01 + hBar, pivZ - 0.014, pivZ + 0.018, pivY, pivZ, tiltRad);
  addTiltedBoxX(b, hX0, hX1, hopY1 - 0.01 - hBar, hopY1 - 0.01, pivZ - 0.014, pivZ + 0.018, pivY, pivZ, tiltRad);

  // Tilted muntins inside the hopper vent (3 cols × 2 rows)
  const hMidY = (hopY0 + hopY1) * 0.5;
  addTiltedBoxX(b, hX0 + hBar, hX1 - hBar, hMidY - 0.009, hMidY + 0.009, pivZ - 0.012, pivZ + 0.014, pivY, pivZ, tiltRad);
  for (let c = 1; c < cols; c++) {
    const mx = gL + colW * c;
    addTiltedBoxX(b, mx - 0.009, mx + 0.009, hopY0 + 0.01 + hBar, hopY1 - 0.01 - hBar, pivZ - 0.012, pivZ + 0.014, pivY, pivZ, tiltRad);
  }

  // Triangulated sheet-steel hopper side draft cheeks / stay brackets (left & right)
  const hopH = hopY1 - hopY0 - 0.02;
  const topOutZ = pivZ + hopH * Math.sin(tiltRad);
  const topOutY = pivY + hopH * Math.cos(tiltRad);
  for (const s of [-1, 1]) {
    const cx0 = s < 0 ? hX0 - 0.006 : hX1 - 0.004;
    const cx1 = s < 0 ? hX0 + 0.004 : hX1 + 0.006;
    // Extruded triangular draft guard along X
    addExtrudedProfileX(
      b,
      cx0,
      cx1,
      [
        [pivY, pivZ],
        [hopY1 - 0.01, pivZ],
        [topOutY, topOutZ],
      ],
      true
    );
    // Bottom pivot hinge barrel
    b.addBeveledBox(s < 0 ? hX0 + 0.014 : hX1 - 0.014, pivY, pivZ + 0.012, 0.028, 0.026, 0.024, 0.003);
  }

  // Top spring-catch latch + ring pull at top center of hopper
  b.addBeveledBox(0, topOutY - 0.014, topOutZ + 0.016, 0.044, 0.032, 0.024, 0.004);
  addCylinderZ(b, 0, topOutY - 0.044, topOutZ + 0.016, topOutZ + 0.028, 0.018, 0.018, 8, true, true);

  return b.build();
}

// ============================================================================
// 12. win_corridor_transom_display_upper
// ============================================================================

function buildTransomDisplayUpperWindow(): RawMeshData {
  const b = new MeshBuilder();
  const W = 1.85;
  const H = 2.1;
  const hw = W * 0.5;
  const zBack = -0.24;

  // Deep masonry reveal frame with crisp showroom outer casing
  addDeepRevealFrame(b, W, H, zBack, {
    jambThick: 0.048,
    headThick: 0.046,
    brickMoldW: 0.046,
    brickMoldProj: 0.026,
    partingZ: -0.145,
  });

  // Slim projecting commercial sill with sloped wash, drip kerf, and molded apron
  addMoldedStoneSill(b, W + 0.16, 0.008, zBack + 0.02, 0.115, {
    thickness: 0.095,
    washDrop: 0.022,
    lugExtraW: 0.04,
    lugHeight: 0.1,
    apronHeight: 0.042,
    apronDepth: 0.06,
    apronInsetX: 0.05,
  });

  // Crisp flat commercial header lintel with subtle cornice drip lip
  const lintelW = W + 0.2;
  const lY0 = H - 0.004;
  const lintelProfYZ: Vec2[] = [
    [lY0, -0.1],
    [lY0, 0.07],
    [lY0 + 0.018, 0.088],
    [lY0 + 0.128, 0.088],
    [lY0 + 0.155, 0.128],
    [lY0 + 0.184, 0.128],
    [lY0 + 0.2, 0.082],
    [lY0 + 0.2, -0.06],
    [lY0 + 0.032, -0.06],
    [lY0 + 0.032, -0.1],
  ];
  addExtrudedProfileX(b, -lintelW * 0.5, lintelW * 0.5, lintelProfYZ, true);

  // Recessed interior perimeter showroom subframe
  const frameZ = -0.14;
  const fT = 0.042;
  const xL = -hw + 0.048;
  const xR = hw - 0.048;
  const yB = 0.024;
  const yT = H - 0.046;
  const fW = xR - xL;

  b.addBeveledBox(xL + fT * 0.5, (yB + yT) * 0.5, frameZ, fT, yT - yB, 0.062, 0.005);
  b.addBeveledBox(xR - fT * 0.5, (yB + yT) * 0.5, frameZ, fT, yT - yB, 0.062, 0.005);
  b.addBeveledBox(0, yB + 0.032, frameZ, fW, 0.064, 0.066, 0.005);
  b.addBeveledBox(0, yT - fT * 0.5, frameZ, fW, fT, 0.062, 0.005);

  // Bold molded transom rail separating tall undivided display panes below from 6-pane transom above!
  const trY0 = 1.44;
  const trY1 = 1.565;
  const trProfYZ: Vec2[] = [
    [trY0, zBack + 0.02],
    [trY0, 0.018],
    [trY0 + 0.024, 0.038],
    [trY0 + 0.056, 0.032],
    [trY0 + 0.082, 0.064],
    [trY1 - 0.018, 0.064],
    [trY1, 0.034],
    [trY1, zBack + 0.02],
  ];
  addExtrudedProfileX(b, -hw + 0.038, hw - 0.038, trProfYZ, true);

  // Decorative transom rail end console stops at both jambs
  for (const s of [-1, 1]) {
    b.addBeveledBox(s * (hw - 0.068), (trY0 + trY1) * 0.5, 0.042, 0.058, trY1 - trY0 + 0.018, 0.072, 0.006);
  }

  // Lower zone: sleek vertical center showroom mullion dividing two tall undivided display panes
  const mulProfXZ: Vec2[] = [
    [-0.038, frameZ - 0.042],
    [0.038, frameZ - 0.042],
    [0.038, frameZ + 0.024],
    [0.024, frameZ + 0.042],
    [0.012, frameZ + 0.058],
    [-0.012, frameZ + 0.058],
    [-0.024, frameZ + 0.042],
    [-0.038, frameZ + 0.024],
  ];
  addExtrudedProfileY(b, yB + 0.04, trY0 + 0.01, mulProfXZ, true);
  // Subtle base plinth & capital collar on showroom center mullion
  b.addBeveledBox(0, yB + 0.09, frameZ + 0.014, 0.094, 0.088, 0.095, 0.006);
  b.addBeveledBox(0, trY0 - 0.032, frameZ + 0.014, 0.094, 0.066, 0.095, 0.006);

  // Fine inner glazing stops around the two tall undivided display panes
  const ly0 = yB + 0.064;
  const ly1 = trY0;
  const bead = 0.014;
  const bz = frameZ + 0.02;
  for (const s of [-1, 1]) {
    const px0 = s < 0 ? xL + fT : 0.038;
    const px1 = s < 0 ? -0.038 : xR - fT;
    const pcx = (px0 + px1) * 0.5;
    const pw = px1 - px0;
    b.addBeveledBox(px0 + bead * 0.5, (ly0 + ly1) * 0.5, bz, bead, ly1 - ly0, 0.022, 0.003);
    b.addBeveledBox(px1 - bead * 0.5, (ly0 + ly1) * 0.5, bz, bead, ly1 - ly0, 0.022, 0.003);
    b.addBeveledBox(pcx, ly0 + bead * 0.5, bz, pw, bead, 0.022, 0.003);
    b.addBeveledBox(pcx, ly1 - bead * 0.5, bz, pw, bead, 0.022, 0.003);
  }

  // Upper zone: 6-pane clerestory transom band!
  const uY0 = trY1;
  const uY1 = yT - fT;
  const uH = uY1 - uY0;
  const tSashR = 0.028;
  const tL = xL + fT;
  const tR = xR - fT;
  const tW = tR - tL;

  // Transom sash perimeter frame
  b.addBeveledBox(tL + tSashR * 0.5, (uY0 + uY1) * 0.5, frameZ, tSashR, uH, 0.042, 0.004);
  b.addBeveledBox(tR - tSashR * 0.5, (uY0 + uY1) * 0.5, frameZ, tSashR, uH, 0.042, 0.004);
  b.addBeveledBox(0, uY0 + tSashR * 0.5, frameZ, tW, tSashR, 0.042, 0.004);
  b.addBeveledBox(0, uY1 - tSashR * 0.5, frameZ, tW, tSashR, 0.042, 0.004);

  // 5 profiled vertical transom muntins creating 6 crisp clerestory lites
  const inL = tL + tSashR;
  const inR = tR - tSashR;
  const paneW = (inR - inL) / 6;
  for (let i = 1; i < 6; i++) {
    const mx = inL + paneW * i;
    b.addBeveledBox(mx, (uY0 + uY1) * 0.5, frameZ, 0.02, uH - tSashR * 1.6, 0.032, 0.004);
  }
  // Fine horizontal glazing stop fillets across top & bottom of 6-pane transom band
  b.addBox(inL, uY0 + tSashR, frameZ + 0.008, inR, uY0 + tSashR + 0.011, frameZ + 0.024);
  b.addBox(inL, uY1 - tSashR - 0.011, frameZ + 0.008, inR, uY1 - tSashR, frameZ + 0.024);

  return b.build();
}

// ============================================================================
// Exported Catalog Entries (12 Assets)
// ============================================================================

export const HIST_CORRIDOR_WINDOWS: ProceduralCatalogEntry[] = [
  {
    manifest: {
      id: 'win_corridor_taxpayer_plain',
      name: 'Main Street Taxpayer 1-over-1 Brick Reveal Window',
      category: 'window',
      tags: ['historical', 'vernacular', 'taxpayer', 'brick', 'minimal_trim', 'double_hung'],
      eraRange: [1895, 1930],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_taxpayer_plain',
        params: {},
      },
      bounds: { width: 1.15, height: 1.75, depth: 0.34 },
      embedDepth: 0.24,
      protrusionDepth: 0.1,
      cutout: { width: 1.04, height: 1.66, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.22, 0.21, 0.2],
      roughness: 0.68,
      metalness: 0.04,
    },
    generate: () => buildTaxpayerPlainWindow(),
  },
  {
    manifest: {
      id: 'win_corridor_slender_victorian',
      name: 'Tall Slender Victorian Rowhouse 2-over-2 Window',
      category: 'window',
      tags: ['historical', 'vernacular', 'victorian', 'tall_slender', 'minimal_trim', 'double_hung'],
      eraRange: [1885, 1920],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_slender_victorian',
        params: {},
      },
      bounds: { width: 0.9, height: 2.15, depth: 0.36 },
      embedDepth: 0.24,
      protrusionDepth: 0.12,
      cutout: { width: 0.8, height: 2.06, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.25, 0.22, 0.19],
      roughness: 0.66,
      metalness: 0.05,
    },
    generate: () => buildSlenderVictorianWindow(),
  },
  {
    manifest: {
      id: 'win_corridor_slender_segmental',
      name: 'Tall Slender Segmental-Arch Keystone Rowhouse Window',
      category: 'window',
      tags: ['historical', 'vernacular', 'victorian', 'tall_slender', 'arched', 'double_hung'],
      eraRange: [1885, 1925],
      buildingTypes: ['residential', 'mixed_use', 'commercial'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_slender_segmental',
        params: {},
      },
      bounds: { width: 0.92, height: 2.15, depth: 0.38 },
      embedDepth: 0.24,
      protrusionDepth: 0.14,
      cutout: { width: 0.82, height: 2.02, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.23, 0.2, 0.18],
      roughness: 0.68,
      metalness: 0.04,
    },
    generate: () => buildSlenderSegmentalWindow(),
  },
  {
    manifest: {
      id: 'win_corridor_loft_steel_6x6',
      name: 'Early-1900s Industrial Loft 3x5 Steel Sash Vent Window',
      category: 'window',
      tags: ['historical', 'loft', 'industrial_sash', 'steel', 'pier_spandrel', 'commercial'],
      eraRange: [1900, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_loft_steel_6x6',
        params: {},
      },
      bounds: { width: 1.45, height: 2.35, depth: 0.34 },
      embedDepth: 0.24,
      protrusionDepth: 0.1,
      cutout: { width: 1.35, height: 2.26, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.16, 0.17, 0.18],
      roughness: 0.42,
      metalness: 0.72,
    },
    generate: () => buildLoftSteel6x6Window(),
  },
  {
    manifest: {
      id: 'win_corridor_loft_tall_dark',
      name: 'Tall 1910s Brick Loft Dark Steel Mullion & Transom Window',
      category: 'window',
      tags: ['historical', 'loft', 'industrial_sash', 'pier_spandrel', 'commercial', 'minimal_trim'],
      eraRange: [1905, 1935],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_loft_tall_dark',
        params: {},
      },
      bounds: { width: 1.35, height: 2.45, depth: 0.36 },
      embedDepth: 0.24,
      protrusionDepth: 0.12,
      cutout: { width: 1.24, height: 2.36, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.17, 0.18, 0.19],
      roughness: 0.4,
      metalness: 0.68,
    },
    generate: () => buildLoftTallDarkWindow(),
  },
  {
    manifest: {
      id: 'win_corridor_chicago_paired',
      name: '1920s Paired Commercial Mullion & Riveted-Lintel Window',
      category: 'window',
      tags: ['historical', 'chicago_school', 'grouped_paired', 'commercial', 'buff_brick', 'industrial_sash'],
      eraRange: [1905, 1932],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_chicago_paired',
        params: {},
      },
      bounds: { width: 2.1, height: 1.95, depth: 0.38 },
      embedDepth: 0.24,
      protrusionDepth: 0.14,
      cutout: { width: 1.98, height: 1.86, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.19, 0.22, 0.21],
      roughness: 0.56,
      metalness: 0.25,
    },
    generate: () => buildChicagoPairedWindow(),
  },
  {
    manifest: {
      id: 'win_corridor_tripartite_arched_hood',
      name: 'Carved Limestone Tripartite Arched Hood Window',
      category: 'window',
      tags: ['historical', 'vernacular', 'tripartite', 'arched', 'stone', 'infill'],
      eraRange: [1890, 1928],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_tripartite_arched_hood',
        params: {},
      },
      bounds: { width: 2.45, height: 2.05, depth: 0.44 },
      embedDepth: 0.24,
      protrusionDepth: 0.2,
      cutout: { width: 2.18, height: 1.9, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.82, 0.79, 0.73],
      roughness: 0.76,
      metalness: 0.0,
    },
    generate: () => buildTripartiteArchedHoodWindow(),
  },
  {
    manifest: {
      id: 'win_corridor_chicago_triple_wide',
      name: '1920s Chicago-School Tripartite Picture & Double-Hung Window',
      category: 'window',
      tags: ['historical', 'chicago_school', 'grouped_tripartite', 'commercial', 'buff_brick'],
      eraRange: [1898, 1932],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_chicago_triple_wide',
        params: {},
      },
      bounds: { width: 2.55, height: 1.9, depth: 0.36 },
      embedDepth: 0.24,
      protrusionDepth: 0.12,
      cutout: { width: 2.42, height: 1.82, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.22, 0.2, 0.19],
      roughness: 0.58,
      metalness: 0.18,
    },
    generate: () => buildChicagoTripleWideWindow(),
  },
  {
    manifest: {
      id: 'win_corridor_buff_commercial_grid',
      name: '1920s Buff-Brick Commercial 2x4 Steel Grid & I-Beam Header Window',
      category: 'window',
      tags: ['historical', 'buff_brick', 'commercial', 'industrial_sash', 'minimal_trim'],
      eraRange: [1910, 1935],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_buff_commercial_grid',
        params: {},
      },
      bounds: { width: 1.65, height: 1.95, depth: 0.36 },
      embedDepth: 0.24,
      protrusionDepth: 0.12,
      cutout: { width: 1.54, height: 1.86, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.18, 0.19, 0.2],
      roughness: 0.48,
      metalness: 0.58,
    },
    generate: () => buildBuffCommercialGridWindow(),
  },
  {
    manifest: {
      id: 'win_corridor_stepped_block_sash',
      name: '1920s Brick Commercial Block Restrained 1-over-1 Sash Window',
      category: 'window',
      tags: ['historical', 'brick', 'commercial', 'stepped_parapet', 'double_hung', 'minimal_trim'],
      eraRange: [1905, 1932],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_stepped_block_sash',
        params: {},
      },
      bounds: { width: 1.32, height: 1.92, depth: 0.36 },
      embedDepth: 0.24,
      protrusionDepth: 0.12,
      cutout: { width: 1.2, height: 1.84, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.26, 0.23, 0.2],
      roughness: 0.66,
      metalness: 0.06,
    },
    generate: () => buildSteppedBlockSashWindow(),
  },
  {
    manifest: {
      id: 'win_corridor_alley_steel_hopper',
      name: 'Utilitarian Alley Steel Multi-Pane Tilted Hopper Window',
      category: 'window',
      tags: ['historical', 'industrial_sash', 'alley', 'retrofitted', 'service'],
      eraRange: [1900, 1940],
      buildingTypes: ['commercial', 'mixed_use', 'residential'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_alley_steel_hopper',
        params: {},
      },
      bounds: { width: 1.2, height: 1.7, depth: 0.3 },
      embedDepth: 0.22,
      protrusionDepth: 0.08,
      cutout: { width: 1.1, height: 1.62, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.24, 0.25, 0.26],
      roughness: 0.52,
      metalness: 0.62,
    },
    generate: () => buildAlleySteelHopperWindow(),
  },
  {
    manifest: {
      id: 'win_corridor_transom_display_upper',
      name: 'Second-Floor Commercial Showroom & 6-Pane Transom Window',
      category: 'window',
      tags: ['historical', 'commercial', 'chicago_school', 'grouped_paired', 'minimal_trim'],
      eraRange: [1900, 1932],
      buildingTypes: ['commercial', 'mixed_use'],
      source: {
        type: 'procedural',
        generatorId: 'win_corridor_transom_display_upper',
        params: {},
      },
      bounds: { width: 1.85, height: 2.1, depth: 0.38 },
      embedDepth: 0.24,
      protrusionDepth: 0.14,
      cutout: { width: 1.72, height: 2.02, offsetY: 0.03 },
      sockets: [],
      defaultColor: [0.21, 0.2, 0.19],
      roughness: 0.54,
      metalness: 0.14,
    },
    generate: () => buildTransomDisplayUpperWindow(),
  },
];
