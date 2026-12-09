import { zodToJsonSchema } from 'zod-to-json-schema';
import {
  BuildingProgramSchema,
  CatalogAssetManifestSchema,
  StyleGrammarSchema,
} from '@web-architect/core';

export function getBuildingProgramJsonSchema(): Record<string, unknown> {
  return zodToJsonSchema(BuildingProgramSchema, {
    name: 'BuildingProgram',
    $refStrategy: 'none',
  }) as Record<string, unknown>;
}

export function getStyleGrammarJsonSchema(): Record<string, unknown> {
  return zodToJsonSchema(StyleGrammarSchema, {
    name: 'StyleGrammar',
    $refStrategy: 'none',
  }) as Record<string, unknown>;
}

export function getCatalogAssetManifestJsonSchema(): Record<string, unknown> {
  return zodToJsonSchema(CatalogAssetManifestSchema, {
    name: 'CatalogAssetManifest',
    $refStrategy: 'none',
  }) as Record<string, unknown>;
}
