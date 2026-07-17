/**
 * The trust backstop — docs/API.md "Disputes — B7". Route handlers under
 * app/api/bets/{betId}/{disputes,void}, app/api/disputes/{id}/resolve, and
 * app/api/rooms/{slug}/disputes stay thin and call into here.
 *
 * lib/lifecycle.ts (may this transition happen) is pure and DB-agnostic; this is the
 * seam that feeds it real Prisma rows. lib/refunds.ts is the base of this module's
 * import graph — every refund written here reuses it rather than re-deriving "no rake
 * on a refund" a sixth time.
 */

import { prisma } from "./db";
import { ApiError } from "./errors";
import {
  canTransition,
  effectiveStatus,
  type BetStatus,
  type LifecycleActor,
  type LifecycleBet,
} from "./lifecycle";
import { loadConfirmedRefunds, writeRefunds, voidBetAndRefund } from "./refunds";
import { DISPUTE_WINDOW_MS, getBetPayouts, type BetPayout } from "./payouts";

export type DisputeDecision = "UPHELD" | "REJECTED";

/* -------------------------------------------------------------------------- */
/* Pure helpers                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The whole polarity rule, isolated from the DB so it unit-tests directly.
 *
 * `raisedAgainst` is recorded on the dispute rather than derived, because raising the
 * dispute destroys the evidence — by the time an admin reads it the bet is already
 * `DISPUTED` and the prior status is gone.
 *
 *               UPHELD              REJECTED
 *   RESOLVED  → VOID (refund now)  → RESOLVED (payouts proceed)
 *   VOID      → RESOLVED (reversed, no refunds) → VOID (refund now)
 */
export function disputeTarget(raisedAgainst: BetStatus, decision: DisputeDecision): BetStatus {
  if (raisedAgainst === "RESOLVED") {
    return decision === "UPHELD" ? "VOID" : "RESOLVED";
  }
  return decision === "UPHELD" ? "RESOLVED" : "VOID";
}

function fail(message: string, fields: Record<string, string>): never {
  throw new ApiError("VALIDATION_FAILED", message, { fields });
}

export function parseReason(raw: unknown, field = "reason"): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) fail("A reason is required.", { [field]: "Required." });
  if (value.length > 2000) fail("Reason is too long.", { [field]: "Must be 2000 characters or fewer." });
  return value;
}

export function parseDecision(raw: unknown): DisputeDecision {
  if (raw !== "UPHELD" && raw !== "REJECTED") {
    fail("decision must be UPHELD or REJECTED.", { decision: "Must be UPHELD or REJECTED." });
  }
  return raw;
}

export function parseNote(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") fail("note must be text.", { note: "Must be text." });
  const value = raw.trim();
  if (value.length > 2000) fail("Note is too long.", { note: "Must be 2000 characters or fewer." });
  return value || null;
}

/* -------------------------------------------------------------------------- */
/* Dispute DTO + lookup                                                       */
/* -------------------------------------------------------------------------- */

export async function getDisputeOrThrow(disputeId: string) {
  const dispute = await prisma.dispute.findUnique({
    where: { id: disputeId },
    include: {
      raisedBy: { select: { id: true, name: true, image: true } },
      resolvedBy: { select: { id: true, name: true, image: true } },
      bet: true,
    },
  });
  if (!dispute) throw new ApiError("NOT_FOUND", "No such dispute.");
  return dispute;
}

export type DisputeWithBet = Awaited<ReturnType<typeof getDisputeOrThrow>>;
type DisputeDto = Pick<
  DisputeWithBet,
  "id" | "betId" | "raisedBy" | "reason" | "status" | "raisedAgainst" | "resolutionNote" | "createdAt" | "resolvedAt" | "resolvedBy"
>;

/** Additive on the wire (+betId, +raisedAgainst, +resolutionNote) — nothing renamed. */
export function toDisputeDto(d: DisputeDto) {
  return {
    id: d.id,
    betId: d.betId,
    raisedBy: d.raisedBy,
    reason: d.reason,
    status: d.status,
    raisedAgainst: d.raisedAgainst,
    resolutionNote: d.resolutionNote,
    createdAt: d.createdAt.toISOString(),
    resolvedAt: d.resolvedAt?.toISOString() ?? null,
    resolvedBy: d.resolvedBy,
  };
}

