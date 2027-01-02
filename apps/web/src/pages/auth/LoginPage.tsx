import { AlertCircle, CheckCircle2, Eye, EyeOff } from "lucide-react";
import type React from "react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "@/api/client";
import { AuthLayout } from "@/components/brand/AuthLayout";
import { Button, Input } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { getLocalizedApiError } from "@/utils/errors";

interface LoginResponse {
  accessToken: string;
  user: {
    id: string;
    email: string;
    name: string;
  };
}

function getLocationMessage(state: unknown): string | null {
  if (typeof state === "object" && state !== null && "message" in state) {
    const value = (state as { message?: unknown }).message;
    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }
  return null;
}

function getAuthRedirectReason(state: unknown): string | null {
  if (typeof state === "object" && state !== null && "reason" in state) {
    const value = (state as { reason?: unknown }).reason;
    if (typeof value === "string") {
      return value;
    }
  }
  return null;
}

function getSafeRedirectTarget(state: unknown): string {
  if (typeof state !== "object" || state === null || !("from" in state)) {
    return "/dashboard";
  }
  const from = (state as { from?: unknown }).from;
  if (typeof from !== "object" || from === null) {
    return "/dashboard";
  }
  const loc = from as { pathname?: unknown; search?: unknown; hash?: unknown };
  const pathname = typeof loc.pathname === "string" ? loc.pathname : "";
  if (!pathname.startsWith("/") || pathname.startsWith("//") || pathname === "/login") {
    return "/dashboard";
  }
  const search = typeof loc.search === "string" ? loc.search : "";
  const hash = typeof loc.hash === "string" ? loc.hash : "";
  return `${pathname}${search}${hash}`;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const LoginPage: React.FC = () => {
  const { t } = useTranslation("auth");
  const emailId = useId();
  const passwordId = useId();
  const errorId = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const location = useLocation();
  const navigate = useNavigate();
  const { login } = useAuth();

  const successMessage = getLocationMessage(location.state);
  const authRedirectReason = getAuthRedirectReason(location.state);
  const redirectTarget = getSafeRedirectTarget(location.state);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(t("validation.emailRequired"));
      return;
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setError(t("validation.emailInvalid"));
      return;
    }
    if (!password) {
      setError(t("validation.passwordRequired"));
      return;
    }

    setLoading(true);

    try {
      const response = await api.post<LoginResponse>("/v1/auth/login", {
        email: trimmedEmail,
        password,
      });
      const { accessToken, user } = response.data;
      login(accessToken, user);
      navigate(redirectTarget, { replace: true });
    } catch (err: unknown) {
      setError(getLocalizedApiError(err, t, "login.invalidCredentials"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-bold text-on-surface tracking-tight">
            {t("login.title")}
          </h1>
          <p className="text-sm text-on-surface-variant text-pretty">{t("login.subtitle")}</p>
        </div>

        {authRedirectReason === "auth_required" && !successMessage && !error && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-md bg-primary-soft border border-primary-container px-3.5 py-3 text-sm text-on-primary-container"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-primary" />
            <span>{t("login.signInRequiredNotice")}</span>
          </div>
        )}

        {successMessage && !error && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-md bg-success-container border border-success-border px-3.5 py-3 text-sm text-on-success-container"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-success" />
            <span>{successMessage}</span>
          </div>
        )}

        {error && (
          <div
            id={errorId}
            role="alert"
            className="flex items-start gap-2.5 rounded-md bg-error-container border border-error-border px-3.5 py-3 text-sm text-on-error-container"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-error" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={emailId} className="block text-sm font-medium text-on-surface">
              {t("login.emailLabel")}
            </label>
            <Input
              id={emailId}
              type="email"
              required
              autoComplete="email"
              error={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              placeholder={t("login.emailPlaceholder")}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) {
                  setError("");
                }
              }}
              className="min-h-11 sm:min-h-0"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={passwordId} className="block text-sm font-medium text-on-surface">
                {t("login.passwordLabel")}
              </label>
              <Link
                to="/forgot-password"
                className="inline-flex items-center min-h-11 sm:min-h-0 text-xs font-semibold text-primary hover:text-primary-hover hover:underline transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              >
                {t("login.forgotPasswordLink")}
              </Link>
            </div>
            <Input
              id={passwordId}
              type={showPassword ? "text" : "password"}
              required
              autoComplete="current-password"
              error={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              placeholder={t("login.passwordPlaceholder")}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) {
                  setError("");
                }
              }}
              className="min-h-11 sm:min-h-0"
              endAdornment={
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                  className="p-1.5 min-w-11 min-h-11 sm:min-w-0 sm:min-h-0"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </Button>
              }
            />
          </div>

          <Button
            type="submit"
            loading={loading}
            className="w-full min-h-11 sm:min-h-0 active:scale-[0.99] transition-all"
          >
            {loading ? t("login.loading") : t("login.submit")}
          </Button>
        </form>

        <div className="pt-2 border-t border-outline-variant text-center">
          <p className="text-sm text-on-surface-variant">
            {t("login.noAccount")}{" "}
            <Link
              to="/register"
              className="inline-flex items-center min-h-11 sm:min-h-0 text-primary font-semibold hover:text-primary-hover hover:underline transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              {t("login.registerLink")}
            </Link>
          </p>
        </div>
      </div>
    </AuthLayout>
  );
};
