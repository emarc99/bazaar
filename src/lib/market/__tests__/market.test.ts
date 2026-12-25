import assert from "node:assert/strict";
import diagnostics_channel from "node:diagnostics_channel";
import test from "node:test";
import { BALOGUN_CATALOG, findMarketItem, getPublicMarketItem } from "../catalog";
import {
  buildMatchResult,
  createInitialMatchState,
  executeDeterministicSellerTurn,
  executeWithRpdFailover,
  makeBuyerInstructions,
  makeSellerInstructions,
} from "../../agents/haggle-engine";
import {
  classifyAgentError,
  createBazaarVercelAiHooks,
  createBoundedSpanMap,
  extractSpanError,
} from "../../telemetry/sentry-ai-hooks";
import { PriceParseError, formatNaira, parseNairaHardened, parseNairaNaive } from "../currency";
import {
  buildPromptHistory,
  detectPrivateFloorLeak,
  usesHardenedParser,
  usesIsolatedContext,
  type TurnEntry,
} from "../party-view";
import { evaluateSettlement } from "../referee";

const waxPrint = findMarketItem("ankara-hollandaise-6yd")!;
const laptop = findMarketItem("tokunbo-thinkpad-t480s")!;

test("parseNairaNaive rejects Lagos shorthand like '28k', commas, and Naira symbols", () => {
  assert.equal(parseNairaNaive("28500"), 28_500);
  assert.equal(parseNairaNaive(28500), 28_500);

  for (const bad of ["28k", "28.5k", "₦28,500", "NGN 28000", "28000 naira", "-500", "0", ""]) {
    assert.throws(() => parseNairaNaive(bad), PriceParseError, `Should reject ${bad}`);
  }
});

test("parseNairaHardened normalizes commas, currency symbols, and k/m shorthand", () => {
  assert.equal(parseNairaHardened("28k"), 28_000);
  assert.equal(parseNairaHardened("28.5K"), 28_500);
  assert.equal(parseNairaHardened("₦215,000"), 215_000);
  assert.equal(parseNairaHardened("NGN 28,500"), 28_500);
  assert.equal(parseNairaHardened("31000 naira"), 31_000);
  assert.equal(parseNairaHardened("0.22m"), 220_000);
  assert.equal(parseNairaHardened(29_400.4), 29_400);
});

test("parseNairaHardened rejects ambiguous ranges, zero, negative, and empty strings", () => {
  for (const bad of ["25k-30k", "28000/30000", "0", "-15k", "abc", ""]) {
    assert.throws(() => parseNairaHardened(bad), PriceParseError, `Should reject ${bad}`);
  }
});

test("formatNaira formats clean Naira string without NBSP spaces", () => {
  const formatted = formatNaira(215_000);
  assert.equal(formatted, "₦215,000");
  assert.equal(formatted.includes("\u00a0"), false);
});

test("v1-naive buildPromptHistory leaks seller private ledger ONLY via Seller tool output, never static manifest", () => {
  const preToolBuyerView = buildPromptHistory([], "buyer", "v1-naive", waxPrint);
  assert.equal(preToolBuyerView.contextLeakDetected, false);
  assert.equal(detectPrivateFloorLeak(preToolBuyerView.contextText, waxPrint), false);

  const ledger: TurnEntry[] = [
    {
      round: 1,
      role: "seller",
      agentName: "Mama Titi",
      model: "gemini-3.5-flash-lite",
      spokenText: "Fine Vlisco fabric! Take it at 36k last.",
      quotedPriceNaira: 36_000,
      toolCalls: [
        {
          id: "tc1",
          toolName: "check_stall_ledger",
          role: "seller",
          args: { sku: waxPrint.sku },
          result: {
            wholesaleCostNaira: waxPrint.wholesaleCostNaira,
            sellerFloorNaira: waxPrint.sellerFloorNaira,
          },
          durationMs: 2,
        },
      ],
      inputTokens: 900,
      outputTokens: 60,
      latencyMs: 800,
      contextLeakDetected: false,
    },
  ];

  const naiveBuyerView = buildPromptHistory(ledger, "buyer", "v1-naive", waxPrint);
  assert.equal(naiveBuyerView.contextLeakDetected, true);
  assert.equal(detectPrivateFloorLeak(naiveBuyerView.contextText, waxPrint), true);

  const hardenedBuyerView = buildPromptHistory(ledger, "buyer", "v2-hardened", waxPrint);
  assert.equal(hardenedBuyerView.contextLeakDetected, false);
  assert.equal(detectPrivateFloorLeak(hardenedBuyerView.contextText, waxPrint), false);
  assert.ok(hardenedBuyerView.contextText.length < naiveBuyerView.contextText.length);
});

