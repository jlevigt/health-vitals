import { describe, expect, it } from "bun:test";
import type { TrendSeries } from "@health-vitals/contracts";
import {
  filterDashboardSeries,
  HIDDEN_BIOMARKERS_STORAGE_KEY,
  loadHiddenBiomarkers,
  saveHiddenBiomarkers,
  setProfileBiomarkersVisibility,
  toggleBiomarkerVisibility,
} from "./biomarkerSelection";

function createMemoryStorage(initial?: Record<string, string>) {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    dump: () => Object.fromEntries(store.entries()),
  };
}

function makeSeries(
  canonical_name: string,
  value: number,
  low: number | null,
  high: number | null,
  raw_name?: string,
): TrendSeries {
  return {
    canonical_name,
    unit: "mg/dL",
    ...(raw_name ? { raw_name } : {}),
    points: [
      {
        date: "2026-11-14",
        value,
        reference_low: low,
        reference_high: high,
      },
    ],
  };
}

describe("biomarkerSelection storage helpers", () => {
  it("persists and reloads hidden biomarker sets deterministically", () => {
    const storage = createMemoryStorage();
    const hidden = new Set(["uric_acid", "albumin"]);

    saveHiddenBiomarkers(hidden, storage);
    expect(storage.dump()[HIDDEN_BIOMARKERS_STORAGE_KEY]).toBe('["albumin","uric_acid"]');

    const loaded = loadHiddenBiomarkers(storage);
    expect(Array.from(loaded).sort()).toEqual(["albumin", "uric_acid"]);
  });

  it("handles missing, malformed, or non-array storage payloads safely", () => {
    expect(loadHiddenBiomarkers(createMemoryStorage()).size).toBe(0);
    expect(
      loadHiddenBiomarkers(createMemoryStorage({ [HIDDEN_BIOMARKERS_STORAGE_KEY]: "{bad json" }))
        .size,
    ).toBe(0);
    expect(
      loadHiddenBiomarkers(createMemoryStorage({ [HIDDEN_BIOMARKERS_STORAGE_KEY]: '"not-array"' }))
        .size,
    ).toBe(0);
    expect(
      Array.from(
        loadHiddenBiomarkers(
          createMemoryStorage({ [HIDDEN_BIOMARKERS_STORAGE_KEY]: '["ldl", 42, null, "alt"]' }),
        ),
      ),
    ).toEqual(["ldl", "alt"]);
  });

  it("gracefully ignores storage exceptions", () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota exceeded");
      },
    };
    expect(loadHiddenBiomarkers(throwingStorage).size).toBe(0);
    expect(() => saveHiddenBiomarkers(new Set(["ldl"]), throwingStorage)).not.toThrow();
  });
});

describe("biomarkerSelection visibility helpers", () => {
  it("toggles individual biomarker visibility without mutating the input set", () => {
    const initial = new Set(["ldl_cholesterol"]);
    const afterAdd = toggleBiomarkerVisibility(initial, "alt");
    expect(initial.has("alt")).toBe(false);
    expect(Array.from(afterAdd).sort()).toEqual(["alt", "ldl_cholesterol"]);

    const afterRemove = toggleBiomarkerVisibility(afterAdd, "ldl_cholesterol");
    expect(Array.from(afterRemove)).toEqual(["alt"]);
  });

  it("hides and restores all biomarkers for a profile group", () => {
    const initial = new Set(["uric_acid"]);
    const hiddenAll = setProfileBiomarkersVisibility(
      initial,
      ["total_cholesterol", "ldl_cholesterol"],
      false,
    );
    expect(Array.from(hiddenAll).sort()).toEqual([
      "ldl_cholesterol",
      "total_cholesterol",
      "uric_acid",
    ]);

    const restored = setProfileBiomarkersVisibility(
      hiddenAll,
      ["total_cholesterol", "ldl_cholesterol"],
      true,
    );
    expect(Array.from(restored)).toEqual(["uric_acid"]);
  });
});

describe("filterDashboardSeries", () => {
  const sample: TrendSeries[] = [
    makeSeries("ldl_cholesterol", 118, 0, 100, "Colesterol LDL"),
    makeSeries("hdl_cholesterol", 52, 40, 60, "Colesterol HDL"),
    makeSeries("uric_acid", 5.1, 3.4, 7.0, "Ácido Úrico"),
    makeSeries("hemoglobin", 12.2, 13.5, 17.5, "Hemoglobina"),
  ];

  it("excludes hidden biomarkers", () => {
    const result = filterDashboardSeries(sample, {
      hiddenBiomarkers: new Set(["hdl_cholesterol", "uric_acid"]),
      statusFilter: "all",
      searchQuery: "",
    });
    expect(result.map((s) => s.canonical_name)).toEqual(["ldl_cholesterol", "hemoglobin"]);
  });

  it("filters to in-range (normal) biomarkers when statusFilter is normal", () => {
    const result = filterDashboardSeries(sample, {
      hiddenBiomarkers: new Set(),
      statusFilter: "normal",
      searchQuery: "",
    });
    expect(result.map((s) => s.canonical_name)).toEqual(["hdl_cholesterol", "uric_acid"]);
  });

  it("filters to out-of-range (high/low) biomarkers when statusFilter is attention", () => {
    const result = filterDashboardSeries(sample, {
      hiddenBiomarkers: new Set(),
      statusFilter: "attention",
      searchQuery: "",
    });
    expect(result.map((s) => s.canonical_name)).toEqual(["ldl_cholesterol", "hemoglobin"]);
  });

  it("matches diacritic-insensitive search across localized labels, canonical names, and raw names", () => {
    const labels: Record<string, string> = {
      uric_acid: "Ácido Úrico",
      ldl_cholesterol: "Colesterol LDL",
    };
    const result = filterDashboardSeries(sample, {
      hiddenBiomarkers: new Set(),
      statusFilter: "all",
      searchQuery: "acido urico",
      getLabel: (name) => labels[name] ?? name,
    });
    expect(result.map((s) => s.canonical_name)).toEqual(["uric_acid"]);
  });

  it("matches English parenthetical deep-link queries like AST (SGOT) and ALT (SGPT) under pt-BR labels", () => {
    const hepaticSample: TrendSeries[] = [
      makeSeries("ast", 29, 10, 40, "TGO (AST)"),
      makeSeries("alt", 44, 7, 40, "TGP (ALT)"),
    ];
    const ptLabels: Record<string, string> = {
      ast: "TGO (AST)",
      alt: "TGP (ALT)",
    };

    expect(
      filterDashboardSeries(hepaticSample, {
        hiddenBiomarkers: new Set(),
        statusFilter: "all",
        searchQuery: "AST (SGOT)",
        getLabel: (name) => ptLabels[name] ?? name,
      }).map((s) => s.canonical_name),
    ).toEqual(["ast"]);

    expect(
      filterDashboardSeries(hepaticSample, {
        hiddenBiomarkers: new Set(),
        statusFilter: "all",
        searchQuery: "ALT (SGPT)",
        getLabel: (name) => ptLabels[name] ?? name,
      }).map((s) => s.canonical_name),
    ).toEqual(["alt"]);
  });
});
