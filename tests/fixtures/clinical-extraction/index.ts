import { clementinoFraga2018ProteinsFixture } from "./clementino-fraga-2018-proteins.ts";
import { clementinoFraga2024LegacyFixture } from "./clementino-fraga-2024-legacy.ts";
import { clementinoFraga2026RedesignedFixture } from "./clementino-fraga-2026-redesigned.ts";
import { internationalSiPanelFixture } from "./international-si-panel.ts";
import type { ClinicalExtractionFixture } from "./types.ts";

export type {
  ClinicalExtractionFixture,
  ExpectedCanonicalObservation,
} from "./types.ts";

/**
 * Registry of anonymized clinical lab report fixtures spanning multiple labs,
 * layouts, and unit conventions. Add new lab layouts here to expand regression coverage.
 */
export const CLINICAL_EXTRACTION_FIXTURES: readonly ClinicalExtractionFixture[] = [
  clementinoFraga2024LegacyFixture,
  clementinoFraga2026RedesignedFixture,
  clementinoFraga2018ProteinsFixture,
  internationalSiPanelFixture,
];
