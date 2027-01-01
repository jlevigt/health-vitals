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

<!-- SEED: established as the approved Direction C target before #62 ships to main; re-run /impeccable document and stamp apps/web/.impeccable/design.json once #62 lands so tokens and component snippets match shipped code. -->

# Design System: Health Vitals — Biomarker Workbench (Direction C)

## Overview

**Creative North Star: "The Clinical Lab Workbench"**

Health Vitals transforms dense, unstructured laboratory PDFs into a calm, high-contrast analytical workbench built for health-literate patients tracking their own biomarkers over time and preparing for medical visits. Rather than generic SaaS card grids or wellness gamification, the interface relies on crisp structural hairlines, cool mineral-slate surface stepping, and monospaced tabular readings tied back to each source report.

Provenance: finalized in [Stitch Canvas (`11481129349438358633`)](https://stitch.google.com/projects/11481129349438358633) across Direction C screens—Dashboard (`node_9647934010431109983`), Reports (`node_7294306423040285471`), Files (`node_13604819773600421545`), and Login (`node_828927751812950131`). Implementation is tracked in [#60](https://github.com/jlevigt/health-vitals/issues/60) (expanded profiles and biomarker selection) and [#62](https://github.com/jlevigt/health-vitals/issues/62) (`apps/web` Direction C redesign).

**Key Characteristics:**
- Cool mineral-slate canvas and crisp white panes separated by hairline dividers rather than heavy drop shadows.
- Restrained Clinical Teal reserved for primary actions, active navigation/selection states, and longitudinal trend lines.
- High-contrast WCAG AA semantic status badges paired with explicit icons and labels.
- Monospaced `tabular-nums` alignment for every reading, unit, reference interval, delta, date, and count.

## Colors

Cool mineral-slate neutrals anchor a quiet reading surface so Clinical Teal and semantic clinical status tones carry clear informational weight.

### Primary
- **Clinical Teal** (`#0f766e`): Primary actions (`Upload Lab PDF`, `Sign in`), selected index row accents (4px left border), and longitudinal trend polylines.
- **Clinical Teal Deep** (`#0b5c56`): Hover and pressed states on primary buttons.
- **Clinical Teal Mist** (`#f0fdfa`) with **Clinical Teal Ink** (`#134e4a`): Active navigation pills, selected workbench rows, and contextual bulk-action bars.

### Neutral
- **Mineral Canvas** (`#f1f4f7`): Base application background.
- **Elevated Pane** (`#ffffff`): Data tables, trend charts, cards, and the biomarker index panel.
- **Subtle Band** (`#f8fafc`): Table headers, filter strips, and nested metadata bands.
- **Showcase Slate** (`#0f172a`): Dark split-screen showcase panel on authentication routes.
- **Ink** (`#0f172a`) and **Muted Ink** (`#475569`): Primary readings/headings and secondary descriptions or metadata.
- **Hairline** (`#d8e0e8`): Structural 1px borders and dividers.
- **Muted Outline** (`#94a3b8`): Decorative outlines only—never apply to text or meaningful icons.

### Semantic Status
- **In-Range Green** (`#047857` on `#ecfdf5`, dark text `#065f46`): In-range readings, shaded chart reference bands, and `SUCCEEDED` pipeline jobs.
- **Borderline Amber** (`#b45309` on `#fffbeb`, dark text `#92400e`): Slightly high / borderline flags and `PROCESSING` pipeline warnings.
- **Out-of-Range Rose** (`#be123c` on `#fff1f2`, dark text `#881337`): Out-of-range readings, `FAILED_TERMINAL` pipeline jobs, form errors, and destructive confirmations.

### Named Rules
**The Never-Color-Alone Rule.** Every clinical or pipeline status pairs its semantic color with an explicit icon and plain-language text label.

**The Single-Tone Status Rule.** A biomarker status (`high`, `low`, `normal`, `unknown`) must map to one identical color and icon everywhere—index list, detail header, sparkline, trend chart, focus modal, and report observations.

## Typography

**Display / Body Fonts:** `IBM Plex Sans` (system sans fallback) for crisp, approachable headings, UI labels, and patient-facing prose.
**Data / Numeric Font:** `JetBrains Mono` (system monospace fallback) with `font-variant-numeric: tabular-nums` for readings, units (`mg/dL`, `%`, `mL/min`, `U/L`), deltas, reference intervals, dates, LOINC codes, and counts.

### Hierarchy
- **Display** (700, 32px / 2rem, 38px line-height, `-0.02em` tracking): Desktop page titles (stepping down to 24px on mobile).
- **Headline** (700, 22px / 1.375rem, 28px line-height, `-0.015em` tracking): Active biomarker title and modal headers.
- **Title** (700, 16px / 1rem, 22px line-height, `-0.01em` tracking): Section headers and card titles.
- **Body** (400, 14px / 0.875rem, 20px line-height): Patient guidance, descriptions, and empty/error recovery copy (keeping prose comfortable below 75ch).
- **Label** (600, 12px / 0.75rem, 16px line-height, `0.015em` tracking): Form labels, table column headers, tabs, and status pills—enforcing a hard 12px legibility floor.
- **Mono** (500, 12px / 0.75rem, 16px line-height, `tabular-nums`): Tabular values, chart ticks, dates, reference ranges, and pipeline timestamps.

Format numeric values, decimals, deltas, and dates with `Intl.NumberFormat` / `Intl.DateTimeFormat` for the active locale (`pt-BR` comma decimals vs. `en-US` period decimals).

## Layout

- **Top Workbench Bar (52px fixed height):** Brand mark, primary navigation (`Dashboard`, `Reports`, `Files`), language switcher (`PT` / `EN`), global `Upload Lab PDF` CTA (hidden on `/files` in both desktop bar and mobile drawer), and user menu.
- **Dashboard Split-Pane Cockpit:** 4-column left Biomarker Index (search, visible marker-selector trigger, status summary filters, and grouped clinical profiles) paired with an 8-column detail explorer (latest reading, trend chart, measurement history table with historical reference ranges and source PDF links, and extraction queue strip). On mobile, pivot to chart-first with previous/next stepping and a slide-over index sheet.
- **Reports & Files Views:** Centered `max-w-[1380px]` workspace with crisp tables, expandable observation rows, and a contextual Bulk Actions Bar when rows are selected.
- **Authentication Split-Screen:** Dark clinical slate showcase panel paired with a light mineral-slate sign-in panel on desktop; single focused card on mobile.
- **Touch Floor:** Keep all mobile interactive hit targets at least `44x44px` while retaining compact desktop density.

## Elevation & Depth

Hierarchy relies on tonal surface stepping (`#f1f4f7` → `#ffffff` → `#f8fafc`) and crisp 1px `#d8e0e8` borders rather than heavy shadows. Reserve subtle shadows strictly for lifted focus/hover states and the authentication card.

## Shapes

- **Compact Controls (4px radius):** Inputs, small table buttons, inline badges, and checkboxes.
- **Panes, Cards & Modals (8px radius):** Workbench panels, chart cards, report/file tables, dropzones, and modal inner sections—keep outer and inner radii consistent without mixing 12px/16px containers arbitrarily.
- **Status Pills & Avatars (full pill radius):** Semantic status pills, filter chips, and user avatar initials.

## Components

- **Buttons:** Primary Clinical Teal fill (`#0f766e`, white text, `#0b5c56` hover), secondary white outline (`#d8e0e8`), ghost neutral, and destructive rose (`#be123c`). Every `<button>` sets an explicit `type`, visible `focus-visible` ring, and disabled/loading state.
- **Clinical Status Badges:** Single-line (`whitespace-nowrap`), pill-shaped, pairing tone + directional/state icon + unified label across all views.
- **Inputs:** White elevated fill, 1px hairline border, Clinical Teal focus ring, explicit `<label>`, and localized inline error messaging (`noValidate` on auth forms with `role="alert"` + `aria-describedby`).
- **Navigation & Tabs:** Single horizontal bar with active Clinical Teal Mist fill; mobile profile tabs avoid heavy OS scrollbars and expose scroll affordance cleanly.
- **Longitudinal Trend Charts:** Shaded `#ecfdf5` clinical reference corridor with `#047857` dashed limit lines and numeric right-edge labels, `#0f766e` trend line (2.5px), semantic status markers, and 12px `JetBrains Mono` axis ticks rounded to clean intervals.
- **Modals & Bulk Actions Bar:** Focus-trapped dialogs with Escape dismissal, draft/cancel state for preference editors, and explicit filename previews before destructive delete or overwrite-reprocess actions.

## Do's and Don'ts

### Do:
- **Do** use semantic Tailwind v4 `@theme` tokens (`bg-surface`, `text-on-surface`, `bg-primary`, `border-outline-variant`) and `apps/web/src/theme/chartColors.ts`.
- **Do** pair every clinical and pipeline status color with an explicit icon and localized text label.
- **Do** format all numbers, deltas, reference ranges, and dates using the active locale (`pt-BR` or `en-US`) with `tabular-nums`.
- **Do** explain technical lab codes (like LOINC) and include a quiet informational disclaimer that reference ranges vary by lab.
- **Do** enforce `44x44px` minimum mobile hit areas and a `12px` minimum text floor (including chart ticks).

### Don't:
- **Don't** hardcode hex colors or raw Tailwind palette classes (`teal-700`, `slate-900`) inside components.
- **Don't** encode the same clinical status differently across panes (e.g., amber in one view and red in another).
- **Don't** use `--color-outline` (`#94a3b8`) for body text, labels, or meaningful icons.
- **Don't** rely on color alone, dot-only status indicators, or native unlocalized browser validation tooltips.
- **Don't** stack redundant upload CTAs, nest competing scrollbars inside modals, or unmount the dashboard search input on zero results.
