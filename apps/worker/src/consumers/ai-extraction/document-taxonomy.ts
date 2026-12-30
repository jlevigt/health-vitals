/**
 * Deterministic magic-byte sniffer and document taxonomy classifier.
 * Pure, zero-I/O logic used to route uploaded lab reports between fast text
 * extraction (DIGITAL_PDF) and multimodal vision extraction (IMAGE, SCANNED_PDF, HYBRID_PDF).
 */

import { DocumentCategory, type SupportedFileMimeType } from "@health-vitals/contracts";

export const UNSUPPORTED_FILE_FORMAT_ERROR_CODE = "UNSUPPORTED_FILE_FORMAT";

/**
 * Below this trimmed character count, a PDF is classified as SCANNED_PDF.
 */
export const SCANNED_PDF_TEXT_THRESHOLD = 50;

/**
 * Below this trimmed character count, a PDF containing embedded raster image
 * XObjects (`/Subtype /Image`) is classified as HYBRID_PDF. Text-rich digital
 * PDFs (>= 250 chars) with small embedded logos remain DIGITAL_PDF.
 */
export const HYBRID_PDF_HIGH_CONFIDENCE_TEXT_THRESHOLD = 250;

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;
const RIFF_MAGIC = [0x52, 0x49, 0x46, 0x46] as const; // RIFF
const WEBP_MAGIC = [0x57, 0x45, 0x42, 0x50] as const; // WEBP
const PDF_IMAGE_SUBTYPE_PATTERN = /\/Subtype\s*\/Image\b/;

export class UnsupportedFileFormatError extends Error {
  readonly code = UNSUPPORTED_FILE_FORMAT_ERROR_CODE;

  constructor(message = "Unsupported or unrecognized file format based on magic bytes") {
    super(message);
    this.name = "UnsupportedFileFormatError";
  }
}

export interface DocumentClassification {
  mimeType: SupportedFileMimeType;
  documentCategory: DocumentCategory;
  extractedTextLength: number;
  hasEmbeddedImages: boolean;
}

function matchesBytes(buffer: Buffer, signature: readonly number[], offset = 0): boolean {
  if (buffer.length < offset + signature.length) {
    return false;
  }
  for (let i = 0; i < signature.length; i++) {
    if (buffer[offset + i] !== signature[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Inspects file magic bytes and returns the detected supported MIME type,
 * or `null` if the bytes do not match PDF, PNG, JPEG, or WebP.
 */
export function detectMimeTypeFromMagicBytes(buffer: Buffer): SupportedFileMimeType | null {
  if (matchesBytes(buffer, PDF_MAGIC)) {
    return "application/pdf";
  }
  if (matchesBytes(buffer, PNG_MAGIC)) {
    return "image/png";
  }
  if (matchesBytes(buffer, JPEG_MAGIC)) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 12 &&
    matchesBytes(buffer, RIFF_MAGIC, 0) &&
    matchesBytes(buffer, WEBP_MAGIC, 8)
  ) {
    return "image/webp";
  }
  return null;
}

/**
 * Checks whether a raw PDF buffer declares embedded raster image XObjects (`/Subtype /Image`).
 */
export function hasPdfEmbeddedImages(buffer: Buffer): boolean {
  return PDF_IMAGE_SUBTYPE_PATTERN.test(buffer.toString("latin1"));
}

/**
 * Classifies a downloaded file buffer into one of the four extraction taxonomy categories:
 * - `IMAGE`: Valid PNG, JPEG, or WebP image
 * - `SCANNED_PDF`: PDF with minimal or no extractable text (< 50 trimmed chars)
 * - `HYBRID_PDF`: PDF with partial text (50..249 trimmed chars) AND embedded `/Subtype /Image`
 * - `DIGITAL_PDF`: PDF with sufficient text (or >= 250 chars even when logos are embedded)
 *
 * Throws `UnsupportedFileFormatError` when magic bytes are unrecognized.
 */
export function classifyDocument(buffer: Buffer, extractedText = ""): DocumentClassification {
  const mimeType = detectMimeTypeFromMagicBytes(buffer);
  if (!mimeType) {
    throw new UnsupportedFileFormatError();
  }

  if (mimeType !== "application/pdf") {
    return {
      mimeType,
      documentCategory: DocumentCategory.IMAGE,
      extractedTextLength: 0,
      hasEmbeddedImages: false,
    };
  }

  const extractedTextLength = extractedText.trim().length;
  const hasEmbeddedImages = hasPdfEmbeddedImages(buffer);

  let documentCategory: DocumentCategory;
  if (extractedTextLength < SCANNED_PDF_TEXT_THRESHOLD) {
    documentCategory = DocumentCategory.SCANNED_PDF;
  } else if (extractedTextLength < HYBRID_PDF_HIGH_CONFIDENCE_TEXT_THRESHOLD && hasEmbeddedImages) {
    documentCategory = DocumentCategory.HYBRID_PDF;
  } else {
    documentCategory = DocumentCategory.DIGITAL_PDF;
  }

  return {
    mimeType,
    documentCategory,
    extractedTextLength,
    hasEmbeddedImages,
  };
}
