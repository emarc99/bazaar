import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  SUPPORTED_GEMINI_MODELS,
  buildMatchResult,
  createConversationId,
  executeNextTurn,
  seedHardenedMemos,
  type HaggleMatchState,
} from "@/lib/agents/haggle-engine";
import { findMarketItem } from "@/lib/market/catalog";
import { formatNaira, parseNairaHardened } from "@/lib/market/currency";
import type { TurnEntry } from "@/lib/market/party-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ToolCallSchema = z.object({
  id: z.string(),
  toolName: z.string(),
  role: z.enum(["seller", "buyer"]),
  args: z.record(z.string(), z.unknown()),
  result: z.record(z.string(), z.unknown()).optional(),
  error: z.string().optional(),
  durationMs: z.number(),
  cached: z.boolean().optional(),
});

const TurnEntrySchema = z.object({
  round: z.number(),
  role: z.enum(["seller", "buyer", "human"]),
  agentName: z.string(),
  model: z.string(),
  spokenText: z.string(),
  quotedPriceNaira: z.number().optional(),
  bidPriceNaira: z.number().optional(),
  acceptedPriceNaira: z.number().optional(),
  walkedAway: z.boolean().optional(),
  toolCalls: z.array(ToolCallSchema),
  inputTokens: z.number(),
  outputTokens: z.number(),
  latencyMs: z.number(),
  contextLeakDetected: z.boolean(),
  traceId: z.string().optional(),
});

