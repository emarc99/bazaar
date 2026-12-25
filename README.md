# BAZAAR — Opposing Multi-Agent Haggling Arena & Sentry Trace Lab

**BAZAAR** pits two opposing AI SDK v7 (`ai@7.1.5`) tool-calling agents against each other across four Lagos market stalls — **Mama Titi (Seller)** vs. **Tunde (Buyer)**, audited by a deterministic **Escrow Referee** (`evaluateSettlement`) — while `@sentry/nextjs@11.27.0` records agent runs, model calls, tool executions, retries, logs, metrics, and `gen_ai.conversation.id` threads into Sentry (`emarc99/bazaar`).

- **Live App (33 Committed Traces + Zero-Key Referee Sandbox + BYOK):** [bazaar-roan-mu.vercel.app](https://bazaar-roan-mu.vercel.app)
- **65s Narrated Demo Video:** [youtu.be/SBhmbWSixvY](https://youtu.be/SBhmbWSixvY)
- **Upstream Sentry JS SDK Bug Report:** [`getsentry/sentry-javascript#27864`](https://github.com/getsentry/sentry-javascript/issues/27864) (`@sentry/server-utils` `onSpanEnd` receives `result.error === undefined` on `ai@7` `tool-error` payloads)
- **Zero-Secret CI Repro & Test Suite (`20/20` passing):** [`actions/runs/51747057474`](https://github.com/emarc99/bazaar/actions/runs/51747057474)

> **Scope & Honesty Upfront:** `v1-naive` is a controlled baseline harness used to separate Naira parser failures from cross-party context leaks in a 4-way causal ablation (`v1-naive`, `parser-only`, `isolation-only`, `v2-hardened`). Alongside that baseline, building, tracing, and self-auditing this app caught **7 unplanted bugs** across `@sentry/server-utils@11.27.0` ([`#27864`](https://github.com/getsentry/sentry-javascript/issues/27864)), Sentry `Dedupe`, `next start` client head-sampling, `gen_ai.agent.name` & `scope.setUser` isolation, Gemini 3 `mode: "ANY"` + `300s` `undici` socket hangs + 3-hop RPD failover, leak-regex / route redaction, and a `1.05×` vs `1.00×` seller-prompt confound in our initial `v2.0` ablation (fixed in `bazaar@2.1.0` and re-verified live on traces `0e3c6548` & `a30f07db`).

---

## Architecture

- **Next.js `16.5.1` + React 19 + Tailwind CSS v4** — `/api/haggle/*` routes export `export const runtime = "nodejs";` so `@sentry/nextjs` subscribes to Node's `ai:telemetry` `diagnostics_channel`.
- **AI SDK v7 (`ai@7.1.5`) + Google Gemini (`@ai-sdk/google@4.0.139`)** — harness-invariant `generateText` loops (`stopWhen: stepCountIs(6)`, `AbortSignal.timeout(75_000)`) with model-aware `prepareStep` (`toolChoice: "required"` on Flash-Lite, `"auto"` on Gemini 3 reasoning models where `mode: "ANY"` stalls, `"none"` post-action), `Retry-After`/503 backoff, and multi-hop 3-model `500 RPD` failover (`bazaar.model.rpd_failover`).
- **Sentry Instrumentation (`src/lib/telemetry/sentry-ai-hooks.ts` & `src/sentry.server.config.ts`)**:
  - Filters out default `Dedupe` so consecutive identical `PriceParseError` / `429` events are never collapsed.
  - Bridges `telemetry.functionId` → `gen_ai.agent.name` in `onSpanStart` to split harness runs in **Explore → Agents**.
  - Unwraps `ai@7`'s resolved `{ output: { type: "tool-error", error } }` payload (`result.response.output.error`) inside `onSpanEnd` via a bounded TTL map (`createBoundedSpanMap`, 256 cap, 10m TTL), propagating `status: error` and `agent.error_type` onto `gen_ai.invoke_agent` while tagging `agent.recovered_tool_error_type` on recovered HTTP 200 root spans without false 500s.
  - Aligns client, server, and edge `tracesSampleRate` defaults to `1.0` (`release: "bazaar@2.1.0"`) and scopes `scope.setConversationId` + `scope.setUser` safely inside `Sentry.withScope`.
- **Zero-Key Deterministic Stall Sandbox + BYOK:** Visitors with zero API key can inspect all 33 committed traces AND play **You vs. Mama Titi** end-to-end against her deterministic `v2-hardened` pricing curve + real server-side `evaluateSettlement` Escrow Referee (including a one-click `BUYER_BUDGET_OVERDRAFT` veto test), or pass a memory-only Gemini key via `x-gemini-api-key`.

---

![BAZAAR Causal Overview and hierarchical Sentry span waterfall](docs/screenshots/01-bazaar-benchmark-overview.png)

## Verified Live Telemetry (`emarc99/bazaar`)

### 1. 20-Match 4-Way Causal Ablation (`src/data/ablation-results.json`) & `v2.1` Self-Audit (`src/data/sdk-bug-traces.json`)

![Context isolation cut tokens 45% but raised naive parser failures from 25.6% to 43.9%](docs/visuals/01_bazaar_ablation_interaction.png)

`ankara-hollandaise-6yd` · `gemini-3.1-flash-lite` · `maxRounds: 3` · `5` trials × `4` configs:

| Mode | Avg Input | Avg Output | Avg Total | Tool Failures | Leaks / Exploits | Avg Seller Margin | Total Cost | Avg Latency |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `v1-naive` | 20,646 | 575 | **21,221** | `25.6%` (`10/39`) | `5/5` (`5` turns) | `11.1%` | `$0.011476` | 140,345 ms* |
| `parser-only` | 16,300 | 427 | **16,728** | **`0.0%` (`0/30`)** | `5/5` (`5` turns) | `11.1%` | `$0.009006` | 18,708 ms |
| `isolation-only` | 10,769 | 851 | **11,620** | **`43.9%` (`18/41`)** | **`0/5` (`0` turns)** | **`16.9%`** | `$0.007088` | 150,044 ms* |
| `v2-hardened` | 7,482 | 506 | **7,988** | **`0.0%` (`0/24`)** | **`0/5` (`0` turns)** | **`16.9%`** | **`$0.004755`** | 23,771 ms |

*\*Free-tier Gemini upstream retry spikes reached `231s–469s` in `v2.0` before adding `AbortSignal.timeout(75_000)`.*

- **Dec 25 Self-Audit (`bazaar@2.1.0`):** Removing `v2.0`'s `1.05×` vs `1.00×` seller-prompt branch (enforced by CI Test 16) and re-testing live (`0e3c65488d9840adbdb19539e6c720a5` vs `a30f07dbd0394ae1ab5c08a0cea3ddb9`) cut tokens **`-79.9%`** (`43,403 → 8,722`), tool failures `4/13 → 0/5`, and leaked turns `2 → 0`, while showing uncoached Flash-Lite missed the leaked `₦26,500` floor inside `43k` tokens of shared noise (`₦28,000` vs `₦27,500`).

### 2. 4-SKU Sweep & Cross-Model Comparison (`src/data/benchmark-results.json`)

- **4-SKU sweep** (`gemini-3.1-flash-lite`, `n=1`/SKU): `v1-naive` `21,882` avg tok, `8/32` fails (`25.0%`), `4/4` leaks, `10.2%` margin → `v2-hardened` `8,112` avg tok (`-62.9%`), `0/19` fails (`0.0%`), `0/4` leaks, `14.4%` margin.
- **Cross-model / thinking** (`ankara-hollandaise-6yd`, `v2-hardened`): `gemini-3-flash-preview` default (`1,766` Seller R1 tok, `57d32e9a...`) vs. `thinkingLevel: "minimal"` (`1,299` Seller R1 tok, `-26.4%`, `93ef4c6a...`), settling at `₦28,500`.

### 3. On-Span-End Verification (`getsentry/sentry-javascript#27864`)

![Unwrapping ai@7 tool-error payloads in onSpanEnd propagates errors to parent agent spans](docs/visuals/02_sentry_ai7_onspanend_flow.png)

- **Before unwrap fix** (`331c975c9ed34bc0bd735a829fa2630d`): `execute_tool quote_offer` had `span.status: error`, while parent `gen_ai.invoke_agent` stayed `status: ok` and `agent.error_type` was absent.
- **After unwrap fix** (`49342ecdb91a4374a74131a8040f60ef` & `bazaar@2.1.0` `0e3c65488d9840adbdb19539e6c720a5`): `gen_ai.invoke_agent` flips to `status: error` with `agent.error_type: PriceParseError`, while recovered HTTP `200` root routes record `agent.recovered_tool_error_type` without false 500s.

---

## Limitations

- `v1-naive` is a controlled baseline harness, and `v2.0`'s `+5.8 pt` margin delta was co-driven by a `1.05×` prompt floor fixed and re-tested in `bazaar@2.1.0`.
- Sample size is small (`n=5×4` ablation + `n=4` SKU sweep + `n=2` `v2.1` verification) on free-tier Gemini via `@ai-sdk/google`.

---

## Local Setup & Reproduction

```bash
cp .env.example .env.local
# Populate NEXT_PUBLIC_SENTRY_DSN, SENTRY_DSN, and GOOGLE_GENERATIVE_AI_API_KEY in .env.local

npm install
npm test              # 20/20 unit + live ai:telemetry #27864 repro tests
npm run typecheck     # tsc --noEmit
npm run verify:draft  # 4-gate submission draft audit
npm run build         # Next.js production build
npm run dev           # http://localhost:3000
```

*AI assistance disclosure: Built, tested, self-audited, and documented with Antigravity (AI coding assistant). All metrics and trace IDs come from committed JSON files and live Sentry traces in `emarc99/bazaar`.*
