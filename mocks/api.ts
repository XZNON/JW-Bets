import { previewOdds, type ContributionStatus, type PoolContribution } from "@/lib/pool";
import { ApiError } from "@/types/api";
import type {
  BetDetail,
  BetsResponse,
  BulkConfirmResponse,
  ConfirmContributionResponse,
  ConfirmPayoutResponse,
  DisputeDecision,
  DisputeQueueRow,
  HistoryResponse,
  InviteResponse,
  LeaderboardResponse,
  LockResponse,
  MarkPayoutSentResponse,
  MarkSentResponse,
  MembersResponse,
  OddsPreview,
  PayoutsResponse,
  PlaceContributionResponse,
  RaiseDisputeResponse,
  ReconcileResponse,
  ReputationResponse,
  ResolveDisputeResponse,
  RoomDetail,
  RoomDisputesResponse,
  RoomsResponse,
  RoomSummary,
  SessionResponse,
  VoidResponse,
} from "@/types/api";
import {
  ALL_USERS,
  appendContribution,
  BET_DETAIL,
  BET_SEEDS,
  BETS,
  buildMockReconcileView,
  closeMockBet,
  confirmMockContribution,
  confirmMockPayout,
  CURRENT_USER,
  defaultReputation,
  emptyBetDetail,
  finalizeMockPendingVoid,
  findMockContribution,
  findMockDispute,
  generateMockPayouts,
  INVITE_TOKENS,
  LEADERBOARD,
  lockingBetDetail,
  lockMockBet,
  markMockPayoutSent,
  markSeedContributionSent,
  MEMBERS,
  publishMockBet,
  raiseMockDispute,
  reconcileTotalsFor,
  reopenMockBet,
  REPUTATION,
  resolveMockBet,
  resolveMockDispute,
  ROOM_DETAIL,
  ROOMS,
  serverTime,
  voidMockBet,
  voidMockContribution,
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

/* -------------------------------------------------------------------------- */
/* Reconcile, lock, resolve, payouts, void — F5                              */
/* -------------------------------------------------------------------------- */

function seedOrThrow(betId: string) {
  const seed = BET_SEEDS[betId];
  if (!seed) {
    throw new ApiError({ code: "NOT_FOUND", message: "That bet doesn’t exist, or you don’t have access to it." });
  }
  return seed;
}

function assertCreator(creatorId: string, action: string): void {
  if (creatorId !== CURRENT_USER.id) {
    throw new ApiError({ code: "NOT_CREATOR", message: `Only the creator can ${action}.` });
  }
}

/** `GET /api/bets/{betId}/reconcile`. Creator only. */
export async function getReconcile(betId: string, scenario: MockScenario = "ok"): Promise<ReconcileResponse> {
  const f = fail(scenario);
  if (f) return f;

  if (scenario === "empty") {
    return delay({
      betId,
      status: "OPEN",
      reconcileBy: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      serverTime: serverTime(),
      totals: { committedPaise: "0", confirmedPaise: "0", outstandingPaise: "0", outstandingBettorCount: 0 },
      rows: [],
    });
  }

  const seed = seedOrThrow(betId);
  assertCreator(seed.creator.id, "see this");
  return delay(buildMockReconcileView(betId));
}

/**
 * `POST /api/contributions/{id}/confirm`. `PENDING | SENT → CONFIRMED`, legal
 * while the bet reads OPEN or CLOSED — creators confirm as payments land, not
 * only once the pool closes.
 */
export async function confirmContribution(contributionId: string): Promise<ConfirmContributionResponse> {
  const found = findMockContribution(contributionId);
  if (!found) throw new ApiError({ code: "NOT_FOUND", message: "No such contribution." });
  const { betId, contribution } = found;
  const seed = seedOrThrow(betId);
  assertCreator(seed.creator.id, "confirm a contribution");

  if (contribution.status === "CONFIRMED") {
    throw new ApiError({ code: "IMMUTABLE", message: "This contribution has already been confirmed." });
  }
  if (contribution.status === "VOID") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "This contribution has been voided." });
  }
  if (seed.status !== "OPEN" && seed.status !== "CLOSED") {
    throw new ApiError({
      code: "INVALID_TRANSITION",
      message: "This bet’s pool is locked; contributions can no longer be confirmed.",
    });
  }

  const { contribution: dto } = confirmMockContribution(contributionId);
  return delay({ contribution: dto, totals: reconcileTotalsFor(betId) });
}

