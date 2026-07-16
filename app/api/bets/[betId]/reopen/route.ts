// POST /api/bets/{betId}/reopen — docs/API.md "Bets — B4". CLOSED -> OPEN,
// creator only, and only before lock — reopening a locked pool would rewrite
// odds people already saw as final.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute, ApiError } from "@/lib/errors";
import { buildBetDetail, getBetOrThrow } from "@/lib/bets";
import { canReopen, type LifecycleBet } from "@/lib/lifecycle";

export const POST = withRoute(async (_req: Request, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);

  const now = new Date();
  const guard = canReopen(bet as unknown as LifecycleBet, { userId: user.id, roomRole: membership.role }, now);
  if (!guard.allowed) {
    throw new ApiError(guard.code, guard.reason);
  }

  await prisma.$transaction(async (tx) => {
    await tx.bet.update({ where: { id: bet.id }, data: { status: "OPEN" } });
    await tx.auditLog.create({ data: { betId: bet.id, actorId: user.id, action: "BET_REOPENED" } });
  });

  const updated = await getBetOrThrow(bet.id);
  const detail = await buildBetDetail(updated, user.id, membership.role === "ADMIN", now);
  return NextResponse.json(detail);
});
