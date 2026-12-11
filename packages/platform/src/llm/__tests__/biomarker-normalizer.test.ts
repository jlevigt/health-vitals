import { describe, expect, it } from "bun:test";
import { normalizeBiomarker, slugifyBiomarkerName } from "../biomarker-normalizer.ts";

describe("biomarker-normalizer (LOINC & clinical aliases)", () => {
  it("merges LOINC codes regardless of raw or LLM-invented names", () => {
    expect(
      normalizeBiomarker({
        canonicalName: "colesterol_bom",
        loincCode: "2085-9",
        rawName: "HDL",
      }).canonicalName,
    ).toBe("hdl_cholesterol");

    expect(
      normalizeBiomarker({
        canonicalName: "ldl_calculado",
        loincCode: "13457-7",
        rawName: "LDL",
      }).canonicalName,
    ).toBe("ldl_cholesterol");

    expect(
      normalizeBiomarker({
        canonicalName: "glicemia_qualquer",
        loincCode: "1558-6",
      }).canonicalName,
    ).toBe("fasting_glucose");
  });

  it("merges Portuguese and English aliases into identical canonical names", () => {
    expect(normalizeBiomarker({ canonicalName: "hdl" }).canonicalName).toBe("hdl_cholesterol");
    expect(normalizeBiomarker({ canonicalName: "hdl_d", rawName: "HDL-D" }).canonicalName).toBe(
      "hdl_cholesterol",
    );
    expect(normalizeBiomarker({ canonicalName: "colesterol_hdl" }).canonicalName).toBe(
      "hdl_cholesterol",
    );
    expect(normalizeBiomarker({ canonicalName: "ldl" }).canonicalName).toBe("ldl_cholesterol");
    expect(normalizeBiomarker({ canonicalName: "colesterol_ldl" }).canonicalName).toBe(
      "ldl_cholesterol",
    );
    expect(normalizeBiomarker({ canonicalName: "colesterol_total" }).canonicalName).toBe(
      "total_cholesterol",
    );
    expect(normalizeBiomarker({ canonicalName: "glicose_em_jejum" }).canonicalName).toBe(
      "fasting_glucose",
    );
    expect(normalizeBiomarker({ canonicalName: "glicose_jejum" }).canonicalName).toBe(
      "fasting_glucose",
    );
    expect(normalizeBiomarker({ canonicalName: "glucose" }).canonicalName).toBe("fasting_glucose");
    expect(normalizeBiomarker({ canonicalName: "hemoglobina_glicada_a1c" }).canonicalName).toBe(
      "hba1c",
    );
    expect(
      normalizeBiomarker({ canonicalName: "taxa_de_filtracao_glomerular_estimada" }).canonicalName,
    ).toBe("egfr");
  });

  it("normalizes Clementino Fraga 2018-2026 lab aliases across layout changes", () => {
    expect(
      normalizeBiomarker({
        canonicalName: "tgo",
        rawName: "TRANSAMINASE OXALACÉTICA (TGO - AST)",
      }),
    ).toEqual({ canonicalName: "ast", category: "liver_function", loincCode: "1920-8" });

    expect(
      normalizeBiomarker({
        canonicalName: "aspartato_aminotransferase_ast_tgo",
        rawName: "ASPARTATO AMINOTRANSFERASE (AST-TGO)",
      }),
    ).toEqual({ canonicalName: "ast", category: "liver_function", loincCode: "1920-8" });

    expect(
      normalizeBiomarker({
        canonicalName: "transaminase_piruvica_tgp_alt",
        rawName: "TRANSAMINASE PIRÚVICA (TGP - ALT)",
      }),
    ).toEqual({ canonicalName: "alt", category: "liver_function", loincCode: "1742-6" });

    expect(
      normalizeBiomarker({
        canonicalName: "25_hidroxivitamina_d",
        rawName: "25-HIDROXIVITAMINA D",
      }),
    ).toEqual({ canonicalName: "vitamin_d", category: "other", loincCode: "1989-3" });

    expect(normalizeBiomarker({ canonicalName: "v_c_m", rawName: "V.C.M." }).canonicalName).toBe(
      "mcv",
    );
    expect(normalizeBiomarker({ canonicalName: "h_c_m", rawName: "H.C.M." }).canonicalName).toBe(
      "mch",
    );
    expect(
      normalizeBiomarker({ canonicalName: "c_h_c_m", rawName: "C.H.C.M." }).canonicalName,
    ).toBe("mchc");
    expect(normalizeBiomarker({ canonicalName: "r_d_w", rawName: "R.D.W." }).canonicalName).toBe(
      "rdw",
    );
    expect(
      normalizeBiomarker({
        canonicalName: "proteina_c_reativa_alta_sensibilidade",
        rawName: "PROTEÍNA C REATIVA - ALTA SENSIBILIDADE",
      }),
    ).toEqual({ canonicalName: "hs_crp", category: "other", loincCode: "30522-7" });
    expect(
      normalizeBiomarker({
        canonicalName: "tsh_hormonio_tireoestimulante",
        rawName: "TSH - HORMÔNIO TIREOESTIMULANTE",
      }),
    ).toEqual({ canonicalName: "tsh", category: "hormones", loincCode: "3016-3" });
  });

  it("preserves _percent canonical names and percent LOINC codes for dual-unit differentials", () => {
    // Even if LLM passes the absolute LOINC (751-8), `%` unit forces neutrophils_percent (770-8)
    expect(
      normalizeBiomarker({
        canonicalName: "neutrophils",
        loincCode: "751-8",
        rawName: "Neutrófilos (%)",
        rawUnit: "%",
        baseUnit: "percent",
      }),
    ).toEqual({
      canonicalName: "neutrophils_percent",
      category: "hematology",
      loincCode: "770-8",
    });

    expect(
      normalizeBiomarker({
        canonicalName: "lymphocytes_percent",
        loincCode: "731-0",
        rawName: "Linfócitos (%)",
        rawUnit: "%",
      }),
    ).toEqual({
      canonicalName: "lymphocytes_percent",
      category: "hematology",
      loincCode: "736-9",
    });

    // Electrophoresis Albumin (%) does not collide with serum Albumin (g/dL)
    expect(
      normalizeBiomarker({
        canonicalName: "albumin",
        rawName: "Albumina (%)",
        rawUnit: "%",
        baseUnit: "percent",
      }).canonicalName,
    ).toBe("albumin_percent");

    // Always-percentage analytes keep their standard canonical name
    expect(
      normalizeBiomarker({
        canonicalName: "hba1c",
        rawName: "Hemoglobina Glicada A1c",
        rawUnit: "%",
        baseUnit: "percent",
      }).canonicalName,
    ).toBe("hba1c");
  });

  it("falls back cleanly to slugified canonical name for unknown biomarkers", () => {
    expect(slugifyBiomarkerName("Ácido Úrico Sérico")).toBe("acido_urico_serico");
    expect(normalizeBiomarker({ canonicalName: "Vitamina K2" }).canonicalName).toBe("vitamina_k2");
  });
});
