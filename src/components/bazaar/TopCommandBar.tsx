"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, KeyRound } from "lucide-react";
import { formatNairaUi, type PublicMarketItem } from "./types";

export type ActiveTab = "overview" | "replay" | "benchmark" | "bugs" | "play";

interface TopCommandBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  items: PublicMarketItem[];
  selectedSku: string;
  onSelectSku: (sku: string) => void;
  verifiedTraceCount: number;
  canRunLive: boolean;
  onOpenLiveModal: () => void;
}

const TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: "overview", label: "Causal Overview" },
  { id: "replay", label: "Match Replay" },
  { id: "benchmark", label: "Multi-SKU & Models" },
  { id: "bugs", label: "7 Real Bugs" },
  { id: "play", label: "Play Mama Titi" },
];

const SHORT_SKU_LABELS: Record<string, string> = {
  "ankara-hollandaise-6yd": "Vlisco Hollandaise 6yd",
  "tokunbo-thinkpad-t480s": "ThinkPad T480s",
  "ofada-rice-50kg": "Ofada Rice 50kg",
  "inverter-battery-200ah": "Inverter Battery 200Ah",
};

export function TopCommandBar({
  activeTab,
  onSelectTab,
  items,
  selectedSku,
  onSelectSku,
  verifiedTraceCount,
  canRunLive,
  onOpenLiveModal,
}: TopCommandBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [focusedOptIdx, setFocusedOptIdx] = useState(0);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!menuOpen) return;
    const initialIdx = Math.max(
      0,
      items.findIndex((i) => i.sku === selectedSku)
    );
    setFocusedOptIdx(initialIdx);
    requestAnimationFrame(() => optionRefs.current[initialIdx]?.focus());

    function onDocClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, items, selectedSku]);

  const activeItem = items.find((i) => i.sku === selectedSku) ?? items[0] ?? null;

  return (
    <header className="sticky top-0 z-30 border-b border-[#e3d8c5] bg-[#fffdf9]/95 backdrop-blur-sm">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 min-h-14 py-2 xl:py-0 flex flex-wrap xl:flex-nowrap items-center justify-between gap-3">
        {/* Left: Brand + Verified Trace Pill */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onSelectTab("overview")}
            className="text-[28px] leading-none tracking-tight text-[#162436] cursor-pointer rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#162436]/40"
            style={{ fontFamily: "var(--font-serif)" }}
          >
            BAZAAR
          </button>
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[#1f7a6b]/25 bg-[#ecfdf5] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[#1f7a6b] whitespace-nowrap">
            <span className="h-1.5 w-1.5 rounded-full bg-[#1f7a6b]" />
            {verifiedTraceCount > 0
              ? `${verifiedTraceCount} Verified Sentry Traces`
              : "Sentry emarc99/bazaar"}
          </span>
        </div>

        {/* Center: Segmented Tabs */}
        <nav
          aria-label="Primary views"
          role="tablist"
          className="order-3 xl:order-2 w-full xl:w-auto flex flex-wrap xl:flex-nowrap items-center gap-1 xl:gap-0.5 rounded-2xl xl:rounded-full border border-[#e3d8c5] bg-[#f6efe2]/75 p-1"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectTab(tab.id)}
                className={`px-3 py-1.5 min-h-[34px] rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#162436]/40 ${
                  active
                    ? "bg-[#162436] text-[#fffdf9]"
                    : "text-[#5b6478] hover:text-[#162436]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Right: Custom SKU Menu + BYOK Modal Button */}
        <div className="order-2 xl:order-3 flex items-center gap-2 shrink-0">
          <div ref={menuRef} className="relative hidden sm:block">
            <button
              ref={triggerRef}
              type="button"
              aria-haspopup="listbox"
              aria-expanded={menuOpen}
              aria-label="Select Lagos stall SKU"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="inline-flex h-9 items-center justify-between gap-2 rounded-lg border border-[#d6ccbc] bg-[#fffdf9] px-2.5 text-xs font-medium text-[#162436] hover:bg-[#f6efe2] whitespace-nowrap cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#162436]/40"
            >
              <span>
                {activeItem
                  ? `${SHORT_SKU_LABELS[activeItem.sku] ?? activeItem.title} (${formatNairaUi(
                      activeItem.openingAskNaira
                    )})`
                  : "Loading items…"}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#5b6478] shrink-0 transition-transform ${
                  menuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {menuOpen && items.length > 0 && (
              <div
                role="listbox"
                aria-label="Lagos stall items"
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    const next = (focusedOptIdx + 1) % items.length;
                    setFocusedOptIdx(next);
                    optionRefs.current[next]?.focus();
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    const prev = (focusedOptIdx - 1 + items.length) % items.length;
                    setFocusedOptIdx(prev);
                    optionRefs.current[prev]?.focus();
                  } else if (e.key === "Home") {
                    e.preventDefault();
                    setFocusedOptIdx(0);
                    optionRefs.current[0]?.focus();
                  } else if (e.key === "End") {
                    e.preventDefault();
                    const last = items.length - 1;
                    setFocusedOptIdx(last);
                    optionRefs.current[last]?.focus();
                  }
                }}
                className="absolute right-0 mt-1.5 w-64 rounded-xl border border-[#e3d8c5] bg-[#fffdf9] p-1 shadow-lg z-40"
              >
                {items.map((item, idx) => {
                  const selected = item.sku === selectedSku;
                  return (
                    <button
                      key={item.sku}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onSelectSku(item.sku);
                        setMenuOpen(false);
                        triggerRef.current?.focus();
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#162436]/40 ${
                        selected
                          ? "bg-[#f6efe2] text-[#162436] font-semibold"
                          : "text-[#162436] hover:bg-[#f6efe2]/60"
                      }`}
                    >
                      <span className="truncate">
                        {SHORT_SKU_LABELS[item.sku] ?? item.title}
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-[#5b6478] shrink-0">
                        {formatNairaUi(item.openingAskNaira)}
                        {selected && <Check className="w-3 h-3 text-[#1f7a6b]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenLiveModal}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#162436]/40 ${
              canRunLive
                ? "border-[#1f7a6b]/40 bg-[#ecfdf5] text-[#1f7a6b] hover:bg-[#d8f3e8]"
                : "border-[#d6ccbc] bg-[#fffdf9] text-[#162436] hover:bg-[#f6efe2]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                canRunLive ? "bg-[#1f7a6b]" : "bg-[#5b6478]/50"
              }`}
            />
            <KeyRound className="w-3.5 h-3.5" />
            <span>{canRunLive ? "Live Run (Ready)" : "Live Run (BYOK)"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
