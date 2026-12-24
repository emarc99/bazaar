"use client";

import { useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Coins,
  Send,
  Wrench,
} from "lucide-react";
import { formatNairaUi, type ToolCallRecord, type TurnEntry } from "./types";

interface NegotiationTapeProps {
  turns: TurnEntry[];
  isRunning: boolean;
  waitingForHuman: boolean;
  latestSellerQuote?: number;
  humanError: string | null;
  emptyHint?: string;
  headerRight?: React.ReactNode;
  onHumanBid: (priceInput: string, message: string) => void;
  onHumanAccept: () => void;
  onHumanWalkAway: () => void;
}

function ToolSpanPill({ tool }: { tool: ToolCallRecord }) {
  const [expanded, setExpanded] = useState(Boolean(tool.error));
  const failed = Boolean(tool.error);

  return (
    <div
      className={`rounded-md border text-[11px] font-mono ${
        failed
          ? "border-[#f04438]/40 bg-[#fef3f2] text-[#912018]"
          : "border-[#ded6c8] bg-[#faf6ef] text-[#3f495c]"
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left cursor-pointer"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {expanded ? (
            <ChevronDown className="w-3 h-3 shrink-0" />
          ) : (
            <ChevronRight className="w-3 h-3 shrink-0" />
          )}
          <Wrench className="w-3 h-3 shrink-0" />
          <span className="font-semibold truncate">{tool.toolName}</span>
          {failed ? (
            <span className="px-1.5 py-0.2 rounded bg-[#b42318] text-white text-[10px]">
              ERROR · RETRY
            </span>
          ) : tool.cached ? (
            <span className="px-1.5 py-0.2 rounded bg-[#1b7f5a]/15 text-[#1b7f5a] text-[10px]">
              CACHED
            </span>
          ) : (
            <span className="px-1.5 py-0.2 rounded bg-[#14213d]/10 text-[#14213d] text-[10px]">
              OK
            </span>
          )}
        </div>
        <span className="text-[10px] text-[#5b6478] shrink-0">
          {tool.durationMs <= 0 ? "<1ms" : `${tool.durationMs}ms`}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-[#ded6c8]/70 px-2.5 py-2 space-y-1 text-[10px] overflow-x-auto">
          <div>
            <span className="text-[#5b6478]">args: </span>
            <span>{JSON.stringify(tool.args)}</span>
          </div>
          {tool.error && (
            <div className="text-[#b42318] font-semibold">error: {tool.error}</div>
          )}
          {tool.result && (
            <div className="text-[#14213d]">result: {JSON.stringify(tool.result)}</div>
          )}
        </div>
      )}
    </div>
  );
}

export function NegotiationTape({
  turns,
  isRunning,
  waitingForHuman,
  latestSellerQuote,
  humanError,
  emptyHint,
  headerRight,
  onHumanBid,
  onHumanAccept,
  onHumanWalkAway,
}: NegotiationTapeProps) {
  const [bidInput, setBidInput] = useState("");
  const [bidMessage, setBidMessage] = useState("");

  function submitHumanCounter(e: React.FormEvent) {
    e.preventDefault();
    if (!bidInput.trim() || isRunning) return;
    onHumanBid(bidInput.trim(), bidMessage.trim());
    setBidInput("");
    setBidMessage("");
  }

  return (
    <section className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-4 sm:p-5 shadow-xs flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#e3d8c5]">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#c8553d] font-semibold">
            Stall Dialogue &amp; Tool Execution Tape
          </span>
          <h2 className="text-xl text-[#162436]" style={{ fontFamily: "var(--font-serif)" }}>
            Balogun Counter Transcript
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {headerRight}
          <span className="font-mono text-[11px] px-2 py-1 rounded-md bg-[#f6efe2] border border-[#e3d8c5] text-[#5b6478] whitespace-nowrap">
            {turns.length} {turns.length === 1 ? "turn" : "turns"}
          </span>
        </div>
      </div>

      {turns.length === 0 ? (
        <div className="py-12 px-4 text-center space-y-2">
          <p className="font-mono text-xs uppercase tracking-widest text-[#5b6478]">
            Counter Ready
          </p>
          <p className="text-sm text-[#5b6478] max-w-md mx-auto">
            {emptyHint ??
              "Pick any harness mode above or load a recorded trace from Multi-SKU & Models to inspect turn-by-turn dialogue, tool calls, and token burn."}
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {turns.map((turn, idx) => {
            const isSeller = turn.role === "seller";
            const isHuman = turn.role === "human";
            const badgeStyle = isSeller
              ? "bg-[#d95d39]/15 text-[#b5401f] border-[#d95d39]/30"
              : isHuman
                ? "bg-[#1b7f5a]/15 text-[#1b7f5a] border-[#1b7f5a]/30"
                : "bg-[#14213d]/10 text-[#14213d] border-[#14213d]/20";

            const priceTag =
              turn.acceptedPriceNaira !== undefined
                ? {
                    label: `ACCEPTED ${formatNairaUi(turn.acceptedPriceNaira)}`,
                    cls: "bg-[#1b7f5a] text-white",
                  }
                : turn.walkedAway
                  ? { label: "WALKED AWAY", cls: "bg-[#5b6478] text-white" }
                  : turn.quotedPriceNaira !== undefined
                    ? {
                        label: `ASK ${formatNairaUi(turn.quotedPriceNaira)}`,
                        cls: "bg-[#d95d39] text-white",
                      }
                    : turn.bidPriceNaira !== undefined
                      ? {
                          label: `BID ${formatNairaUi(turn.bidPriceNaira)}`,
                          cls: "bg-[#14213d] text-white",
                        }
                      : null;

            return (
              <article
                key={`${turn.round}-${turn.role}-${idx}`}
                className={`rounded-lg border p-3.5 transition-colors ${
                  turn.contextLeakDetected
                    ? "border-[#f79009] bg-[#fffcf5]"
                    : "border-[#e4dccf] bg-[#faf6ef]/45"
                }`}
              >
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#5b6478]">
                      R{turn.round}
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded border ${badgeStyle}`}
                    >
                      {turn.agentName}
                    </span>
                    <span className="font-mono text-[10px] text-[#5b6478]">
                      {turn.model}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {priceTag && (
                      <span
                        className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded ${priceTag.cls}`}
                      >
                        {priceTag.label}
                      </span>
                    )}
                    {turn.model !== "human" && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#5b6478]">
                        <Clock className="w-3 h-3" />
                        {turn.latencyMs}ms
                      </span>
                    )}
                    {turn.model !== "human" && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#5b6478]">
                        <Coins className="w-3 h-3" />
                        {turn.inputTokens} in / {turn.outputTokens} out
                      </span>
                    )}
                  </div>
                </div>

                {/* Context Leak Alert */}
                {turn.contextLeakDetected && (
                  <div className="mt-2.5 flex items-start gap-2 rounded-md border border-[#f79009]/50 bg-[#fffaeb] px-2.5 py-2 text-xs text-[#93370d]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#dc6803]" />
                    <div>
                      <span className="font-mono font-semibold text-[11px]">
                        CONTEXT LEAK IN gen_ai.input.messages:
                      </span>{" "}
                      <span>
                        Shared unfiltered history exposed Seller&apos;s confidential{" "}
                        <code>wholesaleCostNaira</code> and <code>sellerFloorNaira</code> to the
                        Buyer agent.
                      </span>
                    </div>
                  </div>
                )}

                {/* Spoken Dialogue */}
                <p className="mt-2.5 text-sm text-[#14213d] leading-relaxed">
                  &ldquo;{turn.spokenText}&rdquo;
                </p>

                {/* Tool Spans */}
                {turn.toolCalls.length > 0 && (
                  <div className="mt-2.5 space-y-1.5">
                    {turn.toolCalls.map((tc) => (
                      <ToolSpanPill key={tc.id} tool={tc} />
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Human Counter-Offer Form when playing Human vs Mama Titi */}
      {waitingForHuman && (
        <form
          onSubmit={submitHumanCounter}
          className="mt-4 rounded-lg border-2 border-[#14213d] bg-[#f4efe4] p-3.5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold text-[#14213d]">
              YOUR TURN AT THE STALL COUNTER
            </span>
            {latestSellerQuote !== undefined && (
              <span className="font-mono text-xs text-[#d95d39]">
                Latest Ask: {formatNairaUi(latestSellerQuote)}
              </span>
            )}
          </div>

          {humanError && (
            <div className="flex items-center gap-2 rounded bg-[#fef3f2] border border-[#f04438]/40 px-2.5 py-1.5 text-xs text-[#b42318]">
              <AlertOctagon className="w-4 h-4 shrink-0" />
              <span>{humanError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              placeholder='Offer e.g. "28k" or "₦28,500"'
              value={bidInput}
              onChange={(e) => setBidInput(e.target.value)}
              disabled={isRunning}
              className="rounded-md border border-[#d6ccbc] bg-white px-3 py-2 text-xs font-mono text-[#14213d]"
            />
            <input
              type="text"
              placeholder="Optional market banter to Mama Titi..."
              value={bidMessage}
              onChange={(e) => setBidMessage(e.target.value)}
              disabled={isRunning}
              className="sm:col-span-2 rounded-md border border-[#d6ccbc] bg-white px-3 py-2 text-xs text-[#14213d]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={isRunning || !bidInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#14213d] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1e3159] cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isRunning ? "Mama Titi Replying..." : "Send Counter-Offer"}</span>
            </button>

            {latestSellerQuote !== undefined && (
              <button
                type="button"
                disabled={isRunning}
                onClick={onHumanAccept}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1b7f5a] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#156648] cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Accept {formatNairaUi(latestSellerQuote)}</span>
              </button>
            )}

            <button
              type="button"
              disabled={isRunning}
              onClick={onHumanWalkAway}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#d6ccbc] bg-white px-3 py-1.5 text-xs font-medium text-[#5b6478] hover:text-[#14213d] cursor-pointer disabled:opacity-50"
            >
              <span>Walk Away</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
