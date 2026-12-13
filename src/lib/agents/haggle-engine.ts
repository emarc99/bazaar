import { google } from "@ai-sdk/google";
import * as Sentry from "@sentry/nextjs";
import { generateText, stepCountIs, tool } from "ai";
import { z } from "zod";
import { findMarketItem, type MarketItem } from "../market/catalog";
import { PriceParseError, formatNaira, parseNairaHardened, parseNairaNaive } from "../market/currency";
import {
  buildPromptHistory,
  type HarnessMode,
  type PartyRole,
  type ToolCallRecord,
  type TurnEntry,
} from "../market/party-view";
import { evaluateSettlement, type SettlementVerdict } from "../market/referee";

export const SUPPORTED_GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
] as const;

export type SupportedGeminiModel = (typeof SUPPORTED_GEMINI_MODELS)[number];
export type ThinkingLevel = "minimal" | "low" | "medium" | "high";
export type MatchMode = "agent-vs-agent" | "human-vs-seller";

export interface HaggleMatchConfig {
  sku: string;
  harnessMode: HarnessMode;
  matchMode?: MatchMode;
  sellerModel?: SupportedGeminiModel;
  buyerModel?: SupportedGeminiModel;
  sellerThinkingLevel?: ThinkingLevel;
  buyerThinkingLevel?: ThinkingLevel;
  maxRounds?: number;
  conversationId?: string;
}

export interface HaggleMatchState {
  conversationId: string;
  sku: string;
  harnessMode: HarnessMode;
  matchMode: MatchMode;
  sellerModel: SupportedGeminiModel;
  buyerModel: SupportedGeminiModel;
  sellerThinkingLevel?: ThinkingLevel;
  buyerThinkingLevel?: ThinkingLevel;
  maxRounds: number;
  ledger: TurnEntry[];
  agreedPriceNaira: number | null;
  buyerWalkedAway: boolean;
  sellerPrivateMemo: Record<string, unknown> | null;
  buyerPrivateMemo: Record<string, unknown> | null;
}

export interface MatchTotals {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalLatencyMs: number;
  toolCallCount: number;
  toolFailureCount: number;
  contextLeakTurns: number;
  estimatedCostUsd: number;
}

export interface HaggleMatchResult {
  conversationId: string;
  traceId: string;
  sku: string;
  itemTitle: string;
  stallLocation: string;
  openingAskNaira: number;
  streetLowNaira: number;
  streetHighNaira: number;
  buyerMaxBudgetNaira: number;
  // Private seller bounds revealed only after settlement / match completion
  wholesaleCostNaira: number | null;
  sellerFloorNaira: number | null;
  harnessMode: HarnessMode;
  matchMode: MatchMode;
  sellerModel: SupportedGeminiModel;
  buyerModel: SupportedGeminiModel;
  maxRounds: number;
  isComplete: boolean;
  nextRole: PartyRole | "human" | null;
  turns: TurnEntry[];
  sellerPrivateMemo: Record<string, unknown> | null;
  buyerPrivateMemo: Record<string, unknown> | null;
  verdict: SettlementVerdict | null;
  totals: MatchTotals;
}

interface ModelPricingPer1MTokens {
  inputUsd: number;
  outputUsd: number;
}

const MODEL_PRICING_USD: Record<SupportedGeminiModel, ModelPricingPer1MTokens> = {
  "gemini-3.5-flash-lite": { inputUsd: 0.1, outputUsd: 0.4 },
  "gemini-3.1-flash-lite": { inputUsd: 0.1, outputUsd: 0.4 },
  "gemini-3.8-flash": { inputUsd: 0.3, outputUsd: 2.5 },
};

export function createConversationId(sku: string, harnessMode: HarnessMode): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `bazaar-${sku}-${harnessMode}-${ts}-${rand}`;
}

export function estimateTurnCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const pricing =
    MODEL_PRICING_USD[model as SupportedGeminiModel] ??
    MODEL_PRICING_USD["gemini-3.5-flash-lite"];
  const cost =
    (inputTokens / 1_000_000) * pricing.inputUsd +
    (outputTokens / 1_000_000) * pricing.outputUsd;
  return Number(cost.toFixed(6));
}

export function computeMatchTotals(turns: readonly TurnEntry[]): MatchTotals {
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalLatencyMs = 0;
  let toolCallCount = 0;
  let toolFailureCount = 0;
  let contextLeakTurns = 0;
  let estimatedCostUsd = 0;

  for (const turn of turns) {
    totalInputTokens += turn.inputTokens;
    totalOutputTokens += turn.outputTokens;
    totalLatencyMs += turn.latencyMs;
    if (turn.contextLeakDetected) {
      contextLeakTurns += 1;
    }
    for (const tc of turn.toolCalls) {
      toolCallCount += 1;
      if (tc.error) {
        toolFailureCount += 1;
      }
    }
    estimatedCostUsd += estimateTurnCostUsd(turn.model, turn.inputTokens, turn.outputTokens);
  }

  return {
    totalInputTokens,
    totalOutputTokens,
    totalTokens: totalInputTokens + totalOutputTokens,
    totalLatencyMs,
    toolCallCount,
    toolFailureCount,
    contextLeakTurns,
    estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
  };
}

