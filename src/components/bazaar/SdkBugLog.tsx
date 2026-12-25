"use client";

import { ArrowRight, Bug } from "lucide-react";

interface SdkBugLogProps {
  onLoadTraceByPrefix: (tracePrefix: string) => void;
}

const BUGS: Array<{
  num: string;
  tag: string;
  title: string;
  where: string;
  whatBroke: string;
  fix: string;
  tracePrefix?: string;
  traceLabel?: string;
  externalUrl?: string;
  externalLabel?: string;
}> = [
  {
    num: "01",
    tag: "@sentry/server-utils@11.27.0",
    title: "ai@7 tool-error silently dropped in onSpanEnd",
    where: "vercel-ai-dc-subscriber.ts:375-379, 804-812 · src/lib/telemetry/sentry-ai-hooks.ts",
    whatBroke:
      "AI SDK v7 resolves executeTool with { output: { type: 'tool-error', error } } instead of rejecting. enrichSpanOnEnd marked execute_tool errored, but runVercelAiSpanEnd checked only 'error' in data — passing result.error === undefined to onSpanEnd and leaving parent gen_ai.invoke_agent at status: ok.",
    fix:
      "Added extractSpanError(result) + bounded TTL span map to propagate status: error + agent.error_type onto gen_ai.invoke_agent while recording agent.recovered_tool_error_type on recovered HTTP 200 root spans without false 500s.",
    tracePrefix: "331c975c",
    traceLabel: "Inspect before-fix trace 331c975c",
    externalUrl: "https://github.com/getsentry/sentry-javascript/issues/27864",
    externalLabel: "getsentry/sentry-javascript#27864 ↗",
  },
  {
    num: "02",
    tag: "@sentry/nextjs@11.27.0",
    title: "Default Dedupe collapses identical 429 & parse errors",
    where: "src/sentry.server.config.ts",
    whatBroke:
      "Back-to-back identical PriceParseError or Gemini 429 events share the same fingerprint and can be silently collapsed by Sentry's default Dedupe integration.",
    fix:
      "Filtered defaults.filter(({ name }) => name !== 'Dedupe') so repeated tool crashes and rate-limit events remain countable in Issues.",
  },
  {
    num: "03",
    tag: "Next.js 16 production",
    title: "Client tracesSampleRate: 0.2 dropped 80% of server AI spans",
    where: "src/instrumentation-client.ts · src/sentry.server.config.ts",
    whatBroke:
      "In next start (NODE_ENV=production), browser-initiated fetch('/api/haggle/*') calls carried unsampled sentry-trace: ...-0 headers, causing Node to discard 80% of backend AI traces despite server sampling set to 1.0.",
    fix:
      "Aligned client, server, and edge fallback sampling to 1.0 with release: 'bazaar@2.1.0' for 100% trace continuity.",
  },
  {
    num: "04",
    tag: "Sentry AI Agents UI",
    title: "functionId mapped to gen_ai.function_id, not gen_ai.agent.name",
    where: "src/lib/telemetry/sentry-ai-hooks.ts (onSpanStart)",
    whatBroke:
      "vercelAIIntegration leaves gen_ai.agent.name blank when telemetry.functionId is passed, preventing clean per-harness splits in Explore → Agents.",
    fix:
      "Bridged call.event.functionId into gen_ai.agent.name inside onSpanStart and scoped setUser/setConversationId onto the active Sentry.withScope instance.",
  },
  {
    num: "05",
    tag: "Google Gemini v1beta API",
    title: "toolChoice: 'required' stalls >12s on Gemini 3 + 500 RPD cap",
    where: "src/lib/agents/haggle-engine.ts (prepareStep & executeWithRpdFailover)",
    whatBroke:
      "Flash-Lite skipped tool calls when memos were pre-seeded, yet forcing toolChoice: 'required' (mode: 'ANY') stalled >12s on gemini-3-flash-preview vs 2.88s on 'auto'. Free-tier 500 RPD caps also stalled retry backoff.",
    fix:
      "Model-aware prepareStep ('required' on Flash-Lite, 'auto' on Gemini 3 reasoning models, 'none' post-action) + multi-hop 3-model RPD failover logging bazaar.model.rpd_failover.",
    tracePrefix: "93ef4c6a",
    traceLabel: "Inspect 3-flash-preview minimal trace",
  },
  {
    num: "06",
    tag: "Evaluator & Route Security",
    title: "265000 substring false positive & mid-match memo leak",
    where: "src/lib/market/party-view.ts · src/app/api/haggle/step/route.ts",
    whatBroke:
      "detectPrivateFloorLeak matched '265000' (ThinkPad) against '26500' (Ankara floor), and /api/haggle/step initially returned sellerPrivateMemo to the browser while a human match was still open.",
    fix:
      "Switched leak matching to digit boundaries (?<!\\d)...(?!\\d) and redacted wholesaleCostNaira, sellerFloorNaira, and sellerPrivateMemo server-side until isComplete.",
    tracePrefix: "f19b3d7d",
    traceLabel: "Inspect clean v2-hardened trace",
  },
  {
    num: "07",
    tag: "bazaar@2.1.0 Self-Audit",
    title: "v2.0 seller-prompt floor confound & 300s undici socket hang",
    where: "src/lib/agents/haggle-engine.ts · src/data/sdk-bug-traces.json",
    whatBroke:
      "Auditing our own v2.0 ablation revealed makeSellerInstructions branched on isolated (1.05x vs 1.00x floor) and default Node undici waited 300s when Gemini v1beta stalled mid-turn.",
    fix:
      "Made prompts 100% harness-invariant (enforced by CI Test 16) + added AbortSignal.timeout(75_000). Re-testing live (0e3c6548 vs a30f07db) cut tokens 79.9% (43,403 → 8,722) and errors 4/13 → 0/5 while proving uncoached Flash-Lite missed the leaked floor in 43k-token noise.",
    tracePrefix: "a30f07db",
    traceLabel: "Inspect v2.1 unconfounded trace a30f07db",
  },
];

