import {
  edgeInwardNormalXZ,
  edgeLength2D,
  isChamferCornerEdgeXZ,
  offsetPolygonXZ,
  pointInPolygonWithHoles,
  polygonBounds2D,
  polygonCentroid2D,
} from '../math/polygon.js';
import type { SeededRandom } from '../math/prng.js';
import type {
  BuildingProgram,
  EdgeExposure,
  RoomInfo,
  RoomLightAnchor,
  RoomType,
  StyleGrammar,
  Vec2,
} from '../schema/index.js';
import type { FloorBandSpec } from '../massing/massingSolver.js';

export interface BaySpan {
  edgeIndex: number;
  bayIndex: number;
  u0: number;
  u1: number;
  centerU: number;
  width: number;
  roomId: string;
  roomType: RoomType;
  roomIsLit: boolean;
}

export interface PartitionSegment {
  a: Vec2;
  b: Vec2;
}

export interface FloorplanResult {
  rooms: RoomInfo[];
  baysByEdge: BaySpan[][];
  partitions: PartitionSegment[];
  corePolygon: Vec2[] | null;
  interiorColumns: Vec2[];
  lights: RoomLightAnchor[];
}

/**
 * Compute bay-aligned perimeter rooms, corridor/core layout, interior partitions (strictly
 * aligned to facade piers so no partition crosses a window!), structural columns, and room light
 * anchors for any arbitrary building polygon.
 */
