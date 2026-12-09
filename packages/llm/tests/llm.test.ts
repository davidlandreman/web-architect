import { describe, expect, it } from 'vitest';
import { createFootprintPreset } from '@web-architect/core';
import {
  buildStyleGrammarPrompt,
  getBuildingProgramJsonSchema,
  getStyleGrammarJsonSchema,
  parseLlmJson,
  validateLlmBlueprint,
} from '../src/index.js';
import { HISTORICAL_MIXED_COMMERCIAL } from '@web-architect/catalog';

describe('@web-architect/llm', () => {
  it('exports valid JSON schemas for LLM structured outputs', () => {
    const progSchema = getBuildingProgramJsonSchema();
    const gramSchema = getStyleGrammarJsonSchema();
    expect(progSchema).toHaveProperty('definitions');
    expect(gramSchema).toHaveProperty('definitions');
  });

  it('builds grounded prompts and parses fenced JSON with repair feedback on invalid grammars', () => {
    const prompt = buildStyleGrammarPrompt({ brief: '1920s Art Deco commercial tower' });
    expect(prompt.system).toContain('StyleGrammar');
    expect(prompt.user).toContain('Art Deco');

    const fenced = '```json\n{"hello": 42}\n```';
    expect(parseLlmJson(fenced)).toEqual({ hello: 42 });

    const goodProgram = {
      id: 'llm_test',
      seed: 7,
      footprint: createFootprintPreset('rectangle'),
      occupancy: 'mixed_use',
      totalFloors: 5,
      era: '1900s',
    };

    const ok = validateLlmBlueprint(goodProgram, HISTORICAL_MIXED_COMMERCIAL);
    expect(ok.ok).toBe(true);

    const bad = validateLlmBlueprint(goodProgram, {
      ...HISTORICAL_MIXED_COMMERCIAL,
      zones: {
        ...HISTORICAL_MIXED_COMMERCIAL.zones,
        shaft: {
          ...HISTORICAL_MIXED_COMMERCIAL.zones.shaft,
          floorHeight: 2.5,
          sillHeight: 1.0,
          openingHeight: 2.2,
        },
      },
    });
    expect(bad.ok).toBe(false);
    expect(bad.repairPrompt).toContain('OPENING_EXCEEDS_FLOOR_HEIGHT');
  });
});
