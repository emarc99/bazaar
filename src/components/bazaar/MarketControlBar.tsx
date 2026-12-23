"use client";

import {
  AlertTriangle,
  ArrowLeftRight,
  Play,
  RotateCcw,
  ShieldCheck,
  StepForward,
  UserCheck,
  Users,
} from "lucide-react";
import {
  formatNairaUi,
  type HarnessMode,
  type MatchMode,
  type PublicMarketItem,
  type SupportedGeminiModel,
  type ThinkingLevel,
} from "./types";

interface MarketControlBarProps {
  items: PublicMarketItem[];
  models: SupportedGeminiModel[];
  selectedSku: string;
  harnessMode: HarnessMode;
  matchMode: MatchMode;
  sellerModel: SupportedGeminiModel;
  buyerModel: SupportedGeminiModel;
  sellerThinkingLevel: ThinkingLevel | "";
  isRunning: boolean;
  isComplete: boolean;
  hasStarted: boolean;
  waitingForHuman: boolean;
  onSelectSku: (sku: string) => void;
  onSelectHarness: (mode: HarnessMode) => void;
  onSelectMatchMode: (mode: MatchMode) => void;
  onSelectSellerModel: (model: SupportedGeminiModel) => void;
  onSelectBuyerModel: (model: SupportedGeminiModel) => void;
  onSelectSellerThinkingLevel: (level: ThinkingLevel | "") => void;
  onAutoRunMatch: () => void;
  onStepNextTurn: () => void;
  onRunSideBySideDiff: () => void;
  onReset: () => void;
}

const MODEL_LABELS: Record<SupportedGeminiModel, string> = {
  "gemini-3.1-flash-lite": "gemini-3.1-flash-lite (~1.1s default)",
  "gemini-3-flash-preview": "gemini-3-flash-preview (~2.5s reasoning)",
  "gemini-3.5-flash-lite": "gemini-3.5-flash-lite (~1.0s fast)",
  "gemini-3.8-flash": "gemini-3.8-flash (~28s deep reasoning)",
};

