import type { ObservationCategory } from "@health-vitals/contracts";

export type BiomarkerCategory = ObservationCategory;

export interface CanonicalBiomarker {
  canonicalName: string;
  category?: BiomarkerCategory;
  loincCode?: string;
}

/**
 * Dual-unit analytes (absolute + relative % columns) that require distinct
 * `_percent` canonical names and LOINC codes when measured in `%`.
 */
const PERCENT_DUAL_UNIT_BIOMARKERS: Readonly<Record<string, CanonicalBiomarker>> = {
  neutrophils: {
    canonicalName: "neutrophils_percent",
    category: "hematology",
    loincCode: "770-8",
  },
  lymphocytes: {
    canonicalName: "lymphocytes_percent",
    category: "hematology",
    loincCode: "736-9",
  },
  eosinophils: {
    canonicalName: "eosinophils_percent",
    category: "hematology",
    loincCode: "713-8",
  },
  basophils: {
    canonicalName: "basophils_percent",
    category: "hematology",
    loincCode: "706-2",
  },
  monocytes: {
    canonicalName: "monocytes_percent",
    category: "hematology",
    loincCode: "5905-5",
  },
  band_neutrophils: {
    canonicalName: "band_neutrophils_percent",
    category: "hematology",
    loincCode: "26508-2",
  },
  segmented_neutrophils: {
    canonicalName: "segmented_neutrophils_percent",
    category: "hematology",
    loincCode: "769-0",
  },
  albumin: {
    canonicalName: "albumin_percent",
    category: "other",
  },
  alpha_1_globulin: {
    canonicalName: "alpha_1_globulin_percent",
    category: "other",
  },
  alpha_2_globulin: {
    canonicalName: "alpha_2_globulin_percent",
    category: "other",
  },
  beta_globulin: {
    canonicalName: "beta_globulin_percent",
    category: "other",
  },
  gamma_globulin: {
    canonicalName: "gamma_globulin_percent",
    category: "other",
  },
};

/**
 * LOINC code -> standardized canonical biomarker registry
 * Covers core clinical panels (lipid, glucose, renal, hematology, liver, hormones, vitamins).
 */
