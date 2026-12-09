import type {
  AsymmetryMotif,
  BalconyMode,
  BayType,
  EdgeExposure,
  EdgeRole,
  FacadeCompositionRules,
  FacadeZoneRule,
} from '../schema/index.js';
import type { SeededRandom } from '../math/prng.js';

export interface ResolvedBuildingComposition {
  readonly isSymmetric: boolean;
  readonly asymmetryMotif: AsymmetryMotif;
  readonly label: string;
  readonly rules: FacadeCompositionRules;
}

export interface BaySlotDecision {
  readonly bayType: BayType;
  /** True for intentional focal openings (hero center/chamfer bay, Palladian accent) that may widen cleanly. */
  readonly isHeroBay: boolean;
  /** True when this bay is part of an expressed vertical stairwell glass ribbon. */
  readonly isStairTowerRibbon: boolean;
}

export interface ResolveEdgeBaysInput {
  readonly bayCount: number;
  readonly floorIndex: number;
  readonly totalFloors: number;
  readonly zone: 'base' | 'shaft' | 'crown' | 'mechanical';
  readonly exposure: EdgeExposure;
  readonly zoneRule: FacadeZoneRule;
  readonly balconyMode: BalconyMode;
  readonly composition: ResolvedBuildingComposition;
  readonly wallSystem: 'punched_masonry' | 'curtain_wall';
  readonly isChamferCornerEdge: boolean;
  readonly isPrimaryEntranceEdge: boolean;
  readonly isStairTowerEdge: boolean;
  readonly edgeRole?: EdgeRole;
}

/**
 * Decide building-wide symmetry vs. intentional architectural asymmetry once per building seed.
 */
export function resolveBuildingComposition(
  rules: FacadeCompositionRules,
  rng: SeededRandom,
  symmetryOverride?: 'auto' | 'symmetric' | 'asymmetric',
  asymmetryMotifOverride?: AsymmetryMotif
): ResolvedBuildingComposition {
  const asymmetryMotif = asymmetryMotifOverride ?? rules.asymmetryMotif;
  let isSymmetric: boolean;
  if (symmetryOverride === 'symmetric') {
    isSymmetric = true;
  } else if (symmetryOverride === 'asymmetric') {
    isSymmetric = false;
  } else {
    isSymmetric = rng.chance(rules.symmetryProbability);
  }

  const label = isSymmetric
    ? rules.centerAxisMotif !== 'none'
      ? `Symmetric (${formatMotifName(rules.centerAxisMotif)})`
      : 'Bilateral Symmetric'
    : `Asymmetric (${formatMotifName(asymmetryMotif)})`;

  return {
    isSymmetric,
    asymmetryMotif,
    label,
    rules,
  };
}

