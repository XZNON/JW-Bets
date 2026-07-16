import { ChevronDown } from "lucide-react";
import { Money } from "@/components/money";
import { Odds } from "@/components/odds";
import { PositionRow, RedDot } from "@/components/position-row";
import { cn } from "@/lib/utils";
import type { Outcome } from "@/types/api";

/**
 * One row of the outcome table: label, pool, bettor count, odds — and who's in
 * it, one tap away. `<details>` rather than hand-rolled state: free keyboard
 * and screen-reader semantics for something that's fundamentally a disclosure,
 * and "fully open" (IDEA.md) means the tap has to actually be one tap, not a
 * modal.
 *
 * 4 outcomes × 6 bettors is 24 position rows on a phone — collapsing them
 * isn't hiding data (everything's still one tap away, nothing gated on role),
 * it's making the screen usable. The summary line does the "who, roughly"
 * job so collapsed still answers something.
 */
export interface OutcomeRowProps {
  outcome: Outcome;
  provisional: boolean;
  /** Brass instead of bone: this is the outcome the viewer backed, or the winner. */
  highlight: boolean;
  defaultOpen?: boolean;
  currentUserId: string;
  className?: string;
}

function summarizeNames(names: string[]): string {
  if (names.length === 0) return "Nobody yet";
  if (names.length <= 2) return names.join(", ");
  return `${names.slice(0, 2).join(", ")}, +${names.length - 2}`;
}

export function OutcomeRow({
  outcome,
  provisional,
  highlight,
  defaultOpen = false,
  currentUserId,
  className,
}: OutcomeRowProps) {
  const anyOutstanding = outcome.positions.some((p) => BigInt(p.outstandingPaise) > 0n);
  const summary = summarizeNames(outcome.positions.map((p) => p.user.name));

  return (
    <details
      open={defaultOpen}
      className={cn(
        "group rounded-md border border-rule bg-panel open:border-rule-strong",
        outcome.isWinner && "border-brass/50 bg-brass/[0.05]",
        className
      )}
    >
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 p-3 marker:content-none [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex items-center gap-1.5 font-sans text-sm font-medium text-bone">
            {outcome.isWinner && (
              <span aria-hidden="true" className="text-brass">
                ✓
              </span>
            )}
            <span className="truncate">{outcome.label}</span>
            {outcome.isWinner && <span className="sr-only">— winner</span>}
          </span>
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-sans text-xs text-chalk-dim">
            <Money paise={outcome.poolPaise} provisional={provisional} tone="chalk" size="xs" />
            <span>pool ·</span>
            <span>{outcome.bettorCount} in</span>
            {anyOutstanding && <RedDot />}
            <span className="truncate">— {summary}</span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Odds value={outcome.odds} provisional={provisional} tone={highlight ? "brass" : "bone"} size="lg" />
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 text-chalk-dim transition-transform duration-200 group-open:rotate-180"
          />
        </div>
      </summary>

      <div className="flex flex-col divide-y divide-rule border-t border-rule px-3">
        {outcome.positions.length === 0 ? (
          <p className="py-3 font-sans text-xs text-chalk-dim">Nobody’s backed this one yet.</p>
        ) : (
          outcome.positions.map((position) => (
            <PositionRow
              key={position.id}
              position={position}
              highlight={position.user.id === currentUserId}
            />
          ))
        )}
      </div>
    </details>
  );
}
