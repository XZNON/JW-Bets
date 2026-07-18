/**
 * TypeScript mirrors of `docs/API.md` — the frontend's half of the contract.
 *
 * Hand-written rather than derived from Prisma on purpose. `docs/API.md` is the
 * boundary between the tracks, and the frontend builds against *it*, not against
 * whatever the backend's client happens to expose. If these disagree with a real
 * response at I1, one of the two is a bug — fix it and say which one was right.
 *
 * Only the shapes F2 needs (auth, rooms, members, invite, join, bet lists) are here.
 * F3–F6 extend this file with the bet-detail, contribution and payout shapes; keep
 * the same rule — the JSON in API.md is the source, not the Prisma model.
 */

import type { BetStatus } from "@/components/status-badge";

/**
 * Every money field in the API is a decimal string of integer paise, never a number
 * — a `number` is the trap API.md exists to close (`a + b` on two rupee numbers
 * silently loses paise). Parse with `BigInt()` at the edge; `<Money paise=…>` takes
 * this type directly, so in practice it goes straight from the wire to the render
 * without ever being arithmetic.
 */
export type PaiseString = string;

/** ISO-8601 UTC, e.g. "2026-07-20T18:30:00.000Z". */
export type IsoTimestamp = string;

export type RoomRole = "MEMBER" | "ADMIN";

export interface UserRef {
  id: string;
  name: string;
  image: string | null;
  /** Only present on your own session and in room member lists. */
  email?: string;
}

/** A row in `GET /api/rooms`. */
export interface RoomSummary {
  id: string;
  slug: string;
  name: string;
  role: RoomRole;
  memberCount: number;
  openBetCount: number;
  /**
   * Aggregated across the room's live bets. Non-zero means you still owe a creator
   * money — it's what makes a room row shout. The red dot does the chasing.
   */
  myOutstandingPaise: PaiseString;
  createdAt: IsoTimestamp;
}

/** `GET /api/rooms/{slug}` and the 201 from `POST /api/rooms`. */
export interface RoomDetail {
  id: string;
  slug: string;
  name: string;
  role: RoomRole;
  memberCount: number;
  createdBy: UserRef;
  createdAt: IsoTimestamp;
  /** Always 0 for non-admins. Drives the admin's dispute-queue badge. */
  openDisputeCount: number;
  serverTime: IsoTimestamp;
}

export interface RoomMember {
  user: Required<Pick<UserRef, "id" | "name" | "image" | "email">>;
  role: RoomRole;
  joinedAt: IsoTimestamp;
}

/** `GET /api/bets/{betId}` is F3's. This is the list row only. */
export interface BetSummary {
  id: string;
  roomSlug: string;
  title: string;
  status: BetStatus;
  creator: UserRef;
  outcomeCount: number;
  bettorCount: number;
  poolPaise: PaiseString;
  /** `true` while OPEN: the pool counts money that hasn't landed yet. */
  provisional: boolean;
  opensAt: IsoTimestamp;
  closesAt: IsoTimestamp;
  reconcileBy: IsoTimestamp;
  eventAt: IsoTimestamp | null;
  /** `null` when the caller holds no position — "you're not in this one". */
  myOutstandingPaise: PaiseString | null;
  myStakePaise: PaiseString | null;
}

export interface SessionResponse {
  /** `null` when signed out. Asking "who am I" is always legal — this is a 200. */
  user: (UserRef & { email: string }) | null;
  serverTime: IsoTimestamp;
}

export interface RoomsResponse {
  rooms: RoomSummary[];
}

export interface MembersResponse {
  members: RoomMember[];
}

export interface InviteResponse {
  url: string;
}

export interface BetsResponse {
  bets: BetSummary[];
  nextCursor: string | null;
  serverTime: IsoTimestamp;
}

/* -------------------------------------------------------------------------- */
/* Bet detail — F3                                                             */
/* -------------------------------------------------------------------------- */

export type ContribStatus = "PENDING" | "SENT" | "CONFIRMED" | "VOID";
export type PayoutStatus = "PENDING" | "SENT" | "CONFIRMED";
export type DisputeStatus = "OPEN" | "UPHELD" | "REJECTED";

