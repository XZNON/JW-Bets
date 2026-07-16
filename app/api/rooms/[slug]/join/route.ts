// POST /api/rooms/{slug}/join — docs/API.md "Rooms — B3".
//
// Idempotent: joining twice is a no-op, not an error. The upsert's `update: {}`
// is deliberate — re-joining must never downgrade an existing ADMIN back to MEMBER.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { withRoute, ApiError } from "@/lib/errors";
import { getRoomBySlugOrThrow, buildRoomDetail } from "@/lib/rooms";

interface JoinBody {
  token?: unknown;
}

export const POST = withRoute(async (req: NextRequest, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const user = await requireUser();
  const room = await getRoomBySlugOrThrow(slug);

  const body = (await req.json().catch(() => ({}))) as JoinBody;
  const token = typeof body.token === "string" ? body.token : "";
  if (!token || token !== room.inviteToken) {
    throw new ApiError("FORBIDDEN", "This invite link is invalid or has expired.");
  }

  const membership = await prisma.roomMember.upsert({
    where: { roomId_userId: { roomId: room.id, userId: user.id } },
    create: { roomId: room.id, userId: user.id, role: "MEMBER" },
    update: {},
  });

  return NextResponse.json(await buildRoomDetail(room, membership.role));
});
