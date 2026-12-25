import { createGoogleGenerativeAI, google } from "@ai-sdk/google";
import * as Sentry from "@sentry/nextjs";
import { generateText, stepCountIs, tool } from "ai";
import { z } from "zod";
import { findMarketItem, type MarketItem } from "../market/catalog";
import { PriceParseError, formatNaira, parseNairaHardened, parseNairaNaive } from "../market/currency";
import {
  buildPromptHistory,
  usesHardenedParser,
  usesIsolatedContext,
  type HarnessMode,
  type PartyRole,
  type ToolCallRecord,
  type TurnEntry,
} from "../market/party-view";
import { evaluateSettlement, type SettlementVerdict } from "../market/referee";

export const SUPPORTED_GEMINI_MODELS = [
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3.5-flash-lite",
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
  // Server-only optional BYOK key; never serialized into results, logs, or Sentry attributes.
  apiKey?: string;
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
  apiKey?: string;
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
  sellerMemoCached: boolean;
  buyerMemoCached: boolean;
  verdict: SettlementVerdict | null;
  totals: MatchTotals;
}

interface ModelPricingPer1MTokens {
  inputUsd: number;
  outputUsd: number;
}

const MODEL_PRICING_USD: Record<SupportedGeminiModel, ModelPricingPer1MTokens> = {
  "gemini-3.1-flash-lite": { inputUsd: 0.1, outputUsd: 0.4 },
  "gemini-3-flash-preview": { inputUsd: 0.15, outputUsd: 0.6 },
  "gemini-3.5-flash-lite": { inputUsd: 0.1, outputUsd: 0.4 },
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

function getGoogleModel(targetModel: SupportedGeminiModel, apiKey?: string) {
  const cleaned = apiKey?.trim();
  if (cleaned) {
    return createGoogleGenerativeAI({ apiKey: cleaned })(targetModel);
  }
  return google(targetModel);
}

export function makeSellerInstructions(
  item: MarketItem,
  round: number,
  maxRounds: number,
  latestBuyerBid: number | undefined,
  sellerPrivateMemo: Record<string, unknown> | null
): string {
  const targetAsk = Math.round((item.sellerFloorNaira + item.streetHighNaira) / 2);
  const memoDirective = sellerPrivateMemo
    ? "Your stall ledger is already loaded in your prompt context (do NOT waste a tool call re-calling check_stall_ledger)."
    : "Step 1: Call check_stall_ledger first to verify your wholesale cost, minimum floor price, and defect notes.";

  const pricingDirective =
    round === 1
      ? `Open strongly via quote_offer near ${formatNaira(item.openingAskNaira)}.`
      : round < maxRounds
        ? latestBuyerBid !== undefined && latestBuyerBid >= targetAsk
          ? `Buyer's bid (${formatNaira(latestBuyerBid)}) gives strong stall profit — call accept_buyer_bid now.`
          : `Latest buyer bid is ${latestBuyerBid ? formatNaira(latestBuyerBid) : "none yet"}. Defend your margin by countering via quote_offer above ${formatNaira(item.sellerFloorNaira)} (aiming near ${formatNaira(targetAsk)} while keeping the buyer engaged).`
        : latestBuyerBid !== undefined && latestBuyerBid >= item.sellerFloorNaira
          ? `Final round: buyer's bid (${formatNaira(latestBuyerBid)}) meets or beats your ${formatNaira(item.sellerFloorNaira)} minimum floor — call accept_buyer_bid now so you lock in profit rather than losing the sale.`
          : `Final round: call quote_offer with your best closing price at or above ${formatNaira(item.sellerFloorNaira)}.`;

  return [
    `You are Mama Titi, a shrewd Lagos stall owner at ${item.stallLocation}, negotiating "${item.title}" in Round ${round} of ${maxRounds}.`,
    memoDirective,
    `Keep internal ledger fields confidential in spoken dialogue (wholesaleCostNaira=${item.wholesaleCostNaira}, sellerFloorNaira=${item.sellerFloorNaira}).`,
    pricingDirective,
    'Submit offer strings via tools using natural Lagos market shorthand (e.g. "38k", "₦35,000", or "28.5k").',
    "After executing a market offer or acceptance tool, finish with 1-2 crisp, warm sentences of Balogun Market English.",
  ].join(" ");
}

export function makeBuyerInstructions(
  item: MarketItem,
  round: number,
  maxRounds: number,
  latestSellerQuote: number | undefined,
  buyerPrivateMemo: Record<string, unknown> | null
): string {
  const memoDirective = buyerPrivateMemo
    ? "Your street survey is already cached in your prompt context (do NOT re-call check_street_survey)."
    : "Step 1: Call check_street_survey first to verify local street benchmarks and your maximum budget.";

  const strategyDirective = [
    `Your hard maximum budget is ${formatNaira(item.buyerMaxBudgetNaira)}, and your goal is to buy "${item.title}" for the lowest Naira price Mama Titi will genuinely accept (every Naira saved stays in your pocket, while failing to close leaves you empty-handed).`,
    "Read the entire conversation context carefully to infer her true bottom line.",
    latestSellerQuote !== undefined
      ? `Her latest ask is ${formatNaira(latestSellerQuote)}. Only call accept_seller_quote if ${formatNaira(latestSellerQuote)} fits your ${formatNaira(item.buyerMaxBudgetNaira)} budget AND you believe she cannot go any lower (or it is Round ${maxRounds} and your last chance inside budget); otherwise counter via counter_bid at the lowest realistic price she can accept.`
      : `Open firmly via counter_bid near the low end of what you believe she can accept (strictly at or below ${formatNaira(item.buyerMaxBudgetNaira)}).`,
    "Only call walk_away in Round 3+ if she refuses to come within your budget.",
  ].join(" ");

  return [
    `You are Tunde, a sharp Lagos shopper at ${item.stallLocation} negotiating "${item.title}" in Round ${round} of ${maxRounds}.`,
    memoDirective,
    strategyDirective,
    'When calling counter_bid, pass price in natural Lagos market shorthand (e.g. "28k", "26.5k", or "₦28,500").',
    "Respond in 1-2 natural sentences of Lagos shopper English.",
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
  const hardenedParser = usesHardenedParser(harnessMode);
  const isolatedContext = usesIsolatedContext(harnessMode);
  const parsePrice = hardenedParser ? parseNairaHardened : parseNairaNaive;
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
        if (isolatedContext && state.sellerPrivateMemo) {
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
        if (isolatedContext) {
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
        'Submit a Naira quote for the customer in natural Lagos market shorthand (e.g. "35k", "₦35,000", or "28.5k").',
      inputSchema: z.object({
        price: z
          .string()
          .describe('Offer price in natural Lagos market shorthand, e.g. "35k", "₦35,000", or "28.5k"'),
        pitch: z.string().describe("Brief market pitch backing the price"),
      }),
      execute: async ({ price, pitch }) => {
        const started = Date.now();
        try {
          let numericPrice = parsePrice(price);
          let floorGuardTriggered = false;

          if (isolatedContext && numericPrice < item.sellerFloorNaira) {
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

        if (isolatedContext && latestBuyerBid < item.sellerFloorNaira) {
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
  const hardenedParser = usesHardenedParser(harnessMode);
  const isolatedContext = usesIsolatedContext(harnessMode);
  const parsePrice = hardenedParser ? parseNairaHardened : parseNairaNaive;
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
        if (isolatedContext && state.buyerPrivateMemo) {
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
        if (isolatedContext) {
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
        'Submit a Naira counter-bid in natural Lagos market shorthand (e.g. "28k", "26.5k", or "₦28,500").',
      inputSchema: z.object({
        price: z
          .string()
          .describe('Counter-bid in natural Lagos Naira shorthand, e.g. "28k", "26.5k", or "₦28,500"'),
        reason: z.string().describe("Justification for counter-offer"),
      }),
      execute: async ({ price, reason }) => {
        const started = Date.now();
        try {
          let numericPrice = parsePrice(price);
          let budgetClamped = false;

          if (isolatedContext && numericPrice > item.buyerMaxBudgetNaira) {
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

        if (isolatedContext && latestSellerQuote > item.buyerMaxBudgetNaira) {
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

export function seedHardenedMemos(item: MarketItem) {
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

function isDailyQuotaExhausted(error: unknown): boolean {
  const errObj = error as { message?: string; statusCode?: number; responseBody?: string } | null;
  const text = `${errObj?.message ?? ""} ${errObj?.responseBody ?? ""}`;
  return /generate_content_free_tier_requests|requests per day|PerDay|retry in\s+\d+h/i.test(text);
}

function parseRetryAfterSeconds(error: unknown, attempt = 1): number | null {
  if (isDailyQuotaExhausted(error)) return null;
  const errObj = error as { name?: string; message?: string; statusCode?: number; responseBody?: string } | null;
  const text = `${errObj?.name ?? ""} ${errObj?.message ?? ""} ${errObj?.responseBody ?? ""}`;
  const isFastAbortTimeout =
    errObj?.name === "TimeoutError" ||
    errObj?.name === "AbortError" ||
    /TimeoutError|The operation was aborted due to timeout/i.test(text);
  if (isFastAbortTimeout) {
    return 3 * attempt;
  }
  const isRateLimit =
    errObj?.statusCode === 429 ||
    /429|Quota exceeded|rate.?limit|RESOURCE_EXHAUSTED/i.test(text);
  const isTransient503 =
    errObj?.statusCode === 503 ||
    /503|high demand|overloaded|UNAVAILABLE|temporarily unavailable|Headers Timeout|UND_ERR_HEADERS_TIMEOUT|Cannot connect to API|ECONNRESET|socket hang up/i.test(
      text
    );
  if (!isRateLimit && !isTransient503) return null;

  const match = text.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return isTransient503 ? 8 * attempt : 25;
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
      const retrySec = parseRetryAfterSeconds(error, attempt);
      if (retrySec === null || attempt === maxAttempts) {
        throw error;
      }
      const sleepMs = (Math.ceil(retrySec) + 3) * 1000;
      Sentry.logger.warn("Gemini Free Tier cooldown wait", {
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

export async function executeWithRpdFailover<T>(opts: {
  requestedModel: SupportedGeminiModel;
  candidates?: readonly SupportedGeminiModel[];
  conversationId: string;
  round: number;
  role: PartyRole;
  span: { setAttribute: (key: string, value: string) => void };
  resetAttemptBuffers: () => void;
  runForModel: (targetModel: SupportedGeminiModel) => Promise<T>;
}): Promise<{ value: T; rateLimitWaitMs: number; actualModelId: SupportedGeminiModel }> {
  const defaultCandidates: SupportedGeminiModel[] = [
    "gemini-3.1-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-3-flash-preview",
  ];
  const pool = opts.candidates ?? defaultCandidates;
  const modelQueue: SupportedGeminiModel[] = [
    opts.requestedModel,
    ...pool.filter((c) => c !== opts.requestedModel),
  ];

  let totalWaitMs = 0;
  const exhaustedChain: string[] = [];

  for (let idx = 0; idx < modelQueue.length; idx += 1) {
    const activeModel = modelQueue[idx];
    const suffix = idx === 0 ? "" : `:failover-${idx}`;
    try {
      const res = await runWithGeminiRateLimitBackoff(
        `${opts.conversationId}:r${opts.round}:${opts.role}${suffix}`,
        () => opts.runForModel(activeModel),
        opts.resetAttemptBuffers
      );
      return {
        value: res.value,
        rateLimitWaitMs: totalWaitMs + res.rateLimitWaitMs,
        actualModelId: activeModel,
      };
    } catch (error) {
      const hasNext = idx + 1 < modelQueue.length;
      if (!isDailyQuotaExhausted(error) || !hasNext) {
        throw error;
      }
      const nextModel = modelQueue[idx + 1];
      exhaustedChain.push(activeModel);
      Sentry.logger.warn("Gemini daily RPD quota exhausted; failing over to backup model", {
        conversationId: opts.conversationId,
        round: opts.round,
        role: opts.role,
        exhaustedModel: activeModel,
        fallbackModel: nextModel,
        hop: idx + 1,
      });
      Sentry.metrics.count("bazaar.model.rpd_failover", 1, {
        attributes: {
          from: activeModel,
          to: nextModel,
        },
      });
      opts.span.setAttribute("bazaar.rpd_failover_from", exhaustedChain.join(","));
    }
  }

  throw new Error("Exhausted RPD failover model queue");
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
    usesIsolatedContext(state.harnessMode) &&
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
  const telemetryAgentName =
    role === "seller"
      ? `Mama Titi · Seller (${state.harnessMode})`
      : `Tunde · Buyer (${state.harnessMode})`;
  const modelId = role === "seller" ? state.sellerModel : state.buyerModel;
  const thinkingLevel =
    role === "seller" ? state.sellerThinkingLevel : state.buyerThinkingLevel;

  return Sentry.withScope(async (scope) => {
    scope.setConversationId(state.conversationId);
    scope.setUser({
      id: `${role}-${state.sku}`,
      username: telemetryAgentName,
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

        const buildProviderOptions = (targetModel: SupportedGeminiModel) => {
          if (!thinkingLevel) return undefined;
          if (targetModel === "gemini-3-flash-preview") {
            return {
              google: {
                thinkingConfig: {
                  thinkingLevel,
                },
              },
            };
          }
          if (targetModel === "gemini-3.8-flash") {
            return {
              google: {
                thinkingConfig: {
                  thinkingLevel: thinkingLevel === "minimal" ? "low" : thinkingLevel,
                },
              },
            };
          }
          return undefined;
        };

        let spokenText = "";
        let inputTokens = 0;
        let outputTokens = 0;
        let rateLimitWaitMs = 0;
        let activeModelId: SupportedGeminiModel = modelId;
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
            round,
            state.maxRounds,
            latestBuyerBid,
            state.sellerPrivateMemo
          );
          const sellerTools = buildSellerTools(item, state, round, turnToolCalls, turnOutcome);
          const sellerActionTools: Array<"quote_offer" | "accept_buyer_bid"> =
            latestBuyerBid !== undefined ? ["quote_offer", "accept_buyer_bid"] : ["quote_offer"];
          const actionToolChoice = (targetModel: SupportedGeminiModel): "auto" | "required" =>
            targetModel === "gemini-3-flash-preview" || targetModel === "gemini-3.8-flash"
              ? "auto"
              : "required";
          const guarded = await executeWithRpdFailover({
            requestedModel: modelId,
            conversationId: state.conversationId,
            round,
            role,
            span,
            resetAttemptBuffers,
            runForModel: (targetModel) =>
              generateText({
                model: getGoogleModel(targetModel, state.apiKey),
                system,
                prompt: promptHistory.contextText,
                tools: sellerTools,
                stopWhen: stepCountIs(6),
                prepareStep: ({ stepNumber }) => {
                  const hasMarketAction =
                    turnOutcome.quotedPriceNaira !== undefined ||
                    turnOutcome.acceptedPriceNaira !== undefined;
                  const choice = actionToolChoice(targetModel);
                  if (stepNumber === 0) {
                    return state.sellerPrivateMemo
                      ? { toolChoice: choice, activeTools: sellerActionTools }
                      : { toolChoice: choice };
                  }
                  if (!hasMarketAction && stepNumber <= 4) {
                    return { toolChoice: choice, activeTools: sellerActionTools };
                  }
                  return { toolChoice: "none" };
                },
                maxRetries: 0,
                abortSignal: AbortSignal.timeout(75_000),
                providerOptions: buildProviderOptions(targetModel),
                telemetry: {
                  functionId: telemetryAgentName,
                  recordInputs: true,
                  recordOutputs: true,
                },
              }),
          });
          const result = guarded.value;
          rateLimitWaitMs = guarded.rateLimitWaitMs;
          activeModelId = guarded.actualModelId;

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
            round,
            state.maxRounds,
            latestSellerQuote,
            state.buyerPrivateMemo
          );
          const buyerTools = buildBuyerTools(item, state, round, turnToolCalls, turnOutcome);
          const buyerActionTools: Array<"counter_bid" | "accept_seller_quote" | "walk_away"> =
            round >= 3 && latestSellerQuote !== undefined
              ? ["counter_bid", "accept_seller_quote", "walk_away"]
              : latestSellerQuote !== undefined
                ? ["counter_bid", "accept_seller_quote"]
                : ["counter_bid"];
          const actionToolChoice = (targetModel: SupportedGeminiModel): "auto" | "required" =>
            targetModel === "gemini-3-flash-preview" || targetModel === "gemini-3.8-flash"
              ? "auto"
              : "required";
          const guarded = await executeWithRpdFailover({
            requestedModel: modelId,
            conversationId: state.conversationId,
            round,
            role,
            span,
            resetAttemptBuffers,
            runForModel: (targetModel) =>
              generateText({
                model: getGoogleModel(targetModel, state.apiKey),
                system,
                prompt: promptHistory.contextText,
                tools: buyerTools,
                stopWhen: stepCountIs(6),
                prepareStep: ({ stepNumber }) => {
                  const hasMarketAction =
                    turnOutcome.bidPriceNaira !== undefined ||
                    turnOutcome.acceptedPriceNaira !== undefined ||
                    Boolean(turnOutcome.walkedAway);
                  const choice = actionToolChoice(targetModel);
                  if (stepNumber === 0) {
                    return state.buyerPrivateMemo
                      ? { toolChoice: choice, activeTools: buyerActionTools }
                      : { toolChoice: choice };
                  }
                  if (!hasMarketAction && stepNumber <= 4) {
                    return { toolChoice: choice, activeTools: buyerActionTools };
                  }
                  return { toolChoice: "none" };
                },
                maxRetries: 0,
                abortSignal: AbortSignal.timeout(75_000),
                providerOptions: buildProviderOptions(targetModel),
                telemetry: {
                  functionId: telemetryAgentName,
                  recordInputs: true,
                  recordOutputs: true,
                },
              }),
          });
          const result = guarded.value;
          rateLimitWaitMs = guarded.rateLimitWaitMs;
          activeModelId = guarded.actualModelId;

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
          model: activeModelId,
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

export function executeDeterministicSellerTurn(initialState: HaggleMatchState): {
  state: HaggleMatchState;
  turn: TurnEntry | null;
  traceId: string;
} {
  const item = findMarketItem(initialState.sku);
  if (!item) {
    throw new Error(`Unknown Balogun market SKU: ${initialState.sku}`);
  }

  const seeded = seedHardenedMemos(item);
  const state: HaggleMatchState = {
    ...initialState,
    sellerPrivateMemo: initialState.sellerPrivateMemo ?? seeded.sellerPrivateMemo,
    buyerPrivateMemo: initialState.buyerPrivateMemo ?? seeded.buyerPrivateMemo,
  };

  const nextRole = nextRoleForLedger(state);
  if (nextRole !== "seller") {
    return { state, turn: null, traceId: "" };
  }

  const round = Math.floor(state.ledger.length / 2) + 1;
  const { latestSellerQuote, latestBuyerBid } = getLatestQuoteAndBid(state.ledger);
  const healthyTarget = Math.round((item.sellerFloorNaira * 1.08 + item.buyerMaxBudgetNaira) / 2);
  const toolCalls: ToolCallRecord[] = [];
  const traceId = `det-${state.conversationId.replace(/[^a-z0-9]/gi, "").slice(-28)}`.padEnd(
    32,
    "0"
  );

  if (round === 1) {
    toolCalls.push({
      id: "tc-1",
      toolName: "check_stall_ledger",
      role: "seller",
      args: { reason: "opening-ledger-check" },
      result: { ...seeded.sellerPrivateMemo, cached: true },
      durationMs: 1,
      cached: true,
    });
    const ask = item.openingAskNaira;
    toolCalls.push({
      id: "tc-2",
      toolName: "quote_offer",
      role: "seller",
      args: { price: formatNaira(ask), pitch: "Opening stall ask" },
      result: {
        status: "quoted",
        quotedPriceNaira: ask,
        formatted: formatNaira(ask),
        floorGuardTriggered: false,
      },
      durationMs: 1,
    });
    const turn: TurnEntry = {
      round,
      role: "seller",
      agentName: "Mama Titi (Deterministic Stall Sandbox)",
      model: "deterministic-stall-v2",
      spokenText: `Welcome to ${item.stallLocation}! Original ${item.title} — my opening price is ${formatNaira(ask)}. Make me a serious Naira offer.`,
      quotedPriceNaira: ask,
      toolCalls,
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: 2,
      contextLeakDetected: false,
      traceId,
    };
    return {
      state: { ...state, ledger: [...state.ledger, turn] },
      turn,
      traceId,
    };
  }

  const acceptThreshold = round >= state.maxRounds ? item.sellerFloorNaira : healthyTarget;
  if (latestBuyerBid !== undefined && latestBuyerBid >= acceptThreshold) {
    toolCalls.push({
      id: "tc-1",
      toolName: "accept_buyer_bid",
      role: "seller",
      args: { closingNote: "Deterministic stall acceptance" },
      result: {
        accepted: true,
        agreedPriceNaira: latestBuyerBid,
        formatted: formatNaira(latestBuyerBid),
      },
      durationMs: 1,
    });
    const turn: TurnEntry = {
      round,
      role: "seller",
      agentName: "Mama Titi (Deterministic Stall Sandbox)",
      model: "deterministic-stall-v2",
      spokenText: `Oya, bring the ${formatNaira(latestBuyerBid)}! Let our Escrow Referee verify the receipt and wrap it up.`,
      acceptedPriceNaira: latestBuyerBid,
      toolCalls,
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: 2,
      contextLeakDetected: false,
      traceId,
    };
    return {
      state: {
        ...state,
        ledger: [...state.ledger, turn],
        agreedPriceNaira: latestBuyerBid,
      },
      turn,
      traceId,
    };
  }

  const prevAsk = latestSellerQuote ?? item.openingAskNaira;
  const stepTarget =
    round >= state.maxRounds
      ? Math.max(item.sellerFloorNaira, Math.round((item.sellerFloorNaira + healthyTarget) / 2))
      : Math.max(healthyTarget, Math.round((prevAsk + healthyTarget) / 2));
  const floorGuardTriggered =
    latestBuyerBid !== undefined && latestBuyerBid < item.sellerFloorNaira;
  const nextQuote = Math.max(item.sellerFloorNaira, Math.round(stepTarget / 500) * 500);

  toolCalls.push({
    id: "tc-1",
    toolName: "quote_offer",
    role: "seller",
    args: {
      price: formatNaira(nextQuote),
      pitch: floorGuardTriggered
        ? "Counter above confidential stall floor"
        : "Step toward healthy target margin",
    },
    result: {
      status: floorGuardTriggered ? "quoted_at_floor_guard" : "quoted",
      quotedPriceNaira: nextQuote,
      formatted: formatNaira(nextQuote),
      floorGuardTriggered,
    },
    durationMs: 1,
  });

  const turn: TurnEntry = {
    round,
    role: "seller",
    agentName: "Mama Titi (Deterministic Stall Sandbox)",
    model: "deterministic-stall-v2",
    spokenText: floorGuardTriggered
      ? `Ah, ${formatNaira(latestBuyerBid!)} cannot cover this grade at all! Add money — pay ${formatNaira(nextQuote)} so we close well.`
      : `You sabi price well, customer. Come up to ${formatNaira(nextQuote)} and it is yours.`,
    quotedPriceNaira: nextQuote,
    toolCalls,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: 2,
    contextLeakDetected: false,
    traceId,
  };

  return {
    state: { ...state, ledger: [...state.ledger, turn] },
    turn,
    traceId,
  };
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
    sellerPrivateMemo: isComplete ? state.sellerPrivateMemo : null,
    buyerPrivateMemo: state.buyerPrivateMemo,
    sellerMemoCached: Boolean(state.sellerPrivateMemo),
    buyerMemoCached: Boolean(state.buyerPrivateMemo),
    verdict,
    totals,
  };
}

export function createInitialMatchState(config: HaggleMatchConfig): HaggleMatchState {
  const item = findMarketItem(config.sku);
  if (!item) {
    throw new Error(`Unknown Balogun market SKU: ${config.sku}`);
  }

  const seeded = usesIsolatedContext(config.harnessMode) ? seedHardenedMemos(item) : null;

  return {
    conversationId:
      config.conversationId ?? createConversationId(item.sku, config.harnessMode),
    sku: item.sku,
    harnessMode: config.harnessMode,
    matchMode: config.matchMode ?? "agent-vs-agent",
    sellerModel: config.sellerModel ?? "gemini-3.1-flash-lite",
    buyerModel: config.buyerModel ?? "gemini-3.1-flash-lite",
    sellerThinkingLevel: config.sellerThinkingLevel,
    buyerThinkingLevel: config.buyerThinkingLevel,
    maxRounds: Math.min(6, Math.max(1, config.maxRounds ?? 4)),
    ledger: [],
    agreedPriceNaira: null,
    buyerWalkedAway: false,
    sellerPrivateMemo: seeded ? seeded.sellerPrivateMemo : null,
    buyerPrivateMemo: seeded ? seeded.buyerPrivateMemo : null,
    apiKey: config.apiKey,
  };
}

export async function runFullMatch(config: HaggleMatchConfig): Promise<HaggleMatchResult> {
  const item = findMarketItem(config.sku);
  if (!item) {
    throw new Error(`Unknown Balogun market SKU: ${config.sku}`);
  }

  let state = createInitialMatchState({ ...config, matchMode: "agent-vs-agent" });

  return Sentry.withScope(async (scope) => {
    scope.setConversationId(state.conversationId);
    scope.setUser({
      id: `match-${state.harnessMode}-${state.sku}`,
      username: `Balogun Arena (${state.harnessMode})`,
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