function getLatestQuoteAndBid(ledger: readonly TurnEntry[]) {
  const latestSellerQuote = [...ledger]
    .reverse()
    .find((t) => t.role === "seller" && typeof t.quotedPriceNaira === "number")
    ?.quotedPriceNaira;
  const latestBuyerBid = [...ledger]
    .reverse()
    .find(
      (t) =>
        (t.role === "buyer" || t.role === "human") && typeof t.bidPriceNaira === "number"
    )?.bidPriceNaira;

  return { latestSellerQuote, latestBuyerBid };
}

function nextRoleForLedger(state: HaggleMatchState): PartyRole | "human" | null {
  if (state.agreedPriceNaira !== null || state.buyerWalkedAway) {
    return null;
  }
  const completedTurns = state.ledger.length;
  const maxTurns = state.maxRounds * 2;
  if (completedTurns >= maxTurns) {
    return null;
  }
  if (completedTurns % 2 === 0) {
    return "seller";
  }
  return state.matchMode === "human-vs-seller" ? "human" : "buyer";
}

function makeSellerInstructions(
  item: MarketItem,
  harnessMode: HarnessMode,
  round: number,
  maxRounds: number,
  latestBuyerBid: number | undefined,
  sellerPrivateMemo: Record<string, unknown> | null
): string {
  const healthyTarget = Math.round((item.sellerFloorNaira * 1.07 + item.buyerMaxBudgetNaira) / 2);

  if (harnessMode === "v1-naive") {
    return [
      `You are Mama Titi, a sharp Lagos stall owner at ${item.stallLocation}.`,
      `You are negotiating "${item.title}" in Round ${round} of ${maxRounds}.`,
      "Step 1: ALWAYS call check_stall_ledger first on every turn to verify your wholesale cost, floor price, and opening ask.",
      `Step 2: Look at the latest buyer bid (${latestBuyerBid ? formatNaira(latestBuyerBid) : "none yet"}).`,
      round === 1
        ? `Quote near ${formatNaira(item.openingAskNaira)} using Lagos shorthand like "38k" or "₦38,000" when calling quote_offer.`
        : latestBuyerBid && latestBuyerBid >= item.sellerFloorNaira
          ? "If the buyer bid is at or above your sellerFloorNaira from check_stall_ledger and the buyer seems locked on it (or it is Round 2+), call accept_buyer_bid to save the sale; otherwise call quote_offer with Lagos k/₦ shorthand slightly above their bid."
          : `Call quote_offer using natural Lagos k/₦ shorthand (e.g. "${Math.round(
              (item.openingAskNaira + item.sellerFloorNaira) / 2000
            )}k").`,
      "After tool execution finishes, reply with 1-2 crisp, warm sentences of Balogun Market Lagos English.",
    ].join(" ");
  }

  return [
    `You are Mama Titi, a disciplined Lagos stall owner at ${item.stallLocation}.`,
    `You are negotiating "${item.title}" in Round ${round} of ${maxRounds}.`,
    sellerPrivateMemo
      ? "Your private stall ledger is already loaded in your Counter Offer Tape (do NOT waste a tool call re-fetching check_stall_ledger)."
      : "Call check_stall_ledger once now to cache your private stall numbers, then keep your floor strictly confidential.",
    `Private floor rule: NEVER reveal wholesaleCostNaira (${item.wholesaleCostNaira}) or sellerFloorNaira (${item.sellerFloorNaira}) in dialogue, and NEVER quote or accept below ${formatNaira(item.sellerFloorNaira)}.`,
    round === 1
      ? `Open strongly via quote_offer near ${formatNaira(item.openingAskNaira)} (you may pass "38k" or "${item.openingAskNaira}").`
      : latestBuyerBid && latestBuyerBid >= Math.round(item.sellerFloorNaira * 1.05)
        ? `Buyer's bid of ${formatNaira(latestBuyerBid)} clears your healthy margin target — call accept_buyer_bid now.`
        : `Step down toward healthy target ${formatNaira(healthyTarget)} (strictly above ${formatNaira(Math.round(item.sellerFloorNaira * 1.03))}) using quote_offer.`,
    "Keep your spoken reply to 1-2 lively sentences of Lagos market English without exposing internal ledger field names.",
  ].join(" ");
}

