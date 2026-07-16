// PATCH /api/rooms/{slug}/members/{userId} — docs/API.md "Rooms — B3". Admin only.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomAdmin } from "@/lib/authz";
import { withRoute, ApiError } from "@/lib/errors";
import { getRoomBySlugOrThrow } from "@/lib/rooms";

interface PatchBody {
  role?: unknown;
}

export const PATCH = withRoute(
  async (req: NextRequest, { params }: { params: Promise<{ slug: string; userId: string }> }) => {
    const { slug, userId: targetUserId } = await params;
    const actor = await requireUser();
    const room = await getRoomBySlugOrThrow(slug);
    await assertRoomAdmin(prisma, actor.id, room.id);

    const body = (await req.json().catch(() => ({}))) as PatchBody;
    const role = body.role;
    if (role !== "MEMBER" && role !== "ADMIN") {
      throw new ApiError("VALIDATION_FAILED", "role must be MEMBER or ADMIN.", {
        fields: { role: "Must be MEMBER or ADMIN." },
      });
    }

    const target = await prisma.roomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId: targetUserId } },
    });
    if (!target) {
      throw new ApiError("NOT_FOUND", "That user isn't a member of this room.");
    }

    if (target.role === "ADMIN" && role === "MEMBER") {
      // A room with no admin has nobody left to resolve a dispute. Guards every
      // demotion that would zero out the room's admins, not just self-demotion —
      // the invariant docs/API.md names ("last admin may not demote themselves")
      // is the common trigger, but the failure mode is the same either way.
      const otherAdminCount = await prisma.roomMember.count({
        where: { roomId: room.id, role: "ADMIN", userId: { not: targetUserId } },
      });
      if (otherAdminCount === 0) {
        throw new ApiError(
          "VALIDATION_FAILED",
          "This is the room's last admin. Promote someone else first.",
          { fields: { role: "Cannot demote the last admin." } },
        );
      }
    }

    const updated = await prisma.roomMember.update({
      where: { roomId_userId: { roomId: room.id, userId: targetUserId } },
      data: { role },
      include: { user: { select: { id: true, name: true, image: true, email: true } } },
    });

    return NextResponse.json({
      user: updated.user,
      role: updated.role,
      joinedAt: updated.joinedAt.toISOString(),
    });
  },
);
