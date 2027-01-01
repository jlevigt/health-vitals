---
name: "Health Vitals — Direction C: Biomarker Workbench"
description: "High-contrast clinical workbench design system for longitudinal biomarker tracking, structured lab reports, and PDF extraction pipelines."
colors:
  primary: "#0f766e"
  primary-hover: "#0b5c56"
  primary-soft: "#f0fdfa"
  on-primary: "#ffffff"
  on-primary-container: "#134e4a"
  surface: "#f1f4f7"
  surface-elevated: "#ffffff"
  surface-variant: "#f8fafc"
  surface-showcase: "#0f172a"
  on-surface: "#0f172a"
  on-surface-variant: "#475569"
  outline: "#94a3b8"
  outline-variant: "#d8e0e8"
  success: "#047857"
  success-container: "#ecfdf5"
  on-success-container: "#065f46"
  warning: "#b45309"
  warning-container: "#fffbeb"
  on-warning-container: "#92400e"
  error: "#be123c"
  error-container: "#fff1f2"
  on-error-container: "#881337"
typography:
  display:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: "2.375rem"
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: "1.75rem"
    letterSpacing: "-0.015em"
  title:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: "1.375rem"
    letterSpacing: "-0.01em"
  body:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.25rem"
    letterSpacing: "0em"
  label:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: "1rem"
    letterSpacing: "0.015em"
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: "1rem"
    letterSpacing: "0em"
rounded:
  sm: "4px"
  md: "8px"
  lg: "12px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "20px"
  xl: "24px"
  section: "32px"
---

# Design System: Health Vitals — Biomarker Workbench (Direction C)

<!-- impeccable:design-map -->
Name: Health Vitals — Direction C: Biomarker Workbench
Colors: primary #0f766e, primary-hover #0b5c56, primary-soft #f0fdfa, on-primary #ffffff, on-primary-container #134e4a, surface #f1f4f7, surface-elevated #ffffff, surface-variant #f8fafc, surface-showcase #0f172a, on-surface #0f172a (+12 more in the frontmatter)
Fonts: IBM Plex Sans (display, headline, title, body, label); JetBrains Mono (mono)
Type sizes: display 2rem, headline 1.375rem, title 1rem, body 0.875rem, label 0.75rem, mono 0.75rem
Spacing: xs 4px, sm 8px, md 16px, lg 20px, xl 24px, section 32px
Radius: sm 4px, md 8px, lg 12px, full 9999px
North Star: "The Clinical Lab Workbench"
Rules:
- The Never-Color-Alone Rule. Every clinical or pipeline status pairs its semantic color with an explicit icon and plain-language text label.
- The Single-Tone Status Rule. A biomarker status (`high`, `low`, `normal`, `unknown`) must map to one identical color and icon everywhere—index list, detail header, sparkline, trend chart, focus modal, and report observations.
Don't:
- Don't hardcode hex colors or raw Tailwind palette classes (`teal-700`, `slate-900`) inside components.
- Don't encode the same clinical status differently across panes (e.g., amber in one view and red in another).
- Don't use `--color-outline` (`#94a3b8`) for body text, labels, or meaningful icons.
- Don't rely on color alone, dot-only status indicators, or native unlocalized browser validation tooltips.
- Don't stack redundant upload CTAs, nest competing scrollbars inside modals, or unmount the dashboard search input on zero results.
Do:
- Do use semantic Tailwind v4 `@theme` tokens (`bg-surface`, `text-on-surface`, `bg-primary`, `border-outline-variant`) and `apps/web/src/theme/chartColors.ts`.
- Do pair every clinical and pipeline status color with an explicit icon and localized text label.
- Do format all numbers, deltas, reference ranges, and dates using the active locale (`pt-BR` or `en-US`) with `tabular-nums`.
- Do explain technical lab codes (like LOINC) and include a quiet informational disclaimer that reference ranges vary by lab.
- Do enforce `44x44px` minimum mobile hit areas and a `12px` minimum text floor (including chart ticks).
Components (5): Buttons, Clinical Status Badges, Inputs, Navigation & Tabs, Longitudinal Trend Charts
Full: .impeccable/design-full.md (read a section when you need its detail)