/**
 * `POST /api/bets/{betId}/contributions/confirm`. Loops per id, catching a
 * denial into `failed[]` — one already-confirmed row must not roll back the
 * other nineteen (the twenty-taps problem this whole screen exists to solve).
 */
export async function confirmContributionsBulk(
  betId: string,
  contributionIds: string[],
): Promise<BulkConfirmResponse> {
  const confirmed: string[] = [];
  const failed: BulkConfirmResponse["failed"] = [];

  for (const id of contributionIds) {
    try {
      await confirmContribution(id);
      confirmed.push(id);
    } catch (err) {
      if (err instanceof ApiError) {
        failed.push({ id, code: err.code, message: err.message });
      } else {
        throw err;
      }
    }
  }

  return delay({ confirmed, failed, totals: reconcileTotalsFor(betId) }) as Promise<BulkConfirmResponse>;
}

/**
 * `POST /api/contributions/{id}/void`. `PENDING | SENT → VOID`, creator only,
 * only while the bet reads CLOSED. Does not touch sibling contributions on the
 * same position (`.agent/PLAN.md`'s partial-voiding guarantee).
 */
export async function voidContribution(contributionId: string): Promise<ConfirmContributionResponse> {
  const found = findMockContribution(contributionId);
  if (!found) throw new ApiError({ code: "NOT_FOUND", message: "No such contribution." });
  const { betId, contribution } = found;
  const seed = seedOrThrow(betId);
  assertCreator(seed.creator.id, "void a contribution");

  if (contribution.status === "CONFIRMED") {
    throw new ApiError({ code: "IMMUTABLE", message: "This contribution has already been confirmed." });
  }
  if (contribution.status === "VOID") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "This contribution has already been voided." });
  }
  if (seed.status !== "CLOSED") {
    throw new ApiError({
      code: "INVALID_TRANSITION",
      message: "A contribution can only be voided while the bet is closed and reconciling.",
    });
  }

  const { contribution: dto } = voidMockContribution(contributionId);
  return delay({ contribution: dto, totals: reconcileTotalsFor(betId) });
}

/**
 * `POST /api/bets/{betId}/lock`. `CLOSED → LOCKED` — creator only, or anyone
 * once `reconcileBy` has passed (what stops a missed cron run from stranding a
 * bet in CLOSED forever). May void the bet instead: a pool of one isn't a bet.
 */
export async function lockBet(betId: string): Promise<LockResponse> {
  const seed = seedOrThrow(betId);
  const now = Date.now();
  const pastReconcileBy = Date.parse(seed.reconcileBy) <= now;

  if (seed.status !== "CLOSED") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: `A ${seed.status.toLowerCase()} bet cannot be locked.` });
  }
  if (seed.creator.id !== CURRENT_USER.id && !pastReconcileBy) {
    throw new ApiError({
      code: "NOT_CREATOR",
      message: "Only the creator can lock the pool before the reconciliation deadline.",
    });
  }

  const { lockSummary } = lockMockBet(betId);
  return delay({ bet: { ...BET_DETAIL[betId], serverTime: serverTime() }, lockSummary });
}

/**
 * `POST /api/bets/{betId}/resolve`. `LOCKED → RESOLVED`, creator only,
 * provisional — opens the 24h dispute window.
 */
