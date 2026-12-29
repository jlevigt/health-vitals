import { buildStandardLabReportPdf, writeSyntheticPdf } from "../../fixtures/pdfs/index.ts";

/**
 * Shared synthetic lab report PDF generator delegated to `tests/fixtures/pdfs/`.
 */
export function buildSyntheticLabReportPdf(runTag = "loadtest"): Buffer {
  return buildStandardLabReportPdf(runTag);
}

export function writeSyntheticLabReportPdf(outputPath: string, runTag = "loadtest"): Buffer {
  return writeSyntheticPdf(buildStandardLabReportPdf(runTag), outputPath);
}
