---
name: frontend-design-system
description: >-
  Guides Health Vitals frontend engineering and UI/UX guardrails in apps/web across PRODUCT.md,
  apps/web/DESIGN.md (Direction C: Biomarker Workbench), Tailwind v4 @theme tokens, pt-BR/en-US
  i18n parity, clinical accessibility, MSW mocks, and the Impeccable-first workflow. Use whenever
  editing apps/web UI, components, styles, locales, or design-system docs.
---

# Frontend Design System & UI/UX Guardrails

Follow these Health Vitals conventions whenever modifying `apps/web` UI, components, styles, locales, or design-system documentation.

## 1. Read Canonical Context First

1. Read `PRODUCT.md` (root product truth: patient-first audience, non-diagnostic stance, accessibility & inclusion floor).
2. Read `apps/web/DESIGN.md` (Direction C — Biomarker Workbench design spec and tokens).
3. Read `docs/design-system/README.md` (live conventions, primitives, i18n, and MSW parity).
4. Read `apps/web/src/index.css` to verify the active Tailwind CSS v4 `@theme` tokens.

## 2. Impeccable-First UI/UX Workflow

**Impeccable** (installed machine-locally at `~/.gemini/config/skills/impeccable`) is the **sole UI/UX skill** used for planning, designing, building, critiquing, auditing, and polishing `apps/web`.

- **Session setup:** Run `impeccable context --target 'apps/web/src'` once per session so Impeccable loads `PRODUCT.md` and `apps/web/DESIGN.md`.
- **Workflow commands:** Use `/impeccable shape` (plan), `/impeccable critique` (UX/design review), `/impeccable audit` (accessibility/responsive checks), `/impeccable polish` / `clarify` / `adapt` / `harden` / `layout` / `typeset` (targeted fixes), `/impeccable document` (refresh `apps/web/DESIGN.md` and stamp `apps/web/.impeccable/design.json`), and `impeccable doctor --target 'apps/web/src'` (drift checks).
- **Optional exploration:** Google Stitch Canvas (`https://stitch.google.com/projects/11481129349438358633`) is optional for exploring competing multi-screen layouts and shares the same `DESIGN.md` spec.
- **Hygiene:** Never commit third-party skills (`impeccable`, `stitch`) into `.agents/skills/`, and do not pair with Anthropic's redundant `frontend-design` skill. Install/update commands live in `CONTRIBUTING.md`.

## 3. Non-Negotiable Health Vitals Guardrails

- **Semantic Tokens Only:** Use Tailwind CSS v4 `@theme` token classes (`apps/web/src/index.css`) and `apps/web/src/theme/chartColors.ts`. Never hardcode hex colors or raw palette utilities (`slate-900`, `teal-700`) inside components.
- **Clinical Clarity & Accessibility:**
  - Never convey clinical or pipeline status by color alone — always pair one consistent tone with an explicit icon and unified text label across every view and chart.
  - Apply `.tabular-nums` (`JetBrains Mono`) and locale-aware `Intl.NumberFormat` / `Intl.DateTimeFormat` formatting to all biomarker readings, deltas, reference ranges, dates, timestamps, and counts.
  - Enforce a `12px` minimum caption/tick legibility floor and `44x44px` minimum mobile touch targets.
  - Set explicit `type="button"` or `type="submit"` on every `<button>` (enforced by Biome `a11y/useButtonType`), preserve `focus-visible` rings, Escape/focus-trapped modals, `noValidate` localized form errors, and `prefers-reduced-motion` support.
- **i18n Parity (`pt-BR` / `en-US`):** Update both `apps/web/src/locales/pt-BR/` and `apps/web/src/locales/en-US/` for every UI copy change and keep keys and `{{placeholder}}` variables 100% synchronized (`i18n.test.ts`).
- **API Client & Offline Mocks:** Use `apps/web/src/api/client.ts` (native `fetch`, never `axios`), import DTOs from `@health-vitals/contracts`, and keep `apps/web/src/mocks/handlers.ts` aligned so `dev:mock` works offline without backend containers.

## 4. Verify Deterministically

Run from repository root:

```bash
bun run lint
bun run arch:check
bun run typecheck
bun --filter @health-vitals/web test:unit
```

When UI files change, also verify live against `bun --filter @health-vitals/web dev:mock` using Impeccable (`/impeccable critique`, `/impeccable audit`, or live-URL `impeccable detect --json` + `impeccable measure align|optical` rather than regex-only directory scans alone). Run `impeccable doctor --target 'apps/web/src'` whenever `PRODUCT.md` or `apps/web/DESIGN.md` changes.
