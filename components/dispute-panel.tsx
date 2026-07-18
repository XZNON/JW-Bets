import { formatAbsoluteIST } from "@/lib/ist";
import { cn } from "@/lib/utils";
import type { Dispute } from "@/types/api";
import { Money } from "./money";

/**
 * The unmissable frozen treatment for a disputed bet. Replaces the bet page's old
 * local `DisputesSection`, and is the same panel the app uses wherever a freeze has
 * to be impossible to walk past.
 *
 * The design rule (docs/DESIGN.md): sindoor is disputed/frozen. This deliberately
 * overrides the usual "provisional ⇒ chalk" of `<Money>` — frozen money is not
 * merely soft, it's *held*, so the pool renders sindoor AND dashed. Frozen money
 * looks frozen.
 *
 * The open dispute gets the loud treatment; any already-resolved disputes render as
 * quieter history rows with the admin's `resolutionNote` — the paper trail of how a
 * freeze was settled, which is the whole point of keeping them.
 */

export interface DisputePanelProps {
  disputes: Dispute[];
  /** The frozen pool — rendered sindoor + dashed. */
  poolPaise: string;
  /** The resolved winner, or `null` for a bet voided before a winner was called. */
  winningOutcomeLabel: string | null;
  /** The action slot: "Rule on it →" for an admin, a barred line for the creator. */
  cta?: React.ReactNode;
  className?: string;
}

/** One plain sentence: what a ruling does, given what the dispute was raised against. */
function whatHappensNext(dispute: Dispute, winner: string): string {
  if (dispute.raisedAgainst === "RESOLVED") {
    return `A room admin rules on it. Uphold it and the whole pool is refunded; reject it and ${winner} stands.`;
  }
  return `A room admin rules on it. Uphold it and ${winner} stands; reject it and the whole pool is refunded.`;
}

export function DisputePanel({ disputes, poolPaise, winningOutcomeLabel, cta, className }: DisputePanelProps) {
  if (disputes.length === 0) return null;

  const open = disputes.find((d) => d.status === "OPEN");
  const resolved = disputes.filter((d) => d.status !== "OPEN");
  const winner = winningOutcomeLabel ?? "the called result";

  return (
    <section
      className={cn(
        "flex flex-col gap-4 rounded-md border border-sindoor/45 bg-sindoor/[0.07] p-4",
        className,
      )}
    >
      {open ? (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="font-display text-xl font-bold leading-none tracking-wide text-sindoor">
                Frozen
              </h2>
              <span className="font-sans text-xs text-chalk-dim">Nobody gets paid until this is ruled on.</span>
            </div>
            <div className="flex flex-col items-end gap-0.5">
              <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
                Frozen pool
              </span>
              {/* Frozen, not provisional: sindoor tone kept, dashed + dusty applied by
                  hand — the provisional variant would force chalk and lose the red. */}
              <Money
                paise={poolPaise}
                tone="sindoor"
                size="lg"
                className="rule-dashed chalk-dust font-normal"
              />
            </div>
          </div>

          <blockquote className="flex flex-col gap-1.5 border-l-2 border-sindoor/50 pl-3.5">
            <p className="font-sans text-sm leading-relaxed text-bone">{open.reason}</p>
            <footer className="font-sans text-xs text-chalk-dim">
              Raised by {open.raisedBy.name} · {formatAbsoluteIST(Date.parse(open.createdAt))}
            </footer>
          </blockquote>

          <p className="font-sans text-xs leading-relaxed text-chalk">{whatHappensNext(open, winner)}</p>

          {cta && <div className="flex flex-wrap gap-2">{cta}</div>}
        </>
      ) : (
        <h2 className="font-display text-lg font-semibold tracking-wide text-chalk">Dispute history</h2>
      )}

      {resolved.length > 0 && (
        <div className={cn("flex flex-col gap-3", open && "border-t border-sindoor/20 pt-3")}>
          {resolved.map((d) => (
            <ResolvedRow key={d.id} dispute={d} />
          ))}
        </div>
      )}
    </section>
  );
}

/** A settled dispute, quieter: the verdict, the reason, and the admin's note. */
function ResolvedRow({ dispute }: { dispute: Dispute }) {
  const upheld = dispute.status === "UPHELD";
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "rounded-sm border px-1.5 py-0.5 font-sans text-[10px] font-medium uppercase tracking-[0.09em]",
            upheld ? "border-sindoor/50 text-sindoor" : "border-moss/50 text-moss",
          )}
        >
          {upheld ? "Upheld" : "Rejected"}
        </span>
        <span className="font-sans text-xs text-chalk-dim">
          Raised by {dispute.raisedBy.name}
          {dispute.resolvedBy && <> · settled by {dispute.resolvedBy.name}</>}
        </span>
      </div>
      <p className="font-sans text-sm text-chalk">{dispute.reason}</p>
      {dispute.resolutionNote && (
        <p className="border-l-2 border-rule-strong pl-3 font-sans text-xs leading-relaxed text-chalk-dim">
          {dispute.resolutionNote}
        </p>
      )}
    </div>
  );
}
