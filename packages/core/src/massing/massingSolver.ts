import { articulateFootprintPolygon } from '../math/articulateFootprint.js';
import {
  edgeLength2D,
  ensureHoleWinding,
  ensureOuterWinding,
  hasSelfIntersection,
  intersectLines2D,
  isChamferCornerEdgeXZ,
  offsetPolygonXZ,
  pointInRing2D,
  polygonArea,
  polygonBounds2D,
  signedAreaXZ,
} from '../math/polygon.js';
import { SeededRandom } from '../math/prng.js';
import type {
  BuildingProgram,
  EdgeExposure,
  EdgeRole,
  FacadeArticulationMode,
  SetbackRule,
  StyleGrammar,
  TerraceDeckInfo,
  Vec2,
} from '../schema/index.js';

export type VerticalZone = 'base' | 'shaft' | 'crown' | 'mechanical';

export interface FloorBandSpec {
  floorIndex: number;
  elevation: number;
  height: number;
  zone: VerticalZone;
  outer: Vec2[];
  holes: Vec2[][];
  edgeExposures: EdgeExposure[];
  edgeRoles: EdgeRole[];
  primaryEntranceEdgeIndex: number;
  /** Setback terrace created directly beneath this floor when it steps inside the floor below. */
  isSetbackStart: boolean;
}

export interface MassingResult {
  floors: FloorBandSpec[];
  terraces: TerraceDeckInfo[];
  topElevation: number;
  appliedArticulation: Exclude<FacadeArticulationMode, 'auto'>;
  articulationDepth: number;
}

/**
 * Compute floor-by-floor polygon footprints, elevations, vertical architectural zones,
 * wall articulation (insets / outsets / flanking pavilions), and automatic rooftop terrace
 * polygons wherever an upper floor steps back from a lower one.
 */
