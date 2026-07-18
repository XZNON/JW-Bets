// GET /api/rooms/{slug}/history — docs/API.md "Leaderboard & history — B8".
// One entry per position on a SETTLED bet. ?userId (defaults to caller; any member
// may view any member — the room is fully open), ?cursor, ?limit (default 20, max 50).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember, getRoomMembership } from "@/lib/authz";
import { withRoute, ApiError } from "@/lib/errors";
import { getRoomBySlugOrThrow } from "@/lib/rooms";
import { computeHistory, getUserSettledBetFactsPage, toHistoryEntryDto } from "@/lib/stats";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

function parseLimit(raw: string | null): number {
  if (!raw) return DEFAULT_LIMIT;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_LIMIT;
  return Math.min(n, MAX_LIMIT);
}

export const GET = withRoute(async (req: NextRequest, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const user = await requireUser();
  const room = await getRoomBySlugOrThrow(slug);
  await assertRoomMember(prisma, user.id, room.id);

  const targetUserId = req.nextUrl.searchParams.get("userId") ?? user.id;
  // Any member may view any member's history; a non-member target is NOT_FOUND (never
  // a hint that the id exists elsewhere).
  if (targetUserId !== user.id) {
    const targetMembership = await getRoomMembership(prisma, targetUserId, room.id);
    if (!targetMembership) throw new ApiError("NOT_FOUND", "That user isn't a member of this room.");
  }

  const limit = parseLimit(req.nextUrl.searchParams.get("limit"));
  const cursor = req.nextUrl.searchParams.get("cursor");

  const { bets, nextCursor } = await getUserSettledBetFactsPage(room.id, targetUserId, limit, cursor);
  const entries = computeHistory(bets, targetUserId);

  return NextResponse.json({ entries: entries.map(toHistoryEntryDto), nextCursor });
});
