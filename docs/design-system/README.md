# Design System & Frontend Conventions (`apps/web`)

Frontend standards for [`@health-vitals/web`](../../apps/web/), built on **React 19**, **Vite 8**, **Tailwind CSS 4**, **Recharts**, **Lucide React**, **i18next**, and **MSW** following **Direction C — Biomarker Workbench** ([`apps/web/DESIGN.md`](../../apps/web/DESIGN.md)).

---

## 1. Design Tokens (`apps/web/src/index.css`)

All visual tokens are declared inside Tailwind CSS 4's `@theme` block in [`apps/web/src/index.css`](../../apps/web/src/index.css). Components must use semantic token classes (`bg-surface`, `text-on-surface`, `bg-primary`, `border-outline-variant`) instead of hardcoded hex values or raw Tailwind palette utilities (`teal-700`, `slate-900`).

| Token Group | CSS Custom Properties (`@theme`) | Usage |
| :--- | :--- | :--- |
| **Brand (Clinical Teal)** | `--color-primary` (`#0f766e`), `--color-primary-hover` (`#0b5c56`), `--color-on-primary`, `--color-primary-container`, `--color-primary-soft`, `--color-on-primary-container` | Primary actions, active navigation pills, selected workbench rows (`4px` left border), longitudinal trend polylines. |
| **Mineral-Slate Surfaces & Outlines** | `--color-surface` (`#f1f4f7`), `--color-surface-elevated` (`#ffffff`), `--color-surface-variant` (`#f8fafc`), `--color-surface-showcase` (`#0f172a`), `--color-on-surface`, `--color-on-surface-variant`, `--color-outline` (`#94a3b8`), `--color-outline-variant` (`#d8e0e8`) | Canvas, workbench panes, subtle table headers, crisp 1px hairlines, and muted metadata copy. |
| **Semantic Clinical Status (WCAG AA)** | `--color-success*` (`#047857`), `--color-warning*` (`#b45309`), `--color-error*` (`#be123c`) | In-range vs. borderline vs. out-of-range biomarker badges, pipeline statuses, form errors, destructive actions. |
| **Charts & Showcase** | `--color-chart-{grid,axis,tick,cursor,ref-label}`, `--color-showcase-{accent,line,grid,in-range,in-range-line,out-of-range,card,border}`, `--color-on-showcase-{muted,subtle}` | Referenced via [`apps/web/src/theme/chartColors.ts`](../../apps/web/src/theme/chartColors.ts) and the Login showcase panel. |
| **Typography** | `--font-sans` & `--font-display` (`IBM Plex Sans`), `--font-mono` (`JetBrains Mono`), `--text-caption` (`0.75rem` / 12px legibility floor), `.tabular-nums` | Apply `font-mono tabular-nums` to all biomarker readings, deltas, reference intervals, dates, LOINC codes, and counts. |
| **Elevation & Motion** | `--shadow-card`, `--shadow-card-hover`, `--shadow-auth-card`, `.skeleton-shimmer`, `prefers-reduced-motion` | Tonal stepping + 1px borders; respects reduced-motion user preference. |

---

## 2. UI Primitives & Accessibility (`apps/web/src/components/`)

- **App Shell (`MainLayout.tsx`):** Fixed `52px` top Workbench bar (with inline nav, global `Upload Lab PDF` action, `LanguageSwitcher`, and user menu) plus a responsive mobile slide-over drawer.
- **Primitives (`src/components/ui/`):** Reuse [`Button.tsx`](../../apps/web/src/components/ui/Button.tsx), [`Badge.tsx`](../../apps/web/src/components/ui/Badge.tsx), [`Input.tsx`](../../apps/web/src/components/ui/Input.tsx), [`Modal.tsx`](../../apps/web/src/components/ui/Modal.tsx), [`LoadingScreen.tsx`](../../apps/web/src/components/ui/LoadingScreen.tsx), and [`variants.ts`](../../apps/web/src/components/ui/variants.ts) (`buttonVariants`, `badgeVariants` tested in `variants.test.ts`).
- **Accessibility:** Every `<button>` must set an explicit `type` (`"button"` or `"submit"`, enforced by Biome `a11y/useButtonType`), preserve `focus-visible:ring-2`, trap/dismiss modals cleanly on `Escape`, and pair status colors with explicit icon + text labels (never convey clinical status by color alone).
- **Data Visualization (`TrendChart.tsx`, `ChartFocusModal.tsx`, `WorkbenchDetailPane.tsx`):** Consume `CHART_COLORS` from `src/theme/chartColors.ts`, shade clinical reference intervals (`reference_low` to `reference_high`), and color data points via `getStatusChartColor`.

