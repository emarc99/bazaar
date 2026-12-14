# BAZAAR — Balogun Market Multi-Agent Haggling Arena & Sentry Trace Lab

**BAZAAR** pits two opposing AI SDK v7 tool-calling agents against each other across real Lagos market stalls—**Mama Titi (Balogun Seller)** vs. **Tunde (Lagos Buyer)**, audited by a deterministic **Escrow Referee**—while `@sentry/nextjs` v11 traces every turn, LLM generation, tool execution, error retry, log, metric, and shared `gen_ai.conversation.id` thread into Sentry (`emarc99/bazaar`).

> Built to expose and fix adversarial multi-agent failure modes invisible under HTTP `200`: schema-induced tool retry storms, cross-party confidential floor leakage, quadratic directory bloat, silent 0-tool skips, Gemini 3 `mode: "ANY"` reasoning stalls, head-based `sentry-trace` sample drops, and `15 RPM` vs. `500 RPD` quota exhaustion.

---

## Architecture

- **Next.js 16 + React 19 + Tailwind CSS v4** (Node.js Route Handlers under `/api/haggle/*` with `export const runtime = "nodejs"` so `@sentry/nextjs` instruments Node `diagnostics_channel`).
- **Vercel AI SDK v7 (`ai@7.1.5`) + Google Gemini (`@ai-sdk/google@4.0.139`)**: Multi-step `generateText` loops (`stopWhen: stepCountIs(6)`) using native tool calling (`check_stall_ledger`, `quote_offer`, `accept_buyer_bid`, `check_street_survey`, `counter_bid`, `accept_seller_quote`, `walk_away`) with `prepareStep` action enforcement (`toolChoice: "required"` on Flash-Lite models; `toolChoice: "auto"` on Gemini 3 reasoning models where `mode: "ANY"` hangs, switching to `toolChoice: "none"` once a market offer settles).
- **Sentry Agent Monitoring (`@sentry/nextjs@11.27.0`)**:
  - `Sentry.vercelAIIntegration({ recordInputs: true, recordOutputs: true, onSpanStart })` in `src/sentry.server.config.ts` copies `call.event.functionId` to `gen_ai.agent.name` tagged per harness (`Mama Titi · Seller (v1-naive)` vs `(v2-hardened)`), while keeping `tracesSampleRate` at `1.0` on client/server/edge so browser-initiated `sentry-trace: ...-0` headers never silently drop backend AI spans.
  - **Conversations Correlation:** `Sentry.setConversationId(match.conversationId)` binds Mama Titi, Tunde, and Human-vs-Seller turns into one chronological thread under **Sentry → Explore → Agents**.