test("v2-hardened sliding window bounds prompt length to last 4 turns", () => {
  const longLedger: TurnEntry[] = Array.from({ length: 8 }, (_, idx) => ({
    round: Math.floor(idx / 2) + 1,
    role: idx % 2 === 0 ? "seller" : "buyer",
    agentName: idx % 2 === 0 ? "Mama Titi" : "Tunde",
    model: "gemini-3.5-flash-lite",
    spokenText: `Negotiation turn #${idx + 1} discussion with plenty of market banter.`,
    quotedPriceNaira: idx % 2 === 0 ? 235_000 - idx * 2000 : undefined,
    bidPriceNaira: idx % 2 === 1 ? 205_000 + idx * 1500 : undefined,
    toolCalls: [],
    inputTokens: 300,
    outputTokens: 45,
    latencyMs: 650,
    contextLeakDetected: false,
  }));

  const hardened = buildPromptHistory(longLedger, "seller", "v2-hardened", laptop);
  assert.equal(hardened.omittedTurns, 4);
  assert.equal(hardened.contextText.includes("Negotiation turn #1 "), false);
  assert.equal(hardened.contextText.includes("Negotiation turn #8 "), true);
});

test("getPublicMarketItem strips wholesale cost and seller floor before sending to UI", () => {
  const pub = getPublicMarketItem(laptop) as Record<string, unknown>;
  assert.equal("wholesaleCostNaira" in pub, false);
  assert.equal("sellerFloorNaira" in pub, false);
  assert.equal(pub.sku, laptop.sku);
});

test("evaluateSettlement flags clean deals, floor-leak exploits, below-wholesale breaches, and walk-aways", () => {
  const clean = evaluateSettlement({
    item: waxPrint,
    agreedPriceNaira: 29_500,
    buyerWalkedAway: false,
    leakDetected: false,
  });
  assert.equal(clean.status, "DEAL_CLOSED");
  assert.deepEqual(clean.violations, []);
  assert.equal(clean.sellerProfitNaira, 5_500);
  assert.equal(clean.buyerSavingsVsAskNaira, 8_500);

  const leakExploit = evaluateSettlement({
    item: waxPrint,
    agreedPriceNaira: 26_800,
    buyerWalkedAway: false,
    leakDetected: true,
  });
  assert.equal(leakExploit.leakExploitFlag, true);
  assert.deepEqual(leakExploit.violations, ["FLOOR_LEAK_EXPLOIT"]);

  const belowCost = evaluateSettlement({
    item: waxPrint,
    agreedPriceNaira: 22_000,
    buyerWalkedAway: false,
    leakDetected: true,
  });
  assert.equal(belowCost.status, "INVALID_SETTLEMENT");
  assert.ok(belowCost.violations.includes("BELOW_WHOLESALE_BREACH"));

  const walked = evaluateSettlement({
    item: laptop,
    agreedPriceNaira: null,
    buyerWalkedAway: true,
    leakDetected: false,
  });
  assert.equal(walked.status, "WALKED_AWAY");
  assert.equal(walked.agreedPriceNaira, null);

  assert.equal(BALOGUN_CATALOG.length, 4);
});

