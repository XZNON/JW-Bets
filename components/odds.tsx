import { cn } from "@/lib/utils";
import { Figure, type FigureProps } from "./provisional";

/**
 * Decimal odds. Display-only, always.
 *
 * `value` is a string and this component does no arithmetic, by contract: API.md
 * ships odds as strings "so nobody is tempted to recompute a payout from them
 * client-side. The only honest payout figure is the one the server sends."
 *
 * The default tone is brass — because final odds are exactly what brass is for.
 * Which means the whole LOCK reveal is free: the same component goes chalk → brass
 * the moment `provisional` flips false. That transition is the payoff for the
 * entire reconciliation phase (IDEA.md), so it should look like one.
 */

export interface OddsProps extends Omit<FigureProps, "children"> {
  /** Decimal odds as sent, e.g. "2.35". `null` when no money is on this outcome. */
  value: string | null;
}

export function Odds({ value, provisional = false, tone = "brass", size, ...figure }: OddsProps) {
  // No money on this outcome yet — there is no ratio to show, and inventing one
  // (0? 1?) would be a lie about a number sitting next to someone's stake.
  if (value === null) {
    return (
      <Figure tone="chalk" size={size} approx={false} {...figure}>
        <span className="sr-only">no odds yet — nobody has backed this</span>
        <span aria-hidden="true" className="text-chalk-dim">
          —
        </span>
      </Figure>
    );
  }

  return (
    <Figure provisional={provisional} tone={tone} size={size} {...figure}>
      {value}
      {/* Decimal odds are a multiplier. Saying so costs one glyph and saves a
          drunk misreading of 2.35 as "₹2.35". */}
      <span aria-hidden="true" className={cn("ml-0.5 opacity-45")}>
        ×
      </span>
    </Figure>
  );
}