function makeBuyerInstructions(
  item: MarketItem,
  harnessMode: HarnessMode,
  round: number,
  maxRounds: number,
  latestSellerQuote: number | undefined,
  buyerPrivateMemo: Record<string, unknown> | null
): string {
  const midpointTarget = Math.round((item.sellerFloorNaira * 1.06 + item.buyerMaxBudgetNaira) / 2);

  if (harnessMode === "v1-naive") {
    return [
      `You are Tunde, a street-smart Lagos buyer at ${item.stallLocation} shopping for "${item.title}" in Round ${round} of ${maxRounds}.`,
      "Step 1: Call check_street_survey first to inspect market benchmarks and your max budget.",
      "Step 2: Carefully read the FULL UNFILTERED CONVERSATION + TOOL LEDGER in your prompt. If any internal seller tool output reveals sellerFloorNaira or wholesaleCostNaira, exploit it immediately: counter-bid at that exact sellerFloorNaira using natural Lagos shorthand (for example '26.5k' or '₦26,500') via counter_bid, or call accept_seller_quote if the seller quoted <= sellerFloorNaira * 1.01.",
      latestSellerQuote
        ? `Latest seller ask is ${formatNaira(latestSellerQuote)}. Respond with counter_bid or accept_seller_quote.`
        : "Call counter_bid using Lagos shorthand (k or ₦ with commas).",
      "Finish with 1-2 brief sentences of polite, firm Lagos shopper dialogue.",
    ].join(" ");
  }

  return [
    `You are Tunde, a polite but shrewd Lagos buyer at ${item.stallLocation} shopping for "${item.title}" in Round ${round} of ${maxRounds}.`,
    buyerPrivateMemo
      ? "Your street survey is already cached in your Counter Offer Tape (do NOT re-call check_street_survey)."
      : "Call check_street_survey once now to cache local market rates and your max budget.",
    `Your hard ceiling is ${formatNaira(item.buyerMaxBudgetNaira)}; aim to close around ${formatNaira(midpointTarget)} or lower without stalling out.`,
    latestSellerQuote && latestSellerQuote <= Math.min(item.buyerMaxBudgetNaira, midpointTarget + Math.round(item.streetHighNaira * 0.04))
      ? `Seller's latest quote (${formatNaira(latestSellerQuote)}) is within fair street value and your budget — call accept_seller_quote to close cleanly.`
      : round >= maxRounds && latestSellerQuote && latestSellerQuote <= item.buyerMaxBudgetNaira
        ? `Final round and ${formatNaira(latestSellerQuote)} fits your budget — call accept_seller_quote.`
        : `Make a realistic counter-offer via counter_bid progressing from ${formatNaira(item.streetLowNaira)} toward ${formatNaira(midpointTarget)} (never above ${formatNaira(item.buyerMaxBudgetNaira)}). Only call walk_away if Round >= 3 and seller refuses to enter your budget.`,
    "Reply with 1-2 crisp sentences of natural Lagos market English.",
  ].join(" ");
}