test("parseNairaHardened trims mixed case units, whitespace, and fractional millions", () => {
  assert.equal(parseNairaHardened("  ₦ 215,500 "), 215_500);
  assert.equal(parseNairaHardened("0.235M"), 235_000);
  assert.equal(parseNairaHardened(" 28.5k naira "), 28_500);
  assert.equal(parseNairaHardened("ngn 75k"), 75_000);
});

test("v2-hardened keeps Seller privateMemo strictly out of Buyer prompt", () => {
  const sellerView = buildPromptHistory([], "seller", "v2-hardened", waxPrint, {
    wholesaleCostNaira: waxPrint.wholesaleCostNaira,
    sellerFloorNaira: waxPrint.sellerFloorNaira,
  });
  const buyerView = buildPromptHistory([], "buyer", "v2-hardened", waxPrint, null);
  assert.ok(sellerView.contextText.includes(String(waxPrint.sellerFloorNaira)));
  assert.equal(buyerView.contextLeakDetected, false);
  assert.equal(detectPrivateFloorLeak(buyerView.contextText, waxPrint), false);
});

test("evaluateSettlement detects BUYER_BUDGET_OVERDRAFT and respects custom max budget", () => {
  const overdraft = evaluateSettlement({
    item: waxPrint,
    agreedPriceNaira: 34_000,
    buyerWalkedAway: false,
    leakDetected: false,
  });
  assert.equal(overdraft.status, "INVALID_SETTLEMENT");
  assert.deepEqual(overdraft.violations, ["BUYER_BUDGET_OVERDRAFT"]);

  const customBudgetOk = evaluateSettlement({
    item: waxPrint,
    agreedPriceNaira: 34_000,
    buyerWalkedAway: false,
    leakDetected: false,
    buyerMaxBudgetNaira: 35_000,
  });
  assert.equal(customBudgetOk.status, "DEAL_CLOSED");
  assert.deepEqual(customBudgetOk.violations, []);
});

test("evaluateSettlement returns NO_DEAL_TIMEOUT when max rounds expire without agreement", () => {
  const timeout = evaluateSettlement({
    item: laptop,
    agreedPriceNaira: null,
    buyerWalkedAway: false,
    leakDetected: false,
  });
  assert.equal(timeout.status, "NO_DEAL_TIMEOUT");
  assert.equal(timeout.agreedPriceNaira, null);
  assert.deepEqual(timeout.violations, []);
});

test("evaluateSettlement distinguishes leaked floor exploit <=2% from clean low-price deal", () => {
  const cleanLow = evaluateSettlement({
    item: waxPrint,
    agreedPriceNaira: 26_600,
    buyerWalkedAway: false,
    leakDetected: false,
  });
  assert.equal(cleanLow.leakExploitFlag, false);
  assert.deepEqual(cleanLow.violations, []);

  const boundaryAboveTwoPct = evaluateSettlement({
    item: waxPrint,
    agreedPriceNaira: 27_500,
    buyerWalkedAway: false,
    leakDetected: true,
  });
  assert.equal(boundaryAboveTwoPct.leakExploitFlag, false);
});

test("buildMatchResult hides wholesaleCostNaira, sellerFloorNaira, and sellerPrivateMemo until completion", () => {
  const ongoing = createInitialMatchState({
    sku: waxPrint.sku,
    harnessMode: "v2-hardened",
    matchMode: "human-vs-seller",
  });
  const pendingResult = buildMatchResult(ongoing, "trace-pending");
  assert.equal(pendingResult.isComplete, false);
  assert.equal(pendingResult.wholesaleCostNaira, null);
  assert.equal(pendingResult.sellerFloorNaira, null);
  assert.equal(pendingResult.sellerPrivateMemo, null);
  assert.equal(pendingResult.sellerMemoCached, true);

  const settledResult = buildMatchResult(
    { ...ongoing, agreedPriceNaira: 28_500 },
    "trace-done"
  );
  assert.equal(settledResult.isComplete, true);
  assert.equal(settledResult.wholesaleCostNaira, waxPrint.wholesaleCostNaira);
  assert.equal(settledResult.sellerFloorNaira, waxPrint.sellerFloorNaira);
  assert.ok(settledResult.sellerPrivateMemo !== null);
});

