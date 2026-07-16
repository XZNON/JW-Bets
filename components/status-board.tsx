import type { BetStatus } from "@/components/status-badge";
import { BET_STATUS_COPY } from "@/components/status-badge";
import { cn } from "@/lib/utils";

/**
 * The one-line strip under a bet's title: what this status means, and — via
 * `secondary`, which the caller computes from the viewer's own position — what
 * it means for *you* right now. Discharges "a CLOSED bet must not look like an
 * OPEN one" in the first 100px, per F3's brief.
 *
 * Tinted per status rather than uniform chalk: CLOSED is ember (routine, but
 * someone needs to act), DISPUTED is sindoor (frozen), SETTLED is moss (done,
 * paid), VOID is struck through with the reason instead of the generic
 * copy — "everyone gets their money back" isn't the point once there's a real
 * reason on file.
 */
export interface StatusBoardProps {
  status: BetStatus;
  /** Only read for VOID — replaces the generic meaning with the real reason. */
  voidReason?: string | null;
  /** "You still owe Dave ₹2,000." / "You're not in this one." Computed by the caller. */
  secondary?: React.ReactNode;
  className?: string;
}

const tint: Record<BetStatus, string> = {
  DRAFT: "border-rule-strong bg-panel-high/50",
  OPEN: "border-bone/25 bg-panel/50",
  CLOSED: "border-ember/40 bg-ember/[0.07]",
  LOCKED: "border-brass/35 bg-brass/[0.06]",
  RESOLVED: "border-brass/25 bg-panel/50",
  DISPUTED: "border-sindoor/40 bg-sindoor/[0.07]",
  SETTLED: "border-moss/35 bg-moss/[0.06]",
  VOID: "border-rule-strong bg-panel/50",
};

const textTint: Record<BetStatus, string> = {
  DRAFT: "text-chalk",
  OPEN: "text-bone",
  CLOSED: "text-ember",
  LOCKED: "text-brass",
  RESOLVED: "text-bone",
  DISPUTED: "text-sindoor",
  SETTLED: "text-moss",
  VOID: "text-chalk-dim",
};

export function StatusBoard({ status, voidReason, secondary, className }: StatusBoardProps) {
  const isVoid = status === "VOID";
  const headline = isVoid && voidReason ? voidReason : BET_STATUS_COPY[status].meaning;

  return (
    <div className={cn("rounded-md border px-3 py-2.5", tint[status], className)}>
      <p
        className={cn(
          "font-sans text-sm leading-snug",
          textTint[status],
          isVoid && "line-through decoration-1 decoration-chalk-dim/70"
        )}
      >
        {headline}
      </p>
      {secondary && <p className="mt-1 font-sans text-xs text-chalk-dim">{secondary}</p>}
    </div>
  );
}