export function solveBuildingMassing(
  program: BuildingProgram,
  grammar: StyleGrammar,
  rng?: SeededRandom
): MassingResult {
  const massingRng = rng ?? new SeededRandom((program.seed ^ 0x517cc1b7) >>> 0);
  const requestedArticulation: FacadeArticulationMode =
    program.articulationMode ?? grammar.massing.defaultArticulation ?? 'auto';
  const articulated = articulateFootprintPolygon(
    program.footprint,
    requestedArticulation,
    grammar.massing.articulationDepth ?? 1.45,
    massingRng
  );

  const { outer: cleanBaseOuter, exposures: cleanBaseExposures } = ensureOuterWinding(
    program.footprint.outer,
    program.footprint.edgeExposures
  );

  const baseOuter = articulated.footprint.outer;
  const baseExposures = articulated.footprint.edgeExposures;
  const baseHoles = (articulated.footprint.holes ?? []).map((h) => ensureHoleWinding(h));

  const setbacks: SetbackRule[] = resolveSetbackSchedule(program, grammar, cleanBaseOuter);

  const includeMech =
    program.includeMechanicalFloor ??
    Boolean(grammar.zones.mechanical && program.totalFloors >= 6);
  const mechFloorIndex = includeMech
    ? Math.max(1, program.totalFloors - (grammar.zones.crown ? 2 : 1))
    : -1;

  let currentOuter = baseOuter;
  let currentCleanOuter = cleanBaseOuter;
  let currentCleanExposures = cleanBaseExposures;
  let currentHoles = baseHoles;
  let currentExposures = baseExposures;
  let currentRoles: EdgeRole[] = [...articulated.edgeRoles];
  let currentEntranceIdx = articulated.primaryEntranceEdgeIndex;
  let elevation = grammar.massing.raisedBaseHeight;

  const floors: FloorBandSpec[] = [];
  const terraces: TerraceDeckInfo[] = [];

  for (let f = 0; f < program.totalFloors; f++) {
    let isSetbackStart = false;

    // Apply any setback rules starting on this floor
    for (const sb of setbacks) {
      if (sb.startFloor !== f) continue;
      const next = applySetback(
        currentOuter,
        currentExposures,
        currentRoles,
        currentEntranceIdx,
        currentCleanOuter,
        currentCleanExposures,
        articulated.appliedDepth,
        sb
      );
      const nextBounds = next ? polygonBounds2D(next.outer) : null;
      if (
        next &&
        nextBounds &&
        polygonArea(next.outer) >= 42 &&
        nextBounds.width >= 6.4 &&
        nextBounds.depth >= 6.0
      ) {
        if (sb.rooftopDeck) {
          // Expose lower roof shelf as a rooftop terrace deck polygon!
          // If the upper polygon is strictly contained inside the lower polygon (uniform inset),
          // we punch it cleanly as a hole in the terrace slab!
          if (sb.mode === 'uniform') {
            terraces.push({
              floor: f,
              elevation,
              outer: currentOuter,
              holes: [...currentHoles, ensureHoleWinding(next.outer)],
            });
          } else {
            // For street_only or wing_extract, slightly inset upper ring so hole never touches outer boundary
            const slightlyShrunk = offsetPolygonXZ(next.outer, 0.08);
            const holeValid =
              slightlyShrunk !== null &&
              slightlyShrunk.every((pt) => pointInRing2D(pt, currentOuter));
            terraces.push({
              floor: f,
              elevation,
              outer: currentOuter,
              holes: holeValid
                ? [...currentHoles, ensureHoleWinding(slightlyShrunk!)]
                : currentHoles,
            });
          }
        }
        currentOuter = next.outer;
        currentExposures = next.exposures;
        currentRoles = next.roles;
        currentEntranceIdx = next.entranceIdx;
        if (next.cleanOuter) {
          currentCleanOuter = next.cleanOuter;
          currentCleanExposures = next.cleanExposures ?? next.exposures;
        }
        // Drop courtyard holes if setback contracts past them
        currentHoles = currentHoles.filter((h) => polygonArea(h) < polygonArea(currentOuter) * 0.45);
        isSetbackStart = true;
      }
    }

    // Determine vertical architectural zone
    let zone: VerticalZone = 'shaft';
    if (f === 0) {
      zone = 'base';
    } else if (f === mechFloorIndex && grammar.zones.mechanical) {
      zone = 'mechanical';
    } else if (f === program.totalFloors - 1 && program.totalFloors >= 3 && grammar.zones.crown) {
      zone = 'crown';
    }

    const zoneRule =
      zone === 'base'
        ? grammar.zones.base
        : zone === 'mechanical' && grammar.zones.mechanical
          ? grammar.zones.mechanical
          : zone === 'crown' && grammar.zones.crown
            ? grammar.zones.crown
            : grammar.zones.shaft;

    floors.push({
      floorIndex: f,
      elevation,
      height: zoneRule.floorHeight,
      zone,
      outer: currentOuter,
      holes: currentHoles,
      edgeExposures: currentExposures,
      edgeRoles: currentRoles,
      primaryEntranceEdgeIndex: currentEntranceIdx,
      isSetbackStart,
    });

    elevation += zoneRule.floorHeight;
  }

  return {
    floors,
    terraces,
    topElevation: elevation,
    appliedArticulation: articulated.appliedMode,
    articulationDepth: articulated.appliedDepth,
  };
}

/**
 * Resolve a height- and footprint-aware multi-tier setback schedule.
 * Supports explicit `program.setbacks`, explicit `program.setbackTiers` (0..3), or `'auto'`
 * which scales from 1 setback on mid-rises up to 2–3 ziggurat terraces on tall buildings and
 * wide footprints.
 */
