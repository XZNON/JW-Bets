import { previewOdds, type ContributionStatus, type PoolContribution } from "@/lib/pool";
import { ApiError } from "@/types/api";
import type {
  BetDetail,
  BetsResponse,
  InviteResponse,
  MarkSentResponse,
  MembersResponse,
  OddsPreview,
  PlaceContributionResponse,
  RoomDetail,
  RoomsResponse,
  RoomSummary,
  SessionResponse,
} from "@/types/api";
import {
  appendContribution,
  BET_DETAIL,
  BETS,
  CURRENT_USER,
  emptyBetDetail,
  findMockContribution,
  INVITE_TOKENS,
  lockingBetDetail,
  markSeedContributionSent,
  MEMBERS,
  ROOM_DETAIL,
  ROOMS,
  serverTime,
} from "./data";

/**
 * The mock API. **This module is the seam.**
 *
 * F2 runs in parallel with B3, so it builds against `docs/API.md` rather than
 * against real endpoints (TASKS.md: "Frontend mocks docs/API.md; don't wait for
 * real endpoints"). Every screen imports from here and nowhere else.
 *
 * **I1's job is to replace the *body* of each function with a `fetch`, and keep
 * every signature.** They're already the right shape for it: each returns the exact
 * JSON from API.md, and each rejects with an `ApiError` carrying the contract's
 * `code` — which is what screens branch on. If you find yourself changing a
 * signature at I1, the contract and the code have drifted; fix the one that's
 * wrong and say which it was.
 *
 * Deliberately *not* under `lib/` — that's backend-owned (TASKS.md), and the whole
 * point of the parallel-session split is that these two directories never collide.
 */

/* -------------------------------------------------------------------------- */
/* Scenarios                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Every screen's non-happy states are reachable in a browser with `?mock=…`,
 * without a database and without editing code. Acceptance for F2 is that loading,
 * empty and error are *designed* — which means they have to be reviewable, and a
 * state you can only reach by commenting out a line doesn't get reviewed.
 *
 * Real responses ignore this entirely: at I1 the param stops being read and the
 * states are driven by the actual network.
 */
export type MockScenario = "ok" | "loading" | "empty" | "error";

export function asScenario(value: string | null | undefined): MockScenario {
  return value === "loading" || value === "empty" || value === "error" ? value : "ok";
}

/**
 * `getBet` alone adds a fifth state: `locking`, F3's rehearsal for the CLOSED →
 * LOCKED reveal. It isn't part of `MockScenario` because no other screen has a
 * transition to rehearse — folding it in there would make every other `?mock=`
 * consumer handle a branch that can never apply to it.
 *
 * `closing` is F4's own rehearsal, added the same way: a bet that's OPEN today
 * with a ~25s countdown, so the late-bet path (§6 of F4's brief) is reachable in
 * a browser. F3 needs zero changes for it — it renders an OPEN bet with a short
 * countdown, which is an honest thing for it to render. A third exception here
 * means the type needs rethinking rather than a fourth being bolted on.
 */
export type BetMockScenario = MockScenario | "locking" | "closing";

export function asBetScenario(value: string | null | undefined): BetMockScenario {
  return value === "locking" || value === "closing" ? value : asScenario(value);
}

/** Never resolves. Stands in for a request in flight, so the skeleton stays up. */
const HANG = new Promise<never>(() => {});

/**
 * Enough latency that the loading state actually renders during a click-through.
 * A mock that resolves instantly makes every skeleton dead code you never looked at.
 */
const LATENCY_MS = 420;

function delay<T>(value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
}

