import type { BetSummary, RoomDetail, RoomMember, RoomSummary, UserRef } from "@/types/api";

/**
 * Fixtures shaped exactly like `docs/API.md`'s JSON. Deleted at I1 — nothing here
 * should be imported outside `mocks/`.
 *
 * Written as a friend group rather than as Lorem Ipsum, because the design has to
 * survive real data: "Will Dave text his ex before Christmas?" at 390px, a name
 * that's one word, a room nobody's used yet. Placeholder data that's all the same
 * length hides exactly the bugs this is meant to catch.
 */

/* -------------------------------------------------------------------------- */
/* People                                                                      */
/* -------------------------------------------------------------------------- */

export const DAVE: UserRef & { email: string } = {
  id: "clx0user0001",
  name: "Dave",
  image: null,
  email: "dave@example.com",
};

const SAM: UserRef = { id: "clx0user0002", name: "Sam", image: null };
const PRIYA: UserRef = { id: "clx0user0003", name: "Priya", image: null };
const ARJUN: UserRef = { id: "clx0user0004", name: "Arjun", image: null };
const MEERA: UserRef = { id: "clx0user0005", name: "Meera", image: null };
const ROHIT: UserRef = { id: "clx0user0006", name: "Rohit Balasubramanian", image: null };

/** The signed-in user for every mocked screen. */
export const CURRENT_USER = DAVE;

/* -------------------------------------------------------------------------- */
/* Time                                                                        */
/* -------------------------------------------------------------------------- */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Relative to now, so the countdowns are always live and a demo never shows a bet
 * that closed in 2026. The real `serverTime` comes down with each response; this
 * stands in for the server's clock.
 */
const now = () => Date.now();
const at = (offsetMs: number) => new Date(now() + offsetMs).toISOString();

export const serverTime = () => new Date(now()).toISOString();

/* -------------------------------------------------------------------------- */
/* Rooms                                                                       */
/* -------------------------------------------------------------------------- */

export const ROOMS: RoomSummary[] = [
  {
    id: "clx0room0001",
    slug: "euros-2028",
    name: "Euros 2028",
    role: "ADMIN",
    memberCount: 18,
    openBetCount: 3,
    // Non-zero: this is the row that has to shout. Dave owes ₹2,000 somewhere in here.
    myOutstandingPaise: "200000",
    createdAt: at(-46 * DAY),
  },
  {
    id: "clx0room0002",
    slug: "random",
    name: "Random",
    role: "MEMBER",
    memberCount: 12,
    openBetCount: 1,
    myOutstandingPaise: "0",
    createdAt: at(-120 * DAY),
  },
  {
    id: "clx0room0003",
    slug: "office",
    name: "Office",
    role: "MEMBER",
    // A room that exists but nobody's put a bet up in — the empty state, reachable
    // by clicking rather than only by a `?mock=` flag.
    memberCount: 7,
    openBetCount: 0,
    myOutstandingPaise: "0",
    createdAt: at(-9 * DAY),
  },
];

export const ROOM_DETAIL: Record<string, Omit<RoomDetail, "serverTime">> = {
  "euros-2028": {
    id: "clx0room0001",
    slug: "euros-2028",
    name: "Euros 2028",
    role: "ADMIN",
    memberCount: 18,
    createdBy: DAVE,
    createdAt: at(-46 * DAY),
    openDisputeCount: 1,
  },
  random: {
    id: "clx0room0002",
    slug: "random",
    name: "Random",
    role: "MEMBER",
    memberCount: 12,
    createdBy: SAM,
    createdAt: at(-120 * DAY),
    // 0 for non-admins, always — API.md. Not "there are no disputes".
    openDisputeCount: 0,
  },
  office: {
    id: "clx0room0003",
    slug: "office",
    name: "Office",
    role: "MEMBER",
    memberCount: 7,
    createdBy: PRIYA,
    createdAt: at(-9 * DAY),
    openDisputeCount: 0,
  },
};