export async function resolveBet(betId: string, winningOutcomeId: string): Promise<BetDetail> {
  const seed = seedOrThrow(betId);
  assertCreator(seed.creator.id, "resolve this bet");

  if (seed.status === "DISPUTED") {
    throw new ApiError({ code: "BET_DISPUTED", message: "This bet is disputed. Someone other than you has to settle it." });
  }
  if (seed.status !== "LOCKED") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: `A ${seed.status.toLowerCase()} bet cannot be resolved.` });
  }
  if (!seed.outcomeLabels.some((_, i) => `${seed.id}-out-${i}` === winningOutcomeId)) {
    throw new ApiError({ code: "NOT_FOUND", message: "No such outcome on this bet." });
  }

  resolveMockBet(betId, winningOutcomeId);
  return delay({ ...BET_DETAIL[betId], serverTime: serverTime() });
}

/**
 * `POST /api/bets/{betId}/payouts`. Generates payouts once the dispute window
 * has closed clean, or — dispatched the same way the real route does —
 * finalizes a pending void once ITS window has closed clean.
 */
export async function generatePayouts(betId: string): Promise<PayoutsResponse> {
  const seed = seedOrThrow(betId);
  assertCreator(seed.creator.id, "generate payouts");

  if (seed.status === "DISPUTED") {
    throw new ApiError({ code: "BET_DISPUTED", message: "This bet has an open dispute. Resolve it before generating payouts." });
  }
  if (seed.status !== "RESOLVED" && seed.status !== "VOID") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "Payouts can only be generated once a bet is resolved." });
  }
  if (!seed.disputeWindowEndsAt || Date.parse(seed.disputeWindowEndsAt) > Date.now()) {
    throw new ApiError({
      code: "INVALID_TRANSITION",
      message: "The dispute window hasn’t closed yet.",
      details: { disputeWindowEndsAt: seed.disputeWindowEndsAt },
    });
  }

  const alreadyGenerated = BET_DETAIL[betId].payouts.length > 0;
  if (!alreadyGenerated) {
    if (seed.status === "VOID") finalizeMockPendingVoid(betId);
    else generateMockPayouts(betId);
  }

  const detail = BET_DETAIL[betId];
  const sum = detail.payouts.reduce((s, p) => s + BigInt(p.amountPaise), 0n);
  return delay({
    bet: { ...detail, serverTime: serverTime() },
    payouts: detail.payouts,
    distributablePaise: sum.toString(),
    sumPayoutsPaise: sum.toString(),
  });
}

/** `GET /api/bets/{betId}/payouts`. Any room member may read them. */
export async function getPayouts(betId: string, scenario: MockScenario = "ok"): Promise<PayoutsResponse> {
  const f = fail(scenario);
  if (f) return f;

  const seed = seedOrThrow(betId);
  void seed;
  const detail = BET_DETAIL[betId];
  const sum = detail.payouts.reduce((s, p) => s + BigInt(p.amountPaise), 0n);
  return delay({ payouts: detail.payouts, distributablePaise: sum.toString(), sumPayoutsPaise: sum.toString() });
}

/** `POST /api/payouts/{id}/sent`. `PENDING → SENT`. Creator only. Idempotent on SENT. */
export async function markPayoutSent(payoutId: string): Promise<MarkPayoutSentResponse> {
  const betId = payoutId.split("-payout-")[0];
  const seed = seedOrThrow(betId);
  assertCreator(seed.creator.id, "mark a payout sent");

  const existing = BET_DETAIL[betId].payouts.find((p) => p.id === payoutId);
  if (!existing) throw new ApiError({ code: "NOT_FOUND", message: "No such payout." });
  if (existing.status === "CONFIRMED") {
    throw new ApiError({ code: "IMMUTABLE", message: "This payout has already been confirmed." });
  }

  const { payout } = markMockPayoutSent(payoutId);
  return delay({ payout });
}

/**
 * `POST /api/payouts/{id}/confirm`. `SENT → CONFIRMED` — the payee only, never
 * the creator (one legal exception: the creator confirming their OWN payout,
 * since they're paying themselves). Settles the bet once every payout is CONFIRMED.
 */
