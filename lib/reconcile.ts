/**
 * Reconciliation + lock — docs/API.md "Reconcile & lock — B6". Route handlers under
 * app/api/bets/{betId}/reconcile, app/api/bets/{betId}/lock,
 * app/api/bets/{betId}/contributions/confirm, and app/api/contributions/{id}/{confirm,void}
 * stay thin and call into here.
 *
 * lib/lifecycle.ts (may this transition happen) and lib/pool.ts (odds, payouts) are pure
 * and DB-agnostic; this is the seam that feeds them real Prisma rows.
 */

import { prisma } from "./db";
import { ApiError } from "./errors";
import {
  canTransition,
  effectiveStatus,
  type LifecycleActor,
  type LifecycleBet,
} from "./lifecycle";
import {
  computeOdds,
  serializeOdds,
  sumByUser,
  INDICATIVE_STATUSES,
  FINAL_STATUSES,
  type PoolOutcome,
} from "./pool";
import { getBetPositions, positionTotals, toContributionDto, toPoolContributions } from "./contributions";

/* -------------------------------------------------------------------------- */
/* GET /api/bets/{betId}/reconcile                                           */
/* -------------------------------------------------------------------------- */

export interface ReconcileBet extends LifecycleBet {
  id: string;
  rakeBps: number;
  outcomes: { id: string; label: string }[];
}

/** Rows sort outstanding first (SENT, then PENDING, then CONFIRMED; VOID last), then oldest first. */
const ROW_STATUS_ORDER: Record<string, number> = { SENT: 0, PENDING: 1, CONFIRMED: 2, VOID: 3 };

export interface ReconcileRow {
  status: string;
  placedAt: string;
}

/** Pure — exported so the sort order is testable without a database. */
export function compareReconcileRows(a: ReconcileRow, b: ReconcileRow): number {
  const byStatus = ROW_STATUS_ORDER[a.status] - ROW_STATUS_ORDER[b.status];
  if (byStatus !== 0) return byStatus;
  return new Date(a.placedAt).getTime() - new Date(b.placedAt).getTime();
}

export async function buildReconcileView(bet: ReconcileBet, now: Date) {
  const positions = await getBetPositions(bet.id);

  const rows = positions.flatMap((position) => {
    const outcome = bet.outcomes.find((o) => o.id === position.outcomeId);
    return position.contributions.map((c, index) => ({
      contributionId: c.id,
      user: position.user,
      outcome: { id: position.outcomeId, label: outcome?.label ?? "" },
      amountPaise: c.amountPaise.toString(),
      status: c.status,
      placedAt: c.placedAt.toISOString(),
      sentAt: c.sentAt?.toISOString() ?? null,
      confirmedAt: c.confirmedAt?.toISOString() ?? null,
      // A second (or later) transfer on the same position — the creator needs to
      // know to look for more than one payment.
      isTopUp: index > 0,
    }));
  });

  rows.sort(compareReconcileRows);

  let committedPaise = 0n;
  let confirmedPaise = 0n;
  const outstandingBettors = new Set<string>();
  for (const position of positions) {
    const totals = positionTotals(position);
    committedPaise += totals.totalPaise;
    confirmedPaise += totals.confirmedPaise;
    if (totals.outstandingPaise > 0n) outstandingBettors.add(position.userId);
  }

  return {
    betId: bet.id,
    status: effectiveStatus(bet, now),
    reconcileBy: bet.reconcileBy.toISOString(),
    serverTime: now.toISOString(),
    totals: {
      committedPaise: committedPaise.toString(),
      confirmedPaise: confirmedPaise.toString(),
      outstandingPaise: (committedPaise - confirmedPaise).toString(),
      outstandingBettorCount: outstandingBettors.size,
    },
    rows,
  };
}

/* -------------------------------------------------------------------------- */
/* Confirming / voiding one contribution                                     */
/* -------------------------------------------------------------------------- */

type ContributionBetSlice = {
  creatorId: string;
  status: LifecycleBet["status"];
  opensAt: Date;
  closesAt: Date;
  reconcileBy: Date;
  lockedAt: Date | null;
  disputeWindowEndsAt: Date | null;
};

async function getContributionWithBet(contributionId: string) {
  const existing = await prisma.contribution.findUnique({
    where: { id: contributionId },
    include: {
      position: {
        select: {
          betId: true,
          bet: {
            select: {
              creatorId: true,
              status: true,
              opensAt: true,
              closesAt: true,
              reconcileBy: true,
              lockedAt: true,
              disputeWindowEndsAt: true,
            },
          },
        },
      },
    },
  });
  if (!existing) throw new ApiError("NOT_FOUND", "No such contribution.");
  return existing;
}

/**
 * `POST /api/contributions/{id}/confirm`. `PENDING | SENT -> CONFIRMED`. Creator-only;
 * legal while the bet is (effectively) `OPEN` or `CLOSED` — creators confirm as payments
 * land, not only once the pool closes.
 */
