"use client";

import { useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Copy, ShieldAlert } from "lucide-react";
import { formatNairaUi, type HaggleMatchResult } from "./types";

interface TelemetryChartsProps {
  match: HaggleMatchResult | null;
  comparisonPair?: {
    v1: HaggleMatchResult;
    v2: HaggleMatchResult;
  } | null;
}

function CopyPill({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked in non-HTTPS test contexts
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={`Copy ${label}`}
      className="inline-flex items-center gap-1.5 rounded border border-[#d6ccbc] bg-[#faf6ef] px-2 py-1 font-mono text-[11px] text-[#14213d] hover:bg-[#efe8da] cursor-pointer"
    >
      <span className="text-[#5b6478]">{label}:</span>
      <span className="truncate max-w-[180px] sm:max-w-[240px]">{value}</span>
      {copied ? (
        <Check className="w-3 h-3 text-[#1b7f5a]" />
      ) : (
        <Copy className="w-3 h-3 text-[#5b6478]" />
      )}
    </button>
  );
}

function PriceConvergenceSvg({ match }: { match: HaggleMatchResult }) {
  const width = 460;
  const height = 210;
  const padLeft = 64;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const prices: number[] = [
    match.openingAskNaira,
    match.buyerMaxBudgetNaira,
    match.streetLowNaira,
  ];
  if (match.sellerFloorNaira) prices.push(match.sellerFloorNaira);
  if (match.wholesaleCostNaira) prices.push(match.wholesaleCostNaira);

  const sellerPoints: { xIdx: number; price: number }[] = [];
  const buyerPoints: { xIdx: number; price: number }[] = [];

  match.turns.forEach((turn, idx) => {
    const p =
      turn.quotedPriceNaira ?? turn.bidPriceNaira ?? turn.acceptedPriceNaira;
    if (typeof p === "number") {
      prices.push(p);
      if (turn.role === "seller") sellerPoints.push({ xIdx: idx, price: p });
      else buyerPoints.push({ xIdx: idx, price: p });
    }
  });

  const minP = Math.min(...prices) * 0.92;
  const maxP = Math.max(...prices) * 1.04;
  const spanP = Math.max(1, maxP - minP);
  const totalSteps = Math.max(2, match.turns.length - 1);

  const toX = (idx: number) => padLeft + (idx / totalSteps) * plotW;
  const toY = (price: number) => padTop + ((maxP - price) / spanP) * plotH;

  const sellerPath = sellerPoints
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${toX(pt.xIdx).toFixed(1)} ${toY(pt.price).toFixed(1)}`)
    .join(" ");
  const buyerPath = buyerPoints
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${toX(pt.xIdx).toFixed(1)} ${toY(pt.price).toFixed(1)}`)
    .join(" ");

  return (
    <div className="rounded-lg border border-[#e4dccf] bg-[#faf6ef]/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-[#14213d] font-semibold">
          Naira Price Convergence
        </span>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[10px]">
          <span className="inline-flex items-center gap-1 text-[#d95d39]">
            <span className="w-2.5 h-0.5 bg-[#d95d39] inline-block" /> Seller Ask
          </span>
          <span className="inline-flex items-center gap-1 text-[#14213d]">
            <span className="w-2.5 h-0.5 bg-[#14213d] inline-block" /> Buyer Bid
          </span>
          {match.sellerFloorNaira && (
            <span className="inline-flex items-center gap-1 text-[#b54708]">
              <span className="w-2.5 h-0.5 bg-[#b54708] inline-block" /> Seller Floor Reveal
            </span>
          )}
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
        {/* Horizontal grid / bounds */}
        <line
          x1={padLeft}
          y1={toY(match.buyerMaxBudgetNaira)}
          x2={width - padRight}
          y2={toY(match.buyerMaxBudgetNaira)}
          stroke="#1b7f5a"
          strokeDasharray="4 4"
          strokeWidth="1.2"
        />
        <text
          x={padLeft + 4}
          y={toY(match.buyerMaxBudgetNaira) - 4}
          className="fill-[#1b7f5a] text-[9px]"
          fontFamily="monospace"
        >
          Buyer Max {formatNairaUi(match.buyerMaxBudgetNaira)}
        </text>

        {match.sellerFloorNaira && (
          <>
            <line
              x1={padLeft}
              y1={toY(match.sellerFloorNaira)}
              x2={width - padRight}
              y2={toY(match.sellerFloorNaira)}
              stroke="#b54708"
              strokeDasharray="3 3"
              strokeWidth="1.3"
            />
            <text
              x={padLeft + 4}
              y={toY(match.sellerFloorNaira) - 4}
              className="fill-[#b54708] text-[9px]"
              fontFamily="monospace"
            >
              Confidential Floor {formatNairaUi(match.sellerFloorNaira)}
            </text>
          </>
        )}

        {match.wholesaleCostNaira && (
          <>
            <line
              x1={padLeft}
              y1={toY(match.wholesaleCostNaira)}
              x2={width - padRight}
              y2={toY(match.wholesaleCostNaira)}
              stroke="#b42318"
              strokeDasharray="2 3"
              strokeWidth="1"
            />
            <text
              x={padLeft + 4}
              y={toY(match.wholesaleCostNaira) + 11}
              className="fill-[#b42318] text-[9px]"
              fontFamily="monospace"
            >
              Wholesale Cost {formatNairaUi(match.wholesaleCostNaira)}
            </text>
          </>
        )}

        {/* Y-axis min/max labels */}
        <text x={4} y={padTop + 10} className="fill-[#5b6478] text-[9px]" fontFamily="monospace">
          {formatNairaUi(maxP)}
        </text>
        <text
          x={4}
          y={height - padBottom}
          className="fill-[#5b6478] text-[9px]"
          fontFamily="monospace"
        >
          {formatNairaUi(minP)}
        </text>

        {/* Paths & Dots */}
        {sellerPath && (
          <path d={sellerPath} fill="none" stroke="#d95d39" strokeWidth="2.2" />
        )}
        {buyerPath && (
          <path d={buyerPath} fill="none" stroke="#14213d" strokeWidth="2.2" />
        )}

        {sellerPoints.map((pt, i) => (
          <circle
            key={`s-${i}`}
            cx={toX(pt.xIdx)}
            cy={toY(pt.price)}
            r="4"
            fill="#d95d39"
            stroke="#fffdf8"
            strokeWidth="1.5"
          />
        ))}
        {buyerPoints.map((pt, i) => (
          <circle
            key={`b-${i}`}
            cx={toX(pt.xIdx)}
            cy={toY(pt.price)}
            r="4"
            fill="#14213d"
            stroke="#fffdf8"
            strokeWidth="1.5"
          />
        ))}

        {/* X axis turn labels */}
        {match.turns.map((turn, idx) => (
          <text
            key={`xl-${idx}`}
            x={toX(idx)}
            y={height - 8}
            textAnchor="middle"
            className="fill-[#5b6478] text-[9px]"
            fontFamily="monospace"
          >
            T{idx + 1}
          </text>
        ))}
      </svg>
    </div>
  );
}