function fail(scenario: MockScenario): Promise<never> | null {
  if (scenario === "loading") return HANG;
  if (scenario === "error") {
    return new Promise((_, reject) =>
      setTimeout(
        () =>
          reject(
            new ApiError({
              code: "NOT_FOUND",
              // API.md: `message` is human-readable and safe to show. The error
              // states render this verbatim rather than inventing their own copy.
              message: "We couldn’t reach the book. Check your connection and try again.",
            })
          ),
        LATENCY_MS
      )
    );
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Mutable state                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Rooms created or joined during a session, so the click-through is real: create a
 * room and it's in the switcher; join by token and the room opens. Resets on reload
 * — it's a mock, not a database, and pretending otherwise would be the lie.
 */
const created: RoomSummary[] = [];
const joined = new Set<string>();

/**
 * The room list is chrome — the shell's switcher renders it on every screen — so a
 * mutation has to reach a component that didn't perform it. Without this, you create
 * a room, land in it, and the header still says "Pick a room".
 *
 * At I1 this goes away rather than getting ported: `app/rooms/layout.tsx` becomes a
 * server component, and a `router.refresh()` after the mutation re-renders it from
 * the database. This is the client-only mock standing in for that.
 */
let roomsRevision = 0;
const roomListeners = new Set<() => void>();

export function subscribeRooms(cb: () => void): () => void {
  roomListeners.add(cb);
  return () => {
    roomListeners.delete(cb);
  };
}

export function getRoomsRevision(): number {
  return roomsRevision;
}

/** Stable across SSR — a snapshot that changed per call would loop the render. */
export function getRoomsRevisionServer(): number {
  return 0;
}

function roomsChanged() {
  roomsRevision += 1;
  for (const cb of roomListeners) cb();
}

/** Mirrors the server's slugify: URL-safe, unique, collisions get a suffix. */
function slugify(name: string): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "room";

  const taken = new Set([...ROOMS, ...created].map((r) => r.slug));
  if (!taken.has(base)) return base;

  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

function allRooms(): RoomSummary[] {
  return [...created, ...ROOMS];
}

/* -------------------------------------------------------------------------- */
/* Auth                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * `GET /api/auth/session`. Signed out is a **200 with `user: null`**, not a 401 —
 * asking "who am I" is always legal (API.md).
 *
 * The mock is always signed in, because F2's screens are the signed-in ones. The
 * signed-out shell is exercised at `/signin` and in the kitchen sink.
 */
export async function getSession(scenario: MockScenario = "ok"): Promise<SessionResponse> {
  const f = fail(scenario);
  if (f) return f;
  return delay({
    user: scenario === "empty" ? null : CURRENT_USER,
    serverTime: serverTime(),
  });
}

/**
 * `POST /api/auth/signin/email` — Auth.js-managed; at I1 this becomes
 * `signIn("email", { email, callbackUrl })` from the Auth.js client, not a
 * hand-rolled fetch (API.md).
 *
 * It resolves the same way whether or not the address is on the books. That's not
 * mock laziness — the contract says the UI "never learns whether the address
 * existed, and must not imply it did", so there is no branch to write.
 *
 * `callbackUrl` is unused by the mock but part of the signature, because it's the
 * whole point of the flow: the link in the email has to land you back where you
 * were sent (an invite, usually), not on a generic home screen. Dropping it here
 * would leave I1 to notice the omission, and it'd notice it as a bug report.
 */
export async function signInWithEmail(email: string, callbackUrl: string): Promise<void> {
  if (!isPlausibleEmail(email)) {
    // The one thing it *does* reject: a malformed address, which is a typo, not a
    // disclosure. API.md returns VALIDATION_FAILED with details.fields.
    throw new ApiError({
      code: "VALIDATION_FAILED",
      message: "That doesn’t look like an email address.",
      details: { fields: { email: "That doesn’t look like an email address." } },
    });
  }
  void callbackUrl;
  return delay(undefined);
}

/**
 * Shape only — the server does the real check, and this must never be strict enough
 * to reject a valid address. A wrong regex here locks a real person out of their
 * own book, which is a far worse failure than letting a typo through to an email
 * that never arrives.
 */
function isPlausibleEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/* -------------------------------------------------------------------------- */
/* Rooms                                                                       */
/* -------------------------------------------------------------------------- */

/** `GET /api/rooms` — rooms I'm in. */
export async function listRooms(scenario: MockScenario = "ok"): Promise<RoomsResponse> {
  const f = fail(scenario);
  if (f) return f;
  return delay({ rooms: scenario === "empty" ? [] : allRooms() });
}

/** `POST /api/rooms` — the creator becomes its first member, with role ADMIN. */
export async function createRoom(name: string): Promise<RoomDetail> {
  const trimmed = name.trim();

  if (!trimmed || trimmed.length > 60) {
    throw new ApiError({
      code: "VALIDATION_FAILED",
      message: !trimmed ? "Give the room a name." : "That name’s too long — 60 characters max.",
      details: {
        fields: {
          name: !trimmed ? "Give the room a name." : "60 characters max.",
        },
      },
    });
  }

  // The client does not send a slug — the server derives it (API.md).
  const slug = slugify(trimmed);
  const createdAt = serverTime();

  created.unshift({
    id: `clx0room${Math.random().toString(36).slice(2, 8)}`,
    slug,
    name: trimmed,
    role: "ADMIN",
    memberCount: 1,
    openBetCount: 0,
    myOutstandingPaise: "0",
    createdAt,
  });
  BETS[slug] = [];
  MEMBERS[slug] = [{ user: { ...CURRENT_USER }, role: "ADMIN", joinedAt: createdAt }];
  INVITE_TOKENS[slug] = Math.random().toString(36).slice(2).padEnd(20, "0").slice(0, 20);
  ROOM_DETAIL[slug] = {
    id: created[0].id,
    slug,
    name: trimmed,
    role: "ADMIN",
    memberCount: 1,
    createdBy: CURRENT_USER,
    createdAt,
    openDisputeCount: 0,
  };

  roomsChanged();
  return delay({ ...ROOM_DETAIL[slug], serverTime: serverTime() });
}

/** `GET /api/rooms/{slug}`. A non-member gets FORBIDDEN — never a partial payload. */
export async function getRoom(slug: string, scenario: MockScenario = "ok"): Promise<RoomDetail> {
  const f = fail(scenario);
  if (f) return f;

  const room = ROOM_DETAIL[slug];
  if (!room) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "That room doesn’t exist, or you’re not in it.",
    });
  }
  return delay({ ...room, serverTime: serverTime() });
}