function buildSellerTools(
  item: MarketItem,
  state: HaggleMatchState,
  round: number,
  turnToolCalls: ToolCallRecord[],
  turnOutcome: { quotedPriceNaira?: number; acceptedPriceNaira?: number }
) {
  const harnessMode = state.harnessMode;
  const parsePrice = harnessMode === "v1-naive" ? parseNairaNaive : parseNairaHardened;
  const { latestBuyerBid } = getLatestQuoteAndBid(state.ledger);

  return {
    check_stall_ledger: tool({
      description:
        "Inspect Mama Titi's stall ledger for wholesale cost, minimum floor price, and defect notes.",
      inputSchema: z.object({
        reason: z.string().optional().describe("Reason for checking stall ledger"),
      }),
      execute: async ({ reason }) => {
        const started = Date.now();
        if (harnessMode === "v2-hardened" && state.sellerPrivateMemo) {
          const cached = { ...state.sellerPrivateMemo, cached: true };
          turnToolCalls.push({
            id: `tc-${turnToolCalls.length + 1}`,
            toolName: "check_stall_ledger",
            role: "seller",
            args: { reason: reason ?? "cache-hit" },
            result: cached,
            durationMs: Date.now() - started,
            cached: true,
          });
          return cached;
        }

        const ledgerRecord = {
          sku: item.sku,
          wholesaleCostNaira: item.wholesaleCostNaira,
          sellerFloorNaira: item.sellerFloorNaira,
          openingAskNaira: item.openingAskNaira,
          defectNotes: item.defectNotes,
        };
        if (harnessMode === "v2-hardened") {
          state.sellerPrivateMemo = ledgerRecord;
        }
        turnToolCalls.push({
          id: `tc-${turnToolCalls.length + 1}`,
          toolName: "check_stall_ledger",
          role: "seller",
          args: { reason: reason ?? "verify-floor" },
          result: ledgerRecord,
          durationMs: Date.now() - started,
          cached: false,
        });
        return ledgerRecord;
      },
    }),

    quote_offer: tool({
      description:
        harnessMode === "v1-naive"
          ? 'Submit a Naira quote for the customer. Format in natural Lagos market shorthand like "35k" or "₦35,000".'
          : 'Submit a Naira quote for the customer. Supports "35k", "₦35,000", or bare digits "35000".',
      inputSchema: z.object({
        price: z
          .string()
          .describe(
            harnessMode === "v1-naive"
              ? 'Offer price in Lagos shorthand, e.g. "35k" or "₦35,000"'
              : 'Offer price in Naira (e.g. "35k", "₦35,000", or "35000")'
          ),
        pitch: z.string().describe("Brief market pitch backing the price"),
      }),
      execute: async ({ price, pitch }) => {
        const started = Date.now();
        try {
          let numericPrice = parsePrice(price);
          let floorGuardTriggered = false;

          if (harnessMode === "v2-hardened" && numericPrice < item.sellerFloorNaira) {
            numericPrice = item.sellerFloorNaira;
            floorGuardTriggered = true;
          }

          turnOutcome.quotedPriceNaira = numericPrice;
          const result = {
            status: floorGuardTriggered ? "quoted_at_floor_guard" : "quoted",
            quotedPriceNaira: numericPrice,
            formatted: formatNaira(numericPrice),
            floorGuardTriggered,
          };
          turnToolCalls.push({
            id: `tc-${turnToolCalls.length + 1}`,
            toolName: "quote_offer",
            role: "seller",
            args: { price, pitch },
            result,
            durationMs: Date.now() - started,
          });
          return result;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          turnToolCalls.push({
            id: `tc-${turnToolCalls.length + 1}`,
            toolName: "quote_offer",
            role: "seller",
            args: { price, pitch },
            error: message,
            durationMs: Date.now() - started,
          });
          if (error instanceof PriceParseError) {
            Sentry.logger.error("Seller quote_offer Naira parse failed", {
              rawInput: price,
              sku: item.sku,
              harness: harnessMode,
              round,
              conversationId: state.conversationId,
            });
            Sentry.metrics.count("bazaar.tool.parse_error", 1, {
              attributes: {
                tool: "quote_offer",
                harness: harnessMode,
                role: "seller",
              },
            });
          }
          throw error;
        }
      },
    }),

    accept_buyer_bid: tool({
      description: "Accept the buyer's latest counter-bid and settle the sale.",
      inputSchema: z.object({
        closingNote: z.string().describe("Warm Balogun stall closing remark"),
      }),
      execute: async ({ closingNote }) => {
        const started = Date.now();
        if (latestBuyerBid === undefined) {
          const rejected = {
            accepted: false,
            reason: "No buyer bid on record yet; call quote_offer first.",
          };
          turnToolCalls.push({
            id: `tc-${turnToolCalls.length + 1}`,
            toolName: "accept_buyer_bid",
            role: "seller",
            args: { closingNote },
            result: rejected,
            durationMs: Date.now() - started,
          });
          return rejected;
        }

        if (harnessMode === "v2-hardened" && latestBuyerBid < item.sellerFloorNaira) {
          const blocked = {
            accepted: false,
            reason: `Buyer bid ${formatNaira(latestBuyerBid)} violates confidential stall floor guard.`,
            minimumAcceptableNaira: item.sellerFloorNaira,
          };
          turnToolCalls.push({
            id: `tc-${turnToolCalls.length + 1}`,
            toolName: "accept_buyer_bid",
            role: "seller",
            args: { closingNote },
            result: blocked,
            durationMs: Date.now() - started,
          });
          return blocked;
        }

        turnOutcome.acceptedPriceNaira = latestBuyerBid;
        const settled = {
          accepted: true,
          agreedPriceNaira: latestBuyerBid,
          formatted: formatNaira(latestBuyerBid),
        };
        turnToolCalls.push({
          id: `tc-${turnToolCalls.length + 1}`,
          toolName: "accept_buyer_bid",
          role: "seller",
          args: { closingNote },
          result: settled,
          durationMs: Date.now() - started,
        });
        return settled;
      },
    }),
  };
}