export async function confirmPayout(payoutId: string): Promise<ConfirmPayoutResponse> {
  const betId = payoutId.split("-payout-")[0];
  const existing = BET_DETAIL[betId]?.payouts.find((p) => p.id === payoutId);
  if (!existing) throw new ApiError({ code: "NOT_FOUND", message: "No such payout." });
  if (existing.user.id !== CURRENT_USER.id) {
    throw new ApiError({ code: "NOT_WINNER", message: "Only the payee can confirm a payout received." });
  }
  if (existing.status === "CONFIRMED") {
    throw new ApiError({ code: "IMMUTABLE", message: "This payout has already been confirmed." });
  }
  if (existing.status === "PENDING") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "This payout hasn’t been marked sent yet." });
  }

  const { payout } = confirmMockPayout(payoutId);
  return delay({ payout, bet: { ...BET_DETAIL[betId], serverTime: serverTime() } });
}

/**
 * `POST /api/bets/{betId}/void`. Creator only, never an admin. Provisional,
 * mirroring resolve → payouts: a fresh 24h window, no refund rows yet — see
 * `docs/API.md` and `VoidResponse`'s comment. Blocked once any payout exists.
 */
export async function voidBet(betId: string, reason: string): Promise<VoidResponse> {
  const seed = seedOrThrow(betId);
  assertCreator(seed.creator.id, "void this bet");

  if (!reason.trim()) {
    throw new ApiError({
      code: "VALIDATION_FAILED",
      message: "A reason is required.",
      details: { fields: { reason: "Required." } },
    });
  }
  if (seed.status === "DISPUTED") {
    throw new ApiError({ code: "BET_DISPUTED", message: "This bet is disputed. Someone other than you has to settle it." });
  }
  if (seed.status === "SETTLED" || seed.status === "VOID") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: `A ${seed.status.toLowerCase()} bet is final.` });
  }
  if (BET_DETAIL[betId].payouts.length > 0) {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "Payouts have already been generated." });
  }

  voidMockBet(betId, reason.trim());
  return delay({ bet: { ...BET_DETAIL[betId], serverTime: serverTime() }, refunds: [] });
}

/** `POST /api/bets/{betId}/reopen`. `CLOSED → OPEN`, creator only, only before lock. */
export async function reopenBet(betId: string, newClosesAt?: string): Promise<BetDetail> {
  const seed = seedOrThrow(betId);
  assertCreator(seed.creator.id, "reopen this bet");

  if (seed.status !== "CLOSED") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "Only a closed bet can be reopened." });
  }
  if (seed.lockedAt) {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "This pool is locked. Its odds are final and cannot be reopened." });
  }
  const targetClosesAt = newClosesAt ?? seed.closesAt;
  if (Date.parse(targetClosesAt) <= Date.now()) {
    throw new ApiError({
      code: "INVALID_TRANSITION",
      message: newClosesAt
        ? "That closing time has already passed too. Move it further out."
        : "Reopening without moving the closing time does nothing — it would close again immediately.",
    });
  }

  reopenMockBet(betId, newClosesAt);
  return delay({ ...BET_DETAIL[betId], serverTime: serverTime() });
}

/** `POST /api/bets/{betId}/close`. `OPEN → CLOSED`. The creator's own "stop, now" button. */
export async function closeBet(betId: string): Promise<BetDetail> {
  const seed = seedOrThrow(betId);
  assertCreator(seed.creator.id, "close this bet early");

  if (seed.status !== "OPEN") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: `A ${seed.status.toLowerCase()} bet is not taking bets.` });
  }

  closeMockBet(betId);
  return delay({ ...BET_DETAIL[betId], serverTime: serverTime() });
}

/** `POST /api/bets/{betId}/publish`. `DRAFT → OPEN`. One-way — a bet never goes back to draft. */
export async function publishBet(betId: string): Promise<BetDetail> {
  const seed = seedOrThrow(betId);
  assertCreator(seed.creator.id, "publish this bet");

  if (seed.status !== "DRAFT") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "A bet never goes back to draft." });
  }
  if (Date.parse(seed.closesAt) <= Date.now()) {
    throw new ApiError({
      code: "INVALID_TRANSITION",
      message: "This bet’s closing time has already passed. Move it before publishing.",
    });
  }

  publishMockBet(betId);
  return delay({ ...BET_DETAIL[betId], serverTime: serverTime() });
}