function formatMotifName(id: string): string {
  return id
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Normalize a BayType against the building's active `balconyMode` and `exposure` so party/alley
 * rules and balcony overrides are always respected cleanly.
 */
function normalizeBayType(
  raw: BayType,
  zone: ResolveEdgeBaysInput['zone'],
  exposure: EdgeExposure,
  balconyMode: BalconyMode,
  wallSystem: 'punched_masonry' | 'curtain_wall'
): BayType {
  const baseFallback: BayType = wallSystem === 'curtain_wall' ? 'curtain_glass' : 'window';
  if (zone === 'base') return raw;

  if (exposure === 'alley' && (raw === 'balcony' || raw === 'loggia' || raw === 'bay_window')) {
    return baseFallback;
  }

  if (balconyMode === 'none' && (raw === 'balcony' || raw === 'loggia')) {
    return baseFallback;
  }
  if (balconyMode === 'cantilevered' && raw === 'loggia') {
    return 'balcony';
  }
  if (balconyMode === 'recessed_loggia' && raw === 'balcony') {
    return 'loggia';
  }
  return raw;
}

/**
 * Pick the primary "accent" bay type (balcony, loggia, or bay_window) implied by a zone pattern
 * and the active balconyMode.
 */
function resolveAccentBayType(input: ResolveEdgeBaysInput): BayType {
  const { zoneRule, balconyMode, exposure, wallSystem, zone, floorIndex, composition } = input;
  const baseFallback: BayType = wallSystem === 'curtain_wall' ? 'curtain_glass' : 'window';

  if (exposure === 'alley') return baseFallback;

  // Check if the pattern explicitly requests bay_window (e.g. crown floor)
  const pattern =
    exposure === 'street_primary' || exposure === 'street_secondary'
      ? zoneRule.bayPattern
      : zoneRule.secondaryBayPattern ?? zoneRule.bayPattern;

  const hasBayWindow = pattern.includes('bay_window');
  const hasBalcony = pattern.includes('balcony');
  const hasLoggia = pattern.includes('loggia');

  // Vertical rhythm break on tall buildings: alternate accent motif above each verticalBreakInterval
  const interval = composition.rules.verticalBreakInterval;
  const bandIdx = interval > 0 && floorIndex > 0 ? Math.floor((floorIndex - 1) / interval) : 0;

  if (hasBayWindow && zone === 'crown') {
    return 'bay_window';
  }

  if (balconyMode === 'none') {
    return hasBayWindow ? 'bay_window' : baseFallback;
  }

  if (balconyMode === 'cantilevered') {
    if (hasBalcony || hasLoggia || exposure === 'street_primary' || exposure === 'street_secondary') {
      return 'balcony';
    }
    return baseFallback;
  }

  if (balconyMode === 'recessed_loggia') {
    if (hasLoggia || hasBalcony || exposure === 'street_primary' || exposure === 'street_secondary') {
      return 'loggia';
    }
    return baseFallback;
  }

  // balconyMode === 'mixed': alternate cleanly by vertical band (never random per bay!)
  if (hasLoggia && !hasBalcony) return 'loggia';
  if (hasBalcony && !hasLoggia) {
    return bandIdx % 2 === 1 && wallSystem === 'curtain_wall' ? 'loggia' : 'balcony';
  }
  return bandIdx % 2 === 0 ? 'balcony' : 'loggia';
}

/**
 * Architectural Facade Bay Composer:
 * Replaces naive left-to-right modulo wrapping with either:
 * 1. Exact **Bilateral Symmetry** (palindromic end-caps + mirrored wings + aligned center focus), OR
 * 2. One of 4 **Intentional Architectural Asymmetry Motifs** (`staggered_checkerboard`,
 *    `golden_ratio_split`, `clustered_ribbons`, `expressed_stair_tower`).
 */
export function resolveEdgeBayLayout(input: ResolveEdgeBaysInput): BaySlotDecision[] {
  const {
    bayCount: N,
    floorIndex,
    zone,
    exposure,
    zoneRule,
    balconyMode,
    composition,
    wallSystem,
    isChamferCornerEdge,
    isPrimaryEntranceEdge,
    isStairTowerEdge,
    edgeRole = 'standard',
  } = input;

  if (N <= 0) return [];

  const baseWindow: BayType = wallSystem === 'curtain_wall' ? 'curtain_glass' : 'window';

  // Mechanical floors are uniformly louvered
  if (zone === 'mechanical') {
    return Array.from({ length: N }, () => ({
      bayType: 'louver' as BayType,
      isHeroBay: false,
      isStairTowerRibbon: false,
    }));
  }

  // --- GROUND FLOOR (BASE): Always architecturally anchored & centered on the main entrance ---
  if (zone === 'base') {
    const pattern =
      exposure === 'street_primary' || exposure === 'street_secondary'
        ? zoneRule.bayPattern
        : zoneRule.secondaryBayPattern ?? zoneRule.bayPattern;
    const defaultBaseBay: BayType =
      edgeRole === 'center_focal' && isPrimaryEntranceEdge
        ? baseWindow
        : pattern.includes('storefront')
          ? 'storefront'
          : pattern.includes('curtain_glass')
            ? 'curtain_glass'
            : baseWindow;

    const out: BaySlotDecision[] = Array.from({ length: N }, () => ({
      bayType: defaultBaseBay,
      isHeroBay: false,
      isStairTowerRibbon: false,
    }));

    // Keep ground-floor entrances centered on primary street / chamfered corner!
    if (isPrimaryEntranceEdge) {
      const centerIdx = Math.floor(N / 2);
      out[centerIdx] = {
        bayType: 'entrance',
        isHeroBay: true,
        isStairTowerRibbon: false,
      };
      // If even N >= 4 and symmetric, flank symmetrically with storefronts/windows (already done!)
    } else if (
      pattern.includes('bay_window') &&
      N >= 3 &&
      (exposure === 'street_primary' || exposure === 'street_secondary')
    ) {
      // Historic residential ground floor: symmetric bay window at center (or flanking pair on even N)
      if (N % 2 === 1) {
        out[Math.floor(N / 2)] = { bayType: 'bay_window', isHeroBay: true, isStairTowerRibbon: false };
      } else if (N >= 4) {
        out[1] = { bayType: 'bay_window', isHeroBay: false, isStairTowerRibbon: false };
        out[N - 2] = { bayType: 'bay_window', isHeroBay: false, isStairTowerRibbon: false };
      }
    }
    return out;
  }

  const accent = resolveAccentBayType(input);
  const pattern =
    exposure === 'street_primary' || exposure === 'street_secondary'
      ? zoneRule.bayPattern
      : zoneRule.secondaryBayPattern ?? zoneRule.bayPattern;
  const patternWantsAccent =
    pattern.includes('balcony') || pattern.includes('loggia') || pattern.includes('bay_window');

  // Piano Nobile (floor 1 on historical buildings): elevate accents on floor 1 even if shaft is calmer
  const isPianoNobile = composition.rules.pianoNobileEmphasis && floorIndex === 1;
  const allowAccents =
    exposure !== 'alley' &&
    (patternWantsAccent || isPianoNobile || (balconyMode !== 'none' && exposure === 'street_primary'));

  // Determine hero center bay type when centerAxisMotif is active
  let centerHeroType: BayType = baseWindow;
  if (isPrimaryEntranceEdge || isChamferCornerEdge) {
    if (composition.rules.centerAxisMotif === 'hero_balcony_column' && balconyMode !== 'none') {
      centerHeroType = balconyMode === 'recessed_loggia' ? 'loggia' : 'balcony';
    } else if (composition.rules.centerAxisMotif === 'hero_bay_column') {
      centerHeroType = 'bay_window';
    } else if (composition.rules.centerAxisMotif === 'entrance_stack') {
      centerHeroType = allowAccents ? accent : baseWindow;
    }
  }
  centerHeroType = normalizeBayType(centerHeroType, zone, exposure, balconyMode, wallSystem);

  // --- CASE A: BILATERAL SYMMETRY (Default Architectural Composition) ---
  if (composition.isSymmetric) {
    const bays: BaySlotDecision[] = Array.from({ length: N }, () => ({
      bayType: baseWindow,
      isHeroBay: false,
      isStairTowerRibbon: false,
    }));

    // 1-bay face (e.g. single_hero chamfered corner!): centered hero opening directly over entrance
    if (N === 1) {
      bays[0] = {
        bayType: isChamferCornerEdge || isPrimaryEntranceEdge ? centerHeroType : baseWindow,
        isHeroBay: isChamferCornerEdge || isPrimaryEntranceEdge,
        isStairTowerRibbon: false,
      };
      return bays;
    }

    // 2-bay face (e.g. mirrored_pair chamfered corner OR 2-bay center inset/outset): ALWAYS identical matched pair!
    if (N === 2) {
      const pairType = isChamferCornerEdge
        ? centerHeroType
        : edgeRole === 'center_focal'
          ? allowAccents && accent !== baseWindow
            ? accent
            : baseWindow
          : allowAccents && isPianoNobile
            ? accent
            : baseWindow;
      const isFocalPair = isChamferCornerEdge || edgeRole === 'center_focal';
      bays[0] = { bayType: pairType, isHeroBay: isFocalPair, isStairTowerRibbon: false };
      bays[1] = { bayType: pairType, isHeroBay: isFocalPair, isStairTowerRibbon: false };
      return bays;
    }

    // N >= 3: Build strict bilateral palindrome from corners inward + center focus!
    // Corner anchors (0 and N-1) remain calm base windows to frame the facade cleanly
    // unless pianoNobile continuous balcony is active on historical facades.
    const half = Math.floor(N / 2);

    if (allowAccents && accent !== baseWindow) {
      if (N === 3) {
        // W - Accent - W
        bays[1] = { bayType: accent, isHeroBay: true, isStairTowerRibbon: false };
      } else if (N === 4) {
        // W - Accent - Accent - W
        bays[1] = { bayType: accent, isHeroBay: false, isStairTowerRibbon: false };
        bays[2] = { bayType: accent, isHeroBay: false, isStairTowerRibbon: false };
      } else {
        // N >= 5: Mirror clean alternating rhythm across wings (keeping corner anchors 0 and N-1 clean!)
        // e.g. N=5 -> W - A - W - A - W
        //      N=6 -> W - A - W - W - A - W
        //      N=7 -> W - A - W - A - W - A - W
        //      N=8 -> W - A - W - A - A - W - A - W
        //      N=9 -> W - A - W - A - W - A - W - A - W
        for (let i = 1; i < half; i++) {
          const useAccent = i % 2 === 1;
          const bType = useAccent ? accent : baseWindow;
          bays[i] = { bayType: bType, isHeroBay: false, isStairTowerRibbon: false };
          bays[N - 1 - i] = { bayType: bType, isHeroBay: false, isStairTowerRibbon: false };
        }
        if (N % 2 === 1) {
          // Center bay on odd N: either follows alternating rhythm OR hero center axis!
          const naturalCenter = half % 2 === 1 ? accent : baseWindow;
          const useHero =
            (isPrimaryEntranceEdge || isChamferCornerEdge) &&
            composition.rules.centerAxisMotif !== 'none' &&
            centerHeroType !== baseWindow;
          bays[half] = {
            bayType: useHero ? centerHeroType : naturalCenter,
            isHeroBay: useHero,
            isStairTowerRibbon: false,
          };
        }
      }
    } else if (
      (isPrimaryEntranceEdge || isChamferCornerEdge) &&
      composition.rules.centerAxisMotif !== 'none' &&
      centerHeroType !== baseWindow
    ) {
      // Calm facade with a single centered architectural hero column above the main entrance!
      if (N % 2 === 1) {
        bays[half] = { bayType: centerHeroType, isHeroBay: true, isStairTowerRibbon: false };
      } else {
        bays[half - 1] = { bayType: centerHeroType, isHeroBay: true, isStairTowerRibbon: false };
        bays[half] = { bayType: centerHeroType, isHeroBay: true, isStairTowerRibbon: false };
      }
    }

    return bays;
  }

  // --- CASE B: INTENTIONAL ARCHITECTURAL ASYMMETRY MOTIFS ---
  const bays: BaySlotDecision[] = Array.from({ length: N }, () => ({
    bayType: baseWindow,
    isHeroBay: false,
    isStairTowerRibbon: false,
  }));

  if (N === 1) {
    bays[0] = { bayType: centerHeroType, isHeroBay: isChamferCornerEdge, isStairTowerRibbon: false };
    return bays;
  }

  const motif = composition.asymmetryMotif;

  if (motif === 'staggered_checkerboard') {
    // Deliberate architectural checkerboard: accents shift cleanly by 1 bay on alternating floors
    const effectiveAccent = accent !== baseWindow ? accent : normalizeBayType('balcony', zone, exposure, balconyMode, wallSystem);
    for (let i = 0; i < N; i++) {
      // Keep outer corners clean on narrow edges, stagger interior bays
      if ((i + floorIndex) % 2 === 1 && effectiveAccent !== baseWindow && exposure !== 'alley') {
        bays[i] = { bayType: effectiveAccent, isHeroBay: false, isStairTowerRibbon: false };
      }
    }
    return bays;
  }

  if (motif === 'golden_ratio_split') {
    // Rule-of-thirds / golden ratio architectural division (~38% minor wing / ~62% major wing)
    const splitIdx = Math.max(1, Math.min(N - 2, Math.round(N * 0.38)));
    const effectiveAccent =
      accent !== baseWindow
        ? accent
        : normalizeBayType(wallSystem === 'curtain_wall' ? 'loggia' : 'balcony', zone, exposure, balconyMode, wallSystem);
    for (let i = 0; i < N; i++) {
      if (i === splitIdx && N >= 5) {
        // Deliberate vertical architectural reveal bay at the golden-section seam
        bays[i] = { bayType: baseWindow, isHeroBay: false, isStairTowerRibbon: false };
      } else if (i > splitIdx && i < N - 1 && exposure !== 'alley' && effectiveAccent !== baseWindow) {
        // Major wing expresses rhythmic accents
        if ((i - splitIdx) % 2 === 1) {
          bays[i] = { bayType: effectiveAccent, isHeroBay: false, isStairTowerRibbon: false };
        }
      }
    }
    return bays;
  }

  if (motif === 'clustered_ribbons') {
    // Contemporary horizontal terrace ribbons: group 2-3 adjacent balconies, alternating wing every 2 floors
    const effectiveAccent =
      accent !== baseWindow
        ? accent
        : normalizeBayType('balcony', zone, exposure, balconyMode, wallSystem);
    if (exposure !== 'alley' && effectiveAccent !== baseWindow && N >= 3) {
      const bandParity = Math.floor(floorIndex / 2) % 2;
      const clusterLen = Math.min(3, Math.max(2, Math.floor(N * 0.45)));
      const start = bandParity === 0 ? 1 : Math.max(0, N - 1 - clusterLen);
      for (let i = start; i < Math.min(N, start + clusterLen); i++) {
        bays[i] = { bayType: effectiveAccent, isHeroBay: false, isStairTowerRibbon: false };
      }
    }
    return bays;
  }

  // motif === 'expressed_stair_tower': keep main facade disciplined, express a bold vertical stair ribbon on 1 column!
  const stairCol = isStairTowerEdge && N >= 3 ? 1 : -1;
  for (let i = 0; i < N; i++) {
    if (i === stairCol) {
      bays[i] = { bayType: baseWindow, isHeroBay: true, isStairTowerRibbon: true };
    } else if (allowAccents && accent !== baseWindow && i > 0 && i < N - 1 && i % 2 === 1) {
      bays[i] = { bayType: accent, isHeroBay: false, isStairTowerRibbon: false };
    }
  }
  return bays;
}
