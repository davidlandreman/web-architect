import type { EdgeExposure, FootprintPolygon, Vec2 } from '../schema/index.js';

/**
 * Coordinate convention (Three.js right-handed Y-up):
 * - Ground plane is (X, Z) with +Y up.
 * - Viewed from +Y looking down (-Y), an OUTER polygon is wound so `signedAreaXZ(ring) < 0`.
 *   Under this winding:
 *   - Edge tangent T = normalize(p1 - p0)
 *   - Outward normal N_out = T x +Y = (-Tz, Tx)
 *   - Inward normal  N_in  = (Tz, -Tx)
 *   - Top-cap triangulation (p0, p1, p2) produces +Y upward normals!
 * - Interior HOLES have opposite winding (`signedAreaXZ(hole) > 0`).
 */

export function signedAreaXZ(ring: readonly Vec2[]): number {
  let sum = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % n];
    sum += x0 * z1 - x1 * z0;
  }
  return sum * 0.5;
}

export function polygonArea(ring: readonly Vec2[]): number {
  return Math.abs(signedAreaXZ(ring));
}

export function ensureOuterWinding(
  outer: readonly Vec2[],
  exposures?: readonly EdgeExposure[]
): { outer: Vec2[]; exposures: EdgeExposure[] } {
  const pts = cleanRing(outer);
  const exp: EdgeExposure[] =
    exposures && exposures.length === pts.length
      ? [...exposures]
      : pts.map(() => 'street_primary');

  if (signedAreaXZ(pts) > 0) {
    // Reverse vertices and align edge exposures so edge i (pts[i] -> pts[i+1]) preserves its label
    const n = pts.length;
    const revPts: Vec2[] = [];
    const revExp: EdgeExposure[] = [];
    for (let i = 0; i < n; i++) {
      revPts.push(pts[(n - 1 - i) % n]);
      // Edge from revPts[i] (old n-1-i) to revPts[i+1] (old n-2-i) corresponds to old edge (n-2-i)
      revExp.push(exp[(n - 2 - i + n) % n]);
    }
    return { outer: revPts, exposures: revExp };
  }
  return { outer: pts, exposures: exp };
}

export function ensureHoleWinding(hole: readonly Vec2[]): Vec2[] {
  const pts = cleanRing(hole);
  if (signedAreaXZ(pts) < 0) {
    return [...pts].reverse();
  }
  return pts;
}

/** Remove consecutive near-duplicate vertices and collinear zero-angle spikes. */
export function cleanRing(ring: readonly Vec2[], eps = 1e-5): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const prev = out.length > 0 ? out[out.length - 1] : null;
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > eps) {
      out.push([p[0], p[1]]);
    }
  }
  while (
    out.length > 2 &&
    Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= eps
  ) {
    out.pop();
  }
  return out;
}

export function edgeLength2D(a: Vec2, b: Vec2): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** Outward unit normal for an edge (a -> b) of a canonical outer polygon (signedAreaXZ < 0). */
export function edgeOutwardNormalXZ(a: Vec2, b: Vec2): Vec2 {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  return [-dz / len, dx / len];
}

/** Inward unit normal for an edge (a -> b) of a canonical outer polygon. */
export function edgeInwardNormalXZ(a: Vec2, b: Vec2): Vec2 {
  const [nx, nz] = edgeOutwardNormalXZ(a, b);
  return [-nx, -nz];
}

export function polygonBounds2D(ring: readonly Vec2[]): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
  cx: number;
  cz: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    width: maxX - minX,
    depth: maxZ - minZ,
    cx: (minX + maxX) * 0.5,
    cz: (minZ + maxZ) * 0.5,
  };
}

export function polygonCentroid2D(ring: readonly Vec2[]): Vec2 {
  const n = ring.length;
  let area2 = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % n];
    const cross = x0 * z1 - x1 * z0;
    area2 += cross;
    cx += (x0 + x1) * cross;
    cz += (z0 + z1) * cross;
  }
  if (Math.abs(area2) < 1e-8) {
    const b = polygonBounds2D(ring);
    return [b.cx, b.cz];
  }
  return [cx / (3 * area2), cz / (3 * area2)];
}

