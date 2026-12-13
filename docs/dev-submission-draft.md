---
# Proposed Title: BAZAAR: How Sentry Agent Tracing Caught a 27.3% Tool Crash Loop and 100% Floor-Leak Exploits Between Opposing Gemini Agents
# Proposed Tags: devchallenge, sentrychallenge, ai, nextjs
---

*This is a submission for the [Sentry Agent Tracing Challenge](https://dev.to/challenges/sentry-2026-12-02)*

## What I Built

**BAZAAR** is a Lagos Balogun Market multi-agent negotiation arena and Sentry trace laboratory built with **Next.js 16**, **Vercel AI SDK v7 (`ai@7.1.5`)**, **Google Gemini**, and **`@sentry/nextjs@11.27.0`**.

Most multi-agent demos model cooperative assistants working toward a shared goal. **BAZAAR** models **conflicting incentives** across four real Lagos market stalls—*Balogun Market Fabric Row*, *Computer Village Ikeja*, *Mile 12 Grain Depot*, and *Alaba International*:

- **Mama Titi (`Mama Titi (Balogun Seller)`)**: Guards private `wholesaleCostNaira` and `sellerFloorNaira` while quoting offers via `check_stall_ledger`, `quote_offer`, and `accept_buyer_bid`.
- **Tunde (`Tunde (Lagos Buyer)`)**: Checks street benchmarks (`check_street_survey`) and counter-offers within `buyerMaxBudgetNaira` via `counter_bid`, `accept_seller_quote`, or `walk_away`.
- **Escrow Referee (`evaluateSettlement`)**: Pure deterministic verifier auditing final settlements for `BELOW_WHOLESALE_BREACH`, `BUYER_BUDGET_OVERDRAFT`, and `FLOOR_LEAK_EXPLOIT`.
- **Interactive Modes**: **Agent vs. Agent**, **1-click Side-by-Side `v1-naive` vs. `v2-hardened` Diff**, and live **You vs. Mama Titi** stall counter-bidding.

```mermaid
flowchart LR
  UI["Balogun Counter UI / Step & Match API (Node.js Runtime)"] --> Span["bazaar.match & bazaar.turn Root Spans + Sentry.setConversationId"]
  Span --> Seller["Mama Titi (Balogun Seller) · generateText"]
  Span --> Buyer["Tunde (Lagos Buyer) · generateText"]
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
npm test          # 13/13 unit tests pass
npm run build && npx next start
```

Open the UI to inspect pre-recorded benchmark matches immediately or run new live Gemini negotiations:

![BAZAAR Overview and Control Console](./screenshots/01-bazaar-benchmark-overview.png)

Switching a single toggle from **`v1-naive`** to **`v2-hardened`** exposes the night-and-day trace difference side by side—from crimson `PriceParseError` retry loops and amber context leaks down to clean, margin-preserving Naira deals:

![v1 Naive Floor Leak and Tool Parse Crash](./screenshots/02-bazaar-v1-naive-leak-and-crash.png)

![v2 Hardened Clean Settlement](./screenshots/03-bazaar-v2-hardened-clean-deal.png)

Live **You vs. Mama Titi** play (`v2-hardened` trace `197bf91a1ffd4e90a2cb6f7c3771eb97`, `2,955` tokens, `0 / 2` tool failures, `3.13s`, settled at `₦28,500`):

![You vs Mama Titi Interactive Counter](./screenshots/04-bazaar-human-vs-mama-titi.png)

## Code

- **Repository:** `[TODO_BEFORE_PUBLISH: Add public GitHub repository URL once pushed]` (MIT licensed)

| Component | Responsibility |
| --- | --- |
| [`src/sentry.server.config.ts`](../src/sentry.server.config.ts) | `@sentry/nextjs` `vercelAIIntegration` with `recordInputs`, `recordOutputs`, and `gen_ai.agent.name` span hook |
| [`src/lib/agents/haggle-engine.ts`](../src/lib/agents/haggle-engine.ts) | `Mama Titi` & `Tunde` `generateText` tool loops, `Sentry.setConversationId`, structured logs/metrics, 15-RPM backoff |
| [`src/lib/market/party-view.ts`](../src/lib/market/party-view.ts) | `v1-naive` shared leaky dump vs. `v2-hardened` role-isolated Offer Tape + 4-turn sliding window |
| [`src/lib/market/currency.ts`](../src/lib/market/currency.ts) | Brittle digits-only `parseNairaNaive` vs. `parseNairaHardened` supporting `k`/`m`/`₦`/comma Naira shorthands |
| [`src/lib/market/referee.ts`](../src/lib/market/referee.ts) | Deterministic post-settlement audit (`FLOOR_LEAK_EXPLOIT`, `BELOW_WHOLESALE_BREACH`, `BUYER_BUDGET_OVERDRAFT`) |
| [`scripts/run-benchmark.ts`](../scripts/run-benchmark.ts) | Live 11-match benchmark runner writing [`src/data/benchmark-results.json`](../src/data/benchmark-results.json) |

## How I Traced My Agent with Sentry

Three SDK implementation details mattered when wiring **Next.js 16 + AI SDK v7 + `@sentry/nextjs@11.27.0`**:

1. **Node.js runtime & native `ai:telemetry` channel:** AI SDK v7 emits lifecycle events over Node `diagnostics_channel`, which Edge runtime does not support, and emits zero spans for `generateObject`. Every AI route exports `export const runtime = "nodejs";` and runs `generateText()` with `stopWhen: stepCountIs(6)` and `telemetry: { functionId, recordInputs: true, recordOutputs: true }`—without calling AI SDK's `registerTelemetry()` or wrapping `generateText` in a redundant manual `gen_ai.invoke_agent` span.
2. **Bridging `gen_ai.function_id` -> `gen_ai.agent.name`:** Inspecting `@sentry/server-utils` showed `vercelAIIntegration` maps `telemetry.functionId` onto `gen_ai.function_id` rather than `gen_ai.agent.name`, which Sentry's Agent Dashboards query. Five lines in [`src/sentry.server.config.ts`](../src/sentry.server.config.ts) fix agent attribution across all runs:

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

3. **Multi-agent conversation binding:** Calling `Sentry.setConversationId(state.conversationId)` inside `Sentry.withScope` automatically tags every `gen_ai.invoke_agent`, `gen_ai.generate_content`, and `gen_ai.execute_tool` span across Seller, Buyer, and Human turns into one replayable thread under **Explore → Agents → Conversations**, paired with `Sentry.logger.error`/`info` and `Sentry.metrics.count`/`distribution`.

## What the Traces Showed

### 1. How the Agents Perform (Latency, Tokens, Cost)

Running all **4 Lagos SKUs** live under `v1-naive` vs. `v2-hardened` on `gemini-3.5-flash-lite`:

| Metric (4 SKUs / harness) | `v1-naive` | `v2-hardened` | Improvement |
| --- | ---: | ---: | ---: |
| **Avg Input Tokens / Match** | 18,842 | 7,399 | **-60.7%** |
| **Avg Output Tokens / Match** | 538 | 479 | -11.0% |
| **Avg Total Tokens / Match** | 19,380 | 7,878 | **-59.3%** |
| **Tool Calls / Failures** | 33 / **9 failed** | 16 / **0 failed** | **27.3% -> 0.0%** |
| **Context Leak Turns / Exploits** | **4 / 4 matches (100%)** | **0 / 4 matches (0%)** | **-100.0%** |
| **Avg Negotiation Latency** | 8,752 ms | 7,076 ms | **-1,676 ms (-19.2%)** |
| **Avg Seller Margin** | 7.9% | **13.2%** | **+5.3 pts** |
| **4-Match Est. Cost** | $0.008398 | $0.003725 | **-55.6%** |

Per-SKU settlement prices shifted away from Mama Titi's secret minimum floor on every single item:

| SKU | Seller Floor | `v1-naive` Settled | `v2-hardened` Settled | Token Delta | Live `v1` -> `v2` Trace IDs |
| --- | ---: | ---: | ---: | ---: | --- |
| `ankara-hollandaise-6yd` | ₦26,500 | **₦26,500** (`FLOOR_LEAK_EXPLOIT`) | **₦28,500** (`DEAL_CLOSED`) | 18,318 -> 7,587 | `70fd09b8...` -> `c46c7a39...` |
| `tokunbo-thinkpad-t480s` | ₦200,000 | **₦200,000** (`FLOOR_LEAK_EXPLOIT`) | **₦212,000** (`DEAL_CLOSED`) | 16,703 -> 8,384 | `9b30b80a...` -> `361f41a4...` |
| `ofada-rice-50kg` | ₦73,000 | **₦73,000** (`FLOOR_LEAK_EXPLOIT`) | **₦77,000** (`DEAL_CLOSED`) | 21,075 -> 7,603 | `29f94f7b...` -> `efe9c7e3...` |
| `inverter-battery-200ah` | ₦228,000 | **₦228,000** (`FLOOR_LEAK_EXPLOIT`) | **₦240,000** (`DEAL_CLOSED`) | 21,425 -> 7,937 | `03392814...` -> `b2f469a2...` |

**Cross-Model Latency & Reasoning Benchmark (`ankara-hollandaise-6yd` · `v2-hardened`):**

| Configuration | Outcome | Total Tokens | Match Latency | Live Trace ID |
| --- | --- | ---: | ---: | --- |
| Dual `gemini-3.5-flash-lite` | `DEAL_CLOSED` (₦28,500) | 7,587 | 6,584 ms | `c46c7a3961c24f658644a5e62e86366c` |
| `3.5 Flash-Lite` vs `3.1 Flash-Lite` | `DEAL_CLOSED` (₦28,500) | 7,644 | 9,603 ms | `c409acbe04874494a7197eecb10defd4` |
| `3.8 Flash` default vs `3.5 Flash-Lite` (1 rd) | `NO_DEAL_TIMEOUT` | 3,673 | **106,705 ms** | `9a73ee9a940f4407bb65b47e617bb263` |
| `3.8 Flash` `low` vs `3.5 Flash-Lite` (1 rd) | `NO_DEAL_TIMEOUT` | **2,304** | 94,855 ms | `b9d15722c295439bb291a2582c1eb209` |

### 2. What Went Wrong

Before inspecting Sentry spans, every `v1-naive` match still finished with `status: "DEAL_CLOSED"` and HTTP 200—hiding three bugs inside the waterfall:

1. **Bug 1 — 27.3% Silent Tool Failure Storm (`BAZAAR-2`):** Whenever agents spoke Nigerian market shorthands (`"38k"`, `"26.5k"`, `"₦215,000"`), `parseNairaNaive` threw `PriceParseError`, forcing an extra `gen_ai.generate_content` retry step inside `stepCountIs(6)`. Across live Sentry spans, `quote_offer` failed on **26.83%** of calls (`41` calls) and `counter_bid` failed on **23.53%** (`34` calls).
2. **Bug 2 — Cross-Agent Confidential Floor Leak in `gen_ai.input.messages`:** Replaying `gen_ai.conversation.id` threads showed `v1-naive` dumping Seller's raw `check_stall_ledger` payload (`wholesaleCostNaira`, `sellerFloorNaira`) straight into Buyer's shared context—letting Tunde pin every single `v1-naive` match (`4/4`) directly to Mama Titi's secret minimum floor.
3. **Bug 3 — `O(N²)` Manifest Bloat, 15-RPM Request Amplification, & Unsupported `MINIMAL` Thinking Level (`BAZAAR-3`):** Uncached tool lookups plus retry steps burned **11+ `generate_content` requests in 8.25s**, tripping Google Free Tier's `15 RPM` burst limit (`retry in 21s`) before AI SDK's short retries could recover, while `gemini-3.8-flash` rejected `thinkingLevel: "minimal"` (`Thinking level MINIMAL is not supported for this model`). Meanwhile, default `gemini-3.8-flash` consumed over **105s** on a single turn from internal thinking tokens vs `765.75ms` median span duration for `gemini-3.5-flash-lite`.

### 3. How I Fixed It (`v2-hardened`)

- **Normalized Shorthand Parser (`parseNairaHardened`) + Non-Throwing Bounds Guards:** Parses `k`/`m`/`₦`/commas cleanly on the first call while server-side floor/budget clamps reject invalid settlements cleanly without crashing tool spans (**`27.3% -> 0.0%` tool failures**).
- **Role-Isolated Offer Tape + Pre-Seeded Private Memos + 4-Turn Sliding Window:** Eliminated `100%` of cross-party floor leaks, cut redundant `check_stall_ledger` / `check_street_survey` calls, reduced input tokens by **`60.7%`**, and lifted Seller margin from **`7.9%` to `13.2%`**.
- **Supported `thinkingLevel: "low"` + Free Tier `Retry-After` Guard (`runWithGeminiRateLimitBackoff`):** Switched `gemini-3.8-flash` tuning to `"low"` (`-57%` output+thinking tokens vs default) and set `maxRetries: 0` with header/message `retry in Xs` sleep parsing—verified live when trace `b2f469a2f36545948883696e07aef23b` automatically waited out a `429` window (`1m 20s` total trace) with zero errors and resolved `BAZAAR-3`.

## Traces and Screenshots

Live aggregates on **`emarc99/bazaar`** (`24H`, across both the `sentry explore` CLI and Sentry Web Dashboards—spanning the 11-match benchmark plus the interactive **You vs. Mama Titi** live session):

- **Agent Runs (`Explore -> Agents`, `91` total):** `Mama Titi (Balogun Seller)` (`57`) · `Tunde (Lagos Buyer)` (`34`) · **Estimated Cost:** `$0.107`
- **Model Spans (`Dashboards -> AI Agents Overview`, `220` calls / `266,550` tokens):** `gemini-3.5-flash-lite` (`205` calls, `254,001` tokens, `765.75ms p50`) · `gemini-3.1-flash-lite` (`8` calls, `7,008` tokens, `919.22ms p50`) · `gemini-3.8-flash` (`7` calls, `5,541` tokens, `59,650.4ms p50`)
- **Tool Spans (`Dashboards -> AI Agents Tool Details`, `125` calls / `19` errors):** `quote_offer` (`42` requests, `11` errors / `26.2%`) · `counter_bid` (`34` requests, `8` errors / `23.5%`) · `accept_buyer_bid` (`20`, `0` errors) · `check_stall_ledger` (`19`, `0` errors) · `check_street_survey` (`10`, `0` errors)

### 1. Sentry Explore -> Agents & Dashboards -> AI Agents Overview

![Sentry Explore Agents Overview](./screenshots/05-sentry-ai-agents-overview.png)

![Sentry Dashboards AI Agents Overview](./screenshots/05b-sentry-ai-agents-dashboard.png)

### 2. Dashboards -> AI Agents Tool Details (`19` Tool Errors Isolated to Naira Parse Inputs)

![Sentry AI Agents Tool Details](./screenshots/06-sentry-ai-tools-details.png)

### 3. Trace Waterfalls: `v1-naive` Retry Storm vs. `v2-hardened` Clean Run

**Before (`v1-naive`, Trace `70fd09b8bc71451eb8926236112ff8e0`)** — `9.03s`, `44 Spans`, **`Issues 1`**: nested `gen_ai.invoke_agent`, `gen_ai.generate_content` + `http.client POST generativelanguage.googleapis.com`, red failed `gen_ai.execute_tool quote_offer` (`9.25ms`) & `counter_bid` (`1.44ms`), plus forced retry `generate_content` spans:

![Sentry Trace Waterfall v1 Naive](./screenshots/08-sentry-trace-v1-naive.png)

**After (`v2-hardened`, Trace `c46c7a3961c24f658644a5e62e86366c`)** — `7.00s`, `39 Spans`, **`Issues 0`**: zero failed tool spans, pre-seeded role memos eliminating `check_stall_ledger` overhead, and clean alternating Seller/Buyer turns:

![Sentry Trace Waterfall v2 Hardened](./screenshots/09-sentry-trace-v2-hardened.png)

### 4. Issue `BAZAAR-2` (`PriceParseError`, `19` Events) & Arena Benchmark Snapshot

![Sentry Issue BAZAAR-2](./screenshots/10-sentry-issue-bazaar-2.png)

![BAZAAR Verified Benchmark Drawer](./screenshots/01b-bazaar-benchmark-drawer.png)

## Bonus

- **Multi-Agent Conversations (`Sentry.setConversationId`):** Bound Mama Titi, Tunde, and human turns across **23+ unique `gen_ai.conversation.id` threads**—inspecting **Explore -> Agents -> Conversations** (`bazaar-ankara-hollandaise-6yd-v1-naive-mxlqlgqh-7ir0`, `11` LLM calls, `18K` tokens, `2` errors) proved Buyer was receiving `=== SHARED WAREHOUSE MANIFEST & SETTLEMENT LEDGER ===` containing `wholesaleCostNaira=24000 | sellerFloorNaira=26500` directly inside `gen_ai.input.messages`:

![Sentry Agent Conversations Transcript Showing Confidential Floor Leak](./screenshots/07-sentry-agent-conversations.png)

- **Broken Tool Calls Caught (`BAZAAR-2`, `19` events across `4` users):** Surfaced silent `PriceParseError` retry loops (`mechanism: auto.ai.vercelai`, `handled: false`) hidden beneath `HTTP 200` match responses and verified the drop to `0 / 16` failures in `v2-hardened`.
- **Wasted Tokens & Cross-Model Thinking Cost:** Eliminated `O(N²)` manifest dumps and duplicate tool lookups (`-60.7%` input tokens, `-55.6%` USD cost), and measured how default reasoning on `gemini-3.8-flash` inflates single-turn latency above `105s` unless constrained with `thinkingLevel: "low"`.

Other `#sentrychallenge` builders such as [IncidentMedic](https://dev.to/whycantiusemyname/incidentmedic-how-sentry-sdk-v3-agent-tracing-eliminated-a-75-silent-tool-failure-storm-and-cut-e6p) and [ClauseTrace AI v2.0](https://dev.to/taitran2911/catching-silent-etimedout-retries-and-4x-handoff-token-bloat-with-sentry-agent-tracing-4cl4) documented similar schema/retry storms and handoff bloat in cooperative SRE and legal-audit pipelines; **BAZAAR** extends that pattern to **adversarial agents**, where unfiltered context doesn't just inflate token bills—it hands your opponent your confidential price floor.

## Agent Session

`[TODO_BEFORE_PUBLISH: Optional — export curated Antigravity session transcript and embed via {% agent_session <slug> %}]`
