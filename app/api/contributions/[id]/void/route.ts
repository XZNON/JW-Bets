// POST /api/contributions/{id}/void — docs/API.md "Reconcile & lock — B6".
// PENDING | SENT -> VOID. Creator only, during CLOSED. "They said they sent it,
// they didn't." Does not touch sibling contributions on the same position.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { getBetOrThrow } from "@/lib/bets";
import { voidContribution, buildReconcileView, type ReconcileBet } from "@/lib/reconcile";

export const POST = withRoute(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requireUser();

  const now = new Date();
  const { contribution, betId } = await voidContribution(id, user.id, now);

  const bet = await getBetOrThrow(betId);
  await assertRoomMember(prisma, user.id, bet.roomId);
  const view = await buildReconcileView(bet as unknown as ReconcileBet, now);

  return NextResponse.json({ contribution, totals: view.totals });
});
