import { AlertCircle, CheckCircle2 } from "lucide-react";
import type React from "react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "@/api/client";
import { AuthLayout } from "@/components/brand/AuthLayout";
import { Button, Input } from "@/components/ui";
import { getLocalizedApiError } from "@/utils/errors";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ForgotPasswordPage: React.FC = () => {
  const { t } = useTranslation("auth");
  const emailId = useId();
  const errorId = useId();
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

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

    setLoading(true);

    try {
      await api.post("/v1/auth/password/recovery/request", { email: trimmedEmail });
      setSubmitted(true);
    } catch (err: unknown) {
      setError(getLocalizedApiError(err, t, "forgotPassword.genericError"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-bold text-on-surface tracking-tight">
            {t("forgotPassword.title")}
          </h1>
          <p className="text-sm text-on-surface-variant text-pretty">
            {t("forgotPassword.subtitle")}
          </p>
        </div>

        {submitted ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-md bg-success-container border border-success-border px-3.5 py-3 text-sm text-on-success-container"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-success" />
            <span>{t("forgotPassword.successMessage", { email })}</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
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

            <Button type="submit" loading={loading} className="w-full min-h-11 sm:min-h-0">
              {loading ? t("forgotPassword.loading") : t("forgotPassword.submit")}
            </Button>
          </form>
        )}

        <div className="pt-2 border-t border-outline-variant text-center">
          <Link
            to="/login"
            className="inline-flex items-center min-h-11 sm:min-h-0 text-sm text-primary font-semibold hover:text-primary-hover hover:underline transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            {t("forgotPassword.backToSignIn")}
          </Link>
        </div>
      </div>
    </AuthLayout>
  );
};