function resolveSetbackSchedule(
  program: BuildingProgram,
  grammar: StyleGrammar,
  cleanBaseOuter: readonly Vec2[]
): SetbackRule[] {
  const tierMode = program.setbackTiers ?? 'auto';
  if (tierMode === 0) return [];

  // Honor explicit `program.setbacks` array directly when `setbackTiers` is not overriding it
  if (program.setbacks !== undefined && tierMode === 'auto') {
    return [...program.setbacks].sort((a, b) => a.startFloor - b.startFloor);
  }

  const totalFloors = program.totalFloors;
  if (totalFloors < 3) return [];

  const area = polygonArea(cleanBaseOuter);
  const bounds = polygonBounds2D(cleanBaseOuter);
  const minSpan = Math.min(bounds.width, bounds.depth);
  const defaults = [...grammar.massing.defaultSetbacks].sort((a, b) => a.startFloor - b.startFloor);

  // Determine target tier count
  let targetTiers: number;
  if (typeof tierMode === 'number') {
    const maxByHeight = Math.max(1, Math.min(3, Math.floor((totalFloors - 1) / 2)));
    targetTiers = Math.min(tierMode, maxByHeight);
  } else {
    if (defaults.length === 0) return [];
    if (totalFloors >= 11 && minSpan >= 15) {
      targetTiers = 3;
    } else if (totalFloors >= 8 || (totalFloors >= 6 && area >= 520)) {
      targetTiers = 2;
    } else if (totalFloors >= 5 || defaults[0].startFloor < totalFloors) {
      targetTiers = 1;
    } else {
      targetTiers = 0;
    }
  }

  if (targetTiers <= 0) return [];

  // In 'auto' mode, if grammar defaults already cover >= targetTiers within building height, use them cleanly
  const activeDefaults = defaults.filter((d) => d.startFloor > 0 && d.startFloor < totalFloors);
  if (tierMode === 'auto' && activeDefaults.length >= targetTiers) {
    return activeDefaults.slice(0, targetTiers);
  }

  // Synthesize evenly proportioned stepped setback tiers scaled to height & lot dimensions
  const baseMode = defaults[0]?.mode ?? 'uniform';
  const baseDepth = defaults[0]?.depth ?? 2.2;
  const lotScale = Math.max(0.85, Math.min(1.25, minSpan / 18));

  // Distribute startFloors cleanly from podium top (~38-55% height) up to upper penthouse (~80-90% height)
  const startFloors: number[] = [];
  if (targetTiers === 1) {
    const f0 =
      activeDefaults[0]?.startFloor && activeDefaults[0].startFloor < totalFloors
        ? activeDefaults[0].startFloor
        : Math.max(2, Math.min(totalFloors - 1, Math.round(totalFloors * 0.68)));
    startFloors.push(f0);
  } else if (targetTiers === 2) {
    const f0 =
      activeDefaults[0]?.startFloor && activeDefaults[0].startFloor <= totalFloors - 3
        ? activeDefaults[0].startFloor
        : Math.max(3, Math.floor(totalFloors * 0.48));
    const f1 = Math.max(f0 + 2, Math.min(totalFloors - 1, Math.round(totalFloors * 0.78)));
    startFloors.push(f0);
    if (f1 < totalFloors && f1 > f0) startFloors.push(f1);
  } else {
    // 3-tier ziggurat / NYC wedding-cake stepping!
    const f0 = Math.max(3, Math.min(5, Math.round(totalFloors * 0.34)));
    const f1 = Math.max(f0 + 2, Math.round(totalFloors * 0.6));
    const f2 = Math.max(f1 + 2, Math.min(totalFloors - 1, Math.round(totalFloors * 0.82)));
    startFloors.push(f0);
    if (f1 < totalFloors && f1 > f0) startFloors.push(f1);
    if (f2 < totalFloors && f2 > f1) startFloors.push(f2);
  }

  const rules: SetbackRule[] = [];
  let remainingSpan = minSpan;

  for (let i = 0; i < startFloors.length; i++) {
    const sf = startFloors[i];
    const presetRule = activeDefaults[i];
    // Use uniform inset while the remaining span comfortably supports 2x depth; switch to
    // street_only on tighter upper tiers so the penthouse keeps generous depth!
    let mode: SetbackRule['mode'];
    if (presetRule) {
      mode = presetRule.mode;
    } else if (i === 0) {
      mode = baseMode;
    } else {
      mode = remainingSpan >= 14.5 ? 'uniform' : 'street_only';
    }

    const rawDepth =
      presetRule?.depth ??
      Math.max(1.55, Math.min(2.35, baseDepth * Math.min(1.08, lotScale) * (i === 0 ? 1.0 : i === 1 ? 0.88 : 0.82)));

    // Keep upper tiers proportional to remaining footprint width
    const maxSafeDepth =
      mode === 'uniform'
        ? Math.max(1.3, (remainingSpan - 7.0) * 0.42)
        : Math.max(1.4, (remainingSpan - 6.6) * 0.55);
    const depth = Number(Math.min(rawDepth, maxSafeDepth).toFixed(2));

    if (depth >= 1.25) {
      rules.push({
        startFloor: sf,
        mode,
        depth,
        rooftopDeck: presetRule?.rooftopDeck ?? true,
      });
      remainingSpan -= mode === 'uniform' ? depth * 2 : depth;
    }
  }

  return rules;
}

