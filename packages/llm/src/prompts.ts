import type { CatalogAssetManifest, ValidationReport } from '@web-architect/core';
import { getBuildingProgramJsonSchema, getStyleGrammarJsonSchema } from './jsonSchema.js';

export interface StyleGrammarPromptOptions {
  brief: string;
  availableAssets?: readonly CatalogAssetManifest[];
  includeJsonSchema?: boolean;
}

/**
 * Build a structured prompt enabling an LLM to author a valid, cohesive `StyleGrammar` JSON
 * grounded in the available component catalog tags and architectural seam profiles.
 */
export function buildStyleGrammarPrompt(options: StyleGrammarPromptOptions): {
  system: string;
  user: string;
} {
  const categories = options.availableAssets
    ? Array.from(new Set(options.availableAssets.map((a) => `${a.category}: [${a.tags.join(', ')}]`)))
    : [
        'window: [historical, 1900s, masonry, double_hung, ornate, modern, 2020s, casement]',
        'storefront: [historical, 1900s, commercial, cast_iron]',
        'door: [historical, modern, entrance, ornate, commercial, residential]',
        'curtain_module: [modern, office, lobby, curtain_wall]',
        'balcony_railing: [historical, wrought_iron, modern, glass]',
        'cornice_bracket: [historical, corbel, modern, steel]',
        'rooftop_water_tower / rooftop_hvac / rooftop_pergola / rooftop_planter / rooftop_vent',
      ];

  const system = [
    'You are a master architectural procedural systems designer authoring declarative StyleGrammar JSON for web-architect.',
    'Follow real architectural tectonics:',
    '- Load-bearing historical masonry uses wallSystem: "punched_masonry", wallThickness 0.40-0.55m, prominent cornices, belt courses, and deep reveals.',
    '- Contemporary glazed offices use wallSystem: "curtain_wall", wallThickness 0.22-0.30m, spandrel bands, and optional mechanical louver floors.',
    '- Always guarantee sillHeight + openingHeight <= floorHeight - 0.25 in every zone.',
    '- Return ONLY valid JSON matching the StyleGrammar schema with no prose outside JSON.',
    '',
    'Available Catalog Categories & Tags:',
    ...categories.map((c) => `- ${c}`),
  ].join('\n');

  const parts = [`Architectural Brief:\n${options.brief}`];
  if (options.includeJsonSchema !== false) {
    parts.push(`JSON Schema:\n${JSON.stringify(getStyleGrammarJsonSchema(), null, 2)}`);
  }

  return { system, user: parts.join('\n\n') };
}

export function buildBuildingProgramPrompt(brief: string, includeSchema = true): {
  system: string;
  user: string;
} {
  const system = [
    'You generate BuildingProgram JSON specifications for a city simulator.',
    'Footprint outer rings are 2D XZ meter coordinates wound CCW viewed from +Y (non-self-intersecting).',
    'edgeExposures must have the exact same length as footprint.outer.',
    'Return ONLY valid JSON matching the BuildingProgram schema.',
  ].join('\n');

  const user = includeSchema
    ? `Lot & Program Brief:\n${brief}\n\nJSON Schema:\n${JSON.stringify(getBuildingProgramJsonSchema(), null, 2)}`
    : `Lot & Program Brief:\n${brief}`;

  return { system, user };
}

/** Format validation errors into a compact repair instruction for an LLM follow-up turn. */
export function formatValidationRepairPrompt(report: ValidationReport): string {
  const lines = [
    'The generated blueprint failed architectural validation. Fix the following issues and return corrected JSON only:',
  ];
  for (const issue of report.issues) {
    lines.push(
      `- [${issue.severity.toUpperCase()} ${issue.code}] at ${issue.path}: ${issue.message}${
        issue.suggestion ? ` Suggestion: ${issue.suggestion}` : ''
      }`
    );
  }
  return lines.join('\n');
}
