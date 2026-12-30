import fs from "node:fs";
import path from "node:path";

/**
 * Expected ground-truth metadata for `buildStandardLabReportPdf()`.
 * Used by unit extraction checks, mock-LLM integration tests, and Gemini QA evals.
 */
export interface ExpectedEvalObservation {
  canonical_name: string;
  raw_unit: string;
  normalized_value: number;
  tolerance: number;
  reference_low?: number;
  reference_high?: number;
  interpretation: "Normal" | "Low" | "High";
}

export interface SyntheticReportExpectation {
  collection_date: string;
  lab_name_pattern: RegExp;
  forbidden_lab_name_pattern?: RegExp;
  expected_text_markers: string[];
  observations: ExpectedEvalObservation[];
}

export const STANDARD_LAB_REPORT_EXPECTED: SyntheticReportExpectation = {
  collection_date: "2026-12-15",
  lab_name_pattern: /binderlex/i,
  expected_text_markers: [
    "HEALTH VITALS CLINICAL LABORATORY REPORT",
    "2026-12-15",
    "Glicose",
    "HbA1c",
    "Colesterol Total",
    "HDL Colesterol",
    "LDL Colesterol",
    "Triglicerideos",
    "Hemoglobina",
    "Creatinina",
  ],
  observations: [
    {
      canonical_name: "fasting_glucose",
      raw_unit: "mg/dL",
      normalized_value: 94.0,
      tolerance: 0.1,
      reference_low: 70,
      reference_high: 99,
      interpretation: "Normal",
    },
    {
      canonical_name: "hba1c",
      raw_unit: "%",
      normalized_value: 5.3,
      tolerance: 0.1,
      reference_low: 4.0,
      reference_high: 5.6,
      interpretation: "Normal",
    },
    {
      canonical_name: "total_cholesterol",
      raw_unit: "mg/dL",
      normalized_value: 182.0,
      tolerance: 0.5,
      reference_high: 200,
      interpretation: "Normal",
    },
    {
      canonical_name: "hdl_cholesterol",
      raw_unit: "mg/dL",
      normalized_value: 52.0,
      tolerance: 0.5,
      reference_low: 40,
      reference_high: 60,
      interpretation: "Normal",
    },
    {
      canonical_name: "ldl_cholesterol",
      raw_unit: "mg/dL",
      normalized_value: 108.0,
      tolerance: 0.5,
      reference_high: 130,
      interpretation: "Normal",
    },
    {
      canonical_name: "triglycerides",
      raw_unit: "mg/dL",
      normalized_value: 110.0,
      tolerance: 0.5,
      reference_high: 150,
      interpretation: "Normal",
    },
    {
      canonical_name: "hemoglobin",
      raw_unit: "g/dL",
      normalized_value: 14.6,
      tolerance: 0.1,
      reference_low: 13.5,
      reference_high: 17.5,
      interpretation: "Normal",
    },
    {
      canonical_name: "creatinine",
      raw_unit: "mg/dL",
      normalized_value: 0.92,
      tolerance: 0.02,
      reference_low: 0.7,
      reference_high: 1.3,
      interpretation: "Normal",
    },
  ],
};

export const MULTIPAGE_NOISY_EXPECTED: SyntheticReportExpectation = {
  collection_date: "2026-11-08",
  lab_name_pattern: /sintetico central/i,
  forbidden_lab_name_pattern: /unimed/i,
  expected_text_markers: [
    "LABORATORIO SINTETICO CENTRAL",
    "Pagina 1 de 2",
    "Pagina 2 de 2",
    "Leucocitos Totais",
    "Plaquetas Totais",
    "AST (TGO)",
    "ALT (TGP)",
    "3,67",
  ],
  observations: [
    {
      canonical_name: "leukocytes",
      raw_unit: "/mm3",
      normalized_value: 6420,
      tolerance: 10,
      reference_low: 3600,
      reference_high: 11000,
      interpretation: "Normal",
    },
    {
      canonical_name: "platelets",
      raw_unit: "/mm3",
      normalized_value: 245000,
      tolerance: 500,
      reference_low: 140000,
      reference_high: 450000,
      interpretation: "Normal",
    },
    {
      canonical_name: "albumin",
      raw_unit: "g/dL",
      normalized_value: 3.67,
      tolerance: 0.05,
      reference_low: 3.5,
      reference_high: 5.2,
      interpretation: "Normal",
    },
    {
      canonical_name: "ast",
      raw_unit: "U/L",
      normalized_value: 24,
      tolerance: 0.5,
      reference_high: 40,
      interpretation: "Normal",
    },
    {
      canonical_name: "alt",
      raw_unit: "U/L",
      normalized_value: 29,
      tolerance: 0.5,
      reference_high: 41,
      interpretation: "Normal",
    },
  ],
};

