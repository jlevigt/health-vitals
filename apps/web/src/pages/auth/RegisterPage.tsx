import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  MailCheck,
} from "lucide-react";
import type React from "react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "@/api/client";
import { AuthLayout } from "@/components/brand/AuthLayout";
import { Button, buttonVariants, Input } from "@/components/ui";
import { getLocalizedApiError } from "@/utils/errors";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const RegisterPage: React.FC = () => {
  const { t } = useTranslation("auth");
  const emailId = useId();
  const passwordId = useId();
  const errorId = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);

  const hasMinLength = password.length >= 6;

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
    if (password.length < 6) {
      setError(t("register.passwordMinLength"));
      return;
    }

    setLoading(true);

    try {
      await api.post("/v1/auth/register", { email: trimmedEmail, password });
      setRegisteredEmail(trimmedEmail);
    } catch (err: unknown) {
      setError(getLocalizedApiError(err, t, "register.genericError"));
    } finally {
      setLoading(false);
    }
  };

  if (registeredEmail) {
    return (
      <AuthLayout>
        <div className="space-y-6 text-center">
          <div className="mx-auto w-14 h-14 rounded-lg bg-primary-soft border border-primary-container flex items-center justify-center text-primary">
            <MailCheck className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-on-surface tracking-tight">
              {t("register.checkInbox.title")}
            </h1>
            <p className="text-sm text-on-surface-variant leading-relaxed break-words">
              {t("register.checkInbox.subtitle", { email: registeredEmail })}
            </p>
          </div>

          <div className="rounded-lg bg-surface-variant/70 border border-outline-variant p-4 text-left text-xs text-on-surface-variant space-y-1.5 leading-relaxed">
            <p className="font-semibold text-on-surface">{t("register.checkInbox.nextSteps")}</p>
            <p>{t("register.checkInbox.instructions")}</p>
            <p>{t("register.checkInbox.expiryNotice")}</p>
          </div>

          <div className="space-y-3 pt-1">
            <Link
              to="/login"
              className={buttonVariants({ className: "w-full min-h-11 sm:min-h-0" })}
            >
              {t("register.checkInbox.backToSignIn")}
              <ArrowRight className="w-4 h-4" />
            </Link>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setRegisteredEmail(null);
                setPassword("");
                setError("");
              }}
              className="w-full py-2 min-h-11 sm:min-h-0 hover:text-primary"
            >
              {t("register.checkInbox.useDifferentEmail")}
            </Button>
          </div>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-bold text-on-surface tracking-tight">
            {t("register.title")}
          </h1>
          <p className="text-sm text-on-surface-variant">{t("register.subtitle")}</p>
        </div>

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
              {t("register.emailLabel")}
            </label>
            <Input
              id={emailId}
              type="email"
              required
              autoComplete="email"
              error={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              placeholder={t("register.emailPlaceholder")}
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

          <div className="space-y-2">
            <label htmlFor={passwordId} className="block text-sm font-medium text-on-surface">
              {t("register.passwordLabel")}
            </label>
            <Input
              id={passwordId}
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              autoComplete="new-password"
              error={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              placeholder={t("register.passwordPlaceholder")}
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

            <div className="flex items-center gap-2 text-xs pt-0.5">
              {hasMinLength ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
              ) : (
                <Circle className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
              )}
              <span
                className={
                  hasMinLength ? "text-on-success-container font-medium" : "text-on-surface-variant"
                }
              >
                {t("register.passwordHint")}
              </span>
            </div>
          </div>

          <Button
            type="submit"
            loading={loading}
            className="w-full min-h-11 sm:min-h-0 active:scale-[0.99] transition-all"
          >
            {loading ? t("register.loading") : t("register.submit")}
          </Button>
        </form>

        <div className="pt-2 border-t border-outline-variant text-center">
          <p className="text-sm text-on-surface-variant">
            {t("register.hasAccount")}{" "}
            <Link
              to="/login"
              className="inline-flex items-center min-h-11 sm:min-h-0 text-primary font-semibold hover:text-primary-hover hover:underline transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              {t("register.signInLink")}
            </Link>
          </p>
        </div>
      </div>
    </AuthLayout>
  );
};
