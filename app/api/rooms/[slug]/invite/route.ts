// GET /api/rooms/{slug}/invite — docs/API.md "Rooms — B3". Admin only.
//
// Resolves "What T0 did not decide" #2: the invite is a token (`Room.inviteToken`),
// not the bare slug — see the comment on that column in schema.prisma. Reading this
// endpoint is gated exactly like everything else (assertRoomAdmin), so only an
// admin can mint the link that hands out membership.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomAdmin } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { getRoomBySlugOrThrow } from "@/lib/rooms";

export const GET = withRoute(async (req: Request, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const user = await requireUser();
  const room = await getRoomBySlugOrThrow(slug);
  await assertRoomAdmin(prisma, user.id, room.id);

  const origin = new URL(req.url).origin;
  const url = `${origin}/rooms/${room.slug}/join?token=${room.inviteToken}`;

  return NextResponse.json({ url });
});
