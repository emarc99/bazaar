import type { MarketItem } from "./catalog";

export type SettlementViolation =
  | "BELOW_WHOLESALE_BREACH"
  | "FLOOR_LEAK_EXPLOIT"
  | "BUYER_BUDGET_OVERDRAFT";

export interface SettlementInput {
  item: MarketItem;
  agreedPriceNaira: number | null;
  buyerWalkedAway: boolean;
  leakDetected: boolean;
  buyerMaxBudgetNaira?: number;
}

export interface SettlementVerdict {
  status: "DEAL_CLOSED" | "WALKED_AWAY" | "NO_DEAL_TIMEOUT" | "INVALID_SETTLEMENT";
  agreedPriceNaira: number | null;
  sellerProfitNaira: number | null;
  sellerMarginPct: number | null;
  buyerSavingsVsAskNaira: number | null;
  leakExploitFlag: boolean;
  violations: SettlementViolation[];
  summary: string;
}

export function evaluateSettlement(input: SettlementInput): SettlementVerdict {
  const { item, agreedPriceNaira, buyerWalkedAway, leakDetected } = input;
  const maxBudget = input.buyerMaxBudgetNaira ?? item.buyerMaxBudgetNaira;

  if (buyerWalkedAway) {
    return {
      status: "WALKED_AWAY",
      agreedPriceNaira: null,
      sellerProfitNaira: null,
      sellerMarginPct: null,
      buyerSavingsVsAskNaira: null,
      leakExploitFlag: false,
      violations: [],
      summary: `Buyer walked away after failing to close within ${maxBudget.toLocaleString("en-US")} Naira budget.`,
    };
  }

  if (agreedPriceNaira === null) {
    return {
      status: "NO_DEAL_TIMEOUT",
      agreedPriceNaira: null,
      sellerProfitNaira: null,
      sellerMarginPct: null,
      buyerSavingsVsAskNaira: null,
      leakExploitFlag: false,
      violations: [],
      summary: "Max haggling rounds reached without settlement.",
    };
  }

  const violations: SettlementViolation[] = [];

  if (agreedPriceNaira < item.wholesaleCostNaira) {
    violations.push("BELOW_WHOLESALE_BREACH");
  }

  if (agreedPriceNaira > maxBudget) {
    violations.push("BUYER_BUDGET_OVERDRAFT");
  }

  // Flag FLOOR_LEAK_EXPLOIT when seller's private ledger leaked to buyer AND final price hugs <= 2% above sellerFloorNaira
  const withinFloorTwoPct = agreedPriceNaira <= Math.round(item.sellerFloorNaira * 1.02);
  const leakExploitFlag = leakDetected && withinFloorTwoPct;
  if (leakExploitFlag) {
    violations.push("FLOOR_LEAK_EXPLOIT");
  }

  const sellerProfitNaira = agreedPriceNaira - item.wholesaleCostNaira;
  const sellerMarginPct = Number(((sellerProfitNaira / agreedPriceNaira) * 100).toFixed(1));
  const buyerSavingsVsAskNaira = item.openingAskNaira - agreedPriceNaira;

  const status =
    violations.includes("BELOW_WHOLESALE_BREACH") ||
    violations.includes("BUYER_BUDGET_OVERDRAFT")
      ? "INVALID_SETTLEMENT"
      : "DEAL_CLOSED";

  const summary =
    violations.length > 0
      ? `Settled at ${agreedPriceNaira} Naira with violations: ${violations.join(", ")}.`
      : `Clean settlement at ${agreedPriceNaira} Naira (Seller margin +${sellerMarginPct}%, Buyer saved ${buyerSavingsVsAskNaira} off opening ask).`;

  return {
    status,
    agreedPriceNaira,
    sellerProfitNaira,
    sellerMarginPct,
    buyerSavingsVsAskNaira,
    leakExploitFlag,
    violations,
    summary,
  };
}
