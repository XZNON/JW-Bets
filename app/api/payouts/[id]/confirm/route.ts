// POST /api/payouts/{id}/confirm — docs/API.md "Resolve & payouts — B6". SENT ->
// CONFIRMED. The payee only — never the creator. Settles the bet once every
// payout is confirmed.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { getBetOrThrow, buildBetDetail } from "@/lib/bets";
import { confirmPayout } from "@/lib/payouts";

export const POST = withRoute(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requireUser();

  const now = new Date();
  const { payout, betId } = await confirmPayout(id, user.id, now);

  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);
  const detail = await buildBetDetail(bet, user.id, membership.role === "ADMIN", now);

  return NextResponse.json({ payout, bet: detail });
});
