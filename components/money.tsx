import { formatPaise } from "@/lib/money";
import { Figure, type FigureProps } from "./provisional";

/**
 * Every rupee figure in the app. No exceptions — if you're about to write a `₹`
 * into JSX by hand, use this instead.
 *
 * It's a renderer over `lib/money.ts`, which already owns the hard parts (BigInt
 * paise, Indian digit grouping — ₹1,20,000, not ₹120,000). This adds the *visual*
 * half: whether the number is true yet. See `provisional.tsx`.
 */

/**
 * `bigint | string` and never `number` — that union is load-bearing, not fussiness.
 * PLAN.md's first invariant is "no float touches a rupee value, ever", and API.md
 * ships money as a decimal string of paise precisely so a careless `a + b` produces
 * a loud `"500000200000"` instead of a silently wrong total. Typing this prop as
 * `number` would reopen the hole at the last inch of the pipe — passing one is now
 * a compile error.
 */
type Paise = bigint | string;

function toPaise(value: Paise): bigint {
  if (typeof value === "bigint") return value;
  try {
    return BigInt(value);
  } catch {
    // Loud on purpose. A malformed money string is a contract violation, and this
    // codebase's rule is that guessing at someone's money is worse than stopping.
    throw new Error(
      `<Money> received ${JSON.stringify(value)}, which is not an integer-paise string. ` +
        `Per docs/API.md every money field is a digit string, e.g. "450000". Never Number().`
    );
  }
}

export interface MoneyProps extends Omit<FigureProps, "children"> {
  /** Integer paise. A string straight off the API is fine; a `number` won't compile. */
  paise: Paise;
  /** "auto" hides .00 (₹500); "always" pins two decimals so a column lines up. */
  decimals?: "auto" | "always";
  /** Prefix a `+` on positives. For P&L, where the sign is the story. */
  signed?: boolean;
  /** Drop the ₹ — for when a column header already says it. */
  symbol?: boolean;
}

export function Money({
  paise,
  decimals = "auto",
  signed = false,
  symbol = true,
  ...figure
}: MoneyProps) {
  const value = toPaise(paise);
  const formatted = formatPaise(value, { decimals, symbol });
  const sign = signed && value > 0n ? "+" : "";

  return <Figure {...figure}>{`${sign}${formatted}`}</Figure>;
}
