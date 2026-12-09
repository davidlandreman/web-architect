import {
  edgeInwardNormalXZ,
  edgeLength2D,
  signedAreaXZ,
} from '../math/polygon.js';
import type { MeshBuilder } from '../geometry/meshBuilder.js';
import type { Vec2, Vec3 } from '../schema/index.js';

export interface SkeletonRingInput {
  pts: Vec2[];
  /** Per-edge inward speed: 1.0 for sloped hip face, 0.0 for vertical gable end wall. */
  speeds: number[];
}

export interface StraightSkeletonResult {
  peakY: number;
  ridges: Array<[Vec3, Vec3]>;
  /** Remaining horizontal cap rings if the skeleton was truncated at `maxHeight` (deck-on-hip!). */
  truncatedCaps: Vec2[][];
}

interface ActiveRing {
  pts: Vec2[];
  speeds: number[];
}

function computeRingVelocities(ring: ActiveRing): { vel: Vec2[]; nIn: Vec2[] } {
  const m = ring.pts.length;
  const nIn: Vec2[] = [];
  for (let k = 0; k < m; k++) {
    nIn.push(edgeInwardNormalXZ(ring.pts[k], ring.pts[(k + 1) % m]));
  }

  const vel: Vec2[] = [];
  for (let i = 0; i < m; i++) {
    const prev = (i - 1 + m) % m;
    const n0 = nIn[prev];
    const n1 = nIn[i];
    const s0 = ring.speeds[prev];
    const s1 = ring.speeds[i];

    const det = n0[0] * n1[1] - n0[1] * n1[0];
    let vx: number;
    let vz: number;
    if (Math.abs(det) > 1e-5) {
      vx = (s0 * n1[1] - s1 * n0[1]) / det;
      vz = (n0[0] * s1 - n1[0] * s0) / det;
    } else {
      const s = Math.max(s0, s1);
      vx = n1[0] * s;
      vz = n1[1] * s;
    }

    const vLen = Math.hypot(vx, vz);
    if (vLen > 8.0) {
      const clamp = 8.0 / vLen;
      vx *= clamp;
      vz *= clamp;
    }
    vel.push([vx, vz]);
  }
  return { vel, nIn };
}

/** Collapse consecutive near-zero-length edges and extract any resulting 2-vertex ridge segment. */
function cleanActiveRing(
  ring: ActiveRing,
  y: number,
  ridges: Array<[Vec3, Vec3]>
): ActiveRing | null {
  let pts = ring.pts.map((p) => [p[0], p[1]] as Vec2);
  let speeds = [...ring.speeds];

  // Iteratively collapse zero-length edges
  let changed = true;
  while (changed && pts.length >= 2) {
    changed = false;
    const m = pts.length;
    for (let k = 0; k < m; k++) {
      const next = (k + 1) % m;
      if (edgeLength2D(pts[k], pts[next]) < 1e-3) {
        // Remove vertex `next` and edge `k`
        pts.splice(next, 1);
        speeds.splice(k, 1);
        changed = true;
        break;
      }
    }
  }

  // Also strip 180-degree hairpins (a -> b -> a)
  changed = true;
  while (changed && pts.length >= 3) {
    changed = false;
    const m = pts.length;
    for (let k = 0; k < m; k++) {
      const prev = (k - 1 + m) % m;
      const next = (k + 1) % m;
      if (edgeLength2D(pts[prev], pts[next]) < 1e-3) {
        const a = pts[prev];
        const b = pts[k];
        if (edgeLength2D(a, b) > 0.12) {
          ridges.push([
            [a[0], y, a[1]],
            [b[0], y, b[1]],
          ]);
        }
        // Remove k and next
        const toRemove = new Set([k, next]);
        const newPts: Vec2[] = [];
        const newSpeeds: number[] = [];
        for (let idx = 0; idx < m; idx++) {
          if (!toRemove.has(idx)) {
            newPts.push(pts[idx]);
            newSpeeds.push(speeds[idx]);
          }
        }
        pts = newPts;
        speeds = newSpeeds;
        changed = true;
        break;
      }
    }
  }

  if (pts.length === 2) {
    if (edgeLength2D(pts[0], pts[1]) > 0.12) {
      ridges.push([
        [pts[0][0], y, pts[0][1]],
        [pts[1][0], y, pts[1][1]],
      ]);
    }
    return null;
  }

  if (pts.length < 3 || Math.abs(signedAreaXZ(pts)) < 1e-3) {
    return null;
  }

  return { pts, speeds };
}

/**
 * Exact analytical event-driven 2D Weighted Straight Skeleton roof solver.
 *
 * Handles arbitrary non-convex simple polygons (L, U, T, chamfered, rectangular) AND polygons
 * with courtyard holes, supporting both Hip (`speed = 1`) and Gable (`speed = 0`) edges with
 * exact 45° valley intersections and zero geometry escaping across concave notches.
 */
