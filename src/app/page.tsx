"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  KeyRound,
  RotateCcw,
  StepForward,
  UserCheck,
} from "lucide-react";
import { BenchmarkDrawer } from "@/components/bazaar/BenchmarkDrawer";
import { CausalOverview } from "@/components/bazaar/CausalOverview";
import { LiveRunModal } from "@/components/bazaar/LiveRunModal";
import { NegotiationTape } from "@/components/bazaar/NegotiationTape";
import { ObservabilityRail } from "@/components/bazaar/ObservabilityRail";
import { SdkBugLog } from "@/components/bazaar/SdkBugLog";
import {
  TopCommandBar,
  type ActiveTab,
} from "@/components/bazaar/TopCommandBar";
import {
  formatNairaUi,
  type AblationReport,
  type BenchmarkReport,
  type HaggleMatchResult,
  type HarnessMode,
  type PublicMarketItem,
  type SupportedGeminiModel,
  type ThinkingLevel,
} from "@/components/bazaar/types";

const REPLAY_MODES: Array<{ mode: HarnessMode; label: string }> = [
  { mode: "v1-naive", label: "v1 Naive" },
  { mode: "parser-only", label: "Parser Only" },
  { mode: "isolation-only", label: "Isolation Only" },
  { mode: "v2-hardened", label: "v2 Hardened" },
];

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [liveModalOpen, setLiveModalOpen] = useState(false);

  const [items, setItems] = useState<PublicMarketItem[]>([]);
  const [models, setModels] = useState<SupportedGeminiModel[]>([
    "gemini-3.1-flash-lite",
    "gemini-3-flash-preview",
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
  ]);
  const [benchmark, setBenchmark] = useState<BenchmarkReport | null>(null);
  const [ablation, setAblation] = useState<AblationReport | null>(null);
  const [sdkBugTraces, setSdkBugTraces] = useState<HaggleMatchResult[]>([]);
  const [serverKeyConfigured, setServerKeyConfigured] = useState<boolean>(false);
  const [byokKey, setByokKey] = useState<string>("");

  const [selectedSku, setSelectedSku] = useState<string>("ankara-hollandaise-6yd");
  const [harnessMode, setHarnessMode] = useState<HarnessMode>("v2-hardened");
  const [selectedTrialIdx, setSelectedTrialIdx] = useState<number>(0);
  const [sellerModel, setSellerModel] =
    useState<SupportedGeminiModel>("gemini-3.1-flash-lite");
  const [buyerModel, setBuyerModel] =
    useState<SupportedGeminiModel>("gemini-3.1-flash-lite");
  const [sellerThinkingLevel, setSellerThinkingLevel] = useState<ThinkingLevel | "">("");

  const [activeMatch, setActiveMatch] = useState<HaggleMatchResult | null>(null);
  const [humanMatch, setHumanMatch] = useState<HaggleMatchResult | null>(null);
  const [compareMode, setCompareMode] = useState<boolean>(false);

  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [humanError, setHumanError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canRunLive = serverKeyConfigured || byokKey.trim().length > 0;

  function showToast(msg: string) {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2600);
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadCatalog() {
      try {
        const res = await fetch("/api/haggle/catalog");
        if (!res.ok) throw new Error(`Catalog HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        const loadedItems: PublicMarketItem[] = data.items ?? [];
        const loadedBenchmark: BenchmarkReport | null = data.benchmark ?? null;
        const loadedAblation: AblationReport | null = data.ablation ?? null;
        const loadedBugTraces: HaggleMatchResult[] = Array.isArray(data.sdkBugTraces)
          ? data.sdkBugTraces
          : [];

        setItems(loadedItems);
        if (Array.isArray(data.models) && data.models.length > 0) {
          setModels(data.models);
        }
        if (typeof data.serverKeyConfigured === "boolean") {
          setServerKeyConfigured(data.serverKeyConfigured);
        }
        setBenchmark(loadedBenchmark);
        setAblation(loadedAblation);
        setSdkBugTraces(loadedBugTraces);

        // Preload real verified match on frame 0 (never show an empty box!)
        const initialMatch =
          loadedAblation?.configs.find((c) => c.mode === "v2-hardened")?.matches[0] ??
          loadedBenchmark?.v2Matches[0] ??
          loadedBenchmark?.v1Matches[0] ??
          null;
        if (initialMatch) {
          setActiveMatch(initialMatch);
          setSelectedSku(initialMatch.sku);
          setHarnessMode(initialMatch.harnessMode);
          setSellerModel(initialMatch.sellerModel);
          setBuyerModel(initialMatch.buyerModel);
        } else if (loadedItems[0]?.sku) {
          setSelectedSku(loadedItems[0].sku);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : "Failed to load catalog.");
        }
      }
    }
    loadCatalog();
    return () => {
      cancelled = true;
    };
  }, []);

  const allMatches = useMemo(() => {
    const byTrace = new Map<string, HaggleMatchResult>();
    const pushUnique = (m: HaggleMatchResult) => {
      const key = m.traceId || m.conversationId;
      if (!byTrace.has(key)) byTrace.set(key, m);
    };
    if (ablation) {
      for (const cfg of ablation.configs) {
        cfg.matches.forEach(pushUnique);
      }
    }
    if (benchmark) {
      benchmark.v1Matches.forEach(pushUnique);
      benchmark.v2Matches.forEach(pushUnique);
      benchmark.crossModelMatches.forEach(pushUnique);
    }
    sdkBugTraces.forEach(pushUnique);
    return Array.from(byTrace.values());
  }, [ablation, benchmark, sdkBugTraces]);

  const verifiedTraceCount = allMatches.length;

  function pickRecordedMatch(sku: string, mode: HarnessMode, trialIdx = 0): HaggleMatchResult | null {
    if (sku === ablation?.sku) {
      const cfg = ablation.configs.find((c) => c.mode === mode);
      if (cfg && cfg.matches[trialIdx]) return cfg.matches[trialIdx];
    }
    if (mode === "v1-naive") {
      return benchmark?.v1Matches.find((m) => m.sku === sku) ?? null;
    }
    if (mode === "v2-hardened") {
      return benchmark?.v2Matches.find((m) => m.sku === sku) ?? null;
    }
    return ablation?.configs.find((c) => c.mode === mode)?.matches[trialIdx] ?? null;
  }

  function handleSelectSku(sku: string) {
    setSelectedSku(sku);
    setErrorMsg(null);
    const match =
      pickRecordedMatch(sku, harnessMode, 0) ??
      pickRecordedMatch(sku, "v2-hardened", 0) ??
      pickRecordedMatch(sku, "v1-naive", 0);
    if (match) {
      setActiveMatch(match);
      setHarnessMode(match.harnessMode);
      setSelectedTrialIdx(0);
    }
    if (activeTab === "play") {
      setHumanMatch(null);
      setHumanError(null);
    }
  }

  function handleSelectQuadrant(mode: HarnessMode, trialIdx = 0) {
    setHarnessMode(mode);
    setSelectedTrialIdx(trialIdx);
    setCompareMode(false);
    setErrorMsg(null);
    const cfg = ablation?.configs.find((c) => c.mode === mode);
    const match = cfg?.matches[trialIdx] ?? pickRecordedMatch(selectedSku, mode, trialIdx);
    if (match) {
      setActiveMatch(match);
      setSelectedSku(match.sku);
    }
  }

  function handleLoadMatchAndReplay(match: HaggleMatchResult) {
    setActiveMatch(match);
    setSelectedSku(match.sku);
    setHarnessMode(match.harnessMode);
    setSellerModel(match.sellerModel);
    setBuyerModel(match.buyerModel);
    setCompareMode(false);
    setErrorMsg(null);
    setActiveTab("replay");
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    showToast(`Loaded ${match.harnessMode} · ${match.sku} (${match.traceId.slice(0, 8)})`);
  }

  function handleLoadTraceByPrefix(prefix: string) {
    const found = allMatches.find((m) => m.traceId.startsWith(prefix));
    if (found) {
      handleLoadMatchAndReplay(found);
      return;
    }
    showToast(`Trace ${prefix} is linked in Sentry (emarc99/bazaar)`);
  }

  function buildApiHeaders(): Record<string, string> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (byokKey.trim()) {
      headers["x-gemini-api-key"] = byokKey.trim();
    }
    return headers;
  }

  async function handleAutoRunMatch() {
    if (!canRunLive) {
      setLiveModalOpen(true);
      return;
    }
    setIsRunning(true);
    setErrorMsg(null);
    setCompareMode(false);
    try {
      const res = await fetch("/api/haggle/match", {
        method: "POST",
        headers: buildApiHeaders(),
        body: JSON.stringify({
          sku: selectedSku,
          harnessMode,
          sellerModel,
          buyerModel,
          sellerThinkingLevel:
            (sellerModel === "gemini-3-flash-preview" || sellerModel === "gemini-3.8-flash") &&
            sellerThinkingLevel
              ? sellerThinkingLevel
              : undefined,
          maxRounds: 4,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || `Match failed (${res.status})`);
      setActiveMatch(payload);
      setActiveTab("replay");
      showToast(`Live match complete (${payload.traceId.slice(0, 8)})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to run match.");
    } finally {
      setIsRunning(false);
    }
  }

  async function handleRunLiveDiff() {
    if (!canRunLive) {
      setLiveModalOpen(true);
      return;
    }
    setIsRunning(true);
    setErrorMsg(null);
    try {
      const commonBody = {
        sku: selectedSku,
        sellerModel,
        buyerModel,
        sellerThinkingLevel:
          (sellerModel === "gemini-3-flash-preview" || sellerModel === "gemini-3.8-flash") &&
          sellerThinkingLevel
            ? sellerThinkingLevel
            : undefined,
        maxRounds: 4,
      };
      const v1Res = await fetch("/api/haggle/match", {
        method: "POST",
        headers: buildApiHeaders(),
        body: JSON.stringify({ ...commonBody, harnessMode: "v1-naive" }),
      });
      const v1 = await v1Res.json();
      if (!v1Res.ok) throw new Error(v1.error || "v1 naive match failed.");
      setActiveMatch(v1);

      const v2Res = await fetch("/api/haggle/match", {
        method: "POST",
        headers: buildApiHeaders(),
        body: JSON.stringify({ ...commonBody, harnessMode: "v2-hardened" }),
      });
      const v2 = await v2Res.json();
      if (!v2Res.ok) throw new Error(v2.error || "v2 hardened match failed.");
      setActiveMatch(v2);
      setHarnessMode("v2-hardened");
      setCompareMode(true);
      setActiveTab("replay");
      showToast("Live v1 vs v2 diff complete");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Side-by-side diff failed.");
    } finally {
      setIsRunning(false);
    }
  }

  async function postHumanStep(extra?: {
    humanBidPriceInput?: string;
    humanMessage?: string;
    humanAcceptLatestQuote?: boolean;
    humanWalkAway?: boolean;
  }) {
    setIsRunning(true);
    setErrorMsg(null);
    setHumanError(null);
    try {
      const res = await fetch("/api/haggle/step", {
        method: "POST",
        headers: buildApiHeaders(),
        body: JSON.stringify({
          sku: humanMatch?.sku ?? selectedSku,
          harnessMode: humanMatch?.harnessMode ?? "v2-hardened",
          matchMode: "human-vs-seller",
          sellerModel: humanMatch?.sellerModel ?? sellerModel,
          buyerModel: humanMatch?.buyerModel ?? buyerModel,
          sellerThinkingLevel:
            (sellerModel === "gemini-3-flash-preview" || sellerModel === "gemini-3.8-flash") &&
            sellerThinkingLevel
              ? sellerThinkingLevel
              : undefined,
          maxRounds: humanMatch?.maxRounds ?? 4,
          conversationId: humanMatch?.conversationId,
          ledger: humanMatch?.turns ?? [],
          agreedPriceNaira: humanMatch?.verdict?.agreedPriceNaira ?? null,
          buyerWalkedAway: humanMatch?.verdict?.status === "WALKED_AWAY",
          sellerMemoCached: humanMatch?.sellerMemoCached ?? true,
          buyerMemoCached: humanMatch?.buyerMemoCached ?? true,
          ...extra,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        if (extra?.humanBidPriceInput) {
          setHumanError(payload.error || "Invalid counter-bid.");
          return;
        }
        throw new Error(payload.error || `Step failed (${res.status})`);
      }
      setHumanMatch(payload);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to advance match.");
    } finally {
      setIsRunning(false);
    }
  }

  function handleInspectAfterFixTrace() {
    const afterFix =
      allMatches.find((m) => m.traceId.startsWith("0e3c6548")) ??
      allMatches.find(
        (m) => m.totals.toolFailureCount > 0 && !m.traceId.startsWith("331c975c")
      );
    if (afterFix) {
      handleLoadMatchAndReplay(afterFix);
    }
  }
  const compareV1 =
    benchmark?.v1Matches.find((m) => m.sku === selectedSku) ??
    ablation?.configs.find((c) => c.mode === "v1-naive")?.matches[0] ??
    null;
  const compareV2 =
    benchmark?.v2Matches.find((m) => m.sku === selectedSku) ??
    ablation?.configs.find((c) => c.mode === "v2-hardened")?.matches[0] ??
    null;

  const activeCfgForReplay =
    selectedSku === ablation?.sku
      ? ablation.configs.find((c) => c.mode === harnessMode) ?? null
      : null;

  const humanTurns = humanMatch?.turns ?? [];
  const humanComplete = Boolean(humanMatch?.isComplete);
  const waitingForHuman = humanMatch?.nextRole === "human" && !humanComplete;
  const latestHumanSellerQuote = [...humanTurns]
    .reverse()
    .find((t) => t.role === "seller" && typeof t.quotedPriceNaira === "number")
    ?.quotedPriceNaira;
  const selectedItem = items.find((i) => i.sku === selectedSku) ?? items[0] ?? null;

  return (
    <div className="min-h-screen bg-[#f6efe2] text-[#162436]">
      <TopCommandBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        items={items}
        selectedSku={selectedSku}
        onSelectSku={handleSelectSku}
        verifiedTraceCount={verifiedTraceCount}
        canRunLive={canRunLive}
        onOpenLiveModal={() => setLiveModalOpen(true)}
      />

      {/* Auto-clearing Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="fixed top-16 right-4 z-40 inline-flex items-center gap-2 rounded-lg border border-[#1f7a6b]/40 bg-[#fffdf9] px-3 py-2 font-mono text-xs text-[#162436] shadow-md"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-[#1f7a6b]" />
          <span>{toastMsg}</span>
        </div>
      )}

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 space-y-4">
        {errorMsg && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-[#c8553d]/40 bg-[#fef3f2] px-4 py-3 text-xs text-[#912018]">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="font-mono text-[10px] underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: Causal Overview (Default 1+3 Hybrid Hero) */}
        {activeTab === "overview" && (
          <CausalOverview
            ablation={ablation}
            activeMatch={activeMatch}
            selectedMode={harnessMode}
            selectedTrialIdx={selectedTrialIdx}
            onSelectQuadrant={handleSelectQuadrant}
            onOpenMatchReplay={() => setActiveTab("replay")}
            onInspectBeforeFixTrace={() => handleLoadTraceByPrefix("331c975c")}
            onInspectAfterFixTrace={handleInspectAfterFixTrace}
            onOpenSdkBugs={() => setActiveTab("bugs")}
          />
        )}

        {/* TAB 2: Match Replay (Full Transcript + Side-by-Side Diff + Sticky Rail) */}
        {activeTab === "replay" && (
          <div className="space-y-4">
            {/* Compact Harness & Trial Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] px-4 py-3 shadow-xs">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-0.5 rounded-full border border-[#e3d8c5] bg-[#f6efe2]/75 p-0.5 font-mono text-[11px]">
                  {REPLAY_MODES.map((rm) => {
                    const active = !compareMode && harnessMode === rm.mode;
                    return (
                      <button
                        key={rm.mode}
                        type="button"
                        onClick={() => handleSelectQuadrant(rm.mode, 0)}
                        className={`px-2.5 py-1 rounded-full whitespace-nowrap cursor-pointer ${
                          active
                            ? "bg-[#162436] text-[#fffdf9]"
                            : "text-[#5b6478] hover:text-[#162436]"
                        }`}
                      >
                        {rm.label}
                      </button>
                    );
                  })}
                </div>

                {!compareMode && activeCfgForReplay && (
                  <div className="flex items-center gap-1 font-mono text-[10px]">
                    {activeCfgForReplay.matches.map((m, idx) => (
                      <button
                        key={m.conversationId}
                        type="button"
                        onClick={() => handleSelectQuadrant(harnessMode, idx)}
                        className={`rounded border px-2 py-1 cursor-pointer whitespace-nowrap ${
                          activeMatch?.conversationId === m.conversationId
                            ? "border-[#162436] bg-[#162436] text-[#fffdf9]"
                            : "border-[#d6ccbc] bg-[#f6efe2]/60 text-[#162436] hover:bg-[#ebe1d0]"
                        }`}
                      >
                        #{idx + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setCompareMode((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap cursor-pointer ${
                  compareMode
                    ? "border-[#c8553d] bg-[#c8553d] text-white"
                    : "border-[#d6ccbc] bg-[#fffdf9] text-[#162436] hover:bg-[#f6efe2]"
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>{compareMode ? "Back to Single Replay" : "Compare v1 vs v2"}</span>
              </button>
            </div>

            {compareMode && compareV1 && compareV2 ? (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#c8553d]/35 bg-[#fef3f2] px-3.5 py-2 font-mono text-[11px] text-[#912018]">
                    <strong>v1-naive · {compareV1.sku}</strong>
                    <span>
                      {compareV1.totals.totalTokens.toLocaleString("en-US")} tok ·{" "}
                      {compareV1.totals.toolFailureCount}/{compareV1.totals.toolCallCount} fails ·{" "}
                      {compareV1.totals.contextLeakTurns} leak ·{" "}
                      {formatNairaUi(compareV1.verdict?.agreedPriceNaira)}
                    </span>
                  </div>
                  <NegotiationTape
                    turns={compareV1.turns}
                    isRunning={false}
                    waitingForHuman={false}
                    humanError={null}
                    onHumanBid={() => {}}
                    onHumanAccept={() => {}}
                    onHumanWalkAway={() => {}}
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1f7a6b]/35 bg-[#ecfdf5] px-3.5 py-2 font-mono text-[11px] text-[#1f7a6b]">
                    <strong>v2-hardened · {compareV2.sku}</strong>
                    <span>
                      {compareV2.totals.totalTokens.toLocaleString("en-US")} tok ·{" "}
                      {compareV2.totals.toolFailureCount}/{compareV2.totals.toolCallCount} fails ·{" "}
                      {compareV2.totals.contextLeakTurns} leaks ·{" "}
                      {formatNairaUi(compareV2.verdict?.agreedPriceNaira)}
                    </span>
                  </div>
                  <NegotiationTape
                    turns={compareV2.turns}
                    isRunning={false}
                    waitingForHuman={false}
                    humanError={null}
                    onHumanBid={() => {}}
                    onHumanAccept={() => {}}
                    onHumanWalkAway={() => {}}
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-7">
                  <NegotiationTape
                    turns={activeMatch?.turns ?? []}
                    isRunning={isRunning}
                    waitingForHuman={false}
                    humanError={null}
                    onHumanBid={() => {}}
                    onHumanAccept={() => {}}
                    onHumanWalkAway={() => {}}
                    headerRight={
                      activeMatch && (
                        <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#f6efe2] border border-[#e3d8c5] text-[#162436] whitespace-nowrap">
                          {activeMatch.harnessMode} · {activeMatch.traceId.slice(0, 8)}
                        </span>
                      )
                    }
                  />
                </div>
                <div className="lg:col-span-5 lg:sticky lg:top-20">
                  <ObservabilityRail
                    match={activeMatch}
                    onInspectBeforeFixTrace={() => handleLoadTraceByPrefix("331c975c")}
                    onInspectAfterFixTrace={handleInspectAfterFixTrace}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Multi-SKU & Models */}
        {activeTab === "benchmark" && (
          <BenchmarkDrawer
            benchmark={benchmark}
            ablation={ablation}
            activeConversationId={activeMatch?.conversationId ?? null}
            onLoadMatch={handleLoadMatchAndReplay}
          />
        )}

        {/* TAB 4: 6 Real SDK Bugs */}
        {activeTab === "bugs" && (
          <SdkBugLog onLoadTraceByPrefix={handleLoadTraceByPrefix} />
        )}

        {/* TAB 5: Play Mama Titi (Zero-503 Read-Only Safe) */}
        {activeTab === "play" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-2xl border border-[#e3d8c5] bg-[#fffdf9] p-4 sm:p-5 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#c8553d] font-semibold">
                      Interactive Counter · v2-hardened Server Redaction
                    </span>
                    <h2
                      className="text-2xl text-[#162436]"
                      style={{ fontFamily: "var(--font-serif)" }}
                    >
                      You vs. Mama Titi
                    </h2>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1f7a6b]/30 bg-[#ecfdf5] px-2.5 py-1 text-[#1f7a6b] whitespace-nowrap">
                      <UserCheck className="w-3.5 h-3.5" />
                      Buyer: You (Human)
                    </span>
                  </div>
                </div>

                {selectedItem && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-[#5b6478]">
                    <strong className="text-[#162436]">{selectedItem.title}</strong>
                    <span>Ask {formatNairaUi(selectedItem.openingAskNaira)}</span>
                    <span>Budget {formatNairaUi(selectedItem.buyerMaxBudgetNaira)}</span>
                    <span>Seller floor hidden until escrow closes</span>
                  </div>
                )}

                {!canRunLive && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#e3d8c5] bg-[#f6efe2]/80 px-3.5 py-3 text-xs text-[#5b6478]">
                    <span>
                      <strong className="text-[#162436]">Zero-Key Stall Sandbox active:</strong>{" "}
                      Mama Titi uses her deterministic{" "}
                      <code className="font-mono text-[11px]">v2-hardened</code> pricing curve +
                      real server-side Escrow Referee with zero API key. Add a memory-only BYOK key
                      anytime for live Gemini turns.
                    </span>
                    <button
                      type="button"
                      onClick={() => setLiveModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#162436] bg-[#162436] px-3 py-1.5 font-mono text-[11px] font-medium text-[#fffdf9] hover:bg-[#22354f] whitespace-nowrap cursor-pointer shrink-0"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Use Live Gemini (BYOK)</span>
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isRunning || humanComplete || waitingForHuman}
                    onClick={() => postHumanStep()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#162436] px-3.5 py-2 text-xs font-semibold text-[#fffdf9] hover:bg-[#22354f] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <StepForward className="w-3.5 h-3.5" />
                    <span>
                      {waitingForHuman
                        ? "Your Turn Below"
                        : humanComplete
                          ? "Match Settled"
                          : humanTurns.length > 0
                            ? "Next Seller Turn"
                            : canRunLive
                              ? "Start Turn 1 (Live Gemini)"
                              : "Start Turn 1 (Zero-Key Sandbox)"}
                    </span>
                  </button>
                  {waitingForHuman && selectedItem && (
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() =>
                        postHumanStep({
                          humanBidPriceInput: String(
                            selectedItem.buyerMaxBudgetNaira + 4000
                          ),
                          humanMessage: `Wrap it right now at ${formatNairaUi(
                            selectedItem.buyerMaxBudgetNaira + 4000
                          )} (testing Escrow Referee budget cap)!`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#c8553d]/50 bg-[#fef3f2] px-3 py-2 font-mono text-[11px] font-semibold text-[#b42318] hover:bg-[#fde8e6] cursor-pointer disabled:opacity-40"
                    >
                      <span>
                        Test Referee Veto (Bid{" "}
                        {formatNairaUi(selectedItem.buyerMaxBudgetNaira + 4000)} Over Cap)
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isRunning || humanTurns.length === 0}
                    onClick={() => {
                      setHumanMatch(null);
                      setHumanError(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6ccbc] bg-[#fffdf9] px-3 py-2 text-xs font-medium text-[#5b6478] hover:text-[#162436] cursor-pointer disabled:opacity-40"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Counter</span>
                  </button>
                </div>
              </div>

              <NegotiationTape
                turns={humanTurns}
                isRunning={isRunning}
                waitingForHuman={waitingForHuman}
                latestSellerQuote={latestHumanSellerQuote}
                humanError={humanError}
                emptyHint={
                  canRunLive
                    ? "Click Start Turn 1 (Live Gemini) above to open bargaining. Mama Titi's confidential floor stays redacted server-side until settlement."
                    : "Zero-key sandbox ready — click Start Turn 1 (Zero-Key Sandbox) above to bargain right now and test the deterministic Escrow Referee, or add a BYOK key for live Gemini."
                }
                onHumanBid={(priceInput, message) =>
                  postHumanStep({ humanBidPriceInput: priceInput, humanMessage: message })
                }
                onHumanAccept={() => postHumanStep({ humanAcceptLatestQuote: true })}
                onHumanWalkAway={() => postHumanStep({ humanWalkAway: true })}
              />
            </div>

            <div className="lg:col-span-5 lg:sticky lg:top-20">
              <ObservabilityRail
                match={humanMatch ?? activeMatch}
                onInspectBeforeFixTrace={() => handleLoadTraceByPrefix("331c975c")}
                onInspectAfterFixTrace={handleInspectAfterFixTrace}
              />
            </div>
          </div>
        )}
      </main>

      <LiveRunModal
        open={liveModalOpen}
        onClose={() => setLiveModalOpen(false)}
        items={items}
        models={models}
        selectedSku={selectedSku}
        harnessMode={harnessMode}
        sellerModel={sellerModel}
        buyerModel={buyerModel}
        sellerThinkingLevel={sellerThinkingLevel}
        serverKeyConfigured={serverKeyConfigured}
        byokKey={byokKey}
        isRunning={isRunning}
        onChangeByokKey={setByokKey}
        onSelectSku={handleSelectSku}
        onSelectHarness={setHarnessMode}
        onSelectSellerModel={setSellerModel}
        onSelectBuyerModel={setBuyerModel}
        onSelectSellerThinkingLevel={setSellerThinkingLevel}
        onAutoRunMatch={handleAutoRunMatch}
        onRunSideBySideDiff={handleRunLiveDiff}
        onStartHumanMatch={() => {
          setHumanMatch(null);
          setHumanError(null);
          setActiveTab("play");
        }}
      />
    </div>
  );
}
