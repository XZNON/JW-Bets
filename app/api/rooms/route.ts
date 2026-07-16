// GET/POST /api/rooms — docs/API.md "Rooms — B3".
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { withRoute, ApiError } from "@/lib/errors";
import { generateUniqueSlug, countRoomMembers, countOpenBets, sumOutstandingForUser, buildRoomDetail } from "@/lib/rooms";

export const GET = withRoute(async () => {
  const user = await requireUser();
  const now = new Date();

  const memberships = await prisma.roomMember.findMany({
    where: { userId: user.id },
    include: { room: true },
    orderBy: { room: { createdAt: "asc" } },
  });

  const rooms = await Promise.all(
    memberships.map(async (membership) => {
      const [memberCount, openBetCount, myOutstandingPaise] = await Promise.all([
        countRoomMembers(membership.roomId),
        countOpenBets(membership.roomId, now),
        sumOutstandingForUser(membership.roomId, user.id),
      ]);

      return {
        id: membership.room.id,
        slug: membership.room.slug,
        name: membership.room.name,
        role: membership.role,
        memberCount,
        openBetCount,
        myOutstandingPaise: myOutstandingPaise.toString(),
        createdAt: membership.room.createdAt.toISOString(),
      };
    }),
  );

  return NextResponse.json({ rooms });
});

interface CreateRoomBody {
  name?: unknown;
}

export const POST = withRoute(async (req: NextRequest) => {
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as CreateRoomBody;

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 60) {
    throw new ApiError("VALIDATION_FAILED", "Give the room a name, up to 60 characters.", {
      fields: { name: !name ? "Required." : "Must be 60 characters or fewer." },
    });
  }

  const slug = await generateUniqueSlug(name);

  const room = await prisma.$transaction(async (tx) => {
    const created = await tx.room.create({
      data: { name, slug, createdById: user.id },
    });
    await tx.roomMember.create({
      data: { roomId: created.id, userId: user.id, role: "ADMIN" },
    });
    return created;
  });

  return NextResponse.json(await buildRoomDetail(room, "ADMIN"), { status: 201 });
});
