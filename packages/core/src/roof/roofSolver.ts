import {
  edgeLength2D,
  edgeOutwardNormalXZ,
  ensureHoleWinding,
  ensureOuterWinding,
  isConvexVertexXZ,
  offsetPolygonXZ,
  polygonBounds2D,
} from '../math/polygon.js';
import { MeshBuilder } from '../geometry/meshBuilder.js';
import { ARCHITECTURAL_PROFILES } from '../geometry/profiles.js';
import {
  solveWeightedStraightSkeleton,
  type SkeletonRingInput,
} from './straightSkeleton.js';
import type { EdgeExposure, ParapetStyle, RoofType, Vec2, Vec3 } from '../schema/index.js';

export interface DormerSocket {
  position: Vec3;
  outwardNormal: Vec2;
  edgeLength: number;
}

export interface RoofSolveOptions {
  roofType: RoofType;
  baseY: number;
  pitchDeg: number;
  mansardLowerPitchDeg?: number;
  parapetHeight: number;
  eaveOverhang: number;
  wallThickness: number;
  edgeExposures?: readonly EdgeExposure[];
  parapetStyle?: ParapetStyle;
}

export interface RoofSolveResult {
  roofBuilder: MeshBuilder;
  trimBuilder: MeshBuilder;
  deckBuilder: MeshBuilder;
  metalBuilder: MeshBuilder;
  wallFillBuilder: MeshBuilder;
  peakY: number;
  dormerSockets: DormerSocket[];
  /** Usable flat roof polygon (for rooftop props / HVAC / water towers / pergolas). */
  flatCapPolygon: Vec2[] | null;
  flatCapElevation: number;
}

/**
 * Polygon-native roof solver supporting flat parapet, rooftop amenity decks, mansard (with dormer
 * sockets), hip, and gable roofs on arbitrary non-rectangular footprints (L, U, T, chamfered, courtyard).
 */
