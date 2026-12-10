import type { CompiledBuilding, Vec2 } from '../schema/index.js';

export interface BuildingConstructionTier {
  /** Exact CCW local XZ polygon of this structural massing tier. */
  readonly footprint: Vec2[];
  /** Local Y base elevation of this tier (meters). */
  readonly baseY: number;
  /** Local Y top elevation of this tier's vertical walls (meters). */
  readonly topY: number;
  /** Average floor-to-floor height inside this tier (meters). */
  readonly floorHeight: number;
  /** Number of stories grouped into this tier. */
  readonly floorCount: number;
  /** Dominant facade zone of this tier. */
  readonly zone: 'base' | 'shaft' | 'crown' | 'mechanical';
  /** Optional pitched roof ridge height above `topY` (meters, > 0 on gabled/hip/mansard top tiers). */
  readonly pitchedRoofHeight: number;
}

function polygonsMatch(a: readonly Vec2[], b: readonly Vec2[], tol = 0.18): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (Math.hypot(a[i][0] - b[i][0], a[i][1] - b[i][1]) > tol) {
      return false;
    }
  }
  return true;
}

/**
 * Extracts ordered structural massing tiers from a `CompiledBuilding` so city simulators
 * can drive multi-phase construction animations (foundation, framing, slabs, cranes,
 * scaffolding, cladding) aligned 1:1 to the finished building's exact footprint and setbacks.
 */
export function extractBuildingConstructionTiers(
  building: CompiledBuilding
): BuildingConstructionTier[] {
  const floors = [...building.floors].sort((a, b) => a.elevation - b.elevation);
  if (floors.length === 0) {
    const outer = building.program.footprint.outer.map(([x, z]): Vec2 => [x, z]);
    const topY = Math.max(3.0, building.bounds.max[1]);
    return [
      {
        footprint: outer,
        baseY: Math.max(0, building.bounds.min[1]),
        topY,
        floorHeight: topY,
        floorCount: 1,
        zone: 'base',
        pitchedRoofHeight: 0,
      },
    ];
  }

  interface MutableTier {
    footprint: Vec2[];
    baseY: number;
    topY: number;
    floorCount: number;
    zone: 'base' | 'shaft' | 'crown' | 'mechanical';
  }

  const rawTiers: MutableTier[] = [];
  for (const f of floors) {
    if (f.outer.length < 3) continue;
    const fTop = f.elevation + Math.max(2.0, f.height);
    const prev = rawTiers[rawTiers.length - 1];
    if (
      prev &&
      Math.abs(f.elevation - prev.topY) < 0.35 &&
      polygonsMatch(prev.footprint, f.outer)
    ) {
      prev.topY = Math.max(prev.topY, fTop);
      prev.floorCount += 1;
      prev.zone = f.zone;
    } else {
      rawTiers.push({
        footprint: f.outer.map(([x, z]): Vec2 => [x, z]),
        baseY: Math.max(0, f.elevation),
        topY: fTop,
        floorCount: 1,
        zone: f.zone,
      });
    }
  }

  if (rawTiers.length === 0) {
    const outer = building.program.footprint.outer.map(([x, z]): Vec2 => [x, z]);
    const topY = Math.max(3.2, building.bounds.max[1]);
    return [
      {
        footprint: outer,
        baseY: 0,
        topY,
        floorHeight: topY,
        floorCount: 1,
        zone: 'base',
        pitchedRoofHeight: 0,
      },
    ];
  }

  const roofType = building.program.roofType ?? building.grammar.massing.defaultRoofType;
  const hasPitchedRoof =
    roofType === 'gable' || roofType === 'hip' || roofType === 'mansard';

  return rawTiers.map((tier, idx) => {
    const spanY = Math.max(2.2, tier.topY - tier.baseY);
    const isTop = idx === rawTiers.length - 1;
    const roofRise =
      isTop && hasPitchedRoof
        ? Math.max(0, Math.min(6.5, building.bounds.max[1] - tier.topY))
        : 0;
    return {
      footprint: tier.footprint,
      baseY: tier.baseY,
      topY: tier.topY,
      floorHeight: spanY / Math.max(1, tier.floorCount),
      floorCount: tier.floorCount,
      zone: tier.zone,
      pitchedRoofHeight: roofRise > 0.35 ? roofRise : 0,
    };
  });
}