/** Invite tokens are opaque and admin-only to read — the slug alone can't join. */
export const INVITE_TOKENS: Record<string, string> = {
  "euros-2028": "8f3ca41d9e7b45a2b60c",
  random: "2b7e1f04c8d34a19f5ee",
  office: "c41a9d6b2f80e37c1ab5",
};

/* -------------------------------------------------------------------------- */
/* Members                                                                     */
/* -------------------------------------------------------------------------- */

export const MEMBERS: Record<string, RoomMember[]> = {
  "euros-2028": [
    { user: { ...DAVE }, role: "ADMIN", joinedAt: at(-46 * DAY) },
    {
      user: { ...SAM, email: "sam@example.com" },
      role: "ADMIN",
      joinedAt: at(-46 * DAY),
    },
    {
      user: { ...PRIYA, email: "priya@example.com" },
      role: "MEMBER",
      joinedAt: at(-45 * DAY),
    },
    {
      user: { ...ARJUN, email: "arjun@example.com" },
      role: "MEMBER",
      joinedAt: at(-44 * DAY),
    },
    {
      user: { ...MEERA, email: "meera@example.com" },
      role: "MEMBER",
      joinedAt: at(-30 * DAY),
    },
    {
      // A long name and a long address, on purpose: the row has to hold at 390px.
      user: { ...ROHIT, email: "rohit.balasubramanian@verylongdomain.example" },
      role: "MEMBER",
      joinedAt: at(-2 * DAY),
    },
  ],
  random: [
    { user: { ...SAM, email: "sam@example.com" }, role: "ADMIN", joinedAt: at(-120 * DAY) },
    { user: { ...DAVE }, role: "MEMBER", joinedAt: at(-118 * DAY) },
    { user: { ...MEERA, email: "meera@example.com" }, role: "MEMBER", joinedAt: at(-60 * DAY) },
  ],
  office: [
    { user: { ...PRIYA, email: "priya@example.com" }, role: "ADMIN", joinedAt: at(-9 * DAY) },
    { user: { ...DAVE }, role: "MEMBER", joinedAt: at(-8 * DAY) },
  ],
};

/* -------------------------------------------------------------------------- */
/* Bets                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Ordered the way API.md says the server orders them: live bets by `closesAt`
 * ascending, then finished ones by `resolvedAt` descending. The thing closing next
 * is the thing you care about.
 *
 * Deliberately spans statuses — F2's list row has to be legible for all of them,
 * and the chalk/ink rule has to hold across a list, not just on F3's screen.
 */