export function solvePolygonRoof(
  outerInput: readonly Vec2[],
  holesInput: readonly (readonly Vec2[])[],
  options: RoofSolveOptions
): RoofSolveResult {
  const roofBuilder = new MeshBuilder();
  const trimBuilder = new MeshBuilder();
  const deckBuilder = new MeshBuilder();
  const metalBuilder = new MeshBuilder();
  const wallFillBuilder = new MeshBuilder();
  const dormerSockets: DormerSocket[] = [];

  const outer = ensureOuterWinding(outerInput).outer;
  const exposures = options.edgeExposures ?? outer.map(() => 'street_primary' as EdgeExposure);
  const { baseY, parapetHeight, wallThickness, roofType } = options;

  // --- 1. FLAT PARAPET or ROOFTOP AMENITY DECK ---
  const roofSlabOuter = offsetPolygonXZ(outer, 0.04) ?? outer;
  if (roofType === 'flat_parapet' || roofType === 'rooftop_deck') {
    const roofTopY = baseY + 0.03;
    roofBuilder.addPolygonSlab(roofSlabOuter, baseY - 0.05, roofTopY, holesInput);

    const pThick = Math.max(0.24, Math.min(wallThickness * 0.85, 0.42));
    const innerRing = offsetPolygonXZ(outer, pThick);

    if (roofType === 'flat_parapet') {
      const parapetStyle: ParapetStyle = options.parapetStyle ?? 'flat_coping';
      const pTop = baseY + parapetHeight;
      let maxParapetY = pTop + 0.18;
      const nonPartyMask = exposures.map((e) => e !== 'party_wall');

      if (innerRing) {
        // Base continuous parapet wall around outer ring
        for (let i = 0; i < outer.length; i++) {
          const j = (i + 1) % outer.length;
          wallFillBuilder.addThickWallWithOpenings(
            outer[i],
            outer[j],
            innerRing[i],
            innerRing[j],
            baseY,
            pTop,
            [],
            { includeTop: true }
          );
        }
        // Coping sweep along top of base parapet (flush on party walls, projecting slightly on exposed faces)
        trimBuilder.sweepProfileAlongRing(outer, pTop - 0.02, ARCHITECTURAL_PROFILES.coping_flat);

        // Add shaped parapet silhouette & 3D brick frieze relief on street-facing edges!
        for (let i = 0; i < outer.length; i++) {
          const exp = exposures[i] ?? 'street_primary';
          if (exp === 'party_wall' || exp === 'alley') continue;
          const a = outer[i];
          const b = outer[(i + 1) % outer.length];
          const eLen = edgeLength2D(a, b);
          if (eLen < 3.0) continue;

          const dirX = (b[0] - a[0]) / eLen;
          const dirZ = (b[1] - a[1]) / eLen;
          const nOut = edgeOutwardNormalXZ(a, b);
          const nIn: Vec2 = [-nOut[0], -nOut[1]];

          const addParapetBlock = (
            u0: number,
            u1: number,
            y0: number,
            y1: number,
            depthIn: number,
            projOut: number,
            target: MeshBuilder
          ) => {
            if (u1 <= u0 + 0.12 || y1 <= y0 + 0.02) return;
            const p0: Vec2 = [a[0] + dirX * u0 + nOut[0] * projOut, a[1] + dirZ * u0 + nOut[1] * projOut];
            const p1: Vec2 = [a[0] + dirX * u1 + nOut[0] * projOut, a[1] + dirZ * u1 + nOut[1] * projOut];
            const p2: Vec2 = [a[0] + dirX * u1 + nIn[0] * depthIn, a[1] + dirZ * u1 + nIn[1] * depthIn];
            const p3: Vec2 = [a[0] + dirX * u0 + nIn[0] * depthIn, a[1] + dirZ * u0 + nIn[1] * depthIn];
            target.addPolygonSlab([p0, p1, p2, p3], y0, y1, [], true, true);
          };

          if (parapetStyle === 'corbeled_brick_frieze') {
            // 3 staggered projecting brick corbel courses + framed recessed brick frieze panels
            const friezeBaseY = baseY + 0.14;
            addParapetBlock(0.12, eLen - 0.12, pTop - 0.18, pTop - 0.09, 0.02, 0.09, wallFillBuilder);
            addParapetBlock(0.12, eLen - 0.12, pTop - 0.27, pTop - 0.18, 0.02, 0.055, wallFillBuilder);
            addParapetBlock(0.12, eLen - 0.12, friezeBaseY, friezeBaseY + 0.08, 0.02, 0.055, wallFillBuilder);
            // Vertical brick pilaster dividers creating recessed rectangular frieze panels
            const panelCount = Math.max(2, Math.floor((eLen - 0.6) / 2.2));
            const stepU = (eLen - 0.4) / panelCount;
            for (let k = 0; k <= panelCount; k++) {
              const u = 0.2 + k * stepU;
              addParapetBlock(u - 0.14, u + 0.14, friezeBaseY + 0.06, pTop - 0.25, 0.02, 0.05, wallFillBuilder);
            }
          } else if (parapetStyle === 'stepped_center_tablet' && exp === 'street_primary') {
            // Classic 1900s–1920s Main Street raised stepped center parapet + stone coping caps!
            const centerW = Math.min(eLen * 0.42, Math.max(2.6, eLen * 0.36));
            const shoulderW = Math.min(eLen * 0.68, centerW + 2.4);
            const midU = eLen * 0.5;
            const shH = 0.36;
            const ctrH = 0.78;
            // Mid stepped shoulder
            addParapetBlock(midU - shoulderW * 0.5, midU + shoulderW * 0.5, pTop - 0.02, pTop + shH, pThick, 0.01, wallFillBuilder);
            addParapetBlock(midU - shoulderW * 0.5 - 0.06, midU + shoulderW * 0.5 + 0.06, pTop + shH, pTop + shH + 0.11, pThick + 0.05, 0.07, trimBuilder);
            // Raised center pediment/tablet
            addParapetBlock(midU - centerW * 0.5, midU + centerW * 0.5, pTop + shH - 0.02, pTop + ctrH, pThick, 0.02, wallFillBuilder);
            addParapetBlock(midU - centerW * 0.5 - 0.08, midU + centerW * 0.5 + 0.08, pTop + ctrH, pTop + ctrH + 0.13, pThick + 0.06, 0.09, trimBuilder);
            // Framed recessed stone/brick tablet border on front face of raised center
            addParapetBlock(midU - centerW * 0.34, midU + centerW * 0.34, pTop + 0.16, pTop + ctrH - 0.14, 0.02, 0.06, trimBuilder);
            // Subtle lower brick corbel band along full street width
            addParapetBlock(0.15, eLen - 0.15, baseY + 0.18, baseY + 0.28, 0.02, 0.06, wallFillBuilder);
            maxParapetY = Math.max(maxParapetY, pTop + ctrH + 0.16);
          } else if (parapetStyle === 'crenellated_piers') {
            // Rhythmic projecting brick parapet piers capped with limestone blocks (1920s commercial block!)
            const pierCount = Math.max(3, Math.round(eLen / 2.9) + 1);
            const pierH = 0.44;
            for (let k = 0; k < pierCount; k++) {
              const u = 0.32 + (k / Math.max(1, pierCount - 1)) * (eLen - 0.64);
              addParapetBlock(u - 0.32, u + 0.32, baseY + 0.1, pTop + pierH, pThick, 0.06, wallFillBuilder);
              addParapetBlock(u - 0.38, u + 0.38, pTop + pierH, pTop + pierH + 0.11, pThick + 0.05, 0.1, trimBuilder);
            }
            addParapetBlock(0.15, eLen - 0.15, baseY + 0.16, baseY + 0.25, 0.02, 0.045, wallFillBuilder);
            maxParapetY = Math.max(maxParapetY, pTop + pierH + 0.14);
          }
        }
      }
      void nonPartyMask;
      const flatCap = offsetPolygonXZ(outer, pThick + 0.6) ?? innerRing ?? outer;
      return {
        roofBuilder,
        trimBuilder,
        deckBuilder,
        metalBuilder,
        wallFillBuilder,
        peakY: maxParapetY,
        dormerSockets,
        flatCapPolygon: flatCap,
        flatCapElevation: roofTopY,
      };
    } else {
      // Rooftop amenity deck: low curb + sleek architectural guardrail + wood/paver deck surface
      const curbH = 0.28;
      const railH = 1.15;
      const deckTopY = roofTopY + 0.08;
      if (innerRing) {
        for (let i = 0; i < outer.length; i++) {
          const j = (i + 1) % outer.length;
          wallFillBuilder.addThickWallWithOpenings(
            outer[i],
            outer[j],
            innerRing[i],
            innerRing[j],
            baseY,
            baseY + curbH,
            [],
            { includeTop: true }
          );
        }
        trimBuilder.sweepProfileAlongRing(outer, baseY + curbH - 0.02, ARCHITECTURAL_PROFILES.coping_flat);
        // Decking surface raised cleanly above the waterproof roof membrane inside the curb
        const deckRing = offsetPolygonXZ(innerRing, 0.02) ?? innerRing;
        deckBuilder.addPolygonSlab(deckRing, roofTopY, deckTopY, holesInput, false, true);
        // Guardrail posts + top/mid rails along non-party edges (party walls get full privacy parapet)
        buildDeckRailing(outer, exposures, baseY + curbH, railH, metalBuilder, wallFillBuilder);
      }
      const flatCap = offsetPolygonXZ(outer, pThick + 0.85) ?? innerRing ?? outer;
      return {
        roofBuilder,
        trimBuilder,
        deckBuilder,
        metalBuilder,
        wallFillBuilder,
        peakY: baseY + curbH + railH,
        dormerSockets,
        flatCapPolygon: flatCap,
        flatCapElevation: deckTopY,
      };
    }
  }

  // --- 2. MANSARD ROOF (Two-tier steep lower skirt + flat upper cap + dormer sockets!) ---
  if (roofType === 'mansard') {
    const overhang = Math.min(options.eaveOverhang, 0.55);
    const eaveRing =
      offsetPolygonXZ(
        outer,
        exposures.map((e) => (e === 'party_wall' ? 0 : -overhang))
      ) ?? outer;
    const steepPitchRad = ((options.mansardLowerPitchDeg ?? 72) * Math.PI) / 180;
    const mansardH = 2.85;
    const insetDist = mansardH / Math.tan(steepPitchRad);
    const crownRing = offsetPolygonXZ(outer, insetDist);
    const nonPartyMask = exposures.map((e) => e !== 'party_wall');

    // Base slab & eave cornice (inset inside exterior cladding, strictly above top-floor ceiling)
    roofBuilder.addPolygonSlab(roofSlabOuter, baseY - 0.05, baseY, holesInput);
    trimBuilder.sweepProfileAlongRing(eaveRing, baseY, ARCHITECTURAL_PROFILES.eave_fascia, nonPartyMask);

    if (crownRing && crownRing.length === eaveRing.length) {
      const yCrown = baseY + mansardH;
      // Sloped mansard lower faces
      for (let i = 0; i < eaveRing.length; i++) {
        const j = (i + 1) % eaveRing.length;
        const a0 = eaveRing[i];
        const b0 = eaveRing[j];
        const a1 = crownRing[i];
        const b1 = crownRing[j];
        roofBuilder.addQuad(
          [a0[0], baseY, a0[1]],
          [b0[0], baseY, b0[1]],
          [b1[0], yCrown, b1[1]],
          [a1[0], yCrown, a1[1]]
        );
        // Standing seam ribs along each mansard slope for crisp hyper-detail!
        const eLen = edgeLength2D(a0, b0);
        const seamCount = Math.max(2, Math.floor(eLen / 0.85));
        const nOut = edgeOutwardNormalXZ(a0, b0);
        for (let s = 1; s < seamCount; s++) {
          const t = s / seamCount;
          const bx = a0[0] + (b0[0] - a0[0]) * t;
          const bz = a0[1] + (b0[1] - a0[1]) * t;
          const tx = a1[0] + (b1[0] - a1[0]) * t;
          const tz = a1[1] + (b1[1] - a1[1]) * t;
          addSlopedRib(metalBuilder, [bx, baseY, bz], [tx, yCrown, tz], nOut, 0.035, 0.045);
        }

        // Emit Dormer sockets along street/courtyard faces wide enough to host dormers
        const exp = exposures[i] ?? 'street_primary';
        if (exp !== 'party_wall' && eLen >= 3.4) {
          const dormerCount = Math.max(1, Math.floor(eLen / 3.4));
          for (let d = 0; d < dormerCount; d++) {
            const t = (d + 0.5) / dormerCount;
            const px = a0[0] + (b0[0] - a0[0]) * t;
            const pz = a0[1] + (b0[1] - a0[1]) * t;
            const midX = px + (a1[0] + (b1[0] - a1[0]) * t - px) * 0.25;
            const midZ = pz + (a1[1] + (b1[1] - a1[1]) * t - pz) * 0.25;
            dormerSockets.push({
              position: [midX, baseY + 0.25, midZ],
              outwardNormal: nOut,
              edgeLength: eLen / dormerCount,
            });
          }
        }
      }

      // Upper mansard crest molding & flat roof cap
      trimBuilder.sweepProfileAlongRing(crownRing, yCrown - 0.02, ARCHITECTURAL_PROFILES.coping_flat);
      roofBuilder.addPolygonSlab(crownRing, yCrown - 0.16, yCrown, [], true, false);

      return {
        roofBuilder,
        trimBuilder,
        deckBuilder,
        metalBuilder,
        wallFillBuilder,
        peakY: yCrown + 0.2,
        dormerSockets,
        flatCapPolygon: offsetPolygonXZ(crownRing, 0.5) ?? crownRing,
        flatCapElevation: yCrown,
      };
    }
  }

  // --- 3. HIP & GABLE ROOFS (Exact Event-Driven 2D Weighted Straight Skeleton) ---
  const overhang = Math.min(options.eaveOverhang, 0.65);
  const nonPartyMask = exposures.map((e) => e !== 'party_wall');
  const hasPartyWall = exposures.includes('party_wall');
  const startRing =
    offsetPolygonXZ(
      outer,
      exposures.map((e) => (e === 'party_wall' ? 0 : -overhang))
    ) ?? outer;
  const startHoles = holesInput
    .map((h) => ensureHoleWinding(h))
    .map((h) => offsetPolygonXZ(h, -Math.min(overhang, 0.35)) ?? h);

  // Architectural roof height guardrail: automatically shallow pitch on wide urban footprints
  // and hard-cap total roof rise at `maxRoofHeight` (truncating cleanly to a deck-on-hip if needed)
  // so wide commercial/apartment buildings never sprout oversized barn-pyramid roofs!
  const bounds = polygonBounds2D(startRing);
  const maxRoofHeight = 3.2;
  const minPitchRad = (15 * Math.PI) / 180;
  const desiredPitchRad = (Math.min(options.pitchDeg, 42) * Math.PI) / 180;
  const approxHalfSpan = Math.max(2.5, Math.min(bounds.width, bounds.depth) * 0.5);
  const spanFittedPitchRad = Math.atan2(maxRoofHeight, approxHalfSpan);
  const effectivePitchRad = Math.min(desiredPitchRad, Math.max(minPitchRad, spanFittedPitchRad));
  const tanPitch = Math.tan(effectivePitchRad);

  // Base attic slab & eave soffit/fascia (inset inside exterior cladding, strictly above ceiling)
  roofBuilder.addPolygonSlab(roofSlabOuter, baseY - 0.05, baseY, holesInput);
  trimBuilder.sweepProfileAlongRing(startRing, baseY, ARCHITECTURAL_PROFILES.eave_fascia, nonPartyMask);
  // Soffit underside closing the eave overhang (skip hole subtraction when flush with a party wall)
  if (overhang > 0.05 && !hasPartyWall) {
    roofBuilder.addPolygonSlab(startRing, baseY - 0.08, baseY, [outer.slice().reverse()], true, false);
  }

  // Choose vertical gable ends cleanly: only convex wing-tip end edges (never reflex courtyard walls!)
  const edgeSpeeds: number[] = startRing.map((_, i) => {
    if (roofType !== 'gable') return 1.0;
    const n = startRing.length;
    const isParty = exposures[i] === 'party_wall';
    if (isParty) return 0.0;

    const bothConvex = isConvexVertexXZ(startRing, i) && isConvexVertexXZ(startRing, (i + 1) % n);
    if (!bothConvex) return 1.0;

    const eLen = edgeLength2D(startRing[i], startRing[(i + 1) % n]);
    // On a rectangle, the 2 shorter sides are gable ends; on L/U/T shapes, the narrow wing tips are gable ends
    const maxGableLen = Math.min(bounds.width, bounds.depth) * 0.92 + 0.5;
    if (n === 4) {
      const adjPrev = edgeLength2D(startRing[(i - 1 + n) % n], startRing[i]);
      const adjNext = edgeLength2D(startRing[(i + 1) % n], startRing[(i + 2) % n]);
      return eLen <= Math.min(adjPrev, adjNext) + 0.05 ? 0.0 : 1.0;
    }
    return eLen <= maxGableLen ? 0.0 : 1.0;
  });

  // Ensure at least two sloped edges exist and never make two adjacent edges both vertical gables
  for (let i = 0; i < edgeSpeeds.length; i++) {
    const next = (i + 1) % edgeSpeeds.length;
    if (edgeSpeeds[i] === 0 && edgeSpeeds[next] === 0) {
      edgeSpeeds[next] = 1.0;
    }
  }
  if (edgeSpeeds.filter((s) => s > 0).length < 2) {
    edgeSpeeds.fill(1.0);
  }

  const skeletonInputs: SkeletonRingInput[] = [
    { pts: startRing, speeds: edgeSpeeds },
    ...startHoles.map((h) => ({ pts: h, speeds: h.map(() => 1.0) })),
  ];

  const skel = solveWeightedStraightSkeleton(
    skeletonInputs,
    baseY,
    tanPitch,
    roofBuilder,
    wallFillBuilder,
    maxRoofHeight
  );

  // Add crisp metal ridge cap bars along every emitted skeleton ridge
  for (const [rA, rB] of skel.ridges) {
    addSlopedRib(metalBuilder, rA, rB, [0, 0], 0.075, 0.075);
  }

  // Close any height-capped deck-on-hip tops with flat membrane slab + swept metal coping!
  let flatCapPolygon: Vec2[] | null = null;
  if (skel.truncatedCaps.length > 0) {
    const capOuterRings = skel.truncatedCaps.filter((r) => {
      // Only cap outer-wound rings (holes are subtracted if nested)
      let a = 0;
      for (let i = 0; i < r.length; i++) {
        const j = (i + 1) % r.length;
        a += r[i][0] * r[j][1] - r[j][0] * r[i][1];
      }
      return a < 0;
    });
    const capHoleRings = skel.truncatedCaps.filter((r) => !capOuterRings.includes(r));
    for (const cap of capOuterRings) {
      roofBuilder.addPolygonSlab(cap, skel.peakY - 0.14, skel.peakY, capHoleRings, true, false);
      trimBuilder.sweepProfileAlongRing(cap, skel.peakY - 0.02, ARCHITECTURAL_PROFILES.coping_flat);
    }
    if (capOuterRings.length > 0) {
      flatCapPolygon = offsetPolygonXZ(capOuterRings[0], 0.45) ?? capOuterRings[0];
    }
  }

  return {
    roofBuilder,
    trimBuilder,
    deckBuilder,
    metalBuilder,
    wallFillBuilder,
    peakY: skel.peakY,
    dormerSockets,
    flatCapPolygon,
    flatCapElevation: skel.peakY,
  };
}

