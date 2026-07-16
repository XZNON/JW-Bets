/**
 * Putting money in — docs/API.md "Contributions — B5". Route handlers under
 * app/api/bets/{betId}/contributions, app/api/contributions/{id}/sent, and
 * app/api/bets/{betId}/odds/preview stay thin and call into here.
 *
 * Also owns the Position/Contribution DTO assembly shared with lib/bets.ts
 * (`buildBetDetail` needs the same rows this module reads to place a bet) — one
 * place computes "what does a position/contribution look like on the wire",
 * not two that can drift apart.
 *
 * lib/lifecycle.ts (may money go in right now) and lib/pool.ts (odds, preview)
 * are pure and DB-agnostic; this is the seam that feeds them real Prisma rows.
 */

import { prisma } from "./db";
import { ApiError } from "./errors";
import { canPlaceContribution, type Guard, type LifecycleBet } from "./lifecycle";
import {
  previewOdds,
  type ContributionStatus,
  type PoolContribution,
  type PoolOutcome,
} from "./pool";

/* -------------------------------------------------------------------------- */
/* Input parsing                                                              */
/* -------------------------------------------------------------------------- */

/**
 * `amountPaise` crosses the wire as a decimal string of integer paise (docs/API.md
 * "Money is a string of paise. Always.") — never a `number`, so nothing can lose a
 * paise to float arithmetic between the client and here.
 */
export function parseAmountPaise(raw: unknown, field = "amountPaise"): bigint {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) {
    throw new ApiError("VALIDATION_FAILED", "amountPaise must be a positive integer string of paise.", {
      fields: { [field]: "Must be a positive integer string of paise." },
    });
  }
  const value = BigInt(raw);
  if (value <= 0n) {
    throw new ApiError("VALIDATION_FAILED", "amountPaise must be greater than zero.", {
      fields: { [field]: "Must be greater than zero." },
    });
  }
  return value;
}

export function parseOutcomeId(raw: unknown): string {
  if (typeof raw !== "string" || !raw) {
    throw new ApiError("VALIDATION_FAILED", "outcomeId is required.", {
      fields: { outcomeId: "Required." },
    });
  }
  return raw;
}

/**
 * A `BET_CLOSED` denial carries `details.closesAt` / `details.serverTime` per
 * docs/API.md's Contributions error table, so the UI can say "closed 4 seconds
 * ago" instead of a bare rejection. Every other denial is bare, same as the rest
 * of the app's `canTransition` call sites.
 */
export function guardToError(guard: Guard, bet: Pick<LifecycleBet, "closesAt">, now: Date): ApiError {
  if (guard.allowed) {
    throw new Error("guardToError called with an allowed guard");
  }
  if (guard.code === "BET_CLOSED") {
    return new ApiError(guard.code, guard.reason, {
      closesAt: bet.closesAt.toISOString(),
      serverTime: now.toISOString(),
    });
  }
  return new ApiError(guard.code, guard.reason);
}

/* -------------------------------------------------------------------------- */
/* Position + Contribution lookups and DTOs — shared with lib/bets.ts         */
/* -------------------------------------------------------------------------- */

export async function getBetPositions(betId: string) {
  return prisma.position.findMany({
    where: { betId },
    include: {
      user: { select: { id: true, name: true, image: true } },
      contributions: { orderBy: { placedAt: "asc" } },
    },
    orderBy: { createdAt: "asc" },
  });
}

export type BetPosition = Awaited<ReturnType<typeof getBetPositions>>[number];
export type BetContribution = BetPosition["contributions"][number];

export function toContributionDto(c: BetContribution) {
  return {
    id: c.id,
    amountPaise: c.amountPaise.toString(),
    status: c.status,
    placedAt: c.placedAt.toISOString(),
    sentAt: c.sentAt?.toISOString() ?? null,
    confirmedAt: c.confirmedAt?.toISOString() ?? null,
    voidedAt: c.voidedAt?.toISOString() ?? null,
  };
}

export function positionTotals(position: BetPosition) {
  let totalPaise = 0n;
  let confirmedPaise = 0n;
  for (const c of position.contributions) {
    if (c.status === "VOID") continue;
    totalPaise += c.amountPaise;
    if (c.status === "CONFIRMED") confirmedPaise += c.amountPaise;
  }
  return { totalPaise, confirmedPaise, outstandingPaise: totalPaise - confirmedPaise };
}

export function toPositionDto(position: BetPosition) {
  const totals = positionTotals(position);
  return {
    id: position.id,
    user: position.user,
    outcomeId: position.outcomeId,
    totalPaise: totals.totalPaise.toString(),
    confirmedPaise: totals.confirmedPaise.toString(),
    outstandingPaise: totals.outstandingPaise.toString(),
    contributions: position.contributions.map(toContributionDto),
  };
}

export function toPoolContributions(positions: BetPosition[]): PoolContribution[] {
  return positions.flatMap((p) =>
    p.contributions.map((c) => ({
      userId: p.userId,
      outcomeId: p.outcomeId,
      amountPaise: c.amountPaise,
      status: c.status as ContributionStatus,
    })),
  );
}

/* -------------------------------------------------------------------------- */
/* Placing money in                                                           */
/* -------------------------------------------------------------------------- */

export interface ContributionBet extends LifecycleBet {
  id: string;
  rakeBps: number;
  outcomes: { id: string; label: string }[];
}