const LOINC_TO_BIOMARKER: Readonly<Record<string, CanonicalBiomarker>> = {
  // Lipid Panel
  "2093-3": { canonicalName: "total_cholesterol", category: "lipid_panel", loincCode: "2093-3" },
  "2085-9": { canonicalName: "hdl_cholesterol", category: "lipid_panel", loincCode: "2085-9" },
  "2089-1": { canonicalName: "ldl_cholesterol", category: "lipid_panel", loincCode: "2089-1" },
  "13457-7": { canonicalName: "ldl_cholesterol", category: "lipid_panel", loincCode: "13457-7" },
  "18262-6": { canonicalName: "ldl_cholesterol", category: "lipid_panel", loincCode: "18262-6" },
  "2571-8": { canonicalName: "triglycerides", category: "lipid_panel", loincCode: "2571-8" },
  "13458-5": { canonicalName: "vldl_cholesterol", category: "lipid_panel", loincCode: "13458-5" },
  "2091-7": { canonicalName: "vldl_cholesterol", category: "lipid_panel", loincCode: "2091-7" },
  "43396-1": {
    canonicalName: "non_hdl_cholesterol",
    category: "lipid_panel",
    loincCode: "43396-1",
  },
  "1869-7": { canonicalName: "apolipoprotein_a1", category: "lipid_panel", loincCode: "1869-7" },
  "1884-6": { canonicalName: "apolipoprotein_b", category: "lipid_panel", loincCode: "1884-6" },

  // Glucose Metabolism
  "1558-6": {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "1558-6",
  },
  "2345-7": {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "2345-7",
  },
  "2339-0": {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "2339-0",
  },
  "4548-4": { canonicalName: "hba1c", category: "glucose_metabolism", loincCode: "4548-4" },
  "17856-6": { canonicalName: "hba1c", category: "glucose_metabolism", loincCode: "17856-6" },
  "27353-2": {
    canonicalName: "estimated_average_glucose",
    category: "glucose_metabolism",
    loincCode: "27353-2",
  },
  "20448-7": { canonicalName: "insulin", category: "glucose_metabolism", loincCode: "20448-7" },

  // Renal Function & Electrolytes
  "2160-0": { canonicalName: "creatinine", category: "renal_function", loincCode: "2160-0" },
  "3094-0": { canonicalName: "urea", category: "renal_function", loincCode: "3094-0" },
  "3084-1": { canonicalName: "uric_acid", category: "renal_function", loincCode: "3084-1" },
  "62238-1": { canonicalName: "egfr", category: "renal_function", loincCode: "62238-1" },
  "98979-8": { canonicalName: "egfr", category: "renal_function", loincCode: "98979-8" },
  "33914-3": { canonicalName: "egfr", category: "renal_function", loincCode: "33914-3" },
  "1751-7": { canonicalName: "albumin", category: "renal_function", loincCode: "1751-7" },
  "2885-2": { canonicalName: "total_protein", category: "other", loincCode: "2885-2" },
  "2951-2": { canonicalName: "sodium", category: "renal_function", loincCode: "2951-2" },
  "2823-3": { canonicalName: "potassium", category: "renal_function", loincCode: "2823-3" },

  // Hematology
  "718-7": { canonicalName: "hemoglobin", category: "hematology", loincCode: "718-7" },
  "4544-3": { canonicalName: "hematocrit", category: "hematology", loincCode: "4544-3" },
  "789-8": { canonicalName: "erythrocytes", category: "hematology", loincCode: "789-8" },
  "787-2": { canonicalName: "mcv", category: "hematology", loincCode: "787-2" },
  "785-6": { canonicalName: "mch", category: "hematology", loincCode: "785-6" },
  "786-4": { canonicalName: "mchc", category: "hematology", loincCode: "786-4" },
  "788-0": { canonicalName: "rdw", category: "hematology", loincCode: "788-0" },
  "32623-1": { canonicalName: "mpv", category: "hematology", loincCode: "32623-1" },
  "6690-2": { canonicalName: "leukocytes", category: "hematology", loincCode: "6690-2" },
  "751-8": { canonicalName: "neutrophils", category: "hematology", loincCode: "751-8" },
  "770-8": { canonicalName: "neutrophils_percent", category: "hematology", loincCode: "770-8" },
  "731-0": { canonicalName: "lymphocytes", category: "hematology", loincCode: "731-0" },
  "736-9": { canonicalName: "lymphocytes_percent", category: "hematology", loincCode: "736-9" },
  "711-2": { canonicalName: "eosinophils", category: "hematology", loincCode: "711-2" },
  "713-8": { canonicalName: "eosinophils_percent", category: "hematology", loincCode: "713-8" },
  "704-7": { canonicalName: "basophils", category: "hematology", loincCode: "704-7" },
  "706-2": { canonicalName: "basophils_percent", category: "hematology", loincCode: "706-2" },
  "742-7": { canonicalName: "monocytes", category: "hematology", loincCode: "742-7" },
  "5905-5": { canonicalName: "monocytes_percent", category: "hematology", loincCode: "5905-5" },
  "26508-2": {
    canonicalName: "band_neutrophils_percent",
    category: "hematology",
    loincCode: "26508-2",
  },
  "769-0": {
    canonicalName: "segmented_neutrophils_percent",
    category: "hematology",
    loincCode: "769-0",
  },
  "777-3": { canonicalName: "platelets", category: "hematology", loincCode: "777-3" },
  "2276-4": { canonicalName: "ferritin", category: "hematology", loincCode: "2276-4" },
  "2498-4": { canonicalName: "serum_iron", category: "hematology", loincCode: "2498-4" },
  "4537-7": { canonicalName: "esr", category: "hematology", loincCode: "4537-7" },

  // Liver Function
  "1920-8": { canonicalName: "ast", category: "liver_function", loincCode: "1920-8" },
  "1742-6": { canonicalName: "alt", category: "liver_function", loincCode: "1742-6" },
  "2324-2": { canonicalName: "ggt", category: "liver_function", loincCode: "2324-2" },

  // Hormones
  "3016-3": { canonicalName: "tsh", category: "hormones", loincCode: "3016-3" },
  "3024-7": { canonicalName: "free_t4", category: "hormones", loincCode: "3024-7" },
  "3026-2": { canonicalName: "total_t4", category: "hormones", loincCode: "3026-2" },
  "3051-0": { canonicalName: "free_t3", category: "hormones", loincCode: "3051-0" },
  "3053-6": { canonicalName: "total_t3", category: "hormones", loincCode: "3053-6" },
  "2986-8": { canonicalName: "total_testosterone", category: "hormones", loincCode: "2986-8" },
  "2991-8": { canonicalName: "free_testosterone", category: "hormones", loincCode: "2991-8" },
  "2243-4": { canonicalName: "estradiol", category: "hormones", loincCode: "2243-4" },
  "2842-3": { canonicalName: "prolactin", category: "hormones", loincCode: "2842-3" },
  "2191-5": { canonicalName: "dhea", category: "hormones", loincCode: "2191-5" },

  // Vitamins, Minerals & Inflammation
  "2132-9": { canonicalName: "vitamin_b12", category: "other", loincCode: "2132-9" },
  "1989-3": { canonicalName: "vitamin_d", category: "other", loincCode: "1989-3" },
  "2284-8": { canonicalName: "folic_acid", category: "other", loincCode: "2284-8" },
  "17861-6": { canonicalName: "calcium", category: "other", loincCode: "17861-6" },
  "19123-9": { canonicalName: "magnesium", category: "other", loincCode: "19123-9" },
  "2601-3": { canonicalName: "zinc", category: "other", loincCode: "2601-3" },
  "30522-7": { canonicalName: "hs_crp", category: "other", loincCode: "30522-7" },
};

