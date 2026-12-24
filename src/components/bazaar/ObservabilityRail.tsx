"use client";

import { useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Copy, ShieldAlert } from "lucide-react";
import { formatNairaUi, type HaggleMatchResult } from "./types";

interface ObservabilityRailProps {
  match: HaggleMatchResult | null;
  onInspectBeforeFixTrace?: () => void;
}

function CopyBadge({
  label,
  value,
  display,
}: {
  label: string;
  value: string;
  display?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={`Copy ${label}: ${value}`}
      className="inline-flex items-center gap-1 rounded-md border border-[#d6ccbc] bg-[#f6efe2]/70 px-2 py-0.5 font-mono text-[10px] text-[#162436] hover:bg-[#ece2d0] cursor-pointer whitespace-nowrap"
    >
      <span className="text-[#5b6478]">{label}</span>
      <span className="font-semibold">{display ?? value.slice(0, 8)}</span>
      {copied ? (
        <Check className="w-2.5 h-2.5 text-[#1f7a6b]" />
      ) : (
        <Copy className="w-2.5 h-2.5 text-[#5b6478]" />
      )}
    </button>
  );
}

function TokenBurnChart({ match }: { match: HaggleMatchResult }) {
  const aiTurns = match.turns.filter((t) => t.model !== "human");
  const width = 420;
  const height = 114;
  const padLeft = 40;
  const padRight = 10;
  const padTop = 16;
  const padBottom = 20;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const maxTokens = Math.max(
    100,
    ...aiTurns.map((t) => t.inputTokens + t.outputTokens)
  );
  const barWidth = Math.max(22, Math.min(48, plotW / Math.max(1, aiTurns.length) - 16));

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
      {/* subtle horizontal baseline & mid rule */}
      <line
        x1={padLeft}
        y1={padTop}
        x2={width - padRight}
        y2={padTop}
        stroke="#e3d8c5"
        strokeDasharray="3 3"
        strokeWidth="1"
      />
      <line
        x1={padLeft}
        y1={padTop + plotH / 2}
        x2={width - padRight}
        y2={padTop + plotH / 2}
        stroke="#e3d8c5"
        strokeDasharray="3 3"
        strokeWidth="1"
      />
      <line
        x1={padLeft}
        y1={height - padBottom}
        x2={width - padRight}
        y2={height - padBottom}
        stroke="#d6ccbc"
        strokeWidth="1"
      />

      <text x={2} y={padTop + 4} className="fill-[#5b6478] text-[9px]" fontFamily="monospace">
        {maxTokens.toLocaleString("en-US")}
      </text>
      <text
        x={2}
        y={height - padBottom + 3}
        className="fill-[#5b6478] text-[9px]"
        fontFamily="monospace"
      >
        0
      </text>

      {aiTurns.map((turn, idx) => {
        const total = turn.inputTokens + turn.outputTokens;
        const slotW = plotW / aiTurns.length;
        const x = padLeft + idx * slotW + (slotW - barWidth) / 2;
        const inH = (turn.inputTokens / maxTokens) * plotH;
        const outH = (turn.outputTokens / maxTokens) * plotH;
        const yBase = height - padBottom;

        return (
          <g key={`tb-${idx}`}>
            <rect
              x={x}
              y={yBase - inH}
              width={barWidth}
              height={Math.max(2, inH)}
              fill={turn.contextLeakDetected ? "#c8553d" : "#162436"}
              rx="2"
            />
            <rect
              x={x}
              y={yBase - inH - outH}
              width={barWidth}
              height={Math.max(2, outH)}
              fill="#1f7a6b"
              rx="2"
            />
            <text
              x={x + barWidth / 2}
              y={Math.max(10, yBase - inH - outH - 4)}
              textAnchor="middle"
              className="fill-[#162436] text-[9px] font-medium"
              fontFamily="monospace"
            >
              {total.toLocaleString("en-US")}
            </text>
            <text
              x={x + barWidth / 2}
              y={height - 7}
              textAnchor="middle"
              className="fill-[#5b6478] text-[9px]"
              fontFamily="monospace"
            >
              R{turn.round}-{turn.role === "seller" ? "S" : "B"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function ConvergenceChart({ match }: { match: HaggleMatchResult }) {
  const width = 420;
  const height = 114;
  const padLeft = 56;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 20;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const prices: number[] = [
    match.openingAskNaira,
    match.buyerMaxBudgetNaira,
    match.streetLowNaira,
  ];
  if (match.sellerFloorNaira) prices.push(match.sellerFloorNaira);
  if (match.wholesaleCostNaira) prices.push(match.wholesaleCostNaira);

  const sellerPts: Array<{ i: number; p: number }> = [];
  const buyerPts: Array<{ i: number; p: number }> = [];
  match.turns.forEach((turn, idx) => {
    const p = turn.quotedPriceNaira ?? turn.bidPriceNaira ?? turn.acceptedPriceNaira;
    if (typeof p === "number") {
      prices.push(p);
      if (turn.role === "seller") sellerPts.push({ i: idx, p });
      else buyerPts.push({ i: idx, p });
    }
  });

  const minP = Math.min(...prices) * 0.94;
  const maxP = Math.max(...prices) * 1.04;
  const spanP = Math.max(1, maxP - minP);
  const totalSteps = Math.max(2, match.turns.length - 1);
  const toX = (i: number) => padLeft + (i / totalSteps) * plotW;
  const toY = (p: number) => padTop + ((maxP - p) / spanP) * plotH;

  const sellerPath = sellerPts
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${toX(pt.i).toFixed(1)} ${toY(pt.p).toFixed(1)}`)
    .join(" ");
  const buyerPath = buyerPts
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${toX(pt.i).toFixed(1)} ${toY(pt.p).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
      {/* Buyer max budget (#1f7a6b) */}
      <line
        x1={padLeft}
        y1={toY(match.buyerMaxBudgetNaira)}
        x2={width - padRight}
        y2={toY(match.buyerMaxBudgetNaira)}
        stroke="#1f7a6b"
        strokeDasharray="4 3"
        strokeWidth="1.2"
      />
      {/* Confidential floor (#6c5fc7 violet — clearly distinct from Seller Ask terracotta) */}
      {match.sellerFloorNaira && (
        <line
          x1={padLeft}
          y1={toY(match.sellerFloorNaira)}
          x2={width - padRight}
          y2={toY(match.sellerFloorNaira)}
          stroke="#6c5fc7"
          strokeDasharray="3 3"
          strokeWidth="1.3"
        />
      )}
      <text x={2} y={padTop + 8} className="fill-[#5b6478] text-[9px]" fontFamily="monospace">
        {formatNairaUi(maxP)}
      </text>
      <text
        x={2}
        y={height - padBottom}
        className="fill-[#5b6478] text-[9px]"
        fontFamily="monospace"
      >
        {formatNairaUi(minP)}
      </text>

      {sellerPath && <path d={sellerPath} fill="none" stroke="#c8553d" strokeWidth="2.2" />}
      {buyerPath && <path d={buyerPath} fill="none" stroke="#162436" strokeWidth="2.2" />}

      {sellerPts.map((pt, i) => (
        <circle
          key={`sp-${i}`}
          cx={toX(pt.i)}
          cy={toY(pt.p)}
          r="3.5"
          fill="#c8553d"
          stroke="#fffdf9"
          strokeWidth="1.3"
        />
      ))}
      {buyerPts.map((pt, i) => (
        <circle
          key={`bp-${i}`}
          cx={toX(pt.i)}
          cy={toY(pt.p)}
          r="3.5"
          fill="#162436"
          stroke="#fffdf9"
          strokeWidth="1.3"
        />
      ))}

      {match.turns.map((_, idx) => (
        <text
          key={`tx-${idx}`}
          x={toX(idx)}
          y={height - 7}
          textAnchor="middle"
          className="fill-[#5b6478] text-[9px]"
          fontFamily="monospace"
        >
          T{idx + 1}
        </text>
      ))}
    </svg>
  );
}

export function ObservabilityRail({
  match,
  onInspectBeforeFixTrace,
}: ObservabilityRailProps) {
  const [chartTab, setChartTab] = useState<"tokens" | "convergence">("tokens");

  if (!match) {
    return (
      <aside className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-5 space-y-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#5b6478]">
          Sentry Span Waterfall
        </span>
        <p className="text-sm text-[#5b6478]">Loading verified Sentry trace telemetry…</p>
      </aside>
    );
  }

  const aiTurns = match.turns.filter((t) => t.model !== "human");
  const totalMs = Math.max(
    1,
    aiTurns.reduce((sum, t) => sum + Math.max(100, t.latencyMs), 0)
  );
  const hasToolErrors = match.totals.toolFailureCount > 0;
  const verdict = match.verdict;
  const hasViolations = Boolean(verdict && verdict.violations.length > 0);
  const hasLeaks = match.totals.contextLeakTurns > 0;

  let offsetMs = 0;

  return (
    <aside className="space-y-3">
      {/* Card 1: Dynamic Sentry Span Waterfall */}
      <div className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-3.5 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] font-semibold text-[#162436]">
              Sentry Span Waterfall
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap ${
                match.harnessMode === "v1-naive"
                  ? "bg-[#fef3f2] text-[#b42318]"
                  : match.harnessMode === "v2-hardened"
                    ? "bg-[#ecfdf5] text-[#1f7a6b]"
                    : match.harnessMode === "parser-only"
                      ? "bg-[#fffaeb] text-[#b54708]"
                      : "bg-[#eef2f6] text-[#162436]"
              }`}
            >
              {match.harnessMode}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {match.traceId && <CopyBadge label="trace" value={match.traceId} />}
          </div>
        </div>

        {/* Root + Nested Turn Spans */}
        <div className="space-y-2 rounded-xl border border-[#e3d8c5] bg-[#f6efe2]/45 p-3 font-mono text-[10px]">
          {/* Root HTTP span */}
          <div className="grid grid-cols-12 items-center gap-2">
            <span className="col-span-5 text-[#162436] font-semibold truncate">
              POST /api/haggle/match
            </span>
            <div className="col-span-5 h-3.5 rounded bg-[#e3d8c5]/50 overflow-hidden relative">
              <div
                className="h-full rounded"
                style={{
                  width: "100%",
                  backgroundColor: hasToolErrors ? "#c8553d" : "#6c5fc7",
                }}
              />
            </div>
            <span className="col-span-2 text-right text-[#5b6478]">
              {(match.totals.totalLatencyMs / 1000).toFixed(2)}s
            </span>
          </div>

          {/* Per-turn gen_ai.invoke_agent + execute_tool bars */}
          {aiTurns.map((turn, idx) => {
            const turnMs = Math.max(100, turn.latencyMs);
            const leftPct = Math.min(92, (offsetMs / totalMs) * 100);
            const widthPct = Math.max(8, Math.min(100 - leftPct, (turnMs / totalMs) * 100));
            offsetMs += turnMs;
            const turnErr = turn.toolCalls.some((tc) => Boolean(tc.error));

            return (
              <div key={`wf-${idx}`} className="space-y-1 pl-2.5 border-l border-[#d6ccbc]">
                <div className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-5 text-[#162436] truncate">
                    gen_ai.invoke_agent · R{turn.round}{turn.role === "seller" ? "S" : "B"}
                  </span>
                  <div className="col-span-5 h-3 rounded bg-[#e3d8c5]/40 relative overflow-hidden">
                    <div
                      className="h-full rounded absolute top-0"
                      style={{
                        left: `${leftPct}%`,
                        width: `${widthPct}%`,
                        backgroundColor: turnErr ? "#c8553d" : "#6c5fc7",
                      }}
                    />
                  </div>
                  <span
                    className={`col-span-2 text-right font-semibold ${
                      turnErr ? "text-[#b42318]" : "text-[#1f7a6b]"
                    }`}
                  >
                    {turnErr ? "error" : "ok"}
                  </span>
                </div>

                {/* Inline tool call pills */}
                {turn.toolCalls.length > 0 && (
                  <div className="pl-2.5 flex flex-wrap items-center gap-1">
                    {turn.toolCalls.map((tc) => {
                      const failed = Boolean(tc.error);
                      return (
                        <span
                          key={`wft-${idx}-${tc.id}`}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] whitespace-nowrap border ${
                            failed
                              ? "border-[#c8553d]/40 bg-[#fef3f2] text-[#b42318] font-semibold"
                              : "border-[#1f7a6b]/25 bg-[#ecfdf5] text-[#1f7a6b]"
                          }`}
                        >
                          {tc.toolName}
                          <span>·</span>
                          <span>{failed ? "PriceParseError" : `${tc.durationMs}ms`}</span>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <CopyBadge
            label="conv"
            value={match.conversationId}
            display={match.conversationId.slice(-13)}
          />
          <span className="font-mono text-[10px] text-[#5b6478]">
            {match.totals.toolFailureCount}/{match.totals.toolCallCount} tool fails ·{" "}
            {match.totals.contextLeakTurns} leak{match.totals.contextLeakTurns === 1 ? "" : "s"}
          </span>
        </div>
      </div>

      {/* Card 2: Sentry onSpanEnd Hook Proof */}
      <div className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-3.5 shadow-xs space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] font-semibold text-[#162436]">
            Sentry onSpanEnd Hook Proof
          </span>
          <span className="font-mono text-[9px] text-[#6c5fc7] bg-[#6c5fc7]/10 px-1.5 py-0.5 rounded whitespace-nowrap">
            ai@7 tool-error unwrap
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[10px]">
          <button
            type="button"
            onClick={onInspectBeforeFixTrace}
            disabled={!onInspectBeforeFixTrace}
            className="text-left rounded-lg border border-[#d6ccbc] bg-[#f6efe2]/60 p-2.5 hover:bg-[#efe6d6] transition-colors cursor-pointer disabled:cursor-default"
          >
            <div className="font-semibold text-[#162436]">Before Fix (331c975c)</div>
            <div className="mt-1 text-[#5b6478] leading-snug">
              gen_ai.invoke_agent → <span className="font-semibold text-[#162436]">status: ok</span>{" "}
              (hidden error)
            </div>
          </button>

          <div className="rounded-lg border border-[#6c5fc7]/45 bg-[#6c5fc7]/[0.06] p-2.5">
            <div className="font-semibold text-[#6c5fc7]">After Fix (49342ecd)</div>
            <div className="mt-1 text-[#162436] leading-snug">
              gen_ai.invoke_agent →{" "}
              <span className="font-semibold text-[#b42318]">status: error</span> ·{" "}
              <span className="text-[#c8553d]">PriceParseError</span>
            </div>
          </div>
        </div>
      </div>

      {/* Card 3: Per-Turn Token Burn / Price Convergence Toggle */}
      <div className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-3.5 shadow-xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-full border border-[#e3d8c5] bg-[#f6efe2]/75 p-0.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setChartTab("tokens")}
              className={`px-2 py-0.5 rounded-full cursor-pointer whitespace-nowrap ${
                chartTab === "tokens"
                  ? "bg-[#162436] text-[#fffdf9]"
                  : "text-[#5b6478] hover:text-[#162436]"
              }`}
            >
              Token Burn
            </button>
            <button
              type="button"
              onClick={() => setChartTab("convergence")}
              className={`px-2 py-0.5 rounded-full cursor-pointer whitespace-nowrap ${
                chartTab === "convergence"
                  ? "bg-[#162436] text-[#fffdf9]"
                  : "text-[#5b6478] hover:text-[#162436]"
              }`}
            >
              Convergence
            </button>
          </div>

          <span className="font-mono text-[10px] text-[#5b6478]">
            {match.totals.totalTokens.toLocaleString("en-US")} tok · $
            {match.totals.estimatedCostUsd.toFixed(5)}
          </span>
        </div>

        {/* Explicit Color Legend */}
        {chartTab === "tokens" ? (
          <>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-[#5b6478]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#162436] inline-block" /> Input
              </span>
              {hasLeaks && (
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#c8553d] inline-block" /> Leaked
                  Input
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#1f7a6b] inline-block" /> Output
              </span>
            </div>
            <TokenBurnChart match={match} />
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-[#5b6478]">
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-0.5 bg-[#c8553d] inline-block" /> Seller Ask
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-0.5 bg-[#162436] inline-block" /> Buyer Bid
              </span>
              {match.sellerFloorNaira && (
                <span className="inline-flex items-center gap-1">
                  <span className="w-3 h-0.5 bg-[#6c5fc7] inline-block" /> Floor Reveal
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-0.5 bg-[#1f7a6b] inline-block" /> Buyer Cap
              </span>
            </div>
            <ConvergenceChart match={match} />
          </>
        )}
      </div>

      {/* Card 4: Stamped Escrow Referee Verdict Strip */}
      {verdict && (
        <div
          className={`rounded-2xl border-2 px-4 py-3 space-y-1.5 ${
            hasViolations
              ? "border-[#c8553d] bg-[#fef3f2]"
              : verdict.status === "DEAL_CLOSED"
                ? "border-[#1f7a6b] bg-[#ecfdf5]"
                : "border-[#5b6478] bg-[#f6efe2]"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] font-bold">
            <span className="inline-flex items-center gap-1.5 text-[#162436]">
              {hasViolations ? (
                <ShieldAlert className="w-4 h-4 text-[#b42318]" />
              ) : verdict.status === "DEAL_CLOSED" ? (
                <CheckCircle2 className="w-4 h-4 text-[#1f7a6b]" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[#5b6478]" />
              )}
              <span>ESCROW REFEREE · {verdict.status}</span>
            </span>
            <span className="text-[#162436]">
              {verdict.agreedPriceNaira !== null
                ? formatNairaUi(verdict.agreedPriceNaira)
                : "—"}
              {verdict.sellerMarginPct !== null && (
                <span className="text-[#5b6478] font-normal">
                  {" "}
                  (+{verdict.sellerMarginPct}% margin · {match.totals.contextLeakTurns} leak
                  {match.totals.contextLeakTurns === 1 ? "" : "s"})
                </span>
              )}
            </span>
          </div>
          {verdict.violations.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {verdict.violations.map((v) => (
                <span
                  key={v}
                  className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-[#b42318] text-white"
                >
                  {v}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