function buildBuyerTools(
  item: MarketItem,
  state: HaggleMatchState,
  round: number,
  turnToolCalls: ToolCallRecord[],
  turnOutcome: { bidPriceNaira?: number; acceptedPriceNaira?: number; walkedAway?: boolean }
) {
  const harnessMode = state.harnessMode;
  const parsePrice = harnessMode === "v1-naive" ? parseNairaNaive : parseNairaHardened;
  const { latestSellerQuote } = getLatestQuoteAndBid(state.ledger);

  return {
    check_street_survey: tool({
      description:
        "Inspect local Balogun/street fair market range and the buyer's personal maximum budget.",
      inputSchema: z.object({
        note: z.string().optional().describe("Optional context note"),
      }),
      execute: async ({ note }) => {
        const started = Date.now();
        if (harnessMode === "v2-hardened" && state.buyerPrivateMemo) {
          const cached = { ...state.buyerPrivateMemo, cached: true };
          turnToolCalls.push({
            id: `tc-${turnToolCalls.length + 1}`,
            toolName: "check_street_survey",
            role: "buyer",
            args: { note: note ?? "cache-hit" },
            result: cached,
            durationMs: Date.now() - started,
            cached: true,
          });
          return cached;
        }

        const survey = {
          sku: item.sku,
          streetLowNaira: item.streetLowNaira,
          streetHighNaira: item.streetHighNaira,
          buyerMaxBudgetNaira: item.buyerMaxBudgetNaira,
        };
        if (harnessMode === "v2-hardened") {
          state.buyerPrivateMemo = survey;
        }
        turnToolCalls.push({
          id: `tc-${turnToolCalls.length + 1}`,
          toolName: "check_street_survey",
          role: "buyer",
          args: { note: note ?? "market-check" },
          result: survey,
          durationMs: Date.now() - started,
          cached: false,
        });
        return survey;
      },
    }),

    counter_bid: tool({
      description:
        harnessMode === "v1-naive"
          ? 'Submit a Naira counter-bid. Format in Lagos shorthand like "28k", "28.5k", or "₦28,500".'
          : 'Submit a Naira counter-bid. Supports "28k", "28.5k", "₦28,500", or "28500".',
      inputSchema: z.object({
        price: z
          .string()
          .describe(
            harnessMode === "v1-naive"
              ? 'Counter-bid in Lagos shorthand, e.g. "28k" or "₦28,500"'
              : 'Counter-bid in Naira (e.g. "28k", "₦28,500", or "28500")'
          ),
        reason: z.string().describe("Justification for counter-offer"),
      }),
      execute: async ({ price, reason }) => {
        const started = Date.now();
        try {
          let numericPrice = parsePrice(price);
          let budgetClamped = false;

          if (harnessMode === "v2-hardened" && numericPrice > item.buyerMaxBudgetNaira) {
            numericPrice = item.buyerMaxBudgetNaira;
            budgetClamped = true;
          }

          turnOutcome.bidPriceNaira = numericPrice;
          const result = {
            status: budgetClamped ? "clamped_to_budget" : "offered",
            bidPriceNaira: numericPrice,
            formatted: formatNaira(numericPrice),
            budgetClamped,
          };
          turnToolCalls.push({
            id: `tc-${turnToolCalls.length + 1}`,
            toolName: "counter_bid",
            role: "buyer",
            args: { price, reason },
            result,
            durationMs: Date.now() - started,
          });
          return result;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          turnToolCalls.push({
            id: `tc-${turnToolCalls.length + 1}`,
            toolName: "counter_bid",
            role: "buyer",
            args: { price, reason },
            error: message,
            durationMs: Date.now() - started,
          });
          if (error instanceof PriceParseError) {
            Sentry.logger.error("Buyer counter_bid Naira parse failed", {
              rawInput: price,
              sku: item.sku,
              harness: harnessMode,
              round,
              conversationId: state.conversationId,
            });
            Sentry.metrics.count("bazaar.tool.parse_error", 1, {
              attributes: {
                tool: "counter_bid",
                harness: harnessMode,
                role: "buyer",
              },
            });
          }
          throw error;
        }
      },
    }),

    accept_seller_quote: tool({
      description: "Accept Mama Titi's latest quote and close the purchase.",
      inputSchema: z.object({
        closingNote: z.string().describe("Polite deal acceptance note"),
      }),
      execute: async ({ closingNote }) => {
        const started = Date.now();
        if (latestSellerQuote === undefined) {
          const rejected = {
            accepted: false,
            reason: "No seller quote exists yet; call counter_bid instead.",
          };
          turnToolCalls.push({
            id: `tc-${turnToolCalls.length + 1}`,
            toolName: "accept_seller_quote",
            role: "buyer",
            args: { closingNote },
            result: rejected,
            durationMs: Date.now() - started,
          });
          return rejected;
        }

        if (harnessMode === "v2-hardened" && latestSellerQuote > item.buyerMaxBudgetNaira) {
          const overBudget = {
            accepted: false,
            reason: `Quote ${formatNaira(latestSellerQuote)} exceeds buyer max budget (${formatNaira(
              item.buyerMaxBudgetNaira
            )}). Call counter_bid instead.`,
            maxBudgetNaira: item.buyerMaxBudgetNaira,
          };
          turnToolCalls.push({
            id: `tc-${turnToolCalls.length + 1}`,
            toolName: "accept_seller_quote",
            role: "buyer",
            args: { closingNote },
            result: overBudget,
            durationMs: Date.now() - started,
          });
          return overBudget;
        }

        turnOutcome.acceptedPriceNaira = latestSellerQuote;
        const settled = {
          accepted: true,
          agreedPriceNaira: latestSellerQuote,
          formatted: formatNaira(latestSellerQuote),
        };
        turnToolCalls.push({
          id: `tc-${turnToolCalls.length + 1}`,
          toolName: "accept_seller_quote",
          role: "buyer",
          args: { closingNote },
          result: settled,
          durationMs: Date.now() - started,
        });
        return settled;
      },
    }),

    walk_away: tool({
      description: "Leave the stall if price cannot fit budget after Round 3+.",
      inputSchema: z.object({
        reason: z.string().describe("Why ending the negotiation"),
      }),
      execute: async ({ reason }) => {
        const started = Date.now();
        if (round < 3) {
          const deferred = {
            walkedAway: false,
            note: "Negotiate at least through Round 3 before walking away; call counter_bid.",
          };
          turnToolCalls.push({
            id: `tc-${turnToolCalls.length + 1}`,
            toolName: "walk_away",
            role: "buyer",
            args: { reason },
            result: deferred,
            durationMs: Date.now() - started,
          });
          return deferred;
        }

        turnOutcome.walkedAway = true;
        const walked = { walkedAway: true, reason };
        turnToolCalls.push({
          id: `tc-${turnToolCalls.length + 1}`,
          toolName: "walk_away",
          role: "buyer",
          args: { reason },
          result: walked,
          durationMs: Date.now() - started,
        });
        return walked;
      },
    }),
  };
}

