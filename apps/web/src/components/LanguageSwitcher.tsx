import { Globe } from "lucide-react";
import type React from "react";
import { useTranslation } from "react-i18next";
import type { SupportedLanguage } from "@/i18n";
import { cn } from "@/utils/cn";

export interface LanguageSwitcherProps {
  variant?: "default" | "subtle";
  className?: string;
}

interface LanguageOption {
  code: SupportedLanguage;
  shortKey: "languageSwitcher.ptShort" | "languageSwitcher.enShort";
  fullKey: "languageSwitcher.ptFull" | "languageSwitcher.enFull";
}

const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  {
    code: "pt-BR",
    shortKey: "languageSwitcher.ptShort",
    fullKey: "languageSwitcher.ptFull",
  },
  {
    code: "en-US",
    shortKey: "languageSwitcher.enShort",
    fullKey: "languageSwitcher.enFull",
  },
];

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  variant = "default",
  className,
}) => {
  const { t, i18n } = useTranslation("common");

  const activeLanguage: SupportedLanguage = (i18n.resolvedLanguage ?? i18n.language).startsWith(
    "en",
  )
    ? "en-US"
    : "pt-BR";

  const handleLanguageChange = (language: SupportedLanguage) => {
    if (language !== activeLanguage) {
      void i18n.changeLanguage(language);
    }
  };

  return (
    <fieldset
      aria-label={t("languageSwitcher.ariaLabel")}
      className={cn(
        "m-0 inline-flex items-center gap-1 rounded-full p-0.5 text-xs font-semibold transition-colors",
        variant === "default"
          ? "bg-surface-variant/40 border border-outline/15 text-on-surface-variant"
          : "bg-surface-variant/30 border border-transparent text-on-surface-variant",
        className,
      )}
    >
      <Globe className="ml-1.5 mr-0.5 h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
      {LANGUAGE_OPTIONS.map((option) => {
        const isActive = activeLanguage === option.code;
        const shortLabel = t(option.shortKey);
        const fullLabel = t(option.fullKey);

        return (
          <button
            key={option.code}
            type="button"
            onClick={() => handleLanguageChange(option.code)}
            aria-pressed={isActive}
            aria-label={`${shortLabel} — ${fullLabel}`}
            title={fullLabel}
            className={cn(
              "rounded-full min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 px-2.5 py-1 inline-flex items-center justify-center text-caption font-semibold leading-none tracking-wide transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
              isActive
                ? variant === "default"
                  ? "bg-primary text-on-primary shadow-xs"
                  : "bg-surface-elevated text-primary shadow-xs"
                : "text-on-surface-variant hover:text-on-surface hover:bg-on-surface/5",
            )}
          >
            {shortLabel}
          </button>
        );
      })}
    </fieldset>
  );
};