/** `GET /api/rooms/{slug}/members`. Includes email — members can see each other's. */
export async function listMembers(
  slug: string,
  scenario: MockScenario = "ok"
): Promise<MembersResponse> {
  const f = fail(scenario);
  if (f) return f;
  return delay({ members: MEMBERS[slug] ?? [] });
}

/**
 * `GET /api/rooms/{slug}/invite` — **admin only**, and the mock enforces it, because
 * a screen that only ever sees the happy path won't have the NOT_ADMIN branch built.
 */
export async function getInvite(
  slug: string,
  scenario: MockScenario = "ok"
): Promise<InviteResponse> {
  const f = fail(scenario);
  if (f) return f;

  const room = ROOM_DETAIL[slug];
  if (!room) {
    throw new ApiError({ code: "NOT_FOUND", message: "That room doesn’t exist." });
  }
  if (room.role !== "ADMIN") {
    throw new ApiError({
      code: "NOT_ADMIN",
      message: "Only an admin can hand out the invite link.",
    });
  }

  // The invite is the opaque token, not the bare slug — a guessed URL must not be
  // enough to join (API.md / PLAN.md's `Room.inviteToken`).
  return delay({ url: inviteUrl(slug, INVITE_TOKENS[slug]) });
}

export function inviteUrl(slug: string, token: string): string {
  const origin = typeof window === "undefined" ? "https://jwbets.example" : window.location.origin;
  return `${origin}/rooms/${slug}/join?token=${token}`;
}

/** `POST /api/rooms/{slug}/join`. Idempotent — joining twice is a no-op, not an error. */
export async function joinRoom(slug: string, token: string): Promise<RoomDetail> {
  const room = ROOM_DETAIL[slug];
  if (!room) {
    throw new ApiError({ code: "NOT_FOUND", message: "That room doesn’t exist." });
  }
  if (token !== INVITE_TOKENS[slug]) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "That invite link isn’t valid any more. Ask whoever sent it for a fresh one.",
    });
  }

  joined.add(slug);
  roomsChanged();
  return delay({ ...room, serverTime: serverTime() });
}

/** Was this room joined in this session? Lets the join screen say "you're already in". */
export function hasJoined(slug: string): boolean {
  return joined.has(slug) || allRooms().some((r) => r.slug === slug);
}