export function pointInRing2D(pt: Vec2, ring: readonly Vec2[]): boolean {
  const [px, pz] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    const intersect =
      zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInPolygonWithHoles(
  pt: Vec2,
  outer: readonly Vec2[],
  holes: readonly (readonly Vec2[])[] = []
): boolean {
  if (!pointInRing2D(pt, outer)) return false;
  for (const h of holes) {
    if (pointInRing2D(pt, h)) return false;
  }
  return true;
}

/**
 * Intersect two infinite 2D lines defined by point + direction.
 * Returns null if nearly parallel.
 */
export function intersectLines2D(
  p1: Vec2,
  d1: Vec2,
  p2: Vec2,
  d2: Vec2
): Vec2 | null {
  const denom = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(denom) < 1e-7) return null;
  const dx = p2[0] - p1[0];
  const dz = p2[1] - p1[1];
  const t = (dx * d2[1] - dz * d2[0]) / denom;
  return [p1[0] + d1[0] * t, p1[1] + d1[1] * t];
}

/**
 * Offset a canonical outer polygon (signedAreaXZ < 0) by per-edge signed distances.
 * Positive distance = INSET (shrink inward); negative distance = OUTSET (expand outward).
 * Automatically clamps extreme miter spikes and collapses vanishing edges cleanly.
 */
export function offsetPolygonXZ(
  ring: readonly Vec2[],
  distances: number | readonly number[],
  miterLimit = 3.5
): Vec2[] | null {
  const n = ring.length;
  if (n < 3) return null;

  const distAt = (i: number): number =>
    typeof distances === 'number' ? distances : distances[i % distances.length];

  // Build shifted edge lines
  const lines: Array<{ p: Vec2; d: Vec2; nIn: Vec2; dist: number }> = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return null;
    const d: Vec2 = [dx / len, dz / len];
    const nIn = edgeInwardNormalXZ(a, b);
    const dist = distAt(i);
    lines.push({
      p: [a[0] + nIn[0] * dist, a[1] + nIn[1] * dist],
      d,
      nIn,
      dist,
    });
  }

  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = lines[(i - 1 + n) % n];
    const curr = lines[i];
    const orig = ring[i];
    const inter = intersectLines2D(prev.p, prev.d, curr.p, curr.d);

    if (!inter) {
      // Parallel/collinear edges
      const avgDist = (prev.dist + curr.dist) * 0.5;
      out.push([orig[0] + curr.nIn[0] * avgDist, orig[1] + curr.nIn[1] * avgDist]);
    } else {
      const shiftX = inter[0] - orig[0];
      const shiftZ = inter[1] - orig[1];
      const shiftLen = Math.hypot(shiftX, shiftZ);
      const maxShift = Math.max(Math.abs(prev.dist), Math.abs(curr.dist), 0.01) * miterLimit;
      if (shiftLen > maxShift) {
        const s = maxShift / shiftLen;
        out.push([orig[0] + shiftX * s, orig[1] + shiftZ * s]);
      } else {
        out.push(inter);
      }
    }
  }

  // Validate non-inverted winding and minimum area
  const origArea = signedAreaXZ(ring);
  const newArea = signedAreaXZ(out);
  if (Math.sign(newArea) !== Math.sign(origArea) || Math.abs(newArea) < 0.25) {
    return null;
  }

  // Reject self-intersecting offsets (e.g. inset exceeded narrow wing thickness)
  if (hasSelfIntersection(out)) {
    return null;
  }

  return out;
}

