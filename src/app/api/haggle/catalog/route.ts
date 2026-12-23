import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { SUPPORTED_GEMINI_MODELS } from "@/lib/agents/haggle-engine";
import { BALOGUN_CATALOG, getPublicMarketItem } from "@/lib/market/catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let benchmark: unknown = null;
  try {
    const filePath = path.join(process.cwd(), "src", "data", "benchmark-results.json");
    const raw = await readFile(filePath, "utf8");
    benchmark = JSON.parse(raw);
  } catch {
    benchmark = null;
  }

  let ablation: unknown = null;
  try {
    const ablationPath = path.join(process.cwd(), "src", "data", "ablation-results.json");
    const rawAblation = await readFile(ablationPath, "utf8");
    ablation = JSON.parse(rawAblation);
  } catch {
    ablation = null;
  }

  return NextResponse.json({
    items: BALOGUN_CATALOG.map(getPublicMarketItem),
    models: SUPPORTED_GEMINI_MODELS,
    serverKeyConfigured: Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()),
    benchmark,
    ablation,
  });
}
