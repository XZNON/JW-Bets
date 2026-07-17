// POST /api/bets/{betId}/void — docs/API.md "Disputes — B7". Creator-only judgment
// call. Provisional, mirroring resolve -> payouts: sets VOID + a fresh 24h dispute
// window and writes no refund rows yet. Refunds land once the window closes clean
// (see POST /payouts, which dispatches to finalizePendingVoid for a VOID bet).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { buildBetDetail, getBetOrThrow } from "@/lib/bets";
import { voidBet, parseReason, type VoidBetBet } from "@/lib/disputes";

export const POST = withRoute(async (req: NextRequest, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const reason = parseReason(body.reason);

  const now = new Date();
  await voidBet(bet as unknown as VoidBetBet, reason, { userId: user.id, roomRole: membership.role }, now);

  const updated = await getBetOrThrow(bet.id);
  const detail = await buildBetDetail(updated, user.id, membership.role === "ADMIN", now);

  return NextResponse.json({ bet: detail, refunds: [] });
});
