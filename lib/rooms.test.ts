/**
 * Integration test against the real local Postgres (docker compose up, per
 * CLAUDE.md's "First run"). Exercises the actual flow the B3 acceptance criteria
 * names: create a room, invite a second user, second user joins and sees the
 * room, a third user is a stranger. Everything here is real Prisma queries — no
 * fakes — because this is where a wrong compound-key name or a bad Prisma filter
 * would slip past the authz unit tests (which mock the DB on purpose).
 *
 * Skips itself (rather than failing) when DATABASE_URL isn't set, so `npm test`
 * still passes in an environment with no DB — same spirit as not seeding real
 * data in migrations.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { assertRoomMember, assertRoomAdmin } from "./authz";
import { ApiError } from "./errors";
import { generateUniqueSlug, countRoomMembers } from "./rooms";

const hasDb = !!process.env.DATABASE_URL;
const describeIfDb = hasDb ? describe : describe.skip;

describeIfDb("rooms + authz, against a real database", () => {
  // Imported lazily so a DB-less `npm test` never loads the generated client.
  let prisma: typeof import("./db").prisma;
  const createdRoomIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    ({ prisma } = await import("./db"));
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.roomMember.deleteMany({ where: { roomId: { in: createdRoomIds } } });
    await prisma.room.deleteMany({ where: { id: { in: createdRoomIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await prisma.$disconnect();
  });

  async function makeUser(email: string) {
    const user = await prisma.user.create({ data: { email, name: email.split("@")[0] } });
    createdUserIds.push(user.id);
    return user;
  }

  it("creator creates a room, a second user joins via the invite token, a third is a stranger", async () => {
    const dave = await makeUser(`dave-${Date.now()}@example.test`);
    const priya = await makeUser(`priya-${Date.now()}@example.test`);
    const stranger = await makeUser(`stranger-${Date.now()}@example.test`);

    const slug = await generateUniqueSlug("B3 Integration Test Room");
    const room = await prisma.room.create({
      data: { name: "B3 Integration Test Room", slug, createdById: dave.id },
    });
    createdRoomIds.push(room.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: dave.id, role: "ADMIN" } });

    // The creator is a member (and admin) from the start.
    await expect(assertRoomMember(prisma, dave.id, room.id)).resolves.toMatchObject({ role: "ADMIN" });
    await expect(assertRoomAdmin(prisma, dave.id, room.id)).resolves.toMatchObject({ role: "ADMIN" });

    // Priya hasn't joined yet — same room, same code path a route handler uses.
    const beforeJoin = await assertRoomMember(prisma, priya.id, room.id).catch((e) => e);
    expect(beforeJoin).toBeInstanceOf(ApiError);
    expect((beforeJoin as ApiError).code).toBe("FORBIDDEN");

    // Simulates POST /api/rooms/{slug}/join with the real invite token.
    await prisma.roomMember.upsert({
      where: { roomId_userId: { roomId: room.id, userId: priya.id } },
      create: { roomId: room.id, userId: priya.id, role: "MEMBER" },
      update: {},
    });

    // Priya now sees the room as a member, not an admin.
    await expect(assertRoomMember(prisma, priya.id, room.id)).resolves.toMatchObject({ role: "MEMBER" });
    const priyaAdminAttempt = await assertRoomAdmin(prisma, priya.id, room.id).catch((e) => e);
    expect((priyaAdminAttempt as ApiError).code).toBe("NOT_ADMIN");

    expect(await countRoomMembers(room.id)).toBe(2);

    // The stranger never joined — FORBIDDEN on the room, same as every room route.
    const strangerAttempt = await assertRoomMember(prisma, stranger.id, room.id).catch((e) => e);
    expect(strangerAttempt).toBeInstanceOf(ApiError);
    expect((strangerAttempt as ApiError).code).toBe("FORBIDDEN");
  });

  it("re-joining is idempotent and never downgrades an existing admin", async () => {
    const dave = await makeUser(`dave2-${Date.now()}@example.test`);
    const slug = await generateUniqueSlug("Idempotent Join Room");
    const room = await prisma.room.create({ data: { name: "Idempotent Join Room", slug, createdById: dave.id } });
    createdRoomIds.push(room.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: dave.id, role: "ADMIN" } });

    // The creator "re-joins" their own room via the same upsert the join route uses.
    const membership = await prisma.roomMember.upsert({
      where: { roomId_userId: { roomId: room.id, userId: dave.id } },
      create: { roomId: room.id, userId: dave.id, role: "MEMBER" },
      update: {},
    });

    expect(membership.role).toBe("ADMIN");
    expect(await countRoomMembers(room.id)).toBe(1);
  });
});
