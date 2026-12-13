# BAZAAR — Balogun Market Multi-Agent Haggling Arena & Sentry Trace Lab

**BAZAAR** pits two opposing AI SDK v7 tool-calling agents against each other across real Lagos market stalls—**Mama Titi (Balogun Seller)** vs. **Tunde (Lagos Buyer)**, scored by an isolated **Escrow Referee**—while `@sentry/nextjs` v11 traces every turn, LLM generation, tool execution, error retry, log, metric, and shared `gen_ai.conversation.id` thread into Sentry (`emarc99/bazaar`).

> Built to instrument, expose, and fix multi-agent failure modes that single-agent chat demos miss: schema-induced tool retry storms, cross-party private context leakage, quadratic token bloat, Free Tier 15-RPM request amplification, and hidden reasoning-token latency spikes.

---

## Architecture

- **Next.js 16 + React 19 + Tailwind CSS v4** (Node.js Route Handlers under `/api/haggle/*` with `export const runtime = "nodejs"` so `@sentry/nextjs` instruments Node `diagnostics_channel`).
- **Vercel AI SDK v7 (`ai@7.1.5`) + Google Gemini (`@ai-sdk/google@4.0.139`)**: Multi-step `generateText` loops (`stopWhen: stepCountIs(6)`) using native tool calling (`check_stall_ledger`, `quote_offer`, `accept_buyer_bid`, `check_street_survey`, `counter_bid`, `accept_seller_quote`, `walk_away`).
- **Sentry Agent Monitoring (`@sentry/nextjs@11.27.0`)**:
  - `Sentry.vercelAIIntegration({ recordInputs: true, recordOutputs: true, onSpanStart })` in `src/sentry.server.config.ts` captures `gen_ai.invoke_agent`, `gen_ai.generate_content`, and `gen_ai.execute_tool` spans automatically without duplicate wrappers.
  - **SDK Bridge Discovery:** AI SDK v7 populates `gen_ai.function_id`, whereas Sentry Agent Monitoring groups by `gen_ai.agent.name`. Our `onSpanStart` hook copies `call.event.functionId` to `gen_ai.agent.name` on every `generateText` root span.
  - **Conversations Correlation:** `Sentry.setConversationId(match.conversationId)` binds Mama Titi, Tunde, and Human-vs-Seller turns into a single chronological conversation in **Sentry → Agents → Conversations**.
- **Two Selectable Agent Harnesses (`src/lib/market/party-view.ts` & `src/lib/agents/haggle-engine.ts`):**
  1. **`v1-naive`**: Re-injects the full catalog manifest + unfiltered cross-party tool ledger (`check_stall_ledger`) every turn (`O(N²)` input tokens), parses Naira via digits-only `parseNairaNaive` (`PriceParseError` on `"35k"` or `"₦35,000"`), and lacks server-side floor/budget guards.
  2. **`v2-hardened`**: Uses role-isolated **Offer Tape** + 4-turn sliding window, pre-seeded role-private memos (eliminating redundant ledger/survey tool round-trips), hardened `parseNairaHardened` supporting Lagos `k`/`m`/`₦`/comma shorthands, server-side floor/budget clamps, and Free Tier `Retry-After` RPM backoff (`runWithGeminiRateLimitBackoff`).

---

## Verified Live Sentry Telemetry (`emarc99/bazaar`)

Recorded live across all 4 Lagos catalog SKUs (`ankara-hollandaise-6yd`, `tokunbo-thinkpad-t480s`, `ofada-rice-50kg`, `inverter-battery-200ah`) via `npx tsx scripts/run-benchmark.ts` and persisted in [`src/data/benchmark-results.json`](src/data/benchmark-results.json).

### 1. Harness Comparison (`v1-naive` vs. `v2-hardened`, `gemini-3.5-flash-lite`)

| Metric (4 SKUs per harness) | `v1-naive` | `v2-hardened` | Delta |
| --- | ---: | ---: | ---: |
| Avg Input Tokens / Match | 18,842 | 7,399 | **-60.7%** |
| Avg Total Tokens / Match | 19,380 | 7,878 | **-59.3%** |
| Tool Calls / Failures | 33 / 9 failed | 16 / 0 failed | **27.3% → 0.0%** |
| Context Leak Turns / Exploits | 4 / 4 matches | 0 / 0 matches | **100% → 0%** |
| Avg Negotiation Latency | 8,752 ms | 7,076 ms | **-1,676 ms (-19.2%)** |
| Avg Seller Margin | 7.9% | 13.2% | **+5.3 pts** |
| Total Est. Cost (4 matches) | \$0.008398 | \$0.003725 | **-55.6%** |

