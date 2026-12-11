import type { ClinicalExtractionFixture } from "./types.ts";

/**
 * Anonymized fixture modeled on 2018-2020 Clementino Fraga Protein Electrophoresis & Total Proteins layouts.
 * Exercises:
 * - Dual-unit `%` + `g/dL` protein fractions ensuring `albumin_percent` never collides with `albumin` (`g/dL`)
 * - Legacy lab unit typo (`Albumina: 4.1 g/dL` with `3.5 a 5.2 mg/dL` reference) guarded against 1000x corruption
 */
export const clementinoFraga2018ProteinsFixture: ClinicalExtractionFixture = {
  id: "clementino-fraga-2018-proteins",
  labLayout: "PT-BR dual-unit protein electrophoresis & total proteins (2018-2020)",
  fileName: "exam_2018_proteins_electrophoresis.pdf",
  anonymizedText: [
    "Paciente: PACIENTE ANONIMIZADO 03",
    "ELETROFORESE DAS PROTEÍNAS",
    "FRAÇÕES % REF. % g/dL REF. g/dL",
    "Albumina 65.0 59.8 - 72.4 4.70 3.80 - 6.00",
    "Proteínas totais 7.2 6.4 - 8.3",
    "PROTEÍNAS TOTAIS E FRAÇÕES:",
    "Albumina..........: 4.1 g/dL (Adultos: 3.5 a 5.2 mg/dL)",
    "Data da coleta: 10/11/2018 09:15",
    "Laboratório Clementino Fraga",
  ].join("\n"),
  simulatedLlmResponse: {
    collection_date: "2018-11-10",
    lab_name: "Laboratório Clementino Fraga",
    observations: [
      {
        category: "other",
        canonical_name: "albumin",
        raw_name: "Albumina (%)",
        raw_value: "65.0",
        raw_unit: "%",
        normalized_value: 65.0,
        base_unit: "percent",
        reference_low: 59.8,
        reference_high: 72.4,
      },
      {
        category: "other",
        canonical_name: "albumin",
        raw_name: "Albumina (g/dL)",
        raw_value: "4.1",
        raw_unit: "mg/dL",
        normalized_value: 4.1,
        reference_low: 3.5,
        reference_high: 5.2,
      },
      {
        category: "other",
        canonical_name: "proteinas_totais",
        raw_name: "Proteínas totais",
        raw_value: "7.2",
        raw_unit: "g/dl",
        normalized_value: 7.2,
        reference_low: 6.4,
        reference_high: 8.3,
      },
    ],
  },
  expected: {
    collection_date: "2018-11-10",
    lab_name: "Laboratório Clementino Fraga",
    observations: [
      {
        canonical_name: "albumin_percent",
        raw_unit: "%",
        base_unit: "percent",
        normalized_value: 65.0,
        reference_low: 59.8,
        reference_high: 72.4,
        interpretation: "Normal",
      },
      {
        canonical_name: "albumin",
        loinc_code: "1751-7",
        raw_unit: "g/dL",
        base_unit: "g_dl",
        normalized_value: 4.1,
        reference_low: 3.5,
        reference_high: 5.2,
        interpretation: "Normal",
      },
      {
        canonical_name: "total_protein",
        loinc_code: "2885-2",
        raw_unit: "g/dL",
        base_unit: "g_dl",
        normalized_value: 7.2,
        reference_low: 6.4,
        reference_high: 8.3,
        interpretation: "Normal",
      },
    ],
  },
};
