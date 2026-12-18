import fs from "node:fs";
import path from "node:path";

/**
 * Generates a valid PDF 1.4 binary containing realistic clinical lab report text
 * (>300 characters) so `pdf-parse` cleanly extracts text and passes the worker's
 * minimum length guard (`>= 50` chars).
 */
export function buildSyntheticLabReportPdf(runTag = "loadtest"): Buffer {
  const lines = [
    "HEALTH VITALS CLINICAL LABORATORY REPORT",
    `Sample ID: ${runTag} | Collection Date: 2026-12-15`,
    "Patient: Synthetic Load Test Subject | Lab: Binderlex Diagnostics",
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
  ];

  const escapedLines = lines.map((line) =>
    line.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)"),
  );

  const textOps = [
    "BT",
    "/F1 10 Tf",
    "40 760 Td",
    "14 TL",
    ...escapedLines.map((line, idx) => (idx === 0 ? `(${line}) Tj` : `T* (${line}) Tj`)),
    "ET",
  ].join("\n");

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(textOps, "utf-8")} >>\nstream\n${textOps}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];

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
  const xrefLines = [`xref`, `0 ${objects.length + 1}`, "0000000000 65535 f "];
  for (let i = 1; i < offsets.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n `);
  }

  const trailer = [
    ...xrefLines,
    "trailer",
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    "startxref",
    String(xrefStart),
    "%%EOF\n",
  ].join("\n");

  parts.push(trailer);
  return Buffer.from(parts.join(""), "utf-8");
}

export function writeSyntheticLabReportPdf(outputPath: string, runTag = "loadtest"): Buffer {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const pdf = buildSyntheticLabReportPdf(runTag);
  fs.writeFileSync(outputPath, pdf);
  return pdf;
}
