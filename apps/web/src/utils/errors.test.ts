import { describe, expect, it } from "bun:test";
import { ErrorCode } from "@health-vitals/contracts";
import { createInstance } from "i18next";
import { DEFAULT_LANGUAGE, I18N_NAMESPACES, resources, type SupportedLanguage } from "@/i18n";
import { extractErrorMessage, getErrorStatus, getLocalizedApiError } from "./errors";

async function createTranslator(language: SupportedLanguage, ns: string = "common") {
  const instance = createInstance();
  await instance.init({
    resources,
    lng: language,
    fallbackLng: DEFAULT_LANGUAGE,
    ns: [...I18N_NAMESPACES],
    defaultNS: ns,
    interpolation: { escapeValue: false },
  });
  return instance.getFixedT(language, ns);
}

describe("extractErrorMessage", () => {
  it("prefers response.data.message when non-empty", () => {
    const err = {
      message: "Generic message",
      response: { data: { message: "Invalid credentials" } },
    };
    expect(extractErrorMessage(err, "Fallback")).toBe("Invalid credentials");
  });

  it("falls back to err.message when response.data.message is missing or blank", () => {
    expect(
      extractErrorMessage(
        { message: "Network down", response: { data: { message: "   " } } },
        "Fallback",
      ),
    ).toBe("Network down");
    expect(extractErrorMessage(new Error("Request failed"), "Fallback")).toBe("Request failed");
  });

  it("returns fallback for blank messages or non-object errors", () => {
    expect(extractErrorMessage({ message: "  " }, "Fallback")).toBe("Fallback");
    expect(extractErrorMessage(null, "Fallback")).toBe("Fallback");
    expect(extractErrorMessage("boom", "Fallback")).toBe("Fallback");
    expect(extractErrorMessage(undefined, "Fallback")).toBe("Fallback");
  });
});

describe("getErrorStatus", () => {
  it("returns numeric response.status", () => {
    expect(getErrorStatus({ response: { status: 404 } })).toBe(404);
  });

  it("returns null when response.status is missing or non-numeric", () => {
    expect(getErrorStatus({ response: { status: "404" } })).toBeNull();
    expect(getErrorStatus({ response: {} })).toBeNull();
    expect(getErrorStatus(new Error("boom"))).toBeNull();
    expect(getErrorStatus(null)).toBeNull();
  });
});

describe("getLocalizedApiError", () => {
  it("translates known ErrorCode values in pt-BR and en-US even with a feature-scoped t", async () => {
    const tPt = await createTranslator("pt-BR", "auth");
    const tEn = await createTranslator("en-US", "auth");

    const err = {
      message: "Raw English backend message",
      response: {
        status: 401,
        data: { code: ErrorCode.INVALID_CREDENTIALS, message: "Invalid credentials" },
      },
    };

    expect(getLocalizedApiError(err, tPt, "login.invalidCredentials")).toBe(
      resources["pt-BR"].common.errors.codes.INVALID_CREDENTIALS,
    );
    expect(getLocalizedApiError(err, tEn, "login.invalidCredentials")).toBe(
      resources["en-US"].common.errors.codes.INVALID_CREDENTIALS,
    );
  });

  it("falls back to HTTP status translations for unknown codes and never leaks backend messages", async () => {
    const tPt = await createTranslator("pt-BR");
    const tEn = await createTranslator("en-US");

    const unknownCodeCases: Array<
      [number, keyof (typeof resources)["en-US"]["common"]["errors"]["status"]]
    > = [
      [400, "400"],
      [401, "401"],
      [403, "403"],
      [404, "404"],
      [409, "409"],
      [413, "413"],
      [429, "429"],
      [500, "5xx"],
      [503, "5xx"],
    ];

    for (const [status, statusKey] of unknownCodeCases) {
      const err = {
        message: "Internal SQL error stack trace",
        response: {
          status,
          data: { code: "UNKNOWN_FUTURE_CODE", message: "Sensitive backend detail" },
        },
      };

      const ptMsg = getLocalizedApiError(err, tPt);
      const enMsg = getLocalizedApiError(err, tEn);

      expect(ptMsg).toBe(resources["pt-BR"].common.errors.status[statusKey]);
      expect(enMsg).toBe(resources["en-US"].common.errors.status[statusKey]);
      expect(ptMsg).not.toContain("UNKNOWN_FUTURE_CODE");
      expect(ptMsg).not.toContain("Sensitive backend detail");
      expect(enMsg).not.toContain("Internal SQL error");
    }
  });

  it("returns localized network error for fetch TypeError and ERR_NETWORK errors", async () => {
    const tPt = await createTranslator("pt-BR");
    const tEn = await createTranslator("en-US");

    expect(getLocalizedApiError(new TypeError("Failed to fetch"), tPt)).toBe(
      resources["pt-BR"].common.errors.network,
    );
    expect(getLocalizedApiError(new TypeError("Failed to fetch"), tEn)).toBe(
      resources["en-US"].common.errors.network,
    );
    expect(getLocalizedApiError({ code: "ERR_NETWORK", message: "Network Error" }, tEn)).toBe(
      resources["en-US"].common.errors.network,
    );
  });

  it("uses fallbackKey when provided and never leaks raw error strings", async () => {
    const tPt = await createTranslator("pt-BR", "auth");

    const err = new Error("SELECT * FROM users failed");
    expect(getLocalizedApiError(err, tPt, "register.genericError")).toBe(
      resources["pt-BR"].auth.register.genericError,
    );
    expect(getLocalizedApiError(err, tPt)).toBe(resources["pt-BR"].common.errors.unknown);
    expect(getLocalizedApiError(null, tPt)).toBe(resources["pt-BR"].common.errors.unknown);
  });
});