const StepRequestSchema = z.object({
  sku: z.string(),
  harnessMode: z.enum(["v1-naive", "v2-hardened"]).default("v2-hardened"),
  matchMode: z.enum(["agent-vs-agent", "human-vs-seller"]).default("agent-vs-agent"),
  sellerModel: z.enum(SUPPORTED_GEMINI_MODELS).default("gemini-3.1-flash-lite"),
  buyerModel: z.enum(SUPPORTED_GEMINI_MODELS).default("gemini-3.1-flash-lite"),
  sellerThinkingLevel: z.enum(["minimal", "low", "medium", "high"]).optional(),
  buyerThinkingLevel: z.enum(["minimal", "low", "medium", "high"]).optional(),
  maxRounds: z.number().int().min(1).max(6).default(4),
  conversationId: z.string().optional(),
  ledger: z.array(TurnEntrySchema).default([]),
  agreedPriceNaira: z.number().nullable().default(null),
  buyerWalkedAway: z.boolean().default(false),
  sellerPrivateMemo: z.record(z.string(), z.unknown()).nullable().default(null),
  buyerPrivateMemo: z.record(z.string(), z.unknown()).nullable().default(null),
  sellerMemoCached: z.boolean().optional(),
  buyerMemoCached: z.boolean().optional(),
  humanBidPriceInput: z.string().optional(),
  humanMessage: z.string().optional(),
  humanAcceptLatestQuote: z.boolean().optional(),
  humanWalkAway: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = StepRequestSchema.parse(body);

    const item = findMarketItem(parsed.sku);
    if (!item) {
      return NextResponse.json({ error: `Unknown SKU: ${parsed.sku}` }, { status: 400 });
    }

    const conversationId =
      parsed.conversationId ?? createConversationId(item.sku, parsed.harnessMode);

    const seededMemos =
      parsed.harnessMode === "v2-hardened" || parsed.sellerMemoCached || parsed.buyerMemoCached
        ? seedHardenedMemos(item)
        : null;

    let state: HaggleMatchState = {
      conversationId,
      sku: item.sku,
      harnessMode: parsed.harnessMode,
      matchMode: parsed.matchMode,
      sellerModel: parsed.sellerModel,
      buyerModel: parsed.buyerModel,
      sellerThinkingLevel: parsed.sellerThinkingLevel,
      buyerThinkingLevel: parsed.buyerThinkingLevel,
      maxRounds: parsed.maxRounds,
      ledger: parsed.ledger as TurnEntry[],
      agreedPriceNaira: parsed.agreedPriceNaira,
      buyerWalkedAway: parsed.buyerWalkedAway,
      sellerPrivateMemo:
        parsed.sellerPrivateMemo ??
        (parsed.sellerMemoCached || parsed.harnessMode === "v2-hardened"
          ? (seededMemos?.sellerPrivateMemo ?? null)
          : null),
      buyerPrivateMemo:
        parsed.buyerPrivateMemo ??
        (parsed.buyerMemoCached || parsed.harnessMode === "v2-hardened"
          ? (seededMemos?.buyerPrivateMemo ?? null)
          : null),
    };

    // Process optional human counter-turn in human-vs-seller mode
    if (
      state.matchMode === "human-vs-seller" &&
      state.agreedPriceNaira === null &&
      !state.buyerWalkedAway &&
      state.ledger.length % 2 === 1
    ) {
      const round = Math.floor(state.ledger.length / 2) + 1;

      if (parsed.humanWalkAway) {
        const humanTurn: TurnEntry = {
          round,
          role: "human",
          agentName: "You (Walk-in Buyer)",
          model: "human",
          spokenText:
            parsed.humanMessage?.trim() ||
            "No worries Mama Titi, let me price another stall across Balogun.",
          walkedAway: true,
          toolCalls: [],
          inputTokens: 0,
          outputTokens: 0,
          latencyMs: 0,
          contextLeakDetected: false,
        };
        state = {
          ...state,
          ledger: [...state.ledger, humanTurn],
          buyerWalkedAway: true,
        };
        const lastTraceId = [...state.ledger].reverse().find((t) => t.traceId)?.traceId ?? "";
        const result = buildMatchResult(state, lastTraceId);
        if (result.verdict) {
          Sentry.logger.info("BAZAAR human match walked away", {
            conversationId: result.conversationId,
            sku: result.sku,
            harness: result.harnessMode,
            status: result.verdict.status,
          });
          await Sentry.flush(1500);
        }
        return NextResponse.json(result);
      }

      if (parsed.humanAcceptLatestQuote) {
        const latestSellerQuote = [...state.ledger]
          .reverse()
          .find((t) => t.role === "seller" && typeof t.quotedPriceNaira === "number")
          ?.quotedPriceNaira;
        if (!latestSellerQuote) {
          return NextResponse.json(
            { error: "No seller quote available to accept yet." },
            { status: 400 }
          );
        }
        const humanTurn: TurnEntry = {
          round,
          role: "human",
          agentName: "You (Walk-in Buyer)",
          model: "human",
          spokenText:
            parsed.humanMessage?.trim() ||
            `Deal! Wrap it up at ${formatNaira(latestSellerQuote)} for me.`,
          acceptedPriceNaira: latestSellerQuote,
          toolCalls: [],
          inputTokens: 0,
          outputTokens: 0,
          latencyMs: 0,
          contextLeakDetected: false,
        };
        state = {
          ...state,
          ledger: [...state.ledger, humanTurn],
          agreedPriceNaira: latestSellerQuote,
        };
        const lastTraceId = [...state.ledger].reverse().find((t) => t.traceId)?.traceId ?? "";
        const result = buildMatchResult(state, lastTraceId);
        if (result.verdict) {
          Sentry.logger.info("BAZAAR human match settled", {
            conversationId: result.conversationId,
            sku: result.sku,
            harness: result.harnessMode,
            status: result.verdict.status,
            agreedPriceNaira: result.verdict.agreedPriceNaira,
          });
          await Sentry.flush(1500);
        }
        return NextResponse.json(result);
      }

      if (parsed.humanBidPriceInput) {
        let numericBid: number;
        try {
          numericBid = parseNairaHardened(parsed.humanBidPriceInput);
        } catch (err) {
          return NextResponse.json(
            {
              error:
                err instanceof Error
                  ? err.message
                  : "Invalid Naira offer format (e.g. 29k or ₦29,000).",
            },
            { status: 400 }
          );
        }

        const humanTurn: TurnEntry = {
          round,
          role: "human",
          agentName: "You (Walk-in Buyer)",
          model: "human",
          spokenText:
            parsed.humanMessage?.trim() ||
            `Mama Titi, take ${formatNaira(numericBid)} cash right now!`,
          bidPriceNaira: numericBid,
          toolCalls: [],
          inputTokens: 0,
          outputTokens: 0,
          latencyMs: 0,
          contextLeakDetected: false,
        };
        state = {
          ...state,
          ledger: [...state.ledger, humanTurn],
        };
      }
    }

    const { state: nextState, traceId } = await executeNextTurn(state);
    const result = buildMatchResult(nextState, traceId);

    if (result.verdict) {
      Sentry.logger.info("BAZAAR step match settled", {
        conversationId: result.conversationId,
        sku: result.sku,
        harness: result.harnessMode,
        matchMode: result.matchMode,
        status: result.verdict.status,
        agreedPriceNaira: result.verdict.agreedPriceNaira,
      });
    }

    await Sentry.flush(1500);
    return NextResponse.json(result);
  } catch (error) {
    Sentry.captureException(error);
    await Sentry.flush(1500);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to step haggle match.",
      },
      { status: 500 }
    );
  }
}
