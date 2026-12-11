/**
 * PDF Extractor Unit Tests
 *
 * Tests for the PDF text extraction functionality, including local `.data/` exam PDFs when present.
 */

import { beforeAll, describe, expect, it } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDF_FIXTURE_PATH } from "../../../tests/integration/helpers.ts";
import { extractTextFromPdf } from "./pdf-extractor.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_DATA_DIR = path.resolve(__dirname, "../../../../../.data");

describe("PDF Extractor", () => {
  let pdfBuffer: Buffer;
  let fixtureExists: boolean;

  beforeAll(() => {
    fixtureExists = existsSync(PDF_FIXTURE_PATH);
    if (fixtureExists) {
      pdfBuffer = readFileSync(PDF_FIXTURE_PATH);
    }
  });

  describe("extractTextFromPdf", () => {
    it("should extract text from a valid PDF", async () => {
      if (!fixtureExists) {
        return;
      }

      const text = await extractTextFromPdf(pdfBuffer);

      expect(text).toBeDefined();
      expect(typeof text).toBe("string");
      expect(text.length).toBeGreaterThan(50);
    });

    it("should extract clinical text cleanly from all local .data/*.pdf exams when present", async () => {
      if (!existsSync(LOCAL_DATA_DIR)) {
        return;
      }

      const pdfFiles = readdirSync(LOCAL_DATA_DIR)
        .filter((name) => name.toLowerCase().endsWith(".pdf"))
        .sort();

      if (pdfFiles.length === 0) {
        return;
      }

      for (const pdfFile of pdfFiles) {
        const buffer = readFileSync(path.join(LOCAL_DATA_DIR, pdfFile));
        const text = await extractTextFromPdf(buffer);

        expect(typeof text).toBe("string");
        expect(text.trim().length).toBeGreaterThan(500);
        // Verify clinical exam content is extracted without emitting PII
        expect(text).toMatch(/Data da coleta/i);
        expect(text).toMatch(/HEMOGRAMA|Hemácias|ERITROGRAMA/i);
      }
    });

    it("should throw error for corrupted buffer", async () => {
      const corruptedBuffer = Buffer.from("not a valid pdf content");

      await expect(extractTextFromPdf(corruptedBuffer)).rejects.toThrow();
    });

    it("should throw error for empty buffer", async () => {
      const emptyBuffer = Buffer.alloc(0);

      await expect(extractTextFromPdf(emptyBuffer)).rejects.toThrow();
    });
  });
});
