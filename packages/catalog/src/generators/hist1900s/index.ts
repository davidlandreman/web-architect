import type { ProceduralCatalogEntry } from '../../registry.js';
import { HIST_BALCONIES_AND_IRONWORK } from './histBalconiesAndIronwork.js';
import { HIST_CORNICES_AND_BRACKETS } from './histCornicesAndBrackets.js';
import { HIST_CORRIDOR_ROOFS_AND_DOORS } from './histCorridorRoofsAndDoors.js';
import { HIST_CORRIDOR_SIGNS_AND_FRIEZES } from './histCorridorSignsAndFriezes.js';
import { HIST_CORRIDOR_STOREFRONTS } from './histCorridorStorefronts.js';
import { HIST_CORRIDOR_WINDOWS } from './histCorridorWindows.js';
import { HIST_DOORS_AND_CANOPIES } from './histDoorsAndCanopies.js';
import { HIST_FACADE_ORNAMENTS } from './histFacadeOrnaments.js';
import { HIST_INTERIORS } from './histInteriors.js';
import { HIST_ITALIANATE_ROW } from './histItalianate.js';
import { HIST_ITALIANATE_VARIETY } from './histItalianateVariety.js';
import { HIST_ROOFTOP_A } from './histRooftopA.js';
import { HIST_ROOFTOP_B } from './histRooftopB.js';
import { HIST_STOREFRONTS } from './histStorefronts.js';
import { HIST_WINDOWS_A } from './histWindowsA.js';
import { HIST_WINDOWS_B } from './histWindowsB.js';

export const HIST_1900S_EXPANSION_ENTRIES: ProceduralCatalogEntry[] = [
  ...HIST_WINDOWS_A,
  ...HIST_WINDOWS_B,
  ...HIST_STOREFRONTS,
  ...HIST_DOORS_AND_CANOPIES,
  ...HIST_BALCONIES_AND_IRONWORK,
  ...HIST_CORNICES_AND_BRACKETS,
  ...HIST_FACADE_ORNAMENTS,
  ...HIST_ROOFTOP_A,
  ...HIST_ROOFTOP_B,
  ...HIST_INTERIORS,
  ...HIST_CORRIDOR_WINDOWS,
  ...HIST_CORRIDOR_STOREFRONTS,
  ...HIST_CORRIDOR_SIGNS_AND_FRIEZES,
  ...HIST_CORRIDOR_ROOFS_AND_DOORS,
  ...HIST_ITALIANATE_ROW,
  ...HIST_ITALIANATE_VARIETY,
];

export {
  HIST_WINDOWS_A,
  HIST_WINDOWS_B,
  HIST_STOREFRONTS,
  HIST_DOORS_AND_CANOPIES,
  HIST_BALCONIES_AND_IRONWORK,
  HIST_CORNICES_AND_BRACKETS,
  HIST_FACADE_ORNAMENTS,
  HIST_ROOFTOP_A,
  HIST_ROOFTOP_B,
  HIST_INTERIORS,
  HIST_CORRIDOR_WINDOWS,
  HIST_CORRIDOR_STOREFRONTS,
  HIST_CORRIDOR_SIGNS_AND_FRIEZES,
  HIST_CORRIDOR_ROOFS_AND_DOORS,
  HIST_ITALIANATE_ROW,
  HIST_ITALIANATE_VARIETY,
};
