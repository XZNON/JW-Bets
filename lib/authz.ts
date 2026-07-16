/**
 * The room authorization gate. EVERY room-scoped route calls one of these two
 * functions before it reads or writes anything — this is the thing that leaks
 * money data if it's wrong (docs/API.md: "a non-member must never learn a room's
 * bets or amounts").
 *
 * Takes a narrow, structural slice of the Prisma client (just `roomMember.findUnique`)
 * rather than the concrete `PrismaClient` type, so tests can pass an in-memory fake
 * instead of standing up a real database — the whole point of testing this file in
 * isolation.
 */

import { ApiError } from "./errors";
import type { RoomRole } from "./lifecycle";

export interface RoomMembershipRecord {
  role: RoomRole;
}

/** The subset of the Prisma client this module needs. `prisma` satisfies it as-is. */
export interface RoomMembershipStore {
  roomMember: {
    findUnique(args: {
      where: { roomId_userId: { roomId: string; userId: string } };
    }): Promise<RoomMembershipRecord | null>;
  };
}

/** Plain lookup, no throw — for callers that want to branch rather than deny. */
export async function getRoomMembership(
  db: RoomMembershipStore,
  userId: string,
  roomId: string,
): Promise<RoomMembershipRecord | null> {
  return db.roomMember.findUnique({
    where: { roomId_userId: { roomId, userId } },
  });
}

/**
 * Throws `FORBIDDEN` for anyone not in the room. Every room-scoped route starts
 * here — never a 404-shaped hint, never a partial payload, per docs/API.md.
 */
export async function assertRoomMember(
  db: RoomMembershipStore,
  userId: string,
  roomId: string,
): Promise<RoomMembershipRecord> {
  const membership = await getRoomMembership(db, userId, roomId);
  if (!membership) {
    throw new ApiError("FORBIDDEN", "You are not a member of this room.");
  }
  return membership;
}

/**
 * Membership first, admin second: a non-member gets `FORBIDDEN` (they shouldn't
 * learn the room exists in more detail than that), and only a member who isn't an
 * admin gets the more specific `NOT_ADMIN`.
 */
export async function assertRoomAdmin(
  db: RoomMembershipStore,
  userId: string,
  roomId: string,
): Promise<RoomMembershipRecord> {
  const membership = await assertRoomMember(db, userId, roomId);
  if (membership.role !== "ADMIN") {
    throw new ApiError("NOT_ADMIN", "Only a room admin can do this.");
  }
  return membership;
}