/**
 * Normalized PT-BR & EN aliases -> standardized canonical biomarker
 */
const ALIAS_TO_BIOMARKER: Readonly<Record<string, CanonicalBiomarker>> = {
  // Lipid Panel
  total_cholesterol: {
    canonicalName: "total_cholesterol",
    category: "lipid_panel",
    loincCode: "2093-3",
  },
  cholesterol_total: {
    canonicalName: "total_cholesterol",
    category: "lipid_panel",
    loincCode: "2093-3",
  },
  colesterol_total: {
    canonicalName: "total_cholesterol",
    category: "lipid_panel",
    loincCode: "2093-3",
  },
  dosagem_de_colesterol_total: {
    canonicalName: "total_cholesterol",
    category: "lipid_panel",
    loincCode: "2093-3",
  },
  colesterol: { canonicalName: "total_cholesterol", category: "lipid_panel", loincCode: "2093-3" },

  hdl: { canonicalName: "hdl_cholesterol", category: "lipid_panel", loincCode: "2085-9" },
  hdl_c: { canonicalName: "hdl_cholesterol", category: "lipid_panel", loincCode: "2085-9" },
  hdl_d: { canonicalName: "hdl_cholesterol", category: "lipid_panel", loincCode: "2085-9" },
  hdl_cholesterol: {
    canonicalName: "hdl_cholesterol",
    category: "lipid_panel",
    loincCode: "2085-9",
  },
  colesterol_hdl: {
    canonicalName: "hdl_cholesterol",
    category: "lipid_panel",
    loincCode: "2085-9",
  },
  hdl_colesterol: {
    canonicalName: "hdl_cholesterol",
    category: "lipid_panel",
    loincCode: "2085-9",
  },
  dosagem_de_colesterol_hdl: {
    canonicalName: "hdl_cholesterol",
    category: "lipid_panel",
    loincCode: "2085-9",
  },

  ldl: { canonicalName: "ldl_cholesterol", category: "lipid_panel", loincCode: "2089-1" },
  ldl_c: { canonicalName: "ldl_cholesterol", category: "lipid_panel", loincCode: "2089-1" },
  ldl_cholesterol: {
    canonicalName: "ldl_cholesterol",
    category: "lipid_panel",
    loincCode: "2089-1",
  },
  colesterol_ldl: {
    canonicalName: "ldl_cholesterol",
    category: "lipid_panel",
    loincCode: "2089-1",
  },
  ldl_colesterol: {
    canonicalName: "ldl_cholesterol",
    category: "lipid_panel",
    loincCode: "2089-1",
  },
  dosagem_de_colesterol_ldl: {
    canonicalName: "ldl_cholesterol",
    category: "lipid_panel",
    loincCode: "2089-1",
  },

  vldl: { canonicalName: "vldl_cholesterol", category: "lipid_panel", loincCode: "13458-5" },
  vldl_cholesterol: {
    canonicalName: "vldl_cholesterol",
    category: "lipid_panel",
    loincCode: "13458-5",
  },
  colesterol_vldl: {
    canonicalName: "vldl_cholesterol",
    category: "lipid_panel",
    loincCode: "13458-5",
  },
  vldl_colesterol: {
    canonicalName: "vldl_cholesterol",
    category: "lipid_panel",
    loincCode: "13458-5",
  },

  non_hdl_cholesterol: {
    canonicalName: "non_hdl_cholesterol",
    category: "lipid_panel",
    loincCode: "43396-1",
  },
  colesterol_nao_hdl: {
    canonicalName: "non_hdl_cholesterol",
    category: "lipid_panel",
    loincCode: "43396-1",
  },
  nao_hdl_colesterol: {
    canonicalName: "non_hdl_cholesterol",
    category: "lipid_panel",
    loincCode: "43396-1",
  },
  nao_hdl: { canonicalName: "non_hdl_cholesterol", category: "lipid_panel", loincCode: "43396-1" },
  non_hdl: { canonicalName: "non_hdl_cholesterol", category: "lipid_panel", loincCode: "43396-1" },

  triglycerides: { canonicalName: "triglycerides", category: "lipid_panel", loincCode: "2571-8" },
  triglicerideos: { canonicalName: "triglycerides", category: "lipid_panel", loincCode: "2571-8" },
  triglicerides: { canonicalName: "triglycerides", category: "lipid_panel", loincCode: "2571-8" },
  dosagem_de_triglicerideos: {
    canonicalName: "triglycerides",
    category: "lipid_panel",
    loincCode: "2571-8",
  },
  dosagem_de_triglicerides: {
    canonicalName: "triglycerides",
    category: "lipid_panel",
    loincCode: "2571-8",
  },
  apolipoproteina_a_1: {
    canonicalName: "apolipoprotein_a1",
    category: "lipid_panel",
    loincCode: "1869-7",
  },
  apolipoproteina_b: {
    canonicalName: "apolipoprotein_b",
    category: "lipid_panel",
    loincCode: "1884-6",
  },

  // Glucose Metabolism
  fasting_glucose: {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "1558-6",
  },
  glucose: {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "1558-6",
  },
  glicose: {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "1558-6",
  },
  glicemia: {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "1558-6",
  },
  glicose_jejum: {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "1558-6",
  },
  glicose_em_jejum: {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "1558-6",
  },
  glicemia_jejum: {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "1558-6",
  },
  glicemia_em_jejum: {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "1558-6",
  },
  dosagem_de_glicose_em_jejum: {
    canonicalName: "fasting_glucose",
    category: "glucose_metabolism",
    loincCode: "1558-6",
  },

  hba1c: { canonicalName: "hba1c", category: "glucose_metabolism", loincCode: "4548-4" },
  a1c: { canonicalName: "hba1c", category: "glucose_metabolism", loincCode: "4548-4" },
  hemoglobin_a1c: { canonicalName: "hba1c", category: "glucose_metabolism", loincCode: "4548-4" },
  hemoglobina_glicada: {
    canonicalName: "hba1c",
    category: "glucose_metabolism",
    loincCode: "4548-4",
  },
  hemoglobina_glicada_a1c: {
    canonicalName: "hba1c",
    category: "glucose_metabolism",
    loincCode: "4548-4",
  },

  estimated_average_glucose: {
    canonicalName: "estimated_average_glucose",
    category: "glucose_metabolism",
    loincCode: "27353-2",
  },
  glicemia_media_estimada: {
    canonicalName: "estimated_average_glucose",
    category: "glucose_metabolism",
    loincCode: "27353-2",
  },
  estimativa_da_glicemia_media: {
    canonicalName: "estimated_average_glucose",
    category: "glucose_metabolism",
    loincCode: "27353-2",
  },
  estimativa_da_glicemia_media_egm: {
    canonicalName: "estimated_average_glucose",
    category: "glucose_metabolism",
    loincCode: "27353-2",
  },
  egm: {
    canonicalName: "estimated_average_glucose",
    category: "glucose_metabolism",
    loincCode: "27353-2",
  },

  insulin: { canonicalName: "insulin", category: "glucose_metabolism", loincCode: "20448-7" },
  insulina: { canonicalName: "insulin", category: "glucose_metabolism", loincCode: "20448-7" },
  dosagem_de_insulina: {
    canonicalName: "insulin",
    category: "glucose_metabolism",
    loincCode: "20448-7",
  },
  homa_ir: { canonicalName: "homa_ir", category: "glucose_metabolism" },
  indice_homa_ir: { canonicalName: "homa_ir", category: "glucose_metabolism" },

  // Renal Function & Electrolytes
  creatinine: { canonicalName: "creatinine", category: "renal_function", loincCode: "2160-0" },
  creatinina: { canonicalName: "creatinine", category: "renal_function", loincCode: "2160-0" },
  dosagem_de_creatinina: {
    canonicalName: "creatinine",
    category: "renal_function",
    loincCode: "2160-0",
  },

  urea: { canonicalName: "urea", category: "renal_function", loincCode: "3094-0" },
  ureia: { canonicalName: "urea", category: "renal_function", loincCode: "3094-0" },
  dosagem_de_ureia: { canonicalName: "urea", category: "renal_function", loincCode: "3094-0" },

  uric_acid: { canonicalName: "uric_acid", category: "renal_function", loincCode: "3084-1" },
  acido_urico: { canonicalName: "uric_acid", category: "renal_function", loincCode: "3084-1" },
  dosagem_de_acido_urico: {
    canonicalName: "uric_acid",
    category: "renal_function",
    loincCode: "3084-1",
  },

  egfr: { canonicalName: "egfr", category: "renal_function", loincCode: "62238-1" },
  estimated_gfr: { canonicalName: "egfr", category: "renal_function", loincCode: "62238-1" },
  etfg: { canonicalName: "egfr", category: "renal_function", loincCode: "62238-1" },
  taxa_de_filtracao_glomerular: {
    canonicalName: "egfr",
    category: "renal_function",
    loincCode: "62238-1",
  },
  taxa_filtracao_glomerular: {
    canonicalName: "egfr",
    category: "renal_function",
    loincCode: "62238-1",
  },
  taxa_de_filtracao_glomerular_estimada: {
    canonicalName: "egfr",
    category: "renal_function",
    loincCode: "62238-1",
  },
  taxa_de_filtracao_glomerular_estimada_etfg: {
    canonicalName: "egfr",
    category: "renal_function",
    loincCode: "62238-1",
  },

  albumin: { canonicalName: "albumin", category: "renal_function", loincCode: "1751-7" },
  albumina: { canonicalName: "albumin", category: "renal_function", loincCode: "1751-7" },
  total_protein: { canonicalName: "total_protein", category: "other", loincCode: "2885-2" },
  proteinas_totais: { canonicalName: "total_protein", category: "other", loincCode: "2885-2" },
  alfa_1: { canonicalName: "alpha_1_globulin", category: "other" },
  alfa_2: { canonicalName: "alpha_2_globulin", category: "other" },
  beta: { canonicalName: "beta_globulin", category: "other" },
  gama: { canonicalName: "gamma_globulin", category: "other" },

  sodium: { canonicalName: "sodium", category: "renal_function", loincCode: "2951-2" },
  sodio: { canonicalName: "sodium", category: "renal_function", loincCode: "2951-2" },
  dosagem_de_sodio: { canonicalName: "sodium", category: "renal_function", loincCode: "2951-2" },
  potassium: { canonicalName: "potassium", category: "renal_function", loincCode: "2823-3" },
  potassio: { canonicalName: "potassium", category: "renal_function", loincCode: "2823-3" },
  dosagem_de_potassio: {
    canonicalName: "potassium",
    category: "renal_function",
    loincCode: "2823-3",
  },

  // Hematology
  hemoglobin: { canonicalName: "hemoglobin", category: "hematology", loincCode: "718-7" },
  hemoglobina: { canonicalName: "hemoglobin", category: "hematology", loincCode: "718-7" },
  hematocrit: { canonicalName: "hematocrit", category: "hematology", loincCode: "4544-3" },
  hematocrito: { canonicalName: "hematocrit", category: "hematology", loincCode: "4544-3" },
  erythrocytes: { canonicalName: "erythrocytes", category: "hematology", loincCode: "789-8" },
  rbc: { canonicalName: "erythrocytes", category: "hematology", loincCode: "789-8" },
  red_blood_cells: { canonicalName: "erythrocytes", category: "hematology", loincCode: "789-8" },
  hemacias: { canonicalName: "erythrocytes", category: "hematology", loincCode: "789-8" },
  eritrocitos: { canonicalName: "erythrocytes", category: "hematology", loincCode: "789-8" },
  mcv: { canonicalName: "mcv", category: "hematology", loincCode: "787-2" },
  vcm: { canonicalName: "mcv", category: "hematology", loincCode: "787-2" },
  v_c_m: { canonicalName: "mcv", category: "hematology", loincCode: "787-2" },
  mch: { canonicalName: "mch", category: "hematology", loincCode: "785-6" },
  hcm: { canonicalName: "mch", category: "hematology", loincCode: "785-6" },
  h_c_m: { canonicalName: "mch", category: "hematology", loincCode: "785-6" },
  mchc: { canonicalName: "mchc", category: "hematology", loincCode: "786-4" },
  chcm: { canonicalName: "mchc", category: "hematology", loincCode: "786-4" },
  c_h_c_m: { canonicalName: "mchc", category: "hematology", loincCode: "786-4" },
  rdw: { canonicalName: "rdw", category: "hematology", loincCode: "788-0" },
  r_d_w: { canonicalName: "rdw", category: "hematology", loincCode: "788-0" },
  mpv: { canonicalName: "mpv", category: "hematology", loincCode: "32623-1" },
  m_p_v: { canonicalName: "mpv", category: "hematology", loincCode: "32623-1" },

  leukocytes: { canonicalName: "leukocytes", category: "hematology", loincCode: "6690-2" },
  wbc: { canonicalName: "leukocytes", category: "hematology", loincCode: "6690-2" },
  white_blood_cells: { canonicalName: "leukocytes", category: "hematology", loincCode: "6690-2" },
  leucocitos: { canonicalName: "leukocytes", category: "hematology", loincCode: "6690-2" },
  leucocitos_totais: { canonicalName: "leukocytes", category: "hematology", loincCode: "6690-2" },
  contagem_de_leucocitos: {
    canonicalName: "leukocytes",
    category: "hematology",
    loincCode: "6690-2",
  },
  contagem_total_dos_leucocitos: {
    canonicalName: "leukocytes",
    category: "hematology",
    loincCode: "6690-2",
  },

  neutrophils: { canonicalName: "neutrophils", category: "hematology", loincCode: "751-8" },
  neutrofilos: { canonicalName: "neutrophils", category: "hematology", loincCode: "751-8" },
  lymphocytes: { canonicalName: "lymphocytes", category: "hematology", loincCode: "731-0" },
  linfocitos: { canonicalName: "lymphocytes", category: "hematology", loincCode: "731-0" },
  eosinophils: { canonicalName: "eosinophils", category: "hematology", loincCode: "711-2" },
  eosinofilos: { canonicalName: "eosinophils", category: "hematology", loincCode: "711-2" },
  basophils: { canonicalName: "basophils", category: "hematology", loincCode: "704-7" },
  basofilos: { canonicalName: "basophils", category: "hematology", loincCode: "704-7" },
  monocytes: { canonicalName: "monocytes", category: "hematology", loincCode: "742-7" },
  monocitos: { canonicalName: "monocytes", category: "hematology", loincCode: "742-7" },
  band_cells: { canonicalName: "band_neutrophils", category: "hematology" },
  bands: { canonicalName: "band_neutrophils", category: "hematology" },
  bastoes: { canonicalName: "band_neutrophils", category: "hematology" },
  bastonetes: { canonicalName: "band_neutrophils", category: "hematology" },
  segmented_neutrophils: { canonicalName: "segmented_neutrophils", category: "hematology" },
  segmentados: { canonicalName: "segmented_neutrophils", category: "hematology" },

  platelets: { canonicalName: "platelets", category: "hematology", loincCode: "777-3" },
  plaquetas: { canonicalName: "platelets", category: "hematology", loincCode: "777-3" },
  plaquetas_totais: { canonicalName: "platelets", category: "hematology", loincCode: "777-3" },
  contagem_de_plaquetas: { canonicalName: "platelets", category: "hematology", loincCode: "777-3" },

  ferritin: { canonicalName: "ferritin", category: "hematology", loincCode: "2276-4" },
  ferritina: { canonicalName: "ferritin", category: "hematology", loincCode: "2276-4" },
  ferritina_serica: { canonicalName: "ferritin", category: "hematology", loincCode: "2276-4" },
  serum_iron: { canonicalName: "serum_iron", category: "hematology", loincCode: "2498-4" },
  iron: { canonicalName: "serum_iron", category: "hematology", loincCode: "2498-4" },
  ferro: { canonicalName: "serum_iron", category: "hematology", loincCode: "2498-4" },
  ferro_serico: { canonicalName: "serum_iron", category: "hematology", loincCode: "2498-4" },
  determinacao_do_ferro_serico: {
    canonicalName: "serum_iron",
    category: "hematology",
    loincCode: "2498-4",
  },
  esr: { canonicalName: "esr", category: "hematology", loincCode: "4537-7" },
  vhs: { canonicalName: "esr", category: "hematology", loincCode: "4537-7" },
  hemossedimentacao: { canonicalName: "esr", category: "hematology", loincCode: "4537-7" },
  hemossedimentacao_vhs: { canonicalName: "esr", category: "hematology", loincCode: "4537-7" },

  // Liver Function
  ast: { canonicalName: "ast", category: "liver_function", loincCode: "1920-8" },
  tgo: { canonicalName: "ast", category: "liver_function", loincCode: "1920-8" },
  ast_tgo: { canonicalName: "ast", category: "liver_function", loincCode: "1920-8" },
  tgo_ast: { canonicalName: "ast", category: "liver_function", loincCode: "1920-8" },
  aspartato_aminotransferase: {
    canonicalName: "ast",
    category: "liver_function",
    loincCode: "1920-8",
  },
  aspartato_aminotransferase_ast_tgo: {
    canonicalName: "ast",
    category: "liver_function",
    loincCode: "1920-8",
  },
  transaminase_oxalacetica: {
    canonicalName: "ast",
    category: "liver_function",
    loincCode: "1920-8",
  },
  transaminase_oxalacetica_tgo_ast: {
    canonicalName: "ast",
    category: "liver_function",
    loincCode: "1920-8",
  },

  alt: { canonicalName: "alt", category: "liver_function", loincCode: "1742-6" },
  tgp: { canonicalName: "alt", category: "liver_function", loincCode: "1742-6" },
  alt_tgp: { canonicalName: "alt", category: "liver_function", loincCode: "1742-6" },
  tgp_alt: { canonicalName: "alt", category: "liver_function", loincCode: "1742-6" },
  alanina_aminotransferase: {
    canonicalName: "alt",
    category: "liver_function",
    loincCode: "1742-6",
  },
  alanina_aminotransferase_alt_tgp: {
    canonicalName: "alt",
    category: "liver_function",
    loincCode: "1742-6",
  },
  transaminase_piruvica: { canonicalName: "alt", category: "liver_function", loincCode: "1742-6" },
  transaminase_piruvica_tgp_alt: {
    canonicalName: "alt",
    category: "liver_function",
    loincCode: "1742-6",
  },

  ggt: { canonicalName: "ggt", category: "liver_function", loincCode: "2324-2" },
  gama_gt: { canonicalName: "ggt", category: "liver_function", loincCode: "2324-2" },
  gama_glutamil_transferase: {
    canonicalName: "ggt",
    category: "liver_function",
    loincCode: "2324-2",
  },

  // Hormones
  tsh: { canonicalName: "tsh", category: "hormones", loincCode: "3016-3" },
  dosagem_de_tsh: { canonicalName: "tsh", category: "hormones", loincCode: "3016-3" },
  tsh_hormonio_tireoestimulante: {
    canonicalName: "tsh",
    category: "hormones",
    loincCode: "3016-3",
  },
  free_t4: { canonicalName: "free_t4", category: "hormones", loincCode: "3024-7" },
  t4_livre: { canonicalName: "free_t4", category: "hormones", loincCode: "3024-7" },
  dosagem_de_t4_livre: { canonicalName: "free_t4", category: "hormones", loincCode: "3024-7" },
  total_t4: { canonicalName: "total_t4", category: "hormones", loincCode: "3026-2" },
  dosagem_de_t4: { canonicalName: "total_t4", category: "hormones", loincCode: "3026-2" },
  free_t3: { canonicalName: "free_t3", category: "hormones", loincCode: "3051-0" },
  t3_livre: { canonicalName: "free_t3", category: "hormones", loincCode: "3051-0" },
  total_t3: { canonicalName: "total_t3", category: "hormones", loincCode: "3053-6" },
  dosagem_de_t3: { canonicalName: "total_t3", category: "hormones", loincCode: "3053-6" },
  total_testosterone: {
    canonicalName: "total_testosterone",
    category: "hormones",
    loincCode: "2986-8",
  },
  testosterona_total: {
    canonicalName: "total_testosterone",
    category: "hormones",
    loincCode: "2986-8",
  },
  testosterona_2a_geracao: {
    canonicalName: "total_testosterone",
    category: "hormones",
    loincCode: "2986-8",
  },
  free_testosterone: {
    canonicalName: "free_testosterone",
    category: "hormones",
    loincCode: "2991-8",
  },
  testosterona_livre: {
    canonicalName: "free_testosterone",
    category: "hormones",
    loincCode: "2991-8",
  },
  testosterona_livre_calculada: {
    canonicalName: "free_testosterone",
    category: "hormones",
    loincCode: "2991-8",
  },
  estradiol: { canonicalName: "estradiol", category: "hormones", loincCode: "2243-4" },
  dosagem_de_estradiol: { canonicalName: "estradiol", category: "hormones", loincCode: "2243-4" },
  prolactin: { canonicalName: "prolactin", category: "hormones", loincCode: "2842-3" },
  prolactina: { canonicalName: "prolactin", category: "hormones", loincCode: "2842-3" },
  dosagem_de_prolactina: { canonicalName: "prolactin", category: "hormones", loincCode: "2842-3" },
  dhea: { canonicalName: "dhea", category: "hormones", loincCode: "2191-5" },
  dehidroepiandrosterona: { canonicalName: "dhea", category: "hormones", loincCode: "2191-5" },
  dosagem_serica_de_dhea_dehidroepiandrosterona: {
    canonicalName: "dhea",
    category: "hormones",
    loincCode: "2191-5",
  },

  // Vitamins, Minerals & Inflammation
  vitamin_b12: { canonicalName: "vitamin_b12", category: "other", loincCode: "2132-9" },
  vitamina_b12: { canonicalName: "vitamin_b12", category: "other", loincCode: "2132-9" },
  vitamina_b_12: { canonicalName: "vitamin_b12", category: "other", loincCode: "2132-9" },
  vitamin_d: { canonicalName: "vitamin_d", category: "other", loincCode: "1989-3" },
  vitamina_d: { canonicalName: "vitamin_d", category: "other", loincCode: "1989-3" },
  "25_hidroxivitamina_d": { canonicalName: "vitamin_d", category: "other", loincCode: "1989-3" },
  "25_oh_vitamina_d": { canonicalName: "vitamin_d", category: "other", loincCode: "1989-3" },
  folic_acid: { canonicalName: "folic_acid", category: "other", loincCode: "2284-8" },
  acido_folico: { canonicalName: "folic_acid", category: "other", loincCode: "2284-8" },
  dosagem_de_acido_folico: { canonicalName: "folic_acid", category: "other", loincCode: "2284-8" },
  calcium: { canonicalName: "calcium", category: "other", loincCode: "17861-6" },
  calcio: { canonicalName: "calcium", category: "other", loincCode: "17861-6" },
  dosagem_de_calcio: { canonicalName: "calcium", category: "other", loincCode: "17861-6" },
  magnesium: { canonicalName: "magnesium", category: "other", loincCode: "19123-9" },
  magnesio: { canonicalName: "magnesium", category: "other", loincCode: "19123-9" },
  dosagem_de_magnesio: { canonicalName: "magnesium", category: "other", loincCode: "19123-9" },
  zinc: { canonicalName: "zinc", category: "other", loincCode: "2601-3" },
  zinco: { canonicalName: "zinc", category: "other", loincCode: "2601-3" },
  dosagem_de_zinco: { canonicalName: "zinc", category: "other", loincCode: "2601-3" },
  hs_crp: { canonicalName: "hs_crp", category: "other", loincCode: "30522-7" },
  crp: { canonicalName: "hs_crp", category: "other", loincCode: "30522-7" },
  pcr: { canonicalName: "hs_crp", category: "other", loincCode: "30522-7" },
  proteina_c_reativa: { canonicalName: "hs_crp", category: "other", loincCode: "30522-7" },
  proteina_c_reativa_alta_sensibilidade: {
    canonicalName: "hs_crp",
    category: "other",
    loincCode: "30522-7",
  },
  pcr_ultrassensivel: { canonicalName: "hs_crp", category: "other", loincCode: "30522-7" },
};

