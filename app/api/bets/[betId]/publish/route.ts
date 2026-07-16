// POST /api/bets/{betId}/publish — docs/API.md "Bets — B4". DRAFT -> OPEN, creator only.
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
  const guard = canTransition(bet as unknown as LifecycleBet, "OPEN", { userId: user.id, roomRole: membership.role }, now);
  if (!guard.allowed) {
    throw new ApiError(guard.code, guard.reason);
  }

  await prisma.$transaction(async (tx) => {
    await tx.bet.update({ where: { id: bet.id }, data: { status: "OPEN" } });
    await tx.auditLog.create({ data: { betId: bet.id, actorId: user.id, action: "BET_PUBLISHED" } });
  });

  const updated = await getBetOrThrow(bet.id);
  const detail = await buildBetDetail(updated, user.id, membership.role === "ADMIN", now);
  return NextResponse.json(detail);
});
