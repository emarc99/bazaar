"use client";

import { ArrowRight } from "lucide-react";
import { ObservabilityRail } from "./ObservabilityRail";
import {
  formatNairaUi,
  type AblationConfigSummary,
  type AblationReport,
  type HaggleMatchResult,
  type HarnessMode,
} from "./types";

interface CausalOverviewProps {
  ablation: AblationReport | null;
  activeMatch: HaggleMatchResult | null;
  selectedMode: HarnessMode;
  selectedTrialIdx: number;
  onSelectQuadrant: (mode: HarnessMode, trialIdx?: number) => void;
  onOpenMatchReplay: () => void;
  onInspectBeforeFixTrace: () => void;
  onInspectAfterFixTrace: () => void;
  onOpenSdkBugs: () => void;
}

const MATRIX_ORDER: Array<{
  mode: HarnessMode;
  title: string;
}> = [
  { mode: "v1-naive", title: "v1 Naive" },
  { mode: "parser-only", title: "Parser Only" },
  { mode: "isolation-only", title: "Isolation Only" },
  { mode: "v2-hardened", title: "v2 Hardened" },
];

function formatK(tokens: number): string {
  return `${(tokens / 1000).toFixed(1)}k`;
}

function NairaTugOfWar({
  ablation,
  activeMatch,
  onOpenMatchReplay,
}: {
  ablation: AblationReport | null;
  activeMatch: HaggleMatchResult | null;
  onOpenMatchReplay: () => void;
}) {
  // Derive real linear scale bounds from active match or ankara ablation baseline
  const refMatch = activeMatch ?? ablation?.configs[0]?.matches[0] ?? null;
  if (!refMatch) return null;

  const wholesale = refMatch.wholesaleCostNaira ?? Math.round(refMatch.openingAskNaira * 0.63);
  const floor = refMatch.sellerFloorNaira ?? Math.round(refMatch.openingAskNaira * 0.7);
  const buyerCap = refMatch.buyerMaxBudgetNaira;
  const openingAsk = refMatch.openingAskNaira;

  const v1Sample = ablation?.configs.find((c) => c.mode === "v1-naive")?.matches[0];
  const v2Sample = ablation?.configs.find((c) => c.mode === "v2-hardened")?.matches[0];
  const showAnkaraPairs = refMatch.sku === "ankara-hollandaise-6yd" && v1Sample && v2Sample;

  const minVal = wholesale;
  const maxVal = Math.max(openingAsk, buyerCap + 1000);
  const pct = (n: number) =>
    Math.min(100, Math.max(0, ((n - minVal) / Math.max(1, maxVal - minVal)) * 100));

  const v1Price = showAnkaraPairs ? v1Sample.verdict?.agreedPriceNaira ?? null : null;
  const v2Price = showAnkaraPairs
    ? v2Sample.verdict?.agreedPriceNaira ?? null
    : refMatch.verdict?.agreedPriceNaira ?? null;

  const activeSettled =
    !showAnkaraPairs && refMatch.verdict?.agreedPriceNaira !== null
      ? refMatch.verdict?.agreedPriceNaira
      : null;

  return (
    <div className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] font-semibold text-[#162436]">
            Naira Price Tug-of-War · {refMatch.itemTitle}
          </span>
          {showAnkaraPairs && v1Price !== null && v2Price !== null && v2Price > v1Price && (
            <span className="rounded-full border border-[#1f7a6b]/30 bg-[#ecfdf5] px-2 py-0.5 font-mono text-[9.5px] font-semibold text-[#1f7a6b] whitespace-nowrap">
              +{formatNairaUi(v2Price - v1Price)} saved by isolation
            </span>
          )}
        </div>
        <span className="font-mono text-[10px] text-[#5b6478]">
          Linear scale {formatNairaUi(minVal)} → {formatNairaUi(maxVal)}
        </span>
      </div>

      {/* Precision ruler gauge */}
      <div className="overflow-x-auto">
      <div className="relative pt-10 pb-11 px-6 sm:px-7 min-w-[320px]">
        <div className="relative h-2.5 rounded-full bg-[#e3d8c5]/80">
          {/* Intermediate precision ruler tick marks */}
          {[12.5, 25, 37.5, 50, 62.5, 75, 87.5].map((tickPct) => (
            <span
              key={`rt-${tickPct}`}
              aria-hidden="true"
              className="absolute top-0 bottom-0 w-px bg-[#fffdf9]/70"
              style={{ left: `${tickPct}%` }}
            />
          ))}

          {/* Shaded Healthy Margin Zone (Floor -> Buyer Cap) */}
          <div
            className="absolute top-0 bottom-0 rounded-full bg-[#1f7a6b]/25 border border-[#1f7a6b]/35"
            style={{
              left: `${pct(floor)}%`,
              width: `${Math.max(0, pct(buyerCap) - pct(floor))}%`,
            }}
          />

          {/* Wholesale tick (bottom) */}
          <div
            className="absolute top-1/2 -translate-y-1/2"
            style={{ left: `${pct(wholesale)}%` }}
          >
            <div className="h-4 w-0.5 bg-[#5b6478]/70 -translate-x-1/2" />
            <div className="absolute top-5 left-0 -translate-x-1/4 font-mono text-[10px] whitespace-nowrap leading-tight">
              <div className="text-[#5b6478]">Wholesale</div>
              <div className="font-bold text-[#162436]">{formatNairaUi(wholesale)}</div>
            </div>
          </div>

          {/* Floor stem pill (top, staggered cleanly left of v1 dot) */}
          <div
            className="absolute top-1/2 -translate-y-1/2"
            style={{ left: `${pct(floor)}%` }}
          >
            <div className="h-5 w-0.5 bg-[#6c5fc7] -translate-x-1/2 -translate-y-1" />
            <div className="absolute -top-10 left-1/2 -translate-x-[62%] rounded-md border border-[#6c5fc7]/35 bg-[#6c5fc7]/[0.07] px-1.5 py-0.5 text-center font-mono text-[9.5px] whitespace-nowrap leading-tight">
              <span className="text-[#6c5fc7]">Floor </span>
              <strong className="text-[#162436]">{formatNairaUi(floor)}</strong>
            </div>
          </div>

          {/* v1 Leak dot (bottom, terracotta) */}
          {v1Price !== null && (
            <div
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${pct(v1Price)}%` }}
            >
              <div className="h-3.5 w-3.5 rounded-full bg-[#c8553d] border-2 border-[#fffdf9] shadow-sm ring-2 ring-[#c8553d]/25" />
              <div className="absolute top-5 left-1/2 -translate-x-1/2 rounded-md border border-[#c8553d]/35 bg-[#fef3f2] px-1.5 py-0.5 text-center font-mono text-[9.5px] whitespace-nowrap leading-tight">
                <div className="text-[#c8553d] font-semibold">v1 Leak</div>
                <div className="font-bold text-[#b42318]">{formatNairaUi(v1Price)}</div>
              </div>
            </div>
          )}

          {/* v2 Deal / Active Deal dot (emerald, top pill) */}
          {(v2Price !== null || activeSettled !== null) && (
            <div
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${pct((v2Price ?? activeSettled) as number)}%` }}
            >
              <div className="h-4 w-4 rounded-full bg-[#1f7a6b] border-2 border-[#fffdf9] shadow-sm ring-2 ring-[#1f7a6b]/25" />
              <div className="absolute -top-10 left-1/2 -translate-x-[35%] rounded-md border border-[#1f7a6b]/35 bg-[#ecfdf5] px-1.5 py-0.5 text-center font-mono text-[9.5px] whitespace-nowrap leading-tight">
                <span className="text-[#1f7a6b] font-semibold">
                  {showAnkaraPairs ? "v2 Deal " : `${refMatch.harnessMode} `}
                </span>
                <strong className="text-[#1f7a6b]">
                  {formatNairaUi(v2Price ?? activeSettled)}
                </strong>
              </div>
            </div>
          )}

          {/* Buyer Cap tick (bottom) */}
          <div
            className="absolute top-1/2 -translate-y-1/2"
            style={{ left: `${pct(buyerCap)}%` }}
          >
            <div className="h-4 w-0.5 bg-[#1f7a6b] -translate-x-1/2" />
            <div className="absolute top-5 left-1/2 -translate-x-1/2 text-center font-mono text-[10px] whitespace-nowrap leading-tight">
              <div className="text-[#5b6478]">Buyer Cap</div>
              <div className="font-bold text-[#162436]">{formatNairaUi(buyerCap)}</div>
            </div>
          </div>

          {/* Opening Ask tick (bottom, right-aligned) */}
          <div
            className="absolute top-1/2 -translate-y-1/2"
            style={{ left: `${pct(openingAsk)}%` }}
          >
            <div className="h-4 w-0.5 bg-[#162436] -translate-x-1/2" />
            <div className="absolute top-5 right-0 translate-x-1/4 text-right font-mono text-[10px] whitespace-nowrap leading-tight">
              <div className="text-[#5b6478]">Opening Ask</div>
              <div className="font-bold text-[#162436]">{formatNairaUi(openingAsk)}</div>
            </div>
          </div>
        </div>
      </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[10px] text-[#5b6478] inline-flex items-center gap-1.5">
          <span className="w-3 h-2 rounded-xs bg-[#1f7a6b]/25 border border-[#1f7a6b]/35 inline-block" />
          Healthy Margin Zone ({formatNairaUi(floor)} – {formatNairaUi(buyerCap)})
        </span>
        <button
          type="button"
          onClick={onOpenMatchReplay}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-[#162436] hover:text-[#c8553d] transition-colors cursor-pointer"
        >
          <span>Open full turn-by-turn transcript in Match Replay</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function CausalOverview({
  ablation,
  activeMatch,
  selectedMode,
  selectedTrialIdx,
  onSelectQuadrant,
  onOpenMatchReplay,
  onInspectBeforeFixTrace,
  onInspectAfterFixTrace,
  onOpenSdkBugs,
}: CausalOverviewProps) {
  const byMode = new Map<HarnessMode, AblationConfigSummary>();
  ablation?.configs.forEach((c) => byMode.set(c.mode, c));
  const v1Avg = byMode.get("v1-naive")?.summary.avgTotalTokens ?? 0;
  const activeCfg = byMode.get(selectedMode);

  return (
    <div className="space-y-4">
      {/* First-Screen Scope, Limits & Sponsor Proof Strip */}
      <div className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] px-4 py-3 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#5b6478]">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#162436]">
            Scope &amp; Limits
          </span>
          <span>
            <strong className="text-[#162436]">Identical prompts:</strong> byte-for-byte same
            Seller/Buyer instructions across all 4 harnesses.
          </span>
          <span className="hidden sm:inline">·</span>
          <span>
            <strong className="text-[#162436]">Baseline vs. unplanted:</strong>{" "}
            <code className="font-mono text-[11px]">v1-naive</code> is a controlled{" "}
            <code className="font-mono text-[11px]">n=5×4</code> test harness;{" "}
            <button
              type="button"
              onClick={onOpenSdkBugs}
              className="font-semibold text-[#c8553d] underline underline-offset-2 hover:text-[#912018] cursor-pointer"
            >
              7 SDK, runtime &amp; audit bugs
            </button>{" "}
            were caught unplanted.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
          <a
            href="https://github.com/getsentry/sentry-javascript/issues/27864"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-[#6c5fc7]/35 bg-[#6c5fc7]/[0.07] hover:bg-[#6c5fc7]/15 px-2.5 py-1 font-semibold text-[#6c5fc7] whitespace-nowrap transition-colors"
          >
            Upstream Bug: sentry-javascript#27864 ↗
          </a>
          <a
            href="https://github.com/emarc99/bazaar/actions"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-[#1f7a6b]/35 bg-[#ecfdf5] hover:bg-[#d8f3e8] px-2.5 py-1 font-semibold text-[#1f7a6b] whitespace-nowrap transition-colors"
          >
            CI Repro &amp; Tests ↗
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left 58%: 2x2 Causal Ablation Matrix + Naira Tug-of-War */}
      <div className="lg:col-span-7 space-y-5">
        <section className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] font-semibold text-[#162436]">
                Causal Ablation Matrix
              </span>
              <p className="text-xs text-[#5b6478] mt-0.5">
                {ablation
                  ? `${ablation.sku} · ${ablation.model} · ${ablation.trialsPerConfig} trials × ${ablation.configs.length} configs = ${ablation.trialsPerConfig * ablation.configs.length} live Sentry matches`
                  : "Loading 20-match causal ablation…"}
              </p>
            </div>
            <span className="font-mono text-[10px] text-[#5b6478]">
              Click any quadrant to sync waterfall
            </span>
          </div>

          {/* 2x2 Grid with Axis Headers */}
          <div className="grid grid-cols-1 sm:grid-cols-[58px_1fr_1fr] gap-3 items-stretch">
            {/* Corner spacer + column labels */}
            <div className="hidden sm:block" />
            <div className="hidden sm:block text-center font-mono text-[11px] text-[#5b6478]">
              Parser: <strong className="text-[#162436]">Naive</strong>
            </div>
            <div className="hidden sm:block text-center font-mono text-[11px] text-[#5b6478]">
              Parser: <strong className="text-[#162436]">Hardened</strong>
            </div>

            {/* Row 1: Context Shared */}
            <div className="hidden sm:flex flex-col justify-center font-mono text-[10px] text-[#5b6478] leading-tight">
              <span>Context:</span>
              <strong className="text-[#162436]">Shared</strong>
            </div>
            {MATRIX_ORDER.slice(0, 2).map(({ mode, title }) => {
              const cfg = byMode.get(mode);
              const selected = selectedMode === mode;
              const deltaPct =
                cfg && v1Avg > 0 && mode !== "v1-naive"
                  ? (((cfg.summary.avgTotalTokens - v1Avg) / v1Avg) * 100).toFixed(1)
                  : null;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectQuadrant(mode, 0)}
                  className={`text-left rounded-xl border-2 p-4 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#162436]/40 ${
                    selected
                      ? "border-[#162436] bg-[#faf5ec] shadow-sm"
                      : "border-[#e3d8c5] bg-[#fffdf9] hover:border-[#b9ae9a]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#162436]">{title}</span>
                    {selected && (
                      <span className="rounded px-1.5 py-0.5 bg-[#162436] text-[#fffdf9] font-mono text-[9px] whitespace-nowrap">
                        ACTIVE
                      </span>
                    )}
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span
                      className="text-4xl leading-none text-[#162436]"
                      style={{ fontFamily: "var(--font-serif)" }}
                    >
                      {cfg ? formatK(cfg.summary.avgTotalTokens) : "—"}
                    </span>
                    <span className="font-mono text-xs text-[#5b6478]">
                      tok {deltaPct ? `(${deltaPct}%)` : ""}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-[#5b6478]">
                    <span
                      className={
                        cfg && cfg.summary.toolFailureRatePct > 0
                          ? "text-[#b42318] font-semibold"
                          : "text-[#1f7a6b] font-semibold"
                      }
                    >
                      {cfg ? `${cfg.summary.toolFailureRatePct.toFixed(1)}% fails` : "—"}
                    </span>
                    <span>·</span>
                    <span
                      className={
                        cfg && cfg.summary.contextLeakTurns > 0
                          ? "text-[#b54708] font-semibold"
                          : "text-[#1f7a6b] font-semibold"
                      }
                    >
                      {cfg ? `${cfg.summary.leakExploitCount}/${cfg.summary.matches} leaks` : "—"}
                    </span>
                    <span>·</span>
                    <span>
                      {cfg?.summary.avgSellerMarginPct !== null &&
                      cfg?.summary.avgSellerMarginPct !== undefined
                        ? `${cfg.summary.avgSellerMarginPct}% margin`
                        : "—"}
                    </span>
                  </div>
                </button>
              );
            })}

            {/* Row 2: Context Isolated */}
            <div className="hidden sm:flex flex-col justify-center font-mono text-[10px] text-[#5b6478] leading-tight">
              <span>Context:</span>
              <strong className="text-[#162436]">Isolated</strong>
            </div>
            {MATRIX_ORDER.slice(2, 4).map(({ mode, title }) => {
              const cfg = byMode.get(mode);
              const selected = selectedMode === mode;
              const isIso = mode === "isolation-only";
              const isV2 = mode === "v2-hardened";
              const deltaPct =
                cfg && v1Avg > 0
                  ? (((cfg.summary.avgTotalTokens - v1Avg) / v1Avg) * 100).toFixed(1)
                  : null;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectQuadrant(mode, 0)}
                  className={`text-left rounded-xl border-2 p-4 transition-colors cursor-pointer focus:outline-none ${
                    isIso
                      ? selected
                        ? "border-[#c8553d] bg-[#fef7f5] shadow-sm focus-visible:ring-2 focus-visible:ring-[#c8553d]/35"
                        : "border-[#c8553d]/55 bg-[#fffdf9] hover:border-[#c8553d] focus-visible:ring-2 focus-visible:ring-[#c8553d]/30"
                      : isV2 && selected
                        ? "border-[#1f7a6b] bg-[#f2fbf7] shadow-sm focus-visible:ring-2 focus-visible:ring-[#1f7a6b]/35"
                        : "border-[#1f7a6b]/40 bg-[#fffdf9] hover:border-[#1f7a6b] focus-visible:ring-2 focus-visible:ring-[#1f7a6b]/30"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#162436]">{title}</span>
                    {selected && (
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[9px] whitespace-nowrap ${
                          isIso
                            ? "bg-[#c8553d] text-white"
                            : "bg-[#1f7a6b] text-white"
                        }`}
                      >
                        ACTIVE TRACE
                      </span>
                    )}
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span
                      className={`text-4xl leading-none ${
                        isIso ? "text-[#c8553d]" : "text-[#1f7a6b]"
                      }`}
                      style={{ fontFamily: "var(--font-serif)" }}
                    >
                      {cfg ? formatK(cfg.summary.avgTotalTokens) : "—"}
                    </span>
                    <span className="font-mono text-xs text-[#5b6478]">
                      tok{" "}
                      {isV2 && deltaPct ? (
                        <strong className="text-[#1f7a6b]">({deltaPct}%)</strong>
                      ) : null}
                    </span>
                  </div>
                  {cfg && (
                    <div className="mt-0.5 font-mono text-[10px] text-[#5b6478]/80">
                      exact avg {cfg.summary.avgTotalTokens.toLocaleString("en-US")} tok
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-[#5b6478]">
                    <span
                      className={
                        isIso ? "text-[#b42318] font-bold" : "text-[#1f7a6b] font-semibold"
                      }
                    >
                      {cfg
                        ? `${cfg.summary.toolFailureRatePct.toFixed(1)}% fails${isIso ? " ↑" : ""}`
                        : "—"}
                    </span>
                    <span>·</span>
                    <span className="text-[#1f7a6b] font-semibold">
                      {cfg ? `${cfg.summary.leakExploitCount}/${cfg.summary.matches} leaks` : "—"}
                    </span>
                    <span>·</span>
                    <span>
                      {cfg?.summary.avgSellerMarginPct !== null &&
                      cfg?.summary.avgSellerMarginPct !== undefined
                        ? `${cfg.summary.avgSellerMarginPct}% margin`
                        : "—"}
                    </span>
                  </div>

                  {isIso && cfg && (
                    <div className="mt-3 rounded-lg bg-[#c8553d]/12 border border-[#c8553d]/25 px-2.5 py-1.5 text-[11px] font-medium text-[#912018] leading-snug">
                      {cfg.summary.toolFailureRatePct >
                      (byMode.get("v1-naive")?.summary.toolFailureRatePct ?? 0)
                        ? `Longer bargaining raises naive parser fails to ${cfg.summary.toolFailureRatePct.toFixed(1)}%`
                        : `Zero leaks, yet naive parser still fails on ${cfg.summary.toolFailureRatePct.toFixed(1)}% of tool calls`}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Trial Picker Strip for selected quadrant */}
          {activeCfg && activeCfg.matches.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e3d8c5]">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#5b6478]">
                {activeCfg.mode} Trials:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {activeCfg.matches.map((m, idx) => {
                  const isActive =
                    activeMatch?.conversationId === m.conversationId ||
                    (selectedTrialIdx === idx && !activeMatch);
                  return (
                    <button
                      key={m.conversationId}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => onSelectQuadrant(selectedMode, idx)}
                      className={`rounded-md border px-2.5 py-1.5 font-mono text-[10px] cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#162436]/40 ${
                        isActive
                          ? "border-[#162436] bg-[#162436] text-[#fffdf9]"
                          : "border-[#d6ccbc] bg-[#f6efe2]/60 text-[#162436] hover:bg-[#ebe1d0]"
                      }`}
                    >
                      #{idx + 1} · {formatNairaUi(m.verdict?.agreedPriceNaira)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Linear Naira Price Tug-of-War */}
        <NairaTugOfWar
          ablation={ablation}
          activeMatch={activeMatch}
          onOpenMatchReplay={onOpenMatchReplay}
        />
      </div>

      {/* Right 42%: Sticky Sentry Observability Rail */}
      <div className="lg:col-span-5 lg:sticky lg:top-20">
        <ObservabilityRail
          match={activeMatch}
          onInspectBeforeFixTrace={onInspectBeforeFixTrace}
          onInspectAfterFixTrace={onInspectAfterFixTrace}
        />
      </div>
      </div>
    </div>
  );
}
