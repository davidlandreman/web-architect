import {
  BuildingProgramSchema,
  StyleGrammarSchema,
  validateBlueprint,
  type BuildingProgram,
  type StyleGrammar,
  type ValidationReport,
} from '@web-architect/core';
import { formatValidationRepairPrompt } from './prompts.js';

/** Extract and parse JSON even if an LLM wrapped it in ```json ... ``` markdown fences. */
export function parseLlmJson(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonStr = fenceMatch ? fenceMatch[1].trim() : trimmed;
  return JSON.parse(jsonStr);
}

export interface BlueprintParseResult {
  ok: boolean;
  program?: BuildingProgram;
  grammar?: StyleGrammar;
  report: ValidationReport;
  repairPrompt?: string;
}

/**
 * Parse and validate an LLM-produced `(BuildingProgram, StyleGrammar)` pair, returning a
 * ready-to-send repair prompt whenever architectural or schema invariants fail.
 */
export function validateLlmBlueprint(
  programRaw: string | unknown,
  grammarRaw: string | unknown
): BlueprintParseResult {
  let programObj: unknown;
  let grammarObj: unknown;

  try {
    programObj = typeof programRaw === 'string' ? parseLlmJson(programRaw) : programRaw;
    grammarObj = typeof grammarRaw === 'string' ? parseLlmJson(grammarRaw) : grammarRaw;
  } catch (err) {
    const report: ValidationReport = {
      valid: false,
      issues: [
        {
          severity: 'error',
          code: 'JSON_PARSE_ERROR',
          path: '$',
          message: err instanceof Error ? err.message : String(err),
          suggestion: 'Return strict JSON without trailing commas or comments.',
        },
      ],
    };
    return { ok: false, report, repairPrompt: formatValidationRepairPrompt(report) };
  }

  const report = validateBlueprint(programObj, grammarObj);
  if (!report.valid) {
    return {
      ok: false,
      report,
      repairPrompt: formatValidationRepairPrompt(report),
    };
  }

  return {
    ok: true,
    program: BuildingProgramSchema.parse(programObj),
    grammar: StyleGrammarSchema.parse(grammarObj),
    report,
  };
}