function segmentsIntersectProper(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const cross = (u: Vec2, v: Vec2, w: Vec2) =>
    (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
    ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

export function hasSelfIntersection(ring: readonly Vec2[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = ring[j];
      const d = ring[(j + 1) % n];
      if (segmentsIntersectProper(a, b, c, d)) return true;
    }
  }
  return false;
}

/**
 * Determine if vertex `i` in a canonical outer polygon (signedAreaXZ < 0) is convex (< 180 deg interior)
 * or reflex (> 180 deg interior, i.e. an inside L/U corner).
 */
export function isConvexVertexXZ(ring: readonly Vec2[], i: number): boolean {
  const n = ring.length;
  const prev = ring[(i - 1 + n) % n];
  const curr = ring[i];
  const next = ring[(i + 1) % n];
  // For signedAreaXZ < 0, convex turn has cross((curr - prev), (next - curr)) < 0
  const cross =
    (curr[0] - prev[0]) * (next[1] - curr[1]) - (curr[1] - prev[1]) * (next[0] - curr[0]);
  return cross < -1e-6;
}

/**
 * Detect whether edge `eIdx` is a short angled chamfered corner face (e.g. 45° chamfer on a corner lot),
 * where both adjacent corner turns are obtuse (~45° deviation rather than 90°).
 */
export function isChamferCornerEdgeXZ(ring: readonly Vec2[], eIdx: number): boolean {
  const n = ring.length;
  if (n < 5) return false;
  const prev = ring[(eIdx - 1 + n) % n];
  const a = ring[eIdx];
  const b = ring[(eIdx + 1) % n];
  const next = ring[(eIdx + 2) % n];

  const lenCurr = edgeLength2D(a, b);
  if (lenCurr < 0.5 || lenCurr > 8.5) return false;

  const lenPrev = edgeLength2D(prev, a) || 1;
  const lenNext = edgeLength2D(b, next) || 1;
  const dPrevX = (a[0] - prev[0]) / lenPrev;
  const dPrevZ = (a[1] - prev[1]) / lenPrev;
  const dCurrX = (b[0] - a[0]) / lenCurr;
  const dCurrZ = (b[1] - a[1]) / lenCurr;
  const dNextX = (next[0] - b[0]) / lenNext;
  const dNextZ = (next[1] - b[1]) / lenNext;

  const dotPrev = dPrevX * dCurrX + dPrevZ * dCurrZ;
  const dotNext = dCurrX * dNextX + dCurrZ * dNextZ;
  return dotPrev > 0.35 && dotPrev < 0.96 && dotNext > 0.35 && dotNext < 0.96;
}

/**
 * Triangulate a simple 2D polygon in XZ (with optional holes) using bridge-stitching + ear clipping.
 * Returns flat vertex array `vertices` (Vec2[]) and triangle indices `indices` (number[], multiple of 3)
 * wound so every triangle has +Y upward normal (`cross2D < 0`).
 */
export function triangulatePolygonXZ(
  outerInput: readonly Vec2[],
  holesInput: readonly (readonly Vec2[])[] = []
): { vertices: Vec2[]; indices: number[] } {
  const outer = ensureOuterWinding(outerInput).outer;
  const holes = holesInput
    .map((h) => ensureHoleWinding(h))
    .filter((h) => h.length >= 3 && polygonArea(h) > 1e-5);

  // Stitch holes into a single simple ring using rightmost-vertex bridges
  let merged: Vec2[] = [...outer];
  const sortedHoles = [...holes].sort((a, b) => {
    const maxA = Math.max(...a.map((p) => p[0]));
    const maxB = Math.max(...b.map((p) => p[0]));
    return maxB - maxA;
  });

  for (const hole of sortedHoles) {
    merged = stitchHoleIntoOuter(merged, hole);
  }

  const indices = earClipXZ(merged);
  return { vertices: merged, indices };
}

function stitchHoleIntoOuter(outer: Vec2[], hole: Vec2[]): Vec2[] {
  // Find rightmost vertex in hole
  let hIdx = 0;
  for (let i = 1; i < hole.length; i++) {
    if (hole[i][0] > hole[hIdx][0]) hIdx = i;
  }
  const M = hole[hIdx];

  // Find closest visible vertex on outer polygon to M
  let bestOuterIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < outer.length; i++) {
    const candidate = outer[i];
    // Quick visibility check against all edges of outer and hole
    let blocked = false;
    for (let e = 0; e < outer.length; e++) {
      if (e === i || (e + 1) % outer.length === i) continue;
      if (segmentsIntersectProper(M, candidate, outer[e], outer[(e + 1) % outer.length])) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      for (let e = 0; e < hole.length; e++) {
        if (e === hIdx || (e + 1) % hole.length === hIdx) continue;
        if (segmentsIntersectProper(M, candidate, hole[e], hole[(e + 1) % hole.length])) {
          blocked = true;
          break;
        }
      }
    }
    if (!blocked) {
      const d = edgeLength2D(M, candidate);
      if (d < bestDist) {
        bestDist = d;
        bestOuterIdx = i;
      }
    }
  }

  // Fallback if all blocked due to numeric coincidence: nearest vertex
  if (!Number.isFinite(bestDist)) {
    for (let i = 0; i < outer.length; i++) {
      const d = edgeLength2D(M, outer[i]);
      if (d < bestDist) {
        bestDist = d;
        bestOuterIdx = i;
      }
    }
  }

  const result: Vec2[] = [];
  for (let i = 0; i <= bestOuterIdx; i++) result.push(outer[i]);
  for (let i = 0; i < hole.length; i++) result.push(hole[(hIdx + i) % hole.length]);
  result.push(hole[hIdx]);
  result.push(outer[bestOuterIdx]);
  for (let i = bestOuterIdx + 1; i < outer.length; i++) result.push(outer[i]);
  return result;
}

