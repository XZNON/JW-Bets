import { revealRowProps } from "@/components/lock-reveal";
import { Money } from "@/components/money";
import { Odds } from "@/components/odds";
import { cn } from "@/lib/utils";
import type { LockSummary as LockSummaryData } from "@/types/api";

/**
 * Shared between the lock dialog's PREVIEW (the client's own `buildLockPreview`)
 * and the post-commit RESULT (the server's returned `lockSummary`) — one shape,
 * two sources (F5's brief). The only difference between the two is what has and
 * hasn't happened yet:
 *
 *              preview (dialog)              result (post-commit)
 *   before     chalk, dashed                 chalk, dashed
 *   after      chalk, dashed — hasn't happened  bone, `.rule-solid`
 *   pool after  <Money lg, provisional>        <Money xl> — the screen's one hero
 *   motion     none                           `revealRowProps(i, true)`
 *
 * `.rule-solid` is `globals.css`'s "a final figure sitting directly under a
 * chalk one" case — its first use since F1 wrote the comment predicting it.
 */
export interface LockSummaryProps {
  summary: LockSummaryData;
  outcomes: { id: string; label: string }[];
  mode: "preview" | "result";
  /** Result mode only — drives the lock reveal sweep. */
  revealing?: boolean;
  className?: string;
}

export function LockSummaryView({ summary, outcomes, mode, revealing = false, className }: LockSummaryProps) {
  const isResult = mode === "result";

  if (summary.voided) {
    return <VoidedLockSummary summary={summary} isResult={isResult} className={className} />;
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {summary.voidedContributions.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-md border border-dashed border-sindoor/40 bg-sindoor/[0.05] p-3">
          <span className="font-sans text-[10px] font-medium uppercase tracking-[0.1em] text-sindoor">
            {isResult ? "Voided" : "About to void"} {summary.voidedContributions.length} unconfirmed transfer
            {summary.voidedContributions.length === 1 ? "" : "s"}
          </span>
          <div className="flex flex-col gap-1">
            {summary.voidedContributions.map((v, i) => (
              <div key={i} className="flex items-center justify-between gap-3 font-sans text-xs text-chalk-dim">
                <span className="min-w-0 truncate">
                  {v.user.name} — {v.outcome.label}
                </span>
                <Money paise={v.amountPaise} size="xs" tone="sindoor" symbol={false} />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col divide-y divide-rule rounded-md border border-rule bg-panel">
        {outcomes.map((outcome, i) => {
          const before = summary.oddsBefore.find((o) => o.outcomeId === outcome.id)?.odds ?? null;
          const after = summary.oddsAfter.find((o) => o.outcomeId === outcome.id)?.odds ?? null;
          return (
            <div
              key={outcome.id}
              className="flex items-center justify-between gap-3 p-3"
              {...(isResult ? revealRowProps(i, revealing) : {})}
            >
              <span className="min-w-0 truncate font-sans text-sm text-bone">{outcome.label}</span>
              <div className="flex shrink-0 items-center gap-2">
                <Odds value={before} provisional size="sm" />
                <span aria-hidden="true" className="text-chalk-dim">
                  →
                </span>
                {isResult ? (
                  <Odds value={after} tone="bone" size="sm" className="rule-solid" />
                ) : (
                  <Odds value={after} provisional size="sm" />
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-3 rounded-md border border-rule bg-panel p-4">
        <div className="flex flex-col gap-1">
          <span className="font-sans text-[10px] font-medium uppercase tracking-[0.1em] text-chalk-dim">Pool</span>
          <Money paise={summary.poolBeforePaise} provisional tone="chalk" size="sm" />
        </div>
        <span aria-hidden="true" className="text-chalk-dim">
          →
        </span>
        <div className="flex flex-col items-end gap-1">
          <span className="font-sans text-[10px] font-medium uppercase tracking-[0.1em] text-chalk-dim">
            {isResult ? "Final" : "After lock"}
          </span>
          {isResult ? (
            <Money paise={summary.poolAfterPaise} size="xl" tone="brass" />
          ) : (
            <Money paise={summary.poolAfterPaise} size="lg" provisional />
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The branch a naive build ships broken (F5's brief): locking can VOID the bet
 * instead of locking it. Only Sam confirmed, or nobody did — a pool that small
 * isn't a bet, and the pre-commit preview is the only place this is survivable:
 * after the fact, saying so is worthless.
 */
function VoidedLockSummary({
  summary,
  isResult,
  className,
}: {
  summary: LockSummaryData;
  isResult: boolean;
  className?: string;
}) {
  const reasonCopy =
    summary.voidReason === "SINGLE_BETTOR"
      ? "Only one bettor has money confirmed in this pool. A pool of one isn’t a bet."
      : "Nobody has confirmed a payment yet. There’s no money to lock.";

  return (
    <div className={cn("flex flex-col gap-3 rounded-md border border-sindoor/40 bg-sindoor/[0.06] p-4", className)}>
      <span className="font-sans text-[10px] font-medium uppercase tracking-[0.1em] text-sindoor">
        {isResult ? "Voided at lock" : "Locking this now voids the bet"}
      </span>
      <p className="font-sans text-sm leading-relaxed text-bone">{reasonCopy}</p>
      {!isResult && (
        <p className="font-sans text-sm leading-relaxed text-bone">
          {summary.voidedContributions.length > 0
            ? `Lock it and everyone confirmed gets their money back — the other ${summary.voidedContributions.length} unconfirmed transfer${summary.voidedContributions.length === 1 ? "" : "s"} never counted.`
            : "Lock it and everyone confirmed gets their money back — no rake on a refund."}
        </p>
      )}
      <div className="flex items-center justify-between gap-3 border-t border-sindoor/20 pt-3">
        <span className="font-sans text-xs text-chalk-dim">{isResult ? "Refunded" : "Would refund"}</span>
        <Money paise={summary.poolBeforePaise} tone="sindoor" size={isResult ? "lg" : "md"} provisional={!isResult} />
      </div>
    </div>
  );
}
