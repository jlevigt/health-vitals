/**
 * PDF Extractor Unit Tests
 *
 * Deterministic extraction tests covering standard, multi-page/noisy,
 * scanned/image-only, password-protected, corrupted, and empty PDF buffers.
 */

import { describe, expect, it } from "bun:test";
import {
  buildMultiPageNoisyLabReportPdf,
  buildPasswordProtectedPdf,
  buildScannedImageOnlyPdf,
  buildStandardLabReportPdf,
  CORRUPTED_PDF_BUFFER,
  EMPTY_PDF_BUFFER,
  MULTIPAGE_NOISY_EXPECTED,
  STANDARD_LAB_REPORT_EXPECTED,
} from "../../../../../tests/fixtures/pdfs/index.ts";
import { extractTextFromPdf } from "./pdf-extractor.ts";

describe("PDF Extractor", () => {
  describe("extractTextFromPdf", () => {
    it("extracts clinical text from the standard synthetic lab report PDF", async () => {
      const text = await extractTextFromPdf(buildStandardLabReportPdf("unit-standard"));

      expect(text.trim().length).toBeGreaterThan(200);
      for (const marker of STANDARD_LAB_REPORT_EXPECTED.expected_text_markers) {
        expect(text).toContain(marker);
      }
    });

    it("extracts text across both pages of the multi-page noisy clinical PDF", async () => {
      const text = await extractTextFromPdf(buildMultiPageNoisyLabReportPdf());

      expect(text.trim().length).toBeGreaterThan(300);
      for (const marker of MULTIPAGE_NOISY_EXPECTED.expected_text_markers) {
        expect(text).toContain(marker);
      }
    });

    it("returns empty or minimal text (< 50 chars) for a scanned image-only PDF", async () => {
      const text = await extractTextFromPdf(buildScannedImageOnlyPdf());

      expect(typeof text).toBe("string");
      expect(text.trim().length).toBeLessThan(50);
    });

    it("rejects a password-protected PDF", async () => {
      await expect(extractTextFromPdf(buildPasswordProtectedPdf())).rejects.toThrow();
    });

    it("throws error for corrupted buffer", async () => {
      await expect(extractTextFromPdf(CORRUPTED_PDF_BUFFER)).rejects.toThrow();
    });

    it("throws error for empty buffer", async () => {
      await expect(extractTextFromPdf(EMPTY_PDF_BUFFER)).rejects.toThrow();
    });
  });
});