export function SdkBugLog({ onLoadTraceByPrefix }: SdkBugLogProps) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#c8553d] font-semibold">
            Unplanted Engineering Findings · Zero Planted Theater
          </span>
          <h2
            className="text-3xl text-[#162436] mt-0.5"
            style={{ fontFamily: "var(--font-serif)" }}
          >
            7 Real SDK, Runtime, API &amp; Self-Audit Bugs Caught
          </h2>
        </div>
        <span className="font-mono text-[11px] text-[#5b6478]">
          Separate from the controlled v1-naive baseline harness
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {BUGS.map((bug) => (
          <article
            key={bug.num}
            className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-5 shadow-xs flex flex-col justify-between gap-3"
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold text-[#c8553d]">
                  <Bug className="w-3.5 h-3.5" />
                  BUG {bug.num}
                </span>
                <span className="rounded-md border border-[#6c5fc7]/25 bg-[#6c5fc7]/10 px-2 py-0.5 font-mono text-[10px] text-[#6c5fc7] whitespace-nowrap">
                  {bug.tag}
                </span>
              </div>

              <h3 className="text-base font-semibold text-[#162436] leading-snug">
                {bug.title}
              </h3>

              <div className="font-mono text-[10px] text-[#5b6478] bg-[#f6efe2]/75 border border-[#e3d8c5] rounded px-2 py-1 truncate">
                {bug.where}
              </div>

              <p className="text-xs text-[#5b6478] leading-relaxed">
                <strong className="text-[#162436]">What broke:</strong> {bug.whatBroke}
              </p>

              <p className="text-xs text-[#162436] leading-relaxed">
                <strong className="text-[#1f7a6b]">Fix:</strong> {bug.fix}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {bug.tracePrefix && bug.traceLabel && (
                <button
                  type="button"
                  onClick={() => onLoadTraceByPrefix(bug.tracePrefix as string)}
                  className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#162436] hover:text-[#c8553d] transition-colors cursor-pointer"
                >
                  <span>{bug.traceLabel}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
              {bug.externalUrl && bug.externalLabel && (
                <a
                  href={bug.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-[#6c5fc7]/35 bg-[#6c5fc7]/[0.07] hover:bg-[#6c5fc7]/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#6c5fc7] transition-colors"
                >
                  {bug.externalLabel}
                </a>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