/* -------------------------------------------------------------------------- */
/* Bets — list only. The bet screen is F3's.                                   */
/* -------------------------------------------------------------------------- */

/** `GET /api/rooms/{slug}/bets`. Server-ordered; the client does not re-sort. */
export async function listBets(slug: string, scenario: MockScenario = "ok"): Promise<BetsResponse> {
  const f = fail(scenario);
  if (f) return f;

  return delay({
    bets: scenario === "empty" ? [] : (BETS[slug] ?? []),
    nextCursor: null,
    serverTime: serverTime(),
  });
}

/* -------------------------------------------------------------------------- */
/* Bet detail — F3                                                            */
/* -------------------------------------------------------------------------- */

/**
 * When `?mock=locking` first hits this module, so the CLOSED phase lasts a fixed
 * ~1.2s from first request rather than from page mount — a slow first paint
 * shouldn't shrink the window the reveal has to fire in.
 */
let lockingStartedAt: number | null = null;
const LOCKING_PHASE_MS = 1200;

/**
 * When `?mock=closing` first hits this module, so the ~25s window is fixed from
 * first request rather than from page mount (same rationale as `lockingStartedAt`
 * above) — a slow first paint must not eat the window a bet is supposed to place
 * a bet inside. One-shot per module lifetime: run the scenario twice without a
 * reload and the second visit starts already closed. Useful (it's the fast path
 * to F4's "run 2" verification step) but surprising — reload before each run.
 */
let closingClosesAt: string | null = null;
const CLOSING_WINDOW_MS = 25_000;

/** `GET /api/bets/{betId}`. The main screen — everything F3 renders comes from here. */
export async function getBet(betId: string, scenario: BetMockScenario = "ok"): Promise<BetDetail> {
  if (scenario === "locking") {
    if (lockingStartedAt === null) lockingStartedAt = Date.now();
    const phase = Date.now() - lockingStartedAt < LOCKING_PHASE_MS ? "closed" : "locked";
    return delay({ ...lockingBetDetail(betId, phase), serverTime: serverTime() });
  }

  const f = fail(scenario === "closing" ? "ok" : scenario);
  if (f) return f;

  if (scenario === "empty") {
    return delay({ ...emptyBetDetail(betId), serverTime: serverTime() });
  }

  const bet = BET_DETAIL[betId];

  // A DRAFT is hidden from everyone but its creator — same NOT_FOUND a stranger
  // gets for any hidden resource, not a "this exists but you can't see it" hint
  // (API.md). The creator always sees their own draft.
  if (!bet || (bet.status === "DRAFT" && !bet.isCreator)) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "That bet doesn’t exist, or you don’t have access to it.",
    });
  }

  if (scenario === "closing") {
    if (closingClosesAt === null) closingClosesAt = new Date(Date.now() + CLOSING_WINDOW_MS).toISOString();
    return delay({ ...bet, status: "OPEN", closesAt: closingClosesAt, serverTime: serverTime() });
  }

  return delay({ ...bet, serverTime: serverTime() });
}

/* -------------------------------------------------------------------------- */
/* Contributions — F4                                                         */
/* -------------------------------------------------------------------------- */

/**
 * One place resolves "which bet does this scenario mean" — `getBet`, preview and
 * create must all agree, so this is the single source rather than three copies
 * of the same branching.
 */
function betFor(betId: string, scenario: BetMockScenario): Omit<BetDetail, "serverTime"> | undefined {
  if (scenario === "locking") {
    const phase =
      lockingStartedAt !== null && Date.now() - lockingStartedAt < LOCKING_PHASE_MS ? "closed" : "locked";
    return lockingBetDetail(betId, phase);
  }
  if (scenario === "empty") return emptyBetDetail(betId);

  const bet = BET_DETAIL[betId];
  if (!bet) return undefined;

  if (scenario === "closing") {
    if (closingClosesAt === null) closingClosesAt = new Date(Date.now() + CLOSING_WINDOW_MS).toISOString();
    return { ...bet, status: "OPEN", closesAt: closingClosesAt };
  }

  return bet;
}

/**
 * Mirrors lib/lifecycle.ts's `canPlaceContribution` + lib/contributions.ts's
 * `guardToError`. Checked against the FIXTURE's `closesAt`, not the client's
 * belief — which is the point: the screen's countdown and this check are
 * independent, and this one wins.
 */