function pickCleanEntranceEdge(pts: readonly Vec2[], exps: readonly EdgeExposure[]): number {
  const streetChamfers: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (exps[i] === 'street_primary' && isChamferCornerEdgeXZ(pts, i)) {
      streetChamfers.push(i);
    }
  }
  if (streetChamfers.length === 1) return streetChamfers[0];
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
}

function isCleanSetbackRing(ring: readonly Vec2[], roles: readonly EdgeRole[]): boolean {
  for (let i = 0; i < ring.length; i++) {
    const len = edgeLength2D(ring[i], ring[(i + 1) % ring.length]);
    const role = roles[i] ?? 'standard';
    if (role === 'cheek') {
      if (len < 0.75) return false;
    } else if (role === 'center_focal') {
      // Never allow an articulated outset/inset pavilion to shrink into a narrow stub!
      if (len < 4.4) return false;
    } else if (role === 'wing') {
      if (len < 3.6) return false;
    } else {
      if (len < 1.8) return false;
    }
  }
  return true;
}

function isRingInside(
  inner: readonly Vec2[],
  outer: readonly Vec2[],
  allowBoundary = false
): boolean {
  const checkPoly = allowBoundary
    ? offsetPolygonXZ(outer, -0.05) ?? outer
    : offsetPolygonXZ(outer, 0.25) ?? outer;
  return inner.every((pt) => pointInRing2D(pt, checkPoly));
}

/**
 * When repeated upper-tower setbacks pinch a 45° chamfer edge below 1.8m, cleanly collapse
 * the pinched chamfer back into a crisp 90° penthouse corner by intersecting its adjacent edges.
 */
function collapsePinchedChamfers(
  shrunk: readonly Vec2[],
  prevOuter: readonly Vec2[],
  exposures: readonly EdgeExposure[],
  roles: readonly EdgeRole[],
  parentOuter: readonly Vec2[],
  allowBoundary = false
): { outer: Vec2[]; exposures: EdgeExposure[]; roles: EdgeRole[] } | null {
  let pts = shrunk.map((p): Vec2 => [p[0], p[1]]);
  let exps = [...exposures];
  let rls = [...roles];
  let chamfFlags = pts.map((_, idx) =>
    isChamferCornerEdgeXZ(pts, idx) ||
    (prevOuter.length === pts.length && isChamferCornerEdgeXZ(prevOuter, idx))
  );
  let changed = false;

  for (let pass = 0; pass < 4; pass++) {
    const n = pts.length;
    if (n <= 4) break;
    let collapsedThisPass = false;
    for (let i = 0; i < n; i++) {
      const len = edgeLength2D(pts[i], pts[(i + 1) % n]);
      if (!chamfFlags[i] || len >= 1.8) continue;

      const prevIdx = (i - 1 + n) % n;
      const nextIdx = (i + 1) % n;
      const next2Idx = (i + 2) % n;
      const d1: Vec2 = [pts[i][0] - pts[prevIdx][0], pts[i][1] - pts[prevIdx][1]];
      const d2: Vec2 = [pts[next2Idx][0] - pts[nextIdx][0], pts[next2Idx][1] - pts[nextIdx][1]];
      const corner = intersectLines2D(pts[prevIdx], d1, pts[nextIdx], d2);
      if (!corner) continue;

      // Replace vertices i and nextIdx with the single clean 90° intersection corner
      const nextPts: Vec2[] = [];
      const nextExps: EdgeExposure[] = [];
      const nextRls: EdgeRole[] = [];
      const nextFlags: boolean[] = [];
      for (let k = 0; k < n; k++) {
        if (k === i) {
          nextPts.push(corner);
          continue;
        }
        if (k === nextIdx) {
          nextExps.push(exps[k]);
          nextRls.push(rls[k]);
          nextFlags.push(chamfFlags[k]);
          continue;
        }
        nextPts.push(pts[k]);
        nextExps.push(exps[k]);
        nextRls.push(rls[k]);
        nextFlags.push(chamfFlags[k]);
      }

      if (
        nextPts.length >= 4 &&
        signedAreaXZ(nextPts) < -1 &&
        !hasSelfIntersection(nextPts) &&
        isRingInside(nextPts, parentOuter, allowBoundary)
      ) {
        pts = nextPts;
        exps = nextExps;
        rls = nextRls;
        chamfFlags = nextFlags;
        changed = true;
        collapsedThisPass = true;
        break;
      }
    }
    if (!collapsedThisPass) break;
  }

  if (!changed) return null;
  return isCleanSetbackRing(pts, rls) ? { outer: pts, exposures: exps, roles: rls } : null;
}

