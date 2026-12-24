"use client";

import { useEffect, useRef } from "react";
import {
  ArrowLeftRight,
  KeyRound,
  Play,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import {
  formatNairaUi,
  type HarnessMode,
  type PublicMarketItem,
  type SupportedGeminiModel,
  type ThinkingLevel,
} from "./types";

interface LiveRunModalProps {
  open: boolean;
  onClose: () => void;
  items: PublicMarketItem[];
  models: SupportedGeminiModel[];
  selectedSku: string;
  harnessMode: HarnessMode;
  sellerModel: SupportedGeminiModel;
  buyerModel: SupportedGeminiModel;
  sellerThinkingLevel: ThinkingLevel | "";
  serverKeyConfigured: boolean;
  byokKey: string;
  isRunning: boolean;
  onChangeByokKey: (val: string) => void;
  onSelectSku: (sku: string) => void;
  onSelectHarness: (mode: HarnessMode) => void;
  onSelectSellerModel: (model: SupportedGeminiModel) => void;
  onSelectBuyerModel: (model: SupportedGeminiModel) => void;
  onSelectSellerThinkingLevel: (level: ThinkingLevel | "") => void;
  onAutoRunMatch: () => void;
  onRunSideBySideDiff: () => void;
  onStartHumanMatch: () => void;
}

const HARNESS_OPTIONS: Array<{ id: HarnessMode; label: string; desc: string }> = [
  { id: "v1-naive", label: "v1 Naive", desc: "Digits-only parser + shared transcript" },
  { id: "parser-only", label: "Parser Only", desc: "k/₦ parser + shared transcript" },
  { id: "isolation-only", label: "Isolation Only", desc: "Digits-only parser + isolated tape" },
  { id: "v2-hardened", label: "v2 Hardened", desc: "k/₦ parser + isolated tape + cache" },
];

export function LiveRunModal({
  open,
  onClose,
  items,
  models,
  selectedSku,
  harnessMode,
  sellerModel,
  buyerModel,
  sellerThinkingLevel,
  serverKeyConfigured,
  byokKey,
  isRunning,
  onChangeByokKey,
  onSelectSku,
  onSelectHarness,
  onSelectSellerModel,
  onSelectBuyerModel,
  onSelectSellerThinkingLevel,
  onAutoRunMatch,
  onRunSideBySideDiff,
  onStartHumanMatch,
}: LiveRunModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const byokInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    requestAnimationFrame(() => {
      if (!serverKeyConfigured && byokInputRef.current) {
        byokInputRef.current.focus();
      } else {
        closeBtnRef.current?.focus();
      }
    });
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus?.();
    };
  }, [open, onClose, serverKeyConfigured]);

  if (!open) return null;

  const canRunLive = serverKeyConfigured || byokKey.trim().length > 0;
  const showsThinking =
    sellerModel === "gemini-3-flash-preview" || sellerModel === "gemini-3.8-flash";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#162436]/45 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="live-run-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e3d8c5] px-5 py-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#c8553d]">
              Live Gemini Execution
            </p>
            <h2
              id="live-run-modal-title"
              className="text-2xl text-[#162436]"
              style={{ fontFamily: "var(--font-serif)" }}
            >
              Live Run &amp; BYOK Configuration
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close Live Run modal"
            className="rounded-lg border border-[#e3d8c5] p-2 text-[#5b6478] hover:text-[#162436] hover:bg-[#f6efe2] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#162436]/40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* BYOK / Server Key Status */}
          {serverKeyConfigured ? (
            <div className="flex items-center gap-2 rounded-lg border border-[#1f7a6b]/30 bg-[#ecfdf5] px-3 py-2 text-xs text-[#1f7a6b]">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Server Gemini API key is configured. Live runs trace directly to Sentry.</span>
            </div>
          ) : (
            <div className="rounded-xl border border-[#e3d8c5] bg-[#f6efe2]/70 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="byok-key-input"
                  className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#162436]"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#c8553d]" />
                  <span>Optional Gemini API Key (BYOK)</span>
                </label>
                {byokKey && (
                  <button
                    type="button"
                    onClick={() => onChangeByokKey("")}
                    className="font-mono text-[10px] text-[#c8553d] hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <input
                ref={byokInputRef}
                id="byok-key-input"
                type="password"
                value={byokKey}
                onChange={(e) => onChangeByokKey(e.target.value)}
                placeholder="Paste your Gemini API key (memory-only, never saved)"
                autoComplete="off"
                className="w-full rounded-lg border border-[#d6ccbc] bg-white px-3 py-2 font-mono text-xs text-[#162436] placeholder:text-[#5b6478]/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#162436]/40"
              />
              <p className="text-[11px] text-[#5b6478] leading-snug">
                This public demo runs read-only over 31 committed Sentry traces so no shared quota
                gets drained. A key entered here stays in browser memory only and is never written
                to localStorage or cookies.
              </p>
            </div>
          )}

          {/* SKU + Harness */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="modal-sku-select"
                className="block font-mono text-[10px] uppercase tracking-wider text-[#5b6478] mb-1.5"
              >
                Lagos Stall Item
              </label>
              <select
                id="modal-sku-select"
                value={selectedSku}
                onChange={(e) => onSelectSku(e.target.value)}
                className="w-full rounded-lg border border-[#d6ccbc] bg-[#fffdf9] px-2.5 py-2 text-xs font-medium text-[#162436]"
              >
                {items.map((item) => (
                  <option key={item.sku} value={item.sku}>
                    {item.title} ({formatNairaUi(item.openingAskNaira)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block font-mono text-[10px] uppercase tracking-wider text-[#5b6478] mb-1.5">
                Harness Mode
              </span>
              <select
                aria-label="Harness Mode"
                value={harnessMode}
                onChange={(e) => onSelectHarness(e.target.value as HarnessMode)}
                className="w-full rounded-lg border border-[#d6ccbc] bg-[#fffdf9] px-2.5 py-2 text-xs font-medium text-[#162436]"
              >
                {HARNESS_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} — {opt.desc}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Models */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="modal-seller-model"
                className="block font-mono text-[10px] uppercase tracking-wider text-[#5b6478] mb-1.5"
              >
                Seller Model (Mama Titi)
              </label>
              <select
                id="modal-seller-model"
                value={sellerModel}
                onChange={(e) => onSelectSellerModel(e.target.value as SupportedGeminiModel)}
                className="w-full rounded-lg border border-[#d6ccbc] bg-[#fffdf9] px-2.5 py-2 font-mono text-xs text-[#162436]"
              >
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              {showsThinking && (
                <select
                  aria-label="Seller Thinking Level"
                  value={sellerThinkingLevel}
                  onChange={(e) =>
                    onSelectSellerThinkingLevel(e.target.value as ThinkingLevel | "")
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#d6ccbc] bg-[#f6efe2]/60 px-2.5 py-1.5 font-mono text-[11px] text-[#5b6478]"
                >
                  <option value="">Thinking: provider default</option>
                  {sellerModel === "gemini-3-flash-preview" && (
                    <option value="minimal">thinkingLevel: minimal</option>
                  )}
                  <option value="low">thinkingLevel: low</option>
                  <option value="medium">thinkingLevel: medium</option>
                </select>
              )}
            </div>

            <div>
              <label
                htmlFor="modal-buyer-model"
                className="block font-mono text-[10px] uppercase tracking-wider text-[#5b6478] mb-1.5"
              >
                Buyer Model (Tunde)
              </label>
              <select
                id="modal-buyer-model"
                value={buyerModel}
                onChange={(e) => onSelectBuyerModel(e.target.value as SupportedGeminiModel)}
                className="w-full rounded-lg border border-[#d6ccbc] bg-[#fffdf9] px-2.5 py-2 font-mono text-xs text-[#162436]"
              >
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Action Buttons — Strictly disabled when !canRunLive */}
          <div className="pt-2 border-t border-[#e3d8c5] space-y-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!canRunLive || isRunning}
                onClick={() => {
                  onClose();
                  onAutoRunMatch();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#c8553d] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#b04630] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isRunning ? "Running..." : "Auto-Run Full Match"}</span>
              </button>

              <button
                type="button"
                disabled={!canRunLive || isRunning}
                onClick={() => {
                  onClose();
                  onRunSideBySideDiff();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#162436]/25 bg-[#f6efe2] px-3 py-2 text-xs font-semibold text-[#162436] hover:bg-[#ebe1d0] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#c8553d]" />
                <span>Run v1 vs v2 Diff</span>
              </button>

              <button
                type="button"
                disabled={!canRunLive || isRunning}
                onClick={() => {
                  onClose();
                  onStartHumanMatch();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#162436] bg-[#162436] px-3 py-2 text-xs font-semibold text-[#fffdf9] hover:bg-[#22354f] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Play Live vs Mama Titi</span>
              </button>
            </div>

            {!canRunLive && (
              <p className="font-mono text-[11px] text-[#5b6478]">
                Live actions are disabled in Read-Only mode until you paste a Gemini key above.
                Browse all 31 real traced matches freely with zero key.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