---

## 3. Internationalization (`pt-BR` & `en-US`)

- **Configuration:** [`apps/web/src/i18n.ts`](../../apps/web/src/i18n.ts) defaults to `pt-BR` (persisted under `localStorage["hv_language"]`) and syncs `document.documentElement.lang`.
- **Namespaces:** `common`, `auth`, `dashboard`, `files`, `reports` under `apps/web/src/locales/pt-BR/` and `apps/web/src/locales/en-US/`.
- **Deterministic Parity Gate:** [`apps/web/src/locales/i18n.test.ts`](../../apps/web/src/locales/i18n.test.ts) asserts **100% key parity**, non-empty translations, and identical `{{placeholder}}` interpolation variables across `pt-BR` and `en-US`. Run `bun test apps/web/src/locales/i18n.test.ts` (or `bun --filter @health-vitals/web test:unit`) after any UI copy change.

---

## 4. API Client & Offline MSW Mock Parity

- **HTTP Client:** Use the native `fetch` client in [`apps/web/src/api/client.ts`](../../apps/web/src/api/client.ts) (handles `Authorization: Bearer` headers and transparent `401` `/auth/refresh` rotation). Never add `axios`.
- **Shared Contracts:** Import request/response DTO types from `@health-vitals/contracts`.
- **Mock Service Worker (`src/mocks/handlers.ts`):** Keep MSW handlers aligned with backend contracts so `bun --filter @health-vitals/web dev:mock` works completely offline without a running API, database, or broker.

---

## 5. Direction C Spec & Impeccable UI/UX Workflow

Product truth lives at root [`PRODUCT.md`](../../PRODUCT.md) (inherited by `apps/web` and `packages/emails`). The live `apps/web` implementation follows [`apps/web/DESIGN.md`](../../apps/web/DESIGN.md) (**Direction C — Biomarker Workbench**, finalized in [Stitch Canvas](https://stitch.google.com/projects/11481129349438358633)) and builds on expanded profiles & biomarker selection from [#60](https://github.com/jlevigt/health-vitals/issues/60).

**Impeccable** is the sole UI/UX skill for `apps/web`, paired with Health Vitals' thin engineering guardrails in [`.agents/skills/frontend-design-system/SKILL.md`](../../.agents/skills/frontend-design-system/SKILL.md):

1. **Onboard & maintain context:** `PRODUCT.md` (`/impeccable init`) → `apps/web/DESIGN.md` (`/impeccable document`, stamped with `apps/web/.impeccable/design.json`) → `impeccable doctor --target apps/web/src`.
2. **Plan & build:** `/impeccable shape` / `new-work` verified live against `bun --filter @health-vitals/web dev:mock`. (Google Stitch Canvas `11481129349438358633` is optional for exploring competing multi-screen layouts and shares the same `DESIGN.md` spec.)
3. **Review, audit & polish:** `/impeccable critique`, `/impeccable audit`, targeted fixes (`/impeccable polish`, `clarify`, `adapt`, `harden`, `layout`, `typeset`), live-URL `impeccable detect --json`, `bun test apps/web/src/locales/i18n.test.ts`, and Playwright/axe-core E2E checks.

> **Repository hygiene:** Third-party global agent skills (`impeccable`, optional `stitch`) stay machine-local under `~/.gemini/config/` and are never committed to `.agents/skills/`. See [`CONTRIBUTING.md`](../../CONTRIBUTING.md) for install and update commands.