export function solveWeightedStraightSkeleton(
  initialRings: readonly SkeletonRingInput[],
  baseY: number,
  tanPitch: number,
  roofBuilder: MeshBuilder,
  wallFillBuilder: MeshBuilder,
  maxHeight = Infinity
): StraightSkeletonResult {
  const ridges: Array<[Vec3, Vec3]> = [];
  const truncatedCaps: Vec2[][] = [];
  let rings: ActiveRing[] = [];
  for (const r of initialRings) {
    const cleaned = cleanActiveRing({ pts: r.pts, speeds: r.speeds }, baseY, ridges);
    if (cleaned) rings.push(cleaned);
  }

  let currentY = baseY;
  let peakY = baseY;
  const ceilingY = Number.isFinite(maxHeight) ? baseY + maxHeight : Infinity;
  const MAX_EVENTS = 96;

  for (let step = 0; step < MAX_EVENTS && rings.length > 0; step++) {
    const ringData = rings.map((r) => computeRingVelocities(r));

    // Find earliest topological event across all active rings:
    // 1. Edge collapse (edge length -> 0)
    // 2. Vertex-edge split (vertex hits non-adjacent edge of same or other ring)
    let bestT = Infinity;
    let bestSplit: {
      rA: number;
      i: number;
      rB: number;
      j: number;
      t: number;
    } | null = null;

    // Event Type 1: Edge collapse
    for (let rIdx = 0; rIdx < rings.length; rIdx++) {
      const r = rings[rIdx];
      const { vel } = ringData[rIdx];
      const m = r.pts.length;
      for (let k = 0; k < m; k++) {
        const next = (k + 1) % m;
        const a = r.pts[k];
        const b = r.pts[next];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const L0 = Math.hypot(dx, dz);
        if (L0 < 1e-5) continue;
        const tx = dx / L0;
        const tz = dz / L0;
        const rate = (vel[k][0] - vel[next][0]) * tx + (vel[k][1] - vel[next][1]) * tz;
        if (rate > 1e-6) {
          const t = L0 / rate;
          if (t >= 0 && t < bestT) {
            bestT = t;
            bestSplit = null;
          }
        }
      }
    }

    // Event Type 2: Vertex-Edge split / merge (handles reflex L/U/T corners & courtyard hole collisions!)
    for (let rA = 0; rA < rings.length; rA++) {
      const ringA = rings[rA];
      const velA = ringData[rA].vel;
      const mA = ringA.pts.length;

      for (let i = 0; i < mA; i++) {
        const v = ringA.pts[i];
        const va = velA[i];

        for (let rB = 0; rB < rings.length; rB++) {
          const ringB = rings[rB];
          const velB = ringData[rB].vel;
          const nInB = ringData[rB].nIn;
          const mB = ringB.pts.length;

          for (let j = 0; j < mB; j++) {
            // Skip edges adjacent to vertex i on the same ring
            if (rA === rB && (j === i || (j + 1) % mB === i)) continue;

            const eA = ringB.pts[j];
            const n = nInB[j];
            const s = ringB.speeds[j];

            const dist0 = (v[0] - eA[0]) * n[0] + (v[1] - eA[1]) * n[1];
            const dDist = va[0] * n[0] + va[1] * n[1] - s;

            // Only collide from the interior side (dist0 >= -1e-4) moving toward edge j (dDist < 0)
            if (dist0 < -1e-4 || dDist >= -1e-6) continue;
            const t = Math.max(0, -dist0 / dDist);
            if (t > bestT + 1e-5) continue;

            // Verify collision point lands on moving segment [eA(t), eB(t)]
            const jNext = (j + 1) % mB;
            const px = v[0] + va[0] * t;
            const pz = v[1] + va[1] * t;
            const ax = eA[0] + velB[j][0] * t;
            const az = eA[1] + velB[j][1] * t;
            const bx = ringB.pts[jNext][0] + velB[jNext][0] * t;
            const bz = ringB.pts[jNext][1] + velB[jNext][1] * t;

            const segX = bx - ax;
            const segZ = bz - az;
            const segLenSq = segX * segX + segZ * segZ;
            if (segLenSq < 1e-6) continue;

            const u = ((px - ax) * segX + (pz - az) * segZ) / segLenSq;
            if (u < -1e-3 || u > 1 + 1e-3) continue;

            // Avoid spurious self-splits on convex corners of tiny triangles
            if (rA === rB && mA <= 3) continue;

            if (t < bestT - 1e-6 || (Math.abs(t - bestT) <= 1e-6 && bestSplit === null)) {
              bestT = t;
              bestSplit = { rA, i, rB, j, t };
            }
          }
        }
      }
    }

    if (!Number.isFinite(bestT) || bestT > 500) {
      break;
    }

    // Hard architectural roof height cap: truncate cleanly into a flat deck-on-hip cap if next step exceeds maxHeight!
    const remainingHeight = ceilingY - currentY;
    const maxStepT =
      Number.isFinite(remainingHeight) && tanPitch > 1e-5
        ? Math.max(0, remainingHeight / tanPitch)
        : Infinity;
    const hitHeightCap = bestT > maxStepT + 1e-5;
    const dt = hitHeightCap ? maxStepT : Math.max(0, bestT);
    const nextY = currentY + dt * tanPitch;

    // Emit exact sloped roof faces (or vertical gable walls) across dt > 0
    if (dt > 1e-6) {
      for (let rIdx = 0; rIdx < rings.length; rIdx++) {
        const r = rings[rIdx];
        const { vel } = ringData[rIdx];
        const m = r.pts.length;
        for (let k = 0; k < m; k++) {
          const next = (k + 1) % m;
          const a0 = r.pts[k];
          const b0 = r.pts[next];
          const a1: Vec2 = [a0[0] + vel[k][0] * dt, a0[1] + vel[k][1] * dt];
          const b1: Vec2 = [b0[0] + vel[next][0] * dt, b0[1] + vel[next][1] * dt];
          const target = r.speeds[k] === 0 ? wallFillBuilder : roofBuilder;

          const topLen = edgeLength2D(a1, b1);
          const botLen = edgeLength2D(a0, b0);
          if (botLen < 1e-5) continue;
          if (topLen < 1e-4) {
            target.addFlatTri(
              [a0[0], currentY, a0[1]],
              [b0[0], currentY, b0[1]],
              [a1[0], nextY, a1[1]]
            );
          } else {
            target.addQuad(
              [a0[0], currentY, a0[1]],
              [b0[0], currentY, b0[1]],
              [b1[0], nextY, b1[1]],
              [a1[0], nextY, a1[1]]
            );
          }
        }
      }

      // Advance all ring vertices to t + dt
      for (let rIdx = 0; rIdx < rings.length; rIdx++) {
        const r = rings[rIdx];
        const { vel } = ringData[rIdx];
        for (let k = 0; k < r.pts.length; k++) {
          r.pts[k] = [r.pts[k][0] + vel[k][0] * dt, r.pts[k][1] + vel[k][1] * dt];
        }
      }
      currentY = nextY;
      if (currentY > peakY) peakY = currentY;
    }

    if (hitHeightCap) {
      // Truncated deck-on-hip: close all remaining rings as crisp flat top caps and stop!
      for (const r of rings) {
        if (r.pts.length >= 3 && Math.abs(signedAreaXZ(r.pts)) > 0.05) {
          truncatedCaps.push(r.pts.map((p) => [p[0], p[1]] as Vec2));
        }
      }
      break;
    }

    // Apply topological split / merge surgery if this event was a split event
    if (bestSplit) {
      const { rA, i, rB, j } = bestSplit;
      if (rA === rB) {
        // Split single ring into 2 independent sub-rings at vertex i hitting edge j!
        const R = rings[rA];
        const m = R.pts.length;
        const P = R.pts[i];

        const sub1Pts: Vec2[] = [[P[0], P[1]]];
        const sub1Speeds: number[] = [R.speeds[j]];
        let idx = (j + 1) % m;
        while (idx !== i) {
          sub1Pts.push([R.pts[idx][0], R.pts[idx][1]]);
          sub1Speeds.push(R.speeds[idx]);
          idx = (idx + 1) % m;
        }

        const sub2Pts: Vec2[] = [[P[0], P[1]]];
        const sub2Speeds: number[] = [R.speeds[i]];
        idx = (i + 1) % m;
        while (idx !== (j + 1) % m) {
          sub2Pts.push([R.pts[idx][0], R.pts[idx][1]]);
          sub2Speeds.push(R.speeds[idx]);
          idx = (idx + 1) % m;
        }

        rings.splice(rA, 1, { pts: sub1Pts, speeds: sub1Speeds }, { pts: sub2Pts, speeds: sub2Speeds });
      } else {
        // Merge two rings (e.g. expanding courtyard hole meeting outer wall!) into one simple ring
        const RA = rings[rA];
        const RB = rings[rB];
        const mA = RA.pts.length;
        const mB = RB.pts.length;
        const P = RA.pts[i];

        const mergedPts: Vec2[] = [[P[0], P[1]]];
        const mergedSpeeds: number[] = [RA.speeds[i]];
        for (let k = 1; k < mA; k++) {
          const idx = (i + k) % mA;
          mergedPts.push([RA.pts[idx][0], RA.pts[idx][1]]);
          mergedSpeeds.push(RA.speeds[idx]);
        }
        mergedPts.push([P[0], P[1]]);
        mergedSpeeds.push(RB.speeds[j]);
        for (let k = 1; k <= mB; k++) {
          const idx = (j + k) % mB;
          mergedPts.push([RB.pts[idx][0], RB.pts[idx][1]]);
          mergedSpeeds.push(RB.speeds[idx]);
        }

        const hi = Math.max(rA, rB);
        const lo = Math.min(rA, rB);
        rings.splice(hi, 1);
        rings.splice(lo, 1, { pts: mergedPts, speeds: mergedSpeeds });
      }
    }

    // Clean collapsed edges & retire finished wings (emitting ridge cap segments!)
    const nextRings: ActiveRing[] = [];
    for (const r of rings) {
      const cleaned = cleanActiveRing(r, currentY, ridges);
      if (cleaned) nextRings.push(cleaned);
    }
    rings = nextRings;
  }

  return { peakY, ridges, truncatedCaps };
}
