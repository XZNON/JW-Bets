// POST /api/bets/{betId}/lock — docs/API.md "Reconcile & lock — B6". CLOSED -> LOCKED,
// creator only (or anyone once reconcileBy has passed). Voids unconfirmed
// contributions, computes and stores final odds — or VOIDs the bet if no confirmed
// pool / a single bettor remains.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { buildBetDetail, getBetOrThrow } from "@/lib/bets";
import { lockBet, type ReconcileBet } from "@/lib/reconcile";

export const POST = withRoute(async (_req: Request, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);

  const now = new Date();
  const { lockSummary } = await lockBet(
    bet as unknown as ReconcileBet,
    { userId: user.id, roomRole: membership.role },
    now,
  );

  const updated = await getBetOrThrow(bet.id);
  const detail = await buildBetDetail(updated, user.id, membership.role === "ADMIN", now);
  return NextResponse.json({ bet: detail, lockSummary });
});
