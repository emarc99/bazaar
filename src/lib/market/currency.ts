export class PriceParseError extends Error {
  public readonly rawInput: string;
  public readonly parser: "naive" | "hardened";

  constructor(rawInput: string | number, parser: "naive" | "hardened", reason: string) {
    super(`${parser} Naira parser rejected "${String(rawInput)}": ${reason}`);
    this.name = "PriceParseError";
    this.rawInput = String(rawInput);
    this.parser = parser;
  }
}

/**
 * Intentionally brittle v1-naive parser: only accepts bare positive finite digits
 * with zero commas, currency symbols, "naira", or Lagos k/m shorthands.
 */
export function parseNairaNaive(input: string | number): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) {
      throw new PriceParseError(input, "naive", "Expected a positive finite integer.");
    }
    return Math.round(input);
  }

  const trimmed = String(input ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    throw new PriceParseError(
      input,
      "naive",
      "Expected digits-only string without commas, currency symbols, or k/m shorthand."
    );
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0) {
    throw new PriceParseError(input, "naive", "Price must be greater than zero.");
  }
  return Math.round(value);
}

/**
 * Hardened v2 Naira parser: normalizes commas, ₦/NGN/naira labels, and "28.5k" / "0.22m" shorthand.
 * Explicitly rejects ambiguous ranges like "25k-30k".
 */
export function parseNairaHardened(input: string | number): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) {
      throw new PriceParseError(input, "hardened", "Expected positive finite number.");
    }
    return Math.round(input);
  }

  const raw = String(input ?? "").trim();
  if (!raw) {
    throw new PriceParseError(input, "hardened", "Empty price input.");
  }

  // Strip common Nigerian Naira prefixes/suffixes and thousands separators
  let cleaned = raw
    .replace(/₦/g, "")
    .replace(/\b(ngn|naira)\b/gi, "")
    .replace(/,/g, "")
    .trim();

  // Catch ambiguity like price ranges ("28k-30k" or "28000/30000")
  if (/[-\/]/.test(cleaned.replace(/^\+/, ""))) {
    throw new PriceParseError(input, "hardened", "Ambiguous range; provide a single exact offer.");
  }

  const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*([km])?$/i);
  if (!match) {
    throw new PriceParseError(input, "hardened", "Unrecognized Naira price format.");
  }

  const base = Number(match[1]);
  const suffix = (match[2] || "").toLowerCase();
  const multiplier = suffix === "m" ? 1_000_000 : suffix === "k" ? 1_000 : 1;
  const amount = Math.round(base * multiplier);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new PriceParseError(input, "hardened", "Parsed Naira value must be positive.");
  }

  return amount;
}

export function formatNaira(amount: number): string {
  const rounded = Math.round(amount);
  const formatted = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `₦${formatted}`;
}
