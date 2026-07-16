/**
 * Room lookups and the DTO shapes docs/API.md promises for `GET /api/rooms` and
 * `GET /api/rooms/{slug}`. Shared so the list and detail endpoints compute
 * `openBetCount` / `myOutstandingPaise` / `openDisputeCount` the same way once.
 *
 * Bets, Positions, Contributions and Disputes aren't B3's to create (that's
 * B4-B7), but their tables exist from T0's schema, and the room contract already
 * promises aggregates over them — so these queries are correct on day one and just
 * return zeros until later tasks populate the rows.
 */

import { prisma } from "./db";
import { ApiError } from "./errors";
import { effectiveStatus, type LifecycleBet } from "./lifecycle";

export async function getRoomBySlug(slug: string) {
  return prisma.room.findUnique({ where: { slug } });
}

export async function getRoomBySlugOrThrow(slug: string) {
  const room = await getRoomBySlug(slug);
  if (!room) throw new ApiError("NOT_FOUND", "No such room.");
  return room;
}

export function baseSlugify(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    // Strip accents ("café" -> "cafe") that NFKD split into combining marks (U+0300-U+036F).
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return slug || "room";
}

/** URL-safe, unique, shareable straight into WhatsApp. Collisions get a `-2` suffix. */
export async function generateUniqueSlug(name: string): Promise<string> {
  const base = baseSlugify(name);
  let candidate = base;
  let suffix = 2;
  // 20-person friend group; a handful of rooms at most. A loop is plenty.
  while (await prisma.room.findUnique({ where: { slug: candidate }, select: { id: true } })) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

export async function countRoomMembers(roomId: string): Promise<number> {
  return prisma.roomMember.count({ where: { roomId } });
}

/** Bets currently effectively OPEN in this room — the clock-derived count, not the stored one. */
export async function countOpenBets(roomId: string, now: Date): Promise<number> {
  const bets = await prisma.bet.findMany({
    where: { roomId },
    select: { status: true, creatorId: true, opensAt: true, closesAt: true, reconcileBy: true },
  });
  return bets.filter((bet) => effectiveStatus(bet as LifecycleBet, now) === "OPEN").length;
}

/** Sum of this user's outstanding (PENDING+SENT, unconfirmed) money across the room's bets. */
export async function sumOutstandingForUser(roomId: string, userId: string): Promise<bigint> {
  const result = await prisma.contribution.aggregate({
    _sum: { amountPaise: true },
    where: {
      status: { in: ["PENDING", "SENT"] },
      position: { userId, bet: { roomId } },
    },
  });
  return result._sum.amountPaise ?? 0n;
}

export async function countOpenDisputes(roomId: string): Promise<number> {
  return prisma.dispute.count({ where: { status: "OPEN", bet: { roomId } } });
}

export interface RoomRow {
  id: string;
  slug: string;
  name: string;
  createdById: string;
  createdAt: Date;
}

/**
 * The `GET /api/rooms/{slug}` shape, shared with `POST /api/rooms/{slug}/join`
 * (docs/API.md: join returns the same shape). Caller has already asserted
 * membership — this just assembles the response.
 */
export async function buildRoomDetail(room: RoomRow, role: "MEMBER" | "ADMIN") {
  const [createdBy, memberCount, openDisputeCount] = await Promise.all([
    prisma.user.findUnique({ where: { id: room.createdById }, select: { id: true, name: true, image: true } }),
    countRoomMembers(room.id),
    role === "ADMIN" ? countOpenDisputes(room.id) : Promise.resolve(0),
  ]);

  return {
    id: room.id,
    slug: room.slug,
    name: room.name,
    role,
    memberCount,
    createdBy,
    createdAt: room.createdAt.toISOString(),
    openDisputeCount,
    serverTime: new Date().toISOString(),
  };
}
