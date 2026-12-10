import type { ProceduralCatalogEntry } from '../../registry.js';
import { SUBURBAN_1990S_OPENINGS } from './suburban90sOpenings.js';
import { SUBURBAN_1990S_WINDOWS_AND_TRIM } from './suburban90sWindowsAndTrim.js';

export const SUBURBAN_1990S_CATALOG_ENTRIES: ProceduralCatalogEntry[] = [
  ...SUBURBAN_1990S_OPENINGS,
  ...SUBURBAN_1990S_WINDOWS_AND_TRIM,
];

export { SUBURBAN_1990S_OPENINGS, SUBURBAN_1990S_WINDOWS_AND_TRIM };
