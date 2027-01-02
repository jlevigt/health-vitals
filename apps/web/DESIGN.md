---
name: "Health Vitals — Direction C: Biomarker Workbench"
description: "High-contrast clinical workbench design system for longitudinal biomarker tracking, structured lab reports, and PDF extraction pipelines."
colors:
  primary: "#0f766e"
  primary-hover: "#0b5c56"
  primary-container: "#99f6e4"
  primary-soft: "#f0fdfa"
  on-primary: "#ffffff"
  on-primary-container: "#134e4a"
  surface: "#f1f4f7"
  surface-elevated: "#ffffff"
  surface-variant: "#f8fafc"
  surface-showcase: "#0f172a"
  showcase-card: "#1e293b"
  showcase-border: "#334155"
  on-surface: "#0f172a"
  on-surface-variant: "#475569"
  outline: "#94a3b8"
  outline-variant: "#d8e0e8"
  success: "#047857"
  success-container: "#ecfdf5"
  success-border: "#a7f3d0"
  on-success-container: "#065f46"
  warning: "#b45309"
  warning-container: "#fffbeb"
  warning-border: "#fde68a"
  on-warning-container: "#92400e"
  error: "#be123c"
  error-hover: "#9f1239"
  error-container: "#fff1f2"
  error-border: "#fecdd3"
  on-error-container: "#881337"
typography:
  display:
    fontFamily: "IBM Plex Sans, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: "2.25rem"
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "IBM Plex Sans, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: "2rem"
    letterSpacing: "-0.015em"
  title:
    fontFamily: "IBM Plex Sans, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: "1.5rem"
    letterSpacing: "-0.015em"
  body:
    fontFamily: "IBM Plex Sans, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.25rem"
    letterSpacing: "0em"
  caption:
    fontFamily: "IBM Plex Sans, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: "1rem"
    letterSpacing: "0.015em"
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: "1rem"
    letterSpacing: "0em"
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "20px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.on-primary}"
  button-secondary:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
  button-danger:
    backgroundColor: "{colors.error}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
  badge-status-normal:
    backgroundColor: "{colors.success-container}"
    textColor: "{colors.on-success-container}"
    rounded: "{rounded.full}"
    padding: "2px 8px"
  badge-status-alert:
    backgroundColor: "{colors.error-container}"
    textColor: "{colors.on-error-container}"
    rounded: "{rounded.full}"
    padding: "2px 8px"
  input-default:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
---

# Design System: Health Vitals — Biomarker Workbench (Direction C)

<!-- impeccable:design-map -->
Name: Health Vitals — Direction C: Biomarker Workbench
Colors: primary: primary #0f766e; neutral: surface #f1f4f7; semantic: success #047857; semantic: warning #b45309; semantic: error #be123c
Fonts: IBM Plex Sans (display, headline, title, body, caption); JetBrains Mono (mono)
Type sizes: display 1.75rem, headline 1.5rem, title 1rem, body 0.875rem, caption 0.75rem, mono 0.75rem
Spacing: xs 4px, sm 8px, md 16px, lg 20px, xl 24px
Radius: sm 4px, md 6px, lg 8px, full 9999px
North Star: "The Clinical Lab Workbench"
Rules:
- The Never-Color-Alone Rule. Every clinical or pipeline status pairs its semantic color with an explicit icon and plain-language text label.
- The Single-Tone Status Rule. A biomarker status (`high`, `low`, `normal`, `unknown`) must map to one identical color and icon everywhere—index list, detail header, sparkline, trend chart, focus modal, and report observations.
Elevation:
- `shadow-card`: 0 1px 2px rgba(15, 23, 42, 0.03)
- `shadow-card-hover`: 0 2px 6px rgba(15, 23, 42, 0.05)
- `shadow-auth-card`: 0 8px 24px -8px rgba(15, 23, 42, 0.06)
Don't:
- Don't hardcode hex colors or raw Tailwind palette classes (`teal-700`, `slate-900`) inside components.
- Don't encode the same clinical status differently across panes (e.g., amber in one view and red in another).
- Don't use `--color-outline` (`#94a3b8`) for body text, labels, or meaningful icons.
- Don't rely on color alone, hover-only tooltips for essential info, or native unlocalized browser validation tooltips.
- Don't stack redundant upload CTAs, nest competing scrollbars inside modals, auto-close upload confirmations unexpectedly, or unmount the dashboard search input on zero results.
Do:
- Do use semantic Tailwind v4 `@theme` tokens (`bg-surface`, `text-on-surface`, `bg-primary`, `border-outline-variant`) and `apps/web/src/theme/chartColors.ts`.
- Do pair every clinical and pipeline status color with an explicit icon and localized text label.
- Do format all numbers, deltas, file sizes, reference ranges, and dates using the active locale (`pt-BR` or `en-US`) with `tabular-nums`.
- Do explain technical lab codes (like LOINC) via accessible disclosure and include a quiet informational disclaimer that reference ranges vary by lab.
- Do enforce `44x44px` minimum mobile hit areas and a `12px` minimum text floor (including chart ticks).
Components (7): Buttons, Inputs, Navigation & Tabs, Primary Button, Secondary Button, Form Input, LOINC Disclosure Badge
Full: .impeccable/design-full.md (read a section when you need its detail)
