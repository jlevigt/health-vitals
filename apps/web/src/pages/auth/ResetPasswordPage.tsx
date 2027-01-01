import { AlertCircle, Eye, EyeOff } from "lucide-react";
import type React from "react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/api/client";
import { AuthLayout } from "@/components/brand/AuthLayout";
import { Button, Input } from "@/components/ui";
import { getLocalizedApiError } from "@/utils/errors";

export const ResetPasswordPage: React.FC = () => {
  const { t } = useTranslation("auth");
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const passwordId = useId();
  const confirmId = useId();

  const token = searchParams.get("token") ?? "";
  const email = searchParams.get("email") ?? "";
  const isLinkValid = token.length > 0 && email.length > 0;

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (newPassword.length < 6) {
      setError(t("register.passwordMinLength"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t("register.passwordMismatch"));
      return;
    }

    setLoading(true);
    try {
      await api.post("/v1/auth/password/reset", { email, token, newPassword });
      navigate("/login", {
        replace: true,
        state: { message: t("resetPassword.successNotice") },
      });
    } catch (err: unknown) {
      setError(getLocalizedApiError(err, t, "resetPassword.genericError"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-bold text-on-surface tracking-tight">
            {t("resetPassword.title")}
          </h1>
          <p className="text-sm text-on-surface-variant text-pretty">
            {t("resetPassword.subtitle")}
          </p>
        </div>

        {!isLinkValid ? (
          <div className="space-y-4">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-md bg-error-container border border-error-border px-3.5 py-3 text-sm text-on-error-container"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-error" />
              <span>{t("resetPassword.invalidLink")}</span>
            </div>
            <Link
              to="/forgot-password"
              className="inline-flex w-full justify-center items-center px-4 py-2.5 rounded-md bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover transition-colors"
            >
              {t("resetPassword.requestNewLink")}
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-md bg-error-container border border-error-border px-3.5 py-3 text-sm text-on-error-container"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-error" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor={passwordId} className="block text-sm font-medium text-on-surface">
                {t("resetPassword.newPasswordLabel")}
              </label>
              <Input
                id={passwordId}
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                error={Boolean(error)}
                placeholder={t("register.passwordPlaceholder")}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (error) {
                    setError("");
                  }
                }}
                endAdornment={
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-pressed={showPassword}
                    aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                    className="p-1.5"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </Button>
                }
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={confirmId} className="block text-sm font-medium text-on-surface">
                {t("register.confirmPasswordLabel")}
              </label>
              <Input
                id={confirmId}
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                error={Boolean(error)}
                placeholder={t("register.confirmPasswordPlaceholder")}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (error) {
                    setError("");
                  }
                }}
              />
            </div>

            <Button type="submit" loading={loading} className="w-full">
              {loading ? t("resetPassword.loading") : t("resetPassword.submit")}
            </Button>
          </form>
        )}

        <div className="pt-2 border-t border-outline-variant text-center">
          <Link
            to="/login"
            className="text-sm text-primary font-semibold hover:text-primary-hover hover:underline transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            {t("forgotPassword.backToSignIn")}
          </Link>
        </div>
      </div>
    </AuthLayout>
  );
};