function applySetback(
  outer: readonly Vec2[],
  exposures: readonly EdgeExposure[],
  roles: readonly EdgeRole[],
  entranceIdx: number,
  cleanOuter: readonly Vec2[],
  cleanExposures: readonly EdgeExposure[],
  articulationDepth: number,
  rule: SetbackRule
): {
  outer: Vec2[];
  exposures: EdgeExposure[];
  roles: EdgeRole[];
  entranceIdx: number;
  cleanOuter?: Vec2[];
  cleanExposures?: EdgeExposure[];
} | null {
  const isArticulated = roles.some((r) => r !== 'standard');

  if (rule.mode === 'uniform') {
    const shrunk = offsetPolygonXZ(outer, rule.depth);
    const nextClean = offsetPolygonXZ(cleanOuter, rule.depth);
    if (shrunk && isCleanSetbackRing(shrunk, roles)) {
      return {
        outer: shrunk,
        exposures: [...exposures],
        roles: [...roles],
        entranceIdx,
        cleanOuter: nextClean ?? undefined,
        cleanExposures: [...cleanExposures],
      };
    }

    // If repeated setbacks pinched a 45° chamfer edge below 1.8m, cleanly square it off into a crisp penthouse corner
    if (shrunk && !isArticulated) {
      const squared = collapsePinchedChamfers(shrunk, outer, exposures, roles, outer);
      if (squared) {
        return {
          outer: squared.outer,
          exposures: squared.exposures,
          roles: squared.roles,
          entranceIdx: pickCleanEntranceEdge(squared.outer, squared.exposures),
          cleanOuter: squared.outer,
          cleanExposures: squared.exposures,
        };
      }
    }

    // If keeping the articulation on this setback would squeeze the outset/wings too narrow,
    // drop the wall articulation cleanly on the upper setback tower so it rises as a crisp,
    // well-proportioned volume inside the podium terrace deck!
    if (isArticulated) {
      const cleanRoles: EdgeRole[] = cleanExposures.map(() => 'standard');
      const streetMinD = Math.max(rule.depth, articulationDepth + 0.55);
      const candidates: Array<Vec2[] | null> = [
        nextClean,
        offsetPolygonXZ(
          cleanOuter,
          cleanExposures.map((e) => (e === 'street_primary' ? streetMinD : rule.depth))
        ),
        offsetPolygonXZ(cleanOuter, streetMinD),
      ];
      for (const cand of candidates) {
        if (cand && isCleanSetbackRing(cand, cleanRoles) && isRingInside(cand, outer, false)) {
          return {
            outer: cand,
            exposures: [...cleanExposures],
            roles: cleanRoles,
            entranceIdx: pickCleanEntranceEdge(cand, cleanExposures),
            cleanOuter: cand,
            cleanExposures: [...cleanExposures],
          };
        }
      }
    }

    for (const scale of [0.72, 0.52]) {
      const fallback = offsetPolygonXZ(outer, rule.depth * scale);
      if (fallback && isCleanSetbackRing(fallback, roles)) {
        return { outer: fallback, exposures: [...exposures], roles: [...roles], entranceIdx };
      }
    }
    return null;
  }

  if (rule.mode === 'street_only') {
    const hasStreet = exposures.some((e) => e === 'street_primary' || e === 'street_secondary');
    const shrunk = hasStreet
      ? offsetPolygonXZ(
          outer,
          exposures.map((exp) =>
            exp === 'street_primary' || exp === 'street_secondary' ? rule.depth : 0
          )
        )
      : offsetPolygonXZ(outer, rule.depth);
    const nextClean = hasStreet
      ? offsetPolygonXZ(
          cleanOuter,
          cleanExposures.map((exp) =>
            exp === 'street_primary' || exp === 'street_secondary' ? rule.depth : 0
          )
        )
      : offsetPolygonXZ(cleanOuter, rule.depth);
    if (shrunk && isCleanSetbackRing(shrunk, roles)) {
      return {
        outer: shrunk,
        exposures: [...exposures],
        roles: [...roles],
        entranceIdx,
        cleanOuter: nextClean ?? undefined,
        cleanExposures: [...cleanExposures],
      };
    }

    if (shrunk && !isArticulated) {
      const squared = collapsePinchedChamfers(shrunk, outer, exposures, roles, outer, true);
      if (squared) {
        return {
          outer: squared.outer,
          exposures: squared.exposures,
          roles: squared.roles,
          entranceIdx: pickCleanEntranceEdge(squared.outer, squared.exposures),
          cleanOuter: squared.outer,
          cleanExposures: squared.exposures,
        };
      }
    }

    if (isArticulated) {
      const cleanRoles: EdgeRole[] = cleanExposures.map(() => 'standard');
      const streetMinD = Math.max(rule.depth, articulationDepth + 0.55);
      const cand = offsetPolygonXZ(
        cleanOuter,
        cleanExposures.map((exp) =>
          exp === 'street_primary'
            ? streetMinD
            : exp === 'street_secondary'
              ? rule.depth
              : 0
        )
      );
      if (cand && isCleanSetbackRing(cand, cleanRoles) && isRingInside(cand, outer, true)) {
        return {
          outer: cand,
          exposures: [...cleanExposures],
          roles: cleanRoles,
          entranceIdx: pickCleanEntranceEdge(cand, cleanExposures),
          cleanOuter: cand,
          cleanExposures: [...cleanExposures],
        };
      }
    }

    for (const scale of [0.72, 0.52]) {
      const d = rule.depth * scale;
      const fallback = hasStreet
        ? offsetPolygonXZ(
            outer,
            exposures.map((exp) =>
              exp === 'street_primary' || exp === 'street_secondary' ? d : 0
            )
          )
        : offsetPolygonXZ(outer, d);
      if (fallback && isCleanSetbackRing(fallback, roles)) {
        return { outer: fallback, exposures: [...exposures], roles: [...roles], entranceIdx };
      }
    }
    return null;
  }

  // wing_extract: rise a compact tower from the primary corner/wing of the podium
  const b = polygonBounds2D(outer);
  const tw = Math.max(8, b.width - rule.depth * 1.4);
  const td = Math.max(8, b.depth - rule.depth * 1.4);
  // Keep tower tucked near back-left or centered within podium bounds
  const x0 = b.minX + Math.min(rule.depth * 0.4, (b.width - tw) * 0.5);
  const z0 = b.minZ + Math.min(rule.depth * 0.4, (b.depth - td) * 0.5);
  const x1 = Math.min(b.maxX - 0.5, x0 + tw);
  const z1 = Math.min(b.maxZ - 0.5, z0 + td);
  if (x1 - x0 < 6 || z1 - z0 < 6) {
    const shrunk = offsetPolygonXZ(outer, Math.min(rule.depth, 2.5));
    return shrunk && isCleanSetbackRing(shrunk, roles)
      ? { outer: shrunk, exposures: [...exposures], roles: [...roles], entranceIdx }
      : null;
  }

  // Verify the extracted tower stays cleanly inside the podium
  const rect: Vec2[] = [
    [x0, z0],
    [x0, z1],
    [x1, z1],
    [x1, z0],
  ];
  const rectExposures: EdgeExposure[] = [
    'street_secondary',
    'street_primary',
    'street_secondary',
    'alley',
  ];
  const rectRoles: EdgeRole[] = ['standard', 'standard', 'standard', 'standard'];
  // Only use wing_extract rectangle if all edges are non-degenerate
  if (edgeLength2D(rect[0], rect[1]) >= 6 && edgeLength2D(rect[1], rect[2]) >= 6) {
    return {
      outer: rect,
      exposures: rectExposures,
      roles: rectRoles,
      entranceIdx: 1,
      cleanOuter: rect,
      cleanExposures: rectExposures,
    };
  }
  return null;
}
