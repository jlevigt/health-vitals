import { cn } from "@/utils/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "icon";

const BUTTON_BASE =
  "inline-flex items-center justify-center gap-2 font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1";

const BUTTON_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-primary hover:bg-primary-hover text-on-primary shadow-xs focus-visible:ring-primary/30",
  secondary:
    "bg-surface-elevated hover:bg-surface-variant text-on-surface border border-outline-variant font-medium focus-visible:ring-primary/30",
  ghost:
    "bg-transparent hover:bg-surface-variant text-on-surface-variant hover:text-on-surface font-medium focus-visible:ring-primary/30",
  danger: "bg-error hover:bg-error-hover text-on-error shadow-xs focus-visible:ring-error/30",
};

const BUTTON_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 rounded-md text-xs",
  md: "px-4 py-2 rounded-lg text-sm",
  icon: "p-2 rounded-md",
};

export interface ButtonVariantsOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

export function buttonVariants({
  variant = "primary",
  size = "md",
  className,
}: ButtonVariantsOptions = {}): string {
  return cn(BUTTON_BASE, BUTTON_VARIANT_CLASSES[variant], BUTTON_SIZE_CLASSES[size], className);
}

export type BadgeTone = "neutral" | "primary" | "success" | "warning" | "error";
export type BadgeSize = "sm" | "md";

const BADGE_BASE =
  "inline-flex items-center rounded-full font-semibold border w-fit whitespace-nowrap shrink-0";

export const BADGE_TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-surface-variant text-on-surface-variant border-outline-variant",
  primary: "bg-primary-soft text-on-primary-container border-primary-container",
  success: "bg-success-container text-on-success-container border-success-border",
  warning: "bg-warning-container text-on-warning-container border-warning-border",
  error: "bg-error-container text-on-error-container border-error-border",
};

export const BADGE_DOT_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-on-surface-variant",
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  error: "bg-error",
};

const BADGE_SIZE_CLASSES: Record<BadgeSize, string> = {
  sm: "gap-1.5 px-2 py-0.5 text-caption",
  md: "gap-1.5 px-2.5 py-1 text-xs",
};

export interface BadgeVariantsOptions {
  tone?: BadgeTone;
  size?: BadgeSize;
  className?: string;
}

export function badgeVariants({
  tone = "neutral",
  size = "sm",
  className,
}: BadgeVariantsOptions = {}): string {
  return cn(BADGE_BASE, BADGE_TONE_CLASSES[tone], BADGE_SIZE_CLASSES[size], className);
}
