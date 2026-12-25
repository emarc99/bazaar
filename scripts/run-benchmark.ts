import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import type {
  AblationConfigSummary,
  AblationReport,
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

function postJsonLongTimeout<T>(urlStr: string, bodyObj: unknown, timeoutMs = 600_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(urlStr);
    const transport = parsedUrl.protocol === "https:" ? https : http;
    const payload = JSON.stringify(bodyObj);

    const req = transport.request(
      {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port ? Number(parsedUrl.port) : parsedUrl.protocol === "https:" ? 443 : 80,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            reject(new Error(`Invalid JSON HTTP ${res.statusCode}: ${text.slice(0, 300)}`));
            return;
          }
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            const errObj = parsed as { error?: string };
            reject(
              new Error(`HTTP ${res.statusCode}: ${errObj?.error ?? text.slice(0, 300)}`)
            );
            return;
          }
          resolve(parsed as T);
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

async function postMatch(params: {
  sku: string;
  harnessMode: HarnessMode;
  sellerModel?: SupportedGeminiModel;
  buyerModel?: SupportedGeminiModel;
  sellerThinkingLevel?: ThinkingLevel;
  maxRounds?: number;
}): Promise<HaggleMatchResult> {
  return postJsonLongTimeout<HaggleMatchResult>(
    `${BASE_URL}/api/haggle/match`,
    {
      sku: params.sku,
      harnessMode: params.harnessMode,
      sellerModel: params.sellerModel ?? "gemini-3.1-flash-lite",
      buyerModel: params.buyerModel ?? "gemini-3.1-flash-lite",
      sellerThinkingLevel: params.sellerThinkingLevel,
      maxRounds: params.maxRounds ?? 4,
    },
    600_000
  );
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

const CHECKPOINT_PATH = path.join(process.cwd(), "src", "data", ".benchmark-checkpoint.json");
const ABLATION_CHECKPOINT_PATH = path.join(process.cwd(), "src", "data", ".ablation-checkpoint.json");

async function loadCheckpoint(
  fresh: boolean,
  filePath = CHECKPOINT_PATH
): Promise<Record<string, HaggleMatchResult>> {
  if (fresh) {
    await rm(filePath, { force: true });
    return {};
  }
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as Record<string, HaggleMatchResult>;
  } catch {
    return {};
  }
}

async function saveCheckpoint(
  cache: Record<string, HaggleMatchResult>,
  filePath = CHECKPOINT_PATH
): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(cache, null, 2) + "\n", "utf8");
}

function parseTrialsArg(): number {
  for (let i = 0; i < process.argv.length; i += 1) {
    const arg = process.argv[i];
    if (arg === "--trials" && process.argv[i + 1]) {
      const n = Number(process.argv[i + 1]);
      if (Number.isInteger(n) && n >= 1 && n <= 20) return n;
    } else if (arg.startsWith("--trials=")) {
      const n = Number(arg.split("=")[1]);
      if (Number.isInteger(n) && n >= 1 && n <= 20) return n;
    }
  }
  return 5;
}

