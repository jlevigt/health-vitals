import { Activity, CheckCircle2, FileSearch, ShieldCheck } from "lucide-react";
import type React from "react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Badge } from "@/components/ui";
import { CHART_COLORS, SHOWCASE_COLORS } from "@/theme/chartColors";

export interface AuthLayoutProps {
  children: React.ReactNode;
  headerSlot?: React.ReactNode;
}

const HIGHLIGHTS = [
  { id: "extraction", icon: FileSearch },
  { id: "trends", icon: Activity },
  { id: "privacy", icon: ShieldCheck },
] as const;

const AUTH_TITLE_KEYS: Record<string, string> = {
  "/login": "pageTitles.login",
  "/register": "pageTitles.register",
  "/forgot-password": "pageTitles.forgotPassword",
  "/reset-password": "pageTitles.resetPassword",
  "/verify-email": "pageTitles.verifyEmail",
};

export const AuthLayout: React.FC<AuthLayoutProps> = ({ children, headerSlot }) => {
  const { t } = useTranslation(["auth", "common"]);
  const location = useLocation();

  useEffect(() => {
    const titleKey = AUTH_TITLE_KEYS[location.pathname];
    const pageLabel = titleKey ? t(`common:${titleKey}`) : t("common:brand.name");
    document.title = `${pageLabel} — ${t("common:brand.name")}`;
  }, [location.pathname, t]);

  return (
    <div className="min-h-dvh bg-surface lg:grid lg:grid-cols-12">
      {/* Direction C Analytical Showcase Panel (7-col desktop) */}
      <aside className="hidden lg:flex lg:col-span-7 relative flex-col justify-between bg-surface-showcase text-on-primary px-10 py-8 xl:px-14 xl:py-10 overflow-hidden">
        {/* Subtle Ambient Teal Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -left-24 w-[420px] h-[420px] rounded-full opacity-25 blur-3xl"
          style={{
            background: `radial-gradient(circle, ${SHOWCASE_COLORS.glowPrimary} 0%, transparent 70%)`,
          }}
        />

        {/* Top Brand */}
        <div className="relative z-10 shrink-0">
          <BrandLogo tone="inverted" size="md" badge={t("common:brand.workbench")} />
        </div>

        {/* Center Narrative & Embedded Light-Mode Workbench Card */}
        <div className="relative z-10 grid grid-cols-1 xl:grid-cols-12 gap-8 items-center max-w-[740px] mx-auto w-full my-auto py-8">
          <div className="xl:col-span-6 space-y-5">
            <div className="space-y-2.5">
              <p className="font-display text-showcase font-bold leading-tight tracking-tight text-on-primary text-balance">
                {t("auth:showcase.headline")}
              </p>
              <p className="text-sm text-on-showcase-muted leading-relaxed max-w-md">
                {t("auth:showcase.subheadline")}
              </p>
            </div>

            <ul className="space-y-3.5">
              {HIGHLIGHTS.map((item) => (
                <li key={item.id} className="flex items-start gap-3">
                  <div className="mt-0.5 shrink-0 w-8 h-8 rounded-md bg-showcase-card border border-showcase-border flex items-center justify-center text-showcase-line">
                    <item.icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-on-primary">
                      {t(`auth:showcase.features.${item.id}.title`)}
                    </p>
                    <p className="text-xs text-on-showcase-subtle leading-snug mt-0.5 text-pretty">
                      {t(`auth:showcase.features.${item.id}.description`)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* Embedded Light-Mode Mini Biomarker Workbench Preview */}
          <div className="xl:col-span-6">
            <div className="rounded-lg bg-surface-elevated border border-outline-variant text-on-surface overflow-hidden">
              <div className="px-4 py-2.5 bg-surface-variant border-b border-outline-variant flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-caption font-semibold text-on-surface-variant uppercase tracking-wider">
                  {t("auth:showcase.preview.title")}
                </span>
                <Badge tone="success" icon={<CheckCircle2 className="w-3 h-3 shrink-0" />}>
                  {t("auth:showcase.preview.statusInRange")}
                </Badge>
              </div>

              <div className="p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-display text-sm font-bold text-on-surface">
                    {t("auth:showcase.preview.biomarkerSample")}
                  </span>
                  <span className="font-mono text-xl font-bold text-on-surface tabular-nums">
                    {t("auth:showcase.preview.valueSample")}
                  </span>
                </div>

                {/* Inline SVG Longitudinal Preview with Shaded Clinical Reference Corridor */}
                <div className="rounded-md bg-surface-variant border border-outline-variant p-3">
                  <svg
                    viewBox="0 0 280 76"
                    fill="none"
                    aria-hidden="true"
                    className="w-full h-[96px] overflow-visible"
                  >
                    <rect
                      x="0"
                      y="18"
                      width="280"
                      height="38"
                      rx="2"
                      fill={CHART_COLORS.referenceFill}
                      fillOpacity="0.1"
                    />
                    <line
                      x1="0"
                      y1="18"
                      x2="280"
                      y2="18"
                      stroke={CHART_COLORS.referenceStroke}
                      strokeOpacity="0.55"
                      strokeDasharray="4 3"
                    />
                    <line
                      x1="0"
                      y1="56"
                      x2="280"
                      y2="56"
                      stroke={CHART_COLORS.referenceStroke}
                      strokeOpacity="0.55"
                      strokeDasharray="4 3"
                    />
                    <path
                      d="M14 28 L78 13 L142 32 L206 39 L266 43"
                      stroke={CHART_COLORS.line}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle
                      cx="14"
                      cy="28"
                      r="3.5"
                      fill={CHART_COLORS.statusNormal}
                      stroke={CHART_COLORS.dotStroke}
                      strokeWidth="1.5"
                    />
                    <circle
                      cx="78"
                      cy="13"
                      r="3.5"
                      fill={CHART_COLORS.statusOutOfRange}
                      stroke={CHART_COLORS.dotStroke}
                      strokeWidth="1.5"
                    />
                    <circle
                      cx="142"
                      cy="32"
                      r="3.5"
                      fill={CHART_COLORS.statusNormal}
                      stroke={CHART_COLORS.dotStroke}
                      strokeWidth="1.5"
                    />
                    <circle
                      cx="206"
                      cy="39"
                      r="3.5"
                      fill={CHART_COLORS.statusNormal}
                      stroke={CHART_COLORS.dotStroke}
                      strokeWidth="1.5"
                    />
                    <circle
                      cx="266"
                      cy="43"
                      r="4.5"
                      fill={CHART_COLORS.statusNormal}
                      stroke={CHART_COLORS.dotStroke}
                      strokeWidth="2"
                    />
                  </svg>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-caption font-mono text-on-surface-variant tabular-nums border-t border-outline-variant">
                  <span>{t("auth:showcase.preview.referenceLabel")}</span>
                  <span>{t("auth:showcase.preview.updatedLabel")}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Footnote */}
        <div className="relative z-10 shrink-0 flex items-center justify-between text-xs font-mono text-on-showcase-subtle">
          <span>{t("common:brand.name")}</span>
          <span>{t("common:brand.portal")}</span>
        </div>
      </aside>

      {/* Sign-In Panel (5-col desktop) */}
      <div className="lg:col-span-5 flex flex-col min-h-dvh bg-surface">
        {/* Top Utility Bar */}
        <div className="shrink-0 flex items-center justify-between px-5 sm:px-8 pt-4 pb-1 min-h-[52px]">
          <div className="lg:hidden">
            <BrandLogo size="sm" badge={t("common:brand.workbench")} />
          </div>
          <div className="ml-auto">{headerSlot ?? <LanguageSwitcher />}</div>
        </div>

        {/* Centered Auth Card */}
        <div className="flex-1 flex items-center justify-center px-4 py-6 sm:px-8">
          <div className="w-full max-w-[410px] bg-surface-elevated rounded-lg border border-outline-variant shadow-auth-card p-6 sm:p-8">
            {children}
          </div>
        </div>

        <footer className="shrink-0 px-6 py-3 text-center text-xs font-mono text-on-surface-variant">
          {t("common:brand.name")} &middot; {t("common:brand.portal")}
        </footer>
      </div>
    </div>
  );
};
