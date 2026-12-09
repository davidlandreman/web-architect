import type { Vec2 } from '../schema/index.js';

/**
 * Library of high-detail 2D architectural molding cross-sections `[outwardOffsetMeters, verticalOffsetMeters]`,
 * ordered bottom-to-top. Swept cleanly around any building polygon with exact corner miters.
 */
export const ARCHITECTURAL_PROFILES: Record<string, readonly Vec2[]> = {
  plinth_stepped: [
    [0.14, 0.0],
    [0.14, 0.55],
    [0.10, 0.62],
    [0.10, 0.85],
    [0.05, 0.92],
    [0.0, 0.96],
  ],
  belt_course_simple: [
    [0.0, -0.02],
    [0.12, -0.02],
    [0.14, 0.04],
    [0.14, 0.24],
    [0.10, 0.28],
    [0.0, 0.30],
  ],
  belt_course_molded: [
    [0.0, -0.08],
    [0.07, -0.08],
    [0.09, -0.02],
    [0.16, 0.02],
    [0.18, 0.08],
    [0.18, 0.22],
    [0.24, 0.27],
    [0.24, 0.34],
    [0.14, 0.39],
    [0.0, 0.42],
  ],
  cornice_dentil: [
    [0.0, -0.58],
    [0.08, -0.58],
    [0.10, -0.50],
    [0.18, -0.44],
    [0.18, -0.32],
    [0.28, -0.26],
    [0.34, -0.18],
    [0.54, -0.10],
    [0.64, -0.04],
    [0.66, 0.04],
    [0.62, 0.14],
    [0.68, 0.20],
    [0.68, 0.28],
    [0.52, 0.34],
    [0.0, 0.36],
  ],
  cornice_modern: [
    [0.0, -0.18],
    [0.18, -0.18],
    [0.24, -0.12],
    [0.24, 0.18],
    [0.16, 0.22],
    [0.0, 0.22],
  ],
  coping_flat: [
    [-0.04, 0.0],
    [0.07, 0.0],
    [0.08, 0.06],
    [0.08, 0.16],
    [0.05, 0.18],
    [-0.04, 0.18],
  ],
  spandrel_band: [
    [0.0, 0.0],
    [0.06, 0.02],
    [0.06, 0.42],
    [0.09, 0.46],
    [0.09, 0.56],
    [0.06, 0.60],
    [0.0, 0.62],
  ],
  quoin_column: [
    [0.0, 0.0],
    [0.08, 0.02],
    [0.08, 0.32],
    [0.0, 0.34],
  ],
  eave_fascia: [
    [0.0, -0.18],
    [0.12, -0.18],
    [0.14, -0.02],
    [0.18, 0.04],
    [0.18, 0.16],
    [0.0, 0.18],
  ],
};

export function getArchitecturalProfile(id: string): readonly Vec2[] {
  return ARCHITECTURAL_PROFILES[id] ?? ARCHITECTURAL_PROFILES.belt_course_simple;
}
