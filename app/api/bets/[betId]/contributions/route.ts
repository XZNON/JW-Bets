// POST /api/bets/{betId}/contributions — docs/API.md "Contributions — B5".
// Put money in, or top up. Never mutates an existing Contribution row.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { getBetOrThrow, buildBetDetail } from "@/lib/bets";
import {
  getBetPositions,
  parseAmountPaise,
  parseOutcomeId,
  placeContribution,
  toContributionDto,
  toPositionDto,
  type ContributionBet,
} from "@/lib/contributions";

export const POST = withRoute(async (req: NextRequest, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const outcomeId = parseOutcomeId(body.outcomeId);
  const amountPaise = parseAmountPaise(body.amountPaise);

  const now = new Date();
  const { contributionId, positionId } = await placeContribution(bet as unknown as ContributionBet, user.id, outcomeId, amountPaise, now);

  const positions = await getBetPositions(bet.id);
  const position = positions.find((p) => p.id === positionId)!;
  const contribution = position.contributions.find((c) => c.id === contributionId)!;

  const updatedBet = await getBetOrThrow(bet.id);
  const detail = await buildBetDetail(updatedBet, user.id, membership.role === "ADMIN", now);

  return NextResponse.json(
    {
      contribution: toContributionDto(contribution),
      position: toPositionDto(position),
      bet: detail,
    },
    { status: 201 },
  );
});
