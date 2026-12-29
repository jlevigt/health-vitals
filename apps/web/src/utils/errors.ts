import type { TFunction } from "i18next";

const STATUS_ERROR_KEYS: Readonly<Record<number, string>> = {
  400: "errors.status.400",
  401: "errors.status.401",
  403: "errors.status.403",
  404: "errors.status.404",
  409: "errors.status.409",
  413: "errors.status.413",
  429: "errors.status.429",
};

const NETWORK_ERROR_PATTERNS = [
  "failed to fetch",
  "networkerror",
  "load failed",
  "network request",
];

export function extractErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === "object" && err !== null) {
    if ("response" in err) {
      const response = (err as { response?: { data?: { message?: unknown } } }).response;
      if (typeof response?.data?.message === "string" && response.data.message.trim().length > 0) {
        return response.data.message;
      }
    }
    if ("message" in err && typeof (err as { message?: unknown }).message === "string") {
      const message = (err as { message: string }).message;
      if (message.trim().length > 0) {
        return message;
      }
    }
  }
  return fallback;
}

export function getErrorStatus(err: unknown): number | null {
  if (typeof err === "object" && err !== null && "response" in err) {
    const status = (err as { response?: { status?: unknown } }).response?.status;
    if (typeof status === "number") {
      return status;
    }
  }
  return null;
}

function getErrorCode(err: unknown): string | null {
  if (typeof err !== "object" || err === null || !("response" in err)) {
    return null;
  }
  const data = (err as { response?: { data?: unknown } }).response?.data;
  if (typeof data !== "object" || data === null || !("code" in data)) {
    return null;
  }
  const code = (data as { code?: unknown }).code;
  if (typeof code !== "string") {
    return null;
  }
  const trimmed = code.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function translateCommonKey(t: TFunction, key: string): string | null {
  const translated = t(key, { ns: "common", defaultValue: "" });
  if (
    typeof translated !== "string" ||
    translated.trim().length === 0 ||
    translated === key ||
    translated === `common:${key}`
  ) {
    return null;
  }
  return translated;
}

function isNetworkError(err: unknown): boolean {
  if (getErrorStatus(err) !== null) {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (typeof err !== "object" || err === null) {
    return false;
  }
  if ("code" in err && (err as { code?: unknown }).code === "ERR_NETWORK") {
    return true;
  }
  if ("message" in err && typeof (err as { message?: unknown }).message === "string") {
    const lowered = (err as { message: string }).message.toLowerCase();
    return NETWORK_ERROR_PATTERNS.some((pattern) => lowered.includes(pattern));
  }
  return false;
}

function getStatusTranslationKey(status: number): string | null {
  const exactKey = STATUS_ERROR_KEYS[status];
  if (exactKey) {
    return exactKey;
  }
  if (status >= 500 && status <= 599) {
    return "errors.status.5xx";
  }
  return null;
}

function translateByCode(err: unknown, t: TFunction): string | null {
  const code = getErrorCode(err);
  return code ? translateCommonKey(t, `errors.codes.${code}`) : null;
}

function translateByStatus(err: unknown, t: TFunction): string | null {
  const status = getErrorStatus(err);
  if (status === null) {
    return null;
  }
  const statusKey = getStatusTranslationKey(status);
  return statusKey ? translateCommonKey(t, statusKey) : null;
}

function translateFallbackKey(t: TFunction, fallbackKey?: string): string | null {
  if (!fallbackKey) {
    return null;
  }
  const translated = t(fallbackKey);
  return typeof translated === "string" && translated.trim().length > 0 ? translated : null;
}

export function getLocalizedApiError(err: unknown, t: TFunction, fallbackKey?: string): string {
  return (
    translateByCode(err, t) ??
    translateByStatus(err, t) ??
    (isNetworkError(err) ? translateCommonKey(t, "errors.network") : null) ??
    translateFallbackKey(t, fallbackKey) ??
    translateCommonKey(t, "errors.unknown") ??
    ""
  );
}