/** One UPI transfer. Immutable once `CONFIRMED` — a correction is a new row. */
export interface Contribution {
  id: string;
  amountPaise: PaiseString;
  status: ContribStatus;
  placedAt: IsoTimestamp;
  sentAt: IsoTimestamp | null;
  confirmedAt: IsoTimestamp | null;
  voidedAt: IsoTimestamp | null;
}

/**
 * A user's aggregate stake on **one** outcome. Totals are *derived* by summing
 * contributions — there is no stored total. A ₹5,000 bet plus a ₹2,000 top-up is
 * one position with two contributions, never two positions.
 */
export interface Position {
  id: string;
  user: UserRef;
  outcomeId: string;
  /** `PENDING + SENT + CONFIRMED`, excludes `VOID`. What they've committed to. */
  totalPaise: PaiseString;
  /** `CONFIRMED` only. What's actually in the pot. */
  confirmedPaise: PaiseString;
  /** `totalPaise - confirmedPaise`. Non-zero drives the red dot. */
  outstandingPaise: PaiseString;
  contributions: Contribution[];
}

export interface Outcome {
  id: string;
  label: string;
  sortOrder: number;
  /** Counts the same statuses the current `provisional` flag implies. */
  poolPaise: PaiseString;
  bettorCount: number;
  /** Display-only ratio string. `null` when nobody's backed this outcome. */
  odds: string | null;
  isWinner: boolean;
  /** Everything is public — amounts, names, positions. */
  positions: Position[];
}

/**
 * `WIN` — a share of the pot per `computePayouts`. `REFUND` — face value, no rake,
 * every void path (nobody backed the winner, a pool of one, a dispute upheld, a
 * manual void) funnels through here. B8's P&L must not count a refund as a win, and
 * the copy on this screen must not either — kind discriminates it (F5's brief).
 */
export type PayoutKind = "WIN" | "REFUND";

export interface Payout {
  id: string;
  user: UserRef;
  amountPaise: PaiseString;
  status: PayoutStatus;
  kind: PayoutKind;
  sentAt: IsoTimestamp | null;
  confirmedAt: IsoTimestamp | null;
}

/**
 * What a dispute was raised against — recorded, not derived: raising a dispute flips
 * the bet to `DISPUTED`, which destroys the evidence of what was frozen. Its polarity
 * decides what `UPHELD` / `REJECTED` do (docs/API.md's "Disputes — B7" table).
 */
export type DisputeAgainst = "RESOLVED" | "VOID";

export interface Dispute {
  id: string;
  /** The bet this dispute freezes. */
  betId: string;
  raisedBy: UserRef;
  reason: string;
  status: DisputeStatus;
  /** `RESOLVED` (a normal resolution) or `VOID` (a pending creator void). */
  raisedAgainst: DisputeAgainst;
  /** The admin's reasoning, set on resolve. `null` until then. */
  resolutionNote: string | null;
  createdAt: IsoTimestamp;
  resolvedAt: IsoTimestamp | null;
  resolvedBy: UserRef | null;
}

export interface BetPool {
  totalPaise: PaiseString;
  rakePaise: PaiseString;
  distributablePaise: PaiseString;
  bettorCount: number;
}

/** `GET /api/bets/{betId}`. Everything F3 renders comes from here. */
export interface BetDetail {
  id: string;
  roomSlug: string;
  title: string;
  description: string | null;
  resolutionCriteria: string;
  creator: UserRef;
  isCreator: boolean;
  isRoomAdmin: boolean;

  status: BetStatus;
  /** `true` while `OPEN`. Inherited by everything derived from the pool below. */
  provisional: boolean;
  serverTime: IsoTimestamp;

  upiId: string;
  upiQrUrl: string | null;

  rakeEnabled: boolean;
  rakeBps: number;

  opensAt: IsoTimestamp;
  closesAt: IsoTimestamp;
  reconcileBy: IsoTimestamp;
  eventAt: IsoTimestamp | null;
  lockedAt: IsoTimestamp | null;
  resolvedAt: IsoTimestamp | null;
  disputeWindowEndsAt: IsoTimestamp | null;
  voidedAt: IsoTimestamp | null;
  voidReason: string | null;

  pool: BetPool;

  outcomes: Outcome[];
  winningOutcomeId: string | null;

