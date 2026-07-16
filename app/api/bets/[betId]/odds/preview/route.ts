// POST /api/bets/{betId}/odds/preview — docs/API.md "Contributions — B5".
// Wraps previewOdds() from lib/pool.ts. Pure read, no writes, safe on every keystroke.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { getBetOrThrow } from "@/lib/bets";
import { buildOddsPreview, parseAmountPaise, parseOutcomeId, type ContributionBet } from "@/lib/contributions";

export const POST = withRoute(async (req: NextRequest, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  await assertRoomMember(prisma, user.id, bet.roomId);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const outcomeId = parseOutcomeId(body.outcomeId);
  const amountPaise = parseAmountPaise(body.amountPaise);

  const preview = await buildOddsPreview(bet as unknown as ContributionBet, user.id, outcomeId, amountPaise, new Date());
  return NextResponse.json(preview);
});
