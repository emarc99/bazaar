# BAZAAR — Opposing Multi-Agent Haggling Arena & Sentry Trace Lab

**BAZAAR** pits two opposing AI SDK v7 (`ai@7.1.5`) tool-calling agents against each other across four Lagos market stalls — **Mama Titi (Seller)** vs. **Tunde (Buyer)**, audited by a deterministic **Escrow Referee** (`evaluateSettlement`) — while `@sentry/nextjs@11.27.0` records agent runs, model calls, tool executions, retries, logs, metrics, and `gen_ai.conversation.id` threads into Sentry (`emarc99/bazaar`).

- **Live App (33 Committed Traces + Zero-Key Referee Sandbox + BYOK):** [bazaar-roan-mu.vercel.app](https://bazaar-roan-mu.vercel.app)
- **65s Narrated Demo Video:** [youtu.be/SBhmbWSixvY](https://youtu.be/SBhmbWSixvY)
- **Upstream Sentry JS SDK Bug Report:** [`getsentry/sentry-javascript#27864`](https://github.com/getsentry/sentry-javascript/issues/27864) (`@sentry/server-utils` `onSpanEnd` receives `result.error === undefined` on `ai@7` `tool-error` payloads)
- **Zero-Secret CI Repro & Test Suite (`20/20` passing):** [`actions/runs/51747057474`](https://github.com/emarc99/bazaar/actions/runs/51747057474)

> **Scope & Honesty Upfront:** `v1-naive` is a controlled baseline harness used to separate Naira parser failures from cross-party context leaks in a 4-way causal ablation (`v1-naive`, `parser-only`, `isolation-only`, `v2-hardened`). Alongside that baseline, building, tracing, and self-auditing this app caught **7 unplanted bugs** across `@sentry/server-utils@11.27.0` ([`#27864`](https://github.com/getsentry/sentry-javascript/issues/27864)), Sentry `Dedupe`, `next start` client head-sampling, `gen_ai.agent.name` & `scope.setUser` isolation, Gemini 3 `mode: "ANY"` + `300s` `undici` socket hangs + 3-hop RPD failover, leak-regex / route redaction, and a `1.05×` vs `1.00×` seller-prompt confound in our initial `v2.0` ablation (fixed in `bazaar@2.1.0` and re-verified live on traces `0e3c6548` & `a30f07db`).

---

## How it works

```mermaid
flowchart TD
    U["Browser UI / Benchmark CLI"] -->|"POST /api/haggle/match or /step"| R

    subgraph Engine["Node.js Haggle Engine (src/lib/agents/haggle-engine.ts)"]
        R["Route Handler · nodejs runtime"] --> PV{"Harness Switch (party-view.ts)"}
        PV -->|"v1-naive / parser-only"| SH["Shared Transcript + Full Catalog"]
        PV -->|"isolation-only / v2-hardened"| OT["Role-Isolated Offer Tape (4-turn window)"]
        SH --> S["Mama Titi · Seller (ai@7 generateText)"]
        OT --> S
        S -->|"check_stall_ledger · quote_offer · accept_buyer_bid"| P{"Currency Parser (currency.ts)"}
        P -->|"quoted / PriceParseError"| B["Tunde · Buyer or Zero-Key Human Sandbox"]
        B -->|"check_street_survey · counter_bid · accept_seller_quote"| P
    end

    S -.->|"node:diagnostics_channel (ai:telemetry)"| DC["Sentry vercelAIIntegration (sentry-ai-hooks.ts)"]
    B -.->|"node:diagnostics_channel (ai:telemetry)"| DC
    DC -->|"extractSpanError + bounded TTL map"| ST["Sentry SaaS (emarc99/bazaar)"]

    B -->|"settled price or walk-away"| ER["Escrow Referee (referee.ts)"]
    ER -->|"DEAL_CLOSED or INVALID_SETTLEMENT"| OUT["Redacted Match Receipt + Trace ID"]
```

**Agent vs. Agent match (`/api/haggle/match`).** Every route forces `export const runtime = "nodejs"` so AI SDK v7 (`ai@7.1.5`) publishes lifecycle events over Node's `diagnostics_channel`. For each round up to `maxRounds`:

1. Opens an isolated `Sentry.withScope` turn context (`scope.setConversationId`, `scope.setUser`, `bazaar.harness`, `bazaar.sku`, `bazaar.role`).
2. Builds the active party's prompt view in `buildPromptHistory` (`party-view.ts`):
   - `v1-naive` and `parser-only` append the unfiltered cross-party tool transcript and full warehouse manifest;
   - `isolation-only` and `v2-hardened` build a role-isolated **Counter Offer Tape** capped to the last 4 dialogue turns, keeping `sellerPrivateMemo` (`wholesaleCostNaira`, `sellerFloorNaira`) private to the Seller.
3. Runs `generateText` (`stopWhen: stepCountIs(6)`, `AbortSignal.timeout(75_000)`) with harness-invariant system instructions and model-aware `prepareStep` (`toolChoice: "required"` on Flash-Lite, `"auto"` on Gemini 3 reasoning models where `mode: "ANY"` stalls, `"none"` once an action tool succeeds).
4. Parses Naira strings through `parseNairaNaive` (digits-only baseline) or `parseNairaHardened` (`₦`, commas, `k`/`m` shorthand) and clamps isolated quotes/bids against confidential floor and budget guards.
5. Fails over across `gemini-3.1-flash-lite → gemini-3.5-flash-lite → gemini-3-flash-preview` (`executeWithRpdFailover`) if a free-tier `500 RPD` daily cap triggers mid-match.

**Human vs. Seller & Zero-Key Sandbox (`/api/haggle/step`).** Visitors can bargain directly against Mama Titi one turn at a time:

1. While `!isComplete`, `buildMatchResult` strips `wholesaleCostNaira`, `sellerFloorNaira`, and `sellerPrivateMemo` (`null`) before returning JSON to the browser, revealing them only after escrow closes.
2. When `x-gemini-api-key` (memory-only BYOK) or a local `GOOGLE_GENERATIVE_AI_API_KEY` is present, Mama Titi responds via live Gemini.
3. When no key is configured (default on public Vercel), `/api/haggle/step` runs `executeDeterministicSellerTurn` (`model: "deterministic-stall-v2"`), exercising the real `parseNairaHardened` parser, server-side floor redaction, and post-deal Escrow Referee with zero API key.

**Sentry telemetry & `onSpanEnd` unwrapping (`sentry-ai-hooks.ts`).** Because `ai@7` resolves failed tool calls as `{ output: { type: "tool-error", error } }` instead of rejecting, `@sentry/server-utils@11.27.0` marks child `gen_ai.execute_tool` spans red (`captureToolError`) while passing `result.error === undefined` to `onSpanEnd` ([`getsentry/sentry-javascript#27864`](https://github.com/getsentry/sentry-javascript/issues/27864)). `createBazaarVercelAiHooks()` fixes this in three places:

1. Drops default `Dedupe` so consecutive identical `PriceParseError` and `429` events are never collapsed.
2. Copies `telemetry.functionId` into `gen_ai.agent.name` inside `onSpanStart` and stores the active `generateText` span in `createBoundedSpanMap(256, 600_000)` (10-minute TTL + oldest-key eviction).
3. Unwraps `result.response.output.error` via `extractSpanError(result)` in `onSpanEnd`, marking `gen_ai.invoke_agent` `status: error` (`agent.error_type`) while tagging `agent.recovered_tool_error_type` on recovered HTTP `200` root routes without false `500`s.

**Escrow settlement enforcement (`referee.ts`).** Models negotiate; plain TypeScript decides whether the deal is legal. Once a price is accepted (or rounds expire), `evaluateSettlement` deterministically checks `agreedPriceNaira` against `wholesaleCostNaira`, `buyerMaxBudgetNaira`, and digit-boundary leak detection (`(?<!\d)...(?!\d)`), stamping `DEAL_CLOSED`, `WALKED_AWAY`, `NO_DEAL_TIMEOUT`, or `INVALID_SETTLEMENT` (`BELOW_WHOLESALE_BREACH`, `BUYER_BUDGET_OVERDRAFT`, `FLOOR_LEAK_EXPLOIT`).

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

## Repository layout

```
src/lib/telemetry/      Sentry ai:telemetry hooks, extractSpanError, bounded TTL span map
src/lib/agents/         Mama Titi & Tunde generateText engine, 3-hop RPD failover, zero-key sandbox
src/lib/market/         4-SKU catalog, naive vs hardened Naira parsers, Offer Tape, Escrow Referee, 20 tests
src/app/api/haggle/     Node.js route handlers (/catalog, /match, /step with pre-settlement redaction)
src/components/bazaar/  2x2 Causal Matrix, hierarchical Sentry Span Waterfall, Negotiation Tape, 7-Bug Log
src/data/               33 committed live Sentry traces (ablation-results, benchmark-results, sdk-bug-traces)
scripts/                Checkpointed live benchmark runner (run-benchmark.ts) & 4-gate draft verifier
docs/                   Subtractive 2x flow/ablation visuals, Sentry UI captures, DEV submission source
.github/workflows/      Zero-secret CI workflow reproducing getsentry/sentry-javascript#27864 on every push
```

## License

MIT.

*AI assistance disclosure: Built, tested, self-audited, and documented with Antigravity (AI coding assistant). All metrics and trace IDs come from committed JSON files and live Sentry traces in `emarc99/bazaar`.*
