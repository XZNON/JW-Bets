/**
 * Money. Pure — no DB, no framework, no clock.
 *
 * The rule this module exists to enforce: **money is BigInt paise, never float,
 * never rupees**. A rupee value that touches JS `number` is a bug, always — 0.1 + 0.2
 * is not 0.3, and this app records what people actually owe each other.
 *
 * So the boundary is: strings come in from humans, BigInt paise live in the system,
 * strings go out to humans. There is deliberately no `number` anywhere in this file
 * and no helper that takes one — such a helper is exactly how a float gets in.
 *
 * Rupee display is INDIAN grouped (₹1,20,000 — not ₹120,000). Grouping is done by
 * string surgery rather than Intl, so it can't drift with the host's ICU data.
 */

/** Paise in one rupee. The only magic number here. */
export const PAISE_PER_RUPEE = 100n;

/** Thrown when human input isn't a rupee amount we're willing to guess at. */
export class MoneyParseError extends Error {
  constructor(input: string, reason: string) {
    super(`Invalid rupee amount ${JSON.stringify(input)}: ${reason}`);
    this.name = "MoneyParseError";
  }
}

export interface FormatPaiseOptions {
  /** Prefix with ₹. Default true. */
  symbol?: boolean;
  /** Indian digit grouping. Default true. */
  grouping?: boolean;
  /**
   * "auto"   — show paise only when non-zero (₹500, ₹500.50). Default.
   * "always" — always two decimals (₹500.00). Use where a column must line up.
   */
  decimals?: "auto" | "always";
}

/**
 * Group an integer digit-string the Indian way: last three digits, then twos.
 * "12345678" -> "1,23,45,678"
 */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;

  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);

  const groups: string[] = [];
  let i = rest.length;
  while (i > 2) {
    groups.unshift(rest.slice(i - 2, i));
    i -= 2;
  }
  if (i > 0) groups.unshift(rest.slice(0, i));

  return `${groups.join(",")},${last3}`;
}

/**
 * Format BigInt paise as a rupee string.
 *
 *   formatPaise(100n)        -> "₹1"
 *   formatPaise(12345678900n) -> "₹12,34,56,789"
 *   formatPaise(-500050n)    -> "-₹5,000.50"
 *
 * Negatives sign the whole amount ("-₹5,000"), not the digits ("₹-5,000") — P&L on
 * the leaderboard reads better that way.
 */
export function formatPaise(paise: bigint, options: FormatPaiseOptions = {}): string {
  const { symbol = true, grouping = true, decimals = "auto" } = options;

  const negative = paise < 0n;
  const abs = negative ? -paise : paise;

  const rupees = abs / PAISE_PER_RUPEE;
  const remainder = abs % PAISE_PER_RUPEE;

  const rupeeDigits = rupees.toString();
  const whole = grouping ? groupIndian(rupeeDigits) : rupeeDigits;

  const showDecimals = decimals === "always" || remainder !== 0n;
  const fraction = showDecimals ? `.${remainder.toString().padStart(2, "0")}` : "";

  return `${negative ? "-" : ""}${symbol ? "₹" : ""}${whole}${fraction}`;
}

/**
 * Parse a human-typed rupee amount into BigInt paise.
 *
 *   "1,20,000.50" -> 12000050n
 *   "₹500"        -> 50000n
 *   "-5000"       -> -500000n
 *
 * Rejects anything it would have to guess at — more than two decimal places, junk
 * characters, exponent notation, an empty string. Rounding someone's money silently
 * is worse than making them retype it.
 *
 * @throws {MoneyParseError}
 */
export function parseRupeesToPaise(input: string): bigint {
  if (typeof input !== "string") {
    throw new MoneyParseError(String(input), "expected a string");
  }

  // Strip the things people actually type: ₹, spaces, grouping commas.
  // \s already covers the non-breaking space phone keyboards like to insert.
  const cleaned = input
    .trim()
    .replace(/^([-+]?)\s*₹\s*/, "$1")
    .replace(/[\s ,]/g, "");

  if (cleaned === "" || cleaned === "-" || cleaned === "+") {
    throw new MoneyParseError(input, "empty");
  }

  // Deliberately strict: optional sign, digits, optional 1-2 decimals. No exponents,
  // no bare ".5", no trailing dot.
  const match = /^([-+]?)(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) {
    if (/^[-+]?\d*\.\d{3,}$/.test(cleaned)) {
      throw new MoneyParseError(input, "more than 2 decimal places — paise is the smallest unit");
    }
    throw new MoneyParseError(input, "not a rupee amount");
  }

  const [, sign, whole, frac = ""] = match;

  // "5" means 50 paise, not 5 — pad right, never left.
  const paise = BigInt(whole) * PAISE_PER_RUPEE + BigInt(frac.padEnd(2, "0"));

  return sign === "-" ? -paise : paise;
}

/**
 * Non-throwing {@link parseRupeesToPaise}, for live validation as someone types an
 * amount into a field. Returns null instead of throwing.
 */
export function tryParseRupeesToPaise(input: string): bigint | null {
  try {
    return parseRupeesToPaise(input);
  } catch {
    return null;
  }
}
