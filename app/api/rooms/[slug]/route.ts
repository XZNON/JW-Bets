// GET /api/rooms/{slug} — docs/API.md "Rooms — B3".
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { getRoomBySlugOrThrow, buildRoomDetail } from "@/lib/rooms";

export const GET = withRoute(async (_req: Request, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const user = await requireUser();
  const room = await getRoomBySlugOrThrow(slug);
  const membership = await assertRoomMember(prisma, user.id, room.id);

  return NextResponse.json(await buildRoomDetail(room, membership.role));
});