function guardCanPlace(bet: Omit<BetDetail, "serverTime">): void {
  if (bet.status === "DRAFT") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "This bet hasn’t been published yet." });
  }
  if (Date.now() < Date.parse(bet.opensAt)) {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "This bet hasn’t opened yet." });
  }
  if (bet.status !== "OPEN" || Date.now() >= Date.parse(bet.closesAt)) {
    throw new ApiError({
      code: "BET_CLOSED",
      message: "This bet is closed. No new money can go in.",
      details: { closesAt: bet.closesAt, serverTime: serverTime() },
    });
  }
}

/** Mirrors lib/contributions.ts:34's `parseAmountPaise` — same rejection, same field. */
function parsePositiveAmount(raw: string): bigint {
  if (!/^\d+$/.test(raw)) {
    throw new ApiError({
      code: "VALIDATION_FAILED",
      message: "amountPaise must be a positive integer string of paise.",
      details: { fields: { amountPaise: "Must be a positive integer string of paise." } },
    });
  }
  const value = BigInt(raw);
  if (value <= 0n) {
    throw new ApiError({
      code: "VALIDATION_FAILED",
      message: "amountPaise must be greater than zero.",
      details: { fields: { amountPaise: "Must be greater than zero." } },
    });
  }
  return value;
}

/** Mirrors lib/contributions.ts's toPoolContributions — one flattening, two callers. */
function poolContributionsOf(bet: Omit<BetDetail, "serverTime">): PoolContribution[] {
  return bet.outcomes.flatMap((o) =>
    o.positions.flatMap((p) =>
      p.contributions.map((c) => ({
        userId: p.user.id,
        outcomeId: p.outcomeId,
        amountPaise: BigInt(c.amountPaise),
        status: c.status as ContributionStatus,
      }))
    )
  );
}

/**
 * The preview is the one read that fires on a keystroke, so the latency that
 * makes every other skeleton reviewable makes this screen feel broken. 90ms is
 * still a real async gap — enough to exercise the stale/dim path and the
 * out-of-order guard in `usePreview` — without pretending a keystroke is a page
 * load. Deliberate deviation from `LATENCY_MS`, defended here rather than
 * slipped in silently.
 */
const PREVIEW_LATENCY_MS = 90;

function delayFast<T>(value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), PREVIEW_LATENCY_MS));
}

/**
 * `POST /api/bets/{betId}/odds/preview`. A pure read, so it takes a `scenario`
 * like every other read. Calls the real `previewOdds` from `@/lib/pool` and
 * mirrors `buildOddsPreview`'s mapping (lib/contributions.ts:292) exactly:
 * `outcomeId` → `id`, `bettorCount` dropped, every bigint `.toString()`,
 * `provisional` hardcoded true. There is no second, hand-typed copy of the
 * arithmetic to disagree with — see F4's brief §10B.
 *
 * `?mock=loading` still hangs forever via `fail()`, so the first-paint skeleton
 * stays reachable even though the debounced reads that follow use the faster
 * latency above.
 */