export function solveFloorplan(
  floor: FloorBandSpec,
  program: BuildingProgram,
  grammar: StyleGrammar,
  wallThickness: number,
  targetBayWidth: number,
  rng: SeededRandom
): FloorplanResult {
  const outer = floor.outer;
  const n = outer.length;
  const innerRing = offsetPolygonXZ(outer, wallThickness) ?? outer;
  const safePartitionPoly = offsetPolygonXZ(innerRing, 0.16);
  const bounds = polygonBounds2D(innerRing);
  const maxRoomDepth = Math.max(
    2.4,
    Math.min(grammar.interior.perimeterDepth, Math.min(bounds.width, bounds.depth) * 0.34)
  );
  const corridorRing = offsetPolygonXZ(innerRing, maxRoomDepth);

  const rooms: RoomInfo[] = [];
  const baysByEdge: BaySpan[][] = [];
  const partitions: PartitionSegment[] = [];
  const lights: RoomLightAnchor[] = [];

  const isCommercialFloor =
    floor.zone === 'mechanical'
      ? false
      : program.occupancy === 'commercial' ||
        (program.occupancy === 'mixed_use' && floor.floorIndex === 0);

  // Pick a deterministic stairwell bay on an alley/courtyard edge (never breaking street symmetry!)
  const stairEdgeIdx = grammar.composition.restrictStairwellOffsetToAlley
    ? floor.edgeExposures.findIndex((e) => e === 'alley' || e === 'courtyard')
    : floor.edgeExposures.findIndex(
        (e) => e === 'alley' || e === 'street_secondary' || e === 'courtyard'
      );

  for (let eIdx = 0; eIdx < n; eIdx++) {
    const a = outer[eIdx];
    const b = outer[(eIdx + 1) % n];
    const iA = innerRing[eIdx];
    const iB = innerRing[(eIdx + 1) % n];
    const exposure: EdgeExposure = floor.edgeExposures[eIdx] ?? 'street_primary';
    const edgeRole = floor.edgeRoles[eIdx] ?? 'standard';
    const edgeLen = edgeLength2D(a, b);
    const edgeBays: BaySpan[] = [];

    if (exposure === 'party_wall' || edgeRole === 'cheek' || edgeLen < 1.6) {
      baysByEdge.push(edgeBays);
      continue;
    }

    const dirX = (b[0] - a[0]) / edgeLen;
    const dirZ = (b[1] - a[1]) / edgeLen;
    const nIn = edgeInwardNormalXZ(a, b);

    // Leave clean solid corner piers so bays never collide at 90°/45° corners
    const isChamfer = isChamferCornerEdgeXZ(outer, eIdx);
    const zoneRule =
      floor.zone === 'base'
        ? grammar.zones.base
        : floor.zone === 'mechanical' && grammar.zones.mechanical
          ? grammar.zones.mechanical
          : floor.zone === 'crown' && grammar.zones.crown
            ? grammar.zones.crown
            : grammar.zones.shaft;
    const refOpenW =
      floor.zone === 'base' && edgeRole === 'center_focal'
        ? grammar.zones.shaft.openingWidth
        : zoneRule.openingWidth;
    const minBayW =
      grammar.wallSystem === 'curtain_wall' || floor.zone === 'mechanical'
        ? 1.4
        : Math.max(1.18, refOpenW * 0.86 + Math.min(0.42, zoneRule.minPierWidth));

    const cornerMargin =
      edgeRole === 'center_focal'
        ? Math.min(0.48, Math.max(wallThickness + 0.06, edgeLen * 0.055))
        : Math.min(0.9, Math.max(wallThickness + 0.18, edgeLen * 0.06));
    const usableLen = Math.max(0, edgeLen - cornerMargin * 2);

    // Never squash a window into an edge too narrow to fit a properly proportioned opening + piers!
    if (!isChamfer && usableLen < minBayW) {
      baysByEdge.push(edgeBays);
      continue;
    }

    const maxFitBays = Math.max(1, Math.floor(usableLen / minBayW));
    let bayCount: number;
    if (isChamfer && grammar.composition.chamferCornerBehavior === 'single_hero') {
      bayCount = 1;
    } else if (edgeRole === 'center_focal') {
      if (floor.zone === 'base') {
        if (edgeLen >= 9.2) {
          const approx = Math.max(3, Math.round(usableLen / targetBayWidth));
          bayCount = approx % 2 === 1 ? approx : approx + 1;
        } else if (edgeLen >= 5.6) {
          bayCount = 3; // Strictly centered entrance door flanked by symmetrical windows!
        } else if (edgeLen >= 3.6) {
          bayCount = 2; // 1 window + entrance door on compact insets
        } else {
          bayCount = 1;
        }
      } else {
        // Upper floors of recessed entry court / projecting pavilion: 2 crisp middle windows/balconies!
        bayCount =
          edgeLen >= 4.4 && edgeLen < 8.4
            ? 2
            : Math.max(1, Math.round(usableLen / targetBayWidth));
      }
      bayCount = Math.min(bayCount, maxFitBays);
    } else {
      bayCount = Math.min(maxFitBays, Math.max(1, Math.round(usableLen / targetBayWidth)));
    }
    const actualBayW = usableLen / bayCount;

    // Group 1-2 adjacent bays into rooms (commercial offices span 2-3 bays; residential 1-2 bays)
    const baysPerRoom =
      floor.zone === 'mechanical'
        ? bayCount
        : floor.floorIndex === 0 && isCommercialFloor
          ? Math.min(bayCount, 3)
          : isCommercialFloor
            ? 2
            : 2;

    let roomCursor = 0;
    while (roomCursor < bayCount) {
      const spanBays = Math.min(baysPerRoom, bayCount - roomCursor);
      const uStart = cornerMargin + roomCursor * actualBayW;
      const uEnd = cornerMargin + (roomCursor + spanBays) * actualBayW;

      let roomType: RoomType;
      if (floor.zone === 'mechanical') {
        roomType = 'mechanical';
      } else if (eIdx === stairEdgeIdx && roomCursor === 0 && floor.floorIndex > 0) {
        roomType = 'stairwell';
      } else if (floor.floorIndex === 0) {
        const isLobbyEdge = eIdx === floor.primaryEntranceEdgeIndex;
        roomType =
          isCommercialFloor
            ? roomCursor === 0 && isLobbyEdge
              ? 'lobby'
              : 'retail'
            : roomCursor === 0 && isLobbyEdge
              ? 'lobby'
              : 'apartment_living';
      } else if (isCommercialFloor) {
        roomType = 'office';
      } else {
        roomType = rng.chance(0.55) ? 'apartment_living' : 'apartment_bedroom';
      }

      const roomId = `f${floor.floorIndex}_e${eIdx}_r${rooms.length}`;
      const isLit =
        roomType === 'lobby' || roomType === 'retail'
          ? rng.chance(Math.min(0.95, grammar.interior.litRoomProbability + 0.35))
          : roomType === 'stairwell'
            ? rng.chance(0.85)
            : roomType === 'mechanical'
              ? rng.chance(0.2)
              : rng.chance(grammar.interior.litRoomProbability);

      // Compute room quad inside the inner wall ring
      const t0 = uStart / edgeLen;
      const t1 = uEnd / edgeLen;
      const w0: Vec2 = [iA[0] + (iB[0] - iA[0]) * t0, iA[1] + (iB[1] - iA[1]) * t0];
      const w1: Vec2 = [iA[0] + (iB[0] - iA[0]) * t1, iA[1] + (iB[1] - iA[1]) * t1];

      const dRoom = Math.min(maxRoomDepth, 4.8);
      const back0: Vec2 = [w0[0] + nIn[0] * dRoom, w0[1] + nIn[1] * dRoom];
      const back1: Vec2 = [w1[0] + nIn[0] * dRoom, w1[1] + nIn[1] * dRoom];

      const center: Vec2 = [
        (w0[0] + w1[0] + back0[0] + back1[0]) * 0.25,
        (w0[1] + w1[1] + back0[1] + back1[1]) * 0.25,
      ];

      if (pointInPolygonWithHoles(center, innerRing, floor.holes)) {
        rooms.push({
          id: roomId,
          floor: floor.floorIndex,
          type: roomType,
          polygon: [w0, w1, back1, back0],
          center,
          isLit,
          edgeIndex: eIdx,
        });

        // Interior partition walls (placed strictly at pier boundaries uStart/uEnd & strictly inside safePartitionPoly!)
        if (program.generateInteriors && floor.zone !== 'mechanical' && safePartitionPoly) {
          const w0In: Vec2 = [w0[0] + nIn[0] * 0.18, w0[1] + nIn[1] * 0.18];
          const w1In: Vec2 = [w1[0] + nIn[0] * 0.18, w1[1] + nIn[1] * 0.18];

          // Pick the deepest room partition depth that stays strictly inside the non-convex interior polygon
          let safeBack0: Vec2 | null = null;
          let safeBack1: Vec2 | null = null;
          for (const frac of [1.0, 0.78, 0.58, 0.42, 0.28]) {
            const dTry = dRoom * frac;
            if (dTry < 1.1) break;
            const c0: Vec2 = [w0[0] + nIn[0] * dTry, w0[1] + nIn[1] * dTry];
            const c1: Vec2 = [w1[0] + nIn[0] * dTry, w1[1] + nIn[1] * dTry];
            if (
              segmentStrictlyInside(w0In, c0, safePartitionPoly, floor.holes) &&
              segmentStrictlyInside(w1In, c1, safePartitionPoly, floor.holes) &&
              segmentStrictlyInside(c0, c1, safePartitionPoly, floor.holes)
            ) {
              safeBack0 = c0;
              safeBack1 = c1;
              break;
            }
          }

          if (safeBack0 && safeBack1) {
            // Side partition between rooms (skipping first room edge near corner so corners stay open)
            if (roomCursor > 0 && segmentStrictlyInside(w0In, safeBack0, safePartitionPoly, floor.holes)) {
              partitions.push({ a: w0In, b: safeBack0 });
            }
            // Back corridor partition wall (with a doorway gap in the middle!)
            const backLen = edgeLength2D(safeBack0, safeBack1);
            if (backLen > 2.2) {
              const bx = (safeBack1[0] - safeBack0[0]) / backLen;
              const bz = (safeBack1[1] - safeBack0[1]) / backLen;
              const gapHalf = 0.52;
              const mid = backLen * 0.5;
              const seg1B: Vec2 = [safeBack0[0] + bx * (mid - gapHalf), safeBack0[1] + bz * (mid - gapHalf)];
              const seg2A: Vec2 = [safeBack0[0] + bx * (mid + gapHalf), safeBack0[1] + bz * (mid + gapHalf)];
              if (segmentStrictlyInside(safeBack0, seg1B, safePartitionPoly, floor.holes)) {
                partitions.push({ a: safeBack0, b: seg1B });
              }
              if (segmentStrictlyInside(seg2A, safeBack1, safePartitionPoly, floor.holes)) {
                partitions.push({ a: seg2A, b: safeBack1 });
              }
            } else if (segmentStrictlyInside(safeBack0, safeBack1, safePartitionPoly, floor.holes)) {
              partitions.push({ a: safeBack0, b: safeBack1 });
            }
          }
        }

        // Room ceiling light anchor (only inside valid interior space)
        const isWarm =
          roomType === 'apartment_living' ||
          roomType === 'apartment_bedroom' ||
          roomType === 'lobby' ||
          roomType === 'retail';
        const lightCol = isWarm
          ? grammar.interior.warmLightColor
          : grammar.interior.coolLightColor;
        const lightPos: Vec2 = [
          (w0[0] + w1[0]) * 0.5 + nIn[0] * Math.min(2.1, dRoom * 0.45),
          (w0[1] + w1[1]) * 0.5 + nIn[1] * Math.min(2.1, dRoom * 0.45),
        ];

        if (pointInPolygonWithHoles(lightPos, safePartitionPoly ?? innerRing, floor.holes)) {
          lights.push({
            roomId,
            floor: floor.floorIndex,
            roomType,
            position: [lightPos[0], floor.elevation + floor.height - 0.35, lightPos[1]],
            color: lightCol,
            intensity: roomType === 'retail' || roomType === 'lobby' ? 2.4 : isCommercialFloor ? 1.8 : 1.5,
            radius: Math.max(4.5, dRoom * 1.4),
            isLit,
          });
        }
      }

      for (let k = 0; k < spanBays; k++) {
        const bIdx = roomCursor + k;
        const u0 = cornerMargin + bIdx * actualBayW;
        const u1 = u0 + actualBayW;
        edgeBays.push({
          edgeIndex: eIdx,
          bayIndex: bIdx,
          u0,
          u1,
          centerU: (u0 + u1) * 0.5,
          width: actualBayW,
          roomId,
          roomType,
          roomIsLit: isLit,
        });
      }

      roomCursor += spanBays;
    }

    baysByEdge.push(edgeBays);
  }

  // Vertical circulation core (stairs + elevator shaft) placed safely inside interior
  let corePolygon: Vec2[] | null = null;
  if (program.generateInteriors) {
    const coreAnchor = corridorRing ? polygonCentroid2D(corridorRing) : polygonCentroid2D(innerRing);
    const coreW = Math.min(4.2, Math.max(2.4, bounds.width * 0.2));
    const coreD = Math.min(3.4, Math.max(2.2, bounds.depth * 0.2));
    const candidate: Vec2[] = [
      [coreAnchor[0] - coreW * 0.5, coreAnchor[1] - coreD * 0.5],
      [coreAnchor[0] - coreW * 0.5, coreAnchor[1] + coreD * 0.5],
      [coreAnchor[0] + coreW * 0.5, coreAnchor[1] + coreD * 0.5],
      [coreAnchor[0] + coreW * 0.5, coreAnchor[1] - coreD * 0.5],
    ];
    const safeInner = offsetPolygonXZ(innerRing, 1.4);
    if (
      safeInner &&
      candidate.every((p, idx) =>
        segmentStrictlyInside(p, candidate[(idx + 1) % candidate.length], safeInner, floor.holes)
      )
    ) {
      corePolygon = candidate;
    }
  }

  // Structural interior columns visible through commercial glazing & double-height lobbies
  const interiorColumns: Vec2[] = [];
  if (program.generateInteriors) {
    const spacing = grammar.interior.interiorColumnSpacing;
    const colZone = offsetPolygonXZ(innerRing, 1.25);
    if (colZone) {
      const cb = polygonBounds2D(colZone);
      for (let x = cb.minX + spacing * 0.5; x < cb.maxX; x += spacing) {
        for (let z = cb.minZ + spacing * 0.5; z < cb.maxZ; z += spacing) {
          const pt: Vec2 = [x, z];
          if (!pointInPolygonWithHoles(pt, colZone, floor.holes)) continue;
          if (corePolygon && pointInPolygonWithHoles(pt, corePolygon)) continue;
          interiorColumns.push(pt);
        }
      }
    }
  }

  return {
    rooms,
    baysByEdge,
    partitions,
    corePolygon,
    interiorColumns,
    lights,
  };
}

function segmentsCrossStrict(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const cross = (u: Vec2, v: Vec2, w: Vec2) =>
    (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return (
    ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
    ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6))
  );
}

/**
 * Verify that an entire 2D line segment `a -> b` stays strictly inside `poly` (and outside all `holes`)
 * without crossing any concave boundary edge or courtyard notch.
 */
function segmentStrictlyInside(
  a: Vec2,
  b: Vec2,
  poly: readonly Vec2[],
  holes: readonly (readonly Vec2[])[]
): boolean {
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const pt: Vec2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    if (!pointInPolygonWithHoles(pt, poly, holes)) return false;
  }
  for (let i = 0; i < poly.length; i++) {
    if (segmentsCrossStrict(a, b, poly[i], poly[(i + 1) % poly.length])) return false;
  }
  for (const hole of holes) {
    for (let i = 0; i < hole.length; i++) {
      if (segmentsCrossStrict(a, b, hole[i], hole[(i + 1) % hole.length])) return false;
    }
  }
  return true;
}
