// POST /api/bets/{betId}/contributions/confirm — docs/API.md "Reconcile & lock — B6".
// Bulk confirm, because twenty taps is the whole problem: a 200 with a failed[]
// array, never a rollback of the other nineteen.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute, ApiError } from "@/lib/errors";
import { getBetOrThrow } from "@/lib/bets";
import { buildReconcileView, confirmContributionsBulk, type ReconcileBet } from "@/lib/reconcile";

export const POST = withRoute(async (req: NextRequest, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  await assertRoomMember(prisma, user.id, bet.roomId);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const contributionIds = Array.isArray(body.contributionIds)
    ? body.contributionIds.filter((id): id is string => typeof id === "string")
    : [];
  if (contributionIds.length === 0) {
    throw new ApiError("VALIDATION_FAILED", "contributionIds must be a non-empty array.", {
      fields: { contributionIds: "Required, non-empty array of strings." },
    });
  }

  const now = new Date();
  const { confirmed, failed } = await confirmContributionsBulk(contributionIds, user.id, now);

  const view = await buildReconcileView(bet as unknown as ReconcileBet, now);
  return NextResponse.json({ confirmed, failed, totals: view.totals });
});
