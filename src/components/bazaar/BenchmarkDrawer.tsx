"use client";

import { Activity, Eye } from "lucide-react";
import {
  formatNairaUi,
  type AblationReport,
  type BenchmarkReport,
  type HaggleMatchResult,
} from "./types";

interface BenchmarkDrawerProps {
  benchmark: BenchmarkReport | null;
  ablation?: AblationReport | null;
  onLoadMatch: (match: HaggleMatchResult) => void;
}

export function BenchmarkDrawer({ benchmark, ablation, onLoadMatch }: BenchmarkDrawerProps) {
  if (!benchmark) {
    return (
      <section className="rounded-xl border border-[#e4dccf] bg-[#fffdf8] p-5 shadow-xs">
        <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[#5b6478]">
          <Activity className="w-3.5 h-3.5 text-[#d95d39]" />
          <span>Verified Sentry Trace Benchmark (`emarc99/bazaar`)</span>
        </div>
        <p className="mt-2 text-sm text-[#5b6478]">
          Live <code>src/data/benchmark-results.json</code> snapshot not yet recorded. Run{" "}
          <code>npx tsx scripts/run-benchmark.ts</code> to populate cross-harness and cross-model
          Sentry telemetry.
        </p>
      </section>
    );
  }

  const { v1Summary, v2Summary, improvements } = benchmark;

  return (
    <section className="rounded-xl border border-[#e4dccf] bg-[#fffdf8] p-4 sm:p-5 shadow-xs space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#e4dccf]">
        <div>
          <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#d95d39]">
            Verified Sentry Telemetry Snapshot · {benchmark.sentryOrgProject}
          </span>
          <h2 className="text-2xl text-[#14213d]" style={{ fontFamily: "var(--font-serif)" }}>
            v1 Naive vs. v2 Hardened &amp; Cross-Model Trace Benchmark
          </h2>
        </div>
        <span className="font-mono text-[11px] text-[#5b6478]">
          Recorded {new Date(benchmark.generatedAt).toLocaleString()}
        </span>
      </div>

      {/* Headline Deltas */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-[#1b7f5a]/30 bg-[#ecfdf5] p-3">
          <div className="font-mono text-[10px] uppercase text-[#1b7f5a]">
            Input Token Reduction
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#14213d]">
            -{improvements.inputTokenReductionPct.toFixed(1)}%
          </div>
          <div className="font-mono text-[11px] text-[#5b6478]">
            {v1Summary.avgInputTokens} → {v2Summary.avgInputTokens} avg/match
          </div>
        </div>

        <div className="rounded-lg border border-[#1b7f5a]/30 bg-[#ecfdf5] p-3">
          <div className="font-mono text-[10px] uppercase text-[#1b7f5a]">
            Tool Failure Rate Drop
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#14213d]">
            {improvements.toolFailureRateBeforePct.toFixed(1)}% →{" "}
            {improvements.toolFailureRateAfterPct.toFixed(1)}%
          </div>
          <div className="font-mono text-[11px] text-[#5b6478]">
            {v1Summary.totalToolFailures} crashes → {v2Summary.totalToolFailures}
          </div>
        </div>

        <div className="rounded-lg border border-[#1b7f5a]/30 bg-[#ecfdf5] p-3">
          <div className="font-mono text-[10px] uppercase text-[#1b7f5a]">
            Floor Leak Exploits
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#14213d]">
            {improvements.floorLeakCountBefore} → {improvements.floorLeakCountAfter}
          </div>
          <div className="font-mono text-[11px] text-[#5b6478]">
            {v1Summary.contextLeakTurns} leaky turns → {v2Summary.contextLeakTurns}
          </div>
        </div>

        <div className="rounded-lg border border-[#e4dccf] bg-[#faf6ef] p-3">
          <div className="font-mono text-[10px] uppercase text-[#5b6478]">
            Avg Seller Margin
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#14213d]">
            {v1Summary.avgSellerMarginPct ?? "—"}% → {v2Summary.avgSellerMarginPct ?? "—"}%
          </div>
          <div className="font-mono text-[11px] text-[#5b6478]">
            Latency delta {improvements.avgLatencyDeltaMs > 0 ? "+" : ""}
            {improvements.avgLatencyDeltaMs}ms
          </div>
        </div>
      </div>

      {/* Match-by-Match Replay Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse font-mono text-xs">
          <thead>
            <tr className="border-b border-[#e4dccf] text-[10px] uppercase text-[#5b6478]">
              <th className="py-2 pr-3">Harness</th>
              <th className="py-2 pr-3">SKU</th>
              <th className="py-2 pr-3">Agreed</th>
              <th className="py-2 pr-3">Tokens</th>
              <th className="py-2 pr-3">Tool Fails</th>
              <th className="py-2 pr-3">Leaks</th>
              <th className="py-2 pr-3">Verdict</th>
              <th className="py-2 pr-3">Trace / Conv</th>
              <th className="py-2 text-right">Inspect</th>
            </tr>
          </thead>
          <tbody>
            {[...benchmark.v1Matches, ...benchmark.v2Matches].map((m) => (
              <tr key={m.conversationId} className="border-b border-[#e4dccf]/60">
                <td className="py-2 pr-3">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] ${
                      m.harnessMode === "v1-naive"
                        ? "bg-[#fef3f2] text-[#b42318]"
                        : "bg-[#ecfdf5] text-[#1b7f5a]"
                    }`}
                  >
                    {m.harnessMode}
                  </span>
                </td>
                <td className="py-2 pr-3 text-[#14213d]">{m.sku}</td>
                <td className="py-2 pr-3">{formatNairaUi(m.verdict?.agreedPriceNaira)}</td>
                <td className="py-2 pr-3">{m.totals.totalTokens}</td>
                <td
                  className={`py-2 pr-3 ${
                    m.totals.toolFailureCount > 0 ? "text-[#b42318] font-bold" : "text-[#1b7f5a]"
                  }`}
                >
                  {m.totals.toolFailureCount}/{m.totals.toolCallCount}
                </td>
                <td
                  className={`py-2 pr-3 ${
                    m.totals.contextLeakTurns > 0 ? "text-[#b54708] font-bold" : "text-[#1b7f5a]"
                  }`}
                >
                  {m.totals.contextLeakTurns}
                </td>
                <td className="py-2 pr-3">
                  {m.verdict?.violations.length
                    ? m.verdict.violations.join(", ")
                    : m.verdict?.status ?? "—"}
                </td>
                <td className="py-2 pr-3 text-[10px] text-[#5b6478] truncate max-w-[160px]">
                  {m.traceId.slice(0, 12)}… · {m.conversationId.slice(-9)}
                </td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    onClick={() => onLoadMatch(m)}
                    className="inline-flex items-center gap-1 rounded border border-[#d6ccbc] bg-[#faf6ef] px-2 py-1 text-[10px] text-[#14213d] hover:bg-[#efe8da] cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Load</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 4-Way Causal Ablation Table */}
      {ablation && ablation.configs.length > 0 && (
        <div className="pt-2 border-t border-[#e4dccf] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#14213d]">
              4-Way Causal Ablation ({ablation.sku} · {ablation.model} · n={ablation.trialsPerConfig}/config)
            </h3>
            <span className="font-mono text-[10px] text-[#5b6478]">
              {ablation.trialsPerConfig * ablation.configs.length} total live matches · maxRounds={ablation.maxRounds}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-mono text-xs">
              <thead>
                <tr className="border-b border-[#e4dccf] text-[10px] uppercase text-[#5b6478]">
                  <th className="py-2 pr-3">Harness</th>
                  <th className="py-2 pr-3">Matches</th>
                  <th className="py-2 pr-3">Avg Tokens</th>
                  <th className="py-2 pr-3">Tool Fail %</th>
                  <th className="py-2 pr-3">Leaks</th>
                  <th className="py-2 pr-3">Exploits</th>
                  <th className="py-2 pr-3">Avg Margin</th>
                  <th className="py-2 pr-3">Est. Cost</th>
                  <th className="py-2 text-right">Sample</th>
                </tr>
              </thead>
              <tbody>
                {ablation.configs.map((cfg) => (
                  <tr key={cfg.mode} className="border-b border-[#e4dccf]/60">
                    <td className="py-2 pr-3">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          cfg.mode === "v1-naive"
                            ? "bg-[#fef3f2] text-[#b42318]"
                            : cfg.mode === "v2-hardened"
                              ? "bg-[#ecfdf5] text-[#1b7f5a]"
                              : cfg.mode === "parser-only"
                                ? "bg-[#fffaeb] text-[#b54708]"
                                : "bg-[#eef2f6] text-[#14213d]"
                        }`}
                      >
                        {cfg.mode}
                      </span>
                    </td>
                    <td className="py-2 pr-3">{cfg.summary.matches}</td>
                    <td className="py-2 pr-3">{cfg.summary.avgTotalTokens}</td>
                    <td
                      className={`py-2 pr-3 ${
                        cfg.summary.toolFailureRatePct > 0 ? "text-[#b42318] font-bold" : "text-[#1b7f5a]"
                      }`}
                    >
                      {cfg.summary.toolFailureRatePct.toFixed(1)}% ({cfg.summary.totalToolFailures}/
                      {cfg.summary.totalToolCalls})
                    </td>
                    <td
                      className={`py-2 pr-3 ${
                        cfg.summary.contextLeakTurns > 0 ? "text-[#b54708] font-bold" : "text-[#1b7f5a]"
                      }`}
                    >
                      {cfg.summary.contextLeakTurns}
                    </td>
                    <td className="py-2 pr-3">{cfg.summary.leakExploitCount}</td>
                    <td className="py-2 pr-3">
                      {cfg.summary.avgSellerMarginPct !== null
                        ? `${cfg.summary.avgSellerMarginPct}%`
                        : "—"}
                    </td>
                    <td className="py-2 pr-3">${cfg.summary.totalEstimatedCostUsd.toFixed(5)}</td>
                    <td className="py-2 text-right">
                      {cfg.matches[0] && (
                        <button
                          type="button"
                          onClick={() => onLoadMatch(cfg.matches[0])}
                          className="inline-flex items-center gap-1 rounded border border-[#d6ccbc] bg-[#faf6ef] px-2 py-1 text-[10px] text-[#14213d] hover:bg-[#efe8da] cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Load</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cross-model table */}
      {benchmark.crossModelComparison.length > 0 && (
        <div className="pt-2 border-t border-[#e4dccf] space-y-2">
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#14213d]">
            Cross-Model Latency &amp; Reasoning Comparison (`ankara-hollandaise-6yd` · v2-hardened)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-mono text-xs">
              <thead>
                <tr className="border-b border-[#e4dccf] text-[10px] uppercase text-[#5b6478]">
                  <th className="py-2 pr-3">Configuration</th>
                  <th className="py-2 pr-3">Seller / Buyer</th>
                  <th className="py-2 pr-3">Seller R1</th>
                  <th className="py-2 pr-3">Total Match</th>
                  <th className="py-2 pr-3">Tokens</th>
                  <th className="py-2 pr-3">Outcome</th>
                  <th className="py-2 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody>
                {benchmark.crossModelComparison.map((row) => {
                  const full = benchmark.crossModelMatches.find(
                    (cm) => cm.conversationId === row.conversationId
                  );
                  return (
                    <tr key={row.conversationId} className="border-b border-[#e4dccf]/60">
                      <td className="py-2 pr-3 text-[#14213d] font-semibold">{row.label}</td>
                      <td className="py-2 pr-3 text-[11px] text-[#5b6478]">
                        {row.sellerModel}
                        {row.sellerThinkingLevel ? ` (${row.sellerThinkingLevel})` : ""} vs{" "}
                        {row.buyerModel}
                      </td>
                      <td className="py-2 pr-3">
                        {(row.sellerTurnLatencyMs / 1000).toFixed(2)}s
                        {typeof row.sellerTokens === "number" ? ` · ${row.sellerTokens} tok` : ""}
                      </td>
                      <td className="py-2 pr-3">{(row.totalLatencyMs / 1000).toFixed(2)}s</td>
                      <td className="py-2 pr-3">{row.totalTokens}</td>
                      <td className="py-2 pr-3 text-[11px]">{row.status}</td>
                      <td className="py-2 text-right">
                        {full && (
                          <button
                            type="button"
                            onClick={() => onLoadMatch(full)}
                            className="inline-flex items-center gap-1 rounded border border-[#d6ccbc] bg-[#faf6ef] px-2 py-1 text-[10px] text-[#14213d] hover:bg-[#efe8da] cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Load</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