/**
 * `POST /api/bets/{betId}/contributions`. Finds-or-creates the caller's
 * `Position` for this outcome, then ALWAYS appends a new `Contribution` row —
 * never mutates an existing one. A top-up (bet ₹5,000, later ₹2,000 more) is one
 * position, two rows; that's what makes partial voiding fall out for free later
 * (.agent/PLAN.md "Why Contribution is separate from Position").
 *
 * Rejects with `BET_CLOSED` at or after `closesAt` by SERVER time, regardless of
 * what the client believed — the single most important rejection in the app.
 */
export async function placeContribution(
  bet: ContributionBet,
  userId: string,
  outcomeId: string,
  amountPaise: bigint,
  now: Date,
): Promise<{ contributionId: string; positionId: string }> {
  const guard = canPlaceContribution(bet, now);
  if (!guard.allowed) {
    throw guardToError(guard, bet, now);
  }

  const outcomeExists = bet.outcomes.some((o) => o.id === outcomeId);
  if (!outcomeExists) {
    throw new ApiError("NOT_FOUND", "No such outcome on this bet.");
  }

  return prisma.$transaction(async (tx) => {
    const position = await tx.position.upsert({
      where: { betId_userId_outcomeId: { betId: bet.id, userId, outcomeId } },
      create: { betId: bet.id, userId, outcomeId },
      update: {},
    });

    const contribution = await tx.contribution.create({
      data: { positionId: position.id, amountPaise },
    });

    await tx.auditLog.create({
      data: {
        betId: bet.id,
        actorId: userId,
        action: "CONTRIBUTION_PLACED",
        payload: { positionId: position.id, outcomeId, amountPaise: amountPaise.toString() },
      },
    });

    return { contributionId: contribution.id, positionId: position.id };
  });
}

/* -------------------------------------------------------------------------- */
/* Marking a contribution sent                                                */
/* -------------------------------------------------------------------------- */

/**
 * `POST /api/contributions/{id}/sent`. `PENDING -> SENT`, the bettor's own claim
 * to have paid over UPI — a claim, not proof; the creator confirms separately
 * (B6). Already-`SENT` is treated as idempotent (no-op); `CONFIRMED` is
 * `IMMUTABLE`, `VOID` is `INVALID_TRANSITION`, per docs/API.md.
 */
export async function markContributionSent(
  contributionId: string,
  userId: string,
): Promise<{ contribution: ReturnType<typeof toContributionDto>; betId: string }> {
  const existing = await prisma.contribution.findUnique({
    where: { id: contributionId },
    include: { position: { select: { userId: true, betId: true } } },
  });
  if (!existing) {
    throw new ApiError("NOT_FOUND", "No such contribution.");
  }
  if (existing.position.userId !== userId) {
    throw new ApiError("FORBIDDEN", "This isn't your contribution.");
  }
  if (existing.status === "CONFIRMED") {
    throw new ApiError("IMMUTABLE", "This contribution has already been confirmed.");
  }
  if (existing.status === "VOID") {
    throw new ApiError("INVALID_TRANSITION", "This contribution has been voided.");
  }

  const betId = existing.position.betId;

  if (existing.status === "SENT") {
    return { contribution: toContributionDto(existing), betId };
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.contribution.update({
      where: { id: contributionId },
      data: { status: "SENT", sentAt: new Date() },
    });
    await tx.auditLog.create({
      data: { betId, actorId: userId, action: "CONTRIBUTION_SENT", payload: { contributionId } },
    });
    return row;
  });

  return { contribution: toContributionDto(updated), betId };
}

/* -------------------------------------------------------------------------- */
/* Odds preview                                                               */
/* -------------------------------------------------------------------------- */

/**
 * `POST /api/bets/{betId}/odds/preview`. Pure read wrapping `previewOdds()` —
 * safe to call on every keystroke. Guarded the same way placing a real
 * contribution is (`BET_CLOSED` etc.), because a preview for money that couldn't
 * actually go in would be a lie dressed as a number.
 */
export async function buildOddsPreview(
  bet: ContributionBet,
  userId: string,
  outcomeId: string,
  amountPaise: bigint,
  now: Date,
) {
  const guard = canPlaceContribution(bet, now);
  if (!guard.allowed) {
    throw guardToError(guard, bet, now);
  }

  const outcomeExists = bet.outcomes.some((o) => o.id === outcomeId);
  if (!outcomeExists) {
    throw new ApiError("NOT_FOUND", "No such outcome on this bet.");
  }

  const positions = await getBetPositions(bet.id);
  const poolContributions = toPoolContributions(positions);
  const poolOutcomes: PoolOutcome[] = bet.outcomes.map((o) => ({ id: o.id, label: o.label }));

  const result = previewOdds(poolContributions, poolOutcomes, {
    userId,
    outcomeId,
    amountPaise,
    rakeBps: bet.rakeBps,
  });

  return {
    provisional: true,
    poolBeforePaise: result.poolBeforePaise.toString(),
    poolAfterPaise: result.poolAfterPaise.toString(),
    yourStakePaise: result.yourStakePaise.toString(),
    yourTotalOnOutcomePaise: result.yourTotalOnOutcomePaise.toString(),
    projectedReturnPaise: result.projectedReturnPaise.toString(),
    oddsBefore: result.oddsBefore,
    oddsAfter: result.oddsAfter,
    outcomes: result.outcomes.map((o) => ({
      id: o.outcomeId,
      label: o.label,
      poolPaise: o.poolPaise.toString(),
      odds: o.odds,
    })),
  };
}
