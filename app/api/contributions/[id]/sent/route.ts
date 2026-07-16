// POST /api/contributions/{id}/sent — docs/API.md "Contributions — B5".
// PENDING -> SENT. The bettor's own claim to have paid over UPI, not proof.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { getBetOrThrow, buildBetDetail } from "@/lib/bets";
import { markContributionSent } from "@/lib/contributions";

export const POST = withRoute(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requireUser();

  const { contribution, betId } = await markContributionSent(id, user.id);

  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);
  const detail = await buildBetDetail(bet, user.id, membership.role === "ADMIN", new Date());

  return NextResponse.json({ contribution, bet: detail });
});
