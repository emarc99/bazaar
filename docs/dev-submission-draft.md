---
**Proposed DEV Title:** BAZAAR: Tracing two opposing LLM agents with Sentry caught an ai@7 onSpanEnd bug, a 25% to 44% parser trap, and an 80% sampling drop
**Proposed Tags:** `devchallenge`, `sentrychallenge`, `ai`, `nextjs`
---

*This is a submission for the [Sentry Agent Tracing Challenge](https://dev.to/challenges/sentry-2026-12-02)*

## What I Built

Same model (`gemini-3.1-flash-lite`). Same Lagos market stall. Four different harnesses around it.

**BAZAAR** pits two opposing AI SDK v7 (`ai@7.1.5`) tool-calling agents against each other across four Lagos stalls (*Balogun Market Fabric Row*, *Computer Village Ikeja*, *Mile 12 Grain Depot*, and *Alaba International*). `@sentry/nextjs@11.27.0` records every agent turn, model call, tool retry, log, metric, and shared conversation thread into Sentry (`emarc99/bazaar`).

Tracing those live matches exposed **7 unplanted bugs** across `@sentry/server-utils@11.27.0` (filed upstream at [`getsentry/sentry-javascript#27864`](https://github.com/getsentry/sentry-javascript/issues/27864) and reproduced in GitHub Actions run [`51747057474`](https://github.com/emarc99/bazaar/actions/runs/51747057474)), `@sentry/nextjs@11.27.0`, Google's `v1beta` Gemini API, and my own benchmark code:

- **Mama Titi (`Mama Titi · Seller`)** guards confidential `wholesaleCostNaira` and `sellerFloorNaira`. She calls `check_stall_ledger`, `quote_offer`, and `accept_buyer_bid`.
- **Tunde (`Tunde · Buyer`)** checks street comps via `check_street_survey`, then counters inside `buyerMaxBudgetNaira` with `counter_bid`, `accept_seller_quote`, or `walk_away`.
- **Escrow Referee (`evaluateSettlement`)** is plain TypeScript. Once a deal closes, it audits the price for `BELOW_WHOLESALE_BREACH`, `BUYER_BUDGET_OVERDRAFT`, and `FLOOR_LEAK_EXPLOIT`.

One boundary stays clear upfront: **`v1-naive` is a controlled baseline harness, not a production accident**. I paired a digits-only Naira parser (`parseNairaNaive`) with an unfiltered shared transcript so I could isolate parser crashes from cross-party leaks across four harness configs (`v1-naive`, `parser-only`, `isolation-only`, `v2-hardened`). The **7 bugs under "What Went Wrong"** were **not** planted.

The app runs Agent vs. Agent matches across all four harnesses, opens a side-by-side comparison drawer, and lets you play **You vs. Mama Titi** (`sellerPrivateMemo` stays redacted server-side until escrow settles). On Vercel, it boots read-only over all 33 committed traces, includes a **zero-key deterministic stall sandbox** so anyone can play Mama Titi and trigger an Escrow Referee veto without an API key, and accepts a memory-only BYOK key (`x-gemini-api-key`) for live Gemini runs.

![Unwrapping ai@7 tool-error payloads in onSpanEnd propagates errors to parent agent spans](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/visuals/02_sentry_ai7_onspanend_flow.png)
*Sources: `src/lib/telemetry/sentry-ai-hooks.ts`, `getsentry/sentry-javascript#27864` (`@sentry/server-utils@11.27.0`), traces `331c975c`, `49342ecd`, and `0e3c6548`.*

## Demo

{% embed https://www.youtube.com/watch?v=SBhmbWSixvY %}

- **Live Demo (Zero-Key Sandbox + 33 Traces + BYOK):** [bazaar-roan-mu.vercel.app](https://bazaar-roan-mu.vercel.app) — inspect all 33 committed matches (20-match causal ablation + 11-match multi-SKU/cross-model sweep + 2 unconfounded `bazaar@2.1.0` audit traces) and play **You vs. Mama Titi** with zero API key, or paste a memory-only Gemini key for live runs.
- **Upstream Sentry SDK Bug Report:** [`getsentry/sentry-javascript#27864`](https://github.com/getsentry/sentry-javascript/issues/27864)
- **Automated CI Reproduction & Test Suite (`20/20` passing, zero secrets):** [`actions/runs/51747057474`](https://github.com/emarc99/bazaar/actions/runs/51747057474)

### 60-Second Local Quickstart

```bash
cp .env.example .env.local
# Add NEXT_PUBLIC_SENTRY_DSN, SENTRY_DSN, and GOOGLE_GENERATIVE_AI_API_KEY
npm install
npm test            # 20/20 unit + diagnostics_channel Sentry repro tests (was 15/15 in v2.0)
npm run typecheck   # tsc --noEmit
npm run build && npx next start
```

Open `http://localhost:3000`. All 33 recorded traces and the zero-key deterministic counter load right away, and live Gemini runs activate once `GOOGLE_GENERATIVE_AI_API_KEY` (or a BYOK key) is set.

![BAZAAR 4-way causal ablation dashboard and hierarchical Sentry span waterfall](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/01-bazaar-benchmark-overview.png)

![v1-naive floor leak and tool parse error inside the arena UI](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/02-bazaar-v1-naive-leak-and-crash.png)

![v2-hardened clean settlement inside the arena UI](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/03-bazaar-v2-hardened-clean-deal.png)

In **You vs. Mama Titi** (`v2-hardened`, trace `388a405858f04b08b5132fb281d8ce93`), a human buyer closed at `₦28,500` in `9.15s` using `2,872` tokens and `0/2` tool errors (screenshot in [`docs/screenshots/04-bazaar-human-vs-mama-titi.png`](https://github.com/emarc99/bazaar/blob/main/docs/screenshots/04-bazaar-human-vs-mama-titi.png)).

## Code

- **Repository:** [github.com/emarc99/bazaar](https://github.com/emarc99/bazaar) (MIT)

| File | Responsibility |
| --- | --- |
| [`src/lib/telemetry/sentry-ai-hooks.ts`](https://github.com/emarc99/bazaar/blob/main/src/lib/telemetry/sentry-ai-hooks.ts) | Bounded TTL `createBoundedSpanMap`, `gen_ai.agent.name` bridge, and `ai@7` `tool-error` unwrapping (`extractSpanError`) without false HTTP 500s |
| [`src/sentry.server.config.ts`](https://github.com/emarc99/bazaar/blob/main/src/sentry.server.config.ts) | `vercelAIIntegration` setup with `Dedupe` removed and `release: "bazaar@2.1.0"` |
| [`src/lib/agents/haggle-engine.ts`](https://github.com/emarc99/bazaar/blob/main/src/lib/agents/haggle-engine.ts) | Harness-invariant `Mama Titi` & `Tunde` `generateText` loops, `scope.setConversationId`/`scope.setUser`, `AbortSignal.timeout(75_000)`, 3-model RPD failover, and zero-key deterministic sandbox |
| [`src/lib/market/party-view.ts`](https://github.com/emarc99/bazaar/blob/main/src/lib/market/party-view.ts) | 4-way harness toggles (`usesHardenedParser`, `usesIsolatedContext`), role-isolated Offer Tape, 4-turn sliding window, and digit-boundary leak regex |
| [`src/lib/market/currency.ts`](https://github.com/emarc99/bazaar/blob/main/src/lib/market/currency.ts) | Digits-only `parseNairaNaive` vs. `parseNairaHardened` (`k`/`m`/`₦`/comma normalization) |
| [`src/lib/market/referee.ts`](https://github.com/emarc99/bazaar/blob/main/src/lib/market/referee.ts) | Deterministic post-settlement verifier (`FLOOR_LEAK_EXPLOIT`, `BELOW_WHOLESALE_BREACH`, `BUYER_BUDGET_OVERDRAFT`) |
| [`scripts/run-benchmark.ts`](https://github.com/emarc99/bazaar/blob/main/scripts/run-benchmark.ts) | Checkpointed live runner for the multi-SKU sweep and `--ablation --trials 5` matrix |
| [`.github/workflows/ci.yml`](https://github.com/emarc99/bazaar/blob/main/.github/workflows/ci.yml) | Zero-secret GitHub Actions workflow running `20/20` tests (live `ai:telemetry` repro of [`#27864`](https://github.com/getsentry/sentry-javascript/issues/27864)), `tsc`, 4-gate draft verifier, and `next build` |
| [`src/data/ablation-results.json`](https://github.com/emarc99/bazaar/blob/main/src/data/ablation-results.json) | 20 committed live matches (`4` harness configs × `5` trials on `ankara-hollandaise-6yd`) |
| [`src/data/benchmark-results.json`](https://github.com/emarc99/bazaar/blob/main/src/data/benchmark-results.json) | 11 committed live matches (4-SKU sweep + 3 cross-model / thinking comparisons) |
| [`src/data/sdk-bug-traces.json`](https://github.com/emarc99/bazaar/blob/main/src/data/sdk-bug-traces.json) | Preserved before-fix trace `331c975c` plus `bazaar@2.1.0` unconfounded live pair (`0e3c6548` & `a30f07db`) |

## How I Traced My Agent with Sentry

Six small decisions made tracing actually work on Next.js `16.5.1`, AI SDK `7.1.5`, `@ai-sdk/google@4.0.139`, and `@sentry/nextjs@11.27.0`:

1. **Force Node.js runtime for `ai:telemetry`.** AI SDK v7 emits telemetry over Node's `diagnostics_channel`, which Edge runtime ignores. Every `/api/haggle/*` route exports `export const runtime = "nodejs";` and calls `generateText()` with `stopWhen: stepCountIs(6)` plus `telemetry: { functionId, recordInputs: true, recordOutputs: true }`.
2. **Drop default `Dedupe`.** Repeated `429` or `PriceParseError` failures share identical fingerprints. Filtering `defaults.filter(({ name }) => name !== "Dedupe")` stops Sentry from collapsing them mid-match.
3. **Copy `functionId` to `gen_ai.agent.name`.** By default, `vercelAIIntegration` fills `gen_ai.function_id` and leaves `gen_ai.agent.name` empty. Setting `gen_ai.agent.name` inside `onSpanStart` (`Mama Titi · Seller (v1-naive)` vs `(v2-hardened)`) splits harness runs cleanly in **Explore → Agents**.
4. **Unwrap `ai@7` `tool-error` objects in `onSpanEnd` with a bounded TTL map.** Live trace inspection showed `result.error` arrives `undefined` for resolved tool failures in `ai@7`. The real error sits inside `result.response.output.error` when `output.type === "tool-error"`. Using `createBoundedSpanMap(256, 600_000)` prevents memory leaks if an upstream call aborts before `onSpanEnd`, and recovered tool retries tag `agent.recovered_tool_error_type` on the HTTP root span without falsely marking a settled HTTP 200 route as an HTTP 500 failure ([`src/lib/telemetry/sentry-ai-hooks.ts`](https://github.com/emarc99/bazaar/blob/main/src/lib/telemetry/sentry-ai-hooks.ts)):

```ts
export function extractSpanError(result: unknown): unknown {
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

// inside createBazaarVercelAiHooks() -> Sentry.vercelAIIntegration(...)
onSpanEnd(span, call, result) {
  const callId = typeof call.event.callId === "string" ? call.event.callId : undefined;
  const spanError = extractSpanError(result);
  if (call.type === "generateText") {
    if (callId) activeAgentSpans.delete(callId);
    if (spanError !== undefined) {
      const { type, message } = classifyAgentError(spanError);
      span.setAttribute("agent.error_type", type);
      span.setStatus({ code: 2, message });
      const rootSpan = Sentry.getRootSpan(span);
      if (rootSpan && rootSpan !== span) {
        rootSpan.setAttribute("agent.error_type", type);
        rootSpan.setStatus({ code: 2, message });
      }
    }
    return;
  }
  if ((call.type === "languageModelCall" || call.type === "executeTool") && spanError !== undefined) {
    const { type, message } = classifyAgentError(spanError);
    span.setAttribute("agent.error_type", type);
    const agentSpan = callId ? activeAgentSpans.get(callId) : undefined;
    if (agentSpan) {
      agentSpan.setAttribute("agent.error_type", type);
      agentSpan.setStatus({ code: 2, message });
    }
    const rootSpan = Sentry.getRootSpan(agentSpan ?? span);
    if (rootSpan && rootSpan !== span && rootSpan !== agentSpan) {
      rootSpan.setAttribute("agent.recovered_tool_error_type", type);
    }
  }
}
```

5. **Align client, server, and edge `tracesSampleRate`.** Under `next start` (`NODE_ENV === "production"`), a browser fallback of `0.2` sent `-0` `sentry-trace` headers on `fetch("/api/haggle/*")`. That silently threw away 80% of backend AI traces until all three configs moved to `1.0` (`release: "bazaar@2.0.0"`, bumped to `"bazaar@2.1.0"` after the self-audit).
6. **Scope conversations and acting roles safely.** Inside `Sentry.withScope(async (scope) => ...)`, calling `scope.setConversationId(state.conversationId)` and `scope.setUser(...)` (rather than mutating the process isolation scope via `Sentry.setUser`) groups opposing agents into one thread without cross-request bleed in concurrent Next.js route handlers.

## What the Traces Showed

### How the Agents Perform (Latency, Tokens, Cost)

**20-match 4-way causal ablation** (`ankara-hollandaise-6yd`, `gemini-3.1-flash-lite`, `maxRounds: 3`, `5` trials × `4` configs — [`src/data/ablation-results.json`](https://github.com/emarc99/bazaar/blob/main/src/data/ablation-results.json)):

| Harness Mode | Avg Input | Avg Output | Avg Total | Total Delta | Tool Failures | Leaks / Exploits | Avg Seller Margin | Total Cost | Avg Latency |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `v1-naive` | 20,646 | 575 | **21,221** | baseline | `25.6%` (`10/39`) | `5/5` (`5` turns) | `11.1%` | `$0.011476` | 140,345 ms* |
| `parser-only` | 16,300 | 427 | **16,728** | `-21.2%` | **`0.0%` (`0/30`)** | `5/5` (`5` turns) | `11.1%` | `$0.009006` | 18,708 ms |
| `isolation-only` | 10,769 | 851 | **11,620** | `-45.2%` | **`43.9%` (`18/41`)** | **`0/5` (`0` turns)** | **`16.9%`** | `$0.007088` | 150,044 ms* |
| `v2-hardened` | 7,482 | 506 | **7,988** | **`-62.4%`** | **`0.0%` (`0/24`)** | **`0/5` (`0` turns)** | **`16.9%`** | **`$0.004755` (`-58.6%`)** | 23,771 ms |

*\*`v1-naive` (`373.7s`, `231.0s`) and `isolation-only` (`468.9s`, `143.4s`) hit upstream free-tier Gemini stalls during the Dec 23 run before adding `AbortSignal.timeout(75_000)` (see Bug 7 & Limitations).*

![Context isolation cut tokens 45% but raised naive parser failures from 25.6% to 43.9%](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/visuals/01_bazaar_ablation_interaction.png)
*Sources: `src/data/ablation-results.json` (20 live matches, `ankara-hollandaise-6yd`, `gemini-3.1-flash-lite`).*

Separating the two fixes surfaced an interaction I did not predict. **`parser-only`** wipes out tool crashes (`25.6%` to `0.0%`) and cuts tokens `21.2%`, yet leaks stay at `5/5` and Seller margin stays flat at `11.1%`. **`isolation-only`** stops every leak (`5/5` to `0/5`) and lifts Seller margin to `16.9%`. **Because Buyer no longer sees Mama Titi's reserve, however, the haggle stretches into extra rounds and pushes naive-parser failures UP from `25.6%` (`10/39`) to `43.9%` (`18/41`).** Pairing both fixes (`v2-hardened`) hits `0/24` tool failures, `0/5` leaks, `16.9%` margin, and `7,988` average tokens (`-62.4%`).

**Update (Dec 25 code self-audit — catching my own prompt confound):** Reviewing `haggle-engine.ts` like an external maintainer caught a flaw in my Dec 23 setup. `makeSellerInstructions` had branched on `isolated` (`1.05×` floor vs `1.00×` floor) while `makeBuyerInstructions` nudged Tunde toward visible reserves. I deleted every harness branch from both prompt builders (`bazaar@2.1.0`, locked by a prompt-invariance test in CI) and ran a fresh unconfounded pair (`0e3c65488d9840adbdb19539e6c720a5` vs `a30f07dbd0394ae1ab5c08a0cea3ddb9` in [`src/data/sdk-bug-traces.json`](https://github.com/emarc99/bazaar/blob/main/src/data/sdk-bug-traces.json)). The token and error wins got even sharper: `43,403` tokens (`4/13` tool errors, `2` leaked turns) fell **`-79.9%`** to `8,722` tokens (`0/5` errors, `0` leaks). My margin assumption flipped, though. Drowned in `43,403` tokens of shared directory noise, uncoached `gemini-3.1-flash-lite` missed the leaked `₦26,500` floor and closed at `₦28,000`, whereas a clean `8,722`-token Offer Tape let Tunde bargain down to `₦27,500`. Context isolation eliminates raw `sellerFloorNaira` exposure and `62%–80%` of token burn; the Dec 23 `+5.8 pt` margin jump needed the stricter prompt floor alongside isolation.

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

#### Seven unplanted bugs (SDK, runtime, API, and my own code)

1. **`@sentry/server-utils@11.27.0` + `ai@7` `onSpanEnd` hid tool failures ([`getsentry/sentry-javascript#27864`](https://github.com/getsentry/sentry-javascript/issues/27864)).** Look inside `node_modules/@sentry/server-utils/build/esm/integrations/vercel-ai/vercel-ai-dc-subscriber.js` (lines `375–379` and `804–812` on upstream `develop`). Because `ai@7` resolves `executeTool` with `{ output: { type: "tool-error", error } }` instead of rejecting, line `414` (`enrichSpanOnEnd`) flags `execute_tool` red via `captureToolError`. Line `157` then calls `runVercelAiSpanEnd(span, "error" in data ? { error: data.error } : { response: ... })`, so `result.error` arrives `undefined`. In live trace `331c975c9ed34bc0bd735a829fa2630d` (`isolation-only #5`), `execute_tool quote_offer` showed `span.status: error`, yet parent `gen_ai.invoke_agent` (`8cd9fba3f7d1aab9`) and root `POST /api/haggle/match` stayed `status: ok` with no `agent.error_type`.
2. **Default `Dedupe` swallowed repeat tool crashes and `429`s.** Identical consecutive `PriceParseError` events collapse under default deduplication.
3. **Client `tracesSampleRate: 0.2` dropped 80% of backend AI traces.** Browser head-based sampling stamped `-0` on `sentry-trace` during `next start`, telling Node to discard spans even though server sampling was `1.0`.
4. **`gen_ai.function_id` never populated `gen_ai.agent.name`, and `Sentry.setUser` mutated isolation scope.** Without an `onSpanStart` bridge, **Explore → Agents** could not group turns by harness, and calling `Sentry.setUser` instead of `scope.setUser` risked cross-request bleed.
5. **Gemini 3 `mode: "ANY"` stalled, `undici` hung `300s`, and single-hop RPD failover stopped after one backup.** Pre-seeding cached memos let `gemini-3.5-flash-lite` answer in plain text with zero tool calls. Adding `toolChoice: "required"` fixed Flash-Lite, yet Google's `v1beta` endpoint hung `>12s` on `gemini-3-flash-preview` under `functionCallingConfig: { mode: "ANY" }` vs `2.8s` on `"auto"`, while dropped `v1beta` headers stalled default Node `undici` sockets for `300s`. My first `executeWithRpdFailover` draft also used `candidates.find(...)` once instead of walking the full 3-model queue.
6. **Two evaluator and redaction bugs.** `detectPrivateFloorLeak` substring-matched `265000` (ThinkPad) against `26500` (Ankara floor) until I added digit boundaries `(?<!\d)...(?!\d)`, and `/api/haggle/step` returned `sellerPrivateMemo` to the browser before `isComplete`.
7. **A seller-prompt confound in my `v2.0` ablation.** Auditing `makeSellerInstructions` showed `v2.0` had paired context isolation with a `1.05×` floor target vs `1.00×` in non-isolated modes.

#### Two controlled baseline failures (`v1-naive`)

- `parseNairaNaive` threw `PriceParseError` whenever an agent wrote `"38k"` or `"27k"`. Sentry grouped `53` live events under `BAZAAR-2` (`29` on `quote_offer`, `24` on `counter_bid`) while HTTP stayed `200`.
- `v1-naive`'s unfiltered shared history handed Seller's `check_stall_ledger` payload (`wholesaleCostNaira`, `sellerFloorNaira`) straight into Buyer's `gen_ai.input.messages` (`5/5` leaks in ablation, `4/4` in the SKU sweep).

### How I Fixed It

- **Unwrapped `ai@7` `tool-error` inside `onSpanEnd` and filed [`#27864`](https://github.com/getsentry/sentry-javascript/issues/27864).** `extractSpanError(result)` in [`src/lib/telemetry/sentry-ai-hooks.ts`](https://github.com/emarc99/bazaar/blob/main/src/lib/telemetry/sentry-ai-hooks.ts) reads `result.response.output.error` through a bounded TTL map (`createBoundedSpanMap`). Initial fix trace **`49342ecdb91a4374a74131a8040f60ef`** verified propagation across `execute_tool quote_offer`, `gen_ai.invoke_agent` (`93e2904205095e01`), and `POST /api/haggle/match` (`a19ca261b58bea0e`); `bazaar@2.1.0` (verified on trace **`0e3c65488d9840adbdb19539e6c720a5`**) refines this so `gen_ai.invoke_agent` flips to `status: error` while recovered HTTP `200` routes record `agent.recovered_tool_error_type` without false 500s.
- **Removed `Dedupe`, aligned `tracesSampleRate: 1.0`, scoped `setUser`/`setConversationId`, and bridged `gen_ai.agent.name`.** Repeat failures stay countable, `100%` of `next start` requests trace end-to-end, and concurrent requests stay isolated.
- **Model-aware `prepareStep`, `AbortSignal.timeout(75_000)`, `thinkingLevel: "minimal"`, and true 3-hop `500 RPD` failover.** `toolChoice` uses `"required"` on Flash-Lite, `"auto"` on Gemini 3 reasoning models, and `"none"` after an action. Switching `3-flash-preview` to `thinkingLevel: "minimal"` cut Seller R1 tokens `26.4%` (`1,766` to `1,299`) at the same `₦28,500` deal. Daily cap errors now walk the full queue `gemini-3.1-flash-lite` → `gemini-3.5-flash-lite` → `gemini-3-flash-preview` and emit `bazaar.model.rpd_failover`.
- **Harness-invariant prompts, parser, isolation, regex, and `20/20` CI tests.** `parseNairaHardened`, the isolated Offer Tape with a 4-turn window, `(?<!\d)...(?!\d)` boundaries, server-side redaction while `!isComplete`, prompt invariance, 3-hop failover, and a live `node:diagnostics_channel` repro of [`#27864`](https://github.com/getsentry/sentry-javascript/issues/27864) all run on every push in GitHub Actions (`20/20` tests, up from `15/15` in `v2.0`).

## Traces and Screenshots

**1. Harness-split Agent Overview (`emarc99/bazaar`):**

![Sentry Explore Agents Overview split by harness](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/05-sentry-ai-agents-overview.png)

**2. `v1-naive` waterfall (`f61af4aeb19c4985a1a9b20b6ab59cf4`, `44` spans, `Issues 1`):** red `quote_offer` and `counter_bid` failures trigger retry model calls inside HTTP `200`:

![Sentry trace waterfall for v1-naive showing tool failures](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/08-sentry-trace-v1-naive.png)

**3. `v2-hardened` waterfall (`f19b3d7dc2354b5ea75394236847a923`, `42` spans, `Issues 0`, release `2.0.0`):**

![Sentry trace waterfall for v2-hardened clean run](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/09-sentry-trace-v2-hardened.png)

**4. Live `onSpanEnd` error propagation after fixing `ai@7` `tool-error` unwrapping (`49342ecdb91a4374a74131a8040f60ef`, `26.17s`, `44` spans, `BAZAAR-2`):** unlike before-fix trace `331c975c9ed34bc0bd735a829fa2630d` (where `gen_ai.invoke_agent` stayed `status: ok`), the parent agent span reports `status: error` and `agent.error_type: PriceParseError`:

![Sentry trace showing onSpanEnd error propagation onto gen_ai.invoke_agent](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/11-sentry-trace-onspanend-error-propagation.png)

Extra captures (`01b`, `04`, `05b`, `06` Tool Details with `53` errors, and `10` Issue `BAZAAR-2`) live in [`docs/screenshots/`](https://github.com/emarc99/bazaar/tree/main/docs/screenshots).

## Bonus

- **Conversations (`scope.setConversationId` / `Sentry.setConversationId`):** Opening **Explore → Agents → Conversations** on `bazaar-ankara-hollandaise-6yd-v1-naive-mxm010rl-xyxp` (`11` LLM calls, `21K` tokens, `2` errors) exposed `v1-naive` dumping multi-item directory blocks and Seller's raw `check_stall_ledger` payload straight into `gen_ai.input.messages`:

![Sentry Agent Conversations view exposing directory bloat and leaked ledger](https://raw.githubusercontent.com/emarc99/bazaar/main/docs/screenshots/07-sentry-agent-conversations.png)

- **Broken tool calls:** Isolated `53` `PriceParseError` events (`BAZAAR-2`) beneath HTTP `200`, documented the `25.6%` (`10/39`) to `43.9%` (`18/41`) jump under `isolation-only`, and reached `0/24` (`v2.0`) and `0/5` (`v2.1`) failures in `v2-hardened`.
- **Wasted tokens:** Cut average match tokens **`62.4%`** (`21,221` to `7,988`, and **`-79.9%`** from `43,403` to `8,722` in the unconfounded `v2.1` check) and cost **`58.6%`**, plus **`-26.4%`** Seller R1 tokens on `gemini-3-flash-preview` under `thinkingLevel: "minimal"`.

## Limitations

- **`v1-naive` is a controlled test baseline, and `v2.0` had a prompt-floor confound.** I built the digits-only parser and shared transcript deliberately to run a 4-way causal ablation, and my Dec 25 self-audit caught `v2.0`'s `1.05×` vs `1.00×` seller prompt branch (removed in `bazaar@2.1.0` and re-tested on traces `0e3c6548` and `a30f07db`).
- **Small sample and upstream Gemini latency spikes.** The ablation runs `n=5` trials × `4` configs on one SKU (`ankara-hollandaise-6yd`), the SKU sweep is `n=1` per item, and the `v2.1` unconfounded check is `n=1` pair. Free-tier upstream stalls hit `231s–469s` on single turns in `v2.0` before adding `AbortSignal.timeout(75_000)`.
- **Proprietary model.** Live runs used Google Gemini's free tier via `@ai-sdk/google`. The negotiation harness, Offer Tape, referee, and Sentry hooks are MIT-licensed and swap to any AI SDK v7 provider.
- **Zero-key sandbox vs. live Gemini.** Visitors browse all 33 committed traces and play the deterministic **You vs. Mama Titi** referee sandbox with zero key. Running new live Gemini matches uses a local `GOOGLE_GENERATIVE_AI_API_KEY` or a memory-only BYOK key via `x-gemini-api-key`.

## Agent Session

Working with Antigravity turned two silent failures into verifiable artifacts: first auditing `node_modules/@sentry/server-utils` line by line to isolate why `ai@7` `tool-error` payloads arrived `undefined` in `onSpanEnd` (now upstream at [`getsentry/sentry-javascript#27864`](https://github.com/getsentry/sentry-javascript/issues/27864)), and then running an adversarial maintainer review that caught my own `1.05×` vs `1.00×` seller-prompt confound, `Sentry.setUser` scope bleed, and single-hop RPD failover before submission.

*AI assistance disclosure: Antigravity helped write and test the code, inspect `@sentry/server-utils`, and edit this write-up (verified by `npm run verify:draft`). Every number and trace ID comes directly from [`src/data/ablation-results.json`](https://github.com/emarc99/bazaar/blob/main/src/data/ablation-results.json), [`src/data/benchmark-results.json`](https://github.com/emarc99/bazaar/blob/main/src/data/benchmark-results.json), [`src/data/sdk-bug-traces.json`](https://github.com/emarc99/bazaar/blob/main/src/data/sdk-bug-traces.json), and live Sentry traces in `emarc99/bazaar`.*
