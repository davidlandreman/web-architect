import { hasSelfIntersection, polygonArea, polygonBounds2D } from '../math/polygon.js';
import {
  BuildingProgramSchema,
  StyleGrammarSchema,
  type BuildingProgram,
  type CompiledBuilding,
  type StyleGrammar,
  type ValidationIssue,
  type ValidationReport,
} from '../schema/index.js';

/**
 * Validate a BuildingProgram + StyleGrammar pair before compilation, returning actionable
 * diagnostics suitable both for CI tests and automated LLM self-correction loops.
 */
export function validateBlueprint(
  programInput: unknown,
  grammarInput: unknown
): ValidationReport {
  const issues: ValidationIssue[] = [];

  const parsedProgram = BuildingProgramSchema.safeParse(programInput);
  if (!parsedProgram.success) {
    for (const err of parsedProgram.error.issues) {
      issues.push({
        severity: 'error',
        code: 'INVALID_PROGRAM_SCHEMA',
        path: `program.${err.path.join('.')}`,
        message: err.message,
      });
    }
  }

  const parsedGrammar = StyleGrammarSchema.safeParse(grammarInput);
  if (!parsedGrammar.success) {
    for (const err of parsedGrammar.error.issues) {
      issues.push({
        severity: 'error',
        code: 'INVALID_GRAMMAR_SCHEMA',
        path: `grammar.${err.path.join('.')}`,
        message: err.message,
      });
    }
  }

  if (!parsedProgram.success || !parsedGrammar.success) {
    return { valid: false, issues };
  }

  const program: BuildingProgram = parsedProgram.data;
  const grammar: StyleGrammar = parsedGrammar.data;

  // 1. Footprint geometric validity
  if (program.footprint.outer.length !== program.footprint.edgeExposures.length) {
    issues.push({
      severity: 'error',
      code: 'EXPOSURE_COUNT_MISMATCH',
      path: 'program.footprint.edgeExposures',
      message: `edgeExposures length (${program.footprint.edgeExposures.length}) must match outer vertex count (${program.footprint.outer.length}).`,
      suggestion: 'Provide one EdgeExposure entry per outer polygon edge.',
    });
  }

  if (hasSelfIntersection(program.footprint.outer)) {
    issues.push({
      severity: 'error',
      code: 'SELF_INTERSECTING_FOOTPRINT',
      path: 'program.footprint.outer',
      message: 'Footprint outer polygon is self-intersecting.',
      suggestion: 'Ensure vertices trace a simple non-crossing perimeter.',
    });
  }

  const area = polygonArea(program.footprint.outer);
  if (area < 20) {
    issues.push({
      severity: 'error',
      code: 'FOOTPRINT_TOO_SMALL',
      path: 'program.footprint.outer',
      message: `Footprint area (${area.toFixed(1)} m²) is below minimum 20 m².`,
      suggestion: 'Increase footprint width/depth to at least 6m x 5m.',
    });
  }

  // 2. Vertical opening clearance checks per zone
  const zonePairs = [
    ['base', grammar.zones.base],
    ['shaft', grammar.zones.shaft],
    ...(grammar.zones.crown ? [['crown', grammar.zones.crown] as const] : []),
    ...(grammar.zones.mechanical ? [['mechanical', grammar.zones.mechanical] as const] : []),
  ] as const;

  for (const [zName, z] of zonePairs) {
    const slabClearance = 0.25;
    if (z.sillHeight + z.openingHeight > z.floorHeight - slabClearance) {
      issues.push({
        severity: 'error',
        code: 'OPENING_EXCEEDS_FLOOR_HEIGHT',
        path: `grammar.zones.${zName}`,
        message: `Zone "${zName}" sillHeight (${z.sillHeight}m) + openingHeight (${z.openingHeight}m) exceeds floorHeight (${z.floorHeight}m) minus slab clearance (${slabClearance}m).`,
        suggestion: `Reduce openingHeight to <= ${(z.floorHeight - slabClearance - z.sillHeight).toFixed(2)}m or increase floorHeight.`,
      });
    }

    if (z.openingWidth + z.minPierWidth > z.targetBayWidth + 0.05) {
      issues.push({
        severity: 'warning',
        code: 'OPENING_WIDER_THAN_BAY',
        path: `grammar.zones.${zName}.openingWidth`,
        message: `Zone "${zName}" openingWidth (${z.openingWidth}m) + minPierWidth (${z.minPierWidth}m) exceeds targetBayWidth (${z.targetBayWidth}m); opening will be clamped.`,
        suggestion: `Reduce openingWidth to <= ${(z.targetBayWidth - z.minPierWidth).toFixed(2)}m or widen targetBayWidth.`,
      });
    }
  }

  // 3. Setback bounds sanity
  const bounds = polygonBounds2D(program.footprint.outer);
  const setbacks = program.setbacks ?? grammar.massing.defaultSetbacks;
  for (let i = 0; i < setbacks.length; i++) {
    const sb = setbacks[i];
    if (sb.startFloor >= program.totalFloors) {
      issues.push({
        severity: 'warning',
        code: 'SETBACK_ABOVE_ROOF',
        path: `setbacks[${i}].startFloor`,
        message: `Setback startFloor (${sb.startFloor}) is >= totalFloors (${program.totalFloors}) and will have no effect.`,
      });
    }
    if (sb.mode === 'uniform' && sb.depth * 2 >= Math.min(bounds.width, bounds.depth) - 4) {
      issues.push({
        severity: 'warning',
        code: 'SETBACK_TOO_DEEP',
        path: `setbacks[${i}].depth`,
        message: `Uniform setback depth (${sb.depth}m) nearly collapses footprint width/depth (${Math.min(bounds.width, bounds.depth).toFixed(1)}m).`,
        suggestion: `Keep uniform setback depth <= ${((Math.min(bounds.width, bounds.depth) - 6) * 0.5).toFixed(1)}m.`,
      });
    }
  }

  // 4. Era compatibility check
  if (grammar.eraRange[0] > grammar.eraRange[1]) {
    issues.push({
      severity: 'error',
      code: 'INVALID_ERA_RANGE',
      path: 'grammar.eraRange',
      message: `eraRange start (${grammar.eraRange[0]}) must be <= end (${grammar.eraRange[1]}).`,
    });
  }

  return {
    valid: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}

/** Validate compiled mesh integrity (finite coordinates, unit normals, non-empty geometry). */
export function validateCompiledBuilding(building: CompiledBuilding): ValidationReport {
  const issues: ValidationIssue[] = [];

  if (building.shells.length === 0) {
    issues.push({
      severity: 'error',
      code: 'NO_SHELL_GEOMETRY',
      path: 'shells',
      message: 'Compiled building contains zero procedural shell meshes.',
    });
  }

  for (const shell of building.shells) {
    const { positions, normals, indices } = shell.mesh;
    if (indices.length % 3 !== 0) {
      issues.push({
        severity: 'error',
        code: 'INVALID_INDEX_COUNT',
        path: `shells.${shell.key}`,
        message: `Index count ${indices.length} is not a multiple of 3.`,
      });
    }
    for (let i = 0; i < positions.length; i++) {
      if (!Number.isFinite(positions[i])) {
        issues.push({
          severity: 'error',
          code: 'NON_FINITE_POSITION',
          path: `shells.${shell.key}`,
          message: `Non-finite vertex position at index ${i}.`,
        });
        break;
      }
    }
    for (let i = 0; i < normals.length; i += 3) {
      const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
      if (!Number.isFinite(len) || len < 0.5) {
        issues.push({
          severity: 'error',
          code: 'INVALID_NORMAL',
          path: `shells.${shell.key}`,
          message: `Degenerate normal vector at vertex ${i / 3}.`,
        });
        break;
      }
    }
  }

  for (let i = 0; i < building.instances.length; i++) {
    const m = building.instances[i].matrix;
    if (m.length !== 16 || !Array.from(m).every(Number.isFinite)) {
      issues.push({
        severity: 'error',
        code: 'INVALID_INSTANCE_MATRIX',
        path: `instances[${i}]`,
        message: `Catalog instance ${building.instances[i].assetId} has an invalid transform matrix.`,
      });
      break;
    }
  }

  return {
    valid: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}