/* -------------------------------------------------------------------------- */
/* Raise a dispute                                                            */
/* -------------------------------------------------------------------------- */

export interface RaiseDisputeBet extends LifecycleBet {
  id: string;
}

/**
 * `POST /api/bets/{betId}/disputes`. Any member with CONFIRMED stake in the pool, only
 * while `disputeWindowEndsAt` is in the future (`RESOLVED`, or a pending void — see
 * `isPendingVoid`). One flag freezes it for everyone: an already-open dispute on the
 * same bet is `BET_DISPUTED`, not a second row.
 *
 * The stake gate is CONFIRMED only. Disputes are only raisable post-lock, and lock
 * already voided every unconfirmed contribution — a position whose rows are all VOID is
 * someone who didn't pay. Whoever can force a refund and whoever gets one must be the
 * same set, or a non-payer gets a veto over a pool they aren't in. "I paid and the
 * creator never confirmed me" is a real grievance, but it's a reconciliation dispute
 * that's time-barred at lock, not this gate's to reopen.
 */
export async function raiseDispute(
  bet: RaiseDisputeBet,
  reason: string,
  actor: LifecycleActor,
  now: Date,
): Promise<{ disputeId: string }> {
  const guard = canTransition(bet, "DISPUTED", actor, now);
  if (!guard.allowed) {
    throw new ApiError(guard.code, guard.reason);
  }

  const openDispute = await prisma.dispute.findFirst({ where: { betId: bet.id, status: "OPEN" } });
  if (openDispute) {
    throw new ApiError("BET_DISPUTED", "This bet already has an open dispute.");
  }

  const stake = await prisma.position.findFirst({
    where: { betId: bet.id, userId: actor.userId, contributions: { some: { status: "CONFIRMED" } } },
    select: { id: true },
  });
  if (!stake) {
    throw new ApiError("FORBIDDEN", "You have no money in this pool.");
  }

  const raisedAgainst = effectiveStatus(bet, now);

  return prisma.$transaction(async (tx) => {
    const fresh = await tx.bet.findUniqueOrThrow({ where: { id: bet.id } });
    const freshGuard = canTransition(fresh as unknown as LifecycleBet, "DISPUTED", actor, now);
    if (!freshGuard.allowed) {
      throw new ApiError(freshGuard.code, freshGuard.reason);
    }
    const freshOpenDispute = await tx.dispute.findFirst({ where: { betId: bet.id, status: "OPEN" } });
    if (freshOpenDispute) {
      throw new ApiError("BET_DISPUTED", "This bet already has an open dispute.");
    }

    const created = await tx.dispute.create({
      data: { betId: bet.id, raisedById: actor.userId, reason, raisedAgainst },
    });

    await tx.bet.update({ where: { id: bet.id }, data: { status: "DISPUTED" } });

    await tx.auditLog.create({
      data: { betId: bet.id, actorId: actor.userId, action: "DISPUTE_RAISED", payload: { disputeId: created.id, reason } },
    });

    return { disputeId: created.id };
  });
}

/* -------------------------------------------------------------------------- */
/* Resolve a dispute                                                          */
/* -------------------------------------------------------------------------- */

export interface ResolveDisputeBet extends LifecycleBet {
  id: string;
}

export interface DisputeRecord {
  id: string;
  status: string;
  raisedAgainst: BetStatus;
}

/**
 * `POST /api/disputes/{id}/resolve`. Takes the already-loaded dispute (mirroring
 * `resolveBet` taking the loaded bet) so guard denials throw before the first
 * `await prisma` and test without a database.
 *
 * A rejected dispute expires the window immediately (`disputeWindowEndsAt: now`, on
 * every branch): the admin adjudicated the resolution against the criteria, not merely
 * the one complainant, and it closes an infinite re-freeze griefing loop.
 */
