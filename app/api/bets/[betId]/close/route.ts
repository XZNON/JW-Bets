// POST /api/bets/{betId}/close — docs/API.md "Bets — B4". Manual early close,
// OPEN -> CLOSED, creator only. closesAt does this on its own; this is the
// "stop, now" button.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute, ApiError } from "@/lib/errors";
import { buildBetDetail, getBetOrThrow } from "@/lib/bets";
import { canTransition, type LifecycleBet } from "@/lib/lifecycle";

export const POST = withRoute(async (_req: Request, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);

  const now = new Date();
  const guard = canTransition(
    bet as unknown as LifecycleBet,
    "CLOSED",
    { userId: user.id, roomRole: membership.role },
    now,
  );
  if (!guard.allowed) {
    throw new ApiError(guard.code, guard.reason);
  }

  await prisma.$transaction(async (tx) => {
    await tx.bet.update({ where: { id: bet.id }, data: { status: "CLOSED" } });
    await tx.auditLog.create({ data: { betId: bet.id, actorId: user.id, action: "BET_CLOSED_EARLY" } });
  });

  const updated = await getBetOrThrow(bet.id);
  const detail = await buildBetDetail(updated, user.id, membership.role === "ADMIN", now);
  return NextResponse.json(detail);
});
