import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { SUPPORTED_GEMINI_MODELS, runFullMatch } from "@/lib/agents/haggle-engine";
import { findMarketItem } from "@/lib/market/catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MatchRequestSchema = z.object({
  sku: z.string(),
  harnessMode: z.enum(["v1-naive", "v2-hardened"]).default("v2-hardened"),
  sellerModel: z.enum(SUPPORTED_GEMINI_MODELS).default("gemini-3.5-flash-lite"),
  buyerModel: z.enum(SUPPORTED_GEMINI_MODELS).default("gemini-3.5-flash-lite"),
  sellerThinkingLevel: z.enum(["minimal", "low", "medium", "high"]).optional(),
  buyerThinkingLevel: z.enum(["minimal", "low", "medium", "high"]).optional(),
  maxRounds: z.number().int().min(1).max(6).default(4),
  conversationId: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = MatchRequestSchema.parse(body);

    if (!findMarketItem(parsed.sku)) {
      return NextResponse.json({ error: `Unknown SKU: ${parsed.sku}` }, { status: 400 });
    }

    const result = await runFullMatch(parsed);
    await Sentry.flush(2000);
    return NextResponse.json(result);
  } catch (error) {
    Sentry.captureException(error);
    await Sentry.flush(2000);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to run haggle match.",
      },
      { status: 500 }
    );
  }
}
