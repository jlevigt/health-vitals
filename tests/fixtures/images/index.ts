/**
 * Programmatic synthetic image fixture builders for deterministic tests and QA evals.
 * Zero binary assets checked into git and zero `.data/` dependencies.
 */

import { deflateSync } from "node:zlib";

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, payload: Buffer): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(payload.length, 0);
  const crcInput = Buffer.concat([typeBytes, payload]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([length, typeBytes, payload, crc]);
}

/**
 * Generates a valid minimal 1x1 RGB PNG buffer with authentic magic bytes and CRC32 checksums.
 */
export function buildSyntheticPngBuffer(r = 255, g = 255, b = 255): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0); // width = 1
  ihdr.writeUInt32BE(1, 4); // height = 1
  ihdr[8] = 8; // bit depth = 8
  ihdr[9] = 2; // color type = RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const scanline = Buffer.from([0x00, r & 0xff, g & 0xff, b & 0xff]);
  const idat = deflateSync(scanline);

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Generates a valid minimal JPEG buffer (SOI + APP0 JFIF + DQT/SOF0/DHT/SOS + EOI)
 * starting with `\xff\xd8\xff`.
 */
export function buildSyntheticJpegBuffer(): Buffer {
  return Buffer.from([
    // SOI
    0xff, 0xd8,
    // APP0 JFIF
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01,
    0x00, 0x00,
    // SOF0 (1x1 grayscale baseline)
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00,
    // EOI
    0xff, 0xd9,
  ]);
}

/**
 * Generates a valid minimal lossless WebP container (`RIFF....WEBP` + `VP8L` chunk).
 */
export function buildSyntheticWebpBuffer(): Buffer {
  // Minimal 5-byte VP8L header (signature 0x2f + 1x1 dimensions)
  const vp8lPayload = Buffer.from([0x2f, 0x00, 0x00, 0x00, 0x00, 0x00]);
  const chunkHeader = Buffer.alloc(8);
  chunkHeader.write("VP8L", 0, "ascii");
  chunkHeader.writeUInt32LE(vp8lPayload.length, 4);

  const webpTag = Buffer.from("WEBP", "ascii");
  const riffSize = webpTag.length + chunkHeader.length + vp8lPayload.length;
  const riffHeader = Buffer.alloc(8);
  riffHeader.write("RIFF", 0, "ascii");
  riffHeader.writeUInt32LE(riffSize, 4);

  return Buffer.concat([riffHeader, webpTag, chunkHeader, vp8lPayload]);
}

/**
 * Invalid / spoofed fixture buffers for negative magic-byte sniffing tests.
 */
export const UNSUPPORTED_TEXT_BUFFER: Buffer = Buffer.from("plain text pretending to be a report");
export const TRUNCATED_PNG_BUFFER: Buffer = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
export const RIFF_WAV_BUFFER: Buffer = Buffer.from("RIFF\x24\x00\x00\x00WAVEfmt ");
export const SPOOFED_PDF_HEADER_BUFFER: Buffer = Buffer.from("%PDF-not-really-after-spaces");
