import { describe, expect, it } from "bun:test";
import { DocumentCategory } from "@health-vitals/contracts";
import {
  buildSyntheticJpegBuffer,
  buildSyntheticPngBuffer,
  buildSyntheticWebpBuffer,
  RIFF_WAV_BUFFER,
  TRUNCATED_PNG_BUFFER,
  UNSUPPORTED_TEXT_BUFFER,
} from "../../../../../tests/fixtures/images/index.ts";
import {
  buildDigitalPdfWithLogo,
  buildHybridLabReportPdf,
  buildScannedImageOnlyPdf,
  buildStandardLabReportPdf,
  CORRUPTED_PDF_BUFFER,
  EMPTY_PDF_BUFFER,
} from "../../../../../tests/fixtures/pdfs/index.ts";
import {
  classifyDocument,
  detectMimeTypeFromMagicBytes,
  HYBRID_PDF_HIGH_CONFIDENCE_TEXT_THRESHOLD,
  hasPdfEmbeddedImages,
  SCANNED_PDF_TEXT_THRESHOLD,
  UNSUPPORTED_FILE_FORMAT_ERROR_CODE,
  UnsupportedFileFormatError,
} from "./document-taxonomy.ts";
import { extractTextFromPdf } from "./pdf-extractor.ts";

describe("Document Taxonomy — Magic-Byte Sniffing", () => {
  it("detects PDF, PNG, JPEG, and WebP from authentic magic bytes", () => {
    expect(detectMimeTypeFromMagicBytes(buildStandardLabReportPdf())).toBe("application/pdf");
    expect(detectMimeTypeFromMagicBytes(buildSyntheticPngBuffer())).toBe("image/png");
    expect(detectMimeTypeFromMagicBytes(buildSyntheticJpegBuffer())).toBe("image/jpeg");
    expect(detectMimeTypeFromMagicBytes(buildSyntheticWebpBuffer())).toBe("image/webp");
  });

  it("returns null for empty, truncated, unsupported, or spoofed buffers", () => {
    expect(detectMimeTypeFromMagicBytes(EMPTY_PDF_BUFFER)).toBeNull();
    expect(detectMimeTypeFromMagicBytes(CORRUPTED_PDF_BUFFER)).toBeNull();
    expect(detectMimeTypeFromMagicBytes(UNSUPPORTED_TEXT_BUFFER)).toBeNull();
    expect(detectMimeTypeFromMagicBytes(TRUNCATED_PNG_BUFFER)).toBeNull();
    expect(detectMimeTypeFromMagicBytes(RIFF_WAV_BUFFER)).toBeNull();
  });
});

describe("Document Taxonomy — Classifier", () => {
  it("classifies valid PNG, JPEG, and WebP buffers as IMAGE", () => {
    for (const [buffer, expectedMime] of [
      [buildSyntheticPngBuffer(), "image/png"],
      [buildSyntheticJpegBuffer(), "image/jpeg"],
      [buildSyntheticWebpBuffer(), "image/webp"],
    ] as const) {
      const result = classifyDocument(buffer, "ignored text");
      expect(result).toEqual({
        mimeType: expectedMime,
        documentCategory: DocumentCategory.IMAGE,
        extractedTextLength: 0,
        hasEmbeddedImages: false,
      });
    }
  });

  it("classifies a text-rich digital PDF without images as DIGITAL_PDF", async () => {
    const pdf = buildStandardLabReportPdf("taxonomy-digital");
    const text = await extractTextFromPdf(pdf);
    const result = classifyDocument(pdf, text);

    expect(result.mimeType).toBe("application/pdf");
    expect(result.documentCategory).toBe(DocumentCategory.DIGITAL_PDF);
    expect(result.hasEmbeddedImages).toBe(false);
    expect(result.extractedTextLength).toBeGreaterThanOrEqual(
      HYBRID_PDF_HIGH_CONFIDENCE_TEXT_THRESHOLD,
    );
  });

  it("classifies a text-rich digital PDF with a small embedded logo as DIGITAL_PDF (not HYBRID_PDF)", async () => {
    const pdf = buildDigitalPdfWithLogo("taxonomy-digital-logo");
    const text = await extractTextFromPdf(pdf);
    expect(hasPdfEmbeddedImages(pdf)).toBe(true);

    const result = classifyDocument(pdf, text);
    expect(result.documentCategory).toBe(DocumentCategory.DIGITAL_PDF);
    expect(result.hasEmbeddedImages).toBe(true);
    expect(result.extractedTextLength).toBeGreaterThanOrEqual(
      HYBRID_PDF_HIGH_CONFIDENCE_TEXT_THRESHOLD,
    );
  });

  it("classifies a PDF with minimal/no text as SCANNED_PDF", async () => {
    const pdf = buildScannedImageOnlyPdf();
    const text = await extractTextFromPdf(pdf);
    const result = classifyDocument(pdf, text);

    expect(result.mimeType).toBe("application/pdf");
    expect(result.documentCategory).toBe(DocumentCategory.SCANNED_PDF);
    expect(result.hasEmbeddedImages).toBe(true);
    expect(result.extractedTextLength).toBeLessThan(SCANNED_PDF_TEXT_THRESHOLD);
  });

  it("classifies a PDF with partial text and embedded /Subtype /Image as HYBRID_PDF", async () => {
    const pdf = buildHybridLabReportPdf();
    const text = await extractTextFromPdf(pdf);
    const result = classifyDocument(pdf, text);

    expect(result.mimeType).toBe("application/pdf");
    expect(result.documentCategory).toBe(DocumentCategory.HYBRID_PDF);
    expect(result.hasEmbeddedImages).toBe(true);
    expect(result.extractedTextLength).toBeGreaterThanOrEqual(SCANNED_PDF_TEXT_THRESHOLD);
    expect(result.extractedTextLength).toBeLessThan(HYBRID_PDF_HIGH_CONFIDENCE_TEXT_THRESHOLD);
  });

  it("classifies a short-text PDF without embedded images as DIGITAL_PDF", () => {
    const shortDigitalPdf = buildStandardLabReportPdf();
    const shortText = "Glucose: 94 mg/dL, HbA1c: 5.3%, Cholesterol: 182 mg/dL (Binderlex)";
    const result = classifyDocument(shortDigitalPdf, shortText);

    expect(result.documentCategory).toBe(DocumentCategory.DIGITAL_PDF);
    expect(result.hasEmbeddedImages).toBe(false);
    expect(result.extractedTextLength).toBeGreaterThanOrEqual(SCANNED_PDF_TEXT_THRESHOLD);
  });

  it("throws UnsupportedFileFormatError with UNSUPPORTED_FILE_FORMAT code for invalid magic bytes", () => {
    let caught: unknown;
    try {
      classifyDocument(UNSUPPORTED_TEXT_BUFFER);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(UnsupportedFileFormatError);
    expect((caught as UnsupportedFileFormatError).code).toBe(UNSUPPORTED_FILE_FORMAT_ERROR_CODE);
  });
});
