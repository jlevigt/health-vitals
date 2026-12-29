import type React from "react";
import { createContext, useContext, useEffect, useState } from "react";
import { api, clearAccessToken, setAccessToken } from "@/api/client";

export interface User {
  id: string;
  email: string;
  name?: string;
}

interface RefreshResponse {
  accessToken: string;
  user?: User;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (accessToken: string, user: User) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

let inFlightBootstrapRefresh: Promise<RefreshResponse> | null = null;

function requestBootstrapRefresh(): Promise<RefreshResponse> {
  if (!inFlightBootstrapRefresh) {
    inFlightBootstrapRefresh = api
      .post<RefreshResponse>("/v1/auth/refresh")
      .then((response) => response.data)
      .finally(() => {
        inFlightBootstrapRefresh = null;
      });
  }
  return inFlightBootstrapRefresh;
}

function readJwtSubject(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const payload = JSON.parse(atob(padded)) as { sub?: unknown };
    return typeof payload.sub === "string" && payload.sub.length > 0 ? payload.sub : null;
  } catch {
    return null;
  }
}

function normalizeUser(value: unknown): User | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const candidate = value as { id?: unknown; email?: unknown; name?: unknown };
  if (typeof candidate.id !== "string" || typeof candidate.email !== "string") {
    return null;
  }
  return {
    id: candidate.id,
    email: candidate.email,
    ...(typeof candidate.name === "string" ? { name: candidate.name } : {}),
  };
}

function parseStoredUser(raw: string | null): User | null {
  if (!raw) {
    return null;
  }
  try {
    return normalizeUser(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

function resolveHydratedUser(data: RefreshResponse): User {
  const responseUser = normalizeUser(data.user);
  if (responseUser) {
    localStorage.setItem("user", JSON.stringify(responseUser));
    return responseUser;
  }

  const subject = readJwtSubject(data.accessToken);
  const cachedUser = parseStoredUser(localStorage.getItem("user"));
  if (cachedUser && (!subject || cachedUser.id === subject)) {
    return cachedUser;
  }

  localStorage.removeItem("user");
  return { id: subject ?? "", email: "", name: "" };
}

function clearStoredAuth(): void {
  clearAccessToken();
  localStorage.removeItem("accessToken");
  localStorage.removeItem("user");
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const initAuth = async () => {
      // Remove any legacy persisted JWT left over from older builds
      localStorage.removeItem("accessToken");

      try {
        const data = await requestBootstrapRefresh();
        if (cancelled) {
          return;
        }
        setAccessToken(data.accessToken);
        setUser(resolveHydratedUser(data));
      } catch (_e) {
        if (cancelled) {
          return;
        }
        clearStoredAuth();
        setUser(null);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void initAuth();

    return () => {
      cancelled = true;
    };
  }, []);

  const login = (accessToken: string, nextUser: User) => {
    setAccessToken(accessToken);
    localStorage.removeItem("accessToken");
    localStorage.setItem("user", JSON.stringify(nextUser));
    setUser(nextUser);
  };

  const logout = async () => {
    try {
      await api.post("/v1/auth/logout");
    } catch (_e) {
      // Always clear local auth state even if logout endpoint fails
    } finally {
      clearStoredAuth();
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>{children}</AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
