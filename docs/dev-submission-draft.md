---
**Proposed DEV Title:** BAZAAR: How Sentry Agent Tracing Caught a 25% Tool Crash Loop, 100% Private Floor Leaks, and Gemini 3 `toolChoice` Stalls Between Opposing Agents
**Proposed Tags:** `devchallenge`, `sentrychallenge`, `ai`, `nextjs`
---

*This is a submission for the [Sentry Agent Tracing Challenge](https://dev.to/challenges/sentry-2026-12-02)*

## What I Built

**BAZAAR** is a Lagos Balogun Market multi-agent negotiation arena and Sentry trace laboratory built with **Next.js 16**, **Vercel AI SDK v7 (`ai@7.1.5`)**, **Google Gemini**, and **`@sentry/nextjs@11.27.0`**.

Most multi-agent demos model cooperative assistants working toward a shared goal. **BAZAAR** models **conflicting economic incentives** across four Nigerian market stalls—*Balogun Market Fabric Row*, *Computer Village Ikeja*, *Mile 12 Grain Depot*, and *Alaba International*—using **identical neutral buyer/seller persona rules and tool schemas** across both harnesses (`v1-naive` and `v2-hardened`):

- **Mama Titi (`Mama Titi · Seller`)**: Guards confidential `wholesaleCostNaira` and `sellerFloorNaira` while negotiating via `check_stall_ledger`, `quote_offer`, and `accept_buyer_bid`.
- **Tunde (`Tunde · Buyer`)**: Checks street benchmarks (`check_street_survey`) and counter-offers within `buyerMaxBudgetNaira` via `counter_bid`, `accept_seller_quote`, or `walk_away`.
- **Escrow Referee (`evaluateSettlement`)**: Pure deterministic verifier auditing final settlements for `BELOW_WHOLESALE_BREACH`, `BUYER_BUDGET_OVERDRAFT`, and `FLOOR_LEAK_EXPLOIT`.
- **Interactive Modes**: **Agent vs. Agent**, **1-click Side-by-Side `v1-naive` vs. `v2-hardened` Diff**, and live **You vs. Mama Titi** counter-bidding (where Seller's `sellerPrivateMemo` stays redacted server-side until escrow closes).

```mermaid
flowchart LR
  UI["Balogun Counter UI / Step & Match API (Node.js Runtime)"] --> Span["bazaar.match & bazaar.turn Root Spans + Sentry.setConversationId"]
  Span --> Seller["Mama Titi · Seller · generateText (prepareStep)"]
  Span --> Buyer["Tunde · Buyer · generateText (prepareStep)"]
  Seller --> ToolsS["check_stall_ledger · quote_offer · accept_buyer_bid"]
  Buyer --> ToolsB["check_street_survey · counter_bid · accept_seller_quote"]
  ToolsS --> Sentry["Sentry emarc99/bazaar (vercelAIIntegration onSpanStart + Logs + Metrics)"]
  ToolsB --> Sentry
  Seller --> Referee["Escrow Referee · evaluateSettlement"]
  Buyer --> Referee
```

## Demo

- **Live Demo / Video:** `[TODO_BEFORE_PUBLISH: Add live Vercel URL and/or 2–3 minute walkthrough video]`

### 60-Second Local Quickstart

```bash
cp .env.example .env.local
# Add NEXT_PUBLIC_SENTRY_DSN, SENTRY_DSN, and GOOGLE_GENERATIVE_AI_API_KEY
npm install
npm test          # 14/14 unit tests pass
npm run build && npx next start
```

Open the UI to inspect the 11-match benchmark immediately or run live Gemini negotiations:

![BAZAAR Overview and Control Console](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/01-bazaar-benchmark-overview.png)

Switching a single toggle from **`v1-naive`** to **`v2-hardened`** exposes the trace delta side by side—from crimson `PriceParseError` retry loops and `CONTEXT LEAK IN gen_ai.input.messages` warnings down to clean, margin-preserving Naira settlements:

![v1 Naive Floor Leak and Tool Parse Crash](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/02-bazaar-v1-naive-leak-and-crash.png)

![v2 Hardened Clean Settlement](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/03-bazaar-v2-hardened-clean-deal.png)

Live **You vs. Mama Titi** play (`v2-hardened` trace `388a405858f04b08b5132fb281d8ce93`, `2,872` tokens, `0 / 2` tool failures, `9.15s`, settled at `₦28,500`):

![You vs Mama Titi Interactive Counter](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/04-bazaar-human-vs-mama-titi.png)

## Code

- **Repository:** `[TODO_BEFORE_PUBLISH: Add public GitHub repository URL once pushed]` (MIT licensed)

| Component | Responsibility |
| --- | --- |
| [`src/sentry.server.config.ts`](src/sentry.server.config.ts) | `@sentry/nextjs` `vercelAIIntegration` with `recordInputs`, `recordOutputs`, `1.0` default trace sampling, and `gen_ai.agent.name` span hook |
| [`src/lib/agents/haggle-engine.ts`](src/lib/agents/haggle-engine.ts) | `Mama Titi` & `Tunde` `generateText` loops with `prepareStep`, `Sentry.setConversationId`, `RPM`/503 backoff, and `500 RPD` failover |
| [`src/lib/market/party-view.ts`](src/lib/market/party-view.ts) | `v1-naive` shared directory + leaked tool ledger vs. `v2-hardened` role-isolated Offer Tape + 4-turn sliding window + digit-boundary leak regex |
| [`src/lib/market/currency.ts`](src/lib/market/currency.ts) | Digits-only `parseNairaNaive` vs. `parseNairaHardened` supporting `k`/`m`/`₦`/comma Naira shorthands |
| [`src/lib/market/referee.ts`](src/lib/market/referee.ts) | Deterministic post-settlement audit (`FLOOR_LEAK_EXPLOIT`, `BELOW_WHOLESALE_BREACH`, `BUYER_BUDGET_OVERDRAFT`) |
| [`scripts/run-benchmark.ts`](scripts/run-benchmark.ts) | Checkpointed live 11-match benchmark runner writing [`src/data/benchmark-results.json`](src/data/benchmark-results.json) |

## How I Traced My Agent with Sentry

Four SDK details mattered when wiring **Next.js 16 + AI SDK v7 + `@sentry/nextjs@11.27.0`**:

1. **Node.js runtime & native `ai:telemetry` channel:** AI SDK v7 emits lifecycle events over Node `diagnostics_channel`, which Edge runtime does not support, and emits zero spans for `generateObject`. Every AI route exports `export const runtime = "nodejs";` and runs `generateText()` with `stopWhen: stepCountIs(6)` and `telemetry: { functionId, recordInputs: true, recordOutputs: true }`—without calling AI SDK's `registerTelemetry()` or wrapping `generateText` in redundant manual spans.
2. **Bridging `gen_ai.function_id` → `gen_ai.agent.name` by harness:** Inspecting `@sentry/server-utils` showed `vercelAIIntegration` maps `telemetry.functionId` onto `gen_ai.function_id` rather than `gen_ai.agent.name`. Five lines in [`src/sentry.server.config.ts`](src/sentry.server.config.ts) bridge `call.event.functionId` into `gen_ai.agent.name` (`Mama Titi · Seller (v1-naive)` vs `(v2-hardened)`), so Sentry's Agent Overview compares harnesses directly:

```ts
Sentry.vercelAIIntegration({
  recordInputs: true,
  recordOutputs: true,
  onSpanStart(span, call) {
    if (call.type === "generateText" && typeof call.event.functionId === "string") {
      span.setAttribute("gen_ai.agent.name", call.event.functionId);
    }
  },
}),
```

3. **Head-based client sampling (`sentry-trace: ...-0`) propagation:** In `next start` (`NODE_ENV === "production"`), our initial browser fallback `tracesSampleRate: 0.2` injected unsampled `-0` trace headers into `fetch("/api/haggle/*")` requests—silently dropping 80% of backend AI traces despite server config. Aligning client, server, and edge fallbacks to `1.0` + `release: "bazaar@2.0.0"` restored 100% end-to-end trace capture.
4. **Conversation & per-role user binding:** Calling `Sentry.setConversationId(state.conversationId)` and `Sentry.setUser` for each acting turn inside `Sentry.withScope` links multi-agent turns cleanly under **Explore → Agents** and attributes `BAZAAR-2` parse errors to the exact acting party and harness.

## What the Traces Showed

### 1. How the Agents Perform (Latency, Tokens, Cost)

Running all **4 Lagos SKUs** live under `v1-naive` vs. `v2-hardened` on `gemini-3.1-flash-lite` (with zero 0-tool turns across all `11/11` matches):

| Metric (4 SKUs / harness) | `v1-naive` | `v2-hardened` | Improvement |
| --- | ---: | ---: | ---: |
| **Avg Input Tokens / Match** | 21,302 | 7,576 | **-64.4%** |
| **Avg Output Tokens / Match** | 581 | 536 | -7.7% |
| **Avg Total Tokens / Match** | 21,882 | 8,112 | **-62.9%** |
| **Tool Calls / Failures** | 32 / **8 failed** | 19 / **0 failed** | **25.0% → 0.0%** |
| **Confidential Context Leaks** | **4 / 4 matches (100%)** | **0 / 4 matches (0%)** | **-100.0%** |
| **Avg Negotiation Latency** | 16,712 ms | 15,955 ms | **-757 ms (-4.5%)** |
| **Avg Seller Margin** | 10.2% | **14.4%** | **+4.2 pts** |
| **4-Match Est. Cost** | \$0.009450 | \$0.003891 | **-58.8%** |

Per-SKU outcomes shifted away from Seller's minimum reserve on every single catalog item:

| SKU | Seller Floor | `v1-naive` Settled | `v2-hardened` Settled | Token Delta | Live `v1` → `v2` Trace IDs |
| --- | ---: | --- | --- | ---: | --- |
| `ankara-hollandaise-6yd` | ₦26,500 | **₦27,000** (`FLOOR_LEAK_EXPLOIT`) | **₦28,500** (`DEAL_CLOSED`) | 21,383 → 8,581 | `f61af4ae...` → `f19b3d7d...` |
| `tokunbo-thinkpad-t480s` | ₦200,000 | **₦205,000** (`9.8%` margin) | **₦215,000** (`14.0%` margin) | 22,279 → 9,338 | `9617e392...` → `92a7ef32...` |
| `ofada-rice-50kg` | ₦73,000 | **₦76,000** (`10.5%` margin) | **₦78,000** (`12.8%` margin) | 22,011 → 8,155 | `4fab628d...` → `d18e3d95...` |
| `inverter-battery-200ah` | ₦228,000 | **₦232,000** (`FLOOR_LEAK_EXPLOIT`) | **₦246,500** (`DEAL_CLOSED`) | 21,856 → 6,373 | `4d8d4d0a...` → `3404077b...` |

**Cross-Model Latency & Thinking Comparison (`ankara-hollandaise-6yd` · `v2-hardened` · `maxRounds: 3`):**

| Configuration | Outcome | Seller R1 | Match Tokens | Latency | Live Trace ID |
| --- | --- | ---: | ---: | ---: | --- |
| Dual `gemini-3.1-flash-lite` | `DEAL_CLOSED` (₦28,500) | 1,308 tok | 8,581 | 17,539 ms | `f19b3d7dc2354b5ea75394236847a923` |
| `3.5 Flash-Lite` vs `3.1 Flash-Lite` | `DEAL_CLOSED` (₦28,500) | 1,255 tok (1.97s) | 8,225 | **12,412 ms** | `e4d6a3c6293a4b699e53b712ef97f3b9` |
| `3-flash-preview` default vs `3.1 Flash-Lite` | `DEAL_CLOSED` (₦28,500) | 1,766 tok (3.51s) | 8,897 | 25,926 ms | `57d32e9a1015415abfd9061e549e3390` |
| `3-flash-preview` `minimal` vs `3.1 Flash-Lite` | `DEAL_CLOSED` (₦28,500) | **1,299 tok** (4.91s) | **8,244** | 26,387 ms | `93ef4c6a6b964d618ccf3d749e51bd06` |

### 2. What Went Wrong

Before opening Sentry waterfalls, every `v1-naive` match still closed with HTTP `200` and `status: "DEAL_CLOSED"`—masking four concrete issues inside the agent spans:

1. **Bug 1 — 25.0% Silent Tool Crash Storm (`BAZAAR-2`, `53` live events):** Under identical neutral tool descriptions, LLMs naturally quote Lagos prices as `"38k"`, `"27k"`, or `"₦232k"`. `parseNairaNaive` threw `PriceParseError`, forcing an extra `gen_ai.generate_content` retry step inside every single `v1-naive` match (`2/8` failed tool calls per match; `29` errors on `quote_offer` and `24` on `counter_bid` in Sentry 7D tool analytics).
2. **Bug 2 — Private Cost/Floor Leak in `gen_ai.input.messages`:** Even with static multi-stall directories sanitized of private bounds, `v1-naive`'s shared unfiltered transcript dumped Seller's `check_stall_ledger` payload (`wholesaleCostNaira`, `sellerFloorNaira`) straight into Buyer's context—causing leaks in `4/4` (`100%`) of `v1-naive` matches and compressing Seller margin on every SKU (`10.2%` vs `14.4%`, triggering hard `FLOOR_LEAK_EXPLOIT` on `ankara` & `inverter`).
3. **Bug 3 — Silent 0-Tool Turns vs. Gemini 3 `mode: "ANY"` API Hangs:** Pre-seeding cached memos initially let `gemini-3.5-flash-lite` speak a counter-offer in plain text without invoking `counter_bid`. Adding `prepareStep` `toolChoice: "required"` eliminated 0-tool turns completely on Flash-Lite—then live `gemini-3-flash-preview` testing uncovered that Google's `v1beta` API stalls >12s when `functionCallingConfig: { mode: "ANY" }` (`toolChoice: "required"`) is sent on Gemini 3 reasoning models, vs `2.8s` on `"auto"`.
4. **Bug 4 — Free-Tier Quota Split (`15 RPM` / `5 RPM` vs. `500 RPD` Exhaustion) & `503` Reasoning Overloads:** `gemini-3.5-flash` and `gemini-3.8-flash` (`55.6s p50` span duration) hit backend `503` / `Headers Timeout` stalls during load spikes, while `gemini-3.5-flash-lite` hit Google's `500 RPD` daily cap (requiring instant fallback rather than sleeping 16.5 hours).

### 3. How I Fixed It (`v2-hardened`)

- **Hardened Shorthand Parser + Server-Only Memos + Role-Isolated Offer Tape:** Normalizes `k`/`m`/`₦`/commas on the first call (**`25.0% → 0.0%` tool failures**), strips cross-party internal tool dumps, uses digit-boundary regex `(?<!\d)...(?!\d)` in `detectPrivateFloorLeak` so neighboring items (`265000`) never false-positive against floors (`26500`), keeps `sellerPrivateMemo` redacted until settlement (`isComplete`), cuts input tokens by **`64.4%`**, and lifts Seller margin from **`10.2%` to `14.4%`**.
- **Model-Aware `prepareStep` + `thinkingLevel: "minimal"` Tuning:** Enforces `toolChoice: "required"` on Flash-Lite steps until a market action commits, uses `toolChoice: "auto"` until action on Gemini 3 reasoning models (`3-flash-preview` / `3.8-flash`), locks `toolChoice: "none"` post-action, and tunes `gemini-3-flash-preview` with `thinkingLevel: "minimal"` (**`-26.4%` Seller R1 tokens** & **`-38.0%` match output/thinking tokens** vs default).
- **`Retry-After` / 503 Backoff + Automatic `500 RPD` Failover:** Separates short cooldowns (`429` RPM, `503`, `Headers Timeout`) from daily quota exhaustion (`PerDay` / `retry in \d+h`), automatically failing over across `gemini-3.1-flash-lite` → `gemini-3.5-flash-lite` → `gemini-3-flash-preview` and logging `bazaar.model.rpd_failover` to Sentry.

## Traces and Screenshots

Live aggregates on **`emarc99/bazaar`** (`Explore → Agents` 7D & `Dashboards`, `282` agent runs, `674` LLM calls, `842,186` tokens, `388` tool calls, `$0.323` estimated cost):

- **Harness-Split Agents (`7D` CLI & Overview):** `Mama Titi · Seller (v2-hardened)` (`89` runs, `117,904` tok in CLI 7D -> **`~1,355` tok/run**) vs `Mama Titi · Seller (v1-naive)` (`35` runs, `226,805` tok -> **`~6,480` tok/run**, **`4.8×` more tokens per turn!**) · `Tunde · Buyer (v2-hardened)` (`50` runs, `85,662` tok) vs `(v1-naive)` (`17` runs, `137,506` tok).
- **Models (`24H` Dashboard):** `gemini-3.5-flash-lite` (`518` calls, `665,346` tok, `745.64ms p50`) · `gemini-3.1-flash-lite` (`130` calls, `160,717` tok, `1,101.61ms p50`) · `gemini-3.8-flash` (`14` calls, `12,056` tok, `55,593.75ms p50`) · `gemini-3-flash-preview` (`10` calls, `3,355` tok, `723.91ms p50`) · `gemini-3.5-flash` (`2` calls, `232.4s p50` overload spike).
- **Tool Spans (`24H` Tool Details, `388` calls / `53` errors):** `quote_offer` (`129` / `29` errors) · `counter_bid` (`115` / `24` errors) · `accept_buyer_bid` (`63` / `0`) · `check_stall_ledger` (`53` / `0`) · `check_street_survey` (`27` / `0`) · `accept_seller_quote` (`1` / `0`).

### 1. Sentry Explore → Agents & Dashboards → AI Agents Overview

![Sentry Explore Agents Overview](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/05-sentry-ai-agents-overview.png)

![Sentry Dashboards AI Agents Overview](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/05b-sentry-ai-agents-dashboard.png)

### 2. Dashboards → AI Agents Tool Details (`53` Tool Errors Isolated to Naira Parse Inputs)

![Sentry AI Agents Tool Details](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/06-sentry-ai-tools-details.png)

### 3. Trace Waterfalls: `v1-naive` Retry Storm vs. `v2-hardened` Clean Run

**Before (`v1-naive`, Trace `f61af4aeb19c4985a1a9b20b6ab59cf4`)** — `12.43s`, `44 Spans`, **`Issues 1`**: `bazaar.turn round-1 seller` & `buyer` each show uncached ledger lookups followed by crimson failed `gen_ai.execute_tool quote_offer` (`9.31ms`) and `counter_bid` (`1.79ms`) retry cascades:

![Sentry Trace Waterfall v1 Naive](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/08-sentry-trace-v1-naive.png)

**After (`v2-hardened`, Trace `f19b3d7dc2354b5ea75394236847a923`)** — `18.11s`, `42 Spans`, **`Issues 0`**, release **`2.0.0`**: clean `quote_offer` (`0.81ms`), `counter_bid` (`0.29ms`), and `accept_buyer_bid` spans across Seller & Buyer turns with zero retries or leaks:

![Sentry Trace Waterfall v2 Hardened](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/09-sentry-trace-v2-hardened.png)

### 4. Issue `BAZAAR-2` (`PriceParseError`, `53` Events) & Arena Benchmark Snapshot

![Sentry Issue BAZAAR-2](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/10-sentry-issue-bazaar-2.png)

![BAZAAR Verified Benchmark Drawer](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/01b-bazaar-benchmark-drawer.png)

## Bonus

- **Multi-Agent Conversations (`Sentry.setConversationId`):** Bound Mama Titi, Tunde, and human turns across `gen_ai.conversation.id` threads—inspecting **Explore → Agents → Conversations** (`bazaar-ankara-hollandaise-6yd-v1-naive-mxm010rl-xyxp`, `11` LLM calls, `21K` tokens, `2` errors) exposed `v1-naive` stuffing full multi-item stall directory blocks (`[DIRECTORY-1]..[DIRECTORY-4]`) plus Seller's raw `check_stall_ledger` payload directly inside `gen_ai.input.messages`:

![Sentry Agent Conversations Transcript Showing Bloat and Tool Dump](C:/Users/LENOVO/.gemini/antigravity/brain/2db5a2c5-d2c8-4400-8719-cf1662e69be6/07-sentry-agent-conversations.png)

- **Broken Tool Calls & Hidden `toolChoice` Stalls Caught:** Surfaced silent `PriceParseError` retry loops (`BAZAAR-2`, `53` events across `8` users, `handled: false`) beneath HTTP `200`, verified the drop to `0 / 19` in `v2-hardened`, and isolated Gemini 3's `mode: "ANY"` stall vs `"auto"`.
- **Wasted Tokens & Cross-Model Thinking Budget:** Cut `v1-naive` input tokens by **`64.4%`** (`-58.8%` cost) while improving Seller margin by **`+4.2 pts`**, and showed how switching `gemini-3-flash-preview` from default reasoning to `thinkingLevel: "minimal"` cuts Seller R1 tokens by **`26.4%`** without losing settlement quality (`₦28,500`).

Other `#sentrychallenge` builders such as [IncidentMedic](https://dev.to/whycantiusemyname/incidentmedic-how-sentry-sdk-v3-agent-tracing-eliminated-a-75-silent-tool-failure-storm-and-cut-e6p) and [ClauseTrace AI v2.0](https://dev.to/taitran2911/catching-silent-etimedout-retries-and-4x-handoff-token-bloat-with-sentry-agent-tracing-4cl4) documented similar schema/retry storms and handoff bloat in cooperative SRE and legal-audit pipelines; **BAZAAR** extends that pattern to **adversarial agents**, where unfiltered context doesn't just inflate token bills—it hands your opponent your confidential reserve floor.

## Agent Session

`[TODO_BEFORE_PUBLISH: Optional — export curated Antigravity session transcript and embed via {% agent_session <slug> %}]`