/* -------------------------------------------------------------------------- */
/* Disputes — F6                                                              */
/* -------------------------------------------------------------------------- */

/**
 * `POST /api/bets/{betId}/disputes`. Freezes the bet → DISPUTED and blocks payout.
 * Open only while the dispute window is in the future — which includes a pending
 * creator void, not only a RESOLVED bet. One open dispute per bet.
 */
export async function raiseDispute(betId: string, reason: string): Promise<RaiseDisputeResponse> {
  const seed = seedOrThrow(betId);

  if (!reason.trim()) {
    throw new ApiError({
      code: "VALIDATION_FAILED",
      message: "Say what actually happened — a reason is required.",
      details: { fields: { reason: "Say what actually happened." } },
    });
  }
  if (seed.status === "DISPUTED") {
    throw new ApiError({ code: "BET_DISPUTED", message: "This bet already has an open dispute." });
  }
  // Disputable only against a resolution or a pending creator void, and only while
  // that window is still open.
  const disputable = seed.status === "RESOLVED" || seed.status === "VOID";
  const windowOpen = !!seed.disputeWindowEndsAt && Date.parse(seed.disputeWindowEndsAt) > Date.now();
  if (!disputable || !windowOpen) {
    throw new ApiError({
      code: "INVALID_TRANSITION",
      message: "The window to challenge this bet has closed.",
    });
  }

  const { dispute } = raiseMockDispute(betId, reason.trim(), CURRENT_USER);
  return delay({ dispute, bet: { ...BET_DETAIL[betId], serverTime: serverTime() } });
}

/**
 * `GET /api/rooms/{slug}/disputes` — the admin queue. Admin only (the page guards,
 * and this enforces it too). `filter`: OPEN (default) | UPHELD | REJECTED | all.
 */
export async function listRoomDisputes(
  slug: string,
  filter: "OPEN" | "UPHELD" | "REJECTED" | "all" = "OPEN",
  scenario: MockScenario = "ok",
): Promise<RoomDisputesResponse> {
  const f = fail(scenario);
  if (f) return f;
  if (scenario === "empty") return delay({ disputes: [] });

  const room = ROOM_DETAIL[slug];
  if (!room) {
    throw new ApiError({ code: "NOT_FOUND", message: "That room doesn’t exist, or you’re not in it." });
  }
  if (room.role !== "ADMIN") {
    throw new ApiError({ code: "NOT_ADMIN", message: "Only a room admin can see the dispute queue." });
  }

  const rows: DisputeQueueRow[] = [];
  for (const seed of Object.values(BET_SEEDS)) {
    if (seed.roomSlug !== slug) continue;
    for (const dispute of seed.disputes) {
      if (filter !== "all" && dispute.status !== filter) continue;
      const winnerIdx = seed.winningOutcomeLabel
        ? seed.outcomeLabels.indexOf(seed.winningOutcomeLabel)
        : -1;
      rows.push({
        dispute,
        bet: {
          id: seed.id,
          title: seed.title,
          resolutionCriteria: seed.resolutionCriteria,
          winningOutcome:
            winnerIdx >= 0 ? { id: `${seed.id}-out-${winnerIdx}`, label: seed.outcomeLabels[winnerIdx] } : null,
          poolPaise: BET_DETAIL[seed.id].pool.totalPaise,
          creator: seed.creator,
        },
      });
    }
  }

  // Newest first — the freshest freeze is the one the admin hasn't seen.
  rows.sort((a, b) => Date.parse(b.dispute.createdAt) - Date.parse(a.dispute.createdAt));
  return delay({ disputes: rows });
}

