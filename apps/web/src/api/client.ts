/**
 * Native Fetch-based API Client
 * Includes automatic Bearer token injection and transparent token refresh.
 */

const API_BASE_URL = import.meta.env.VITE_API_URL;

if (!API_BASE_URL) {
  throw new Error("VITE_API_URL is not defined");
}

export interface ApiError extends Error {
  response?: {
    status: number;
    data: unknown;
  };
}

interface RequestOptions extends RequestInit {
  params?: Record<string, string>;
  data?: unknown;
}

let inMemoryAccessToken: string | null = null;
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (value: string | null) => void;
  reject: (reason: Error) => void;
}> = [];

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function clearAccessToken(): void {
  inMemoryAccessToken = null;
}

const processQueue = (error: Error | null, token: string | null = null) => {
  for (const prom of failedQueue) {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  }
  failedQueue = [];
};

const PUBLIC_AUTH_PREFIXES = [
  "/v1/auth/login",
  "/v1/auth/register",
  "/v1/auth/verify-email",
  "/v1/auth/refresh",
  "/v1/auth/password",
] as const;

function isPublicAuthEndpoint(path: string): boolean {
  return PUBLIC_AUTH_PREFIXES.some((prefix) => path.startsWith(prefix));
}

function buildRequestUrl(path: string, params?: Record<string, string>): string {
  const url = new URL(`${API_BASE_URL}${path}`);
  if (params) {
    for (const key of Object.keys(params)) {
      url.searchParams.append(key, params[key]);
    }
  }
  return url.toString();
}

function prepareRequestInit(options: RequestOptions): {
  headers: Headers;
  fetchOptions: RequestInit;
} {
  const { params: _params, data, ...fetchOptions } = options;
  const headers = new Headers(fetchOptions.headers);
  const token = getAccessToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  if (data !== undefined && data !== null) {
    if (data instanceof FormData) {
      fetchOptions.body = data;
      // Do not set Content-Type, browser will set it with boundary
    } else if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
      fetchOptions.body = JSON.stringify(data);
    }
  }

  return { headers, fetchOptions };
}

function clearAuthAndRedirectToLogin(): void {
  clearAccessToken();
  localStorage.removeItem("accessToken");
  localStorage.removeItem("user");
  if (typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.href = "/login";
  }
}

async function refreshAccessToken(): Promise<string> {
  const refreshResponse = await fetch(`${API_BASE_URL}/v1/auth/refresh`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
  });

  if (!refreshResponse.ok) {
    throw new Error("Refresh failed");
  }

  const refreshPayload = (await refreshResponse.json()) as { accessToken: string };
  setAccessToken(refreshPayload.accessToken);
  return refreshPayload.accessToken;
}

async function retryAfterTokenRefresh<T>(
  performFetch: () => Promise<Response>,
  headers: Headers,
): Promise<{ data: T; status: number; headers: Headers }> {
  if (isRefreshing) {
    const refreshedToken = await new Promise<string | null>((resolve, reject) => {
      failedQueue.push({ resolve, reject });
    });
    headers.set("Authorization", `Bearer ${refreshedToken}`);
    const retryResponse = await performFetch();
    return handleResponse<T>(retryResponse);
  }

  isRefreshing = true;

  try {
    const accessToken = await refreshAccessToken();
    processQueue(null, accessToken);
    headers.set("Authorization", `Bearer ${accessToken}`);
    const retryResponse = await performFetch();
    return handleResponse<T>(retryResponse);
  } catch (refreshError: unknown) {
    const err = refreshError instanceof Error ? refreshError : new Error(String(refreshError));
    processQueue(err, null);
    clearAuthAndRedirectToLogin();
    return Promise.reject(err);
  } finally {
    isRefreshing = false;
  }
}

async function request<T = unknown>(
  path: string,
  options: RequestOptions = {},
): Promise<{ data: T; status: number; headers: Headers }> {
  const requestUrl = buildRequestUrl(path, options.params);
  const { headers, fetchOptions } = prepareRequestInit(options);

  const performFetch = () =>
    fetch(requestUrl, {
      credentials: "include",
      ...fetchOptions,
      headers,
    });

  const response = await performFetch();

  // Skip token-refresh & redirect on public auth endpoints (e.g. invalid login credentials)
  if (response.status === 401 && !isPublicAuthEndpoint(path)) {
    return retryAfterTokenRefresh<T>(performFetch, headers);
  }

  return handleResponse<T>(response);
}

async function handleResponse<T = unknown>(
  response: Response,
): Promise<{ data: T; status: number; headers: Headers }> {
  const contentType = response.headers.get("content-type");
  const isJson = contentType?.includes("application/json");
  const data: unknown = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    const rawMessage =
      typeof data === "object" && data !== null && "message" in data
        ? (data as { message?: unknown }).message
        : undefined;
    const message = typeof rawMessage === "string" ? rawMessage : response.statusText;
    const error: ApiError = Object.assign(new Error(message), {
      response: {
        status: response.status,
        data,
      },
    });
    throw error;
  }

  return { data: data as T, status: response.status, headers: response.headers };
}

export const api = {
  get: <T = unknown>(path: string, options?: RequestOptions) =>
    request<T>(path, { ...options, method: "GET" }),
  post: <T = unknown>(path: string, data?: unknown, options?: RequestOptions) =>
    request<T>(path, { ...options, method: "POST", data }),
  put: <T = unknown>(path: string, data?: unknown, options?: RequestOptions) =>
    request<T>(path, { ...options, method: "PUT", data }),
  delete: <T = unknown>(path: string, options?: RequestOptions) =>
    request<T>(path, { ...options, method: "DELETE" }),
};