  /** Plural — the schema permits hedging across two outcomes of the same bet. */
  myPositions: Position[];
  /** `null` when the caller holds no position at all. */
  myOutstandingPaise: PaiseString | null;
  /**
   * What the caller would get **at current odds**. `null` when they hold no
   * position, or backed an outcome with no path to a return — a different thing
   * from `"0"`. Inherits `provisional`: while `OPEN` it's a guess that moves every
   * time anyone else bets.
   */
  myProjectedReturnPaise: PaiseString | null;

  payouts: Payout[];
  /** Newest first. */
  disputes: Dispute[];

  /** The server's opinion, for rendering only — it re-checks on write. */
  canPlaceBet: boolean;
  canDispute: boolean;
}

/* -------------------------------------------------------------------------- */
/* Contributions — F4                                                          */
/* -------------------------------------------------------------------------- */

/**
 * NOT `Outcome`. The preview wire shape is deliberately narrower: lib/pool.ts's
 * `outcomeId` is renamed to `id`, and `bettorCount` is dropped (lib/contributions.ts:301).
 * `label` is optional because PoolOutcome.label is — the engine omits the key, not nulls it.
 */
export interface OddsPreviewOutcome {
  id: string;
  label?: string;
  poolPaise: PaiseString;
  odds: string | null;
}

/**
 * Every figure here is an ESTIMATE that moves — `provisional` is always true, because a
 * preview of a locked bet is a contradiction. Rake is already inside `oddsAfter` and
 * `projectedReturnPaise`. Never subtract it again.
 */
export interface OddsPreview {
  provisional: boolean;
  poolBeforePaise: PaiseString;
  poolAfterPaise: PaiseString;
  yourStakePaise: PaiseString;
  /** Existing stake on this outcome + this hypothetical. THE MERGED TOP-UP TOTAL. */
  yourTotalOnOutcomePaise: PaiseString;
  projectedReturnPaise: PaiseString;
  oddsBefore: string | null;
  oddsAfter: string | null;
  outcomes: OddsPreviewOutcome[];
}

export interface OddsPreviewRequest {
  outcomeId: string;
  amountPaise: PaiseString;
}

/** 201 from `POST /api/bets/{betId}/contributions`. `position` is the MERGED one — one ₹7,000, never a second ₹2,000. */
export interface PlaceContributionResponse {
  contribution: Contribution;
  position: Position;
  bet: BetDetail;
}

export interface MarkSentResponse {
  contribution: Contribution;
  bet: BetDetail;
}

/**
 * `BET_CLOSED` alone carries structured details (lib/contributions.ts:64) — both timestamps,
 * so the UI can say "closed 4 seconds ago" instead of a bare rejection. Read it through
 * `betClosedDetails`, never by indexing `details`: it's `Record<string, unknown>` and a cast
 * would make a malformed error a crash instead of a fallback.
 */
export interface BetClosedDetails {
  closesAt: IsoTimestamp;
  serverTime: IsoTimestamp;
}

export function betClosedDetails(e: ApiError): BetClosedDetails | null {
  const closesAt = e.details?.closesAt;
  const serverTime = e.details?.serverTime;
  if (typeof closesAt !== "string" || typeof serverTime !== "string") return null;
  return { closesAt, serverTime };
}

/* -------------------------------------------------------------------------- */
/* Reconcile & lock — F5                                                      */
/* -------------------------------------------------------------------------- */

export interface ReconcileTotals {
  committedPaise: PaiseString;
  confirmedPaise: PaiseString;
  outstandingPaise: PaiseString;
  outstandingBettorCount: number;
}

/**
 * NOT `lib/reconcile.ts`'s `ReconcileRow` — that one is the comparator's minimal
 * input (`status` + `placedAt`). Same name, different scope: this is the full wire
 * row from `GET /reconcile`.
 */
export interface ReconcileRow {
  contributionId: string;
  user: UserRef;
  outcome: { id: string; label: string };
  amountPaise: PaiseString;
  status: ContribStatus;
  placedAt: IsoTimestamp;
  sentAt: IsoTimestamp | null;
  confirmedAt: IsoTimestamp | null;
  /** A second (or later) transfer on this position — look for more than one payment. */
  isTopUp: boolean;
}

/** `GET /api/bets/{betId}/reconcile`. Server-ordered — outstanding first, then oldest first. */
export interface ReconcileResponse {
  betId: string;
  status: BetStatus;
  reconcileBy: IsoTimestamp;
  serverTime: IsoTimestamp;
  totals: ReconcileTotals;
  rows: ReconcileRow[];
}

