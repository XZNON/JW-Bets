// GET/PATCH /api/bets/{betId} — docs/API.md "Bets — B4".
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute, ApiError } from "@/lib/errors";
import { buildBetDetail, getBetOrThrow, parseBetFields, parseOutcomes, type NormalizedBetFields } from "@/lib/bets";
import { effectiveStatus, type LifecycleBet } from "@/lib/lifecycle";

export const GET = withRoute(async (_req: Request, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);

  const now = new Date();
  const status = effectiveStatus(bet as unknown as LifecycleBet, now);
  if (status === "DRAFT" && bet.creatorId !== user.id) {
    // Terms aren't public until publish — a draft doesn't exist for anyone else.
    throw new ApiError("NOT_FOUND", "No such bet.");
  }

  const detail = await buildBetDetail(bet, user.id, membership.role === "ADMIN", now);
  return NextResponse.json(detail);
});

export const PATCH = withRoute(async (req: NextRequest, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);

  if (bet.creatorId !== user.id) {
    throw new ApiError("NOT_CREATOR", "Only the creator can edit this bet.");
  }

  const now = new Date();
  const status = effectiveStatus(bet as unknown as LifecycleBet, now);
  if (status !== "DRAFT") {
    throw new ApiError(
      "INVALID_TRANSITION",
      "Only a draft can be edited. Once money can move, the terms are frozen.",
    );
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const existing: NormalizedBetFields = {
    title: bet.title,
    description: bet.description,
    resolutionCriteria: bet.resolutionCriteria,
    upiId: bet.upiId,
    upiQrUrl: bet.upiQrUrl,
    rakeEnabled: bet.rakeEnabled,
    rakeBps: bet.rakeBps,
    opensAt: bet.opensAt,
    closesAt: bet.closesAt,
    reconcileBy: bet.reconcileBy,
    eventAt: bet.eventAt,
  };
  const fields = parseBetFields(body, existing);
  const outcomes = Object.prototype.hasOwnProperty.call(body, "outcomes") ? parseOutcomes(body.outcomes) : null;

  await prisma.$transaction(async (tx) => {
    await tx.bet.update({ where: { id: bet.id }, data: { ...fields } });

    if (outcomes) {
      await tx.outcome.deleteMany({ where: { betId: bet.id } });
      for (const outcome of outcomes) {
        await tx.outcome.create({ data: { betId: bet.id, label: outcome.label, sortOrder: outcome.sortOrder } });
      }
    }

    await tx.auditLog.create({
      data: { betId: bet.id, actorId: user.id, action: "BET_EDITED", payload: { fields: Object.keys(body) } },
    });
  });

  const updated = await getBetOrThrow(bet.id);
  const detail = await buildBetDetail(updated, user.id, membership.role === "ADMIN", now);
  return NextResponse.json(detail);
});
