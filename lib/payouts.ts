/**
 * Resolve + payouts — docs/API.md "Resolve & payouts — B6". Route handlers under
 * app/api/bets/{betId}/{resolve,payouts} and app/api/payouts/{id}/{sent,confirm}
 * stay thin and call into here.
 *
 * lib/lifecycle.ts (may this transition happen) and lib/pool.ts (`computePayouts`) are
 * pure and DB-agnostic; this is the seam that feeds them real Prisma rows.
 */

import { prisma } from "./db";
import { ApiError } from "./errors";
import { canTransition, effectiveStatus, type LifecycleActor, type LifecycleBet } from "./lifecycle";
import { computePayouts, parseLockedOdds } from "./pool";
import { toPoolContributions } from "./contributions";

/**
 * No doc set a duration; this is the decision. B7 changes it here, in one place, so the
 * person holding the money can't shorten the window on the bet where objecting matters most.
 */
export const DISPUTE_WINDOW_MS = 24 * 60 * 60 * 1000;

/* -------------------------------------------------------------------------- */
/* Payout DTO — one definition, shared with lib/bets.ts                       */
/* -------------------------------------------------------------------------- */

export async function getBetPayouts(betId: string) {
  return prisma.payout.findMany({
    where: { betId },
    include: { user: { select: { id: true, name: true, image: true } } },
    orderBy: { createdAt: "asc" },
  });
}

export type BetPayout = Awaited<ReturnType<typeof getBetPayouts>>[number];

export function toPayoutDto(p: BetPayout) {
  return {
    id: p.id,
    user: p.user,
    amountPaise: p.amountPaise.toString(),
    status: p.status,
    kind: p.kind,
    sentAt: p.sentAt?.toISOString() ?? null,
    confirmedAt: p.confirmedAt?.toISOString() ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/* Resolve                                                                    */
/* -------------------------------------------------------------------------- */

export interface ResolveBet extends LifecycleBet {
  id: string;
  outcomes: { id: string }[];
}

/**
 * `POST /api/bets/{betId}/resolve`. `LOCKED -> RESOLVED`, creator only. Provisional —
 * opens the dispute window. `canTransition` already returns `BET_DISPUTED` for a creator
 * trying to resolve past a freeze, before any outcome check runs.
 */
export async function resolveBet(
  bet: ResolveBet,
  winningOutcomeId: string,
  actor: LifecycleActor,
  now: Date,
): Promise<void> {
  const guard = canTransition(bet, "RESOLVED", actor, now);
  if (!guard.allowed) {
    throw new ApiError(guard.code, guard.reason);
  }
  if (!bet.outcomes.some((o) => o.id === winningOutcomeId)) {
    throw new ApiError("NOT_FOUND", "No such outcome on this bet.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.bet.update({
      where: { id: bet.id },
      data: {
        status: "RESOLVED",
        resolvedAt: now,
        winningOutcomeId,
        disputeWindowEndsAt: new Date(now.getTime() + DISPUTE_WINDOW_MS),
      },
    });
    await tx.auditLog.create({
      data: { betId: bet.id, actorId: actor.userId, action: "BET_RESOLVED", payload: { winningOutcomeId } },
    });
  });
}

/* -------------------------------------------------------------------------- */
/* Generate payouts                                                           */
/* -------------------------------------------------------------------------- */

export interface GeneratePayoutsBet extends LifecycleBet {
  id: string;
  rakeBps: number;
  winningOutcomeId: string | null;
  lockedOdds: unknown;
}

export interface GeneratePayoutsResult {
  payouts: BetPayout[];
  distributablePaise: bigint;
  sumPayoutsPaise: bigint;
}

/**
 * `POST /api/bets/{betId}/payouts`. Legal only once `disputeWindowEndsAt` has passed with
 * no open dispute. Asserts `sum(payouts) === distributable` exactly, and that the
 * distributable pool still matches the odds stored at lock, before committing — both are
 * "this should be impossible" invariant breaches (plain `Error`, a 500 via `withRoute`),
 * not user-facing denials.
 *
 * Already-generated payouts are returned idempotently rather than double-paying.
 */