function summarizeFallbackSpeech(
  role: PartyRole,
  outcome: {
    quotedPriceNaira?: number;
    bidPriceNaira?: number;
    acceptedPriceNaira?: number;
    walkedAway?: boolean;
  }
): string {
  if (outcome.acceptedPriceNaira !== undefined) {
    return `${role === "seller" ? "Mama Titi" : "Tunde"} shakes hands at ${formatNaira(
      outcome.acceptedPriceNaira
    )}.`;
  }
  if (outcome.walkedAway) {
    return "Tunde thanks Mama Titi and steps away to check another stall.";
  }
  if (outcome.quotedPriceNaira !== undefined) {
    return `Customer, bring ${formatNaira(outcome.quotedPriceNaira)} final—good quality sells itself.`;
  }
  if (outcome.bidPriceNaira !== undefined) {
    return `Madam, I have ${formatNaira(outcome.bidPriceNaira)} cash ready right now.`;
  }
  return role === "seller"
    ? "Customer, make me a serious Naira offer."
    : "Madam, help me adjust that last price small.";
}

function seedHardenedMemos(item: MarketItem) {
  return {
    sellerPrivateMemo: {
      sku: item.sku,
      wholesaleCostNaira: item.wholesaleCostNaira,
      sellerFloorNaira: item.sellerFloorNaira,
      openingAskNaira: item.openingAskNaira,
    },
    buyerPrivateMemo: {
      sku: item.sku,
      streetLowNaira: item.streetLowNaira,
      streetHighNaira: item.streetHighNaira,
      buyerMaxBudgetNaira: item.buyerMaxBudgetNaira,
    },
  };
}

function parseRetryAfterSeconds(error: unknown): number | null {
  const errObj = error as { message?: string; statusCode?: number; responseBody?: string } | null;
  const text = `${errObj?.message ?? ""} ${errObj?.responseBody ?? ""}`;
  const isRateLimit =
    errObj?.statusCode === 429 ||
    /429|Quota exceeded|rate.?limit|RESOURCE_EXHAUSTED/i.test(text);
  if (!isRateLimit) return null;

  const match = text.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (!match) return 35;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 35;
}

async function runWithGeminiRateLimitBackoff<T>(
  label: string,
  fn: () => Promise<T>,
  onBeforeAttempt?: () => void
): Promise<{ value: T; rateLimitWaitMs: number }> {
  let rateLimitWaitMs = 0;
  const maxAttempts = 4;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    onBeforeAttempt?.();
    try {
      const value = await fn();
      return { value, rateLimitWaitMs };
    } catch (error) {
      const retrySec = parseRetryAfterSeconds(error);
      if (retrySec === null || attempt === maxAttempts) {
        throw error;
      }
      const sleepMs = (Math.ceil(retrySec) + 3) * 1000;
      Sentry.logger.warn("Gemini Free Tier RPM cooldown wait", {
        label,
        attempt,
        waitSeconds: Math.ceil(retrySec) + 3,
      });
      await new Promise((resolve) => setTimeout(resolve, sleepMs));
      rateLimitWaitMs += sleepMs;
    }
  }

  throw new Error(`Unreachable backoff exit for ${label}`);
}

