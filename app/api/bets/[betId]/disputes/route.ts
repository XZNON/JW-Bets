// POST /api/bets/{betId}/disputes — docs/API.md "Disputes — B7". Raise a dispute:
// any member with CONFIRMED stake in the pool, only while disputeWindowEndsAt is in
// the future. Freezes the bet -> DISPUTED and blocks payout generation.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { buildBetDetail, getBetOrThrow } from "@/lib/bets";
import { raiseDispute, getDisputeOrThrow, parseReason, toDisputeDto, type RaiseDisputeBet } from "@/lib/disputes";

export const POST = withRoute(async (req: NextRequest, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const reason = parseReason(body.reason);

  const now = new Date();
  const { disputeId } = await raiseDispute(
    bet as unknown as RaiseDisputeBet,
    reason,
    { userId: user.id, roomRole: membership.role },
    now,
  );

  const dispute = await getDisputeOrThrow(disputeId);
  const updated = await getBetOrThrow(bet.id);
  const detail = await buildBetDetail(updated, user.id, membership.role === "ADMIN", now);

  return NextResponse.json({ dispute: toDisputeDto(dispute), bet: detail }, { status: 201 });
});