export async function resolveDispute(
  bet: ResolveDisputeBet,
  dispute: DisputeRecord,
  decision: DisputeDecision,
  note: string | null,
  actor: LifecycleActor,
  now: Date,
): Promise<void> {
  if (dispute.status !== "OPEN") {
    throw new ApiError("INVALID_TRANSITION", "This dispute has already been resolved.");
  }

  const target = disputeTarget(dispute.raisedAgainst, decision);
  const guard = canTransition(bet, target, actor, now);
  if (!guard.allowed) {
    throw new ApiError(guard.code, guard.reason);
  }

  const action = decision === "UPHELD" ? "DISPUTE_UPHELD" : "DISPUTE_REJECTED";

  await prisma.$transaction(async (tx) => {
    const freshDispute = await tx.dispute.findUniqueOrThrow({ where: { id: dispute.id } });
    if (freshDispute.status !== "OPEN") {
      throw new ApiError("INVALID_TRANSITION", "This dispute has already been resolved.");
    }
    const freshBet = await tx.bet.findUniqueOrThrow({ where: { id: bet.id } });
    const freshGuard = canTransition(freshBet as unknown as LifecycleBet, target, actor, now);
    if (!freshGuard.allowed) {
      throw new ApiError(freshGuard.code, freshGuard.reason);
    }

    await tx.dispute.update({
      where: { id: dispute.id },
      data: { status: decision, resolvedAt: now, resolvedById: actor.userId, resolutionNote: note },
    });

    if (target === "VOID") {
      const refunds = await loadConfirmedRefunds(tx, bet.id);

      if (dispute.raisedAgainst === "RESOLVED") {
        // A fresh void, caused by the uphold itself — first time this bet has gone VOID.
        await voidBetAndRefund(tx, {
          betId: bet.id,
          actorId: actor.userId,
          action,
          voidReason: "DISPUTE_UPHELD",
          refunds,
          now,
          disputeWindowEndsAt: now,
          extraPayload: { disputeId: dispute.id, decision },
        });
      } else {
        // raisedAgainst === "VOID": the creator's pending void stands. Its voidedAt/
        // voidReason are already set from POST /void and must not be overwritten — only
        // the status (moved to DISPUTED when the dispute was raised) moves back to VOID,
        // the window closes, and the refunds withheld pending the dispute now land.
        await tx.bet.update({ where: { id: bet.id }, data: { status: "VOID", disputeWindowEndsAt: now } });
        await writeRefunds(tx, {
          betId: bet.id,
          actorId: actor.userId,
          action,
          refunds,
          extraPayload: { disputeId: dispute.id, decision },
        });
      }
    } else {
      // target === "RESOLVED": either the resolution stands (REJECTED) or a pending void
      // is reversed (UPHELD) — clearing voidedAt/voidReason is a no-op for the former
      // (already null) and the actual reversal for the latter.
      await tx.bet.update({
        where: { id: bet.id },
        data: { status: "RESOLVED", disputeWindowEndsAt: now, voidedAt: null, voidReason: null },
      });
      await tx.auditLog.create({
        data: { betId: bet.id, actorId: actor.userId, action, payload: { disputeId: dispute.id, decision } },
      });
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Creator-initiated void                                                    */
/* -------------------------------------------------------------------------- */

export interface VoidBetBet extends LifecycleBet {
  id: string;
}

/**
 * `POST /api/bets/{betId}/void`. Creator-only judgment call, mirroring resolve →
 * payouts: this sets `VOID` + `voidedAt` + a fresh 24h window and writes no refund rows
 * yet. Refunds land only once the window closes clean (`finalizePendingVoid`) — this is
 * itself disputable on the same terms as a resolution, or void is a get-out-of-jail card
 * for a creator who dislikes where the pool landed.
 *
 * Blocked once any payout row exists: `CONFIRMED` payouts are immutable, so a bet that
 * already paid out cannot be voided out from under them.
 */
export async function voidBet(bet: VoidBetBet, reason: string, actor: LifecycleActor, now: Date): Promise<void> {
  const guard = canTransition(bet, "VOID", actor, now);
  if (!guard.allowed) {
    throw new ApiError(guard.code, guard.reason);
  }

  const payoutCount = await prisma.payout.count({ where: { betId: bet.id } });
  if (payoutCount > 0) {
    throw new ApiError("INVALID_TRANSITION", "Payouts have already been generated.");
  }

  await prisma.$transaction(async (tx) => {
    const freshBet = await tx.bet.findUniqueOrThrow({ where: { id: bet.id } });
    const freshGuard = canTransition(freshBet as unknown as LifecycleBet, "VOID", actor, now);
    if (!freshGuard.allowed) {
      throw new ApiError(freshGuard.code, freshGuard.reason);
    }
    const freshPayoutCount = await tx.payout.count({ where: { betId: bet.id } });
    if (freshPayoutCount > 0) {
      throw new ApiError("INVALID_TRANSITION", "Payouts have already been generated.");
    }

    await tx.bet.update({
      where: { id: bet.id },
      data: {
        status: "VOID",
        voidedAt: now,
        voidReason: reason,
        disputeWindowEndsAt: new Date(now.getTime() + DISPUTE_WINDOW_MS),
      },
    });

    await tx.auditLog.create({
      data: { betId: bet.id, actorId: actor.userId, action: "BET_VOID_REQUESTED", payload: { reason } },
    });
  });
}

/* -------------------------------------------------------------------------- */
/* Finalizing a pending void                                                  */
/* -------------------------------------------------------------------------- */

export interface FinalizePendingVoidBet extends LifecycleBet {
  id: string;
}

export interface FinalizePendingVoidResult {
  payouts: BetPayout[];
  distributablePaise: bigint;
  sumPayoutsPaise: bigint;
}

/**
 * `POST /api/bets/{betId}/payouts`, dispatched here instead of `generatePayouts` when
 * the bet is `VOID`. A separate path rather than a second personality bolted onto
 * `generatePayouts`: that function asserts `sum(payouts) === distributable` against
 * `lockedOdds`, and a void has no winner — that invariant is meaningless for it.
 *
 * Existing rows return idempotently BEFORE the window/dispute checks: a mechanical void
 * (lock-time, no-winner) already wrote its refunds in the same transaction as the void
 * itself and carries no window at all, so a repeat call must return them, not error.
 */
export async function finalizePendingVoid(
  bet: FinalizePendingVoidBet,
  actorUserId: string,
  now: Date,
): Promise<FinalizePendingVoidResult> {
  if (bet.creatorId !== actorUserId) {
    throw new ApiError("NOT_CREATOR", "Only the creator can finalize this void.");
  }
  if (effectiveStatus(bet, now) !== "VOID") {
    throw new ApiError("INVALID_TRANSITION", "This bet isn't void.");
  }

  const existing = await getBetPayouts(bet.id);
  if (existing.length > 0) {
    const total = existing.reduce((sum, p) => sum + p.amountPaise, 0n);
    return { payouts: existing, distributablePaise: total, sumPayoutsPaise: total };
  }

  if (!bet.disputeWindowEndsAt || now.getTime() < bet.disputeWindowEndsAt.getTime()) {
    throw new ApiError("INVALID_TRANSITION", "The dispute window hasn't closed yet.", {
      disputeWindowEndsAt: bet.disputeWindowEndsAt?.toISOString() ?? null,
    });
  }

  const openDispute = await prisma.dispute.findFirst({ where: { betId: bet.id, status: "OPEN" } });
  if (openDispute) {
    throw new ApiError("BET_DISPUTED", "This bet has an open dispute. Resolve it before finalizing the void.");
  }

  return prisma.$transaction(async (tx) => {
    const refunds = await loadConfirmedRefunds(tx, bet.id);
    await writeRefunds(tx, { betId: bet.id, actorId: actorUserId, action: "BET_VOID_FINALIZED", refunds });

    const created = await tx.payout.findMany({
      where: { betId: bet.id },
      include: { user: { select: { id: true, name: true, image: true } } },
      orderBy: { createdAt: "asc" },
    });
    const total = refunds.reduce((sum, r) => sum + r.amountPaise, 0n);
    return { payouts: created, distributablePaise: total, sumPayoutsPaise: total };
  });
}