export async function generatePayouts(
  bet: GeneratePayoutsBet,
  actorUserId: string,
  now: Date,
): Promise<GeneratePayoutsResult> {
  if (bet.creatorId !== actorUserId) {
    throw new ApiError("NOT_CREATOR", "Only the creator can generate payouts.");
  }

  const status = effectiveStatus(bet, now);
  if (status !== "RESOLVED") {
    throw new ApiError("INVALID_TRANSITION", "Payouts can only be generated once a bet is resolved.");
  }
  if (!bet.disputeWindowEndsAt || now.getTime() < bet.disputeWindowEndsAt.getTime()) {
    throw new ApiError("INVALID_TRANSITION", "The dispute window hasn't closed yet.", {
      disputeWindowEndsAt: bet.disputeWindowEndsAt?.toISOString() ?? null,
    });
  }

  const openDispute = await prisma.dispute.findFirst({ where: { betId: bet.id, status: "OPEN" } });
  if (openDispute) {
    throw new ApiError("BET_DISPUTED", "This bet has an open dispute. Resolve it before generating payouts.");
  }

  const existing = await getBetPayouts(bet.id);
  if (existing.length > 0) {
    const total = existing.reduce((sum, p) => sum + p.amountPaise, 0n);
    return { payouts: existing, distributablePaise: total, sumPayoutsPaise: total };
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
    const contribs = toPoolContributions(positions as Parameters<typeof toPoolContributions>[0]);
    const result = computePayouts(contribs, bet.winningOutcomeId!, { rakeBps: bet.rakeBps });

    const userSelect = { select: { id: true, name: true, image: true } } as const;

    if (result.kind === "VOID") {
      await tx.bet.update({
        where: { id: bet.id },
        data: { status: "VOID", voidedAt: now, voidReason: result.reason },
      });

      const created: BetPayout[] = [];
      for (const refund of result.refunds) {
        const row = await tx.payout.create({
          data: { betId: bet.id, userId: refund.userId, amountPaise: refund.amountPaise, kind: "REFUND" },
          include: { user: userSelect },
        });
        created.push(row);
      }

      await tx.auditLog.create({
        data: {
          betId: bet.id,
          actorId: actorUserId,
          action: "BET_VOIDED_NO_WINNER",
          payload: { refunds: result.refunds.map((r) => ({ userId: r.userId, amountPaise: r.amountPaise.toString() })) },
        },
      });

      const total = result.refunds.reduce((sum, r) => sum + r.amountPaise, 0n);
      return { payouts: created, distributablePaise: total, sumPayoutsPaise: total };
    }

    const sumPayoutsPaise = result.payouts.reduce((sum, p) => sum + p.amountPaise, 0n);
    if (sumPayoutsPaise !== result.distributablePaise) {
      throw new Error(
        `Payout invariant violated on bet ${bet.id}: sum(payouts)=${sumPayoutsPaise} !== distributable=${result.distributablePaise}`,
      );
    }

    const locked = bet.lockedOdds != null ? parseLockedOdds(bet.lockedOdds) : null;
    if (!locked || BigInt(locked.distributablePaise) !== result.distributablePaise) {
      throw new Error(
        `Payout invariant violated on bet ${bet.id}: distributable at payout (${result.distributablePaise}) doesn't match locked odds (${locked?.distributablePaise ?? "none"}).`,
      );
    }

    const created: BetPayout[] = [];
    for (const payout of result.payouts) {
      const row = await tx.payout.create({
        data: { betId: bet.id, userId: payout.userId, amountPaise: payout.amountPaise, kind: "WIN" },
        include: { user: userSelect },
      });
      created.push(row);
    }

    await tx.auditLog.create({
      data: {
        betId: bet.id,
        actorId: actorUserId,
        action: "PAYOUTS_GENERATED",
        payload: { distributablePaise: result.distributablePaise.toString(), count: created.length },
      },
    });

    return { payouts: created, distributablePaise: result.distributablePaise, sumPayoutsPaise };
  });
}

/* -------------------------------------------------------------------------- */
/* Marking a payout sent / confirmed                                         */
/* -------------------------------------------------------------------------- */

