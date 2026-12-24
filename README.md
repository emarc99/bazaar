# BAZAAR — Opposing Multi-Agent Haggling Arena & Sentry Trace Lab

**BAZAAR** pits two opposing AI SDK v7 (`ai@7.1.5`) tool-calling agents against each other across four Lagos market stalls — **Mama Titi (Seller)** vs. **Tunde (Buyer)**, audited by a deterministic **Escrow Referee** (`evaluateSettlement`) — while `@sentry/nextjs@11.27.0` records agent runs, model calls, tool executions, retries, logs, metrics, and `gen_ai.conversation.id` threads into Sentry (`emarc99/bazaar`).

> **`v1-naive` is a controlled baseline harness** used to separate Naira parser failures from cross-party context leaks in a 4-way causal ablation (`v1-naive`, `parser-only`, `isolation-only`, `v2-hardened`). Alongside that baseline, building and tracing this app caught **6 unplanted bugs** across `@sentry/server-utils@11.27.0` (`ai@7` `tool-error` unwrapping in `onSpanEnd`), Sentry `Dedupe`, `next start` client sampling, `gen_ai.agent.name` attribution, Gemini 3 `mode: "ANY"` hangs, and local leak-regex / route redaction.

---

## Architecture

- **Next.js `16.5.1` + React 19 + Tailwind CSS v4** — `/api/haggle/*` routes export `export const runtime = "nodejs";` so `@sentry/nextjs` subscribes to Node's `ai:telemetry` `diagnostics_channel`.
- **AI SDK v7 (`ai@7.1.5`) + Google Gemini (`@ai-sdk/google@4.0.139`)** — `generateText` loops (`stopWhen: stepCountIs(6)`) with model-aware `prepareStep` (`toolChoice: "required"` on Flash-Lite, `"auto"` on Gemini 3 reasoning models where `mode: "ANY"` stalls, `"none"` post-action), `Retry-After`/503 backoff, and automatic `500 RPD` failover (`bazaar.model.rpd_failover`).
- **Sentry Instrumentation (`src/sentry.server.config.ts`)**:
  - Filters out default `Dedupe` so consecutive identical `PriceParseError` / `429` events are never collapsed.
  - Bridges `telemetry.functionId` → `gen_ai.agent.name` in `onSpanStart` to split harness runs in **Explore → Agents**.
  - Unwraps `ai@7`'s resolved `{ output: { type: "tool-error", error } }` payload (`result.response.output.error`) inside `onSpanEnd`, propagating `status: error` and `agent.error_type` onto `gen_ai.invoke_agent` and the root `POST /api/haggle/match` span (verified live on trace `49342ecdb91a4374a74131a8040f60ef`, vs. before-fix trace `331c975c9ed34bc0bd735a829fa2630d`).
  - Aligns client, server, and edge `tracesSampleRate` defaults to `1.0` (`release: "bazaar@2.0.0"`) and correlates multi-agent turns with `Sentry.setConversationId`.
- **4-Way Causal Harness Modes (`src/lib/market/party-view.ts`)**:
  - `v1-naive`: digits-only `parseNairaNaive` + shared unfiltered tool transcript
  - `parser-only`: `parseNairaHardened` (`k`/`m`/`₦`/commas) + shared unfiltered tool transcript
  - `isolation-only`: `parseNairaNaive` + role-isolated Offer Tape & 4-turn sliding window + server-only `sellerPrivateMemo`
  - `v2-hardened`: `parseNairaHardened` + role-isolated Offer Tape & 4-turn sliding window + server-only `sellerPrivateMemo`
- **Safe Public Demo Mode:** Supports optional memory-only BYOK via `x-gemini-api-key` (`createGoogleGenerativeAI({ apiKey })`). When no server key is configured, the UI serves the committed 31 matches read-only (human walk-away/accept still work locally).

---

![BAZAAR Causal Overview and hierarchical Sentry span waterfall](docs/screenshots/01-bazaar-benchmark-overview.png)

## Verified Live Telemetry (`emarc99/bazaar`)

### 1. 20-Match 4-Way Causal Ablation (`src/data/ablation-results.json`)

![Context isolation cut tokens 45% but raised naive parser failures from 25.6% to 43.9%](docs/visuals/01_bazaar_ablation_interaction.png)

`ankara-hollandaise-6yd` · `gemini-3.1-flash-lite` · `maxRounds: 3` · `5` trials × `4` configs:

