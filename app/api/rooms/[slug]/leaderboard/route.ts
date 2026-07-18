// GET /api/rooms/{slug}/leaderboard — docs/API.md "Leaderboard & history — B8".
// Per-user P&L over SETTLED bets only. Every room member appears (zeros if idle).
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { getRoomBySlugOrThrow } from "@/lib/rooms";
import { computeLeaderboard, getSettledBetFacts, toLeaderboardRowDto } from "@/lib/stats";

export const GET = withRoute(async (_req: Request, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const user = await requireUser();
  const room = await getRoomBySlugOrThrow(slug);
  await assertRoomMember(prisma, user.id, room.id);

  const [bets, memberRows] = await Promise.all([
    getSettledBetFacts(room.id),
    prisma.roomMember.findMany({
      where: { roomId: room.id },
      include: { user: { select: { id: true, name: true, image: true } } },
    }),
  ]);

  const rows = computeLeaderboard(
    bets,
    memberRows.map((m) => m.user),
  );

  return NextResponse.json({
    rows: rows.map(toLeaderboardRowDto),
    generatedAt: new Date().toISOString(),
  });
});
