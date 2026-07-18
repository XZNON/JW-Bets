// GET /api/rooms/{slug}/members/{userId}/reputation — docs/API.md "Leaderboard &
// history — B8". Creator reputation: the only enforcement the app has, surfaced where
// someone decides whether to bet into a creator's pool. Member-gated; target must be one.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember, getRoomMembership } from "@/lib/authz";
import { withRoute, ApiError } from "@/lib/errors";
import { getRoomBySlugOrThrow } from "@/lib/rooms";
import { computeReputation, getCreatorBetFacts, getCreatorReputationCounts } from "@/lib/stats";

export const GET = withRoute(
  async (_req: Request, { params }: { params: Promise<{ slug: string; userId: string }> }) => {
    const { slug, userId: targetUserId } = await params;
    const user = await requireUser();
    const room = await getRoomBySlugOrThrow(slug);
    await assertRoomMember(prisma, user.id, room.id);

    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, name: true, image: true },
    });
    const membership = await getRoomMembership(prisma, targetUserId, room.id);
    if (!target || !membership) {
      throw new ApiError("NOT_FOUND", "That user isn't a member of this room.");
    }

    const [createdBets, { disputes, outstandingPayoutCount }] = await Promise.all([
      getCreatorBetFacts(room.id, targetUserId),
      getCreatorReputationCounts(room.id, targetUserId),
    ]);

    const stats = computeReputation(createdBets, disputes, outstandingPayoutCount);

    return NextResponse.json({ user: target, ...stats });
  },
);