export async function getOddsPreview(
  betId: string,
  outcomeId: string,
  amountPaise: string,
  scenario: BetMockScenario = "ok"
): Promise<OddsPreview> {
  const f = fail(scenario === "locking" || scenario === "closing" ? "ok" : scenario);
  if (f) return f;

  const bet = betFor(betId, scenario);
  if (!bet) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "That bet doesn’t exist, or you don’t have access to it.",
    });
  }
  guardCanPlace(bet);
  const amount = parsePositiveAmount(amountPaise);
  if (!bet.outcomes.some((o) => o.id === outcomeId)) {
    throw new ApiError({ code: "NOT_FOUND", message: "No such outcome on this bet." });
  }

  const result = previewOdds(poolContributionsOf(bet), bet.outcomes.map((o) => ({ id: o.id, label: o.label })), {
    userId: CURRENT_USER.id,
    outcomeId,
    amountPaise: amount,
    // Mirrors mocks/data.ts's buildBetDetail (`rakeEnabled ? rakeBps : 0`), NOT
    // lib/contributions.ts's buildOddsPreview, which passes `bet.rakeBps` bare.
    // They agree today — every fixture is rakeEnabled: false, rakeBps: 0 — but if
    // B5 ever ships a rake-enabled bet, buildOddsPreview ignoring rakeEnabled is a
    // suspected backend bug (F4 risk #3); this comment is where it gets found.
    rakeBps: bet.rakeEnabled ? bet.rakeBps : 0,
  });

  return delayFast({
    provisional: true,
    poolBeforePaise: result.poolBeforePaise.toString(),
    poolAfterPaise: result.poolAfterPaise.toString(),
    yourStakePaise: result.yourStakePaise.toString(),
    yourTotalOnOutcomePaise: result.yourTotalOnOutcomePaise.toString(),
    projectedReturnPaise: result.projectedReturnPaise.toString(),
    oddsBefore: result.oddsBefore,
    oddsAfter: result.oddsAfter,
    outcomes: result.outcomes.map((o) => ({
      id: o.outcomeId,
      ...(o.label !== undefined ? { label: o.label } : {}),
      poolPaise: o.poolPaise.toString(),
      odds: o.odds,
    })),
  });
}

/**
 * `POST /api/bets/{betId}/contributions`. Finds-or-creates the position (a mock
 * seed has none to find — `appendContribution` always appends, and grouping into
 * a `Position` happens when `buildBetDetail` re-derives it), then rebuilds through
 * `buildBetDetail` — never patches the built `BetDetail` by hand (mocks/data.ts:472's
 * argument against a hand-typed lie).
 */
export async function createContribution(
  betId: string,
  outcomeId: string,
  amountPaiseRaw: string,
  scenario: BetMockScenario = "ok"
): Promise<PlaceContributionResponse> {
  const f = fail(scenario === "locking" || scenario === "closing" ? "ok" : scenario);
  if (f) return f;

  const bet = betFor(betId, scenario);
  if (!bet) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "That bet doesn’t exist, or you don’t have access to it.",
    });
  }
  guardCanPlace(bet);
  const amountPaise = parsePositiveAmount(amountPaiseRaw);
  const outcomeIndex = bet.outcomes.findIndex((o) => o.id === outcomeId);
  if (outcomeIndex === -1) {
    throw new ApiError({ code: "NOT_FOUND", message: "No such outcome on this bet." });
  }

  const { contributionId } = appendContribution(betId, CURRENT_USER, outcomeIndex, amountPaise);

  const updated = BET_DETAIL[betId];
  const position = updated.outcomes[outcomeIndex].positions.find((p) => p.user.id === CURRENT_USER.id)!;
  const contribution = position.contributions.find((c) => c.id === contributionId)!;

  return delay({ contribution, position, bet: { ...updated, serverTime: serverTime() } });
}

/**
 * `POST /api/contributions/{id}/sent`. `PENDING → SENT`, the bettor's own claim
 * to have paid over UPI — a claim, not proof; the creator confirms separately
 * (B6/F5). Already-`SENT` is idempotent, mirroring lib/contributions.ts:236.
 */
export async function markContributionSent(contributionId: string): Promise<MarkSentResponse> {
  const found = findMockContribution(contributionId);
  if (!found) {
    throw new ApiError({ code: "NOT_FOUND", message: "No such contribution." });
  }
  const { betId, contribution } = found;
  if (contribution.user.id !== CURRENT_USER.id) {
    throw new ApiError({ code: "FORBIDDEN", message: "This isn’t your contribution." });
  }
  if (contribution.status === "CONFIRMED") {
    throw new ApiError({ code: "IMMUTABLE", message: "This contribution has already been confirmed." });
  }
  if (contribution.status === "VOID") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "This contribution has been voided." });
  }

  markSeedContributionSent(contributionId);

  const updated = BET_DETAIL[betId];
  const position = updated.outcomes
    .flatMap((o) => o.positions)
    .find((p) => p.contributions.some((c) => c.id === contributionId))!;
  const contributionDto = position.contributions.find((c) => c.id === contributionId)!;

  return delay({ contribution: contributionDto, bet: { ...updated, serverTime: serverTime() } });
}
