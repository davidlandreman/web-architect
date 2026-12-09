import {
  edgeInwardNormalXZ,
  edgeLength2D,
  edgeOutwardNormalXZ,
  ensureHoleWinding,
  ensureOuterWinding,
  hasSelfIntersection,
  isChamferCornerEdgeXZ,
  offsetPolygonXZ,
  pointInRing2D,
} from './polygon.js';
import type { SeededRandom } from './prng.js';
import type {
  EdgeExposure,
  EdgeRole,
  FacadeArticulationMode,
  FootprintPolygon,
  Vec2,
} from '../schema/index.js';

export interface ArticulatedFootprintResult {
  footprint: FootprintPolygon;
  edgeRoles: EdgeRole[];
  primaryEntranceEdgeIndex: number;
  appliedMode: Exclude<FacadeArticulationMode, 'auto'>;
  appliedDepth: number;
}

/**
 * Articulate long flat street-facing edges of a building footprint with stepped floorplan
 * insets (recessed entry courts), outsets (projecting center avant-corps pavilions), or
 * twin flanking end pavilions—preserving exact watertight winding, clearance from holes,
 * and clean setback offsettability.
 */
export function articulateFootprintPolygon(
  footprintInput: FootprintPolygon,
  requestedMode: FacadeArticulationMode,
  depth: number,
  rng: SeededRandom
): ArticulatedFootprintResult {
  const { outer, exposures } = ensureOuterWinding(
    footprintInput.outer,
    footprintInput.edgeExposures
  );
  const holes = (footprintInput.holes ?? []).map((h) => ensureHoleWinding(h));

  // Identify the best candidate long flat street_primary edge to articulate
  let bestEdgeIdx = -1;
  let bestEdgeLen = 0;
  for (let i = 0; i < outer.length; i++) {
    const exp = exposures[i];
    if (exp !== 'street_primary') continue;
    if (isChamferCornerEdgeXZ(outer, i)) continue;
    const len = edgeLength2D(outer[i], outer[(i + 1) % outer.length]);
    if (len >= 15.0 && len > bestEdgeLen) {
      bestEdgeLen = len;
      bestEdgeIdx = i;
    }
  }

  let resolvedMode: Exclude<FacadeArticulationMode, 'auto'>;
  if (requestedMode === 'auto') {
    if (bestEdgeIdx < 0) {
      resolvedMode = 'none';
    } else if (rng.chance(0.72)) {
      resolvedMode = rng.pick(['center_inset', 'center_outset', 'flanking_pavilions']);
    } else {
      resolvedMode = 'none';
    }
  } else {
    resolvedMode = requestedMode;
  }

  const pickDefaultEntranceEdge = (
    pts: readonly Vec2[],
    exps: readonly EdgeExposure[],
    roles: readonly EdgeRole[]
  ): number => {
    const focalIdx = roles.indexOf('center_focal');
    if (focalIdx >= 0) return focalIdx;
    // Prefer a single chamfered corner edge (classic corner-lot entrance), but when dual
    // symmetrical chamfers frame a grand front wall, center the main entrance on the front wall!
    const streetChamfers: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      if (exps[i] === 'street_primary' && isChamferCornerEdgeXZ(pts, i)) {
        streetChamfers.push(i);
      }
    }
    if (streetChamfers.length === 1) return streetChamfers[0];
    // Otherwise longest street_primary edge
    let best = 0;
    let maxL = -1;
    for (let i = 0; i < pts.length; i++) {
      if (exps[i] !== 'street_primary') continue;
      const l = edgeLength2D(pts[i], pts[(i + 1) % pts.length]);
      if (l > maxL) {
        maxL = l;
        best = i;
      }
    }
    return best;
  };

  if (resolvedMode === 'none' || bestEdgeIdx < 0) {
    const roles: EdgeRole[] = outer.map(() => 'standard');
    return {
      footprint: {
        outer,
        edgeExposures: exposures,
        holes: holes.length > 0 ? holes : undefined,
      },
      edgeRoles: roles,
      primaryEntranceEdgeIndex: pickDefaultEntranceEdge(outer, exposures, roles),
      appliedMode: 'none',
      appliedDepth: 0,
    };
  }

  // Build articulated vertex ring by subdividing `bestEdgeIdx` into 5 clean architectural segments
  const a = outer[bestEdgeIdx];
  const b = outer[(bestEdgeIdx + 1) % outer.length];
  const edgeLen = edgeLength2D(a, b);
  const dx = (b[0] - a[0]) / edgeLen;
  const dz = (b[1] - a[1]) / edgeLen;
  const nIn = edgeInwardNormalXZ(a, b);
  const nOut = edgeOutwardNormalXZ(a, b);

  // Choose clean architectural proportions:
  // - Center inset/outset spans ~30-34% of edge (leaving >= 5m wings for clean bays & setbacks!)
  // - Flanking pavilions project outer 26% wings outward, recessing the middle 48% court
  const safeDepth = Math.max(0.85, Math.min(depth, 2.0, edgeLen * 0.085));
  const newOuter: Vec2[] = [];
  const newExposures: EdgeExposure[] = [];
  const newRoles: EdgeRole[] = [];

  for (let i = 0; i < outer.length; i++) {
    if (i !== bestEdgeIdx) {
      newOuter.push([outer[i][0], outer[i][1]]);
      newExposures.push(exposures[i]);
      newRoles.push('standard');
      continue;
    }

    const exp = exposures[i];
    if (resolvedMode === 'center_inset' || resolvedMode === 'center_outset') {
      const centerW = Math.min(Math.max(6.0, edgeLen * 0.32), Math.max(5.4, edgeLen - 10.0));
      const wingW = (edgeLen - centerW) * 0.5;
      const shift = resolvedMode === 'center_inset' ? nIn : nOut;

      const p1: Vec2 = [a[0] + dx * wingW, a[1] + dz * wingW];
      const p2: Vec2 = [p1[0] + shift[0] * safeDepth, p1[1] + shift[1] * safeDepth];
      const p3: Vec2 = [
        a[0] + dx * (wingW + centerW) + shift[0] * safeDepth,
        a[1] + dz * (wingW + centerW) + shift[1] * safeDepth,
      ];
      const p4: Vec2 = [a[0] + dx * (wingW + centerW), a[1] + dz * (wingW + centerW)];

      // 5 edges replacing edge i:
      // a -> p1 (left wing), p1 -> p2 (left cheek), p2 -> p3 (center_focal), p3 -> p4 (right cheek), p4 -> b (right wing)
      newOuter.push([a[0], a[1]], p1, p2, p3, p4);
      newExposures.push(exp, exp, exp, exp, exp);
      newRoles.push('wing', 'cheek', 'center_focal', 'cheek', 'wing');
    } else {
      // flanking_pavilions: twin projecting end pavilions framing a wider recessed central entry court
      const wingW = Math.max(4.8, Math.min(edgeLen * 0.26, (edgeLen - 6.4) * 0.5));
      const courtW = edgeLen - wingW * 2;
      const c1: Vec2 = [a[0] + dx * wingW, a[1] + dz * wingW];
      const c2: Vec2 = [c1[0] + nIn[0] * safeDepth, c1[1] + nIn[1] * safeDepth];
      const c3: Vec2 = [
        a[0] + dx * (wingW + courtW) + nIn[0] * safeDepth,
        a[1] + dz * (wingW + courtW) + nIn[1] * safeDepth,
      ];
      const c4: Vec2 = [a[0] + dx * (wingW + courtW), a[1] + dz * (wingW + courtW)];

      newOuter.push([a[0], a[1]], c1, c2, c3, c4);
      newExposures.push(exp, exp, exp, exp, exp);
      newRoles.push('wing', 'cheek', 'center_focal', 'cheek', 'wing');
    }
  }

  // Validate: no self-intersection, cleanly offsettable for thick walls, and doesn't swallow any courtyard hole!
  const wallCheck = offsetPolygonXZ(newOuter, 0.55);
  const holesSafe = holes.every((h) => h.every((pt) => pointInRing2D(pt, newOuter)));
  if (hasSelfIntersection(newOuter) || !wallCheck || !holesSafe) {
    const roles: EdgeRole[] = outer.map(() => 'standard');
    return {
      footprint: {
        outer,
        edgeExposures: exposures,
        holes: holes.length > 0 ? holes : undefined,
      },
      edgeRoles: roles,
      primaryEntranceEdgeIndex: pickDefaultEntranceEdge(outer, exposures, roles),
      appliedMode: 'none',
      appliedDepth: 0,
    };
  }

  return {
    footprint: {
      outer: newOuter,
      edgeExposures: newExposures,
      holes: holes.length > 0 ? holes : undefined,
    },
    edgeRoles: newRoles,
    primaryEntranceEdgeIndex: pickDefaultEntranceEdge(newOuter, newExposures, newRoles),
    appliedMode: resolvedMode,
    appliedDepth: safeDepth,
  };
}
