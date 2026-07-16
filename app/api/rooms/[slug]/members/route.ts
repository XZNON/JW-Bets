// GET /api/rooms/{slug}/members — docs/API.md "Rooms — B3".
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { getRoomBySlugOrThrow } from "@/lib/rooms";

export const GET = withRoute(async (_req: Request, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const user = await requireUser();
  const room = await getRoomBySlugOrThrow(slug);
  await assertRoomMember(prisma, user.id, room.id);

  const rows = await prisma.roomMember.findMany({
    where: { roomId: room.id },
    include: { user: { select: { id: true, name: true, image: true, email: true } } },
    orderBy: { joinedAt: "asc" },
  });

  return NextResponse.json({
    members: rows.map((row) => ({
      user: row.user,
      role: row.role,
      joinedAt: row.joinedAt.toISOString(),
    })),
  });
});
