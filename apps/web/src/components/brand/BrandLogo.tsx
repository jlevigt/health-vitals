import type React from "react";
import { cn } from "@/utils/cn";

export interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  tone?: "default" | "inverted";
  badge?: string;
  showWordmark?: boolean;
  className?: string;
}

const SIZE_CONFIG = {
  sm: {
    box: "w-7 h-7 rounded-md",
    icon: "w-4 h-4",
    text: "text-base",
    gap: "gap-2",
  },
  md: {
    box: "w-9 h-9 rounded-lg",
    icon: "w-5 h-5",
    text: "text-xl",
    gap: "gap-2.5",
  },
  lg: {
    box: "w-11 h-11 rounded-lg",
    icon: "w-6 h-6",
    text: "text-2xl",
    gap: "gap-3",
  },
} as const;

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = "md",
  tone = "default",
  badge,
  showWordmark = true,
  className,
}) => {
  const styles = SIZE_CONFIG[size];
  const isInverted = tone === "inverted";

  return (
    <div className={cn("inline-flex items-center select-none", styles.gap, className)}>
      <div
        className={cn(
          "shrink-0 flex items-center justify-center bg-primary",
          isInverted && "ring-1 ring-on-primary/20",
          styles.box,
        )}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={cn("text-on-primary", styles.icon)}
        >
          <path
            d="M3 12.5H6.8L9.1 7.2L12.2 16.8L15 10L16.8 12.5H21"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {showWordmark && (
        <div className="inline-flex items-center gap-2 min-w-0">
          <span
            className={cn(
              "font-display font-bold tracking-tight leading-none",
              styles.text,
              isInverted ? "text-on-primary" : "text-on-surface",
            )}
          >
            Health
            <span className={isInverted ? "text-showcase-line" : "text-primary"}>Vitals</span>
          </span>
          {badge && (
            <span
              className={cn(
                "hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-sm font-mono text-caption font-semibold uppercase tracking-wider border leading-none",
                isInverted
                  ? "bg-showcase-card text-showcase-line border-showcase-border"
                  : "bg-primary-soft text-on-primary-container border-primary-container",
              )}
            >
              {badge}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