/** `POST /api/contributions/{id}/confirm` and `POST /api/contributions/{id}/void`. */
export interface ConfirmContributionResponse {
  contribution: Contribution;
  totals: ReconcileTotals;
}

export interface BulkConfirmRequest {
  contributionIds: string[];
}

export interface BulkConfirmFailure {
  id: string;
  code: ApiErrorCode;
  message: string;
}

/** `POST /api/bets/{betId}/contributions/confirm`. Partial success is a 200. */
export interface BulkConfirmResponse {
  confirmed: string[];
  failed: BulkConfirmFailure[];
  totals: ReconcileTotals;
}

export interface LockVoidedContribution {
  user: UserRef;
  outcome: { id: string; label: string };
  amountPaise: PaiseString;
}

export interface LockOddsRow {
  outcomeId: string;
  odds: string | null;
}

/**
 * Returned both by `POST /lock` and reproduced client-side by `lock-preview.ts`'s
 * `buildLockPreview` — one shape, two sources. The dialog renders the client's
 * copy; the post-commit panel renders this exact shape from the server, never the
 * client's — see F5's brief.
 */
export interface LockSummary {
  voidedContributions: LockVoidedContribution[];
  oddsBefore: LockOddsRow[];
  oddsAfter: LockOddsRow[];
  poolBeforePaise: PaiseString;
  poolAfterPaise: PaiseString;
  /** A pool of one isn't a bet — locking voided the bet instead of locking it. */
  voided?: boolean;
  voidReason?: "NO_CONFIRMED_CONTRIBUTIONS" | "SINGLE_BETTOR";
}

/** `POST /api/bets/{betId}/lock`. */
export interface LockResponse {
  bet: BetDetail;
  lockSummary: LockSummary;
}

/** `POST /api/bets/{betId}/resolve`. */
export interface ResolveRequest {
  winningOutcomeId: string;
}

/** `POST /api/bets/{betId}/payouts` and `GET /api/bets/{betId}/payouts`. */
export interface PayoutsResponse {
  bet?: BetDetail;
  payouts: Payout[];
  distributablePaise: PaiseString;
  sumPayoutsPaise: PaiseString;
}

/** `POST /api/bets/{betId}/void`. */
export interface VoidRequest {
  reason: string;
}

/**
 * `refunds` is ALWAYS `[]` — a creator void is provisional (a fresh 24h dispute
 * window, same as a resolution) and writes no refund rows yet. They land only once
 * the window closes clean, via a second `POST /payouts` (`finalizePendingVoid`).
 * docs/API.md is the source of truth here; this mirrors it exactly.
 */
export interface VoidResponse {
  bet: BetDetail;
  refunds: [];
}

/** `POST /api/bets/{betId}/reopen`. `newClosesAt` only required once `closesAt` has already passed. */
export interface ReopenRequest {
  newClosesAt?: IsoTimestamp;
}

export interface MarkPayoutSentResponse {
  payout: Payout;
}

export interface ConfirmPayoutResponse {
  payout: Payout;
  bet: BetDetail;
}

/* -------------------------------------------------------------------------- */
/* Disputes — F6                                                               */
/* -------------------------------------------------------------------------- */

/** `POST /api/bets/{betId}/disputes`. A reason is required. */
export interface RaiseDisputeRequest {
  reason: string;
}

/** 201 from `POST /api/bets/{betId}/disputes`. Bet comes back `DISPUTED`. */
export interface RaiseDisputeResponse {
  dispute: Dispute;
  bet: BetDetail;
}

/**
 * One row of the admin queue. The `resolutionCriteria` ships with the dispute
 * deliberately — it's the document the admin is adjudicating against.
 */
export interface DisputeQueueRow {
  dispute: Dispute;
  bet: {
    id: string;
    title: string;
    resolutionCriteria: string;
    /** `null` when the dispute was raised against a pending void. */
    winningOutcome: { id: string; label: string } | null;
    poolPaise: PaiseString;
    creator: UserRef;
  };
}

/** `GET /api/rooms/{slug}/disputes`. Admin only. Filterable by status. */
export interface RoomDisputesResponse {
  disputes: DisputeQueueRow[];
}

export type DisputeDecision = "UPHELD" | "REJECTED";

