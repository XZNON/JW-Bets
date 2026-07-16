import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Every BetStatus in PLAN.md's state machine.
 *
 * The signature rule from `provisional.tsx` generalises from numbers to states, and
 * it means exactly the same thing in both places:
 *
 *   DASHED = the figures on this screen can still change
 *   SOLID  = they can't
 *
 * So LOCKED (odds computed from CONFIRMED money, stored, never recomputed), SETTLED
 * and VOID are solid; everything else is dashed. RESOLVED is dashed even though a
 * winner exists, because it's provisional until the dispute window shuts — the rule
 * already knew that, which is how you can tell it's the right rule.
 */

/**
 * Mirrors PLAN.md's `BetStatus` and the `status` field in docs/API.md. Declared here
 * rather than imported from `lib/generated` on purpose: this is a client component,
 * and the frontend track builds against the API contract, not the Prisma client.
 * If PLAN.md's enum changes, this changes with it.
 */
export type BetStatus =
  | "DRAFT"
  | "OPEN"
  | "CLOSED"
  | "LOCKED"
  | "RESOLVED"
  | "DISPUTED"
  | "SETTLED"
  | "VOID";

/**
 * The label and the one-line meaning for each state. Exported so F2–F6 render the
 * same words everywhere instead of each inventing a synonym — a status that reads
 * "Reconciling" on one screen and "Closed" on the next is two states to a user.
 *
 * Note `CLOSED` is labelled "Reconciling": the stored status is a system word, but
 * what a person needs to know is that someone's checking who actually paid.
 */
export const BET_STATUS_COPY: Record<BetStatus, { label: string; meaning: string }> = {
  DRAFT: { label: "Draft", meaning: "Not up on the board yet." },
  OPEN: { label: "Open", meaning: "Money's going in. Odds move with every bet." },
  CLOSED: {
    label: "Reconciling",
    meaning: "No new money. Waiting on the creator to check who actually paid.",
  },
  LOCKED: { label: "Locked", meaning: "Everyone's paid up. These odds are real." },
  RESOLVED: { label: "Resolved", meaning: "Winner's called. Still open to challenge." },
  DISPUTED: {
    label: "Disputed",
    meaning: "Someone's flagged it. Payouts are frozen until an admin rules.",
  },
  SETTLED: { label: "Settled", meaning: "Everyone's been paid. Done." },
  VOID: { label: "Called off", meaning: "Nobody wins. Everyone gets their money back." },
};

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-sans font-medium uppercase tracking-[0.08em] whitespace-nowrap",
  {
    variants: {
      status: {
        DRAFT: "border-dashed border-chalk/45 text-chalk",
        OPEN: "border-dashed border-bone/45 text-bone",
        // Ember, not red: someone needs to act, but this is the routine path, and a
        // status that cries wolf every single bet stops being read.
        CLOSED: "border-dashed border-ember/50 text-ember",
        LOCKED: "border-solid border-brass/60 bg-brass/10 text-brass",
        RESOLVED: "border-dashed border-brass/55 text-brass",
        DISPUTED: "border-dashed border-sindoor/60 bg-sindoor/10 text-sindoor",
        SETTLED: "border-solid border-moss/55 bg-moss/10 text-moss",
        VOID: "border-solid border-rule-strong text-chalk-dim line-through decoration-1",
      },
      size: {
        sm: "text-[10px]",
        md: "text-[11px]",
      },
    },
    defaultVariants: { size: "md" },
  }
);

export interface StatusBadgeProps
  extends Omit<React.ComponentPropsWithoutRef<"span">, "children">,
    VariantProps<typeof badgeVariants> {
  status: BetStatus;
}

export function StatusBadge({ status, size, className, ...props }: StatusBadgeProps) {
  const { label, meaning } = BET_STATUS_COPY[status];

  return (
    <span
      data-status={status}
      // The badge is a two-word summary; the meaning is what someone actually needs
      // at 1am. Cheap to attach, and F3 can surface it properly.
      title={meaning}
      className={cn(badgeVariants({ status, size }), className)}
      {...props}
    >
      {status === "OPEN" && <LiveDot />}
      {status === "DISPUTED" && <FrozenMark />}
      {label}
    </span>
  );
}

/** OPEN is the only state where money is actively moving. It's the only one that ticks. */
function LiveDot() {
  return (
    <span aria-hidden="true" className="relative flex size-1.5">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-bone opacity-60" />
      <span className="relative inline-flex size-1.5 rounded-full bg-bone" />
    </span>
  );
}

/** Frozen money should look frozen. */
function FrozenMark() {
  return (
    <span aria-hidden="true" className="text-[9px] leading-none">
      ✳
    </span>
  );
}