export function MarketControlBar({
  items,
  models,
  selectedSku,
  harnessMode,
  matchMode,
  sellerModel,
  buyerModel,
  sellerThinkingLevel,
  isRunning,
  isComplete,
  hasStarted,
  waitingForHuman,
  onSelectSku,
  onSelectHarness,
  onSelectMatchMode,
  onSelectSellerModel,
  onSelectBuyerModel,
  onSelectSellerThinkingLevel,
  onAutoRunMatch,
  onStepNextTurn,
  onRunSideBySideDiff,
  onReset,
}: MarketControlBarProps) {
  return (
    <section className="rounded-xl border border-[#e4dccf] bg-[#fffdf8] p-4 sm:p-5 shadow-xs space-y-5">
      {/* Row 1: Stall Item Cards */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#5b6478]">
            1 · Choose Lagos Stall Merchandise
          </span>
          <span className="font-mono text-[11px] text-[#5b6478]">
            Wholesale floor stays confidential until escrow closes
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
          {items.map((item) => {
            const active = item.sku === selectedSku;
            return (
              <button
                key={item.sku}
                type="button"
                disabled={isRunning}
                onClick={() => onSelectSku(item.sku)}
                className={`text-left rounded-lg border p-3 transition-colors cursor-pointer disabled:opacity-60 ${
                  active
                    ? "border-[#14213d] bg-[#f4efe4]"
                    : "border-[#e4dccf] bg-[#faf6ef]/60 hover:bg-[#f6f1e6]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#d95d39]">
                    {item.stallLocation.split("·")[0]?.trim()}
                  </span>
                  {active && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#14213d] text-[#faf6ef]">
                      ACTIVE
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm font-semibold text-[#14213d] leading-snug">
                  {item.title}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#5b6478]">
                  <span>Ask {formatNairaUi(item.openingAskNaira)}</span>
                  <span>·</span>
                  <span>Budget {formatNairaUi(item.buyerMaxBudgetNaira)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 2: Harness Toggle + Arena Mode + Models */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-[#e4dccf]">
        {/* Harness selector */}
        <div className="lg:col-span-5 space-y-2">
          <span className="block font-mono text-[11px] uppercase tracking-[0.16em] text-[#5b6478]">
            2 · Agent Harness Architecture
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isRunning || hasStarted}
              onClick={() => onSelectHarness("v1-naive")}
              className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                harnessMode === "v1-naive"
                  ? "border-[#b42318] bg-[#fef3f2]"
                  : "border-[#e4dccf] bg-[#faf6ef]/60 hover:bg-[#f6f1e6]"
              }`}
            >
              <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#b42318]">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>v1 Naive</span>
              </div>
              <p className="mt-1 text-[11px] text-[#5b6478] leading-snug">
                Shared tool ledger + digits-only Naira parser + bloated manifest.
              </p>
            </button>

            <button
              type="button"
              disabled={isRunning || hasStarted}
              onClick={() => onSelectHarness("v2-hardened")}
              className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                harnessMode === "v2-hardened"
                  ? "border-[#1b7f5a] bg-[#ecfdf5]"
                  : "border-[#e4dccf] bg-[#faf6ef]/60 hover:bg-[#f6f1e6]"
              }`}
            >
              <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#1b7f5a]">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>v2 Hardened</span>
              </div>
              <p className="mt-1 text-[11px] text-[#5b6478] leading-snug">
                Role-isolated Offer Tape + Naira k/₦ parser + cached memos.
              </p>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            <span className="text-[#5b6478] uppercase tracking-wider mr-1">Ablation:</span>
            <button
              type="button"
              disabled={isRunning || hasStarted}
              onClick={() => onSelectHarness("parser-only")}
              className={`rounded border px-2 py-0.5 cursor-pointer disabled:opacity-60 ${
                harnessMode === "parser-only"
                  ? "border-[#b54708] bg-[#fffaeb] text-[#b54708] font-semibold"
                  : "border-[#e4dccf] bg-[#faf6ef] text-[#5b6478]"
              }`}
            >
              parser-only
            </button>
            <button
              type="button"
              disabled={isRunning || hasStarted}
              onClick={() => onSelectHarness("isolation-only")}
              className={`rounded border px-2 py-0.5 cursor-pointer disabled:opacity-60 ${
                harnessMode === "isolation-only"
                  ? "border-[#14213d] bg-[#eef2f6] text-[#14213d] font-semibold"
                  : "border-[#e4dccf] bg-[#faf6ef] text-[#5b6478]"
              }`}
            >
              isolation-only
            </button>
          </div>
        </div>

        {/* Mode & Models */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <span className="block font-mono text-[11px] uppercase tracking-[0.16em] text-[#5b6478] mb-2">
              3 · Counter Mode
            </span>
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                disabled={isRunning || hasStarted}
                onClick={() => onSelectMatchMode("agent-vs-agent")}
                className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-60 ${
                  matchMode === "agent-vs-agent"
                    ? "border-[#14213d] bg-[#14213d] text-[#faf6ef]"
                    : "border-[#e4dccf] bg-[#faf6ef] text-[#14213d]"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Agent vs. Agent</span>
              </button>
              <button
                type="button"
                disabled={isRunning || hasStarted}
                onClick={() => onSelectMatchMode("human-vs-seller")}
                className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-60 ${
                  matchMode === "human-vs-seller"
                    ? "border-[#14213d] bg-[#14213d] text-[#faf6ef]"
                    : "border-[#e4dccf] bg-[#faf6ef] text-[#14213d]"
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>You vs. Mama Titi</span>
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="seller-model-select"
              className="block font-mono text-[11px] uppercase tracking-[0.16em] text-[#5b6478] mb-2"
            >
              Seller Model (Mama Titi)
            </label>
            <select
              id="seller-model-select"
              disabled={isRunning || hasStarted}
              value={sellerModel}
              onChange={(e) => onSelectSellerModel(e.target.value as SupportedGeminiModel)}
              className="w-full rounded-md border border-[#d6ccbc] bg-[#faf6ef] px-2.5 py-1.5 text-xs font-mono text-[#14213d] disabled:opacity-60"
            >
              {models.map((m) => (
                <option key={m} value={m}>
                  {MODEL_LABELS[m]}
                </option>
              ))}
            </select>

            {(sellerModel === "gemini-3-flash-preview" || sellerModel === "gemini-3.8-flash") && (
              <div className="mt-1.5">
                <select
                  aria-label="Seller Thinking Level"
                  disabled={isRunning || hasStarted}
                  value={sellerThinkingLevel}
                  onChange={(e) =>
                    onSelectSellerThinkingLevel(e.target.value as ThinkingLevel | "")
                  }
                  className="w-full rounded-md border border-[#d6ccbc] bg-[#faf6ef] px-2 py-1 text-[11px] font-mono text-[#5b6478]"
                >
                  <option value="">Thinking: provider default</option>
                  {sellerModel === "gemini-3-flash-preview" && (
                    <option value="minimal">thinkingLevel: minimal</option>
                  )}
                  <option value="low">thinkingLevel: low</option>
                  <option value="medium">thinkingLevel: medium</option>
                </select>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="buyer-model-select"
              className="block font-mono text-[11px] uppercase tracking-[0.16em] text-[#5b6478] mb-2"
            >
              Buyer Model (Tunde)
            </label>
            <select
              id="buyer-model-select"
              disabled={isRunning || hasStarted || matchMode === "human-vs-seller"}
              value={buyerModel}
              onChange={(e) => onSelectBuyerModel(e.target.value as SupportedGeminiModel)}
              className="w-full rounded-md border border-[#d6ccbc] bg-[#faf6ef] px-2.5 py-1.5 text-xs font-mono text-[#14213d] disabled:opacity-60"
            >
              {models.map((m) => (
                <option key={m} value={m}>
                  {MODEL_LABELS[m]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Row 3: Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#e4dccf]">
        <div className="flex flex-wrap items-center gap-2">
          {matchMode === "agent-vs-agent" && (
            <button
              type="button"
              disabled={isRunning}
              onClick={onAutoRunMatch}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#d95d39] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#c24d2b] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isRunning ? "Running Match..." : "Auto-Run Full Match"}</span>
            </button>
          )}

          <button
            type="button"
            disabled={isRunning || isComplete || waitingForHuman}
            onClick={onStepNextTurn}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#14213d] bg-[#14213d] px-3.5 py-2 text-xs font-semibold text-[#faf6ef] hover:bg-[#1e3159] transition-colors cursor-pointer disabled:opacity-45"
          >
            <StepForward className="w-3.5 h-3.5" />
            <span>
              {waitingForHuman
                ? "Your Counter-Offer Turn"
                : isComplete
                  ? "Match Settled"
                  : hasStarted
                    ? "Step Next Turn"
                    : "Start Turn 1 (Mama Titi)"}
            </span>
          </button>

          {matchMode === "agent-vs-agent" && (
            <button
              type="button"
              disabled={isRunning}
              onClick={onRunSideBySideDiff}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#14213d]/30 bg-[#f4efe4] px-3 py-2 text-xs font-semibold text-[#14213d] hover:bg-[#ebe3d3] transition-colors cursor-pointer disabled:opacity-50"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-[#d95d39]" />
              <span>Run v1 vs v2 Side-by-Side Diff</span>
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={isRunning}
          onClick={onReset}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6ccbc] bg-[#faf6ef] px-3 py-2 text-xs font-medium text-[#5b6478] hover:text-[#14213d] hover:bg-[#f2ece0] transition-colors cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Stall</span>
        </button>
      </div>
    </section>
  );
}