/** `POST /api/disputes/{id}/resolve`. */
export interface ResolveDisputeRequest {
  decision: DisputeDecision;
  note: string;
}

export interface ResolveDisputeResponse {
  dispute: Dispute;
  bet: BetDetail;
}

/* -------------------------------------------------------------------------- */
/* Leaderboard, history, reputation — F6 (B8's contract)                       */
/* -------------------------------------------------------------------------- */

/** A pointer to the bet behind a leaderboard callout. */
export interface BetPointer {
  betId: string;
  title: string;
}

/**
 * One row of `GET /api/rooms/{slug}/leaderboard`. Computed from `SETTLED` bets
 * only — a refund is not a win, a resolved-but-unpaid bet is not money.
 */
export interface LeaderboardRow {
  rank: number;
  user: UserRef;
  /** Signed: `returnedPaise - stakedPaise`. The number people screenshot. */
  netPaise: PaiseString;
  stakedPaise: PaiseString;
  returnedPaise: PaiseString;
  betsPlaced: number;
  betsWon: number;
  /** A display string, not a float to compute with. */
  winRatePct: string;
  biggestWinPaise: PaiseString;
  /** `null` when they've never won one. */
  biggestWin: BetPointer | null;
  worstCallPaise: PaiseString;
  /** `null` when they've never lost one. */
  worstCall: BetPointer | null;
}

export interface LeaderboardResponse {
  rows: LeaderboardRow[];
  generatedAt: IsoTimestamp;
}

/** One row of `GET /api/rooms/{slug}/history`. */
export interface HistoryEntry {
  bet: { id: string; title: string; status: BetStatus };
  outcome: { id: string; label: string };
  stakedPaise: PaiseString;
  returnedPaise: PaiseString;
  netPaise: PaiseString;
  won: boolean;
  settledAt: IsoTimestamp;
}

export interface HistoryResponse {
  entries: HistoryEntry[];
  nextCursor: string | null;
}

/**
 * `GET /api/rooms/{slug}/members/{userId}/reputation`. Load-bearing, not
 * decoration: reputation is the only enforcement mechanism the app has, so it's
 * surfaced next to a creator's name when someone's deciding whether to bet in.
 */
export interface ReputationResponse {
  user: UserRef;
  betsCreated: number;
  betsSettled: number;
  /** Display string, e.g. "100.0". */
  settledPct: string;
  /** Display string, e.g. "51.4". */
  avgPayoutHours: string;
  /** Pre-humanised server-side so every surface says it the same way. */
  avgPayoutLabel: string;
  disputesAgainst: number;
  disputesUpheld: number;
  /** Non-zero is a warning: money owed that hasn't gone out. */
  outstandingPayoutCount: number;
}

/* -------------------------------------------------------------------------- */
/* Errors                                                                      */
/* -------------------------------------------------------------------------- */

export type ApiErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_CREATOR"
  | "NOT_ADMIN"
  | "NOT_WINNER"
  | "NOT_FOUND"
  | "VALIDATION_FAILED"
  | "BET_CLOSED"
  | "INVALID_TRANSITION"
  | "BET_DISPUTED"
  | "IMMUTABLE"
  | "ALREADY_EXISTS";

export interface ApiErrorBody {
  code: ApiErrorCode;
  /** Human-readable and safe to show. Render this, don't invent your own. */
  message: string;
  details?: Record<string, unknown> & {
    /** `VALIDATION_FAILED` maps field → message. */
    fields?: Record<string, string>;
  };
}

/**
 * The thrown form of a non-2xx response, so a screen can `catch` one thing and
 * branch on `.code`. Every rejection from the API layer is one of these — a screen
 * should never have to handle a bare `Error` and a `{ error }` body separately.
 */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly details?: ApiErrorBody["details"];

  constructor(body: ApiErrorBody) {
    super(body.message);
    this.name = "ApiError";
    this.code = body.code;
    this.details = body.details;
  }

  /** Field-level messages from a `VALIDATION_FAILED`, for wiring under an input. */
  get fields(): Record<string, string> {
    return this.details?.fields ?? {};
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

/**
 * Re-exported, not redeclared. F1 already owns this union next to `BET_STATUS_COPY`
 * — two copies would drift, and the one that drifts is the one that renders.
 */
export type { BetStatus } from "@/components/status-badge";
