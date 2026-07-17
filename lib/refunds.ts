/**
 * Refund rows at face value, no rake — the base of B7's import graph. Every void path
 * (lock with no confirmed bettors or a single bettor, no-winner payout generation,
 * dispute-uphold, manual creator void) needs the exact same three writes: the bet goes
 * VOID, each bettor gets a `kind: "REFUND"` payout for their confirmed stake, and an
 * AuditLog row records it. Five copies of "no rake on a refund" is how rake lands on a
 * refund exactly once, in the bet where it matters most — so it's written here, once.
 *
 * Imports nothing from lib/payouts.ts or lib/disputes.ts, by design: this is the seam
 * they both build on, not a peer of theirs.
 */

import { prisma } from "./db";
import { sumByUser, type PayoutRow } from "./pool";
import { toPoolContributions } from "./contributions";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * Sums every CONFIRMED contribution on a bet, per user, at face value. For the two B7
 * call sites (dispute-uphold, manual void) that don't already hold this data from a read
 * done for another reason — unlike the two B6 sites below, which pass their own rows in
 * rather than read twice, since a second read of the same money could disagree with the
 * first.
 */
export async function loadConfirmedRefunds(tx: Tx, betId: string): Promise<PayoutRow[]> {
  const positions = await tx.position.findMany({
    where: { betId },
    include: { contributions: { orderBy: { placedAt: "asc" } } },
  });
  const contributions = toPoolContributions(positions as Parameters<typeof toPoolContributions>[0]);
  return sumByUser(contributions.filter((c) => c.status === "CONFIRMED"));
}

export interface WriteRefundsParams {
  betId: string;
  actorId: string;
  action: string;
  refunds: PayoutRow[];
  extraPayload?: Record<string, unknown>;
}

/** Writes the REFUND payout rows and the one AuditLog row that records them. */
export async function writeRefunds(tx: Tx, params: WriteRefundsParams): Promise<void> {
  const { betId, actorId, action, refunds, extraPayload } = params;

  for (const refund of refunds) {
    await tx.payout.create({
      data: { betId, userId: refund.userId, amountPaise: refund.amountPaise, kind: "REFUND" },
    });
  }

  await tx.auditLog.create({
    data: {
      betId,
      actorId,
      action,
      payload: {
        ...(extraPayload ?? {}),
        refunds: refunds.map((r) => ({ userId: r.userId, amountPaise: r.amountPaise.toString() })),
      },
    },
  });
}

export interface VoidBetAndRefundParams {
  betId: string;
  actorId: string;
  action: string;
  voidReason: string | null;
  refunds: PayoutRow[];
  now: Date;
  /**
   * Omitted (or null) for a mechanical void — lock-time, no-winner — which is never
   * disputable. A creator's own void, or an upheld dispute reversing one back open,
   * passes the fresh window instead: `lib/lifecycle.ts`'s `isPendingVoid` reads a void's
   * disputability from this one field, so there is no second source of truth for it.
   */
  disputeWindowEndsAt?: Date | null;
  extraPayload?: Record<string, unknown>;
}

/** Sets the bet VOID and writes its refunds, in one transaction. */
export async function voidBetAndRefund(tx: Tx, params: VoidBetAndRefundParams): Promise<void> {
  const { betId, actorId, action, voidReason, refunds, now, disputeWindowEndsAt = null, extraPayload } = params;

  await tx.bet.update({
    where: { id: betId },
    data: { status: "VOID", voidedAt: now, voidReason, disputeWindowEndsAt },
  });

  await writeRefunds(tx, { betId, actorId, action, refunds, extraPayload });
}
