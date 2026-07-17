// GET /api/bets/{betId}/reconcile — docs/API.md "Reconcile & lock — B6". Creator
// only: the ~20 manual confirmations per bet in one pass.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute, ApiError } from "@/lib/errors";
import { getBetOrThrow } from "@/lib/bets";
import { buildReconcileView, type ReconcileBet } from "@/lib/reconcile";

export const GET = withRoute(async (_req: Request, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  await assertRoomMember(prisma, user.id, bet.roomId);

  if (bet.creatorId !== user.id) {
    throw new ApiError("NOT_CREATOR", "Only the creator can reconcile this bet.");
  }

  const view = await buildReconcileView(bet as unknown as ReconcileBet, new Date());
  return NextResponse.json(view);
});