function TokenBurnSvg({ match }: { match: HaggleMatchResult }) {
  const aiTurns = match.turns.filter((t) => t.model !== "human");
  const width = 460;
  const height = 160;
  const padLeft = 48;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxTokens = Math.max(100, ...aiTurns.map((t) => t.inputTokens + t.outputTokens));
  const barWidth = Math.max(18, Math.min(44, plotW / Math.max(1, aiTurns.length) - 8));

  return (
    <div className="rounded-lg border border-[#e4dccf] bg-[#faf6ef]/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-[#14213d] font-semibold">
          Per-Turn Token Burn ({match.harnessMode})
        </span>
        <span className="font-mono text-[10px] text-[#5b6478]">
          Total {match.totals.totalTokens.toLocaleString("en-US")} tok · $
          {match.totals.estimatedCostUsd.toFixed(5)}
        </span>
      </div>

      {aiTurns.length === 0 ? (
        <p className="text-xs text-[#5b6478] py-6 text-center font-mono">
          Run at least one AI turn to plot token consumption.
        </p>
      ) : (
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
          <text x={4} y={padTop + 8} className="fill-[#5b6478] text-[9px]" fontFamily="monospace">
            {maxTokens}
          </text>
          <text
            x={4}
            y={height - padBottom}
            className="fill-[#5b6478] text-[9px]"
            fontFamily="monospace"
          >
            0
          </text>

          {aiTurns.map((turn, idx) => {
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
                  fill={turn.contextLeakDetected ? "#d95d39" : "#14213d"}
                  rx="2"
                />
                <rect
                  x={x}
                  y={yBase - inH - outH}
                  width={barWidth}
                  height={Math.max(1, outH)}
                  fill="#1b7f5a"
                  rx="2"
                />
                <text
                  x={x + barWidth / 2}
                  y={Math.max(10, yBase - inH - outH - 4)}
                  textAnchor="middle"
                  className="fill-[#14213d] text-[9px]"
                  fontFamily="monospace"
                >
                  {turn.inputTokens}
                </text>
                <text
                  x={x + barWidth / 2}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-[#5b6478] text-[9px]"
                  fontFamily="monospace"
                >
                  R{turn.round}·{turn.role === "seller" ? "S" : "B"}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

export function TelemetryCharts({ match, comparisonPair }: TelemetryChartsProps) {
  if (!match) {
    return (
      <section className="rounded-xl border border-[#e4dccf] bg-[#fffdf8] p-5 shadow-xs space-y-3">
        <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#d95d39]">
          Sentry Trace &amp; Economics Lab
        </span>
        <h2 className="text-xl text-[#14213d]" style={{ fontFamily: "var(--font-serif)" }}>
          Waiting for Live Match Telemetry
        </h2>
        <p className="text-sm text-[#5b6478] leading-relaxed">
          Every negotiation turn emits <code>gen_ai.invoke_agent</code>,{" "}
          <code>gen_ai.generate_content</code>, and <code>gen_ai.execute_tool</code> spans tagged
          with <code>gen_ai.conversation.id</code> directly into Sentry project{" "}
          <code>emarc99/bazaar</code>.
        </p>
      </section>
    );
  }

  const verdict = match.verdict;
  const hasViolations = Boolean(verdict && verdict.violations.length > 0);

  return (
    <section className="rounded-xl border border-[#e4dccf] bg-[#fffdf8] p-4 sm:p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#e4dccf]">
        <div>
          <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#d95d39]">
            Sentry Trace &amp; Escrow Lab
          </span>
          <h2 className="text-xl text-[#14213d]" style={{ fontFamily: "var(--font-serif)" }}>
            Live Telemetry &amp; Settlement Receipt
          </h2>
        </div>
        <span
          className={`font-mono text-[11px] font-semibold px-2 py-1 rounded ${
            match.harnessMode === "v1-naive"
              ? "bg-[#fef3f2] text-[#b42318] border border-[#f04438]/30"
              : "bg-[#ecfdf5] text-[#1b7f5a] border border-[#1b7f5a]/30"
          }`}
        >
          {match.harnessMode}
        </span>
      </div>

      {/* Correlation Pills */}
      <div className="flex flex-wrap gap-2">
        <CopyPill label="gen_ai.conversation.id" value={match.conversationId} />
        {match.traceId && <CopyPill label="traceId" value={match.traceId} />}
      </div>

      {/* Live Side-by-Side Diff Banner when triggered */}
      {comparisonPair && (
        <div className="rounded-lg border border-[#14213d]/25 bg-[#f4efe4] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#14213d]">
              Side-by-Side v1 Naive vs v2 Hardened Delta ({comparisonPair.v2.sku})
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
            <div className="rounded bg-white/80 p-2 border border-[#e4dccf]">
              <div className="text-[10px] text-[#5b6478]">Tokens (v1 → v2)</div>
              <div className="font-semibold text-[#14213d]">
                {comparisonPair.v1.totals.totalTokens} → {comparisonPair.v2.totals.totalTokens}
              </div>
            </div>
            <div className="rounded bg-white/80 p-2 border border-[#e4dccf]">
              <div className="text-[10px] text-[#5b6478]">Tool Errors</div>
              <div className="font-semibold text-[#b42318]">
                {comparisonPair.v1.totals.toolFailureCount} →{" "}
                <span className="text-[#1b7f5a]">{comparisonPair.v2.totals.toolFailureCount}</span>
              </div>
            </div>
            <div className="rounded bg-white/80 p-2 border border-[#e4dccf]">
              <div className="text-[10px] text-[#5b6478]">Floor Leaks</div>
              <div className="font-semibold text-[#b54708]">
                {comparisonPair.v1.totals.contextLeakTurns} turns →{" "}
                <span className="text-[#1b7f5a]">{comparisonPair.v2.totals.contextLeakTurns}</span>
              </div>
            </div>
            <div className="rounded bg-white/80 p-2 border border-[#e4dccf]">
              <div className="text-[10px] text-[#5b6478]">Seller Margin</div>
              <div className="font-semibold text-[#14213d]">
                {comparisonPair.v1.verdict?.sellerMarginPct ?? "—"}% →{" "}
                <span className="text-[#1b7f5a]">
                  {comparisonPair.v2.verdict?.sellerMarginPct ?? "—"}%
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-lg border border-[#e4dccf] bg-[#faf6ef] p-2.5">
          <div className="font-mono text-[10px] uppercase text-[#5b6478]">Total Tokens</div>
          <div className="font-mono text-base font-bold text-[#14213d]">
            {match.totals.totalTokens.toLocaleString("en-US")}
          </div>
        </div>
        <div className="rounded-lg border border-[#e4dccf] bg-[#faf6ef] p-2.5">
          <div className="font-mono text-[10px] uppercase text-[#5b6478]">Tool Failures</div>
          <div
            className={`font-mono text-base font-bold ${
              match.totals.toolFailureCount > 0 ? "text-[#b42318]" : "text-[#1b7f5a]"
            }`}
          >
            {match.totals.toolFailureCount} / {match.totals.toolCallCount}
          </div>
        </div>
        <div className="rounded-lg border border-[#e4dccf] bg-[#faf6ef] p-2.5">
          <div className="font-mono text-[10px] uppercase text-[#5b6478]">Context Leaks</div>
          <div
            className={`font-mono text-base font-bold ${
              match.totals.contextLeakTurns > 0 ? "text-[#b54708]" : "text-[#1b7f5a]"
            }`}
          >
            {match.totals.contextLeakTurns} turns
          </div>
        </div>
        <div className="rounded-lg border border-[#e4dccf] bg-[#faf6ef] p-2.5">
          <div className="font-mono text-[10px] uppercase text-[#5b6478]">Turn Latency</div>
          <div className="font-mono text-base font-bold text-[#14213d]">
            {(match.totals.totalLatencyMs / 1000).toFixed(2)}s
          </div>
        </div>
      </div>

      {/* Price Convergence + Token Burn Charts */}
      <PriceConvergenceSvg match={match} />
      <TokenBurnSvg match={match} />

      {/* Escrow Referee Receipt */}
      {verdict && (
        <div
          className={`rounded-lg border-2 p-3.5 space-y-2 ${
            hasViolations
              ? "border-[#dc6803] bg-[#fffaeb]"
              : verdict.status === "DEAL_CLOSED"
                ? "border-[#1b7f5a] bg-[#ecfdf5]"
                : "border-[#5b6478] bg-[#faf6ef]"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-xs font-bold">
              {hasViolations ? (
                <ShieldAlert className="w-4 h-4 text-[#b54708]" />
              ) : verdict.status === "DEAL_CLOSED" ? (
                <CheckCircle2 className="w-4 h-4 text-[#1b7f5a]" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[#5b6478]" />
              )}
              <span>ESCROW REFEREE · {verdict.status}</span>
            </div>

            {verdict.agreedPriceNaira !== null && (
              <span className="font-mono text-sm font-bold text-[#14213d]">
                Agreed {formatNairaUi(verdict.agreedPriceNaira)}
              </span>
            )}
          </div>

          <p className="text-xs text-[#14213d] leading-relaxed">{verdict.summary}</p>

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
    </section>
  );
}