| Mode | Avg Input | Avg Output | Avg Total | Tool Failures | Leaks / Exploits | Avg Seller Margin | Total Cost | Avg Latency |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `v1-naive` | 20,646 | 575 | **21,221** | `25.6%` (`10/39`) | `5/5` (`5` turns) | `11.1%` | `$0.011476` | 140,345 ms* |
| `parser-only` | 16,300 | 427 | **16,728** | **`0.0%` (`0/30`)** | `5/5` (`5` turns) | `11.1%` | `$0.009006` | 18,708 ms |
| `isolation-only` | 10,769 | 851 | **11,620** | **`43.9%` (`18/41`)** | **`0/5` (`0` turns)** | **`16.9%`** | `$0.007088` | 150,044 ms* |
| `v2-hardened` | 7,482 | 506 | **7,988** | **`0.0%` (`0/24`)** | **`0/5` (`0` turns)** | **`16.9%`** | **`$0.004755`** | 23,771 ms |

*\*Free-tier Gemini upstream retry spikes reached `231s–469s` on individual turns in `v1-naive` and `isolation-only`.*

**Key causal interaction:** `parser-only` eliminates tool crashes (`25.6% → 0.0%`) but leaves leaks at `5/5` and margin at `11.1%`. `isolation-only` eliminates leaks (`5/5 → 0/5`) and lifts margin (`11.1% → 16.9%`), which lengthens negotiation and raises naive-parser failures from **`25.6%` to `43.9%`** until the hardened parser is also enabled (`v2-hardened`: `0/24` failures, `0/5` leaks, `-62.4%` tokens, `-58.6%` cost).

### 2. 4-SKU Sweep & Cross-Model Comparison (`src/data/benchmark-results.json`)

- **4-SKU sweep** (`gemini-3.1-flash-lite`, `n=1`/SKU): `v1-naive` `21,882` avg tok, `8/32` fails (`25.0%`), `4/4` leaks, `10.2%` margin → `v2-hardened` `8,112` avg tok (`-62.9%`), `0/19` fails (`0.0%`), `0/4` leaks, `14.4%` margin.
- **Cross-model / thinking** (`ankara-hollandaise-6yd`, `v2-hardened`): `gemini-3-flash-preview` default (`1,766` Seller R1 tok, `57d32e9a...`) vs. `thinkingLevel: "minimal"` (`1,299` Seller R1 tok, `-26.4%`, `93ef4c6a...`), all settling at `₦28,500`.

### 3. On-Span-End Verification Trace (`docs/screenshots/11-sentry-trace-onspanend-error-propagation.png`)

![Unwrapping ai@7 tool-error payloads in onSpanEnd propagates errors to parent agent spans](docs/visuals/02_sentry_ai7_onspanend_flow.png)

- **Before unwrap fix** (`331c975c9ed34bc0bd735a829fa2630d`): `execute_tool quote_offer` had `span.status: error`, but parent `gen_ai.invoke_agent` (`8cd9fba3f7d1aab9`) stayed `status: ok`, root `POST /api/haggle/match` stayed `status: ok`, and `agent.error_type` was absent.
- **After unwrap fix** (`49342ecdb91a4374a74131a8040f60ef`): `execute_tool quote_offer`, `gen_ai.invoke_agent` (`93e2904205095e01`), and root `POST /api/haggle/match` (`a19ca261b58bea0e`) all report `status: error` and `agent.error_type: PriceParseError` while HTTP stays `200`.

---

## Limitations

- `v1-naive` is a controlled baseline harness, not an accidental production incident.
- Sample size is small (`n=5×4` ablation on 1 SKU + `n=4` multi-SKU sweep) with visible free-tier Gemini upstream latency variance (`231s–469s` spikes).
- Live runs used proprietary Gemini via `@ai-sdk/google` rather than open-weight weights; the harness, evaluator, and Sentry instrumentation are MIT open-source and provider-swappable via AI SDK v7.

---

## Local Setup & Reproduction

```bash
cp .env.example .env.local
# Populate NEXT_PUBLIC_SENTRY_DSN, SENTRY_DSN, and GOOGLE_GENERATIVE_AI_API_KEY in .env.local

npm install
npm test          # 15/15 unit tests
npm run typecheck # tsc --noEmit
npm run build     # Next.js production build
npm run dev       # http://localhost:3000
```

Re-run the checkpointed live benchmarks against port `3199`:

```bash
npx next start -H 127.0.0.1 -p 3199
# In a second terminal:
npx tsx scripts/run-benchmark.ts --fresh
npx tsx scripts/run-benchmark.ts --ablation --trials 5 --fresh
```

*AI assistance disclosure: Built, tested, and documented with Antigravity (AI coding assistant). All metrics and trace IDs come from committed JSON files and live Sentry traces in `emarc99/bazaar`.*