/**
 * `POST /api/payouts/{id}/sent`. `PENDING -> SENT`. Creator only. Idempotent on `SENT`,
 * mirroring `markContributionSent`.
 */
export async function markPayoutSent(
  payoutId: string,
  actorUserId: string,
  now: Date,
): Promise<{ payout: ReturnType<typeof toPayoutDto>; betId: string }> {
  const existing = await prisma.payout.findUnique({
    where: { id: payoutId },
    include: { user: { select: { id: true, name: true, image: true } } },
  });
  if (!existing) throw new ApiError("NOT_FOUND", "No such payout.");

  const bet = await prisma.bet.findUniqueOrThrow({ where: { id: existing.betId }, select: { creatorId: true } });
  if (bet.creatorId !== actorUserId) {
    throw new ApiError("NOT_CREATOR", "Only the creator can mark a payout sent.");
  }
  if (existing.status === "CONFIRMED") {
    throw new ApiError("IMMUTABLE", "This payout has already been confirmed.");
  }
  if (existing.status === "SENT") {
    return { payout: toPayoutDto(existing), betId: existing.betId };
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.payout.update({
      where: { id: payoutId },
      data: { status: "SENT", sentAt: now },
      include: { user: { select: { id: true, name: true, image: true } } },
    });
    await tx.auditLog.create({
      data: { betId: existing.betId, actorId: actorUserId, action: "PAYOUT_SENT", payload: { payoutId } },
    });
    return row;
  });

  return { payout: toPayoutDto(updated), betId: existing.betId };
}

/**
 * `POST /api/payouts/{id}/confirm`. `SENT -> CONFIRMED`. **The payee only — never the
 * creator**, or people confirm their own debts paid and the one number the app records
 * becomes worthless; that check runs first. When every payout on the bet is now
 * `CONFIRMED`, the bet settles — deliberately not actor-gated in `canTransition`, since
 * the last winner confirming their own payout is what trips it. A `VOID` bet is terminal,
 * so refunds confirming there never attempt to settle it.
 */
export async function confirmPayout(
  payoutId: string,
  actorUserId: string,
  now: Date,
): Promise<{ payout: ReturnType<typeof toPayoutDto>; betId: string }> {
  const existing = await prisma.payout.findUnique({
    where: { id: payoutId },
    include: { user: { select: { id: true, name: true, image: true } } },
  });
  if (!existing) throw new ApiError("NOT_FOUND", "No such payout.");
  if (existing.userId !== actorUserId) {
    throw new ApiError("NOT_WINNER", "Only the payee can confirm a payout received.");
  }
  if (existing.status === "CONFIRMED") {
    throw new ApiError("IMMUTABLE", "This payout has already been confirmed.");
  }
  if (existing.status === "PENDING") {
    throw new ApiError("INVALID_TRANSITION", "This payout hasn't been marked sent yet.");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.payout.update({
      where: { id: payoutId },
      data: { status: "CONFIRMED", confirmedAt: now },
      include: { user: { select: { id: true, name: true, image: true } } },
    });
    await tx.auditLog.create({
      data: { betId: existing.betId, actorId: actorUserId, action: "PAYOUT_CONFIRMED", payload: { payoutId } },
    });

    const bet = await tx.bet.findUniqueOrThrow({ where: { id: existing.betId } });
    if (bet.status !== "VOID") {
      const allPayouts = await tx.payout.findMany({ where: { betId: existing.betId } });
      const payoutsAllConfirmed = allPayouts.length > 0 && allPayouts.every((p) => p.status === "CONFIRMED");

      const guard = canTransition(
        { ...bet, payoutsAllConfirmed } as unknown as LifecycleBet,
        "SETTLED",
        { userId: actorUserId, roomRole: "MEMBER" },
        now,
      );
      if (guard.allowed) {
        await tx.bet.update({ where: { id: existing.betId }, data: { status: "SETTLED" } });
        await tx.auditLog.create({
          data: { betId: existing.betId, actorId: actorUserId, action: "BET_SETTLED" },
        });
      }
    }

    return row;
  });

  return { payout: toPayoutDto(updated), betId: existing.betId };
}
