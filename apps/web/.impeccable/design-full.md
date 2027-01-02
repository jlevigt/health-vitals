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

## Overview

**Creative North Star: "The Clinical Lab Workbench"**

Health Vitals transforms dense, unstructured laboratory PDFs into a calm, high-contrast analytical workbench built for health-literate patients tracking their own biomarkers over time and preparing for medical visits. Rather than generic SaaS card grids or wellness gamification, the interface relies on crisp structural hairlines, cool mineral-slate surface stepping, and monospaced tabular readings tied back to each source report.

**Key Characteristics:**
- Cool mineral-slate canvas and crisp white panes separated by hairline dividers rather than heavy drop shadows.
- Restrained Clinical Teal reserved for primary actions, active navigation/selection states, and longitudinal trend lines.
- High-contrast WCAG AA semantic status badges paired with explicit icons and labels.
- Monospaced `tabular-nums` alignment for every reading, unit, reference interval, delta, date, and count.

## Colors

Cool mineral-slate neutrals anchor a quiet reading surface so Clinical Teal and semantic clinical status tones carry clear informational weight.

### Primary
- **Clinical Teal** (`#0f766e`): Primary actions (`Upload Lab PDF`, `Sign in`), active index selection indicators, and longitudinal trend polylines.
- **Clinical Teal Deep** (`#0b5c56`): Hover and pressed states on primary buttons.
- **Clinical Teal Mist** (`#f0fdfa`) with **Clinical Teal Container** (`#99f6e4`) and **Clinical Teal Ink** (`#134e4a`): Active navigation pills, selected workbench rows, and contextual bulk-action bars.

### Neutral
- **Mineral Canvas** (`#f1f4f7`): Base application background.
- **Elevated Pane** (`#ffffff`): Data tables, trend charts, cards, and the biomarker index panel.
- **Subtle Band** (`#f8fafc`): Table headers, filter strips, and nested metadata bands.
- **Showcase Slate** (`#0f172a`) with **Showcase Card** (`#1e293b`) and **Showcase Border** (`#334155`): Dark split-screen showcase panel on authentication routes.
- **Ink** (`#0f172a`) and **Muted Ink** (`#475569`): Primary readings/headings and secondary descriptions or metadata.
- **Hairline** (`#d8e0e8`): Structural 1px borders and dividers.
- **Muted Outline** (`#94a3b8`): Decorative outlines and input borders only—never apply to body text, labels, or meaningful icons.

### Semantic Status
- **In-Range Green** (`#047857` on `#ecfdf5`, border `#a7f3d0`, text `#065f46`): In-range readings, shaded chart reference bands, and `SUCCEEDED` pipeline jobs.
- **Borderline Amber** (`#b45309` on `#fffbeb`, border `#fde68a`, text `#92400e`): Abnormal/borderline flags and `PROCESSING` / `QUEUED` pipeline warnings.
- **Out-of-Range Rose** (`#be123c` on `#fff1f2`, border `#fecdd3`, text `#881337`): High/low out-of-range readings, `FAILED_TERMINAL` pipeline jobs, form errors, and destructive confirmations.

### Named Rules
**The Never-Color-Alone Rule.** Every clinical or pipeline status pairs its semantic color with an explicit icon and plain-language text label.

**The Single-Tone Status Rule.** A biomarker status (`high`, `low`, `normal`, `unknown`) must map to one identical color and icon everywhere—index list, detail header, sparkline, trend chart, focus modal, and report observations.

## Typography

**Display / Body Fonts:** `IBM Plex Sans` (`system-ui` fallback) for crisp, approachable headings, UI labels, and patient-facing prose.
**Data / Numeric Font:** `JetBrains Mono` (`ui-monospace` fallback) with `font-variant-numeric: tabular-nums` for readings, units, deltas, reference intervals, dates, LOINC codes, and counts.

### Hierarchy
- **Display** (700, 28px / 1.75rem, 36px line-height, `-0.015em` tracking): Showcase headline on auth split-screen.
- **Headline** (700, 24px / 1.5rem, 32px line-height, `-0.015em` tracking): Auth and desktop page headings (`h1`).
- **Title** (700, 16px / 1rem, 24px line-height, `-0.015em` tracking): Active biomarker title, section headers, and modal headers.
- **Body** (400, 14px / 0.875rem, 20px line-height): Patient guidance, descriptions, and empty/error recovery copy.
- **Caption / Label** (600, 12px / 0.75rem, 16px line-height, `0.015em` tracking): Form labels, table column headers, tabs, status pills, and chart axis ticks—enforcing a hard 12px legibility floor.
- **Mono** (500, 12px / 0.75rem, 16px line-height, `tabular-nums`): Tabular values, deltas, reference ranges, dates, LOINC codes, and pipeline timestamps.

Format all numbers, decimals, deltas, file sizes, reference ranges, and dates using `Intl.NumberFormat` / `Intl.DateTimeFormat` for the active locale (`pt-BR` or `en-US`).

## Layout

