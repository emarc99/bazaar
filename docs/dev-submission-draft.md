---
**Proposed DEV Title:** BAZAAR: Tracing two opposing LLM agents with Sentry caught an ai@7 onSpanEnd bug, a 25% to 44% parser trap, and an 80% sampling drop
**Proposed Tags:** `devchallenge`, `sentrychallenge`, `ai`, `nextjs`
---

*This is a submission for the [Sentry Agent Tracing Challenge](https://dev.to/challenges/sentry-2026-12-02)*

## What I Built

Same model (`gemini-3.1-flash-lite`). Same Lagos market stall. Four different harnesses around it.

**BAZAAR** pits two opposing AI SDK v7 (`ai@7.1.5`) tool-calling agents against each other across four Lagos stalls (*Balogun Market Fabric Row*, *Computer Village Ikeja*, *Mile 12 Grain Depot*, and *Alaba International*). `@sentry/nextjs@11.27.0` records every agent turn, model call, tool retry, log, metric, and shared conversation thread into Sentry (`emarc99/bazaar`).

- **Mama Titi (`Mama Titi · Seller`)** guards confidential `wholesaleCostNaira` and `sellerFloorNaira`. She calls `check_stall_ledger`, `quote_offer`, and `accept_buyer_bid`.
- **Tunde (`Tunde · Buyer`)** checks street comps via `check_street_survey`, then counters inside `buyerMaxBudgetNaira` with `counter_bid`, `accept_seller_quote`, or `walk_away`.
- **Escrow Referee (`evaluateSettlement`)** is plain TypeScript. Once a deal closes, it audits the price for `BELOW_WHOLESALE_BREACH`, `BUYER_BUDGET_OVERDRAFT`, and `FLOOR_LEAK_EXPLOIT`.

One boundary stays clear upfront: **`v1-naive` is a controlled baseline harness, not a production accident**. I paired a digits-only Naira parser (`parseNairaNaive`) with an unfiltered shared transcript so I could isolate parser crashes from cross-party leaks across four harness configs (`v1-naive`, `parser-only`, `isolation-only`, `v2-hardened`). The **6 bugs under "What Went Wrong"** were **not** planted. They came straight out of `@sentry/server-utils@11.27.0`, `@sentry/nextjs@11.27.0`, Google's `v1beta` Gemini API, and my own code.

The app runs Agent vs. Agent matches across all four harnesses, opens a side-by-side comparison drawer, and lets you play **You vs. Mama Titi** live (with `sellerPrivateMemo` redacted server-side until escrow settles). On Vercel, it boots read-only over all 31 committed traces and accepts a memory-only BYOK key (`x-gemini-api-key`) for live runs.

![Unwrapping ai@7 tool-error payloads in onSpanEnd propagates errors to parent agent spans](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/visuals/02_sentry_ai7_onspanend_flow.png)
*Sources: `src/sentry.server.config.ts`, `@sentry/server-utils@11.27.0`, traces `331c975c` and `49342ecd`.*

## Demo

- **Live Demo (Read-Only + BYOK):** [bazaar-roan-mu.vercel.app](https://bazaar-roan-mu.vercel.app) — inspect all 31 committed matches (20-match causal ablation + 11-match multi-SKU and cross-model sweep) with zero API key, or paste a memory-only Gemini key for live runs.

### 60-Second Local Quickstart

```bash
cp .env.example .env.local
# Add NEXT_PUBLIC_SENTRY_DSN, SENTRY_DSN, and GOOGLE_GENERATIVE_AI_API_KEY
npm install
npm test            # 15/15 unit tests
npm run typecheck   # tsc --noEmit
npm run build && npx next start
```

Open `http://localhost:3000`. All 31 recorded traces load right away, and live runs activate once `GOOGLE_GENERATIVE_AI_API_KEY` (or a BYOK key) is set.

![BAZAAR 4-way causal ablation dashboard and hierarchical Sentry span waterfall](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/01-bazaar-benchmark-overview.png)

![v1-naive floor leak and tool parse error inside the arena UI](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/02-bazaar-v1-naive-leak-and-crash.png)

![v2-hardened clean settlement inside the arena UI](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/03-bazaar-v2-hardened-clean-deal.png)

In **You vs. Mama Titi** (`v2-hardened`, trace `388a405858f04b08b5132fb281d8ce93`), a human buyer closed at `₦28,500` in `9.15s` using `2,872` tokens and `0/2` tool errors (screenshot in [`docs/screenshots/04-bazaar-human-vs-mama-titi.png`](https://github.com/emarc99/bazaar/blob/main/docs/screenshots/04-bazaar-human-vs-mama-titi.png)).

## Code

- **Repository:** [github.com/emarc99/bazaar](https://github.com/emarc99/bazaar) (MIT)

| File | Responsibility |
| --- | --- |
| [`src/sentry.server.config.ts`](https://github.com/emarc99/bazaar/blob/main/src/sentry.server.config.ts) | `vercelAIIntegration` with `Dedupe` removed, `gen_ai.agent.name` bridge, and `ai@7` `tool-error` unwrapping in `onSpanEnd` |
| [`src/lib/agents/haggle-engine.ts`](https://github.com/emarc99/bazaar/blob/main/src/lib/agents/haggle-engine.ts) | `Mama Titi` and `Tunde` `generateText` loops, `prepareStep`, `Sentry.setConversationId`, BYOK `createGoogleGenerativeAI`, RPM/503 backoff, and `500 RPD` failover |
| [`src/lib/market/party-view.ts`](https://github.com/emarc99/bazaar/blob/main/src/lib/market/party-view.ts) | 4-way harness toggles (`usesHardenedParser`, `usesIsolatedContext`), role-isolated Offer Tape, 4-turn sliding window, and digit-boundary leak regex |
| [`src/lib/market/currency.ts`](https://github.com/emarc99/bazaar/blob/main/src/lib/market/currency.ts) | Digits-only `parseNairaNaive` vs. `parseNairaHardened` (`k`/`m`/`₦`/comma normalization) |
| [`src/lib/market/referee.ts`](https://github.com/emarc99/bazaar/blob/main/src/lib/market/referee.ts) | Deterministic post-settlement verifier (`FLOOR_LEAK_EXPLOIT`, `BELOW_WHOLESALE_BREACH`, `BUYER_BUDGET_OVERDRAFT`) |
| [`scripts/run-benchmark.ts`](https://github.com/emarc99/bazaar/blob/main/scripts/run-benchmark.ts) | Checkpointed live runner for the multi-SKU sweep and `--ablation --trials 5` matrix |
| [`src/data/ablation-results.json`](https://github.com/emarc99/bazaar/blob/main/src/data/ablation-results.json) | 20 committed live matches (`4` harness configs × `5` trials on `ankara-hollandaise-6yd`) |
| [`src/data/benchmark-results.json`](https://github.com/emarc99/bazaar/blob/main/src/data/benchmark-results.json) | 11 committed live matches (4-SKU sweep + 3 cross-model / thinking comparisons) |

## How I Traced My Agent with Sentry

Six small decisions made tracing actually work on Next.js `16.5.1`, AI SDK `7.1.5`, `@ai-sdk/google@4.0.139`, and `@sentry/nextjs@11.27.0`:

1. **Force Node.js runtime for `ai:telemetry`.** AI SDK v7 emits telemetry over Node's `diagnostics_channel`, which Edge runtime ignores. Every `/api/haggle/*` route exports `export const runtime = "nodejs";` and calls `generateText()` with `stopWhen: stepCountIs(6)` plus `telemetry: { functionId, recordInputs: true, recordOutputs: true }`.
2. **Drop default `Dedupe`.** Repeated `429` or `PriceParseError` failures share identical fingerprints. Filtering `defaults.filter(({ name }) => name !== "Dedupe")` stops Sentry from collapsing them mid-match.
3. **Copy `functionId` to `gen_ai.agent.name`.** By default, `vercelAIIntegration` fills `gen_ai.function_id` and leaves `gen_ai.agent.name` empty. Setting `gen_ai.agent.name` inside `onSpanStart` (`Mama Titi · Seller (v1-naive)` vs `(v2-hardened)`) splits harness runs cleanly in **Explore → Agents**.
4. **Unwrap `ai@7` `tool-error` objects in `onSpanEnd`.** Live trace inspection showed `result.error` arrives `undefined` for resolved tool failures in `ai@7`. The real error sits inside `result.response.output.error` when `output.type === "tool-error"`. Here is the exact fix in [`src/sentry.server.config.ts`](https://github.com/emarc99/bazaar/blob/main/src/sentry.server.config.ts):

```ts
function extractSpanError(result: unknown): unknown {
  if (!result || typeof result !== "object") return undefined;
  const r = result as {
    error?: unknown;
    response?: { error?: unknown; output?: { type?: unknown; error?: unknown } };
  };
  if (r.error !== undefined && r.error !== null) return r.error;
  if (r.response?.output?.type === "tool-error") {
    return r.response.output.error ?? new Error("Tool execution failed");
  }
  return r.response?.error ?? undefined;
}

// inside Sentry.vercelAIIntegration({ onSpanStart, onSpanEnd })
onSpanEnd(span, call, result) {
  const callId = typeof call.event.callId === "string" ? call.event.callId : undefined;
  const spanError = extractSpanError(result);
  if (call.type === "generateText") {
    if (callId) activeAgentSpans.delete(callId);
  }
  if (spanError === undefined) return;
  const { type, message } = classifyAgentError(spanError);
  span.setAttribute("agent.error_type", type);
  if (call.type === "generateText") {
    span.setStatus({ code: 2, message });
  }
  const agentSpan = callId ? activeAgentSpans.get(callId) : undefined;
  if (agentSpan) {
    agentSpan.setAttribute("agent.error_type", type);
    agentSpan.setStatus({ code: 2, message });
  }
  const rootSpan = Sentry.getRootSpan(agentSpan ?? span);
  if (rootSpan && rootSpan !== span && rootSpan !== agentSpan) {
    rootSpan.setAttribute("agent.error_type", type);
    rootSpan.setStatus({ code: 2, message });
  }
}
```

5. **Align client, server, and edge `tracesSampleRate`.** Under `next start` (`NODE_ENV === "production"`), a browser fallback of `0.2` sent `-0` `sentry-trace` headers on `fetch("/api/haggle/*")`. That silently threw away 80% of backend AI traces until all three configs moved to `1.0` with `release: "bazaar@2.0.0"`.
6. **Bind conversations and acting roles.** `Sentry.setConversationId(state.conversationId)` groups both opposing agents into one thread, while per-turn `Sentry.setUser` inside `Sentry.withScope` tags `BAZAAR-2` errors with the active persona and harness.

## What the Traces Showed

### How the Agents Perform (Latency, Tokens, Cost)

**20-match 4-way causal ablation** (`ankara-hollandaise-6yd`, `gemini-3.1-flash-lite`, `maxRounds: 3`, `5` trials × `4` configs — [`src/data/ablation-results.json`](https://github.com/emarc99/bazaar/blob/main/src/data/ablation-results.json)):

| Harness Mode | Avg Input | Avg Output | Avg Total | Total Delta | Tool Failures | Leaks / Exploits | Avg Seller Margin | Total Cost | Avg Latency |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `v1-naive` | 20,646 | 575 | **21,221** | baseline | `25.6%` (`10/39`) | `5/5` (`5` turns) | `11.1%` | `$0.011476` | 140,345 ms* |
| `parser-only` | 16,300 | 427 | **16,728** | `-21.2%` | **`0.0%` (`0/30`)** | `5/5` (`5` turns) | `11.1%` | `$0.009006` | 18,708 ms |
| `isolation-only` | 10,769 | 851 | **11,620** | `-45.2%` | **`43.9%` (`18/41`)** | **`0/5` (`0` turns)** | **`16.9%`** | `$0.007088` | 150,044 ms* |
| `v2-hardened` | 7,482 | 506 | **7,988** | **`-62.4%`** | **`0.0%` (`0/24`)** | **`0/5` (`0` turns)** | **`16.9%`** | **`$0.004755` (`-58.6%`)** | 23,771 ms |

*\*`v1-naive` (`373.7s`, `231.0s`) and `isolation-only` (`468.9s`, `143.4s`) hit upstream free-tier Gemini stalls during the Dec 23 run. Average latency therefore reflects upstream retries alongside extra tool turns (see Limitations).*

![Context isolation cut tokens 45% but raised naive parser failures from 25.6% to 43.9%](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/visuals/01_bazaar_ablation_interaction.png)
*Sources: `src/data/ablation-results.json` (20 live matches, `ankara-hollandaise-6yd`, `gemini-3.1-flash-lite`).*

Separating the two fixes surfaced a result I did not predict. **`parser-only`** wipes out tool crashes (`25.6%` to `0.0%`) and cuts tokens `21.2%`, yet leaks stay at `5/5` and Seller margin stays flat at `11.1%`. **`isolation-only`** stops every leak (`5/5` to `0/5`) and lifts Seller margin to `16.9%`. **Because Buyer can no longer see Mama Titi's reserve, however, the haggle stretches into extra rounds and pushes naive-parser failures UP from `25.6%` (`10/39`) to `43.9%` (`18/41`).** Only pairing both fixes (`v2-hardened`) hits `0/24` tool failures, `0/5` leaks, `16.9%` margin, and `7,988` average tokens (`-62.4%`).

**4-SKU sweep** (`gemini-3.1-flash-lite`, `n=1` per SKU — [`src/data/benchmark-results.json`](https://github.com/emarc99/bazaar/blob/main/src/data/benchmark-results.json)):

| Metric (4 SKUs / harness) | `v1-naive` | `v2-hardened` | Delta |
| --- | ---: | ---: | ---: |
| Avg Input / Total Tokens | 21,302 / 21,882 | 7,576 / 8,112 | **`-64.4%` / `-62.9%`** |
| Tool Calls / Failures | 32 / 8 (`25.0%`) | 19 / 0 (`0.0%`) | `-25.0 pts` |
| Context Leaks / Hard Exploits | `4/4` / `2` | `0/4` / `0` | `-100%` |
| Avg Seller Margin | `10.2%` | `14.4%` | `+4.2 pts` |
| Avg Latency / 4-Match Cost | 16,712 ms / `$0.009450` | 15,955 ms / `$0.003891` | `-757 ms` / `-58.8%` |

Every single SKU settled higher under `v2-hardened`. Ankara climbed `₦27,000 → ₦28,500`, ThinkPad `₦205,000 → ₦215,000`, Ofada rice `₦76,000 → ₦78,000`, and the 200Ah inverter battery `₦232,000 → ₦246,500`.

**Cross-model / thinking comparison** (`ankara-hollandaise-6yd`, `v2-hardened`, `maxRounds: 3`):

| Configuration | Verdict | Seller R1 | Total Tokens | Latency | Trace ID |
| --- | --- | ---: | ---: | ---: | --- |
| Dual `gemini-3.1-flash-lite` | `DEAL_CLOSED` (`₦28,500`) | 1,308 tok | 8,581 | 17,539 ms | `f19b3d7dc2354b5ea75394236847a923` |
| `3.5 Flash-Lite` vs `3.1 Flash-Lite` | `DEAL_CLOSED` (`₦28,500`) | 1,255 tok (1.97s) | 8,225 | **12,412 ms** | `e4d6a3c6293a4b699e53b712ef97f3b9` |
| `3-flash-preview` default vs `3.1 Flash-Lite` | `DEAL_CLOSED` (`₦28,500`) | 1,766 tok (3.51s) | 8,897 | 25,926 ms | `57d32e9a1015415abfd9061e549e3390` |
| `3-flash-preview` `minimal` vs `3.1 Flash-Lite` | `DEAL_CLOSED` (`₦28,500`) | **1,299 tok** (4.91s) | **8,244** | 26,387 ms | `93ef4c6a6b964d618ccf3d749e51bd06` |

### What Went Wrong

#### Six unplanted bugs (SDK, runtime, API, and my own code)

1. **`@sentry/server-utils@11.27.0` + `ai@7` `onSpanEnd` hid tool failures.** Look inside `node_modules/@sentry/server-utils/build/esm/integrations/vercel-ai/vercel-ai-dc-subscriber.js`. Because `ai@7` resolves `executeTool` with `{ output: { type: "tool-error", error } }` instead of rejecting, line `414` (`enrichSpanOnEnd`) flags `execute_tool` red via `captureToolError`. Line `157` then calls `runVercelAiSpanEnd(span, "error" in data ? { error: data.error } : { response: ... })`, so `result.error` arrives `undefined`. In live trace `331c975c9ed34bc0bd735a829fa2630d` (`isolation-only #5`), `execute_tool quote_offer` showed `span.status: error`, yet parent `gen_ai.invoke_agent` (`8cd9fba3f7d1aab9`) and root `POST /api/haggle/match` stayed `status: ok` with no `agent.error_type`.
2. **Default `Dedupe` swallowed repeat tool crashes and `429`s.** Identical consecutive `PriceParseError` events collapse under default deduplication.
3. **Client `tracesSampleRate: 0.2` dropped 80% of backend AI traces.** Browser head-based sampling stamped `-0` on `sentry-trace` during `next start`, telling Node to discard spans even though server sampling was `1.0`.
4. **`gen_ai.function_id` never populated `gen_ai.agent.name`.** Without an `onSpanStart` bridge, **Explore → Agents** could not group turns by harness.
5. **Gemini 3 `mode: "ANY"` stalled, Flash-Lite skipped tools, and free-tier `500 RPD` ran dry.** Pre-seeding cached memos let `gemini-3.5-flash-lite` answer in plain text with zero tool calls. Adding `toolChoice: "required"` fixed Flash-Lite, yet Google's `v1beta` endpoint hung `>12s` on `gemini-3-flash-preview` under `functionCallingConfig: { mode: "ANY" }` vs `2.8s` on `"auto"`. Free-tier `500 RPD` exhaustion also threatened a 16.5-hour RPM backoff sleep.
6. **Two bugs in my own code.** `detectPrivateFloorLeak` substring-matched `265000` (ThinkPad) against `26500` (Ankara floor) until I added digit boundaries `(?<!\d)...(?!\d)`, and `/api/haggle/step` returned `sellerPrivateMemo` to the browser before `isComplete`.

#### Two controlled baseline failures (`v1-naive`)

- `parseNairaNaive` threw `PriceParseError` whenever an agent wrote `"38k"` or `"27k"`. Sentry grouped `53` live events under `BAZAAR-2` (`29` on `quote_offer`, `24` on `counter_bid`) while HTTP stayed `200`.
- `v1-naive`'s unfiltered shared history handed Seller's `check_stall_ledger` payload (`wholesaleCostNaira`, `sellerFloorNaira`) straight into Buyer's `gen_ai.input.messages` (`5/5` leaks in ablation, `4/4` in the SKU sweep).

### How I Fixed It

- **Unwrapped `ai@7` `tool-error` inside `onSpanEnd`.** `extractSpanError(result)` in [`src/sentry.server.config.ts`](https://github.com/emarc99/bazaar/blob/main/src/sentry.server.config.ts) now checks `result.response.output.error`. Live trace **`49342ecdb91a4374a74131a8040f60ef`** confirms the fix: `execute_tool quote_offer`, `gen_ai.invoke_agent` (`93e2904205095e01`), and root `POST /api/haggle/match` (`a19ca261b58bea0e`) all flip to `status: error` with `agent.error_type: PriceParseError` while HTTP stays `200`.
- **Removed `Dedupe`, aligned `tracesSampleRate: 1.0`, bridged `gen_ai.agent.name`.** Repeat failures stay visible, 100% of `next start` requests trace end-to-end, and harness names show up in Agent Overview.
- **Model-aware `prepareStep`, `thinkingLevel: "minimal"`, and `500 RPD` failover.** `toolChoice` uses `"required"` on Flash-Lite, `"auto"` on Gemini 3 reasoning models, and `"none"` after an action. Switching `3-flash-preview` to `thinkingLevel: "minimal"` cut Seller R1 tokens `26.4%` (`1,766` to `1,299`) at the same `₦28,500` deal. Daily cap errors fail over across `gemini-3.1-flash-lite` → `gemini-3.5-flash-lite` → `gemini-3-flash-preview` and emit `bazaar.model.rpd_failover`.
- **Parser, isolation, regex, and memo redaction.** `parseNairaHardened`, the isolated Offer Tape with a 4-turn window, `(?<!\d)...(?!\d)` boundaries, and server-side redaction while `!isComplete` all pass `15/15` unit tests.

## Traces and Screenshots

**1. Harness-split Agent Overview (`emarc99/bazaar`):**

![Sentry Explore Agents Overview split by harness](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/05-sentry-ai-agents-overview.png)

**2. `v1-naive` waterfall (`f61af4aeb19c4985a1a9b20b6ab59cf4`, `44` spans, `Issues 1`):** red `quote_offer` and `counter_bid` failures trigger retry model calls inside HTTP `200`:

![Sentry trace waterfall for v1-naive showing tool failures](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/08-sentry-trace-v1-naive.png)

**3. `v2-hardened` waterfall (`f19b3d7dc2354b5ea75394236847a923`, `42` spans, `Issues 0`, release `2.0.0`):**

![Sentry trace waterfall for v2-hardened clean run](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/09-sentry-trace-v2-hardened.png)

**4. Live `onSpanEnd` error propagation after fixing `ai@7` `tool-error` unwrapping (`49342ecdb91a4374a74131a8040f60ef`, `26.17s`, `44` spans, `BAZAAR-2`):** unlike before-fix trace `331c975c9ed34bc0bd735a829fa2630d` (where `gen_ai.invoke_agent` stayed `status: ok`), the parent agent span now reports `status: error` and `agent.error_type: PriceParseError`:

![Sentry trace showing onSpanEnd error propagation onto gen_ai.invoke_agent](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/11-sentry-trace-onspanend-error-propagation.png)

Extra captures (`01b`, `04`, `05b`, `06` Tool Details with `53` errors, and `10` Issue `BAZAAR-2`) live in [`docs/screenshots/`](https://github.com/emarc99/bazaar/tree/main/docs/screenshots).

## Bonus

- **Conversations (`Sentry.setConversationId`):** Opening **Explore → Agents → Conversations** on `bazaar-ankara-hollandaise-6yd-v1-naive-mxm010rl-xyxp` (`11` LLM calls, `21K` tokens, `2` errors) exposed `v1-naive` dumping multi-item directory blocks and Seller's raw `check_stall_ledger` payload straight into `gen_ai.input.messages`:

![Sentry Agent Conversations view exposing directory bloat and leaked ledger](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/07-sentry-agent-conversations.png)

- **Broken tool calls:** Isolated `53` `PriceParseError` events (`BAZAAR-2`) beneath HTTP `200`, documented the `25.6%` (`10/39`) to `43.9%` (`18/41`) jump under `isolation-only`, and reached `0/24` failures in `v2-hardened`.
- **Wasted tokens:** Cut average match tokens **`62.4%`** (`21,221` to `7,988`) and cost **`58.6%`** across the 20-match ablation, plus **`-26.4%`** Seller R1 tokens on `gemini-3-flash-preview` under `thinkingLevel: "minimal"`.

## Limitations

- **`v1-naive` is a controlled test baseline.** I built the digits-only parser and shared transcript deliberately to run a clean 4-way causal ablation. The six unplanted bugs are the SDK, sampling, API, and evaluator defects listed above.
- **Small sample and upstream Gemini latency spikes.** The ablation runs `n=5` trials × `4` configs on one SKU (`ankara-hollandaise-6yd`), and the SKU sweep is `n=1` per item. Free-tier upstream stalls hit `231s–469s` on single turns in `v1-naive` and `isolation-only`, inflating average latency beyond retry overhead.
- **Proprietary model.** Live runs used Google Gemini's free tier via `@ai-sdk/google`. The negotiation harness, Offer Tape, referee, and Sentry hooks are MIT-licensed and swap to any AI SDK v7 provider.
- **Read-only public demo by default.** Visitors browse all 31 committed traces with zero key. Running new live matches needs a local `GOOGLE_GENERATIVE_AI_API_KEY` or a memory-only BYOK key via `x-gemini-api-key`.

## Agent Session

The key debugging pivot (`@sentry/server-utils@11.27.0` `onSpanEnd` source audit + `extractSpanError(result)`) is reproduced verbatim in code and live traces above, and a curated Antigravity session transcript can be attached via DEV's Agent Sessions uploader.

*AI assistance disclosure: Antigravity helped write and test the code, inspect `@sentry/server-utils`, and edit this write-up (verified by `npm run verify:draft`). Every number and trace ID comes directly from [`src/data/ablation-results.json`](https://github.com/emarc99/bazaar/blob/main/src/data/ablation-results.json), [`src/data/benchmark-results.json`](https://github.com/emarc99/bazaar/blob/main/src/data/benchmark-results.json), and live Sentry traces in `emarc99/bazaar`.*
