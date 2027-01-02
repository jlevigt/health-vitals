import { AlertCircle, Eye, EyeOff } from "lucide-react";
import type React from "react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/api/client";
import { AuthLayout } from "@/components/brand/AuthLayout";
import { Button, buttonVariants, Input } from "@/components/ui";
import { getLocalizedApiError } from "@/utils/errors";

interface ResetPasswordFormProps {
  email: string;
  token: string;
}

const ResetPasswordForm: React.FC<ResetPasswordFormProps> = ({ email, token }) => {
  const { t } = useTranslation("auth");
  const navigate = useNavigate();
  const passwordId = useId();
  const confirmId = useId();
  const errorId = useId();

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

  const describedBy = error ? errorId : undefined;
  const hasError = Boolean(error);

  const handlePasswordChange = (setter: React.Dispatch<React.SetStateAction<string>>) => {
    return (e: React.ChangeEvent<HTMLInputElement>) => {
      setter(e.target.value);
      if (error) {
        setError("");
      }
    };
  };

  return (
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
        <label htmlFor={passwordId} className="block text-sm font-medium text-on-surface">
          {t("resetPassword.newPasswordLabel")}
        </label>
        <Input
          id={passwordId}
          type={showPassword ? "text" : "password"}
          required
          autoComplete="new-password"
          error={hasError}
          aria-describedby={describedBy}
          placeholder={t("register.passwordPlaceholder")}
          value={newPassword}
          onChange={handlePasswordChange(setNewPassword)}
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

      <div className="space-y-1.5">
        <label htmlFor={confirmId} className="block text-sm font-medium text-on-surface">
          {t("register.confirmPasswordLabel")}
        </label>
        <Input
          id={confirmId}
          type={showPassword ? "text" : "password"}
          required
          autoComplete="new-password"
          error={hasError}
          aria-describedby={describedBy}
          placeholder={t("register.confirmPasswordPlaceholder")}
          value={confirmPassword}
          onChange={handlePasswordChange(setConfirmPassword)}
          className="min-h-11 sm:min-h-0"
        />
      </div>

      <Button type="submit" loading={loading} className="w-full min-h-11 sm:min-h-0">
        {loading ? t("resetPassword.loading") : t("resetPassword.submit")}
      </Button>
    </form>
  );
};

export const ResetPasswordPage: React.FC = () => {
  const { t } = useTranslation("auth");
  const [searchParams] = useSearchParams();

  const token = searchParams.get("token") ?? "";
  const email = searchParams.get("email") ?? "";
  const isLinkValid = token.length > 0 && email.length > 0;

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
              className={buttonVariants({ className: "w-full min-h-11 sm:min-h-0" })}
            >
              {t("resetPassword.requestNewLink")}
            </Link>
          </div>
        ) : (
          <ResetPasswordForm email={email} token={token} />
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
