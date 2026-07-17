// POST /api/bets/{betId}/resolve — docs/API.md "Resolve & payouts — B6". LOCKED ->
// RESOLVED, creator only. Provisional: opens the dispute window.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute, ApiError } from "@/lib/errors";
import { buildBetDetail, getBetOrThrow } from "@/lib/bets";
import { resolveBet, type ResolveBet } from "@/lib/payouts";

export const POST = withRoute(async (req: NextRequest, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const winningOutcomeId = typeof body.winningOutcomeId === "string" ? body.winningOutcomeId : "";
  if (!winningOutcomeId) {
    throw new ApiError("VALIDATION_FAILED", "winningOutcomeId is required.", {
      fields: { winningOutcomeId: "Required." },
    });
  }

  const now = new Date();
  await resolveBet(
    bet as unknown as ResolveBet,
    winningOutcomeId,
    { userId: user.id, roomRole: membership.role },
    now,
  );

  const updated = await getBetOrThrow(bet.id);
  const detail = await buildBetDetail(updated, user.id, membership.role === "ADMIN", now);
  return NextResponse.json(detail);
});