function pointInTriXZ(p: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  const sign = (u: Vec2, v: Vec2, w: Vec2) =>
    (u[0] - w[0]) * (v[1] - w[1]) - (v[0] - w[0]) * (u[1] - w[1]);
  const d1 = sign(p, a, b);
  const d2 = sign(p, b, c);
  const d3 = sign(p, c, a);
  const hasNeg = d1 < -1e-7 || d2 < -1e-7 || d3 < -1e-7;
  const hasPos = d1 > 1e-7 || d2 > 1e-7 || d3 > 1e-7;
  return !(hasNeg && hasPos);
}

function earClipXZ(ring: readonly Vec2[]): number[] {
  const n = ring.length;
  if (n < 3) return [];
  const remaining: number[] = [];
  for (let i = 0; i < n; i++) remaining.push(i);
  const tris: number[] = [];

  let guard = n * n * 2;
  while (remaining.length > 3 && guard-- > 0) {
    let clipped = false;
    const m = remaining.length;

    for (let i = 0; i < m; i++) {
      const iPrev = remaining[(i - 1 + m) % m];
      const iCurr = remaining[i];
      const iNext = remaining[(i + 1) % m];
      const a = ring[iPrev];
      const b = ring[iCurr];
      const c = ring[iNext];

      // Convex check for signedAreaXZ < 0: cross(b - a, c - a) < 0
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cross >= -1e-8) continue;

      let containsOther = false;
      for (let k = 0; k < m; k++) {
        const idx = remaining[k];
        if (idx === iPrev || idx === iCurr || idx === iNext) continue;
        const p = ring[idx];
        // Ignore bridge duplicate vertices coincident with triangle corners
        if (
          edgeLength2D(p, a) < 1e-6 ||
          edgeLength2D(p, b) < 1e-6 ||
          edgeLength2D(p, c) < 1e-6
        ) {
          continue;
        }
        if (pointInTriXZ(p, a, b, c)) {
          containsOther = true;
          break;
        }
      }

      if (!containsOther) {
        tris.push(iPrev, iCurr, iNext);
        remaining.splice(i, 1);
        clipped = true;
        break;
      }
    }

    if (!clipped) {
      // Degenerate fallback: strip any collinear ear
      let stripped = false;
      for (let i = 0; i < remaining.length; i++) {
        const m2 = remaining.length;
        const iPrev = remaining[(i - 1 + m2) % m2];
        const iCurr = remaining[i];
        const iNext = remaining[(i + 1) % m2];
        const a = ring[iPrev];
        const b = ring[iCurr];
        const c = ring[iNext];
        const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (Math.abs(cross) < 1e-5) {
          remaining.splice(i, 1);
          stripped = true;
          break;
        }
      }
      if (!stripped) break;
    }
  }

  if (remaining.length === 3) {
    const a = ring[remaining[0]];
    const b = ring[remaining[1]];
    const c = ring[remaining[2]];
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (cross < -1e-8) {
      tris.push(remaining[0], remaining[1], remaining[2]);
    } else if (cross > 1e-8) {
      tris.push(remaining[0], remaining[2], remaining[1]);
    }
  }

  return tris;
}

export type FootprintPresetShape =
  | 'rectangle'
  | 'l_shape'
  | 'u_courtyard'
  | 't_shape'
  | 'chamfered_corner'
  | 'dual_chamfer'
  | 'courtyard_block';

export interface FootprintPresetOptions {
  width?: number;
  depth?: number;
  cornerLot?: boolean;
  /** True or 'both' marks both left & right edges as party_wall; 'left'/'right' supports street-corner corridor endcaps. */
  midBlockPartyWalls?: boolean | 'none' | 'both' | 'left' | 'right';
}

/**
 * Generate canonical city-lot footprints (centered near origin, canonical CCW-from-+Y winding)
 * with realistic street/alley/party_wall edge exposures.
 */