export async function confirmContribution(
  contributionId: string,
  actorUserId: string,
  now: Date,
): Promise<{ contribution: ReturnType<typeof toContributionDto>; betId: string }> {
  const existing = await getContributionWithBet(contributionId);
  const { betId, bet } = existing.position;

  if (bet.creatorId !== actorUserId) {
    throw new ApiError("NOT_CREATOR", "Only the creator can confirm a contribution.");
  }
  if (existing.status === "CONFIRMED") {
    throw new ApiError("IMMUTABLE", "This contribution has already been confirmed.");
  }
  if (existing.status === "VOID") {
    throw new ApiError("INVALID_TRANSITION", "This contribution has been voided.");
  }

  const status = effectiveStatus(bet as unknown as LifecycleBet, now);
  if (status !== "OPEN" && status !== "CLOSED") {
    throw new ApiError("INVALID_TRANSITION", "This bet's pool is locked; contributions can no longer be confirmed.");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.contribution.update({
      where: { id: contributionId },
      data: { status: "CONFIRMED", confirmedAt: now },
    });
    await tx.auditLog.create({
      data: { betId, actorId: actorUserId, action: "CONTRIBUTION_CONFIRMED", payload: { contributionId } },
    });
    return row;
  });

  return { contribution: toContributionDto(updated), betId };
}

/**
 * `POST /api/bets/{betId}/contributions/confirm`. Loops `confirmContribution` per id,
 * catching `ApiError` into `failed[]` — the twenty-taps problem IDEA.md names as the
 * thing most likely to kill the app. Not one transaction: partial success is a 200, and
 * one already-confirmed row must not roll back the other nineteen.
 */
export async function confirmContributionsBulk(
  contributionIds: string[],
  actorUserId: string,
  now: Date,
): Promise<{ confirmed: string[]; failed: { id: string; code: string; message: string }[] }> {
  const confirmed: string[] = [];
  const failed: { id: string; code: string; message: string }[] = [];

  for (const id of contributionIds) {
    try {
      await confirmContribution(id, actorUserId, now);
      confirmed.push(id);
    } catch (err) {
      if (err instanceof ApiError) {
        failed.push({ id, code: err.code, message: err.message });
      } else {
        throw err;
      }
    }
  }

  return { confirmed, failed };
}

/**
 * `POST /api/contributions/{id}/void`. `PENDING | SENT -> VOID`. Creator-only, and only
 * while the bet is `CLOSED` — "they said they sent it, they didn't". Does not touch
 * sibling contributions on the same position.
 */
export async function voidContribution(
  contributionId: string,
  actorUserId: string,
  now: Date,
): Promise<{ contribution: ReturnType<typeof toContributionDto>; betId: string }> {
  const existing = await getContributionWithBet(contributionId);
  const { betId, bet } = existing.position;

  if (bet.creatorId !== actorUserId) {
    throw new ApiError("NOT_CREATOR", "Only the creator can void a contribution.");
  }
  if (existing.status === "CONFIRMED") {
    throw new ApiError("IMMUTABLE", "This contribution has already been confirmed.");
  }
  if (existing.status === "VOID") {
    throw new ApiError("INVALID_TRANSITION", "This contribution has already been voided.");
  }

  const status = effectiveStatus(bet as unknown as LifecycleBet, now);
  if (status !== "CLOSED") {
    throw new ApiError("INVALID_TRANSITION", "A contribution can only be voided while the bet is closed and reconciling.");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.contribution.update({
      where: { id: contributionId },
      data: { status: "VOID", voidedAt: now },
    });
    await tx.auditLog.create({
      data: { betId, actorId: actorUserId, action: "CONTRIBUTION_VOIDED", payload: { contributionId } },
    });
    return row;
  });

  return { contribution: toContributionDto(updated), betId };
}

/* -------------------------------------------------------------------------- */
/* Lock                                                                       */
/* -------------------------------------------------------------------------- */

export interface LockSummary {
  voidedContributions: { user: { id: string; name: string | null; image: string | null }; outcome: { id: string; label: string }; amountPaise: string }[];
  oddsBefore: { outcomeId: string; odds: string | null }[];
  oddsAfter: { outcomeId: string; odds: string | null }[];
  poolBeforePaise: string;
  poolAfterPaise: string;
  voided?: boolean;
  voidReason?: string;
}

/**
 * `POST /api/bets/{betId}/lock`. `CLOSED -> LOCKED`, one transaction:
 *
 * 1. Every unconfirmed contribution voids.
 * 2. Final odds compute from `CONFIRMED` only and are **stored** — they never recompute.
 * 3. If no confirmed rows remain, or only one bettor does, the bet goes `VOID` instead
 *    (a pool of one isn't a bet) and confirmed money is refunded at face value, no rake.
 *
 * The guard runs once, outside the transaction, to get creator-before-`reconcileBy` /
 * anyone-after for free from `canTransition`. Everything after re-reads inside the tx —
 * never trusting the pre-guard snapshot.
 */