/** Add a crisp 3D standing-seam rib or ridge cap along segment `p0 -> p1`. */
function addSlopedRib(
  builder: MeshBuilder,
  p0: Vec3,
  p1: Vec3,
  outwardXZ: Vec2,
  halfWidth: number,
  height: number
): void {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  // Side vector perpendicular to rib axis in horizontal plane
  const hLen = Math.hypot(dx, dz) || 1;
  const sx = (-dz / hLen) * halfWidth;
  const sz = (dx / hLen) * halfWidth;
  const ox = outwardXZ[0] * height;
  const oz = outwardXZ[1] * height;
  const oy = height;

  const aL: Vec3 = [p0[0] - sx, p0[1], p0[2] - sz];
  const aR: Vec3 = [p0[0] + sx, p0[1], p0[2] + sz];
  const bL: Vec3 = [p1[0] - sx, p1[1], p1[2] - sz];
  const bR: Vec3 = [p1[0] + sx, p1[1], p1[2] + sz];

  const aLT: Vec3 = [aL[0] + ox * 0.5, aL[1] + oy, aL[2] + oz * 0.5];
  const aRT: Vec3 = [aR[0] + ox * 0.5, aR[1] + oy, aR[2] + oz * 0.5];
  const bLT: Vec3 = [bL[0] + ox * 0.5, bL[1] + oy, bL[2] + oz * 0.5];
  const bRT: Vec3 = [bR[0] + ox * 0.5, bR[1] + oy, bR[2] + oz * 0.5];

  builder.addQuad(aLT, aRT, bRT, bLT);
  builder.addQuad(aL, aLT, bLT, bL);
  builder.addQuad(aRT, aR, bR, bRT);
}