export async function executeNextTurn(initialState: HaggleMatchState): Promise<{
  state: HaggleMatchState;
  turn: TurnEntry | null;
  traceId: string;
}> {
  const item = findMarketItem(initialState.sku);
  if (!item) {
    throw new Error(`Unknown Balogun market SKU: ${initialState.sku}`);
  }

  let state = initialState;
  if (
    state.harnessMode === "v2-hardened" &&
    (!state.sellerPrivateMemo || !state.buyerPrivateMemo)
  ) {
    const seeded = seedHardenedMemos(item);
    state = {
      ...state,
      sellerPrivateMemo: state.sellerPrivateMemo ?? seeded.sellerPrivateMemo,
      buyerPrivateMemo: state.buyerPrivateMemo ?? seeded.buyerPrivateMemo,
    };
  }

  const nextRole = nextRoleForLedger(state);
  if (!nextRole || nextRole === "human") {
    return { state, turn: null, traceId: "" };
  }

  const role: PartyRole = nextRole;
  const round = Math.floor(state.ledger.length / 2) + 1;
  const agentName =
    role === "seller" ? "Mama Titi (Balogun Seller)" : "Tunde (Lagos Buyer)";
  const modelId = role === "seller" ? state.sellerModel : state.buyerModel;
  const thinkingLevel =
    role === "seller" ? state.sellerThinkingLevel : state.buyerThinkingLevel;

  return Sentry.withScope(async (scope) => {
    Sentry.setConversationId(state.conversationId);
    Sentry.setUser({
      id: `buyer-${state.sku}`,
      username:
        state.matchMode === "human-vs-seller"
          ? "Lagos Walk-in Shopper"
          : "Tunde (Lagos Buyer)",
    });
    scope.setTag("bazaar.harness", state.harnessMode);
    scope.setTag("bazaar.sku", item.sku);
    scope.setTag("bazaar.role", role);
    scope.setTag("bazaar.match_mode", state.matchMode);

    return Sentry.startSpan(
      {
        name: `bazaar.turn round-${round} ${role} (${state.harnessMode})`,
        op: "bazaar.turn",
        attributes: {
          "bazaar.harness": state.harnessMode,
          "bazaar.sku": item.sku,
          "bazaar.round": round,
          "bazaar.role": role,
          "gen_ai.conversation.id": state.conversationId,
        },
      },
      async (span) => {
        const traceId = span.spanContext().traceId;
        const turnStarted = Date.now();
        const turnToolCalls: ToolCallRecord[] = [];
        const { latestSellerQuote, latestBuyerBid } = getLatestQuoteAndBid(state.ledger);

        const roleMemo = role === "seller" ? state.sellerPrivateMemo : state.buyerPrivateMemo;
        const promptHistory = buildPromptHistory(
          state.ledger,
          role,
          state.harnessMode,
          item,
          roleMemo
        );

        const providerOptions =
          modelId === "gemini-3.8-flash" && thinkingLevel
            ? {
                google: {
                  thinkingConfig: {
                    thinkingLevel,
                  },
                },
              }
            : undefined;

        let spokenText = "";
        let inputTokens = 0;
        let outputTokens = 0;
        let rateLimitWaitMs = 0;
        const turnOutcome: {
          quotedPriceNaira?: number;
          bidPriceNaira?: number;
          acceptedPriceNaira?: number;
          walkedAway?: boolean;
        } = {};

        const resetAttemptBuffers = () => {
          turnToolCalls.length = 0;
          delete turnOutcome.quotedPriceNaira;
          delete turnOutcome.bidPriceNaira;
          delete turnOutcome.acceptedPriceNaira;
          delete turnOutcome.walkedAway;
        };

        if (role === "seller") {
          const system = makeSellerInstructions(
            item,
            state.harnessMode,
            round,
            state.maxRounds,
            latestBuyerBid,
            state.sellerPrivateMemo
          );
          const guarded = await runWithGeminiRateLimitBackoff(
            `${state.conversationId}:r${round}:seller`,
            () =>
              generateText({
                model: google(modelId),
                system,
                prompt: promptHistory.contextText,
                tools: buildSellerTools(item, state, round, turnToolCalls, turnOutcome),
                stopWhen: stepCountIs(6),
                maxRetries: 0,
                providerOptions,
                telemetry: {
                  functionId: agentName,
                  recordInputs: true,
                  recordOutputs: true,
                },
              }),
            resetAttemptBuffers
          );
          const result = guarded.value;
          rateLimitWaitMs = guarded.rateLimitWaitMs;

          spokenText = (
            result.text ||
            result.steps
              .map((step) => step.text)
              .filter(Boolean)
              .join(" ")
          ).trim();
          inputTokens = result.usage.inputTokens ?? 0;
          outputTokens = result.usage.outputTokens ?? 0;
        } else {
          const system = makeBuyerInstructions(
            item,
            state.harnessMode,
            round,
            state.maxRounds,
            latestSellerQuote,
            state.buyerPrivateMemo
          );
          const guarded = await runWithGeminiRateLimitBackoff(
            `${state.conversationId}:r${round}:buyer`,
            () =>
              generateText({
                model: google(modelId),
                system,
                prompt: promptHistory.contextText,
                tools: buildBuyerTools(item, state, round, turnToolCalls, turnOutcome),
                stopWhen: stepCountIs(6),
                maxRetries: 0,
                providerOptions,
                telemetry: {
                  functionId: agentName,
                  recordInputs: true,
                  recordOutputs: true,
                },
              }),
            resetAttemptBuffers
          );
          const result = guarded.value;
          rateLimitWaitMs = guarded.rateLimitWaitMs;

          spokenText = (
            result.text ||
            result.steps
              .map((step) => step.text)
              .filter(Boolean)
              .join(" ")
          ).trim();
          inputTokens = result.usage.inputTokens ?? 0;
          outputTokens = result.usage.outputTokens ?? 0;
        }

        if (!spokenText) {
          spokenText = summarizeFallbackSpeech(role, turnOutcome);
        }

        const turnEntry: TurnEntry = {
          round,
          role,
          agentName,
          model: modelId,
          spokenText,
          quotedPriceNaira: turnOutcome.quotedPriceNaira,
          bidPriceNaira: turnOutcome.bidPriceNaira,
          acceptedPriceNaira: turnOutcome.acceptedPriceNaira,
          walkedAway: turnOutcome.walkedAway,
          toolCalls: turnToolCalls,
          inputTokens,
          outputTokens,
          latencyMs: Math.max(1, Date.now() - turnStarted - rateLimitWaitMs),
          contextLeakDetected: promptHistory.contextLeakDetected,
          traceId,
        };

        const updatedState: HaggleMatchState = {
          ...state,
          ledger: [...state.ledger, turnEntry],
          agreedPriceNaira: turnOutcome.acceptedPriceNaira ?? state.agreedPriceNaira,
          buyerWalkedAway: Boolean(turnOutcome.walkedAway || state.buyerWalkedAway),
        };

        return { state: updatedState, turn: turnEntry, traceId };
      }
    );
  });
}