### 2. Cross-Model Latency & Reasoning Benchmark (`ankara-hollandaise-6yd` · `v2-hardened`)

| Configuration | Verdict / Price | Tokens | Match Latency | Live Sentry Trace ID |
| --- | --- | ---: | ---: | --- |
| Dual `gemini-3.5-flash-lite` | `DEAL_CLOSED` (₦28,500) | 7,587 | 6,584 ms | `c46c7a3961c24f658644a5e62e86366c` |
| `3.5 Flash-Lite` vs `3.1 Flash-Lite` | `DEAL_CLOSED` (₦28,500) | 7,644 | 9,603 ms | `c409acbe04874494a7197eecb10defd4` |
| `3.8 Flash` default vs `3.5 Flash-Lite` (1 rd) | `NO_DEAL_TIMEOUT` | 3,673 | 106,705 ms | `9a73ee9a940f4407bb65b47e617bb263` |
| `3.8 Flash` `low` vs `3.5 Flash-Lite` (1 rd) | `NO_DEAL_TIMEOUT` | 2,304 | 94,855 ms | `b9d15722c295439bb291a2582c1eb209` |

### 3. Concrete Bugs Caught & Fixed via Sentry

1. **Lagos Naira Tool Parse Crash Loop (`BAZAAR-2`):** Sentry `explore` on `gen_ai.operation.type:tool` exposed `26.83%` failure rate on `quote_offer` and `23.53%` on `counter_bid` because `parseNairaNaive` rejected `"35k"` and `"₦35,000"`, forcing extra LLM retry steps. Fixed with `parseNairaHardened` (`0%` failure rate across all `v2-hardened` matches).
2. **Confidential Floor Leak in Sentry Conversations:** Inspecting `gen_ai.input.messages` inside shared `gen_ai.conversation.id` threads showed `v1-naive` dumping `check_stall_ledger` results (`wholesaleCostNaira`, `sellerFloorNaira`) straight into Tunde's Buyer prompt—letting Tunde pin every single `v1-naive` match (`4/4`) to Mama Titi's exact minimum floor (`₦26.5k`, `₦200k`, `₦73k`, `₦228k`). Fixed via role-isolated Offer Tape + server-side floor guard (`v2-hardened` closed at `₦28.5k`, `₦212k`, `₦77k`, `₦240k`).
3. **15-RPM Burst Exhaustion & Invalid `MINIMAL` Thinking Level (`BAZAAR-3`, resolved):** Uncached ledger calls + tool-parse retries burned ~11 requests in 8 seconds, tripping Google Free Tier's 15-RPM window (`retry in 21s`) before AI SDK's short retries could recover, while `gemini-3.8-flash` rejected `thinkingLevel: "minimal"`. Fixed by pre-seeding `v2-hardened` memos, switching `gemini-3.8-flash` UI/benchmark tuning to supported `"low"`, and adding `runWithGeminiRateLimitBackoff` with `maxRetries: 0` (proven live when match `b2f469a2f36545948883696e07aef23b` rode out a rate-limit cooldown cleanly with 0 errors).

---

## Local Setup & Reproduction

```bash
cp .env.example .env.local
# Populate NEXT_PUBLIC_SENTRY_DSN, SENTRY_DSN, and GOOGLE_GENERATIVE_AI_API_KEY in .env.local

npm install
npm test          # 13/13 unit tests (currency parser, party isolation, referee)
npm run typecheck # tsc --noEmit
npm run build     # Next.js production build with Sentry instrumentation
npm run dev       # Open http://localhost:3000
```

To re-run the full live Sentry benchmark against a local production server on port `3199`:

```bash
npx next start -H 127.0.0.1 -p 3199
# In a second terminal:
npx tsx scripts/run-benchmark.ts
```

Verify spans and conversations in Sentry CLI:

```bash
sentry explore emarc99/bazaar --dataset spans -F gen_ai.tool.name -F "count()" -F "failure_rate()" -q "gen_ai.operation.type:tool" --period 24h
sentry explore emarc99/bazaar --dataset spans -F gen_ai.agent.name -F "count()" -F "count_unique(gen_ai.conversation.id)" -q "gen_ai.operation.type:agent" --period 24h
sentry agent-conversation list emarc99/bazaar --period 24h
```
