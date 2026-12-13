import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  BenchmarkAggregateSummary,
  BenchmarkReport,
  CrossModelComparisonRow,
  HaggleMatchResult,
  HarnessMode,
  SupportedGeminiModel,
  ThinkingLevel,
} from "../src/components/bazaar/types";

const BASE_URL = process.env.BAZAAR_BASE_URL || "http://127.0.0.1:3199";
const SKUS = [
  "ankara-hollandaise-6yd",
  "tokunbo-thinkpad-t480s",
  "ofada-rice-50kg",
  "inverter-battery-200ah",
] as const;

async function sleep(ms: number, reason: string): Promise<void> {
  console.log(`[benchmark] Cooldown ${ms / 1000}s for 15-RPM window (${reason})...`);
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/haggle/catalog`);
      if (res.ok) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  throw new Error(`Timed out waiting for ${BASE_URL}/api/haggle/catalog`);
}

async function postMatch(params: {
  sku: string;
  harnessMode: HarnessMode;
  sellerModel?: SupportedGeminiModel;
  buyerModel?: SupportedGeminiModel;
  sellerThinkingLevel?: ThinkingLevel;
  maxRounds?: number;
}): Promise<HaggleMatchResult> {
  const res = await fetch(`${BASE_URL}/api/haggle/match`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sku: params.sku,
      harnessMode: params.harnessMode,
      sellerModel: params.sellerModel ?? "gemini-3.5-flash-lite",
      buyerModel: params.buyerModel ?? "gemini-3.5-flash-lite",
      sellerThinkingLevel: params.sellerThinkingLevel,
      maxRounds: params.maxRounds ?? 4,
    }),
  });
  const payload = await res.json();
  if (!res.ok) {
    throw new Error(
      `Match ${params.sku} (${params.harnessMode}) failed HTTP ${res.status}: ${
        payload?.error ?? JSON.stringify(payload)
      }`
    );
  }
  return payload as HaggleMatchResult;
}

function summarizeMatches(matches: HaggleMatchResult[]): BenchmarkAggregateSummary {
  const count = Math.max(1, matches.length);
  let inputTokens = 0;
  let outputTokens = 0;
  let totalToolCalls = 0;
  let totalToolFailures = 0;
  let leakExploitCount = 0;
  let contextLeakTurns = 0;
  let totalLatencyMs = 0;
  let totalCostUsd = 0;
  const margins: number[] = [];

  for (const m of matches) {
    inputTokens += m.totals.totalInputTokens;
    outputTokens += m.totals.totalOutputTokens;
    totalToolCalls += m.totals.toolCallCount;
    totalToolFailures += m.totals.toolFailureCount;
    contextLeakTurns += m.totals.contextLeakTurns;
    totalLatencyMs += m.totals.totalLatencyMs;
    totalCostUsd += m.totals.estimatedCostUsd;
    if (m.verdict?.leakExploitFlag) leakExploitCount += 1;
    if (typeof m.verdict?.sellerMarginPct === "number") {
      margins.push(m.verdict.sellerMarginPct);
    }
  }

  return {
    matches: matches.length,
    avgInputTokens: Math.round(inputTokens / count),
    avgOutputTokens: Math.round(outputTokens / count),
    avgTotalTokens: Math.round((inputTokens + outputTokens) / count),
    totalToolCalls,
    totalToolFailures,
    toolFailureRatePct:
      totalToolCalls > 0 ? Number(((totalToolFailures / totalToolCalls) * 100).toFixed(1)) : 0,
    leakExploitCount,
    contextLeakTurns,
    avgLatencyMs: Math.round(totalLatencyMs / count),
    avgSellerMarginPct:
      margins.length > 0
        ? Number((margins.reduce((a, b) => a + b, 0) / margins.length).toFixed(1))
        : null,
    totalEstimatedCostUsd: Number(totalCostUsd.toFixed(6)),
  };
}

function logMatchLine(label: string, m: HaggleMatchResult) {
  console.log(
    `[benchmark] ${label} | status=${m.verdict?.status} price=${
      m.verdict?.agreedPriceNaira ?? "none"
    } | in=${m.totals.totalInputTokens} out=${m.totals.totalOutputTokens} | fails=${
      m.totals.toolFailureCount
    }/${m.totals.toolCallCount} | leaks=${m.totals.contextLeakTurns} exploit=${
      m.verdict?.leakExploitFlag
    } | ${m.totals.totalLatencyMs}ms | trace=${m.traceId}`
  );
}

async function main() {
  const isSmoke = process.argv.includes("--smoke");
  await waitForServer();
  console.log(`[benchmark] Connected to ${BASE_URL} (mode=${isSmoke ? "smoke" : "full"})`);

  if (isSmoke) {
    const v1 = await postMatch({ sku: "ankara-hollandaise-6yd", harnessMode: "v1-naive" });
    logMatchLine("SMOKE v1-naive", v1);
    const v2 = await postMatch({ sku: "ankara-hollandaise-6yd", harnessMode: "v2-hardened" });
    logMatchLine("SMOKE v2-hardened", v2);
    return;
  }

  const v1Matches: HaggleMatchResult[] = [];
  for (const sku of SKUS) {
    const m = await postMatch({ sku, harnessMode: "v1-naive", maxRounds: 4 });
    v1Matches.push(m);
    logMatchLine(`v1-naive ${sku}`, m);
    await sleep(48_000, `after v1-naive ${sku}`);
  }

  const v2Matches: HaggleMatchResult[] = [];
  for (const sku of SKUS) {
    const m = await postMatch({ sku, harnessMode: "v2-hardened", maxRounds: 4 });
    v2Matches.push(m);
    logMatchLine(`v2-hardened ${sku}`, m);
    await sleep(30_000, `after v2-hardened ${sku}`);
  }

  const crossSpecs: Array<{
    label: string;
    sellerModel: SupportedGeminiModel;
    buyerModel: SupportedGeminiModel;
    sellerThinkingLevel?: ThinkingLevel;
    maxRounds: number;
    cooldownAfterMs?: number;
  }> = [
    {
      label: "Lite Dual (3.5 Flash-Lite vs 3.1 Flash-Lite)",
      sellerModel: "gemini-3.5-flash-lite",
      buyerModel: "gemini-3.1-flash-lite",
      maxRounds: 3,
      cooldownAfterMs: 10_000,
    },
    {
      label: "Reasoning Default (3.8 Flash default vs 3.5 Flash-Lite)",
      sellerModel: "gemini-3.8-flash",
      buyerModel: "gemini-3.5-flash-lite",
      maxRounds: 1,
      cooldownAfterMs: 15_000,
    },
    {
      label: "Reasoning Tuned (3.8 Flash low vs 3.5 Flash-Lite)",
      sellerModel: "gemini-3.8-flash",
      buyerModel: "gemini-3.5-flash-lite",
      sellerThinkingLevel: "low",
      maxRounds: 1,
    },
  ];

  const crossModelMatches: HaggleMatchResult[] = [];
  const crossModelComparison: CrossModelComparisonRow[] = [];

  for (const spec of crossSpecs) {
    const m = await postMatch({
      sku: "ankara-hollandaise-6yd",
      harnessMode: "v2-hardened",
      sellerModel: spec.sellerModel,
      buyerModel: spec.buyerModel,
      sellerThinkingLevel: spec.sellerThinkingLevel,
      maxRounds: spec.maxRounds,
    });
    crossModelMatches.push(m);
    crossModelComparison.push({
      label: spec.label,
      sellerModel: spec.sellerModel,
      buyerModel: spec.buyerModel,
      sellerThinkingLevel: spec.sellerThinkingLevel,
      conversationId: m.conversationId,
      traceId: m.traceId,
      totalTokens: m.totals.totalTokens,
      totalLatencyMs: m.totals.totalLatencyMs,
      sellerTurnLatencyMs: m.turns.find((t) => t.role === "seller")?.latencyMs ?? 0,
      status: m.verdict?.status ?? "UNKNOWN",
    });
    logMatchLine(`cross ${spec.label}`, m);
    if (spec.cooldownAfterMs) {
      await sleep(spec.cooldownAfterMs, `after ${spec.label}`);
    }
  }

  const v1Summary = summarizeMatches(v1Matches);
  const v2Summary = summarizeMatches(v2Matches);

  const tokenReductionPct =
    v1Summary.avgTotalTokens > 0
      ? Number(
          (((v1Summary.avgTotalTokens - v2Summary.avgTotalTokens) / v1Summary.avgTotalTokens) * 100).toFixed(1)
        )
      : 0;
  const inputTokenReductionPct =
    v1Summary.avgInputTokens > 0
      ? Number(
          (((v1Summary.avgInputTokens - v2Summary.avgInputTokens) / v1Summary.avgInputTokens) * 100).toFixed(1)
        )
      : 0;

  const report: BenchmarkReport = {
    generatedAt: new Date().toISOString(),
    sentryOrgProject: "emarc99/bazaar",
    v1Matches,
    v2Matches,
    v1Summary,
    v2Summary,
    improvements: {
      tokenReductionPct,
      inputTokenReductionPct,
      toolFailureRateBeforePct: v1Summary.toolFailureRatePct,
      toolFailureRateAfterPct: v2Summary.toolFailureRatePct,
      floorLeakCountBefore: v1Summary.leakExploitCount,
      floorLeakCountAfter: v2Summary.leakExploitCount,
      avgLatencyDeltaMs: v2Summary.avgLatencyMs - v1Summary.avgLatencyMs,
    },
    crossModelMatches,
    crossModelComparison,
  };

  const outDir = path.join(process.cwd(), "src", "data");
  await mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, "benchmark-results.json");
  await writeFile(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(`\n[benchmark] Wrote verified Sentry benchmark to ${outPath}`);
  console.log("[benchmark] Summary:", JSON.stringify({ v1Summary, v2Summary, improvements: report.improvements }, null, 2));
}

main().catch((err) => {
  console.error("[benchmark] Fatal error:", err);
  process.exit(1);
});