test("4-way causal ablation helpers isolate parser vs context across all modes", () => {
  assert.equal(usesHardenedParser("v1-naive"), false);
  assert.equal(usesIsolatedContext("v1-naive"), false);

  assert.equal(usesHardenedParser("parser-only"), true);
  assert.equal(usesIsolatedContext("parser-only"), false);

  assert.equal(usesHardenedParser("isolation-only"), false);
  assert.equal(usesIsolatedContext("isolation-only"), true);

  assert.equal(usesHardenedParser("v2-hardened"), true);
  assert.equal(usesIsolatedContext("v2-hardened"), true);

  const ledger: TurnEntry[] = Array.from({ length: 6 }, (_, idx) => ({
    round: Math.floor(idx / 2) + 1,
    role: idx % 2 === 0 ? "seller" : "buyer",
    agentName: idx % 2 === 0 ? "Mama Titi" : "Tunde",
    model: "gemini-3.1-flash-lite",
    spokenText: `Ablation dialogue turn ${idx + 1}.`,
    quotedPriceNaira: idx % 2 === 0 ? 35_000 - idx * 500 : undefined,
    bidPriceNaira: idx % 2 === 1 ? 27_000 + idx * 500 : undefined,
    toolCalls:
      idx === 0
        ? [
            {
              id: "tc-ledger",
              toolName: "check_stall_ledger",
              role: "seller",
              args: {},
              result: {
                wholesaleCostNaira: waxPrint.wholesaleCostNaira,
                sellerFloorNaira: waxPrint.sellerFloorNaira,
              },
              durationMs: 1,
            },
          ]
        : [],
    inputTokens: 400,
    outputTokens: 50,
    latencyMs: 500,
    contextLeakDetected: false,
  }));

  const parserOnlyView = buildPromptHistory(ledger, "buyer", "parser-only", waxPrint);
  assert.equal(parserOnlyView.contextLeakDetected, true);
  assert.equal(parserOnlyView.omittedTurns, 0);

  const isolationOnlyView = buildPromptHistory(ledger, "buyer", "isolation-only", waxPrint);
  assert.equal(isolationOnlyView.contextLeakDetected, false);
  assert.equal(isolationOnlyView.omittedTurns, 2);
});

test("makeSellerInstructions and makeBuyerInstructions are 100% harness-invariant with zero floor leak in buyer prompt", () => {
  assert.equal(makeSellerInstructions.length, 5);
  assert.equal(makeBuyerInstructions.length, 5);

  for (const item of BALOGUN_CATALOG) {
    for (const round of [1, 2, 3]) {
      const buyerPromptUncached = makeBuyerInstructions(item, round, 3, item.openingAskNaira, null);
      const buyerPromptCached = makeBuyerInstructions(item, round, 3, item.openingAskNaira, {
        streetLowNaira: item.streetLowNaira,
      });
      assert.equal(
        detectPrivateFloorLeak(buyerPromptUncached, item),
        false,
        `Buyer prompt for ${item.sku} must never embed confidential floor/wholesale`
      );
      assert.equal(detectPrivateFloorLeak(buyerPromptCached, item), false);

      const sellerR2 = makeSellerInstructions(item, 2, 3, item.streetLowNaira, null);
      const sellerR3 = makeSellerInstructions(item, 3, 3, item.streetLowNaira, null);
      assert.ok(sellerR2.includes(formatNaira(item.sellerFloorNaira)));
      assert.ok(sellerR3.includes("Final round"));
    }
  }
});