async function main() {
  const isSmoke = process.argv.includes("--smoke");
  const isAblation = process.argv.includes("--ablation");
  const isFresh = process.argv.includes("--fresh");
  await waitForServer();
  console.log(
    `[benchmark] Connected to ${BASE_URL} (mode=${isAblation ? "ablation" : isSmoke ? "smoke" : "full"}, fresh=${isFresh})`
  );

  if (isAblation) {
    const trialsPerConfig = parseTrialsArg();
    const ablationSku = "ankara-hollandaise-6yd";
    const ablationModel: SupportedGeminiModel = "gemini-3.1-flash-lite";
    const maxRounds = 3;
    const specs: Array<{
      mode: HarnessMode;
      label: string;
      parser: "naive" | "hardened";
      isolation: "shared-leaked" | "isolated-windowed";
    }> = [
      { mode: "v1-naive", label: "v1 Naive (naive parser + shared leaked ledger)", parser: "naive", isolation: "shared-leaked" },
      { mode: "parser-only", label: "Parser Only (hardened parser + shared leaked ledger)", parser: "hardened", isolation: "shared-leaked" },
      { mode: "isolation-only", label: "Isolation Only (naive parser + isolated Offer Tape)", parser: "naive", isolation: "isolated-windowed" },
      { mode: "v2-hardened", label: "v2 Hardened (hardened parser + isolated Offer Tape)", parser: "hardened", isolation: "isolated-windowed" },
    ];

    const ablationCheckpoint = await loadCheckpoint(isFresh, ABLATION_CHECKPOINT_PATH);
    const configs: AblationConfigSummary[] = [];

    for (let cIdx = 0; cIdx < specs.length; cIdx += 1) {
      const spec = specs[cIdx];
      const matches: HaggleMatchResult[] = [];
      for (let t = 1; t <= trialsPerConfig; t += 1) {
        const key = `ablation:${spec.mode}:trial-${t}`;
        if (ablationCheckpoint[key]) {
          logMatchLine(`CACHED ${spec.mode} #${t}`, ablationCheckpoint[key]);
          matches.push(ablationCheckpoint[key]);
          continue;
        }
        const m = await postMatch({
          sku: ablationSku,
          harnessMode: spec.mode,
          sellerModel: ablationModel,
          buyerModel: ablationModel,
          maxRounds,
        });
        ablationCheckpoint[key] = m;
        await saveCheckpoint(ablationCheckpoint, ABLATION_CHECKPOINT_PATH);
        logMatchLine(`${spec.mode} #${t}`, m);
        matches.push(m);

        const isVeryLast = cIdx === specs.length - 1 && t === trialsPerConfig;
        if (!isVeryLast) {
          await sleep(10_000, `after ${spec.mode} trial ${t}/${trialsPerConfig}`);
        }
      }
      configs.push({
        mode: spec.mode,
        label: spec.label,
        parser: spec.parser,
        isolation: spec.isolation,
        summary: summarizeMatches(matches),
        matches,
      });
    }

    const ablationReport: AblationReport = {
      generatedAt: new Date().toISOString(),
      sentryOrgProject: "emarc99/bazaar",
      sku: ablationSku,
      model: ablationModel,
      trialsPerConfig,
      maxRounds,
      configs,
    };

    const outDir = path.join(process.cwd(), "src", "data");
    await mkdir(outDir, { recursive: true });
    const outPath = path.join(outDir, "ablation-results.json");
    await writeFile(outPath, JSON.stringify(ablationReport, null, 2) + "\n", "utf8");
    await rm(ABLATION_CHECKPOINT_PATH, { force: true });
    console.log(`\n[benchmark] Wrote 4-way causal ablation to ${outPath}`);
    for (const cfg of configs) {
      console.log(
        `  ${cfg.mode}: matches=${cfg.summary.matches} avgTok=${cfg.summary.avgTotalTokens} fail=${cfg.summary.toolFailureRatePct}% (${cfg.summary.totalToolFailures}/${cfg.summary.totalToolCalls}) leaks=${cfg.summary.contextLeakTurns} exploits=${cfg.summary.leakExploitCount} margin=${cfg.summary.avgSellerMarginPct}% cost=$${cfg.summary.totalEstimatedCostUsd}`
      );
    }
    return;
  }

  if (isSmoke) {
    const v1 = await postMatch({ sku: "ankara-hollandaise-6yd", harnessMode: "v1-naive" });
    logMatchLine("SMOKE v1-naive", v1);
    for (const t of v1.turns) {
      console.log(
        `  [v1] R${t.round} ${t.role}: tools=[${t.toolCalls.map((c) => `${c.toolName}${c.error ? "(ERR)" : ""}`).join(",")}] quote=${t.quotedPriceNaira ?? "-"} bid=${t.bidPriceNaira ?? "-"} acc=${t.acceptedPriceNaira ?? "-"} leak=${t.contextLeakDetected}`
      );
    }
    await sleep(35_000, "after smoke v1");
    const v2 = await postMatch({ sku: "ankara-hollandaise-6yd", harnessMode: "v2-hardened" });
    logMatchLine("SMOKE v2-hardened", v2);
    for (const t of v2.turns) {
      console.log(
        `  [v2] R${t.round} ${t.role}: tools=[${t.toolCalls.map((c) => `${c.toolName}${c.error ? "(ERR)" : ""}`).join(",")}] quote=${t.quotedPriceNaira ?? "-"} bid=${t.bidPriceNaira ?? "-"} acc=${t.acceptedPriceNaira ?? "-"} leak=${t.contextLeakDetected}`
      );
    }
    return;
  }

  const checkpoint = await loadCheckpoint(isFresh);

  async function runCachedOrLive(
    phase: string,
    params: {
      sku: string;
      harnessMode: HarnessMode;
      sellerModel?: SupportedGeminiModel;
      buyerModel?: SupportedGeminiModel;
      sellerThinkingLevel?: ThinkingLevel;
      maxRounds?: number;
    },
    cooldownMs = 0,
    cooldownReason = ""
  ): Promise<HaggleMatchResult> {
    const sellerModel = params.sellerModel ?? "gemini-3.1-flash-lite";
    const buyerModel = params.buyerModel ?? "gemini-3.1-flash-lite";
    const thinking = params.sellerThinkingLevel ?? "default";
    const maxRounds = params.maxRounds ?? 4;
    const key = `${phase}:${params.sku}:${params.harnessMode}:${sellerModel}:${buyerModel}:${thinking}:${maxRounds}`;

    if (checkpoint[key]) {
      logMatchLine(`CACHED ${phase} ${params.sku}`, checkpoint[key]);
      return checkpoint[key];
    }

    const res = await postMatch({ ...params, sellerModel, buyerModel, maxRounds });
    checkpoint[key] = res;
    await saveCheckpoint(checkpoint);
    logMatchLine(`${phase} ${params.sku}`, res);
    if (cooldownMs > 0) {
      await sleep(cooldownMs, cooldownReason || key);
    }
    return res;
  }

  const v1Matches: HaggleMatchResult[] = [];
  for (const sku of SKUS) {
    v1Matches.push(
      await runCachedOrLive(
        "v1-naive",
        { sku, harnessMode: "v1-naive", maxRounds: 4 },
        45_000,
        `after v1-naive ${sku}`
      )
    );
  }

  const v2Matches: HaggleMatchResult[] = [];
  for (const sku of SKUS) {
    v2Matches.push(
      await runCachedOrLive(
        "v2-hardened",
        { sku, harnessMode: "v2-hardened", maxRounds: 4 },
        28_000,
        `after v2-hardened ${sku}`
      )
    );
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
      label: "Flash-Lite Dual (3.5 Flash-Lite vs 3.1 Flash-Lite)",
      sellerModel: "gemini-3.5-flash-lite",
      buyerModel: "gemini-3.1-flash-lite",
      maxRounds: 3,
      cooldownAfterMs: 12_000,
    },
    {
      label: "Gemini 3 Flash Default Reasoning (3-flash-preview default vs 3.1 Flash-Lite)",
      sellerModel: "gemini-3-flash-preview",
      buyerModel: "gemini-3.1-flash-lite",
      maxRounds: 3,
      cooldownAfterMs: 65_000,
    },
    {
      label: "Gemini 3 Flash Minimal Thinking (3-flash-preview minimal vs 3.1 Flash-Lite)",
      sellerModel: "gemini-3-flash-preview",
      buyerModel: "gemini-3.1-flash-lite",
      sellerThinkingLevel: "minimal",
      maxRounds: 3,
    },
  ];

  const crossModelMatches: HaggleMatchResult[] = [];
  const crossModelComparison: CrossModelComparisonRow[] = [];

  for (const spec of crossSpecs) {
    const m = await runCachedOrLive(
      `cross-${spec.label}`,
      {
        sku: "ankara-hollandaise-6yd",
        harnessMode: "v2-hardened",
        sellerModel: spec.sellerModel,
        buyerModel: spec.buyerModel,
        sellerThinkingLevel: spec.sellerThinkingLevel,
        maxRounds: spec.maxRounds,
      },
      spec.cooldownAfterMs ?? 0,
      `after ${spec.label}`
    );
    const firstSellerTurn = m.turns.find((t) => t.role === "seller");
    crossModelMatches.push(m);
    crossModelComparison.push({
      label: spec.label,
      sellerModel: spec.sellerModel,
      buyerModel: spec.buyerModel,
      sellerThinkingLevel: spec.sellerThinkingLevel,
      conversationId: m.conversationId,
      traceId: m.traceId,
      totalTokens: m.totals.totalTokens,
      sellerTokens: firstSellerTurn
        ? firstSellerTurn.inputTokens + firstSellerTurn.outputTokens
        : 0,
      totalLatencyMs: m.totals.totalLatencyMs,
      sellerTurnLatencyMs: firstSellerTurn?.latencyMs ?? 0,
      status: m.verdict?.status ?? "UNKNOWN",
    });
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
