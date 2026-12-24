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

let isRefreshing = false;
let failedQueue: Array<{
  resolve: (value: string | null) => void;
  reject: (reason: Error) => void;
}> = [];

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

async function request<T = unknown>(
  path: string,
  options: RequestOptions = {},
): Promise<{ data: T; status: number; headers: Headers }> {
  const { params, data, ...fetchOptions } = options;

  // Construct URL
  const url = new URL(`${API_BASE_URL}${path}`);
  if (params) {
    for (const key of Object.keys(params)) {
      url.searchParams.append(key, params[key]);
    }
  }

  // Set default headers
  const headers = new Headers(fetchOptions.headers);
  const token = localStorage.getItem("accessToken");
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

  const performFetch = () =>
    fetch(url.toString(), {
      credentials: "include",
      ...fetchOptions,
      headers,
    });

  let response = await performFetch();

  // Skip token-refresh & redirect on public auth endpoints (e.g. invalid login credentials)
  const isPublicAuthPath =
    path.startsWith("/auth/login") ||
    path.startsWith("/auth/register") ||
    path.startsWith("/auth/verify-email") ||
    path.startsWith("/auth/refresh") ||
    path.startsWith("/auth/password");

  // Handle 401 Unauthorized (Token Refresh)
  if (response.status === 401 && !isPublicAuthPath) {
    if (isRefreshing) {
      return new Promise<string | null>((resolve, reject) => {
        failedQueue.push({ resolve, reject });
      })
        .then((refreshedToken) => {
          headers.set("Authorization", `Bearer ${refreshedToken}`);
          return performFetch().then((res) => handleResponse<T>(res));
        })
        .catch((err) => Promise.reject(err));
    }

    isRefreshing = true;

    try {
      const refreshResponse = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });

      if (!refreshResponse.ok) {
        throw new Error("Refresh failed");
      }

      const refreshPayload = (await refreshResponse.json()) as { accessToken: string };
      const { accessToken } = refreshPayload;
      localStorage.setItem("accessToken", accessToken);

      processQueue(null, accessToken);

      // Retry original request
      headers.set("Authorization", `Bearer ${accessToken}`);
      response = await performFetch();
    } catch (refreshError: unknown) {
      const err = refreshError instanceof Error ? refreshError : new Error(String(refreshError));
      processQueue(err, null);
      localStorage.removeItem("accessToken");
      localStorage.removeItem("user");
      if (typeof window !== "undefined" && window.location.pathname !== "/login") {
        window.location.href = "/login";
      }
      return Promise.reject(err);
    } finally {
      isRefreshing = false;
    }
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
