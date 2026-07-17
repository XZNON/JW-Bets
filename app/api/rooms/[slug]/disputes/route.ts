// GET /api/rooms/{slug}/disputes — docs/API.md "Disputes — B7". The admin queue.
// Admin only. ?status=OPEN (default) | UPHELD | REJECTED | all.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomAdmin } from "@/lib/authz";
import { withRoute, ApiError } from "@/lib/errors";
import { getRoomBySlugOrThrow } from "@/lib/rooms";
import { parseLockedOdds } from "@/lib/pool";
import { toDisputeDto } from "@/lib/disputes";

const VALID_STATUSES = ["OPEN", "UPHELD", "REJECTED", "all"];

export const GET = withRoute(async (req: NextRequest, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const user = await requireUser();
  const room = await getRoomBySlugOrThrow(slug);
  await assertRoomAdmin(prisma, user.id, room.id);

  const statusParam = req.nextUrl.searchParams.get("status") ?? "OPEN";
  if (!VALID_STATUSES.includes(statusParam)) {
    throw new ApiError("VALIDATION_FAILED", "status must be OPEN, UPHELD, REJECTED, or all.", {
      fields: { status: `Must be one of ${VALID_STATUSES.join(", ")}.` },
    });
  }

  const disputes = await prisma.dispute.findMany({
    where: {
      bet: { roomId: room.id },
      ...(statusParam === "all" ? {} : { status: statusParam as "OPEN" | "UPHELD" | "REJECTED" }),
    },
    include: {
      raisedBy: { select: { id: true, name: true, image: true } },
      resolvedBy: { select: { id: true, name: true, image: true } },
      bet: {
        select: {
          id: true,
          title: true,
          resolutionCriteria: true,
          lockedOdds: true,
          winningOutcomeId: true,
          creator: { select: { id: true, name: true, image: true } },
          outcomes: { select: { id: true, label: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // These bets are all post-lock; the stored odds are the ones that were true.
  // Never recompute. The criteria ship deliberately — it's the document being
  // adjudicated against.
  const rows = disputes.map((d) => {
    const winningOutcome = d.bet.outcomes.find((o) => o.id === d.bet.winningOutcomeId) ?? null;
    const poolPaise = d.bet.lockedOdds != null ? parseLockedOdds(d.bet.lockedOdds).poolPaise : "0";
    return {
      dispute: toDisputeDto(d),
      bet: {
        id: d.bet.id,
        title: d.bet.title,
        resolutionCriteria: d.bet.resolutionCriteria,
        winningOutcome: winningOutcome ? { id: winningOutcome.id, label: winningOutcome.label } : null,
        poolPaise,
        creator: d.bet.creator,
      },
    };
  });

  return NextResponse.json({ disputes: rows });
});
