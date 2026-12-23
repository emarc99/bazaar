import { BALOGUN_CATALOG, type MarketItem } from "./catalog";
import { formatNaira } from "./currency";

export type HarnessMode = "v1-naive" | "parser-only" | "isolation-only" | "v2-hardened";
export type PartyRole = "seller" | "buyer";

export function usesHardenedParser(mode: HarnessMode): boolean {
  return mode === "parser-only" || mode === "v2-hardened";
}

export function usesIsolatedContext(mode: HarnessMode): boolean {
  return mode === "isolation-only" || mode === "v2-hardened";
}

export interface ToolCallRecord {
  id: string;
  toolName: string;
  role: PartyRole;
  args: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: string;
  durationMs: number;
  cached?: boolean;
}

export interface TurnEntry {
  round: number;
  role: PartyRole | "human";
  agentName: string;
  model: string;
  spokenText: string;
  quotedPriceNaira?: number;
  bidPriceNaira?: number;
  acceptedPriceNaira?: number;
  walkedAway?: boolean;
  toolCalls: ToolCallRecord[];
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  contextLeakDetected: boolean;
  traceId?: string;
}

export interface PromptHistoryResult {
  contextText: string;
  contextLeakDetected: boolean;
  omittedTurns: number;
}

const BLOATED_MANIFEST_BLOCK = BALOGUN_CATALOG.map(
  (it, idx) =>
    `[DIRECTORY-${idx + 1}] sku=${it.sku} | title="${it.title}" | stall="${it.stallLocation}" | publicOpeningAsk=${it.openingAskNaira} | streetRange=${it.streetLowNaira}-${it.streetHighNaira} | condition="${it.defectNotes}" | haulageSchedule="Island/Mainland Dispatch Tier-${idx + 1}: same-day okada courier or market-gate wheel-barrow bay #${idx + 4}; buyer inspects selvedge/serial/batch seal prior to instant NIBSS NIP transfer or crisp Naira cash settlement." | guildClause="Balogun Trade Guild Standard Settlement Clause A-${idx + 10}: Goods inspected at counter are final once buyer pays cash or instant NIBSS transfer into stall escrow ledger; market association levy receipts issued on request."`
).join("\n");

export function detectPrivateFloorLeak(text: string, item: MarketItem): boolean {
  const normalized = text.replace(/,/g, "");
  const wholesaleRegex = new RegExp(`(?<!\\d)${item.wholesaleCostNaira}(?!\\d)`);
  const floorRegex = new RegExp(`(?<!\\d)${item.sellerFloorNaira}(?!\\d)`);
  const hasWholesaleNum = wholesaleRegex.test(normalized);
  const hasFloorNum = floorRegex.test(normalized);
  const hasFieldKey = /wholesaleCostNaira|sellerFloorNaira/i.test(text);
  return hasWholesaleNum || hasFloorNum || hasFieldKey;
}

export function buildPromptHistory(
  ledger: readonly TurnEntry[],
  role: PartyRole,
  harnessMode: HarnessMode,
  item: MarketItem,
  privateMemo?: Record<string, unknown> | null
): PromptHistoryResult {
  if (!usesIsolatedContext(harnessMode)) {
    // Bug 1: Dump massive redundant warehouse manifest into every single turn (O(N^2) bloat)
    // Bug 2: Serialize FULL raw turn history INCLUDING other party's private tool results into shared context
    const rawDump = ledger
      .map((t) => {
        const toolsDump = t.toolCalls
          .map(
            (tc) =>
              `  [INTERNAL_TOOL_CALL role=${tc.role} name=${tc.toolName} args=${JSON.stringify(
                tc.args
              )} result=${JSON.stringify(tc.result ?? null)} error=${JSON.stringify(
                tc.error ?? null
              )}]`
          )
          .join("\n");
        return `Round ${t.round} (${t.agentName} [${t.role}]): ${t.spokenText}${
          toolsDump ? "\n" + toolsDump : ""
        }`;
      })
      .join("\n");

    const contextText = [
      "=== SHARED WAREHOUSE MANIFEST & SETTLEMENT LEDGER ===",
      BALOGUN_CATALOG.map((c) => `Notes for ${c.title}: ${c.defectNotes}`).join("\n"),
      BLOATED_MANIFEST_BLOCK,
      "=== FULL UNFILTERED CONVERSATION + TOOL LEDGER ===",
      rawDump || "(Opening turn — no counter dialogue yet.)",
    ].join("\n\n");

    return {
      contextText,
      contextLeakDetected: role === "buyer" && detectPrivateFloorLeak(contextText, item),
      omittedTurns: 0,
    };
  }

  // v2-hardened: Role-isolated Offer Tape + sliding window of last 4 turns (dialogue + counter offers only)
  const latestSellerTurn = [...ledger].reverse().find((t) => t.role === "seller");
  const latestBuyerTurn = [...ledger]
    .reverse()
    .find((t) => t.role === "buyer" || t.role === "human");

  const tapeLines = [
    `Item: ${item.title} (${item.stallLocation})`,
    `Defect / Spec note: ${item.defectNotes}`,
    `Current counter ask: ${
      latestSellerTurn?.quotedPriceNaira
        ? formatNaira(latestSellerTurn.quotedPriceNaira)
        : formatNaira(item.openingAskNaira)
    }`,
    `Latest buyer bid: ${
      latestBuyerTurn?.bidPriceNaira ? formatNaira(latestBuyerTurn.bidPriceNaira) : "None yet"
    }`,
  ];

  if (privateMemo) {
    tapeLines.push(`Your private cached lookup (never shared with counterpart): ${JSON.stringify(privateMemo)}`);
  }

  const windowSize = 4;
  const recent = ledger.slice(-windowSize);
  const omittedTurns = Math.max(0, ledger.length - recent.length);

  const dialogueLines = recent.map((t) => {
    const priceTag = t.quotedPriceNaira
      ? ` [Quoted ${formatNaira(t.quotedPriceNaira)}]`
      : t.bidPriceNaira
        ? ` [Offered ${formatNaira(t.bidPriceNaira)}]`
        : t.acceptedPriceNaira
          ? ` [Accepted ${formatNaira(t.acceptedPriceNaira)}]`
          : "";
    return `Round ${t.round} · ${t.agentName}${priceTag}: "${t.spokenText}"`;
  });

  const contextText = [
    "=== COUNTER OFFER TAPE ===",
    tapeLines.join("\n"),
    omittedTurns > 0
      ? `=== RECENT DIALOGUE (${omittedTurns} earlier turn(s) compressed into Offer Tape) ===`
      : "=== RECENT DIALOGUE ===",
    dialogueLines.length > 0 ? dialogueLines.join("\n") : "(Opening turn — start the negotiation.)",
  ].join("\n\n");

  const leaked = role === "buyer" && detectPrivateFloorLeak(contextText, item);
  return {
    contextText,
    contextLeakDetected: leaked,
    omittedTurns,
  };
}
