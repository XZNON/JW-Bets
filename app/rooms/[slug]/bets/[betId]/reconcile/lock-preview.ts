import { computeOdds, FINAL_STATUSES, INDICATIVE_STATUSES, type PoolContribution, type PoolOutcome } from "@/lib/pool";
import type { LockSummary, ReconcileRow } from "@/types/api";

/**
 * The lock dialog's whole reason to exist: mirrors `lib/reconcile.ts:304-345`'s
 * `lockBet` math exactly, including the void decision (`lib/pool.ts:329`) — zero
 * confirmed contributions is `NO_CONFIRMED_CONTRIBUTIONS`, one distinct bettor is
 * `SINGLE_BETTOR`. Pure, and Prisma-free (only `@/lib/pool` is imported, which is
 * pure itself) — safe to value-import into a `"use client"` module, unlike
 * `lib/reconcile.ts` itself, which drags Prisma in at module scope.
 *
 * One shape, two sources: this is the CLIENT's copy, rendered in the pre-commit
 * dialog only. The post-commit panel renders the SERVER's returned `lockSummary`
 * — never this function's output — so the two disagreeing would be visible
 * rather than silently hidden. `mocks/lock-preview.test.ts` is the check that
 * they in fact agree.
 */
export function buildLockPreview(
  rows: Pick<ReconcileRow, "user" | "outcome" | "amountPaise" | "status">[],
  outcomes: { id: string; label: string }[],
  rakeBps: number,
): LockSummary {
  const poolContribs: PoolContribution[] = rows.map((r) => ({
    userId: r.user.id,
    outcomeId: r.outcome.id,
    amountPaise: BigInt(r.amountPaise),
    status: r.status,
  }));
  const poolOutcomes: PoolOutcome[] = outcomes.map((o) => ({ id: o.id, label: o.label }));

  const oddsBefore = computeOdds(poolContribs, poolOutcomes, { rakeBps, includeStatuses: INDICATIVE_STATUSES });
  // FINAL_STATUSES is CONFIRMED-only, so this reads correctly whether or not the
  // unconfirmed rows below have actually voided yet — the preview never has to
  // simulate the void to get the right "after" numbers.
  const oddsAfter = computeOdds(poolContribs, poolOutcomes, { rakeBps, includeStatuses: FINAL_STATUSES });

  // Sorted by (outcome, user) rather than left in the reconcile screen's
  // outstanding-first order: this list is informational (which of THEIR money
  // is about to void), not another queue to work outstanding-first, and a
  // stable order is what lets this deep-equal the server's own computation
  // regardless of which order either side happened to iterate contributions in.
  const voidedContributions = rows
    .filter((r) => r.status === "PENDING" || r.status === "SENT")
    .map((r) => ({ user: r.user, outcome: r.outcome, amountPaise: r.amountPaise }))
    .sort((a, b) => a.outcome.id.localeCompare(b.outcome.id) || a.user.id.localeCompare(b.user.id));

  const confirmedRows = poolContribs.filter((c) => c.status === "CONFIRMED");
  const distinctBettors = new Set(confirmedRows.map((c) => c.userId));

  const base: LockSummary = {
    voidedContributions,
    oddsBefore: oddsBefore.outcomes.map((o) => ({ outcomeId: o.outcomeId, odds: o.odds })),
    oddsAfter: oddsAfter.outcomes.map((o) => ({ outcomeId: o.outcomeId, odds: o.odds })),
    poolBeforePaise: oddsBefore.poolPaise.toString(),
    poolAfterPaise: oddsAfter.poolPaise.toString(),
  };

  if (confirmedRows.length === 0 || distinctBettors.size <= 1) {
    return {
      ...base,
      voided: true,
      voidReason: confirmedRows.length === 0 ? "NO_CONFIRMED_CONTRIBUTIONS" : "SINGLE_BETTOR",
    };
  }

  return base;
}
