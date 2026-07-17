// POST /api/disputes/{id}/resolve — docs/API.md "Disputes — B7". UPHELD -> VOID +
// refund; REJECTED -> back to RESOLVED, window expires immediately either way.
//
// Deliberately assertRoomMember here, NOT assertRoomAdmin: assertRoomAdmin throws
// NOT_ADMIN before the lifecycle's creator-check can throw BET_DISPUTED, which would
// give a creator who isn't an admin "only an admin can do this" instead of "someone
// other than you has to settle it" — and it would move the adjudication rule (creator
// barred even as an admin) out of the one file that owns and tests it, lib/lifecycle.ts.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { buildBetDetail, getBetOrThrow } from "@/lib/bets";
import {
  resolveDispute,
  getDisputeOrThrow,
  parseDecision,
  parseNote,
  toDisputeDto,
  type ResolveDisputeBet,
} from "@/lib/disputes";

export const POST = withRoute(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requireUser();
  const dispute = await getDisputeOrThrow(id);
  const membership = await assertRoomMember(prisma, user.id, dispute.bet.roomId);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const decision = parseDecision(body.decision);
  const note = parseNote(body.note);

  const now = new Date();
  await resolveDispute(
    dispute.bet as unknown as ResolveDisputeBet,
    dispute,
    decision,
    note,
    { userId: user.id, roomRole: membership.role },
    now,
  );

  const updatedDispute = await getDisputeOrThrow(dispute.id);
  const updatedBet = await getBetOrThrow(dispute.betId);
  const detail = await buildBetDetail(updatedBet, user.id, membership.role === "ADMIN", now);

  return NextResponse.json({ dispute: toDisputeDto(updatedDispute), bet: detail });
});