export async function lockBet(
  bet: ReconcileBet,
  actor: LifecycleActor,
  now: Date,
): Promise<{ lockSummary: LockSummary }> {
  const guard = canTransition(bet, "LOCKED", actor, now);
  if (!guard.allowed) {
    throw new ApiError(guard.code, guard.reason);
  }

  return prisma.$transaction(async (tx) => {
    const positions = await tx.position.findMany({
      where: { betId: bet.id },
      include: {
        user: { select: { id: true, name: true, image: true } },
        contributions: { orderBy: { placedAt: "asc" } },
      },
      orderBy: { createdAt: "asc" },
    });

    const poolOutcomes: PoolOutcome[] = bet.outcomes.map((o) => ({ id: o.id, label: o.label }));
    const poolContributions = toPoolContributions(positions as Parameters<typeof toPoolContributions>[0]);

    const oddsBefore = computeOdds(poolContributions, poolOutcomes, {
      rakeBps: bet.rakeBps,
      includeStatuses: INDICATIVE_STATUSES,
    });
    // FINAL_STATUSES is CONFIRMED-only, so this reads correctly whether or not the
    // about-to-void rows below have actually flipped in the DB yet.
    const oddsAfter = computeOdds(poolContributions, poolOutcomes, {
      rakeBps: bet.rakeBps,
      includeStatuses: FINAL_STATUSES,
    });

    const toVoid = positions.flatMap((p) =>
      p.contributions
        .filter((c) => c.status === "PENDING" || c.status === "SENT")
        .map((c) => ({
          contributionId: c.id,
          amountPaise: c.amountPaise,
          user: p.user,
          outcome: poolOutcomes.find((o) => o.id === p.outcomeId) ?? { id: p.outcomeId, label: "" },
        })),
    );

    if (toVoid.length > 0) {
      await tx.contribution.updateMany({
        where: { id: { in: toVoid.map((v) => v.contributionId) } },
        data: { status: "VOID", voidedAt: now },
      });
    }

    const voidedContributions = toVoid.map((v) => ({
      user: v.user,
      outcome: { id: v.outcome.id, label: v.outcome.label ?? "" },
      amountPaise: v.amountPaise.toString(),
    }));
    const oddsBeforeDto = oddsBefore.outcomes.map((o) => ({ outcomeId: o.outcomeId, odds: o.odds }));
    const oddsAfterDto = oddsAfter.outcomes.map((o) => ({ outcomeId: o.outcomeId, odds: o.odds }));

    const confirmed = poolContributions.filter((c) => c.status === "CONFIRMED");
    const distinctBettors = new Set(confirmed.map((c) => c.userId));

    if (confirmed.length === 0 || distinctBettors.size <= 1) {
      const voidReason = confirmed.length === 0 ? "NO_CONFIRMED_CONTRIBUTIONS" : "SINGLE_BETTOR";
      const refunds = sumByUser(confirmed);

      await tx.bet.update({
        where: { id: bet.id },
        data: { status: "VOID", voidedAt: now, voidReason },
      });

      for (const refund of refunds) {
        await tx.payout.create({
          data: { betId: bet.id, userId: refund.userId, amountPaise: refund.amountPaise, kind: "REFUND" },
        });
      }

      await tx.auditLog.create({
        data: {
          betId: bet.id,
          actorId: actor.userId,
          action: "BET_VOIDED_AT_LOCK",
          payload: {
            voidReason,
            refunds: refunds.map((r) => ({ userId: r.userId, amountPaise: r.amountPaise.toString() })),
          },
        },
      });

      return {
        lockSummary: {
          voidedContributions,
          oddsBefore: oddsBeforeDto,
          oddsAfter: oddsAfterDto,
          poolBeforePaise: oddsBefore.poolPaise.toString(),
          poolAfterPaise: oddsAfter.poolPaise.toString(),
          voided: true,
          voidReason,
        },
      };
    }

    await tx.bet.update({
      where: { id: bet.id },
      data: { status: "LOCKED", lockedAt: now, lockedOdds: JSON.parse(JSON.stringify(serializeOdds(oddsAfter))) },
    });

    await tx.auditLog.create({
      data: {
        betId: bet.id,
        actorId: actor.userId,
        action: "BET_LOCKED",
        payload: { voided: voidedContributions },
      },
    });

    return {
      lockSummary: {
        voidedContributions,
        oddsBefore: oddsBeforeDto,
        oddsAfter: oddsAfterDto,
        poolBeforePaise: oddsBefore.poolPaise.toString(),
        poolAfterPaise: oddsAfter.poolPaise.toString(),
      },
    };
  });
}