function escapePdfText(line: string): string {
  return line.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
}

function buildTextStream(lines: string[], startY = 760, leading = 14): string {
  return [
    "BT",
    "/F1 10 Tf",
    `40 ${startY} Td`,
    `${leading} TL`,
    ...lines.map((line, idx) =>
      idx === 0 ? `(${escapePdfText(line)}) Tj` : `T* (${escapePdfText(line)}) Tj`,
    ),
    "ET",
  ].join("\n");
}

function assemblePdf(objects: string[], trailerExtra = ""): Buffer {
  const header = "%PDF-1.4\n";
  const parts: string[] = [header];
  const offsets: number[] = [0];
  let byteOffset = Buffer.byteLength(header, "utf-8");

  for (const obj of objects) {
    offsets.push(byteOffset);
    parts.push(obj);
    byteOffset += Buffer.byteLength(obj, "utf-8");
  }

  const xrefStart = byteOffset;
  const xrefLines = ["xref", `0 ${objects.length + 1}`, "0000000000 65535 f "];
  for (let i = 1; i < offsets.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n `);
  }

  const trailerDict = `<< /Size ${objects.length + 1} /Root 1 0 R${trailerExtra} >>`;
  const trailer = [...xrefLines, "trailer", trailerDict, "startxref", String(xrefStart), "%%EOF\n"];
  parts.push(trailer.join("\n"));
  return Buffer.from(parts.join(""), "utf-8");
}

/**
 * Generates a valid single-page PDF 1.4 containing realistic clinical lab text
 * (>300 chars) so `pdf-parse` cleanly extracts text and passes the worker's
 * minimum length guard (`>= 50` chars).
 */
export function buildStandardLabReportPdf(runTag = "synthetic"): Buffer {
  const textOps = buildTextStream([
    "HEALTH VITALS CLINICAL LABORATORY REPORT",
    `Sample ID: ${runTag} | Collection Date: 2026-12-15`,
    "Patient: Synthetic Test Subject | Lab: Binderlex Diagnostics",
    "------------------------------------------------------------",
    "GLUCOSE METABOLISM:",
    "  Glicose (Fasting Glucose): 94.0 mg/dL (Ref: 70 - 99 mg/dL)",
    "  HbA1c (Glycated Hemoglobin): 5.3 % (Ref: 4.0 - 5.6 %)",
    "LIPID PANEL:",
    "  Colesterol Total (Total Cholesterol): 182.0 mg/dL (Ref: < 200 mg/dL)",
    "  HDL Colesterol: 52.0 mg/dL (Ref: 40 - 60 mg/dL)",
    "  LDL Colesterol: 108.0 mg/dL (Ref: < 130 mg/dL)",
    "  Triglicerideos: 110.0 mg/dL (Ref: < 150 mg/dL)",
    "HEMATOLOGY & RENAL FUNCTION:",
    "  Hemoglobina: 14.6 g/dL (Ref: 13.5 - 17.5 g/dL)",
    "  Creatinina: 0.92 mg/dL (Ref: 0.70 - 1.30 mg/dL)",
  ]);

  return assemblePdf([
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(textOps, "utf-8")} >>\nstream\n${textOps}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ]);
}

/**
 * Generates a valid 2-page PDF 1.4 with noisy headers/footers, health insurance
 * (`Convenio: Unimed`) distractor text, split tables, and PT-BR number formatting
 * (thousand dots + decimal commas).
 */
export function buildMultiPageNoisyLabReportPdf(): Buffer {
  const page1Ops = buildTextStream([
    "LABORATORIO SINTETICO CENTRAL - CNPJ 00.000.000/0001-00",
    "Data da coleta: 2026-11-08 | Convenio: Unimed Fortaleza",
    "Paciente: Usuario Sintetico Teste | Registro: SYN-2026-002",
    "------------------------------------------------------------",
    "HEMOGRAMA - CONTAGEM DE LEUCOCITOS & PLAQUETAS (CONT.)",
    "  Leucocitos Totais: 6.420 /mm3   | Ref Adultos: 3.600 a 11.000 /mm3",
    "  Plaquetas Totais: 245.000 /mm3  | Ref Adultos: 140.000 a 450.000 /mm3",
    "  Observacao: resultado liberado eletronicamente.",
    "--- continua na proxima pagina ---",
    "Pagina 1 de 2 | Responsavel Tecnico: Dr. Sintetico CRF 0000",
  ]);

  const page2Ops = buildTextStream([
    "LABORATORIO SINTETICO CENTRAL - CNPJ 00.000.000/0001-00",
    "Data da coleta: 2026-11-08 | Convenio: Unimed Fortaleza",
    "------------------------------------------------------------",
    "BIOQUIMICA & FUNCAO HEPATICA (CONTINUACAO)",
    "  Albumina Serica: 3,67 g/dL | Ref Adultos: 3,50 a 5,20 g/dL",
    "  AST (TGO): 24 U/L          | Ref Adultos: < 40 U/L",
    "  ALT (TGP): 29 U/L          | Ref Adultos: < 41 U/L",
    "  Nota metodologica: valores validados em controle interno.",
    "Pagina 2 de 2 | Endereco: Av. Sintetica, 100 - www.sintetico.example",
  ]);

  return assemblePdf([
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 7 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(page1Ops, "utf-8")} >>\nstream\n${page1Ops}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>\nendobj\n",
    `6 0 obj\n<< /Length ${Buffer.byteLength(page2Ops, "utf-8")} >>\nstream\n${page2Ops}\nendstream\nendobj\n`,
    "7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ]);
}

function buildPdfWithImageAndText(lines: string[]): Buffer {
  const textOps = lines.length > 0 ? `${buildTextStream(lines)}\n` : "";
  const drawImageOps = "q 200 0 0 200 100 500 cm /Im1 Do Q\n";
  const pageOps = `${textOps}${drawImageOps}`;
  // 1x1 grayscale pixel (0xFF = white)
  const imageStreamBytes = Buffer.from([0xff]);
  const header = "%PDF-1.4\n";
  const parts: Buffer[] = [Buffer.from(header, "utf-8")];
  const offsets: number[] = [0];
  let byteOffset = Buffer.byteLength(header, "utf-8");

  const pushObj = (buf: Buffer) => {
    offsets.push(byteOffset);
    parts.push(buf);
    byteOffset += buf.length;
  };

  pushObj(Buffer.from("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n", "utf-8"));
  pushObj(Buffer.from("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n", "utf-8"));
  const fontResource = lines.length > 0 ? " /Font << /F1 6 0 R >>" : "";
  pushObj(
    Buffer.from(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >>${fontResource} >> >>\nendobj\n`,
      "utf-8",
    ),
  );
  pushObj(
    Buffer.from(
      `4 0 obj\n<< /Length ${Buffer.byteLength(pageOps, "utf-8")} >>\nstream\n${pageOps}endstream\nendobj\n`,
      "utf-8",
    ),
  );
  pushObj(
    Buffer.concat([
      Buffer.from(
        "5 0 obj\n<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\n",
        "utf-8",
      ),
      imageStreamBytes,
      Buffer.from("\nendstream\nendobj\n", "utf-8"),
    ]),
  );
  if (lines.length > 0) {
    pushObj(
      Buffer.from(
        "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        "utf-8",
      ),
    );
  }

  const xrefStart = byteOffset;
  const xrefLines = ["xref", `0 ${offsets.length}`, "0000000000 65535 f "];
  for (let i = 1; i < offsets.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n `);
  }
  const trailer = [
    ...xrefLines,
    "trailer",
    `<< /Size ${offsets.length} /Root 1 0 R >>`,
    "startxref",
    String(xrefStart),
    "%%EOF\n",
  ].join("\n");
  parts.push(Buffer.from(trailer, "utf-8"));

  return Buffer.concat(parts);
}

/**
 * Generates a valid PDF 1.4 containing a minimal 1x1 raster XObject image and
 * zero selectable text operators (simulates a scanned/image-only lab report).
 */
export function buildScannedImageOnlyPdf(): Buffer {
  return buildPdfWithImageAndText([]);
}

/**
 * Generates a valid hybrid PDF 1.4 containing short header/footer text (between
 * 50 and 250 chars) plus an embedded raster XObject image (e.g. scanned table).
 */
export function buildHybridLabReportPdf(): Buffer {
  return buildPdfWithImageAndText([
    "LABORATORIO BINDERLEX DIAGNOSTICS",
    "Collection Date: 2026-12-15 | Sample ID: HYB-001",
    "Results attached as scanned image below.",
  ]);
}

/**
 * Generates a valid digital PDF 1.4 containing rich clinical text (>300 chars)
 * plus a small embedded logo image XObject (must classify as DIGITAL_PDF, not HYBRID_PDF).
 */
export function buildDigitalPdfWithLogo(runTag = "digital-logo"): Buffer {
  return buildPdfWithImageAndText([
    "HEALTH VITALS CLINICAL LABORATORY REPORT",
    `Sample ID: ${runTag} | Collection Date: 2026-12-15`,
    "Patient: Synthetic Test Subject | Lab: Binderlex Diagnostics",
    "------------------------------------------------------------",
    "GLUCOSE METABOLISM:",
    "  Glicose (Fasting Glucose): 94.0 mg/dL (Ref: 70 - 99 mg/dL)",
    "  HbA1c (Glycated Hemoglobin): 5.3 % (Ref: 4.0 - 5.6 %)",
    "LIPID PANEL:",
    "  Colesterol Total (Total Cholesterol): 182.0 mg/dL (Ref: < 200 mg/dL)",
    "  HDL Colesterol: 52.0 mg/dL (Ref: 40 - 60 mg/dL)",
    "  LDL Colesterol: 108.0 mg/dL (Ref: < 130 mg/dL)",
    "  Triglicerideos: 110.0 mg/dL (Ref: < 150 mg/dL)",
  ]);
}

/**
 * Generates a PDF 1.4 declaring a Standard security handler `/Encrypt` dictionary
 * so `pdf-parse` rejects with a password/encryption error.
 */
export function buildPasswordProtectedPdf(): Buffer {
  const dummyHex32 = "00".repeat(32);
  const textOps = buildTextStream(["Encrypted synthetic placeholder"]);

  return assemblePdf(
    [
      "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
      "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
      "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>\nendobj\n",
      `4 0 obj\n<< /Length ${Buffer.byteLength(textOps, "utf-8")} >>\nstream\n${textOps}\nendstream\nendobj\n`,
      `5 0 obj\n<< /Filter /Standard /V 1 /R 2 /Length 40 /P -4 /O <${dummyHex32}> /U <${dummyHex32}> >>\nendobj\n`,
    ],
    ` /Encrypt 5 0 R /ID [<${"aa".repeat(16)}> <${"aa".repeat(16)}>]`,
  );
}

export const CORRUPTED_PDF_BUFFER: Buffer = Buffer.from("not a valid pdf content");
export const EMPTY_PDF_BUFFER: Buffer = Buffer.alloc(0);

export function writeSyntheticPdf(buffer: Buffer, outputPath: string): Buffer {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, buffer);
  return buffer;
}