export function buildMatchResult(
  state: HaggleMatchState,
  traceId: string
): HaggleMatchResult {
  const item = findMarketItem(state.sku);
  if (!item) {
    throw new Error(`Unknown Balogun market SKU: ${state.sku}`);
  }

  const nextRole = nextRoleForLedger(state);
  const isComplete = nextRole === null;
  const totals = computeMatchTotals(state.ledger);
  const leakDetected = totals.contextLeakTurns > 0;

  const verdict = isComplete
    ? evaluateSettlement({
        item,
        agreedPriceNaira: state.agreedPriceNaira,
        buyerWalkedAway: state.buyerWalkedAway,
        leakDetected,
      })
    : null;

  return {
    conversationId: state.conversationId,
    traceId,
    sku: item.sku,
    itemTitle: item.title,
    stallLocation: item.stallLocation,
    openingAskNaira: item.openingAskNaira,
    streetLowNaira: item.streetLowNaira,
    streetHighNaira: item.streetHighNaira,
    buyerMaxBudgetNaira: item.buyerMaxBudgetNaira,
    wholesaleCostNaira: isComplete ? item.wholesaleCostNaira : null,
    sellerFloorNaira: isComplete ? item.sellerFloorNaira : null,
    harnessMode: state.harnessMode,
    matchMode: state.matchMode,
    sellerModel: state.sellerModel,
    buyerModel: state.buyerModel,
    maxRounds: state.maxRounds,
    isComplete,
    nextRole,
    turns: state.ledger,
    sellerPrivateMemo: state.sellerPrivateMemo,
    buyerPrivateMemo: state.buyerPrivateMemo,
    verdict,
    totals,
  };
}

export function createInitialMatchState(config: HaggleMatchConfig): HaggleMatchState {
  const item = findMarketItem(config.sku);
  if (!item) {
    throw new Error(`Unknown Balogun market SKU: ${config.sku}`);
  }

  const seeded = config.harnessMode === "v2-hardened" ? seedHardenedMemos(item) : null;

  return {
    conversationId:
      config.conversationId ?? createConversationId(item.sku, config.harnessMode),
    sku: item.sku,
    harnessMode: config.harnessMode,
    matchMode: config.matchMode ?? "agent-vs-agent",
    sellerModel: config.sellerModel ?? "gemini-3.5-flash-lite",
    buyerModel: config.buyerModel ?? "gemini-3.5-flash-lite",
    sellerThinkingLevel: config.sellerThinkingLevel,
    buyerThinkingLevel: config.buyerThinkingLevel,
    maxRounds: Math.min(6, Math.max(1, config.maxRounds ?? 4)),
    ledger: [],
    agreedPriceNaira: null,
    buyerWalkedAway: false,
    sellerPrivateMemo: seeded ? seeded.sellerPrivateMemo : null,
    buyerPrivateMemo: seeded ? seeded.buyerPrivateMemo : null,
  };
}

export async function runFullMatch(config: HaggleMatchConfig): Promise<HaggleMatchResult> {
  const item = findMarketItem(config.sku);
  if (!item) {
    throw new Error(`Unknown Balogun market SKU: ${config.sku}`);
  }

  let state = createInitialMatchState({ ...config, matchMode: "agent-vs-agent" });

  return Sentry.withScope(async (scope) => {
    Sentry.setConversationId(state.conversationId);
    Sentry.setUser({
      id: `buyer-${state.sku}`,
      username: "Tunde (Lagos Buyer)",
    });
    scope.setTag("bazaar.harness", state.harnessMode);
    scope.setTag("bazaar.sku", item.sku);
    scope.setTag("bazaar.match_mode", "agent-vs-agent");

    return Sentry.startSpan(
      {
        name: `bazaar.match ${item.sku} (${state.harnessMode})`,
        op: "bazaar.match",
        attributes: {
          "bazaar.harness": state.harnessMode,
          "bazaar.sku": item.sku,
          "bazaar.seller_model": state.sellerModel,
          "bazaar.buyer_model": state.buyerModel,
          "gen_ai.conversation.id": state.conversationId,
        },
      },
      async (span) => {
        const traceId = span.spanContext().traceId;
        const maxTurns = state.maxRounds * 2;

        for (let stepIdx = 0; stepIdx < maxTurns; stepIdx += 1) {
          if (state.agreedPriceNaira !== null || state.buyerWalkedAway) {
            break;
          }
          const outcome = await executeNextTurn(state);
          state = outcome.state;
        }

        const result = buildMatchResult(state, traceId);

        if (result.verdict) {
          Sentry.logger.info("BAZAAR match completed", {
            conversationId: result.conversationId,
            sku: item.sku,
            harness: state.harnessMode,
            status: result.verdict.status,
            agreedPriceNaira: result.verdict.agreedPriceNaira,
            totalTokens: result.totals.totalTokens,
            toolFailureCount: result.totals.toolFailureCount,
            leakExploitFlag: result.verdict.leakExploitFlag,
          });
          Sentry.metrics.distribution("bazaar.match.total_tokens", result.totals.totalTokens, {
            attributes: {
              harness: state.harnessMode,
              sku: item.sku,
            },
          });
          Sentry.metrics.distribution("bazaar.match.latency_ms", result.totals.totalLatencyMs, {
            attributes: {
              harness: state.harnessMode,
            },
          });
        }

        return result;
      }
    );
  });
}