export function createFootprintPreset(
  shape: FootprintPresetShape,
  options: FootprintPresetOptions = {}
): FootprintPolygon {
  const w = options.width ?? 22;
  const d = options.depth ?? 16;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const partyMode =
    options.midBlockPartyWalls === true
      ? 'both'
      : options.midBlockPartyWalls === false || options.midBlockPartyWalls === undefined
        ? 'none'
        : options.midBlockPartyWalls;
  const partyLeft = partyMode === 'both' || partyMode === 'left';
  const partyRight = partyMode === 'both' || partyMode === 'right';
  const party = partyMode === 'both';
  const corner = options.cornerLot ?? partyMode === 'none';

  switch (shape) {
    case 'rectangle': {
      // Canonical winding (signedAreaXZ < 0): (-hw,-hd) -> (-hw,+hd) -> (+hw,+hd) -> (+hw,-hd)
      // Edges: 0: left (-X), 1: front (+Z), 2: right (+X), 3: back (-Z)
      const outer: Vec2[] = [
        [-hw, -hd],
        [-hw, hd],
        [hw, hd],
        [hw, -hd],
      ];
      const edgeExposures: EdgeExposure[] = [
        partyLeft ? 'party_wall' : corner || partyRight ? 'street_secondary' : 'alley',
        'street_primary',
        partyRight ? 'party_wall' : partyLeft ? 'street_secondary' : 'alley',
        'alley',
      ];
      return { outer, edgeExposures };
    }

    case 'chamfered_corner': {
      const ch = Math.min(w, d) * 0.22;
      const outer: Vec2[] = [
        [-hw, -hd],
        [-hw, hd - ch],
        [-hw + ch, hd],
        [hw, hd],
        [hw, -hd],
      ];
      const edgeExposures: EdgeExposure[] = [
        'street_secondary',
        'street_primary',
        'street_primary',
        partyRight ? 'party_wall' : 'alley',
        'alley',
      ];
      return { outer, edgeExposures };
    }

    case 'dual_chamfer': {
      // Symmetrical 45° chamfered front corners framing a full-block boulevard frontage
      const ch = Math.min(w * 0.145, d * 0.2);
      const outer: Vec2[] = [
        [-hw, -hd],
        [-hw, hd - ch],
        [-hw + ch, hd],
        [hw - ch, hd],
        [hw, hd - ch],
        [hw, -hd],
      ];
      const edgeExposures: EdgeExposure[] = [
        'street_secondary',
        'street_primary',
        'street_primary',
        'street_primary',
        'street_secondary',
        'alley',
      ];
      return { outer, edgeExposures };
    }

    case 'l_shape': {
      const wingW = w * 0.48;
      const wingD = d * 0.48;
      const outer: Vec2[] = [
        [-hw, -hd],
        [-hw, hd],
        [hw, hd],
        [hw, hd - wingD],
        [-hw + wingW, hd - wingD],
        [-hw + wingW, -hd],
      ];
      const edgeExposures: EdgeExposure[] = [
        'street_secondary',
        'street_primary',
        party ? 'party_wall' : 'alley',
        'courtyard',
        'courtyard',
        'alley',
      ];
      return { outer, edgeExposures };
    }

    case 'u_courtyard': {
      const wingW = w * 0.34;
      const courtD = d * 0.52;
      const outer: Vec2[] = [
        [-hw, -hd],
        [-hw, hd],
        [hw, hd],
        [hw, -hd],
        [hw - wingW, -hd],
        [hw - wingW, -hd + courtD],
        [-hw + wingW, -hd + courtD],
        [-hw + wingW, -hd],
      ];
      const edgeExposures: EdgeExposure[] = [
        'street_secondary',
        'street_primary',
        'street_secondary',
        'alley',
        'courtyard',
        'courtyard',
        'courtyard',
        'alley',
      ];
      return { outer, edgeExposures };
    }

    case 't_shape': {
      const stemW = w * 0.46;
      const barD = d * 0.46;
      const hsw = stemW * 0.5;
      const outer: Vec2[] = [
        [-hsw, -hd],
        [-hsw, hd - barD],
        [-hw, hd - barD],
        [-hw, hd],
        [hw, hd],
        [hw, hd - barD],
        [hsw, hd - barD],
        [hsw, -hd],
      ];
      const edgeExposures: EdgeExposure[] = [
        'courtyard',
        'courtyard',
        'street_secondary',
        'street_primary',
        'street_secondary',
        'courtyard',
        'courtyard',
        'alley',
      ];
      return { outer, edgeExposures };
    }

    case 'courtyard_block': {
      const outer: Vec2[] = [
        [-hw, -hd],
        [-hw, hd],
        [hw, hd],
        [hw, -hd],
      ];
      const cw = Math.max(4, w * 0.36);
      const cd = Math.max(4, d * 0.36);
      // Hole has opposite winding (signedAreaXZ > 0)
      const hole: Vec2[] = [
        [-cw * 0.5, -cd * 0.5],
        [cw * 0.5, -cd * 0.5],
        [cw * 0.5, cd * 0.5],
        [-cw * 0.5, cd * 0.5],
      ];
      return {
        outer,
        edgeExposures: [
          'street_secondary',
          'street_primary',
          'street_secondary',
          'alley',
        ],
        holes: [hole],
      };
    }
  }
}