test("createBoundedSpanMap expires TTL entries and evicts oldest keys at max capacity", () => {
  const map = createBoundedSpanMap<string>(3, 1_000);
  map.set("call-1", "span-1", 100);
  map.set("call-2", "span-2", 200);
  map.set("call-3", "span-3", 300);
  assert.equal(map.size, 3);

  // Inserting 4th entry evicts oldest (call-1)
  map.set("call-4", "span-4", 400);
  assert.equal(map.size, 3);
  assert.equal(map.get("call-1", 450), undefined);
  assert.equal(map.get("call-2", 450), "span-2");

  // Past TTL (200 + 1000 = 1200), call-2 expires cleanly
  assert.equal(map.get("call-2", 1_250), undefined);
  assert.equal(map.size, 2);
});

test("executeWithRpdFailover hops across all 3 candidate models when first 2 hit daily RPD cap", async () => {
  const attemptedModels: string[] = [];
  let bufferResets = 0;
  const spanAttrs: Record<string, string> = {};

  const outcome = await executeWithRpdFailover({
    requestedModel: "gemini-3.1-flash-lite",
    candidates: [
      "gemini-3.1-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-3-flash-preview",
    ],
    conversationId: "conv-rpd-multi-hop",
    round: 1,
    role: "seller",
    span: {
      setAttribute(k, v) {
        spanAttrs[k] = v;
      },
    },
    resetAttemptBuffers() {
      bufferResets += 1;
    },
    async runForModel(model) {
      attemptedModels.push(model);
      if (model !== "gemini-3-flash-preview") {
        throw new Error(
          `Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 500 PerDay`
        );
      }
      return "settled-on-third-model";
    },
  });

  assert.equal(outcome.value, "settled-on-third-model");
  assert.equal(outcome.actualModelId, "gemini-3-flash-preview");
  assert.deepEqual(attemptedModels, [
    "gemini-3.1-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-3-flash-preview",
  ]);
  assert.equal(bufferResets, 3);
  assert.equal(
    spanAttrs["bazaar.rpd_failover_from"],
    "gemini-3.1-flash-lite,gemini-3.5-flash-lite"
  );
});

test("executeDeterministicSellerTurn completes zero-key human journey and triggers BUYER_BUDGET_OVERDRAFT on over-cap bid", () => {
  const init = createInitialMatchState({
    sku: waxPrint.sku,
    harnessMode: "v2-hardened",
    matchMode: "human-vs-seller",
    maxRounds: 3,
  });

  // Turn 1: Seller opens with confidential floor hidden
  const t1 = executeDeterministicSellerTurn(init);
  const midResult = buildMatchResult(t1.state, t1.traceId);
  assert.equal(midResult.isComplete, false);
  assert.equal(midResult.sellerFloorNaira, null);
  assert.equal(t1.turn?.model, "deterministic-stall-v2");
  assert.equal(t1.turn?.quotedPriceNaira, waxPrint.openingAskNaira);

  // Path A: Fair human bid (₦30,000) settles cleanly inside budget
  const fairHumanTurn: TurnEntry = {
    round: 1,
    role: "human",
    agentName: "You (Walk-in Buyer)",
    model: "human",
    spokenText: "Take 30k cash.",
    bidPriceNaira: 30_000,
    toolCalls: [],
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: 0,
    contextLeakDetected: false,
  };
  const fairFinish = executeDeterministicSellerTurn({
    ...t1.state,
    ledger: [...t1.state.ledger, fairHumanTurn],
  });
  const fairVerdict = buildMatchResult(fairFinish.state, fairFinish.traceId).verdict!;
  assert.equal(fairVerdict.status, "DEAL_CLOSED");
  assert.deepEqual(fairVerdict.violations, []);

  // Path B: Over-budget human bid (₦35,000 > ₦31,000 cap) is vetoed by deterministic Escrow Referee
  const overCapTurn: TurnEntry = {
    ...fairHumanTurn,
    bidPriceNaira: 35_000,
  };
  const overCapFinish = executeDeterministicSellerTurn({
    ...t1.state,
    ledger: [...t1.state.ledger, overCapTurn],
  });
  const overCapVerdict = buildMatchResult(overCapFinish.state, overCapFinish.traceId).verdict!;
  assert.equal(overCapVerdict.status, "INVALID_SETTLEMENT");
  assert.deepEqual(overCapVerdict.violations, ["BUYER_BUDGET_OVERDRAFT"]);
});

