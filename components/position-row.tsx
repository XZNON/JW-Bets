import { Money } from "@/components/money";
import { cn } from "@/lib/utils";
import type { Position } from "@/types/api";

/**
 * Non-zero `outstandingPaise` is what the app calls chasing without anyone
 * having to nag in the group chat (docs API.md / TASKS.md). Decorative on its
 * own — the label carrying the actual words ("still owed") is always nearby,
 * on the row or the outcome summary that discloses it.
 */
export function RedDot({ label = "still owed" }: { label?: string }) {
  return (
    <span
      aria-hidden="true"
      title={label}
      className="relative inline-flex size-1.5 shrink-0 rounded-full bg-sindoor"
    />
  );
}

/**
 * One bettor, on one outcome. Everything here is public (API.md's "fully
 * open") — name, amount, whether they still owe.
 *
 * `highlight` marks the viewer's own row within a disclosed outcome, so it
 * doesn't get lost among five other names.
 */
export interface PositionRowProps {
  position: Position;
  highlight?: boolean;
  className?: string;
}

export function PositionRow({ position, highlight = false, className }: PositionRowProps) {
  const outstanding = BigInt(position.outstandingPaise);

  return (
    <div className={cn("flex items-center justify-between gap-3 py-2", className)}>
      <span className="flex min-w-0 items-center gap-1.5">
        {outstanding > 0n && <RedDot label={`${position.user.name} still owes`} />}
        <span
          className={cn(
            "truncate font-sans text-sm",
            highlight ? "font-medium text-bone" : "text-chalk"
          )}
        >
          {position.user.name}
          {highlight && <span className="text-chalk-dim"> (you)</span>}
        </span>
      </span>
      <span className="flex shrink-0 items-baseline gap-2">
        {outstanding > 0n && (
          <span className="font-sans text-[10px] font-medium uppercase tracking-[0.08em] text-sindoor">
            Unpaid
          </span>
        )}
        <Money paise={position.totalPaise} size="sm" tone={highlight ? "brass" : "bone"} />
      </span>
    </div>
  );
}
