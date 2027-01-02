# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are health-literate patients (primarily in Brazil and English-speaking regions) who accumulate laboratory blood-test PDFs across multiple providers and want to track biomarkers over time and prepare clearly for medical appointments. Secondary context: sharing structured summaries or original source reports during a doctor consultation.

## Product Purpose

Turns unstructured multi-lab PDF exam reports into structured, normalized longitudinal biomarker trends with shaded clinical reference intervals and direct provenance back to every source file. Success means a patient can upload a new lab report PDF, see extraction status clearly, spot out-of-range markers in seconds, trace changes over months or years across labs, and verify any reading against its original PDF.

## Positioning

Contract-validated AI lab extraction combined with longitudinal reference-corridor tracking and full document provenance back to each original lab report—delivering calm, legible clinical clarity without wellness gamification, arbitrary health scores, or diagnostic overreach.

## Operating Context

Authenticated web application (`apps/web`) used on desktop for deeper multi-panel trend analysis and on mobile for quick lookups before or during medical visits, complemented by transactional emails (`packages/emails`) for account verification and password recovery. Real-world inputs span heterogeneous labs (e.g., Fleury, Quest Diagnostics) with varying naming conventions, units, and reference bounds.

## Capabilities and Constraints

- Bilingual `pt-BR` (default) and `en-US` with 100% key and placeholder parity (`apps/web/src/locales/i18n.test.ts`) and locale-appropriate number and date formatting.
- Asynchronous upload and extraction pipeline (`QUEUED` → `PROCESSING` → `SUCCEEDED` / `FAILED_TERMINAL`) with single and bulk deletion and reprocessing. The current web upload UI accepts PDF lab reports (`application/pdf`).
- Informational personal tracking only—never diagnostic or prescriptive medical advice; reference intervals vary by lab assay, age, and biological sex.
- Offline MSW mock mode (`bun --filter @health-vitals/web dev:mock`) stays aligned with `@health-vitals/contracts` Zod schemas.

## Brand Commitments

Product name: **Health Vitals** (`HealthVitals`). Voice: calm, plain-spoken, clinically accurate, and reassuring; when clinical codes (such as LOINC) appear, explain them in plain language for patients.

## Evidence on Hand

Live React 19 + Vite 8 + Tailwind CSS 4 frontend (`apps/web`), React Email transactional templates (`packages/emails`), synthetic MSW fixtures (`apps/web/src/mocks/handlers.ts`), and Direction C Stitch Canvas explorations (`11481129349438358633`). Do not fabricate patient testimonials, medical certifications, or clinical outcome claims.

## Product Principles

1. Plain-spoken clinical clarity in both `pt-BR` and `en-US`.
2. Document provenance over black-box numbers (every point ties back to its lab report and reference interval).
3. Never convey clinical or pipeline status by color alone.
4. Calm precision over wellness hype (no gamification or diagnostic claims).
5. Safe, transparent recovery for sensitive medical records (clear previews before destructive delete or overwrite-reprocess actions).

## Accessibility & Inclusion

WCAG AA text contrast (`>= 4.5:1`), full keyboard operability and visible focus rings, `prefers-reduced-motion` support, `12px` minimum caption legibility floor, and `44x44px` minimum mobile touch targets.
