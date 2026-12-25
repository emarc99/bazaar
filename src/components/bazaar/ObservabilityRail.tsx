"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ShieldAlert,
  X,
} from "lucide-react";
import { formatNairaUi, type HaggleMatchResult, type ToolCallRecord, type TurnEntry } from "./types";

interface ObservabilityRailProps {
  match: HaggleMatchResult | null;
  onInspectBeforeFixTrace?: () => void;
  onInspectAfterFixTrace?: () => void;
}

type SelectedSpan =
  | { kind: "turn"; convId: string; key: string; turn: TurnEntry }
  | { kind: "tool"; convId: string; key: string; turn: TurnEntry; tool: ToolCallRecord }
  | null;

function formatToolDur(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "<1ms";
  return `${ms}ms`;
}

function formatAxisTok(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

function formatShortSec(ms: number): string {
  if (ms >= 10000) return `${(ms / 1000).toFixed(0)}s`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function compactJsonPreview(obj: unknown, maxLen = 110): string {
  try {
    const raw = JSON.stringify(obj);
    if (!raw) return "{}";
    return raw.length > maxLen ? `${raw.slice(0, maxLen)}…` : raw;
  } catch {
    return "{}";
  }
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

function TokenBurnChart({
  match,
  hoveredIdx,
  onHoverIdx,
}: {
  match: HaggleMatchResult;
  hoveredIdx: number | null;
  onHoverIdx: (idx: number | null) => void;
}) {
  const aiTurns = match.turns.filter((t) => t.model !== "human");
  const width = 420;
  const height = 122;
  const padLeft = 36;
  const padRight = 32;
  const padTop = 16;
  const padBottom = 20;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const totals = aiTurns.map((t) => t.inputTokens + t.outputTokens);
  const maxTokens = Math.max(100, ...totals);
  const avgTokens =
    totals.length > 0 ? totals.reduce((a, b) => a + b, 0) / totals.length : 0;
  const avgY = height - padBottom - (avgTokens / maxTokens) * plotH;
  const barWidth = Math.max(24, Math.min(48, plotW / Math.max(1, aiTurns.length) - 16));
  const yBase = height - padBottom;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto select-none">
      <defs>
        <pattern
          id="leakHatch"
          width="6"
          height="6"
          patternTransform="rotate(45 0 0)"
          patternUnits="userSpaceOnUse"
        >
          <rect width="6" height="6" fill="#c8553d" />
          <line x1="0" y1="0" x2="0" y2="6" stroke="#fffdf9" strokeOpacity="0.32" strokeWidth="2" />
        </pattern>
      </defs>

      {/* 3-level horizontal gridlines */}
      {[0, 0.5, 1].map((frac) => {
        const y = yBase - frac * plotH;
        const val = maxTokens * frac;
        return (
          <g key={`gl-${frac}`}>
            <line
              x1={padLeft}
              y1={y}
              x2={width - padRight}
              y2={y}
              stroke={frac === 0 ? "#d6ccbc" : "#e3d8c5"}
              strokeDasharray={frac === 0 ? undefined : "3 3"}
              strokeWidth="1"
            />
            <text
              x={padLeft - 5}
              y={y + 3}
              textAnchor="end"
              className="fill-[#5b6478] text-[8.5px]"
              fontFamily="monospace"
            >
              {frac === 0 ? "0" : formatAxisTok(val)}
            </text>
          </g>
        );
      })}

      {/* Avg reference line */}
      {avgTokens > 0 && (
        <g>
          <line
            x1={padLeft}
            y1={avgY}
            x2={width - padRight}
            y2={avgY}
            stroke="#6c5fc7"
            strokeOpacity="0.65"
            strokeDasharray="4 3"
            strokeWidth="1"
          />
          <text
            x={width - padRight + 3}
            y={avgY + 3}
            className="fill-[#6c5fc7] text-[8px] font-semibold"
            fontFamily="monospace"
          >
            avg
          </text>
        </g>
      )}

      {/* Stacked Bars */}
      {aiTurns.map((turn, idx) => {
        const total = turn.inputTokens + turn.outputTokens;
        const slotW = plotW / aiTurns.length;
        const x = padLeft + idx * slotW + (slotW - barWidth) / 2;
        const totalH = Math.max(8, (total / maxTokens) * plotH);
        const outH = Math.max(4, Math.min(totalH - 4, (turn.outputTokens / maxTokens) * plotH));
        const inH = Math.max(4, totalH - outH);
        const isHovered = hoveredIdx === idx;
        const isDimmed = hoveredIdx !== null && !isHovered;

        return (
          <g
            key={`tb-${idx}`}
            onMouseEnter={() => onHoverIdx(idx)}
            onMouseLeave={() => onHoverIdx(null)}
            className="cursor-pointer transition-opacity"
            style={{ opacity: isDimmed ? 0.42 : 1 }}
          >
            {/* Hover backdrop pill */}
            {isHovered && (
              <rect
                x={x - 5}
                y={padTop - 4}
                width={barWidth + 10}
                height={plotH + 8}
                rx="6"
                fill="#162436"
                fillOpacity="0.05"
              />
            )}
            {/* Input segment */}
            <rect
              x={x}
              y={yBase - inH}
              width={barWidth}
              height={inH}
              fill={turn.contextLeakDetected ? "url(#leakHatch)" : "#162436"}
              rx="2"
            />
            {/* Output cap segment with rounded top */}
            <path
              d={`M ${x} ${yBase - inH - outH + 4} Q ${x} ${yBase - inH - outH} ${x + 4} ${yBase - inH - outH} L ${x + barWidth - 4} ${yBase - inH - outH} Q ${x + barWidth} ${yBase - inH - outH} ${x + barWidth} ${yBase - inH - outH + 4} L ${x + barWidth} ${yBase - inH} L ${x} ${yBase - inH} Z`}
              fill="#1f7a6b"
            />
            <text
              x={x + barWidth / 2}
              y={Math.max(10, yBase - totalH - 4)}
              textAnchor="middle"
              className={`text-[8.5px] ${
                isHovered ? "fill-[#162436] font-bold" : "fill-[#162436]/90 font-medium"
              }`}
              fontFamily="monospace"
            >
              {total.toLocaleString("en-US")}
            </text>
            <text
              x={x + barWidth / 2}
              y={height - 6}
              textAnchor="middle"
              className={`text-[8.5px] ${
                isHovered ? "fill-[#162436] font-bold" : "fill-[#5b6478]"
              }`}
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

function ConvergenceChart({
  match,
  hoveredIdx,
  onHoverIdx,
}: {
  match: HaggleMatchResult;
  hoveredIdx: number | null;
  onHoverIdx: (idx: number | null) => void;
}) {
  const width = 420;
  const height = 122;
  const padLeft = 52;
  const padRight = 48;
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

  const sellerPts: Array<{ i: number; p: number; turn: TurnEntry }> = [];
  const buyerPts: Array<{ i: number; p: number; turn: TurnEntry }> = [];
  let dealPt: { i: number; p: number; turn: TurnEntry } | null = null;

  match.turns.forEach((turn, idx) => {
    const p = turn.quotedPriceNaira ?? turn.bidPriceNaira ?? turn.acceptedPriceNaira;
    if (typeof p === "number") {
      prices.push(p);
      if (turn.acceptedPriceNaira !== undefined) {
        dealPt = { i: idx, p, turn };
      }
      if (turn.role === "seller") sellerPts.push({ i: idx, p, turn });
      else buyerPts.push({ i: idx, p, turn });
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

  const capY = toY(match.buyerMaxBudgetNaira);
  const floorY = match.sellerFloorNaira ? toY(match.sellerFloorNaira) : null;
  const costY = match.wholesaleCostNaira ? toY(match.wholesaleCostNaira) : null;

  // Guard right-side bound labels from colliding vertically
  const boundLabels: Array<{ key: string; label: string; y: number; color: string }> = [
    { key: "cap", label: "Cap", y: capY, color: "#1f7a6b" },
  ];
  if (floorY !== null) {
    boundLabels.push({ key: "floor", label: "Floor", y: floorY, color: "#6c5fc7" });
  }
  if (costY !== null) {
    boundLabels.push({ key: "cost", label: "Cost", y: costY, color: "#b42318" });
  }
  boundLabels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < boundLabels.length; i += 1) {
    if (boundLabels[i].y - boundLabels[i - 1].y < 10) {
      boundLabels[i].y = boundLabels[i - 1].y + 10;
    }
  }

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto select-none">
      {/* Shaded Viable Bargaining Zone (Floor -> Buyer Cap) */}
      {floorY !== null && (
        <rect
          x={padLeft}
          y={Math.min(capY, floorY)}
          width={plotW}
          height={Math.max(4, Math.abs(floorY - capY))}
          fill="#1f7a6b"
          fillOpacity="0.09"
          rx="2"
        />
      )}

      {/* Horizontal reference lines */}
      <line
        x1={padLeft}
        y1={capY}
        x2={width - padRight}
        y2={capY}
        stroke="#1f7a6b"
        strokeDasharray="4 3"
        strokeWidth="1.2"
      />
      {floorY !== null && (
        <line
          x1={padLeft}
          y1={floorY}
          x2={width - padRight}
          y2={floorY}
          stroke="#6c5fc7"
          strokeDasharray="3 3"
          strokeWidth="1.2"
        />
      )}
      {costY !== null && (
        <line
          x1={padLeft}
          y1={costY}
          x2={width - padRight}
          y2={costY}
          stroke="#b42318"
          strokeDasharray="2 3"
          strokeWidth="1"
          strokeOpacity="0.7"
        />
      )}

      {/* Right-side non-overlapping bound labels */}
      {boundLabels.map((b) => (
        <text
          key={b.key}
          x={width - padRight + 11}
          y={b.y + 3}
          fill={b.color}
          className="text-[8.5px] font-semibold"
          fontFamily="monospace"
        >
          {b.label}
        </text>
      ))}

      {/* Y-axis bounds */}
      <text
        x={padLeft - 5}
        y={padTop + 4}
        textAnchor="end"
        className="fill-[#5b6478] text-[8.5px]"
        fontFamily="monospace"
      >
        {formatNairaUi(maxP)}
      </text>
      <text
        x={padLeft - 5}
        y={height - padBottom + 3}
        textAnchor="end"
        className="fill-[#5b6478] text-[8.5px]"
        fontFamily="monospace"
      >
        {formatNairaUi(minP)}
      </text>

      {/* Paths */}
      {sellerPath && (
        <path
          d={sellerPath}
          fill="none"
          stroke="#c8553d"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {buyerPath && (
        <path
          d={buyerPath}
          fill="none"
          stroke="#162436"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {/* Vertical hover guide */}
      {hoveredIdx !== null && match.turns[hoveredIdx] && (
        <line
          x1={toX(hoveredIdx)}
          y1={padTop}
          x2={toX(hoveredIdx)}
          y2={height - padBottom}
          stroke="#162436"
          strokeOpacity="0.2"
          strokeDasharray="2 2"
          strokeWidth="1"
        />
      )}

      {/* Haloed interactive dots */}
      {sellerPts.map((pt) => {
        const active = hoveredIdx === pt.i;
        return (
          <g
            key={`sp-${pt.i}`}
            className="cursor-pointer"
            onMouseEnter={() => onHoverIdx(pt.i)}
            onMouseLeave={() => onHoverIdx(null)}
          >
            <circle cx={toX(pt.i)} cy={toY(pt.p)} r={active ? 8 : 6} fill="#c8553d" fillOpacity="0.16" />
            <circle
              cx={toX(pt.i)}
              cy={toY(pt.p)}
              r={active ? 4.5 : 3.5}
              fill="#c8553d"
              stroke="#fffdf9"
              strokeWidth="1.4"
            />
          </g>
        );
      })}
      {buyerPts.map((pt) => {
        const active = hoveredIdx === pt.i;
        return (
          <g
            key={`bp-${pt.i}`}
            className="cursor-pointer"
            onMouseEnter={() => onHoverIdx(pt.i)}
            onMouseLeave={() => onHoverIdx(null)}
          >
            <circle cx={toX(pt.i)} cy={toY(pt.p)} r={active ? 8 : 6} fill="#162436" fillOpacity="0.14" />
            <circle
              cx={toX(pt.i)}
              cy={toY(pt.p)}
              r={active ? 4.5 : 3.5}
              fill="#162436"
              stroke="#fffdf9"
              strokeWidth="1.4"
            />
          </g>
        );
      })}

      {/* Agreed Settlement ringed marker */}
      {dealPt && (
        <circle
          cx={toX((dealPt as { i: number; p: number }).i)}
          cy={toY((dealPt as { i: number; p: number }).p)}
          r="7"
          fill="none"
          stroke={match.verdict?.violations.length ? "#c8553d" : "#1f7a6b"}
          strokeWidth="2"
        />
      )}

      {/* X labels */}
      {match.turns.map((turn, idx) => (
        <text
          key={`tx-${idx}`}
          x={toX(idx)}
          y={height - 6}
          textAnchor="middle"
          className={`text-[8.5px] ${
            hoveredIdx === idx ? "fill-[#162436] font-bold" : "fill-[#5b6478]"
          }`}
          fontFamily="monospace"
        >
          R{turn.round}-{turn.role === "seller" ? "S" : "B"}
        </text>
      ))}
    </svg>
  );
}

export function ObservabilityRail({
  match,
  onInspectBeforeFixTrace,
  onInspectAfterFixTrace,
}: ObservabilityRailProps) {
  const [chartTab, setChartTab] = useState<"tokens" | "convergence">("tokens");
  const [selectedSpan, setSelectedSpan] = useState<SelectedSpan>(null);
  const [hoveredTokIdx, setHoveredTokIdx] = useState<number | null>(null);
  const [hoveredConvIdx, setHoveredConvIdx] = useState<number | null>(null);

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
  const displayTotalMs = Math.max(totalMs, match.totals.totalLatencyMs || totalMs);
  const hasToolErrors = match.totals.toolFailureCount > 0;
  const verdict = match.verdict;
  const hasViolations = Boolean(verdict && verdict.violations.length > 0);
  const hasLeaks = match.totals.contextLeakTurns > 0;

  const activeSelection =
    selectedSpan && selectedSpan.convId === match.conversationId ? selectedSpan : null;

  // Dynamic hover readout for Token Burn / Convergence chart header
  const hoveredTokTurn = hoveredTokIdx !== null ? aiTurns[hoveredTokIdx] : null;
  const hoveredConvTurn = hoveredConvIdx !== null ? match.turns[hoveredConvIdx] : null;
  const hoveredConvPrice = hoveredConvTurn
    ? hoveredConvTurn.quotedPriceNaira ??
      hoveredConvTurn.bidPriceNaira ??
      hoveredConvTurn.acceptedPriceNaira
    : undefined;

  let offsetMs = 0;

  return (
    <aside className="space-y-2.5">
      {/* Card 1: Hierarchical Sentry Span Waterfall */}
      <div className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-3.5 shadow-xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] font-semibold text-[#162436]">
              Sentry Span Waterfall
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold whitespace-nowrap ${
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
          {match.traceId && <CopyBadge label="trace" value={match.traceId} />}
        </div>

        {/* Hierarchical Tree Container */}
        <div className="rounded-xl border border-[#e3d8c5] bg-[#f6efe2]/40 px-2.5 py-2 font-mono text-[9.5px] relative">
          {/* Time-Axis Ruler */}
          <div className="grid grid-cols-12 items-center gap-1.5 pb-1 mb-1 border-b border-[#e3d8c5]/80 text-[8.5px] text-[#5b6478]">
            <span className="col-span-6 uppercase tracking-wider">Span Hierarchy</span>
            <div className="col-span-4 flex items-center justify-between">
              <span>0.0s</span>
              <span>{formatShortSec(displayTotalMs / 2)}</span>
              <span>{formatShortSec(displayTotalMs)}</span>
            </div>
            <span className="col-span-2 text-right uppercase tracking-wider">Time</span>
          </div>

          {/* Root API Route Row */}
          <div className="relative">
            <div className="grid grid-cols-12 items-center gap-1.5 py-0.5">
              <div className="col-span-6 flex items-center gap-1.5 min-w-0">
                <span className="rounded bg-[#162436]/10 px-1 py-px text-[8px] font-bold text-[#162436] shrink-0">
                  http
                </span>
                <span className="text-[#162436] font-semibold truncate">
                  POST /api/haggle/match
                </span>
                {hasToolErrors && (
                  <span className="rounded bg-[#b42318] px-1 py-px text-[8px] font-bold text-white shrink-0">
                    {match.totals.toolFailureCount} err
                  </span>
                )}
              </div>
              <div className="col-span-4 relative h-3 rounded-xs bg-[#e3d8c5]/45 overflow-hidden">
                <div
                  className="h-full rounded-xs"
                  style={{
                    width: "100%",
                    backgroundColor: hasToolErrors ? "#c8553d" : "#6c5fc7",
                  }}
                />
              </div>
              <span className="col-span-2 text-right font-semibold text-[#162436] whitespace-nowrap">
                {(match.totals.totalLatencyMs / 1000).toFixed(2)}s
              </span>
            </div>

            {/* Child Turn Spans with vertical trunk connector */}
            <div className="relative mt-0.5 space-y-0.5">
              {aiTurns.map((turn, tIdx) => {
                const turnMs = Math.max(100, turn.latencyMs);
                const startPct = Math.min(92, (offsetMs / displayTotalMs) * 100);
                const widthPct = Math.max(
                  6,
                  Math.min(100 - startPct, (turnMs / displayTotalMs) * 100)
                );
                offsetMs += turnMs;

                const isLastTurn = tIdx === aiTurns.length - 1;
                const isSeller = turn.role === "seller";
                const turnErr = turn.toolCalls.some((tc) => Boolean(tc.error));
                const turnKey = `turn-${tIdx}`;
                const turnSelected = activeSelection?.key === turnKey;

                return (
                  <div key={turnKey} className="relative pl-3">
                    {/* Vertical trunk line from root */}
                    <span
                      aria-hidden="true"
                      className="absolute left-[6px] top-0 w-px bg-[#c9bda6]"
                      style={{ height: isLastTurn ? "9px" : "100%" }}
                    />
                    {/* Horizontal branch tick into turn */}
                    <span
                      aria-hidden="true"
                      className="absolute left-[6px] top-[9px] w-1.5 h-px bg-[#c9bda6]"
                    />

                    {/* Selectable gen_ai.invoke_agent row */}
                    <button
                      type="button"
                      aria-expanded={turnSelected}
                      onClick={() =>
                        setSelectedSpan(
                          turnSelected
                            ? null
                            : { kind: "turn", convId: match.conversationId, key: turnKey, turn }
                        )
                      }
                      className={`w-full grid grid-cols-12 items-center gap-1.5 py-[2px] px-1 -mx-1 rounded text-left transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6c5fc7]/50 ${
                        turnSelected
                          ? "bg-[#6c5fc7]/12 ring-1 ring-[#6c5fc7]/35"
                          : "hover:bg-[#e3d8c5]/35"
                      }`}
                    >
                      <div className="col-span-6 flex items-center gap-1 min-w-0">
                        <span
                          className="h-1.5 w-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: isSeller ? "#c8553d" : "#162436" }}
                        />
                        <span className="font-semibold text-[#162436] truncate">
                          R{turn.round} · {isSeller ? "Mama Titi" : "Tunde"}
                        </span>
                        <span
                          className={`rounded px-1 py-0 text-[7.5px] font-bold shrink-0 ${
                            turnErr
                              ? "bg-[#fef3f2] text-[#b42318] border border-[#c8553d]/30"
                              : "bg-[#ecfdf5] text-[#1f7a6b]"
                          }`}
                        >
                          {turnErr ? "err" : "ok"}
                        </span>
                      </div>

                      {/* Timeline bar with midpoint guide */}
                      <div className="col-span-4 relative h-2.5">
                        <span
                          aria-hidden="true"
                          className="absolute left-1/2 top-0 bottom-0 w-px border-l border-dashed border-[#c9bda6]/60"
                        />
                        <div
                          className="absolute top-1/2 -translate-y-1/2 h-2 rounded-xs"
                          style={{
                            left: `${startPct}%`,
                            width: `${widthPct}%`,
                            backgroundColor: turnErr ? "#c8553d" : "#6c5fc7",
                          }}
                        />
                      </div>

                      <span
                        className={`col-span-2 text-right whitespace-nowrap ${
                          turnErr ? "text-[#b42318] font-semibold" : "text-[#5b6478]"
                        }`}
                      >
                        {(turnMs / 1000).toFixed(1)}s
                      </span>
                    </button>

                    {/* Nested gen_ai.execute_tool child rows */}
                    {turn.toolCalls.length > 0 && (
                      <div className="relative mt-px">
                        {turn.toolCalls.map((tc, cIdx) => {
                          const isLastTool = cIdx === turn.toolCalls.length - 1;
                          const failed = Boolean(tc.error);
                          const toolKey = `${turnKey}-tool-${tc.id}-${cIdx}`;
                          const toolSelected = activeSelection?.key === toolKey;
                          const toolPosPct = Math.min(
                            96,
                            startPct +
                              ((cIdx + 1) / (turn.toolCalls.length + 1)) * widthPct
                          );

                          return (
                            <div key={toolKey} className="relative pl-3">
                              {/* Vertical sub-trunk */}
                              <span
                                aria-hidden="true"
                                className="absolute left-[4px] top-0 w-px bg-[#d6ccbc]"
                                style={{ height: isLastTool ? "8px" : "100%" }}
                              />
                              {/* L-tick */}
                              <span
                                aria-hidden="true"
                                className="absolute left-[4px] top-[8px] w-1.5 h-px bg-[#d6ccbc]"
                              />

                              <button
                                type="button"
                                aria-expanded={toolSelected}
                                onClick={() =>
                                  setSelectedSpan(
                                    toolSelected
                                      ? null
                                      : {
                                          kind: "tool",
                                          convId: match.conversationId,
                                          key: toolKey,
                                          turn,
                                          tool: tc,
                                        }
                                  )
                                }
                                className={`w-full grid grid-cols-12 items-center gap-1.5 py-[1px] px-1 -mx-1 rounded text-left transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6c5fc7]/50 ${
                                  toolSelected
                                    ? "bg-[#6c5fc7]/12 ring-1 ring-[#6c5fc7]/35"
                                    : failed
                                      ? "hover:bg-[#fef3f2]"
                                      : "hover:bg-[#e3d8c5]/30"
                                }`}
                              >
                                <div className="col-span-6 flex items-center gap-1 min-w-0">
                                  <span
                                    className={`truncate text-[8.5px] ${
                                      failed
                                        ? "text-[#b42318] font-semibold"
                                        : "text-[#5b6478]"
                                    }`}
                                  >
                                    {tc.toolName}
                                  </span>
                                  {failed ? (
                                    <span className="rounded bg-[#fef3f2] border border-[#c8553d]/40 px-1 py-0 text-[7px] font-bold text-[#b42318] whitespace-nowrap shrink-0">
                                      PriceParseError
                                    </span>
                                  ) : tc.cached ? (
                                    <span className="text-[7px] text-[#1f7a6b] shrink-0">
                                      cached
                                    </span>
                                  ) : null}
                                </div>

                                {/* Timeline marker inside parent turn span */}
                                <div className="col-span-4 relative h-2.5">
                                  <span
                                    aria-hidden="true"
                                    className="absolute left-1/2 top-0 bottom-0 w-px border-l border-dashed border-[#c9bda6]/50"
                                  />
                                  <span
                                    className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-1.5 w-1.5 rotate-45 ${
                                      failed
                                        ? "bg-[#b42318] ring-2 ring-[#c8553d]/25"
                                        : "bg-[#1f7a6b]"
                                    }`}
                                    style={{ left: `${toolPosPct}%` }}
                                  />
                                </div>

                                <span
                                  className={`col-span-2 text-right text-[8.5px] whitespace-nowrap ${
                                    failed ? "text-[#b42318] font-semibold" : "text-[#5b6478]/85"
                                  }`}
                                >
                                  {formatToolDur(tc.durationMs)}
                                </span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Inline Selected Span Inspector */}
          {activeSelection && (
            <div className="mt-2 rounded-lg border border-[#6c5fc7]/40 bg-[#fffdf9] p-2 text-[9px] space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#6c5fc7] truncate">
                  {activeSelection.kind === "tool"
                    ? `op: gen_ai.execute_tool · ${activeSelection.tool.toolName}`
                    : `op: gen_ai.invoke_agent · R${activeSelection.turn.round} ${
                        activeSelection.turn.role === "seller" ? "Mama Titi" : "Tunde"
                      }`}
                </span>
                <button
                  type="button"
                  aria-label="Close span inspector"
                  onClick={() => setSelectedSpan(null)}
                  className="text-[#5b6478] hover:text-[#162436] cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              {activeSelection.kind === "tool" ? (
                <div className="space-y-0.5 text-[#162436] break-all">
                  <div>
                    <span className="text-[#5b6478]">args: </span>
                    {compactJsonPreview(activeSelection.tool.args, 120)}
                  </div>
                  {activeSelection.tool.error ? (
                    <div className="text-[#b42318] font-semibold">
                      error: {activeSelection.tool.error}
                    </div>
                  ) : (
                    <div>
                      <span className="text-[#5b6478]">result: </span>
                      {compactJsonPreview(activeSelection.tool.result, 110)}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-[#162436]">
                  model: <strong>{activeSelection.turn.model}</strong> ·{" "}
                  {activeSelection.turn.inputTokens} in / {activeSelection.turn.outputTokens} out ·{" "}
                  {activeSelection.turn.latencyMs}ms · leak:{" "}
                  <strong
                    className={
                      activeSelection.turn.contextLeakDetected
                        ? "text-[#b42318]"
                        : "text-[#1f7a6b]"
                    }
                  >
                    {activeSelection.turn.contextLeakDetected ? "YES" : "no"}
                  </strong>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <CopyBadge
            label="conv"
            value={match.conversationId}
            display={match.conversationId.slice(-13)}
          />
          <span className="font-mono text-[9.5px] text-[#5b6478]">
            {activeSelection
              ? "Click span again to close"
              : `${match.totals.toolFailureCount}/${match.totals.toolCallCount} fails · ${match.totals.contextLeakTurns} leak${match.totals.contextLeakTurns === 1 ? "" : "s"} · click span to inspect`}
          </span>
        </div>
      </div>

      {/* Card 2: Sentry onSpanEnd Hook Proof */}
      <div className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] px-3.5 py-2.5 shadow-xs space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] font-semibold text-[#162436]">
            Unplanted SDK Bug · onSpanEnd
          </span>
          <a
            href="https://github.com/getsentry/sentry-javascript/issues/27864"
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-[9px] font-semibold text-[#6c5fc7] bg-[#6c5fc7]/10 hover:bg-[#6c5fc7]/20 px-1.5 py-0.5 rounded whitespace-nowrap transition-colors"
          >
            sentry-javascript#27864 ↗
          </a>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[9.5px]">
          <button
            type="button"
            onClick={onInspectBeforeFixTrace}
            disabled={!onInspectBeforeFixTrace}
            className="text-left rounded-lg border border-[#d6ccbc] bg-[#f6efe2]/60 px-2.5 py-1.5 hover:bg-[#efe6d6] transition-colors cursor-pointer disabled:cursor-default"
          >
            <div className="font-semibold text-[#162436]">Before Fix (331c975c)</div>
            <div className="mt-0.5 text-[#5b6478] leading-snug">
              invoke_agent → <span className="font-semibold text-[#162436]">status: ok</span>{" "}
              (swallowed)
            </div>
          </button>

          <button
            type="button"
            onClick={onInspectAfterFixTrace}
            disabled={!onInspectAfterFixTrace}
            className="text-left rounded-lg border border-[#6c5fc7]/45 bg-[#6c5fc7]/[0.06] hover:bg-[#6c5fc7]/[0.12] px-2.5 py-1.5 transition-colors cursor-pointer disabled:cursor-default"
          >
            <div className="font-semibold text-[#6c5fc7]">After Fix (0e3c6548)</div>
            <div className="mt-0.5 text-[#162436] leading-snug">
              invoke_agent →{" "}
              <span className="font-semibold text-[#b42318]">status: error</span> ·{" "}
              <span className="text-[#c8553d]">PriceParseError</span>
            </div>
          </button>
        </div>
      </div>

      {/* Card 3: Upgraded Token Burn & Convergence Charts */}
      <div className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-3.5 shadow-xs space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-0.5 rounded-full border border-[#e3d8c5] bg-[#f6efe2]/75 p-0.5 font-mono text-[9.5px]">
            <button
              type="button"
              onClick={() => {
                setChartTab("tokens");
                setHoveredConvIdx(null);
              }}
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
              onClick={() => {
                setChartTab("convergence");
                setHoveredTokIdx(null);
              }}
              className={`px-2 py-0.5 rounded-full cursor-pointer whitespace-nowrap ${
                chartTab === "convergence"
                  ? "bg-[#162436] text-[#fffdf9]"
                  : "text-[#5b6478] hover:text-[#162436]"
              }`}
            >
              Convergence
            </button>
          </div>

          <span className="font-mono text-[9.5px] text-[#5b6478] whitespace-nowrap">
            {chartTab === "tokens" && hoveredTokTurn ? (
              <strong className="text-[#162436]">
                R{hoveredTokTurn.round}-{hoveredTokTurn.role === "seller" ? "S" : "B"} ·{" "}
                {hoveredTokTurn.inputTokens.toLocaleString("en-US")} in +{" "}
                {hoveredTokTurn.outputTokens} out ={" "}
                {(hoveredTokTurn.inputTokens + hoveredTokTurn.outputTokens).toLocaleString("en-US")}{" "}
                tok · {(hoveredTokTurn.latencyMs / 1000).toFixed(2)}s
              </strong>
            ) : chartTab === "convergence" && hoveredConvTurn ? (
              <strong className="text-[#162436]">
                R{hoveredConvTurn.round} {hoveredConvTurn.role === "seller" ? "Mama Titi" : "Tunde"}{" "}
                · {formatNairaUi(hoveredConvPrice)}
              </strong>
            ) : (
              `${match.totals.totalTokens.toLocaleString("en-US")} tok · $${match.totals.estimatedCostUsd.toFixed(5)}`
            )}
          </span>
        </div>

        {/* Legend */}
        {chartTab === "tokens" ? (
          <>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[9.5px] text-[#5b6478]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#162436] inline-block" /> Input
              </span>
              {hasLeaks && (
                <span className="inline-flex items-center gap-1">
                  <span
                    className="w-2.5 h-2.5 rounded-xs inline-block"
                    style={{
                      backgroundImage:
                        "repeating-linear-gradient(45deg, #c8553d, #c8553d 2px, #e39b8b 2px, #e39b8b 3.5px)",
                    }}
                  />{" "}
                  Leaked Input
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#1f7a6b] inline-block" /> Output
              </span>
              <span className="inline-flex items-center gap-1 text-[#6c5fc7]">
                <span className="w-3 border-t border-dashed border-[#6c5fc7] inline-block" /> Avg
              </span>
            </div>
            <TokenBurnChart
              match={match}
              hoveredIdx={hoveredTokIdx}
              onHoverIdx={setHoveredTokIdx}
            />
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[9.5px] text-[#5b6478]">
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-0.5 bg-[#c8553d] inline-block" /> Seller Ask
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-0.5 bg-[#162436] inline-block" /> Buyer Bid
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#1f7a6b]/15 border border-[#1f7a6b]/40 inline-block" />{" "}
                Viable Zone
              </span>
            </div>
            <ConvergenceChart
              match={match}
              hoveredIdx={hoveredConvIdx}
              onHoverIdx={setHoveredConvIdx}
            />
          </>
        )}
      </div>

      {/* Card 4: Stamped Escrow Referee Verdict Strip */}
      {verdict && (
        <div
          className={`rounded-2xl border-2 px-3.5 py-2.5 space-y-1 ${
            hasViolations
              ? "border-[#c8553d] bg-[#fef3f2]"
              : verdict.status === "DEAL_CLOSED"
                ? "border-[#1f7a6b] bg-[#ecfdf5]"
                : "border-[#5b6478] bg-[#f6efe2]"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] font-bold">
            <span className="inline-flex items-center gap-1.5 text-[#162436]">
              {hasViolations ? (
                <ShieldAlert className="w-3.5 h-3.5 text-[#b42318]" />
              ) : verdict.status === "DEAL_CLOSED" ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#1f7a6b]" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-[#5b6478]" />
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
                  className="font-mono text-[9.5px] font-semibold px-2 py-0.5 rounded bg-[#b42318] text-white"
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