- **Top Workbench Bar (52px fixed height):** Brand mark with `Workbench` badge, primary navigation (`Dashboard`, `Reports`, `Files`), language switcher (`PT` / `EN`), global `Upload Lab PDF` button (hidden on `/files` in both desktop bar and mobile drawer), and focus-managed user dropdown (`queryClient.clear()` + voluntary logout).
- **Dashboard Split-Pane Cockpit (`max-w-[1440px]`):** Left `336px` Biomarker Index (always-mounted search, marker-selector trigger, active filter chips, and profile-grouped rows with roving arrow-key navigation) paired with a fluid detail explorer (latest reading + `LoincDisclosureBadge`, Recharts longitudinal trend chart, history table + reference/source card switching side-by-side at `2xl:grid-cols-12` so 6 columns never clip at `1280px`–`1440px`, and extraction queue strip). On mobile, pivots to chart-first with previous/next stepping and a slide-over index sheet.
- **Reports & Files Views (`max-w-[1120px]`):** Clean hairline tables on desktop paired with stacked `sm:hidden` mobile lists for expanded observations, search/status filter toolbars, single/bulk confirmation modals, and drag-and-drop PDF upload.
- **Authentication Split-Screen:** Dark `surface-showcase` panel (7-column desktop with light-mode preview card) paired with a centered `max-w-[410px]` auth card (5-column desktop); single focused card on mobile.
- **Touch Floor:** Keep all mobile interactive hit targets at least `44x44px` (`min-w-11 min-h-11` / `min-h-11`) while preserving compact desktop density.

## Elevation & Depth

Hierarchy relies on tonal surface stepping (`#f1f4f7` → `#ffffff` → `#f8fafc`) and crisp 1px `#d8e0e8` borders rather than heavy shadows. Scrollbars are layered inside `@layer base` so utility overrides (`[scrollbar-width:none]`) take precedence.

### Shadow Vocabulary
- **`shadow-card`** (`0 1px 2px rgba(15, 23, 42, 0.03)`): Subtle resting lift on table and report containers.
- **`shadow-card-hover`** (`0 2px 6px rgba(15, 23, 42, 0.05)`): Slight elevation shift on interactive card hover.
- **`shadow-auth-card`** (`0 8px 24px -8px rgba(15, 23, 42, 0.06)`): Soft depth anchor for authentication cards.

## Shapes

- **Compact Controls (4px / 6px radius):** Inline badges, LOINC disclosure pill, form inputs, and small utility buttons.
- **Panes, Cards & Modals (8px radius):** Workbench panels, chart cards, report/file tables, dropzones, status icon frames, and modal containers.
- **Status Pills & Avatars (full pill radius):** Semantic status pills, filter chips, and user avatar initials.

## Components

- **Buttons:** Primary Clinical Teal fill (`#0f766e`, `#0b5c56` hover), secondary elevated outline (`#d8e0e8`), ghost neutral, and destructive rose (`#be123c`, `#9f1239` hover). Every button declares an explicit `type`, visible `focus-visible` ring, and disabled/loading state.
- **Clinical Status Badges (`ClinicalStatusBadge`):** Single-line (`whitespace-nowrap`), pill-shaped, pairing semantic tone + Lucide directional/state icon (`CheckCircle2`, `ArrowUp`, `ArrowDown`, `HelpCircle`) + unified label across every view.
- **Inputs:** White elevated fill, 1px `#94a3b8` border (`#be123c` on error), Clinical Teal focus ring, explicit `<label>`, `noValidate` forms with localized inline `role="alert"` + `aria-describedby` messaging.
- **Navigation & Tabs:** Single horizontal 52px top bar with active Clinical Teal Mist fill; mobile category tabs hide OS scrollbars cleanly with right-edge scroll fade.
- **Longitudinal Trend Charts & Focus Modal:** Shaded `#ecfdf5` reference band, `#047857` dashed limits with `insideTopRight` / `insideBottomRight` labels (preventing wide-number right-edge clipping), adaptive `YAxis` width for 5+ digit readings (`150.000`–`450.000`), `#0f766e` 2.5px polyline, semantic dots, `12px` `JetBrains Mono` ticks, and multi-year X-axis formatting.
- **LOINC Disclosure Badge (`LoincDisclosureBadge`):** Accessible click/keyboard disclosure button (`aria-expanded`, `aria-controls`, `Escape` and outside-click dismissal) explaining standardized LOINC codes in plain patient language.
- **Modals (`UploadModal`, `BulkReprocessModal`, `BulkDeleteModal`, `ChartFocusModal`):** Focus-trapped dialogs without nested competing scrollbars; `UploadModal` keeps completion visible with `role="status"` and explicit `View in Files` / `Done` actions plus `role="progressbar"` during upload.

## Do's and Don'ts

### Do:
- **Do** use semantic Tailwind v4 `@theme` tokens (`bg-surface`, `text-on-surface`, `bg-primary`, `border-outline-variant`) and `apps/web/src/theme/chartColors.ts`.
- **Do** pair every clinical and pipeline status color with an explicit icon and localized text label.
- **Do** format all numbers, deltas, file sizes, reference ranges, and dates using the active locale (`pt-BR` or `en-US`) with `tabular-nums`.
- **Do** explain technical lab codes (like LOINC) via accessible disclosure and include a quiet informational disclaimer that reference ranges vary by lab.
- **Do** enforce `44x44px` minimum mobile hit areas and a `12px` minimum text floor (including chart ticks).

### Don't:
- **Don't** hardcode hex colors or raw Tailwind palette classes (`teal-700`, `slate-900`) inside components.
- **Don't** encode the same clinical status differently across panes (e.g., amber in one view and red in another).
- **Don't** use `--color-outline` (`#94a3b8`) for body text, labels, or meaningful icons.
- **Don't** rely on color alone, hover-only tooltips for essential info, or native unlocalized browser validation tooltips.
- **Don't** stack redundant upload CTAs, nest competing scrollbars inside modals, auto-close upload confirmations unexpectedly, or unmount the dashboard search input on zero results.
