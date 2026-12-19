import { Loader2 } from "lucide-react";
import type React from "react";
import { useTranslation } from "react-i18next";

export const LoadingScreen: React.FC = () => {
  const { t } = useTranslation("common");

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-3 min-h-dvh bg-surface text-on-surface-variant"
    >
      <Loader2 className="w-7 h-7 animate-spin text-primary" aria-hidden="true" />
      <span className="text-sm font-medium">{t("status.loading")}</span>
    </div>
  );
};