- **Two Selectable Agent Harnesses (`src/lib/market/party-view.ts` & `src/lib/agents/haggle-engine.ts`) — Identical Neutral Personas & Tool Schemas:**
  1. **`v1-naive`**: Re-injects the public multi-stall directory + unfiltered cross-party tool ledger (`check_stall_ledger` outputs containing Seller's confidential `wholesaleCostNaira` and `sellerFloorNaira`) every turn, parses Naira via digits-only `parseNairaNaive` (`PriceParseError` on `"38k"` or `"₦38,000"`), and omits server-side floor/budget guards.
  2. **`v2-hardened`**: Uses role-isolated **Offer Tape** + 4-turn sliding window, server-side `sellerPrivateMemo` caching (never returned to the browser while `!isComplete`), hardened `parseNairaHardened` (`k`/`m`/`₦`/comma normalization), non-throwing floor/budget clamps, `Retry-After`/503 transport backoff, and automatic `500 RPD` daily-quota failover (`bazaar.model.rpd_failover`).

---

## Verified Live Sentry Telemetry (`emarc99/bazaar`)

Recorded live across all 4 Lagos catalog SKUs (`ankara-hollandaise-6yd`, `tokunbo-thinkpad-t480s`, `ofada-rice-50kg`, `inverter-battery-200ah`) via `npx tsx scripts/run-benchmark.ts` and persisted in [`src/data/benchmark-results.json`](src/data/benchmark-results.json) (zero 0-tool turns across all `11/11` matches).

### 1. Harness Comparison (`v1-naive` vs. `v2-hardened`, `gemini-3.1-flash-lite`)

| Metric (4 SKUs per harness) | `v1-naive` | `v2-hardened` | Delta |
| --- | ---: | ---: | ---: |
| Avg Input Tokens / Match | 21,302 | 7,576 | **-64.4%** |
| Avg Total Tokens / Match | 21,882 | 8,112 | **-62.9%** |
| Tool Calls / Failures | 32 / 8 failed | 19 / 0 failed | **25.0% → 0.0%** |
| Context Leaks in `gen_ai.input.messages` | 4 / 4 matches (100%) | 0 / 4 matches (0%) | **-100.0%** |
| Hard `<=2%` Floor Exploits / Margin Compression | 2 exploits (`4/4` compressed) | 0 exploits | **2 → 0** |
| Avg Negotiation Latency | 16,712 ms | 15,955 ms | **-757 ms (-4.5%)** |
| Avg Seller Margin | 10.2% | 14.4% | **+4.2 pts** |
| Total Est. Cost (4 matches) | \$0.009450 | \$0.003891 | **-58.8%** |

### 2. Cross-Model Latency & Reasoning Benchmark (`ankara-hollandaise-6yd` · `v2-hardened` · `maxRounds: 3`)

| Configuration | Verdict / Price | Seller R1 | Total Tokens | Match Latency | Live Sentry Trace ID |
| --- | --- | ---: | ---: | ---: | --- |
| Dual `gemini-3.1-flash-lite` | `DEAL_CLOSED` (₦28,500) | 1,308 tok | 8,581 | 17,539 ms | `f19b3d7dc2354b5ea75394236847a923` |
| `3.5 Flash-Lite` vs `3.1 Flash-Lite` | `DEAL_CLOSED` (₦28,500) | 1,255 tok (1.97s) | 8,225 | 12,412 ms | `e4d6a3c6293a4b699e53b712ef97f3b9` |
| `gemini-3-flash-preview` default vs `3.1 Flash-Lite` | `DEAL_CLOSED` (₦28,500) | 1,766 tok (3.51s) | 8,897 | 25,926 ms | `57d32e9a1015415abfd9061e549e3390` |
| `gemini-3-flash-preview` `minimal` vs `3.1 Flash-Lite` | `DEAL_CLOSED` (₦28,500) | 1,299 tok (4.91s) | **8,244** | 26,387 ms | `93ef4c6a6b964d618ccf3d749e51bd06` |

### 3. Concrete Bugs Caught & Fixed via Sentry

1. **Organic Lagos Naira Tool Crash Loop (`BAZAAR-2`):** Sentry tool analytics isolated `53` `PriceParseError` failures (`29` on `quote_offer`, `24` on `counter_bid`) under shared neutral prompts because LLMs naturally format Naira as `"38k"` / `"27k"`, triggering retry steps inside `v1-naive`. Resolved in `v2-hardened` (`0 / 19` failures) via `parseNairaHardened`.
2. **Confidential Floor Leak via Cross-Party Tool History:** Replaying `v1-naive` threads showed Seller's `check_stall_ledger` payload leaking `wholesaleCostNaira` and `sellerFloorNaira` into Buyer's context (`4/4` matches leaked, driving `FLOOR_LEAK_EXPLOIT` on `ankara` `₦27k` & `inverter` `₦232k` and suppressing Seller prices across all `4/4` SKUs vs. `v2-hardened`: `₦28.5k`, `₦215k`, `₦78k`, `₦246.5k`). Fixed via role-isolated Offer Tape and server-only `sellerPrivateMemo` (`0/4` leaks).
3. **Gemini 3 `toolChoice: "required"` Hang, Head-Based Trace Drop, & Quota Failover:** Live telemetry caught `gemini-3-flash-preview` stalling >12s under `functionCallingConfig: { mode: "ANY" }` vs `2.8s` on `"auto"`, client `0.2` sampling dropping server spans on `next start`, and `gemini-3.5-flash-lite` exhausting its 500 RPD limit—all resolved and covered by `14/14` automated unit tests.

---

## Local Setup & Reproduction

```bash
cp .env.example .env.local
# Populate NEXT_PUBLIC_SENTRY_DSN, SENTRY_DSN, and GOOGLE_GENERATIVE_AI_API_KEY in .env.local

npm install
npm test          # 14/14 unit tests (currency parser, boundary leak detection, memo redaction, referee)
npm run typecheck # tsc --noEmit
npm run build     # Next.js production build with Sentry instrumentation
npm run dev       # Open http://localhost:3000
```

To re-run the checkpointed live Sentry benchmark on port `3199`:

```bash
npx next start -H 127.0.0.1 -p 3199
# In a second terminal:
npx tsx scripts/run-benchmark.ts --fresh
```