/**
 * Strip diacritics, normalize separators to snake_case lowercase.
 */
export function slugifyBiomarkerName(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function resolveBaseBiomarker(
  trimmedLoinc: string | undefined,
  canonicalSlug: string,
  rawSlug: string | undefined,
): CanonicalBiomarker | undefined {
  if (trimmedLoinc && trimmedLoinc in LOINC_TO_BIOMARKER) {
    return LOINC_TO_BIOMARKER[trimmedLoinc];
  }

  if (canonicalSlug in ALIAS_TO_BIOMARKER) {
    return ALIAS_TO_BIOMARKER[canonicalSlug];
  }

  const strippedCanonical = canonicalSlug.replace(/_percent$/, "");
  if (strippedCanonical !== canonicalSlug && strippedCanonical in ALIAS_TO_BIOMARKER) {
    return ALIAS_TO_BIOMARKER[strippedCanonical];
  }

  if (rawSlug && rawSlug in ALIAS_TO_BIOMARKER) {
    return ALIAS_TO_BIOMARKER[rawSlug];
  }

  return undefined;
}

/**
 * Deterministically resolve a biomarker to its standardized canonical_name (and optional LOINC/category)
 * using LOINC terminology first, then PT-BR/EN clinical alias matching.
 * Preserves distinct `_percent` canonical names and LOINC codes for dual-unit differential counts.
 */
export function normalizeBiomarker(input: {
  canonicalName: string;
  loincCode?: string | null;
  rawName?: string | null;
  rawUnit?: string | null;
  baseUnit?: string | null;
}): CanonicalBiomarker {
  const trimmedLoinc = input.loincCode?.trim() || undefined;
  const canonicalSlug = slugifyBiomarkerName(input.canonicalName);
  const rawSlug = input.rawName ? slugifyBiomarkerName(input.rawName) : undefined;
  const isPercentUnit =
    input.baseUnit === "percent" ||
    input.rawUnit?.trim() === "%" ||
    canonicalSlug.endsWith("_percent");

  const resolved = resolveBaseBiomarker(trimmedLoinc, canonicalSlug, rawSlug);

  if (resolved) {
    if (isPercentUnit && resolved.canonicalName in PERCENT_DUAL_UNIT_BIOMARKERS) {
      return PERCENT_DUAL_UNIT_BIOMARKERS[resolved.canonicalName];
    }
    return resolved;
  }

  return {
    canonicalName: canonicalSlug || input.canonicalName,
    ...(trimmedLoinc ? { loincCode: trimmedLoinc } : {}),
  };
}
