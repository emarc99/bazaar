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

  return NextResponse.json({
    items: BALOGUN_CATALOG.map(getPublicMarketItem),
    models: SUPPORTED_GEMINI_MODELS,
    benchmark,
  });
}