/** Build detailed metal posts, rails, and top handrail around an exposed rooftop deck perimeter. */
export function buildDeckRailing(
  outer: readonly Vec2[],
  exposures: readonly EdgeExposure[],
  baseY: number,
  railHeight: number,
  metalBuilder: MeshBuilder,
  wallBuilder: MeshBuilder
): void {
  const insetRing = offsetPolygonXZ(outer, 0.14) ?? outer;
  for (let i = 0; i < insetRing.length; i++) {
    const j = (i + 1) % insetRing.length;
    const a = insetRing[i];
    const b = insetRing[j];
    const exp = exposures[i] ?? 'street_primary';
    if (exp === 'party_wall') {
      // Party wall side gets a solid privacy parapet instead of an open rail
      wallBuilder.addPartitionWall(a, b, baseY, baseY + railHeight + 0.35, 0.24);
      continue;
    }

    const len = edgeLength2D(a, b);
    if (len < 0.3) continue;

    // Top handrail + mid rail + bottom rail
    metalBuilder.addPartitionWall(a, b, baseY + railHeight - 0.055, baseY + railHeight, 0.06);
    metalBuilder.addPartitionWall(a, b, baseY + railHeight * 0.52, baseY + railHeight * 0.55, 0.03);
    metalBuilder.addPartitionWall(a, b, baseY + 0.08, baseY + 0.11, 0.03);

    // Vertical balusters every 0.18m + heavier structural posts every ~1.8m
    const posts = Math.max(2, Math.round(len / 1.6));
    for (let p = 0; p <= posts; p++) {
      const t = p / posts;
      const px = a[0] + (b[0] - a[0]) * t;
      const pz = a[1] + (b[1] - a[1]) * t;
      metalBuilder.addBox(px - 0.03, baseY, pz - 0.03, px + 0.03, baseY + railHeight, pz + 0.03);
    }
    const balusters = Math.max(2, Math.floor(len / 0.22));
    for (let k = 1; k < balusters; k++) {
      const t = k / balusters;
      const px = a[0] + (b[0] - a[0]) * t;
      const pz = a[1] + (b[1] - a[1]) * t;
      metalBuilder.addBox(px - 0.01, baseY + 0.08, pz - 0.01, px + 0.01, baseY + railHeight - 0.05, pz + 0.01);
    }
  }
}
