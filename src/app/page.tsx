"use client";

import { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { BenchmarkDrawer } from "@/components/bazaar/BenchmarkDrawer";
import { MarketControlBar } from "@/components/bazaar/MarketControlBar";
import { NegotiationTape } from "@/components/bazaar/NegotiationTape";
import { TelemetryCharts } from "@/components/bazaar/TelemetryCharts";
import type {
  BenchmarkReport,
  HaggleMatchResult,
  HarnessMode,
  MatchMode,
  PublicMarketItem,
  SupportedGeminiModel,
  ThinkingLevel,
} from "@/components/bazaar/types";

export default function HomePage() {
  const [items, setItems] = useState<PublicMarketItem[]>([]);
  const [models, setModels] = useState<SupportedGeminiModel[]>([
    "gemini-3.1-flash-lite",
    "gemini-3-flash-preview",
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
  ]);
  const [benchmark, setBenchmark] = useState<BenchmarkReport | null>(null);

  const [selectedSku, setSelectedSku] = useState<string>("ankara-hollandaise-6yd");
  const [harnessMode, setHarnessMode] = useState<HarnessMode>("v1-naive");
  const [matchMode, setMatchMode] = useState<MatchMode>("agent-vs-agent");
  const [sellerModel, setSellerModel] =
    useState<SupportedGeminiModel>("gemini-3.1-flash-lite");
  const [buyerModel, setBuyerModel] =
    useState<SupportedGeminiModel>("gemini-3.1-flash-lite");
  const [sellerThinkingLevel, setSellerThinkingLevel] = useState<ThinkingLevel | "">("");

  const [activeMatch, setActiveMatch] = useState<HaggleMatchResult | null>(null);
  const [comparisonPair, setComparisonPair] = useState<{
    v1: HaggleMatchResult;
    v2: HaggleMatchResult;
  } | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [humanError, setHumanError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadCatalog() {
      try {
        const res = await fetch("/api/haggle/catalog");
        if (!res.ok) throw new Error(`Catalog HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        setItems(data.items ?? []);
        if (Array.isArray(data.models) && data.models.length > 0) {
          setModels(data.models);
        }
        if (data.items?.[0]?.sku) {
          setSelectedSku(data.items[0].sku);
        }
        setBenchmark(data.benchmark ?? null);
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

  function resetArena(newSku?: string) {
    setActiveMatch(null);
    setComparisonPair(null);
    setErrorMsg(null);
    setHumanError(null);
    if (newSku) setSelectedSku(newSku);
  }

  async function handleAutoRunMatch() {
    setIsRunning(true);
    setErrorMsg(null);
    setHumanError(null);
    setComparisonPair(null);
    try {
      const res = await fetch("/api/haggle/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to run match.");
    } finally {
      setIsRunning(false);
    }
  }

  async function handleRunSideBySideDiff() {
    setIsRunning(true);
    setErrorMsg(null);
    setHumanError(null);
    setComparisonPair(null);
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
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...commonBody, harnessMode: "v1-naive" }),
      });
      const v1 = await v1Res.json();
      if (!v1Res.ok) throw new Error(v1.error || "v1 naive match failed.");
      setHarnessMode("v1-naive");
      setActiveMatch(v1);

      const v2Res = await fetch("/api/haggle/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...commonBody, harnessMode: "v2-hardened" }),
      });
      const v2 = await v2Res.json();
      if (!v2Res.ok) throw new Error(v2.error || "v2 hardened match failed.");
      setHarnessMode("v2-hardened");
      setActiveMatch(v2);
      setComparisonPair({ v1, v2 });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Side-by-side comparison failed.");
    } finally {
      setIsRunning(false);
    }
  }

  async function postStep(extra?: {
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
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sku: activeMatch?.sku ?? selectedSku,
          harnessMode: activeMatch?.harnessMode ?? harnessMode,
          matchMode: activeMatch?.matchMode ?? matchMode,
          sellerModel: activeMatch?.sellerModel ?? sellerModel,
          buyerModel: activeMatch?.buyerModel ?? buyerModel,
          sellerThinkingLevel:
            (sellerModel === "gemini-3-flash-preview" || sellerModel === "gemini-3.8-flash") &&
            sellerThinkingLevel
              ? sellerThinkingLevel
              : undefined,
          maxRounds: activeMatch?.maxRounds ?? 4,
          conversationId: activeMatch?.conversationId,
          ledger: activeMatch?.turns ?? [],
          agreedPriceNaira: activeMatch?.verdict?.agreedPriceNaira ?? null,
          buyerWalkedAway: activeMatch?.verdict?.status === "WALKED_AWAY",
          sellerMemoCached: activeMatch?.sellerMemoCached ?? harnessMode === "v2-hardened",
          buyerMemoCached: activeMatch?.buyerMemoCached ?? harnessMode === "v2-hardened",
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
      setActiveMatch(payload);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to advance match.");
    } finally {
      setIsRunning(false);
    }
  }

  function handleLoadBenchmarkMatch(match: HaggleMatchResult) {
    setComparisonPair(null);
    setErrorMsg(null);
    setHumanError(null);
    setSelectedSku(match.sku);
    setHarnessMode(match.harnessMode);
    setMatchMode(match.matchMode);
    setSellerModel(match.sellerModel);
    setBuyerModel(match.buyerModel);
    setActiveMatch(match);
  }

  const turns = activeMatch?.turns ?? [];
  const hasStarted = turns.length > 0;
  const isComplete = Boolean(activeMatch?.isComplete);
  const waitingForHuman = activeMatch?.nextRole === "human" && !isComplete;
  const latestSellerQuote = [...turns]
    .reverse()
    .find((t) => t.role === "seller" && typeof t.quotedPriceNaira === "number")
    ?.quotedPriceNaira;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-9 space-y-6">
      {/* Masthead */}
      <header className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 border-b-2 border-[#14213d] pb-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#d95d39]">
            Lagos Balogun Market · Multi-Agent Arena &amp; Sentry Trace Lab
          </p>
          <h1
            className="text-4xl sm:text-5xl font-normal tracking-tight text-[#14213d] mt-1"
            style={{ fontFamily: "var(--font-serif)" }}
          >
            BAZAAR
          </h1>
          <p className="mt-1.5 text-sm text-[#5b6478] max-w-2xl leading-relaxed">
            Opposing Gemini agents (<strong className="text-[#14213d]">Mama Titi</strong> &amp;{" "}
            <strong className="text-[#14213d]">Tunde</strong>) negotiate Naira prices in real time
            while <code>@sentry/nextjs</code> captures every{" "}
            <code>gen_ai.invoke_agent</code>, <code>gen_ai.generate_content</code>, and{" "}
            <code>gen_ai.execute_tool</code> span under a shared{" "}
            <code>gen_ai.conversation.id</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <span className="px-2.5 py-1 rounded border border-[#14213d]/20 bg-[#fffdf8] text-[#14213d]">
            Sentry: emarc99/bazaar
          </span>
          <span className="px-2.5 py-1 rounded border border-[#1b7f5a]/30 bg-[#ecfdf5] text-[#1b7f5a]">
            AI SDK v7 · @sentry/nextjs v11
          </span>
        </div>
      </header>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-[#f04438]/40 bg-[#fef3f2] p-3 text-xs text-[#912018]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Control Console */}
      <MarketControlBar
        items={items}
        models={models}
        selectedSku={selectedSku}
        harnessMode={harnessMode}
        matchMode={matchMode}
        sellerModel={sellerModel}
        buyerModel={buyerModel}
        sellerThinkingLevel={sellerThinkingLevel}
        isRunning={isRunning}
        isComplete={isComplete}
        hasStarted={hasStarted}
        waitingForHuman={waitingForHuman}
        onSelectSku={(sku) => resetArena(sku)}
        onSelectHarness={setHarnessMode}
        onSelectMatchMode={setMatchMode}
        onSelectSellerModel={setSellerModel}
        onSelectBuyerModel={setBuyerModel}
        onSelectSellerThinkingLevel={setSellerThinkingLevel}
        onAutoRunMatch={handleAutoRunMatch}
        onStepNextTurn={() => postStep()}
        onRunSideBySideDiff={handleRunSideBySideDiff}
        onReset={() => resetArena()}
      />

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7">
          <NegotiationTape
            turns={turns}
            isRunning={isRunning}
            waitingForHuman={waitingForHuman}
            latestSellerQuote={latestSellerQuote}
            humanError={humanError}
            onHumanBid={(priceInput, message) =>
              postStep({ humanBidPriceInput: priceInput, humanMessage: message })
            }
            onHumanAccept={() => postStep({ humanAcceptLatestQuote: true })}
            onHumanWalkAway={() => postStep({ humanWalkAway: true })}
          />
        </div>

        <div className="lg:col-span-5">
          <TelemetryCharts match={activeMatch} comparisonPair={comparisonPair} />
        </div>
      </div>

      {/* Verified Sentry Benchmark Snapshot */}
      <BenchmarkDrawer benchmark={benchmark} onLoadMatch={handleLoadBenchmarkMatch} />
    </main>
  );
}