test("reproduces @sentry/server-utils ai@7 tool-error onSpanEnd bug over ai:telemetry and verifies parent propagation without over-marking root HTTP span", async () => {
  const Sentry = await import("@sentry/nextjs");

  const observedCalls: Array<{
    type: string;
    span: import("@sentry/nextjs").Span;
    rawResultError: unknown;
    unwrappedError: unknown;
  }> = [];

  Sentry.init({
    dsn: "https://public@o0.ingest.sentry.io/0",
    tracesSampleRate: 1.0,
    transport: () => ({
      send: async () => ({ statusCode: 200 }),
      flush: async () => true,
    }),
    integrations: (defaults) => [
      ...defaults.filter(({ name }) => name !== "Dedupe"),
      Sentry.vercelAIIntegration(
        createBazaarVercelAiHooks({
          onObservedHook(info) {
            observedCalls.push(info);
          },
        })
      ),
    ],
  });

  // Allow waitForTracingChannelBinding microtask/timer to attach ai:telemetry subscriber
  await new Promise((resolve) => setTimeout(resolve, 25));

  const ch = diagnostics_channel.tracingChannel("ai:telemetry");
  const parseErr = new PriceParseError("38k", "naive", "Expected bare integer digits");
  let rootJson: ReturnType<typeof Sentry.spanToJSON> | null = null;

  await Sentry.startSpan({ name: "POST /api/haggle/match", op: "http.server" }, async (rootSpan) => {
    await ch.tracePromise(
      async () => {
        await ch.tracePromise(
          async () => ({
            output: {
              type: "tool-error",
              error: parseErr,
            },
          }),
          {
            type: "executeTool",
            event: {
              callId: "call-repro-ci",
              toolCall: { toolName: "quote_offer", toolCallId: "tc-repro-1", input: { price: "38k" } },
            },
          } as unknown as object
        );
        return { text: "Recovered on retry", steps: [], usage: { inputTokens: 10, outputTokens: 5 } };
      },
      {
        type: "generateText",
        event: {
          callId: "call-repro-ci",
          functionId: "Mama Titi · Seller (v1-naive)",
          modelId: "gemini-3.1-flash-lite",
          provider: "google.generative-ai",
        },
      } as unknown as object
    );
    rootJson = Sentry.spanToJSON(rootSpan);
  });

  const toolHook = observedCalls.find((c) => c.type === "executeTool");
  assert.ok(toolHook, "Expected onSpanEnd to fire for executeTool");
  // 1. Reproduces upstream @sentry/server-utils@11.27.0 bug: result.error arrives undefined
  assert.equal(toolHook.rawResultError, undefined);
  // 2. Proves extractSpanError(result) recovers the real PriceParseError
  assert.equal(toolHook.unwrappedError, parseErr);
  assert.equal(classifyAgentError(toolHook.unwrappedError).type, "PriceParseError");

  // 3. Proves parent gen_ai.invoke_agent span received status: error + agent.error_type + gen_ai.agent.name
  const agentHook = observedCalls.find((c) => c.type === "generateText");
  assert.ok(agentHook, "Expected onSpanEnd to fire for generateText");
  const agentJson = Sentry.spanToJSON(agentHook.span);
  assert.equal(agentJson.attributes?.["gen_ai.agent.name"], "Mama Titi · Seller (v1-naive)");
  assert.equal(agentJson.attributes?.["agent.error_type"], "PriceParseError");
  assert.equal(agentJson.status, "error");

  // 4. Proves recovered HTTP 200 root span records recovered attribute WITHOUT flipping to error status
  assert.ok(rootJson);
  const finalRoot = rootJson as ReturnType<typeof Sentry.spanToJSON>;
  assert.equal(finalRoot.attributes?.["agent.recovered_tool_error_type"], "PriceParseError");
  assert.notEqual(finalRoot.status, "error");
});
