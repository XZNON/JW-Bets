// POST /api/payouts/{id}/sent — docs/API.md "Resolve & payouts — B6". PENDING ->
// SENT. Creator only: they've sent the UPI transfer.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { getBetOrThrow } from "@/lib/bets";
import { markPayoutSent } from "@/lib/payouts";

export const POST = withRoute(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requireUser();

  const { payout, betId } = await markPayoutSent(id, user.id, new Date());

  const bet = await getBetOrThrow(betId);
  await assertRoomMember(prisma, user.id, bet.roomId);

  return NextResponse.json({ payout });
});
