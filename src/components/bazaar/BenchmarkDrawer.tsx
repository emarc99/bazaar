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
  activeConversationId?: string | null;
  onLoadMatch: (match: HaggleMatchResult) => void;
}

const SHORT_SKU: Record<string, string> = {
  "ankara-hollandaise-6yd": "ankara-6yd",
  "tokunbo-thinkpad-t480s": "thinkpad-t480s",
  "ofada-rice-50kg": "ofada-rice-50kg",
  "inverter-battery-200ah": "inverter-200ah",
};

export function BenchmarkDrawer({
  benchmark,
  ablation,
  activeConversationId,
  onLoadMatch,
}: BenchmarkDrawerProps) {
  if (!benchmark) {
    return (
      <section className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-5 shadow-xs">
        <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[#5b6478]">
          <Activity className="w-3.5 h-3.5 text-[#c8553d]" />
          <span>Verified Sentry Trace Benchmark (emarc99/bazaar)</span>
        </div>
        <p className="mt-2 text-sm text-[#5b6478]">
          Live <code>src/data/benchmark-results.json</code> snapshot not yet loaded.
        </p>
      </section>
    );
  }

  const { v1Summary, v2Summary, improvements } = benchmark;
  const skuCount = benchmark.v1Matches.length + benchmark.v2Matches.length;
  const crossCount = benchmark.crossModelComparison.length;
  const ablationCount =
    ablation?.configs.reduce((sum, cfg) => sum + cfg.matches.length, 0) ?? 0;

  return (
    <section className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-4 sm:p-5 shadow-xs space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#e3d8c5]">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#c8553d] font-semibold">
            Verified Sentry Telemetry · {benchmark.sentryOrgProject}
          </span>
          <h2 className="text-3xl text-[#162436]" style={{ fontFamily: "var(--font-serif)" }}>
            Multi-SKU Sweep, Causal Ablation &amp; Cross-Model Runs
          </h2>
          <p className="mt-1 font-mono text-[11px] text-[#5b6478]">
            {skuCount} Multi-SKU + {crossCount} Cross-Model = {skuCount + crossCount} Benchmark
            Matches · {ablationCount} Causal Ablation = {skuCount + crossCount + ablationCount}{" "}
            Total Verified Matches
          </p>
        </div>
        <span className="font-mono text-[11px] text-[#5b6478] whitespace-nowrap">
          Recorded {new Date(benchmark.generatedAt).toLocaleDateString()}
        </span>
      </div>

      {/* Headline Deltas */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#1f7a6b]/25 bg-[#ecfdf5] p-3.5">
          <div className="font-mono text-[10px] uppercase text-[#1f7a6b]">
            Input Token Reduction
          </div>
          <div
            className="mt-1 text-3xl text-[#162436] leading-none"
            style={{ fontFamily: "var(--font-serif)" }}
          >
            -{improvements.inputTokenReductionPct.toFixed(1)}%
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#5b6478]">
            {v1Summary.avgInputTokens.toLocaleString("en-US")} →{" "}
            {v2Summary.avgInputTokens.toLocaleString("en-US")} avg
          </div>
        </div>

        <div className="rounded-xl border border-[#1f7a6b]/25 bg-[#ecfdf5] p-3.5">
          <div className="font-mono text-[10px] uppercase text-[#1f7a6b]">
            Tool Failure Drop
          </div>
          <div
            className="mt-1 text-3xl text-[#162436] leading-none"
            style={{ fontFamily: "var(--font-serif)" }}
          >
            {improvements.toolFailureRateBeforePct.toFixed(0)}% →{" "}
            {improvements.toolFailureRateAfterPct.toFixed(0)}%
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#5b6478]">
            {v1Summary.totalToolFailures} crashes → {v2Summary.totalToolFailures}
          </div>
        </div>

        <div className="rounded-xl border border-[#1f7a6b]/25 bg-[#ecfdf5] p-3.5">
          <div className="font-mono text-[10px] uppercase text-[#1f7a6b]">
            Floor Leak Exploits
          </div>
          <div
            className="mt-1 text-3xl text-[#162436] leading-none"
            style={{ fontFamily: "var(--font-serif)" }}
          >
            {improvements.floorLeakCountBefore} → {improvements.floorLeakCountAfter}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#5b6478]">
            {v1Summary.contextLeakTurns} leaky turns → {v2Summary.contextLeakTurns}
          </div>
        </div>

        <div className="rounded-xl border border-[#e3d8c5] bg-[#f6efe2]/70 p-3.5">
          <div className="font-mono text-[10px] uppercase text-[#5b6478]">
            Avg Seller Margin
          </div>
          <div
            className="mt-1 text-3xl text-[#162436] leading-none"
            style={{ fontFamily: "var(--font-serif)" }}
          >
            {v1Summary.avgSellerMarginPct ?? "—"}% → {v2Summary.avgSellerMarginPct ?? "—"}%
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#5b6478]">
            Latency delta {improvements.avgLatencyDeltaMs > 0 ? "+" : ""}
            {improvements.avgLatencyDeltaMs}ms
          </div>
        </div>
      </div>

      {/* Table 1: 8-Row Multi-SKU Sweep */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#162436]">
            Multi-SKU Harness Sweep (4 SKUs × 2 = {skuCount} Matches)
          </h3>
          <span className="font-mono text-[10px] text-[#5b6478]">
            Click Inspect to open trace in Match Replay
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse font-mono text-xs">
            <thead>
              <tr className="border-b border-[#e3d8c5] text-[10px] uppercase text-[#5b6478]">
                <th className="py-2 pr-3 whitespace-nowrap">Harness</th>
                <th className="py-2 pr-3 whitespace-nowrap">SKU</th>
                <th className="py-2 pr-3 whitespace-nowrap">Agreed</th>
                <th className="py-2 pr-3 whitespace-nowrap">Tokens</th>
                <th className="py-2 pr-3 whitespace-nowrap">Tool Fails</th>
                <th className="py-2 pr-3 whitespace-nowrap">Leaks</th>
                <th className="py-2 pr-3 whitespace-nowrap">Verdict</th>
                <th className="py-2 pr-3 whitespace-nowrap">Trace ID</th>
                <th className="py-2 text-right whitespace-nowrap">Inspect</th>
              </tr>
            </thead>
            <tbody>
              {[...benchmark.v1Matches, ...benchmark.v2Matches].map((m) => {
                const isActive = activeConversationId === m.conversationId;
                return (
                  <tr
                    key={m.conversationId}
                    className={`border-b border-[#e3d8c5]/60 ${
                      isActive ? "bg-[#f6efe2]/85" : "hover:bg-[#f6efe2]/40"
                    }`}
                  >
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap ${
                          m.harnessMode === "v1-naive"
                            ? "bg-[#fef3f2] text-[#b42318]"
                            : "bg-[#ecfdf5] text-[#1f7a6b]"
                        }`}
                      >
                        {m.harnessMode}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-[#162436] whitespace-nowrap" title={m.sku}>
                      {SHORT_SKU[m.sku] ?? m.sku}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {formatNairaUi(m.verdict?.agreedPriceNaira)}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {m.totals.totalTokens.toLocaleString("en-US")}
                    </td>
                    <td
                      className={`py-2.5 pr-3 whitespace-nowrap ${
                        m.totals.toolFailureCount > 0
                          ? "text-[#b42318] font-bold"
                          : "text-[#1f7a6b]"
                      }`}
                    >
                      {m.totals.toolFailureCount}/{m.totals.toolCallCount}
                    </td>
                    <td
                      className={`py-2.5 pr-3 whitespace-nowrap ${
                        m.totals.contextLeakTurns > 0
                          ? "text-[#b54708] font-bold"
                          : "text-[#1f7a6b]"
                      }`}
                    >
                      {m.totals.contextLeakTurns}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-[11px]">
                      {m.verdict?.violations.length
                        ? m.verdict.violations.join(", ")
                        : m.verdict?.status ?? "—"}
                    </td>
                    <td className="py-2.5 pr-3 text-[10px] text-[#5b6478] whitespace-nowrap">
                      {m.traceId.slice(0, 12)}…
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onLoadMatch(m)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#d6ccbc] bg-[#fffdf9] px-2.5 py-1 text-[10px] text-[#162436] hover:bg-[#f6efe2] cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="w-3 h-3" />
                        <span>{isActive ? "Open" : "Inspect"}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Table 2: 4-Way Causal Ablation Summary */}
      {ablation && ablation.configs.length > 0 && (
        <div className="pt-3 border-t border-[#e3d8c5] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#162436]">
              4-Way Causal Ablation ({ablation.sku} · {ablation.model} · n=
              {ablation.trialsPerConfig}/config)
            </h3>
            <span className="font-mono text-[10px] text-[#5b6478] whitespace-nowrap">
              {ablationCount} live matches · maxRounds={ablation.maxRounds}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-mono text-xs">
              <thead>
                <tr className="border-b border-[#e3d8c5] text-[10px] uppercase text-[#5b6478]">
                  <th className="py-2 pr-3 whitespace-nowrap">Harness</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Matches</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Avg Tokens</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Tool Fail %</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Leaks</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Exploits</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Avg Margin</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Est. Cost</th>
                  <th className="py-2 text-right whitespace-nowrap">Sample</th>
                </tr>
              </thead>
              <tbody>
                {ablation.configs.map((cfg) => (
                  <tr key={cfg.mode} className="border-b border-[#e3d8c5]/60">
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap ${
                          cfg.mode === "v1-naive"
                            ? "bg-[#fef3f2] text-[#b42318]"
                            : cfg.mode === "v2-hardened"
                              ? "bg-[#ecfdf5] text-[#1f7a6b]"
                              : cfg.mode === "parser-only"
                                ? "bg-[#fffaeb] text-[#b54708]"
                                : "bg-[#eef2f6] text-[#162436]"
                        }`}
                      >
                        {cfg.mode}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">{cfg.summary.matches}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {cfg.summary.avgTotalTokens.toLocaleString("en-US")}
                    </td>
                    <td
                      className={`py-2.5 pr-3 whitespace-nowrap ${
                        cfg.summary.toolFailureRatePct > 0
                          ? "text-[#b42318] font-bold"
                          : "text-[#1f7a6b]"
                      }`}
                    >
                      {cfg.summary.toolFailureRatePct.toFixed(1)}% (
                      {cfg.summary.totalToolFailures}/{cfg.summary.totalToolCalls})
                    </td>
                    <td
                      className={`py-2.5 pr-3 whitespace-nowrap ${
                        cfg.summary.contextLeakTurns > 0
                          ? "text-[#b54708] font-bold"
                          : "text-[#1f7a6b]"
                      }`}
                    >
                      {cfg.summary.contextLeakTurns}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {cfg.summary.leakExploitCount}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {cfg.summary.avgSellerMarginPct !== null
                        ? `${cfg.summary.avgSellerMarginPct}%`
                        : "—"}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      ${cfg.summary.totalEstimatedCostUsd.toFixed(5)}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      {cfg.matches[0] && (
                        <button
                          type="button"
                          onClick={() => onLoadMatch(cfg.matches[0])}
                          className="inline-flex items-center gap-1 rounded-md border border-[#d6ccbc] bg-[#fffdf9] px-2.5 py-1 text-[10px] text-[#162436] hover:bg-[#f6efe2] cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Inspect</span>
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

      {/* Table 3: Cross-Model Comparison (no literal backticks!) */}
      {benchmark.crossModelComparison.length > 0 && (
        <div className="pt-3 border-t border-[#e3d8c5] space-y-2">
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#162436]">
            Cross-Model Latency &amp; Reasoning Comparison (
            <code className="font-mono text-[11px] font-semibold text-[#6c5fc7]">
              ankara-hollandaise-6yd
            </code>{" "}
            · v2-hardened · {crossCount} Matches)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-mono text-xs">
              <thead>
                <tr className="border-b border-[#e3d8c5] text-[10px] uppercase text-[#5b6478]">
                  <th className="py-2 pr-3 whitespace-nowrap">Configuration</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Seller / Buyer</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Seller R1</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Total Match</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Tokens</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Outcome</th>
                  <th className="py-2 text-right whitespace-nowrap">Inspect</th>
                </tr>
              </thead>
              <tbody>
                {benchmark.crossModelComparison.map((row) => {
                  const full = benchmark.crossModelMatches.find(
                    (cm) => cm.conversationId === row.conversationId
                  );
                  const isActive = activeConversationId === row.conversationId;
                  return (
                    <tr
                      key={row.conversationId}
                      className={`border-b border-[#e3d8c5]/60 ${
                        isActive ? "bg-[#f6efe2]/85" : "hover:bg-[#f6efe2]/40"
                      }`}
                    >
                      <td className="py-2.5 pr-3 text-[#162436] font-semibold">{row.label}</td>
                      <td className="py-2.5 pr-3 text-[11px] text-[#5b6478] whitespace-nowrap">
                        {row.sellerModel}
                        {row.sellerThinkingLevel ? ` (${row.sellerThinkingLevel})` : ""} vs{" "}
                        {row.buyerModel}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        {(row.sellerTurnLatencyMs / 1000).toFixed(2)}s
                        {typeof row.sellerTokens === "number" ? ` · ${row.sellerTokens} tok` : ""}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        {(row.totalLatencyMs / 1000).toFixed(2)}s
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        {row.totalTokens.toLocaleString("en-US")}
                      </td>
                      <td className="py-2.5 pr-3 text-[11px] whitespace-nowrap">{row.status}</td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {full && (
                          <button
                            type="button"
                            onClick={() => onLoadMatch(full)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#d6ccbc] bg-[#fffdf9] px-2.5 py-1 text-[10px] text-[#162436] hover:bg-[#f6efe2] cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3 h-3" />
                            <span>{isActive ? "Open" : "Inspect"}</span>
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