export const BETS: Record<string, BetSummary[]> = {
  "euros-2028": [
    {
      id: "clx0bet00001",
      roomSlug: "euros-2028",
      title: "Who wins the league?",
      status: "OPEN",
      creator: DAVE,
      outcomeCount: 4,
      bettorCount: 11,
      poolPaise: "4500000",
      provisional: true,
      opensAt: at(-2 * DAY),
      closesAt: at(38 * HOUR),
      reconcileBy: at(48 * HOUR),
      eventAt: at(4 * DAY),
      myOutstandingPaise: "200000",
      myStakePaise: "700000",
    },
    {
      id: "clx0bet00002",
      // The title F1 sized the display face for. If it wraps badly, that's a bug.
      title: "Will Dave text his ex before Christmas?",
      roomSlug: "euros-2028",
      status: "OPEN",
      creator: SAM,
      outcomeCount: 2,
      bettorCount: 14,
      poolPaise: "2800000",
      provisional: true,
      opensAt: at(-6 * DAY),
      closesAt: at(45 * MINUTE),
      reconcileBy: at(10 * HOUR),
      eventAt: null,
      // Not in this one — the row says so rather than showing a hollow ₹0.
      myOutstandingPaise: null,
      myStakePaise: null,
    },
    {
      id: "clx0bet00003",
      roomSlug: "euros-2028",
      title: "First goalscorer, Saturday",
      status: "CLOSED",
      creator: DAVE,
      outcomeCount: 6,
      bettorCount: 9,
      poolPaise: "1650000",
      provisional: true,
      opensAt: at(-4 * DAY),
      closesAt: at(-3 * HOUR),
      reconcileBy: at(7 * HOUR),
      eventAt: at(20 * HOUR),
      myOutstandingPaise: "0",
      myStakePaise: "300000",
    },
    {
      id: "clx0bet00004",
      roomSlug: "euros-2028",
      title: "Top scorer by January",
      status: "LOCKED",
      creator: PRIYA,
      outcomeCount: 3,
      bettorCount: 8,
      poolPaise: "3800000",
      // Locked: computed from CONFIRMED money, stored, never recomputed. Ink.
      provisional: false,
      opensAt: at(-12 * DAY),
      closesAt: at(-2 * DAY),
      reconcileBy: at(-30 * HOUR),
      eventAt: at(6 * DAY),
      myOutstandingPaise: "0",
      myStakePaise: "500000",
    },
    {
      id: "clx0bet00005",
      roomSlug: "euros-2028",
      title: "Does Arjun finish the marathon under 4h?",
      status: "DISPUTED",
      creator: SAM,
      outcomeCount: 2,
      bettorCount: 13,
      poolPaise: "5200000",
      provisional: false,
      opensAt: at(-20 * DAY),
      closesAt: at(-9 * DAY),
      reconcileBy: at(-8 * DAY),
      eventAt: at(-7 * DAY),
      myOutstandingPaise: "0",
      myStakePaise: "1000000",
    },
    {
      id: "clx0bet00006",
      roomSlug: "euros-2028",
      title: "Opening weekend clean sheets",
      status: "SETTLED",
      creator: DAVE,
      outcomeCount: 3,
      bettorCount: 10,
      poolPaise: "2400000",
      provisional: false,
      opensAt: at(-30 * DAY),
      closesAt: at(-24 * DAY),
      reconcileBy: at(-23 * DAY),
      eventAt: at(-22 * DAY),
      myOutstandingPaise: "0",
      myStakePaise: "400000",
    },
    {
      id: "clx0bet00007",
      roomSlug: "euros-2028",
      title: "Friendly vs Spain — result",
      status: "VOID",
      creator: MEERA,
      outcomeCount: 3,
      bettorCount: 6,
      poolPaise: "900000",
      provisional: false,
      opensAt: at(-40 * DAY),
      closesAt: at(-33 * DAY),
      reconcileBy: at(-32 * DAY),
      eventAt: at(-31 * DAY),
      myOutstandingPaise: "0",
      myStakePaise: "150000",
    },
  ],
  random: [
    {
      id: "clx0bet00010",
      roomSlug: "random",
      title: "Rain on Sunday?",
      status: "OPEN",
      creator: MEERA,
      outcomeCount: 2,
      bettorCount: 5,
      poolPaise: "125000",
      provisional: true,
      opensAt: at(-1 * DAY),
      closesAt: at(2 * DAY),
      reconcileBy: at(3 * DAY),
      eventAt: at(3 * DAY),
      myOutstandingPaise: null,
      myStakePaise: null,
    },
    {
      id: "clx0bet00011",
      roomSlug: "random",
      title: "Sam’s flight is late again",
      status: "RESOLVED",
      creator: SAM,
      outcomeCount: 2,
      bettorCount: 7,
      poolPaise: "350000",
      // RESOLVED is provisional: a winner exists, but the dispute window is open.
      provisional: true,
      opensAt: at(-8 * DAY),
      closesAt: at(-3 * DAY),
      reconcileBy: at(-2 * DAY),
      eventAt: at(-2 * DAY),
      myOutstandingPaise: "0",
      myStakePaise: "50000",
    },
  ],
  // Present and empty. A room with no bets should invite you to put one up.
  office: [],
};
