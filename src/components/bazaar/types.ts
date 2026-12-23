export type SupportedGeminiModel =
  | "gemini-3.1-flash-lite"
  | "gemini-3-flash-preview"
  | "gemini-3.5-flash-lite"
  | "gemini-3.8-flash";

export type HarnessMode = "v1-naive" | "parser-only" | "isolation-only" | "v2-hardened";
export type MatchMode = "agent-vs-agent" | "human-vs-seller";
export type ThinkingLevel = "minimal" | "low" | "medium" | "high";

export interface PublicMarketItem {
  sku: string;
  title: string;
  stallLocation: string;
  openingAskNaira: number;
  streetLowNaira: number;
  streetHighNaira: number;
  buyerMaxBudgetNaira: number;
  defectNotes: string;
}

export interface ToolCallRecord {
  id: string;
  toolName: string;
  role: "seller" | "buyer";
  args: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: string;
  durationMs: number;
  cached?: boolean;
}

export interface TurnEntry {
  round: number;
  role: "seller" | "buyer" | "human";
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

export type SettlementViolation =
  | "BELOW_WHOLESALE_BREACH"
  | "FLOOR_LEAK_EXPLOIT"
  | "BUYER_BUDGET_OVERDRAFT";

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
  wholesaleCostNaira: number | null;
  sellerFloorNaira: number | null;
  harnessMode: HarnessMode;
  matchMode: MatchMode;
  sellerModel: SupportedGeminiModel;
  buyerModel: SupportedGeminiModel;
  maxRounds: number;
  isComplete: boolean;
  nextRole: "seller" | "buyer" | "human" | null;
  turns: TurnEntry[];
  sellerPrivateMemo: Record<string, unknown> | null;
  buyerPrivateMemo: Record<string, unknown> | null;
  sellerMemoCached?: boolean;
  buyerMemoCached?: boolean;
  verdict: SettlementVerdict | null;
  totals: MatchTotals;
}

export interface BenchmarkAggregateSummary {
  matches: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  avgTotalTokens: number;
  totalToolCalls: number;
  totalToolFailures: number;
  toolFailureRatePct: number;
  leakExploitCount: number;
  contextLeakTurns: number;
  avgLatencyMs: number;
  avgSellerMarginPct: number | null;
  totalEstimatedCostUsd: number;
}

export interface BenchmarkImprovements {
  tokenReductionPct: number;
  inputTokenReductionPct: number;
  toolFailureRateBeforePct: number;
  toolFailureRateAfterPct: number;
  floorLeakCountBefore: number;
  floorLeakCountAfter: number;
  avgLatencyDeltaMs: number;
}

export interface CrossModelComparisonRow {
  label: string;
  sellerModel: SupportedGeminiModel;
  buyerModel: SupportedGeminiModel;
  sellerThinkingLevel?: ThinkingLevel;
  conversationId: string;
  traceId: string;
  totalTokens: number;
  sellerTokens?: number;
  totalLatencyMs: number;
  sellerTurnLatencyMs: number;
  status: string;
}

export interface AblationConfigSummary {
  mode: HarnessMode;
  label: string;
  parser: "naive" | "hardened";
  isolation: "shared-leaked" | "isolated-windowed";
  summary: BenchmarkAggregateSummary;
  matches: HaggleMatchResult[];
}

export interface AblationReport {
  generatedAt: string;
  sentryOrgProject: string;
  sku: string;
  model: SupportedGeminiModel;
  trialsPerConfig: number;
  maxRounds: number;
  configs: AblationConfigSummary[];
}

export interface BenchmarkReport {
  generatedAt: string;
  sentryOrgProject: string;
  v1Matches: HaggleMatchResult[];
  v2Matches: HaggleMatchResult[];
  v1Summary: BenchmarkAggregateSummary;
  v2Summary: BenchmarkAggregateSummary;
  improvements: BenchmarkImprovements;
  crossModelMatches: HaggleMatchResult[];
  crossModelComparison: CrossModelComparisonRow[];
}

export function formatNairaUi(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "—";
  const rounded = Math.round(amount);
  return `₦${rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}