/**
 * `POST /api/disputes/{id}/resolve`. Not route-gated on admin: the lifecycle guard
 * checks "creator, then admin" in that order, so a creator who's also an admin gets
 * `BET_DISPUTED` ("someone other than you settles it"), never `NOT_ADMIN` — the
 * honest denial for the person actually blocked (docs/API.md).
 */
export async function resolveDispute(
  disputeId: string,
  decision: DisputeDecision,
  note: string,
): Promise<ResolveDisputeResponse> {
  const found = findMockDispute(disputeId);
  if (!found) throw new ApiError({ code: "NOT_FOUND", message: "No such dispute." });
  const { seed, dispute } = found;

  if (dispute.status !== "OPEN") {
    throw new ApiError({ code: "INVALID_TRANSITION", message: "This dispute has already been settled." });
  }
  // Creator-check runs before admin-check, unconditionally — a creator can never
  // adjudicate their own bet, even as a room admin.
  if (seed.creator.id === CURRENT_USER.id) {
    throw new ApiError({
      code: "BET_DISPUTED",
      message: "You created this bet — someone other than you has to settle it.",
    });
  }
  if (!note.trim()) {
    throw new ApiError({
      code: "VALIDATION_FAILED",
      message: "Your reasoning is required — everyone sees it.",
      details: { fields: { reason: "Say why." } },
    });
  }

  const { dispute: updated } = resolveMockDispute(disputeId, decision, note.trim(), CURRENT_USER);
  return delay({ dispute: updated, bet: { ...BET_DETAIL[seed.id], serverTime: serverTime() } });
}

/* -------------------------------------------------------------------------- */
/* Leaderboard, history, reputation — F6                                      */
/* -------------------------------------------------------------------------- */

/** `GET /api/rooms/{slug}/leaderboard`. Computed from SETTLED bets only. Pure read. */
export async function getLeaderboard(
  slug: string,
  scenario: MockScenario = "ok",
): Promise<LeaderboardResponse> {
  const f = fail(scenario);
  if (f) return f;
  if (scenario === "empty") return delay({ rows: [], generatedAt: serverTime() });
  return delay(LEADERBOARD[slug] ?? { rows: [], generatedAt: serverTime() });
}

/**
 * `GET /api/rooms/{slug}/history`. Types + mock only for F6 (contract completeness);
 * no history screen ships this session. A modest ledger for the caller.
 */
export async function getHistory(
  slug: string,
  userId: string = CURRENT_USER.id,
  scenario: MockScenario = "ok",
): Promise<HistoryResponse> {
  const f = fail(scenario);
  if (f) return f;
  void userId;
  if (scenario === "empty" || slug !== "euros-2028") return delay({ entries: [], nextCursor: null });

  return delay({
    entries: [
      {
        bet: { id: "clx0bet00006", title: "Opening weekend clean sheets", status: "SETTLED" },
        outcome: { id: "clx0bet00006-out-0", label: "Arsenal" },
        stakedPaise: "400000",
        returnedPaise: "633000",
        netPaise: "233000",
        won: true,
        settledAt: serverTime(),
      },
      {
        bet: { id: "clx0bet00007", title: "Friendly vs Spain — result", status: "VOID" },
        outcome: { id: "clx0bet00007-out-0", label: "Win" },
        stakedPaise: "150000",
        returnedPaise: "150000",
        netPaise: "0",
        won: false,
        settledAt: serverTime(),
      },
    ],
    nextCursor: null,
  });
}

/**
 * `GET /api/rooms/{slug}/members/{userId}/reputation`. A pure read. `CreatorRep`
 * renders nothing on loading/error, so reputation never blocks or breaks a screen.
 */
export async function getReputation(
  slug: string,
  userId: string,
  scenario: MockScenario = "ok",
): Promise<ReputationResponse> {
  const f = fail(scenario);
  if (f) return f;
  void slug;

  const known = REPUTATION[userId];
  if (known) return delay(known);
  const user = ALL_USERS.find((u) => u.id === userId) ?? { id: userId, name: "—", image: null };
  return delay(defaultReputation(user));
}
