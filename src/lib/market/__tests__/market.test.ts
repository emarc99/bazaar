import assert from "node:assert/strict";
import test from "node:test";
import { BALOGUN_CATALOG, findMarketItem, getPublicMarketItem } from "../catalog";
import { buildMatchResult, createInitialMatchState } from "../../agents/haggle-engine";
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
