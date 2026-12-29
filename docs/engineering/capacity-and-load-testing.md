# Capacity Modeling & Load Testing

System capacity analysis for **Health Vitals**' Split Managed Stack production topology, modeled with the [Breakscale MCP](https://breakscale.tech) discrete-event simulator and validated locally with Grafana k6 ([ADR 0004](../adr/0004-k6-local-load-testing.md)).

> **Interactive Breakscale Design File:** [`tests/load-tests/breakscale/production-topology.breakscale`](../../tests/load-tests/breakscale/production-topology.breakscale) (open in Breakscale via **Settings → Open a file**).

---

## Current Remediation Status (on `main`)

The highest-impact bottlenecks identified in the initial pre-remediation baseline (Issue #34) have already been shipped:

- **Remediation #1 & #2 (Shipped — Issue #37, benchmarked in [Section 5.5](#55-post-remediation-auth-benchmark-delta-issue-37)):** Opaque refresh, verification, and password-reset tokens use SHA-256 with legacy `$argon2*` verification fallback ([`apps/api/src/features/auth/token-hash.ts`](../../apps/api/src/features/auth/token-hash.ts)), and Argon2id hashing plus Resend email dispatch execute outside PostgreSQL transactions (`+976%` Fly-capped auth throughput).
- **Remediation #3 (Shipped):** Additive read, observation, and LLM sliding-window quota indexes are applied in [`database/migrations/1797600698054_add_performance_indexes.sql`](../../database/migrations/1797600698054_add_performance_indexes.sql), and `login`/`register` queries normalize with `LOWER(email)` to hit `users_email_lower_idx`.
- **Remediation #4 (Shipped — Issue #39):** Sliding-window HTTP rate limiters protect `/auth/*` endpoints in [`apps/api/src/app.ts`](../../apps/api/src/app.ts) and [`apps/api/src/middlewares/rate-limit.middleware.ts`](../../apps/api/src/middlewares/rate-limit.middleware.ts).
- **Upload Guardrail:** `MAX_FILE_SIZE_BYTES` is capped at `15 MB` in [`packages/contracts/src/file.ts`](../../packages/contracts/src/file.ts).

> Sections 1–4 below preserve the historical **pre-remediation baseline (Issue #34)** for transparency and comparison against Section 5.5.

---

## 1. Modeled Production Topology (Pre-Remediation Baseline)

Every component parameter below reflects repository configuration (`infra/fly/api.toml`, `infra/fly/worker.toml`, `neon.ts`) and runtime source code (`apps/api/src/**`, `apps/worker/src/**`, `packages/platform/src/**`, `database/migrations/**`) at the time of Issue #34.

```mermaid
flowchart LR
    Client(["Clients / Web SPA<br/>(Vercel)"])
    API["Fly API (iad)<br/>1x shared-cpu-1x<br/>256 MB + 256 MB swap<br/>auto-stop, pg max=10<br/>no rate limiter"]
    PgBouncer["Neon PgBouncer<br/>(-pooler)"]
    NeonDB[("Neon Postgres<br/>0.25-2 CU autoscale<br/>5m scale-to-zero")]
    Storage[("Neon Object Storage<br/>lab-reports (5 GB cap)")]
    Queue[["CloudAMQP Little Lemur<br/>file_processing<br/>(20 conns, 10k msg cap)"]]
    Worker["Fly Worker (iad)<br/>1x shared-cpu-1x<br/>256 MB + 512 MB swap<br/>PREFETCH=1, pg max=5"]
    Gemini["Google Gemini<br/>gemini-3.5-flash-lite<br/>15 RPM / 500 RPD / 250k TPM"]
    Resend["Resend Email API"]

    Client -->|REST| API
    Client -.->|Direct Presigned PUT| Storage
    API --> PgBouncer --> NeonDB
    API -->|sign URL| Storage
    API -->|publish + assertQueue RPC| Queue
    API -->|sync inside DB txn| Resend
    Queue -->|consume prefetch=1| Worker
    Worker --> PgBouncer
    Worker -->|full PDF buffer| Storage
    Worker -->|extract + 3x DB quota checks| Gemini
```

### Code-to-Model Parameter Mapping

| Component | Production Spec | Source-Verified Behavior & Assumed Modeling Parameters |
| :--- | :--- | :--- |
| **Fly API (`health-vitals-api`)** | `1x shared-cpu-1x`, `256 MB` RAM + `256 MB` swap, `auto_stop_machines = "stop"`, `min_machines_running = 0`, `kill_timeout = 15s` | `pg.Pool(max=10, connectionTimeoutMillis=10_000)` (`apps/api/src/container.ts`). Pre-remediation: no HTTP rate limiter; `login` ran 2× Argon2id (`verify` + `hash(refreshToken)`), `refresh` ran 2× Argon2id inside DB txn, `register` held DB txn across 2× `argon2.hash` + React Email + synchronous Resend HTTPS. Modeled at `capacity=3` safe physical-RAM slots (`~180 ms` total for 2× Argon2id on 1 shared vCPU). |
| **Fly Worker (`health-vitals-worker`)** | `1x shared-cpu-1x`, `256 MB` RAM + `512 MB` swap, `restart = "always"`, `kill_timeout = 60s` | `PREFETCH_COUNT = 1` (`apps/worker/src/runtime.ts`), `pg.Pool(max=5)` (`apps/worker/src/container.ts`), `MAX_PROCESSING_ATTEMPTS = 3`, `180 s` lease (`60 s` heartbeat). Downloads full PDF buffer into RAM and runs `pdf-parse` (`~350 ms` assumed mean CPU time). |
| **Neon Serverless Postgres** | `0.25–2 CU` autoscale, `5m` scale-to-zero, `-pooler` (PgBouncer) | Modeled as `db` (`capacity=4` at `0.25 CU`, `readFraction=0.8`, `lockMs=15`) controlled by `autoscaler` (`minCapacity=1`, `maxCapacity=8`, `warmupMs=2000–3000`). Unindexed read queries modeled at `25 ms` mean; indexed queries modeled at `8 ms`. |
| **CloudAMQP Little Lemur** | Managed RabbitMQ (`file_processing`, durable) | Free-tier caps: `20` max connections, `100` channels, `10,000` max queued messages, `1M` messages/month. `publishJob()` executed `channel.assertQueue` on every confirm-upload (`~5 ms` assumed mean RPC latency). |
| **Neon Object Storage** | Private S3 bucket `lab-reports`, `5 GB` limit | Direct browser/client presigned `PUT` keeps binary uploads off API memory (`serviceMs=90`, `capacity=64`). Worker downloads full object per job. |
| **Google Gemini (`gemini-3.5-flash-lite`)** | `15 RPM`, `500 RPD`, `250k TPM` (`packages/contracts/src/llm.ts`) | Modeled via `ratelimiter` (`rateLimitRps=0.25`, `burst=15`) in front of `gemini_api` (`serviceMs=2500`, `serviceCv=0.4`, `timeoutMs=30000`). Worker enforces quota via 3 SQL queries against `llm_requests` per job. |
| **Resend** | Transactional verification & reset email | Pre-remediation: called synchronously inside `POST /auth/register`'s open PostgreSQL transaction (`serviceMs=450` assumed mean HTTPS round-trip). |

*(Assumed values not fixed in code: Argon2id `180 ms` combined dual-hash duration on 1 shared vCPU, unindexed DB query `25 ms` vs. indexed `8 ms`, `pdf-parse` `350 ms`, Gemini `2500 ms` mean latency, Resend `450 ms`, Fly wake-up `1800 ms`.)*

---

## 2. Breakscale MCP Simulation Results

All runs executed for `30 s` discrete-event simulation time (`seed=1`) via the Breakscale MCP server (`breakscale-mcp`).

### 2.1 Production Baseline & Stress Sweeps

| Scenario | Workload Offered | Served / Failed | End-to-End Latency (`p50` / `p95` / `p99`) | Primary Bottleneck & Saturation Telemetry | Interactive Canvas |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Baseline** | `2` auth + `20` read + `0.2` upload RPS | `26.7/s` / **`0.0%`** | `34 ms` / `130 ms` / `180 ms` | Healthy: `neon_pg` `18.6%`, `fly_api_auth` `3.4%`, `fly_api_reads` `1.6%` | [Open in Breakscale](https://breakscale.tech/#d3.AVXQz24SURQGcO6dgWKdVkhKNWLb0xhxJshfMy5MmnSgUJuAuUVQd2YKd4aJw1xy75DgbnwDQuKeFQ_g0hWPMivXs-raFGmtq7P5nZzvfI9SsRghB8bEH0KXm5bl9EFtMdvxSh1qcSqGGoYYCfHLDjUH_8iZKYZXzOSDUoeOGfdFqem4VGh4hWMkkl_0xi677wmnwrG9POl183XmWQ4fafgYhzJ53nS_gUEu3sI6hGpwm3lVZwDT6iuo6m_aNc0rr_YDfHyNcCiHGO4WbiIJUBvTMadC3GorwAGqrHEkZ-_wJgHkYHPfW6AVDuS5dI2yUTJEGYNcwNguEsZcUEfm9KRS1g4XCC0SS5SdpcnjT4x_pfx_o2uHBK3wEsmLDMm9p8wDwoRvcyogD8SusYnXpxzUcrGqF6pQ72m_0Hd0OpOCpLG1yERydr1kTHwm-qZL78vPAfqY252lI_lojT74jJs2BdU1rwr8b_Ggn9e007kUj5KRpNVdNhkY7UsCLcf3XQotOppwUC3HpV_GnPWpEI5nawpZokSwE-Kjm4I2j6mk02g2uvV3J5XbMnOpMP9T3p6lQwzndOR4DlxOmG-CWtGhQ9pQAr1chg450xJzKUJ4kQnxwUba61F4XdQLlmuKYcF1fOpF6IcUyMZvKZaQFJSUFbwdV-J78f1E6kEaPXyi7Cm7Wynl6c6zPw) |
| **Auth Ramp (`10 RPS`)** | `10` auth + `20` read + `0.2` upload | `24.4/s` / `0.0%` | `141 ms` / `644 ms` / `713 ms` | `fly_api_auth` at `62.4%` busy (`p99 276 ms`) | [Open](https://breakscale.tech/#d3.AVXQv27TUBQG8NxrJw3FLYnUFERoeypEsBXyF5kBqVKdNCmVEnQbEmBDbnLtWDi-0b2OFDbzBlEldk99AEamPIonZk-dUUNaynSW39H5zvcok0gQsmfM_DH0uWlZzhDUDrMdr9KjFqdirOEQJUiEX_aoOfpnTkwxvmAmH1V6dMq4Lyptx6VCw0ucILH8YjB12X1POBWO7RXJoF9sMs9y-ETDhziSyfO2-w0McvYWVilUg9vMqzsjmNdfQV1_021oXnW5G-DDa4QjOcJwt3ATSYDamk85FeJWWwEOUG2FYzl_h9cJoADr-16IljiQL6VrlI_TEcoZ5Aymdpkw5oI6MedHtaq2HyIUpq5QfpEljz8x_pXy_42u7RO0xFdIDnOk8J4yDwgTvs2pgCIQu8Fm3pByUKvlul6qQ3Og_ULf0fFCCtLGRpiL5fxqyZj5TAxNl96XnwP0sbC9yMbywQp98Bk3bQqqa16U-N_iQT9taMeXUjJOx5LWdNlsZHTPCXQc33cpdOhkxkG1HJd-mXI2pEI4nq0p5Aqlgq0IH9wUtH5MJb1Wu9Vvvjuq3ZZZyETFn_LmIhthOKUTx3PgfMZ8E9SaDj3ShQro1Sr0yImWupRihMNchPfW0l6N0uuyXrJcU4xLruNTL0Y_pEA2fkuJlKSgtKzgzaSS3EnupjIPsujhE2VH2d7IKE-3nv0B) |
| **Auth Knee (`16 RPS`)** | `16` auth + `20` read + `0.2` upload | `41.1/s` / **`44 timeouts, 7 dropped`** | `88 ms` / `509 ms` / `528 ms` | **`fly_api_auth` `99.1%` busy**, `8` waiting (`neon_pg` only `31.1%` busy) | [Open](https://breakscale.tech/#d3.AVXQz24SURQGcO6dgWKdVkhKNWLb0xhxJshfMy5MmnSgUJuAuUVQd2YKd4aJw1xy75DgbnwDQuKeFQ_g0hWPMivXs-raFGmtq7P5nZzvfI9SsRghB8bEH0KXm5bl9EFtMdvxSh1qcSqGGo5wjIT4ZYeag3_mzBTDK2byQalDx4z7otR0XCo0vMIxEskvemOX3feEU-HYXp70uvk68yyHjzR8jEOZPG-638AgF29hnUI1uM28qjOAafUVVPU37ZrmlVf7AT6-RjiUQwx3CzeRBKiN6ZhTIW61FeAAVdY4krN3eJMAcrC57y3QCgfyXLpG2SgZooxBLmBsFwljLqgjc3pSKWuHC4QWiSXKztLk8SfGv1L-v9G1Q4JWeInkRYbk3lPmAWHCtzkVkAdi19jE61MOarlY1QtVqPe0X-g7Op1JQdLYWmQiObteMiY-E33Tpffl5wB9zO3O0pF8tEYffMZNm4LqmlcF_rd40M9r2ulcikfJSNLqLpsMjPYlgZbj-y6FFh1NOKiW49IvY876VAjHszWFLFEi2Anx0U1Bm8dU0mk0G936u5PKbZm5VJj_KW_P0iGGczpyPAcuJ8w3Qa3o0CFtKIFeLkOHnGmJuRQhvMiE-GAj7fUovC7qBcs1xbDgOj71IvRDCmTjtxRLSApKygrejivxvfh-IvUgjR4-UfaU3a2U8nTn2R8) |
| **Auth Overload (`25 RPS`)** | `25` auth + `20` read + `0.2` upload | `20.0/s` / **`60.9%` failed** | `33 ms` / `973 ms` / `989 ms` | **`fly_api_auth` `100%` busy**, `16` waiting, `384` timed out, `298` turned away | [Open](https://breakscale.tech/#d3.AVXQz24SURQGcO6dgWKdVkhKNWLb0xhxJshfMy5MmnSgUJuAuUVQd2YKd4aJw1xy75DgbnwDQuKeFQ_g0hWPMivXs-raFGmtq7P5nZzvfI9SsRghB8bEH0KXm5bl9EFtMdvxSh1qcSqGGp5JMRLilx1qDv6ZM1MMr5jJB6UOHTPui1LTcanQ8ArHSCS_6I1ddt8TToVje3nS6-brzLMcPtLwMQ5l8rzpfgODXLyFdQrV4Dbzqs4AptVXUNXftGuaV17tB_j4GuFQDjHcLdxEEqA2pmNOhbjVVoADVFnjSM7e4U0CyMHmvrdAKxzIc-laZaNkiDIGuYCxXSSMuaCOzOlJpawdLhBaJJYoO0uTx58Y_0r5_0bXDgla4SWSFxmSe0-ZB4QJ3-ZUQB6IXWMTr085qOViVS9Uod7TfqHv6HQmBUlja5GJ5Ox6yZj4TPRNl96XnwP0Mbc7S0fy0Rp98Bk3bQqqa14V-N_iQT-vaadzKR4lI0mru2wyMNqXBFqO77sUWnQ04aBajku_jDnrUyEcz9YUskSJYCfERzcFbR5TSafRbHTr704qt2XmUmH-p7w9S4cYzunI8Ry4nDDfBLWiQ4e0oQR6uQwdcqYl5lKE8CIT4oONtNej8LqoFyzXFMOC6_jUi9APKZCN31IsISkoKSt4O67E9-L7idSDNHr4RNlTdrdSytOdZ38A) |
| **Register Burst (`15 RPS`)** | `15` register + baseline | `20.0/s` / **`53.8%` failed** | `35 ms` / `211 ms` / `278 ms` | **`fly_api_register` `100%` busy (`p99 1.0 s`)**, `resend_api` `67.3%` busy (`p99 822 ms`), `387` timeouts | [Open](https://breakscale.tech/#d3.AVWSzW7TQBSFM2PHCcUtCTQFEdreggi2QpofFISQKtVJ01KpRVOTAjvkJhPHwvFEM44UduYNokrsvcoDsGSVR_GKtVddo4S0lNXdfHfm3HPO_QeJBCGbxsjvQ5tbvZ7TAe2E2Y5XNmmPU9HXMSRIhF-Y1Or-Qw4s0b9gFu-WTTpk3BflQ8elQscznCCx_Px86LLbPOFUOLZXJOftYpN5PYcPdLyDI5k8O3S_gUGO38JChGZwm3k1pwvj2kuo1V-fNnSvMtsI8M4VwpEcYbhZmEsSoLXGQ06FuKZ7AQ5QdQHHcv4GXiqAAiz_90I0w4F8KV2hfJyOUM4gxzC0dwljLmgDa7xXrehbIUKhMkX5STZCDz8x_pXy_6G6vkXQDE-RHOYiVHhPmQeECd_mVEARiN1gI69DOWiV3Vq9VIPmuf4LfUf7EylIG6kwFyj5xZIx8pnoWC69TX4O0MfC2iQbKNsL6IPPuGVT0FzrosT_Wg_1o4a-fykl43Qs6U2XjbrG6RmBE8f3XQondDDioPUcl34ZctahQjieratkipRgNZa25xYtL9OI2TpstZvv9qrXdhYyUfGnvDLJxhIc0YHjOXA2Yr4FWrUOJjmFMtQrFTDJga5cSjHCYS6WNpekvRilV7v1Us-1RL_kOj71YvRDCmTjt5QgQSprUtsRPuXXZcHxPLogVbmV85JYlmNcgyKYVFCvC44HBw1oj715S_IBnseJ43SgZJdAa2A57vwdL0Thm0A2piihSCpKyypeSarJ9eSGkrmTRXcfqevqWiqjPl59cg8yaubpHw) |
| **Read Ramp (`150 RPS`)** | `150` read + `2` auth | `148/s` / `0.0%` (`22` bulkhead drops) | `34 ms` / `65 ms` / `93 ms` | First cracks at `api_pg_pool (max=10)`: `22` refused; `neon_pg` `52.3%` busy (`p99 61 ms`) | [Open](https://breakscale.tech/#d3.AVXQz24SURQGcO6dgWKdVjClGrHtaYw4E-SvGRcmTTpQqE1oc4ug7swU7gwTh7nk3iHB3fgGhMQ9Kx7ApSseZVauZ9W1KdJaV2fzOznf-R6lYjFC9oyxP4AONy3L6YHaYrbjldrU4lQMNAwxEuJXbWr2_5ETUwyumMn7pTYdMe6LUtNxqdBw-DhGIvlld-Sy-55wKhzby5NuJ19nnuXwoYYPcSiTF033Gxjk7B2sQqgGt5lXdfowqb6Gqv72vKZ55eVugA-vEQ7lEMPdwk0kAWpjMuJUiFttBThAlRWO5OwdXieAHKzve3O0xIE8k65RNkqGKGOQMxjZRcKYC-rQnBxVytr-HKF5YoGy0zR58onxr5T_b3Rtn6AlXiB5niG5C8o8IEz4NqcC8kDsGht7PcpBLRereqEK9a72C31Hx1MpSBob80wkZ1dLxthnome69L78HKCPue1pOpIPVuiDz7hpU1Bd86rA_xYP-mlNO55J8SgZSVrdZeO-cX5JoOX4vkuhRYdjDqrluPTLiLMeFcLxbE0hC5QItkJ8cFPQ-jGVtBvNRqf-_qhyW2YuFeZ_ypvTdIjhlA4dz4HLMfNNUCs6tMk5lEAvl6FNTrTETIoQnmdCvLeW9moU3hT1guWaYlBwHZ96EfohBbLxW4olJAUlZQVvxpX4Tnw3kXqQRg-fKjvK9kZKebb1_A8) |
| **Read Ceiling (`300 RPS`)** | `300` read + `2` auth | `269/s` / **`14.5%` failed** | `172 ms` / `262 ms` / `329 ms` | **`api_pg_pool (max=10)` saturates** (`1,992` refused) while `neon_pg` is `62.5%` & Express `14.5%` | [Open](https://breakscale.tech/#d3.AVXQz24SURQGcO6dgWKdVkhKNWLb0xhxJshfMy5MmnSgUJuAuUVQd2YKd4aJw1xy75DgbnwDQuKeFQ_g0hWPMivXs-raFGmtq7P5nZzvfI9SsRghB8bEH0KXm5bl9EFtMdvxSh1qcSqGGoYYCfHLDjUH_8iZKYZXzOSDUoeOGfdFqem4VGhYj5FIftEbu-w-J5wKx_bypNfN15lnOXyk4WMcyuR50_0GBrl4C-sMqsFt5lWdAUyrr6Cqv2nXNK-82g_w8TXCoRxiuFu4SSRAbUzHnApxq60AB6iyxpGcvcObBJCDzX1vgVY4kOfSNcpGyRBlDHIBY7tIGHNBHZnTk0pZO1wgtEgsUXaWJo8_Mf6V8v-Nrh0StMJLJC8yJPeeMg8IE77NqYA8ELvGJl6fclDLxapeqEK9p_1C39HpTAqSxtYiE8nZ9ZIx8Znomy69Lz8H6GNud5aO5KM1-uAzbtoUVNe8KvC_vYN-XtNO51I8SkaSVnfZZGC0Lwm0HN93KbToaMJBtRyXfhlz1qdCOJ6tKWSJEsFOiI9uCto8ppJOo9no1t-dVG7LzKXC_E95e5YOMZzTkeM5cDlhvglqRYcOaUMJ9HIZOuRMS8ylCOFFJsQHG2mvR-F1US9YrimGBdfxqRehH1IgG7-lWEJSUFJW8HZcie_F9xOpB2n08Imyp-xupZSnO8_-AA) |
| **Read Overload (`500 RPS`)** | `500` read + `2` auth | `234/s` / **`54.3%` failed** | `235 ms` / `307 ms` / `348 ms` | **`api_pg_pool` caps throughput at ~234–269 RPS** (`7,747` refused) | [Open](https://breakscale.tech/#d3.AVXQz24SURQGcO6dgWKdVkhKNWLb0xhxJshfMy5MmnSgUJuAuUVQd2YKd4aJw1xy75DgbnwDQuKeFQ_g0hWPMivXs-raFGmtq7P5nZzvfI9SsRghB8bEH0KXm5bl9EFtMdvxSh1qcSqGGoYYCfHLDjUH_8iZKYZXzOSDUoeOGfdFqem4VGi4FyOR_KI3dtl9TjgVju3lSa-brzPPcvhIw8c4lMnzpvsNDHLxFtYZVIPbzKs6A5hWX0FVf9OuaV55tR_g42uEQznEcLdwk0iA2piOORXiVlsBDlBljSM5e4c3CSAHm_veAq1wIM-la5SNkiHKGOQCxnaRMOaCOjKnJ5WydrhAaJFYouwsTR5_Yvwr5f8bXTskaIWXSF5kSO49ZR4QJnybUwF5IHaNTbw-5aCWi1W9UIV6T_uFvqPTmRQkja1FJpKz6yVj4jPRN116X34O0Mfc7iwdyUdr9MFn3LQpqK55VeB_ewf9vKadzqV4lIwkre6yycBoXxJoOb7vUmjR0YSDajku_TLmrE-FcDxbU8gSJYKdEB_dFLR5TCWdRrPRrb87qdyWmUuF-Z_y9iwdYjinI8dz4HLCfBPUig4d0oYS6OUydMiZlphLEcKLTIgPNtJej8Lrol6wXFMMC67jUy9CP6RANn5LsYSkoKSs4O24Et-L7ydSD9Lo4RNlT9ndSilPd579AQ) |
| **Upload Burst (`2 RPS` = 120/min)** | `2` upload + baseline | Sync API `0.0%` failed; **Worker `50.0%` rate-limited** | Sync `p99 261 ms`; Worker `p99 5.3 s` | `fly_worker (PREFETCH=1)` `89.4%` busy; `gemini_quota (15 RPM)` rejects `50%` after burst bucket empties | [Open](https://breakscale.tech/#d3.AVXQz24SURQGcO6dgWKdVkhKNWLbYxpxJshfMy5MmnSgUJuAuUVQd2YKd4aJw1xy75DgbnwDQuKeFQ_g0hWPMivXs-raFGmtq7P5nZzvfI9SsRghB8bEH0KXm5bl9EFtMdvxSh1qcSqGGoYYCfHLDjUH_8iZKYZXzOSDUoeOGfdFqem4VGh4hWMkkl_0xi677wmnwrG9POl183XmWQ4faRhwKJPjpvsNDHLxFtYhVIPbzKs6A5hWX0FVf9OuaV55tR_g59cIh3KI4W7hJpIAtTEdcyrErbYCHKDKGkdy9g5vEkAONve9BVrhQJ5L1ygbJUOUMcgFjO0iYcwFdWROTypl7XCB0CKxRNlZmjz-xPhXyv83unZI0AovkbzIkNx7yjwgTPg2pwLyQOwam3h9ykEtF6t6oQr1nvYLfUenMylIGluLTCRn10vGxGeib7r0vvwcoI-53Vk6ko_W6IPPuGlTUF3zqsD_Fg_6eU07nUvxKBlJWt1lk4HRviTQcnzfpdCiowkH1XJc-mXMWZ8K4Xi2ppAlSgQ7IT66KWjzmEo6jWajW393UrktM5cK8z_l7Vk6xHBOR47nwOWE-SaoFR06pA0l0Mtl6JAzLTGXIoQXmRAfbKS9HoXXRb1guaYYFlzHp16EfkiBbPyWYglJQUlZwdtxJb4X30-kHqTRwyfKnrK7lVKe7jz7Aw) |
| **Upload Burst (`10 RPS` = 600/min)** | `10` upload + baseline | Sync API `0.0%` failed; **Worker `100%` rate-limited** | Sync `p99 224 ms` (`fly_api_uploads` `3.4%` busy) | `fly_worker` `100%` busy; `gemini_quota` `100%` failed; CloudAMQP backlog grows unbounded | [Open](https://breakscale.tech/#d3.AVXQP2_TQBgG8NzZSUNxSyI1BRHavqgi2Ar5i8yAVKlu2pRKLbqGBNiQm5ydE44vunOksJlvEFVi99QPwMiUj-KJ2VNn1JCWMr3L75Ge93mUS6UI2bImwRC6wnYc1gf9lLvMr3WoI6gcGhhSJMYvO9Qe_COHthxecFsMah065iKQtTbzqDTwHKdIor7ojT1-3xNBJXP9Mul1yy3uO0yMDBwhHKtkt-19A4ucvIVFC90SLvebbADT5itomm_ODgy_Pt8M8fPrGx9juAvcdJKgH03Hgkp5q50Qh6ixwIlavMPLClCCZQE_QnMcqpfKNSom2RgVLHICY7dKOPdAH9nTvUbd2I4QijJXqDjLk8efuPhKxf_NLYJmuMrpEYFUnpPuQ-Ey8AVVEIZiHvAJ36fCtDr1aZZaUKrZ_xC39H-TAmz1kpUSNTiImRNAi77tkfvy88h-lhan-UTdWeBPgRc2C4F3bMvKuLv8mAeHxj7l0o6ySaK0fL4ZGCdnRM4ZUHgUTilo4kA3WEe_TIWvE-lZL5raOQKZcK1GO_cDLR8TCedo_ZRt_Vur3E7ZikXl3-qq7N8jOGYjpjP4HzCAxv0hgkdcgY1MOt16JBDI3OpJAhHhRhvLaW7OJXXVbPieLYcVjwWUD9BP5RQtX4rqYyioayq4dW0lt5Ib2ZyD_Lo4RNtQ1tfyWlP1579AQ) |
| **Cold-Start Wakeup** | Baseline after `>5m` idle | `16` timeouts + `16` rate-limit drops during wake burst | Wake spike `2–5 s+` stacked (Fly `~1.8 s` + Neon `~2–3 s`) | Stacked `auto_stop_machines` + Neon `5m scale-to-zero` cold starts | [Open](https://breakscale.tech/#d3.AVXRy07bQBQG4MzYCSk1NJEIvaTAQVWprTTXyiwqIWHCpUiAhhCgu8okY8fC8VgztkR37htESN17Ux6gy67yKF517RXrijRQujqb72j-80-hmMkQsmSEwQC63LQspwfqAbMdr96hFqdioGHIkAS_61Cz_49sm2JwwUzer3eoz3gg6ruOS4WGxzhDUvntqe-yx55wKhzbq5DTbqXNPMvhQw2v4kQmb3bdr2CQ_Y8wCaEa3GZey-nDVes9tPT1wy3Na4wXI7x6i3CaTxA8LNxFEqDuXPmcCnGvrQhHqHmLcCKncvkBTxPAGkzf92I0xpF8Ld2icjSXoJJB9sG3a4QxF9ShebXRbGjLMUJx7gaVR0Xy_JzxS8r_N7q2TNAY3yA5LpG1I8o8IEwENqcCKkDsLRZ6PcpBbdRaerUF7VPtF_qGNkdSlDdm4lIqlydLRhgw0TNd-lh-jtDZ-vyomMorE3QSMG7aFFTXvKjyv8WDvrelbV5L2TSfSlrbZWHfODwmcOAEgUvhgA5DDqrluPSLz1mPCuF4tqaQG5SL5lJp5a6g6WEq6ezs7nTbnzaa92WuFZLKT3l2VEww7NGh4zlwHLLABLWpQ4ccQh30RgM6ZFvLXUspwnEpwUtTaU9G9UNNr1quKQZV1wmol6LvUiQbv6WXiZzgpckHhQGrngTMh3PzkoY-qEPH22hotR_4LMIxyuQkBS0_y8sKns0q2YXsYq7wpIievlAWlPmZgvJq7vUf) |

### 2.2 Breakscale What-If Remediation Verification

| What-If Change | Workload | Before (Current) | After (Simulated) | Interactive Canvas |
| :--- | :--- | :--- | :--- | :--- |
| **SHA-256 for opaque refresh tokens** (`1×` Argon2id `90 ms` instead of `2×` `180 ms` on login) | `25 RPS` auth + `20 RPS` reads | `60.9%` failed, `p99 989 ms`, auth `100%` busy | **`0.0%` failed**, `p99 325 ms`, auth `60.6%` busy | [Open](https://breakscale.tech/#d3.AWNnY2AICOB1LC3JUAgpSkxLy0xmmsDMEPCAiTcoNTEFLnaAiekBSwCfW06lgmOAp5UCSEOewQLuBibFb4xMD1geMPHD5UAai9MamBoYDb8xSn_geMAo7hjgqVCQrheQn5-joFGSX5KYY2tooCm3gJFxAdsyRpYG3gApv9T8PIWA_OKS9KLUYgUNAz0jU10jBedQzV2MjYwOE5gbOBzZG3gfMPGDFTqWluQXJyfmpEY0MIapMbAwcTCyMXOwcLFxMwIA) |
| **Add missing SQL indexes** (`25 ms → 8 ms` DB mean, keeping `1×` API `pg.Pool=10`) | `500 RPS` reads | `234/s` served, `54.3%` failed | **`387/s` served (+65%)**, `21.4%` failed | [Open](https://breakscale.tech/#d3.AT2LzQoBURSA5xy3MdGwVJSOjVjQUDZKuSllo5OQ7cQManJlroXd9Saz8hCe5j6ClbVY2H4_eddxmH151QdaXsI4Pm6RHLboL6Jw90crtIJL0-RGkmdD-uanICsabLwBrbBY_rvvl8YGDfTeUHt5FiqSZ3Ted1mphFpa6TAZ9YJ2PQPI3AcI43N1HqkTsUr1_hKl1Aq6_UGnT5NV-wl3GBswnswb32L5F8qrVuk2TKKNgXXTEeiBm_NEwS3CBw) |
| **2× Fly API (`pg.Pool=20` total) + indexed SQL** under mixed write+read peak | `25 RPS` auth + `500 RPS` reads | Auth + Read collapse | Auth `30.0%` busy (`0%` auth errors); DB write-lock (`lockMs=15`) shifts bottleneck to Neon primary (`326/s` served) | [Open](https://breakscale.tech/#d3.AWNnY2AICOB1LC3JUAgpSkxLy0xmmsDMEPCAiTcoNTEFLhbK9IAlgM8tp1LBMcDTSgGkvs5gAXcDk4LiN0amBywPmPjhkiCNxWUNTA2MCobfGKU_cDxgFHcM8FQoSNcLyM_PUdAoyS9JzLE1MtCUO8DEuIBtGSNLA2-AlF9qfp5CQH5xSXpRarGChoGekamukYJzqOYuxkZGhwbGBg5H9gbeB0z8YIWOpSX5xcmJOakRDYxhagwsTByMbMwcLFxs3IwA) |

---

## 3. Scaling Thresholds & Failure Modes

| Subsystem | Hard Scaling Threshold | Failure Mode When Crossed |
| :--- | :--- | :--- |
| **API Auth (`POST /auth/login`, `/refresh`)** | **~3–4 concurrent Argon2id calls** (RAM); **~10–15 RPS** sustained pre-remediation (now rate-limited & single-Argon2id) | Heavy native `64 MiB` Argon2id buffers on `256 MB` RAM + `256 MB` swap trigger swap thrashing or OOM kills (`SIGKILL`) without rate limiting. |
| **API Registration (`POST /auth/register`)** | **~8–10 concurrent registrations** (`pg.Pool max=10`) | Fixed in #37 by moving hashing & Resend HTTPS dispatch outside `BEGIN...COMMIT`. |
| **API Read Endpoints (`/dashboard`, `/reports`, `/files`)** | **~150 RPS** (first bulkhead drops); **~269 RPS** pre-index ceiling (`pg.Pool max=10`) | `api_pg_pool` queues and rejects requests before Neon finishes scaling to `2 CU`. Indexes added via migration. |
| **Async Extraction (`apps/worker` + Gemini)** | **15 PDFs/min** (`0.25/s`, RPM), **500 PDFs/day** (RPD), **250k tokens/min** (TPM) | Bursts `>15 PDFs/min` trigger `RateLimitError("rpm")`, resetting jobs to `QUEUED` for recovery sweeps. |
| **Worker Memory & PDF Size** | **~15–25 MB** practical safe PDF ceiling on `256 MB` RAM VM (`MAX_FILE_SIZE_BYTES = 15 MB`) | Large PDFs + `pdf-parse` allocation on `256 MB` RAM + `512 MB` swap spill into swap or OOM-kill (`SIGKILL`). |
| **CloudAMQP Little Lemur** | **20 connections**, **10,000 queued messages**, **1M msgs/month** | Horizontal scaling beyond ~8–9 total API+Worker replicas hits the 20-connection cap. |
| **Neon Object Storage (`lab-reports`)** | **5 GB total bucket capacity** | Holds ~5,000 typical `1 MB` PDFs or ~2,500 `2 MB` PDFs before new uploads fail. |
| **Cold Start (Fly + Neon)** | Idle `>5 minutes` | Fly `min_machines_running = 0` (`~1.5–2 s`) + Neon `5m scale-to-zero` (`~0.5–3 s`) stack into `2–5 s+` first-request latency. |

---

## 4. Remaining Scaling Roadmap

Items still open when traffic justifies upgrading:

1. **Worker RPM backoff & publisher `assertQueue` caching:** Pause consumption during Gemini RPM cooldowns instead of draining via nack/recovery waves, and cache `assertQueue` per AMQP channel.
2. **Compute & quota upgrades:** Bump Fly API to `512 MB` RAM with `min_machines_running = 1` when cold starts become user-visible, and upgrade Gemini AI Studio from free tier (`15 RPM / 500 RPD`) to paid tier before scaling worker replicas or `PREFETCH_COUNT`.

---

## 5. Local Grafana k6 Suite & Empirical Benchmarks

### 5.1 Running Locally (Quota-Safe)

See [`tests/load-tests/README.md`](../../tests/load-tests/README.md) for CLI commands (`bun run loadtest`, `loadtest:auth`, `loadtest:reads`, `loadtest:uploads`, `--fly-limits`, `--llm=local`, `--mail=smtp`). Defaults use `LLM_PROVIDER=mock` and `MAIL_PROVIDER=mock` (or local `axllent/mailpit` SMTP) so production Gemini, Resend, and Ethereal quotas are never touched.

### 5.2 Empirical Pre-Remediation Local Benchmarks (Issue #34)

Executed against local Docker Compose `postgres:17-alpine`, `rabbitmq:3-management-alpine`, and `minio/minio`:

| Scenario & Mode | Requests / Throughput | Error Rate | Latency (`p50` / `p95` / `max`) | Resource & Backpressure Telemetry |
| :--- | :--- | :--- | :--- | :--- |
| **Auth — Native Bun** (`MAIL_PROVIDER=mock`) | `545` reqs (`7.14 req/s`) | **`0.00%`** | `605 ms` / `1,179 ms` / `1,910 ms` | API `peakRSS=684.9 MB` (JS heap `52.4 MB` → `~630 MB` off-heap Argon2id), `peakCPU=738.5%`, PG `peakActiveConns=5` |
| **Auth — Fly-Capped Docker (`--fly-limits`)** (`256 MB` RAM + `256 MB` swap, `1` vCPU) | `148` reqs (**`1.92 req/s`**) | **`0.00%`** | **`2,600 ms` / `5,612 ms` / `7,766 ms`** | API `peakRSS=255.9 MB / 256 MB`, `peakCPU=106.1%`, `OOMKilled=false`, `18` emails to Mailpit |
| **Read-Heavy — Native Bun** (`10→200 req/s`) | `5,100` reqs (`96.2 req/s` avg, `200 req/s` peak) | **`0.00%`** | **`2.25 ms` / `4.12 ms` / `24.45 ms`** | API `peakRSS=288.1 MB`, `peakCPU=66.1%`, PG `peakActiveConns=2` |
| **Upload + Confirm Burst — Native Bun** (`3/s × 12s`, mock LLM) | `37` PDFs (`111` HTTP reqs) | **`0.00%`** | Sync `8.72 ms` / `12.15 ms` / `23.40 ms` | Worker `peakRSS=220.5 MB`, `peakQueueReady=12`, `peakUnacked=1`; drained `37/37` in `7.53 s` |

### 5.3 Post-Remediation Auth Benchmark Delta (Issue #37)

Same Fly-capped Docker benchmark (`bun tests/load-tests/run.ts --scenario=auth --fly-limits`) after SHA-256 opaque tokens and moving hashing/mail outside PostgreSQL transactions:

| Metric (`--fly-limits` Auth Suite) | Before (#34 Baseline) | After (#37) | Delta |
| :--- | :--- | :--- | :--- |
| **Requests / Throughput** | `148` reqs (`1.92 req/s`) | **`1,593` reqs (`20.75 req/s`)** | **`+976%` (`10.8×` throughput)** |
| **Error Rate (`http_req_failed`)** | `0.00%` | **`0.00%`** (`1,810/1,810` checks) | Unchanged |
| **Overall Latency (`p50` / `p95` / `max`)** | `2,600 ms` / `5,612 ms` / `7,766 ms` | **`6.4 ms` / `1,359.5 ms` / `5,161.8 ms`** | **`-99.8%` p50 / `-75.8%` p95** |
| **`POST /auth/refresh` `p95` (`p50`)** | `4,763 ms` | **`10.3 ms`** (`p50 = 6.2 ms`) | **`-99.8%` (`465×` faster)** |
| **`POST /auth/login` `p95` (`p50`)** | `5,805 ms` | **`3,248.2 ms`** (`p50 = 745.7 ms`) | **`-44.0%` (`1.79×` faster)** |
| **`POST /auth/register` `p95` (12s burst)** | `3,648 ms` (`18` emails) | **`2,248.2 ms`** (`29` emails) | **`-38.4%` p95 / `+61%` signups** |
| **API `peakRSS` / `peakCPU` / `OOMKilled`** | `255.9 MB` / `106.1%` / `false` | `255.9 MB` / `105.2%` / `false` | Bounded (`0` OOM kills) |
