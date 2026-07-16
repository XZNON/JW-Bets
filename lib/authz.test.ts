import { describe, it, expect, vi } from "vitest";
import { assertRoomMember, assertRoomAdmin, getRoomMembership, type RoomMembershipStore } from "./authz";
import { ApiError } from "./errors";

/** An in-memory fake standing in for `prisma.roomMember` — no DB needed to trust this file. */
function fakeStore(rows: Record<string, Record<string, { role: "MEMBER" | "ADMIN" }>>): RoomMembershipStore {
  return {
    roomMember: {
      findUnique: vi.fn(async ({ where: { roomId_userId } }) => {
        const { roomId, userId } = roomId_userId;
        return rows[roomId]?.[userId] ?? null;
      }),
    },
  };
}

const ROOM = "room-1";

describe("getRoomMembership", () => {
  it("returns the membership row for a member", async () => {
    const db = fakeStore({ [ROOM]: { dave: { role: "MEMBER" } } });
    await expect(getRoomMembership(db, "dave", ROOM)).resolves.toEqual({ role: "MEMBER" });
  });

  it("returns null for a non-member, rather than throwing", async () => {
    const db = fakeStore({ [ROOM]: { dave: { role: "MEMBER" } } });
    await expect(getRoomMembership(db, "stranger", ROOM)).resolves.toBeNull();
  });
});

describe("assertRoomMember", () => {
  it("resolves with the membership for a member", async () => {
    const db = fakeStore({ [ROOM]: { dave: { role: "MEMBER" } } });
    await expect(assertRoomMember(db, "dave", ROOM)).resolves.toEqual({ role: "MEMBER" });
  });

  it("resolves for an admin too — membership, not role, is the question", async () => {
    const db = fakeStore({ [ROOM]: { priya: { role: "ADMIN" } } });
    await expect(assertRoomMember(db, "priya", ROOM)).resolves.toEqual({ role: "ADMIN" });
  });

  it("throws FORBIDDEN for a non-member — never NOT_FOUND, never a partial payload", async () => {
    const db = fakeStore({ [ROOM]: { dave: { role: "MEMBER" } } });
    const err = await assertRoomMember(db, "stranger", ROOM).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("FORBIDDEN");
  });

  it("throws FORBIDDEN for a member of a DIFFERENT room — the classic cross-room leak", async () => {
    const db = fakeStore({
      [ROOM]: { dave: { role: "MEMBER" } },
      "room-2": { priya: { role: "ADMIN" } },
    });
    const err = await assertRoomMember(db, "priya", ROOM).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("FORBIDDEN");
  });

  it("throws FORBIDDEN for a room that doesn't exist in the store at all", async () => {
    const db = fakeStore({});
    const err = await assertRoomMember(db, "dave", "no-such-room").catch((e) => e);
    expect((err as ApiError).code).toBe("FORBIDDEN");
  });
});

describe("assertRoomAdmin", () => {
  it("resolves for an admin", async () => {
    const db = fakeStore({ [ROOM]: { priya: { role: "ADMIN" } } });
    await expect(assertRoomAdmin(db, "priya", ROOM)).resolves.toEqual({ role: "ADMIN" });
  });

  it("throws NOT_ADMIN for a plain member — more specific than FORBIDDEN once membership is confirmed", async () => {
    const db = fakeStore({ [ROOM]: { dave: { role: "MEMBER" } } });
    const err = await assertRoomAdmin(db, "dave", ROOM).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("NOT_ADMIN");
  });

  it("throws FORBIDDEN, not NOT_ADMIN, for a non-member — membership is checked first", async () => {
    const db = fakeStore({ [ROOM]: { dave: { role: "MEMBER" } } });
    const err = await assertRoomAdmin(db, "stranger", ROOM).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("FORBIDDEN");
  });
});
